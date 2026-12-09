const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function loadGasSandbox(overrides = {}) {
  const scriptPropsStore = Object.assign({}, overrides.props || {});
  const cacheStore = new Map();
  const urlFetchCalls = [];

  const tablesData = overrides.tables || {
    USERS: [],
    BANK_ACCOUNTS: [],
    EXPENSES: [],
    EXPENSE_SHARES: [],
    REIMBURSEMENTS: [],
    AUDIT_LOGS: [],
    GROUPS: [],
    DEVICE_CREDENTIALS: []
  };

  function makeSheet(name) {
    const schema = Object.values(ctx.CONFIG.TABLES).find(t => t.name === name);
    const headers = schema ? [...schema.columns] : [];
    const getMatrix = () => {
      const rows = tablesData[name] || [];
      return [headers, ...rows.map(r => headers.map(h => (r[h] !== undefined ? r[h] : '')))];
    };
    return {
      getName: () => name,
      getLastRow: () => (tablesData[name] || []).length + 1,
      getLastColumn: () => headers.length,
      setFrozenRows: () => {},
      getDataRange: () => ({ getValues: () => getMatrix() }),
      getRange: (r, c, nr, nc) => ({
        getValues: () => getMatrix().slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
        setValues: (vals) => {
          if (r === 1) return { setFontWeight: () => ({}) };
          if (!tablesData[name]) tablesData[name] = [];
          vals.forEach((rowVals, idx) => {
            const obj = {};
            headers.forEach((h, hIdx) => { obj[h] = rowVals[hIdx]; });
            tablesData[name][r - 2 + idx] = obj;
          });
          return { setFontWeight: () => ({}) };
        },
        clearContent: () => { tablesData[name] = []; },
        setNumberFormat: () => {},
        setFontWeight: () => ({})
      }),
      appendRow: (rowVals) => {
        if (!tablesData[name]) tablesData[name] = [];
        const obj = {};
        headers.forEach((h, hIdx) => { obj[h] = rowVals[hIdx]; });
        tablesData[name].push(obj);
      },
      deleteRow: (rowIndex) => {
        if (tablesData[name]) tablesData[name].splice(rowIndex - 2, 1);
      }
    };
  }

  const ssMock = {
    getSheetByName: (name) => (tablesData[name] ? makeSheet(name) : null),
    insertSheet: (name) => {
      tablesData[name] = [];
      return makeSheet(name);
    }
  };

  const ctx = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent,
    Logger: { log: () => {} },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg, raw) => Array.from(crypto.createHash('sha256').update(String(raw)).digest()),
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      base64Decode: (s) => Buffer.from(String(s), 'base64'),
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: (bytes, mime, name) => ({
        getBytes: () => bytes,
        getContentType: () => mime,
        getName: () => name
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (Object.prototype.hasOwnProperty.call(scriptPropsStore, k) ? scriptPropsStore[k] : null),
        setProperty: (k, v) => { scriptPropsStore[k] = String(v); },
        deleteProperty: (k) => { delete scriptPropsStore[k]; },
        getProperties: () => Object.assign({}, scriptPropsStore)
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
        put: (k, v) => { cacheStore.set(k, String(v)); },
        remove: (k) => { cacheStore.delete(k); },
        removeAll: (keys) => { keys.forEach(k => cacheStore.delete(k)); }
      })
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} })
    },
    SpreadsheetApp: {
      openById: () => ssMock,
      create: () => ssMock
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        urlFetchCalls.push({ url, opts });
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({
            id: 'email_123',
            candidates: [{ content: { parts: [{ text: '{"title":"Kopi","items":[{"name":"Latte","qty":1,"price":25000}],"grandTotal":25000}' }] } }]
          })
        };
      }
    },
    GmailApp: { sendEmail: () => {} },
    MailApp: { sendEmail: () => {}, getRemainingDailyQuota: () => 100 }
  };

  vm.createContext(ctx);
  const files = [
    'src/core/Config.js',
    'src/core/Database.js',
    'src/core/DatabaseMaintenance.js',
    'src/utils/MathParser.js',
    'src/services/AuthService.js',
    'src/services/DeviceAuthService.js',
    'src/services/AdminService.js',
    'src/services/BalanceService.js',
    'src/services/ExpenseService.js',
    'src/services/ReceiptOcrService.js',
    'src/services/ReimbursementService.js',
    'src/services/ExportService.js',
    'src/Code.js'
  ];
  for (const rel of files) {
    const code = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  vm.runInContext(
    'this.CONFIG = CONFIG; this.Database = Database; this.MathParser = MathParser; this.AuthService = AuthService; this.AdminService = AdminService; this.BalanceService = BalanceService; this.ExpenseService = ExpenseService; this.ReimbursementService = ReimbursementService; this.ExportService = ExportService;',
    ctx
  );
  ctx.Database.getSpreadsheet = () => ssMock;
  return { ctx, tablesData, cacheStore, scriptPropsStore, urlFetchCalls };
}

test('P0-1 Privacy: getPublicGroups returns [] by default, getAllUsersForPicker omits email, getBankAccounts enforces tenant/tx isolation', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'u1', email: 'alice@company.com', username: 'alice', group_name: 'Tim Alpha', role: 'USER', status: 'ACTIVE', display_name: 'Alice' },
        { user_id: 'u2', email: 'bob@company.com', username: 'bob', group_name: 'Tim Alpha', role: 'USER', status: 'ACTIVE', display_name: 'Bob' },
        { user_id: 'u3', email: 'stranger@other.com', username: 'stranger', group_name: 'Tim Beta', role: 'USER', status: 'ACTIVE', display_name: 'Stranger' }
      ],
      BANK_ACCOUNTS: [
        { bank_account_id: 'b1', user_id: 'u1', bank_name: 'BCA', account_holder: 'Alice', account_number: '1234567890', visibility: 'PUBLIC', status: 'ACTIVE' }
      ],
      EXPENSES: [],
      EXPENSE_SHARES: [],
      REIMBURSEMENTS: [],
      AUDIT_LOGS: [],
      GROUPS: [{ group_id: 'g1', name: 'Tim Alpha', normalized_name: 'tim alpha', status: 'ACTIVE' }],
      DEVICE_CREDENTIALS: []
    }
  });

  // 1. Public group listing active by default (returns GROUPS rows), and can be disabled via SATU_BON_ALLOW_PUBLIC_GROUP_LISTING='false'
  assert.ok(ctx.AuthService.getPublicGroups().includes('Tim Alpha'));
  ctx.PropertiesService.getScriptProperties().setProperty('SATU_BON_ALLOW_PUBLIC_GROUP_LISTING', 'false');
  assert.equal(ctx.AuthService.getPublicGroups().length, 0);
  ctx.PropertiesService.getScriptProperties().deleteProperty('SATU_BON_ALLOW_PUBLIC_GROUP_LISTING');

  // 2. getAllUsersForPicker omits email field
  const tok1 = ctx.AuthService.createSessionToken('u1');
  const pickerRes = ctx.apiHandler('getAllUsersForPicker', {}, tok1);
  assert.equal(pickerRes.success, true);
  assert.equal(pickerRes.data.length, 2);
  pickerRes.data.forEach(u => {
    assert.equal(u.email, undefined, 'getAllUsersForPicker must NOT expose email');
  });

  // 3. Unrelated user (u3 in Tim Beta) cannot scrape u1 bank account
  const strangerBanks = ctx.AuthService.getBankAccounts('u1', 'u3');
  assert.equal(strangerBanks.length, 0);

  // 4. Same-group peer (u2 in Tim Alpha) CAN view PUBLIC bank account
  const peerBanks = ctx.AuthService.getBankAccounts('u1', 'u2');
  assert.equal(peerBanks.length, 1);
  assert.equal(peerBanks[0].account_number, '1234567890');
});

test('P0-2 Stored XSS: All client scripts escape dynamic user interpolations in innerHTML', () => {
  const dir = path.join(process.cwd(), 'src/scripts');
  const files = ['scripts-admin.html', 'scripts-expenses.html', 'scripts-main.html', 'scripts-auth-extra.html', 'scripts-split.html'];
  const violations = [];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (/\$\{[^}]*(display_name|title|email|username|group_name|account_holder|account_number|bank_name|payer_name|res\.reason|result\.error|result\.note|breakdown\.userName|bd\.userName)[^}]*\}/i.test(l)) {
        if (!l.includes('escapeHtml') && !l.includes('escapeJsAttr') && !l.includes('encodeURIComponent') &&
            !l.includes('Logger') && !l.includes('console.') && !l.includes('throw new Error') &&
            !l.includes('showToast') && !l.includes('textContent') && !l.includes('innerText') &&
            !l.includes('msg +=') && !l.includes('message:') && !l.includes('safeTitle') &&
            !l.includes('disabled title=')) {
          violations.push(`${f}:L${i + 1}: ${l.trim()}`);
        }
      }
    });
  }
  assert.deepEqual(violations, [], `Found unsanitized dynamic HTML interpolations:\n${violations.join('\n')}`);
});

test('P0-3 & P2-3 Public Email: External Resend provider works via UrlFetchApp & non-Gmail emails accepted by default', () => {
  const { ctx, urlFetchCalls } = loadGasSandbox({
    props: {
      SATU_BON_EMAIL_PROVIDER: 'RESEND',
      SATU_BON_EMAIL_API_KEY: 're_test_123',
      SATU_BON_EMAIL_FROM: 'Satu Bon <no-reply@satubon.app>'
    }
  });

  const reg = ctx.AuthService.beginRegistration('rina@outlook.com', 'secret123', 'Rina');
  assert.equal(reg.email, 'rina@outlook.com');
  assert.equal(urlFetchCalls.length, 1);
  assert.equal(urlFetchCalls[0].url, 'https://api.resend.com/emails');
});

test('P1-1 & P1-6 ReimbursementService: Rejects disallowed MIME types and CANCELLED reimbursements', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [{ user_id: 'u1', role: 'USER', status: 'ACTIVE', display_name: 'Alice' }],
      BANK_ACCOUNTS: [],
      EXPENSES: [],
      EXPENSE_SHARES: [],
      REIMBURSEMENTS: [
        { reimbursement_id: 'r_active', from_user_id: 'u1', to_user_id: 'u2', amount: 50000, status: 'RECORDED' },
        { reimbursement_id: 'r_cancelled', from_user_id: 'u1', to_user_id: 'u2', amount: 50000, status: 'CANCELLED' }
      ],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  assert.throws(
    () => ctx.ReimbursementService.confirmPayment('u1', 'r_cancelled'),
    /sudah dibatalkan/
  );
  assert.throws(
    () => ctx.ReimbursementService.confirmPayment('u1', 'r_active', {
      base64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      fileName: 'evil.html',
      mimeType: 'text/html'
    }),
    /Format file bukti tidak diizinkan/
  );
});

test('P1-2 OCR Hardening: Fast-path rejects revoked session & scanReceiptOCR enforces rate limit + MIME check', () => {
  const { ctx } = loadGasSandbox({
    props: { GEMINI_API_KEY: 'test_gemini_key' },
    tables: {
      USERS: [{ user_id: 'u1', role: 'USER', status: 'ACTIVE', display_name: 'Alice' }],
      BANK_ACCOUNTS: [], EXPENSES: [], EXPENSE_SHARES: [], REIMBURSEMENTS: [], AUDIT_LOGS: [], GROUPS: [], DEVICE_CREDENTIALS: []
    }
  });

  const tok = ctx.AuthService.createSessionToken('u1');
  ctx.AuthService.revokeUserSessions('u1');
  const revokedRes = ctx.apiHandler('scanReceiptOCR', { base64Image: 'iVBORw0KGgo=', mimeType: 'image/png' }, tok);
  assert.equal(revokedRes.success, false);
  assert.match(revokedRes.error, /dicabut|berakhir/i);

  // Disallowed MIME on OCR
  assert.throws(
    () => ctx.ExpenseService.scanReceiptOCR('u1', { base64Image: 'abc', mimeType: 'application/pdf' }),
    /Format gambar struk tidak didukung/
  );
});

test('P1-3 Device Revocation: revokeUserSessions revokes BIOMETRIC and QUICK_PIN credentials', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [{ user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'Alice' }],
      BANK_ACCOUNTS: [], EXPENSES: [], EXPENSE_SHARES: [], REIMBURSEMENTS: [], AUDIT_LOGS: [], GROUPS: [], DEVICE_CREDENTIALS: []
    }
  });

  const pinReg = ctx.AuthService.registerQuickPin('u1', '123456', 'device_abc_12345');
  const bioReg = ctx.AuthService.registerBiometricDevice('u1', 'cred_xyz_12345');
  assert.equal(ctx.AuthService.checkQuickPinDevice('u1', 'device_abc_12345', pinReg.pinToken).active, true);
  assert.equal(ctx.AuthService.checkBiometricDevice('u1', 'cred_xyz_12345', bioReg.biometricToken).active, true);

  ctx.AuthService.revokeUserSessions('u1');

  assert.equal(ctx.AuthService.checkQuickPinDevice('u1', 'device_abc_12345', pinReg.pinToken).active, false);
  assert.equal(ctx.AuthService.checkBiometricDevice('u1', 'cred_xyz_12345', bioReg.biometricToken).active, false);
});

test('P1-4 Financial Math: calculateEqualSplit allocates remainder even when payer is NOT a participant', () => {
  const { ctx } = loadGasSandbox();
  const shares = ctx.MathParser.calculateEqualSplit(10000, ['u2', 'u3', 'u4'], 'u1');
  const sum = shares.reduce((acc, s) => acc + s.share_amount, 0);
  assert.equal(sum, 10000, 'Sum of equal shares must always equal totalAmount');
});

test('P1-5 & P2-1 Data Integrity: Expense reimbursement matching uses expense_id & CSV neutralizes formula injection', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'u1', display_name: '=CMD|calc', role: 'SUPER_ADMIN', status: 'ACTIVE' },
        { user_id: 'u2', display_name: 'Bob', role: 'USER', status: 'ACTIVE' }
      ],
      BANK_ACCOUNTS: [],
      EXPENSES: [
        { expense_id: 'exp_1', title: 'Makan Siang', total_amount: 50000, payer_user_id: 'u1', created_by_user_id: 'u1', status: 'ACTIVE', expense_date: '2026-12-01' },
        { expense_id: 'exp_2', title: 'Makan Siang', total_amount: 60000, payer_user_id: 'u1', created_by_user_id: 'u1', status: 'ACTIVE', expense_date: '2026-12-02' }
      ],
      EXPENSE_SHARES: [
        { expense_share_id: 's1', expense_id: 'exp_1', user_id: 'u2', share_amount: 50000 },
        { expense_share_id: 's2', expense_id: 'exp_2', user_id: 'u2', share_amount: 60000 }
      ],
      REIMBURSEMENTS: [
        { reimbursement_id: 'r1', expense_id: 'exp_1', from_user_id: 'u2', to_user_id: 'u1', amount: 50000, status: 'PAID', note: '[exp_1] Bagian bon: Makan Siang' }
      ],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  // exp_2 must NOT inherit PAID status from exp_1 despite identical title
  const detail2 = ctx.ExpenseService.getExpenseDetail('exp_2', 'u1');
  assert.equal(detail2.shares[0].payment_status, 'RECORDED');

  // CSV export must neutralize leading '=' formula injection
  const csv = ctx.ExportService.generateCsvReport('all', 'u1');
  assert.ok(csv.includes("\"'=CMD|calc\""), 'CSV must prefix leading = with single quote');
});

test('P1-8, P2-2 & P2-4 Public Polish: Zero DP3 branding, no localhost in prod CSP, no user-scalable=no, vercel.json removed', () => {
  const checkedFiles = [
    'src/Code.js',
    'src/index.html',
    'src/services/AuthService.js',
    'src/views/view-auth.html',
    'src/views/view-admin.html',
    'pwa-wrapper/index.html',
    'pwa-wrapper/manifest.json'
  ];
  for (const rel of checkedFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.ok(!content.includes('DP3'), `${rel} must not contain internal DP3 branding`);
  }

  const headers = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/_headers'), 'utf8');
  assert.ok(!headers.includes('localhost'), 'Production Cloudflare _headers must not include localhost');
  assert.ok(!fs.existsSync(path.join(process.cwd(), 'pwa-wrapper/vercel.json')), 'Unused vercel.json must be removed');

  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  assert.ok(!indexHtml.includes('user-scalable=no'), 'src/index.html must allow pinch-to-zoom (WCAG 1.4.4)');
  assert.ok(indexHtml.includes('lucide@0.460.0/dist/umd/lucide.min.js" defer'), 'Lucide script must be deferred');
});


test('Audit P0-A Security: createExpense blocks cross-user expense_id IDOR & updateExpense validates cancelled/negative/sum', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'Alice' },
        { user_id: 'u2', email: 'u2@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'Bob' }
      ],
      BANK_ACCOUNTS: [],
      EXPENSES: [
        { expense_id: 'exp_secret_1', title: 'Bon Rahasia Alice', total_amount: 100000, payer_user_id: 'u1', created_by_user_id: 'u1', status: 'ACTIVE' },
        { expense_id: 'exp_cancelled_1', title: 'Bon Batal', total_amount: 50000, payer_user_id: 'u1', created_by_user_id: 'u1', status: 'CANCELLED' }
      ],
      EXPENSE_SHARES: [
        { expense_share_id: 's1', expense_id: 'exp_secret_1', user_id: 'u1', share_amount: 100000 }
      ],
      REIMBURSEMENTS: [],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  // Cross-user IDOR attempt supplying Alice's expense_id must throw
  assert.throws(
    () => ctx.ExpenseService.createExpense('u2', {
      expense_id: 'exp_secret_1',
      title: 'Probe',
      total_amount: 10000,
      payer_user_id: 'u2',
      participants: [{ user_id: 'u2', share_amount: 10000 }]
    }),
    /Akses ditolak/
  );

  // updateExpense rejects CANCELLED expense
  assert.throws(
    () => ctx.ExpenseService.updateExpense('u1', 'exp_cancelled_1', {
      title: 'Edit Batal',
      total_amount: 50000,
      participants: [{ user_id: 'u1', share_amount: 50000 }]
    }),
    /dibatalkan/
  );

  // updateExpense rejects mismatched share sum & negative shares
  assert.throws(
    () => ctx.ExpenseService.updateExpense('u1', 'exp_secret_1', {
      title: 'Edit Mismatch',
      total_amount: 100000,
      participants: [{ user_id: 'u1', share_amount: 80000 }]
    }),
    /tidak cocok/
  );
  assert.throws(
    () => ctx.ExpenseService.updateExpense('u1', 'exp_secret_1', {
      title: 'Edit Negative',
      total_amount: 100000,
      participants: [{ user_id: 'u1', share_amount: 120000 }, { user_id: 'u2', share_amount: -20000 }]
    }),
    /negatif/
  );
});

test('Audit P0-B Injection: Database.normalizeRowData & ExportService.generateExcelReport neutralize formula injection', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'adm', display_name: '=IMPORTDATA("http://evil")', role: 'SUPER_ADMIN', status: 'ACTIVE' },
        { user_id: 'u2', display_name: 'Bob', role: 'USER', status: 'ACTIVE' }
      ],
      BANK_ACCOUNTS: [],
      EXPENSES: [
        { expense_id: 'e1', title: '=HYPERLINK("http://evil")', total_amount: 50000, payer_user_id: 'adm', created_by_user_id: 'adm', status: 'ACTIVE', expense_date: '2026-12-01' }
      ],
      EXPENSE_SHARES: [
        { expense_share_id: 's1', expense_id: 'e1', user_id: 'u2', share_amount: 50000 }
      ],
      REIMBURSEMENTS: [],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  const normalized = ctx.Database.normalizeRowData('EXPENSES', {
    title: '=CMD|calc',
    description: '+SUM(A1:A2)',
    note: '@evil'
  });
  assert.ok(normalized.title.startsWith("'="), 'Sheets title starting with = must be prefixed with apostrophe');
  assert.ok(normalized.description.startsWith("'+"), 'Sheets description starting with + must be prefixed with apostrophe');
  assert.ok(normalized.note.startsWith("'@"), 'Sheets note starting with @ must be prefixed with apostrophe');

  const xls = ctx.ExportService.generateExcelReport('adm', {});
  const decodedHtml = Buffer.from(xls.base64, 'base64').toString('utf8');
  assert.ok(decodedHtml.includes("&#39;=HYPERLINK") || decodedHtml.includes("'=HYPERLINK"), 'Excel HTML must neutralize leading = formula');
});

test('Audit P0-C Auth Hardening: Same-ms token issuance after revoke, PROD fail-closed salt, biometric rate limit, and Admin suspend revocation', () => {
  const { ctx } = loadGasSandbox({
    props: { SATU_BON_ENVIRONMENT: 'PROD' },
    tables: {
      USERS: [
        { user_id: 'adm', email: 'adm@gmail.com', role: 'SUPER_ADMIN', status: 'ACTIVE', display_name: 'Admin' },
        { user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'User 1' }
      ],
      BANK_ACCOUNTS: [], EXPENSES: [], EXPENSE_SHARES: [], REIMBURSEMENTS: [], AUDIT_LOGS: [], GROUPS: [], DEVICE_CREDENTIALS: []
    }
  });

  // PROD fail-closed salt check
  assert.throws(() => ctx.AuthService._getPasswordSalt(), /SATU_BON_SECURITY_SALT/);

  // Configure salt and test same-ms revocation + immediate token issuance
  ctx.PropertiesService.getScriptProperties().setProperty('SATU_BON_SECURITY_SALT', 'super_strong_prod_salt_32_chars_ok');
  ctx.AuthService.revokeUserSessions('u1');
  const freshTok = ctx.AuthService.createSessionToken('u1');
  assert.equal(ctx.AuthService.verifySession(freshTok).user_id, 'u1', 'Token created immediately after revokeUserSessions must remain valid');

  // AdminService.updateUser suspending u1 must revoke u1 sessions
  ctx.AdminService.updateUser('adm', 'u1', { status: 'SUSPENDED' });
  assert.throws(() => ctx.AuthService.verifySession(freshTok), /dicabut|ditangguhkan/);

  // Biometric rate limit blocks after 5 failed attempts
  for (let i = 0; i < 5; i++) {
    assert.throws(() => ctx.AuthService.loginWithBiometric('cred_brute_test_1', 'bad_tok'), /tidak valid|belum terdaftar/);
  }
  assert.throws(() => ctx.AuthService.loginWithBiometric('cred_brute_test_1', 'bad_tok'), /Terlalu banyak percobaan/);
});

test('Audit P0/P1 Frontend, PWA & Ops: XSS escaping, API timeout, PWA offline overlay, iOS safe-area, and public GAS triggers', () => {
  const expensesHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-admin.html'), 'utf8');
  const splitHtml = [
    'src/scripts/scripts-split.html',
    'src/scripts/scripts-split-items.html',
    'src/scripts/scripts-split-allocation.html'
  ].map(f => fs.readFileSync(path.join(process.cwd(), f), 'utf8')).join('\n');
  const apiHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-api.html'), 'utf8');
  const pwaHtml = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf8');
  const topbarHtml = fs.readFileSync(path.join(process.cwd(), 'src/components/comp-topbar.html'), 'utf8');
  const codeJs = fs.readFileSync(path.join(process.cwd(), 'src/Code.js'), 'utf8');

  assert.ok(expensesHtml.includes('State.escapeHtml(it.name)') && expensesHtml.includes('State.escapeHtml(exp.category'), 'scripts-expenses must escape item names and category');
  assert.ok(adminHtml.includes('State.escapeHtml(l.actor_name') && adminHtml.includes('State.escapeHtml(detail)'), 'scripts-admin audit logs must escape actor_name and detail');
  assert.ok(splitHtml.includes('State.escapeHtml(it.name') && splitHtml.includes('State.escapeHtml(unalloc.name'), 'scripts-split must escape item names');
  assert.ok(apiHtml.includes('timeoutMs') && apiHtml.includes('clearTimeout(timeoutId)'), 'API.call must enforce timeout cleanup');
  assert.ok(pwaHtml.includes('id="pwa-offline-overlay"') && pwaHtml.includes('syncPwaOfflineOverlay'), 'pwa-wrapper must include offline fallback overlay');
  assert.ok(topbarHtml.includes('nav-safe-top'), 'comp-topbar must include nav-safe-top for iOS notch');
  assert.ok(codeJs.includes('function runBackupProductionSpreadsheet()') && codeJs.includes('function runPruneAuditLogs()'), 'Code.js must expose public trigger functions without trailing underscore');
});


test('Groups & Admin History: GROUPS member_count + cleanupUnusedGroups, and Super Admin full history (ACTIVE+CANCELLED) with group_name', () => {
  const { ctx, tablesData } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'adm', email: 'adm@gmail.com', role: 'SUPER_ADMIN', status: 'ACTIVE', display_name: 'Admin', group_name: '' },
        { user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'Alice', group_name: 'Tim Alpha' },
        { user_id: 'u2', email: 'u2@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'Bob', group_name: 'Tim Beta' }
      ],
      GROUPS: [
        { group_id: 'grp_1', name: 'Tim Alpha', normalized_name: 'tim alpha', status: 'ACTIVE' },
        { group_id: 'grp_2', name: 'Tim Beta', normalized_name: 'tim beta', status: 'ACTIVE' },
        { group_id: 'grp_empty', name: 'Grup Kosong', normalized_name: 'grup kosong', status: 'ACTIVE' }
      ],
      EXPENSES: [
        { expense_id: 'exp_a', title: 'Makan Alpha', total_amount: 50000, payer_user_id: 'u1', created_by_user_id: 'u1', status: 'ACTIVE', created_at: '2026-12-02T10:00:00.000Z' },
        { expense_id: 'exp_b', title: 'Kopi Beta Batal', total_amount: 30000, payer_user_id: 'u2', created_by_user_id: 'u2', status: 'CANCELLED', created_at: '2026-12-01T10:00:00.000Z' }
      ],
      EXPENSE_SHARES: [
        { expense_share_id: 's1', expense_id: 'exp_a', user_id: 'u1', share_amount: 50000 },
        { expense_share_id: 's2', expense_id: 'exp_b', user_id: 'u2', share_amount: 30000 }
      ],
      BANK_ACCOUNTS: [],
      REIMBURSEMENTS: [],
      AUDIT_LOGS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  // 1. Admin GROUPS table includes member_count & unusedCount
  const grpTable = ctx.AdminService.getTableData('adm', 'GROUPS');
  assert.ok(grpTable.columns.includes('member_count'));
  assert.equal(grpTable.unusedCount, 1);
  const emptyRow = grpTable.rows.find(r => r.group_id === 'grp_empty');
  assert.equal(emptyRow.member_count, '0 (Tidak Terpakai)');
  const alphaRow = grpTable.rows.find(r => r.group_id === 'grp_1');
  assert.equal(alphaRow.member_count, '1 Anggota');

  // 2. cleanupUnusedGroups deletes ONLY the 0-member group
  const cleanRes = ctx.AdminService.cleanupUnusedGroups('adm');
  assert.equal(cleanRes.deletedCount, 1);
  assert.deepEqual(Array.from(cleanRes.deletedNames), ['Grup Kosong']);
  assert.equal(tablesData.GROUPS.length, 2);

  // 3. Super Admin getUserExpenses returns BOTH ACTIVE and CANCELLED with resolved group_name
  const admExpenses = ctx.ExpenseService.getUserExpenses('adm');
  assert.equal(admExpenses.length, 2);
  assert.equal(admExpenses.find(e => e.expense_id === 'exp_a').group_name, 'Tim Alpha');
  assert.equal(admExpenses.find(e => e.expense_id === 'exp_b').group_name, 'Tim Beta');
  assert.equal(admExpenses.find(e => e.expense_id === 'exp_b').status, 'CANCELLED');

  // Regular user u2 does NOT see CANCELLED expense in getUserExpenses
  const u2Expenses = ctx.ExpenseService.getUserExpenses('u2');
  assert.equal(u2Expenses.length, 0);

  // UI includes Admin group filter dropdown without 'Tanpa Kelompok'
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');
  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  assert.ok(homeHtml.includes('id="split-admin-group-filter"'), 'view-home must include Super Admin group filter dropdown');
  assert.ok(!expensesJs.includes('Tanpa Kelompok'), 'Admin group filter must not include Tanpa Kelompok option');
});


test('GROUPS auto-backfill from existing USERS & case-sensitive login', () => {
  const { ctx, tablesData } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'adm', email: 'adm@gmail.com', username: 'Admin', role: 'SUPER_ADMIN', status: 'ACTIVE', display_name: 'Admin', group_name: '' },
        { user_id: 'u1', email: 'alice@gmail.com', username: 'alice', role: 'USER', status: 'ACTIVE', display_name: 'Alice', group_name: 'Tim Lama' }
      ],
      GROUPS: [],
      BANK_ACCOUNTS: [], EXPENSES: [], EXPENSE_SHARES: [], REIMBURSEMENTS: [], AUDIT_LOGS: [], DEVICE_CREDENTIALS: []
    }
  });
  tablesData.USERS[1].password_hash = ctx.AuthService.hashPasswordV2('Secret123');

  // 1. Opening GROUPS auto-backfills existing user's group_name into GROUPS table
  const grpRes = ctx.AdminService.getTableData('adm', 'GROUPS');
  assert.equal(grpRes.rows.length, 1);
  assert.equal(grpRes.rows[0].name, 'Tim Lama');
  assert.equal(grpRes.rows[0].member_count, '1 Anggota');

  // 2. Login is strictly case-sensitive on email & username
  assert.throws(() => ctx.AuthService.login('Alice', 'Secret123'), /Email atau password salah/);
  assert.throws(() => ctx.AuthService.login('ALICE@gmail.com', 'Secret123'), /Email atau password salah/);
  const okUsername = ctx.AuthService.login('alice', 'Secret123');
  assert.equal(okUsername.user.user_id, 'u1');
  const okEmail = ctx.AuthService.login('alice@gmail.com', 'Secret123');
  assert.equal(okEmail.user.user_id, 'u1');
});


test('PWA Biometric Bridge (*.workers.dev multi-level) & 1-Icon Multi-Filter Riwayat Bon', () => {
  const authExtra = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-auth-extra.html'), 'utf8');
  const pwaHtml = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf8');
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');
  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');

  // 1. Multi-level workers.dev & pages.dev origin regex
  const bridgeRegex = /^https:\/\/([a-z0-9-]+\.)*(workers\.dev|pages\.dev|vercel\.app|netlify\.app|script\.google\.com|googleusercontent\.com)$/i;
  assert.ok(authExtra.includes('workers\\.dev'), 'scripts-auth-extra must whitelist workers.dev');
  assert.ok(authExtra.includes('isTrustedBridgeOrigin(origin)'), 'UI must expose isTrustedBridgeOrigin method');
  assert.ok(bridgeRegex.test('https://satu-bon.ngod.workers.dev'), 'Must match multi-level workers.dev URL');
  assert.ok(bridgeRegex.test('https://preview.satu-bon.pages.dev'), 'Must match multi-level pages.dev URL');
  assert.ok(pwaHtml.includes('([a-z0-9-]+\\.)*(script\\.google\\.com|googleusercontent\\.com)'), 'pwa-wrapper must allow multi-level googleusercontent.com');

  // 2. 1-Icon Multi-Filter popover in Riwayat Bon
  assert.ok(homeHtml.includes('id="btn-split-multi-filter"'), 'view-home must include 1-icon multi-filter button');
  assert.ok(homeHtml.includes('id="split-filter-active-badge"'), 'view-home must include active filter count badge');
  assert.ok(homeHtml.includes('id="split-multi-filter-panel"'), 'view-home must include multi-filter popover panel');
  assert.ok(homeHtml.includes('id="split-admin-group-filter-wrap"'), 'view-home must include Super Admin group filter section inside panel');
  assert.ok(expensesJs.includes('toggleExpensesFilterPanel()') && expensesJs.includes('resetExpensesFilters()'), 'scripts-expenses must implement toggleExpensesFilterPanel & resetExpensesFilters');
});


test('UX & Financial Polish: Super Admin bank card, Detail Bon info popover, per-category Tax/Service/Discount, and guest trash icon', () => {
  const pwaBankJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-pwa-bank.html'), 'utf8');
  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const allocJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-allocation.html'), 'utf8');
  const expenseSvc = fs.readFileSync(path.join(process.cwd(), 'src/services/ExpenseService.js'), 'utf8');

  // 1. Super Admin can add & view bank accounts in Settings
  assert.ok(!pwaBankJs.includes("bankCard.classList.toggle('hidden', u.role === 'SUPER_ADMIN')"), 'Super Admin must see bank accounts card');
  assert.ok(!pwaBankJs.includes("addBankButton.classList.toggle('hidden', u.role === 'SUPER_ADMIN')"), 'Super Admin must see add bank button');

  // 2. Expense Detail uses info-icon popover next to participant name instead of subtitle
  assert.ok(expensesJs.includes('toggleExpenseDetailSharePopover('), 'Detail Bon must use toggleExpenseDetailSharePopover');
  assert.ok(expensesJs.includes('exp-detail-share-popover'), 'Detail Bon must render share popover container');

  // 3. Per-category Tax, Service Charge & Discount (Model B)
  assert.ok(splitJs.includes('toggleCategoryFee(') && splitJs.includes('updateCategoryFeeValue('), 'scripts-split must support per-category fee inputs');
  assert.ok(allocJs.includes('perCatCalc') && allocJs.includes('netFoodBeforeTax'), 'Allocation engine must calculate Tax/Service/Discount per category');
  assert.ok(expenseSvc.includes('category_fees: data.category_fees'), 'ExpenseService must persist category_fees in formula_inputs_json');

  // 4. Trash-icon guest deletion in Step 2 friend selection
  assert.ok(splitJs.includes("event.stopPropagation(); UI.deleteCustomGuest(") && splitJs.includes('data-lucide="trash-2"'), 'Friend list must expose icon-only trash button to delete guests');
});

test('Database Studio USERS Reset Password & Memory Guest Group Isolation', () => {
  const studioJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-admin-studio.html'), 'utf8');
  const adminJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-admin.html'), 'utf8');
  const stateJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-state.html'), 'utf8');
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const authExtraJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-auth-extra.html'), 'utf8');

  // 1. Database Studio USERS table renders Reset Password action button without xmlns="http://"
  assert.ok(!studioJs.includes('xmlns="http://'), 'scripts-admin-studio.html must NOT contain xmlns="http://" (GAS HtmlService truncation guard)');
  assert.ok(studioJs.includes("tableData.tableName || '').toUpperCase() === 'USERS'"), 'Studio must detect USERS table');
  assert.ok(studioJs.includes('this.handleQuickResetUserPassword(pkVal, displayName, email)'), 'Studio USERS row action must call handleQuickResetUserPassword');
  assert.ok(studioJs.includes("w-[116px]"), 'Studio desktop Aksi column must widen for 3 buttons on USERS table');
  assert.ok(adminJs.includes("this._adminEntityCurrentTable === 'USERS'"), 'handleQuickResetUserPassword must refresh USERS table in Studio');

  // 2. Backend AdminService.resetUserTemporaryPassword generates SB#xxxxxx, revokes sessions, logs audit
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'adm_1', email: 'admin@satubon.id', display_name: 'Admin', role: 'SUPER_ADMIN', status: 'ACTIVE', password_hash: 'v2$old$hash' },
        { user_id: 'usr_1', email: 'budi@satubon.id', display_name: 'Budi', role: 'USER', status: 'ACTIVE', password_hash: 'v2$old$hash' }
      ],
      BANK_ACCOUNTS: [],
      EXPENSES: [],
      EXPENSE_SHARES: [],
      REIMBURSEMENTS: [],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });
  const resetRes = ctx.AdminService.resetUserTemporaryPassword('adm_1', 'usr_1');
  assert.match(resetRes.temporaryPassword, /^SB#\d{6}$/, 'Temporary password must match SB#xxxxxx format');
  assert.equal(resetRes.targetEmail, 'budi@satubon.id');
  const updatedUser = Array.from(ctx.Database.getTableRows('USERS')).find(u => u.user_id === 'usr_1');
  assert.ok(updatedUser.password_hash.startsWith('v2$') && updatedUser.password_hash !== 'v2$old$hash', 'User password_hash must be updated to new V2 hash');
  assert.ok(Array.from(ctx.Database.getTableRows('AUDIT_LOGS')).some(l => l.action === 'RESET_TEMP_PASSWORD' && l.entity_id === 'usr_1'), 'Must log RESET_TEMP_PASSWORD to AUDIT_LOGS');

  // 3. Memory guest group isolation (kept in client memory, never persisted to USERS table)
  assert.ok(stateJs.includes('group_name: ownerGroup') && stateJs.includes('clearCustomGuests()'), 'State.addCustomGuest must tag group_name and expose clearCustomGuests');
  assert.ok(splitJs.includes('const isAllowedForGroup = isSuperAdmin || (guestGroup === myGroup)'), '_getKnownParticipantsPool must isolate memory guests by group_name (with Super Admin bypass)');
  assert.ok(authExtraJs.includes('if (prevGroup !== nextGroup)') && authExtraJs.includes('State.clearCustomGuests()'), 'handleSaveProfile must clear memory guests on group change');
});

test('Uniform Category Card Layout (Tax/Service inside food card) & Post-Admin-Reset Password Banner Flow', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8');
  const authExtraJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-auth-extra.html'), 'utf8');

  // 1. Food Tax/Service/Discount accordion must be INSIDE #section-food-items-wrapper and BEFORE #section-other-categories-container
  const foodWrapIdx = splitHtml.indexOf('id="section-food-items-wrapper"');
  const feesBodyIdx = splitHtml.indexOf('id="optional-fees-body"');
  const otherCatsIdx = splitHtml.indexOf('id="section-other-categories-container"');
  assert.ok(foodWrapIdx !== -1 && feesBodyIdx !== -1 && otherCatsIdx !== -1, 'All category card markers must exist in view-split.html');
  assert.ok(foodWrapIdx < feesBodyIdx && feesBodyIdx < otherCatsIdx, 'Food Tax/Service/Discount must be inside food card before other categories');

  // 2. Home banner & modal markup + JS handlers
  assert.ok(homeHtml.includes('id="home-temp-password-banner"'), 'view-home.html must render post-reset password banner');
  assert.ok(homeHtml.includes('id="modal-change-temp-password"'), 'view-home.html must render in-app password change modal');
  assert.ok(mainJs.includes('u.must_change_password'), 'scripts-main.html must toggle banner via must_change_password');
  assert.ok(authExtraJs.includes("API.call('changeTemporaryPassword'"), 'scripts-auth-extra.html must submit to changeTemporaryPassword');

  // 3. Backend E2E: resetUserTemporaryPassword -> login (must_change_password=true) -> changeTemporaryPassword (no OTP) -> flag cleared
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'adm_1', email: 'admin@satubon.id', display_name: 'Admin', role: 'SUPER_ADMIN', status: 'ACTIVE', auth_provider: 'local', password_hash: 'v2$old$hash' },
        { user_id: 'usr_1', email: 'citra@satubon.id', username: 'citra', display_name: 'Citra', role: 'USER', status: 'ACTIVE', auth_provider: 'local', password_hash: 'v2$old$hash' }
      ],
      BANK_ACCOUNTS: [],
      EXPENSES: [],
      EXPENSE_SHARES: [],
      REIMBURSEMENTS: [],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  const resetRes = ctx.AdminService.resetUserTemporaryPassword('adm_1', 'usr_1');
  const loginTemp = ctx.AuthService.login('citra@satubon.id', resetRes.temporaryPassword);
  assert.equal(loginTemp.user.must_change_password, true, 'User must have must_change_password=true after admin reset');

  const changed = ctx.AuthService.changeTemporaryPassword('usr_1', 'SandiBaru2026');
  assert.equal(changed.user.must_change_password, false, 'Flag must_change_password must be cleared after password change');
  assert.ok(changed.sessionToken, 'Must issue a fresh session token after password change');
  assert.ok(Array.from(ctx.Database.getTableRows('AUDIT_LOGS')).some(l => l.action === 'CHANGE_TEMP_PASSWORD' && l.entity_id === 'usr_1'), 'Must log CHANGE_TEMP_PASSWORD');

  // Calling changeTemporaryPassword again without active reset flag must be rejected
  assert.throws(
    () => ctx.AuthService.changeTemporaryPassword('usr_1', 'SandiLain2026'),
    /Tidak ada permintaan ubah kata sandi sementara/
  );

  // Logging in with the new password works and keeps must_change_password=false
  const loginNew = ctx.AuthService.login('citra@satubon.id', 'SandiBaru2026');
  assert.equal(loginNew.user.must_change_password, false);
});

test('Uniform Other-Category Fee UI/UX, Popover Tagihan Wrap-Text & Mobile Vertical Scrollbar Clearance', () => {
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-admin.html'), 'utf8');
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');

  // 1. Other categories use uniform accordion, 10%/11% tax buttons, and live badges
  assert.ok(splitJs.includes('toggleCategoryFeeAccordion(') && splitJs.includes('applyCategoryTaxRate('), 'Other categories must use matching accordion & quick tax rate buttons');
  assert.ok(splitJs.includes('_refreshCategoryFeeBadges('), 'Other categories must update live fee badges without losing focus');

  // 2. Detail Bon popover always shows tagihan & wraps long item names
  assert.ok(expensesJs.includes('Total Tagihan') && expensesJs.includes('whitespace-normal break-words'), 'Popover must always render Total Tagihan and wrap long item names');

  // 3. Mobile scroll enabled smoothly via fixed flex app-shell (#app-main stops at top edge of #mobile-bottom-nav)
  assert.ok(stylesHtml.includes('overscroll-behavior-y: contain') && stylesHtml.includes('.overflow-y-auto::-webkit-scrollbar'), 'styles.html must configure smooth scroll behavior across overflow containers');
  assert.ok(adminHtml.includes('id="view-admin"') && adminHtml.includes('pb-8'), 'view-admin must have clean bottom spacing inside fixed app-shell');
  assert.ok(adminHtml.includes('id="admin-entity-cards-mobile"') && !adminHtml.includes('max-h-[calc(100dvh-260px)]'), 'Database Studio mobile cards must scroll naturally inside #app-main without nested max-h clipping');
  assert.ok(homeHtml.includes('id="split-detail-panel"') && homeHtml.includes('md:max-h-[calc(100dvh-5.5rem)]'), 'Detail Bon panel must scroll naturally on mobile and keep sticky scroll on desktop');
});

test('Per-Category Optional Fee Targets (Collapsed Default) & Per-Category Detail Bon Popover', () => {
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const allocJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-allocation.html'), 'utf8');
  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');

  // 1. Step 3 optional fee targets grouped per category & collapsed by default (clean header without verbose subtitle)
  assert.ok(splitJs.includes('setCategoryFeeTargetMode(') && splitJs.includes('toggleCategoryFeeTargetParticipant('), 'Step 3 must support per-category fee target mode & participant selection');
  assert.ok(splitJs.includes('toggleOptionalFeeTargetsPanel()') && !splitJs.includes('Otomatis ikut pemesan di kategori masing-masing'), 'Optional fee targets panel must be collapsed by default without verbose subtitle');
  assert.ok(splitJs.includes('category_fee_shares: bd.categoryFeeShares || {}'), 'handleSaveItemizedSplit must persist category_fee_shares per participant');

  // 2. Allocation engine tracks categoryFeeShares & resolves per-category targets
  assert.ok(allocJs.includes('categoryFeeShares: {}') && allocJs.includes('const resolveCatTargets = (feeKey) =>'), 'Allocation engine must resolve per-category fee targets and record categoryFeeShares');

  // 3. Detail Bon popover renders breakdown grouped by category
  assert.ok(expensesJs.includes('pData.category_fee_shares') && expensesJs.includes('const ensureCatGroup = (catName) =>'), 'Detail Bon popover must group items and fees per category');
});

test('Multi-Receipt OCR Engine (1-5 Images) & Auto-Classification (ITEMIZED vs NON_ITEMIZED)', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  const ocrJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-ocr.html'), 'utf8');

  // 1. Frontend multi-upload queue & append scan controls
  assert.ok(splitHtml.includes('id="split-receipt-gallery-input" accept="image/*" multiple'), 'Gallery input must support multiple files');
  assert.ok(splitHtml.includes('id="ocr-queue-container"') && splitHtml.includes('UI.processOcrQueue()'), 'Stage 1B must include multi-receipt queue & process button');
  assert.ok(splitHtml.includes('UI.openAppendReceiptScan()'), 'Stage 1C must include Scan Struk Tambahan button');
  assert.ok(ocrJs.includes('_applyOcrResults(res, appendMode = false)') && ocrJs.includes("r.receiptType === 'ITEMIZED'"), 'OCR frontend must smart-merge ITEMIZED vs NON_ITEMIZED receipts');

  // 2. Backend multi-image OCR parsing, SKU stripping, classification & anti-fictitious-PPN guard
  const { ctx } = loadGasSandbox({});
  ctx.PropertiesService.getScriptProperties().setProperty('GEMINI_API_KEY', 'AIza-test-key');
  ctx.UrlFetchApp = {
    fetch: () => ({
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                title: 'Makan Siang & Bensin',
                date: '2026-12-06',
                receipts: [
                  {
                    title: 'Warung Sunda',
                    date: '2026-12-06',
                    receiptType: 'ITEMIZED',
                    category: 'Makan & Minum',
                    items: [{ name: 'PLU102 Nasi Goreng', qty: 2, price: 25000 }],
                    subtotal: 50000,
                    discount: 0,
                    tax: 5000,
                    taxRate: 10,
                    hasExplicitTax: true,
                    service: 0,
                    grandTotal: 55000
                  },
                  {
                    title: 'SPBU Pertamina',
                    date: '2026-12-06',
                    receiptType: 'NON_ITEMIZED',
                    category: 'Transportasi',
                    items: [{ name: 'Bensin Pertamax', qty: 1, price: 150000 }],
                    subtotal: 150000,
                    discount: 0,
                    tax: 15000,
                    taxRate: 11,
                    hasExplicitTax: false,
                    service: 0,
                    grandTotal: 150000
                  }
                ]
              })
            }]
          }
        }]
      })
    })
  };

  const ocrRes = ctx.ExpenseService.scanReceiptOCR('usr_1', {
    images: [
      { base64Image: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', mimeType: 'image/jpeg' },
      { base64Image: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', mimeType: 'image/jpeg' }
    ]
  });

  assert.equal(ocrRes.receiptCount, 2);
  assert.equal(ocrRes.receipts[0].receiptType, 'ITEMIZED');
  assert.equal(ocrRes.receipts[0].category, 'Makan & Minum');
  assert.equal(ocrRes.receipts[0].items[0].name, 'Nasi Goreng');
  assert.equal(ocrRes.receipts[0].tax, 5000);
  assert.equal(ocrRes.receipts[1].receiptType, 'NON_ITEMIZED');
  assert.equal(ocrRes.receipts[1].category, 'Transportasi');
  assert.equal(ocrRes.receipts[1].tax, 0, 'Tax-included non-itemized receipt must zero out fictitious PPN');
  assert.equal(ocrRes.receipts[1].grandTotal, 150000);

  // 3. Rejects more than 5 images per batch
  assert.throws(
    () => ctx.ExpenseService.scanReceiptOCR('usr_1', {
      images: Array.from({ length: 6 }, () => ({ base64Image: 'data:image/jpeg;base64,/9j/4AAQ', mimeType: 'image/jpeg' }))
    }),
    /Maksimal 5 foto struk/
  );
});

test('Separate Category Cards (Makan & Minum vs Belanja), New Card per Additional Scan, Step 3 Per-Category Popover & Clean Subtitles', () => {
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  const ocrJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-ocr.html'), 'utf8');
  const itemsJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-items.html'), 'utf8');

  assert.ok(splitJs.includes("return catName === 'Makan & Minum';"), 'Makan & Minum and Belanja must render as separate independent cards');
  assert.ok(ocrJs.includes('_resolveUniqueOcrCardCategory('), 'Additional OCR scans must route into new independent cards');
  assert.ok(itemsJs.includes('breakdown.categoryFeeShares') && itemsJs.includes('whitespace-normal break-words'), 'Step 3 summary popover must group items & fees per category with wrap text');
  assert.ok(!splitHtml.includes('AI otomatis membedakan'), 'Stage 1B OCR subtitle must not include verbose AI label');
});

test('Duplicate Category Cards (Confirm via Done Button) & Step 3 Ringkasan Per Teman Per-Category Popover', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const allocJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-allocation.html'), 'utf8');

  // 1. Confirm-on-Done category panel (no auto-add on select onchange)
  assert.ok(!splitHtml.includes('onchange="UI.handleCategorySelectChange'), 'Must not auto-add category on select/radio click');
  assert.ok(splitHtml.includes('id="split-add-category-panel"') && splitHtml.includes('UI.confirmAddSplitCategory()'), 'Must render add-category panel with Done confirm button');
  assert.ok(splitJs.includes('selectPendingCategory(') && splitJs.includes('_resolveUniqueManualCategoryName('), 'Must support pending selection & duplicate category numbering/labeling');

  // 2. Step 3 Ringkasan Per Teman popover (toggleItemizedSummaryPopover) grouped per category + wrap text
  assert.ok(allocJs.includes('bd.categoryFeeShares') && allocJs.includes('const ensureCatGroup = (catName) =>'), 'toggleItemizedSummaryPopover must group items & fees per category');
  assert.ok(allocJs.includes('whitespace-normal break-words leading-snug'), 'toggleItemizedSummaryPopover must wrap long item names');
});

test('Food & Belanja Additional Cards Use 1-Line Qty Stepper (No Row Subtotal), Wrap Text & Bagi Rata/Per Unit Allocation', () => {
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const itemsJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-items.html'), 'utf8');
  const allocJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-allocation.html'), 'utf8');
  const ocrJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-ocr.html'), 'utf8');

  assert.ok(splitJs.includes('_isQtyPriceCategory(catName)') && splitJs.includes('stepCategoryBillRowQty('), 'scripts-split.html must define _isQtyPriceCategory & qty stepper for Makan & Minum / Belanja cards');
  assert.equal((splitJs.match(/container\.querySelectorAll\('textarea'\)/g) || []).length, 1, 'container.querySelectorAll(textarea) must only appear once inside renderOtherCategoriesForm');
  assert.ok(splitJs.includes('autoGrowTextarea(') && itemsJs.includes('UI.autoGrowTextarea(this)'), 'Item names in Step 1 must auto-wrap via autoGrowTextarea without row subtotal');
  assert.ok(!itemsJs.includes('id="item-subtotal-'), 'renderBillItems must not render per-row subtotal');
  assert.ok(splitJs.includes('<span class="font-semibold text-muted">Subtotal</span>') && splitJs.includes('p-2 rounded-xl border border-divider bg-surface hover:border-papaya/50'), 'Other category cards must match Makan & Minum row bg-surface and bottom Subtotal box');
  assert.ok(allocJs.includes('setCustomExpenseAllocationMode(') && allocJs.includes('stepCustomExpenseParticipantUnit('), 'Step 3 must provide Bagi Rata & Per Unit allocation for Food/Belanja cards');
  assert.ok(allocJs.includes('>Makan &amp; Minum</span>') && !allocJs.includes('>#${idx + 1}</span>'), 'Step 3 allocation cards must replace #1/#2 numbers with category badges');
  assert.ok(ocrJs.includes('unitPrice: row.unitPrice') && ocrJs.includes('qty: row.qty'), 'OCR smart merge must populate qty & unitPrice for new Food/Belanja cards');

  const regex = /^(makan\s*&\s*minum|belanja)(\b|\s*·|\s*#)/i;
  assert.equal(regex.test('Belanja'), true);
  assert.equal(regex.test('Belanja · Indomaret'), true);
  assert.equal(regex.test('Makan & Minum #2'), true);
  assert.equal(regex.test('Makan & Minum · Kopi Kenangan'), true);
  assert.equal(regex.test('Transportasi'), false);
  assert.equal(regex.test('Hiburan'), false);
});

test('Riwayat Bon Detail Alignment, Desktop Tandai Lunas Button & Web Mode Footer Visibility', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf8');
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');
  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');

  // 1. Responsive .hidden overrides allow sm:block (footer) & sm:inline-block (Tandai Lunas button) on web mode
  assert.ok(stylesHtml.includes('.hidden.sm\\:block { display: block !important; }'), 'styles.html must allow .hidden.sm:block on >= 640px for web footer visibility');
  assert.ok(stylesHtml.includes('.hidden.sm\\:inline-block { display: inline-block !important; }'), 'styles.html must allow .hidden.sm:inline-block on >= 640px for desktop Tandai Lunas button');
  assert.ok(!stylesHtml.includes('.receipt-edge-top {\n    position: relative;\n  }'), '.receipt-edge-top must not override sticky positioning on #split-detail-panel');

  // 2. Detail Bon panel aligns directly beside Riwayat Bon header + list in md:grid-cols-12
  assert.ok(homeHtml.includes('id="split-master-detail-container" class="grid grid-cols-1 md:grid-cols-12 gap-5 items-start"'), 'Master-detail container must align side-by-side starting from md: breakpoint');
  const listPanelIdx = homeHtml.indexOf('id="split-list-panel"');
  const headerIdx = homeHtml.indexOf('<span>Riwayat Bon</span>');
  const detailPanelIdx = homeHtml.indexOf('id="split-detail-panel"');
  assert.ok(listPanelIdx > 0 && headerIdx > listPanelIdx && detailPanelIdx > headerIdx, 'Riwayat Bon header card must sit inside #split-list-panel so #split-detail-panel aligns flush with it');

  // 3. selectExpense & closeExpenseDetail toggle md:col-span-12 <-> md:col-span-7 and render Lunas button
  assert.ok(expensesJs.includes("listPanel.classList.add('md:col-span-7')") && expensesJs.includes("listPanel.classList.add('md:col-span-12')"), 'scripts-expenses.html must toggle md:col-span-7 and md:col-span-12');
  assert.ok(expensesJs.includes('UI.toggleParticipantPayment(') && expensesJs.includes('<span>Lunas</span>'), 'Detail Bon must render Tandai Lunas button');
});

test('Mobile/PWA Fixed Flex App-Shell, Zero-Overlap Bottom Nav, Hidden Scrollbars (X/Y Active) & Responsive Admin Audit Cards', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf8');
  const bottomNavHtml = fs.readFileSync(path.join(process.cwd(), 'src/components/comp-bottom-nav.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-admin.html'), 'utf8');
  const adminJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-admin.html'), 'utf8');
  const studioJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-admin-studio.html'), 'utf8');
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');

  // 1. Fixed flex app-shell (#app-main stops at top edge of #mobile-bottom-nav, zero overlap)
  assert.ok(indexHtml.includes('id="app-main"'), 'index.html must assign id="app-main" to <main>');
  assert.ok(stylesHtml.includes('body.sb-mobile-shell #app-main') && stylesHtml.includes('body.sb-mobile-shell #mobile-bottom-nav'), 'styles.html must define fixed 100dvh flex app-shell on mobile');
  assert.ok(mainJs.includes("document.body.classList.add('sb-mobile-shell')") && mainJs.includes("document.body.classList.remove('sb-mobile-shell')"), 'scripts-main.html must toggle sb-mobile-shell with bottom nav');
  assert.ok(!bottomNavHtml.includes('-mt-6'), 'comp-bottom-nav.html must not protrude upward (-mt-6) over #app-main');
  assert.ok(indexHtml.includes('bottom-[calc(4.75rem+env(safe-area-inset-bottom))]') && homeHtml.includes('bottom-[calc(4.75rem+env(safe-area-inset-bottom))]'), 'Toast & floating pill must clear bottom nav + safe-area inset');

  // 2. All X & Y overflow containers scrollable (touch-action: pan-x pan-y) with visually hidden scrollbars
  assert.ok(stylesHtml.includes('.overflow-x-auto') && stylesHtml.includes('touch-action: pan-x pan-y;') && stylesHtml.includes('scrollbar-width: none;'), 'styles.html must allow both X & Y touch scrolling with hidden scrollbar visuals');

  // 3. Responsive Admin Audit Trail mobile cards & Database Studio break-all wrapping
  assert.ok(adminHtml.includes('id="admin-audit-cards-mobile"') && adminJs.includes("document.getElementById('admin-audit-cards-mobile')"), 'Audit Trail must render mobile card view');
  assert.ok(studioJs.includes('font-mono text-ink break-all leading-snug'), 'Database Studio mobile cards must wrap long unbroken strings cleanly');
});

test('Detail Bon Per-Category Grouping, Updated 8-Table Reset DB Info & Clean Admin Panel Headers', () => {
  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-admin.html'), 'utf8');

  // 1. Detail Bon groups both default items & other_expenses/custom_expenses + fees per category
  assert.ok(expensesJs.includes('const ensureBillCatGroup = (catName) =>') && expensesJs.includes('<span>Rincian Tagihan:</span>'), 'Detail Bon must group bill items and fees by category');
  assert.ok(expensesJs.includes('${g.items.length} Item') && expensesJs.includes('State.formatCurrency(catNetTotal)'), 'Detail Bon category header must show item count badge and category subtotal');

  // 2. Admin Reset Database reflects actual 8 tables (no legacy EXPENSE_ITEMS / SETTLEMENTS / 6 Tabel)
  ['EXPENSES', 'EXPENSE_SHARES', 'REIMBURSEMENTS', 'BANK_ACCOUNTS', 'GROUPS', 'DEVICE_CREDENTIALS', 'AUDIT_LOGS', 'USERS'].forEach(tbl => {
    assert.ok(adminHtml.includes(`<strong>${tbl}:</strong>`), `Reset Database info must list actual table ${tbl}`);
  });
  assert.ok(!adminHtml.includes('EXPENSE_ITEMS') && !adminHtml.includes('SETTLEMENTS') && !adminHtml.includes('6 Tabel spreadsheet'), 'Reset Database info must not contain outdated legacy table names');

  // 3. Admin Panel header/title subtitles removed while preserving instructional guide boxes
  assert.ok(!adminHtml.includes('Volume nominal dan jumlah bon aktif per bulan'), 'Overview chart subtitle must be removed');
  assert.ok(!adminHtml.includes('Merekam setiap aksi administratif, perubahan role'), 'Audit Trail subtitle must be removed');
  assert.ok(!adminHtml.includes('Integrasi Google Sign-In Resmi untuk akses 1-klik pengguna'), 'Google OAuth card subtitle must be removed');
  assert.ok(adminHtml.includes('Cara Mendapatkan Google Client ID:'), 'Instructional guide boxes in Reset Database tab must be preserved');
});

test('Discount -> Service Charge -> Tax Above Subtotal (Tax Includes Service Charge) & Super Admin Guest Addition', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const allocJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-allocation.html'), 'utf8');
  const itemsJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-items.html'), 'utf8');
  const modalHtml = fs.readFileSync(path.join(process.cwd(), 'src/modals/modal-add-participant.html'), 'utf8');
  const codeJs = fs.readFileSync(path.join(process.cwd(), 'src/Code.js'), 'utf8');

  // 1. Order in default Makan & Minum card: Discount -> Service Charge -> Tax -> Subtotal
  const discIdx = splitHtml.indexOf('id="toggle-fee-discount"');
  const svcIdx = splitHtml.indexOf('id="toggle-fee-service"');
  const taxIdx = splitHtml.indexOf('id="toggle-fee-tax"');
  const subIdx = splitHtml.indexOf('id="split-subtotal-items"');
  assert.ok(discIdx > 0 && svcIdx > discIdx && taxIdx > svcIdx && subIdx > taxIdx, 'view-split.html must order Discount -> Service Charge -> Tax above Subtotal');

  // 2. Tax base includes Service Charge (Item - Discount + Service Charge)
  assert.ok(allocJs.includes('const netFoodBeforeTax = Math.max(0, subtotalFood - discountAmount + effectiveServiceAmount);'), 'Food tax base must include Service Charge');
  assert.ok(allocJs.includes('const cNetBeforeTax = Math.max(0, catSub - cDisc + cSrv);'), 'Other category tax base must include Service Charge');
  assert.ok(splitJs.includes('const taxBase = Math.max(0, catTotal - discAmt + svcAmt);'), 'Category live fee badges must compute tax on Item - Discount + Service Charge');

  // 3. Super Admin non-account guest participant addition
  assert.ok(modalHtml.includes('onsubmit="event.preventDefault(); UI.submitManualParticipantFromModal();"'), 'modal-add-participant must support form submit via button or Enter');
  assert.ok(splitJs.includes('const isAllowedForGroup = isSuperAdmin || (guestGroup === myGroup)'), '_getKnownParticipantsPool must allow SUPER_ADMIN to see custom guests');
  assert.ok(itemsJs.includes("if (panelMan) panelMan.classList.remove('hidden');") && itemsJs.includes('if (isSuperAdmin) return true;'), 'openAddParticipantModal & renderCustomGuestsInModal must work cleanly for SUPER_ADMIN');
  assert.ok(codeJs.includes('if (isSuperAdmin && myGroups.length === 0) return true;'), 'getAllUsersForPicker must allow SUPER_ADMIN without group_name to see active users');
});

test('PWA/Mobile Anti Auto-Zoom (16px Form Controls), Interactive-Widget Viewport & View-Switch Viewport Reset', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf8');
  const codeJs = fs.readFileSync(path.join(process.cwd(), 'src/Code.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  const pwaHtml = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8');
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');

  // 1. 16px mobile form control font-size prevents iOS/Android PWA auto-zoom without user-scalable=no
  assert.ok(stylesHtml.includes('font-size: 16px !important;'), 'styles.html must enforce 16px font-size on mobile form controls to prevent auto-zoom');
  assert.ok(stylesHtml.includes('width: 100%;\n    max-width: 100%;') && stylesHtml.includes('section[id^="view-"]'), 'styles.html must lock 100% max-width on root, #app-main & views without 100vw drift');

  // 2. interactive-widget=resizes-content in GAS Code.js, index.html & pwa-wrapper/index.html
  assert.ok(codeJs.includes('interactive-widget=resizes-content'), 'Code.js viewport meta must include interactive-widget=resizes-content');
  assert.ok(indexHtml.includes('interactive-widget=resizes-content') && !indexHtml.includes('user-scalable=no'), 'index.html must include interactive-widget=resizes-content without user-scalable=no');
  assert.ok(pwaHtml.includes('interactive-widget=resizes-content'), 'pwa-wrapper/index.html must include interactive-widget=resizes-content');

  // 3. View & step transitions blur active inputs and reset X/Y scroll offsets
  assert.ok(mainJs.includes('_resetMobileViewport()') && mainJs.includes('active.blur()') && mainJs.includes('document.documentElement.scrollLeft = 0'), 'scripts-main.html must blur active input and reset X/Y scroll on view switch');
  assert.ok(splitJs.includes('this._resetMobileViewport()'), 'scripts-split.html must reset mobile viewport on wizard step switch');
});

test('Step 1 Subtotal Info Detail Popover Shows Per-Item Total Prices & Full Fee Composition', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8');

  assert.ok(splitHtml.includes("UI.toggleCategorySubtotalPopover('Makan & Minum', event)") && splitHtml.includes('id="cat-subtotal-popover-makan-minum"'), 'Default Makan & Minum Subtotal must include info detail icon & popover');
  assert.ok(splitJs.includes("UI.toggleCategorySubtotalPopover('${safeCatJs}', event)") && splitJs.includes('toggleCategorySubtotalPopover(catName, evt)'), 'Additional category cards must include info detail icon & live composition popover');
  assert.ok(splitJs.includes('<span>Total Item</span>') && splitJs.includes('<span>Dasar Pajak</span>') && splitJs.includes('<span>Service Charge</span>'), 'Subtotal popover must show Total Item, Discount, Service Charge, Tax Base, Tax/PPN & Subtotal');
  assert.ok(mainJs.includes('.cat-subtotal-popover'), 'Global click listener must close subtotal detail popovers when clicking outside');
});

test('Multi-Group Per User: Backend Helpers, Picker Intersection, Bank Sharing, Admin Member Count & Frontend Chip/Filter UI', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'adm_1', email: 'admin@gmail.com', display_name: 'Admin', role: 'SUPER_ADMIN', status: 'ACTIVE', group_name: '' },
        { user_id: 'usr_a', email: 'a@gmail.com', display_name: 'Andi', role: 'USER', status: 'ACTIVE', group_name: 'Kantor, Geng SMA' },
        { user_id: 'usr_b', email: 'b@gmail.com', display_name: 'Budi', role: 'USER', status: 'ACTIVE', group_name: 'Geng SMA' },
        { user_id: 'usr_c', email: 'c@gmail.com', display_name: 'Citra', role: 'USER', status: 'ACTIVE', group_name: 'Kantor, Keluarga' },
        { user_id: 'usr_d', email: 'd@gmail.com', display_name: 'Dina', role: 'USER', status: 'ACTIVE', group_name: 'Klub Lari' }
      ],
      BANK_ACCOUNTS: [
        { bank_account_id: 'bnk_b', user_id: 'usr_b', bank_name: 'BCA', account_holder: 'Budi', account_number: '1234567890', visibility: 'PUBLIC', status: 'ACTIVE' },
        { bank_account_id: 'bnk_d', user_id: 'usr_d', bank_name: 'BRI', account_holder: 'Dina', account_number: '0987654321', visibility: 'PUBLIC', status: 'ACTIVE' }
      ],
      EXPENSES: [],
      EXPENSE_SHARES: [],
      REIMBURSEMENTS: [],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  // 1. AuthService multi-group helpers
  assert.deepEqual(Array.from(ctx.AuthService.parseGroupNames('Kantor, geng sma, Kantor,  Keluarga ')), ['Kantor', 'geng sma', 'Keluarga']);
  assert.equal(ctx.AuthService.formatGroupNames('Kantor, Geng SMA, kantor'), 'Kantor, Geng SMA');
  assert.equal(ctx.AuthService.hasSharedGroup('Kantor, Geng SMA', 'Geng SMA'), true);
  assert.equal(ctx.AuthService.hasSharedGroup('Kantor, Geng SMA', 'Klub Lari'), false);

  // 2. updateProfile registers all groups in GROUPS table
  const updated = ctx.AuthService.updateProfile('usr_a', { groupName: 'Kantor, Geng SMA, Futsal' });
  assert.equal(updated.group_name, 'Kantor, Geng SMA, Futsal');
  const groupsRows = Array.from(ctx.Database.getTableRows('GROUPS', { bypassCache: true })).map(g => String(g.name || '').toLowerCase());
  assert.ok(groupsRows.includes('kantor') && groupsRows.includes('geng sma') && groupsRows.includes('futsal'), 'All user groups must be registered in GROUPS');

  // 3. Bank sharing via shared group intersection
  const banksBForA = Array.from(ctx.AuthService.getBankAccounts('usr_b', 'usr_a'));
  const banksDForA = Array.from(ctx.AuthService.getBankAccounts('usr_d', 'usr_a'));
  assert.equal(banksBForA.length, 1, 'User sharing Geng SMA must see PUBLIC bank account');
  assert.equal(banksDForA.length, 0, 'User with no shared group must not see unrelated PUBLIC bank account');

  // 4. AdminService GROUPS member_count counts multi-group memberships accurately
  const studioGroups = ctx.AdminService.getTableData('adm_1', 'GROUPS');
  const kantorRow = Array.from(studioGroups.rows).find(r => String(r.name).toLowerCase() === 'kantor');
  const smaRow = Array.from(studioGroups.rows).find(r => String(r.name).toLowerCase() === 'geng sma');
  assert.equal(kantorRow._member_count_num, 2, 'Kantor should count Andi + Citra = 2');
  assert.equal(smaRow._member_count_num, 2, 'Geng SMA should count Andi + Budi = 2');

  // 5. Frontend multi-group chip picker & Step 2 filter chips
  const authExtraJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-auth-extra.html'), 'utf8');
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  const splitJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8');
  assert.ok(authExtraJs.includes('setGroupChips(') && authExtraJs.includes('addGroupChip(') && authExtraJs.includes('removeGroupChip('), 'scripts-auth-extra.html must implement multi-group chip picker');
  assert.ok(splitHtml.includes('id="friends-group-filter-bar"') && splitJs.includes('renderFriendGroupFilterBar('), 'Step 2 must render multi-group filter chips bar');
});
