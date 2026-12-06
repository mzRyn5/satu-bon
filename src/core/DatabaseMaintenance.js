/**
 * DatabaseMaintenance.js — Provisioning Dev/Prod, Pembersihan Database, Backup Harian & Pruning Audit Log
 * Diekstrak dari Database.js untuk modularitas Clean Code.
 */

const DatabaseMaintenance = {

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
        rootFolder = Database.getRootDriveFolder();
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
              if (!Database.isChildOf(devFile, rootFolder)) {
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
        Database.setupDatabase(devSs);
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
        devFolder = Database.getDriveFolder('DEV');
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
              if (!Database.isChildOf(prodFile, rootFolder)) {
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

      Database.setupDatabase(prodSs);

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
        const cleanAccount = Database.normalizeRowData(CONFIG.TABLES.USERS.name, account);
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
        prodFolder = Database.getDriveFolder('PROD');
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
          Database.consolidateDriveFiles();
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

      Database.setupDatabase(ss);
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
        const cleanAccount = Database.normalizeRowData(CONFIG.TABLES.USERS.name, account);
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
    const ss = Database.getSpreadsheet();
    const tables = CONFIG.TABLES;
    const cleanedTabs = [];
    const existingAdmins = Database.getTableRows(CONFIG.TABLES.USERS.name)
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
        Database.insertRows(CONFIG.TABLES.USERS.name, existingAdmins);
      }

      cleanedTabs.push(tableConfig.name);
    });

    SpreadsheetApp.flush();
    Database._invalidateTableCache();
    Logger.log('✅ Pembersihan total database selesai. Tab yang dibersihkan: ' + cleanedTabs.join(', '));
    return {
      success: true,
      message: 'Database berhasil dibersihkan. Akun Super Admin yang sudah ada tetap dipertahankan.',
      cleanedTabs: cleanedTabs
    };
  },

  /**
   * Backup otomatis Spreadsheet Production ke subfolder 'Backups' di Google Drive dengan rotasi 7 hari
   * @param {number} [retentionCount=7]
   * @returns {Object}
   */
  backupProductionSpreadsheet(retentionCount = 7) {
    const ss = Database.getSpreadsheet('PROD');
    const rootFolder = Database.getRootDriveFolder();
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
    return Database.withWriteLock(() => {
      const ss = Database.getSpreadsheet();
      const sheet = ss.getSheetByName(CONFIG.TABLES.AUDIT_LOGS.name);
      if (!sheet) return { pruned: 0, remaining: 0 };
      const lastRow = sheet.getLastRow();
      const dataRows = lastRow - 1;
      if (dataRows <= keepCount) {
        return { pruned: 0, remaining: Math.max(0, dataRows) };
      }
      const toDelete = dataRows - keepCount;
      sheet.deleteRows(2, toDelete);
      Database._invalidateTableCache(CONFIG.TABLES.AUDIT_LOGS.name);
      return { pruned: toDelete, remaining: keepCount };
    });
  }
};
