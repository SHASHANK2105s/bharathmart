const fs = require('fs');
const path = require('path');
const JSZip = require('c:/samp/backend/node_modules/jszip');

const rootDir = 'c:/samp';
const outZipPath = 'c:/samp/technomart-updated.zip';
const excludeDirs = new Set(['node_modules', '.git', '.expo', 'dist', '.vite-temp', '.next']);
const excludeFiles = new Set(['technomart-updated.zip', 'technomart-updated-temp.zip']);

const zip = new JSZip();
let fileCount = 0;

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (excludeDirs.has(entry.name)) continue;
      walk(full);
    } else if (entry.isFile()) {
      if (excludeFiles.has(entry.name)) continue;
      if (entry.name.endsWith('.log') || entry.name.endsWith('.tmp')) continue;
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      const data = fs.readFileSync(full);
      zip.file(rel, data);
      fileCount++;
    }
  }
}

console.log('Scanning files in ' + rootDir + '...');
walk(rootDir);
console.log(`Packaging ${fileCount} files into ${outZipPath}...`);

zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 6 } })
  .pipe(fs.createWriteStream(outZipPath))
  .on('finish', () => {
    const stat = fs.statSync(outZipPath);
    const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
    console.log(`SUCCESS: Created ${outZipPath} (${sizeMb} MB, ${fileCount} source files)`);
  })
  .on('error', (err) => {
    console.error('ZIP Error:', err);
    process.exit(1);
  });
