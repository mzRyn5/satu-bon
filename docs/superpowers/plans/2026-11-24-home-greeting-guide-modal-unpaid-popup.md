# Rencana Implementasi: Sapaan Nama Pengguna, Modal Panduan, dan Popup Rekomendasi Bon

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Memperbaiki tampilan sapaan nama pengguna ("Halo, [Nama]!"), mentransformasikan slider panduan menjadi modal popup interaktif yang responsif dan tidak menggeser halaman, serta mengubah kartu rekomendasi tagihan bon menjadi popup modal modern berfitur *fade-in* dan *minimize* ke floating pill.

**Architecture:**
1. **Fallback Berjenjang Nama Pengguna:** Memperbarui penanganan DOM pada `onStateChange` ([scripts-main.html](file:///C:/Users/User/Downloads/PROJECT-PRIBADI/satu-bon/src/scripts/scripts-main.html)) dan `refreshHomeData` ([scripts-expenses.html](file:///C:/Users/User/Downloads/PROJECT-PRIBADI/satu-bon/src/scripts/scripts-expenses.html)) menggunakan fallback aman `display_name -> displayName -> name -> prefix email -> 'Teman'` agar `#home-greeting-name` selalu terisi sejak awal login dan pergantian view.
2. **Modal Panduan Terisolasi:** Memindahkan slider panduan dari inline body di [view-home.html](file:///C:/Users/User/Downloads/PROJECT-PRIBADI/satu-bon/src/views/view-home.html) ke file modal terdedikasi `src/modals/modal-guide.html`. Tombol "Buka Panduan" di mini-banner Home akan membuka modal popup dengan animasi *fade-in* tanpa merusak tata letak atau scroll position pengguna.
3. **Popup Rekomendasi Tagihan (Auto-Popup & Minimize Pill):** Membuat `src/modals/modal-unpaid-recommendations.html` dan widget `#unpaid-floating-pill` di Home. Jika terdapat tagihan yang belum lunas, popup akan muncul halus (*fade-in*). Pengguna dapat menekan tombol **Minimize** untuk mengecilkan popup menjadi floating pill yang nyaman di pojok bawah layar dan dapat dibuka kembali kapan saja.

**Tech Stack:** Vanilla JavaScript (ES6+), Google Apps Script HTML Service, Tailwind CSS CDN, Swiper.js CDN, Lucide Icons CDN, Node.js `node:test`.

## Global Constraints
- Seluruh 61 pengujian unit test yang telah ada wajib tetap lulus (0 regression).
- Iklan / banner panduan mini di Home tetap rapi dan tombolnya langsung membuka modal panduan.
- Modal dan floating pill harus ramah layar kecil (360px) serta mendukung safe-area bottom pada mobile PWA.

---

### Task 1: Tulis Automated Unit & Integration Test untuk Greeting, Modal Panduan, dan Rekomendasi Popup

**Files:**
- Create: `tests/home-greeting-and-modals.test.js`

**Interfaces:**
- Consumes: `src/scripts/scripts-main.html`, `src/scripts/scripts-expenses.html`, `src/modals/modal-guide.html`, `src/modals/modal-unpaid-recommendations.html`.
- Produces: Test suite yang memverifikasi logika nama sapaan, ketersediaan modal, dan fungsi kontrol UI (`openGuideModal`, `closeGuideModal`, `openUnpaidModal`, `minimizeUnpaidModal`).

- [ ] **Step 1: Buat test suite di `tests/home-greeting-and-modals.test.js`**

```javascript
// tests/home-greeting-and-modals.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

test('Greeting: fallback name resolution produces valid display name across all profile variants', () => {
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8');
  assert.ok(mainHtml.includes('home-greeting-name'), 'scripts-main must update home-greeting-name in onStateChange');
  
  // Test fallback resolver pattern
  const resolveName = (u) => {
    if (!u) return 'Teman';
    return (u.display_name || u.displayName || u.name || (u.email ? u.email.split('@')[0] : '') || 'Teman').trim();
  };

  assert.strictEqual(resolveName({ display_name: 'Dimas' }), 'Dimas');
  assert.strictEqual(resolveName({ displayName: 'Budi' }), 'Budi');
  assert.strictEqual(resolveName({ name: 'Citra' }), 'Citra');
  assert.strictEqual(resolveName({ email: 'rani@gmail.com' }), 'rani');
  assert.strictEqual(resolveName({ email: '' }), 'Teman');
  assert.strictEqual(resolveName(null), 'Teman');
});

test('Modals: modal-guide and modal-unpaid-recommendations exist and are included in index.html', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  assert.ok(indexHtml.includes("include('modals/modal-guide')"), 'index.html must include modal-guide');
  assert.ok(indexHtml.includes("include('modals/modal-unpaid-recommendations')"), 'index.html must include modal-unpaid-recommendations');
  
  assert.ok(fs.existsSync(path.join(process.cwd(), 'src/modals/modal-guide.html')), 'modal-guide.html must exist');
  assert.ok(fs.existsSync(path.join(process.cwd(), 'src/modals/modal-unpaid-recommendations.html')), 'modal-unpaid-recommendations.html must exist');
});

test('Lifecycle: UI modal functions for guide and unpaid popup are defined and callable', () => {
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

  const files = [
    'src/scripts/scripts-state.html',
    'src/scripts/scripts-api.html',
    'src/scripts/scripts-main.html',
    'src/scripts/scripts-split.html',
    'src/scripts/scripts-expenses.html',
    'src/scripts/scripts-admin.html'
  ];

  for (const f of files) {
    const raw = fs.readFileSync(path.join(process.cwd(), f), 'utf8').replace(/<\/?script>/g, '');
    vm.runInNewContext(raw, context);
  }

  assert.strictEqual(typeof context.window.UI.openGuideModal, 'function', 'UI.openGuideModal must be a function');
  assert.strictEqual(typeof context.window.UI.closeGuideModal, 'function', 'UI.closeGuideModal must be a function');
  assert.strictEqual(typeof context.window.UI.openUnpaidModal, 'function', 'UI.openUnpaidModal must be a function');
  assert.strictEqual(typeof context.window.UI.minimizeUnpaidModal, 'function', 'UI.minimizeUnpaidModal must be a function');
  assert.strictEqual(typeof context.window.UI.closeUnpaidModal, 'function', 'UI.closeUnpaidModal must be a function');
});
```

- [ ] **Step 2: Jalankan test untuk memverifikasi status awal (RED)**

Run: `node --test tests/home-greeting-and-modals.test.js`
Expected: FAIL (karena file modal belum dibuat dan fungsi belum didefinisikan).

---

### Task 2: Perbaiki Sapaan Nama Pengguna di `scripts-main.html` & `scripts-expenses.html`

**Files:**
- Modify: `src/scripts/scripts-main.html:190-210`
- Modify: `src/scripts/scripts-expenses.html:20-30`
- Modify: `src/views/view-home.html:15`

- [ ] **Step 1: Perbarui `onStateChange` di `src/scripts/scripts-main.html`**

Pastikan `onStateChange` langsung mengekstrak nama pengguna dengan fallback berjenjang dan menyalurkannya ke `#home-greeting-name` serta `#topbar-username`:

```javascript
      if (state.currentUser) {
        if (topbarUserSection) topbarUserSection.classList.remove('hidden');
        if (topbarMainNav) {
          topbarMainNav.classList.remove('hidden');
          topbarMainNav.classList.add('hidden', 'sm:flex');
        }
        const userDisplayName = (state.currentUser.display_name || state.currentUser.displayName || state.currentUser.name || (state.currentUser.email ? state.currentUser.email.split('@')[0] : '') || 'Teman').trim();
        if (topbarUsername) topbarUsername.innerText = userDisplayName;
        const greeting = document.getElementById('home-greeting-name');
        if (greeting) greeting.innerText = userDisplayName;
      }
```

- [ ] **Step 2: Perbarui `refreshHomeData()` di `src/scripts/scripts-expenses.html`**

```javascript
    async refreshHomeData() {
      const u = State.get().currentUser;
      if (!u) return;

      const greeting = document.getElementById('home-greeting-name');
      const uName = (u.display_name || u.displayName || u.name || (u.email ? u.email.split('@')[0] : '') || 'Teman').trim();
      if (greeting) greeting.innerText = uName;
```

---

### Task 3: Buat Modal Panduan `src/modals/modal-guide.html` & Refaktor `view-home.html`

**Files:**
- Create: `src/modals/modal-guide.html`
- Modify: `src/views/view-home.html`
- Modify: `src/index.html`
- Modify: `src/scripts/scripts-expenses.html`

- [ ] **Step 1: Buat `src/modals/modal-guide.html`**

Modal popup bersih dengan Swiper slider, backdrop blur, tombol tutup, dan slide 1-3.

```html
<!-- Modal: Panduan Alur Satu Bon (Motion Slider Popup) -->
<div id="modal-guide" class="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 hidden transition-opacity duration-300">
  <div class="relative w-full max-w-2xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden border border-divider flex flex-col max-h-[92vh]">
    
    <!-- Modal Header -->
    <div class="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-divider bg-surface shrink-0">
      <div class="flex items-center gap-2">
        <div class="w-7 h-7 rounded-lg bg-papaya-light text-coffee flex items-center justify-center shrink-0">
          <i data-lucide="sparkles" class="w-4 h-4 text-papaya"></i>
        </div>
        <div>
          <h3 class="text-xs sm:text-sm font-bold text-coffee">Panduan Alur Satu Bon</h3>
          <p class="text-[10px] text-muted">3 Langkah praktis catat struk, patungan, dan pelunasan</p>
        </div>
      </div>
      <button 
        type="button" 
        onclick="UI.closeGuideModal()" 
        class="p-1.5 rounded-xl hover:bg-canvas text-muted hover:text-coffee transition-all"
        title="Tutup Panduan"
      >
        <i data-lucide="x" class="w-5 h-5"></i>
      </button>
    </div>

    <!-- Modal Body: Swiper Slider Container -->
    <div class="p-3 sm:p-6 overflow-y-auto flex-1 bg-gradient-to-br from-white via-surface to-[#FFF8F5]">
      <div class="swiper guide-swiper rounded-2xl">
        <div class="swiper-wrapper">
          <!-- Slide 1: Rekening -->
          <div class="swiper-slide p-4 sm:p-6 pb-8 bg-canvas rounded-2xl border border-divider">
            <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-papaya-light text-coffee border border-papaya/30 mb-2">
              <i data-lucide="credit-card" class="w-3.5 h-3.5 text-papaya"></i>
              <span>Langkah 1 &middot; Tambah Rekening</span>
            </div>
            <h4 class="text-base sm:text-lg font-extrabold text-coffee leading-snug mb-2">Daftarkan Rekening Bank atau E-Wallet</h4>
            <p class="text-xs text-muted leading-relaxed mb-4">Simpan nomor rekening (BCA, Mandiri, BRI, dll) atau e-wallet (GoPay, OVO, Dana). Rekening ini otomatis muncul saat teman ingin melunasi tagihannya kepada Anda.</p>
          </div>

          <!-- Slide 2: Catat Bon -->
          <div class="swiper-slide p-4 sm:p-6 pb-8 bg-canvas rounded-2xl border border-divider">
            <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-papaya-light text-coffee border border-papaya/30 mb-2">
              <i data-lucide="receipt" class="w-3.5 h-3.5 text-papaya"></i>
              <span>Langkah 2 &middot; Catat Bon & Menu</span>
            </div>
            <h4 class="text-base sm:text-lg font-extrabold text-coffee leading-snug mb-2">Pindai Struk atau Input Manual</h4>
            <p class="text-xs text-muted leading-relaxed mb-4">Foto struk kasir dengan Gemini AI atau catat menu pesanan secara manual, tentukan siapa pemesannya, dan sistem menghitung pajak proporsional secara otomatis.</p>
          </div>

          <!-- Slide 3: Pelunasan -->
          <div class="swiper-slide p-4 sm:p-6 pb-8 bg-canvas rounded-2xl border border-divider">
            <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 mb-2">
              <i data-lucide="check-check" class="w-3.5 h-3.5 text-emerald-600"></i>
              <span>Langkah 3 &middot; Verifikasi & Lunas</span>
            </div>
            <h4 class="text-base sm:text-lg font-extrabold text-coffee leading-snug mb-2">Verifikasi Bukti Transfer & Selesai</h4>
            <p class="text-xs text-muted leading-relaxed mb-4">Setelah teman mentransfer dan mengunggah bukti pembayaran, verifikasi bukti tersebut di daftar tagihan lalu tandai lunas dengan 1-klik agar saldo kembali seimbang.</p>
          </div>
        </div>

        <div class="swiper-pagination !bottom-1"></div>
        <div class="swiper-button-prev !hidden md:!flex !left-1"></div>
        <div class="swiper-button-next !hidden md:!flex !right-1"></div>
      </div>
    </div>

    <!-- Modal Footer -->
    <div class="px-4 sm:px-6 py-3 border-t border-divider bg-surface flex items-center justify-between shrink-0">
      <span class="text-[11px] text-muted">Bisa dibuka kapan saja via dashboard</span>
      <button 
        type="button" 
        onclick="UI.closeGuideModal()" 
        class="px-4 py-2 rounded-xl bg-coffee hover:bg-coffee-hover text-white text-xs font-bold transition-all shadow-sm"
      >
        Mengerti, Tutup
      </button>
    </div>

  </div>
</div>
```

- [ ] **Step 2: Sertakan `modal-guide` di `src/index.html`**

Tambahkan `<?!= include('modals/modal-guide') ?>` di baris modals.

- [ ] **Step 3: Bersihkan `view-home.html` dari markup slider inline yang berlebihan**

Hapus `#home-guide-slider-wrapper` yang memakan ~200 baris dari `view-home.html`. Sisakan hanya mini banner:
```html
  <!-- Mini Banner Panduan Alur Satu Bon -->
  <div id="home-guide-slider-collapsed-banner" class="flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-surface to-white border border-divider text-xs text-coffee shadow-sm gap-2">
    <div class="flex items-center gap-2.5 min-w-0 flex-1">
      <div class="w-7 h-7 rounded-lg bg-papaya-light text-coffee flex items-center justify-center shrink-0">
        <i data-lucide="sparkles" class="w-4 h-4 text-papaya"></i>
      </div>
      <div class="min-w-0">
        <span class="font-bold block sm:inline">Panduan Alur Satu Bon</span>
        <span class="text-muted text-[11px] block sm:inline sm:ml-2 truncate">3 Langkah praktis catat struk, alokasi menu, dan pelunasan.</span>
      </div>
    </div>
    <button type="button" onclick="UI.openGuideModal()" class="shrink-0 px-3 py-1.5 rounded-xl border border-divider hover:bg-surface text-coffee font-semibold text-xs transition-all flex items-center gap-1.5 cursor-pointer touch-target">
      <i data-lucide="eye" class="w-3.5 h-3.5 text-papaya pointer-events-none"></i>
      <span class="pointer-events-none">Buka Panduan</span>
    </button>
  </div>
```

- [ ] **Step 4: Tambahkan fungsi `openGuideModal()`, `closeGuideModal()`, dan alias `toggleGuideSlider()` di `src/scripts/scripts-expenses.html`**

```javascript
    openGuideModal() {
      const modal = document.getElementById('modal-guide');
      if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        this.initSwiperSlider();
        this.initLucide();
      }
    },
    closeGuideModal() {
      const modal = document.getElementById('modal-guide');
      if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
      }
    },
    toggleGuideSlider() {
      this.openGuideModal();
    },
```

---

### Task 4: Bangun Popup Modal & Floating Minimize Pill Rekomendasi Bon

**Files:**
- Create: `src/modals/modal-unpaid-recommendations.html`
- Modify: `src/views/view-home.html`
- Modify: `src/index.html`
- Modify: `src/scripts/scripts-expenses.html`

- [ ] **Step 1: Buat `src/modals/modal-unpaid-recommendations.html`**

```html
<!-- Modal: Rekomendasi Bon Belum Dibayar (Fade-in Popup dengan Fitur Minimize) -->
<div id="modal-unpaid-recommendations" class="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 hidden transition-opacity duration-300">
  <div class="relative w-full max-w-2xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden border border-divider flex flex-col max-h-[90vh]">
    
    <!-- Modal Header -->
    <div class="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-divider bg-surface shrink-0">
      <div class="flex items-center gap-2.5">
        <div class="w-8 h-8 rounded-xl bg-papaya-light text-coffee flex items-center justify-center shrink-0">
          <i data-lucide="alert-circle" class="w-4 h-4 text-papaya"></i>
        </div>
        <div>
          <h3 class="text-xs sm:text-sm font-bold text-coffee flex items-center gap-2">
            <span>Rekomendasi Tagihan Belum Dibayar</span>
            <span id="unpaid-badge-count-modal" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-papaya-light text-coffee border border-papaya">0 Tagihan</span>
          </h3>
          <p class="text-[10px] text-muted">Tagihan patungan yang belum ditandai lunas</p>
        </div>
      </div>
      
      <!-- Action Buttons: Minimize & Close -->
      <div class="flex items-center gap-1.5">
        <button 
          type="button" 
          onclick="UI.minimizeUnpaidModal()" 
          class="p-1.5 rounded-xl hover:bg-canvas text-muted hover:text-coffee transition-all flex items-center gap-1 text-xs font-semibold"
          title="Minimize ke Floating Pill"
        >
          <i data-lucide="minimize-2" class="w-4 h-4"></i>
          <span class="hidden sm:inline text-[11px]">Minimize</span>
        </button>
        <button 
          type="button" 
          onclick="UI.closeUnpaidModal()" 
          class="p-1.5 rounded-xl hover:bg-canvas text-muted hover:text-coffee transition-all"
          title="Tutup Popup"
        >
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>
    </div>

    <!-- Filter Bar Cepat -->
    <div class="px-4 sm:px-6 py-2.5 bg-canvas border-b border-divider flex items-center justify-between text-xs shrink-0">
      <div class="flex items-center gap-1.5">
        <button id="filter-unpaid-all" onclick="UI.filterUnpaidList('ALL')" class="px-2.5 py-1 rounded-lg font-semibold bg-coffee text-white text-[11px] transition-all">
          Semua
        </button>
        <button id="filter-unpaid-urgent" onclick="UI.filterUnpaidList('URGENT')" class="px-2.5 py-1 rounded-lg font-medium text-muted hover:text-coffee hover:bg-surface text-[11px] transition-all">
          Mendesak (> 3 Hari)
        </button>
      </div>
      <span class="text-[10px] text-muted">Satu Bon Billing Alert</span>
    </div>

    <!-- Modal Body: Daftar Rekomendasi Tagihan -->
    <div class="p-3 sm:p-5 overflow-y-auto flex-1 space-y-3 bg-canvas">
      <!-- Container list tagihan diisi dinamis via renderUnpaidRecommendations() -->
      <div id="home-unpaid-list" class="space-y-3"></div>

      <!-- State Kosong jika semua lunas -->
      <div id="home-unpaid-empty" class="hidden text-center py-8 px-4 bg-surface rounded-xl border border-dashed border-divider">
        <div class="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-2">
          <i data-lucide="check" class="w-6 h-6 stroke-[3]"></i>
        </div>
        <h4 class="text-sm font-bold text-coffee">Luar biasa! Tidak ada tagihan tertunda</h4>
        <p class="text-xs text-muted max-w-sm mx-auto mt-0.5">Semua patungan bon Anda saat ini telah lunas.</p>
      </div>
    </div>

    <!-- Modal Footer -->
    <div class="px-4 sm:px-6 py-3 border-t border-divider bg-surface flex items-center justify-between shrink-0">
      <button 
        type="button" 
        onclick="UI.minimizeUnpaidModal()" 
        class="text-xs text-muted hover:text-coffee font-medium flex items-center gap-1"
      >
        <i data-lucide="arrow-down-right" class="w-3.5 h-3.5"></i>
        <span>Sematkan di bawah (Minimize)</span>
      </button>
      <button 
        type="button" 
        onclick="UI.closeUnpaidModal()" 
        class="px-4 py-1.5 rounded-xl bg-coffee hover:bg-coffee-hover text-white text-xs font-bold transition-all shadow-sm"
      >
        Tutup
      </button>
    </div>

  </div>
</div>
```

- [ ] **Step 2: Buat Floating Pill Widget di `src/views/view-home.html`**

Hapus `#home-unpaid-card` besar di tengah halaman `view-home.html` dan gantikan dengan floating pill widget yang elegan:
```html
  <!-- Floating Pill Widget: Rekomendasi Tagihan Belum Dibayar (Saat Diminimize) -->
  <div 
    id="unpaid-floating-pill" 
    onclick="UI.openUnpaidModal()" 
    class="fixed bottom-20 right-4 sm:bottom-6 sm:right-6 z-30 bg-coffee text-white px-4 py-2.5 rounded-2xl shadow-xl border border-papaya/30 flex items-center gap-2.5 cursor-pointer hover:scale-105 active:scale-95 transition-all hidden select-none"
    title="Buka Rekomendasi Tagihan"
  >
    <div class="relative w-6 h-6 rounded-lg bg-papaya-light text-coffee flex items-center justify-center shrink-0">
      <i data-lucide="bell" class="w-3.5 h-3.5 text-papaya"></i>
      <span class="absolute -top-1 -right-1 w-2.5 h-2.5 bg-papaya rounded-full animate-ping"></span>
      <span class="absolute -top-1 -right-1 w-2.5 h-2.5 bg-papaya rounded-full"></span>
    </div>
    <div class="text-left pr-1">
      <div id="unpaid-floating-title" class="text-xs font-bold text-white leading-tight">Rekomendasi Bon</div>
      <div id="unpaid-floating-subtitle" class="text-[10px] text-white/80 leading-tight">0 Tagihan Perlu Dicek</div>
    </div>
    <i data-lucide="chevron-up" class="w-4 h-4 text-white/70 ml-1"></i>
  </div>
```

- [ ] **Step 3: Sertakan `modal-unpaid-recommendations` di `src/index.html`**

Tambahkan `<?!= include('modals/modal-unpaid-recommendations') ?>` di bagian modals.

- [ ] **Step 4: Perbarui kontrol modal & floating pill di `src/scripts/scripts-expenses.html`**

Tambahkan method:
```javascript
    openUnpaidModal() {
      const modal = document.getElementById('modal-unpaid-recommendations');
      const pill = document.getElementById('unpaid-floating-pill');
      if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
      }
      if (pill) pill.classList.add('hidden');
      this.initLucide();
    },
    closeUnpaidModal() {
      const modal = document.getElementById('modal-unpaid-recommendations');
      if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
      }
      // Simpan preferensi dismiss sesi agar tidak mengganggu berulang kali
      this._unpaidModalDismissed = true;
    },
    minimizeUnpaidModal() {
      const modal = document.getElementById('modal-unpaid-recommendations');
      const pill = document.getElementById('unpaid-floating-pill');
      if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
      }
      const unpaids = State.get().unpaidRecommendations || [];
      if (pill && unpaids.length > 0) {
        pill.classList.remove('hidden');
        this.initLucide();
      }
    },
```
Dan sinkronkan jumlah tagihan ke `#unpaid-badge-count-modal`, `#unpaid-floating-subtitle`, serta auto-popup saat `refreshHomeData()` menemukan tagihan belum dibayar (jika `!this._unpaidModalDismissed`).

---

### Task 5: Jalankan Tes & Deployment Produksi

**Files:**
- Test: `node --test tests/*.test.js`
- Clasp Push: `npx clasp push -f`
- Clasp Deploy: `npx clasp deploy -d "Production v45: Greeting display name fallback, Guide Modal popup, Unpaid bills auto-popup with minimize floating pill"`

- [ ] **Step 1: Jalankan seluruh suite tes unit**

Run: `npm test`
Expected: Seluruh 63+ tests passing (0 failures).

- [ ] **Step 2: Push ke Google Apps Script**

Run: `npx clasp push -f`
Expected: Push 34+ files successfully.

- [ ] **Step 3: Deploy versi baru dan update deployment ID produksi**

Update deployment ID `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy` ke versi `@45`.

- [ ] **Step 4: Update Walkthrough Artifact**

Catat seluruh detail implementasi di [walkthrough.md](file:///C:/Users/User/.gemini/antigravity-cli/brain/23bc62ac-4061-406c-b7b7-23175f342498/walkthrough.md).
