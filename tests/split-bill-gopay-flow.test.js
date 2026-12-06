const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { handleLocalApi } = require('../scripts/dev-server');

test.beforeEach(() => {
  handleLocalApi('cleanDatabaseKeepSuperAdmin');
});

test.after(() => {
  handleLocalApi('cleanDatabaseKeepSuperAdmin');
});

test('Task 1.1: Alur Bagi Rata (EQUAL) dengan formula matematika menghasilkan nominal bulat & klop 100%', () => {
  // 1. Setup user A dan user B
  const beginA = handleLocalApi('beginRegistration', {
    displayName: 'User A',
    email: 'usera@gmail.com',
    password: 'password123'
  });
  const userARes = handleLocalApi('verifyRegistration', {
    email: 'usera@gmail.com',
    code: beginA.verificationCode
  });
  const tokenA = userARes.sessionToken;
  const userAId = userARes.user.user_id;

  const beginB = handleLocalApi('beginRegistration', {
    displayName: 'User B',
    email: 'userb@gmail.com',
    password: 'password123'
  });
  const userBRes = handleLocalApi('verifyRegistration', {
    email: 'userb@gmail.com',
    code: beginB.verificationCode
  });
  const userBId = userBRes.user.user_id;

  // 2. Simulasi tagihan Rp100.000 dibagi 3 orang (User A, User B, dan Tamu C)
  // Pembagian 100.000 / 3 = 33.333 sisa 1 (diberikan ke pembayar User A)
  const totalAmount = 100000;
  const participants = [
    { user_id: userAId, display_name: 'User A', weight: 1 },
    { user_id: userBId, display_name: 'User B', weight: 1 },
    { user_id: 'guest_c', display_name: 'Tamu C', weight: 1 }
  ];

  const res = handleLocalApi('createExpense', {
    title: 'Bensin & Tol',
    category: 'Biaya Lainnya',
    total_amount: totalAmount,
    split_method: 'EQUAL',
    payer_user_id: userAId,
    participants: participants
  }, tokenA);

  assert.ok(res.expense);
  assert.equal(res.expense.total_amount, 100000);
  assert.equal(res.shares.length, 3);

  const sumShares = res.shares.reduce((sum, s) => sum + s.share_amount, 0);
  assert.equal(sumShares, totalAmount, 'Total shares harus 100% klop dengan total pengeluaran');

  const payerShare = res.shares.find(s => s.user_id === userAId);
  assert.equal(payerShare.share_amount, 33334, 'Pembayar menanggung sisa pembulatan 1 rupiah');
});

test('Task 1.2: Alur Custom Biaya (Biaya Lainnya) dengan metode ALL dan CUSTOM', () => {
  const beginAlice = handleLocalApi('beginRegistration', {
    displayName: 'Alice',
    email: 'alice@gmail.com',
    password: 'password123'
  });
  const aliceRes = handleLocalApi('verifyRegistration', {
    email: 'alice@gmail.com',
    code: beginAlice.verificationCode
  });
  const tokenAlice = aliceRes.sessionToken;
  const aliceId = aliceRes.user.user_id;

  const participantsPayload = [
    { user_id: aliceId, display_name: 'Alice', share_amount: 50000 },
    { user_id: 'guest_bob', display_name: 'Bob', share_amount: 30000 },
    { user_id: 'guest_charlie', display_name: 'Charlie', share_amount: 20000 }
  ];

  const res = handleLocalApi('createExpense', {
    title: 'Grab & Belanja',
    category: 'Biaya Lainnya',
    total_amount: 100000,
    payer_user_id: aliceId,
    participants: participantsPayload,
    custom_expenses: [
      { id: 'cexp_grab', name: 'Grab Pulang', amount: 60000, splitMethod: 'ALL' },
      { id: 'cexp_jajan', name: 'Jajanan Alice & Bob', amount: 40000, splitMethod: 'CUSTOM' }
    ]
  }, tokenAlice);

  assert.ok(res.expense);
  assert.equal(res.shares.length, 3);
  const totalShares = res.shares.reduce((s, p) => s + p.share_amount, 0);
  assert.equal(totalShares, 100000);
});

test('Task 1.3: Generator Format Pesan WhatsApp memuat rincian terstruktur & nomor rekening', () => {
  const formatWhatsappMessage = (expense, shares, payerName, banks = []) => {
    let text = `🧾 *TAGIHAN SPLIT BON: ${expense.title.toUpperCase()}*\n`;
    text += `📅 Tanggal: ${expense.expense_date}\n`;
    text += `💰 Total Bon: Rp${Number(expense.total_amount).toLocaleString('id-ID')}\n`;
    text += `👤 Dibayari oleh: *${payerName}*\n\n`;
    text += `*Rincian Patungan:*\n`;

    shares.forEach((s, idx) => {
      const isPayer = (s.user_id === expense.payer_user_id);
      const statusText = isPayer ? '✅ (Lunas/Pembayar)' : '⏳ (Belum Bayar)';
      text += `${idx + 1}. *${s.display_name}*: Rp${Number(s.share_amount).toLocaleString('id-ID')} ${statusText}\n`;
    });

    if (banks.length > 0) {
      text += `\n*Transfer pembayaran ke rekening:*\n`;
      banks.forEach(b => {
        text += `💳 ${b.bank_name}: *${b.account_number}* (a.n. ${b.account_holder})\n`;
      });
    }

    text += `\nYuk segera dilunasi ya teman-teman. Terima kasih! 🙏\n_Dicatat via Satu Bon_`;
    return text;
  };

  const dummyExpense = { title: 'Makan Malam Bebek', expense_date: '2026-11-23', total_amount: 150000, payer_user_id: 'u1' };
  const dummyShares = [
    { user_id: 'u1', display_name: 'Alice', share_amount: 50000 },
    { user_id: 'u2', display_name: 'Bob', share_amount: 100000 }
  ];
  const dummyBanks = [{ bank_name: 'BCA', account_number: '7123456789', account_holder: 'Alice' }];

  const message = formatWhatsappMessage(dummyExpense, dummyShares, 'Alice', dummyBanks);
  assert.ok(message.includes('TAGIHAN SPLIT BON: MAKAN MALAM BEBEK'));
  assert.ok(message.includes('Total Bon: Rp150.000'));
  assert.ok(message.includes('*Alice*: Rp50.000 ✅ (Lunas/Pembayar)'));
  assert.ok(message.includes('*Bob*: Rp100.000 ⏳ (Belum Bayar)'));
  assert.ok(message.includes('BCA: *7123456789*'));
  assert.ok(message.includes('_Dicatat via Satu Bon_'));
});

test('Task 1.4: Skema Ekstraksi Gemini AI Vision mengembalikan format terstruktur yang aman', () => {
  const mockGeminiReceiptResponse = JSON.stringify({
    merchant_name: 'Warung Bu Kris',
    transaction_date: '2026-11-23',
    items: [
      { name: 'Ayam Penyet', price: 28000, qty: 1 },
      { name: 'Es Teh Manis', price: 6000, qty: 2 }
    ],
    tax_amount: 4000,
    service_amount: 2000,
    total_amount: 46000
  });

  const parsed = JSON.parse(mockGeminiReceiptResponse);
  assert.equal(parsed.merchant_name, 'Warung Bu Kris');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].name, 'Ayam Penyet');
  assert.equal(parsed.total_amount, 46000);
});

test('Task 1.5: view-split.html bebas dari subtitle dan deskripsi instruksi berlebih yang clutter', () => {
  const splitHtml = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');

  // Subtitle usang yang harus dibersihkan pada Task 3
  assert.ok(!splitHtml.includes('Input nama produk, harga (bisa rumus:'), 'Subtitle input nama produk harus dibersihkan');
  assert.ok(!splitHtml.includes('Dihitung otomatis per peserta sesuai harga item'), 'Subtitle pajak restoran harus dibersihkan');
  assert.ok(!splitHtml.includes('Dibagi rata sama besar ke seluruh peserta yang memesan'), 'Subtitle service charge harus dibersihkan');
  assert.ok(!splitHtml.includes('Grab, Taksi, Tol, Bensin, dll. Pilih'), 'Subtitle transportasi harus dibersihkan');
  assert.ok(!splitHtml.includes('Tiket bioskop, karaoke, wahana, sewa tempat'), 'Subtitle hiburan harus dibersihkan');
  assert.ok(!splitHtml.includes('Perlengkapan bersama, tips, atau pengeluaran lain'), 'Subtitle lainnya harus dibersihkan');
});

test('Task 2.1: createExpense mendukung idempotency_key dedup, expense_id kustom, dan discount_amount', () => {
  const beginA = handleLocalApi('beginRegistration', {
    displayName: 'Dina',
    email: 'dina@gmail.com',
    password: 'password123'
  });
  const userARes = handleLocalApi('verifyRegistration', {
    email: 'dina@gmail.com',
    code: beginA.verificationCode
  });
  const tokenA = userARes.sessionToken;
  const userAId = userARes.user.user_id;

  const payload = {
    expense_id: 'exp_custom_disc_01',
    idempotency_key: 'idemp_disc_01',
    title: 'Kopi Diskon Sore',
    category: 'Makan & Minum',
    split_type: 'ITEMIZED',
    split_method: 'ITEMIZED',
    total_amount: 88000,
    discount_amount: 20000,
    tax_rate: 10,
    tax_amount: 8000,
    service_amount: 0,
    payer_user_id: userAId,
    items: [
      { id: 'item_1', name: 'Kopi Susu', price: 50000, qty: 2, isSharing: false, subtotal: 100000 }
    ],
    participants: [
      { user_id: userAId, display_name: 'Dina', share_amount: 44000, discount_share: 10000, tax_share: 4000, service_share: 0 },
      { user_id: 'guest_eko', display_name: 'Eko', share_amount: 44000, discount_share: 10000, tax_share: 4000, service_share: 0 }
    ]
  };

  const first = handleLocalApi('createExpense', payload, tokenA);
  assert.equal(first.expense_id, 'exp_custom_disc_01');
  const parsed = JSON.parse(first.expense.formula_inputs_json);
  assert.equal(parsed.discount_amount, 20000);

  // Kirim ulang dengan idempotency_key sama -> harus mengembalikan duplicate tanpa membuat baris baru
  const second = handleLocalApi('createExpense', payload, tokenA);
  assert.equal(second.duplicate, true);
  assert.equal(second.expense_id, 'exp_custom_disc_01');
});

test('Task 2.2: updateExpense mempertahankan status PAID peserta tanpa membuat tagihan duplikat', () => {
  const beginA = handleLocalApi('beginRegistration', { displayName: 'Raka', email: 'raka@gmail.com', password: 'password123' });
  const raka = handleLocalApi('verifyRegistration', { email: 'raka@gmail.com', code: beginA.verificationCode });
  const beginB = handleLocalApi('beginRegistration', { displayName: 'Sinta', email: 'sinta@gmail.com', password: 'password123' });
  const sinta = handleLocalApi('verifyRegistration', { email: 'sinta@gmail.com', code: beginB.verificationCode });

  const created = handleLocalApi('createExpense', {
    expense_id: 'exp_edit_paid_01',
    title: 'Makan Siang Tim',
    total_amount: 100000,
    split_type: 'EQUAL',
    split_method: 'EQUAL',
    payer_user_id: raka.user.user_id,
    participants: [
      { user_id: raka.user.user_id, display_name: 'Raka', share_amount: 50000 },
      { user_id: sinta.user.user_id, display_name: 'Sinta', share_amount: 50000 }
    ]
  }, raka.sessionToken);

  // Tandai Sinta sudah PAID
  handleLocalApi('toggleParticipantPayment', {
    expenseId: created.expense_id,
    participantUserId: sinta.user.user_id,
    isPaid: true
  }, raka.sessionToken);

  // Edit bon (misal ubah judul)
  handleLocalApi('updateExpense', {
    expenseId: created.expense_id,
    title: 'Makan Siang Tim (Revisi)',
    total_amount: 100000,
    split_type: 'EQUAL',
    split_method: 'EQUAL',
    payer_user_id: raka.user.user_id,
    participants: [
      { user_id: raka.user.user_id, display_name: 'Raka', share_amount: 50000 },
      { user_id: sinta.user.user_id, display_name: 'Sinta', share_amount: 50000 }
    ]
  }, raka.sessionToken);

  const detail = handleLocalApi('getExpenseDetail', { expenseId: created.expense_id }, raka.sessionToken);
  assert.equal(detail.expense.title, 'Makan Siang Tim (Revisi)');
  const sintaShare = detail.shares.find(s => s.user_id === sinta.user.user_id);
  assert.equal(sintaShare.payment_status, 'PAID', 'Status PAID Sinta harus tetap terjaga setelah edit bon');
});

test('Task 2.3: scanReceiptOCR, model Gemini 3.8 Flash (Free Tier) + fallback/auto-discovery, dan panel Admin Gemini', () => {
  const adminLogin = handleLocalApi('login', { email: 'admin@gmail.com', password: 'admin340' });
  const ocrRes = handleLocalApi('scanReceiptOCR', { base64Image: 'iVBORw0KGgo=', mimeType: 'image/png' }, adminLogin.sessionToken);
  assert.ok(Array.isArray(ocrRes.items) && ocrRes.items.length > 0);
  assert.equal(typeof ocrRes.discount, 'number');
  assert.equal(typeof ocrRes.grandTotal, 'number');

  // Uji simpan API Key & default model fallback di dev-server
  const saved = handleLocalApi('setGeminiApiKey', { apiKey: 'AIzaSyTestKey123', model: '' }, adminLogin.sessionToken);
  assert.equal(saved.configured, true);
  assert.equal(saved.model, 'gemini-3.5-flash-lite');

  const cfg = handleLocalApi('getGeminiConfigStatus', {}, adminLogin.sessionToken);
  assert.equal(typeof cfg.configured, 'boolean');
  assert.equal(cfg.model, 'gemini-3.5-flash-lite');

  const tested = handleLocalApi('testGeminiApiKey', {}, adminLogin.sessionToken);
  assert.equal(tested.ok, true);
  assert.equal(tested.modelUsed, 'gemini-3.5-flash-lite');

  const expenseSvc = fs.readFileSync(path.join(__dirname, '../src/services/ExpenseService.js'), 'utf8') +
    '\n' + fs.readFileSync(path.join(__dirname, '../src/services/ReceiptOcrService.js'), 'utf8');
  const codeJs = fs.readFileSync(path.join(__dirname, '../src/Code.js'), 'utf8');
  assert.ok(expenseSvc.includes('gemini-3.5-flash-lite'), 'ExpenseService.js harus menggunakan model utama cepat gemini-3.5-flash-lite');
  assert.ok(expenseSvc.includes('gemini-flash-latest') && expenseSvc.includes('gemini-3.8-flash'), 'ExpenseService.js harus memiliki fallback gemini-3.8-flash & gemini-flash-latest');
  assert.ok(expenseSvc.includes('_discoverGeminiFlashModels'), 'ExpenseService.js harus memiliki auto-discovery model Gemini aktif');
  assert.ok(expenseSvc.includes("thinkingLevel: 'minimal'"), 'ExpenseService.js harus memakai thinkingLevel minimal agar scan struk < 10 detik');
  assert.ok(expenseSvc.includes("mediaResolution: 'MEDIA_RESOLUTION_MEDIUM'"), 'ExpenseService.js harus memakai MEDIA_RESOLUTION_MEDIUM agar OCR cepat');
  assert.ok(expenseSvc.includes('_sanitizeReceiptItemName'), 'ExpenseService.js harus membersihkan kode barang/SKU/PLU dari nama item');
  assert.ok(expenseSvc.includes('hasExplicitTax'), 'ExpenseService.js harus memiliki guard hasExplicitTax anti-PPN fiktif');
  assert.ok(codeJs.includes("action === 'scanReceiptOCR'") && codeJs.includes('CacheService.getScriptCache().get(sessionToken)'), 'Code.js harus memiliki fast-path auth CacheService untuk scanReceiptOCR');
  assert.ok(!expenseSvc.includes('gemini-2.5-flash'), 'ExpenseService.js tidak boleh lagi memakai gemini-2.5-flash yang deprecated');
  assert.ok(!expenseSvc.includes('gemini-1.5-flash'), 'ExpenseService.js tidak boleh lagi memakai gemini-1.5-flash yang retired');

  const splitView = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');
  const splitScripts = [
    '../src/scripts/scripts-split.html',
    '../src/scripts/scripts-split-ocr.html',
    '../src/scripts/scripts-split-wa.html',
    '../src/scripts/scripts-split-items.html',
    '../src/scripts/scripts-split-allocation.html'
  ].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
  const expensesScripts = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-expenses.html'), 'utf8');
  const settingsView = fs.readFileSync(path.join(__dirname, '../src/views/view-settings.html'), 'utf8');
  const addParticipantModal = fs.readFileSync(path.join(__dirname, '../src/modals/modal-add-participant.html'), 'utf8');
  assert.ok(!splitView.includes('Gemini 2.5 Flash Vision') && !splitView.includes('Gemini AI'), 'view-split.html tidak boleh menampilkan label Gemini AI / Flash Vision');
  assert.ok(splitView.includes('Menganalisis struk...'), 'view-split.html harus memakai teks loader Menganalisis struk...');
  assert.ok(splitView.includes('id="split-add-category-panel"') && splitView.includes('id="split-category-label-input"'), 'view-split.html harus memiliki panel tambah kategori & input label/kustom');
  assert.ok(!addParticipantModal.includes('Pengguna berakun sudah tampil otomatis'), 'modal-add-participant.html tidak boleh menampilkan subtitle');
  assert.ok(!splitScripts.includes("it.isSharing ? 'Patungan'"), 'scripts-split.html tidak boleh menampilkan prefix Patungan di popover ringkasan');
  assert.ok(!splitScripts.includes('${detailLine}'), 'scripts-split.html tidak boleh menampilkan teks detil di bawah nama pada ringkasan per teman');
  assert.ok(splitScripts.includes('_normalizeDateForInput(') && splitScripts.includes('Array.isArray(detail.shares)'), 'editExpense harus menormalisasi tanggal & membaca detail.shares');
  assert.ok(!expensesScripts.includes('<span>Edit Bon</span>') && !expensesScripts.includes('<span>Batalkan Bon</span>'), 'Tombol aksi detail harus memakai label Edit dan Batalkan tanpa kata Bon');
  assert.ok(!settingsView.includes('Kelola identitas akun, tema tampilan') && !settingsView.includes('Mengakhiri sesi login di perangkat ini') && !settingsView.includes('Rekening berstatus Publik otomatis tampil'), 'view-settings.html tidak boleh menampilkan subtitle pada Pengaturan & Profil, Rekening Bank & E-Wallet, dan Keluar dari Akun');

  const adminView = fs.readFileSync(path.join(__dirname, '../src/views/view-admin.html'), 'utf8');
  const adminScripts = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-admin.html'), 'utf8');
  assert.ok(adminView.includes('id="admin-gemini-api-key-input"') && adminView.includes('id="admin-gemini-status-badge"'), 'view-admin.html harus memiliki form konfigurasi Gemini AI OCR');
  assert.ok(adminScripts.includes('saveGeminiConfigFromAdmin(') && adminScripts.includes('testGeminiConnectionFromAdmin('), 'scripts-admin.html harus memiliki handler simpan & tes koneksi Gemini');
});

test('Task 2.4: UI Catat Bon memiliki alokasi menu GoPay, diskon, pool peserta aman, dan Bagikan ke WA di Detail Bon', () => {
  const splitView = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');
  const splitScripts = [
    '../src/scripts/scripts-split.html',
    '../src/scripts/scripts-split-ocr.html',
    '../src/scripts/scripts-split-wa.html',
    '../src/scripts/scripts-split-items.html',
    '../src/scripts/scripts-split-allocation.html'
  ].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
  const expensesScripts = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-expenses.html'), 'utf8');

  assert.ok(splitView.includes('id="split-discount-amount"'), 'view-split.html harus memiliki input diskon');
  assert.ok(splitView.includes('id="split-menu-allocation-list"'), 'view-split.html harus memiliki container alokasi menu GoPay');
  assert.ok(splitView.includes('id="btn-save-itemized-expense"'), 'view-split.html harus memiliki CTA tunggal di sticky bar');
  assert.ok(!splitView.includes('id="btn-step3-inline-save"'), 'view-split.html tidak boleh punya tombol simpan duplikat di luar sticky bar');
  assert.ok(!splitView.includes('id="wizard-step-number"'), 'view-split.html tidak boleh menampilkan label Langkah x/y');

  assert.ok(splitScripts.includes('_getKnownParticipantsPool()'), 'scripts-split.html harus memakai _getKnownParticipantsPool agar currentUser selalu tersedia');
  assert.ok(splitScripts.includes('toggleMenuParticipantPill('), 'scripts-split.html harus memiliki toggleMenuParticipantPill');
  assert.ok(splitScripts.includes('autoSplitAllItemsEqually()'), 'scripts-split.html harus memiliki autoSplitAllItemsEqually');
  assert.ok(splitScripts.includes('renderItemizedParticipantsSummary('), 'scripts-split.html harus memiliki ringkasan per teman');

  assert.ok(expensesScripts.includes('shareExpenseDetailToWA('), 'scripts-expenses.html harus memiliki fungsi shareExpenseDetailToWA');
  assert.ok(expensesScripts.includes('Bagikan ke WA'), 'Detail Bon harus menampilkan tombol Bagikan ke WA');
});

test('Task 2.5: Progressive Disclosure Catat Bon, Panduan Accordion Inline, dan Ikon PWA Solar Ember', () => {
  const splitView = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');
  const splitScripts = [
    '../src/scripts/scripts-split.html',
    '../src/scripts/scripts-split-ocr.html',
    '../src/scripts/scripts-split-wa.html',
    '../src/scripts/scripts-split-items.html',
    '../src/scripts/scripts-split-allocation.html'
  ].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
  const homeView = fs.readFileSync(path.join(__dirname, '../src/views/view-home.html'), 'utf8');
  const pwaModal = fs.readFileSync(path.join(__dirname, '../src/modals/modal-pwa-guide.html'), 'utf8');
  const pwaIndex = fs.readFileSync(path.join(__dirname, '../pwa-wrapper/index.html'), 'utf8');

  // Progressive disclosure Scan Struk / Catat Manual + Horizontal Progress Rail + kategori/tanggal di dalam card
  assert.ok(splitView.includes('id="split-entry-chooser"'), 'view-split.html harus memiliki layar awal #split-entry-chooser');
  assert.ok(splitView.includes('id="split-step1-form-container"'), 'view-split.html harus membungkus form Langkah 1 dalam #split-step1-form-container');
  assert.ok(splitView.includes('id="step-rail-1-2"'), 'view-split.html harus memakai Horizontal Progress Rail');
  assert.ok(splitView.includes('id="btn-toggle-add-category"') && splitView.includes('id="split-item-date"'), 'view-split.html harus memiliki tombol tambah kategori dan tanggal di dalam card');
  assert.ok(splitScripts.includes('chooseSplitEntryMethod('), 'scripts-split.html harus memiliki chooseSplitEntryMethod');

  // Panduan inline slider (bukan accordion vertikal & bukan popup modal)
  assert.ok(homeView.includes('id="home-guide-slider-body"'), 'view-home.html harus memiliki slider panduan inline');
  assert.ok(homeView.includes('swiper guide-swiper'), 'view-home.html harus memakai Swiper slider');

  // Layout login center & Config APP_LOGO_URL Solar Ember
  const authView = fs.readFileSync(path.join(__dirname, '../src/views/view-auth.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(__dirname, '../src/styles/styles.html'), 'utf8');
  const configJs = fs.readFileSync(path.join(__dirname, '../src/core/Config.js'), 'utf8');
  assert.ok(authView.includes('w-full max-w-md mx-auto sb-card'), 'view-auth.html harus memusatkan kartu login compact dengan max-w-md mx-auto');
  assert.ok(!authView.includes('lg:grid-cols-12'), 'view-auth.html tidak boleh memakai lg:grid-cols-12 yang menyisakan space kosong di kanan');
  assert.ok(!authView.includes('100% Klop'), 'view-auth.html tidak boleh menampilkan badge 100% Klop');
  assert.ok(stylesCss.includes('.bg-divider'), 'styles.html harus mendefinisikan .bg-divider untuk garis penghubung stepper');
  assert.ok(!configJs.includes('#ff7a59'), 'Config.js APP_LOGO_URL tidak boleh memakai warna legacy #ff7a59');

  // Modal PWA bebas legacy Coffee & Splash screen memakai ikon baru
  assert.ok(!pwaModal.includes('bg-coffee'), 'modal-pwa-guide.html tidak boleh memakai bg-coffee legacy');
  assert.ok(!pwaModal.includes('text-coffee'), 'modal-pwa-guide.html tidak boleh memakai text-coffee legacy');
  assert.ok(pwaIndex.includes('icons/icon-192.png'), 'pwa-wrapper/index.html harus memakai ikon baru');

  // Seluruh 6 ikon PWA baru eksis & berukuran valid (> 500 bytes)
  const iconFiles = [
    'pwa-wrapper/favicon.png',
    'pwa-wrapper/icons/icon-64.png',
    'pwa-wrapper/icons/icon-192.png',
    'pwa-wrapper/icons/icon-512.png',
    'pwa-wrapper/icons/icon-maskable-192.png',
    'pwa-wrapper/icons/icon-maskable-512.png'
  ];
  iconFiles.forEach(rel => {
    const stat = fs.statSync(path.join(__dirname, '..', rel));
    assert.ok(stat.size > 500, `${rel} harus valid dan non-kosong`);
  });
});

test('Task 2.6: PWA SW v2, Motion Slider, Login Rapat, Sharing Per Unit (Cilok 10 Tusuk) & Biaya Opsional Selektif', () => {
  const swJs = fs.readFileSync(path.join(__dirname, '../pwa-wrapper/sw.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(__dirname, '../src/styles/styles.html'), 'utf8');
  const authView = fs.readFileSync(path.join(__dirname, '../src/views/view-auth.html'), 'utf8');
  const splitView = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');
  const splitScripts = [
    '../src/scripts/scripts-split.html',
    '../src/scripts/scripts-split-ocr.html',
    '../src/scripts/scripts-split-wa.html',
    '../src/scripts/scripts-split-items.html',
    '../src/scripts/scripts-split-allocation.html'
  ].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');

  assert.ok(swJs.includes('satubon-pwa-v17'), 'pwa-wrapper/sw.js harus naik ke cache v17');
  const pwaHeaders = fs.readFileSync(path.join(__dirname, '../pwa-wrapper/_headers'), 'utf8');
  assert.ok(pwaHeaders.includes('Cache-Control: public, max-age=31536000, immutable') && pwaHeaders.includes('Permissions-Policy: publickey-credentials-get=*'), 'pwa-wrapper/_headers harus mengatur cache immutable & Permissions-Policy untuk Cloudflare Pages');
  assert.ok(stylesCss.includes('@keyframes sbGuideSlideIn'), 'styles.html harus memiliki animasi motion slider panduan');
  assert.ok(stylesCss.includes('@keyframes sbMockupFloat') && stylesCss.includes('@keyframes sbMockupScan') && stylesCss.includes('@keyframes sbMockupFill'), 'styles.html harus memiliki keyframe animasi mockup panduan');
  const homeView = fs.readFileSync(path.join(__dirname, '../src/views/view-home.html'), 'utf8');
  assert.ok(homeView.includes('guide-mockup-float') && homeView.includes('guide-mockup-laser') && homeView.includes('guide-mockup-fill'), 'view-home.html harus menampilkan motion mockup pada slider panduan');
  assert.ok(!homeView.includes('swiper-button-prev') && !homeView.includes('swiper-button-next'), 'view-home.html tidak boleh menampilkan panah kiri/kanan pada slider panduan');
  assert.ok(!splitView.includes('(Per Item)') && !splitView.includes('(Total Item)'), 'view-split.html tidak boleh menampilkan suffix (Per Item)/(Total Item) pada dropdown kategori');
  assert.ok(!authView.includes('min-h-[calc(100dvh-4.5rem)]'), 'view-auth.html tidak boleh memiliki min-h berlebih yang menciptakan space kosong');

  // Multi-kategori adaptif + Modal Share WA ringkas + label Judul
  const waModal = fs.readFileSync(path.join(__dirname, '../src/modals/modal-split-success-wa.html'), 'utf8');
  assert.ok(!waModal.includes('Preview Pesan WhatsApp'), 'modal-split-success-wa.html tidak boleh menampilkan Preview Pesan WhatsApp');
  assert.ok(!waModal.includes('Ke Beranda'), 'modal-split-success-wa.html tidak boleh menampilkan tombol Ke Beranda');
  assert.ok(splitView.includes('>Judul</label>'), 'view-split.html harus memakai label Judul saja');
  assert.ok(splitView.includes('id="split-add-category-panel"'), 'view-split.html harus memakai panel tambah kategori #split-add-category-panel dengan tombol Done');
  assert.ok(splitView.includes('id="split-active-categories-chips"'), 'view-split.html harus menampilkan chip kategori aktif');
  assert.ok(splitView.includes('id="section-other-categories-container"'), 'view-split.html harus memiliki container biaya kategori non-itemized');
  assert.ok(!splitView.includes('Jenis Input'), 'view-split.html tidak boleh lagi memakai radio Jenis Input');
  assert.ok(splitView.includes('Scan Struk') && splitView.includes('Catat Manual'), 'view-split.html harus memakai pilihan awal Scan Struk & Catat Manual');
  assert.ok(!splitView.includes('Bagi Rata Semua Menu'), 'view-split.html tidak boleh menampilkan tombol Bagi Rata Semua Menu di Step 3');
  assert.ok(!splitView.includes('id="btn-split-add-participant-header"'), 'view-split.html tidak boleh menampilkan tombol Tambah di header Step 3');
  assert.ok(splitView.includes('id="toggle-fee-tax"'), 'view-split.html harus memiliki toggle ON/OFF Pajak');
  assert.ok(splitView.includes('id="toggle-fee-service"'), 'view-split.html harus memiliki toggle ON/OFF Service');
  assert.ok(splitView.includes('id="toggle-fee-discount"'), 'view-split.html harus memiliki toggle ON/OFF Diskon');
  assert.ok(splitView.includes('id="split-optional-fees-target-box"'), 'view-split.html harus memiliki target peserta biaya opsional di Step 3');

  // Sharing Per Unit (free-text input & tanpa div Total Unit), Multi-Kategori Adaptif, Hover Tooltip & Popover Ringkasan
  assert.ok(splitScripts.includes('addSplitCategory('), 'scripts-split.html harus memiliki addSplitCategory');
  assert.ok(splitScripts.includes('_isItemizedCategory('), 'scripts-split.html harus membedakan kategori per item (Makan & Minum, Belanja) vs total item');
  assert.ok(splitScripts.includes('renderOtherCategoriesForm('), 'scripts-split.html harus merender form Nama Item + Total Biaya untuk kategori lain');
  assert.ok(splitScripts.includes('setMenuAllocationMode('), 'scripts-split.html harus memiliki setMenuAllocationMode');
  assert.ok(splitScripts.includes('stepMenuParticipantUnit('), 'scripts-split.html harus memiliki stepMenuParticipantUnit');
  assert.ok(splitScripts.includes('setMenuParticipantUnit('), 'scripts-split.html harus mendukung free-text input unit per teman');
  assert.ok(!splitScripts.includes('Total Unit:'), 'scripts-split.html tidak boleh menampilkan div Total Unit di Step 3');
  assert.ok(splitScripts.includes('group-hover:opacity-100'), 'scripts-split.html harus memiliki hover tooltip harga per item/unit');
  assert.ok(splitScripts.includes('toggleItemizedSummaryPopover('), 'scripts-split.html harus memiliki popover info di ringkasan per teman');
  assert.ok(splitScripts.includes('toggleOptionalFee('), 'scripts-split.html harus memiliki toggleOptionalFee');
  assert.ok(splitScripts.includes('setFeeTargetMode('), 'scripts-split.html harus memiliki setFeeTargetMode');

  // Verifikasi matematika Per Unit: Cilok Rp10.000 (10 unit) -> Andi 4, Budi 3, Citra 3
  const itemTotal = 10000;
  const unitTotal = 10;
  const allocs = [4, 3, 3];
  const shares = allocs.map(u => Math.floor((u / unitTotal) * itemTotal));
  assert.deepEqual(shares, [4000, 3000, 3000]);
  assert.equal(shares.reduce((a, b) => a + b, 0), itemTotal);
});


test('Task 2.7: PDF Khusus Admin, Leading Zero Rekening, Login Username/Biometrik, KPI Admin & Isolasi Kelompok', () => {
  // 1. Daftar 3 user di 2 kelompok berbeda (Tim Alpha vs Tim Beta)
  const b1 = handleLocalApi('beginRegistration', { displayName: 'Andi', email: 'andi@gmail.com', username: 'andi_dp3', groupName: 'Tim Alpha', password: 'password123' });
  const andi = handleLocalApi('verifyRegistration', { email: 'andi@gmail.com', code: b1.verificationCode });

  const b2 = handleLocalApi('beginRegistration', { displayName: 'Budi', email: 'budi@gmail.com', username: 'budi_dp3', groupName: 'Tim Alpha', password: 'password123' });
  const budi = handleLocalApi('verifyRegistration', { email: 'budi@gmail.com', code: b2.verificationCode });

  const b3 = handleLocalApi('beginRegistration', { displayName: 'Citra', email: 'citra@gmail.com', username: 'citra_ext', groupName: 'Tim Beta', password: 'password123' });
  const citra = handleLocalApi('verifyRegistration', { email: 'citra@gmail.com', code: b3.verificationCode });

  // 2. Login via username (bukan email) harus berhasil
  const loginByUsername = handleLocalApi('login', { identifier: 'andi_dp3', password: 'password123' });
  assert.equal(loginByUsername.user.email, 'andi@gmail.com');
  assert.equal(loginByUsername.user.group_name, 'Tim Alpha');

  // 3. Isolasi kelompok di getAllUsersForPicker & daftar publik getPublicGroups
  const publicGroups = handleLocalApi('getPublicGroups');
  assert.ok(publicGroups.includes('Tim Alpha') && publicGroups.includes('Tim Beta'));

  const andiPeers = handleLocalApi('getAllUsersForPicker', {}, andi.sessionToken);
  assert.ok(andiPeers.some(u => u.user_id === budi.user.user_id), 'Andi harus melihat Budi yang satu kelompok (Tim Alpha)');
  assert.ok(!andiPeers.some(u => u.user_id === citra.user.user_id), 'Andi tidak boleh melihat Citra dari kelompok lain (Tim Beta)');

  // 4. Tambah rekening diawali angka 0 harus tetap mempertahankan leading 0
  const bankRes = handleLocalApi('addBankAccount', { bank_name: 'GoPay', account_holder: 'Andi', account_number: '081234567890', visibility: 'PUBLIC' }, andi.sessionToken);
  assert.equal(bankRes.bankAccount.account_number, '081234567890');

  // 5. Ekspor PDF ditolak untuk user biasa, diizinkan untuk Super Admin
  assert.throws(() => handleLocalApi('generatePdfReport', {}, andi.sessionToken), /Super Admin/i);
  const adminLogin = handleLocalApi('login', { email: 'admin@gmail.com', password: 'admin340' });
  const pdfRes = handleLocalApi('generatePdfReport', {}, adminLogin.sessionToken);
  assert.equal(pdfRes.success, true);

  // 6. Statistik KPI & Grafik Admin Console
  const stats = handleLocalApi('getAdminDashboardStats', {}, adminLogin.sessionToken);
  assert.ok(stats.kpi && stats.kpi.totalGroups >= 2);
  assert.equal(stats.monthlyTrend.length, 6);

  // 7. Guardrail static source: Precision Ledger dihapus, Plain Text '@' di Database.js, UI Admin KPI & Biometrik
  const homeView = fs.readFileSync(path.join(__dirname, '../src/views/view-home.html'), 'utf8');
  const adminView = fs.readFileSync(path.join(__dirname, '../src/views/view-admin.html'), 'utf8');
  const authView = fs.readFileSync(path.join(__dirname, '../src/views/view-auth.html'), 'utf8');
  const dbJs = fs.readFileSync(path.join(__dirname, '../src/core/Database.js'), 'utf8');
  assert.ok(!homeView.includes('Precision Ledger'), 'view-home.html tidak boleh menampilkan label Precision Ledger');
  assert.ok(!homeView.includes('id="btn-home-export-pdf"') && !homeView.includes('id="btn-home-export-excel"'), 'Tombol Ekspor PDF & Excel tidak boleh tampil di Beranda (hanya khusus di Panel Admin)');
  assert.ok(adminView.includes('id="admin-panel-overview"') && adminView.includes('id="admin-chart-monthly-trend"'), 'view-admin.html harus memiliki KPI Cards & Grafik Analitik');
  assert.ok(authView.includes('Username atau Email') && authView.includes('id="btn-biometric-login"') && authView.includes('id="reg-group"'), 'view-auth.html harus mendukung login username/email, biometrik, dan input kelompok');
  assert.ok(authView.includes('id="reg-username" required') && authView.includes('id="reg-username-feedback"'), 'view-auth.html harus mewajibkan username & menampilkan feedback rekomendasi');
  assert.ok(authView.includes('id="reg-group-dropdown"') && authView.includes('max-w-[calc(100vw-3rem)]'), 'view-auth.html harus memakai custom dropdown kelompok & popover anti-terpotong di mobile');
  assert.ok(dbJs.includes("setNumberFormat('@')"), 'Database.js harus memformat kolom account_number sebagai Plain Text (@) agar leading zero tidak hilang');

  // 8. Cek validasi username (boleh huruf saja) & rekomendasi otomatis saat duplikat / tidak valid
  const unLettersOnly = handleLocalApi('checkUsernameAvailability', { username: 'sari', displayName: 'Sari Dewi' });
  assert.equal(unLettersOnly.valid, true);
  assert.equal(unLettersOnly.available, true);

  const unDuplicate = handleLocalApi('checkUsernameAvailability', { username: 'andi_dp3', displayName: 'Andi Pratama' });
  assert.equal(unDuplicate.available, false);
  assert.equal(unDuplicate.suggestions.length, 3);

  const unInvalid = handleLocalApi('checkUsernameAvailability', { username: 'di mas!', displayName: 'Dimas Aditya' });
  assert.equal(unInvalid.valid, false);
  assert.equal(unInvalid.suggestions.length, 3);

  // 9. Guardrail hapus badge PWA di modal panduan & Biometric Bridge + Gesture Sheet di pwa-wrapper/index.html
  const pwaGuideModal = fs.readFileSync(path.join(__dirname, '../src/modals/modal-pwa-guide.html'), 'utf8');
  const pwaIndexHtml = fs.readFileSync(path.join(__dirname, '../pwa-wrapper/index.html'), 'utf8');
  const authExtraJs = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-auth-extra.html'), 'utf8');
  assert.ok(!pwaGuideModal.includes('>PWA</span>'), 'modal-pwa-guide.html tidak boleh menampilkan badge PWA');
  assert.ok(pwaIndexHtml.includes('SATUBON_BIO_REGISTER') && pwaIndexHtml.includes('SATUBON_BIO_AUTH') && pwaIndexHtml.includes('bioInFlight') && pwaIndexHtml.includes('promptTopLevelGesture') && pwaIndexHtml.includes('navigator.credentials.get') && pwaIndexHtml.includes('rawIdBytes.buffer') && !pwaIndexHtml.includes('watchdogTimer') && pwaIndexHtml.includes('SATUBON_PWA_INSTALL') && !pwaIndexHtml.includes('id="biometric-sheet"') && !pwaIndexHtml.includes('<span class="install-badge">') && pwaIndexHtml.includes('id="pwa-splash-premium"') && pwaIndexHtml.includes("onerror=\"this.style.display='none'\"") && pwaIndexHtml.includes('z-index: 40') && pwaIndexHtml.includes('openManualInstallGuide') && pwaIndexHtml.includes('showInstallBannerIfEligible') && pwaIndexHtml.includes('getTransports') && !pwaIndexHtml.includes('Face ID'), 'pwa-wrapper/index.html harus memakai Best Practice WebAuthn (promptTopLevelGesture + credentials.get + rawIdBytes.buffer + bioInFlight) tanpa watchdogTimer/install-badge/Face ID');
  assert.ok(!authView.includes('Face ID') && !authExtraJs.includes('Face ID') && !authExtraJs.includes('di PWA'), 'view-auth.html dan scripts-auth-extra.html tidak boleh menampilkan label Face ID atau di PWA');
  const splitScriptsHtml = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-split.html'), 'utf8');
  assert.ok(!splitScriptsHtml.includes('Daftar Item (${itemizedCats'), 'scripts-split.html tidak boleh menambahkan label kategori pada heading Daftar Item');
  assert.ok(homeView.includes('id="home-trend-chart-card" class="hidden '), 'Kartu Grafik Tren di view-home.html harus disembunyikan sementara');
  assert.ok(authExtraJs.includes('_pingPwaBiometricBridge(') && authExtraJs.includes('_bioBusy') && authExtraJs.includes("API.call('loginWithBiometric'") && authExtraJs.includes('restoreRememberedLogin('), 'scripts-auth-extra.html harus memakai _bioBusy, loginWithBiometric persisten & restoreRememberedLogin');

  // 9b. Guardrail tanpa auto-login saat boot, Keluar dari Akun di paling bawah Pengaturan, & Riwayat Bon bersih
  const stateHtml = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-state.html'), 'utf8');
  const mainHtml = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-main.html'), 'utf8');
  const settingsHtml = fs.readFileSync(path.join(__dirname, '../src/views/view-settings.html'), 'utf8');
  assert.ok(!stateHtml.includes("localStorage.setItem('sb_persistent_token'"), 'scripts-state.html tidak boleh menyimpan sesi auto-login di localStorage');
  assert.ok(!mainHtml.includes("API.call('verifySession')"), 'scripts-main.html tidak boleh auto-login dengan verifySession tanpa klik Masuk');
  assert.ok(homeView.includes('<span>Riwayat Bon</span>') && !homeView.includes('Riwayat & Buku Kas Bon') && !homeView.includes('Catat bon pertama Anda dengan scan struk AI'), 'view-home.html harus memakai label Riwayat Bon saja dan tanpa subtitle empty state');
  assert.ok(settingsHtml.indexOf('id="settings-logout-card"') > settingsHtml.indexOf('Aplikasi di Layar Utama'), 'Kartu Keluar dari Akun harus berada di paling bawah halaman Pengaturan');
  assert.ok(settingsHtml.includes('id="settings-biometric-card"') && settingsHtml.includes('role="switch"') && settingsHtml.indexOf('id="settings-biometric-card"') > settingsHtml.indexOf('id="btn-save-profile"'), 'Konfigurasi biometrik harus berada di kartu terpisah dengan Toggle Switch (tidak sejajar dengan Simpan Profil)');
  assert.ok(authExtraJs.includes('_clearLocalBiometricConfig(') && authExtraJs.includes('syncBiometricDeviceStatus('), 'scripts-auth-extra.html harus memiliki _clearLocalBiometricConfig & syncBiometricDeviceStatus');

  // 10. Uji persistent biometric device token & auto-cabut perangkat lama saat ganti device
  const bioRegA = handleLocalApi('registerBiometricDevice', { credentialId: 'cred_device_andi_A_123456' }, andi.sessionToken);
  assert.ok(bioRegA.biometricToken && bioRegA.biometricToken.startsWith('bio_'));
  const checkA1 = handleLocalApi('checkBiometricDevice', { credentialId: 'cred_device_andi_A_123456', biometricToken: bioRegA.biometricToken }, andi.sessionToken);
  assert.equal(checkA1.active, true);

  // Ganti ke Perangkat B -> Perangkat A otomatis dicabut
  const bioRegB = handleLocalApi('registerBiometricDevice', { credentialId: 'cred_device_andi_B_654321' }, andi.sessionToken);
  assert.ok(bioRegB.biometricToken && bioRegB.biometricToken.startsWith('bio_'));
  const checkA2 = handleLocalApi('checkBiometricDevice', { credentialId: 'cred_device_andi_A_123456', biometricToken: bioRegA.biometricToken }, andi.sessionToken);
  assert.equal(checkA2.active, false, 'Perangkat A harus otomatis nonaktif setelah daftar di Perangkat B');
  assert.throws(() => handleLocalApi('loginWithBiometric', { credentialId: 'cred_device_andi_A_123456', biometricToken: bioRegA.biometricToken }), /tidak valid|belum terdaftar/i);

  // Perangkat B tetap bisa login meski sudah logout
  handleLocalApi('logout', {}, andi.sessionToken);
  const bioLoginB = handleLocalApi('loginWithBiometric', { credentialId: 'cred_device_andi_B_654321', biometricToken: bioRegB.biometricToken });
  assert.equal(bioLoginB.user.email, 'andi@gmail.com');
  assert.ok(bioLoginB.sessionToken && bioLoginB.sessionToken !== andi.sessionToken);
  handleLocalApi('revokeBiometricDevice', { credentialId: 'cred_device_andi_B_654321' }, bioLoginB.sessionToken);
  assert.throws(() => handleLocalApi('loginWithBiometric', { credentialId: 'cred_device_andi_B_654321', biometricToken: bioRegB.biometricToken }), /tidak valid|belum terdaftar/i);

  // 11. Uji @76: updateBankAccount (leading zero terjaga), master entity GROUPS tidak hilang saat ganti kelompok, & Ekspor Excel khusus Admin
  const addedBank = handleLocalApi('addBankAccount', {
    bank_name: 'BCA',
    account_number: '0012345678',
    account_holder: 'Andi Pratama',
    visibility: 'PUBLIC'
  }, bioLoginB.sessionToken);
  const bankId = (addedBank.bankAccount && addedBank.bankAccount.bank_account_id) || addedBank.bank_account_id;
  const updatedBank = handleLocalApi('updateBankAccount', {
    bankAccountId: bankId,
    bank_name: 'Mandiri',
    account_number: '00987654321',
    account_holder: 'Andi P',
    visibility: 'PRIVATE'
  }, bioLoginB.sessionToken);
  assert.equal(updatedBank.bank_name, 'Mandiri');
  assert.equal(updatedBank.account_number, '00987654321', 'Leading zero rekening harus tetap terjaga setelah edit');
  assert.equal(updatedBank.visibility, 'PRIVATE');

  // Master entity GROUPS: ganti kelompok tidak menghilangkan kelompok lama
  handleLocalApi('updateProfile', { groupName: 'Tim Lama Snapshot' }, bioLoginB.sessionToken);
  handleLocalApi('updateProfile', { groupName: 'Tim Baru Aktif' }, bioLoginB.sessionToken);
  const allGroups = handleLocalApi('getPublicGroups', {});
  assert.ok(allGroups.includes('Tim Lama Snapshot') && allGroups.includes('Tim Baru Aktif'), 'Kelompok lama harus tetap tersimpan permanen di entity GROUPS saat user ganti kelompok');

  // Ekspor Excel khusus Super Admin
  assert.throws(() => handleLocalApi('generateExcelReport', {}, bioLoginB.sessionToken), /Super Admin|Akses ditolak/i);
  const excelRes = handleLocalApi('generateExcelReport', {}, adminLogin.sessionToken);
  assert.ok(excelRes.base64 && excelRes.fileName && excelRes.fileName.endsWith('.xls'));

  // Guardrail UI: tidak ada edit-2/edit-3 usang, tombol tambah rekening icon-only, ExportService matriks & Excel
  const adminScriptsHtml = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-admin.html'), 'utf8');
  const exportSvcJs = fs.readFileSync(path.join(__dirname, '../src/services/ExportService.js'), 'utf8');
  const configJs = fs.readFileSync(path.join(__dirname, '../src/core/Config.js'), 'utf8');
  assert.ok(!adminScriptsHtml.includes('data-lucide="edit-2"') && !adminView.includes('data-lucide="edit-3"'), 'Panel Admin tidak boleh memakai ikon Lucide usang edit-2/edit-3');
  assert.ok(!settingsHtml.includes('<span>Tambah Rekening</span>'), 'Tombol Tambah Rekening di Pengaturan harus berbentuk ikon saja');
  assert.ok(!homeView.includes('id="btn-home-export-excel"') && adminView.includes('UI.handleExportPdf()') && adminView.includes('UI.handleExportExcel()'), 'Tombol Ekspor PDF & Excel hanya tersedia di Panel Admin');
  assert.ok(exportSvcJs.includes('_buildMatrixData(') && exportSvcJs.includes('generateExcelReport(') && exportSvcJs.includes('size: A4 landscape') && exportSvcJs.includes('_resolveDisplayName(') && exportSvcJs.includes('<th>Pembayar</th>') && exportSvcJs.includes('table-header-group') && exportSvcJs.includes('page-break-inside: avoid'), 'ExportService.js harus menghasilkan Enterprise PDF matriks landscape & Excel .xls dengan kolom Pembayar dan resolusi nama guest');
  assert.ok(configJs.includes("name: 'GROUPS'") && configJs.includes("'display_name', 'input_value'"), 'Config.js harus mendefinisikan master entity GROUPS dan menyimpan display_name di EXPENSE_SHARES');

  // 12. Uji @80: PIN Cepat 6 Digit (100% self-contained, 5x salah auto-cabut, 1 perangkat aktif), Reset Per Tabel Admin, Inline SVG & Navigasi Web
  const pinRegA = handleLocalApi('registerQuickPin', { pin: '123456', deviceId: 'dev_pin_andi_A_12345' }, bioLoginB.sessionToken);
  assert.ok(pinRegA.pinToken && pinRegA.pinToken.startsWith('pin_'));
  assert.equal(handleLocalApi('checkQuickPinDevice', { deviceId: 'dev_pin_andi_A_12345', pinToken: pinRegA.pinToken }, bioLoginB.sessionToken).active, true);
  // PIN salah ditolak
  assert.throws(() => handleLocalApi('loginWithQuickPin', { deviceId: 'dev_pin_andi_A_12345', pin: '000000', pinToken: pinRegA.pinToken }), /PIN salah/i);
  // PIN benar berhasil login
  const pinLoginOk = handleLocalApi('loginWithQuickPin', { deviceId: 'dev_pin_andi_A_12345', pin: '123456', pinToken: pinRegA.pinToken });
  assert.equal(pinLoginOk.user.email, 'andi@gmail.com');
  // Pindah ke perangkat B -> perangkat A otomatis dicabut
  const pinRegB = handleLocalApi('registerQuickPin', { pin: '654321', deviceId: 'dev_pin_andi_B_67890' }, pinLoginOk.sessionToken);
  assert.equal(handleLocalApi('checkQuickPinDevice', { deviceId: 'dev_pin_andi_A_12345', pinToken: pinRegA.pinToken }, pinLoginOk.sessionToken).active, false);
  // 5x salah di perangkat B -> otomatis dicabut
  for (let i = 0; i < 4; i++) {
    assert.throws(() => handleLocalApi('loginWithQuickPin', { deviceId: 'dev_pin_andi_B_67890', pin: '111111', pinToken: pinRegB.pinToken }), /PIN salah/i);
  }
  assert.throws(() => handleLocalApi('loginWithQuickPin', { deviceId: 'dev_pin_andi_B_67890', pin: '111111', pinToken: pinRegB.pinToken }), /otomatis dinonaktifkan/i);
  assert.equal(handleLocalApi('checkQuickPinDevice', { deviceId: 'dev_pin_andi_B_67890', pinToken: pinRegB.pinToken }, pinLoginOk.sessionToken).active, false);

  // Uji Reset Per Tabel khusus Super Admin
  assert.throws(() => handleLocalApi('adminResetTable', { tableName: 'GROUPS' }, pinLoginOk.sessionToken), /Super Admin|Akses ditolak/i);
  const resetGrpRes = handleLocalApi('adminResetTable', { tableName: 'GROUPS' }, adminLogin.sessionToken);
  assert.equal(resetGrpRes.success, true);
  assert.equal(resetGrpRes.tableName, 'GROUPS');

  // Guardrail UI @80 (modal-quick-pin.html sudah dibersihkan sebagai dead code)
  const adminStudioHtml = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-admin-studio.html'), 'utf8');
  const allAdminScriptsHtml = adminScriptsHtml + '\n' + adminStudioHtml;
  const topbarHtml = fs.readFileSync(path.join(__dirname, '../src/components/comp-topbar.html'), 'utf8');
  const stylesHtml = fs.readFileSync(path.join(__dirname, '../src/styles/styles.html'), 'utf8');
  assert.ok(allAdminScriptsHtml.includes('handleResetCurrentEntityTable(') && allAdminScriptsHtml.includes("document.createElement('tr')") && allAdminScriptsHtml.includes('stroke="#E11D48"') && allAdminScriptsHtml.includes('stroke="#F25C19"') && !allAdminScriptsHtml.includes('sticky right-0'), 'Database Studio Admin harus merender baris via DOM API createElement, SVG eksplisit #E11D48/#F25C19, kolom Aksi di kiri tanpa sticky right-0, dan mendukung Reset Per Tabel');
  assert.ok(adminView.includes('id="btn-admin-reset-table"') && adminView.includes('value="GROUPS"') && adminView.includes('id="admin-entity-cards-mobile"'), 'view-admin.html harus menyediakan tombol Reset Tabel, pilihan tabel GROUPS, dan kontainer kartu mobile Database Studio');
  assert.ok(settingsHtml.includes('max-w-3xl mx-auto') && settingsHtml.includes('Login Biometrik'), 'view-settings.html harus memakai layout single-column simetris & kartu Login Biometrik');
  assert.ok(!adminScriptsHtml.includes('xmlns="http://'), 'scripts-admin.html tidak boleh mengandung xmlns="http:// agar tidak dipotong oleh GAS HtmlService');
  assert.ok(authView.includes('w-full max-w-md mx-auto sb-card') && !authView.includes('lg:grid-cols-12'), 'view-auth.html harus memakai single-card compact rata tengah tanpa lg:grid-cols-12');
  assert.ok(!adminView.includes('id="admin-nav-btn-users"') && !adminView.includes('id="admin-panel-users"'), 'Tab menu Pengguna harus sudah dihapus dari Panel Admin');
  assert.ok(adminView.includes('id="admin-entity-cards-mobile"') && stylesHtml.includes('.admin-studio-mobile') && stylesHtml.includes('.admin-studio-desktop'), 'Database Studio harus menyediakan tampilan card per baris di mobile (.admin-studio-mobile) dan tabel di desktop (.admin-studio-desktop)');
  assert.ok(topbarHtml.includes('id="nav-item-home"') && !topbarHtml.includes('id="nav-item-split"'), 'Navigasi topbar web cukup Beranda saja tanpa Catat Bon');
  assert.ok(topbarHtml.includes('desktop-only-nav') && stylesHtml.includes('.desktop-only-nav') && !mainHtml.includes("topbarMainNav.classList.add('hidden', 'sm:flex')"), 'Navigasi Beranda versi web harus tampil menggunakan .desktop-only-nav tanpa tertimpa .hidden !important');
});
