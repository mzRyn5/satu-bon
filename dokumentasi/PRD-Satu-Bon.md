# Product Requirements Document — Satu Bon

**Versi:** 0.1  
**Tanggal:** 20 November 2026  
**Status:** Draft untuk validasi  
**Produk:** Satu Bon  
**Tagline sementara:** Semua bon, beres bareng.

## 1. Ringkasan

Satu Bon adalah aplikasi web untuk mencatat pengeluaran bersama, membagi tagihan antaranggota, dan mencatat reimburse. Pengguna dapat membuat Grup untuk teman atau rekan kantor, bergabung melalui undangan atau pencarian nama Grup, lalu mencatat pengeluaran dengan pembagian sama rata atau formula yang dapat disesuaikan.

Aplikasi mewajibkan login, menyimpan profil dan rekening pengguna agar dapat digunakan lintas Grup, serta menyediakan peran Super Admin untuk pengelolaan pengguna dan seluruh data aplikasi. Satu Bon ditujukan untuk penggunaan online dan tampilan yang dapat dipasang di ponsel atau tablet. Kelayakan instalasi sebagai PWA penuh perlu divalidasi bersama pilihan cara penyajian frontend.

## 2. Masalah dan peluang

Pengeluaran bersama sering dicatat di percakapan atau spreadsheet terpisah. Informasi siapa membayar, siapa ikut, dan berapa bagian setiap orang mudah tercecer. Perhitungan pembagian non-sama-rata juga memerlukan perhitungan manual, sementara informasi rekening reimburse harus dicari atau dikirim ulang.

Satu Bon menyatukan pencatatan, pembagian, ringkasan saldo, dan pencatatan reimburse dalam Grup yang sama.

## 3. Tujuan produk

- Memudahkan pembuatan Grup dan pencatatan pengeluaran bersama.
- Menghitung tagihan peserta secara langsung, termasuk pembagian dengan formula.
- Menampilkan saldo dan status reimburse berdasarkan transaksi yang tercatat.
- Memudahkan pengguna menemukan dan menyalin rekening yang pemiliknya tampilkan secara publik.
- Menyediakan pengelolaan aplikasi oleh Super Admin, dengan riwayat tindakan penting.
- Memberikan pengalaman responsif di ponsel dan tablet, serta mendukung instalasi PWA setelah kelayakan teknis dipastikan.

### Indikator keberhasilan awal

- Pengguna dapat membuat Grup dan mengundang atau mengajak anggota bergabung tanpa bantuan admin.
- Pengguna dapat menyimpan pengeluaran dan melihat hasil pembagian sebelum menyimpan.
- Saldo Grup berubah sesuai pengeluaran dan reimburse yang tercatat.
- Pengguna dapat menemukan kembali transaksi melalui pencarian atau filter.
- Super Admin dapat mengelola akun, data aplikasi, banner, dan riwayat tindakan.

Target angka kuantitatif ditetapkan setelah uji coba awal.

## 4. Pengguna dan peran

### Pengguna terdaftar

Mengelola profil serta rekening, membuat dan bergabung ke Grup, mencatat atau melihat pengeluaran, menggunakan formula pembagian, dan mencatat reimburse.

### Pembuat Grup

Pengguna yang membuat Grup. Ia tercatat sebagai anggota dan dapat mengarsipkan Grup. Hak khusus lain untuk mengelola anggota belum ditetapkan.

### Super Admin

Mengelola akun pengguna dan seluruh data aplikasi, termasuk Grup, transaksi, reimburse, konten banner, serta riwayat audit.

## 5. Cakupan MVP

### Termasuk

- Login wajib; metode autentikasi masih perlu diputuskan. Login Google direncanakan untuk tahap berikutnya.
- Profil pengguna yang dapat digunakan di berbagai Grup.
- Rekening pengguna dengan pilihan privat atau publik. Rekening publik dapat dilihat dan disalin oleh semua pengguna aplikasi yang login; rekening privat hanya terlihat oleh pemilik.
- Pembuatan Grup, pencarian Grup berdasarkan nama, dan bergabung langsung tanpa persetujuan.
- Bergabung melalui undangan.
- Pencatatan pengeluaran dengan pembagian sama rata atau formula.
- Perhitungan langsung dan pratinjau nominal per peserta.
- Penyimpanan formula untuk digunakan kembali.
- Ringkasan saldo yang dihitung dari pembagian pengeluaran dan reimburse.
- Pencatatan reimburse dan penandaan status pembayaran. Aplikasi tidak memproses transfer.
- Mengubah atau membatalkan pengeluaran dengan pencatatan riwayat perubahan.
- Notifikasi dalam aplikasi untuk aktivitas yang memengaruhi pengguna.
- Pencarian dan filter transaksi.
- Pengarsipan Grup.
- Unduh atau bagikan ringkasan transaksi.
- Lampiran bukti transaksi.
- Super Admin, banner/slider panduan, dan audit log.
- Tampilan responsif untuk ponsel dan tablet, dengan koneksi internet.

### Tidak termasuk dalam MVP

- Pemrosesan pembayaran, integrasi bank, atau dompet digital.
- Penggunaan offline dan sinkronisasi transaksi offline.
- Konfirmasi reimburse oleh penerima.
- Dashboard saldo pribadi terpisah.
- Pengelolaan anggota Grup yang terperinci, seperti pengubahan peran atau pengeluaran anggota, selain fungsi minimum untuk bergabung.
- Dukungan banyak mata uang dalam satu Grup.

## 6. User stories dan kriteria penerimaan

### Akun dan rekening

**US-01 — Login**  
Sebagai pengguna, saya ingin login agar profil dan aktivitas saya dapat dikenali.

- Fitur aplikasi memerlukan pengguna yang telah login.
- Metode login dan mekanisme pendaftaran ditetapkan sebelum implementasi autentikasi.
- Login Google bukan prasyarat untuk draft MVP ini dan dapat ditambahkan pada tahap berikutnya.

**US-02 — Mengelola profil**  
Sebagai pengguna, saya ingin memperbarui profil yang dapat digunakan di berbagai Grup.

- Perubahan profil tersimpan dan berlaku pada penggunaan berikutnya.
- Transaksi lama tetap merujuk ke identitas pengguna yang sama.

**US-03 — Mengelola rekening**  
Sebagai pengguna, saya ingin menyimpan rekening untuk memudahkan reimburse.

- Pengguna dapat menambah, mengubah, dan menghapus rekening.
- Setiap rekening memiliki visibilitas privat atau publik.
- Rekening publik dapat dilihat dan disalin oleh semua pengguna aplikasi yang login.
- Rekening privat hanya terlihat oleh pemiliknya.
- Perubahan visibilitas berlaku segera.

### Grup

**US-04 — Membuat Grup**  
Sebagai pengguna, saya ingin membuat Grup untuk mencatat pengeluaran bersama.

- Pembuat otomatis menjadi anggota/pemilik Grup.
- Grup memiliki nama dan deskripsi opsional.
- Grup memiliki tautan atau kode undangan.

**US-05 — Bergabung ke Grup**  
Sebagai pengguna, saya ingin bergabung melalui undangan atau pencarian nama Grup.

- Tautan/kode undangan membawa pengguna ke Grup yang tepat.
- Pengguna dapat mencari Grup dengan nama dan langsung bergabung tanpa persetujuan.
- Hasil pencarian membedakan Grup dengan nama serupa melalui deskripsi atau identitas pembuat.

**US-06 — Melihat Grup dan transaksi**  
Sebagai anggota, saya ingin melihat pengeluaran dan saldo dalam Grup.

- Anggota dapat melihat daftar pengeluaran, detail pembagian, dan status reimburse Grup.
- Akses Grup hanya diberikan kepada pengguna yang telah bergabung atau Super Admin.

### Pengeluaran dan pembagian

**US-07 — Mencatat pengeluaran**  
Sebagai anggota, saya ingin mencatat pengeluaran agar tagihan peserta dihitung.

- Formulir memuat nama, tanggal, nominal, pembayar, dan peserta.
- Pengeluaran tersimpan pada Grup yang dipilih.
- Nominal harus lebih besar dari nol.

**US-08 — Membagi sama rata**  
Sebagai pencatat, saya ingin membagi pengeluaran sama rata kepada peserta yang dipilih.

- Sistem menghitung nominal setiap peserta.
- Total pembagian selalu sama dengan total pengeluaran.
- Selisih pembulatan ditangani secara konsisten dan terlihat dalam rincian.

**US-09 — Membagi dengan formula**  
Sebagai pencatat, saya ingin membuat atau memilih formula agar pembagian non-sama-rata dihitung otomatis.

- Pengguna dapat memasukkan formula dan nilai input peserta.
- Sistem memperbarui nominal per peserta secara langsung saat formula atau input berubah.
- Sistem menampilkan pratinjau pembagian sebelum penyimpanan.
- Sistem memvalidasi agar jumlah bagian sama dengan nominal pengeluaran.
- Formula yang tidak valid menghasilkan pesan kesalahan yang dapat dipahami.
- Formula tidak menjalankan kode bebas dari pengguna.

**US-10 — Melihat saldo Grup**  
Sebagai anggota, saya ingin melihat siapa perlu membayar kepada siapa dan berapa jumlahnya.

- Saldo dihitung dari nilai bagian pengeluaran dikurangi reimburse yang tercatat.
- Perubahan pengeluaran atau reimburse memperbarui saldo.
- Saldo tidak disimpan sebagai nilai sumber terpisah.

**US-11 — Mengubah atau membatalkan pengeluaran**  
Sebagai pencatat atau Super Admin, saya ingin memperbaiki pengeluaran yang keliru.

- Perubahan memperbarui bagian peserta dan saldo.
- Pembatalan tidak menghapus jejak transaksi dari audit log.
- Aktivitas perubahan dicatat beserta pelaku dan waktunya.
- Aturan apakah pencatat boleh mengubah transaksi milik pengguna lain masih perlu ditetapkan.

**US-12 — Melampirkan bukti transaksi**  
Sebagai pencatat, saya ingin melampirkan bukti pengeluaran.

- Lampiran terkait dengan transaksi.
- Lampiran hanya dapat dilihat oleh anggota Grup dan Super Admin.
- Jenis file dan batas ukuran ditetapkan sebelum implementasi.

### Reimburse dan rekening

**US-13 — Mencatat reimburse**  
Sebagai pengguna, saya ingin mencatat pembayaran antaranggota agar saldo diperbarui.

- Catatan memuat pembayar, penerima, nominal, dan tanggal.
- Pengguna dapat menandai catatan sebagai sudah dibayar.
- Catatan reimburse mengurangi saldo terkait.
- Aplikasi tidak mengirim atau memproses uang.

**US-14 — Menyalin rekening**  
Sebagai pengguna, saya ingin menyalin rekening penerima yang dapat saya lihat.

- Tombol salin tersedia pada rekening yang terlihat oleh pengguna.
- Rekening privat tidak dapat dibaca pengguna lain melalui layar atau pencarian.

### Formula, pencarian, dan ekspor

**US-15 — Menggunakan ulang formula**  
Sebagai pengguna, saya ingin menyimpan formula pembagian agar dapat dipakai di pengeluaran lain.

- Formula tersimpan dengan nama dan definisi input.
- Pengguna dapat memilih formula tersimpan saat membuat pengeluaran.
- Pengguna dapat mengubah nilai input tanpa mengubah definisi templat.
- Formula pribadi hanya dapat dikelola pemiliknya dan Super Admin.

**US-16 — Mencari dan memfilter transaksi**  
Sebagai anggota, saya ingin menemukan transaksi dengan cepat.

- Daftar transaksi dapat difilter menurut periode, pembayar, peserta, atau kategori.
- Pencarian berdasarkan nama transaksi tersedia.
- Hasil tetap dibatasi pada Grup yang boleh diakses pengguna.

**US-17 — Mengunduh atau membagikan ringkasan**  
Sebagai anggota, saya ingin mengekspor ringkasan transaksi untuk dokumentasi.

- Ringkasan dapat dibatasi menurut Grup dan periode.
- Hasil memuat transaksi, pembagian, dan status reimburse.
- Format ekspor awal disarankan CSV; format final perlu ditetapkan.

### Grup dan notifikasi

**US-18 — Mengarsipkan Grup**  
Sebagai pembuat Grup, saya ingin mengarsipkan Grup yang sudah selesai.

- Grup arsip tidak menerima pengeluaran baru.
- Riwayat Grup tetap dapat dibaca.
- Pengarsipan tercatat pada audit log.

**US-19 — Menerima notifikasi dalam aplikasi**  
Sebagai pengguna, saya ingin mengetahui aktivitas yang memengaruhi tagihan saya.

- Notifikasi tersedia untuk pengeluaran baru/perubahan, reimburse, dan undangan.
- Notifikasi terkait dapat membuka Grup atau transaksi.
- Pengguna dapat menandai notifikasi sudah dibaca.
- Push notification dan email tidak termasuk dalam MVP kecuali diputuskan kemudian.

### Super Admin dan konten

**US-20 — Mengelola pengguna dan data aplikasi**  
Sebagai Super Admin, saya ingin mengelola seluruh data aplikasi.

- Super Admin dapat mencari dan melihat pengguna, Grup, pengeluaran, dan reimburse.
- Super Admin dapat melakukan tindakan pengelolaan sesuai hak akses yang ditetapkan.
- Tindakan penting dicatat dalam audit log.
- Akses Super Admin diverifikasi di sisi server, bukan hanya disembunyikan di tampilan.

**US-21 — Mengelola banner/slider**  
Sebagai Super Admin, saya ingin memperbarui panduan penggunaan aplikasi.

- Super Admin dapat menambah, mengubah, mengurutkan, mengaktifkan, dan menonaktifkan slide.
- Hanya konten aktif yang ditampilkan kepada pengguna.
- Slide dapat memuat judul, uraian, gambar, dan tautan opsional.

### PWA dan perangkat

**US-22 — Menggunakan aplikasi di ponsel/tablet**  
Sebagai pengguna, saya ingin memakai Satu Bon di ponsel atau tablet.

- Tampilan responsif untuk ukuran layar ponsel dan tablet.
- Aplikasi dapat dipasang jika platform penyaji memenuhi persyaratan PWA.
- Fitur transaksi memerlukan koneksi internet.
- Saat offline, pengguna menerima pesan yang jelas dan tidak kehilangan perubahan yang belum tersimpan.

## 7. Aturan bisnis

- Satu pengeluaran berada di satu Grup dan memiliki satu mata uang.
- Pembayar pengeluaran harus merupakan anggota Grup.
- Peserta pembagian harus merupakan anggota Grup.
- Jumlah seluruh bagian harus sama dengan nominal pengeluaran.
- Reimburse dicatat sebagai transaksi terpisah dan tidak mengubah catatan pengeluaran asli.
- Saldo Grup dihitung dari seluruh bagian pengeluaran dan reimburse yang aktif.
- Grup yang diarsipkan hanya dapat dibaca.
- Rekening publik dapat ditemukan semua pengguna yang login; rekening privat hanya dapat dilihat pemilik.
- Penghapusan/pembatalan transaksi harus mempertahankan jejak audit.
- Formula hanya menerima ekspresi aritmetika dan variabel yang diizinkan; tidak boleh mengeksekusi JavaScript bebas.

## 8. Kebutuhan nonfungsional

- **Keamanan:** otorisasi diperiksa di setiap operasi server; data rekening tidak ditulis ke log; hak Super Admin dibatasi dan diaudit.
- **Privasi:** rekening privat tidak ditampilkan pada respons pencarian umum; file bukti tidak dibuat publik.
- **Konsistensi:** operasi yang mengubah transaksi dan hasil pembagiannya harus atomik sejauh kemampuan penyimpanan yang dipilih.
- **Kinerja:** baca/tulis Google Sheets dilakukan secara batch; target waktu respons perlu diuji pada volume pemakaian yang diperkirakan.
- **Ketersediaan:** aplikasi memerlukan koneksi internet; tidak ada dukungan transaksi offline.
- **Kompatibilitas:** browser modern ponsel/tablet dan desktop.
- **Auditabilitas:** tindakan admin dan perubahan finansial menyimpan pelaku, waktu, jenis aksi, serta referensi data.
- **Aksesibilitas:** label formulir jelas, status tidak hanya dibedakan dengan warna, tombol salin memberi umpan balik.

## 9. Risiko dan dependensi

- Google Apps Script memiliki kuota dan batas eksekusi. Beban harus diukur sebelum penggunaan luas.
- PWA penuh memerlukan manifest, service worker, dan origin yang sesuai. HTML Service Apps Script menggunakan sandbox iframe; kelayakan penyajian PWA perlu dibuktikan sebelum menjanjikan instalasi lintas browser.
- Login wajib dan pendaftaran terbuka memerlukan keputusan tentang identitas pengguna dan model deployment Apps Script.
- Google Sheets cocok untuk MVP dengan volume terbatas, tetapi bukan pengganti basis data transaksional ketika konkurensi dan volume meningkat.
- Rekening publik adalah data sensitif. Status publik harus eksplisit, mudah dicabut, dan tidak menjadi pilihan bawaan.
- Formula bebas dapat menghasilkan kesalahan atau celah keamanan; gunakan parser dan kumpulan operator/variabel yang diizinkan.

## 10. Keputusan terbuka sebelum implementasi

1. Metode login awal, pendaftaran mandiri, dan apakah login Google masuk rilis pertama atau fase berikutnya.
2. Apakah pengguna boleh memiliki satu atau beberapa rekening.
3. Siapa yang boleh mengubah/membatalkan transaksi, terutama transaksi yang sudah memiliki reimburse.
4. Status reimburse: apakah pengguna membuat catatan sebelum membayar, atau baru mencatat setelah transfer dilakukan.
5. Sintaks formula, daftar variabel, dukungan persen/rasio/bobot, dan aturan pembulatan.
6. Apakah nama Grup harus unik; bagaimana hasil pencarian membedakan Grup dengan nama sama.
7. Format ekspor awal (CSV, PDF, atau keduanya).
8. Batas ukuran dan tipe file bukti transaksi.
9. Apakah notifikasi dalam aplikasi cukup untuk MVP.
10. Hosting frontend yang memenuhi kebutuhan PWA dan cara menghubungkannya ke Apps Script.

