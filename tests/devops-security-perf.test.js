const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function loadGasSandbox(overrides = {}) {
  const scriptPropsStore = Object.assign({}, overrides.props || {});
  const cacheStore = new Map();
  const lockCalls = { tryLock: 0, releaseLock: 0 };
  const sheetReads = {};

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
      getDataRange: () => ({
        getValues: () => {
          sheetReads[name] = (sheetReads[name] || 0) + 1;
          return getMatrix();
        }
      }),
      getRange: (r, c, nr, nc) => ({
        getValues: () => {
          sheetReads[name] = (sheetReads[name] || 0) + 1;
          const m = getMatrix();
          return m.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc));
        },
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
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    Logger: { log: () => {} },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg, raw) => Array.from(crypto.createHash('sha256').update(String(raw)).digest()),
      DigestAlgorithm: { SHA_256: 'SHA_256' }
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
        getAll: (keys) => {
          const out = {};
          keys.forEach(k => { if (cacheStore.has(k)) out[k] = cacheStore.get(k); });
          return out;
        },
        put: (k, v) => {
          if (String(v).length > 100000) throw new Error('Argument too large: value');
          cacheStore.set(k, String(v));
        },
        putAll: (obj) => {
          Object.keys(obj).forEach(k => {
            if (String(obj[k]).length > 100000) throw new Error('Argument too large: value');
            cacheStore.set(k, String(obj[k]));
          });
        },
        remove: (k) => { cacheStore.delete(k); },
        removeAll: (keys) => { keys.forEach(k => cacheStore.delete(k)); }
      })
    },
    MailApp: {
      getRemainingDailyQuota: () => 95
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { lockCalls.tryLock++; return true; },
        waitLock: () => { lockCalls.tryLock++; },
        releaseLock: () => { lockCalls.releaseLock++; }
      })
    },
    SpreadsheetApp: {
      openById: () => ssMock,
      flush: () => {}
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt) => ({ setMimeType: () => ({ getContent: () => txt }) })
    }
  };

  vm.createContext(ctx);
  const files = [
    'src/core/Config.js',
    'src/core/Database.js',
    'src/core/DatabaseMaintenance.js',
    'src/utils/MathParser.js',
    'src/services/AuthService.js',
    'src/services/DeviceAuthService.js',
    'src/services/BalanceService.js',
    'src/services/ExpenseService.js',
    'src/services/ReceiptOcrService.js',
    'src/services/AdminService.js',
    'src/services/ReimbursementService.js',
    'src/services/ExportService.js',
    'src/Code.js'
  ];
  for (const f of files) {
    const code = fs.readFileSync(path.join(process.cwd(), f), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
  }
  vm.runInContext(
    'this.CONFIG = CONFIG; this.Database = Database; this.AuthService = AuthService; this.BalanceService = BalanceService; this.ExpenseService = ExpenseService; this.AdminService = AdminService; this.ReimbursementService = ReimbursementService; this.ExportService = ExportService;',
    ctx
  );
  ctx.Database._cachedSpreadsheet = ssMock;
  return { ctx, tablesData, scriptPropsStore, cacheStore, lockCalls, sheetReads };
}

test('P0 Security: deleteBankAccount blocks IDOR across users while allowing owner & Super Admin', () => {
  const { ctx, tablesData } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'u1', email: 'a@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'A' },
        { user_id: 'u2', email: 'b@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'B' },
        { user_id: 'adm', email: 'adm@gmail.com', role: 'SUPER_ADMIN', status: 'ACTIVE', display_name: 'Admin' }
      ],
      BANK_ACCOUNTS: [
        { bank_account_id: 'bk1', user_id: 'u1', bank_name: 'BCA', account_holder: 'A', account_number: '123', visibility: 'PUBLIC', status: 'ACTIVE' }
      ]
    }
  });

  assert.throws(() => ctx.AuthService.deleteBankAccount('u2', 'bk1'), /Akses ditolak/);
  assert.equal(tablesData.BANK_ACCOUNTS[0].status, 'ACTIVE');

  assert.equal(ctx.AuthService.deleteBankAccount('u1', 'bk1'), true);
  assert.equal(tablesData.BANK_ACCOUNTS[0].status, 'DELETED');
});

test('P0 Security: getExpenseDetail blocks unauthorized third-party user (Anti-IDOR)', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'u1', email: 'a@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'A' },
        { user_id: 'u2', email: 'b@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'B' },
        { user_id: 'outsider', email: 'c@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'C' }
      ],
      BANK_ACCOUNTS: [],
      EXPENSES: [
        { expense_id: 'exp1', title: 'Makan', total_amount: 100000, payer_user_id: 'u1', created_by_user_id: 'u1', status: 'ACTIVE' }
      ],
      EXPENSE_SHARES: [
        { expense_share_id: 's1', expense_id: 'exp1', user_id: 'u1', share_amount: 50000 },
        { expense_share_id: 's2', expense_id: 'exp1', user_id: 'u2', share_amount: 50000 }
      ],
      REIMBURSEMENTS: []
    }
  });

  assert.throws(() => ctx.ExpenseService.getExpenseDetail('exp1', 'outsider'), /Akses ditolak/);
  const okDetail = ctx.ExpenseService.getExpenseDetail('exp1', 'u2');
  assert.equal(okDetail.expense.expense_id, 'exp1');
});

test('P0 Security: generateCsvReport requires Super Admin and doPost ignores unauthenticated env injection', () => {
  const { ctx } = loadGasSandbox({
    props: { SATU_BON_ENV_PROXY_SECRET: 'super_secret_123' },
    tables: {
      USERS: [{ user_id: 'u1', email: 'a@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'A' }],
      EXPENSES: [], EXPENSE_SHARES: [], REIMBURSEMENTS: [], BANK_ACCOUNTS: [], AUDIT_LOGS: [], GROUPS: [], DEVICE_CREDENTIALS: []
    }
  });

  const tok = ctx.AuthService.createSessionToken('u1');
  const res = ctx.apiHandler('generateCsvReport', {}, tok);
  assert.equal(res.success, false);
  assert.match(res.error, /Super Admin/);

  // doPost without valid secret must NOT switch environment to DEV
  ctx.Database._activeRequestEnv = null;
  ctx.doPost({ postData: { contents: JSON.stringify({ action: 'getPublicGroups', env: 'DEV' }) } });
  assert.notEqual(ctx.Database._activeRequestEnv, 'DEV');

  // doPost WITH valid secret is allowed to switch
  ctx.doPost({ postData: { contents: JSON.stringify({ action: 'getPublicGroups', env: 'DEV', envSecret: 'super_secret_123' }) } });
  assert.equal(ctx.Database._activeRequestEnv, 'DEV');
});

test('P0 Security: login rate-limiting blocks after 5 failed attempts and dynamic salt migrates legacy hash', () => {
  const { ctx, tablesData } = loadGasSandbox({
    props: { SATU_BON_SECURITY_SALT: 'prod_random_salt_9999' },
    tables: {
      USERS: []
    }
  });

  const legacyHash = ctx.AuthService._computeSha256('secret123' + ctx.AuthService._LEGACY_SALT);
  tablesData.USERS.push({
    user_id: 'u1', email: 'user@gmail.com', username: 'user1', password_hash: legacyHash,
    role: 'USER', status: 'ACTIVE', display_name: 'User 1'
  });

  // 5 failed attempts trigger lockout
  for (let i = 0; i < 5; i++) {
    assert.throws(() => ctx.AuthService.login('user@gmail.com', 'wrongpass'), /Email atau password salah/);
  }
  assert.throws(() => ctx.AuthService.login('user@gmail.com', 'secret123'), /Terlalu banyak percobaan login gagal/);

  // Reset rate limit key and verify legacy password transparently upgrades to V2 per-user salted iterated hash
  const rateKey = 'login_fail_' + ctx.AuthService._computeSha256('user@gmail.com').slice(0, 24);
  ctx.CacheService.getScriptCache().remove(rateKey);
  const loginRes = ctx.AuthService.login('user@gmail.com', 'secret123');
  assert.ok(loginRes.sessionToken);
  assert.ok(tablesData.USERS[0].password_hash.startsWith('v2$'));
  assert.ok(ctx.AuthService.verifyPassword('secret123', tablesData.USERS[0].password_hash).valid);
  assert.notEqual(tablesData.USERS[0].password_hash, legacyHash);

  // Two V2 hashes for same password must differ due to unique per-user random salt
  const h1 = ctx.AuthService.hashPasswordV2('samepass');
  const h2 = ctx.AuthService.hashPasswordV2('samepass');
  assert.notEqual(h1, h2);
  assert.ok(ctx.AuthService.verifyPassword('samepass', h1).valid);
  assert.ok(ctx.AuthService.verifyPassword('samepass', h2).valid);
});

test('Excellence Security: revokeUserSessions immediately invalidates existing session tokens', () => {
  const { ctx } = loadGasSandbox({
    tables: {
      USERS: [{ user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'U1' }]
    }
  });
  const oldTok = ctx.AuthService.createSessionToken('u1');
  // Force old token iat slightly in the past so Date.now() revocation is strictly greater
  ctx.CacheService.getScriptCache().put(oldTok + ':iat', String(Date.now() - 5000), 21600);
  assert.equal(ctx.AuthService.verifySession(oldTok).user_id, 'u1');

  ctx.AuthService.revokeUserSessions('u1');
  assert.throws(() => ctx.AuthService.verifySession(oldTok), /Sesi telah dicabut/);
});

test('Excellence Scalability & Integrity: Chunked CacheService (>120KB), non-destructive updateRowsWhere/deleteRowsWhere, and getSystemHealth', () => {
  const bigRows = [];
  for (let i = 0; i < 600; i++) {
    bigRows.push({
      expense_id: 'exp_' + i,
      title: 'Transaksi Panjang Nomor ' + i + ' ' + 'X'.repeat(180),
      total_amount: 10000,
      status: 'ACTIVE'
    });
  }

  const { ctx, tablesData } = loadGasSandbox({
    props: { SATU_BON_SECURITY_SALT: 'strong_salt_xyz', GEMINI_API_KEY: 'key_123' },
    tables: {
      USERS: [
        { user_id: 'adm', email: 'adm@gmail.com', role: 'SUPER_ADMIN', status: 'ACTIVE', display_name: 'Admin' },
        { user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'User' }
      ],
      EXPENSES: bigRows,
      EXPENSE_SHARES: [],
      REIMBURSEMENTS: [
        { reimbursement_id: 'r1', expense_id: 'exp_1', from_user_id: 'u1', to_user_id: 'adm', amount: 5000, status: 'RECORDED', note: '[exp_1] A' },
        { reimbursement_id: 'r2', expense_id: 'exp_2', from_user_id: 'u1', to_user_id: 'adm', amount: 7000, status: 'RECORDED', note: '[exp_2] B' }
      ],
      BANK_ACCOUNTS: [],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  // 1. Chunked CacheService handles > 120 KB payload without failing 100 KB limit
  const rows1 = ctx.Database.getTableRows('EXPENSES');
  assert.equal(rows1.length, 600);
  ctx.Database.clearMemoryCache(); // Force read from Chunked CacheService
  const cachedRaw = ctx.Database._getChunkedCache(ctx.Database._cacheKey('EXPENSES'));
  assert.ok(cachedRaw && cachedRaw.length > 100000, 'Serialized payload must exceed 100KB and still be cached via chunks');
  const rows2 = ctx.Database.getTableRows('EXPENSES');
  assert.equal(rows2.length, 600);

  // 2. Non-destructive updateRowsWhere & deleteRowsWhere touch only target rows
  const updCount = ctx.Database.updateRowsWhere('REIMBURSEMENTS', r => r.expense_id === 'exp_1', () => ({ status: 'CANCELLED' }));
  assert.equal(updCount, 1);
  assert.equal(tablesData.REIMBURSEMENTS.find(r => r.reimbursement_id === 'r1').status, 'CANCELLED');
  assert.equal(tablesData.REIMBURSEMENTS.find(r => r.reimbursement_id === 'r2').status, 'RECORDED');

  const delCount = ctx.Database.deleteRowsWhere('REIMBURSEMENTS', r => r.expense_id === 'exp_1');
  assert.equal(delCount, 1);
  assert.equal(tablesData.REIMBURSEMENTS.length, 1);
  assert.equal(tablesData.REIMBURSEMENTS[0].reimbursement_id, 'r2');

  // 3. getSystemHealth restricted to Super Admin & reports email quota + row counts
  const userTok = ctx.AuthService.createSessionToken('u1');
  const admTok = ctx.AuthService.createSessionToken('adm');
  assert.equal(ctx.apiHandler('getSystemHealth', {}, userTok).success, false);
  const healthRes = ctx.apiHandler('getSystemHealth', {}, admTok);
  assert.equal(healthRes.success, true);
  assert.equal(healthRes.data.status, 'HEALTHY');
  assert.equal(healthRes.data.remainingDailyEmailQuota, 95);
  assert.equal(healthRes.data.dynamicSaltConfigured, true);
  assert.equal(healthRes.data.tableRowCounts.EXPENSES, 600);
});

test('Excellence Frontend: Static Tailwind CSS replaces runtime CDN, PWA CSP/HSTS headers exist, dead assets removed', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  const headersTxt = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/_headers'), 'utf8');

  assert.ok(!indexHtml.includes('cdn.tailwindcss.com'), 'index.html must not load runtime Tailwind Play CDN');
  assert.ok(indexHtml.includes("include('styles/styles-tailwind')"), 'index.html must include pre-built styles-tailwind');
  assert.ok(fs.existsSync(path.join(process.cwd(), 'src/styles/styles-tailwind.html')), 'styles-tailwind.html must exist');
  assert.ok(headersTxt.includes('Content-Security-Policy') && headersTxt.includes('Strict-Transport-Security'));
  assert.ok(!fs.existsSync(path.join(process.cwd(), 'src/assets/banner-split-bill.jpg')), 'Dead banner assets must be removed');
});

test('P0 Security: AdminService redacts password_hash in AUDIT_LOGS', () => {
  const { ctx, tablesData } = loadGasSandbox({
    tables: {
      USERS: [
        { user_id: 'adm', email: 'adm@gmail.com', role: 'SUPER_ADMIN', status: 'ACTIVE', display_name: 'Admin' },
        { user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'U1', password_hash: 'oldhash' }
      ],
      AUDIT_LOGS: []
    }
  });

  ctx.AdminService.updateUser('adm', 'u1', { password: 'newpassword123' });
  assert.equal(tablesData.AUDIT_LOGS.length, 1);
  assert.ok(!tablesData.AUDIT_LOGS[0].after_json.includes(ctx.AuthService.hashPassword('newpassword123')));
  assert.ok(tablesData.AUDIT_LOGS[0].after_json.includes('[REDACTED]'));
});

test('P0/P1 Concurrency & Performance: Write lock, request-scoped memCache, no BalanceService dead reads, and DEVICE_CREDENTIALS table', () => {
  const { ctx, tablesData, scriptPropsStore, lockCalls, sheetReads } = loadGasSandbox({
    tables: {
      USERS: [{ user_id: 'u1', email: 'u1@gmail.com', role: 'USER', status: 'ACTIVE', display_name: 'U1' }],
      EXPENSES: [],
      EXPENSE_SHARES: [],
      REIMBURSEMENTS: [
        { reimbursement_id: 'r1', from_user_id: 'u2', to_user_id: 'u1', amount: 50000, status: 'RECORDED' }
      ],
      BANK_ACCOUNTS: [],
      AUDIT_LOGS: [],
      GROUPS: [],
      DEVICE_CREDENTIALS: []
    }
  });

  // 1. BalanceService only reads REIMBURSEMENTS (0 dead reads on EXPENSES/EXPENSE_SHARES)
  const bal = ctx.BalanceService.getUserOverallBalances('u1');
  assert.equal(bal.totalReceivable, 50000);
  assert.equal(sheetReads.EXPENSES || 0, 0);
  assert.equal(sheetReads.EXPENSE_SHARES || 0, 0);

  // 2. Request-scoped memCache prevents duplicate sheet reads within same request
  const readsBefore = sheetReads.REIMBURSEMENTS || 0;
  ctx.Database.getTableRows('REIMBURSEMENTS');
  ctx.Database.getTableRows('REIMBURSEMENTS');
  assert.equal(sheetReads.REIMBURSEMENTS, readsBefore);

  // 3. Quick PIN writes to DEVICE_CREDENTIALS table (not ScriptProperties) and acquires LockService
  const pinRes = ctx.AuthService.registerQuickPin('u1', '123456', 'device_abc_12345');
  assert.ok(pinRes.pinToken);
  assert.equal(tablesData.DEVICE_CREDENTIALS.length, 1);
  assert.equal(Object.keys(scriptPropsStore).filter(k => k.startsWith('PIN_CRED_')).length, 0);
  assert.ok(lockCalls.tryLock >= 1 && lockCalls.releaseLock >= 1);
});

test('P1/P2 Frontend & DevOps: PWA origin check, Cloudflare Pages whitelist, pinned Lucide, scoped createIcons, and CI workflow', () => {
  const pwaHtml = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf8');
  const authExtra = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-auth-extra.html'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  const apiHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-api.html'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));

  assert.ok(pwaHtml.includes('isTrustedIframeOrigin'), 'pwa-wrapper must validate event.origin');
  assert.ok(authExtra.includes('pages\\.dev'), 'scripts-auth-extra must whitelist Cloudflare Pages');
  assert.ok(!indexHtml.includes('lucide@latest'), 'index.html must pin Lucide version');
  assert.ok(apiHtml.includes('lucide.createIcons({ nodes: [toast] })'), 'showToast must scope lucide.createIcons');
  assert.ok(pkg.scripts.release.includes('npm run build:css && npm test &&'), 'release script must build CSS and run npm test before deploy');
  assert.ok(fs.existsSync(path.join(process.cwd(), '.github/workflows/ci.yml')), 'CI workflow must exist');
});


test('Performance 90+: Lightweight SW precache (<150KB), non-blocking Swiper CSS, GAS preconnect, content-visibility, and 10-chunk/45s cache', () => {
  const swJs = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/sw.js'), 'utf8');
  const pwaHtml = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf8');
  const dbJs = fs.readFileSync(path.join(process.cwd(), 'src/core/Database.js'), 'utf8');

  assert.ok(!swJs.includes('icon-512.png') && !swJs.includes('icon-maskable-512.png'), 'SW eager precache must exclude heavy 512px icons');
  assert.ok(pwaHtml.includes('rel="preconnect" href="https://script.google.com"'), 'pwa-wrapper must preconnect to script.google.com');
  assert.ok(indexHtml.includes('swiper-bundle.min.css" media="print" onload="this.media=\'all\'"'), 'Swiper CSS must be non-blocking');
  assert.ok(!indexHtml.includes("include('modals/modal-quick-pin')"), 'index.html must not include orphaned modal-quick-pin');
  assert.ok(stylesHtml.includes('content-visibility: auto'), 'styles.html must define content-visibility: auto utility');
  assert.ok(dbJs.includes('MAX_CHUNKS = 10') && dbJs.includes('_putChunkedCache(cacheKey, serialized, 45)'), 'Database.js must use 10-chunk / 45s cache');
});
