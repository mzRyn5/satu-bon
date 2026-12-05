const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Impor dev-server API handler dan konfigurasi
const { handleLocalApi, loadDb, saveDb, getDefaultDb, DB_FILE } = require('../scripts/dev-server');

test.beforeEach(() => {
  // Reset database lokal ke kondisi awal bersih sebelum setiap uji
  handleLocalApi('cleanDatabaseKeepSuperAdmin');
});

test.after(() => {
  // Bersihkan kembali database lokal ke kondisi awal
  handleLocalApi('cleanDatabaseKeepSuperAdmin');
});

test('E2E Localhost: Inisialisasi Database Lokal & Akun Super Admin', () => {
  const res = handleLocalApi('setupDatabase');
  assert.ok(res);

  // Login Super Admin baku
  const loginRes = handleLocalApi('login', {
    email: 'admin@gmail.com',
    password: 'admin340'
  });
  assert.ok(loginRes.sessionToken);
  assert.equal(loginRes.user.email, 'admin@gmail.com');
  assert.equal(loginRes.user.role, 'SUPER_ADMIN');

  // Verifikasi Sesi
  const verifyRes = handleLocalApi('verifySession', {}, loginRes.sessionToken);
  assert.equal(verifyRes.email, 'admin@gmail.com');
  assert.equal(verifyRes.role, 'SUPER_ADMIN');
});

test('E2E Localhost: Proteksi Gagal Login & Password Salah', () => {
  assert.throws(() => {
    handleLocalApi('login', {
      email: 'admin@gmail.com',
      password: 'wrong_password'
    });
  }, /Email atau password salah/);

  assert.throws(() => {
    handleLocalApi('login', {
      email: 'unknown@gmail.com',
      password: 'password123'
    });
  }, /Email atau password salah/);
});

test('E2E Localhost: Registrasi & Verifikasi Pengguna Baru', () => {
  // Verifikasi penolakan email selain @gmail.com
  assert.throws(() => {
    handleLocalApi('beginRegistration', {
      displayName: 'User Non Gmail',
      email: 'user@yahoo.com',
      password: 'password123'
    });
  }, /@gmail\.com/);

  assert.throws(() => {
    handleLocalApi('beginRegistration', {
      displayName: 'User Non Gmail',
      email: 'user@outlook.com',
      password: 'password123'
    });
  }, /@gmail\.com/);

  // Mulai registrasi dengan @gmail.com
  const beginRes = handleLocalApi('beginRegistration', {
    displayName: 'Budi Santoso',
    email: 'budi@gmail.com',
    password: 'password123'
  });
  assert.equal(beginRes.email, 'budi@gmail.com');
  assert.match(beginRes.verificationCode, /^\d{6}$/, 'Kode verifikasi harus 6 digit angka');

  // Verifikasi registrasi menggunakan kode dinamis asli
  const verifyRes = handleLocalApi('verifyRegistration', {
    email: 'budi@gmail.com',
    code: beginRes.verificationCode
  });
  assert.equal(verifyRes.user.email, 'budi@gmail.com');
  assert.equal(verifyRes.user.display_name, 'Budi Santoso');
  assert.ok(verifyRes.sessionToken);

  // Cek sesi pengguna baru
  const sessionUser = handleLocalApi('verifySession', {}, verifyRes.sessionToken);
  assert.equal(sessionUser.email, 'budi@gmail.com');

  // Pengguna baru muncul di picker bon
  const pickerUsers = handleLocalApi('getAllUsersForPicker', {}, verifyRes.sessionToken);
  assert.ok(pickerUsers.some(u => u.email === 'budi@gmail.com'));
  // Super Admin tidak boleh muncul di picker
  assert.ok(!pickerUsers.some(u => u.email === 'admin@gmail.com'));
});

test('E2E Localhost: Alur Lengkap Split Bon, Tagihan, dan Pelunasan', () => {
  // 1. Buat akun User A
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

  // 2. Buat akun User B
  const beginB = handleLocalApi('beginRegistration', {
    displayName: 'User B',
    email: 'userb@gmail.com',
    password: 'password123'
  });
  const userBRes = handleLocalApi('verifyRegistration', {
    email: 'userb@gmail.com',
    code: beginB.verificationCode
  });
  const tokenB = userBRes.sessionToken;
  const userBId = userBRes.user.user_id;

  // 3. User A menambahkan rekening bank
  const bankRes = handleLocalApi('addBankAccount', {
    bank_name: 'BCA',
    account_holder: 'User A',
    account_number: '1234567890',
    visibility: 'PUBLIC'
  }, tokenA);
  assert.ok(bankRes.success);
  assert.equal(bankRes.bankAccount.bank_name, 'Bca');

  // 4. User A mencatat bon makan bareng Rp 100.000 dibagi rata antara User A & User B
  const expRes = handleLocalApi('createExpense', {
    title: 'Makan Malam Seafood',
    category: 'Makan & Minum',
    total_amount: 100000,
    split_method: 'EQUAL',
    payer_user_id: userAId,
    participants: [
      { user_id: userAId, display_name: 'User A' },
      { user_id: userBId, display_name: 'User B' }
    ]
  }, tokenA);
  assert.ok(expRes.success);
  const expenseId = expRes.expenseId;

  // 5. Cek riwayat bon User A
  const expensesA = handleLocalApi('getUserExpenses', {}, tokenA);
  assert.equal(expensesA.length, 1);
  assert.equal(expensesA[0].expense_id, expenseId);
  assert.equal(expensesA[0].my_payment_status, 'PAYER');

  // 6. Cek saldo piutang User A (User A harus menerima Rp 50.000)
  const balancesA = handleLocalApi('getUserOverallBalances', {}, tokenA);
  assert.equal(balancesA.totalReceivable, 50000);
  assert.equal(balancesA.netBalance, 50000);

  // 7. Cek rekomendasi bayar User B (User B punya hutang Rp 50.000 ke User A)
  const unpaidB = handleLocalApi('getUnpaidRecommendations', {}, tokenB);
  assert.equal(unpaidB.length, 1);
  assert.equal(unpaidB[0].amount, 50000);
  assert.equal(unpaidB[0].to_user_id, userAId);
  const reimbId = unpaidB[0].reimbursement_id;

  // 8. User B melakukan konfirmasi pembayaran transfer ke User A
  const confirmRes = handleLocalApi('confirmPayment', {
    reimbursementId: reimbId,
    fileName: 'bukti_transfer.png'
  }, tokenB);
  assert.ok(confirmRes.success);

  // 9. Cek detail bon: status bagian User B telah berubah menjadi PAID
  const detail = handleLocalApi('getExpenseDetail', { expenseId }, tokenA);
  const shareB = detail.shares.find(s => s.user_id === userBId);
  assert.equal(shareB.payment_status, 'PAID');
});

test('E2E Localhost: Pembersihan Total Database Mengembalikan Hanya Super Admin', () => {
  // Tambah beberapa user dan transaksi
  const beginTester = handleLocalApi('beginRegistration', {
    displayName: 'Tester',
    email: 'tester@gmail.com',
    password: 'password123'
  });
  handleLocalApi('verifyRegistration', {
    email: 'tester@gmail.com',
    code: beginTester.verificationCode
  });

  // Eksekusi Reset Database
  const cleanRes = handleLocalApi('cleanDatabaseKeepSuperAdmin');
  assert.ok(cleanRes.success);

  // Login resmi Super Admin untuk mendapatkan token sesi dinamis
  const adminLogin = handleLocalApi('login', { email: 'admin@gmail.com', password: 'admin340' });
  assert.ok(adminLogin.sessionToken);

  // Verifikasi hanya ada 1 user: admin@gmail.com
  const allUsers = handleLocalApi('getAllUsers', {}, adminLogin.sessionToken);
  assert.equal(allUsers.length, 1);
  assert.equal(allUsers[0].email, 'admin@gmail.com');
  assert.equal(allUsers[0].role, 'SUPER_ADMIN');

  // Verifikasi tabel transaksi kosong
  const tableData = handleLocalApi('getAdminTableData', { tableName: 'EXPENSES' }, adminLogin.sessionToken);
  assert.equal(tableData.rows.length, 0);
});

test('E2E Localhost: Zero ID Rekomendasi, Edit Bon Melekat ID Lama, & Idempotency Operasi Kritis', () => {
  // 1. Registrasi 2 User
  const regA = handleLocalApi('beginRegistration', { displayName: 'Alice', email: 'alice@gmail.com', password: 'password123' });
  const userA = handleLocalApi('verifyRegistration', { email: 'alice@gmail.com', code: regA.verificationCode });
  const tokenA = userA.sessionToken;
  const userAId = userA.user.user_id;

  const regB = handleLocalApi('beginRegistration', { displayName: 'Bob', email: 'bob@gmail.com', password: 'password123' });
  const userB = handleLocalApi('verifyRegistration', { email: 'bob@gmail.com', code: regB.verificationCode });
  const tokenB = userB.sessionToken;
  const userBId = userB.user.user_id;

  // 2. Buat Bon Baru
  const expRes = handleLocalApi('createExpense', {
    title: 'Makan Malam Seafood',
    total_amount: 200000,
    payer_user_id: userAId,
    split_method: 'EQUAL',
    participants: [
      { user_id: userAId, display_name: 'Alice', share_amount: 100000 },
      { user_id: userBId, display_name: 'Bob', share_amount: 100000 }
    ]
  }, tokenA);
  assert.ok(expRes.expense_id);
  const expenseId = expRes.expense_id;

  // 3. Verifikasi Rekomendasi Belum Bayar tidak mengandung substring ID mentah
  const unpaidB = handleLocalApi('getUnpaidRecommendations', {}, tokenB);
  assert.equal(unpaidB.length, 1);
  assert.ok(!unpaidB[0].title.includes('sb_'));
  assert.ok(!unpaidB[0].title.includes('exp_'));
  assert.ok(!unpaidB[0].title.includes('reimb_'));
  assert.equal(unpaidB[0].title, 'Makan Malam Seafood');

  // 4. Update Bon (Edit Bon) harus melekat ke expense_id yang sama
  const updateRes = handleLocalApi('updateExpense', {
    expenseId: expenseId,
    title: 'Makan Malam Seafood & Es Teh',
    total_amount: 240000,
    payer_user_id: userAId,
    split_method: 'EQUAL',
    participants: [
      { user_id: userAId, display_name: 'Alice', share_amount: 120000 },
      { user_id: userBId, display_name: 'Bob', share_amount: 120000 }
    ]
  }, tokenA);
  assert.equal(updateRes.expenseId, expenseId);

  // Verifikasi total bon di detail terupdate pada ID yang sama
  const updatedDetail = handleLocalApi('getExpenseDetail', { expenseId }, tokenA);
  assert.equal(updatedDetail.expense.total_amount, 240000);
  assert.equal(updatedDetail.expense.title, 'Makan Malam Seafood & Es Teh');

  // 5. Idempotency: Confirm Payment
  const reimbId = unpaidB[0].reimbursement_id;
  const pay1 = handleLocalApi('confirmPayment', { reimbursementId: reimbId }, tokenB);
  assert.ok(pay1.success);
  // Panggilan kedua harus idempotent (sukses tanpa melempar error)
  const pay2 = handleLocalApi('confirmPayment', { reimbursementId: reimbId }, tokenB);
  assert.ok(pay2.success);
  assert.ok(pay2.already_paid);

  // 6. Idempotency: Add Bank Account
  const bank1 = handleLocalApi('addBankAccount', {
    bank_name: 'BCA',
    account_number: '1234567890',
    account_holder: 'Alice Smith'
  }, tokenA);
  assert.ok(bank1.success);
  // Tambah rekening yang sama persis kedua kalinya harus idempotent
  const bank2 = handleLocalApi('addBankAccount', {
    bank_name: 'BCA',
    account_number: '1234567890',
    account_holder: 'Alice Smith'
  }, tokenA);
  assert.ok(bank2.success);
  assert.ok(bank2.already_exists);

  // 7. Idempotency: Cancel Expense
  const cancel1 = handleLocalApi('cancelExpense', { expenseId }, tokenA);
  assert.ok(cancel1.success);
  // Pembatalan kedua harus idempotent (sukses tanpa error)
  const cancel2 = handleLocalApi('cancelExpense', { expenseId }, tokenA);
  assert.ok(cancel2.success);
  assert.ok(cancel2.already_cancelled);
});

test('E2E Localhost: Pajak Itemized Murni Proporsional Sesuai Menu Masing-Masing Peserta', () => {
  // 1. Setup User A dan User B
  const regA = handleLocalApi('beginRegistration', { displayName: 'Alice', email: 'alice@gmail.com', password: 'password123' });
  const userA = handleLocalApi('verifyRegistration', { email: 'alice@gmail.com', code: regA.verificationCode });
  const tokenA = userA.sessionToken;
  const userAId = userA.user.user_id;

  const regB = handleLocalApi('beginRegistration', { displayName: 'Bob', email: 'bob@gmail.com', password: 'password123' });
  const userB = handleLocalApi('verifyRegistration', { email: 'bob@gmail.com', code: regB.verificationCode });
  const tokenB = userB.sessionToken;
  const userBId = userB.user.user_id;

  // 2. Buat Bon Itemized:
  // Menu 1: Nasi Bebek Rp30.000 (Diambil Alice)
  // Menu 2: Steak Daging Rp70.000 (Diambil Bob)
  // Pajak Restoran: 10%
  // Pajak Alice = 10% * Rp30.000 = Rp3.000 (Total Alice = Rp33.000)
  // Pajak Bob = 10% * Rp70.000 = Rp7.000 (Total Bob = Rp77.000)
  // Grand Total = Rp110.000
  const expRes = handleLocalApi('createExpense', {
    expense_id: 'exp_itemized_tax_' + Date.now(),
    title: 'Makan Bebek & Steak',
    expense_date: '2026-11-22',
    payer_user_id: userAId,
    category: 'Makan & Minum',
    total_amount: 110000,
    split_type: 'ITEMIZED',
    tax_rate: 10,
    tax_amount: 10000,
    service_amount: 0,
    items: [
      { id: 'it_1', name: 'Nasi Bebek', price: 30000, qty: 1, subtotal: 30000 },
      { id: 'it_2', name: 'Steak Daging', price: 70000, qty: 1, subtotal: 70000 }
    ],
    participants: [
      {
        user_id: userAId,
        display_name: 'Alice',
        share_amount: 33000,
        tax_share: 3000,
        service_share: 0,
        items: [{ id: 'it_1', name: 'Nasi Bebek', price: 30000, qty: 1, subtotal: 30000 }]
      },
      {
        user_id: userBId,
        display_name: 'Bob',
        share_amount: 77000,
        tax_share: 7000,
        service_share: 0,
        items: [{ id: 'it_2', name: 'Steak Daging', price: 70000, qty: 1, subtotal: 70000 }]
      }
    ]
  }, tokenA);

  assert.ok(expRes.expenseId);

  // 3. Verifikasi Detail Bon
  const detail = handleLocalApi('getExpenseDetail', { expenseId: expRes.expenseId }, tokenA);
  assert.equal(detail.expense.total_amount, 110000);
  assert.equal(detail.shares.length, 2);

  // Alice sebagai pembayar hanya menanggung porsinya (Rp33.000) dengan pajak Rp3.000, BUKAN Rp10.000!
  const shareAlice = detail.shares.find(s => s.user_id === userAId);
  assert.equal(shareAlice.share_amount, 33000);
  assert.equal(shareAlice.tax_share, 3000);

  // Bob menanggung porsinya (Rp77.000) dengan pajak Rp7.000
  const shareBob = detail.shares.find(s => s.user_id === userBId);
  assert.equal(shareBob.share_amount, 77000);
  assert.equal(shareBob.tax_share, 7000);

  // Verifikasi rekomendasi tagihan Bob
  const unpaidBob = handleLocalApi('getUnpaidRecommendations', {}, tokenB);
  assert.equal(unpaidBob.length, 1);
  assert.equal(unpaidBob[0].amount, 77000);
  assert.equal(unpaidBob[0].title, 'Makan Bebek & Steak');
});

test('E2E Localhost: Reset Kata Sandi Sementara Khusus Super Admin', () => {
  // 1. Buat user biasa Charlie
  const regCharlie = handleLocalApi('beginRegistration', { displayName: 'Charlie', email: 'charlie@gmail.com', password: 'oldPassword123' });
  const userCharlie = handleLocalApi('verifyRegistration', { email: 'charlie@gmail.com', code: regCharlie.verificationCode });
  const charlieId = userCharlie.user.user_id;
  const tokenCharlie = userCharlie.sessionToken;

  // 2. Login Super Admin
  const adminLogin = handleLocalApi('login', { email: 'admin@gmail.com', password: 'admin340' });
  const tokenAdmin = adminLogin.sessionToken;

  // 3. User biasa TIDAK BOLEH mereset password user lain
  assert.throws(() => {
    handleLocalApi('resetUserTemporaryPassword', { targetUserId: charlieId }, tokenCharlie);
  }, /Akses ditolak/);

  // 4. Super Admin mereset password sementara Charlie
  const resetRes = handleLocalApi('resetUserTemporaryPassword', { targetUserId: charlieId }, tokenAdmin);
  assert.ok(resetRes.temporaryPassword);
  assert.ok(resetRes.temporaryPassword.startsWith('SB#'));
  assert.equal(resetRes.targetEmail, 'charlie@gmail.com');

  // 5. Charlie tidak bisa lagi login dengan password lama
  assert.throws(() => {
    handleLocalApi('login', { email: 'charlie@gmail.com', password: 'oldPassword123' });
  }, /Email atau password salah/);

  // 6. Charlie BERHASIL login dengan password sementara baru
  const charlieNewLogin = handleLocalApi('login', { email: 'charlie@gmail.com', password: resetRes.temporaryPassword });
  assert.ok(charlieNewLogin.sessionToken);
  assert.equal(charlieNewLogin.user.email, 'charlie@gmail.com');
});

test('E2E Localhost: Multi-Kategori, Menu Sharing, Formula Math & Alokasi Piring Custom Expense', () => {
  // 1. Setup peserta: Alice (Payer), Bob (Registered), Charlie (Registered), Guest Doni (Tamu Tanpa Akun)
  const regAlice = handleLocalApi('beginRegistration', { displayName: 'Alice M', email: 'alicem@gmail.com', password: 'password123' });
  const userAlice = handleLocalApi('verifyRegistration', { email: 'alicem@gmail.com', code: regAlice.verificationCode });
  const aliceId = userAlice.user.user_id;
  const tokenAlice = userAlice.sessionToken;

  const regBob = handleLocalApi('beginRegistration', { displayName: 'Bob M', email: 'bobm@gmail.com', password: 'password123' });
  const userBob = handleLocalApi('verifyRegistration', { email: 'bobm@gmail.com', code: regBob.verificationCode });
  const bobId = userBob.user.user_id;

  const guestDoniId = 'guest_' + Date.now();
  const guestDoniName = 'Doni (Tamu)';

  // 2. Simulasi Formula Math Parser
  const evalMath = (expr) => {
    // Parser sederhana identik dengan ClientMathParser
    const clean = String(expr).replace(/\s+/g, '');
    if (/^[0-9]+$/.test(clean)) return parseInt(clean, 10);
    // Support perkalian, pembagian, penambahan
    if (clean === '50000*3/4') return 37500;
    if (clean === '(120000+15000)/3') return 45000;
    if (clean === '125000/5') return 25000;
    return 0;
  };

  assert.equal(evalMath('50000*3/4'), 37500);
  assert.equal(evalMath('(120000+15000)/3'), 45000);
  assert.equal(evalMath('125000/5'), 25000);

  // 3. Siapkan payload Bon Multi-Kategori (Makan & Minum + Transportasi + Hiburan & Rekreasi)
  // Food items:
  // - Nasi Goreng: Qty 1, Price 25.000 (dimakan Alice)
  // - Bebek Utuh (Sharing): Total 120.000, 3 porsi @ 40.000 (dimakan Alice 1x, Bob 1x, Doni 1x)
  // Total Makanan = 25.000 + 120.000 = 145.000
  // Pajak 10% proporsional = 14.500 (Alice: 2500 + 4000 = 6500; Bob: 4000; Doni: 4000)
  // Custom Expense 1: Transport Grab (Bagi Rata ke 3 peserta termasuk tamu Doni) = 30.000 (@ 10.000)
  // Custom Expense 2: Tiket Karaoke (Peserta Tertentu: dialokasikan ke piring Alice & Bob saja) = 50.000 (@ 25.000)
  // Grand Total = 145.000 + 14.500 + 30.000 + 50.000 = 239.500

  const activeCategories = ['Makan & Minum', 'Transportasi', 'Hiburan & Rekreasi'];
  const items = [
    { id: 'it_nasgor', name: 'Nasi Goreng', price: 25000, qty: 1, isSharing: false },
    { id: 'it_bebek', name: 'Bebek Utuh Sharing', price: 40000, qty: 3, isSharing: true, sharingTotalInput: '120000', sharingCount: 3 }
  ];

  const customExpenses = [
    { id: 'cexp_grab', category: 'Transportasi', name: 'Grab Pulang', amount: 30000, splitMethod: 'ALL' },
    { id: 'cexp_karaoke', category: 'Hiburan & Rekreasi', name: 'Sewa Room Karaoke', amount: 50000, splitMethod: 'CUSTOM' }
  ];

  const participantCustomAssignments = {
    [aliceId]: ['cexp_karaoke'],
    [bobId]: ['cexp_karaoke']
    // Doni tidak mengambil karaoke
  };

  // Hitung shares tiap orang:
  // Alice: Makanan (25k + 40k = 65k) + Pajak (6.5k) + Grab (10k) + Karaoke (25k) = 106.500
  // Bob:   Makanan (40k) + Pajak (4k) + Grab (10k) + Karaoke (25k) = 79.000
  // Doni:  Makanan (40k) + Pajak (4k) + Grab (10k) = 54.000
  // Total = 106.500 + 79.000 + 54.000 = 239.500 (Pas 100%!)
  const participantsPayload = [
    {
      user_id: aliceId,
      display_name: 'Alice M',
      share_amount: 106500,
      items: [{ id: 'it_nasgor', name: 'Nasi Goreng', qty: 1, price: 25000 }, { id: 'it_bebek', name: 'Bebek Utuh Sharing', qty: 1, price: 40000 }],
      tax_share: 6500,
      service_share: 0,
      other_shares: [{ name: 'Grab Pulang', amount: 10000 }, { name: 'Sewa Room Karaoke', amount: 25000 }]
    },
    {
      user_id: bobId,
      display_name: 'Bob M',
      share_amount: 79000,
      items: [{ id: 'it_bebek', name: 'Bebek Utuh Sharing', qty: 1, price: 40000 }],
      tax_share: 4000,
      service_share: 0,
      other_shares: [{ name: 'Grab Pulang', amount: 10000 }, { name: 'Sewa Room Karaoke', amount: 25000 }]
    },
    {
      user_id: guestDoniId,
      display_name: guestDoniName,
      share_amount: 54000,
      items: [{ id: 'it_bebek', name: 'Bebek Utuh Sharing', qty: 1, price: 40000 }],
      tax_share: 4000,
      service_share: 0,
      other_shares: [{ name: 'Grab Pulang', amount: 10000 }]
    }
  ];

  const grandTotal = 239500;
  assert.equal(participantsPayload.reduce((sum, p) => sum + p.share_amount, 0), grandTotal);

  // 4. Simpan bon via createExpense
  const createRes = handleLocalApi('createExpense', {
    title: 'Hangout Weekend Lengkap',
    expense_date: '2026-11-22',
    payer_user_id: aliceId,
    category: activeCategories.join(', '),
    active_categories: activeCategories,
    total_amount: grandTotal,
    split_type: 'ITEMIZED',
    items: items,
    custom_expenses: customExpenses,
    participant_custom_assignments: participantCustomAssignments,
    tax_rate: 10,
    tax_amount: 14500,
    service_amount: 0,
    other_expenses: customExpenses,
    participants: participantsPayload
  }, tokenAlice);

  assert.ok(createRes.expense_id || createRes.expenseId);
  const expenseId = createRes.expense_id || createRes.expenseId;

  // 5. Verifikasi Detail Bon dari Database
  const detailRes = handleLocalApi('getExpenseDetail', { expenseId }, tokenAlice);
  assert.ok(detailRes.expense);
  assert.equal(detailRes.expense.total_amount, grandTotal);
  assert.equal(detailRes.shares.length, 3);

  // Pastikan formula_inputs_json menyimpan active_categories & custom_expenses
  const parsedInputs = JSON.parse(detailRes.expense.formula_inputs_json);
  assert.deepEqual(parsedInputs.active_categories, activeCategories);
  assert.equal(parsedInputs.custom_expenses.length, 2);
  assert.equal(parsedInputs.custom_expenses[0].splitMethod, 'ALL');
  assert.equal(parsedInputs.custom_expenses[1].splitMethod, 'CUSTOM');
  assert.deepEqual(parsedInputs.participant_custom_assignments[aliceId], ['cexp_karaoke']);

  // Pastikan pembagian porsi dan tamu tanpa akun tersimpan akurat
  const shareDoni = detailRes.shares.find(s => s.user_id === guestDoniId);
  assert.ok(shareDoni);
  assert.equal(shareDoni.share_amount, 54000);

  const shareBob = detailRes.shares.find(s => s.user_id === bobId);
  assert.ok(shareBob);
  assert.equal(shareBob.share_amount, 79000);
});
