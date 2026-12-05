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
    const allExpenses = Database.queryRows(CONFIG.TABLES.EXPENSES.name, e => e.status === CONFIG.EXPENSE_STATUS.ACTIVE);
    const allShares = Database.getTableRows(CONFIG.TABLES.EXPENSE_SHARES.name);
    const allReimbursements = Database.getTableRows(CONFIG.TABLES.REIMBURSEMENTS.name);

    let totalReceivable = 0; // Uang yang harus orang lain bayar ke saya
    let totalPayable = 0;    // Uang yang harus saya bayar ke orang lain

    // 1. Cek dari tagihan REIMBURSEMENTS yang statusnya RECORDED (belum lunas)
    const unpaidToMe = allReimbursements.filter(r => r.to_user_id === userId && r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED);
    unpaidToMe.forEach(r => {
      totalReceivable += Number(r.amount) || 0;
    });

    const unpaidByMe = allReimbursements.filter(r => r.from_user_id === userId && r.status === CONFIG.REIMBURSEMENT_STATUS.RECORDED);
    unpaidByMe.forEach(r => {
      totalPayable += Number(r.amount) || 0;
    });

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
