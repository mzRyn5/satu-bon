# Sistem Desain Satu Bon

Versi 1.0 · 20 November 2026 · Panduan UI web dan PWA

## Arah visual

Mockup desktop terakhir menjadi acuan halaman Grup. Pengaruh Feastie terlihat pada bidang warna dan lengkung pepaya di header. Gunakan Inter, latar putih, serta panel abu-abu muda supaya informasi transaksi mudah dipindai. Ukuran, jarak, dan durasi di bawah adalah nilai awal untuk implementasi.

## Warna

| Token | Nilai | Penggunaan |
|---|---|---|
| canvas | #FFFFFF | Latar aplikasi, topbar, panel rincian |
| surface | #F3F4F5 | Header Grup, baris terpilih |
| coffee | #563A30 | Tombol utama dengan teks putih, judul |
| papaya | #FF986A | Garis menu aktif, penanda bon terpilih, lengkung header |
| ink | #252321 | Isi, angka, label di atas warna pepaya |
| muted | #595653 | Tanggal, keterangan pembayar |
| divider | #D7D9DC | Pemisah baris dan panel |
| success / error | #256143 / #A12C2C | Konfirmasi atau kesalahan, disertai teks |

Menu aktif memakai garis bawah dan huruf semibold. Baris bon terpilih memakai latar abu, garis pepaya di kiri, dan status terpilih yang dapat dibaca pembaca layar.

## Tipografi dan ukuran

Gunakan Inter dengan fallback system-ui, sans-serif. Teks isi berbobot 400, tombol dan angka penting 600. Nominal memakai angka tabular, sejajar kanan dalam daftar, dan format Rp180.000.

| Elemen | Desktop | Ponsel |
|---|---|---|
| Nama Grup | 28–32 px | 24 px |
| Judul bagian | 20 px | 18 px |
| Isi dan kontrol | 16 px | 16 px |
| Keterangan | 14 px | 14 px |

Gunakan kelipatan 4 px untuk jarak. Jarak antarbaris transaksi 12–16 px, antarbagian 24–32 px. Radius tombol 8 px dan panel 12 px. Area tekan minimal 44 × 44 px. Gunakan garis tipis untuk membedakan area.

## Navigasi dan tata letak

Topbar putih berisi Satu Bon, Grup, Notifikasi, dan Profil. Klik nama aplikasi untuk kembali ke daftar Grup. Pada akun Super Admin, sediakan akses Admin melalui menu akun. Setelah topbar, tampilkan breadcrumb pada layar lebar, lalu header berisi nama Grup dan jumlah anggota.

| Lebar awal | Perilaku |
|---|---|
| Desktop, mulai 1024 px | Konten terpusat dengan lebar maksimum 1200 px. Daftar bon di kiri dan detail bon terpilih di kanan, sekitar 60:40. Garis tipis memisahkan panel. |
| Tablet, 768–1023 px | Pertahankan dua panel bila nama peserta dan nominal muat. Jika ruang sempit, rincian dibuka sebagai tampilan tersendiri. |
| Ponsel, di bawah 768 px | Satu kolom. Topbar ringkas dengan akses Grup, Notifikasi, dan Profil. Saat bon dibuka, tampilkan tombol kembali yang memulihkan posisi daftar. |

## Halaman Grup sebagai pola utama

1. Pengguna membuka Grup **Makan Siang Kantor**. Header menunjukkan **3 anggota**.
2. Bagian **Bon Grup** menyediakan tombol **+ Tambah bon**. Setiap baris memuat nama transaksi, siapa yang membayar, dan total.
3. Memilih **Makan siang Jumat** membuka rincian pada panel kanan. Untuk total Rp180.000 dengan porsi 2:1:1, tampilkan Rani Rp90.000, Citra Rp45.000, dan Dimas Rp45.000. Tandai peserta yang login dengan “Kamu”.
4. Jika Citra belum membayar, tampilkan “Bayar ke Rani Rp45.000”. Bedakan bagian awal dari sisa yang masih harus dibayar setelah reimburse dicatat.
5. Tampilkan **Salin rekening** jika rekening penerima dapat diakses. Jika beberapa rekening publik tersedia, beri pilihan bank dan pemilik sebelum menyalin.

## Komponen dan layar lain

| Layar atau komponen | Perilaku |
|---|---|
| Daftar Grup | Tampilkan Grup pengguna, pencarian nama, serta aksi Buat Grup dan Gabung. Grup arsip diberi label teks. |
| Banner panduan | Judul singkat, satu ilustrasi atau bentuk, satu aksi relevan. Slider dapat digeser atau dikendalikan dengan tombol. |
| Form bon | Isi judul, nominal, pembayar dan peserta. Beri pilihan Sama rata atau Formula. Tampilkan nama formula, input yang dapat diubah, pratinjau per peserta, dan selisih alokasi sebelum simpan. |
| Templat formula | Memilih templat mengisi formula transaksi. Bedakan aksi Simpan bon dan Simpan sebagai templat. |
| Bukti transaksi | Tampilkan nama file, progres unggah, status gagal dan Coba lagi. |
| Riwayat dan ekspor | Akses filter periode, pembayar dan peserta dari toolbar daftar. Ekspor mengikuti Grup dan periode yang sedang dipilih. Transaksi yang dibatalkan diberi label. |
| Reimburse | Tampilkan pengirim, penerima, nominal, tanggal, dan aksi Catat pembayaran. Status pembayaran menunggu hasil simpan. |
| Profil dan rekening | Tampilkan foto profil, aksi ganti foto, dan visibilitas setiap rekening. Jelaskan bahwa Publik berarti dapat dilihat dan disalin semua pengguna yang login. |
| Notifikasi | Cantumkan perubahan, nama Grup, waktu, dan tautan ke transaksi terkait. |
| Super Admin | Gunakan topbar yang sama, daftar yang dapat dicari, serta detail dan riwayat perubahan. Aksi pembatalan meminta konfirmasi yang menyebut objek dan akibatnya. |

## Motion dan umpan balik

| Pemicu | Respons visual | Durasi awal |
|---|---|---|
| Pindah menu | Indikator pepaya bergeser ke menu aktif | 150 ms |
| Pilih bon | Penanda pilihan berpindah dan isi panel rincian muncul | 160 ms |
| Ubah porsi atau formula | Angka langsung diperbarui. Sorotan lembut pada baris terdampak memudar | 200 ms |
| Salin rekening | Setelah berhasil, label berubah menjadi Tersalin lalu kembali | 1,5 detik untuk membaca |
| Simpan bon | Tombol menampilkan Menyimpan… dan mencegah pengiriman ganda. Setelah berhasil, tampilkan Bon tersimpan | Transisi 160 ms |

Hormati prefers-reduced-motion dengan mengganti gerak menjadi perubahan status langsung. Sampaikan hasil simpan dan salin melalui status yang dapat dibaca pembaca layar. Gunakan fokus keyboard yang jelas dan kembalikan fokus ke pemicu setelah dialog ditutup.

## Kondisi yang perlu dirancang

- **Grup kosong** — tampilkan “Belum ada bon di Grup ini” dan tombol Tambah bon.
- **Formula belum sesuai** — tampilkan selisih yang perlu diperbaiki, misalnya “Masih ada Rp5.000 yang belum dibagi”. Pertahankan input.
- **Koneksi terputus** — tampilkan “Koneksi terputus. Coba simpan lagi setelah online”. Pertahankan isian selama form terbuka.
- **Gagal menyimpan** — tampilkan Coba lagi di dekat aksi simpan. Pertahankan rincian transaksi di layar.
- **Grup diarsipkan** — beri label Diarsipkan dan sajikan transaksi dalam mode baca.

## Penerapan pada frontend TypeScript

Definisikan warna, ukuran huruf, jarak, radius, dan durasi sebagai CSS custom properties bersama. Gunakan komponen Topbar, GroupHeader, ExpenseList, ExpenseDetail, SplitPreview dan ReimbursementStatus untuk menjaga konsistensi. Pratinjau formula merespons input pengguna, sedangkan nilai tersimpan dan status transaksi mengikuti konfirmasi backend Google Apps Script.

Untuk peninjauan visual, gunakan contoh bon Rp180.000 di atas pada desktop, tablet, dan ponsel. Periksa juga nama Grup panjang, nominal jutaan, teks diperbesar, navigasi keyboard, dan pilihan kurangi gerakan.
