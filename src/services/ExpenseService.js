/**
 * ExpenseService.js — Manajemen Bon, Pembagian (Split), Riwayat, & Rekomendasi Tagihan (V2)
 * Mendukung pencatatan bon langsung (personal/P2P), peserta hibrida (terdaftar/tamu),
 * dan rekomendasi bon yang belum dibayar.
 */

const ExpenseService = {
  /**
   * Ekstraksi peta nama peserta (termasuk tamu tanpa akun) dari formula_inputs_json
   * @param {Object} expense
   * @returns {Object} { [user_id]: display_name }
   */
  _getParticipantNameMap(expense) {
    const map = {};
    if (!expense || !expense.formula_inputs_json) return map;
    try {
      const parsed = JSON.parse(expense.formula_inputs_json);
      const list = parsed.participants || (Array.isArray(parsed) ? parsed : []);
      list.forEach(p => {
        if (p.user_id && p.display_name) {
          map[p.user_id] = p.display_name;
        }
      });
    } catch (e) {}
    return map;
  },

  /**
   * Mencatat Bon Baru (Direct Split tanpa perlu grup)
   * @param {string} userId - Pencatat transaksi
   * @param {Object} data - Payload transaksi
   * @returns {Object} Data bon dan rincian bagian peserta
   */
  createExpense(userId, data) {
    const execCreate = () => {
    const title = String(data.title || '').trim();
    const totalAmount = Math.round(Number(data.total_amount));
    const payerUserId = String(data.payer_user_id || userId).trim();
    const splitMethod = data.split_method || CONFIG.SPLIT_METHOD.EQUAL;
    const participants = data.participants || []; // Array of { user_id, display_name, weight }
    const groupId = String(data.group_id || 'direct_p2p').trim();

    if (!title) throw new Error('Nama bon / transaksi wajib diisi');
    if (isNaN(totalAmount) || totalAmount <= 0) throw new Error('Nominal pengeluaran harus lebih besar dari 0');
    if (participants.length === 0) throw new Error('Minimal harus ada 1 peserta pembagian');

    // Pastikan pembayar ada di daftar user
    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const payer = allUsers.find(u => u.user_id === payerUserId) || { user_id: payerUserId, display_name: 'Pembayar' };

    // Format peserta (bisa user terdaftar atau guest)
    const normalizedParticipants = participants.map(p => {
      let uid = p.user_id;
      let name = p.display_name;

      if (!uid) {
        uid = 'guest_' + Database.generateUUID().substring(3, 10);
      }
      if (!name) {
        const found = allUsers.find(u => u.user_id === uid);
        name = found ? found.display_name : 'Teman';
      }
      return {
        user_id: uid,
        display_name: name,
        weight: Number(p.weight) || 1
      };
    });

    // Hitung pembagian (Shares)
    let calculatedShares = [];
    let formulaSnapshot = '';
    let formulaInputsJson = '';

    // 1. Dukungan Mode ITEMIZED (Split Bon Per Item & Pajak/Layanan)
    if (data.split_type === 'ITEMIZED' || (data.items && data.items.length > 0)) {
      calculatedShares = normalizedParticipants.map((np, idx) => {
        const rawAmt = Number(participants[idx] && participants[idx].share_amount);
        const shareAmt = isNaN(rawAmt) ? 0 : Math.round(rawAmt);
        if (shareAmt < 0) throw new Error('Nominal pembagian peserta tidak boleh negatif');
        return {
          user_id: np.user_id,
          input_value: 1,
          share_amount: shareAmt
        };
      });
      formulaSnapshot = 'ITEMIZED';
      formulaInputsJson = JSON.stringify({
        split_type: 'ITEMIZED',
        items: data.items || [],
        discount_amount: Number(data.discount_amount) || 0,
        tax_rate: Number(data.tax_rate) || 0,
        tax_amount: Number(data.tax_amount) || 0,
        service_amount: Number(data.service_amount) || 0,
        other_expenses: data.other_expenses || [],
        custom_expenses: data.custom_expenses || [],
        category_fees: data.category_fees || {},
        participant_custom_assignments: data.participant_custom_assignments || {},
        active_categories: data.active_categories || [],
        tax_service: (Number(data.tax_amount) || 0) + (Number(data.service_amount) || 0),
        participants: participants
      });
    }
    // 2. Cek apakah client telah mengirimkan share_amount presisi yang sudah dihitung dan cocok 100%
    else if (participants.length > 0 &&
      participants.every(p => typeof p.share_amount === 'number' && p.share_amount > 0) &&
      participants.reduce((sum, p) => sum + p.share_amount, 0) === totalAmount) {
      calculatedShares = participants.map(p => ({
        user_id: p.user_id,
        input_value: p.weight || 1,
        share_amount: p.share_amount
      }));
      formulaSnapshot = (splitMethod === CONFIG.SPLIT_METHOD.EQUAL) ? 'EQUAL' : 'FORMULA_CONFIRMED';
      formulaInputsJson = JSON.stringify({
        split_type: 'CONFIRMED',
        participants: normalizedParticipants
      });
    } else if (splitMethod === CONFIG.SPLIT_METHOD.EQUAL) {
      const uids = normalizedParticipants.map(p => p.user_id);
      calculatedShares = MathParser.calculateEqualSplit(totalAmount, uids, payerUserId);
      formulaSnapshot = 'EQUAL';
      formulaInputsJson = JSON.stringify({
        split_type: 'EQUAL',
        participants: normalizedParticipants
      });
    } else {
      formulaSnapshot = data.expression || '(bobot / total_bobot) * total_amount';
      formulaInputsJson = JSON.stringify({
        split_type: 'RATIO',
        expression: formulaSnapshot,
        participants: normalizedParticipants
      });
      calculatedShares = MathParser.calculateRatioSplit(totalAmount, normalizedParticipants, payerUserId);
    }

    // Validasi total shares harus 100% sama dengan totalAmount
    const sumShares = calculatedShares.reduce((sum, s) => sum + s.share_amount, 0);
    if (sumShares !== totalAmount) {
      throw new Error(`Total pembagian (${sumShares}) tidak cocok dengan total bon (${totalAmount})`);
    }

    const now = Database.getCurrentTimestamp();
    const rawIdempKey = String(data.idempotency_key || '').trim();
    const clientExpId = String(data.expense_id || data.client_expense_id || '').trim();
    const scopedIdempCacheKey = rawIdempKey ? ('idemp_exp:' + userId + ':' + rawIdempKey) : '';
    let cachedExpId = '';
    if (scopedIdempCacheKey && typeof CacheService !== 'undefined') {
      try {
        cachedExpId = CacheService.getScriptCache().get(scopedIdempCacheKey) || '';
      } catch (e) {}
    }
    const expenseId = cachedExpId || clientExpId || Database.generateUUID();

    // Idempotency & Anti-IDOR: Pastikan bon yang sudah ada memang milik/terkait userId
    const existingExp = Database.getTableRows(CONFIG.TABLES.EXPENSES.name, { bypassCache: true })
      .filter(e => e.expense_id === expenseId);
    if (existingExp.length > 0) {
      const ownerExp = existingExp[0];
      if (ownerExp.created_by_user_id !== userId && ownerExp.payer_user_id !== userId) {
        throw new Error('Akses ditolak: ID bon sudah digunakan oleh pengguna lain');
      }
      Logger.log('Idempotent createExpense: mengembalikan bon yang sudah ada ' + expenseId);
      return {
        expense: ownerExp,
        shares: Database.getTableRows(CONFIG.TABLES.EXPENSE_SHARES.name, { bypassCache: true })
          .filter(s => s.expense_id === expenseId),
        idempotent: true
      };
    }

    // 1. Simpan Data EXPENSES
    const newExpense = {
      expense_id: expenseId,
      group_id: groupId,
      title: title,
      description: String(data.description || '').trim(),
      category: String(data.category || 'Makan & Minum').trim(),
      total_amount: totalAmount,
      currency: 'IDR',
      payer_user_id: payerUserId,
      created_by_user_id: userId,
      expense_date: data.expense_date || now.split('T')[0],
      split_method: splitMethod,
      formula_id: '',
      formula_snapshot: formulaSnapshot,
      formula_inputs_json: formulaInputsJson,
      status: CONFIG.EXPENSE_STATUS.ACTIVE,
      cancelled_at: '',
      created_at: now,
      updated_at: now
    };
    Database.insertRow(CONFIG.TABLES.EXPENSES.name, newExpense);

    if (scopedIdempCacheKey && typeof CacheService !== 'undefined') {
      try {
        CacheService.getScriptCache().put(scopedIdempCacheKey, expenseId, 600);
      } catch (e) {}
    }

    // 2. Simpan Data EXPENSE_SHARES (termasuk display_name agar nama guest tersimpan permanen)
    const shareRows = calculatedShares.map(s => {
      const pInfo = normalizedParticipants.find(p => p.user_id === s.user_id);
      return {
        expense_share_id: Database.generateUUID(),
        expense_id: expenseId,
        user_id: s.user_id,
        display_name: (pInfo && pInfo.display_name) ? String(pInfo.display_name).trim() : '',
        input_value: s.input_value || 1,
        share_amount: s.share_amount,
        created_at: now,
        updated_at: now
      };
    });
    Database.insertRows(CONFIG.TABLES.EXPENSE_SHARES.name, shareRows);

    // 3. Otomatis buat tagihan REIMBURSEMENTS untuk peserta selain pembayar
    const reimbursements = [];
    calculatedShares.forEach(s => {
      if (s.user_id !== payerUserId && s.share_amount > 0) {
        const pInfo = normalizedParticipants.find(p => p.user_id === s.user_id);
        const isGuest = String(s.user_id).startsWith('guest_');

        reimbursements.push({
          reimbursement_id: Database.generateUUID(),
          group_id: groupId,
          expense_id: expenseId,
          from_user_id: s.user_id, // Yang berhutang
          to_user_id: payerUserId,  // Yang membayari
          amount: s.share_amount,
          status: CONFIG.REIMBURSEMENT_STATUS.RECORDED,
          paid_at: '',
          recorded_by_user_id: userId,
          note: isGuest ? `[${expenseId}] Bagian bon: ${title} (Peserta Tamu Tanpa Akun)` : `[${expenseId}] Bagian bon: ${title}`,
          created_at: now,
          updated_at: now
        });
      }
    });
    if (reimbursements.length > 0) {
      Database.insertRows(CONFIG.TABLES.REIMBURSEMENTS.name, reimbursements);
    }

    // 4. Catat Audit Log
    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: userId,
      action: 'CREATE_EXPENSE_DIRECT',
      entity_type: 'EXPENSE',
      entity_id: expenseId,
      before_json: '',
      after_json: JSON.stringify({ title, totalAmount, payerUserId, participantCount: participants.length }),
      created_at: now
    });

    return {
      expense: newExpense,
      shares: shareRows
    };
    };
    return (typeof Database.withWriteLock === 'function') ? Database.withWriteLock(execCreate) : execCreate();
  },

  /**
   * Mengambil semua bon di mana pengguna terlibat (sebagai pembayar ATAU peserta)
   * Dioptimasi dengan O(1) HashMap lookup (menghindari O(N x M) scan)
   * @param {string} userId
   * @returns {Array<Object>}
   */
  getUserExpenses(userId) {
    const allExpenses = Database.getTableRows(CONFIG.TABLES.EXPENSES.name);
    const allShares = Database.getTableRows(CONFIG.TABLES.EXPENSE_SHARES.name);
    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const allReimbursements = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name);

    const userMap = {};
    for (let i = 0; i < allUsers.length; i++) {
      userMap[allUsers[i].user_id] = allUsers[i];
    }

    const sharesByExp = {};
    const userParticipatingExpIds = {};
    for (let i = 0; i < allShares.length; i++) {
      const s = allShares[i];
      if (!sharesByExp[s.expense_id]) sharesByExp[s.expense_id] = [];
      sharesByExp[s.expense_id].push(s);
      if (s.user_id === userId) userParticipatingExpIds[s.expense_id] = true;
    }

    const reimbsByExpId = {};
    const unindexedReimbs = [];
    for (let i = 0; i < allReimbursements.length; i++) {
      const r = allReimbursements[i];
      const explicitId = r.expense_id ? String(r.expense_id).trim().toLowerCase() : '';
      const match = (!explicitId && r.note) ? String(r.note).match(/^\[([^\]]+)\]/) : null;
      const resolvedKey = explicitId || (match && match[1] ? match[1].toLowerCase() : '');
      if (resolvedKey) {
        if (!reimbsByExpId[resolvedKey]) reimbsByExpId[resolvedKey] = [];
        reimbsByExpId[resolvedKey].push(r);
      } else {
        unindexedReimbs.push(r);
      }
    }

    const currentUser = userMap[userId];
    const isSuperAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;

    // Filter bon: Jika Super Admin, tampilkan SEMUA bon di tabel (ACTIVE + CANCELLED)
    // Jika pengguna biasa, filter bon ACTIVE di mana user adalah pembayar ATAU peserta
    const targetExpenses = allExpenses.filter(exp => {
      if (isSuperAdmin) return true;
      if (exp.status !== CONFIG.EXPENSE_STATUS.ACTIVE) return false;
      return (exp.payer_user_id === userId) || Boolean(userParticipatingExpIds[exp.expense_id]);
    });

    // Urutkan dari yang terbaru
    targetExpenses.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    return targetExpenses.map(exp => {
      const guestNames = this._getParticipantNameMap(exp);
      const payer = userMap[exp.payer_user_id];
      const payerName = payer ? payer.display_name : (guestNames[exp.payer_user_id] || (String(exp.payer_user_id).startsWith('guest_') ? 'Tamu' : 'Pengguna'));

      const rawExpShares = sharesByExp[exp.expense_id] || [];
      const shares = rawExpShares.map(s => {
        const participant = userMap[s.user_id];
        const displayName = participant
          ? participant.display_name
          : (s.display_name || guestNames[s.user_id] || (String(s.user_id).startsWith('guest_') ? 'Tamu' : 'Pengguna'));

        return {
          user_id: s.user_id,
          display_name: displayName,
          input_value: s.input_value,
          share_amount: s.share_amount
        };
      });

      const expIdLower = String(exp.expense_id || '').toLowerCase();
      const expTitleLower = String(exp.title || '').toLowerCase();
      const indexedReimbs = reimbsByExpId[expIdLower] || [];
      const expReimbs = indexedReimbs.length > 0
        ? indexedReimbs
        : unindexedReimbs.filter(r => r.note && (String(r.note).toLowerCase().includes(expIdLower) || (expTitleLower && String(r.note).toLowerCase().includes(expTitleLower))));

      // Status pembayaran user aktif pada bon ini
      const myShare = shares.find(s => s.user_id === userId);
      let myPaymentStatus = 'NONE';
      if (exp.payer_user_id === userId) {
        myPaymentStatus = 'PAYER';
      } else if (myShare) {
        const hasPaid = expReimbs.some(r =>
          r.from_user_id === userId &&
          r.to_user_id === exp.payer_user_id &&
          r.status === CONFIG.REIMBURSEMENT_STATUS.PAID
        );
        myPaymentStatus = hasPaid ? 'PAID' : 'PENDING';
      } else if (isSuperAdmin) {
        const nonPayerShares = shares.filter(s => s.user_id !== exp.payer_user_id);
        const allSettled = (nonPayerShares.length > 0) && nonPayerShares.every(s => {
          const r = expReimbs.find(x => x.from_user_id === s.user_id);
          return r && r.status === CONFIG.REIMBURSEMENT_STATUS.PAID;
        });
        myPaymentStatus = allSettled ? 'PAID' : 'PENDING';
      }

      // Resolusi nama kelompok bon: prioritaskan irisan kelompok terbanyak antar peserta bon, fallback ke grup pertama pembayar/pembuat
      const creator = userMap[exp.created_by_user_id];
      const groupVotes = {};
      const groupDisplay = {};
      const participantUsers = [payer, creator].concat(rawExpShares.map(s => userMap[s.user_id])).filter(Boolean);
      const seenVoteUsers = {};
      participantUsers.forEach(u => {
        if (!u || !u.user_id || seenVoteUsers[u.user_id]) return;
        seenVoteUsers[u.user_id] = true;
        const uGroups = (typeof AuthService !== 'undefined' && typeof AuthService.parseGroupNames === 'function')
          ? AuthService.parseGroupNames(u.group_name)
          : String(u.group_name || '').split(',').map(s => s.trim()).filter(Boolean);
        uGroups.forEach(g => {
          const key = g.toLowerCase();
          groupVotes[key] = (groupVotes[key] || 0) + 1;
          if (!groupDisplay[key]) groupDisplay[key] = g;
        });
      });
      let resolvedGroupName = '';
      let maxVotes = 0;
      Object.keys(groupVotes).forEach(k => {
        if (groupVotes[k] > maxVotes) {
          maxVotes = groupVotes[k];
          resolvedGroupName = groupDisplay[k];
        }
      });

      return Object.assign({}, exp, {
        payer_name: payerName,
        group_name: resolvedGroupName,
        shares: shares,
        my_payment_status: myPaymentStatus,
        my_share_amount: myShare ? myShare.share_amount : 0
      });
    });
  },

  /**
   * Rekomendasi Bon yang Belum Dibayar oleh Pengguna Aktif (O(1) Lookup)
   * @param {string} userId
   * @returns {Array<Object>}
   */
  getUnpaidRecommendations(userId) {
    const allReimbs = Database.queryRows(
      CONFIG.TABLES.REIMBURSEMENTS.name,
      r => r.from_user_id === userId && r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED
    );
    if (allReimbs.length === 0) return [];

    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const allBanks = Database.getTableRows(CONFIG.TABLES.BANK_ACCOUNTS.name);
    const allExpenses = Database.getTableRows(CONFIG.TABLES.EXPENSES.name);

    const userMap = {};
    for (let i = 0; i < allUsers.length; i++) userMap[allUsers[i].user_id] = allUsers[i];

    const publicBanksByUser = {};
    for (let i = 0; i < allBanks.length; i++) {
      const b = allBanks[i];
      if (b.status === CONFIG.BANK_STATUS.ACTIVE && b.visibility === CONFIG.BANK_VISIBILITY.PUBLIC) {
        if (!publicBanksByUser[b.user_id]) publicBanksByUser[b.user_id] = [];
        publicBanksByUser[b.user_id].push(b);
      }
    }

    const expById = {};
    for (let i = 0; i < allExpenses.length; i++) {
      expById[String(allExpenses[i].expense_id || '').toLowerCase()] = allExpenses[i];
    }

    return allReimbs.map(r => {
      const toUser = userMap[r.to_user_id];
      const receiverBanks = publicBanksByUser[r.to_user_id] || [];
      const idMatch = r.note ? String(r.note).match(/^\[([^\]]+)\]/) : null;
      let expMatch = (idMatch && idMatch[1]) ? expById[idMatch[1].toLowerCase()] : null;
      if (!expMatch && r.note) {
        expMatch = allExpenses.find(e => r.note.includes(e.expense_id) || (e.title && r.note.includes(e.title)));
      }

      // Ambil judul bon bersih tanpa prefix ID apapun
      let cleanTitle = expMatch ? expMatch.title : '';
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
        amount: Number(r.amount),
        formatted_amount: Database.formatCurrency(r.amount),
        title: cleanTitle,
        note: cleanTitle,
        created_at: r.created_at,
        expense_date: expMatch ? expMatch.expense_date : Database.safeIsoDateString(r.created_at),
        receiver_banks: receiverBanks
      };
    });
  },

  /**
   * Mengambil seluruh data agregasi dashboard beranda sekaligus (Batch RPC)
   * Mengurangi latensi roundtrip jaringan dari 3 RPC terpisah menjadi 1 eksekusi cepat.
   * @param {string} userId
   * @returns {Object} { balances, unpaidRecommendations, expenses }
   */
  getHomeDashboardData(userId) {
    return {
      balances: BalanceService.getUserOverallBalances(userId),
      unpaidRecommendations: this.getUnpaidRecommendations(userId),
      expenses: this.getUserExpenses(userId)
    };
  },

  /**
   * Mengambil detail satu bon beserta review status pembayaran tiap peserta
   * @param {string} expenseId
   * @param {string} userId
   * @returns {Object}
   */
  getExpenseDetail(expenseId, userId) {
    const expenses = Database.queryRows(CONFIG.TABLES.EXPENSES.name, e => e.expense_id === expenseId);
    if (expenses.length === 0) throw new Error('Bon tidak ditemukan');
    const expense = expenses[0];

    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const userMap = {};
    for (let i = 0; i < allUsers.length; i++) userMap[allUsers[i].user_id] = allUsers[i];

    const rawShares = Database.queryRows(
      CONFIG.TABLES.EXPENSE_SHARES.name,
      s => s.expense_id === expenseId
    );

    // Anti-IDOR: Hanya pembuat, pembayar, peserta bon, atau Super Admin yang boleh mengakses detail bon
    const currentUser = userMap[userId];
    const isSuperAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;
    const isInvolved = (expense.created_by_user_id === userId) ||
      (expense.payer_user_id === userId) ||
      rawShares.some(s => s.user_id === userId);
    if (!isInvolved && !isSuperAdmin) {
      throw new Error('Akses ditolak: Anda tidak memiliki izin untuk melihat detail bon ini');
    }

    const allReimbs = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name);
    const guestNames = this._getParticipantNameMap(expense);
    const payer = userMap[expense.payer_user_id];
    const payerBanks = AuthService.getBankAccounts(expense.payer_user_id, userId);

    const shares = rawShares.map(s => {
      const user = userMap[s.user_id];
      const isPayer = (s.user_id === expense.payer_user_id);
      const isGuest = String(s.user_id).startsWith('guest_');

      // Cari status tagihan reimbursement untuk peserta ini (prioritas mutlak kolom expense_id, fallback [expenseId])
      const matchingReimb = allReimbs.find(r =>
        r.from_user_id === s.user_id &&
        r.to_user_id === expense.payer_user_id &&
        ((r.expense_id && r.expense_id === expenseId) || (r.note && r.note.includes('[' + expenseId + ']')))
      );

      let paymentStatus = 'RECORDED';
      let reimbursementId = null;
      let paidAt = '';
      let proofAttachment = null;

      if (isPayer) {
        paymentStatus = 'PAYER';
      } else if (matchingReimb) {
        paymentStatus = matchingReimb.status;
        reimbursementId = matchingReimb.reimbursement_id;
        paidAt = matchingReimb.paid_at || '';

        if (matchingReimb.proof_drive_file_id) {
          proofAttachment = {
            attachment_id: reimbursementId,
            file_name: matchingReimb.proof_file_name || 'bukti-transfer',
            drive_file_id: matchingReimb.proof_drive_file_id
          };
        }
      }

      return {
        expense_share_id: s.expense_share_id,
        user_id: s.user_id,
        display_name: user ? user.display_name : (s.display_name || guestNames[s.user_id] || (isGuest ? 'Tamu' : 'Pengguna')),
        input_value: s.input_value,
        share_amount: s.share_amount,
        payment_status: paymentStatus,
        reimbursement_id: reimbursementId,
        paid_at: paidAt,
        proof_attachment: proofAttachment
      };
    });

    const attachments = [];

    return {
      expense: expense,
      payer_name: payer ? payer.display_name : (guestNames[expense.payer_user_id] || (String(expense.payer_user_id).startsWith('guest_') ? 'Tamu' : 'Pengguna')),
      payer_banks: payerBanks,
      shares: shares,
      attachments: attachments
    };
  },

  /**
   * Menandai atau membatalkan status lunas seorang peserta bon oleh user pencatat / pembayar
   * @param {string} userId - Pengguna yang melakukan review status
   * @param {string} expenseId - ID Bon
   * @param {string} participantUserId - ID Peserta yang ditandai
   * @param {boolean} isPaid - true jika ditandai Lunas, false jika Batal Lunas
   * @returns {Object}
   */
  toggleParticipantPayment(userId, expenseId, participantUserId, isPaid) {
    const execToggle = () => {
    const expenses = Database.queryRows(CONFIG.TABLES.EXPENSES.name, e => e.expense_id === expenseId);
    if (expenses.length === 0) throw new Error('Bon tidak ditemukan');
    const expense = expenses[0];

    // Idempotency: Jika sudah berstatus dibatalkan, langsung kembalikan true
    if (expense.status === CONFIG.EXPENSE_STATUS.CANCELLED) {
      return true;
    }

    const currentUser = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId)[0];
    const isPayer = (expense.payer_user_id === userId);
    const isCreator = (expense.created_by_user_id === userId);
    const isAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;

    if (!isPayer && !isCreator && !isAdmin) {
      throw new Error('Hanya pencatat atau pembayar bon yang dapat mereview dan mengubah status pembayaran peserta');
    }

    const now = Database.getCurrentTimestamp();
    const allReimbs = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name);
    const matchingReimb = allReimbs.find(r =>
      r.from_user_id === participantUserId &&
      r.to_user_id === expense.payer_user_id &&
      ((r.expense_id && r.expense_id === expenseId) || (r.note && r.note.includes('[' + expenseId + ']')))
    );

    const newStatus = isPaid ? CONFIG.REIMBURSEMENT_STATUS.PAID : CONFIG.REIMBURSEMENT_STATUS.RECORDED;

    if (matchingReimb) {
      // Idempotency: Jika status sudah sesuai target, langsung kembalikan sukses tanpa re-write
      if (matchingReimb.status === newStatus) {
        return {
          success: true,
          expenseId: expenseId,
          participantUserId: participantUserId,
          isPaid: isPaid,
          idempotent: true
        };
      }

      Database.updateRowById(
        CONFIG.TABLES.REIMBURSEMENTS.name,
        'reimbursement_id',
        matchingReimb.reimbursement_id,
        {
          status: newStatus,
          paid_at: isPaid ? now : '',
          updated_at: now
        }
      );
    } else {
      // Cari share amount peserta
      const shares = Database.queryRows(CONFIG.TABLES.EXPENSE_SHARES.name, s => s.expense_id === expenseId && s.user_id === participantUserId);
      const amount = shares.length > 0 ? shares[0].share_amount : 0;

      Database.insertRow(CONFIG.TABLES.REIMBURSEMENTS.name, {
        reimbursement_id: Database.generateUUID(),
        group_id: expense.group_id || 'direct_p2p',
        expense_id: expenseId,
        from_user_id: participantUserId,
        to_user_id: expense.payer_user_id,
        amount: amount,
        status: newStatus,
        paid_at: isPaid ? now : '',
        recorded_by_user_id: userId,
        note: `[${expenseId}] Bagian bon: ${expense.title}`,
        created_at: now,
        updated_at: now
      });
    }

    return {
      success: true,
      expenseId: expenseId,
      participantUserId: participantUserId,
      isPaid: isPaid
    };
    };
    return (typeof Database.withWriteLock === 'function') ? Database.withWriteLock(execToggle) : execToggle();
  },

  /**
   * Mengedit / Memperbarui Bon yang Sudah Ada (dilindungi Write Lock & fresh read)
   * @param {string} userId - Pengguna yang melakukan update
   * @param {string} expenseId - ID bon yang diedit
   * @param {Object} data - Payload data bon yang diperbarui
   * @returns {Object} Data bon hasil pembaruan
   */
  updateExpense(userId, expenseId, data) {
    const execUpdate = () => {
    const targetId = String(expenseId || (data && (data.expenseId || data.expense_id)) || '').trim();
    if (!targetId) throw new Error('ID bon wajib disertakan untuk melakukan pembaruan');
    const expenses = Database.getTableRows(CONFIG.TABLES.EXPENSES.name, { bypassCache: true })
      .filter(e => e.expense_id === targetId);
    if (expenses.length === 0) throw new Error('Bon tidak ditemukan');
    const existingExpense = expenses[0];
    if (existingExpense.status === CONFIG.EXPENSE_STATUS.CANCELLED) {
      throw new Error('Bon yang sudah dibatalkan tidak dapat diedit');
    }

    const currentUser = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId)[0];
    const isCreator = (existingExpense.created_by_user_id === userId);
    const isPayer = (existingExpense.payer_user_id === userId);
    const isAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;

    if (!isCreator && !isPayer && !isAdmin) {
      throw new Error('Hanya pembuat, pembayar bon, atau Super Admin yang dapat mengedit bon ini');
    }

    const title = String(data.title || '').trim();
    const totalAmount = Math.round(Number(data.total_amount));
    const payerUserId = String(data.payer_user_id || existingExpense.payer_user_id).trim();
    const participants = data.participants || [];
    const now = Database.getCurrentTimestamp();

    if (!title) throw new Error('Nama bon / transaksi wajib diisi');
    if (isNaN(totalAmount) || totalAmount <= 0) throw new Error('Nominal pengeluaran harus lebih besar dari 0');
    if (participants.length === 0) throw new Error('Minimal harus ada 1 peserta pembagian');

    let sumUpdatedShares = 0;
    participants.forEach(p => {
      const shareAmt = Math.round(Number(p.share_amount) || 0);
      if (shareAmt < 0) throw new Error('Nominal pembagian peserta tidak boleh negatif');
      sumUpdatedShares += shareAmt;
    });
    if (sumUpdatedShares !== totalAmount) {
      throw new Error(`Total pembagian (${sumUpdatedShares}) tidak cocok dengan total bon (${totalAmount})`);
    }

    const splitType = String(data.split_type || data.split_method || existingExpense.split_method || 'ITEMIZED').toUpperCase();
    const splitMethod = String(data.split_method || splitType).toUpperCase();

    const formulaInputsJson = JSON.stringify({
      split_type: splitType,
      items: data.items || [],
      discount_amount: Number(data.discount_amount) || 0,
      tax_rate: Number(data.tax_rate) || 0,
      tax_amount: Number(data.tax_amount) || 0,
      service_amount: Number(data.service_amount) || 0,
      other_expenses: data.other_expenses || [],
      custom_expenses: data.custom_expenses || [],
      participant_custom_assignments: data.participant_custom_assignments || {},
      active_categories: data.active_categories || [],
      tax_service: (Number(data.tax_amount) || 0) + (Number(data.service_amount) || 0),
      participants: participants
    });

    // 1. Update data EXPENSES
    Database.updateRowById(CONFIG.TABLES.EXPENSES.name, 'expense_id', targetId, {
      title: title,
      total_amount: totalAmount,
      payer_user_id: payerUserId,
      expense_date: data.expense_date || existingExpense.expense_date,
      category: data.category || existingExpense.category,
      split_method: splitMethod,
      formula_snapshot: splitType,
      formula_inputs_json: formulaInputsJson,
      updated_at: now
    });

    // 2. Gantikan EXPENSE_SHARES lama secara NON-DESTRUKTIF (hapus hanya baris milik targetId)
    if (typeof Database.deleteRowsWhere === 'function') {
      Database.deleteRowsWhere(CONFIG.TABLES.EXPENSE_SHARES.name, s => s.expense_id === targetId);
    } else {
      const allShares = Database.getTableRows(CONFIG.TABLES.EXPENSE_SHARES.name, { bypassCache: true });
      Database.setTableRows(CONFIG.TABLES.EXPENSE_SHARES.name, allShares.filter(s => s.expense_id !== targetId));
    }

    const shareRows = participants.map(p => ({
      expense_share_id: Database.generateUUID(),
      expense_id: targetId,
      user_id: p.user_id,
      display_name: String(p.display_name || '').trim(),
      input_value: Number(p.weight) || 1,
      share_amount: Number(p.share_amount) || 0,
      created_at: now,
      updated_at: now
    }));
    Database.insertRows(CONFIG.TABLES.EXPENSE_SHARES.name, shareRows);

    // 3. Re-sinkronisasi REIMBURSEMENTS berstatus RECORDED secara NON-DESTRUKTIF
    const expIdLower = targetId.toLowerCase();
    const isReimbForExp = (r) => (
      (r.expense_id && String(r.expense_id).toLowerCase() === expIdLower) ||
      (r.note && String(r.note).toLowerCase().includes(expIdLower))
    );
    if (typeof Database.deleteRowsWhere === 'function') {
      Database.deleteRowsWhere(
        CONFIG.TABLES.REIMBURSEMENTS.name,
        r => isReimbForExp(r) && r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED
      );
    } else {
      const allReimbs = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name, { bypassCache: true });
      Database.setTableRows(
        CONFIG.TABLES.REIMBURSEMENTS.name,
        allReimbs.filter(r => !(isReimbForExp(r) && r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED))
      );
    }

    const keptReimbs = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name, { bypassCache: true });
    const paidParticipantIds = new Set(
      keptReimbs
        .filter(r =>
          isReimbForExp(r) &&
          r.status === CONFIG.REIMBURSEMENT_STATUS.PAID &&
          r.to_user_id === payerUserId
        )
        .map(r => r.from_user_id)
    );

    const newReimbursements = [];
    participants.forEach(p => {
      const shareAmt = Number(p.share_amount) || 0;
      if (p.user_id !== payerUserId && shareAmt > 0 && !paidParticipantIds.has(p.user_id)) {
        const isGuest = String(p.user_id).startsWith('guest_');
        newReimbursements.push({
          reimbursement_id: Database.generateUUID(),
          group_id: existingExpense.group_id || 'direct_p2p',
          expense_id: targetId,
          from_user_id: p.user_id,
          to_user_id: payerUserId,
          amount: shareAmt,
          status: CONFIG.REIMBURSEMENT_STATUS.RECORDED,
          paid_at: '',
          recorded_by_user_id: userId,
          note: isGuest ? `[${targetId}] Bagian bon: ${title} (Peserta Tamu Tanpa Akun)` : `[${targetId}] Bagian bon: ${title}`,
          created_at: now,
          updated_at: now
        });
      }
    });
    if (newReimbursements.length > 0) {
      Database.insertRows(CONFIG.TABLES.REIMBURSEMENTS.name, newReimbursements);
    }

    // 4. Audit Log
    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: userId,
      action: 'UPDATE_EXPENSE',
      entity_type: 'EXPENSE',
      entity_id: targetId,
      before_json: JSON.stringify({ title: existingExpense.title, totalAmount: existingExpense.total_amount }),
      after_json: JSON.stringify({ title, totalAmount, payerUserId }),
      created_at: now
    });

    return { success: true, expense_id: targetId };
    };
    return (typeof Database.withWriteLock === 'function') ? Database.withWriteLock(execUpdate) : execUpdate();
  },

  /**
   * Membatalkan Bon (dilindungi Write Lock & fresh read)
   * @param {string} userId
   * @param {string} expenseId
   * @returns {boolean}
   */
  cancelExpense(userId, expenseId) {
    const execCancel = () => {
    const expenses = Database.queryRows(CONFIG.TABLES.EXPENSES.name, e => e.expense_id === expenseId);
    if (expenses.length === 0) throw new Error('Bon tidak ditemukan');
    const expense = expenses[0];

    const currentUser = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId)[0];
    const isCreator = (expense.created_by_user_id === userId);
    const isAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;

    if (!isCreator && !isAdmin) {
      throw new Error('Hanya pembuat bon atau Super Admin yang dapat membatalkan bon ini');
    }

    // Idempotency: Jika sudah berstatus dibatalkan, langsung kembalikan true
    if (expense.status === CONFIG.EXPENSE_STATUS.CANCELLED) {
      return true;
    }

    const now = Database.getCurrentTimestamp();
    Database.updateRowById(CONFIG.TABLES.EXPENSES.name, 'expense_id', expenseId, {
      status: CONFIG.EXPENSE_STATUS.CANCELLED,
      cancelled_at: now,
      updated_at: now
    });

    // Batalkan juga seluruh catatan REIMBURSEMENTS yang masih RECORDED untuk bon ini secara NON-DESTRUKTIF
    const expIdLower = expenseId.toLowerCase();
    const isReimbForExp = (r) => (
      (r.expense_id && String(r.expense_id).toLowerCase() === expIdLower) ||
      (r.note && String(r.note).toLowerCase().includes(expIdLower))
    );
    if (typeof Database.updateRowsWhere === 'function') {
      Database.updateRowsWhere(
        CONFIG.TABLES.REIMBURSEMENTS.name,
        r => isReimbForExp(r) && r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED,
        () => ({ status: CONFIG.REIMBURSEMENT_STATUS.CANCELLED, updated_at: now })
      );
    } else {
      const allReimbs = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name, { bypassCache: true });
      let reimbUpdated = false;
      const updatedReimbs = allReimbs.map(r => {
        if (isReimbForExp(r) && r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED) {
          reimbUpdated = true;
          return Object.assign({}, r, { status: CONFIG.REIMBURSEMENT_STATUS.CANCELLED, updated_at: now });
        }
        return r;
      });
      if (reimbUpdated) Database.setTableRows(CONFIG.TABLES.REIMBURSEMENTS.name, updatedReimbs);
    }

    return true;
    };
    return (typeof Database.withWriteLock === 'function') ? Database.withWriteLock(execCancel) : execCancel();
  },
  // Delegasi Gemini OCR ke ReceiptOcrService
  _getGeminiCandidateModels() { return ReceiptOcrService._getGeminiCandidateModels(); },
  _sanitizeReceiptItemName(rawName) { return ReceiptOcrService._sanitizeReceiptItemName(rawName); },
  _discoverGeminiFlashModels(apiKey) { return ReceiptOcrService._discoverGeminiFlashModels(apiKey); },
  _callGeminiWithFallback(apiKey, requestBody) { return ReceiptOcrService._callGeminiWithFallback(apiKey, requestBody); },
  testGeminiConnection() { return ReceiptOcrService.testGeminiConnection(); },
  scanReceiptOCR(userId, payload) { return ReceiptOcrService.scanReceiptOCR(userId, payload); }
};
