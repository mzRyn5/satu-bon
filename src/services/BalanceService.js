/**
 * BalanceService.js — Mesin Kalkulasi Saldo Virtual & Ringkasan Keuangan (V2)
 * Menghitung saldo piutang (uang masuk) & hutang (uang keluar) pengguna secara real-time.
 */

const BalanceService = {
  /**
   * Menghitung total piutang dan hutang pengguna di seluruh transaksi
   * @param {string} userId
   * @returns {Object} { totalReceivable, totalPayable, netBalance, formattedReceivable, formattedPayable, formattedNet }
   */
  getUserOverallBalances(userId) {
    // Hanya baca tabel REIMBURSEMENTS (menghapus dead reads EXPENSES & EXPENSE_SHARES)
    const allReimbursements = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name);

    let totalReceivable = 0; // Uang yang harus orang lain bayar ke saya
    let totalPayable = 0;    // Uang yang harus saya bayar ke orang lain

    for (let i = 0; i < allReimbursements.length; i++) {
      const r = allReimbursements[i];
      if (r.status !== CONFIG.REIMBURSEMENT_STATUS.RECORDED) continue;
      const amt = Number(r.amount) || 0;
      if (r.to_user_id === userId) totalReceivable += amt;
      if (r.from_user_id === userId) totalPayable += amt;
    }

    const net = totalReceivable - totalPayable;

    return {
      totalReceivable: Math.round(totalReceivable),
      totalPayable: Math.round(totalPayable),
      netBalance: Math.round(net),
      formattedReceivable: Database.formatCurrency(totalReceivable),
      formattedPayable: Database.formatCurrency(totalPayable),
      formattedNet: (net >= 0 ? '+' : '-') + Database.formatCurrency(Math.abs(net))
    };
  },

  /**
   * Kompatibilitas mundur untuk grup
   */
  getGroupBalances(groupId, userId) {
    return this.getUserOverallBalances(userId);
  }
};
