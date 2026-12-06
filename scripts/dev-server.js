/**
 * scripts/dev-server.js — Local Development & Preview Server untuk Satu Bon (V2)
 * 
 * Menyatukan file template modular (<?!= include('...') ?>), menyediakan endpoint POST /api,
 * dan mengelola database lokal persisten (scripts/local-db.json) yang terpisah sepenuhnya
 * dari database Google Sheets di production (Google Apps Script).
 * 
 * Jalankan via: npm run dev
 * Akses di: http://localhost:3000
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = 3000;
const SRC_DIR = path.join(__dirname, '..', 'src');
const DB_FILE = path.join(__dirname, 'local-db.json');
const APPS_SCRIPT_WEBAPP_URL = process.env.APPS_SCRIPT_DEV_URL || 'https://script.google.com/macros/s/AKfycbzEq4vXyX9RlZIxGbDMTwtLUmqekRWEvDIcya_fTCxm78oUhrigiOkIcNPsCy0hgCsG/exec';

/**
 * Dekode payload Google JWT ID Token secara aman
 */
function parseGoogleJwtPayload(credential) {
  if (!credential || typeof credential !== 'string') return null;
  const parts = credential.split('.');
  if (parts.length < 2) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
  } catch (e) {
    return null;
  }
}

/**
 * Hash SHA-256 dengan salt yang identik dengan AuthService.hashPassword
 */
function hashPassword(password) {
  const salt = 'satubon_salt_2026_xyz';
  return crypto.createHash('sha256').update(String(password) + salt).digest('hex');
}

/**
 * Struktur Awal Database Lokal
 */
function getDefaultDb() {
  return {
    users: [
      {
        user_id: 'usr_admin01',
        email: 'admin@gmail.com',
        password_hash: hashPassword('admin340'),
        auth_provider: 'local',
        auth_subject: 'admin@gmail.com',
        display_name: 'Super Admin',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ],
    bank_accounts: [],
    banks: [],
    expenses: [],
    expense_shares: [],
    reimbursements: [],
    audit_logs: [
      {
        audit_id: 'aud_init01',
        actor_user_id: 'usr_admin01',
        action: 'INIT_SYSTEM',
        entity_type: 'SYSTEM',
        entity_id: 'satubon_core',
        before_json: '',
        after_json: '{"super_admin":"admin@gmail.com"}',
        created_at: new Date().toISOString()
      }
    ],
    sessions: {
      'sb_sess_admin01': 'usr_admin01'
    },
    googleClientId: '',
    pendingSignups: {}
  };
}

let db = null;

function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (data && Array.isArray(data.users)) {
        db = data;
        if (!db.sessions) db.sessions = {};
        if (!db.pendingSignups) db.pendingSignups = {};
        return db;
      }
    }
  } catch (err) {
    console.warn('[Local DB] Gagal membaca local-db.json, mereset ke default:', err.message);
  }
  db = getDefaultDb();
  saveDb();
  return db;
}

function saveDb() {
  try {
    if (db) {
      if (db.bank_accounts) db.banks = db.bank_accounts;
      fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
    }
  } catch (err) {
    console.error('[Local DB] Gagal menyimpan ke local-db.json:', err.message);
  }
}

// Inisialisasi Database Lokal saat Server Dimuat
loadDb();

// Helper Normalisasi Title Case
function toTitleCase(str) {
  if (!str || typeof str !== 'string') return str;
  return str
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\(\[\{/"'-])([a-z])/g, (m, pfx, char) => pfx + char.toUpperCase());
}

function normalizeRowData(tableName, rowData) {
  if (!rowData || typeof rowData !== 'object') return rowData;
  const normalized = Object.assign({}, rowData);
  const titleCaseFields = ['display_name', 'title', 'name', 'bank_name', 'account_holder', 'category', 'label', 'description', 'note'];
  Object.keys(normalized).forEach(col => {
    let val = normalized[col];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      const colLower = col.toLowerCase();
      if (colLower === 'email') {
        normalized[col] = trimmed.toLowerCase();
      } else if (['status', 'role', 'currency', 'split_method', 'visibility', 'event_type'].includes(colLower)) {
        normalized[col] = trimmed.toUpperCase();
      } else if (titleCaseFields.includes(colLower)) {
        normalized[col] = toTitleCase(trimmed);
      }
    }
  });
  return normalized;
}

function sanitizeUser(user) {
  if (!user) return null;
  const copy = Object.assign({}, user);
  delete copy.password;
  delete copy.password_hash;
  return copy;
}

// Helper Pemetaan Tabel untuk Admin Console & Database Studio
const getTableRef = (name) => {
  const map = {
    USERS: 'users',
    BANK_ACCOUNTS: 'bank_accounts',
    EXPENSES: 'expenses',
    EXPENSE_SHARES: 'expense_shares',
    REIMBURSEMENTS: 'reimbursements',
    GROUPS: 'groups',
    GROUP_MEMBERS: 'group_members',
    SPLIT_FORMULAS: 'split_formulas',
    EXPENSE_ATTACHMENTS: 'expense_attachments',
    NOTIFICATIONS: 'notifications',
    APP_CONTENT: 'app_content',
    AUDIT_LOGS: 'audit_logs'
  };
  const k = map[name] || name.toLowerCase();
  if (!db[k]) db[k] = [];
  if (k === 'bank_accounts') db.banks = db.bank_accounts;
  return db[k];
};

const tableCols = {
  USERS: ['user_id', 'email', 'display_name', 'role', 'status', 'created_at'],
  BANK_ACCOUNTS: ['bank_account_id', 'user_id', 'bank_name', 'account_holder', 'account_number', 'visibility', 'status'],
  EXPENSES: ['expense_id', 'group_id', 'title', 'category', 'total_amount', 'payer_user_id', 'expense_date', 'status'],
  EXPENSE_SHARES: ['expense_share_id', 'expense_id', 'user_id', 'input_value', 'share_amount'],
  REIMBURSEMENTS: ['reimbursement_id', 'group_id', 'from_user_id', 'to_user_id', 'amount', 'status', 'proof_drive_file_id', 'proof_file_name', 'note'],
  AUDIT_LOGS: ['audit_id', 'actor_user_id', 'action', 'entity_type', 'created_at'],
  GROUPS: ['group_id', 'name', 'normalized_name', 'status', 'created_by', 'created_at', 'updated_at']
};

function ensureLocalGroupExists(groupName, actorUserId) {
  const cleanName = String(groupName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!cleanName) return null;
  if (!db.groups) db.groups = [];
  const norm = cleanName.toLowerCase();
  const existing = db.groups.find(g => String(g.normalized_name || g.name || '').trim().toLowerCase() === norm);
  if (existing) {
    existing.status = 'ACTIVE';
    existing.updated_at = new Date().toISOString();
    return existing;
  }
  const row = {
    group_id: 'grp_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    name: cleanName,
    normalized_name: norm,
    status: 'ACTIVE',
    created_by: actorUserId || '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  db.groups.push(row);
  return row;
}

/**
 * Eksekutor API Lokal (Menangani 40 Aksi Selaras dengan Google Apps Script)
 */
function handleLocalApi(action, payload, token) {
  if (!payload) payload = {};

  // 1. Aksi Publik (tanpa token sesi)
  if (action === 'setupDatabase') {
    return { spreadsheetUrl: '#local-database-file', createdTabs: [] };
  }

  if (action === 'getPublicGroups') {
    const map = {};
    if (!db.groups) db.groups = [];
    db.groups.forEach(g => {
      if (String(g.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') return;
      const name = String(g.name || '').trim();
      if (name) {
        const key = name.toLowerCase();
        if (!map[key]) map[key] = name;
      }
    });
    (db.users || []).forEach(u => {
      if (u.status === 'SUSPENDED') return;
      const g = String(u.group_name || '').trim();
      if (g) {
        const key = g.toLowerCase();
        if (!map[key]) {
          map[key] = g;
          ensureLocalGroupExists(g, u.user_id);
        }
      }
    });
    return Object.keys(map).map(k => map[k]).sort((a, b) => a.localeCompare(b, 'id'));
  }

  if (action === 'checkUsernameAvailability') {
    const existingSet = {};
    (db.users || []).forEach(u => {
      const un = String(u.username || '').trim().toLowerCase();
      if (un) existingSet[un] = true;
    });
    const raw = String(payload.username || '').trim().replace(/^@+/, '');
    const lower = raw.toLowerCase();
    const displayName = String(payload.displayName || '').trim();

    const makeSuggestions = (baseRaw) => {
      const clean = String(baseRaw || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
      const nameParts = displayName.toLowerCase().split(/\s+/).map(p => p.replace(/[^a-z0-9]/g, '')).filter(Boolean);
      let base = clean.length >= 3 ? clean.slice(0, 20) : (nameParts.join('').length >= 3 ? nameParts.join('').slice(0, 20) : 'user');
      if (base.length < 3) base = (base + 'bon').slice(0, 12);
      const pool = [];
      if (clean.length >= 3 && !existingSet[clean]) pool.push(clean);
      if (nameParts.length >= 2) {
        pool.push((nameParts[0] + nameParts[1]).slice(0, 24));
        pool.push((nameParts[0] + '.' + nameParts[1]).slice(0, 24));
      }
      pool.push(base + 'id', base + '_bon', base + '26', base + '99', base + '_01', base + '1', base + '2', base + '3');
      const out = [];
      for (const c of pool) {
        if (out.length >= 3) break;
        if (c.length >= 3 && /^[a-z0-9._-]+$/.test(c) && !existingSet[c] && !out.includes(c)) out.push(c);
      }
      return out;
    };

    if (!lower || /\s/.test(lower) || !/^[a-z0-9._-]+$/.test(lower) || lower.length < 3 || lower.length > 32) {
      return { valid: false, available: false, normalized: '', reason: 'Username minimal 3 karakter (boleh huruf saja, tanpa spasi/simbol ilegal).', suggestions: makeSuggestions(lower) };
    }
    if (existingSet[lower]) {
      return { valid: true, available: false, normalized: lower, reason: `Username "${lower}" sudah digunakan.`, suggestions: makeSuggestions(lower) };
    }
    return { valid: true, available: true, normalized: lower, reason: '', suggestions: [] };
  }

  if (action === 'loginWithQuickPin') {
    const cleanDev = String(payload.deviceId || '').trim();
    const cleanPin = String(payload.pin || '').trim();
    const cleanTok = String(payload.pinToken || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) throw new Error('PIN harus tepat 6 digit angka.');
    if (!db.quickPinDevices) db.quickPinDevices = {};
    const rec = db.quickPinDevices[cleanDev];
    if (!rec || rec.tokenHash !== hashPassword(cleanDev + ':' + cleanTok)) {
      throw new Error('PIN di perangkat ini belum terdaftar atau sudah dicabut.');
    }
    if (rec.pinHash !== hashPassword(cleanDev + ':' + cleanPin + ':' + cleanTok)) {
      rec.failedAttempts = (Number(rec.failedAttempts) || 0) + 1;
      if (rec.failedAttempts >= 5) {
        delete db.quickPinDevices[cleanDev];
        saveDb();
        throw new Error('PIN salah 5 kali. PIN di perangkat ini otomatis dinonaktifkan.');
      }
      saveDb();
      throw new Error(`PIN salah. Sisa percobaan: ${5 - rec.failedAttempts} kali.`);
    }
    rec.failedAttempts = 0;
    const user = db.users.find(u => u.user_id === rec.userId);
    if (!user || user.status !== 'ACTIVE') throw new Error('Akun pengguna tidak ditemukan atau nonaktif.');
    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = user.user_id;
    saveDb();
    return { user: sanitizeUser(user), sessionToken };
  }

  if (action === 'loginWithBiometric') {
    const cleanCred = String(payload.credentialId || '').trim();
    const cleanTok = String(payload.biometricToken || '').trim();
    if (!db.biometricDevices) db.biometricDevices = {};
    const rec = db.biometricDevices[cleanCred];
    if (!rec || rec.tokenHash !== hashPassword(cleanCred + ':' + cleanTok)) {
      throw new Error('Perangkat biometrik belum terdaftar atau token tidak valid.');
    }
    const user = db.users.find(u => u.user_id === rec.userId);
    if (!user || user.status === 'SUSPENDED') {
      throw new Error('Akun pengguna tidak aktif.');
    }
    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = user.user_id;
    saveDb();
    return { user: sanitizeUser(user), sessionToken };
  }

  if (action === 'login') {
    const cleanId = String(payload.identifier || payload.email || '').trim().toLowerCase().replace(/^@+/, '');
    let user = db.users.find(u =>
      String(u.email || '').toLowerCase() === cleanId ||
      (u.username && String(u.username).toLowerCase() === cleanId)
    );
    if (!user && !cleanId.includes('@')) {
      const prefixMatches = db.users.filter(u => !u.username && String(u.email || '').toLowerCase().split('@')[0] === cleanId);
      if (prefixMatches.length === 1) user = prefixMatches[0];
    }
    if (!user) throw new Error('Email atau password salah');
    
    const inputHash = hashPassword(payload.password);
    const passwordMatch = user.password_hash ? (user.password_hash === inputHash) : (user.password === payload.password);
    if (!passwordMatch) throw new Error('Email atau password salah');
    
    if (user.status === 'SUSPENDED' || user.status === 'DELETED') {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan (SUSPENDED). Silakan hubungi Super Admin.');
    }
    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = user.user_id;
    saveDb();
    return { user: sanitizeUser(user), sessionToken };
  }

  if (action === 'beginRegistration') {
    const email = String(payload.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Alamat email tidak valid');
    }
    if (String(process.env.SATU_BON_RESTRICT_GMAIL_ONLY || '').toLowerCase() === 'true' && !email.endsWith('@gmail.com')) {
      throw new Error('Pendaftaran akun Satu Bon wajib menggunakan alamat email @gmail.com');
    }
    if (String(payload.password || '').length < 6) {
      throw new Error('Password minimal 6 karakter');
    }
    if (db.users.some(u => u.email.toLowerCase() === email)) {
      throw new Error('Email sudah terdaftar. Silakan login.');
    }

    // Generate kode OTP 6 digit dinamis acak
    const code = String(crypto.randomInt(100000, 1000000));
    const now = Date.now();

    const cleanUsername = String(payload.username || email.split('@')[0]).trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._-]/g, '').slice(0, 32);
    if (cleanUsername && db.users.some(u => String(u.username || '').toLowerCase() === cleanUsername)) {
      throw new Error('Username sudah digunakan. Silakan pilih username lain.');
    }
    const cleanGroup = String(payload.groupName || '').trim().replace(/\s+/g, ' ').slice(0, 80);

    if (!db.pendingSignups) db.pendingSignups = {};
    db.pendingSignups[email] = {
      email,
      username: cleanUsername,
      group_name: cleanGroup,
      display_name: payload.displayName || email.split('@')[0],
      password_hash: hashPassword(payload.password),
      code_hash: hashPassword(email + ':' + code),
      expires_at: now + (10 * 60 * 1000),
      attempts: 0
    };
    saveDb();

    console.log(`\n======================================================`);
    console.log(`✉️  [SIMULATOR EMAIL SATU BON - KODE OTP REGISTRASI]`);
    console.log(`Penerima : ${email}`);
    console.log(`Subjek   : Kode verifikasi akun Satu Bon`);
    console.log(`Kode OTP : ${code} (Berlaku 10 menit)`);
    console.log(`======================================================\n`);

    return { email, expiresInSeconds: 600, verificationCode: code, testCode: code };
  }

  if (action === 'verifyRegistration') {
    const email = String(payload.email || '').trim().toLowerCase();
    const pending = db.pendingSignups ? db.pendingSignups[email] : null;
    if (!pending) {
      throw new Error('Kode verifikasi tidak ditemukan atau sudah kedaluwarsa. Minta kode baru.');
    }
    if (Date.now() > pending.expires_at) {
      delete db.pendingSignups[email];
      saveDb();
      throw new Error('Kode verifikasi sudah kedaluwarsa. Minta kode baru.');
    }
    if (pending.attempts >= 5) {
      delete db.pendingSignups[email];
      saveDb();
      throw new Error('Batas percobaan tercapai. Minta kode verifikasi baru.');
    }

    const inputHash = hashPassword(email + ':' + String(payload.code || '').trim());
    if (inputHash !== pending.code_hash) {
      pending.attempts += 1;
      saveDb();
      throw new Error('Kode verifikasi salah.');
    }

    const newUser = {
      user_id: 'usr_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
      email: pending.email,
      username: pending.username || pending.email.split('@')[0],
      group_name: pending.group_name || '',
      password_hash: pending.password_hash,
      display_name: pending.display_name,
      role: 'USER',
      status: 'ACTIVE',
      auth_provider: 'local',
      auth_subject: pending.email,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.users.push(newUser);
    if (newUser.group_name) ensureLocalGroupExists(newUser.group_name, newUser.user_id);
    delete db.pendingSignups[email];
    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = newUser.user_id;
    saveDb();
    return { user: sanitizeUser(newUser), sessionToken };
  }

  if (action === 'beginPasswordReset') {
    const email = String(payload.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Alamat email tidak valid');
    }
    const user = db.users.find(u => u.email.toLowerCase() === email);
    if (!user) {
      throw new Error('Alamat email belum terdaftar di Satu Bon.');
    }
    if (user.auth_provider === 'google') {
      throw new Error('Akun ini terdaftar menggunakan Google Sign-In. Silakan masuk menggunakan tombol Google.');
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const now = Date.now();
    if (!db.pendingResets) db.pendingResets = {};
    db.pendingResets[email] = {
      email,
      code_hash: hashPassword(email + ':' + code),
      expires_at: now + (10 * 60 * 1000),
      attempts: 0
    };
    saveDb();

    console.log(`\n======================================================`);
    console.log(`✉️  [SIMULATOR EMAIL SATU BON - KODE RESET PASSWORD]`);
    console.log(`Penerima : ${email}`);
    console.log(`Subjek   : Kode Reset Kata Sandi Satu Bon`);
    console.log(`Kode OTP : ${code} (Berlaku 10 menit)`);
    console.log(`======================================================\n`);

    return { email, expiresInSeconds: 600, verificationCode: code, testCode: code };
  }

  if (action === 'verifyAndResetPassword') {
    const email = String(payload.email || '').trim().toLowerCase();
    const newPassword = String(payload.newPassword || '');
    if (newPassword.length < 6) {
      throw new Error('Kata sandi baru minimal 6 karakter.');
    }
    const pending = db.pendingResets ? db.pendingResets[email] : null;
    if (!pending) {
      throw new Error('Kode reset tidak ditemukan atau sudah kedaluwarsa. Silakan minta kode baru.');
    }
    if (Date.now() > pending.expires_at) {
      delete db.pendingResets[email];
      saveDb();
      throw new Error('Kode reset sudah kedaluwarsa. Silakan minta kode baru.');
    }
    if (pending.attempts >= 5) {
      delete db.pendingResets[email];
      saveDb();
      throw new Error('Batas percobaan tercapai. Silakan minta kode reset baru.');
    }

    const inputHash = hashPassword(email + ':' + String(payload.code || '').trim());
    if (inputHash !== pending.code_hash) {
      pending.attempts += 1;
      saveDb();
      throw new Error('Kode reset salah.');
    }

    const user = db.users.find(u => u.email.toLowerCase() === email);
    if (!user) {
      delete db.pendingResets[email];
      saveDb();
      throw new Error('Pengguna tidak ditemukan.');
    }

    user.password_hash = hashPassword(newPassword);
    user.updated_at = new Date().toISOString();
    delete db.pendingResets[email];

    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = user.user_id;
    saveDb();

    return { user: sanitizeUser(user), sessionToken };
  }

  if (action === 'getGoogleClientId') {
    return db.googleClientId || '';
  }

  if (action === 'getGoogleAuthStatus') {
    return {
      hasClientId: Boolean(db.googleClientId),
      clientId: db.googleClientId || '',
      activeGoogleEmail: ''
    };
  }

  if (action === 'saveGoogleClientId') {
    db.googleClientId = String(payload.clientId || '').trim();
    saveDb();
    return { success: true, clientId: db.googleClientId };
  }

  if (action === 'loginWithActiveGoogleUser') {
    throw new Error('Sesi Google akun aktif hanya tersedia pada Google Apps Script. Silakan gunakan Google Sign-In.');
  }

  if (action === 'signupWithGoogle') {
    const claims = parseGoogleJwtPayload(payload.credential);
    if (!claims || !claims.email || !claims.sub) {
      throw new Error('Token Google tidak valid atau verifikasi gagal');
    }
    const cleanEmail = claims.email.toLowerCase();
    if (db.users.some(user => user.email.toLowerCase() === cleanEmail)) {
      throw new Error('Email sudah terdaftar dengan metode lain. Silakan login menggunakan metode tersebut.');
    }
    const newUser = {
      user_id: 'usr_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
      email: cleanEmail,
      display_name: claims.name || cleanEmail.split('@')[0],
      role: 'USER',
      status: 'ACTIVE',
      auth_provider: 'google',
      auth_subject: String(claims.sub),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.users.push(newUser);
    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = newUser.user_id;
    saveDb();
    return { user: sanitizeUser(newUser), sessionToken };
  }

  if (action === 'beginPasswordReset') {
    const email = String(payload.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Alamat email tidak valid');
    }
    const user = db.users.find(u => u.email.toLowerCase() === email);
    if (!user) {
      throw new Error('Alamat email belum terdaftar di Satu Bon.');
    }
    if (user.auth_provider === 'google') {
      throw new Error('Akun ini terdaftar menggunakan Google Sign-In. Silakan masuk menggunakan tombol Google.');
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const now = Date.now();
    if (!db.pendingResets) db.pendingResets = {};
    db.pendingResets[email] = {
      email,
      code_hash: hashPassword(email + ':' + code),
      expires_at: now + (10 * 60 * 1000),
      attempts: 0
    };
    saveDb();

    console.log(`\n======================================================`);
    console.log(`✉️  [SIMULATOR EMAIL SATU BON - KODE RESET PASSWORD]`);
    console.log(`Penerima : ${email}`);
    console.log(`Subjek   : Kode Reset Kata Sandi Satu Bon`);
    console.log(`Kode OTP : ${code} (Berlaku 10 menit)`);
    console.log(`======================================================\n`);

    return { email, expiresInSeconds: 600, verificationCode: code, testCode: code };
  }

  if (action === 'verifyAndResetPassword') {
    const email = String(payload.email || '').trim().toLowerCase();
    const newPassword = String(payload.newPassword || '');
    if (newPassword.length < 6) {
      throw new Error('Kata sandi baru minimal 6 karakter.');
    }
    const pending = db.pendingResets ? db.pendingResets[email] : null;
    if (!pending) {
      throw new Error('Kode reset tidak ditemukan atau sudah kedaluwarsa. Silakan minta kode baru.');
    }
    if (Date.now() > pending.expires_at) {
      delete db.pendingResets[email];
      saveDb();
      throw new Error('Kode reset sudah kedaluwarsa. Silakan minta kode baru.');
    }
    if (pending.attempts >= 5) {
      delete db.pendingResets[email];
      saveDb();
      throw new Error('Batas percobaan tercapai. Silakan minta kode reset baru.');
    }

    const inputHash = hashPassword(email + ':' + String(payload.code || '').trim());
    if (inputHash !== pending.code_hash) {
      pending.attempts += 1;
      saveDb();
      throw new Error('Kode reset salah.');
    }

    const user = db.users.find(u => u.email.toLowerCase() === email);
    if (!user) {
      delete db.pendingResets[email];
      saveDb();
      throw new Error('Pengguna tidak ditemukan.');
    }

    user.password_hash = hashPassword(newPassword);
    user.updated_at = new Date().toISOString();
    delete db.pendingResets[email];

    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = user.user_id;
    saveDb();

    return { user: sanitizeUser(user), sessionToken };
  }

  if (action === 'loginWithGoogle') {
    const claims = parseGoogleJwtPayload(payload.credential);
    if (!claims || !claims.email || !claims.sub) {
      throw new Error('Token Google tidak valid atau verifikasi gagal');
    }
    const cleanEmail = claims.email.toLowerCase();
    const sub = String(claims.sub);
    const user = db.users.find(u => u.auth_provider === 'google' && (String(u.auth_subject) === sub || u.email.toLowerCase() === cleanEmail));
    if (!user) {
      throw new Error('Akun Google belum terdaftar. Silakan pilih tab Daftar Akun Baru dan gunakan Daftar dengan Google.');
    }
    if (user.status === 'SUSPENDED' || user.status === 'DELETED') {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan (SUSPENDED). Silakan hubungi Super Admin.');
    }
    const sessionToken = 'sb_sess_' + crypto.randomUUID().replace(/-/g, '');
    if (!db.sessions) db.sessions = {};
    db.sessions[sessionToken] = user.user_id;
    saveDb();
    return { user: sanitizeUser(user), sessionToken };
  }

  if (action === 'cleanDatabaseKeepSuperAdmin') {
    const adminUser = {
      user_id: 'usr_admin01',
      email: 'admin@gmail.com',
      password_hash: hashPassword('admin340'),
      auth_provider: 'local',
      auth_subject: 'admin@gmail.com',
      display_name: 'Super Admin',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.users = [adminUser];
    db.bank_accounts = [];
    db.banks = [];
    db.expenses = [];
    db.expense_shares = [];
    db.reimbursements = [];
    db.sessions = {
      'sb_sess_admin01': 'usr_admin01',
      'mock_token_usr_admin01': 'usr_admin01'
    };
    db.audit_logs = [
      {
        audit_id: 'aud_' + Date.now(),
        actor_user_id: 'usr_admin01',
        action: 'CLEAN_DATABASE',
        entity_type: 'SYSTEM',
        entity_id: 'satubon_core',
        before_json: '',
        after_json: '{"super_admin":"admin@gmail.com"}',
        created_at: new Date().toISOString()
      }
    ];
    saveDb();
    return {
      success: true,
      message: 'Database lokal berhasil dibersihkan. Hanya Super Admin (admin@gmail.com) yang dipertahankan.',
      cleanedTabs: ['USERS', 'BANK_ACCOUNTS', 'EXPENSES', 'EXPENSE_SHARES', 'REIMBURSEMENTS', 'AUDIT_LOGS']
    };
  }

  if (action === 'logout') {
    if (token && db.sessions && db.sessions[token]) {
      delete db.sessions[token];
      saveDb();
    }
    return { success: true };
  }

  // 2. Aksi Terproteksi (wajib verifikasi session token)
  if (!token) {
    throw new Error('Sesi belum login atau token hilang');
  }

  const sessionUserId = db.sessions ? db.sessions[token] : null;
  const myUser = db.users.find(u => u.user_id === sessionUserId);
  if (!myUser) {
    throw new Error('Sesi telah berakhir atau tidak valid. Silakan login kembali.');
  }
  if (myUser.status === 'SUSPENDED' || myUser.status === 'DELETED') {
    throw new Error('Akun Anda sedang ditangguhkan (SUSPENDED).');
  }
  const myId = myUser.user_id;

  if (action === 'verifySession') {
    return sanitizeUser(myUser);
  }

  if (action === 'registerQuickPin') {
    const cleanPin = String(payload.pin || '').trim();
    const cleanDev = String(payload.deviceId || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) throw new Error('PIN harus tepat 6 digit angka.');
    if (!cleanDev || cleanDev.length < 8) throw new Error('ID perangkat tidak valid.');
    if (!db.quickPinDevices) db.quickPinDevices = {};
    Object.keys(db.quickPinDevices).forEach(k => {
      if (db.quickPinDevices[k] && db.quickPinDevices[k].userId === myId) delete db.quickPinDevices[k];
    });
    const pinToken = 'pin_' + crypto.randomUUID().replace(/-/g, '');
    db.quickPinDevices[cleanDev] = {
      userId: myId,
      pinHash: hashPassword(cleanDev + ':' + cleanPin + ':' + pinToken),
      tokenHash: hashPassword(cleanDev + ':' + pinToken),
      failedAttempts: 0,
      createdAt: new Date().toISOString()
    };
    saveDb();
    return { pinToken };
  }

  if (action === 'checkQuickPinDevice') {
    const cleanDev = String(payload.deviceId || '').trim();
    const cleanTok = String(payload.pinToken || '').trim();
    if (!cleanDev || !cleanTok || !db.quickPinDevices) return { active: false };
    const rec = db.quickPinDevices[cleanDev];
    return { active: Boolean(rec && rec.userId === myId && rec.tokenHash === hashPassword(cleanDev + ':' + cleanTok)) };
  }

  if (action === 'revokeQuickPinDevice') {
    const cleanDev = String(payload.deviceId || '').trim();
    if (db.quickPinDevices && db.quickPinDevices[cleanDev] && db.quickPinDevices[cleanDev].userId === myId) {
      delete db.quickPinDevices[cleanDev];
      saveDb();
    }
    return { success: true };
  }

  if (action === 'adminResetTable') {
    if (myUser.role !== 'SUPER_ADMIN') throw new Error('Akses ditolak: Operasi ini memerlukan hak akses Super Admin');
    const targetTable = String(payload.tableName || '').trim().toUpperCase();
    const validTables = Object.keys(tableCols);
    if (!validTables.includes(targetTable)) throw new Error(`Tabel '${targetTable}' tidak terdaftar.`);
    const ref = getTableRef(targetTable);
    const beforeCount = ref.length;
    let kept = [];
    if (targetTable === 'USERS') {
      kept = ref.filter(u => u.role === 'SUPER_ADMIN' || u.user_id === myId);
    }
    ref.length = 0;
    kept.forEach(r => ref.push(r));
    saveDb();
    return { success: true, tableName: targetTable, deletedCount: Math.max(0, beforeCount - kept.length), keptCount: kept.length };
  }

  if (action === 'registerBiometricDevice') {
    const cleanCred = String(payload.credentialId || '').trim();
    if (!cleanCred || cleanCred.length < 8) throw new Error('Credential biometrik tidak valid.');
    if (!db.biometricDevices) db.biometricDevices = {};
    // Kebijakan 1 perangkat aktif per akun: cabut perangkat lama milik user ini
    Object.keys(db.biometricDevices).forEach(k => {
      if (db.biometricDevices[k] && db.biometricDevices[k].userId === myId) {
        delete db.biometricDevices[k];
      }
    });
    const biometricToken = 'bio_' + crypto.randomUUID().replace(/-/g, '');
    db.biometricDevices[cleanCred] = {
      userId: myId,
      tokenHash: hashPassword(cleanCred + ':' + biometricToken),
      createdAt: new Date().toISOString()
    };
    saveDb();
    return { biometricToken };
  }

  if (action === 'checkBiometricDevice') {
    const cleanCred = String(payload.credentialId || '').trim();
    const cleanTok = String(payload.biometricToken || '').trim();
    if (!cleanCred || !cleanTok || !db.biometricDevices) return { active: false };
    const rec = db.biometricDevices[cleanCred];
    const active = Boolean(rec && rec.userId === myId && rec.tokenHash === hashPassword(cleanCred + ':' + cleanTok));
    return { active };
  }

  if (action === 'revokeBiometricDevice') {
    const cleanCred = String(payload.credentialId || '').trim();
    if (db.biometricDevices && db.biometricDevices[cleanCred] && db.biometricDevices[cleanCred].userId === myId) {
      delete db.biometricDevices[cleanCred];
      saveDb();
    }
    return { success: true };
  }

  if (action === 'updateProfile') {
    if (payload.displayName !== undefined) myUser.display_name = String(payload.displayName || '').trim() || myUser.display_name;
    if (payload.username !== undefined) {
      const cleanUn = String(payload.username || '').trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._-]/g, '').slice(0, 32);
      if (cleanUn && db.users.some(u => u.user_id !== myId && String(u.username || '').toLowerCase() === cleanUn)) {
        throw new Error('Username sudah digunakan akun lain.');
      }
      myUser.username = cleanUn;
    }
    if (payload.groupName !== undefined) {
      myUser.group_name = String(payload.groupName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      if (myUser.group_name) ensureLocalGroupExists(myUser.group_name, myId);
    }
    myUser.updated_at = new Date().toISOString();
    saveDb();
    return sanitizeUser(myUser);
  }

  if (action === 'getAllUsersForPicker') {
    const myGroup = String(myUser.group_name || '').trim().toLowerCase();
    return db.users
      .filter(u => {
        if (u.status === 'SUSPENDED') return false;
        if (u.user_id === myId) return true;
        if (u.role === 'SUPER_ADMIN' || u.email === 'admin@gmail.com' || u.email === 'admin@satubon.local') return false;
        if (!myGroup) return false;
        return String(u.group_name || '').trim().toLowerCase() === myGroup;
      })
      .map(u => ({ user_id: u.user_id, display_name: u.display_name, username: u.username || '', group_name: u.group_name || '' }));
  }

  if (action === 'getHomeDashboardData') {
    let totalRec = 0;
    let totalPay = 0;
    db.reimbursements.filter(r => r.status === 'RECORDED').forEach(r => {
      if (r.to_user_id === myId) totalRec += r.amount;
      if (r.from_user_id === myId) totalPay += r.amount;
    });
    const balances = {
      totalReceivable: totalRec,
      totalPayable: totalPay,
      netBalance: totalRec - totalPay,
      formattedReceivable: 'Rp' + totalRec.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
      formattedPayable: 'Rp' + totalPay.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
      formattedNet: (totalRec >= totalPay ? '+' : '-') + 'Rp' + Math.abs(totalRec - totalPay).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    };

    const unpaidRecommendations = db.reimbursements.filter(r => r.from_user_id === myId && r.status === 'RECORDED').map(r => {
      const toUser = db.users.find(u => u.user_id === r.to_user_id);
      const receiverBanks = db.banks.filter(b => b.user_id === r.to_user_id && b.visibility === 'PUBLIC');
      const exp = db.expenses.find(e => r.note && (r.note.includes(e.expense_id) || r.note.includes(e.title)));
      const createdAt = r.created_at || new Date().toISOString();
      let cleanTitle = exp ? exp.title : '';
      if (!cleanTitle && r.note) {
        cleanTitle = String(r.note)
          .replace(/^\[[^\]]+\]\s*/, '')
          .replace(/^Bagian bon:\s*/i, '')
          .replace(/\b(sb_[a-f0-9]+|exp_[a-f0-9]+|reimb_[a-f0-9]+|usr_[a-f0-9]+)\b/gi, '')
          .trim();
      }
      if (!cleanTitle) cleanTitle = 'Patungan Bon';

      return {
        reimbursement_id: r.reimbursement_id,
        to_user_id: r.to_user_id,
        to_name: toUser ? toUser.display_name : 'Teman',
        amount: r.amount,
        formatted_amount: 'Rp' + r.amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
        title: cleanTitle,
        note: cleanTitle,
        created_at: createdAt,
        expense_date: exp ? exp.expense_date : createdAt.split('T')[0],
        receiver_banks: receiverBanks
      };
    });

    const isSuperAdmin = myUser.role === 'SUPER_ADMIN';
    const expenses = db.expenses.filter(e => e.status === 'ACTIVE').map(e => {
      const payer = db.users.find(u => u.user_id === e.payer_user_id);
      const myShare = e.shares ? e.shares.find(s => s.user_id === myId) : null;
      let myStatus = 'NONE';
      if (e.payer_user_id === myId) {
        myStatus = 'PAYER';
      } else if (myShare) {
        const reimb = db.reimbursements.find(r => r.from_user_id === myId && r.to_user_id === e.payer_user_id);
        myStatus = (reimb && reimb.status === 'PAID') ? 'PAID' : 'PENDING';
      } else if (isSuperAdmin) {
        const nonPayerShares = (e.shares || []).filter(s => s.user_id !== e.payer_user_id);
        const expReimbs = db.reimbursements.filter(r => r.note && (r.note.includes(e.expense_id) || r.note.includes(e.title)));
        const allSettled = (nonPayerShares.length > 0) && nonPayerShares.every(s => {
          if (String(s.user_id).startsWith('guest_')) return true;
          return expReimbs.some(r => r.from_user_id === s.user_id && r.status === 'PAID');
        });
        myStatus = allSettled ? 'SETTLED' : 'PARTIAL';
      }
      return {
        ...e,
        payer_name: payer ? payer.display_name : 'Pembayar',
        my_status: myStatus,
        my_share_amount: myShare ? myShare.share_amount : (e.payer_user_id === myId ? e.total_amount : 0)
      };
    });

    return {
      balances,
      unpaidRecommendations,
      expenses
    };
  }

  if (action === 'getUserOverallBalances') {
    let totalRec = 0;
    let totalPay = 0;

    db.reimbursements.filter(r => r.status === 'RECORDED').forEach(r => {
      if (r.to_user_id === myId) totalRec += r.amount;
      if (r.from_user_id === myId) totalPay += r.amount;
    });

    return {
      totalReceivable: totalRec,
      totalPayable: totalPay,
      netBalance: totalRec - totalPay,
      formattedReceivable: 'Rp' + totalRec.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
      formattedPayable: 'Rp' + totalPay.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
      formattedNet: (totalRec >= totalPay ? '+' : '-') + 'Rp' + Math.abs(totalRec - totalPay).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    };
  }

  if (action === 'getUnpaidRecommendations') {
    return db.reimbursements.filter(r => r.from_user_id === myId && r.status === 'RECORDED').map(r => {
      const toUser = db.users.find(u => u.user_id === r.to_user_id);
      const receiverBanks = db.banks.filter(b => b.user_id === r.to_user_id && b.visibility === 'PUBLIC');
      const exp = db.expenses.find(e => r.note && (r.note.includes(e.expense_id) || r.note.includes(e.title)));
      const createdAt = r.created_at || new Date().toISOString();
      let cleanTitle = exp ? exp.title : '';
      if (!cleanTitle && r.note) {
        cleanTitle = String(r.note)
          .replace(/^\[[^\]]+\]\s*/, '')
          .replace(/^Bagian bon:\s*/i, '')
          .replace(/\b(sb_[a-f0-9]+|exp_[a-f0-9]+|reimb_[a-f0-9]+|usr_[a-f0-9]+)\b/gi, '')
          .trim();
      }
      if (!cleanTitle) cleanTitle = 'Patungan Bon';

      return {
        reimbursement_id: r.reimbursement_id,
        to_user_id: r.to_user_id,
        to_name: toUser ? toUser.display_name : 'Teman',
        amount: r.amount,
        formatted_amount: 'Rp' + r.amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
        title: cleanTitle,
        note: cleanTitle,
        created_at: createdAt,
        expense_date: exp ? exp.expense_date : createdAt.split('T')[0],
        receiver_banks: receiverBanks
      };
    });
  }

  if (action === 'getUserExpenses') {
    const isSuperAdmin = myUser.role === 'SUPER_ADMIN';

    return db.expenses.filter(e => e.status === 'ACTIVE').map(e => {
      let guestNames = {};
      if (e.formula_inputs_json) {
        try {
          const parsed = JSON.parse(e.formula_inputs_json);
          const list = parsed.participants || (Array.isArray(parsed) ? parsed : []);
          list.forEach(p => { if (p.user_id && p.display_name) guestNames[p.user_id] = p.display_name; });
        } catch (err) {}
      }
      const payer = db.users.find(u => u.user_id === e.payer_user_id);
      const payerName = payer ? payer.display_name : (guestNames[e.payer_user_id] || (String(e.payer_user_id).startsWith('guest_') ? 'Tamu' : 'User'));
      const shares = (e.shares || []).map(s => {
        const u = db.users.find(x => x.user_id === s.user_id);
        return {
          ...s,
          display_name: u ? u.display_name : (guestNames[s.user_id] || s.display_name || (String(s.user_id).startsWith('guest_') ? 'Tamu' : 'User'))
        };
      });

      const myShare = shares ? shares.find(s => s.user_id === myId) : null;
      let myStatus = 'NONE';
      if (e.payer_user_id === myId) {
        myStatus = 'PAYER';
      } else if (myShare) {
        const reimb = db.reimbursements.find(r => r.from_user_id === myId && r.to_user_id === e.payer_user_id);
        myStatus = (reimb && reimb.status === 'PAID') ? 'PAID' : 'PENDING';
      } else if (isSuperAdmin) {
        const nonPayerShares = (shares || []).filter(s => s.user_id !== e.payer_user_id);
        const expReimbs = db.reimbursements.filter(r => r.note && (r.note.includes(e.expense_id) || r.note.includes(e.title)));
        const allSettled = (nonPayerShares.length > 0) && nonPayerShares.every(s => {
          if (String(s.user_id).startsWith('guest_')) return true;
          const r = expReimbs.find(x => x.from_user_id === s.user_id);
          return r && r.status === 'PAID';
        });
        myStatus = allSettled ? 'PAID' : 'PENDING';
      }

      return {
        ...e,
        payer_name: payerName,
        shares: shares,
        my_payment_status: myStatus,
        my_share_amount: myShare ? myShare.share_amount : 0
      };
    });
  }

  if (action === 'getExpenseDetail') {
    const exp = db.expenses.find(e => e.expense_id === payload.expenseId) || db.expenses[0];
    if (!exp) throw new Error('Bon tidak ditemukan');

    let guestNames = {};
    if (exp.formula_inputs_json) {
      try {
        const parsed = JSON.parse(exp.formula_inputs_json);
        const list = parsed.participants || (Array.isArray(parsed) ? parsed : []);
        list.forEach(p => { if (p.user_id && p.display_name) guestNames[p.user_id] = p.display_name; });
      } catch (err) {}
    }

    const payer = db.users.find(u => u.user_id === exp.payer_user_id);
    const payerName = payer ? payer.display_name : (guestNames[exp.payer_user_id] || (String(exp.payer_user_id).startsWith('guest_') ? 'Tamu' : 'User'));
    const payerBanks = db.banks.filter(b => b.user_id === exp.payer_user_id && b.visibility === 'PUBLIC');
    
    const detailedShares = (exp.shares || []).map(s => {
      const u = db.users.find(x => x.user_id === s.user_id);
      const displayName = u ? u.display_name : (guestNames[s.user_id] || s.display_name || (String(s.user_id).startsWith('guest_') ? 'Tamu' : 'User'));
      const isPayer = (s.user_id === exp.payer_user_id);
      const isGuest = String(s.user_id).startsWith('guest_');
      const reimb = db.reimbursements.find(r => 
        r.from_user_id === s.user_id && 
        r.to_user_id === exp.payer_user_id &&
        (r.note && (r.note.includes(exp.expense_id) || r.note.includes(exp.title)))
      );

      let paymentStatus = 'RECORDED';
      let reimbursementId = null;
      let paidAt = '';
      let proofAttachment = null;

      if (isPayer) {
        paymentStatus = 'PAYER';
      } else if (reimb) {
        paymentStatus = reimb.status;
        reimbursementId = reimb.reimbursement_id;
        paidAt = reimb.paid_at || '';
        if (reimb.attachment) {
          proofAttachment = reimb.attachment;
        } else if (reimb.status === 'PAID') {
          proofAttachment = {
            attachment_id: reimb.reimbursement_id,
            file_name: 'bukti_transfer_' + displayName.toLowerCase().replace(/\s+/g, '_') + '.png',
            mime_type: 'image/png'
          };
        }
      } else if (isGuest) {
        paymentStatus = 'PAID';
      }

      return {
        ...s,
        display_name: displayName,
        payment_status: paymentStatus,
        reimbursement_id: reimbursementId,
        paid_at: paidAt,
        proof_attachment: proofAttachment
      };
    });

    return {
      expense: exp,
      payer_name: payerName,
      payer_banks: payerBanks,
      shares: detailedShares,
      attachments: []
    };
  }

  if (action === 'toggleParticipantPayment') {
    const exp = db.expenses.find(e => e.expense_id === payload.expenseId) || db.expenses[0];
    if (!exp) throw new Error('Bon tidak ditemukan');
    const pId = payload.participantUserId;
    const isPaid = Boolean(payload.isPaid);
    let r = db.reimbursements.find(x => 
      x.from_user_id === pId && 
      x.to_user_id === exp.payer_user_id && 
      (x.note && (x.note.includes(exp.expense_id) || x.note.includes(exp.title)))
    );

    if (r) {
      r.status = isPaid ? 'PAID' : 'RECORDED';
      r.paid_at = isPaid ? new Date().toISOString() : '';
    } else {
      const s = exp.shares ? exp.shares.find(sh => sh.user_id === pId) : null;
      r = {
        reimbursement_id: 'reimb_' + Date.now(),
        group_id: 'direct_p2p',
        from_user_id: pId,
        to_user_id: exp.payer_user_id,
        amount: s ? s.share_amount : 0,
        status: isPaid ? 'PAID' : 'RECORDED',
        paid_at: isPaid ? new Date().toISOString() : '',
        note: '[' + exp.expense_id + '] Bagian bon: ' + exp.title
      };
      db.reimbursements.push(r);
    }
    saveDb();
    return { success: true, isPaid: isPaid };
  }

  if (action === 'parseReceiptWithGemini') {
    return {
      merchant_name: 'Struk Belanja',
      transaction_date: new Date().toISOString().split('T')[0],
      items: [
        { name: 'Nasi Ayam Goreng', price: 28000, qty: 1 },
        { name: 'Es Teh Manis', price: 6000, qty: 2 }
      ],
      tax_amount: 4000,
      service_amount: 0,
      total_amount: 44000
    };
  }

  if (action === 'scanReceiptOCR') {
    if (!payload.base64Image) {
      throw new Error('Gambar struk tidak ditemukan.');
    }
    const items = [
      { name: 'Nasi Ayam Bakar', qty: 1, price: 32000 },
      { name: 'Es Kopi Susu', qty: 2, price: 18000 }
    ];
    const subtotal = 68000;
    const discount = 0;
    const taxRate = 10;
    const tax = 6800;
    const service = 0;
    return {
      title: 'Struk Simulasi Lokal',
      date: new Date().toISOString().split('T')[0],
      items: items,
      subtotal: subtotal,
      discount: discount,
      tax: tax,
      taxRate: taxRate,
      service: service,
      grandTotal: subtotal - discount + tax + service
    };
  }

  if (action === 'getGeminiConfigStatus') {
    return {
      configured: Boolean(db.geminiApiKey),
      model: String(db.geminiModel || '').trim() || 'gemini-3.5-flash-lite',
      maskedKey: db.geminiApiKey ? (String(db.geminiApiKey).slice(0, 6) + '***') : ''
    };
  }

  if (action === 'setGeminiApiKey') {
    if (myUser.role !== 'SUPER_ADMIN') {
      throw new Error('Hanya Super Admin yang dapat mengatur Gemini API Key.');
    }
    const rawKey = String(payload.apiKey || '').trim();
    const rawModel = String(payload.model || '').trim();
    if (!rawKey && !db.geminiApiKey) {
      throw new Error('Masukkan Gemini API Key yang valid terlebih dahulu.');
    }
    if (rawKey) db.geminiApiKey = rawKey;
    if (payload.model !== undefined) {
      db.geminiModel = rawModel;
    }
    saveDb();
    return {
      success: true,
      configured: Boolean(db.geminiApiKey),
      model: String(db.geminiModel || '').trim() || 'gemini-3.5-flash-lite'
    };
  }

  if (action === 'testGeminiApiKey') {
    if (myUser.role !== 'SUPER_ADMIN') {
      throw new Error('Hanya Super Admin yang dapat menguji koneksi Gemini AI.');
    }
    if (!db.geminiApiKey) {
      throw new Error('GEMINI_API_KEY belum dikonfigurasi.');
    }
    return {
      ok: true,
      modelUsed: String(db.geminiModel || '').trim() || 'gemini-3.5-flash-lite',
      latencyMs: 120
    };
  }

  if (action === 'createExpense') {
    if (!db.idempotencyMap) db.idempotencyMap = {};
    if (payload.idempotency_key && db.idempotencyMap[payload.idempotency_key]) {
      const existingExp = db.expenses.find(e => e.expense_id === db.idempotencyMap[payload.idempotency_key]);
      if (existingExp) {
        return { success: true, duplicate: true, expenseId: existingExp.expense_id, expense_id: existingExp.expense_id, expense: existingExp, shares: existingExp.shares || [] };
      }
    }

    const eid = payload.expense_id || ('exp_' + Date.now());
    const total = payload.total_amount;
    const participants = payload.participants || [];
    const payerId = payload.payer_user_id || myId;

    let shares = [];
    let formulaInputsJson = '';

    if (payload.split_type === 'ITEMIZED' || (payload.items && payload.items.length > 0)) {
      shares = participants.map(p => ({
        user_id: p.user_id,
        display_name: p.display_name,
        input_value: 1,
        share_amount: Number(p.share_amount) || 0,
        discount_share: Number(p.discount_share) || 0,
        tax_share: Number(p.tax_share) || 0,
        service_share: Number(p.service_share) || 0,
        items: p.items || []
      }));
      formulaInputsJson = JSON.stringify({
        split_type: 'ITEMIZED',
        items: payload.items || [],
        discount_amount: Number(payload.discount_amount) || 0,
        tax_rate: Number(payload.tax_rate) || 0,
        tax_amount: Number(payload.tax_amount) || 0,
        service_amount: Number(payload.service_amount) || 0,
        other_expenses: payload.other_expenses || [],
        custom_expenses: payload.custom_expenses || [],
        participant_custom_assignments: payload.participant_custom_assignments || {},
        active_categories: payload.active_categories || [],
        tax_service: (Number(payload.tax_amount) || 0) + (Number(payload.service_amount) || 0),
        participants: participants
      });
    } else if (participants.length > 0 &&
      participants.every(p => typeof p.share_amount === 'number' && p.share_amount > 0) &&
      participants.reduce((sum, p) => sum + p.share_amount, 0) === total) {
      shares = participants.map(p => ({
        user_id: p.user_id,
        display_name: p.display_name,
        input_value: p.weight || 1,
        share_amount: p.share_amount
      }));
      formulaInputsJson = JSON.stringify(participants);
    } else if (payload.split_method === 'EQUAL') {
      const base = Math.floor(total / participants.length);
      let rem = total - (base * participants.length);
      shares = participants.map(p => {
        let s = base;
        if (p.user_id === payerId && rem > 0) { s += rem; rem = 0; }
        return { user_id: p.user_id, display_name: p.display_name, input_value: 1, share_amount: s };
      });
    } else {
      const totalW = participants.reduce((s, p) => s + (Number(p.weight) || 1), 0);
      let allocSum = 0;
      shares = participants.map(p => {
        const s = Math.round(((Number(p.weight) || 1) / totalW) * total);
        allocSum += s;
        return { user_id: p.user_id, display_name: p.display_name, input_value: p.weight || 1, share_amount: s };
      });
      const diff = total - allocSum;
      if (diff !== 0) {
        const ps = shares.find(s => s.user_id === payerId) || shares[0];
        if (ps) ps.share_amount += diff;
      }
    }

    const newExp = {
      expense_id: eid,
      group_id: 'direct_p2p',
      title: payload.title,
      description: payload.description || '',
      category: payload.category || 'Makan & Minum',
      total_amount: total,
      currency: 'IDR',
      payer_user_id: payerId,
      created_by_user_id: myId,
      expense_date: payload.expense_date || new Date().toISOString().split('T')[0],
      split_method: payload.split_method || 'EQUAL',
      formula_id: '',
      formula_snapshot: '',
      formula_inputs_json: formulaInputsJson,
      status: 'ACTIVE',
      cancelled_at: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      shares: shares
    };

    db.expenses.unshift(newExp);

    // Otomatis buat baris tagihan reimbursements untuk peserta selain pembayar
    shares.filter(s => s.user_id !== payerId).forEach(s => {
      const isGuest = String(s.user_id).startsWith('guest_');
      db.reimbursements.unshift({
        reimbursement_id: 'reimb_' + Date.now() + Math.random().toString(36).substring(2, 5),
        group_id: 'direct_p2p',
        from_user_id: s.user_id,
        to_user_id: payerId,
        amount: s.share_amount,
        status: isGuest ? 'PAID' : 'RECORDED',
        paid_at: isGuest ? new Date().toISOString() : '',
        proof_drive_file_id: '',
        proof_file_name: '',
        note: '[' + eid + '] Bagian bon: ' + payload.title,
        created_at: new Date().toISOString()
      });
    });

    if (payload.idempotency_key) {
      db.idempotencyMap[payload.idempotency_key] = eid;
    }

    saveDb();
    return { success: true, expenseId: eid, expense_id: eid, expense: newExp, shares: shares };
  }

  if (action === 'updateExpense') {
    const targetId = payload.expenseId || payload.expense_id;
    const exp = db.expenses.find(e => e.expense_id === targetId);
    if (!exp) throw new Error('Bon tidak ditemukan');

    const payerId = payload.payer_user_id || exp.payer_user_id || myId;
    const participants = Array.isArray(payload.participants) ? payload.participants : [];

    exp.title = payload.title || exp.title;
    exp.description = payload.description !== undefined ? payload.description : exp.description;
    exp.category = payload.category || exp.category;
    exp.total_amount = payload.total_amount !== undefined ? Number(payload.total_amount) : exp.total_amount;
    exp.payer_user_id = payerId;
    exp.expense_date = payload.expense_date || exp.expense_date;
    exp.split_method = payload.split_method || exp.split_method;
    exp.updated_at = new Date().toISOString();

    if (participants.length > 0) {
      exp.shares = participants.map(p => ({
        user_id: p.user_id,
        display_name: p.display_name,
        input_value: p.weight || 1,
        share_amount: Number(p.share_amount) || 0,
        discount_share: Number(p.discount_share) || 0,
        tax_share: Number(p.tax_share) || 0,
        service_share: Number(p.service_share) || 0,
        items: p.items || []
      }));

      if (payload.split_type === 'ITEMIZED' || (payload.items && payload.items.length > 0)) {
        exp.formula_inputs_json = JSON.stringify({
          split_type: 'ITEMIZED',
          items: payload.items || [],
          discount_amount: Number(payload.discount_amount) || 0,
          tax_rate: Number(payload.tax_rate) || 0,
          tax_amount: Number(payload.tax_amount) || 0,
          service_amount: Number(payload.service_amount) || 0,
          other_expenses: payload.other_expenses || [],
          custom_expenses: payload.custom_expenses || [],
          participant_custom_assignments: payload.participant_custom_assignments || {},
          active_categories: payload.active_categories || [],
          tax_service: (Number(payload.tax_amount) || 0) + (Number(payload.service_amount) || 0),
          participants: participants
        });
      } else {
        exp.formula_inputs_json = JSON.stringify(participants);
      }

      // Sinkronkan tagihan reimbursement tanpa menduplikasi peserta yang sudah PAID
      const expReimbs = db.reimbursements.filter(r => r.note && r.note.includes('[' + targetId + ']'));
      const paidByFrom = {};
      expReimbs.forEach(r => {
        if (r.status === 'PAID' && r.to_user_id === payerId) {
          paidByFrom[r.from_user_id] = true;
        } else if (r.status === 'RECORDED') {
          r.status = 'CANCELLED';
        }
      });

      exp.shares.filter(s => s.user_id !== payerId && s.share_amount > 0).forEach(s => {
        if (paidByFrom[s.user_id]) return;
        const isGuest = String(s.user_id).startsWith('guest_');
        db.reimbursements.unshift({
          reimbursement_id: 'reimb_' + Date.now() + Math.random().toString(36).substring(2, 5),
          group_id: 'direct_p2p',
          from_user_id: s.user_id,
          to_user_id: payerId,
          amount: s.share_amount,
          status: isGuest ? 'PAID' : 'RECORDED',
          paid_at: isGuest ? new Date().toISOString() : '',
          proof_drive_file_id: '',
          proof_file_name: '',
          note: '[' + targetId + '] Bagian bon: ' + exp.title,
          created_at: new Date().toISOString()
        });
      });
    }

    saveDb();
    return { success: true, expenseId: exp.expense_id, expense_id: exp.expense_id };
  }

  if (action === 'cancelExpense') {
    const exp = db.expenses.find(e => e.expense_id === payload.expenseId);
    if (!exp) throw new Error('Bon tidak ditemukan');
    if (exp.status === 'CANCELLED') {
      return { success: true, already_cancelled: true };
    }
    exp.status = 'CANCELLED';
    exp.cancelled_at = new Date().toISOString();
    db.reimbursements.forEach(r => {
      if (r.note && (r.note.includes(exp.expense_id) || r.note.includes(exp.title))) {
        r.status = 'CANCELLED';
      }
    });
    saveDb();
    return { success: true };
  }

  if (action === 'confirmPayment') {
    let r = db.reimbursements.find(x => x.reimbursement_id === payload.reimbursementId);
    if (r && r.status === 'PAID') {
      return { success: true, reimbursement: r, already_paid: true };
    }
    if (!r) {
      r = {
        reimbursement_id: payload.reimbursementId || ('reimb_' + Date.now()),
        group_id: 'direct_p2p',
        from_user_id: myId,
        to_user_id: 'usr_admin01',
        amount: 50000,
        status: 'PAID',
        paid_at: new Date().toISOString(),
        note: 'Pembayaran manual'
      };
      db.reimbursements.push(r);
    } else {
      r.status = 'PAID';
      r.paid_at = new Date().toISOString();
    }
    if (payload.base64File) {
      r.attachment = {
        attachment_id: 'att_' + Date.now(),
        file_name: payload.fileName || 'bukti_transfer.png',
        mime_type: payload.mimeType || 'image/png'
      };
    }
    saveDb();
    return { success: true };
  }

  if (action === 'getPaymentProof') {
    return {
      success: true,
      file_name: 'bukti_transfer_sample.png',
      mime_type: 'image/png',
      file_data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    };
  }

  if (action === 'getBankAccounts') {
    const targetUserId = payload.targetUserId || myId;
    const activeBanks = db.banks.filter(b => b.user_id === targetUserId && b.status === 'ACTIVE');
    if (targetUserId === myId || myUser.role === 'SUPER_ADMIN') return activeBanks;
    const targetUser = db.users.find(u => u.user_id === targetUserId);
    const myGroup = String(myUser.group_name || '').trim().toLowerCase();
    const targetGroup = targetUser ? String(targetUser.group_name || '').trim().toLowerCase() : '';
    const sharesGroup = Boolean(myGroup && targetGroup && myGroup === targetGroup);
    const sharesTx = db.reimbursements.some(r => (r.from_user_id === myId && r.to_user_id === targetUserId) || (r.to_user_id === myId && r.from_user_id === targetUserId));
    if (!sharesGroup && !sharesTx) return [];
    return activeBanks.filter(b => b.visibility === 'PUBLIC');
  }

  if (action === 'addBankAccount') {
    const cleanBankName = toTitleCase(payload.bank_name);
    const cleanHolder = toTitleCase(payload.account_holder);
    const cleanAccNum = String(payload.account_number || '').trim();
    const existing = db.banks.find(b => b.user_id === myId && b.bank_name.toLowerCase() === cleanBankName.toLowerCase() && String(b.account_number) === cleanAccNum && b.status === 'ACTIVE');
    if (existing) {
      return { success: true, bankAccount: existing, already_exists: true };
    }
    const newBank = {
      bank_account_id: 'bank_' + Date.now(),
      user_id: myId,
      bank_name: cleanBankName,
      account_holder: cleanHolder,
      account_number: cleanAccNum,
      label: toTitleCase(payload.label || cleanBankName),
      visibility: payload.visibility || 'PUBLIC',
      is_default: Boolean(payload.is_default),
      status: 'ACTIVE',
      created_at: new Date().toISOString()
    };
    db.banks.push(newBank);
    saveDb();
    return { success: true, bankAccount: newBank };
  }

  if (action === 'updateBankAccount') {
    const cleanId = String(payload.bankAccountId || payload.bank_account_id || '').trim();
    const b = db.banks.find(x => x.bank_account_id === cleanId && x.user_id === myId && x.status === 'ACTIVE');
    if (!b) throw new Error('Rekening tidak ditemukan atau bukan milik Anda');
    const cleanBankName = String(payload.bank_name || '').trim();
    const cleanHolder = String(payload.account_holder || '').trim();
    const cleanAccNum = String(payload.account_number || '').trim();
    if (!cleanBankName || !cleanAccNum || !cleanHolder) throw new Error('Nama bank, no rekening, dan nama pemilik wajib diisi');
    b.bank_name = cleanBankName;
    b.account_holder = cleanHolder;
    b.account_number = cleanAccNum;
    b.visibility = payload.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE';
    b.updated_at = new Date().toISOString();
    saveDb();
    return b;
  }

  if (action === 'deleteBankAccount') {
    const b = db.banks.find(x => x.bank_account_id === payload.bankAccountId && x.user_id === myId);
    if (b) {
      b.status = 'DELETED';
      saveDb();
    }
    return { success: true };
  }

  if (action === 'generatePdfReport') {
    if (myUser.role !== 'SUPER_ADMIN') {
      throw new Error('Akses ditolak: Operasi ini memerlukan hak akses Super Admin');
    }
    return {
      success: true,
      reportUrl: '#local-pdf-preview',
      fileName: 'Rekap_Satu_Bon.pdf',
      mimeType: 'application/pdf',
      base64: Buffer.from('%PDF-1.4\n').toString('base64')
    };
  }

  if (action === 'generateExcelReport') {
    if (myUser.role !== 'SUPER_ADMIN') {
      throw new Error('Akses ditolak: Operasi ini memerlukan hak akses Super Admin');
    }
    const html = '<table><tr><th>Judul Bon / Item</th><th>Total</th></tr></table>';
    return {
      success: true,
      fileName: 'Rekap_Satu_Bon.xls',
      mimeType: 'application/vnd.ms-excel',
      base64: Buffer.from(html, 'utf8').toString('base64')
    };
  }

  if (action === 'getAdminDashboardStats') {
    if (myUser.role !== 'SUPER_ADMIN') {
      throw new Error('Akses ditolak: Operasi ini memerlukan hak akses Super Admin');
    }
    const activeUsers = (db.users || []).filter(u => u.status !== 'SUSPENDED');
    const groupSet = {};
    (db.users || []).forEach(u => {
      const g = String(u.group_name || '').trim();
      if (g) groupSet[g.toLowerCase()] = g;
    });
    const activeExpenses = (db.expenses || []).filter(e => e.status === 'ACTIVE');
    const totalVolume = activeExpenses.reduce((s, e) => s + (Number(e.total_amount) || 0), 0);
    const validReimbs = (db.reimbursements || []).filter(r => r.status !== 'CANCELLED');
    const paidReimbs = validReimbs.filter(r => r.status === 'PAID');
    const pendingReimbs = validReimbs.filter(r => r.status === 'RECORDED');
    const settlementRate = validReimbs.length > 0 ? Math.round((paidReimbs.length / validReimbs.length) * 100) : 100;
    const now = new Date();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const monthlyTrend = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthlyTrend.push({ ym: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: monthNames[d.getMonth()], count: 0, volume: 0 });
    }
    const catMap = {};
    activeExpenses.forEach(e => {
      const amt = Number(e.total_amount) || 0;
      const ym = String(e.expense_date || e.created_at || '').slice(0, 7);
      const slot = monthlyTrend.find(m => m.ym === ym);
      if (slot) { slot.count += 1; slot.volume += amt; }
      const c = String(e.category || 'Lainnya').split(',')[0].trim() || 'Lainnya';
      if (!catMap[c]) catMap[c] = { category: c, count: 0, volume: 0 };
      catMap[c].count += 1;
      catMap[c].volume += amt;
    });
    return {
      kpi: {
        totalUsers: (db.users || []).length,
        activeUsers: activeUsers.length,
        totalGroups: Object.keys(groupSet).length,
        totalExpenses: activeExpenses.length,
        totalVolume,
        paidCount: paidReimbs.length,
        pendingCount: pendingReimbs.length,
        paidAmount: paidReimbs.reduce((s, r) => s + (Number(r.amount) || 0), 0),
        pendingAmount: pendingReimbs.reduce((s, r) => s + (Number(r.amount) || 0), 0),
        settlementRate,
        thisMonthCount: monthlyTrend[5].count,
        thisMonthVolume: monthlyTrend[5].volume
      },
      monthlyTrend,
      categoryBreakdown: Object.values(catMap).sort((a, b) => b.volume - a.volume)
    };
  }

  if (action === 'generateCsvReport') {
    const csvContent = 'Tanggal,Judul,Kategori,Total,Pembayar,Status\n2026-11-21,Makan Siang,Makan & Minum,100000,Super Admin,ACTIVE';
    return {
      success: true,
      csvContent: csvContent,
      fileName: 'Laporan_Satu_Bon.csv',
      mimeType: 'text/csv'
    };
  }

  if (action === 'getAllUsers') {
    return db.users.map(u => sanitizeUser(u));
  }

  if (action === 'createUser') {
    const newUser = {
      user_id: 'usr_' + Date.now(),
      email: payload.email.toLowerCase(),
      password: payload.password || 'admin340',
      display_name: toTitleCase(payload.display_name),
      role: payload.role || 'USER',
      status: payload.status || 'ACTIVE',
      auth_provider: 'local',
      auth_subject: payload.email.toLowerCase(),
      created_at: new Date().toISOString()
    };
    db.users.push(newUser);
    saveDb();
    return { success: true, user: sanitizeUser(newUser) };
  }

  if (action === 'updateUser') {
    const user = db.users.find(u => u.user_id === payload.user_id);
    if (!user) throw new Error('Pengguna tidak ditemukan');
    if (payload.display_name) user.display_name = toTitleCase(payload.display_name);
    if (payload.email) user.email = payload.email.toLowerCase();
    if (payload.role) user.role = payload.role;
    if (payload.status) user.status = payload.status;
    if (payload.password) user.password = payload.password;
    saveDb();
    return { success: true, user: sanitizeUser(user) };
  }

  if (action === 'updateUserRole') {
    const user = db.users.find(u => u.user_id === payload.userId);
    if (user) {
      user.role = payload.role;
      saveDb();
    }
    return { success: true };
  }

  if (action === 'deleteUser') {
    const targetUserId = payload.targetUserId || payload.userId;
    const idx = db.users.findIndex(u => u.user_id === targetUserId);
    if (idx !== -1) {
      db.users.splice(idx, 1);
      saveDb();
    }
    return { success: true };
  }

  if (action === 'resetUserTemporaryPassword') {
    if (myUser.role !== 'SUPER_ADMIN') {
      throw new Error('Akses ditolak: Operasi ini memerlukan hak akses Super Admin');
    }
    const targetUserId = payload.targetUserId || payload.userId;
    const user = db.users.find(u => u.user_id === targetUserId);
    if (!user) throw new Error('Pengguna tidak ditemukan');

    const randomDigits = Math.floor(100000 + Math.random() * 900000);
    const temporaryPassword = `SB#${randomDigits}`;
    user.password = temporaryPassword;
    user.password_hash = hashPassword(temporaryPassword);
    user.updated_at = new Date().toISOString();

    if (!db.audit_logs) db.audit_logs = [];
    db.audit_logs.push({
      audit_id: 'aud_' + Date.now(),
      actor_user_id: myId,
      action: 'RESET_TEMP_PASSWORD',
      entity_type: 'USER',
      entity_id: targetUserId,
      before_json: '',
      after_json: JSON.stringify({ email: user.email }),
      created_at: new Date().toISOString()
    });

    saveDb();
    return {
      temporaryPassword: temporaryPassword,
      targetEmail: user.email,
      targetDisplayName: user.display_name
    };
  }

  if (action === 'updateUserStatus') {
    const user = db.users.find(u => u.user_id === payload.userId);
    if (user) {
      user.status = payload.status;
      saveDb();
    }
    return { success: true };
  }

  if (action === 'getAdminTableData') {
    const tName = payload.tableName || 'USERS';
    const allT = ['USERS', 'BANK_ACCOUNTS', 'EXPENSES', 'EXPENSE_SHARES', 'REIMBURSEMENTS', 'AUDIT_LOGS'];
    return {
      tableName: tName,
      columns: tableCols[tName] || ['id', 'name', 'status', 'created_at'],
      rows: getTableRef(tName),
      allTables: allT.map(n => ({ name: n, columnCount: (tableCols[n] || ['id', 'status']).length }))
    };
  }

  if (action === 'insertAdminTableRow') {
    const tName = payload.tableName;
    const rawData = payload.rowData || {};
    const rowData = normalizeRowData(tName, rawData);

    const targetList = getTableRef(tName);
    const pkMap = {
      USERS: 'user_id',
      BANK_ACCOUNTS: 'bank_account_id',
      EXPENSES: 'expense_id',
      EXPENSE_SHARES: 'expense_share_id',
      REIMBURSEMENTS: 'reimbursement_id',
      AUDIT_LOGS: 'audit_id'
    };
    const pk = pkMap[tName] || 'id';
    if (!rowData[pk]) {
      rowData[pk] = (pk.startsWith('user') ? 'usr_' : pk.startsWith('bank') ? 'bank_' : 'row_') + Date.now();
    }
    rowData.created_at = new Date().toISOString();
    targetList.push(rowData);

    db.audit_logs.unshift({
      audit_id: 'aud_' + Date.now(),
      actor_user_id: myId,
      action: 'INSERT_TABLE_ROW',
      entity_type: tName,
      entity_id: String(rowData[pk]),
      before_json: '',
      after_json: JSON.stringify(rowData),
      created_at: new Date().toISOString()
    });

    saveDb();
    return true;
  }

  if (action === 'updateAdminTableRow') {
    const tName = payload.tableName;
    const idCol = payload.idColumn;
    const idVal = payload.idValue;
    const rawData = payload.rowData || {};
    const rowData = normalizeRowData(tName, rawData);

    const targetList = getTableRef(tName);
    const item = targetList.find(x => String(x[idCol]) === String(idVal));
    if (item) {
      const beforeJson = JSON.stringify(item);
      Object.assign(item, rowData);
      item.updated_at = new Date().toISOString();

      db.audit_logs.unshift({
        audit_id: 'aud_' + Date.now(),
        actor_user_id: myId,
        action: 'UPDATE_TABLE_ROW',
        entity_type: tName,
        entity_id: String(idVal),
        before_json: beforeJson,
        after_json: JSON.stringify(item),
        created_at: new Date().toISOString()
      });
      saveDb();
    }
    return true;
  }

  if (action === 'deleteAdminTableRow') {
    const tName = payload.tableName;
    const idCol = payload.idColumn;
    const idVal = payload.idValue;

    const targetList = getTableRef(tName);
    const idx = targetList.findIndex(x => String(x[idCol]) === String(idVal));
    if (idx !== -1) {
      const removed = targetList.splice(idx, 1)[0];
      db.audit_logs.unshift({
        audit_id: 'aud_' + Date.now(),
        actor_user_id: myId,
        action: 'DELETE_TABLE_ROW',
        entity_type: tName,
        entity_id: String(idVal),
        before_json: JSON.stringify(removed),
        after_json: '',
        created_at: new Date().toISOString()
      });
      saveDb();
    }
    return true;
  }

  if (action === 'getAuditLogs') {
    const limit = Number(payload.limit) || 50;
    const sorted = [...(db.audit_logs || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return sorted.slice(0, limit).map(l => {
      const actor = db.users.find(u => u.user_id === l.actor_user_id);
      return {
        ...l,
        actor_name: actor ? actor.display_name : 'Super Admin'
      };
    });
  }

  if (action === 'cleanDatabaseKeepSuperAdmin') {
    const adminUser = {
      user_id: 'usr_admin01',
      email: 'admin@gmail.com',
      password_hash: hashPassword('admin340'),
      auth_provider: 'local',
      auth_subject: 'admin@gmail.com',
      display_name: 'Super Admin',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.users = [adminUser];
    db.bank_accounts = [];
    db.banks = [];
    db.expenses = [];
    db.expense_shares = [];
    db.reimbursements = [];
    db.sessions = {
      'sb_sess_admin01': 'usr_admin01',
      'mock_token_usr_admin01': 'usr_admin01'
    };
    db.audit_logs = [
      {
        audit_id: 'aud_' + Date.now(),
        actor_user_id: 'usr_admin01',
        action: 'CLEAN_DATABASE',
        entity_type: 'SYSTEM',
        entity_id: 'satubon_core',
        before_json: '',
        after_json: '{"super_admin":"admin@gmail.com"}',
        created_at: new Date().toISOString()
      }
    ];
    saveDb();
    return {
      success: true,
      message: 'Database lokal berhasil dibersihkan. Hanya Super Admin (admin@gmail.com) yang dipertahankan.',
      cleanedTabs: ['USERS', 'BANK_ACCOUNTS', 'EXPENSES', 'EXPENSE_SHARES', 'REIMBURSEMENTS', 'AUDIT_LOGS']
    };
  }

  if (action === 'getAllGroups') {
    return (db.groups || []).map(g => {
      const creator = db.users.find(u => u.user_id === g.created_by_user_id);
      const mCount = (db.group_members || []).filter(m => m.group_id === g.group_id && m.status === 'ACTIVE').length;
      return {
        ...g,
        creator_name: creator ? creator.display_name : 'User',
        member_count: mCount || 1
      };
    });
  }

  if (action === 'saveBanner') {
    const data = payload || {};
    if (!db.app_content) db.app_content = [];
    if (data.content_id) {
      const item = db.app_content.find(c => c.content_id === data.content_id);
      if (item) Object.assign(item, data);
      saveDb();
      return item || data;
    } else {
      const newItem = {
        content_id: 'cnt_' + Date.now(),
        content_type: data.content_type || 'BANNER',
        title: data.title || '',
        body: data.body || '',
        status: data.status || 'ACTIVE',
        created_at: new Date().toISOString()
      };
      db.app_content.push(newItem);
      saveDb();
      return newItem;
    }
  }

  throw new Error('Aksi tidak dikenal pada server lokal: ' + action);
}

/**
 * Membaca berkas partial modular dari src/
 */
function readPartial(filename) {
  const possiblePaths = [
    path.join(SRC_DIR, `${filename}.html`),
    path.join(SRC_DIR, `${filename}.js`),
    path.join(SRC_DIR, filename),
    path.join(SRC_DIR, 'views', `${filename}.html`),
    path.join(SRC_DIR, 'components', `${filename}.html`),
    path.join(SRC_DIR, 'modals', `${filename}.html`),
    path.join(SRC_DIR, 'styles', `${filename}.html`),
    path.join(SRC_DIR, 'scripts', `${filename}.html`),
    path.join(SRC_DIR, 'core', `${filename}.js`),
    path.join(SRC_DIR, 'services', `${filename}.js`),
    path.join(SRC_DIR, 'utils', `${filename}.js`)
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, 'utf8');
    }
  }
  return `<!-- File partial '${filename}' tidak ditemukan -->`;
}

/**
 * Mengompilasi index.html dengan menggantikan <?!= include('...') ?>
 */
function compileHtml() {
  const indexPath = path.join(SRC_DIR, 'index.html');
  let content = fs.readFileSync(indexPath, 'utf8');

  // Gantikan setiap include(...) secara rekursif (maksimal 5 kedalaman)
  const includeRegex = /<\?!=\s*include\(['"]([^'"]+)['"]\)\s*\?>/g;
  let hasIncludes = true;
  let iterations = 0;
  while (hasIncludes && iterations < 5) {
    iterations++;
    hasIncludes = false;
    content = content.replace(includeRegex, (match, filename) => {
      hasIncludes = true;
      return readPartial(filename);
    });
  }

  // Jembatan runner google.script.run lokal yang terhubung ke endpoint /api
  const gasBridgeScript = `
  <script>
    console.log("%c[Satu Bon Local Dev Server] Terhubung ke Local Dev Server & Apps Script Dev!", "color: #FF986A; font-weight: bold; font-size: 13px;");
    window._isLocalDev = true;

    window.google = window.google || {};

    function createGASRunner(successHandler, failureHandler) {
      return {
        withSuccessHandler(fn) {
          return createGASRunner(fn, failureHandler);
        },
        withFailureHandler(fn) {
          return createGASRunner(successHandler, fn);
        },
        apiHandler(action, payload, token) {
          fetch('/api', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, payload, token })
          })
          .then(res => res.json())
          .then(response => {
            if (response && response.success) {
              if (successHandler) successHandler(response);
            } else {
              const errMsg = (response && response.error) ? response.error : 'Terjadi kesalahan sistem';
              if (successHandler) successHandler(response);
              else if (failureHandler) failureHandler(new Error(errMsg));
            }
          })
          .catch(err => {
            if (failureHandler) failureHandler(err);
          });
        }
      };
    }

    window.google.script = {
      run: createGASRunner(null, null)
    };
  </script>
  `;

  content = content.replace('</head>', `${gasBridgeScript}\n</head>`);
  return content;
}

// Jalankan HTTP Server
const server = http.createServer((req, res) => {
  const cleanUrl = req.url.split('?')[0];

  // Endpoint API Lokal / Proxy ke Apps Script Dev
  if (req.method === 'POST' && cleanUrl === '/api') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const { action, payload, token } = parsed;

        // Jika mode PROXY_TO_APPS_SCRIPT aktif, teruskan ke Cloud Apps Script Dev
        if (process.env.PROXY_TO_APPS_SCRIPT === 'true' && APPS_SCRIPT_WEBAPP_URL) {
          try {
            const cloudRes = await fetch(APPS_SCRIPT_WEBAPP_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action, payload, token, env: 'DEV' })
            });
            const cloudData = await cloudRes.json();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify(cloudData));
          } catch (cloudErr) {
            console.warn('[Proxy Dev] Gagal forward ke Apps Script Dev, beralih ke local DB:', cloudErr.message);
          }
        }

        const data = handleLocalApi(action, payload, token);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data }));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  if (cleanUrl === '/' || cleanUrl === '/index.html') {
    try {
      const html = compileHtml();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Gagal mengompilasi template: ' + err.message);
    }
  } else if (cleanUrl.startsWith('/assets/')) {
    const assetPath = path.join(SRC_DIR, cleanUrl);
    if (fs.existsSync(assetPath)) {
      const ext = path.extname(assetPath).toLowerCase();
      const mimeTypes = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml'
      };
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
      return res.end(fs.readFileSync(assetPath));
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Asset tidak ditemukan');
    }
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Halaman tidak ditemukan');
  }
});

// Ekspor untuk pengujian otomatis (E2E Test)
module.exports = {
  server,
  handleLocalApi,
  loadDb,
  saveDb,
  getDefaultDb,
  DB_FILE,
  hashPassword
};

if (require.main === module) {
  server.listen(PORT, () => {
    console.log('\n========================================================');
    console.log('  SATU BON V2 LOCAL DEV SERVER BERJALAN!');
    console.log('========================================================');
    console.log(` Akses di browser: http://localhost:${PORT}`);
    console.log(` Basis Data Lokal: ${DB_FILE}`);
    console.log(' Tekan Ctrl + C di terminal untuk menghentikan server');
    console.log('========================================================\n');
  });
}
