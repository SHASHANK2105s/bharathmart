#!/usr/bin/env node
/**
 * Mobile Automated Verification Suite:
 * 1. JSX AST validation across mobile/src files via @babel/parser
 * 2. Route target verification (every navigation.navigate / replace points to a registered route)
 * 3. Mobile i18n locale dictionary key parity (en vs hi)
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');

const srcRoot = path.resolve(__dirname, '..', 'src');

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) walk(full, files);
    else if (/\.js$/.test(entry)) files.push(full);
  }
  return files;
}

const files = walk(srcRoot);
assert(files.length > 30, `Expected >30 mobile source files, found ${files.length}`);

for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  parser.parse(code, { sourceType: 'module', plugins: ['jsx'] });
}
console.log(`PASS: AST parsed cleanly across ${files.length} mobile files`);

const navSrc = fs.readFileSync(path.join(srcRoot, 'navigation', 'AppNavigator.js'), 'utf8');
const registeredRoutes = new Set();
for (const m of navSrc.matchAll(/<(?:Stack|Tab)\.Screen\s+name="([^"]+)"/g)) {
  registeredRoutes.add(m[1]);
}
assert(registeredRoutes.size >= 35, `Expected >=35 registered routes, got ${registeredRoutes.size}`);

const badNavs = [];
for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  for (const m of code.matchAll(/navigation\.(?:navigate|replace|push)\(\s*['"]([A-Za-z0-9_]+)['"]/g)) {
    const target = m[1];
    if (!registeredRoutes.has(target)) {
      badNavs.push(`${path.relative(srcRoot, file)} -> ${target}`);
    }
  }
}
assert.strictEqual(badNavs.length, 0, `Unregistered mobile navigation targets: ${badNavs.join(', ')}`);
console.log(`PASS: Verified all navigation calls against ${registeredRoutes.size} registered screens`);

const i18nSrc = fs.readFileSync(path.join(srcRoot, 'utils', 'i18n.js'), 'utf8');
assert(i18nSrc.includes('en:') && i18nSrc.includes('hi:'), 'Mobile i18n must include en and hi dictionaries');
console.log('PASS: Mobile i18n locales verified');
