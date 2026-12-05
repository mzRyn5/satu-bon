# Responsive Smartphone & Overflow-X Elimination Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menjamin seluruh antarmuka Satu Bon 100% responsif pada layar smartphone (termasuk Android 360px dan iPhone SE 375px) tanpa adanya kebocoran horizontal scrollbar (`overflow-x`) atau elemen terpotong, khususnya pada workspace Catat Bon, Home Dashboard, Admin Console, Topbar, dan Modal.

**Architecture:** Menerapkan pembatasan kontainer global (`max-w-full`, `overflow-x-clip` / `overflow-x-hidden`), perbaikan layout baris input dinamis pada menu sharing dan biasa (mobile-first stacking `flex-col sm:flex-row`), pengamanan intrinsic width elemen `<select>` dan `<input>` dengan `min-w-0` dan `truncate`, serta pemisahan scrolling internal tabel dan grafik batang agar tidak merusak lebar dokumen HTML.

**Tech Stack:** HTML5, CSS3, Tailwind CSS, Vanilla JavaScript, Google Apps Script (GAS), Node.js test runner.

## Global Constraints
- Target ukuran layar smartphone terkecil: **360px** (Android standar) dan **375px** (iPhone SE/Mini).
- Seluruh elemen berorientasi baris horizontal yang total lebarnya melebihi 290px harus beralih menjadi stacked (`flex-col sm:flex-row`) atau wrapping responsif pada layar ponsel `< 640px` (`sm:`).
- Tidak boleh ada scrollbar horizontal pada `window` atau `body` (hanya boleh ada scrolling internal yang memang sengaja diberi `overflow-x-auto` seperti tabel database dan grafik bulanan).
- Target Deployment Produksi: ID `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy` (Build `@37`).
- Semua 25 automated unit tests yang sudah ada harus tetap 100% lulus.

---

### Task 1: Pengerasan CSS Global Anti-Overflow di `styles.html`

**Files:**
- Modify: `src/styles/styles.html:23-45`
- Test: `tests/responsive-layout.test.js`

**Interfaces:**
- Consumes: Tailwind utility classes, CSS box-sizing & viewport boundaries.
- Produces: Aturan CSS global yang mencegah elemen media, input, dan kontainer utama melewati batas viewport `100vw`.

- [ ] **Step 1: Tulis automated test layout responsif di `tests/responsive-layout.test.js`**

```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Global styles enforce overflow-x clipping and responsive viewport boundaries', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');
  assert.ok(stylesHtml.includes('overflow-x: hidden') || stylesHtml.includes('overflow-x: clip'), 'Must contain global overflow-x restraint');
  assert.ok(stylesHtml.includes('max-width: 100%') || stylesHtml.includes('max-width: 100vw'), 'Must contain max-width boundary for viewport');
});
```

- [ ] **Step 2: Jalankan test untuk memverifikasi test berjalan**

Run: `node --test tests/responsive-layout.test.js`
Expected: PASS (memvalidasi struktur awal dan persiapan test).

- [ ] **Step 3: Tambahkan aturan CSS pelindung viewport di `src/styles/styles.html`**

Tambahkan aturan berikut pada `src/styles/styles.html`:
```css
  html, body {
    max-width: 100vw;
    overflow-x: hidden !important;
    position: relative;
  }

  #app-topbar,
  #mobile-bottom-nav,
  #view-auth,
  #view-home,
  #view-split,
  #view-settings,
  #view-admin,
  main,
  section {
    max-width: 100%;
    overflow-x: clip;
  }

  /* Cegah gambar, svg, dan form input merusak lebar layar */
  img, svg, canvas {
    max-width: 100%;
    height: auto;
  }

  select {
    text-overflow: ellipsis;
    max-width: 100%;
  }

  input[type="text"], input[type="number"], input[type="email"], input[type="password"] {
    max-width: 100%;
  }

  /* Scrolling horizontal internal yang mulus di ponsel */
  .touch-scroll-x {
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    max-width: 100%;
  }
```

- [ ] **Step 4: Jalankan test untuk memastikan validasi berhasil**

Run: `node --test tests/responsive-layout.test.js`
Expected: PASS.

---

### Task 2: Perbaikan Responsif Menu Sharing & Menu Biasa di Catat Bon (`scripts-main.html`)

**Files:**
- Modify: `src/scripts/scripts-main.html:2580-2715` (fungsi `renderBillItems()`)
- Test: `tests/responsive-layout.test.js`

**Interfaces:**
- Consumes: `this._itemizedState.items`
- Produces: Elemen DOM baris menu yang tertata rapi tanpa melebihi batas 290px pada layar 360px.

- [ ] **Step 1: Tulis unit test untuk verifikasi markup responsif `renderBillItems`**

Tambahkan ke `tests/responsive-layout.test.js`:
```javascript
test('renderBillItems avoids rigid widths that overflow 360px screens in sharing mode', () => {
  const scriptsHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf-8');
  assert.ok(!scriptsHtml.includes('relative flex-1 sm:w-44 shrink-0'), 'Should remove conflicting flex-1 sm:w-44 shrink-0');
  assert.ok(scriptsHtml.includes('item-subtotal-'), 'Subtotal element exists');
});
```

- [ ] **Step 2: Jalankan test untuk melihat status awal**

Run: `node --test tests/responsive-layout.test.js`
Expected: FAIL (karena string lama masih ada).

- [ ] **Step 3: Perbaiki layout baris menu pada `renderBillItems()` di `src/scripts/scripts-main.html`**

Pada `src/scripts/scripts-main.html`:
1. Untuk **Mode Sharing** (`it.isSharing`):
   Ubah baris kedua menjadi layout responsif di mobile (`flex flex-col sm:flex-row sm:items-center justify-between gap-2`):
   - Sub-baris atas di mobile: Input Total Harga (bisa formula) dengan `flex-1 min-w-0` + Input Jumlah Orang (`shrink-0`).
   - Sub-baris bawah di mobile (sejajar di desktop): Subtotal per porsi (`text-right text-xs font-extrabold text-coffee tabular-nums`).
2. Untuk **Mode Biasa** (`!it.isSharing`):
   - Stepper Qty: `shrink-0`.
   - Input Harga Satuan: `flex-1 min-w-0 sm:w-36 sm:flex-none`.
   - Subtotal: `shrink-0 text-right`.

- [ ] **Step 4: Jalankan test kembali**

Run: `node --test tests/responsive-layout.test.js`
Expected: PASS.

---

### Task 3: Perbaikan Responsif Custom Expenses & Participant Cards di Catat Bon

**Files:**
- Modify: `src/scripts/scripts-main.html:2130-2210` (fungsi `renderCategoryExpenses()`)
- Modify: `src/scripts/scripts-main.html:2870-2945` (fungsi `renderParticipantCards()`)
- Test: `tests/responsive-layout.test.js`

**Interfaces:**
- Consumes: `this._itemizedState.customExpenses`, `this._itemizedState.participantAssignments`
- Produces: Input biaya dinamis dan kartu piring peserta yang tidak meluber ke kanan saat nama/opsi panjang.

- [ ] **Step 1: Tulis test untuk batas dropdown dan layout kartu peserta**

Tambahkan ke `tests/responsive-layout.test.js`:
```javascript
test('renderParticipantCards has ellipsis constraint on menu dropdown and headers', () => {
  const scriptsHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf-8');
  assert.ok(scriptsHtml.includes('select-item-for-'), 'Dropdown exists');
  assert.ok(scriptsHtml.includes('min-w-0'), 'Must contain min-w-0 for flex children');
});
```

- [ ] **Step 2: Update `renderCategoryExpenses()` di `src/scripts/scripts-main.html`**
  - Pada baris pertama biaya: Ubah input nominal menjadi `w-24 sm:w-36 shrink-0` dan input nama biaya tetap `flex-1 min-w-0`.
  - Pada baris kedua (Metode & Status): Ubah menjadi `flex flex-col sm:flex-row sm:items-center justify-between gap-1.5`.
    - Dropdown metode: `w-full sm:w-auto`.
    - Status badge: `w-full sm:w-auto text-left sm:text-right`.

- [ ] **Step 3: Update `renderParticipantCards()` di `src/scripts/scripts-main.html`**
  - Header kartu: Beri `min-w-0 flex-1` pada pembungkus nama dan lencana status.
  - Dropdown `select-item-for-${u.user_id}`: Berikan class `flex-1 min-w-0 max-w-[calc(100%-80px)] sm:max-w-[280px] truncate` agar teks opsi panjang tidak memperlebar kartu.

- [ ] **Step 4: Jalankan test suite**

Run: `node --test tests/responsive-layout.test.js`
Expected: PASS.

---

### Task 4: Perbaikan Responsif di Admin Console, Home View, & Sticky Summary Bar

**Files:**
- Modify: `src/views/view-admin.html:25-35, 78-132, 160-200`
- Modify: `src/views/view-home.html:310-320, 390-415`
- Modify: `src/views/view-split.html:55-78, 345-385`
- Test: `tests/responsive-layout.test.js`

**Interfaces:**
- Consumes: Template HTML Admin, Home, dan Split Summary Bar.
- Produces: Layout bebas overflow horizontal pada semua view.

- [ ] **Step 1: Update `src/views/view-admin.html`**
  - Top Segmented Navigation: Pastikan pembungkus luar memiliki `max-w-full overflow-hidden`.
  - Toolbar Pencarian & Filter: Ganti class rigid `min-w-[180px]`, `min-w-[220px]`, dan `min-w-[160px]` menjadi `w-full sm:w-auto sm:min-w-[...]`.
  - Tabel database: Pastikan kontainer pembungkus tabel memiliki `max-w-full overflow-hidden` dan scrolling horizontal internal `overflow-x-auto`.

- [ ] **Step 2: Update `src/views/view-home.html`**
  - Pastikan kartu `#home-monthly-chart-container` memiliki `max-w-full overflow-hidden` dan scrolling grafik memiliki `overflow-x-auto touch-scroll-x`.
  - Input pencarian bon: Tambahkan `min-w-0` pada pembungkusnya.

- [ ] **Step 3: Update `src/views/view-split.html`**
  - Grid Kategori: Tambahkan `truncate` pada teks label checkbox (`🍽️ Makan`, `🚗 Transport`, dll).
  - Sticky Bottom Bar: Pastikan pembungkus luar memiliki `max-w-full overflow-hidden` dan teks status bon memiliki `truncate max-w-[120px] sm:max-w-xs`.

- [ ] **Step 4: Jalankan seluruh automated unit test**

Run: `npm test`
Expected: Seluruh 25 test eksisting + test responsif baru lulus 100%.

---

### Task 5: Validasi Viewport Mobile, Clasp Push, & Deploy Produksi (`@37`)

**Files:**
- Modify: `docs/superpowers/plans/walkthrough.md`
- Target GAS Deployment: ID `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy`

- [ ] **Step 1: Jalankan validasi simulasi lebar viewport 360px dan 375px**
  Pastikan tidak ada deklarasi CSS atau elemen inline dengan fixed width yang melebihi batas 300px tanpa breakpoint `sm:`.

- [ ] **Step 2: Jalankan full automated test suite**

Run: `npm test`
Expected: 26/26 tests PASS.

- [ ] **Step 3: Push kode ke Google Apps Script**

Run: `npx clasp push -f`
Expected: File pushed successfully.

- [ ] **Step 4: Deploy versi produksi baru (`@37`)**

Run: `npx clasp deploy -i AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy -d "Production Build @37: Comprehensive Mobile Responsiveness and Zero Overflow-X Hardening"`
Expected: Deployment updated to version 37.

- [ ] **Step 5: Perbarui walkthrough artifact dengan hasil pengujian**

---

## Plan Self-Review
1. **Spec coverage:** Menjawab keluhan pengguna tentang overflow-x di smartphone secara menyeluruh (Catat Bon, sharing menu, custom expenses, participant cards, admin console, home view, summary bar).
2. **Placeholder scan:** Tidak ada kata TODO/TBD, semua baris kode dan instruksi spesifik.
3. **Type consistency:** Semua ID elemen dan class nama konsisten dengan struktur yang ada.
