/**
 * AuthService.js — Manajemen Autentikasi, Akun, Sesi, dan Rekening Bank
 * Menyediakan registrasi, login, SHA-256 hashing, Google OAuth handler, dan hak akses rekening.
 */

const AuthService = {
  _LEGACY_SALT: 'satubon_salt_2026_xyz',

  _getPasswordSalt() {
    try {
      if (typeof PropertiesService !== 'undefined') {
        const propSalt = PropertiesService.getScriptProperties().getProperty(CONFIG.PROPERTIES.SALT);
        if (propSalt && String(propSalt).trim().length >= 8) {
          return String(propSalt).trim();
        }
      }
    } catch (e) {}
    // Fail-closed saat SATU_BON_ENVIRONMENT disetel eksplisit ke PROD tanpa SATU_BON_SECURITY_SALT
    try {
      if (typeof PropertiesService !== 'undefined') {
        const explicitEnv = String(PropertiesService.getScriptProperties().getProperty(CONFIG.PROPERTIES.ENVIRONMENT) || '').trim().toUpperCase();
        if (explicitEnv === 'PROD') {
          throw new Error('Konfigurasi keamanan produksi (SATU_BON_SECURITY_SALT) belum disetel.');
        }
      }
    } catch (envErr) {
      if (envErr && /SATU_BON_SECURITY_SALT/.test(envErr.message)) throw envErr;
    }
    return this._LEGACY_SALT;
  },

  _computeSha256(raw) {
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
    return digest.map(byte => ('0' + (byte & 0xFF).toString(16)).slice(-2)).join('');
  },

  /**
   * Menghasilkan hash SHA-256 deterministik (digunakan untuk OTP, token perangkat, & kompatibilitas legacy)
   * @param {string} password
   * @returns {string}
   */
  hashPassword(password) {
    const salt = this._getPasswordSalt();
    return this._computeSha256(password + salt);
  },

  /**
   * Hashing Kata Sandi V2: Per-user random salt + 1.000 iterasi SHA-256 key stretching
   * Format: v2$<perUserSalt>$<hexDigest>
   * @param {string} password
   * @param {string} [perUserSalt]
   * @returns {string}
   */
  hashPasswordV2(password, perUserSalt) {
    const pepper = this._getPasswordSalt();
    const userSalt = perUserSalt || Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    let acc = `${pepper}:${userSalt}:${String(password)}`;
    for (let i = 0; i < 1000; i++) {
      acc = this._computeSha256(acc + ':' + userSalt);
    }
    return `v2$${userSalt}$${acc}`;
  },

  /**
   * Verifikasi kata sandi terhadap hash V2 (per-user salted iterated), V1 (dynamic salt), atau V0 (legacy salt)
   * @param {string} password
   * @param {string} storedHash
   * @returns {{ valid: boolean, needsUpgrade: boolean }}
   */
  verifyPassword(password, storedHash) {
    const stored = String(storedHash || '');
    if (!stored) return { valid: false, needsUpgrade: false };

    if (stored.startsWith('v2$')) {
      const parts = stored.split('$');
      if (parts.length !== 3) return { valid: false, needsUpgrade: false };
      const computed = this.hashPasswordV2(password, parts[1]);
      return { valid: computed === stored, needsUpgrade: false };
    }

    // V1: dynamic ScriptProperties salt
    if (stored === this.hashPassword(password)) {
      return { valid: true, needsUpgrade: true };
    }

    // V0: legacy static salt
    if (this._getPasswordSalt() !== this._LEGACY_SALT) {
      const legacyHash = this._computeSha256(password + this._LEGACY_SALT);
      if (stored === legacyHash) {
        return { valid: true, needsUpgrade: true };
      }
    }

    return { valid: false, needsUpgrade: false };
  },

  /**
   * Mencabut seluruh sesi aktif & kredensial perangkat milik userId seketika (saat reset sandi, suspend, atau hapus akun)
   * @param {string} userId
   */
  revokeUserSessions(userId) {
    if (!userId) return;
    try {
      if (typeof CacheService !== 'undefined') {
        CacheService.getScriptCache().put('sess_revoked:' + userId, String(Date.now()), 21600);
      }
    } catch (e) {}
    try {
      this._revokeAllDeviceCredentialsForUser('BIOMETRIC', userId, 'BIO_CRED_');
      this._revokeAllDeviceCredentialsForUser('QUICK_PIN', userId, 'PIN_CRED_');
    } catch (e) {}
  },

  _checkGlobalOtpQuota() {
    try {
      if (typeof CacheService === 'undefined') return;
      const cache = CacheService.getScriptCache();
      const key = 'otp_global_hourly_count';
      const count = Number(cache.get(key) || 0);
      if (count >= 40) {
        throw new Error('Layanan pengiriman kode verifikasi sedang padat. Coba lagi beberapa saat lagi.');
      }
      cache.put(key, String(count + 1), 3600);
    } catch (err) {
      if (err && err.message && err.message.includes('sedang padat')) throw err;
    }
  },

  /**
   * Menghasilkan template email HTML profesional dengan branding Satu Bon & Anti-Spam Headers
   * @param {string} title
   * @param {string} code
   * @param {string} description
   * @returns {string}
   */
  renderEmailHtml(title, code, description) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${title}</title></head><body style="margin: 0; padding: 0; background-color: #F8F9FA; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2D2420;"><div style="display:none;font-size:1px;color:#f8f9fa;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;">Kode keamanan Satu Bon Anda: ${code}. Berlaku selama 10 menit.</div><table width="100%" cellpadding="0" cellspacing="0" style="background-color: #F8F9FA; padding: 32px 16px;"><tr><td align="center"><table width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background-color: #FFFFFF; border-radius: 16px; border: 1px solid #EAE7E5; overflow: hidden; box-shadow: 0 4px 12px rgba(86, 58, 48, 0.05);"><tr><td align="center" style="padding: 28px 24px 20px; background-color: #563A30;"><div style="display: inline-block; width: 44px; height: 44px; line-height: 44px; background-color: #FF7A59; color: #FFFFFF; font-size: 20px; font-weight: bold; border-radius: 12px; text-align: center; margin-bottom: 8px;">SB</div><h1 style="margin: 0; color: #FFFFFF; font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">Satu Bon</h1><p style="margin: 4px 0 0; color: #F3EBE6; font-size: 11px;">Semua bon, beres bareng.</p></td></tr><tr><td style="padding: 32px 28px 24px; text-align: center;"><h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 700; color: #563A30;">${title}</h2><p style="margin: 0 0 24px; font-size: 13px; line-height: 1.6; color: #6E6259;">${description}</p><div style="background-color: #FFF6F3; border: 1.5px dashed #FF7A59; border-radius: 12px; padding: 18px 20px; margin: 0 auto 24px; max-width: 280px;"><div style="font-size: 11px; font-weight: 600; text-transform: uppercase; color: #8C4A36; letter-spacing: 1px; margin-bottom: 6px;">KODE KEAMANAN AKUN</div><div style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #563A30; font-family: 'Courier New', Courier, monospace;">${code}</div></div><p style="margin: 0; font-size: 11px; color: #9C9088;">Kode ini berlaku selama <strong>10 menit</strong>. Demi keamanan akun Anda, jangan bagikan kode ini kepada siapa pun.</p></td></tr><tr><td style="padding: 16px 24px; background-color: #FAF8F7; border-top: 1px solid #EAE7E5; text-align: center;"><p style="margin: 0 0 6px; font-size: 11px; color: #8A7E78; line-height: 1.4;">Pesan ini dikirim secara otomatis oleh <strong>Satu Bon (Aplikasi Pencatatan & Split Bon)</strong>.</p><p style="margin: 0; font-size: 10px; color: #B0A59E;">Jika Anda tidak meminta email ini, akun Anda tetap aman dan Anda dapat mengabaikan email ini.<br>&copy; 2026 Satu Bon &middot; Hak Cipta Dilindungi</p></td></tr></table></td></tr></table></body></html>`;
  },

  /**
   * Mengirim email keamanan via Provider Eksternal Transaksional (Resend/Brevo via UrlFetchApp)
   * untuk bypass batas 100 email/hari GmailApp di skala publik, dengan fallback ke GmailApp/MailApp.
   */
  _sendViaExternalProvider(to, subject, plainBody, htmlBody) {
    if (typeof PropertiesService === 'undefined' || typeof UrlFetchApp === 'undefined') return null;
    try {
      const props = PropertiesService.getScriptProperties();
      const pMap = (typeof CONFIG !== 'undefined' && CONFIG.PROPERTIES) ? CONFIG.PROPERTIES : {};
      const provider = String(props.getProperty(pMap.EMAIL_PROVIDER || 'SATU_BON_EMAIL_PROVIDER') || '').trim().toUpperCase();
      const apiKey = String(props.getProperty(pMap.EMAIL_API_KEY || 'SATU_BON_EMAIL_API_KEY') || '').trim();
      const fromAddr = String(props.getProperty(pMap.EMAIL_FROM || 'SATU_BON_EMAIL_FROM') || 'Satu Bon <no-reply@satubon.app>').trim();
      if (!apiKey || !provider || provider === 'GMAIL') return null;

      if (provider === 'RESEND') {
        const res = UrlFetchApp.fetch('https://api.resend.com/emails', {
          method: 'post',
          contentType: 'application/json',
          headers: { Authorization: 'Bearer ' + apiKey },
          payload: JSON.stringify({ from: fromAddr, to: [to], subject: subject, text: plainBody, html: htmlBody }),
          muteHttpExceptions: true
        });
        const code = res.getResponseCode();
        if (code >= 200 && code < 300) return { sent: true, provider: 'RESEND' };
        Logger.log('⚠️ [Email] Resend gagal (' + code + '): ' + res.getContentText());
      } else if (provider === 'BREVO') {
        const emailMatch = fromAddr.match(/<([^>]+)>/);
        const senderEmail = emailMatch ? emailMatch[1] : fromAddr;
        const senderName = emailMatch ? fromAddr.replace(/<[^>]+>/, '').trim() || 'Satu Bon' : 'Satu Bon';
        const res = UrlFetchApp.fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'post',
          contentType: 'application/json',
          headers: { 'api-key': apiKey },
          payload: JSON.stringify({
            sender: { name: senderName, email: senderEmail },
            to: [{ email: to }],
            subject: subject,
            textContent: plainBody,
            htmlContent: htmlBody
          }),
          muteHttpExceptions: true
        });
        const code = res.getResponseCode();
        if (code >= 200 && code < 300) return { sent: true, provider: 'BREVO' };
        Logger.log('⚠️ [Email] Brevo gagal (' + code + '): ' + res.getContentText());
      }
    } catch (extErr) {
      Logger.log('⚠️ [Email] Provider eksternal error: ' + extErr.message);
    }
    return null;
  },

  /**
   * Mengirim email keamanan (OTP Verifikasi / Reset Kata Sandi)
   * Prioritas 1: Transactional Email API (Resend/Brevo) jika dikonfigurasi (skala publik)
   * Prioritas 2: GmailApp (akun resmi Google)
   * Prioritas 3: MailApp fallback
   */
  sendSecurityEmail(to, subject, title, code, description) {
    const cleanTo = this.normalizeEmail(to);
    const senderName = 'Satu Bon';
    const plainBody = `Halo,\n\n${description}\n\nKode Verifikasi Anda: ${code}\n\nKode ini berlaku selama 10 menit. Demi keamanan akun Anda, jangan bagikan kode ini kepada siapa pun.\n\nPesan ini dikirim otomatis oleh sistem Satu Bon (Aplikasi Pencatat & Split Bon).\nJika Anda tidak merasa melakukan permintaan ini, abaikan email ini dengan aman.\n\nSalam,\nTim Satu Bon`;
    const htmlBody = this.renderEmailHtml(title, code, description);

    let sent = false;
    let providerUsed = '';

    // Prioritas 1: Transactional Email Provider (Resend / Brevo)
    const extResult = this._sendViaExternalProvider(cleanTo, subject, plainBody, htmlBody);
    if (extResult && extResult.sent) {
      sent = true;
      providerUsed = extResult.provider;
      Logger.log('✅ [Email] Berhasil terkirim via ' + providerUsed + ' ke: ' + cleanTo);
    }

    // Prioritas 2: GmailApp (Mengirim melalui akun Gmail resmi deployer dengan validasi DKIM/SPF asli)
    if (!sent && typeof GmailApp !== 'undefined') {
      try {
        GmailApp.sendEmail(cleanTo, subject, plainBody, {
          name: senderName,
          htmlBody: htmlBody
        });
        sent = true;
        providerUsed = 'GMAIL';
        Logger.log('✅ [Email] Berhasil terkirim via GmailApp ke: ' + cleanTo);
      } catch (gmailErr) {
        Logger.log('⚠️ [Email] GmailApp gagal (' + gmailErr.message + '), beralih ke MailApp...');
      }
    }

    // Prioritas 3 (Fallback): MailApp jika GmailApp belum diizinkan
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
        providerUsed = 'MAILAPP';
        Logger.log('✅ [Email] Berhasil terkirim via MailApp ke: ' + cleanTo);
      } catch (mailErr) {
        Logger.log('❌ [Email] Gagal mengirim via MailApp: ' + mailErr.message);
        throw new Error('Gagal mengirim email verifikasi: ' + mailErr.message);
      }
    }

    return { sent, email: cleanTo, provider: providerUsed };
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
    const restrictKey = (typeof CONFIG !== 'undefined' && CONFIG.PROPERTIES && CONFIG.PROPERTIES.RESTRICT_GMAIL_ONLY) || 'SATU_BON_RESTRICT_GMAIL_ONLY';
    const restrictGmail = (typeof PropertiesService !== 'undefined')
      ? String(PropertiesService.getScriptProperties().getProperty(restrictKey) || '').trim().toLowerCase() === 'true'
      : false;
    if (restrictGmail && !cleanEmail.endsWith('@gmail.com')) {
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
    this._checkGlobalOtpQuota();

    const randomHex = Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    const code = String(parseInt(randomHex, 16) % 1000000).padStart(6, '0');
    const pending = {
      email: cleanEmail,
      username: cleanUsername,
      groupName: cleanGroup,
      passwordHash: this.hashPasswordV2(String(password)),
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
    this._checkGlobalOtpQuota();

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
    const newPasswordHash = this.hashPasswordV2(String(newPassword));
    const now = Database.getCurrentTimestamp();

    Database.updateRowById(CONFIG.TABLES.USERS.name, 'user_id', user.user_id, {
      password_hash: newPasswordHash,
      updated_at: now
    });

    // Cabut seluruh sesi lama sebelum menerbitkan sesi baru
    this.revokeUserSessions(user.user_id);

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
    return (typeof Database !== 'undefined' && typeof Database.withWriteLock === 'function')
      ? Database.withWriteLock(createAccount)
      : createAccount();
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
    const rawId = String(identifier || '').trim().replace(/^@+/, '');
    if (!rawId) {
      throw new Error('Username/email dan password wajib diisi');
    }

    // Brute-force protection: maks 5x gagal login per identifier dalam 15 menit
    // Key tetap lowercase agar tidak bisa dibypass dengan variasi kapitalisasi
    const rateKey = 'login_fail_' + this._computeSha256(rawId.toLowerCase()).slice(0, 24);
    let cache = null;
    try {
      if (typeof CacheService !== 'undefined') {
        cache = CacheService.getScriptCache();
        const failCount = Number(cache.get(rateKey) || 0);
        if (failCount >= 5) {
          throw new Error('Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.');
        }
      }
    } catch (rateErr) {
      if (rateErr && rateErr.message && rateErr.message.includes('Terlalu banyak')) throw rateErr;
    }

    const recordLoginFailure = () => {
      try {
        if (cache) {
          const prev = Number(cache.get(rateKey) || 0);
          cache.put(rateKey, String(prev + 1), 900);
        }
      } catch (e) {}
    };

    const allUsers = Database.queryRows(CONFIG.TABLES.USERS.name, () => true);
    // Pencocokan Case-Sensitive pada email & username
    let users = allUsers.filter(u =>
      String(u.email || '').trim() === rawId ||
      (u.username && String(u.username).trim() === rawId)
    );

    // Fallback untuk akun lama yang belum punya kolom username: cocokkan bagian depan email (case-sensitive) jika unik
    if (users.length === 0 && !rawId.includes('@')) {
      const prefixMatches = allUsers.filter(u =>
        !u.username && String(u.email || '').trim().split('@')[0] === rawId
      );
      if (prefixMatches.length === 1) {
        users = prefixMatches;
      }
    }

    if (users.length === 0) {
      recordLoginFailure();
      throw new Error('Email atau password salah');
    }

    const user = users[0];
    if (user.status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akun Anda dinonaktifkan atau ditangguhkan');
    }

    const verification = this.verifyPassword(password, user.password_hash);
    if (!verification.valid) {
      recordLoginFailure();
      throw new Error('Email atau password salah');
    }

    // Migrasi transparan: upgrade akun lama (V0/V1) ke hash V2 (per-user salted + 1.000 iterasi) saat login sukses
    if (verification.needsUpgrade) {
      try {
        const upgradedHash = this.hashPasswordV2(password);
        Database.updateRowById(CONFIG.TABLES.USERS.name, 'user_id', user.user_id, {
          password_hash: upgradedHash,
          updated_at: Database.getCurrentTimestamp()
        });
        user.password_hash = upgradedHash;
      } catch (e) {}
    }

    try { if (cache) cache.remove(rateKey); } catch (e) {}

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
   * Daftar nama kelompok unik untuk dropdown Registrasi & Edit Profil.
   * Aktif secara default; dapat dimatikan bila ScriptProperty SATU_BON_ALLOW_PUBLIC_GROUP_LISTING disetel 'false'.
   * @returns {Array<string>}
   */
  getPublicGroups() {
    const allowKey = (typeof CONFIG !== 'undefined' && CONFIG.PROPERTIES && CONFIG.PROPERTIES.ALLOW_PUBLIC_GROUP_LISTING) || 'SATU_BON_ALLOW_PUBLIC_GROUP_LISTING';
    const rawFlag = (typeof PropertiesService !== 'undefined')
      ? String(PropertiesService.getScriptProperties().getProperty(allowKey) || '').trim().toLowerCase()
      : '';
    if (rawFlag === 'false') {
      return [];
    }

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

    // Read-only fallback dari kolom USERS.group_name tanpa operasi tulis di endpoint publik
    const users = Database.queryRows(CONFIG.TABLES.USERS.name, () => true);
    users.forEach(u => {
      if (u.status === CONFIG.USER_STATUS.SUSPENDED) return;
      const g = String(u.group_name || '').trim();
      if (g) {
        const key = g.toLowerCase();
        if (!map[key]) {
          map[key] = g;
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
    return (typeof Database !== 'undefined' && typeof Database.withWriteLock === 'function')
      ? Database.withWriteLock(createAccount)
      : createAccount();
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
    // Pastikan iat selalu > sess_revoked agar token baru pasca-reset tidak tercabut di milidetik yang sama
    const prevRevoked = Number(cache.get('sess_revoked:' + userId) || 0);
    const nowMs = Math.max(Date.now(), prevRevoked + 1);
    cache.put(token, userId, 21600);
    cache.put(token + ':iat', String(nowMs), 21600);
    return token;
  },

  /**
   * Verifikasi token sesi (termasuk pemeriksaan revokasi sesi pasca reset sandi / suspend)
   * @param {string} sessionToken
   * @returns {Object} User terverifikasi
   */
  verifySession(sessionToken) {
    if (!sessionToken) throw new Error('Sesi belum login atau token hilang');

    const cache = CacheService.getScriptCache();
    let userId = cache.get(sessionToken);

    if (!userId) {
      throw new Error('Sesi telah berakhir. Silakan login kembali.');
    }

    const revokedAt = Number(cache.get('sess_revoked:' + userId) || 0);
    if (revokedAt > 0) {
      const issuedAt = Number(cache.get(sessionToken + ':iat') || 0);
      if (issuedAt <= revokedAt) {
        try {
          cache.remove(sessionToken);
          cache.remove(sessionToken + ':iat');
        } catch (e) {}
        throw new Error('Sesi telah dicabut karena perubahan keamanan akun. Silakan login kembali.');
      }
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
        cache.remove(sessionToken + ':iat');
      } catch (e) {
        Logger.log('Logout cache notice: ' + e.message);
      }
    }
    return { success: true };
  },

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
    // Cabut semua perangkat PIN lama milik userId ini
    this._revokeAllDeviceCredentialsForUser('QUICK_PIN', userId, 'PIN_CRED_');

    const pinToken = 'pin_' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const key = this._quickPinPropKey(cleanDev);
    const record = {
      userId: userId,
      pinHash: this.hashPassword(cleanDev + ':' + cleanPin + ':' + pinToken),
      tokenHash: this.hashPassword(cleanDev + ':' + pinToken),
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
    const expectedTokHash = this.hashPassword(cleanDev + ':' + cleanTok);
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
    const expectedTokHash = this.hashPassword(cleanDev + ':' + cleanTok);
    if (!record || !record.userId || record.tokenHash !== expectedTokHash) {
      throw new Error('Token perangkat PIN tidak valid.');
    }
    const expectedPinHash = this.hashPassword(cleanDev + ':' + cleanPin + ':' + cleanTok);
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
    // Kebijakan 1 perangkat aktif per akun: cabut semua perangkat biometrik lama milik userId ini
    this._revokeAllDeviceCredentialsForUser('BIOMETRIC', userId, 'BIO_CRED_');

    const biometricToken = 'bio_' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const key = this._biometricPropKey(cleanCred);
    const record = {
      userId: userId,
      tokenHash: this.hashPassword(cleanCred + ':' + biometricToken),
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
    const expectedHash = this.hashPassword(cleanCred + ':' + cleanToken);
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
    const bioRateKey = 'bio_fail_' + this._computeSha256(cleanCred).slice(0, 24);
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
    const expectedHash = this.hashPassword(cleanCred + ':' + cleanToken);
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
    const rec = this._readDeviceCredential(key);
    if (!rec || rec.userId === userId) {
      this._deleteDeviceCredential(key);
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
