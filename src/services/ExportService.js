/**
 * ExportService.js — Generator Dokumen Laporan Rekap PDF Satu Bon (V2 Direct P2P)
 * Menghasilkan PDF Blob dari template HTML berdesain profesional dengan branding Satu Bon.
 */

const ExportService = {
  _formatDisplayDate(dStr) {
    if (!dStr) return '-';
    const str = String(dStr).trim();
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
    return str;
  },

  /**
   * Menghasilkan dokumen laporan PDF rekap pengeluaran & tagihan pengguna (Direct P2P)
   * @param {string} userId - ID Pengguna
   * @param {Object} [payload] - Filter opsional
   * @returns {Object} { base64, fileName }
   */
  generatePdfReport(userId, payload) {
    // Toleransi jika dipanggil sebagai (groupId, userId) untuk backward-compat
    let targetUserId = userId;
    if (typeof payload === 'string' && payload.length > 0) {
      targetUserId = payload;
    }

    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const currentUser = allUsers.find(u => u.user_id === targetUserId) || {
      user_id: targetUserId,
      display_name: 'Pengguna Satu Bon',
      email: '-'
    };

    const balances = BalanceService.getUserOverallBalances(targetUserId);
    const unpaidList = ExpenseService.getUnpaidRecommendations(targetUserId);
    const expenses = ExpenseService.getUserExpenses(targetUserId);

    const nowFormatted = new Date().toLocaleDateString('id-ID', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    // 1. Baris Tabel Tagihan Belum Dibayar
    let unpaidRowsHtml = '';
    if (unpaidList.length > 0) {
      unpaidList.forEach((item, idx) => {
        const banksInfo = (item.receiver_banks && item.receiver_banks.length > 0)
          ? item.receiver_banks.map(b => `${b.bank_name}: ${b.account_number} (a.n. ${b.account_holder})`).join('; ')
          : 'Hubungi penerima untuk info rekening';

        unpaidRowsHtml += `
          <tr>
            <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; font-size: 11px;">${idx + 1}</td>
            <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; font-size: 11px;">
              <strong>${item.title || 'Patungan Bon'}</strong><br>
              <span style="font-size: 10px; color: #6E6259;">Kepada: <strong>${item.to_name}</strong> · ${this._formatDisplayDate(item.expense_date)}</span>
            </td>
            <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; font-size: 10px; color: #563A30;">
              ${banksInfo}
            </td>
            <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; text-align: right; font-weight: bold; color: #A12C2C; font-size: 11px;">
              ${Database.formatCurrency(item.amount)}
            </td>
          </tr>
        `;
      });
    } else {
      unpaidRowsHtml = `
        <tr>
          <td colspan="4" style="padding: 14px; text-align: center; color: #256143; font-weight: bold; font-size: 11px; background-color: #F0FDF4;">
            🎉 Tidak ada tagihan tertunda. Seluruh kewajiban patungan Anda saat ini telah lunas!
          </td>
        </tr>
      `;
    }

    // 2. Baris Tabel Riwayat Bon
    let expenseRowsHtml = '';
    let totalExpenseSum = 0;

    expenses.forEach((exp, idx) => {
      totalExpenseSum += (Number(exp.total_amount) || 0);
      const isPayer = (exp.payer_user_id === targetUserId);
      const shareBreakdown = (exp.shares || [])
        .map(s => `<span style="${s.user_id === targetUserId ? 'font-weight: bold; color: #563A30;' : ''}">${s.display_name}: ${Database.formatCurrency(s.share_amount)}</span>`)
        .join(', ');

      const statusBadge = isPayer
        ? '<span style="color: #92400E; background: #FEF3C7; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold;">Pembayar</span>'
        : (exp.my_payment_status === 'PAID'
            ? '<span style="color: #065F46; background: #D1FAE5; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold;">Lunas</span>'
            : '<span style="color: #991B1B; background: #FEE2E2; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold;">Belum Lunas</span>');

      expenseRowsHtml += `
        <tr>
          <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; font-size: 11px;">${idx + 1}</td>
          <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; font-size: 11px;">
            <strong>${exp.title}</strong> · <span style="font-size: 10px; color: #6E6259;">${exp.category || 'Makan & Minum'}</span><br>
            <span style="font-size: 10px; color: #6E6259;">${this._formatDisplayDate(exp.expense_date)} · Dibayari: <strong>${exp.payer_name}</strong></span>
          </td>
          <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; font-size: 10px; color: #4B4643;">
            ${shareBreakdown}
          </td>
          <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; text-align: center;">
            ${statusBadge}
          </td>
          <td style="padding: 7px 10px; border-bottom: 1px solid #EAE7E5; text-align: right; font-weight: bold; color: #563A30; font-size: 11px;">
            ${Database.formatCurrency(exp.total_amount)}
          </td>
        </tr>
      `;
    });

    if (expenses.length === 0) {
      expenseRowsHtml = `<tr><td colspan="5" style="padding: 20px; text-align: center; color: #6E6259; font-size: 11px;">Belum ada riwayat transaksi bon yang tercatat</td></tr>`;
    }

    // 3. Bangun Dokumen HTML PDF
    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Rekap Transaksi Satu Bon</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2D2420; line-height: 1.45; padding: 24px; font-size: 12px; }
          .header { border-bottom: 3px solid #FF7A59; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-start; }
          .brand { font-size: 22px; font-weight: 800; color: #563A30; }
          .tagline { font-size: 10px; color: #8A7E78; margin-top: 2px; }
          .title { font-size: 16px; font-weight: 700; margin-top: 6px; color: #2D2420; }
          .meta { font-size: 11px; color: #6E6259; margin-top: 2px; }
          .summary-grid { display: table; width: 100%; margin-bottom: 18px; }
          .summary-col { display: table-cell; width: 33.33%; padding: 10px; background: #FAF8F7; border: 1px solid #EAE7E5; border-radius: 8px; text-align: center; }
          .summary-col + .summary-col { border-left: none; }
          .summary-label { font-size: 10px; font-weight: 600; text-transform: uppercase; color: #8A7E78; margin-bottom: 4px; }
          .summary-value { font-size: 16px; font-weight: 800; }
          .text-green { color: #256143; }
          .text-red { color: #A12C2C; }
          .text-coffee { color: #563A30; }
          .section-title { font-size: 12px; font-weight: 700; color: #563A30; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 18px; margin-bottom: 8px; border-bottom: 1.5px solid #FF7A59; padding-bottom: 3px; }
          table { width: 100%; border-collapse: collapse; margin-top: 6px; }
          th { background-color: #563A30; color: #FFFFFF; text-align: left; padding: 7px 10px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; }
          .footer { margin-top: 28px; font-size: 9px; color: #8A7E78; text-align: center; border-top: 1px solid #EAE7E5; padding-top: 10px; }
        </style>
      </head>
      <body>
        <table width="100%" style="border: none; margin-bottom: 14px;">
          <tr>
            <td style="border: none; vertical-align: top;">
              <div class="brand">Satu Bon</div>
              <div class="tagline">Semua bon, beres bareng &middot; Sistem Split Bon DP3</div>
              <div class="title">Rekap Tagihan & Riwayat Transaksi</div>
            </td>
            <td style="border: none; text-align: right; vertical-align: top;">
              <div class="meta"><strong>Nama:</strong> ${currentUser.display_name}</div>
              <div class="meta"><strong>Email:</strong> ${currentUser.email}</div>
              <div class="meta"><strong>Tanggal Cetak:</strong> ${nowFormatted}</div>
            </td>
          </tr>
        </table>

        <!-- Ringkasan Saldo -->
        <table class="summary-grid" style="margin-bottom: 16px;">
          <tr>
            <td class="summary-col">
              <div class="summary-label">Piutang (Akan Diterima)</div>
              <div class="summary-value text-green">${balances.formattedReceivable || 'Rp0'}</div>
            </td>
            <td class="summary-col">
              <div class="summary-label">Hutang (Harus Dibayar)</div>
              <div class="summary-value text-red">${balances.formattedPayable || 'Rp0'}</div>
            </td>
            <td class="summary-col">
              <div class="summary-label">Saldo Bersih</div>
              <div class="summary-value text-coffee">${balances.formattedNet || 'Rp0'}</div>
            </td>
          </tr>
        </table>

        <!-- Bagian 1: Rekomendasi Tagihan Belum Dibayar -->
        <div class="section-title">1. Tagihan Tertunda Yang Perlu Anda Bayar (${unpaidList.length} Tagihan)</div>
        <table>
          <thead>
            <tr>
              <th style="width: 5%;">No</th>
              <th style="width: 35%;">Transaksi & Penerima</th>
              <th style="width: 42%;">Rekening Tujuan Transfer</th>
              <th style="width: 18%; text-align: right;">Nominal</th>
            </tr>
          </thead>
          <tbody>
            ${unpaidRowsHtml}
          </tbody>
        </table>

        <!-- Bagian 2: Daftar Riwayat Transaksi Bon -->
        <div class="section-title" style="margin-top: 22px;">2. Riwayat Transaksi Bon Terkini (${expenses.length} Transaksi)</div>
        <table>
          <thead>
            <tr>
              <th style="width: 5%;">No</th>
              <th style="width: 33%;">Nama Bon & Pembayar</th>
              <th style="width: 38%;">Alokasi Bagian Peserta</th>
              <th style="width: 10%; text-align: center;">Status</th>
              <th style="width: 14%; text-align: right;">Total Bon</th>
            </tr>
          </thead>
          <tbody>
            ${expenseRowsHtml}
          </tbody>
        </table>

        <div style="margin-top: 10px; text-align: right; font-size: 12px; font-weight: bold; color: #563A30;">
          Akumulasi Nilai Transaksi: ${Database.formatCurrency(totalExpenseSum)}
        </div>

        <div class="footer">
          Dokumen ini digenerate secara otomatis oleh <strong>Satu Bon</strong> pada ${nowFormatted}.<br>
          Gunakan dokumen ini sebagai bukti pencatatan patungan bersama yang transparan dan akuntabel.
        </div>
      </body>
      </html>
    `;

    // Buat PDF Blob dari HTML
    const blob = Utilities.newBlob(htmlContent, 'text/html', 'laporan_satubon.html').getAs('application/pdf');
    const safeName = (currentUser.display_name || 'User').replace(/[^a-zA-Z0-9]/g, '_');
    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = `Rekap_SatuBon_${safeName}_${dateStr}.pdf`;

    return {
      fileName: fileName,
      base64: Utilities.base64Encode(blob.getBytes())
    };
  }
};
