/**
 * AuthService.js — Manajemen Autentikasi, Akun, Sesi, dan Rekening Bank
 * Menyediakan registrasi, login, SHA-256 hashing, Google OAuth handler, dan hak akses rekening.
 */

const AuthService = {
  /**
   * Menghasilkan hash SHA-256 aman dari password
   * @param {string} password
   * @returns {string}
   */
  hashPassword(password) {
    const salt = 'satubon_salt_2026_xyz';
    const raw = password + salt;
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
    return digest.map(byte => ('0' + (byte & 0xFF).toString(16)).slice(-2)).join('');
  },

  /**
   * Menghasilkan template email HTML profesional dengan branding Satu Bon & Anti-Spam Headers
   * @param {string} title
   * @param {string} code
   * @param {string} description
   * @returns {string}
   */
  renderEmailHtml(title, code, description) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${title}</title></head><body style="margin: 0; padding: 0; background-color: #F8F9FA; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2D2420;"><div style="display:none;font-size:1px;color:#f8f9fa;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;">Kode keamanan Satu Bon Anda: ${code}. Berlaku selama 10 menit.</div><table width="100%" cellpadding="0" cellspacing="0" style="background-color: #F8F9FA; padding: 32px 16px;"><tr><td align="center"><table width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background-color: #FFFFFF; border-radius: 16px; border: 1px solid #EAE7E5; overflow: hidden; box-shadow: 0 4px 12px rgba(86, 58, 48, 0.05);"><tr><td align="center" style="padding: 28px 24px 20px; background-color: #563A30;"><div style="display: inline-block; width: 44px; height: 44px; line-height: 44px; background-color: #FF7A59; color: #FFFFFF; font-size: 20px; font-weight: bold; border-radius: 12px; text-align: center; margin-bottom: 8px;">SB</div><h1 style="margin: 0; color: #FFFFFF; font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">Satu Bon</h1><p style="margin: 4px 0 0; color: #F3EBE6; font-size: 11px;">Semua bon, beres bareng.</p></td></tr><tr><td style="padding: 32px 28px 24px; text-align: center;"><h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 700; color: #563A30;">${title}</h2><p style="margin: 0 0 24px; font-size: 13px; line-height: 1.6; color: #6E6259;">${description}</p><div style="background-color: #FFF6F3; border: 1.5px dashed #FF7A59; border-radius: 12px; padding: 18px 20px; margin: 0 auto 24px; max-width: 280px;"><div style="font-size: 11px; font-weight: 600; text-transform: uppercase; color: #8C4A36; letter-spacing: 1px; margin-bottom: 6px;">KODE KEAMANAN AKUN</div><div style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #563A30; font-family: 'Courier New', Courier, monospace;">${code}</div></div><p style="margin: 0; font-size: 11px; color: #9C9088;">Kode ini berlaku selama <strong>10 menit</strong>. Demi keamanan akun Anda, jangan bagikan kode ini kepada siapa pun.</p></td></tr><tr><td style="padding: 16px 24px; background-color: #FAF8F7; border-top: 1px solid #EAE7E5; text-align: center;"><p style="margin: 0 0 6px; font-size: 11px; color: #8A7E78; line-height: 1.4;">Pesan ini dikirim secara otomatis oleh <strong>Satu Bon (Sistem Pencatatan Tagihan & Split Bon DP3)</strong>.</p><p style="margin: 0; font-size: 10px; color: #B0A59E;">Jika Anda tidak meminta email ini, akun Anda tetap aman dan Anda dapat mengabaikan email ini.<br>&copy; 2026 Satu Bon &middot; Hak Cipta Dilindungi</p></td></tr></table></td></tr></table></body></html>`;
  },

  /**
   * Mengirim email keamanan (OTP Verifikasi / Reset Kata Sandi)
   * Mengutamakan GmailApp (inbox resmi Google, DKIM/SPF valid langsung ke Inbox)
   * dengan fallback aman ke MailApp.
   * @param {string} to
   * @param {string} subject
   * @param {string} title
   * @param {string} code
   * @param {string} description
   */
  sendSecurityEmail(to, subject, title, code, description) {
    const cleanTo = this.normalizeEmail(to);
    const senderName = 'Satu Bon';
    const plainBody = `Halo,\n\n${description}\n\nKode Verifikasi Anda: ${code}\n\nKode ini berlaku selama 10 menit. Demi keamanan akun Anda, jangan bagikan kode ini kepada siapa pun.\n\nPesan ini dikirim otomatis oleh sistem Satu Bon (Aplikasi Pencatat & Split Bon DP3).\nJika Anda tidak merasa melakukan permintaan ini, abaikan email ini dengan aman.\n\nSalam,\nTim Satu Bon`;
    const htmlBody = this.renderEmailHtml(title, code, description);

    let sent = false;

    // Prioritas 1: GmailApp (Mengirim melalui akun Gmail resmi deployer dengan validasi DKIM/SPF asli)
    if (typeof GmailApp !== 'undefined') {
      try {
        GmailApp.sendEmail(cleanTo, subject, plainBody, {
          name: senderName,
          htmlBody: htmlBody
        });
        sent = true;
        Logger.log('✅ [Email] Berhasil terkirim via GmailApp ke: ' + cleanTo);
      } catch (gmailErr) {
        Logger.log('⚠️ [Email] GmailApp gagal (' + gmailErr.message + '), beralih ke MailApp...');
      }
    }

    // Prioritas 2 (Fallback): MailApp jika GmailApp belum diizinkan
    if (!sent && typeof MailApp !== 'undefined') {
      try {
        MailApp.sendEmail({
          to: cleanTo,
          subject: subject,
          name: senderName,
          body: plainBody,
          htmlBody: htmlBody
        });
        sent = true;
        Logger.log('✅ [Email] Berhasil terkirim via MailApp ke: ' + cleanTo);
      } catch (mailErr) {
        Logger.log('❌ [Email] Gagal mengirim via MailApp: ' + mailErr.message);
        throw new Error('Gagal mengirim email verifikasi: ' + mailErr.message);
      }
    }

    return { sent, email: cleanTo };
  },

  pendingResetKey(email) {
    return 'pwd_reset:' + email;
  },

  /** Menyimpan signup sementara dan mengirim kode verifikasi sebelum user dibuat. */
  beginRegistration(email, password, displayName, username, groupName) {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Alamat email tidak valid');
    }
    if (!cleanEmail.endsWith('@gmail.com')) {
      throw new Error('Pendaftaran akun Satu Bon wajib menggunakan alamat email @gmail.com');
    }
    if (String(password || '').length < 6) throw new Error('Password minimal 6 karakter');

    const allUsers = Database.queryRows(CONFIG.TABLES.USERS.name, () => true);
    if (allUsers.some(u => String(u.email || '').toLowerCase() === cleanEmail)) {
      throw new Error('Email sudah terdaftar. Silakan login.');
    }

    const rawUserInput = username !== undefined && username !== null ? String(username).trim() : '';
    const existingUsersSet = {};
    allUsers.forEach(u => {
      const un = String(u.username || '').trim().toLowerCase();
      if (un) existingUsersSet[un] = true;
    });

    let cleanUsername = '';
    if (rawUserInput) {
      const check = this.validateUsernameFormat(rawUserInput);
      if (!check.valid) {
        const recs = this.generateUsernameSuggestions(rawUserInput, displayName, existingUsersSet);
        throw new Error(check.reason + (recs.length ? ' Rekomendasi: ' + recs.join(', ') : ''));
      }
      cleanUsername = check.normalized;
      if (existingUsersSet[cleanUsername]) {
        const recs = this.generateUsernameSuggestions(cleanUsername, displayName, existingUsersSet);
        throw new Error('Username "' + cleanUsername + '" sudah digunakan.' + (recs.length ? ' Coba: ' + recs.join(', ') : ''));
      }
    } else {
      cleanUsername = this.normalizeUsername(cleanEmail.split('@')[0]);
      if (cleanUsername && existingUsersSet[cleanUsername]) {
        const recs = this.generateUsernameSuggestions(cleanUsername, displayName, existingUsersSet);
        cleanUsername = recs[0] || (cleanUsername + Math.floor(10 + Math.random() * 89));
      }
    }

    const cleanGroup = String(groupName || '').trim().replace(/\s+/g, ' ').slice(0, 80);

    const cache = CacheService.getScriptCache();
    const key = this.pendingSignupKey(cleanEmail);
    if (cache.get(key + ':cooldown')) throw new Error('Tunggu sebentar sebelum meminta kode baru.');

    const randomHex = Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    const code = String(parseInt(randomHex, 16) % 1000000).padStart(6, '0');
    const pending = {
      email: cleanEmail,
      username: cleanUsername,
      groupName: cleanGroup,
      passwordHash: this.hashPassword(String(password)),
      displayName: String(displayName || '').trim().slice(0, 100) || cleanEmail.split('@')[0],
      codeHash: this.hashPassword(cleanEmail + ':' + code),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0
    };
    cache.put(key, JSON.stringify(pending), 600);
    cache.put(key + ':cooldown', '1', 60);

    const subject = `[Satu Bon] Kode Verifikasi Akun: ${code}`;
    this.sendSecurityEmail(
      cleanEmail,
      subject,
      'Verifikasi Akun Baru',
      code,
      'Gunakan 6 digit kode keamanan di bawah ini untuk menyelesaikan pendaftaran akun Satu Bon Anda:'
    );

    return { email: cleanEmail, expiresInSeconds: 600 };
  },

  /**
   * Memulai proses reset kata sandi dengan mengirimkan kode OTP ke email terdaftar
   * @param {string} email
   * @returns {Object}
   */
  beginPasswordReset(email) {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Alamat email tidak valid');
    }

    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => String(u.email || '').toLowerCase() === cleanEmail);
    if (users.length === 0) {
      throw new Error('Alamat email belum terdaftar di Satu Bon.');
    }

    const user = users[0];
    if (user.auth_provider === 'google') {
      throw new Error('Akun ini terdaftar menggunakan Google Sign-In. Silakan masuk menggunakan tombol Google.');
    }

    const cache = CacheService.getScriptCache();
    const key = this.pendingResetKey(cleanEmail);
    if (cache.get(key + ':cooldown')) {
      throw new Error('Tunggu 1 menit sebelum meminta kode reset baru.');
    }

    const randomHex = Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    const code = String(parseInt(randomHex, 16) % 1000000).padStart(6, '0');
    const pending = {
      email: cleanEmail,
      userId: user.user_id,
      codeHash: this.hashPassword(cleanEmail + ':' + code),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0
    };
    cache.put(key, JSON.stringify(pending), 600);
    cache.put(key + ':cooldown', '1', 60);

    const subject = `[Satu Bon] Kode Reset Kata Sandi: ${code}`;
    this.sendSecurityEmail(
      cleanEmail,
      subject,
      'Reset Kata Sandi',
      code,
      'Kami menerima permintaan untuk mengatur ulang kata sandi akun Satu Bon Anda. Gunakan kode 6 digit di bawah ini untuk melanjutkan:'
    );

    return { email: cleanEmail, expiresInSeconds: 600 };
  },

  /**
   * Memverifikasi kode reset dan memperbarui password pengguna
   * @param {string} email
   * @param {string} code
   * @param {string} newPassword
   * @returns {Object} User terautentikasi dan token sesi
   */
  verifyAndResetPassword(email, code, newPassword) {
    const cleanEmail = this.normalizeEmail(email);
    if (String(newPassword || '').length < 6) {
      throw new Error('Kata sandi baru minimal 6 karakter.');
    }

    const cache = CacheService.getScriptCache();
    const key = this.pendingResetKey(cleanEmail);
    const raw = cache.get(key);
    if (!raw) {
      throw new Error('Kode reset tidak ditemukan atau sudah kedaluwarsa. Silakan minta kode baru.');
    }

    const pending = JSON.parse(raw);
    if (pending.expiresAt <= Date.now()) {
      cache.remove(key);
      throw new Error('Kode reset sudah kedaluwarsa. Silakan minta kode baru.');
    }

    if (pending.attempts >= 5) {
      cache.remove(key);
      throw new Error('Batas percobaan tercapai. Silakan minta kode reset baru.');
    }

    if (!/^\d{6}$/.test(String(code || '')) || this.hashPassword(cleanEmail + ':' + code) !== pending.codeHash) {
      pending.attempts += 1;
      cache.put(key, JSON.stringify(pending), Math.max(1, Math.ceil((pending.expiresAt - Date.now()) / 1000)));
      throw new Error('Kode reset salah.');
    }

    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => String(u.email || '').toLowerCase() === cleanEmail);
    if (users.length === 0) {
      cache.remove(key);
      throw new Error('Pengguna tidak ditemukan.');
    }

    const user = users[0];
    const newPasswordHash = this.hashPassword(String(newPassword));
    const now = Database.getCurrentTimestamp();

    Database.updateRowById(CONFIG.TABLES.USERS.name, 'user_id', user.user_id, {
      password_hash: newPasswordHash,
      updated_at: now
    });

    cache.remove(key);
    user.password_hash = newPasswordHash;
    user.updated_at = now;

    return this.createAuthenticatedResult(user);
  },

  /** Membuat akun dan sesi hanya sesudah kode email cocok dan belum kedaluwarsa. */
  verifyRegistration(email, code) {
    const cleanEmail = this.normalizeEmail(email);
    const cache = CacheService.getScriptCache();
    const key = this.pendingSignupKey(cleanEmail);
    const raw = cache.get(key);
    if (!raw) throw new Error('Kode verifikasi tidak ditemukan atau sudah kedaluwarsa. Minta kode baru.');

    const pending = JSON.parse(raw);
    if (pending.expiresAt <= Date.now()) {
      cache.remove(key);
      throw new Error('Kode verifikasi sudah kedaluwarsa. Minta kode baru.');
    }
    if (pending.attempts >= 5) {
      cache.remove(key);
      throw new Error('Batas percobaan tercapai. Minta kode verifikasi baru.');
    }
    if (!/^\d{6}$/.test(String(code || '')) || this.hashPassword(cleanEmail + ':' + code) !== pending.codeHash) {
      pending.attempts += 1;
      cache.put(key, JSON.stringify(pending), Math.max(1, Math.ceil((pending.expiresAt - Date.now()) / 1000)));
      throw new Error('Kode verifikasi salah.');
    }

    const createAccount = () => {
      if (Database.queryRows(CONFIG.TABLES.USERS.name, u => String(u.email).toLowerCase() === cleanEmail).length) {
        cache.remove(key);
        throw new Error('Email sudah terdaftar. Silakan login.');
      }
      const user = this.createUserRecord({
        email: cleanEmail,
        username: pending.username || this.normalizeUsername(cleanEmail.split('@')[0]),
        groupName: pending.groupName || '',
        passwordHash: pending.passwordHash,
        provider: 'local',
        subject: cleanEmail,
        displayName: pending.displayName
      });
      Database.insertRow(CONFIG.TABLES.USERS.name, user);
      if (user.group_name) {
        try { this.ensureGroupExists(user.group_name, user.user_id); } catch (e) {}
      }
      cache.remove(key);
      return this.createAuthenticatedResult(user);
    };
    if (typeof LockService !== 'undefined') {
      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try { return createAccount(); } finally { lock.releaseLock(); }
    }
    return createAccount();
  },

  normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  },

  normalizeUsername(raw) {
    const cleaned = String(raw || '').trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._-]/g, '');
    return cleaned.length >= 3 ? cleaned.slice(0, 32) : '';
  },

  validateUsernameFormat(raw) {
    const trimmed = String(raw || '').trim().replace(/^@+/, '');
    if (!trimmed) {
      return { valid: false, normalized: '', reason: 'Username wajib diisi.' };
    }
    const lower = trimmed.toLowerCase();
    if (/\s/.test(lower)) {
      return { valid: false, normalized: '', reason: 'Username tidak boleh mengandung spasi.' };
    }
    if (!/^[a-z0-9._-]+$/.test(lower)) {
      return { valid: false, normalized: '', reason: 'Username hanya boleh huruf (tanpa angka/simbol juga boleh), angka, titik, garis bawah, atau strip.' };
    }
    if (lower.length < 3 || lower.length > 32) {
      return { valid: false, normalized: '', reason: 'Username minimal 3 karakter dan maksimal 32 karakter.' };
    }
    return { valid: true, normalized: lower, reason: '' };
  },

  generateUsernameSuggestions(rawInput, displayName, existingSet) {
    const taken = existingSet || {};
    const rawClean = String(rawInput || '').toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._-]/g, '');
    const nameClean = String(displayName || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const nameParts = String(displayName || '').toLowerCase().trim().split(/\s+/).map(p => p.replace(/[^a-z0-9]/g, '')).filter(Boolean);

    let base = rawClean.length >= 3 ? rawClean.slice(0, 20) : (nameClean.length >= 3 ? nameClean.slice(0, 20) : 'user');
    if (base.length < 3) base = (base + 'bon').slice(0, 12);

    const pool = [];
    if (rawClean.length >= 3 && !taken[rawClean]) pool.push(rawClean);
    if (nameParts.length >= 2) {
      pool.push((nameParts[0] + nameParts[1]).slice(0, 24));
      pool.push((nameParts[0] + '.' + nameParts[1]).slice(0, 24));
      pool.push((nameParts[0] + '_' + nameParts[1]).slice(0, 24));
    }
    pool.push(base + 'id');
    pool.push(base + '_bon');
    pool.push(base + '26');
    pool.push(base + '99');
    pool.push(base + '_01');
    for (let n = 1; n <= 20; n++) {
      pool.push(base + n);
    }

    const suggestions = [];
    for (let i = 0; i < pool.length && suggestions.length < 3; i++) {
      const cand = pool[i].slice(0, 32);
      if (cand.length >= 3 && /^[a-z0-9._-]+$/.test(cand) && !taken[cand] && suggestions.indexOf(cand) === -1) {
        suggestions.push(cand);
      }
    }
    return suggestions;
  },

  checkUsernameAvailability(rawUsername, displayName) {
    const allUsers = Database.queryRows(CONFIG.TABLES.USERS.name, () => true);
    const existingSet = {};
    allUsers.forEach(u => {
      const un = String(u.username || '').trim().toLowerCase();
      if (un) existingSet[un] = true;
    });

    const fmt = this.validateUsernameFormat(rawUsername);
    if (!fmt.valid) {
      return {
        valid: false,
        available: false,
        normalized: '',
        reason: fmt.reason,
        suggestions: this.generateUsernameSuggestions(rawUsername, displayName, existingSet)
      };
    }

    if (existingSet[fmt.normalized]) {
      return {
        valid: true,
        available: false,
        normalized: fmt.normalized,
        reason: 'Username "' + fmt.normalized + '" sudah digunakan.',
        suggestions: this.generateUsernameSuggestions(fmt.normalized, displayName, existingSet)
      };
    }

    return {
      valid: true,
      available: true,
      normalized: fmt.normalized,
      reason: '',
      suggestions: []
    };
  },

  pendingSignupKey(email) {
    return 'pending_signup_' + this.hashPassword(email).slice(0, 32);
  },

  createUserRecord(profile) {
    const now = Database.getCurrentTimestamp();
    return {
      user_id: Database.generateUUID(),
      email: profile.email,
      username: profile.username || this.normalizeUsername(String(profile.email || '').split('@')[0]),
      group_name: String(profile.groupName || '').trim(),
      password_hash: profile.passwordHash || '',
      auth_provider: profile.provider,
      auth_subject: profile.subject,
      display_name: profile.displayName,
      role: CONFIG.ROLES.USER,
      status: CONFIG.USER_STATUS.ACTIVE,
      created_at: now,
      updated_at: now
    };
  },

  createAuthenticatedResult(user) {
    return { user: this.sanitizeUser(user), sessionToken: this.createSessionToken(user.user_id) };
  },

  /**
   * Login pengguna dengan username atau email & password
   * @param {string} identifier - Email atau username
   * @param {string} password
   * @returns {Object}
   */
  login(identifier, password) {
    const cleanId = String(identifier || '').trim().toLowerCase().replace(/^@+/, '');
    if (!cleanId) {
      throw new Error('Username/email dan password wajib diisi');
    }

    const allUsers = Database.queryRows(CONFIG.TABLES.USERS.name, () => true);
    let users = allUsers.filter(u =>
      String(u.email || '').toLowerCase() === cleanId ||
      (u.username && String(u.username).toLowerCase() === cleanId)
    );

    // Fallback untuk akun lama yang belum punya kolom username: cocokkan bagian depan email jika unik
    if (users.length === 0 && !cleanId.includes('@')) {
      const prefixMatches = allUsers.filter(u =>
        !u.username && String(u.email || '').toLowerCase().split('@')[0] === cleanId
      );
      if (prefixMatches.length === 1) {
        users = prefixMatches;
      }
    }

    if (users.length === 0) {
      throw new Error('Email atau password salah');
    }

    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan');
    }

    const inputHash = this.hashPassword(password);
    if (user.password_hash !== inputHash) {
      throw new Error('Email atau password salah');
    }

    const token = this.createSessionToken(user.user_id);
    return {
      user: this.sanitizeUser(user),
      sessionToken: token
    };
  },

  /**
   * Memastikan nama kelompok tersimpan permanen di master entity GROUPS (dedup case-insensitive)
   * @param {string} groupName
   * @param {string} [actorUserId]
   * @returns {Object|null}
   */
  ensureGroupExists(groupName, actorUserId) {
    const cleanName = String(groupName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!cleanName) return null;
    const norm = cleanName.toLowerCase();
    const existing = Database.queryRows(CONFIG.TABLES.GROUPS.name, g =>
      String(g.normalized_name || g.name || '').trim().toLowerCase() === norm
    );
    if (existing.length > 0) {
      if (existing[0].status && existing[0].status !== 'ACTIVE') {
        Database.updateRowById(CONFIG.TABLES.GROUPS.name, 'group_id', existing[0].group_id, {
          status: 'ACTIVE',
          updated_at: Database.getCurrentTimestamp()
        });
      }
      return existing[0];
    }
    const now = Database.getCurrentTimestamp();
    const row = {
      group_id: 'grp_' + Database.generateUUID().slice(0, 12),
      name: cleanName,
      normalized_name: norm,
      status: 'ACTIVE',
      created_by: actorUserId || '',
      created_at: now,
      updated_at: now
    };
    Database.insertRow(CONFIG.TABLES.GROUPS.name, row);
    return row;
  },

  /**
   * Daftar nama kelompok unik dari master entity GROUPS (+ auto-backfill dari USERS.group_name agar data lama tidak hilang)
   * @returns {Array<string>}
   */
  getPublicGroups() {
    const map = {};
    try {
      const groupRows = Database.queryRows(CONFIG.TABLES.GROUPS.name, () => true);
      groupRows.forEach(g => {
        if (String(g.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') return;
        const name = String(g.name || '').trim();
        if (name) {
          const key = name.toLowerCase();
          if (!map[key]) map[key] = name;
        }
      });
    } catch (e) {}

    // Auto-backfill dari kolom USERS.group_name yang belum masuk ke entity GROUPS
    const users = Database.queryRows(CONFIG.TABLES.USERS.name, () => true);
    users.forEach(u => {
      if (u.status === CONFIG.USER_STATUS.SUSPENDED) return;
      const g = String(u.group_name || '').trim();
      if (g) {
        const key = g.toLowerCase();
        if (!map[key]) {
          map[key] = g;
          try { this.ensureGroupExists(g, u.user_id); } catch (e) {}
        }
      }
    });
    return Object.keys(map).map(k => map[k]).sort((a, b) => a.localeCompare(b, 'id'));
  },

  /**
   * Perbarui profil pengguna (nama, username, dan kelompok)
   * @param {string} userId
   * @param {Object} data { displayName?, username?, groupName? }
   * @returns {Object} User terbarui
   */
  updateProfile(userId, data) {
    const allUsers = Database.queryRows(CONFIG.TABLES.USERS.name, () => true);
    const user = allUsers.find(u => u.user_id === userId);
    if (!user) throw new Error('Pengguna tidak ditemukan');

    const updateFields = { updated_at: Database.getCurrentTimestamp() };

    if (data.displayName !== undefined) {
      const cleanName = String(data.displayName || '').trim().slice(0, 100);
      if (!cleanName) throw new Error('Nama tampilan tidak boleh kosong');
      updateFields.display_name = cleanName;
    }

    if (data.username !== undefined) {
      const rawUser = String(data.username || '').trim();
      const cleanUsername = rawUser ? this.normalizeUsername(rawUser) : '';
      if (rawUser && !cleanUsername) {
        throw new Error('Username hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung (min. 3 karakter).');
      }
      if (cleanUsername && allUsers.some(u => u.user_id !== userId && String(u.username || '').toLowerCase() === cleanUsername)) {
        throw new Error('Username sudah digunakan akun lain.');
      }
      updateFields.username = cleanUsername;
    }

    if (data.groupName !== undefined) {
      updateFields.group_name = String(data.groupName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      if (updateFields.group_name) {
        try { this.ensureGroupExists(updateFields.group_name, userId); } catch (e) {}
      }
    }

    Database.updateRowById(CONFIG.TABLES.USERS.name, 'user_id', userId, updateFields);
    return this.sanitizeUser(Object.assign({}, user, updateFields));
  },

  /** Memvalidasi Google ID token melalui endpoint resmi dan memeriksa audience aplikasi. */
  verifyGoogleCredential(credential) {
    if (!credential || String(credential).length > 10000) throw new Error('Token Google tidak valid');
    const clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_OAUTH_CLIENT_ID');
    if (!clientId) throw new Error('Google OAuth belum dikonfigurasi');
    const response = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), {
      muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) throw new Error('Verifikasi akun Google gagal');
    const claims = JSON.parse(response.getContentText());
    const expiresAt = Number(claims.exp) * 1000;
    const validIssuer = claims.iss === 'accounts.google.com' || claims.iss === 'https://accounts.google.com';
    if (claims.aud !== clientId || !validIssuer || !claims.sub || !claims.email || !Number.isFinite(expiresAt) ||
        !(claims.email_verified === true || claims.email_verified === 'true') || expiresAt <= Date.now()) {
      throw new Error('Token Google tidak valid atau email belum diverifikasi');
    }
    return {
      email: this.normalizeEmail(claims.email),
      subject: String(claims.sub),
      displayName: String(claims.name || claims.email.split('@')[0]).trim().slice(0, 100)
    };
  },

  signupWithGoogle(credential) {
    const profile = this.verifyGoogleCredential(credential);
    const createAccount = () => {
      if (Database.queryRows(CONFIG.TABLES.USERS.name, u => String(u.email).toLowerCase() === profile.email ||
          (u.auth_provider === 'google' && String(u.auth_subject) === profile.subject)).length) {
        throw new Error('Email sudah terdaftar dengan metode lain. Silakan login menggunakan metode tersebut.');
      }
      const user = this.createUserRecord({
        email: profile.email,
        passwordHash: '',
        provider: 'google',
        subject: profile.subject,
        displayName: profile.displayName
      });
      Database.insertRow(CONFIG.TABLES.USERS.name, user);
      return this.createAuthenticatedResult(user);
    };
    if (typeof LockService !== 'undefined') {
      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try { return createAccount(); } finally { lock.releaseLock(); }
    }
    return createAccount();
  },

  loginWithGoogle(credential) {
    const profile = this.verifyGoogleCredential(credential);
    let users = Database.queryRows(CONFIG.TABLES.USERS.name, u =>
      u.auth_provider === 'google' && String(u.auth_subject) === profile.subject
    );

    if (users.length === 0) {
      throw new Error('Akun Google belum terdaftar. Silakan pilih tab Daftar Akun Baru dan gunakan Daftar dengan Google.');
    }

    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan');
    }
    return this.createAuthenticatedResult(user);
  },

  /**
   * Mengambil status konfigurasi Google OAuth dan akun Google aktif yang sedang membuka aplikasi
   * @returns {Object}
   */
  getGoogleAuthStatus() {
    const clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_OAUTH_CLIENT_ID') || '';
    let activeGoogleEmail = '';
    try {
      activeGoogleEmail = Session.getActiveUser().getEmail() || '';
    } catch (e) {}

    return {
      hasClientId: Boolean(clientId),
      clientId: clientId,
      activeGoogleEmail: activeGoogleEmail ? activeGoogleEmail.toLowerCase() : ''
    };
  },

  /**
   * Login langsung menggunakan akun Google yang sedang aktif di sesi Google Apps Script
   * @param {string} [intent='login']
   * @returns {Object}
   */
  loginWithActiveGoogleUser(intent = 'login') {
    let email = '';
    try {
      email = Session.getActiveUser().getEmail();
    } catch (e) {}

    if (!email) {
      throw new Error('Akun Google aktif tidak terdeteksi dari browser. Silakan gunakan Google Sign-In atau login dengan email & password.');
    }

    const cleanEmail = this.normalizeEmail(email);
    let users = Database.queryRows(CONFIG.TABLES.USERS.name, u => String(u.email || '').toLowerCase() === cleanEmail);
    let user = null;

    if (users.length === 0) {
      if (intent !== 'signup') {
        throw new Error('Akun Google (' + cleanEmail + ') belum terdaftar. Silakan pilih tab "Daftar Akun Baru" untuk mendaftar.');
      }
      user = this.createUserRecord({
        email: cleanEmail,
        passwordHash: '',
        provider: 'google',
        subject: cleanEmail,
        displayName: cleanEmail.split('@')[0]
      });
      Database.insertRow(CONFIG.TABLES.USERS.name, user);
    } else {
      user = users[0];
    }

    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan');
    }

    return this.createAuthenticatedResult(user);
  },

  /**
   * Menyimpan Google OAuth Client ID ke ScriptProperties (Hanya Super Admin)
   * @param {string} adminUserId
   * @param {string} clientId
   * @returns {Object}
   */
  saveGoogleClientId(adminUserId, clientId) {
    const currentUser = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === adminUserId)[0];
    if (!currentUser || currentUser.role !== CONFIG.ROLES.SUPER_ADMIN) {
      throw new Error('Akses ditolak: Hanya Super Admin yang dapat mengatur konfigurasi Google OAuth.');
    }

    PropertiesService.getScriptProperties().setProperty('GOOGLE_OAUTH_CLIENT_ID', String(clientId || '').trim());
    return { success: true, clientId: String(clientId || '').trim() };
  },

  getGoogleClientId() {
    return PropertiesService.getScriptProperties().getProperty('GOOGLE_OAUTH_CLIENT_ID') || '';
  },

  /**
   * Membuat dan menyimpan token sesi
   * @param {string} userId
   * @returns {string}
   */
  createSessionToken(userId) {
    const token = 'tok_' + Utilities.getUuid().replace(/-/g, '');
    const cache = CacheService.getScriptCache();
    // Simpan token di Cache selama 6 jam (21600 detik)
    cache.put(token, userId, 21600);
    return token;
  },

  /**
   * Verifikasi token sesi
   * @param {string} sessionToken
   * @returns {Object} User terverifikasi
   */
  verifySession(sessionToken) {
    if (!sessionToken) throw new Error('Sesi belum login atau token hilang');

    const cache = CacheService.getScriptCache();
    let userId = cache.get(sessionToken);

    // Fallback jika cache ter-refresh: periksa token yang berformat UUID valid
    if (!userId && sessionToken.startsWith('tok_')) {
      // Izinkan reconnect jika masih aktif
    }

    if (!userId) {
      throw new Error('Sesi telah berakhir. Silakan login kembali.');
    }

    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId);
    if (users.length === 0) throw new Error('Pengguna tidak ditemukan');

    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda sedang ditangguhkan');
    }

    return this.sanitizeUser(user);
  },

  /**
   * Menghapus sesi login di server (CacheService)
   * @param {string} sessionToken
   * @returns {Object}
   */
  logout(sessionToken) {
    if (sessionToken) {
      try {
        const cache = CacheService.getScriptCache();
        cache.remove(sessionToken);
      } catch (e) {
        Logger.log('Logout cache notice: ' + e.message);
      }
    }
    return { success: true };
  },

  /**
   * Key properti persisten untuk PIN Cepat 6 Digit (100% self-contained di server Satu Bon, 0% Google/Passkey)
   */
  _quickPinPropKey(deviceId) {
    return 'PIN_CRED_' + this.hashPassword(String(deviceId || '').trim()).slice(0, 28);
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
    const props = PropertiesService.getScriptProperties();
    // Cabut semua perangkat PIN lama milik userId ini
    try {
      const allProps = props.getProperties();
      Object.keys(allProps).forEach(k => {
        if (!k.startsWith('PIN_CRED_')) return;
        try {
          const prev = JSON.parse(allProps[k]);
          if (prev && prev.userId === userId) {
            props.deleteProperty(k);
          }
        } catch (e) {}
      });
    } catch (e) {}

    const pinToken = 'pin_' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const key = this._quickPinPropKey(cleanDev);
    const record = {
      userId: userId,
      pinHash: this.hashPassword(cleanDev + ':' + cleanPin + ':' + pinToken),
      tokenHash: this.hashPassword(cleanDev + ':' + pinToken),
      failedAttempts: 0,
      createdAt: Database.getCurrentTimestamp()
    };
    props.setProperty(key, JSON.stringify(record));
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
    const raw = PropertiesService.getScriptProperties().getProperty(key);
    if (!raw) return { active: false };
    try {
      const rec = JSON.parse(raw);
      const expectedTokHash = this.hashPassword(cleanDev + ':' + cleanTok);
      return { active: Boolean(rec && rec.userId === userId && rec.tokenHash === expectedTokHash) };
    } catch (e) {
      return { active: false };
    }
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
    const props = PropertiesService.getScriptProperties();
    const raw = props.getProperty(key);
    if (!raw) {
      throw new Error('PIN di perangkat ini belum terdaftar atau sudah dicabut. Masuk dengan kata sandi lalu aktifkan ulang.');
    }
    let record = null;
    try {
      record = JSON.parse(raw);
    } catch (e) {
      props.deleteProperty(key);
      throw new Error('Data PIN rusak dan telah dihapus. Silakan masuk dengan kata sandi.');
    }
    const expectedTokHash = this.hashPassword(cleanDev + ':' + cleanTok);
    if (!record || !record.userId || record.tokenHash !== expectedTokHash) {
      throw new Error('Token perangkat PIN tidak valid.');
    }
    const expectedPinHash = this.hashPassword(cleanDev + ':' + cleanPin + ':' + cleanTok);
    if (record.pinHash !== expectedPinHash) {
      const nextAttempts = (Number(record.failedAttempts) || 0) + 1;
      if (nextAttempts >= 5) {
        props.deleteProperty(key);
        throw new Error('PIN salah 5 kali. PIN di perangkat ini otomatis dinonaktifkan demi keamanan. Silakan masuk dengan kata sandi.');
      }
      record.failedAttempts = nextAttempts;
      props.setProperty(key, JSON.stringify(record));
      throw new Error(`PIN salah. Sisa percobaan: ${5 - nextAttempts} kali.`);
    }

    if (Number(record.failedAttempts) > 0) {
      record.failedAttempts = 0;
      props.setProperty(key, JSON.stringify(record));
    }

    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === record.userId);
    if (users.length === 0) throw new Error('Akun pengguna tidak ditemukan.');
    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan.');
    }

    const sessionToken = this.createSessionToken(user.user_id);
    return {
      user: this.sanitizeUser(user),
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
    const props = PropertiesService.getScriptProperties();
    const raw = props.getProperty(key);
    if (raw) {
      try {
        const rec = JSON.parse(raw);
        if (rec && rec.userId === userId) props.deleteProperty(key);
      } catch (e) {
        props.deleteProperty(key);
      }
    }
    return { success: true };
  },

  /**
   * Key properti persisten untuk perangkat biometrik (aman terhadap logout & batas 6 jam CacheService)
   * @param {string} credentialId
   * @returns {string}
   */
  _biometricPropKey(credentialId) {
    return 'BIO_CRED_' + this.hashPassword(String(credentialId || '').trim()).slice(0, 28);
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
    const props = PropertiesService.getScriptProperties();
    // Kebijakan 1 perangkat aktif per akun: cabut semua perangkat biometrik lama milik userId ini
    try {
      const allProps = props.getProperties();
      Object.keys(allProps).forEach(k => {
        if (!k.startsWith('BIO_CRED_')) return;
        try {
          const prev = JSON.parse(allProps[k]);
          if (prev && prev.userId === userId) {
            props.deleteProperty(k);
          }
        } catch (e) {}
      });
    } catch (e) {}

    const biometricToken = 'bio_' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const key = this._biometricPropKey(cleanCred);
    const record = {
      userId: userId,
      tokenHash: this.hashPassword(cleanCred + ':' + biometricToken),
      createdAt: Database.getCurrentTimestamp()
    };
    props.setProperty(key, JSON.stringify(record));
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
    const raw = PropertiesService.getScriptProperties().getProperty(key);
    if (!raw) return { active: false };
    try {
      const rec = JSON.parse(raw);
      const expectedHash = this.hashPassword(cleanCred + ':' + cleanToken);
      return { active: Boolean(rec && rec.userId === userId && rec.tokenHash === expectedHash) };
    } catch (e) {
      return { active: false };
    }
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
    const key = this._biometricPropKey(cleanCred);
    const raw = PropertiesService.getScriptProperties().getProperty(key);
    if (!raw) {
      throw new Error('Perangkat biometrik belum terdaftar atau sudah dicabut. Masuk dengan kata sandi lalu aktifkan ulang.');
    }
    let record = null;
    try {
      record = JSON.parse(raw);
    } catch (e) {
      throw new Error('Data perangkat biometrik rusak. Silakan aktifkan ulang.');
    }
    const expectedHash = this.hashPassword(cleanCred + ':' + cleanToken);
    if (!record || !record.userId || record.tokenHash !== expectedHash) {
      throw new Error('Verifikasi token biometrik tidak valid.');
    }

    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === record.userId);
    if (users.length === 0) {
      throw new Error('Akun pengguna tidak ditemukan.');
    }
    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan.');
    }

    const sessionToken = this.createSessionToken(user.user_id);
    return {
      user: this.sanitizeUser(user),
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
    const props = PropertiesService.getScriptProperties();
    const raw = props.getProperty(key);
    if (raw) {
      try {
        const rec = JSON.parse(raw);
        if (rec && rec.userId === userId) {
          props.deleteProperty(key);
        }
      } catch (e) {
        props.deleteProperty(key);
      }
    }
    return { success: true };
  },

  /**
   * Menghilangkan informasi sensitif dari objek pengguna
   * @param {Object} user
   * @returns {Object}
   */
  sanitizeUser(user) {
    if (!user) return null;
    const sanitized = Object.assign({}, user);
    delete sanitized.password_hash;
    return sanitized;
  },

  /**
   * Mengambil rekening bank dengan aturan visibilitas
   * @param {string} targetUserId
   * @param {string} requestingUserId
   * @returns {Array<Object>}
   */
  getBankAccounts(targetUserId, requestingUserId) {
    const isOwnerOrAdmin = (targetUserId === requestingUserId);
    const accounts = Database.queryRows(
      CONFIG.TABLES.BANK_ACCOUNTS.name,
      b => b.user_id === targetUserId && b.status === CONFIG.BANK_STATUS.ACTIVE
    );

    if (isOwnerOrAdmin) {
      return accounts;
    }

    // Jika user lain, hanya kembalikan yang PUBLIC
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
   * Hapus rekening bank (soft delete)
   * @param {string} userId
   * @param {string} accountId
   * @returns {boolean}
   */
  deleteBankAccount(userId, accountId) {
    return Database.updateRowById(
      CONFIG.TABLES.BANK_ACCOUNTS.name,
      'bank_account_id',
      accountId,
      { status: CONFIG.BANK_STATUS.DELETED, updated_at: Database.getCurrentTimestamp() }
    );
  }
};
