'use strict';
/**
 * Statement reuse and a short memory for repeated lookups (21 Dec 2026, system acceptance load test).
 *
 * The load test found that lists read the same few rows (permissions, data scope, names) and compiled the same SQL text
 * once per record: one open CRM tab of a manager cost the server 1 to 6 seconds. Two general remedies, no rule is changed:
 *
 *   1. db.prepare(sql) gives back the statement compiled earlier for the same text. SQLite itself compiles it again when a
 *      table changes. Calls that change how a statement behaves (pluck, raw, iterate, ...) work on a fresh statement, so a
 *      shared one always behaves normally.
 *   2. db.memo(key, fn) remembers the answer of fn until ANY statement that can write runs in this process, or another
 *      process changes the file (data_version, looked at once per turn of the event loop). Nothing is ever served that a new query would not give. Inside a
 *      transaction nothing is remembered, because it can still be undone. Callers must not modify a remembered answer, and
 *      must not use it for answers that depend on the time.
 */
const MAX_STATEMENTS = 2000;
const MAX_REMEMBERED = 5000;
const OWN_STATEMENT = ['pluck', 'raw', 'expand', 'iterate', 'safeIntegers', 'bind'];

function install(db) {
  if (!db || db.memo) return db;
  const prepare = db.prepare.bind(db);
  const exec = db.exec.bind(db);
  const statements = new Map();
  const remembered = new Map();
  const version = prepare('PRAGMA data_version').pluck();
  let writes = 0; let seenWrites = -1; let seenVersion = -1; let versionRead = false;
  const otherProcessWrote = () => {
    if (versionRead) return false;
    versionRead = true; queueMicrotask(() => { versionRead = false; });
    const v = version.get(); if (v === seenVersion) return false;
    seenVersion = v; return true;
  };

  db.prepare = function cachedPrepare(sql) {
    if (typeof sql !== 'string') return prepare(sql);
    const known = statements.get(sql);
    if (known) return known;
    const stmt = prepare(sql);
    if (!stmt.readonly) {
      for (const name of ['run', 'get', 'all']) {
        const native = stmt[name].bind(stmt);
        Object.defineProperty(stmt, name, { configurable: true, value: (...args) => { writes += 1; return native(...args); } });
      }
    }
    for (const name of OWN_STATEMENT) {
      if (typeof stmt[name] === 'function') Object.defineProperty(stmt, name, { configurable: true, value: (...args) => { if (!stmt.readonly) writes += 1; return prepare(sql)[name](...args); } });
    }
    if (statements.size >= MAX_STATEMENTS) statements.delete(statements.keys().next().value);
    statements.set(sql, stmt);
    return stmt;
  };
  db.exec = function execAndForget(sql) { writes += 1; return exec(sql); };
  db.memo = function memo(key, fn) {
    if (db.inTransaction) return fn();
    if (otherProcessWrote() || writes !== seenWrites || remembered.size >= MAX_REMEMBERED) { remembered.clear(); seenWrites = writes; }
    if (remembered.has(key)) return remembered.get(key);
    const value = fn();
    // fn may itself write (first-use set-up): then the answer is given but not kept.
    if (writes === seenWrites) remembered.set(key, value);
    return value;
  };
  return db;
}

module.exports = { install };
