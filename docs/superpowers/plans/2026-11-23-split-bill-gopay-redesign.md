# Rencana Desain & Implementasi: Split Bill ala GoPay untuk Satu Bon

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengadopsi pengalaman pengguna (*UX*) Split Bill GoPay ke dalam Satu Bon, mencakup 3 mode pembagian terpadu (Bagi Rata, Bagi Per Menu Item-First, Tentukan Nominal), antarmuka alokasi menu yang cepat, serta fitur Bagikan Tagihan ke WhatsApp lengkap dengan rekening pembayaran.

**Architecture:** Frontend vanilla JS + Tailwind CSS pada `src/views/view-split.html` dan `src/scripts/scripts-split.html` dirombak menjadi segmented mode-based wizard, dengan backend `ExpenseService.js` yang mendukung `EQUAL`, `ITEMIZED`, dan `CONFIRMED` split. Integrasi fitur berbagi ke WhatsApp langsung via URL encode schema `wa.me`.

**Tech Stack:** Google Apps Script, Vanilla JavaScript, Tailwind CSS, Lucide Icons, Node.js Test Runner.

## Global Constraints
- Tidak merusak kompatibilitas transaksi bon lama yang sudah ada di database.
- Tetap mendukung pengguna berakun dan tamu tanpa akun (*guest*).
- Kalkulasi pembagian rupiah harus selalu 100% klop dengan total pengeluaran tanpa selisih sen/pembulatan.
- Tampilan harus responsif dan nyaman digunakan di ponsel (PWA) maupun desktop.

---

### Task 1: Spesifikasi & Penyiapan Logika State 3 Mode Split Bill (TDD)

**Files:**
- Test: `tests/split-bill-modes.test.js`
- Modify: `src/scripts/scripts-split.html`

**Interfaces:**
- Consumes: `MathParser.calculateEqualSplit`, `MathParser.calculateRatioSplit`
- Produces: `UI.switchSplitMode(mode)`, `UI.calculateEqualSplitLive()`, `UI.calculateCustomAmountLive()`

- [ ] **Step 1: Write the failing unit tests for split mode calculations**
- [ ] **Step 2: Run tests to verify they fail**
- [ ] **Step 3: Implement calculation logic in scripts-split.html**
- [ ] **Step 4: Run tests to verify they pass**
- [ ] **Step 5: Commit**

---

### Task 2: Redesain Antarmuka Form Split Bill (`view-split.html`)

**Files:**
- Modify: `src/views/view-split.html`

- [ ] **Step 1: Tambahkan Segmented Switcher 3 Mode (Bagi Rata, Bagi Per Menu, Tentukan Nominal)**
- [ ] **Step 2: Buat Container UI Khusus Mode Bagi Rata**
- [ ] **Step 3: Buat Container UI Khusus Mode Tentukan Nominal**
- [ ] **Step 4: Perbarui Tampilan Mode Bagi Per Menu dengan Alokasi Item-First**
- [ ] **Step 5: Verifikasi tampilan responsif di mobile & desktop**

---

### Task 3: Implementasi Alokasi Menu Item-First ala GoPay

**Files:**
- Modify: `src/scripts/scripts-split.html`

- [ ] **Step 1: Buat fungsi render tombol penugasan teman langsung pada kartu menu kasir**
- [ ] **Step 2: Hubungkan pemilihan centang nama teman langsung ke pembagian porsi menu**
- [ ] **Step 3: Sinkronisasi kalkulasi pajak dan service proporsional**
- [ ] **Step 4: Verifikasi alur alokasi berjalan mulus tanpa dropdown bertingkat**

---

### Task 4: Fitur Bagikan ke WhatsApp & Modal Sukses Pasca Simpan

**Files:**
- Modify: `src/scripts/scripts-split.html`
- Modify: `src/scripts/scripts-expenses.html`
- Modify: `src/modals/modal-share-expense.html` atau dialog sukses di `view-split.html`

- [ ] **Step 1: Buat generator format pesan WhatsApp yang memuat rincian nama, porsi, nominal, dan nomor rekening**
- [ ] **Step 2: Tampilkan modal sukses setelah bon tersimpan dengan tombol "Bagikan ke WhatsApp"**
- [ ] **Step 3: Tambahkan tombol "Bagikan ke WhatsApp" pada drawer detail bon di riwayat transaksi**
- [ ] **Step 4: Uji tautan `https://wa.me/?text=...` dengan encoded parameters**

---

### Task 5: Validasi Menyeluruh & Integrasi E2E

**Files:**
- Test: `tests/*.test.js`

- [ ] **Step 1: Jalankan seluruh test suite (`npm test`)**
- [ ] **Step 2: Verifikasi backward-compatibility terhadap bon lama**
- [ ] **Step 3: Lakukan uji skenario pengguna lengkap di simulator / dev environment**
