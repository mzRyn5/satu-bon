# Tech Stack dan Arsitektur — Satu Bon

**Versi:** 0.2  
**Status:** Rancangan menuju rilis publik  
**Keputusan utama:** Google Apps Script tetap menjadi backend aplikasi dan tempat aturan bisnis dijalankan. Google Sheets tidak digunakan sebagai database transaksi untuk rilis publik.

## 1. Ringkasan keputusan

Satu Bon dirancang sebagai aplikasi web publik dengan satu codebase backend modular (modular monolith). Apps Script tetap menjalankan use case dan aturan domain. Layanan Google Cloud di sekelilingnya menangani hosting frontend, autentikasi, pembatasan trafik, database transaksional, dan penyimpanan berkas.

| Area | Keputusan untuk rilis publik |
|---|---|
| UI/PWA | Frontend TypeScript disajikan melalui Firebase Hosting atau hosting HTTPS setara yang mendukung manifest dan service worker |
| Identitas pengguna | Firebase Authentication; Google Sign-In dapat diaktifkan sebagai metode login |
| Pintu masuk API | Cloud Run sebagai API gateway/facade untuk verifikasi token, rate limiting, validasi request, dan pencatatan request ID |
| Backend aplikasi | Google Apps Script V8; TypeScript dikompilasi ke JavaScript sebelum deploy |
| Database transaksi | PostgreSQL terkelola (Cloud SQL), diakses melalui adapter repository/API internal di Cloud Run |
| Foto profil dan bukti | Cloud Storage privat dengan URL upload/download sementara; metadata dan pemilik file disimpan di PostgreSQL |
| Cache | CacheService hanya untuk data turunan yang aman di-cache; bukan sumber kebenaran |
| Arsitektur | Modular monolith; tidak memecah domain menjadi microservices |

**Catatan kapasitas:** rancangan ini memperkuat autentikasi, database, dan pengelolaan trafik, tetapi Apps Script tetap mempunyai batas kuota, waktu eksekusi, dan kapasitas eksekusi bersamaan. Karena itu, desain ini cocok untuk rilis publik bertahap dengan pemantauan dan batas trafik. Apps Script tidak dapat diskalakan horizontal seperti layanan backend yang dikelola sendiri.

## 2. Arsitektur target

```mermaid
flowchart TD
  U[Browser / PWA] --> H[Firebase Hosting]
  U --> A[Firebase Authentication]
  U --> G[Cloud Run API Gateway]
  G -->|request tervalidasi dan ditandatangani| S[Apps Script: use case dan domain]
  S -->|repository API internal| D[Cloud Run Data API]
  D --> P[(Cloud SQL PostgreSQL)]
  G --> F[Cloud Storage privat]
  S --> L[Cloud Logging / Monitoring]
```

### Alur request

1. Pengguna membuka PWA dari hosting HTTPS dan login melalui Firebase Authentication.
2. Frontend mengirim Firebase ID token ke Cloud Run API Gateway melalui HTTPS.
3. Gateway memverifikasi token, menerapkan batas request per pengguna/IP, membuat request ID, lalu meneruskan perintah yang diizinkan ke Apps Script.
4. Gateway menandatangani request antarlayanan. Apps Script memeriksa tanda tangan, waktu request, request ID, skema payload, identitas, dan kewenangan pengguna sebelum menjalankan use case.
5. Use case di Apps Script memanggil repository API internal untuk membaca atau mengubah PostgreSQL. Operasi yang mengubah beberapa entitas dilakukan dalam satu transaksi database.
6. Akses foto dan bukti menggunakan URL sementara. File tetap privat dan pemeriksaan izin dilakukan sebelum URL diterbitkan.

Endpoint Apps Script yang dipanggil gateway harus menolak request tanpa tanda tangan yang valid. Tanda tangan harus memuat timestamp, request ID unik, dan hash body untuk mencegah replay. Terapkan rotasi secret serta batas request di gateway. Endpoint Apps Script tetap memiliki batas platform; trafik yang terlalu tinggi harus ditolak atau dibatasi di gateway.

## 3. Batas dan tanggung jawab komponen

### Frontend PWA

- Menangani tampilan, state UI, validasi dasar, dan pratinjau pembagian.
- Tidak menyimpan rahasia, keputusan akses, atau aturan saldo sebagai otoritas.
- Menyediakan manifest dan service worker dari origin HTTPS yang sama.
- Menyimpan token sesuai praktik SDK autentikasi; jangan menaruh token atau data sensitif di log.

### Cloud Run API Gateway

- Memverifikasi Firebase ID token dan status akun.
- Menolak request tanpa autentikasi, request terlalu besar, dan payload yang tidak sesuai skema.
- Menerapkan rate limit per pengguna dan alamat IP, batas ukuran upload, serta proteksi penyalahgunaan.
- Membuat request ID dan meneruskan hanya operasi yang diizinkan.
- Menyimpan secret pemanggilan Apps Script di Secret Manager dan mendukung rotasi.
- Tidak memuat aturan bisnis pembagian tagihan; aturan bisnis tetap berada di modul Apps Script.

### Apps Script

- Menjalankan use case dan aturan domain Satu Bon.
- Memvalidasi ulang identitas, keanggotaan grup, role, dan kepemilikan objek pada setiap operasi.
- Memanggil repository API internal untuk persistensi PostgreSQL.
- Tidak membuka fungsi repository atau utilitas internal sebagai entry point publik.
- Menggunakan LockService hanya untuk kebutuhan sinkronisasi lokal yang memang memerlukannya; konsistensi transaksi utama ditangani PostgreSQL.

### Cloud Run Data API dan PostgreSQL

- Menyediakan operasi data internal yang dibutuhkan repository Apps Script; tidak menerima panggilan langsung dari browser.
- Menggunakan koneksi Cloud SQL dan kredensial database dengan hak minimum.
- Menjalankan transaksi, constraint, foreign key, indeks, dan migrasi skema.
- Menggunakan pagination berbasis cursor untuk daftar data yang dapat bertambah.
- Tidak menjadikan saldo tersimpan sebagai sumber kebenaran. Saldo diturunkan dari transaksi expense, shares, dan reimbursements; ringkasan/cache boleh disimpan dengan mekanisme rekonsiliasi.

### Cloud Storage

- Bucket tidak mengizinkan akses publik.
- Foto profil dan bukti diunggah menggunakan URL bertanda tangan dengan masa berlaku singkat, tipe konten dan ukuran yang dibatasi.
- Simpan object key, pemilik, jenis file, ukuran, dan waktu unggah di PostgreSQL; hapus file saat penghapusan akun/data sesuai kebijakan retensi.
- Jangan menyimpan isi file di Google Sheets atau mengirim berkas besar melalui Apps Script.

## 4. Login dan otorisasi

- Firebase Authentication menjadi sumber identitas login. Backend menerima dan memverifikasi ID token melalui API Gateway; jangan mempercayai identitas atau role yang hanya dikirim frontend.
- Role aplikasi hanya dua: **Pengguna** dan **Super Admin**. Role ditetapkan dan diubah oleh backend melalui prosedur administrasi yang diaudit.
- Semua endpoint menerapkan pemeriksaan akses berbasis objek: pengguna hanya dapat membaca atau mengubah grup, anggota, pengeluaran, rekening, dan lampiran sesuai kewenangannya.
- Rekening `PUBLIC` tetap hanya terlihat kepada pengguna aplikasi yang login; rekening `PRIVATE` hanya kepada pemiliknya dan pihak yang secara eksplisit diizinkan.
- Akun Super Admin wajib memakai MFA, pembatasan akses administratif, dan audit log untuk setiap tindakan.
- Terapkan verifikasi email, pembatasan percobaan login, pemulihan akun, penonaktifan akun, dan penghapusan data pengguna.
- API Gateway memverifikasi token untuk setiap request. Apps Script juga menerima identitas yang sudah diverifikasi melalui payload bertanda tangan dan tetap memeriksa otorisasi domain.

## 5. Modul aplikasi

1. **Identity & Access** — konteks identitas, role, policy, pemeriksaan akses.
2. **Users & Bank Accounts** — profil, foto profil, rekening, dan visibilitas rekening.
3. **Groups** — pembuatan, pencarian, undangan, keanggotaan, dan arsip.
4. **Expenses** — pencatatan, perubahan, pembatalan, lampiran, dan riwayat.
5. **Splitting** — pembagian sama rata, formula terbatas, validasi, dan pembulatan.
6. **Reimbursements** — pencatatan pembayaran dan saldo.
7. **Notifications** — notifikasi dalam aplikasi dan status baca.
8. **Reporting** — pencarian, filter, ekspor, serta ringkasan.
9. **App Content** — banner dan panduan.
10. **Administration** — tindakan Super Admin dan audit log.
11. **Shared Kernel** — ID, nominal, waktu, error terstruktur, validator, dan helper umum.

Arah dependensi: Presentation → Gateway → Application → Domain. Infrastructure mengimplementasikan kontrak repository dan layanan berkas. Modul tidak membaca tabel atau koleksi modul lain secara langsung.

## 6. Stack dan struktur proyek

| Area | Pilihan |
|---|---|
| Runtime aplikasi | Google Apps Script V8 |
| Bahasa sumber | TypeScript |
| Deploy Apps Script | clasp dan pipeline build/deploy terkontrol |
| Build | esbuild atau bundler ringan yang menghasilkan JavaScript kompatibel GAS |
| Frontend | TypeScript, HTML, CSS responsif; PWA di hosting HTTPS terpisah |
| Autentikasi | Firebase Authentication |
| Gateway dan adapter data | Cloud Run, TypeScript/Node.js |
| Database | Cloud SQL PostgreSQL |
| Berkas | Cloud Storage privat |
| Secret | Google Cloud Secret Manager untuk layanan Cloud Run; Script Properties hanya untuk konfigurasi GAS yang diperlukan |
| Logging dan metrik | Cloud Logging, Cloud Monitoring, Error Reporting; log tanpa token, nomor rekening, atau isi transaksi sensitif |

Struktur yang disarankan:

- `src/apps-script/entrypoints`
- `src/apps-script/modules/{identity,users,groups,expenses,splitting,reimbursements,notifications,reporting,admin}`
- `src/apps-script/shared/{domain,infrastructure}`
- `src/gateway`
- `src/data-api`
- `src/client`
- `src/client/pages`
- `src/client/components`
- `src/client/styles`
- `infra`
- `scripts/build`
- `appsscript.json`
- konfigurasi clasp dan pipeline deploy

TypeScript harus dibangun menjadi JavaScript sebelum deploy ke Apps Script. Rahasia, aturan akses, dan validasi otoritatif tidak boleh hanya berada di klien.

## 7. Perubahan data dan konsistensi

- Gunakan UUID/ID acak stabil, foreign key, unique constraint, dan indeks sesuai pola query.
- Setiap perubahan tagihan memakai transaksi database untuk menjaga total, shares, dan reimbursements tetap konsisten.
- Gunakan idempotency key untuk operasi yang dapat terkirim ulang, terutama pembuatan pengeluaran dan pencatatan pembayaran.
- Simpan waktu dalam UTC dan tampilkan sesuai zona waktu pengguna.
- Gunakan `created_at`, `updated_at`, `deleted_at`/status arsip, serta audit trail untuk perubahan penting.
- Terapkan soft delete hanya jika diperlukan oleh kebutuhan pemulihan/audit; tetapkan kebijakan retensi dan penghapusan permanen.
- Gunakan pagination cursor, filter yang dibatasi, dan query berindeks. Hindari mengambil seluruh transaksi ke memori Apps Script.
- Migrasi skema PostgreSQL harus berversi, dapat ditinjau, dan memiliki prosedur pemulihan.
- Audit log menyimpan aktor, tindakan, target, waktu, dan hasil; hindari menyimpan token, nomor rekening penuh, atau payload sensitif.

## 8. Keamanan, privasi, dan perlindungan penyalahgunaan

- Terapkan HTTPS, verifikasi token, pemeriksaan otorisasi di server, rate limiting, validasi skema, dan batas ukuran payload.
- Batasi CORS ke domain frontend resmi. CORS bukan pengganti autentikasi.
- Terapkan Content Security Policy pada frontend, perlindungan XSS, dan sanitasi konten pengguna.
- Formula pembagian diproses oleh parser aritmetika terbatas; dilarang memakai `eval` atau menjalankan kode bebas.
- Validasi file berdasarkan ukuran, ekstensi, MIME type, dan pemeriksaan konten; berikan nama object acak.
- Batasi percobaan undangan, pencarian grup, pembuatan akun, dan upload; sediakan mekanisme blokir serta respons terhadap penyalahgunaan.
- Terapkan backup database terenkripsi, retensi backup, dan prosedur pemulihan yang terdokumentasi.
- Tentukan kebijakan privasi, masa retensi, ekspor data, dan penghapusan akun sebelum rilis publik.

## 9. Kinerja, kuota, dan kesiapan rilis

Apps Script mempunyai kuota layanan, batas waktu eksekusi, dan limit concurrency yang dapat berubah. Penggunaan Cloud Run sebagai gateway tidak menghilangkan batas Apps Script. Karena itu:

- Terapkan antrean atau penolakan trafik di gateway bila kapasitas Apps Script mendekati batas; jangan membuat retry otomatis tanpa batas.
- Gunakan timeout yang jelas, exponential backoff terbatas untuk kegagalan sementara, dan idempotency key agar retry tidak menggandakan transaksi.
- Pantau error rate, latency p50/p95, jumlah eksekusi, kegagalan kuota, penggunaan database, koneksi, dan tingkat penolakan rate limit.
- Pasang alert untuk lonjakan error, kuota mendekati batas, database penuh, kegagalan backup, dan antrean request.
- Lakukan uji beban bertahap pada alur login, gabung grup, tambah tagihan, hitung split, dan reimburse sebelum membuka pendaftaran luas.
- Tentukan batas kapasitas rilis dari hasil uji beban; naikkan trafik secara bertahap dan siapkan prosedur menonaktifkan sementara fitur berat.
- Jika Apps Script menjadi bottleneck berulang atau target kapasitas melampaui kuotanya, pindahkan entry point dan use case bertahap ke Cloud Run. Kontrak domain dan repository menjaga migrasi tetap terarah; Apps Script dapat dipertahankan untuk pekerjaan administratif/internal.

## 10. Tahapan implementasi

### Fase 0 — Validasi teknis

- Uji PWA di browser sasaran dan hosting HTTPS.
- Uji login Firebase Authentication dan verifikasi token pada API Gateway.
- Uji gateway ke Apps Script dengan tanda tangan request, replay protection, rate limiting, dan batas request.
- Uji koneksi Apps Script ke repository API dan transaksi PostgreSQL.
- Uji upload serta akses privat foto profil dan bukti melalui URL sementara.
- Ukur latency dan batas throughput end-to-end; dokumentasikan kapasitas awal dan biaya layanan.

### Fase 1 — MVP tertutup

- Implementasikan profil, rekening, grup, anggota, pengeluaran, pembagian, reimbursements, dan role Pengguna/Super Admin.
- Tambahkan audit log, backup, monitoring dasar, dan penghapusan akun.
- Gunakan data uji; undang pengguna terbatas untuk menguji alur.

### Fase 2 — Rilis publik bertahap

- Selesaikan kebijakan privasi, dukungan pengguna, rate limit, alert, pemulihan, dan prosedur insiden.
- Lakukan uji beban dan pemeriksaan keamanan; tetapkan batas kapasitas berdasarkan hasil, bukan perkiraan.
- Buka akses bertahap dan pantau kapasitas Apps Script serta biaya Cloud SQL, Cloud Run, autentikasi, dan penyimpanan.

### Fase 3 — Pertumbuhan

- Jika pola penggunaan mendekati batas Apps Script, pindahkan API/use case ke Cloud Run dengan kontrak domain yang sama.
- Pertahankan PostgreSQL dan Storage; hindari migrasi data bersamaan dengan migrasi runtime jika tidak diperlukan.

## 11. Alternatif hemat untuk prototipe

Untuk prototipe internal atau uji konsep, HTML Service dan Google Sheets dapat digunakan sementara. Data harus diisolasi, pengguna dibatasi, operasi dilakukan secara batch, dan tidak dijanjikan sebagai arsitektur rilis publik. Jangan menganggap CacheService atau LockService dapat menggantikan database transaksi.

## 12. Referensi teknis

- [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas)
- [Apps Script best practices](https://developers.google.com/apps-script/guides/support/best-practices)
- [Apps Script API: execute functions](https://developers.google.com/apps-script/api/how-tos/execute)
- [Firebase Authentication](https://firebase.google.com/docs/auth)
- [Cloud Run](https://cloud.google.com/run/docs)
- [Cloud SQL for PostgreSQL](https://cloud.google.com/sql/docs/postgres)
- [Cloud Storage signed URLs](https://cloud.google.com/storage/docs/access-control/signed-urls)
