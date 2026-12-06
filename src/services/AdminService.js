/**
 * AdminService.js — Operasi Super Admin, Manajemen Konten Banner, & Audit Log
 * Menyediakan kontrol administratif terpusat dengan verifikasi otorisasi di sisi server.
 */

const AdminService = {
  _sanitizeAuditPayload(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    const copy = Object.assign({}, obj);
    if (Object.prototype.hasOwnProperty.call(copy, 'password_hash')) {
      copy.password_hash = '[REDACTED]';
    }
    if (Object.prototype.hasOwnProperty.call(copy, 'password')) {
      copy.password = '[REDACTED]';
    }
    return copy;
  },

  /**
   * Verifikasi apakah pengguna memiliki peran SUPER_ADMIN
   * @param {string} userId
   * @returns {Object} Admin user
   */
  validateSuperAdmin(userId) {
    const users = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId);
    if (users.length === 0 || users[0].role !== CONFIG.ROLES.SUPER_ADMIN || users[0].status !== CONFIG.USER_STATUS.ACTIVE) {
      throw new Error('Akses ditolak: Operasi ini memerlukan hak akses Super Admin aktif');
    }
    return users[0];
  },

  /**
   * Mengambil daftar seluruh pengguna aplikasi
   * @param {string} adminUserId
   * @returns {Array<Object>}
   */
  getAllUsers(adminUserId) {
    this.validateSuperAdmin(adminUserId);
    const users = Database.getTableRows(CONFIG.TABLES.USERS.name);
    return users.map(u => AuthService.sanitizeUser(u));
  },

  /**
   * Mengubah status pengguna (misal ACTIVE <-> SUSPENDED)
   * @param {string} adminUserId
   * @param {string} targetUserId
   * @param {string} newStatus
   * @returns {boolean}
   */
  updateUserStatus(adminUserId, targetUserId, newStatus) {
    this.validateSuperAdmin(adminUserId);
    const cleanStatus = String(newStatus || '').trim().toUpperCase();
    if (!Object.values(CONFIG.USER_STATUS).includes(cleanStatus)) {
      throw new Error(`Status pengguna '${cleanStatus}' tidak valid. Harus salah satu dari: ${Object.values(CONFIG.USER_STATUS).join(', ')}`);
    }

    const now = Database.getCurrentTimestamp();
    const success = Database.updateRowById(
      CONFIG.TABLES.USERS.name,
      'user_id',
      targetUserId,
      { status: cleanStatus, updated_at: now }
    );

    if (success) {
      if (cleanStatus !== CONFIG.USER_STATUS.ACTIVE) {
        AuthService.revokeUserSessions(targetUserId);
      }
      Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
        audit_id: Database.generateUUID(),
        actor_user_id: adminUserId,
        action: 'UPDATE_USER_STATUS',
        entity_type: 'USER',
        entity_id: targetUserId,
        before_json: '',
        after_json: JSON.stringify({ status: cleanStatus }),
        created_at: now
      });
    }

    return success;
  },

  /**
   * Mengambil daftar seluruh grup aplikasi untuk audit admin
   * @param {string} adminUserId
   * @returns {Array<Object>}
   */
  getAllGroups(adminUserId) {
    this.validateSuperAdmin(adminUserId);
    return [];
  },

  /**
   * Mengambil riwayat Audit Log terkini
   * @param {string} adminUserId
   * @param {number} [limit=50]
   * @returns {Array<Object>}
   */
  getAuditLogs(adminUserId, limit = 50) {
    this.validateSuperAdmin(adminUserId);
    const logs = Database.getTableRows(CONFIG.TABLES.AUDIT_LOGS.name);
    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const userMap = {};
    for (let i = 0; i < allUsers.length; i++) {
      userMap[allUsers[i].user_id] = allUsers[i];
    }

    logs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    return logs.slice(0, limit).map(log => {
      const actor = userMap[log.actor_user_id];
      return Object.assign({}, log, {
        actor_name: actor ? actor.display_name : 'Sistem'
      });
    });
  },

  /**
   * Mengambil banner panduan aktif untuk ditampilkan kepada pengguna
   * @returns {Array<Object>}
   */
  getActiveBanners() {
    return [];
  },

  /**
   * Menambah atau mengedit banner panduan
   * @param {string} adminUserId
   * @param {Object} data
   * @returns {Object}
   */
  saveBanner(adminUserId, data) {
    this.validateSuperAdmin(adminUserId);
    return { success: true };
  },

  /**
   * Tambah User Baru oleh Super Admin
   */
  createUser(adminUserId, data) {
    this.validateSuperAdmin(adminUserId);
    const email = String(data.email || '').trim().toLowerCase();
    const displayName = String(data.displayName || data.display_name || '').trim();
    const username = AuthService.normalizeUsername(data.username || email.split('@')[0]);
    const groupName = String(data.groupName !== undefined ? data.groupName : (data.group_name || '')).trim().replace(/\s+/g, ' ').slice(0, 80);
    const password = data.password ? String(data.password).trim() : 'user123';
    const role = data.role === CONFIG.ROLES.SUPER_ADMIN ? CONFIG.ROLES.SUPER_ADMIN : CONFIG.ROLES.USER;
    const status = data.status || CONFIG.USER_STATUS.ACTIVE;

    if (!email || !displayName) {
      throw new Error('Nama pengguna dan email wajib diisi');
    }

    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    if (allUsers.some(u => u.email.toLowerCase() === email)) {
      throw new Error(`Email '${email}' sudah digunakan`);
    }
    if (username && allUsers.some(u => String(u.username || '').toLowerCase() === username)) {
      throw new Error(`Username '${username}' sudah digunakan`);
    }

    const now = Database.getCurrentTimestamp();
    const newUser = {
      user_id: Database.generateUUID(),
      email: email,
      username: username,
      group_name: groupName,
      password_hash: AuthService.hashPasswordV2(password),
      auth_provider: 'local',
      auth_subject: email,
      display_name: displayName,
      role: role,
      status: status,
      created_at: now,
      updated_at: now
    };

    Database.insertRow(CONFIG.TABLES.USERS.name, newUser);
    if (newUser.group_name) {
      try { AuthService.ensureGroupExists(newUser.group_name, adminUserId); } catch (e) {}
    }

    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: adminUserId,
      action: 'CREATE_USER',
      entity_type: 'USER',
      entity_id: newUser.user_id,
      before_json: '',
      after_json: JSON.stringify({ email, displayName, role, status }),
      created_at: now
    });

    return AuthService.sanitizeUser(newUser);
  },

  /**
   * Edit Data User oleh Super Admin
   */
  updateUser(adminUserId, targetUserId, data) {
    this.validateSuperAdmin(adminUserId);
    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const user = allUsers.find(u => u.user_id === targetUserId);
    if (!user) throw new Error('Pengguna tidak ditemukan');

    const now = Database.getCurrentTimestamp();
    const updateFields = {
      display_name: data.displayName !== undefined ? String(data.displayName).trim() : user.display_name,
      email: data.email !== undefined ? String(data.email).trim().toLowerCase() : user.email,
      username: data.username !== undefined ? AuthService.normalizeUsername(data.username) : (user.username || ''),
      group_name: (data.groupName !== undefined || data.group_name !== undefined)
        ? String(data.groupName !== undefined ? data.groupName : data.group_name).trim().replace(/\s+/g, ' ').slice(0, 80)
        : (user.group_name || ''),
      role: data.role !== undefined ? String(data.role).trim().toUpperCase() : user.role,
      status: data.status !== undefined ? String(data.status).trim().toUpperCase() : user.status,
      updated_at: now
    };

    if (![CONFIG.ROLES.USER, CONFIG.ROLES.SUPER_ADMIN].includes(updateFields.role)) {
      throw new Error('Role tidak valid');
    }
    if (![CONFIG.USER_STATUS.ACTIVE, CONFIG.USER_STATUS.SUSPENDED, CONFIG.USER_STATUS.DELETED].includes(updateFields.status)) {
      throw new Error('Status pengguna tidak valid');
    }
    if (adminUserId === targetUserId && (updateFields.role !== CONFIG.ROLES.SUPER_ADMIN || updateFields.status !== CONFIG.USER_STATUS.ACTIVE)) {
      throw new Error('Anda tidak dapat mencabut hak akses atau menonaktifkan akun Super Admin Anda sendiri');
    }

    let shouldRevoke = false;
    if (data.password && String(data.password).trim().length > 0) {
      updateFields.password_hash = AuthService.hashPasswordV2(String(data.password).trim());
      shouldRevoke = true;
    }
    if (updateFields.status !== CONFIG.USER_STATUS.ACTIVE || (user.role === CONFIG.ROLES.SUPER_ADMIN && updateFields.role !== CONFIG.ROLES.SUPER_ADMIN)) {
      shouldRevoke = true;
    }
    if (shouldRevoke) {
      AuthService.revokeUserSessions(targetUserId);
    }

    Database.updateRowById(CONFIG.TABLES.USERS.name, 'user_id', targetUserId, updateFields);
    if (updateFields.group_name) {
      try { AuthService.ensureGroupExists(updateFields.group_name, adminUserId); } catch (e) {}
    }

    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: adminUserId,
      action: 'UPDATE_USER',
      entity_type: 'USER',
      entity_id: targetUserId,
      before_json: JSON.stringify(AuthService.sanitizeUser(user)),
      after_json: JSON.stringify(this._sanitizeAuditPayload(updateFields)),
      created_at: now
    });

    return true;
  },

  /**
   * Ubah Role User (USER <-> SUPER_ADMIN)
   */
  updateUserRole(adminUserId, targetUserId, newRole) {
    this.validateSuperAdmin(adminUserId);
    if (![CONFIG.ROLES.USER, CONFIG.ROLES.SUPER_ADMIN].includes(newRole)) {
      throw new Error('Role tidak valid');
    }

    if (adminUserId === targetUserId && newRole !== CONFIG.ROLES.SUPER_ADMIN) {
      throw new Error('Anda tidak dapat mencabut hak akses Super Admin dari akun Anda sendiri');
    }

    const now = Database.getCurrentTimestamp();
    Database.updateRowById(CONFIG.TABLES.USERS.name, 'user_id', targetUserId, {
      role: newRole,
      updated_at: now
    });

    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: adminUserId,
      action: 'UPDATE_USER_ROLE',
      entity_type: 'USER',
      entity_id: targetUserId,
      before_json: '',
      after_json: JSON.stringify({ newRole }),
      created_at: now
    });

    return true;
  },

  /**
   * Hapus User
   */
  deleteUser(adminUserId, targetUserId) {
    this.validateSuperAdmin(adminUserId);
    if (adminUserId === targetUserId) {
      throw new Error('Anda tidak dapat menghapus akun Anda sendiri');
    }

    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const user = allUsers.find(u => u.user_id === targetUserId);

    const success = Database.deleteRowById(CONFIG.TABLES.USERS.name, 'user_id', targetUserId);
    if (success) {
      AuthService.revokeUserSessions(targetUserId);
      const now = Database.getCurrentTimestamp();
      Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
        audit_id: Database.generateUUID(),
        actor_user_id: adminUserId,
        action: 'DELETE_USER',
        entity_type: 'USER',
        entity_id: targetUserId,
        before_json: user ? JSON.stringify(AuthService.sanitizeUser(user)) : '',
        after_json: '',
        created_at: now
      });
    }
    return success;
  },

  /**
   * Reset kata sandi pengguna ke kata sandi sementara (Khusus Super Admin)
   * @param {string} adminUserId
   * @param {string} targetUserId
   * @returns {Object} { temporaryPassword, targetEmail, targetDisplayName }
   */
  resetUserTemporaryPassword(adminUserId, targetUserId) {
    this.validateSuperAdmin(adminUserId);
    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const user = allUsers.find(u => u.user_id === targetUserId);
    if (!user) {
      throw new Error('Pengguna tidak ditemukan');
    }

    const randomDigits = Math.floor(100000 + Math.random() * 900000);
    const temporaryPassword = `SB#${randomDigits}`;
    const newHash = AuthService.hashPasswordV2(temporaryPassword);
    const now = Database.getCurrentTimestamp();

    Database.updateRowById(CONFIG.TABLES.USERS.name, 'user_id', targetUserId, {
      password_hash: newHash,
      updated_at: now
    });
    AuthService.revokeUserSessions(targetUserId);

    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: adminUserId,
      action: 'RESET_TEMP_PASSWORD',
      entity_type: 'USER',
      entity_id: targetUserId,
      before_json: '',
      after_json: JSON.stringify({ email: user.email }),
      created_at: now
    });

    return {
      temporaryPassword: temporaryPassword,
      targetEmail: user.email,
      targetDisplayName: user.display_name
    };
  },

  /**
   * Mengambil metadata kolom dan semua baris data untuk sebuah tabel entitas
   */
  getTableData(adminUserId, tableName) {
    this.validateSuperAdmin(adminUserId);
    const tableConfig = Object.values(CONFIG.TABLES).find(t => t.name === tableName);
    if (!tableConfig) throw new Error(`Tabel entitas '${tableName}' tidak ditemukan`);

    let rows = Database.getTableRows(tableConfig.name);
    let columns = tableConfig.columns.slice();
    let unusedCount = 0;
    let groupMemberCounts = null;

    if (tableConfig.name === CONFIG.TABLES.GROUPS.name) {
      groupMemberCounts = {};
      const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
      const existingGroupKeys = new Set(
        rows.map(g => String(g.normalized_name || g.name || '').trim().toLowerCase()).filter(Boolean)
      );
      let backfilledAny = false;
      allUsers.forEach(u => {
        if (u.status === CONFIG.USER_STATUS.SUSPENDED || u.status === CONFIG.USER_STATUS.DELETED) return;
        const gRaw = String(u.group_name || '').trim();
        const gKey = gRaw.toLowerCase();
        if (gKey) {
          groupMemberCounts[gKey] = (groupMemberCounts[gKey] || 0) + 1;
          // Auto-backfill kelompok dari user lama yang belum tercatat di tabel GROUPS
          if (!existingGroupKeys.has(gKey)) {
            try {
              AuthService.ensureGroupExists(gRaw, adminUserId);
              existingGroupKeys.add(gKey);
              backfilledAny = true;
            } catch (e) {}
          }
        }
      });
      if (backfilledAny) {
        rows = Database.getTableRows(tableConfig.name, { bypassCache: true });
      }
      columns = columns.concat(['member_count']);
    }

    const sanitizedRows = rows.map(r => {
      const copy = Object.assign({}, r);
      if (copy.password_hash) copy.password_hash = '********';
      if (groupMemberCounts !== null) {
        const key = String(copy.normalized_name || copy.name || '').trim().toLowerCase();
        const cnt = groupMemberCounts[key] || 0;
        copy.member_count = cnt === 0 ? '0 (Tidak Terpakai)' : `${cnt} Anggota`;
        copy._member_count_num = cnt;
        if (cnt === 0) unusedCount += 1;
      }
      return copy;
    });

    return {
      tableName: tableConfig.name,
      columns: columns,
      rows: sanitizedRows,
      unusedCount: unusedCount,
      allTables: Object.values(CONFIG.TABLES).map(t => ({ name: t.name, columnCount: t.columns.length }))
    };
  },

  /**
   * Menghapus seluruh kelompok di tabel GROUPS yang memiliki 0 anggota aktif di tabel USERS
   */
  cleanupUnusedGroups(adminUserId) {
    this.validateSuperAdmin(adminUserId);
    return Database.withWriteLock(() => {
      const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name, { bypassCache: true });
      const activeGroupSet = {};
      allUsers.forEach(u => {
        if (u.status === CONFIG.USER_STATUS.SUSPENDED || u.status === CONFIG.USER_STATUS.DELETED) return;
        const g = String(u.group_name || '').trim().toLowerCase();
        if (g) activeGroupSet[g] = true;
      });

      const allGroups = Database.getTableRows(CONFIG.TABLES.GROUPS.name, { bypassCache: true });
      const unusedGroups = allGroups.filter(g => {
        const key = String(g.normalized_name || g.name || '').trim().toLowerCase();
        return !activeGroupSet[key];
      });

      if (unusedGroups.length === 0) {
        return { deletedCount: 0, deletedNames: [] };
      }

      const unusedIds = new Set(unusedGroups.map(g => g.group_id));
      const deletedNames = unusedGroups.map(g => g.name || g.group_id);

      if (typeof Database.deleteRowsWhere === 'function') {
        Database.deleteRowsWhere(CONFIG.TABLES.GROUPS.name, g => unusedIds.has(g.group_id));
      } else {
        const kept = allGroups.filter(g => !unusedIds.has(g.group_id));
        Database.setTableRows(CONFIG.TABLES.GROUPS.name, kept);
      }

      Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
        audit_id: Database.generateUUID(),
        actor_user_id: adminUserId,
        action: 'CLEANUP_UNUSED_GROUPS',
        entity_type: 'GROUPS',
        entity_id: 'BATCH',
        before_json: '',
        after_json: JSON.stringify({ deletedCount: deletedNames.length, deletedNames: deletedNames }),
        created_at: Database.getCurrentTimestamp()
      });

      return { deletedCount: deletedNames.length, deletedNames: deletedNames };
    });
  },

  /**
   * Validasi data baris entitas sesuai standar sistem
   */
  validateTableRowData(tableName, rowData, isEdit) {
    const tableConfig = Object.values(CONFIG.TABLES).find(t => t.name === tableName);
    if (!tableConfig) throw new Error(`Tabel '${tableName}' tidak terdaftar di sistem`);

    tableConfig.columns.forEach(col => {
      const val = rowData[col];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        const strVal = String(val).trim();
        const colLower = col.toLowerCase();

        // 1. Validasi ID format
        if (colLower.endsWith('_id') || colLower === 'membership_id' || colLower === 'audit_id' || colLower === 'content_id') {
          if (!/^[a-z0-9_-]+$/i.test(strVal)) {
            throw new Error(`Format ID '${col}' tidak valid ("${strVal}"). Hanya alfanumerik, dash (-), dan underscore (_) yang diizinkan.`);
          }
        }

        // 2. Validasi Email format
        if (colLower === 'email') {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
            throw new Error(`Format email '${strVal}' pada kolom '${col}' tidak valid.`);
          }
        }

        // 3. Validasi Angka Numerik
        if (['total_amount', 'amount', 'share_amount'].includes(colLower)) {
          if (isNaN(Number(strVal)) || Number(strVal) < 0) {
            throw new Error(`Kolom '${col}' harus berupa angka valid non-negatif.`);
          }
        }

        // 4. Validasi JSON
        if (colLower.endsWith('_json')) {
          try {
            JSON.parse(strVal);
          } catch (e) {
            throw new Error(`Kolom '${col}' harus berupa format JSON valid: ${e.message}`);
          }
        }
      }
    });
  },

  /**
   * Tambah baris baru ke tabel entitas
   */
  insertTableRow(adminUserId, tableName, rowData) {
    this.validateSuperAdmin(adminUserId);
    const tableConfig = Object.values(CONFIG.TABLES).find(t => t.name === tableName);
    if (!tableConfig) throw new Error(`Tabel '${tableName}' tidak valid`);

    const now = Database.getCurrentTimestamp();
    const newRow = Object.assign({}, rowData);

    const pkCol = tableConfig.columns[0];
    if (pkCol && (!newRow[pkCol] || String(newRow[pkCol]).trim() === '')) {
      newRow[pkCol] = Database.generateUUID();
    }

    // Otomasi timestamp created_at dan updated_at
    if (tableConfig.columns.includes('created_at')) {
      newRow.created_at = now;
    }
    if (tableConfig.columns.includes('updated_at')) {
      newRow.updated_at = now;
    }

    if (tableName === CONFIG.TABLES.USERS.name && newRow.password) {
      newRow.password_hash = AuthService.hashPassword(newRow.password);
      delete newRow.password;
    }

    // Validasi integritas & standar data
    this.validateTableRowData(tableName, newRow, false);

    Database.insertRow(tableName, newRow);

    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: adminUserId,
      action: 'INSERT_TABLE_ROW',
      entity_type: tableName,
      entity_id: String(newRow[pkCol] || ''),
      before_json: '',
      after_json: JSON.stringify(this._sanitizeAuditPayload(newRow)),
      created_at: now
    });

    return newRow;
  },

  /**
   * Update baris pada tabel entitas
   */
  updateTableRow(adminUserId, tableName, idColumn, idValue, rowData) {
    this.validateSuperAdmin(adminUserId);
    const tableConfig = Object.values(CONFIG.TABLES).find(t => t.name === tableName);
    if (!tableConfig) throw new Error(`Tabel '${tableName}' tidak valid`);

    const now = Database.getCurrentTimestamp();
    const updateFields = Object.assign({}, rowData);

    if (tableConfig.columns.includes('updated_at')) {
      updateFields.updated_at = now;
    }

    if (tableName === CONFIG.TABLES.USERS.name && updateFields.password) {
      updateFields.password_hash = AuthService.hashPasswordV2(updateFields.password);
      delete updateFields.password;
      AuthService.revokeUserSessions(String(idValue));
    } else if (tableName === CONFIG.TABLES.USERS.name && updateFields.password_hash === '********') {
      delete updateFields.password_hash;
    }
    if (tableName === CONFIG.TABLES.USERS.name && updateFields.status && String(updateFields.status).toUpperCase() !== CONFIG.USER_STATUS.ACTIVE) {
      AuthService.revokeUserSessions(String(idValue));
    }

    // Validasi integritas & standar data
    this.validateTableRowData(tableName, updateFields, true);

    const success = Database.updateRowById(tableName, idColumn, idValue, updateFields);

    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: adminUserId,
      action: 'UPDATE_TABLE_ROW',
      entity_type: tableName,
      entity_id: String(idValue),
      before_json: '',
      after_json: JSON.stringify(this._sanitizeAuditPayload(updateFields)),
      created_at: now
    });

    return success;
  },

  /**
   * Menghitung statistik KPI & data grafik analitik untuk Dashboard Super Admin
   * @param {string} adminUserId
   * @returns {Object}
   */
  getAdminDashboardStats(adminUserId) {
    this.validateSuperAdmin(adminUserId);
    const users = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const expenses = Database.getTableRows(CONFIG.TABLES.EXPENSES.name);
    const reimbs = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name);

    const activeUsers = users.filter(u => u.status === CONFIG.USER_STATUS.ACTIVE);
    const groupSet = {};
    users.forEach(u => {
      const g = String(u.group_name || '').trim();
      if (g) groupSet[g.toLowerCase()] = g;
    });

    const activeExpenses = expenses.filter(e => e.status === CONFIG.EXPENSE_STATUS.ACTIVE);
    const totalVolume = activeExpenses.reduce((sum, e) => sum + (Number(e.total_amount) || 0), 0);

    const validReimbs = reimbs.filter(r => r.status !== CONFIG.REIMBURSEMENT_STATUS.CANCELLED);
    const paidReimbs = validReimbs.filter(r => r.status === CONFIG.REIMBURSEMENT_STATUS.PAID);
    const pendingReimbs = validReimbs.filter(r => r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED);
    const paidAmount = paidReimbs.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const pendingAmount = pendingReimbs.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const settlementRate = validReimbs.length > 0 ? Math.round((paidReimbs.length / validReimbs.length) * 100) : 100;

    // Tren 6 bulan terakhir
    const now = new Date();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const monthlyTrend = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyTrend.push({
        ym: ym,
        label: monthNames[d.getMonth()],
        count: 0,
        volume: 0
      });
    }

    const thisMonthYm = monthlyTrend[monthlyTrend.length - 1].ym;
    let thisMonthCount = 0;
    let thisMonthVolume = 0;
    const categoryMap = {};

    activeExpenses.forEach(e => {
      const amt = Number(e.total_amount) || 0;
      const dateStr = String(e.expense_date || e.created_at || '');
      const ym = dateStr.slice(0, 7);
      const slot = monthlyTrend.find(m => m.ym === ym);
      if (slot) {
        slot.count += 1;
        slot.volume += amt;
      }
      if (ym === thisMonthYm) {
        thisMonthCount += 1;
        thisMonthVolume += amt;
      }

      const rawCats = String(e.category || 'Lainnya').split(',').map(c => c.trim()).filter(Boolean);
      const primaryCat = rawCats[0] || 'Lainnya';
      if (!categoryMap[primaryCat]) {
        categoryMap[primaryCat] = { category: primaryCat, count: 0, volume: 0 };
      }
      categoryMap[primaryCat].count += 1;
      categoryMap[primaryCat].volume += amt;
    });

    const categoryBreakdown = Object.keys(categoryMap)
      .map(k => categoryMap[k])
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 6);

    return {
      kpi: {
        totalUsers: users.length,
        activeUsers: activeUsers.length,
        totalGroups: Object.keys(groupSet).length,
        totalExpenses: activeExpenses.length,
        totalVolume: totalVolume,
        paidCount: paidReimbs.length,
        pendingCount: pendingReimbs.length,
        paidAmount: paidAmount,
        pendingAmount: pendingAmount,
        settlementRate: settlementRate,
        thisMonthCount: thisMonthCount,
        thisMonthVolume: thisMonthVolume
      },
      monthlyTrend: monthlyTrend,
      categoryBreakdown: categoryBreakdown
    };
  },

  /**
   * Hapus baris dari tabel entitas
   */
  deleteTableRow(adminUserId, tableName, idColumn, idValue) {
    this.validateSuperAdmin(adminUserId);
    if (tableName === CONFIG.TABLES.USERS.name && idColumn === 'user_id' && idValue === adminUserId) {
      throw new Error('Anda tidak dapat menghapus akun Anda sendiri');
    }

    const success = Database.deleteRowById(tableName, idColumn, idValue);
    if (success) {
      const now = Database.getCurrentTimestamp();
      Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
        audit_id: Database.generateUUID(),
        actor_user_id: adminUserId,
        action: 'DELETE_TABLE_ROW',
        entity_type: tableName,
        entity_id: String(idValue),
        before_json: '',
        after_json: '',
        created_at: now
      });
    }
    return success;
  },

  /**
   * Reset isi satu tabel entitas tertentu (Khusus Super Admin)
   * Untuk tabel USERS, akun SUPER_ADMIN tetap dipertahankan agar sistem tidak terkunci.
   */
  resetTableData(adminUserId, tableName) {
    this.validateSuperAdmin(adminUserId);
    const targetTable = String(tableName || '').trim().toUpperCase();
    const tableConfig = Object.values(CONFIG.TABLES).find(t => t.name === targetTable);
    if (!tableConfig) {
      throw new Error(`Tabel '${targetTable}' tidak terdaftar di sistem.`);
    }

    const beforeRows = Database.getTableRows(targetTable);
    let keptRows = [];
    if (targetTable === CONFIG.TABLES.USERS.name) {
      keptRows = beforeRows.filter(u => u.role === CONFIG.ROLES.SUPER_ADMIN || u.user_id === adminUserId);
    }

    Database.setTableRows(targetTable, keptRows);
    const deletedCount = Math.max(0, beforeRows.length - keptRows.length);

    const now = Database.getCurrentTimestamp();
    if (targetTable !== CONFIG.TABLES.AUDIT_LOGS.name) {
      try {
        Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
          audit_id: Database.generateUUID(),
          actor_user_id: adminUserId,
          action: 'RESET_SINGLE_TABLE',
          entity_type: targetTable,
          entity_id: targetTable,
          before_json: JSON.stringify({ rowCount: beforeRows.length }),
          after_json: JSON.stringify({ keptCount: keptRows.length, deletedCount: deletedCount }),
          created_at: now
        });
      } catch (e) {}
    }

    return {
      success: true,
      tableName: targetTable,
      deletedCount: deletedCount,
      keptCount: keptRows.length
    };
  }
};
