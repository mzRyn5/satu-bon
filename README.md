# Satu Bon v2.0 — Split Bon Cepat & Transparan

Web App **Google Apps Script (V8)** + **PWA Wrapper (Cloudflare Pages)** untuk pencatatan, pembagian bon patungan (Equal, Ratio, Formula, Manual, Itemized + Gemini OCR), pelacakan pelunasan, dan pelaporan keuangan.

---

## 📁 Struktur Proyek

```text
satu-bon/
├── .github/workflows/ci.yml   # GitHub Actions CI (build:css + npm test)
├── pwa-wrapper/               # Static PWA Shell untuk Cloudflare Pages (_headers, sw.js, manifest.json)
├── scripts/                   # Local Dev Server, PWA server & Tailwind static builder
├── src/                       # Kode yang disinkronkan ke Google Apps Script via clasp
│   ├── appsscript.json        # Manifest GAS & OAuth Scopes
│   ├── Code.js                # Entrypoint doGet/doPost & API Router terpusat
│   ├── core/                  # Config.js & Database.js (Google Sheets + LockService + Chunked Cache)
│   ├── services/              # AuthService, ExpenseService, BalanceService, ReimbursementService, ExportService, AdminService
│   ├── utils/                 # MathParser.js (AST evaluator tanpa eval)
│   ├── views/                 # Halaman modular (auth, home, split, settings, admin)
│   ├── modals/                # Komponen modal aksesibel (role="dialog", aria-modal="true")
│   ├── scripts/               # Modul JS klien (state, api, main, auth-extra, split, expenses, admin)
│   └── styles/                # Pre-built static Tailwind CSS & design tokens
└── tests/                     # Automated test suite (Node.js native test runner)
```

---

## ⚡ Perintah Pengembangan & Rilis

| Perintah | Deskripsi |
| :--- | :--- |
| `npm run build:css` | Membangun ulang static Tailwind CSS (`src/styles/styles-tailwind.html`) |
| `npm test` | Menjalankan seluruh unit, security, integrity, & integration test (`node --test`) |
| `npm run dev` | Menjalankan simulator backend & frontend lokal di `localhost` |
| `npm run serve:pwa` | Menjalankan preview PWA Wrapper secara lokal |
| `npm run push` | Push folder `src/` ke Google Apps Script (`clasp push`) |
| `npm run release` | Pipeline rilis penuh: `build:css` → `npm test` → `clasp push` → `clasp deploy` |

---

## 🔐 Konfigurasi Produksi (Script Properties GAS)

Setel properti berikut di **Project Settings → Script Properties** pada `script.google.com` sebelum launch publik:

| Key | Wajib | Keterangan |
| :--- | :---: | :--- |
| `SATU_BON_ENVIRONMENT` | Ya | Setel ke `PROD` |
| `SATU_BON_SECURITY_SALT` | Ya | String acak minimal 32 karakter (pepper hashing kata sandi V2) |
| `SATU_BON_ENV_PROXY_SECRET` | Ya | Rahasia panjang untuk memproteksi switch environment pada `doPost` |
| `GEMINI_API_KEY` | Opsional | API Key Gemini untuk fitur Scan Struk OCR |
| `SATU_BON_EMAIL_PROVIDER` | Disarankan (Publik) | `RESEND` atau `BREVO` untuk melampaui batas 100 email/hari GmailApp |
| `SATU_BON_EMAIL_API_KEY` | Disarankan (Publik) | API Key provider email transaksional (Resend/Brevo) |
| `SATU_BON_EMAIL_FROM` | Disarankan (Publik) | Alamat pengirim terverifikasi, mis. `Satu Bon <no-reply@domainanda.com>` |
| `SATU_BON_RESTRICT_GMAIL_ONLY` | Opsional | Default `false` (semua email valid diterima). Setel `true` untuk hanya `@gmail.com` |
| `SATU_BON_ALLOW_PUBLIC_GROUP_LISTING` | Opsional | Default `false` (mencegah enumerasi grup publik). Setel `true` hanya untuk internal |

---

## ⏰ Time-Driven Triggers Wajib (GAS Editor → Triggers)

1. **`runBackupProductionSpreadsheet`** — Time-driven → Day timer → `02:00–03:00 WIB` (backup harian otomatis dengan rotasi 7 hari).
2. **`runPruneAuditLogs`** — Time-driven → Week timer → Minggu `03:00–04:00 WIB` (menjaga `AUDIT_LOGS` maksimal 2.000 baris terbaru).

---

## ☁️ Deployment PWA Wrapper (Cloudflare Pages)

1. Hubungkan repository ke **Cloudflare Pages**.
2. Setel **Build output directory** ke `pwa-wrapper` (tanpa build command tambahan).
3. Header keamanan (`Content-Security-Policy`, `HSTS`, `Cache-Control`) otomatis diterapkan dari `pwa-wrapper/_headers`.
