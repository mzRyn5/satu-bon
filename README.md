# Proyek Web App Google Apps Script - Satu Bon

Proyek ini telah dikonfigurasi untuk pengembangan Web App Google Apps Script secara lokal di komputer dengan dukungan sinkronisasi otomatis (*auto-sync*) ke `script.google.com`.

---

## 📁 Struktur Folder

```
satu-bon/
├── .claspignore            # Mengatur file yang tidak boleh dikirim ke cloud
├── jsconfig.json           # Konfigurasi VS Code IntelliSense (Autocomplete GAS)
├── package.json            # Daftar dependensi & script otomatisasi
├── README.md               # Panduan penggunaan
└── src/                    # Folder yang tersinkronisasi langsung ke script.google.com
    ├── appsscript.json     # Manifest Web App Google Apps Script
    ├── Code.js             # Kode server backend (doGet, API endpoints)
    └── index.html          # Kode antarmuka frontend (Tailwind CSS + Client JS)
```

---

## 🚀 Langkah Selanjutnya (Saat Sudah Siap Menghubungkan)

### 1. Pastikan Google Apps Script API Aktif
Buka browser: [https://script.google.com/home/usersettings](https://script.google.com/home/usersettings) dan pastikan opsi **Google Apps Script API** bernilai **ON**.

### 2. Login ke Google via Terminal
Jalankan perintah ini di PowerShell / terminal:
```powershell
clasp login
```
*Browser akan terbuka otomatis, pilih akun Google Anda lalu klik "Allow".*

### 3. Masukkan Script ID Proyek Anda
Buat file bernama `.clasp.json` di root folder proyek ini dengan isi:
```json
{
  "scriptId": "MASUKKAN_SCRIPT_ID_ANDA_DI_SINI",
  "rootDir": "./src"
}
```
*(Script ID dapat diambil dari menu **Project Settings ⚙️** di script.google.com).*

---

## ⚡ Perintah yang Sering Digunakan

| Perintah | Deskripsi |
| :--- | :--- |
| `npm run watch` / `clasp push --watch` | **Auto-sync aktif**: Setiap kali Anda menekan `Ctrl + S`, kode otomatis di-push ke cloud. |
| `npm run push` / `clasp push` | Mengirim manual semua kode lokal di `src/` ke cloud. |
| `npm run pull` / `clasp pull` | Menarik kode terbaru dari cloud ke lokal. |
| `npm run open` / `clasp open` | Membuka editor proyek di browser `script.google.com`. |
