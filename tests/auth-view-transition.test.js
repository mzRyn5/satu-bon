const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Task 1.1: src/styles/styles.html menetapkan .hidden dengan display: none !important', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');
  assert.ok(stylesHtml.includes('.hidden') && stylesHtml.includes('display: none !important'), 'Styles harus memiliki .hidden { display: none !important; }');
});

test('Task 1.2: scripts-main.html onStateChange mencabut kelas flex pada view-auth saat berpindah ke view lain', () => {
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf-8');
  assert.ok(mainHtml.includes("v === 'auth'") && mainHtml.includes("el.classList.remove('flex')"), 'onStateChange harus mencabut kelas flex pada view-auth saat view disembunyikan');
});

test('Task 2.1: handleLogin memisahkan this.navigate("home") dari try-catch clearSession', () => {
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf-8');
  const loginFnMatch = mainHtml.match(/async handleLogin\s*\([^)]*\)\s*\{([\s\S]*?)\n\s{4}\},/);
  assert.ok(loginFnMatch, 'handleLogin harus ada');
  const body = loginFnMatch[1];

  assert.ok(body.includes('loginSuccess'), 'handleLogin harus menggunakan flag loginSuccess untuk mencegah clearSession');
});

test('Task 2.2: styles.html menggunakan touch-action: pan-x pan-y untuk mencegah pinch-zoom tidak diinginkan', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');
  assert.ok(stylesHtml.includes('touch-action: pan-x pan-y') || stylesHtml.includes('touch-action: pan-y'), 'Styles harus mencegah pinch zoom yang merusak rasio');
});

