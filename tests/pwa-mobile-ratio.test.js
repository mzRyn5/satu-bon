const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Task 1.1: src/Code.js dan src/index.html memiliki viewport-fit=cover untuk layar mobile modern', () => {
  const codeJs = fs.readFileSync(path.join(process.cwd(), 'src/Code.js'), 'utf-8');
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf-8');

  assert.ok(codeJs.includes('viewport-fit=cover'), 'src/Code.js doGet harus menyertakan viewport-fit=cover');
  assert.ok(indexHtml.includes('viewport-fit=cover'), 'src/index.html meta viewport harus menyertakan viewport-fit=cover');
});

test('Task 1.2: pwa-wrapper/index.html iframe dikonfigurasi anti auto-zoom WebKit dengan max-width 100% & touch scrolling', () => {
  const pwaWrapper = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf-8');

  assert.ok(pwaWrapper.includes('-webkit-overflow-scrolling: touch'), 'Iframe pwa wrapper harus memiliki smooth touch scrolling');
  assert.ok(pwaWrapper.includes('min-width: 100%') || pwaWrapper.includes('max-width: 100%'), 'Iframe pwa wrapper harus memiliki pembatas min-width/max-width');
});

test('Task 2.1: src/styles/styles.html memiliki text-size-adjust dan touch-action kontrol zoom', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');

  assert.ok(stylesHtml.includes('-webkit-text-size-adjust: 100%') || stylesHtml.includes('text-size-adjust: 100%'), 'Styles harus mencegah font rescaling otomatis');
  assert.ok(stylesHtml.includes('touch-action: pan-x pan-y') || stylesHtml.includes('touch-action: manipulation'), 'Styles harus memiliki kontrol touch-action');
});

test('Task 2.2: comp-bottom-nav.html mendukung safe-area-inset-bottom untuk perangkat modern', () => {
  const bottomNavHtml = fs.readFileSync(path.join(process.cwd(), 'src/components/comp-bottom-nav.html'), 'utf-8');

  assert.ok(bottomNavHtml.includes('safe-area-inset-bottom') || bottomNavHtml.includes('nav-safe-bottom'), 'Bottom nav harus memiliki padding safe-area-inset-bottom');
});

test('Task 3.1: view-home.html dan view-split.html menggunakan padding responsif rapat di mobile (px-3 sm:px-4)', () => {
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf-8');
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf-8');

  assert.ok(homeHtml.includes('px-3 sm:px-4'), 'view-home harus menggunakan px-3 di mobile');
  assert.ok(splitHtml.includes('px-3 sm:px-4'), 'view-split harus menggunakan px-3 di mobile');
  assert.ok(homeHtml.includes('space-y-3.5 sm:space-y-6') || homeHtml.includes('space-y-4 sm:space-y-6'), 'view-home harus memiliki space vertikal rapat di mobile');
});

test('Task 3.2: view-split.html wizard stepper badges memiliki ukuran yang pas untuk mobile 360px', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf-8');
  assert.ok(splitHtml.includes('step-indicator-1'), 'Step indicator 1 harus ada');
  assert.ok(splitHtml.includes('p-2.5 sm:p-3.5') || splitHtml.includes('p-2.5 sm:p-4') || splitHtml.includes('p-3 sm:p-4'), 'Container stepper harus memiliki padding yang efisien');
});


