const fs = require('node:fs');
const path = require('node:path');

const inPath = path.join(process.cwd(), 'scripts', 'tailwind-out.css');
const outPath = path.join(process.cwd(), 'src', 'styles', 'styles-tailwind.html');

if (!fs.existsSync(inPath)) {
  console.error('Missing scripts/tailwind-out.css. Run tailwindcss CLI first.');
  process.exit(1);
}

const css = fs.readFileSync(inPath, 'utf8').trim();
const wrapped = `<style>\n${css}\n</style>\n`;
fs.writeFileSync(outPath, wrapped, 'utf8');
try { fs.unlinkSync(inPath); } catch (e) {}
console.log(`Built ${outPath} (${(Buffer.byteLength(wrapped, 'utf8') / 1024).toFixed(1)} KB)`);
