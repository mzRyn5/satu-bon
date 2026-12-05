# PWA Mobile Ratio & Responsiveness Optimization Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengatasi masalah rasio tampilan yang terasa "kurang responsif & terlalu jauh" (terlalu kecil/terzoom-out dan spasi terlalu renggang) di mode PWA smartphone sehingga tampilan Satu Bon terasa rapat, proporsional, nyaman dibaca, dan berasa seperti aplikasi mobile native (ala GoPay/Shopee).

**Architecture:** 
1. **Viewport & Iframe Edge-to-Edge:** Pasang `viewport-fit=cover`, `-webkit-text-size-adjust: 100%`, dan batasan lebar iframe mutlak (`min-width: 100%`, `max-width: 100%`, `width: 100vw`) di `pwa-wrapper/index.html`, `src/index.html`, dan `src/Code.js` untuk mencegah auto-zoom-out / virtual desktop scaling pada WebKit iOS Safari dan Android Chrome.
2. **Safe Area & Native Mobile Tokens:** Tambahkan dukungan variabel CSS `env(safe-area-inset-top)` dan `env(safe-area-inset-bottom)` di `src/styles/styles.html` beserta utilitas perapat margin/padding mobile.
3. **Compact Native Mobile Spacing:** Restrukturisasi padding kontainer luar (`px-3 sm:px-4 py-3 sm:py-6`) dan kartu komponen (`p-3.5 sm:p-5`), serta rapatkan jeda vertikal (`space-y-3.5 sm:space-y-6`) di seluruh view utama (`view-home.html`, `view-split.html`, `view-auth.html`, `view-settings.html`, `comp-topbar.html`, `comp-bottom-nav.html`) agar konten mengisi layar smartphone secara optimal tanpa dead space 20-30% di sisi kiri/kanan.

**Tech Stack:** HTML5, CSS3 / Tailwind CSS CDN, Vanilla JavaScript ES6+, Google Apps Script HtmlService, Progressive Web App (PWA).

## Global Constraints

- Semua 47 unit test eksisting di `tests/*.test.js` harus tetap PASS 100% tanpa regresi.
- Tidak boleh merusak layout desktop/tablet (tetap gunakan breakpoint responsif `sm:`, `md:`, `lg:`).
- Tidak boleh memicu horizontal scrollbar (`overflow-x: clip` dan `max-width: 100%` harus tetap dipatuhi).
- Selalu deploy dan sinkronkan kode ke Google Apps Script via clasp setelah diverifikasi lokal.

---

### Task 1: Viewport & Iframe Edge-to-Edge Scaling (Cegah Auto-Zoom Out WebKit)

**Files:**
- Modify: `src/Code.js:12-17`
- Modify: `src/index.html:5-6`
- Modify: `pwa-wrapper/index.html:4-6, 36-47`
- Test: `tests/pwa-mobile-ratio.test.js`

**Interfaces:**
- Consumes: Google Apps Script `HtmlService.createTemplateFromFile().addMetaTag()`
- Produces: Viewport meta tag dengan `viewport-fit=cover`, `shrink-to-fit=no`, dan CSS iframe anti-zoom out di PWA wrapper.

- [ ] **Step 1: Write failing test untuk viewport dan iframe constraint**

Create `tests/pwa-mobile-ratio.test.js`:
```javascript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/pwa-mobile-ratio.test.js`
Expected: FAIL pada pengecekan `viewport-fit=cover` di `src/Code.js` dan `src/index.html`.

- [ ] **Step 3: Update `src/Code.js`, `src/index.html`, and `pwa-wrapper/index.html`**

In `src/Code.js`:
```javascript
function doGet(e) {
  return HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setTitle('Satu Bon — Split Bon DP3')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
```

In `src/index.html`:
```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
```

In `pwa-wrapper/index.html`:
Update `#app-frame` CSS:
```css
    #app-frame {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      min-width: 100%;
      max-width: 100%;
      height: 100%;
      height: 100dvh;
      border: 0;
      z-index: 10;
      background-color: #FAF8F5;
      -webkit-overflow-scrolling: touch;
    }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/pwa-mobile-ratio.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/Code.js src/index.html pwa-wrapper/index.html tests/pwa-mobile-ratio.test.js
git commit -m "fix(pwa): add viewport-fit=cover and iframe anti-zoom scaling"
```

---

### Task 2: Mobile Safe Area, Touch Manipulation, & Native Ratio Tokens

**Files:**
- Modify: `src/styles/styles.html:27-76`
- Modify: `src/components/comp-topbar.html:1-15`
- Modify: `src/components/comp-bottom-nav.html:1-48`
- Test: `tests/pwa-mobile-ratio.test.js`

**Interfaces:**
- Consumes: CSS Safe Area Inset variables (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`)
- Produces: Global styles yang mengoptimalkan rasio layar mobile dan padding safe-area pada topbar & bottom navigation.

- [ ] **Step 1: Write failing test for safe-area & mobile typography rules**

Append to `tests/pwa-mobile-ratio.test.js`:
```javascript
test('Task 2.1: src/styles/styles.html memiliki text-size-adjust dan safe-area tokens', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');

  assert.ok(stylesHtml.includes('-webkit-text-size-adjust: 100%') || stylesHtml.includes('text-size-adjust: 100%'), 'Styles harus mencegah font rescaling otomatis');
  assert.ok(stylesHtml.includes('touch-action: manipulation'), 'Styles harus memiliki touch-action manipulation');
});

test('Task 2.2: comp-bottom-nav.html mendukung safe-area-inset-bottom untuk perangkat modern', () => {
  const bottomNavHtml = fs.readFileSync(path.join(process.cwd(), 'src/components/comp-bottom-nav.html'), 'utf-8');

  assert.ok(bottomNavHtml.includes('safe-area-inset-bottom'), 'Bottom nav harus memiliki padding safe-area-inset-bottom');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/pwa-mobile-ratio.test.js`
Expected: FAIL pada pengecekan safe-area-inset-bottom dan text-size-adjust.

- [ ] **Step 3: Update `src/styles/styles.html`, `comp-topbar.html`, and `comp-bottom-nav.html`**

In `src/styles/styles.html`:
Tambahkan aturan global:
```css
  html {
    -webkit-text-size-adjust: 100%;
    text-size-adjust: 100%;
    -webkit-tap-highlight-color: transparent;
  }

  body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background-color: var(--color-canvas);
    color: var(--color-ink);
    margin: 0;
    padding: 0;
    -webkit-font-smoothing: antialiased;
    touch-action: manipulation;
  }

  /* Safe Area Utilities */
  .safe-top {
    padding-top: env(safe-area-inset-top, 0px);
  }
  .safe-bottom {
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .nav-safe-bottom {
    padding-bottom: max(0.5rem, env(safe-area-inset-bottom, 0.5rem));
  }
```

In `src/components/comp-topbar.html`:
Gunakan tinggi mobile ramping `h-14 sm:h-16` dan `px-3 sm:px-4`:
```html
<header id="app-topbar" class="w-full bg-canvas border-b border-divider sticky top-0 z-30 transition-all-fast safe-top">
  <div class="max-w-6xl mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center justify-between">
    <!-- Brand Logo -->
    <div class="flex items-center gap-2.5 sm:gap-3 cursor-pointer" onclick="UI.navigate('home')">
      <img src="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png" alt="Satu Bon Logo" class="w-8 h-8 sm:w-9 sm:h-9 rounded-xl shadow-xs border border-papaya/30 object-cover shrink-0">
      <div>
        <h1 class="text-base sm:text-lg font-bold text-coffee leading-tight flex items-center gap-1.5">
          Satu Bon
          <span class="w-2 h-2 rounded-full bg-papaya inline-block"></span>
        </h1>
      </div>
    </div>
```

In `src/components/comp-bottom-nav.html`:
Gunakan class `nav-safe-bottom` dan padding responsif:
```html
<nav id="mobile-bottom-nav" class="fixed bottom-0 left-0 right-0 z-30 bg-canvas/95 backdrop-blur-md border-t border-divider pt-1.5 px-4 sm:hidden hidden items-center justify-around shadow-lg transition-all select-none nav-safe-bottom">
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/pwa-mobile-ratio.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/styles/styles.html src/components/comp-topbar.html src/components/comp-bottom-nav.html tests/pwa-mobile-ratio.test.js
git commit -m "fix(mobile): add safe area insets and optimize topbar/bottomnav proportions"
```

---

### Task 3: Compact Native Mobile Spacing pada View Home & Split

**Files:**
- Modify: `src/views/view-home.html:2-30, 247-320, 381-420`
- Modify: `src/views/view-split.html:2-55, 73-108, 140-235, 255-350`
- Test: `tests/pwa-mobile-ratio.test.js`

**Interfaces:**
- Consumes: Tailwind classes untuk padding responsif
- Produces: Layout rapat pada smartphone (`px-3 sm:px-4`, `p-3.5 sm:p-5`, `space-y-3.5 sm:space-y-6`) yang mengeliminasi kesan "terlalu jauh".

- [ ] **Step 1: Write failing test for compact mobile padding & spacing in views**

Append to `tests/pwa-mobile-ratio.test.js`:
```javascript
test('Task 3.1: view-home.html dan view-split.html menggunakan padding responsif rapat di mobile (px-3 sm:px-4)', () => {
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf-8');
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf-8');

  assert.ok(homeHtml.includes('px-3 sm:px-4'), 'view-home harus menggunakan px-3 di mobile');
  assert.ok(splitHtml.includes('px-3 sm:px-4'), 'view-split harus menggunakan px-3 di mobile');
  assert.ok(homeHtml.includes('space-y-3.5 sm:space-y-6') || homeHtml.includes('space-y-4 sm:space-y-6'), 'view-home harus memiliki space vertikal rapat di mobile');
});

test('Task 3.2: view-split.html wizard stepper badges memiliki ukuran yang pas untuk mobile 360px', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf-8');
  assert.ok(splitHtml.includes('wizard-badge-step-1'), 'Badge step 1 harus tetap ada');
  assert.ok(splitHtml.includes('p-2.5 sm:p-4') || splitHtml.includes('p-3 sm:p-4'), 'Container stepper harus memiliki padding yang efisien');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/pwa-mobile-ratio.test.js`
Expected: FAIL pada verifikasi padding rapat di `view-home.html` dan `view-split.html`.

- [ ] **Step 3: Update `src/views/view-home.html` and `src/views/view-split.html`**

In `src/views/view-home.html`:
- Ganti baris 2: `<section id="view-home" class="max-w-6xl mx-auto px-3 sm:px-4 py-3 sm:py-6 pb-24 sm:pb-6 hidden space-y-3.5 sm:space-y-6">`
- Header greeting: `p-3.5 sm:p-5 rounded-2xl`
- Kartu Finansial: `gap-3 sm:gap-5`, `p-3.5 sm:p-5`
- Riwayat Toolbar: `p-3 sm:p-4 rounded-2xl`

In `src/views/view-split.html`:
- Ganti baris 2: `<section id="view-split" class="max-w-4xl mx-auto px-3 sm:px-4 py-3 sm:py-6 space-y-3.5 sm:space-y-6 hidden pb-24 sm:pb-28">`
- Stepper container: `p-2.5 sm:p-4 rounded-2xl`
- Step 1 opsi (Struk vs Manual): `p-3.5 sm:p-5`, icon `w-12 h-12 sm:w-14 sm:h-14`
- Step 2A (Struk Results): `p-3.5 sm:p-5`
- Step 2B (Manual Form): `p-3.5 sm:p-5`
- Step 3 (Teman Patungan): `p-3.5 sm:p-5`
- Step 4 (Pembagian Rata / Tentukan Nominal): `p-3.5 sm:p-5`
- Step 5 (Periksa & Kirim): `p-3.5 sm:p-5`

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/pwa-mobile-ratio.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/views/view-home.html src/views/view-split.html tests/pwa-mobile-ratio.test.js
git commit -m "fix(ui): apply compact native mobile padding and spacing to home and split views"
```

---

### Task 4: Full Regression Testing & Production Deployment

**Files:**
- Modify: (jika ada file lain yang memerlukan perbaikan)
- Test: Seluruh file pengujian di `tests/*.test.js` (47 unit test + test baru)

**Interfaces:**
- Consumes: Test runner `node --test tests/*.test.js`
- Produces: Verifikasi penuh 48+ test passing, clasp push, clasp deploy ke Google Apps Script production.

- [ ] **Step 1: Run entire test suite**

Run: `npm test`
Expected: 100% passing tests (semua 47 test awal + semua test di `pwa-mobile-ratio.test.js`).

- [ ] **Step 2: Push ke Google Apps Script dan deploy versi baru**

Run:
```bash
npx clasp push -f
npx clasp deploy -d "Production deployment v1.0.1 - PWA mobile ratio & responsiveness optimization"
```
Expected: Kode terunggah ke Google Apps Script dan versi baru terbentuk.

- [ ] **Step 3: Commit dan verifikasi git status**

```bash
git status
```
Expected: Working tree clean.
