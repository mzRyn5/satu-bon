# Implementation Plan: Alur 5-Langkah Split Bill ala GoPay untuk Satu Bon

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengimplementasikan alur 5-langkah pembuatan tagihan patungan (split bill) persis seperti alur GoPay:
1. Pilih cara menghitung tagihan (Struk vs Manual).
2. Jika memakai struk, foto struk lalu periksa nominal yang terbaca. Jika manual, isi nominal dan informasi tagihan.
3. Pilih teman yang ikut patungan.
4. Pilih Bagi rata atau Tentukan nominal untuk mengatur bagian tiap orang.
5. Periksa tagihan, lalu kirim permintaan (dan bagikan ke WhatsApp).

**Architecture:** Frontend wizard terpandu (vanilla JS + Tailwind CSS) pada `src/views/view-split.html` dan `src/scripts/scripts-split.html`, backend `ExpenseService.js` untuk pemrosesan transaksi dan parsing struk, integrasi WhatsApp share di `src/scripts/scripts-expenses.html`.

**Tech Stack:** Vanilla JavaScript, HTML5 Canvas Image Compression, Tailwind CSS, Google Apps Script, Node.js Test Suite.

## Global Constraints
- Seluruh 42 unit test yang ada saat ini harus tetap PASS tanpa regresi.
- Transaksi bon lama tetap kompatibel dan dapat dilihat/diedit tanpa kerusakan data.
- Pembagian rupiah harus selalu bulat dan 100% klop dengan total pengeluaran.
- Ramah layar kecil ponsel / PWA (360px) tanpa horizontal scrollbar yang tidak diinginkan.

---

### Task 1: Unit Test Suite untuk Alur 5-Langkah GoPay (TDD)

**Files:**
- Test: `tests/split-bill-gopay-flow.test.js`

- [ ] **Step 1: Tulis tes unit untuk perhitungan Bagi Rata dan Tentukan Nominal**
- [ ] **Step 2: Tulis tes unit untuk verifikasi data struk yang dapat diedit**
- [ ] **Step 3: Tulis tes unit untuk generator teks WhatsApp**
- [ ] **Step 4: Jalankan tes dan pastikan siap diuji**
- [ ] **Step 5: Commit tes suite**

---

### Task 2: Redesain Antarmuka Wizard 5-Langkah (`src/views/view-split.html`)

**Files:**
- Modify: `src/views/view-split.html`

- [ ] **Step 1: Buat indikator progres langkah (Step 1 sampai 5) di bagian atas**
- [ ] **Step 2: Implementasikan Tampilan Step 1 (Pilihan Cara Hitung: Struk vs Manual)**
- [ ] **Step 3: Implementasikan Tampilan Step 2A (Foto/Upload Struk & Form Periksa Nominal Terbaca)**
- [ ] **Step 4: Implementasikan Tampilan Step 2B (Input Manual: Judul & Nominal Tagihan)**
- [ ] **Step 5: Implementasikan Tampilan Step 3 (Pilih Teman Patungan: Terdaftar & Tamu)**
- [ ] **Step 6: Implementasikan Tampilan Step 4 (Pilih Bagi Rata vs Tentukan Nominal)**
- [ ] **Step 7: Implementasikan Tampilan Step 5 (Periksa Tagihan & Tombol Kirim Permintaan)**
- [ ] **Step 8: Tambahkan Dialog Sukses Pasca Kirim dengan Tombol "Bagikan ke WhatsApp"**

---

### Task 3: Mesin State Wizard & Handler Interaksi (`src/scripts/scripts-split.html`)

**Files:**
- Modify: `src/scripts/scripts-split.html`

- [ ] **Step 1: Inisialisasi state `_splitWizardState` dan logika navigasi antar langkah (`goToStep`)**
- [ ] **Step 2: Implementasikan kompresi foto kamera/galeri di client canvas & ekstraksi nominal struk**
- [ ] **Step 3: Implementasikan form verifikasi nominal struk yang dapat diedit oleh pengguna**
- [ ] **Step 4: Hubungkan checklist pemilihan teman patungan dengan indikator jumlah terpilih**
- [ ] **Step 5: Implementasikan logika kalkulasi Bagi Rata dan Tentukan Nominal secara realtime**
- [ ] **Step 6: Implementasikan ringkasan akhir Step 5 dan submit ke `ExpenseService.createExpense`**
- [ ] **Step 7: Implementasikan fungsi `generateWhatsAppShareText` dan pemicu tautan WhatsApp**

---

### Task 4: Integrasi WhatsApp Share pada Riwayat Bon (`src/scripts/scripts-expenses.html`)

**Files:**
- Modify: `src/scripts/scripts-expenses.html`

- [ ] **Step 1: Tambahkan tombol "Bagikan ke WhatsApp" di drawer rincian bon transaksi**
- [ ] **Step 2: Ambil nomor rekening pembayar dan format pesan secara dinamis**

---

### Task 5: Validasi, Pengujian, & Pemeriksaan Regresi

**Files:**
- Test: `tests/*.test.js`

- [ ] **Step 1: Jalankan `npm test` untuk memastikan semua tes unit lulus**
- [ ] **Step 2: Lakukan pengujian manual skenario Foto Struk dan Manual**
- [ ] **Step 3: Verifikasi tampilan di layar mobile (360px) dan desktop**
