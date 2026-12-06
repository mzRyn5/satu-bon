/**
 * Database.js — ORM & Repository Abstraction untuk Google Sheets & Google Drive
 * Menyediakan setup skema Google Sheets, CRUD batch, dan provisioning production.
 */

const Database = {
  _activeRequestEnv: null,
  _cachedSpreadsheet: null,
  _memCache: {},

  _cacheKey(tableName) {
    return `sb_rows_${this.getEnvironment()}_${String(tableName).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  },

  _invalidateTableCache(tableName) {
    const key = this._cacheKey(tableName);
    delete this._memCache[key];
    this._removeChunkedCache(key);
  },

  /**
   * Chunked CacheService: Memecah JSON besar (> 80 KB) menjadi beberapa key (maks 10 chunk ≈ 800 KB)
   * agar tabel besar tetap menikmati cache hit tinggi tanpa gagal di batas keras 100 KB GAS.
   */
  _putChunkedCache(baseKey, serialized, ttlSeconds = 45) {
    try {
      if (typeof CacheService === 'undefined') return;
      const cache = CacheService.getScriptCache();
      const CHUNK_SIZE = 80000;
      const MAX_CHUNKS = 10;
      if (serialized.length <= CHUNK_SIZE) {
        cache.put(baseKey, serialized, ttlSeconds);
        cache.remove(baseKey + ':chunks');
        return;
      }
      const totalChunks = Math.ceil(serialized.length / CHUNK_SIZE);
      if (totalChunks > MAX_CHUNKS) return; // Terlalu besar untuk CacheService, andalkan _memCache
      const batch = {};
      batch[baseKey + ':chunks'] = String(totalChunks);
      for (let i = 0; i < totalChunks; i++) {
        batch[baseKey + ':c' + i] = serialized.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      }
      cache.remove(baseKey);
      if (typeof cache.putAll === 'function') {
        cache.putAll(batch, ttlSeconds);
      } else {
        Object.keys(batch).forEach(k => cache.put(k, batch[k], ttlSeconds));
      }
    } catch (e) {}
  },

  _getChunkedCache(baseKey) {
    try {
      if (typeof CacheService === 'undefined') return null;
      const cache = CacheService.getScriptCache();
      const direct = cache.get(baseKey);
      if (direct) return direct;
      const chunkCountRaw = cache.get(baseKey + ':chunks');
      const totalChunks = Number(chunkCountRaw || 0);
      if (!totalChunks || totalChunks < 2) return null;
      const keys = [];
      for (let i = 0; i < totalChunks; i++) keys.push(baseKey + ':c' + i);
      const partsMap = (typeof cache.getAll === 'function') ? cache.getAll(keys) : null;
      let joined = '';
      for (let i = 0; i < totalChunks; i++) {
        const part = partsMap ? partsMap[keys[i]] : cache.get(keys[i]);
        if (part === null || part === undefined) return null;
        joined += part;
      }
      return joined;
    } catch (e) {
      return null;
    }
  },

  _removeChunkedCache(baseKey) {
    try {
      if (typeof CacheService === 'undefined') return;
      const cache = CacheService.getScriptCache();
      const keys = [baseKey, baseKey + ':chunks'];
      for (let i = 0; i < 6; i++) keys.push(baseKey + ':c' + i);
      if (typeof cache.removeAll === 'function') {
        cache.removeAll(keys);
      } else {
        keys.forEach(k => cache.remove(k));
      }
    } catch (e) {}
  },

  clearMemoryCache() {
    this._memCache = {};
  },

  /**
   * Menjalankan fungsi mutasi di dalam Script Lock agar aman dari race condition antar pengguna konkuren.
   * Re-entrant safe untuk satu eksekusi yang sama.
   */
  withWriteLock(fn, timeoutMs = 15000) {
    if (this._holdingWriteLock || typeof LockService === 'undefined') {
      return fn();
    }
    const lock = LockService.getScriptLock();
    const acquired = lock.tryLock(timeoutMs);
    if (!acquired) {
      throw new Error('Server sedang sibuk memproses transaksi lain. Silakan coba lagi dalam beberapa detik.');
    }
    this._holdingWriteLock = true;
    try {
      return fn();
    } finally {
      this._holdingWriteLock = false;
      try { lock.releaseLock(); } catch (e) {}
    }
  },

  /**
   * Memastikan sheet tabel tersedia (lazy creation untuk tabel tambahan seperti DEVICE_CREDENTIALS)
   */
  ensureTableExists(tableName) {
    const ss = this.getSpreadsheet();
    let sheet = ss.getSheetByName(tableName);
    if (sheet) return sheet;
    const schema = Object.values(CONFIG.TABLES || {}).find(t => t.name === tableName);
    if (!schema) throw new Error('Tabel ' + tableName + ' tidak terdaftar di CONFIG.TABLES');
    sheet = ss.insertSheet(tableName);
    sheet.getRange(1, 1, 1, schema.columns.length).setValues([schema.columns]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
  },

  /**
   * Menetapkan context environment untuk request yang sedang berjalan ('DEV' | 'PROD')
   * @param {string} env
   */
  setRequestEnvironment(env) {
    if (env === 'DEV' || env === 'PROD') {
      this._activeRequestEnv = env;
    }
  },

  /**
   * Mendeteksi environment aktif berdasarkan request context, Script Properties, atau URL Web App
   * @returns {'DEV'|'PROD'}
   */
  getEnvironment() {
    if (this._activeRequestEnv) return this._activeRequestEnv;
    try {
      const props = PropertiesService.getScriptProperties();
      const explicitEnv = props.getProperty(CONFIG.PROPERTIES.ENVIRONMENT);
      if (explicitEnv === 'DEV' || explicitEnv === 'PROD') return explicitEnv;

      const url = ScriptApp.getService().getUrl() || '';
      if (url.endsWith('/dev')) return 'DEV';
    } catch (e) {}
    return 'PROD';
  },

  /**
   * Menghasilkan UUID stabil alfanumerik
   * @returns {string}
   */
  generateUUID() {
    return 'sb_' + Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  },

  /**
   * Menghasilkan timestamp ISO 8601 UTC
   * @returns {string}
   */
  getCurrentTimestamp() {
    return new Date().toISOString();
  },

  /**
   * Format angka Rupiah
   * @param {number} amount
   * @returns {string}
   */
  formatCurrency(amount) {
    if (isNaN(amount)) return 'Rp0';
    return 'Rp' + Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  },

  /**
   * Membuka spreadsheet berdasarkan environment aktif ('DEV' | 'PROD')
   * Dilengkapi memoization internal per eksekusi untuk performa optimal.
   * @param {'DEV'|'PROD'} [forcedEnv]
   * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet}
   */
  getSpreadsheet(forcedEnv) {
    if (!forcedEnv && this._cachedSpreadsheet) {
      return this._cachedSpreadsheet;
    }

    const props = PropertiesService.getScriptProperties();
    const env = forcedEnv || this.getEnvironment();

    let sheetId = null;
    if (env === 'DEV') {
      sheetId = props.getProperty(CONFIG.PROPERTIES.DEV_SPREADSHEET_ID) ||
                props.getProperty(CONFIG.PROPERTIES.PREVIOUS_SPREADSHEET_ID) ||
                props.getProperty(CONFIG.PROPERTIES.SPREADSHEET_ID);
    } else {
      sheetId = props.getProperty(CONFIG.PROPERTIES.PROD_SPREADSHEET_ID) ||
                props.getProperty(CONFIG.PROPERTIES.PRODUCTION_SPREADSHEET_ID) ||
                props.getProperty(CONFIG.PROPERTIES.SPREADSHEET_ID);
    }

    if (!sheetId) {
      throw new Error(`Database ${env} belum disiapkan. Jalankan runSetupCompleteDevAndProdEnvironments dari Apps Script editor.`);
    }

    let ss;
    try {
      ss = SpreadsheetApp.openById(sheetId);
    } catch (err) {
      throw new Error(`Spreadsheet database ${env} (${sheetId}) tidak dapat dibuka: ` + err.message);
    }

    if (!forcedEnv) {
      this._cachedSpreadsheet = ss;
    }

    return ss;
  },

  /**
   * Memeriksa apakah sebuah berkas/folder berada di dalam parent folder tertentu
   * @param {GoogleAppsScript.Drive.File|GoogleAppsScript.Drive.Folder} entity
   * @param {GoogleAppsScript.Drive.Folder} parentFolder
   * @returns {boolean}
   */
  isChildOf(entity, parentFolder) {
    if (!entity || !parentFolder) return false;
    try {
      if (typeof entity.getParents !== 'function' || typeof parentFolder.getId !== 'function') {
        return false;
      }
      const parents = entity.getParents();
      while (parents.hasNext()) {
        if (parents.next().getId() === parentFolder.getId()) {
          return true;
        }
      }
    } catch (e) {
      Logger.log('isChildOf check error: ' + e.message);
    }
    return false;
  },

  /**
   * Mengambil atau membuat folder root Google Drive 'Satu Bon'
   * @returns {GoogleAppsScript.Drive.Folder|null}
   */
  getRootDriveFolder() {
    if (this._driveUnavailable) {
      return null;
    }

    const props = PropertiesService.getScriptProperties();
    let rootFolderId = props.getProperty(CONFIG.PROPERTIES.ROOT_FOLDER_ID);

    if (rootFolderId) {
      try {
        return DriveApp.getFolderById(rootFolderId);
      } catch (err) {
        if (err.message && err.message.includes('797015697413')) {
          this._driveUnavailable = true;
          Logger.log('⚠️ [Google Drive API]: Izin ditolak saat mengaktifkan API di GCP Project 797015697413.');
          Logger.log('💡 Petunjuk: Pastikan Google Drive API telah diaktifkan di GCP Project 797015697413: https://console.cloud.google.com/apis/library/drive.googleapis.com?project=797015697413');
          return null;
        }
        Logger.log('Root Folder ID lama tidak valid: ' + err.message);
      }
    }

    try {
      // Cari folder root dengan nama 'Satu Bon'
      const folders = DriveApp.getFoldersByName(CONFIG.STORAGE.ROOT_FOLDER_NAME);
      if (folders.hasNext()) {
        const folder = folders.next();
        props.setProperty(CONFIG.PROPERTIES.ROOT_FOLDER_ID, folder.getId());
        return folder;
      }

      // Buat folder root baru
      const newFolder = DriveApp.createFolder(CONFIG.STORAGE.ROOT_FOLDER_NAME);
      props.setProperty(CONFIG.PROPERTIES.ROOT_FOLDER_ID, newFolder.getId());
      return newFolder;
    } catch (err) {
      this._driveUnavailable = true;
      Logger.log('⚠️ [Google Drive API]: ' + err.message);
      Logger.log('💡 Petunjuk: Pastikan Google Drive API telah diaktifkan di GCP Project 797015697413: https://console.cloud.google.com/apis/library/drive.googleapis.com?project=797015697413');
      return null;
    }
  },

  /**
   * Mengambil atau membuat subfolder bukti transaksi di dalam folder 'Satu Bon'
   * berdasarkan environment aktif ('Bukti Transaksi (Dev)' vs 'Bukti Transaksi (Prod)').
   * Menjamin bahwa folder bukti SELALU berada di dalam folder root 'Satu Bon' jika Drive aktif.
   * @param {'DEV'|'PROD'} [forcedEnv]
   * @returns {GoogleAppsScript.Drive.Folder|null}
   */
  getDriveFolder(forcedEnv) {
    const props = PropertiesService.getScriptProperties();
    const env = forcedEnv || this.getEnvironment();

    const folderPropKey = env === 'DEV'
      ? CONFIG.PROPERTIES.DEV_DRIVE_FOLDER_ID
      : CONFIG.PROPERTIES.PROD_DRIVE_FOLDER_ID;

    const targetFolderName = env === 'DEV'
      ? (CONFIG.STORAGE.DEV_PROOFS_FOLDER_NAME || 'Bukti Transaksi (Dev)')
      : (CONFIG.STORAGE.PROD_PROOFS_FOLDER_NAME || 'Bukti Transaksi (Prod)');

    let folderId = props.getProperty(folderPropKey);
    let proofsFolder = null;

    try {
      const rootFolder = this.getRootDriveFolder();

      if (folderId) {
        try {
          const candidate = DriveApp.getFolderById(folderId);
          if (candidate) {
            // Periksa apakah folder ini sudah berada di dalam rootFolder 'Satu Bon'
            if (rootFolder && this.isChildOf(candidate, rootFolder)) {
              proofsFolder = candidate;
            } else if (rootFolder) {
              // Folder ada tapi berada di luar! Pindahkan ke rootFolder
              try {
                if (typeof candidate.moveTo === 'function') {
                  candidate.moveTo(rootFolder);
                  candidate.setName(targetFolderName);
                  proofsFolder = candidate;
                  Logger.log(`Folder bukti ${env} lama berhasil dipindahkan ke dalam Satu Bon`);
                }
              } catch (moveErr) {
                Logger.log(`Gagal memindahkan folder bukti ${env} via moveTo: ` + moveErr.message);
              }
            } else {
              proofsFolder = candidate;
            }
          }
        } catch (err) {
          Logger.log(`Folder bukti ${env} ID lama tidak valid: ` + err.message);
        }
      }

      // Jika belum ditemukan atau gagal dipindahkan, cari subfolder dengan nama target di rootFolder
      if (!proofsFolder && rootFolder) {
        const subfolders = rootFolder.getFoldersByName(targetFolderName);
        if (subfolders.hasNext()) {
          proofsFolder = subfolders.next();
        }
      }

      // Jika belum ada di dalam rootFolder, buat subfolder baru di dalam rootFolder
      if (!proofsFolder && rootFolder) {
        proofsFolder = rootFolder.createFolder(targetFolderName);
        Logger.log(`Subfolder baru '${targetFolderName}' dibuat di dalam folder Satu Bon`);
      }

      if (proofsFolder) {
        // Simpan ID folder yang valid dan terkonfirmasi ada di dalam rootFolder
        props.setProperty(folderPropKey, proofsFolder.getId());
        if (env === 'PROD') {
          props.setProperty(CONFIG.PROPERTIES.DRIVE_FOLDER_ID, proofsFolder.getId());
        }
      }
    } catch (driveErr) {
      Logger.log(`⚠️ Gagal mengakses Drive untuk folder bukti ${env}: ` + driveErr.message);
    }

    return proofsFolder;
  },

  /**
   * Memindai dan memindahkan/membersihkan folder bukti transaksi yang tertinggal di root Drive
   * @param {GoogleAppsScript.Drive.Folder} rootFolder
   * @param {GoogleAppsScript.Drive.Folder} proofsFolder
   */
  cleanAndRelocateStrayFolders(rootFolder, proofsFolder) {
    if (!rootFolder || !proofsFolder) return;
    const namesToScan = [CONFIG.STORAGE.FOLDER_NAME, CONFIG.STORAGE.PROOFS_FOLDER_NAME];

    namesToScan.forEach(folderName => {
      try {
        const folders = DriveApp.getFoldersByName(folderName);
        while (folders.hasNext()) {
          const f = folders.next();
          // Jangan sentuh jika ini adalah rootFolder atau proofsFolder aktif
          if (f.getId() === rootFolder.getId() || f.getId() === proofsFolder.getId()) {
            continue;
          }
          // Jika f bukan anak dari rootFolder, berarti folder ini tercecer di luar!
          if (!this.isChildOf(f, rootFolder)) {
            Logger.log('Menemukan folder bukti di luar Satu Bon: ' + f.getName() + ' (ID: ' + f.getId() + ')');
            try {
              // Pindahkan file-file di dalamnya ke proofsFolder
              const files = f.getFiles();
              let fileCount = 0;
              while (files.hasNext()) {
                const file = files.next();
                try {
                  file.moveTo(proofsFolder);
                  fileCount++;
                } catch (fe) {
                  proofsFolder.createFile(file.getBlob());
                  file.setTrashed(true);
                  fileCount++;
                }
              }
              // Setelah file dipindahkan, buang folder kosong di luar ke tong sampah
              f.setTrashed(true);
              Logger.log(`Folder luar '${f.getName()}' dibersihkan (${fileCount} berkas dipindahkan).`);
            } catch (e) {
              Logger.log('Gagal membersihkan folder luar: ' + e.message);
              try { f.moveTo(rootFolder); } catch (me) {}
            }
          }
        }
      } catch (err) {
        Logger.log('Catatan pemindaian folder tercecer: ' + err.message);
      }
    });
  },

  /**
   * Menyatukan seluruh resource proyek ke dalam satu folder 'Satu Bon' di Drive:
   * 1. Folder Root: 'Satu Bon'
   * 2. File Script Google Apps Script
   * 3. Spreadsheet Dev ('Satu Bon — Database Dev') & Spreadsheet Prod ('Satu Bon — Database Prod')
   * 4. Subfolder 'Bukti Transaksi (Dev)' & 'Bukti Transaksi (Prod)'
   * @returns {Object}
   */
  consolidateDriveFiles() {
    let rootFolder = null;
    try {
      rootFolder = this.getRootDriveFolder();
    } catch (e) {
      Logger.log('Catatan konsolidasi: root folder tidak dapat diakses: ' + e.message);
    }

    if (!rootFolder) {
      Logger.log('⚠️ Melewati konsolidasi Google Drive karena rootFolder belum tersedia (Drive API belum diaktifkan di GCP).');
      return { success: false, reason: 'drive_unavailable' };
    }

    const props = PropertiesService.getScriptProperties();
    let scriptMoved = false;

    // 1. Pindahkan file Apps Script project ke folder root 'Satu Bon' jika standalone
    try {
      const scriptId = ScriptApp.getScriptId();
      if (scriptId) {
        const scriptFile = DriveApp.getFileById(scriptId);
        if (!this.isChildOf(scriptFile, rootFolder)) {
          if (typeof scriptFile.moveTo === 'function') {
            scriptFile.moveTo(rootFolder);
          } else {
            rootFolder.addFile(scriptFile);
            DriveApp.getRootFolder().removeFile(scriptFile);
          }
          scriptMoved = true;
        }
      }
    } catch (err) {
      Logger.log('Catatan pemindahan file script: ' + err.message);
    }

    // 2. Pindahkan seluruh Spreadsheet (Dev & Prod) ke folder 'Satu Bon'
    const ssKeys = [
      CONFIG.PROPERTIES.DEV_SPREADSHEET_ID,
      CONFIG.PROPERTIES.PROD_SPREADSHEET_ID,
      CONFIG.PROPERTIES.SPREADSHEET_ID,
      CONFIG.PROPERTIES.PREVIOUS_SPREADSHEET_ID,
      CONFIG.PROPERTIES.PRODUCTION_SPREADSHEET_ID
    ];
    const seenSsIds = new Set();
    ssKeys.forEach(k => {
      const id = props.getProperty(k);
      if (id && !seenSsIds.has(id)) {
        seenSsIds.add(id);
        try {
          const ssFile = DriveApp.getFileById(id);
          if (!this.isChildOf(ssFile, rootFolder)) {
            if (typeof ssFile.moveTo === 'function') {
              ssFile.moveTo(rootFolder);
            } else {
              rootFolder.addFile(ssFile);
              DriveApp.getRootFolder().removeFile(ssFile);
            }
          }
        } catch (e) {
          Logger.log('Catatan pemindahan spreadsheet ' + id + ': ' + e.message);
        }
      }
    });

    // 3. Pastikan Subfolder Bukti Dev & Prod berada di dalam folder 'Satu Bon'
    try {
      const devProofs = this.getDriveFolder('DEV');
      const prodProofs = this.getDriveFolder('PROD');

      if (devProofs) {
        this.cleanAndRelocateStrayFolders(rootFolder, devProofs);
      }
      if (prodProofs) {
        this.cleanAndRelocateStrayFolders(rootFolder, prodProofs);
      }
    } catch (proofsErr) {
      Logger.log('Catatan penataan subfolder bukti: ' + proofsErr.message);
    }

    Logger.log('✅ Konsolidasi Drive selesai di folder: ' + rootFolder.getName());
    return {
      success: true,
      rootFolderId: rootFolder.getId(),
      rootFolderName: rootFolder.getName(),
      rootFolderUrl: rootFolder.getUrl(),
      scriptMoved: scriptMoved
    };
  },

  /**
   * Inisialisasi 6 tab Google Sheets Inti dengan header dan format sel,
   * serta merampingkan tab-tab lama yang tidak terdaftar lagi.
   * @returns {Object} Hasil status inisialisasi
   */
  setupDatabase(spreadsheet) {
    const ss = spreadsheet || this.getSpreadsheet();
    const tables = CONFIG.TABLES;
    const createdTabs = [];

    Object.keys(tables).forEach(key => {
      const tableConfig = tables[key];
      let sheet = ss.getSheetByName(tableConfig.name);

      if (!sheet) {
        sheet = ss.insertSheet(tableConfig.name);
        createdTabs.push(tableConfig.name);
      }

      // Pastikan header baris 1 terisi
      const headers = [tableConfig.columns];
      const currentHeaders = sheet.getLastRow() > 0 ? sheet.getRange(1, 1, 1, tableConfig.columns.length).getValues()[0] : [];
      
      const isHeaderIdentical = currentHeaders.length === tableConfig.columns.length && 
        currentHeaders.every((val, idx) => val === tableConfig.columns[idx]);

      if (!isHeaderIdentical || sheet.getLastRow() === 0) {
        sheet.clear();
        sheet.getRange(1, 1, 1, tableConfig.columns.length).setValues(headers);
        sheet.getRange(1, 1, 1, tableConfig.columns.length)
          .setFontWeight('bold')
          .setBackground('#F3F4F5')
          .setFontColor('#563A30');
        sheet.setFrozenRows(1);
      }
    });

    // Hapus tab lama yang tidak terdaftar lagi dalam CONFIG.TABLES (rampingkan ke 6 tabel)
    const validTableNames = Object.keys(tables).map(k => tables[k].name);
    const existingSheets = ss.getSheets();
    existingSheets.forEach(sh => {
      const shName = sh.getName();
      if (!validTableNames.includes(shName) && existingSheets.length > 1) {
        try { ss.deleteSheet(sh); } catch (e) {}
      }
    });

    // Konsolidasi hanya untuk setup database aktif yang dijalankan manual.
    // Provisioning production mengirim spreadsheet baru secara eksplisit.
    if (!spreadsheet) this.consolidateDriveFiles();
    this._invalidateTableCache();

    return {
      success: true,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      createdTabs: createdTabs
    };
  },

  /**
   * Mengubah string teks menjadi Strict Title Case (Setiap kata berawalan huruf kapital)
   * Mendukung penanganan tanda baca seperti kurung (bca) -> (Bca) dan tanda hubung
   * @param {string} str
   * @returns {string}
   */
  toTitleCase(str) {
    if (!str || typeof str !== 'string') return str;
    return str
      .trim()
      .toLowerCase()
      .replace(/(^|[\s\(\[\{/"'-])([a-z])/g, (m, pfx, char) => pfx + char.toUpperCase());
  },

  /**
   * Menormalisasi data baris sebelum ditulis ke Spreadsheet:
   * - Strict Title Case pada nama, judul, kategori, bank, rekening, keterangan
   * - Lowercase pada email
   * - UPPERCASE pada enum (status, role, split_method, visibility)
   * - Mempertahankan keaslian ID, password_hash, dan *_json
   * @param {string} tableName
   * @param {Object} rowData
   * @returns {Object}
   */
  /**
   * Mencegah Google Sheets Formula Injection pada nilai teks dari pengguna
   * @param {string} str
   * @returns {string}
   */
  _neutralizeSheetFormula(str) {
    if (typeof str !== 'string' || !str) return str;
    if (/^-\d+(\.\d+)?$/.test(str)) return str;
    if (/^[=+\-@\t\r]/.test(str)) {
      return "'" + str;
    }
    return str;
  },

  normalizeRowData(tableName, rowData) {
    if (!rowData || typeof rowData !== 'object') return rowData;
    const normalized = Object.assign({}, rowData);

    const titleCaseFields = [
      'display_name',
      'title',
      'name',
      'bank_name',
      'account_holder',
      'category',
      'label',
      'description'
    ];
    const formulaSafeSkipCols = new Set([
      'password_hash', 'formula_snapshot', 'formula_inputs_json',
      'before_json', 'after_json', 'payload_json',
      'created_at', 'updated_at', 'cancelled_at', 'paid_at', 'expense_date'
    ]);

    Object.keys(normalized).forEach(col => {
      let val = normalized[col];
      if (typeof val === 'string') {
        const trimmed = val.trim();
        const colLower = col.toLowerCase();

        if (colLower === 'email') {
          normalized[col] = this._neutralizeSheetFormula(trimmed.toLowerCase());
        } else if (['status', 'role', 'currency', 'split_method', 'visibility', 'event_type'].includes(colLower)) {
          normalized[col] = trimmed.toUpperCase();
        } else if (titleCaseFields.includes(colLower)) {
          normalized[col] = this._neutralizeSheetFormula(this.toTitleCase(trimmed));
        } else if (!formulaSafeSkipCols.has(colLower) && !colLower.endsWith('_id') && !colLower.endsWith('_json')) {
          normalized[col] = this._neutralizeSheetFormula(trimmed);
        }
      }
    });

    return normalized;
  },

  /**
   * Menyiapkan dan memisahkan lingkungan secara total:
   * 1. 'Satu Bon — Database Dev' & subfolder 'Bukti Transaksi (Dev)'
   * 2. 'Satu Bon — Database Prod' & subfolder 'Bukti Transaksi (Prod)'
   * Keduanya berada rapi di dalam folder root Google Drive 'Satu Bon'.
   * @param {string} [adminEmail='admin@gmail.com']
   * @param {string} [adminPassword='admin340']
   * @returns {Object}
   */
  ensureCompleteDevAndProdSetup(adminEmail, adminPassword) {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const props = PropertiesService.getScriptProperties();
      let rootFolder = null;
      try {
        rootFolder = this.getRootDriveFolder();
      } catch (rfErr) {
        Logger.log('Catatan getRootDriveFolder: ' + rfErr.message);
      }

      // 1. Dapatkan & Tata Spreadsheet Dev
      let devId = props.getProperty(CONFIG.PROPERTIES.DEV_SPREADSHEET_ID) ||
                  props.getProperty(CONFIG.PROPERTIES.PREVIOUS_SPREADSHEET_ID) ||
                  props.getProperty(CONFIG.PROPERTIES.SPREADSHEET_ID);
      let devSs = null;
      if (devId) {
        try {
          devSs = SpreadsheetApp.openById(devId);
          devSs.setName('Satu Bon — Database Dev');
          if (rootFolder) {
            try {
              const devFile = DriveApp.getFileById(devId);
              if (!this.isChildOf(devFile, rootFolder)) {
                if (typeof devFile.moveTo === 'function') {
                  devFile.moveTo(rootFolder);
                } else {
                  rootFolder.addFile(devFile);
                  DriveApp.getRootFolder().removeFile(devFile);
                }
              }
            } catch (moveErr) {
              Logger.log('Catatan pindah Dev SS: ' + moveErr.message);
            }
          }
        } catch (e) {
          Logger.log('Catatan Dev SS: ' + e.message);
        }
      }

      if (!devSs) {
        devSs = SpreadsheetApp.create('Satu Bon — Database Dev');
        devId = devSs.getId();
        this.setupDatabase(devSs);
        if (rootFolder) {
          try {
            const devFile = DriveApp.getFileById(devId);
            if (typeof devFile.moveTo === 'function') {
              devFile.moveTo(rootFolder);
            } else {
              rootFolder.addFile(devFile);
              DriveApp.getRootFolder().removeFile(devFile);
            }
          } catch (moveErr) {
            Logger.log('Catatan pindah Dev SS baru: ' + moveErr.message);
          }
        }
      }
      props.setProperty(CONFIG.PROPERTIES.DEV_SPREADSHEET_ID, devId);
      props.setProperty(CONFIG.PROPERTIES.PREVIOUS_SPREADSHEET_ID, devId);

      // 2. Dapatkan & Tata Subfolder Bukti Dev
      let devFolder = null;
      try {
        devFolder = this.getDriveFolder('DEV');
        if (devFolder) {
          props.setProperty(CONFIG.PROPERTIES.DEV_DRIVE_FOLDER_ID, devFolder.getId());
        }
      } catch (dfErr) {
        Logger.log('Catatan devFolder: ' + dfErr.message);
      }

      // 3. Dapatkan atau Buat Spreadsheet Prod
      let prodId = props.getProperty(CONFIG.PROPERTIES.PROD_SPREADSHEET_ID) ||
                   props.getProperty(CONFIG.PROPERTIES.PRODUCTION_SPREADSHEET_ID);
      let prodSs = null;
      if (prodId && prodId !== devId) {
        try {
          prodSs = SpreadsheetApp.openById(prodId);
          prodSs.setName('Satu Bon — Database Prod');
          if (rootFolder) {
            try {
              const prodFile = DriveApp.getFileById(prodId);
              if (!this.isChildOf(prodFile, rootFolder)) {
                if (typeof prodFile.moveTo === 'function') {
                  prodFile.moveTo(rootFolder);
                } else {
                  rootFolder.addFile(prodFile);
                  DriveApp.getRootFolder().removeFile(prodFile);
                }
              }
            } catch (moveErr) {
              Logger.log('Catatan pindah Prod SS: ' + moveErr.message);
            }
          }
        } catch (e) {
          prodId = null;
        }
      }

      if (!prodSs) {
        prodSs = SpreadsheetApp.create('Satu Bon — Database Prod');
        prodId = prodSs.getId();
        if (rootFolder) {
          try {
            const prodFile = DriveApp.getFileById(prodId);
            if (typeof prodFile.moveTo === 'function') {
              prodFile.moveTo(rootFolder);
            } else {
              rootFolder.addFile(prodFile);
              DriveApp.getRootFolder().removeFile(prodFile);
            }
          } catch (moveErr) {
            Logger.log('Catatan pindah Prod SS baru: ' + moveErr.message);
          }
        }
      }

      this.setupDatabase(prodSs);

      // Siapkan Akun Super Admin Bootstrap di Prod (wajib dari parameter atau ScriptProperties, tanpa hardcoded password)
      const email = String(adminEmail || props.getProperty(CONFIG.PROPERTIES.INITIAL_ADMIN_EMAIL) || '').trim().toLowerCase();
      const password = String(adminPassword || props.getProperty(CONFIG.PROPERTIES.INITIAL_ADMIN_PASSWORD) || '');
      const usersSheet = prodSs.getSheetByName(CONFIG.TABLES.USERS.name);
      if (usersSheet && usersSheet.getLastRow() <= 1) {
        if (!email || password.length < 8) {
          throw new Error('Kredensial Super Admin awal wajib diset via parameter atau Script Properties (SATU_BON_INITIAL_ADMIN_EMAIL & SATU_BON_INITIAL_ADMIN_PASSWORD min. 8 karakter).');
        }
        const account = AuthService.createUserRecord({
          email: email,
          passwordHash: AuthService.hashPassword(password),
          provider: 'local',
          subject: email,
          displayName: email.split('@')[0]
        });
        account.role = CONFIG.ROLES.SUPER_ADMIN;
        account.status = CONFIG.USER_STATUS.ACTIVE;
        const cleanAccount = this.normalizeRowData(CONFIG.TABLES.USERS.name, account);
        const headers = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
        usersSheet.appendRow(headers.map(h => cleanAccount[h] === undefined ? '' : cleanAccount[h]));
      }

      props.setProperty(CONFIG.PROPERTIES.PROD_SPREADSHEET_ID, prodId);
      props.setProperty(CONFIG.PROPERTIES.PRODUCTION_SPREADSHEET_ID, prodId);
      props.setProperty(CONFIG.PROPERTIES.SPREADSHEET_ID, prodId);
      props.setProperty(CONFIG.PROPERTIES.PRODUCTION_SETUP_COMPLETE, 'true');

      // 4. Dapatkan & Tata Subfolder Bukti Prod
      let prodFolder = null;
      try {
        prodFolder = this.getDriveFolder('PROD');
        if (prodFolder) {
          props.setProperty(CONFIG.PROPERTIES.PROD_DRIVE_FOLDER_ID, prodFolder.getId());
          props.setProperty(CONFIG.PROPERTIES.DRIVE_FOLDER_ID, prodFolder.getId());
        }
      } catch (pfErr) {
        Logger.log('Catatan prodFolder: ' + pfErr.message);
      }

      // 5. Konsolidasi File jika rootFolder tersedia
      if (rootFolder) {
        try {
          this.consolidateDriveFiles();
        } catch (cErr) {
          Logger.log('Catatan konsolidasi: ' + cErr.message);
        }
      }

      const driveAvailable = !!rootFolder;
      if (driveAvailable) {
        Logger.log('🎉 Setup Lingkungan Dev & Prod Berhasil Diselesaikan!');
      } else {
        Logger.log('⚠️ Setup Database Dev & Prod selesai, TETAPI penataan folder Drive tertunda karena Google Drive API belum diaktifkan di GCP Project 797015697413.');
        Logger.log('👉 Aktifkan Google Drive API di: https://console.cloud.google.com/apis/library/drive.googleapis.com?project=797015697413');
      }

      return {
        success: true,
        driveAvailable: driveAvailable,
        driveNotice: driveAvailable ? null : 'Google Drive API belum diaktifkan di GCP Project 797015697413. Buka https://console.cloud.google.com/apis/library/drive.googleapis.com?project=797015697413 lalu klik Aktifkan (ENABLE).',
        rootFolderId: rootFolder ? rootFolder.getId() : null,
        rootFolderUrl: rootFolder ? rootFolder.getUrl() : null,
        devSpreadsheetId: devId,
        devSpreadsheetUrl: devSs ? devSs.getUrl() : null,
        devProofsFolderId: devFolder ? devFolder.getId() : null,
        devProofsFolderUrl: devFolder ? devFolder.getUrl() : null,
        prodSpreadsheetId: prodId,
        prodSpreadsheetUrl: prodSs ? prodSs.getUrl() : null,
        prodProofsFolderId: prodFolder ? prodFolder.getId() : null,
        prodProofsFolderUrl: prodFolder ? prodFolder.getUrl() : null
      };
    } finally {
      lock.releaseLock();
    }
  },

  /**
   * Membuat spreadsheet production baru dan akun Super Admin awal.
   * Kredensial harus dimasukkan sementara ke Script Properties dan dihapus setelah sukses.
   */
  initializeProductionDatabase() {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const props = PropertiesService.getScriptProperties();
      const completeKey = CONFIG.PROPERTIES.PRODUCTION_SETUP_COMPLETE;
      const productionIdKey = CONFIG.PROPERTIES.PRODUCTION_SPREADSHEET_ID;
      const emailKey = CONFIG.PROPERTIES.INITIAL_ADMIN_EMAIL;
      const passwordKey = CONFIG.PROPERTIES.INITIAL_ADMIN_PASSWORD;

      if (props.getProperty(completeKey) === 'true') {
        const productionId = props.getProperty(productionIdKey);
        if (!productionId) throw new Error('Penanda setup production ada, tetapi ID spreadsheet production hilang.');
        props.setProperty(CONFIG.PROPERTIES.SPREADSHEET_ID, productionId);
        props.deleteProperty(emailKey);
        props.deleteProperty(passwordKey);
        const existing = SpreadsheetApp.openById(productionId);
        return { success: true, alreadyInitialized: true, spreadsheetId: productionId, spreadsheetUrl: existing.getUrl() };
      }

      const email = String(props.getProperty(emailKey) || '').trim().toLowerCase();
      const password = String(props.getProperty(passwordKey) || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Script Property SATU_BON_INITIAL_ADMIN_EMAIL belum diisi dengan email valid.');
      if (password.length < 8) throw new Error('Script Property SATU_BON_INITIAL_ADMIN_PASSWORD wajib berisi minimal 8 karakter.');

      let spreadsheetId = props.getProperty(productionIdKey);
      let ss = null;
      if (spreadsheetId) {
        try { ss = SpreadsheetApp.openById(spreadsheetId); } catch (err) {
          throw new Error('Spreadsheet production sementara tidak dapat dibuka. Hapus property SATU_BON_PRODUCTION_SPREADSHEET_ID lalu jalankan ulang setup.');
        }
      } else {
        ss = SpreadsheetApp.create('Satu Bon — Database Production');
        spreadsheetId = ss.getId();
        props.setProperty(productionIdKey, spreadsheetId);
      }

      this.setupDatabase(ss);
      const usersSheet = ss.getSheetByName(CONFIG.TABLES.USERS.name);
      if (!usersSheet) throw new Error('Tabel USERS tidak ditemukan setelah setup production.');

      const lastRow = usersSheet.getLastRow();
      const headers = usersSheet.getRange(1, 1, 1, usersSheet.getLastColumn()).getValues()[0];
      let existingUsers = [];
      if (lastRow > 1) {
        const values = usersSheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
        existingUsers = values.map(row => headers.reduce((user, header, index) => {
          user[header] = row[index];
          return user;
        }, {}));
      }

      if (!existingUsers.length) {
        const account = AuthService.createUserRecord({
          email: email,
          passwordHash: AuthService.hashPassword(password),
          provider: 'local',
          subject: email,
          displayName: email.split('@')[0]
        });
        account.role = CONFIG.ROLES.SUPER_ADMIN;
        account.status = CONFIG.USER_STATUS.ACTIVE;
        const cleanAccount = this.normalizeRowData(CONFIG.TABLES.USERS.name, account);
        usersSheet.appendRow(headers.map(header => cleanAccount[header] === undefined ? '' : cleanAccount[header]));
      } else if (existingUsers.length !== 1 || existingUsers[0].email !== email || existingUsers[0].role !== CONFIG.ROLES.SUPER_ADMIN) {
        throw new Error('Spreadsheet production sudah berisi data USERS yang tidak cocok dengan akun bootstrap. Database tidak dialihkan.');
      }

      SpreadsheetApp.flush();
      const previousId = props.getProperty(CONFIG.PROPERTIES.SPREADSHEET_ID);
      if (previousId && previousId !== spreadsheetId && !props.getProperty(CONFIG.PROPERTIES.PREVIOUS_SPREADSHEET_ID)) {
        props.setProperty(CONFIG.PROPERTIES.PREVIOUS_SPREADSHEET_ID, previousId);
      }
      props.setProperty(CONFIG.PROPERTIES.SPREADSHEET_ID, spreadsheetId);
      props.setProperty(completeKey, 'true');
      props.deleteProperty(emailKey);
      props.deleteProperty(passwordKey);

      return { success: true, alreadyInitialized: false, spreadsheetId: spreadsheetId, spreadsheetUrl: ss.getUrl() };
    } finally {
      lock.releaseLock();
    }
  },

  /**
   * Membersihkan data aplikasi dan mempertahankan semua akun Super Admin yang sudah ada.
   * @returns {Object}
   */
  cleanDatabaseKeepSuperAdmin() {
    const ss = this.getSpreadsheet();
    const tables = CONFIG.TABLES;
    const cleanedTabs = [];
    const existingAdmins = this.getTableRows(CONFIG.TABLES.USERS.name)
      .filter(user => String(user.role).toUpperCase() === CONFIG.ROLES.SUPER_ADMIN);
    if (!existingAdmins.length) {
      throw new Error('Tidak ada akun Super Admin yang dapat dipertahankan. Database tidak diubah.');
    }

    Object.keys(tables).forEach(key => {
      const tableConfig = tables[key];
      const sheet = ss.getSheetByName(tableConfig.name);
      if (!sheet) return;

      const lastRow = sheet.getLastRow();
      const lastCol = Math.max(sheet.getLastColumn(), tableConfig.columns.length);

      // Bersihkan seluruh data dari baris 2 ke bawah jika ada data
      if (lastRow >= 2) {
        sheet.getRange(2, 1, lastRow - 1, lastCol).clearContent();
        try {
          sheet.deleteRows(2, lastRow - 1);
        } catch (e) {
          // Fallback bila sheet tidak mengizinkan deleteRows
        }
      }

      // Tabel USERS hanya mempertahankan akun Super Admin yang sudah ada.
      if (tableConfig.name === CONFIG.TABLES.USERS.name) {
        this.insertRows(CONFIG.TABLES.USERS.name, existingAdmins);
      }

      cleanedTabs.push(tableConfig.name);
    });

    SpreadsheetApp.flush();
    this._invalidateTableCache();
    Logger.log('✅ Pembersihan total database selesai. Tab yang dibersihkan: ' + cleanedTabs.join(', '));
    return {
      success: true,
      message: 'Database berhasil dibersihkan. Akun Super Admin yang sudah ada tetap dipertahankan.',
      cleanedTabs: cleanedTabs
    };
  },

  /**
   * Helper konversi aman nilai tanggal menjadi string ISO YYYY-MM-DD
   * @param {any} val
   * @returns {string}
   */
  safeIsoDateString(val) {
    if (!val) return '';
    if (val instanceof Date) {
      return val.toISOString().split('T')[0];
    }
    const str = String(val).trim();
    if (str.includes('T')) {
      return str.split('T')[0];
    }
    return str.substring(0, 10);
  },

  /**
   * Mengambil semua baris data dari sebuah tab sebagai array of objects
   * Menormalisasi instance Date ke ISO string dan sanitasi nilai undefined.
   * @param {string} tableName
   * @returns {Array<Object>}
   */
  getTableRows(tableName, options) {
    const bypassCache = Boolean(options && options.bypassCache);
    const cacheKey = this._cacheKey(tableName);

    if (!bypassCache && Object.prototype.hasOwnProperty.call(this._memCache, cacheKey)) {
      return this._memCache[cacheKey].map(r => Object.assign({}, r));
    }

    if (!bypassCache) {
      try {
        const cached = this._getChunkedCache(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          this._memCache[cacheKey] = parsed;
          return parsed.map(r => Object.assign({}, r));
        }
      } catch (e) {}
    }

    const ss = this.getSpreadsheet();
    const sheet = ss.getSheetByName(tableName);
    if (!sheet) return [];

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 2 || lastCol < 1) {
      this._memCache[cacheKey] = [];
      return [];
    }

    const data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    const headers = data[0];
    const rows = [];

    for (let r = 1; r < data.length; r++) {
      const row = {};
      for (let c = 0; c < headers.length; c++) {
        let cellVal = data[r][c];
        if (cellVal instanceof Date) {
          cellVal = cellVal.toISOString();
        } else if (cellVal === undefined) {
          cellVal = '';
        }
        if (headers[c] === 'account_number' && cellVal !== '' && cellVal !== null && cellVal !== undefined) {
          cellVal = String(cellVal).trim();
        }
        row[headers[c]] = cellVal;
      }
      rows.push(row);
    }

    this._memCache[cacheKey] = rows;

    // Chunked CacheService (mendukung hingga ~800 KB per tabel, TTL 45 detik dengan invalidasi instan tiap tulis)
    try {
      const serialized = JSON.stringify(rows);
      this._putChunkedCache(cacheKey, serialized, 45);
    } catch (e) {}
    return rows.map(r => Object.assign({}, r));
  },

  /**
   * Memastikan kolom skema terbaru (mis. username, group_name) tersedia di baris header Sheet produksi
   * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
   * @param {string} tableName
   * @param {Array<string>} headers
   * @returns {Array<string>}
   */
  _ensureSheetHeaders(sheet, tableName, headers) {
    const schema = Object.values(CONFIG.TABLES || {}).find(t => t.name === tableName);
    if (!schema || !Array.isArray(schema.columns)) return headers;
    const missing = schema.columns.filter(col => headers.indexOf(col) === -1);
    if (missing.length === 0) return headers;

    const startCol = headers.length + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]).setFontWeight('bold');
    return headers.concat(missing);
  },

  /**
   * Menerapkan format Plain Text ('@') sebelum setValues agar angka 0 di depan (mis. 08123...) tidak hilang di Google Sheets
   * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
   * @param {number} startRow
   * @param {number} numRows
   * @param {Array<string>} headers
   */
  _applyPlainTextColumns(sheet, startRow, numRows, headers) {
    if (!sheet || numRows <= 0 || !Array.isArray(headers)) return;
    const textCols = ['account_number', 'username', 'group_name'];
    textCols.forEach(colName => {
      const colIdx = headers.indexOf(colName);
      if (colIdx !== -1) {
        try {
          sheet.getRange(startRow, colIdx + 1, numRows, 1).setNumberFormat('@');
        } catch (e) {}
      }
    });
  },

  /**
   * Mengambil sheet tabel, atau otomatis membuat tab + header jika tabel terdaftar di CONFIG.TABLES
   */
  _getOrCreateTableSheet(ss, tableName) {
    let sheet = ss.getSheetByName(tableName);
    if (sheet) return sheet;
    const schema = Object.values(CONFIG.TABLES || {}).find(t => t.name === tableName);
    if (!schema || !Array.isArray(schema.columns)) {
      throw new Error('Tabel ' + tableName + ' tidak ditemukan');
    }
    sheet = ss.insertSheet(tableName);
    sheet.getRange(1, 1, 1, schema.columns.length).setValues([schema.columns]).setFontWeight('bold');
    try { sheet.setFrozenRows(1); } catch (e) {}
    return sheet;
  },

  /**
   * Menambahkan satu baris baru ke tabel (dengan normalisasi otomatis Title Case & formatting)
   * @param {string} tableName
   * @param {Object} rowObject
   * @returns {Object} rowObject yang tersimpan
   */
  insertRow(tableName, rowObject) {
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = this._getOrCreateTableSheet(ss, tableName);

      const cleanRow = this.normalizeRowData(tableName, rowObject);
      let headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      headers = this._ensureSheetHeaders(sheet, tableName, headers);
      const rowValues = headers.map(header => {
        const val = cleanRow[header];
        return val !== undefined && val !== null ? val : '';
      });

      const targetRow = sheet.getLastRow() + 1;
      this._applyPlainTextColumns(sheet, targetRow, 1, headers);
      sheet.getRange(targetRow, 1, 1, rowValues.length).setValues([rowValues]);
      this._invalidateTableCache(tableName);
      return cleanRow;
    });
  },

  /**
   * Menambahkan banyak baris sekaligus secara batch (dengan normalisasi otomatis)
   * @param {string} tableName
   * @param {Array<Object>} rowsArray
   * @returns {number} Jumlah baris tersimpan
   */
  insertRows(tableName, rowsArray) {
    if (!rowsArray || rowsArray.length === 0) return 0;
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = ss.getSheetByName(tableName);
      if (!sheet) throw new Error('Tabel ' + tableName + ' tidak ditemukan');

      const cleanRows = rowsArray.map(r => this.normalizeRowData(tableName, r));
      let headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      headers = this._ensureSheetHeaders(sheet, tableName, headers);
      const matrix = cleanRows.map(obj => {
        return headers.map(header => {
          const val = obj[header];
          return val !== undefined && val !== null ? val : '';
        });
      });

      const startRow = sheet.getLastRow() + 1;
      this._applyPlainTextColumns(sheet, startRow, matrix.length, headers);
      sheet.getRange(startRow, 1, matrix.length, headers.length).setValues(matrix);
      this._invalidateTableCache(tableName);
      return matrix.length;
    });
  },

  /**
   * Menulis ulang seluruh data baris (dari baris 2 ke bawah) dalam tabel secara batch efisien
   * @param {string} tableName
   * @param {Array<Object>} rowsArray
   * @returns {number}
   */
  setTableRows(tableName, rowsArray) {
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = ss.getSheetByName(tableName);
      if (!sheet) throw new Error('Tabel ' + tableName + ' tidak ditemukan');

      const lastRow = sheet.getLastRow();
      const lastCol = sheet.getLastColumn();

      // 1. Bersihkan seluruh data lama dari baris 2 ke bawah
      if (lastRow >= 2 && lastCol >= 1) {
        sheet.getRange(2, 1, lastRow - 1, lastCol).clearContent();
      }

      if (!rowsArray || rowsArray.length === 0) {
        this._invalidateTableCache(tableName);
        return 0;
      }

      // 2. Tulis data baru secara batch
      const cleanRows = rowsArray.map(r => this.normalizeRowData(tableName, r));
      let headers = sheet.getRange(1, 1, 1, Math.max(lastCol, 1)).getValues()[0];
      headers = this._ensureSheetHeaders(sheet, tableName, headers);
      const matrix = cleanRows.map(obj => {
        return headers.map(header => {
          const val = obj[header];
          return val !== undefined && val !== null ? val : '';
        });
      });

      this._applyPlainTextColumns(sheet, 2, matrix.length, headers);
      sheet.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
      this._invalidateTableCache(tableName);
      return matrix.length;
    });
  },

  /**
   * Memperbarui baris berdasarkan ID kolom tertentu (single-read + write lock)
   * @param {string} tableName
   * @param {string} idColumn
   * @param {string|number} idValue
   * @param {Object} updateFields
   * @returns {boolean}
   */
  updateRowById(tableName, idColumn, idValue, updateFields) {
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = ss.getSheetByName(tableName);
      if (!sheet) return false;

      const data = sheet.getDataRange().getValues();
      if (data.length < 2) return false;

      let headers = this._ensureSheetHeaders(sheet, tableName, data[0]);
      const idColIdx = headers.indexOf(idColumn);
      if (idColIdx === -1) return false;

      const cleanUpdates = this.normalizeRowData(tableName, updateFields);

      for (let r = 1; r < data.length; r++) {
        if (String(data[r][idColIdx]) === String(idValue)) {
          const updated = headers.map((_, idx) => (data[r][idx] !== undefined ? data[r][idx] : ''));
          Object.keys(cleanUpdates).forEach(field => {
            const colIdx = headers.indexOf(field);
            if (colIdx !== -1) {
              updated[colIdx] = cleanUpdates[field];
            }
          });
          this._applyPlainTextColumns(sheet, r + 1, 1, headers);
          sheet.getRange(r + 1, 1, 1, headers.length).setValues([updated]);
          this._invalidateTableCache(tableName);
          return true;
        }
      }
      return false;
    });
  },

  /**
   * Menghapus baris berdasarkan ID kolom tertentu (dengan write lock)
   * @param {string} tableName
   * @param {string} idColumn
   * @param {string|number} idValue
   * @returns {boolean}
   */
  deleteRowById(tableName, idColumn, idValue) {
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = ss.getSheetByName(tableName);
      if (!sheet) return false;

      const data = sheet.getDataRange().getValues();
      if (data.length < 2) return false;

      const headers = data[0];
      const idColIdx = headers.indexOf(idColumn);
      if (idColIdx === -1) return false;

      for (let r = 1; r < data.length; r++) {
        if (String(data[r][idColIdx]) === String(idValue)) {
          sheet.deleteRow(r + 1);
          this._invalidateTableCache(tableName);
          return true;
        }
      }
      return false;
    });
  },

  /**
   * Memperbarui baris-baris yang cocok secara in-place (NON-DESTRUKTIF, tanpa clearContent seluruh tabel)
   * @param {string} tableName
   * @param {Function} predicate (rowObj) => boolean
   * @param {Function} updaterFn (rowObj) => Object (fields to update)
   * @returns {number} Jumlah baris yang diperbarui
   */
  updateRowsWhere(tableName, predicate, updaterFn) {
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = ss.getSheetByName(tableName);
      if (!sheet) return 0;

      const data = sheet.getDataRange().getValues();
      if (data.length < 2) return 0;

      const headers = this._ensureSheetHeaders(sheet, tableName, data[0]);
      let updatedCount = 0;

      for (let r = 1; r < data.length; r++) {
        const rowObj = {};
        for (let c = 0; c < headers.length; c++) {
          let val = data[r][c];
          if (val instanceof Date) val = val.toISOString();
          else if (val === undefined) val = '';
          rowObj[headers[c]] = val;
        }
        if (predicate(rowObj)) {
          const patch = updaterFn(rowObj) || {};
          const cleanUpdates = this.normalizeRowData(tableName, patch);
          const updatedRow = headers.map((_, idx) => (data[r][idx] !== undefined ? data[r][idx] : ''));
          Object.keys(cleanUpdates).forEach(field => {
            const colIdx = headers.indexOf(field);
            if (colIdx !== -1) updatedRow[colIdx] = cleanUpdates[field];
          });
          this._applyPlainTextColumns(sheet, r + 1, 1, headers);
          sheet.getRange(r + 1, 1, 1, headers.length).setValues([updatedRow]);
          updatedCount++;
        }
      }

      if (updatedCount > 0) {
        this._invalidateTableCache(tableName);
      }
      return updatedCount;
    });
  },

  /**
   * Menghapus baris-baris yang cocok secara in-place dari bawah ke atas (NON-DESTRUKTIF)
   * @param {string} tableName
   * @param {Function} predicate (rowObj) => boolean
   * @returns {number} Jumlah baris yang dihapus
   */
  deleteRowsWhere(tableName, predicate) {
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = ss.getSheetByName(tableName);
      if (!sheet) return 0;

      const data = sheet.getDataRange().getValues();
      if (data.length < 2) return 0;

      const headers = data[0];
      const rowsToDelete = [];

      for (let r = 1; r < data.length; r++) {
        const rowObj = {};
        for (let c = 0; c < headers.length; c++) {
          let val = data[r][c];
          if (val instanceof Date) val = val.toISOString();
          else if (val === undefined) val = '';
          rowObj[headers[c]] = val;
        }
        if (predicate(rowObj)) {
          rowsToDelete.push(r + 1);
        }
      }

      // Hapus dari indeks baris terbesar ke terkecil agar nomor baris tidak bergeser
      for (let i = rowsToDelete.length - 1; i >= 0; i--) {
        sheet.deleteRow(rowsToDelete[i]);
      }

      if (rowsToDelete.length > 0) {
        this._invalidateTableCache(tableName);
      }
      return rowsToDelete.length;
    });
  },

  /**
   * Backup otomatis Spreadsheet Production ke subfolder 'Backups' di Google Drive dengan rotasi 7 hari
   * @param {number} [retentionCount=7]
   * @returns {Object}
   */
  backupProductionSpreadsheet(retentionCount = 7) {
    const ss = this.getSpreadsheet('PROD');
    const rootFolder = this.getRootDriveFolder();
    if (!rootFolder) {
      throw new Error('Folder root Drive tidak tersedia untuk backup otomatis.');
    }

    let backupFolder = null;
    const folders = rootFolder.getFoldersByName('Backups');
    backupFolder = folders.hasNext() ? folders.next() : rootFolder.createFolder('Backups');

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const backupName = `SatuBon_Prod_Backup_${stamp}`;
    const sourceFile = DriveApp.getFileById(ss.getId());
    const copied = sourceFile.makeCopy(backupName, backupFolder);

    // Rotasi backup: pertahankan N backup terbaru
    const existingFiles = [];
    const iter = backupFolder.getFiles();
    while (iter.hasNext()) {
      const f = iter.next();
      if (f.getName().startsWith('SatuBon_Prod_Backup_')) {
        existingFiles.push({ file: f, created: f.getDateCreated().getTime() });
      }
    }
    existingFiles.sort((a, b) => b.created - a.created);
    let pruned = 0;
    for (let i = retentionCount; i < existingFiles.length; i++) {
      try {
        existingFiles[i].file.setTrashed(true);
        pruned++;
      } catch (e) {}
    }

    return {
      success: true,
      backupFileId: copied.getId(),
      backupFileName: backupName,
      backupUrl: copied.getUrl(),
      prunedOldBackups: pruned
    };
  },

  /**
   * Merampingkan tabel AUDIT_LOGS agar tetap cepat (mempertahankan N baris terbaru)
   * @param {number} [keepCount=2000]
   * @returns {Object}
   */
  pruneAuditLogs(keepCount = 2000) {
    return this.withWriteLock(() => {
      const ss = this.getSpreadsheet();
      const sheet = ss.getSheetByName(CONFIG.TABLES.AUDIT_LOGS.name);
      if (!sheet) return { pruned: 0, remaining: 0 };
      const lastRow = sheet.getLastRow();
      const dataRows = lastRow - 1;
      if (dataRows <= keepCount) {
        return { pruned: 0, remaining: Math.max(0, dataRows) };
      }
      const toDelete = dataRows - keepCount;
      sheet.deleteRows(2, toDelete);
      this._invalidateTableCache(CONFIG.TABLES.AUDIT_LOGS.name);
      return { pruned: toDelete, remaining: keepCount };
    });
  },

  /**
   * Mencari baris berdasarkan kriteria predicate
   * @param {string} tableName
   * @param {Function} predicate
   * @returns {Array<Object>}
   */
  queryRows(tableName, predicate) {
    const all = this.getTableRows(tableName);
    return all.filter(predicate);
  }
};
