# Implementation Plan: Split Bill ala GoPay (Sederhana, Bersih, & Cepat)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengganti tampilan dan flow split bill menjadi wizard 5-langkah GoPay yang bersih & cepat:
- Mode manual hanya 2 kategori: 🍽️ Makan & Minum atau 📦 Biaya Lainnya.
- Mempertahankan engine custom biaya yang sudah benar: masukkan formula/harga, pilih pembagian (Bagi rata / Tentukan nominal), sistem otomatis menghitung.
- Membuang semua subtitle/deskripsi yang tidak perlu.
- Integrasi OCR Foto Struk via Gemini AI Vision & tombol Bagikan ke WhatsApp.

**Architecture:** Frontend vanilla JS + Tailwind CSS wizard (`src/views/view-split.html` & `src/scripts/scripts-split.html`), backend Google Apps Script dengan integrasi Google Gemini 1.5 Flash Vision OCR di `src/services/ExpenseService.js`, penyimpanan foto struk ke Google Drive, serta generator tautan WhatsApp di `src/scripts/scripts-expenses.html`.

**Tech Stack:** Vanilla JavaScript, HTML5 Canvas Image Compression, Tailwind CSS, Google Apps Script, Gemini 1.5 Flash API, Google Drive API, Node.js Test Runner.

## Global Constraints
- Seluruh 42 unit test yang ada saat ini harus tetap PASS tanpa regresi.
- Transaksi bon lama di database Google Sheets tetap kompatibel dan tidak rusak.
- Mesin evaluasi formula matematika (`UI.evaluateMathInput`) dan custom expenses (`ALL` vs `CUSTOM`) tetap dipertahankan.
- UI bersih, tanpa subtitle teks panjang, dan bebas overflow di layar ponsel 360px.

---

### Task 1: Unit Test Suite untuk Alur GoPay yang Disederhanakan (TDD)

**Files:**
- Test: `tests/split-bill-gopay-flow.test.js`

- [ ] **Step 1: Tulis tes unit kalkulasi Bagi Rata dengan formula matematika**
- [ ] **Step 2: Tulis tes unit kalkulasi Custom Biaya (Biaya Lainnya: ALL & CUSTOM)**
- [ ] **Step 3: Tulis tes unit generator pesan WhatsApp lengkap dengan rekening**
- [ ] **Step 4: Tulis tes unit verifikasi tidak adanya subtitle berlebih di view-split**
- [ ] **Step 5: Jalankan tes awal dan pastikan siap diuji**
- [ ] **Step 6: Commit test suite**

---

### Task 2: Backend Gemini AI Vision OCR & Penyimpanan Struk ke Drive

**Files:**
- Modify: `src/core/Config.js`
- Modify: `src/services/ExpenseService.js`
- Test: `tests/split-bill-gopay-flow.test.js`

- [ ] **Step 1: Tambahkan konstanta `GEMINI_API_KEY` pada `CONFIG.PROPERTIES`**
- [ ] **Step 2: Implementasikan `ExpenseService.parseReceiptWithGemini(base64Image, mimeType)`**
- [ ] **Step 3: Modifikasi `createExpense` agar otomatis menyimpan berkas foto struk ke Google Drive jika ada**
- [ ] **Step 4: Jalankan tes backend untuk verifikasi**
- [ ] **Step 5: Commit perubahan backend**

---

### Task 3: Redesain Tampilan Wizard & Pembersihan Subtitle (`src/views/view-split.html`)

**Files:**
- Modify: `src/views/view-split.html`

- [ ] **Step 1: Hapus seluruh subtitle/paragraf teks penjelas yang tidak perlu**
- [ ] **Step 2: Implementasikan Stepper Wizard 5 Langkah Ringkas**
- [ ] **Step 3: Implementasikan Step 1: Pilihan Cara Hitung (Pakai Struk vs Hitung Manual)**
- [ ] **Step 4: Implementasikan Step 2A: Kamera / Upload Struk & Form Periksa Nominal Terbaca**
- [ ] **Step 5: Implementasikan Step 2B: Form Manual 2 Kategori (Makan & Minum vs Biaya Lainnya) dengan input formula harga**
- [ ] **Step 6: Implementasikan Step 3: Pilih Pembayar & Checklist Teman Patungan**
- [ ] **Step 7: Implementasikan Step 4: Atur Pembagian (Bagi Rata vs Tentukan Nominal) dengan kalkulasi realtime**
- [ ] **Step 8: Implementasikan Step 5: Ringkasan Tagihan & Tombol Kirim Permintaan**
- [ ] **Step 9: Implementasikan Modal Sukses dengan Tombol "Bagikan ke WhatsApp"**
- [ ] **Step 10: Commit perubahan view**

---

### Task 4: Mesin Wizard & Kalkulasi Realtime Frontend (`src/scripts/scripts-split.html`)

**Files:**
- Modify: `src/scripts/scripts-split.html`

- [ ] **Step 1: Implementasikan navigasi state wizard `goToStep(1..5)`**
- [ ] **Step 2: Implementasikan kompresi foto struk di Canvas sebelum upload**
- [ ] **Step 3: Pertahankan & rapikan mesin custom biaya dan formula input matematika**
- [ ] **Step 4: Implementasikan kalkulasi live otomatis saat formula/harga diinput**
- [ ] **Step 5: Hubungkan aksi simpan ke `ExpenseService.createExpense`**
- [ ] **Step 6: Implementasikan fungsi pembuatan teks WhatsApp (`generateWhatsAppShareText`)**
- [ ] **Step 7: Commit perubahan script split**

---

### Task 5: Integrasi Tombol WhatsApp di Drawer Detail Bon (`src/scripts/scripts-expenses.html`)

**Files:**
- Modify: `src/scripts/scripts-expenses.html`

- [ ] **Step 1: Tambahkan tombol "Bagikan ke WhatsApp" di drawer rincian bon transaksi**
- [ ] **Step 2: Commit perubahan script expenses**

---

### Task 6: Verifikasi Menyeluruh & Uji Regresi

**Files:**
- Test: `tests/*.test.js`

- [ ] **Step 1: Jalankan seluruh suite tes unit (`npm test`)**
- [ ] **Step 2: Lakukan pengujian manual skenario Manual (Makan vs Biaya Lainnya) dan Struk**
- [ ] **Step 3: Pastikan viewport ponsel 360px bersih dan responsif**
- [ ] **Step 4: Buat walkthrough artifact untuk mendokumentasikan hasil**
