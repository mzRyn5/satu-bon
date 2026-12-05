# Signup, verifikasi email, dan Google Sign-In

## Menyiapkan database production

Database development tetap disimpan, tetapi aplikasi beralih ke spreadsheet baru saat provisioning production berhasil. Karena Script Properties digunakan bersama oleh deployment dalam satu proyek Apps Script, semua deployment proyek tersebut lalu memakai database production.

1. Buka **Project Settings → Script Properties** pada proyek Apps Script yang dipakai deployment.
2. Isi `SATU_BON_INITIAL_ADMIN_EMAIL` dan `SATU_BON_INITIAL_ADMIN_PASSWORD` sementara. Password harus minimal 8 karakter.
3. Push kode terbaru, lalu perbarui deployment Web App yang sudah ada lewat **Deploy → Manage deployments → Edit → New version**. Pertahankan deployment ID supaya URL tetap. Lakukan ini sebelum mengganti database agar versi kode lama tidak melakukan setup otomatis pada spreadsheet baru.
4. Dari editor Apps Script, jalankan `runInitializeProductionDatabase_` dan setujui scope yang diminta sebagai pemilik proyek.
5. Pastikan log menampilkan URL dan ID spreadsheet production. Fungsi menyimpan ID itu ke `SATU_BON_SHEET_ID`, menyimpan ID spreadsheet sebelumnya ke `SATU_BON_PREVIOUS_SPREADSHEET_ID`, lalu menghapus dua property kredensial sementara.

Fungsi ini aman dijalankan ulang setelah berhasil: ia menggunakan spreadsheet production yang sama. Jika eksekusi gagal sebelum selesai, jalankan ulang agar melanjutkan pada spreadsheet yang sama. Jangan hapus `SATU_BON_PRODUCTION_SPREADSHEET_ID` saat mencoba ulang.

Setup database tidak lagi berjalan otomatis saat pengguna membuka halaman. Jalankan provisioning dari editor sebelum deployment dibuka untuk pengguna. Fungsi editor berakhiran `_` disembunyikan dari pemanggilan `google.script.run`. Akun Super Admin awal dibuat dari kredensial sementara tadi; tidak ada email atau password default di kode.

## Email dan password

Signup mengirim kode 6 digit melalui `MailApp`. Kode berlaku 10 menit, satu kali pakai, dan maksimal 5 percobaan. Baris pengguna baru hanya dibuat sesudah kode benar. Batas kirim ulang adalah satu email per menit.

## Menyiapkan Google Sign-In

1. Buat OAuth Client ID bertipe **Web application** pada Google Cloud Console dan aktifkan Google Identity Services.
2. Tambahkan origin web app Apps Script yang benar pada **Authorized JavaScript origins**.
3. Simpan Client ID sebagai Script Property bernama `GOOGLE_OAUTH_CLIENT_ID` pada Apps Script project yang dipakai deployment.
4. Setelah deployment dengan scope baru, jalankan aplikasi dan setujui otorisasi sebagai pemilik deployment. Scope baru mencakup `script.send_mail` dan `script.external_request`.

Google Sign-In menggunakan tombol resmi Identity Services. Backend memeriksa token melalui endpoint verifikasi Google dan mencocokkan audience, issuer, waktu kedaluwarsa, `sub`, serta status verifikasi email. Integrasi Apps Script ini bergantung pada ketersediaan endpoint verifikasi Google; periksa log bila endpoint gagal atau membatasi permintaan.

## Lingkungan lokal

Server dev menggunakan mock tetap, tidak menghubungi Google, dan tidak mengirim email. Kode simulasi email adalah `123456`; profil Google simulasi adalah `google.local@example.com`. Akun simulasi baru masuk ke database lokal hanya setelah aksi signup eksplisit.

## Aturan akun

- Password signin dan Google signin hanya mencari akun yang sudah ada.
- Email/password signup membuat akun setelah verifikasi kode.
- Google signup membuat akun dari profil Google yang diverifikasi server.
- Tidak ada auto-link akun dengan email sama dari provider yang berbeda.
- Bootstrap Super Admin dibuat satu kali saat provisioning production dari Script Properties sementara; kredensial tersebut dihapus setelah berhasil.
- Reset database hanya dapat dilakukan oleh Super Admin terautentikasi dan mempertahankan akun Super Admin yang sudah ada.
