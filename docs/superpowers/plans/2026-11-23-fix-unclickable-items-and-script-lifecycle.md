# Perbaikan Item Tidak Bisa Diklik & Lifecycle Script Klien Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Memperbaiki masalah elemen yang tidak bisa diklik pada aplikasi Satu Bon (seperti tombol "Buka Panduan", opsi "Cara Hitung", dan navigasi Catat Bon) dengan mengatasi root cause hilangnya `window.UI` saat script modularisasi dievaluasi serta menyempurnakan `touch-action` dan aksesibilitas sentuh di perangkat mobile.

**Architecture:** 
1. Eksplisit mendeklarasikan `window.UI = UI;`, `window.State = State;`, dan `window.API = API;` pada script pondasi (`scripts-main.html`, `scripts-state.html`, `scripts-api.html`), serta menambahkan guard `window.UI = window.UI || (typeof UI !== 'undefined' ? UI : {});` pada modul ekstensi (`scripts-split.html`, `scripts-expenses.html`, `scripts-admin.html`).
2. Menambahkan aturan CSS global untuk `touch-action: manipulation !important;` pada semua `button, [onclick], [role="button"], .cursor-pointer, .touch-target` agar interaksi tap pada mobile WebKit/Chrome tidak terbatalkan oleh gesture panning.
3. Melengkapi atribut `role="button"` dan `tabindex="0"` pada stepper badge dan kartu pilihan wizard di `view-split.html`.
4. Membuat automated integration test lifecycle script klien (`tests/client-script-lifecycle.test.js`) untuk memverifikasi seluruh file script dapat dievaluasi secara berurutan tanpa melempar TypeError dan semua method interaktif siap pakai.

**Tech Stack:** Vanilla JavaScript (ES6+), Google Apps Script (HTML Service), Tailwind CSS CDN, Lucide Icons, Node.js `node:test` test runner.

## Global Constraints
- Seluruh 57+ pengujian unit test yang sudah ada wajib tetap lulus (0 regression).
- Tidak memecah struktur arsitektur modular Google Apps Script (`<?!= include(...) ?>`).
- Script harus berjalan mulus di browser desktop, mobile browser, dan mode standalone PWA.

---

### Task 1: Buat Automated Integration Test untuk Script Lifecycle & Ketersediaan Method UI

**Files:**
- Create: `tests/client-script-lifecycle.test.js`

**Interfaces:**
- Consumes: `src/scripts/scripts-state.html`, `src/scripts/scripts-api.html`, `src/scripts/scripts-main.html`, `src/scripts/scripts-split.html`, `src/scripts/scripts-expenses.html`, `src/scripts/scripts-admin.html`.
- Produces: Test suite yang mengevaluasi script klien secara berurutan dan memverifikasi `window.UI.toggleGuideSlider`, `window.UI.chooseWizardMethod`, `window.UI.goToWizardStep` terdefinisi dan bertipe fungsi.

- [ ] **Step 1: Tulis tes evaluasi lifecycle script klien**

```javascript
// tests/client-script-lifecycle.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

test('Client Script Lifecycle: scripts load in order without TypeError and attach all interactive UI methods', () => {
  const context = {
    window: {},
    document: {
      addEventListener: () => {},
      querySelectorAll: () => [],
      getElementById: () => null,
      body: {}
    },
    console: console,
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout: (id) => clearTimeout(id),
    sessionStorage: { getItem: () => null, setItem: () => null, removeItem: () => null },
    localStorage: { getItem: () => null, setItem: () => null, removeItem: () => null }
  };
  context.window = context;
  context.window.addEventListener = () => {};

  const scriptFiles = [
    'src/scripts/scripts-state.html',
    'src/scripts/scripts-api.html',
    'src/scripts/scripts-main.html',
    'src/scripts/scripts-split.html',
    'src/scripts/scripts-expenses.html',
    'src/scripts/scripts-admin.html'
  ];

  for (const file of scriptFiles) {
    const raw = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    const code = raw.replace(/<\/?script>/g, '');
    assert.doesNotThrow(() => {
      vm.runInNewContext(code, context);
    }, `Evaluating ${file} should not throw any error`);
  }

  // Verifikasi objek window terpasang dengan benar
  assert.ok(context.window.State, 'window.State must be defined');
  assert.ok(context.window.API, 'window.API must be defined');
  assert.ok(context.window.UI, 'window.UI must be defined');

  // Verifikasi method interaktif yang sebelumnya tidak bisa diklik
  assert.strictEqual(typeof context.window.UI.toggleGuideSlider, 'function', 'UI.toggleGuideSlider must be a function');
  assert.strictEqual(typeof context.window.UI.chooseWizardMethod, 'function', 'UI.chooseWizardMethod must be a function');
  assert.strictEqual(typeof context.window.UI.goToWizardStep, 'function', 'UI.goToWizardStep must be a function');
  assert.strictEqual(typeof context.window.UI.navigate, 'function', 'UI.navigate must be a function');
});
```

- [ ] **Step 2: Jalankan tes untuk memverifikasi kegagalan awal (RED)**

Run: `node --test tests/client-script-lifecycle.test.js`
Expected: FAIL dengan `Evaluating src/scripts/scripts-split.html should not throw any error` (`TypeError: Cannot convert undefined or null to object`).

---

### Task 2: Perbaiki Deklarasi Global `window.UI`, `window.State`, `window.API` dan Defensive Guard

**Files:**
- Modify: `src/scripts/scripts-main.html:96-100` dan bagian akhir file `~1200`
- Modify: `src/scripts/scripts-state.html:~175`
- Modify: `src/scripts/scripts-api.html:~130`
- Modify: `src/scripts/scripts-split.html:10-15`
- Modify: `src/scripts/scripts-expenses.html:6-10`
- Modify: `src/scripts/scripts-admin.html:6-10`

- [ ] **Step 1: Pasang `window.State = State;` di `src/scripts/scripts-state.html`**

```javascript
  // Di akhir src/scripts/scripts-state.html
  window.State = State;
</script>
```

- [ ] **Step 2: Pasang `window.API = API;` di `src/scripts/scripts-api.html`**

```javascript
  // Di akhir src/scripts/scripts-api.html
  window.API = API;
</script>
```

- [ ] **Step 3: Pasang `window.UI = UI;` di `src/scripts/scripts-main.html`**

```javascript
  // Di src/scripts/scripts-main.html setelah deklarasi UI dan sebelum listener
  window.UI = UI;
```

- [ ] **Step 4: Tambahkan defensive guard di modul ekstensi UI**

Di `src/scripts/scripts-split.html`:
```javascript
  window.UI = window.UI || (typeof UI !== 'undefined' ? UI : {});
  Object.assign(window.UI, {
```

Di `src/scripts/scripts-expenses.html`:
```javascript
  window.UI = window.UI || (typeof UI !== 'undefined' ? UI : {});
  Object.assign(window.UI, {
```

Di `src/scripts/scripts-admin.html`:
```javascript
  window.UI = window.UI || (typeof UI !== 'undefined' ? UI : {});
  Object.assign(window.UI, {
```

- [ ] **Step 5: Jalankan tes lifecycle untuk memverifikasi kelulusan (GREEN)**

Run: `node --test tests/client-script-lifecycle.test.js`
Expected: PASS (1 test passing).

---

### Task 3: Tingkatkan Responsivitas Sentuh Mobile (`touch-action`) dan Aksesibilitas Elemen Interaktif

**Files:**
- Modify: `src/styles/styles.html`
- Modify: `src/views/view-split.html`
- Modify: `src/views/view-home.html`
- Create / Update: `tests/clickable-elements-touch-action.test.js`

- [ ] **Step 1: Tambahkan aturan CSS global `touch-action: manipulation` di `src/styles/styles.html`**

```css
  /* Optimasi responsivitas tap instan pada perangkat mobile tanpa delay 300ms */
  button, 
  [onclick], 
  [role="button"], 
  .cursor-pointer, 
  .touch-target {
    touch-action: manipulation !important;
    -webkit-tap-highlight-color: rgba(255, 152, 106, 0.2);
    cursor: pointer;
  }
```

- [ ] **Step 2: Tambahkan `role="button"` dan `tabindex="0"` pada stepper badge dan opsi cara hitung di `src/views/view-split.html`**

Pastikan:
- `#wizard-badge-step-1` s/d `#wizard-badge-step-5` memiliki `role="button" tabindex="0"`
- Opsi `Pakai Struk` (`chooseWizardMethod('RECEIPT')`) dan `Hitung Manual` (`chooseWizardMethod('MANUAL')`) memiliki `role="button" tabindex="0"`
- Tombol "Buka Panduan" di `src/views/view-home.html` memiliki kelas `cursor-pointer touch-target`

- [ ] **Step 3: Tambahkan tes unit untuk aturan touch-action dan aksesibilitas elemen interaktif**

Tulis pengujian di `tests/clickable-elements-touch-action.test.js` yang memverifikasi:
- CSS mengandung aturan `touch-action: manipulation` untuk `[onclick]` dan `[role="button"]`
- `view-split.html` memiliki `role="button"` pada wizard badges dan chooseWizardMethod cards
- `view-home.html` memiliki tombol Buka Panduan yang memanggil `UI.toggleGuideSlider()`

- [ ] **Step 4: Jalankan seluruh suite tes unit**

Run: `npm test`
Expected: Seluruh 58+ tests passing.

---

### Task 4: Deployment & Verifikasi Produksi

**Files:**
- Deploy ke Google Apps Script: `clasp push -f`
- Buat versi rilis baru: `clasp deploy`

- [ ] **Step 1: Push kode terverifikasi ke Google Apps Script**

Run: `npx clasp push -f`
Expected: Manifest and files pushed successfully.

- [ ] **Step 2: Deploy versi baru dan update deployment produksi**

Run: `npx clasp deploy -d "Fix unclickable items: window.UI script lifecycle & touch manipulation"`
Update deployment ID: `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy` ke versi terbaru.

- [ ] **Step 3: Verifikasi deployment status**

Run: `npx clasp deployments`
Expected: Deployment aktif pada versi baru.
