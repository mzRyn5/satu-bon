/**
 * Code.js — Entrypoint & Router Web App Satu Bon
 * Bertindak sebagai thin facade/controller. Tidak ada logika bisnis langsung di sini.
 */

/**
 * HTTP GET Entrypoint
 * @param {GoogleAppsScript.Events.DoGet} e
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet(e) {
  return HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setTitle('Satu Bon v1.0 — Split Bon Cepat & Transparan')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * HTTP POST Entrypoint — Melayani panggilan API eksternal (termasuk proxy dev localhost)
 * @param {GoogleAppsScript.Events.DoPost} e
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action;
    const payload = body.payload || {};
    const token = body.token || '';

    // Set context environment HANYA jika menyertakan shared secret yang valid dari ScriptProperties
    // Mencegah environment injection dari klien publik ke endpoint produksi
    const requestedEnv = body.env || (payload && payload._env);
    if (requestedEnv === 'DEV' || requestedEnv === 'PROD') {
      const configuredSecret = (typeof PropertiesService !== 'undefined')
        ? String(PropertiesService.getScriptProperties().getProperty(CONFIG.PROPERTIES.ENV_PROXY_SECRET) || '').trim()
        : '';
      const providedSecret = String(body.envSecret || (payload && payload._envSecret) || '').trim();
      if (configuredSecret && providedSecret && providedSecret === configuredSecret) {
        Database.setRequestEnvironment(requestedEnv);
      }
    }

    const response = apiHandler(action, payload, token);
    return ContentService.createTextOutput(JSON.stringify(response))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    Logger.log('doPost Error: ' + err.message);
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Helper untuk menyisipkan modul partial HTML/CSS/JS
 * @param {string} filename
 * @returns {string}
 */
function include(filename) {
  try {
    return HtmlService.createTemplateFromFile(filename).evaluate().getContent();
  } catch (e) {
    return HtmlService.createHtmlOutputFromFile(filename).getContent();
  }
}

/**
 * Router API Terpusat yang dipanggil dari frontend via `google.script.run`
 * @param {string} action
 * @param {Object} payload
 * @param {string} sessionToken
 * @returns {Object} { success: boolean, data?: any, error?: string }
 */
function apiHandler(action, payload, sessionToken) {
  const _reqStartMs = Date.now();
  try {
    if (typeof Database !== 'undefined' && typeof Database.clearMemoryCache === 'function') {
      Database.clearMemoryCache();
    }
    payload = payload || {};
    let result = null;

    // Aksi Publik (tanpa token sesi)
    if (action === 'getPublicGroups') {
      result = AuthService.getPublicGroups();
      return { success: true, data: result };
    }
    if (action === 'checkUsernameAvailability') {
      result = AuthService.checkUsernameAvailability(payload.username, payload.displayName);
      return { success: true, data: result };
    }
    if (action === 'beginRegistration') {
      result = AuthService.beginRegistration(payload.email, payload.password, payload.displayName, payload.username, payload.groupName);
      return { success: true, data: result };
    }
    if (action === 'verifyRegistration') {
      result = AuthService.verifyRegistration(payload.email, payload.code);
      return { success: true, data: result };
    }
    if (action === 'login') {
      result = AuthService.login(payload.identifier || payload.email, payload.password);
      return { success: true, data: result };
    }
    if (action === 'loginWithBiometric') {
      result = AuthService.loginWithBiometric(payload.credentialId, payload.biometricToken);
      return { success: true, data: result };
    }
    if (action === 'loginWithQuickPin') {
      result = AuthService.loginWithQuickPin(payload.deviceId, payload.pin, payload.pinToken);
      return { success: true, data: result };
    }
    if (action === 'beginPasswordReset') {
      result = AuthService.beginPasswordReset(payload.email);
      return { success: true, data: result };
    }
    if (action === 'verifyAndResetPassword') {
      result = AuthService.verifyAndResetPassword(payload.email, payload.code, payload.newPassword);
      return { success: true, data: result };
    }
    if (action === 'logout') {
      result = AuthService.logout(sessionToken);
      return { success: true, data: result };
    }
    if (action === 'loginWithGoogle' || action === 'signupWithGoogle' || action === 'loginWithActiveGoogleUser') {
      return { success: false, error: 'Login dan pendaftaran dengan Google sementara dinonaktifkan. Gunakan email dan password.' };
    }
    if (action === 'getGoogleClientId') {
      result = AuthService.getGoogleClientId();
      return { success: true, data: result };
    }
    if (action === 'getGoogleAuthStatus') {
      result = AuthService.getGoogleAuthStatus();
      return { success: true, data: result };
    }

    // Fast-path khusus scanReceiptOCR: verifikasi sesi & revokasi langsung via CacheService tanpa membuka Google Sheets
    if (action === 'scanReceiptOCR' && sessionToken && typeof CacheService !== 'undefined') {
      const cachedUid = CacheService.getScriptCache().get(sessionToken);
      if (cachedUid) {
        const scriptCache = CacheService.getScriptCache();
        const revokedAt = Number(scriptCache.get('sess_revoked:' + cachedUid) || 0);
        const issuedAt = Number(scriptCache.get(sessionToken + ':iat') || 0);
        if (revokedAt > 0 && issuedAt <= revokedAt) {
          try {
            scriptCache.remove(sessionToken);
            scriptCache.remove(sessionToken + ':iat');
          } catch (e) {}
          throw new Error('Sesi telah dicabut karena perubahan keamanan akun. Silakan login kembali.');
        }
        const ocrResult = ExpenseService.scanReceiptOCR(cachedUid, payload);
        return { success: true, data: JSON.parse(JSON.stringify(ocrResult)) };
      }
    }

    // Aksi Terproteksi (wajib verifikasi session token)
    const currentUser = AuthService.verifySession(sessionToken);
    const userId = currentUser.user_id;

    switch (action) {
      // --- Auth & Profile ---
      case 'verifySession':
        result = currentUser;
        break;
      case 'updateProfile':
        result = AuthService.updateProfile(userId, payload);
        break;
      case 'changeTemporaryPassword':
        result = AuthService.changeTemporaryPassword(userId, payload.newPassword);
        break;
      case 'registerBiometricDevice':
        result = AuthService.registerBiometricDevice(userId, payload.credentialId);
        break;
      case 'checkBiometricDevice':
        result = AuthService.checkBiometricDevice(userId, payload.credentialId, payload.biometricToken);
        break;
      case 'revokeBiometricDevice':
        result = AuthService.revokeBiometricDevice(userId, payload.credentialId);
        break;
      case 'registerQuickPin':
        result = AuthService.registerQuickPin(userId, payload.pin, payload.deviceId);
        break;
      case 'checkQuickPinDevice':
        result = AuthService.checkQuickPinDevice(userId, payload.deviceId, payload.pinToken);
        break;
      case 'revokeQuickPinDevice':
        result = AuthService.revokeQuickPinDevice(userId, payload.deviceId);
        break;
      case 'getAllUsersForPicker': {
        const isSuperAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;
        const myGroups = AuthService.parseGroupNames(currentUser.group_name);
        result = Database.getTableRows(CONFIG.TABLES.USERS.name)
          .filter(u => {
            if (u.status === CONFIG.USER_STATUS.SUSPENDED) return false;
            if (u.user_id === userId) return true;
            if (u.role === CONFIG.ROLES.SUPER_ADMIN) return false;
            // Super Admin tanpa kelompok dapat melihat seluruh pengguna aktif; user biasa melihat teman dari semua kelompoknya
            if (isSuperAdmin && myGroups.length === 0) return true;
            if (myGroups.length === 0) return false;
            return AuthService.hasSharedGroup(myGroups, u.group_name);
          })
          .map(u => ({
            user_id: u.user_id,
            display_name: u.display_name,
            username: u.username || '',
            group_name: u.group_name || ''
          }));
        break;
      }
      case 'getBankAccounts':
        result = AuthService.getBankAccounts(payload.targetUserId || userId, userId);
        break;
      case 'addBankAccount':
        result = AuthService.addBankAccount(userId, payload);
        break;
      case 'updateBankAccount':
        result = AuthService.updateBankAccount(userId, payload.bankAccountId || payload.bank_account_id, payload);
        break;
      case 'deleteBankAccount':
        result = AuthService.deleteBankAccount(userId, payload.bankAccountId);
        break;

      // --- V2 Direct Split & User Hub ---
      case 'getHomeDashboardData':
        result = ExpenseService.getHomeDashboardData(userId);
        break;
      case 'getUserExpenses':
        result = ExpenseService.getUserExpenses(userId);
        break;
      case 'getUnpaidRecommendations':
        result = ExpenseService.getUnpaidRecommendations(userId);
        break;
      case 'getUserOverallBalances':
        result = BalanceService.getUserOverallBalances(userId);
        break;

      // --- Expenses & Splits (Direct P2P Workspace) ---
      case 'getExpenseDetail':
        result = ExpenseService.getExpenseDetail(payload.expenseId, userId);
        break;
      case 'createExpense':
        result = ExpenseService.createExpense(userId, payload);
        break;
      case 'updateExpense':
        result = ExpenseService.updateExpense(userId, payload.expenseId, payload);
        break;
      case 'cancelExpense':
        result = ExpenseService.cancelExpense(userId, payload.expenseId);
        break;
      case 'toggleParticipantPayment':
        result = ExpenseService.toggleParticipantPayment(userId, payload.expenseId, payload.participantUserId, payload.isPaid);
        break;
      case 'scanReceiptOCR':
        result = ExpenseService.scanReceiptOCR(userId, payload);
        break;
      case 'getGeminiConfigStatus': {
        const props = PropertiesService.getScriptProperties();
        result = {
          configured: Boolean(props.getProperty(CONFIG.PROPERTIES.GEMINI_API_KEY)),
          model: String(props.getProperty(CONFIG.PROPERTIES.GEMINI_MODEL) || '').trim() || 'gemini-3.5-flash-lite'
        };
        break;
      }

      // --- Reimbursements ---
      case 'confirmPayment':
        result = ReimbursementService.confirmPayment(userId, payload.reimbursementId, payload.fileData);
        break;
      case 'getPaymentProof':
        result = ReimbursementService.getPaymentProof(userId, payload.reimbursementId);
        break;

      // --- Export (Ekspor PDF & Excel Khusus Super Admin) ---
      case 'generatePdfReport':
        AdminService.validateSuperAdmin(userId);
        result = ExportService.generatePdfReport(userId, payload);
        break;
      case 'generateExcelReport':
        AdminService.validateSuperAdmin(userId);
        result = ExportService.generateExcelReport(userId, payload);
        break;
      case 'generateCsvReport':
        AdminService.validateSuperAdmin(userId);
        result = ExportService.generateCsvReport(payload.groupId, userId);
        break;

      // --- Super Admin ---
      case 'getAdminDashboardStats':
        result = AdminService.getAdminDashboardStats(userId);
        break;
      case 'getAllUsers':
        result = AdminService.getAllUsers(userId);
        break;
      case 'createUser':
        result = AdminService.createUser(userId, payload);
        break;
      case 'updateUser':
        result = AdminService.updateUser(userId, payload.targetUserId, payload.data);
        break;
      case 'updateUserRole':
        result = AdminService.updateUserRole(userId, payload.targetUserId, payload.newRole);
        break;
      case 'updateUserStatus':
        result = AdminService.updateUserStatus(userId, payload.targetUserId, payload.newStatus);
        break;
      case 'deleteUser':
        result = AdminService.deleteUser(userId, payload.targetUserId);
        break;
      case 'resetUserTemporaryPassword':
        AdminService.validateSuperAdmin(userId);
        result = AdminService.resetUserTemporaryPassword(userId, payload.targetUserId);
        break;
      case 'getAdminTableData':
        result = AdminService.getTableData(userId, payload.tableName);
        break;
      case 'insertAdminTableRow':
        result = AdminService.insertTableRow(userId, payload.tableName, payload.rowData);
        break;
      case 'updateAdminTableRow':
        result = AdminService.updateTableRow(userId, payload.tableName, payload.idColumn, payload.idValue, payload.rowData);
        break;
      case 'deleteAdminTableRow':
        result = AdminService.deleteTableRow(userId, payload.tableName, payload.idColumn, payload.idValue);
        break;
      case 'adminResetTable':
        result = AdminService.resetTableData(userId, payload.tableName);
        break;
      case 'cleanupUnusedGroups':
        result = AdminService.cleanupUnusedGroups(userId);
        break;
      case 'getAuditLogs':
        result = AdminService.getAuditLogs(userId, payload.limit);
        break;
      case 'cleanDatabaseKeepSuperAdmin':
        AdminService.validateSuperAdmin(userId);
        result = Database.cleanDatabaseKeepSuperAdmin();
        break;
      case 'saveGoogleClientId':
        result = AuthService.saveGoogleClientId(userId, payload.clientId);
        break;
      case 'setGeminiApiKey': {
        AdminService.validateSuperAdmin(userId);
        const props = PropertiesService.getScriptProperties();
        const rawKey = String(payload.apiKey || '').trim();
        const rawModel = String(payload.model || '').trim();
        const existingKey = props.getProperty(CONFIG.PROPERTIES.GEMINI_API_KEY);
        if (!rawKey && !existingKey) {
          throw new Error('Masukkan Gemini API Key yang valid terlebih dahulu.');
        }
        if (rawKey) {
          props.setProperty(CONFIG.PROPERTIES.GEMINI_API_KEY, rawKey);
        }
        if (payload.model !== undefined) {
          if (rawModel) {
            props.setProperty(CONFIG.PROPERTIES.GEMINI_MODEL, rawModel);
          } else {
            props.deleteProperty(CONFIG.PROPERTIES.GEMINI_MODEL);
          }
        }
        try {
          Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
            audit_id: Database.generateUUID(),
            actor_user_id: userId,
            action: 'SET_GEMINI_CONFIG',
            entity_type: 'SYSTEM',
            entity_id: 'GEMINI_OCR',
            before_json: '',
            after_json: JSON.stringify({ keyUpdated: Boolean(rawKey), model: rawModel || 'gemini-3.5-flash-lite' }),
            created_at: Database.getCurrentTimestamp()
          });
        } catch (auditErr) {}
        result = {
          success: true,
          configured: Boolean(props.getProperty(CONFIG.PROPERTIES.GEMINI_API_KEY)),
          model: String(props.getProperty(CONFIG.PROPERTIES.GEMINI_MODEL) || '').trim() || 'gemini-3.5-flash-lite'
        };
        break;
      }
      case 'testGeminiApiKey':
        AdminService.validateSuperAdmin(userId);
        result = ExpenseService.testGeminiConnection();
        break;
      case 'getSystemHealth': {
        AdminService.validateSuperAdmin(userId);
        const props = PropertiesService.getScriptProperties();
        const tableRowCounts = {};
        Object.keys(CONFIG.TABLES).forEach(k => {
          const tName = CONFIG.TABLES[k].name;
          try {
            tableRowCounts[tName] = Database.getTableRows(tName).length;
          } catch (e) {
            tableRowCounts[tName] = -1;
          }
        });
        let remainingEmailQuota = null;
        try {
          if (typeof MailApp !== 'undefined' && typeof MailApp.getRemainingDailyQuota === 'function') {
            remainingEmailQuota = MailApp.getRemainingDailyQuota();
          }
        } catch (e) {}
        result = {
          status: 'HEALTHY',
          version: CONFIG.VERSION,
          environment: Database.getEnvironment(),
          tableRowCounts: tableRowCounts,
          remainingDailyEmailQuota: remainingEmailQuota,
          geminiConfigured: Boolean(props.getProperty(CONFIG.PROPERTIES.GEMINI_API_KEY)),
          dynamicSaltConfigured: Boolean(props.getProperty(CONFIG.PROPERTIES.SALT)),
          timestamp: Database.getCurrentTimestamp(),
          latencyMs: Date.now() - _reqStartMs
        };
        break;
      }

      default:
        throw new Error(`Aksi API tidak dikenal: '${action}'`);
    }

    const _durationMs = Date.now() - _reqStartMs;
    if (_durationMs > 2000) {
      Logger.log(JSON.stringify({ level: 'WARN', event: 'SLOW_RPC', action: action, userId: userId, durationMs: _durationMs }));
    }
    return { success: true, data: JSON.parse(JSON.stringify(result !== undefined ? result : null)) };
  } catch (error) {
    const rawMsg = (error && error.message) ? String(error.message) : 'Terjadi kesalahan sistem';
    Logger.log(JSON.stringify({
      level: 'ERROR',
      event: 'API_ERROR',
      action: action,
      durationMs: Date.now() - _reqStartMs,
      message: rawMsg
    }));
    // Cegah kebocoran ID internal Spreadsheet / GCP / stack trace ke klien
    const safeMsg = /Spreadsheet ID|googleapis\.com|Exception:|ScriptError/i.test(rawMsg)
      ? 'Terjadi kesalahan internal server. Silakan coba lagi beberapa saat.'
      : rawMsg;
    return { success: false, error: safeMsg };
  }
}

/**
 * Utilitas Setup Pemisahan Penuh Lingkungan Dev & Prod di Google Drive
 * 1. Menamai spreadsheet dev: 'Satu Bon — Database Dev' & folder 'Bukti Transaksi (Dev)'
 * 2. Menyiapkan spreadsheet prod: 'Satu Bon — Database Prod' & folder 'Bukti Transaksi (Prod)'
 * 3. Menyatukan semuanya di dalam folder root Google Drive 'Satu Bon'
 */
function runSetupCompleteDevAndProdEnvironments() {
  Logger.log('=== MEMULAI SETUP LENGKAP ENVIRONMENT DEV & PROD ===');
  const res = Database.ensureCompleteDevAndProdSetup();
  Logger.log('✅ Dev DB: ' + res.devSpreadsheetUrl);
  if (res.devProofsFolderUrl) {
    Logger.log('✅ Dev Bukti: ' + res.devProofsFolderUrl);
  } else {
    Logger.log('⚠️ Dev Bukti: Tertunda (Google Drive API belum aktif di GCP)');
  }
  Logger.log('✅ Prod DB: ' + res.prodSpreadsheetUrl);
  if (res.prodProofsFolderUrl) {
    Logger.log('✅ Prod Bukti: ' + res.prodProofsFolderUrl);
  } else {
    Logger.log('⚠️ Prod Bukti: Tertunda (Google Drive API belum aktif di GCP)');
  }
  if (res.rootFolderUrl) {
    Logger.log('📁 Root Folder: ' + res.rootFolderUrl);
  } else {
    Logger.log('⚠️ PERHATIAN GOOGLE DRIVE API:');
    Logger.log(res.driveNotice);
  }
  Logger.log('🎉 Setup Lingkungan Selesai!');
  return res;
}
function runSetupCompleteDevAndProdEnvironments_() {
  return runSetupCompleteDevAndProdEnvironments();
}

/**
 * Utilitas Konsolidasi Drive ke Satu Folder 'Satu Bon'
 * Jalankan fungsi ini dari menu editor script.google.com untuk memindahkan script,
 * spreadsheet database, dan subfolder bukti transaksi ke dalam satu folder 'Satu Bon'.
 */
function runConsolidateDriveFiles_() {
  Logger.log('=== MEMULAI KONSOLIDASI FOLDER GOOGLE DRIVE ===');
  const res = Database.consolidateDriveFiles();
  Logger.log('✅ Folder Root: ' + res.rootFolderName + ' (' + res.rootFolderUrl + ')');
  Logger.log('✅ Spreadsheet ID: ' + res.spreadsheetId);
  Logger.log('✅ Subfolder Bukti Transaksi ID: ' + res.proofsFolderId);
  Logger.log('✅ Script Dipindahkan: ' + res.scriptMoved);
  Logger.log('🎉 Seluruh resource berhasil disatukan di dalam folder Satu Bon!');
  return res;
}

/** Provisioning database production satu kali. Jalankan manual dari Apps Script editor. */
function runInitializeProductionDatabase_() {
  Logger.log('=== MEMULAI SETUP DATABASE PRODUCTION ===');
  const result = Database.initializeProductionDatabase();
  Logger.log('Setup production selesai. Spreadsheet: ' + result.spreadsheetUrl);
  Logger.log('Spreadsheet ID: ' + result.spreadsheetId);
  return result;
}

/**
 * Utilitas Inisialisasi & Perampingan Database Google Sheets untuk database yang sudah dikonfigurasi.
 * Menyiapkan 6 tabel inti dan menghapus tab-tab lama yang tidak terpakai lagi.
 */
function runSetupDatabase_() {
  Logger.log('=== MEMULAI SETUP DATABASE (6 TABEL INTI) ===');
  const res = Database.setupDatabase();
  Logger.log('Setup selesai. Spreadsheet ID: ' + res.spreadsheetId);
  return res;
}

/**
 * Utilitas Pembersihan Database Google Sheets
 * Aksi web hanya dapat dijalankan setelah sesi Super Admin diverifikasi.
 */
function runCleanDatabaseKeepSuperAdmin_() {
  Logger.log('=== MEMULAI PEMBERSIHAN DATABASE (HANYA SUPER ADMIN) ===');
  const res = Database.cleanDatabaseKeepSuperAdmin();
  Logger.log(res.message);
  Logger.log('Tab yang dibersihkan: ' + res.cleanedTabs.join(', '));
}

/**
 * Test Runner Diagnostik Backend
 * Dapat dipilih dan dijalankan langsung di editor script.google.com
 */
function runBackendDiagnostics_() {
  Logger.log('=== MEMULAI DIAGNOSTIK BACKEND SATU BON ===');
  
  // 1. Uji Database & Spreadsheet
  try {
    const dbStatus = Database.setupDatabase();
    Logger.log('✅ [DATABASE] Spreadsheet terhubung: ' + dbStatus.spreadsheetUrl);
  } catch (e) {
    Logger.log('❌ [DATABASE] Gagal akses Spreadsheet: ' + e.message);
  }

  // 2. Uji Google Drive
  try {
    const folder = Database.getDriveFolder();
    Logger.log('✅ [STORAGE] Folder Drive terhubung: ' + folder.getName() + ' (ID: ' + folder.getId() + ')');
  } catch (e) {
    Logger.log('❌ [STORAGE] Gagal akses Drive: ' + e.message);
  }

  // 3. Uji Autentikasi Pengguna
  try {
    const users = Database.getTableRows(CONFIG.TABLES.USERS.name);
    Logger.log('✅ [AUTH] Tabel USERS berisi ' + users.length + ' akun terdaftar.');
  } catch (e) {
    Logger.log('❌ [AUTH] Gagal membaca USERS: ' + e.message);
  }

  // 4. Uji MathParser
  try {
    const split = MathParser.calculateRatioSplit(180000, [
      { user_id: 'rani', weight: 2 },
      { user_id: 'citra', weight: 1 },
      { user_id: 'dimas', weight: 1 }
    ], 'rani');
    const valid = split[0].share_amount === 90000 && split[1].share_amount === 45000;
    Logger.log(valid ? '✅ [MATH] MathParser split rasio 2:1:1 presisi.' : '❌ [MATH] MathParser hasil tidak cocok.');
  } catch (e) {
    Logger.log('❌ [MATH] Gagal evaluasi MathParser: ' + e.message);
  }

  Logger.log('=== DIAGNOSTIK SELESAI ===');
}

/**
 * Trigger Harian Backup Otomatis Spreadsheet Production ke Drive/Satu Bon/Backups (Rotasi 7 Hari)
 * Pasang di menu Triggers Apps Script (Time-driven -> Day timer -> 02:00-03:00 WIB)
 * Catatan: Fungsi publik tanpa akhiran '_' agar tampil di dropdown Triggers GAS Editor.
 */
function runBackupProductionSpreadsheet() {
  return runBackupProductionSpreadsheet_();
}
function runBackupProductionSpreadsheet_() {
  Logger.log('=== MEMULAI BACKUP OTOMATIS SPREADSHEET PRODUCTION ===');
  const res = Database.backupProductionSpreadsheet(7);
  Logger.log(JSON.stringify({ level: 'INFO', event: 'PROD_BACKUP_COMPLETE', result: res }));
  return res;
}

/**
 * Trigger Mingguan Pruning AUDIT_LOGS (mempertahankan 2.000 baris log terbaru agar performa tetap cepat)
 * Catatan: Fungsi publik tanpa akhiran '_' agar tampil di dropdown Triggers GAS Editor.
 */
function runPruneAuditLogs() {
  return runPruneAuditLogs_();
}
function runPruneAuditLogs_() {
  Logger.log('=== MEMULAI PRUNING AUDIT_LOGS ===');
  const res = Database.pruneAuditLogs(2000);
  Logger.log(JSON.stringify({ level: 'INFO', event: 'AUDIT_PRUNE_COMPLETE', result: res }));
  return res;
}

/**
 * Utilitas Pengujian Pengiriman Email Keamanan (Langsung dari Editor GAS)
 * Menguji apakah GmailApp berhasil mengirim email langsung ke Inbox.
 */
function testSendSecurityEmail_(targetEmail) {
  const email = targetEmail || Session.getActiveUser().getEmail();
  Logger.log('=== MEMULAI TEST PENGIRIMAN EMAIL KEAMANAN ===');
  Logger.log('Tujuan: ' + email);
  
  const testCode = '882194';
  const subject = `[Satu Bon] Tes Kode Keamanan Akun: ${testCode}`;
  
  try {
    const res = AuthService.sendSecurityEmail(
      email,
      subject,
      'Verifikasi Akun Baru (Uji Coba)',
      testCode,
      'Ini adalah uji coba pengiriman email keamanan dari sistem Satu Bon untuk memastikan email masuk langsung ke Kotak Masuk (Inbox).'
    );
    Logger.log('Hasil pengiriman: ' + JSON.stringify(res));
    Logger.log('🎉 Uji coba pengiriman email SELESAI!');
  } catch (err) {
    Logger.log('❌ Gagal dalam uji coba email: ' + err.message);
  }
}
