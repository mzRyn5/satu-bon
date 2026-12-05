# Rancangan Entitas dan Database — Satu Bon

**Versi:** 0.1  
**Status:** Draft berdasarkan PRD Satu Bon  
**Penyimpanan MVP yang diusulkan:** Google Sheets sebagai penyimpanan tabel; Google Drive untuk file bukti transaksi.

## 1. Prinsip pemodelan

- Setiap tabel memakai ID stabil sebagai primary key; jangan memakai nomor baris sebagai identitas.
- Foreign key menyimpan ID entitas terkait, bukan nama tampilan.
- Data transaksi, peserta, dan rekening dipisahkan agar tidak berulang.
- Nilai saldo adalah hasil perhitungan dari bagian pengeluaran dan reimburse, bukan sumber data tersendiri.
- Data yang dibatalkan diberi status; jangan menghapus jejak finansial.
- Formula dan hasil hitung disimpan agar perhitungan dapat ditelusuri.
- Tanggal disimpan dalam format ISO 8601 UTC; tampilan menggunakan zona waktu pengguna.
- Nilai uang MVP diasumsikan Rupiah utuh tanpa pecahan. Simpan sebagai bilangan bulat; dukungan mata uang lain perlu keputusan terpisah.
- Semua waktu memakai created_at dan updated_at bila perubahan data perlu ditelusuri.

## 2. Entitas dan kolom

### USERS

Akun dan profil utama.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| user_id | PK, string | ID stabil |
| email | unique, string | Identitas login; wajib setelah metode login diputuskan |
| auth_provider | string | Misalnya google; dapat kosong sebelum integrasi |
| auth_subject | string | ID subjek dari penyedia autentikasi |
| display_name | string | Nama yang ditampilkan |
| role | enum | USER atau SUPER_ADMIN |
| status | enum | ACTIVE, SUSPENDED, DELETED |
| created_at | timestamp | Waktu pembuatan |
| updated_at | timestamp | Waktu perubahan |

### BANK_ACCOUNTS

Rekening yang dapat digunakan ulang. Tabel terpisah menjaga hubungan pengguna dan rekening tetap fleksibel.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| bank_account_id | PK, string | ID rekening |
| user_id | FK → USERS | Pemilik |
| bank_name | string | Nama bank |
| account_holder | string | Nama pemilik rekening |
| account_number | string | Nomor rekening; jangan tampilkan penuh bila tidak diizinkan |
| label | string | Nama opsional, misalnya “rekening gaji” |
| visibility | enum | PRIVATE atau PUBLIC |
| is_default | boolean | Rekening utama pengguna |
| status | enum | ACTIVE atau DELETED |
| created_at / updated_at | timestamp | Jejak waktu |

Aturan akses: PRIVATE hanya untuk pemilik dan Super Admin sesuai kebutuhan operasional. PUBLIC dapat dilihat dan disalin semua pengguna aplikasi yang login. Visibilitas default disarankan PRIVATE.

### GROUPS

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| group_id | PK, string | ID Grup |
| name | string | Nama Grup |
| normalized_name | string | Kunci bantu pencarian tanpa membedakan kapitalisasi |
| description | string | Deskripsi opsional |
| created_by_user_id | FK → USERS | Pembuat |
| invite_code | unique, string | Kode/tautan undangan |
| status | enum | ACTIVE atau ARCHIVED |
| archived_at | timestamp, nullable | Waktu pengarsipan |
| created_at / updated_at | timestamp | Jejak waktu |

Grup dapat dicari berdasarkan nama dan menerima anggota langsung tanpa persetujuan. Hasil pencarian sebaiknya turut menampilkan deskripsi atau pembuat jika terdapat nama serupa.

### GROUP_MEMBERS

Tabel relasi banyak-ke-banyak antara pengguna dan Grup.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| membership_id | PK, string | ID keanggotaan |
| group_id | FK → GROUPS | Grup |
| user_id | FK → USERS | Anggota |
| member_role | enum | OWNER atau MEMBER |
| status | enum | ACTIVE, LEFT, REMOVED |
| joined_at | timestamp | Waktu bergabung |
| left_at | timestamp, nullable | Waktu keluar |

Constraint: satu keanggotaan aktif per pasangan group_id dan user_id.

### SPLIT_FORMULAS

Templat formula yang dapat digunakan ulang oleh pemiliknya.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| formula_id | PK, string | ID formula |
| owner_user_id | FK → USERS | Pemilik templat |
| name | string | Nama formula |
| expression | string | Ekspresi dari sintaks terbatas |
| input_schema_json | JSON string | Variabel dan jenis input |
| status | enum | ACTIVE atau DELETED |
| created_at / updated_at | timestamp | Jejak waktu |

Formula tidak boleh dieksekusi sebagai kode JavaScript bebas. Format variabel dan operator yang diizinkan perlu ditetapkan.

### EXPENSES

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| expense_id | PK, string | ID pengeluaran |
| group_id | FK → GROUPS | Grup |
| title | string | Nama pengeluaran |
| description | string | Catatan opsional |
| category | string | Kategori opsional |
| total_amount | integer | Nominal Rupiah |
| currency | string | MVP diasumsikan IDR |
| payer_user_id | FK → USERS | Anggota yang membayar |
| created_by_user_id | FK → USERS | Pencatat |
| expense_date | date | Tanggal pengeluaran |
| split_method | enum | EQUAL, FORMULA, MANUAL |
| formula_id | FK → SPLIT_FORMULAS, nullable | Templat yang digunakan |
| formula_snapshot | string, nullable | Salinan formula saat transaksi dibuat |
| formula_inputs_json | JSON string, nullable | Input formula transaksi ini |
| status | enum | ACTIVE atau CANCELLED |
| cancelled_at | timestamp, nullable | Waktu pembatalan |
| created_at / updated_at | timestamp | Jejak waktu |

formula_snapshot dan formula_inputs_json menjaga hasil transaksi lama tetap dapat dijelaskan apabila templat formula kemudian diubah.

### EXPENSE_SHARES

Satu baris per peserta pada satu pengeluaran.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| expense_share_id | PK, string | ID bagian |
| expense_id | FK → EXPENSES | Pengeluaran |
| user_id | FK → USERS | Peserta yang ditagih |
| input_value | decimal, nullable | Bobot, jumlah, atau input peserta |
| share_amount | integer | Nominal hasil perhitungan dalam Rupiah |
| created_at / updated_at | timestamp | Jejak waktu |

Constraint: satu baris aktif per pasangan expense_id dan user_id. Total share_amount harus sama dengan EXPENSES.total_amount.

### REIMBURSEMENTS

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| reimbursement_id | PK, string | ID reimburse |
| group_id | FK → GROUPS | Grup |
| from_user_id | FK → USERS | Pengguna yang membayar |
| to_user_id | FK → USERS | Penerima |
| amount | integer | Nominal Rupiah |
| status | enum | RECORDED, PAID, CANCELLED |
| paid_at | timestamp, nullable | Waktu ditandai sudah dibayar |
| recorded_by_user_id | FK → USERS | Pencatat |
| note | string | Catatan opsional |
| created_at / updated_at | timestamp | Jejak waktu |

from_user_id dan to_user_id harus merupakan anggota Grup. Apakah catatan dibuat sebelum atau setelah pembayaran dilakukan masih perlu diputuskan.

### EXPENSE_ATTACHMENTS

Satu baris untuk setiap lampiran pada transaksi, sehingga sistem dapat mendukung beberapa bukti per pengeluaran.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| attachment_id | PK, string | ID lampiran |
| expense_id | FK → EXPENSES | Transaksi |
| drive_file_id | string | Referensi file privat di Google Drive |
| file_name | string | Nama tampilan |
| mime_type | string | Jenis file |
| size_bytes | integer | Ukuran file |
| uploaded_by_user_id | FK → USERS | Pengunggah |
| created_at | timestamp | Waktu unggah |

Jangan membuat file bukti tersedia untuk publik. Akses file harus mengikuti otorisasi Grup.

### NOTIFICATIONS

Notifikasi dalam aplikasi.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| notification_id | PK, string | ID notifikasi |
| recipient_user_id | FK → USERS | Penerima |
| event_type | string | Jenis kejadian |
| entity_type | string | GROUP, EXPENSE, atau REIMBURSEMENT |
| entity_id | string | ID entitas terkait |
| message | string | Teks notifikasi |
| read_at | timestamp, nullable | Waktu dibaca |
| created_at | timestamp | Waktu dibuat |

### APP_CONTENT

Banner dan slide panduan penggunaan.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| content_id | PK, string | ID konten |
| content_type | enum | BANNER atau GUIDE_SLIDE |
| title | string | Judul |
| body | string | Uraian |
| image_url | string, nullable | Gambar |
| target_url | string, nullable | Tautan aksi |
| display_order | integer | Urutan tampilan |
| status | enum | ACTIVE atau INACTIVE |
| start_at / end_at | timestamp, nullable | Periode tayang |
| created_by_user_id | FK → USERS | Super Admin pembuat |
| created_at / updated_at | timestamp | Jejak waktu |

### AUDIT_LOGS

Riwayat tindakan yang memengaruhi akses atau transaksi.

| Kolom | Kunci/tipe konseptual | Keterangan |
|---|---|---|
| audit_id | PK, string | ID audit |
| actor_user_id | FK → USERS, nullable | Pelaku; null untuk sistem |
| action | string | CREATE, UPDATE, CANCEL, ARCHIVE, dan sebagainya |
| entity_type | string | Jenis data |
| entity_id | string | ID data |
| before_json | JSON string, nullable | Nilai sebelum perubahan, tanpa rahasia |
| after_json | JSON string, nullable | Nilai setelah perubahan, tanpa rahasia |
| created_at | timestamp | Waktu tindakan |

Jangan menulis nomor rekening penuh, token, atau kredensial ke before_json/after_json.

## 3. Relasi utama

- USERS 1—N BANK_ACCOUNTS
- USERS N—N GROUPS melalui GROUP_MEMBERS
- GROUPS 1—N EXPENSES
- EXPENSES 1—N EXPENSE_SHARES
- USERS 1—N SPLIT_FORMULAS
- SPLIT_FORMULAS 1—N EXPENSES, sebagai formula yang dipakai
- EXPENSES 1—N EXPENSE_ATTACHMENTS
- GROUPS 1—N REIMBURSEMENTS
- USERS 1—N NOTIFICATIONS
- USERS 1—N AUDIT_LOGS sebagai pelaku

## 4. Aturan integritas dan perhitungan

1. Transaksi atau pembagian hanya dapat dibuat untuk Grup aktif.
2. Pembayar dan semua peserta harus merupakan anggota aktif saat transaksi dibuat.
3. Pembagian formula menghasilkan nilai integer Rupiah.
4. Sistem menghitung dan menampilkan pratinjau sebelum simpan.
5. Jumlah seluruh bagian wajib sama dengan total transaksi. Selisih pembulatan dibagikan dengan aturan deterministik yang sama untuk setiap transaksi.
6. Saldo bersih pengguna dalam Grup diturunkan dari bagian yang ditagihkan, pembayaran yang ditandai PAID, dan peran pembayar transaksi.
7. Reimburse cancelled dikecualikan dari saldo.
8. Arsip Grup mencegah pengeluaran baru; histori tetap tersedia.
9. Perubahan transaksi menghasilkan audit log dan menghitung ulang saldo.
10. Rekening PRIVATE tidak boleh muncul dalam pencarian rekening publik.

## 5. Struktur tab Google Sheets

Satu tab per tabel berikut:

1. USERS
2. BANK_ACCOUNTS
3. GROUPS
4. GROUP_MEMBERS
5. SPLIT_FORMULAS
6. EXPENSES
7. EXPENSE_SHARES
8. REIMBURSEMENTS
9. EXPENSE_ATTACHMENTS
10. NOTIFICATIONS
11. APP_CONTENT
12. AUDIT_LOGS

Gunakan header konsisten, ID stabil, validasi input aplikasi, dan operasi baca/tulis batch. Spreadsheet bukan antarmuka administrasi utama; semua perubahan harus lewat aturan aplikasi.

## 6. Indeks logis dan pencarian

Google Sheets tidak menyediakan indeks relasional. Untuk MVP, pencarian dilakukan dengan membaca rentang terpilih secara batch dan memfilter di server.

Kunci pencarian yang sering dipakai:

- USERS: email, status.
- GROUPS: normalized_name, status, invite_code.
- GROUP_MEMBERS: user_id + status; group_id + status.
- EXPENSES: group_id + expense_date + status; payer_user_id.
- EXPENSE_SHARES: expense_id; user_id.
- REIMBURSEMENTS: group_id + status; from_user_id; to_user_id.
- NOTIFICATIONS: recipient_user_id + created_at + read_at.

Jika ukuran data atau konkurensi melampaui kemampuan praktis Sheets, migrasi ke basis data relasional perlu direncanakan.
