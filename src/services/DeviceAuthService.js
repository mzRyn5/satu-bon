/**
 * DeviceAuthService.js — Manajemen Kredensial Perangkat (Biometrik, Quick PIN) & Rekening Bank
 * Diekstrak dari AuthService.js untuk modularitas Clean Code.
 */

const DeviceAuthService = {

  /**
   * Penyimpanan kredensial perangkat (Quick PIN & Biometrik) berbasis tabel DEVICE_CREDENTIALS
   * Menghindari batas keras 500 KB PropertiesService saat skala pengguna tumbuh,
   * dengan fallback & migrasi transparan dari ScriptProperties legacy.
   */
  _readDeviceCredential(key) {
    try {
      const rows = Database.queryRows(CONFIG.TABLES.DEVICE_CREDENTIALS.name, r => r.cred_key === key);
      if (rows.length > 0 && rows[0].payload_json) {
        return JSON.parse(rows[0].payload_json);
      }
    } catch (e) {}
    // Fallback baca dari ScriptProperties legacy agar perangkat lama tidak langsung terputus
    try {
      if (typeof PropertiesService !== 'undefined') {
        const raw = PropertiesService.getScriptProperties().getProperty(key);
        if (raw) return JSON.parse(raw);
      }
    } catch (e) {}
    return null;
  },

  _writeDeviceCredential(key, credType, userId, record) {
    const now = Database.getCurrentTimestamp();
    const payloadStr = JSON.stringify(record);
    try {
      if (typeof Database.ensureTableExists === 'function') {
        Database.ensureTableExists(CONFIG.TABLES.DEVICE_CREDENTIALS.name);
      }
      const existing = Database.queryRows(CONFIG.TABLES.DEVICE_CREDENTIALS.name, r => r.cred_key === key);
      if (existing.length > 0) {
        Database.updateRowById(CONFIG.TABLES.DEVICE_CREDENTIALS.name, 'cred_key', key, {
          user_id: userId,
          payload_json: payloadStr,
          updated_at: now
        });
      } else {
        Database.insertRow(CONFIG.TABLES.DEVICE_CREDENTIALS.name, {
          cred_key: key,
          cred_type: credType,
          user_id: userId,
          payload_json: payloadStr,
          created_at: now,
          updated_at: now
        });
      }
      // Bersihkan sisa key legacy di ScriptProperties jika ada
      try {
        if (typeof PropertiesService !== 'undefined') {
          PropertiesService.getScriptProperties().deleteProperty(key);
        }
      } catch (pe) {}
      return;
    } catch (e) {
      // Fallback aman hanya jika lingkungan test mock belum menyediakan tabel DEVICE_CREDENTIALS
      if (typeof PropertiesService !== 'undefined') {
        PropertiesService.getScriptProperties().setProperty(key, payloadStr);
      }
    }
  },

  _deleteDeviceCredential(key) {
    try {
      Database.deleteRowById(CONFIG.TABLES.DEVICE_CREDENTIALS.name, 'cred_key', key);
    } catch (e) {}
    try {
      if (typeof PropertiesService !== 'undefined') {
        PropertiesService.getScriptProperties().deleteProperty(key);
      }
    } catch (e) {}
  },

  _revokeAllDeviceCredentialsForUser(credType, userId, legacyPrefix) {
    try {
      const existing = Database.queryRows(
        CONFIG.TABLES.DEVICE_CREDENTIALS.name,
        r => r.cred_type === credType && r.user_id === userId
      );
      existing.forEach(r => {
        try { Database.deleteRowById(CONFIG.TABLES.DEVICE_CREDENTIALS.name, 'cred_key', r.cred_key); } catch (de) {}
      });
    } catch (e) {}
    // Bersihkan juga sisa legacy di ScriptProperties
    try {
      if (typeof PropertiesService !== 'undefined') {
        const props = PropertiesService.getScriptProperties();
        const allProps = props.getProperties();
        Object.keys(allProps).forEach(k => {
          if (!k.startsWith(legacyPrefix)) return;
          try {
            const prev = JSON.parse(allProps[k]);
            if (prev && prev.userId === userId) props.deleteProperty(k);
          } catch (pe) {}
        });
      }
    } catch (e) {}
  },

  /**
   * Key properti persisten untuk PIN Cepat 6 Digit (100% self-contained di server Satu Bon, 0% Google/Passkey)
   */
  _quickPinPropKey(deviceId) {
    return 'PIN_CRED_' + AuthService.hashPassword(String(deviceId || '').trim()).slice(0, 28);
  },

  /**
   * Mendaftarkan PIN Cepat 6 Digit untuk perangkat aktif (kebijakan 1 perangkat aktif per akun)
   */
  registerQuickPin(userId, pin, deviceId) {
    const cleanPin = String(pin || '').trim();
    const cleanDev = String(deviceId || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new Error('PIN harus tepat 6 digit angka.');
    }
    if (!cleanDev || cleanDev.length < 8) {
      throw new Error('ID perangkat tidak valid.');
    }
    // Cabut semua perangkat PIN lama milik userId ini
    this._revokeAllDeviceCredentialsForUser('QUICK_PIN', userId, 'PIN_CRED_');

    const pinToken = 'pin_' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const key = this._quickPinPropKey(cleanDev);
    const record = {
      userId: userId,
      pinHash: AuthService.hashPassword(cleanDev + ':' + cleanPin + ':' + pinToken),
      tokenHash: AuthService.hashPassword(cleanDev + ':' + pinToken),
      failedAttempts: 0,
      createdAt: Database.getCurrentTimestamp(),
      expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000
    };
    this._writeDeviceCredential(key, 'QUICK_PIN', userId, record);
    return { pinToken: pinToken };
  },

  /**
   * Memeriksa apakah perangkat PIN Cepat lokal masih aktif di server
   */
  checkQuickPinDevice(userId, deviceId, pinToken) {
    const cleanDev = String(deviceId || '').trim();
    const cleanTok = String(pinToken || '').trim();
    if (!cleanDev || !cleanTok) return { active: false };
    const key = this._quickPinPropKey(cleanDev);
    const rec = this._readDeviceCredential(key);
    if (!rec) return { active: false };
    const expectedTokHash = AuthService.hashPassword(cleanDev + ':' + cleanTok);
    return { active: Boolean(rec && rec.userId === userId && rec.tokenHash === expectedTokHash) };
  },

  /**
   * Login menggunakan PIN Cepat 6 Digit (proteksi maksimal 5x salah)
   */
  loginWithQuickPin(deviceId, pin, pinToken) {
    const cleanDev = String(deviceId || '').trim();
    const cleanPin = String(pin || '').trim();
    const cleanTok = String(pinToken || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new Error('PIN harus tepat 6 digit angka.');
    }
    if (!cleanDev || !cleanTok) {
      throw new Error('Konfigurasi PIN tidak lengkap. Silakan masuk dengan kata sandi lalu aktifkan ulang PIN di Pengaturan.');
    }
    const key = this._quickPinPropKey(cleanDev);
    const record = this._readDeviceCredential(key);
    if (!record) {
      throw new Error('PIN di perangkat ini belum terdaftar atau sudah dicabut. Masuk dengan kata sandi lalu aktifkan ulang.');
    }
    if (record.expiresAt && Date.now() > Number(record.expiresAt)) {
      this._deleteDeviceCredential(key);
      throw new Error('Sesi PIN perangkat telah kedaluwarsa (90 hari). Silakan masuk dengan kata sandi lalu aktifkan ulang.');
    }
    const expectedTokHash = AuthService.hashPassword(cleanDev + ':' + cleanTok);
    if (!record || !record.userId || record.tokenHash !== expectedTokHash) {
      throw new Error('Token perangkat PIN tidak valid.');
    }
    const expectedPinHash = AuthService.hashPassword(cleanDev + ':' + cleanPin + ':' + cleanTok);
    if (record.pinHash !== expectedPinHash) {
      const nextAttempts = (Number(record.failedAttempts) || 0) + 1;
      if (nextAttempts >= 5) {
        this._deleteDeviceCredential(key);
        throw new Error('PIN salah 5 kali. PIN di perangkat ini otomatis dinonaktifkan demi keamanan. Silakan masuk dengan kata sandi.');
      }
      record.failedAttempts = nextAttempts;
      this._writeDeviceCredential(key, 'QUICK_PIN', record.userId, record);
      throw new Error(`PIN salah. Sisa percobaan: ${5 - nextAttempts} kali.`);
    }

    if (Number(record.failedAttempts) > 0) {
      record.failedAttempts = 0;
      this._writeDeviceCredential(key, 'QUICK_PIN', record.userId, record);
    }

    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === record.userId);
    if (users.length === 0) throw new Error('Akun pengguna tidak ditemukan.');
    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan.');
    }

    const sessionToken = AuthService.createSessionToken(user.user_id);
    return {
      user: AuthService.sanitizeUser(user),
      sessionToken: sessionToken
    };
  },

  /**
   * Mencabut perangkat PIN Cepat
   */
  revokeQuickPinDevice(userId, deviceId) {
    const cleanDev = String(deviceId || '').trim();
    if (!cleanDev) return { success: true };
    const key = this._quickPinPropKey(cleanDev);
    const rec = this._readDeviceCredential(key);
    if (!rec || rec.userId === userId) {
      this._deleteDeviceCredential(key);
    }
    return { success: true };
  },

  /**
   * Key properti persisten untuk perangkat biometrik (aman terhadap logout & batas 6 jam CacheService)
   * @param {string} credentialId
   * @returns {string}
   */
  _biometricPropKey(credentialId) {
    return 'BIO_CRED_' + AuthService.hashPassword(String(credentialId || '').trim()).slice(0, 28);
  },

  /**
   * Mendaftarkan perangkat biometrik milik user yang sedang login
   * @param {string} userId
   * @param {string} credentialId
   * @returns {Object} { biometricToken }
   */
  registerBiometricDevice(userId, credentialId) {
    const cleanCred = String(credentialId || '').trim();
    if (!cleanCred || cleanCred.length < 8) {
      throw new Error('Credential biometrik tidak valid.');
    }
    // Kebijakan 1 perangkat aktif per akun: cabut semua perangkat biometrik lama milik userId ini
    this._revokeAllDeviceCredentialsForUser('BIOMETRIC', userId, 'BIO_CRED_');

    const biometricToken = 'bio_' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const key = this._biometricPropKey(cleanCred);
    const record = {
      userId: userId,
      tokenHash: AuthService.hashPassword(cleanCred + ':' + biometricToken),
      createdAt: Database.getCurrentTimestamp(),
      expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000
    };
    this._writeDeviceCredential(key, 'BIOMETRIC', userId, record);
    return { biometricToken: biometricToken };
  },

  /**
   * Memeriksa apakah konfigurasi biometrik lokal masih menjadi perangkat aktif untuk userId ini
   * @param {string} userId
   * @param {string} credentialId
   * @param {string} biometricToken
   * @returns {Object} { active: boolean }
   */
  checkBiometricDevice(userId, credentialId, biometricToken) {
    const cleanCred = String(credentialId || '').trim();
    const cleanToken = String(biometricToken || '').trim();
    if (!cleanCred || !cleanToken) return { active: false };
    const key = this._biometricPropKey(cleanCred);
    const rec = this._readDeviceCredential(key);
    if (!rec) return { active: false };
    const expectedHash = AuthService.hashPassword(cleanCred + ':' + cleanToken);
    return { active: Boolean(rec && rec.userId === userId && rec.tokenHash === expectedHash) };
  },

  /**
   * Login menggunakan perangkat biometrik terverifikasi (menerbitkan sessionToken baru yang segar)
   * @param {string} credentialId
   * @param {string} biometricToken
   * @returns {Object} { user, sessionToken }
   */
  loginWithBiometric(credentialId, biometricToken) {
    const cleanCred = String(credentialId || '').trim();
    const cleanToken = String(biometricToken || '').trim();
    if (!cleanCred || !cleanToken) {
      throw new Error('Data biometrik tidak lengkap. Silakan aktifkan ulang sidik jari di Pengaturan.');
    }
    // Rate-limit percobaan login biometrik per credentialId (maks 5 gagal / 15 menit)
    const bioRateKey = 'bio_fail_' + AuthService._computeSha256(cleanCred).slice(0, 24);
    try {
      if (typeof CacheService !== 'undefined') {
        const failCount = Number(CacheService.getScriptCache().get(bioRateKey) || 0);
        if (failCount >= 5) {
          throw new Error('Terlalu banyak percobaan login biometrik gagal. Silakan masuk dengan kata sandi atau coba lagi dalam 15 menit.');
        }
      }
    } catch (rlErr) {
      if (rlErr && /Terlalu banyak percobaan/.test(rlErr.message)) throw rlErr;
    }
    const recordBioFail = () => {
      try {
        if (typeof CacheService !== 'undefined') {
          const cur = Number(CacheService.getScriptCache().get(bioRateKey) || 0);
          CacheService.getScriptCache().put(bioRateKey, String(cur + 1), 900);
        }
      } catch (e) {}
    };

    const key = this._biometricPropKey(cleanCred);
    const record = this._readDeviceCredential(key);
    if (!record) {
      recordBioFail();
      throw new Error('Perangkat biometrik belum terdaftar atau sudah dicabut. Masuk dengan kata sandi lalu aktifkan ulang.');
    }
    if (record.expiresAt && Date.now() > Number(record.expiresAt)) {
      this._deleteDeviceCredential(key);
      throw new Error('Sesi biometrik perangkat telah kedaluwarsa (90 hari). Silakan masuk dengan kata sandi lalu aktifkan ulang.');
    }
    const expectedHash = AuthService.hashPassword(cleanCred + ':' + cleanToken);
    if (!record || !record.userId || record.tokenHash !== expectedHash) {
      recordBioFail();
      throw new Error('Verifikasi token biometrik tidak valid.');
    }
    try {
      if (typeof CacheService !== 'undefined') CacheService.getScriptCache().remove(bioRateKey);
    } catch (e) {}

    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === record.userId);
    if (users.length === 0) {
      throw new Error('Akun pengguna tidak ditemukan.');
    }
    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan.');
    }

    const sessionToken = AuthService.createSessionToken(user.user_id);
    return {
      user: AuthService.sanitizeUser(user),
      sessionToken: sessionToken
    };
  },

  /**
   * Mencabut akses perangkat biometrik
   * @param {string} userId
   * @param {string} credentialId
   * @returns {Object}
   */
  revokeBiometricDevice(userId, credentialId) {
    const cleanCred = String(credentialId || '').trim();
    if (!cleanCred) return { success: true };
    const key = this._biometricPropKey(cleanCred);
    const rec = this._readDeviceCredential(key);
    if (!rec || rec.userId === userId) {
      this._deleteDeviceCredential(key);
    }
    return { success: true };
  },

  /**
   * Mengambil rekening bank dengan aturan visibilitas & isolasi relasi multi-tenant
   * @param {string} targetUserId
   * @param {string} requestingUserId
   * @returns {Array<Object>}
   */
  getBankAccounts(targetUserId, requestingUserId) {
    const isOwner = (targetUserId === requestingUserId);
    const accounts = Database.queryRows(
      CONFIG.TABLES.BANK_ACCOUNTS.name,
      b => b.user_id === targetUserId && b.status === CONFIG.BANK_STATUS.ACTIVE
    );

    if (isOwner) {
      return accounts;
    }

    // Verifikasi relasi: hanya Super Admin, rekan satu kelompok, atau pihak dalam transaksi bersama yang boleh melihat rekening PUBLIC
    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const reqUser = allUsers.find(u => u.user_id === requestingUserId);
    const targetUser = allUsers.find(u => u.user_id === targetUserId);
    const isSuperAdmin = reqUser && reqUser.role === CONFIG.ROLES.SUPER_ADMIN;

    const reqGroup = reqUser ? String(reqUser.group_name || '').trim().toLowerCase() : '';
    const targetGroup = targetUser ? String(targetUser.group_name || '').trim().toLowerCase() : '';
    const sharesGroup = Boolean(reqGroup && targetGroup && reqGroup === targetGroup);

    let sharesTransaction = false;
    if (!isSuperAdmin && !sharesGroup && requestingUserId && targetUserId) {
      const reimbs = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name);
      sharesTransaction = reimbs.some(r =>
        (r.from_user_id === requestingUserId && r.to_user_id === targetUserId) ||
        (r.to_user_id === requestingUserId && r.from_user_id === targetUserId)
      );
      if (!sharesTransaction) {
        const expenses = Database.getTableRows(CONFIG.TABLES.EXPENSES.name);
        const targetExpenseIds = {};
        expenses.forEach(e => {
          if (e.payer_user_id === targetUserId || e.created_by_user_id === targetUserId) {
            targetExpenseIds[e.expense_id] = true;
          }
        });
        if (Object.keys(targetExpenseIds).length > 0) {
          const shares = Database.getTableRows(CONFIG.TABLES.EXPENSE_SHARES.name);
          sharesTransaction = shares.some(s => s.user_id === requestingUserId && targetExpenseIds[s.expense_id]);
        }
      }
    }

    if (!isSuperAdmin && !sharesGroup && !sharesTransaction) {
      return [];
    }

    // Jika user lain yang berelasi, hanya kembalikan yang PUBLIC
    return accounts.filter(b => b.visibility === CONFIG.BANK_VISIBILITY.PUBLIC);
  },

  /**
   * Tambah rekening bank baru
   * @param {string} userId
   * @param {Object} data
   * @returns {Object}
   */
  addBankAccount(userId, data) {
    const now = Database.getCurrentTimestamp();
    const accountId = Database.generateUUID();

    const newAccount = {
      bank_account_id: accountId,
      user_id: userId,
      bank_name: String(data.bank_name || '').trim(),
      account_holder: String(data.account_holder || '').trim(),
      account_number: String(data.account_number || '').trim(),
      label: String(data.label || 'Rekening').trim(),
      visibility: data.visibility === CONFIG.BANK_VISIBILITY.PUBLIC ? CONFIG.BANK_VISIBILITY.PUBLIC : CONFIG.BANK_VISIBILITY.PRIVATE,
      is_default: Boolean(data.is_default),
      status: CONFIG.BANK_STATUS.ACTIVE,
      created_at: now,
      updated_at: now
    };

    if (!newAccount.bank_name || !newAccount.account_number || !newAccount.account_holder) {
      throw new Error('Nama bank, no rekening, dan nama pemilik wajib diisi');
    }

    // Idempotency: Jika rekening dengan nomor dan bank yang sama sudah ada dan aktif, kembalikan data yang ada
    const existing = Database.queryRows(CONFIG.TABLES.BANK_ACCOUNTS.name, b => 
      b.user_id === userId &&
      b.status === CONFIG.BANK_STATUS.ACTIVE &&
      String(b.bank_name || '').toLowerCase() === newAccount.bank_name.toLowerCase() &&
      String(b.account_number || '').trim() === newAccount.account_number
    );
    if (existing.length > 0) {
      return Object.assign({}, existing[0], { already_exists: true });
    }

    Database.insertRow(CONFIG.TABLES.BANK_ACCOUNTS.name, newAccount);
    return newAccount;
  },

  /**
   * Perbarui rekening bank yang sudah ada milik pengguna
   * @param {string} userId
   * @param {string} accountId
   * @param {Object} data
   * @returns {Object}
   */
  updateBankAccount(userId, accountId, data) {
    const cleanId = String(accountId || '').trim();
    if (!cleanId) throw new Error('ID rekening tidak valid');
    const existing = Database.queryRows(
      CONFIG.TABLES.BANK_ACCOUNTS.name,
      b => b.bank_account_id === cleanId && b.user_id === userId && b.status === CONFIG.BANK_STATUS.ACTIVE
    );
    if (existing.length === 0) {
      throw new Error('Rekening tidak ditemukan atau bukan milik Anda');
    }
    const bankName = String(data.bank_name || '').trim();
    const accountHolder = String(data.account_holder || '').trim();
    const accountNumber = String(data.account_number || '').trim();
    if (!bankName || !accountNumber || !accountHolder) {
      throw new Error('Nama bank, no rekening, dan nama pemilik wajib diisi');
    }
    const visibility = data.visibility === CONFIG.BANK_VISIBILITY.PUBLIC
      ? CONFIG.BANK_VISIBILITY.PUBLIC
      : CONFIG.BANK_VISIBILITY.PRIVATE;

    const updates = {
      bank_name: bankName,
      account_holder: accountHolder,
      account_number: accountNumber,
      visibility: visibility,
      updated_at: Database.getCurrentTimestamp()
    };
    Database.updateRowById(CONFIG.TABLES.BANK_ACCOUNTS.name, 'bank_account_id', cleanId, updates);
    return Object.assign({}, existing[0], updates);
  },

  /**
   * Hapus rekening bank (soft delete) — wajib validasi kepemilikan atau Super Admin (Anti-IDOR)
   * @param {string} userId
   * @param {string} accountId
   * @returns {boolean}
   */
  deleteBankAccount(userId, accountId) {
    const cleanId = String(accountId || '').trim();
    if (!cleanId) throw new Error('ID rekening tidak valid');

    const accounts = Database.queryRows(
      CONFIG.TABLES.BANK_ACCOUNTS.name,
      b => b.bank_account_id === cleanId && b.status === CONFIG.BANK_STATUS.ACTIVE
    );
    if (accounts.length === 0) {
      throw new Error('Rekening tidak ditemukan');
    }

    const target = accounts[0];
    if (target.user_id !== userId) {
      const actor = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId)[0];
      if (!actor || actor.role !== CONFIG.ROLES.SUPER_ADMIN) {
        throw new Error('Akses ditolak: Anda hanya dapat menghapus rekening milik Anda sendiri');
      }
    }

    return Database.updateRowById(
      CONFIG.TABLES.BANK_ACCOUNTS.name,
      'bank_account_id',
      cleanId,
      { status: CONFIG.BANK_STATUS.DELETED, updated_at: Database.getCurrentTimestamp() }
    );
  }
};
