/**
 * ReimbursementService.js — Manajemen Klaim Pembayaran, Bukti Transfer Drive, & Status Lunas
 * Menangani alur konfirmasi bayar, upload bukti ke Google Drive, dan notifikasi pelunasan.
 */

const ReimbursementService = {
  /**
   * Mengambil daftar reimburse dalam sebuah grup
   * @param {string} groupId
   * @param {string} userId
   * @returns {Array<Object>}
   */
  getGroupReimbursements(groupId, userId) {
    GroupService.getGroupDetail(groupId, userId); // Validasi membership

    const allReimbs = Database.queryRows(
      CONFIG.TABLES.REIMBURSEMENTS.name,
      r => r.group_id === groupId && r.status !== CONFIG.REIMBURSEMENT_STATUS.CANCELLED
    );

    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);

    return allReimbs.map(r => {
      const fromUser = allUsers.find(u => u.user_id === r.from_user_id);
      const toUser = allUsers.find(u => u.user_id === r.to_user_id);
      const proof = r.proof_drive_file_id ? {
        attachment_id: r.reimbursement_id,
        drive_file_id: r.proof_drive_file_id,
        file_name: r.proof_file_name || 'bukti-transfer'
      } : null;

      // Ambil info rekening penerima jika public atau jika pemohon adalah penerima/pembayar
      const receiverBanks = AuthService.getBankAccounts(r.to_user_id, userId);

      return Object.assign({}, r, {
        from_user_name: fromUser ? fromUser.display_name : 'Pengguna',
        to_user_name: toUser ? toUser.display_name : 'Pengguna',
        receiver_banks: receiverBanks,
        proof_attachment: proof || null
      });
    });
  },

  /**
   * Konfirmasi Pembayaran Reimburse oleh yang Berhutang
   * @param {string} userId - Pengguna yang membayar
   * @param {string} reimbursementId - ID tagihan reimburse
   * @param {Object} [fileData] - Data berkas upload opsional { base64, fileName, mimeType }
   * @returns {Object} Data reimburse yang telah PAID
   */
  confirmPayment(userId, reimbursementId, fileData) {
    const execConfirm = () => {
    const reimbs = Database.queryRows(
      CONFIG.TABLES.REIMBURSEMENTS.name,
      r => r.reimbursement_id === reimbursementId
    );
    if (reimbs.length === 0) throw new Error('Catatan reimburse tidak ditemukan');
    const reimb = reimbs[0];

    // Hanya yang berhutang (from_user_id) atau Super Admin yang bisa konfirmasi bayar
    const currentUser = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId)[0];
    const isPayer = (reimb.from_user_id === userId);
    const isAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;

    if (!isPayer && !isAdmin) {
      throw new Error('Hanya pihak pembayar atau Super Admin yang dapat mengonfirmasi pembayaran ini');
    }

    // Tolak konfirmasi pada tagihan yang sudah dibatalkan
    if (reimb.status === CONFIG.REIMBURSEMENT_STATUS.CANCELLED) {
      throw new Error('Tagihan reimburse ini sudah dibatalkan dan tidak dapat dikonfirmasi.');
    }

    // Idempotency: jika sudah lunas, langsung kembalikan data tanpa error
    if (reimb.status === CONFIG.REIMBURSEMENT_STATUS.PAID) {
      return Object.assign({}, reimb, { already_paid: true });
    }

    const now = Database.getCurrentTimestamp();
    let proofDriveFileId = reimb.proof_drive_file_id || '';
    let proofFileName = reimb.proof_file_name || '';

    // 1. Simpan Bukti Transfer ke Google Drive jika ada file terlampir
    if (fileData && fileData.base64 && fileData.fileName) {
      try {
        const mimeType = String(fileData.mimeType || 'image/jpeg').trim().toLowerCase();
        if (CONFIG.STORAGE.ALLOWED_MIME_TYPES.indexOf(mimeType) === -1) {
          throw new Error('Format file bukti tidak diizinkan. Gunakan JPG, PNG, WEBP, atau PDF.');
        }
        const bytes = Utilities.base64Decode(fileData.base64);
        const blob = Utilities.newBlob(bytes, mimeType, fileData.fileName);

        if (blob.getBytes().length > CONFIG.STORAGE.MAX_FILE_SIZE_BYTES) {
          throw new Error('Ukuran file maksimal adalah 5 MB');
        }

        const driveFolder = Database.getDriveFolder();
        const driveFile = driveFolder.createFile(blob);
        driveFile.setDescription(`Bukti transfer Satu Bon — Reimb ID: ${reimbursementId}`);

        proofDriveFileId = driveFile.getId();
        proofFileName = fileData.fileName;
      } catch (err) {
        Logger.log('Gagal menyimpan file bukti ke Drive: ' + err.message);
        throw new Error('Gagal mengunggah bukti transfer: ' + err.message);
      }
    }

    // 2. Ubah status menjadi PAID dan simpan referensi file bukti
    Database.updateRowById(
      CONFIG.TABLES.REIMBURSEMENTS.name,
      'reimbursement_id',
      reimbursementId,
      {
        status: CONFIG.REIMBURSEMENT_STATUS.PAID,
        proof_drive_file_id: proofDriveFileId,
        proof_file_name: proofFileName,
        paid_at: now,
        updated_at: now
      }
    );

    // 3. Audit Log
    Database.insertRow(CONFIG.TABLES.AUDIT_LOGS.name, {
      audit_id: Database.generateUUID(),
      actor_user_id: userId,
      action: 'CONFIRM_REIMBURSEMENT_PAID',
      entity_type: 'REIMBURSEMENT',
      entity_id: reimbursementId,
      before_json: JSON.stringify({ status: CONFIG.REIMBURSEMENT_STATUS.RECORDED }),
      after_json: JSON.stringify({ status: CONFIG.REIMBURSEMENT_STATUS.PAID, paid_at: now, proof_drive_file_id: proofDriveFileId }),
      created_at: now
    });

    return Object.assign({}, reimb, {
      status: CONFIG.REIMBURSEMENT_STATUS.PAID,
      paid_at: now,
      proof_drive_file_id: proofDriveFileId,
      proof_file_name: proofFileName
    });
    };
    return (typeof Database.withWriteLock === 'function') ? Database.withWriteLock(execConfirm) : execConfirm();
  },

  /**
   * Mengambil file bukti transfer (base64) untuk diunduh oleh pencatat/pembayar/peserta/admin
   * @param {string} userId - Pengguna yang meminta file
   * @param {string} reimbursementId - ID reimburse
   * @returns {Object} { fileName, mimeType, base64 }
   */
  getPaymentProof(userId, reimbursementId) {
    if (!reimbursementId) throw new Error('ID Tagihan Reimbursement diperlukan');

    const reimbs = Database.queryRows(
      CONFIG.TABLES.REIMBURSEMENTS.name,
      r => r.reimbursement_id === reimbursementId
    );
    if (reimbs.length === 0) throw new Error('Catatan tagihan reimburse tidak ditemukan');
    const reimb = reimbs[0];

    // Otorisasi: Pembayar bon (to_user_id), peserta bon (from_user_id), pencatat (recorded_by_user_id), atau SUPER_ADMIN
    const currentUser = Database.queryRows(CONFIG.TABLES.USERS.name, u => u.user_id === userId)[0];
    const isAdmin = currentUser && currentUser.role === CONFIG.ROLES.SUPER_ADMIN;
    const isParty = (reimb.to_user_id === userId) || (reimb.from_user_id === userId) || (reimb.recorded_by_user_id === userId);

    if (!isParty && !isAdmin) {
      throw new Error('Anda tidak memiliki izin untuk mengunduh bukti transfer ini');
    }

    if (!reimb.proof_drive_file_id) {
      throw new Error('Tidak ada lampiran bukti transfer untuk transaksi ini');
    }

    try {
      const driveFile = DriveApp.getFileById(reimb.proof_drive_file_id);
      const blob = driveFile.getBlob();
      return {
        fileName: reimb.proof_file_name || driveFile.getName(),
        mimeType: driveFile.getMimeType(),
        base64: Utilities.base64Encode(blob.getBytes())
      };
    } catch (err) {
      Logger.log('Gagal mengambil file Drive: ' + err.message);
      throw new Error('Gagal mengambil file dari Google Drive: ' + err.message);
    }
  }
};
