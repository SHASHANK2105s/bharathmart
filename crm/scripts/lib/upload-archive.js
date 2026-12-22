'use strict';

/**
 * Minimal tar.gz writer/reader for the uploads folder (no extra dependency, no system `tar`).
 * Output is a standard ustar archive (GNU long-name entries for paths over 100 bytes), so it can
 * also be opened with any `tar -xzf`. Regular files and folders only; links are skipped.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const BLOCK = 512;

function octal(value, width) {
  return value.toString(8).padStart(width - 1, '0') + '\0';
}

function header(name, size, mtimeSec, type) {
  const h = Buffer.alloc(BLOCK);
  h.write(name.slice(0, 100), 0, 'utf8');
  h.write(octal(type === '5' ? 0o755 : 0o644, 8), 100);
  h.write(octal(0, 8), 108);
  h.write(octal(0, 8), 116);
  h.write(octal(size, 12), 124);
  h.write(octal(mtimeSec, 12), 136);
  h.write('        ', 148); // checksum placeholder (8 spaces)
  h.write(type, 156);
  h.write('ustar\0', 257);
  h.write('00', 263);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}

const padding = (size) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

function* entryHeaders(name, size, mtimeSec, type) {
  if (Buffer.byteLength(name) > 100) {
    const longName = Buffer.from(name + '\0');
    yield header('././@LongLink', longName.length, 0, 'L');
    yield longName;
    yield padding(longName.length);
  }
  yield header(name, size, mtimeSec, type);
}

/** Lists files and folders under root (relative, forward slashes), skipping links and `exclude`. */
function walk(root, exclude = []) {
  const out = [];
  const excluded = exclude.map((p) => path.resolve(p));
  (function visit(dir, rel) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, entry.name);
      if (excluded.some((e) => abs === e || abs.startsWith(e + path.sep))) continue;
      const relName = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { out.push({ rel: relName, abs, dir: true }); visit(abs, relName); } else if (entry.isFile()) out.push({ rel: relName, abs, dir: false });
    }
  }(root, ''));
  return out;
}

/** Writes <root>'s contents to destFile (.tar.gz). A missing root gives an empty archive. */
async function createArchive(root, destFile, { exclude = [] } = {}) {
  const entries = fs.existsSync(root) ? walk(root, exclude) : [];
  let files = 0; let bytes = 0;
  async function* generate() {
    for (const e of entries) {
      const st = fs.statSync(e.abs);
      const mtime = Math.floor(st.mtimeMs / 1000);
      if (e.dir) { yield* entryHeaders(`${e.rel}/`, 0, mtime, '5'); continue; }
      yield* entryHeaders(e.rel, st.size, mtime, '0');
      let written = 0;
      for await (const chunk of fs.createReadStream(e.abs)) { written += chunk.length; yield chunk; }
      if (written !== st.size) throw new Error(`File changed while archiving: ${e.rel}`);
      yield padding(st.size);
      files += 1; bytes += st.size;
    }
    yield Buffer.alloc(BLOCK * 2);
  }
  await pipeline(Readable.from(generate()), zlib.createGzip(), fs.createWriteStream(destFile, { flags: 'wx' }));
  return { files, bytes };
}

function readString(buf, start, len) {
  const s = buf.subarray(start, start + len);
  const end = s.indexOf(0);
  return s.subarray(0, end === -1 ? s.length : end).toString('utf8');
}

/** Rejects absolute names, drive letters, backslashes and any ".." segment. */
function safeTarget(targetRoot, name) {
  if (!name || name.includes('\0') || name.includes('\\') || path.isAbsolute(name) || /^[A-Za-z]:/.test(name)) return null;
  const parts = name.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '..' || p === '.')) return null;
  const abs = path.resolve(targetRoot, ...parts);
  const root = path.resolve(targetRoot);
  return abs.startsWith(root + path.sep) ? abs : null;
}

/** Extracts archiveFile into targetRoot (which the caller has checked is new/empty). */
async function extractArchive(archiveFile, targetRoot) {
  fs.mkdirSync(targetRoot, { recursive: true });
  let pending = Buffer.alloc(0);
  let state = { need: BLOCK, kind: 'header' };
  let longName = null; let current = null; let done = false;
  let files = 0; let bytes = 0;
  const handle = (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (!done && pending.length >= state.need) {
      const block = pending.subarray(0, state.need);
      pending = pending.subarray(state.need);
      if (state.kind === 'header') {
        if (block.every((b) => b === 0)) { done = true; break; }
        const size = parseInt(readString(block, 124, 12).trim() || '0', 8);
        const type = String.fromCharCode(block[156] || 48);
        const name = longName || readString(block, 0, 100);
        longName = null;
        const dataLen = Math.ceil(size / BLOCK) * BLOCK;
        if (type === 'L') { state = { need: dataLen, kind: 'longname', size }; continue; }
        if (type === '5') {
          const dir = safeTarget(targetRoot, name);
          if (!dir) throw new Error(`Unsafe path in archive refused: ${name}`);
          fs.mkdirSync(dir, { recursive: true });
          if (dataLen) state = { need: dataLen, kind: 'skip' };
          continue;
        }
        if (type !== '0' && block[156] !== 0) { if (dataLen) state = { need: dataLen, kind: 'skip' }; continue; }
        const dest = safeTarget(targetRoot, name);
        if (!dest) throw new Error(`Unsafe path in archive refused: ${name}`);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        current = { fd: fs.openSync(dest, 'wx'), size };
        if (!dataLen) { fs.closeSync(current.fd); current = null; files += 1; continue; }
        state = { need: dataLen, kind: 'data', size };
      } else if (state.kind === 'longname') {
        longName = readString(block, 0, state.size);
        state = { need: BLOCK, kind: 'header' };
      } else if (state.kind === 'data') {
        fs.writeSync(current.fd, block, 0, state.size);
        fs.closeSync(current.fd);
        files += 1; bytes += state.size; current = null;
        state = { need: BLOCK, kind: 'header' };
      } else {
        state = { need: BLOCK, kind: 'header' };
      }
    }
  };
  for await (const chunk of fs.createReadStream(archiveFile).pipe(zlib.createGunzip())) handle(chunk);
  if (current) { fs.closeSync(current.fd); throw new Error('Archive ended in the middle of a file'); }
  return { files, bytes };
}

module.exports = { createArchive, extractArchive, safeTarget };
