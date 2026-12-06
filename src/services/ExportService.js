/**
 * ExportService.js — Generator Laporan Enterprise Matriks PDF, Excel (.xls) & CSV Satu Bon (Khusus Super Admin)
 * Format 1 Tabel Matriks Landscape: Kolom = Judul Bon / Item | Pembayar | Peserta... | Total,
 * Baris = Judul Bon (bold/subtotal) + Rincian Item + Grand Total.
 */

const ExportService = {
  _formatDisplayDate(dStr) {
    if (!dStr) return '-';
    const str = String(dStr).trim();
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
    return str;
  },

  _escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  _formatNumber(val) {
    const n = Math.round(Number(val) || 0);
    if (n === 0) return '-';
    return n.toLocaleString('id-ID');
  },

  _formatRupiah(val) {
    const n = Math.round(Number(val) || 0);
    return 'Rp ' + n.toLocaleString('id-ID');
  },

  /**
   * Meresolusi nama tampil peserta/guest agar TIDAK PERNAH menampilkan ID mentah seperti `guest_1765...`
   */
  _resolveDisplayName(uid, userMap, guestNameMap, fallbackName) {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return '-';
    if (userMap[cleanUid]) return userMap[cleanUid];
    if (guestNameMap[cleanUid]) return guestNameMap[cleanUid];
    const fb = String(fallbackName || '').trim();
    if (fb && !/^guest_/i.test(fb)) return fb;
    if (/^guest_/i.test(cleanUid)) {
      const cleaned = cleanUid
        .replace(/^guest_/i, '')
        .replace(/[_-]\d{6,}$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      if (cleaned && !/^\d+$/.test(cleaned)) {
        return cleaned.replace(/\b\w/g, c => c.toUpperCase());
      }
      return 'Tamu';
    }
    return cleanUid;
  },

  /**
   * Membangun struktur data matriks bersama untuk PDF, Excel & CSV:
   * - Kolom: Judul Bon / Item | Pembayar | seluruh peserta unik | Total
   * - Baris: Judul Bon (bold/subtotal + Pembayar) diikuti rincian Item (+ Pajak/Service/Diskon bila ada), lalu Grand Total
   */
  _buildMatrixData(userId) {
    const allUsers = Database.getTableRows(CONFIG.TABLES.USERS.name);
    const userMap = {};
    allUsers.forEach(u => {
      userMap[u.user_id] = u.display_name || u.username || u.email || 'Peserta';
    });

    const allExpenses = Database.queryRows(
      CONFIG.TABLES.EXPENSES.name,
      e => e.status === CONFIG.EXPENSE_STATUS.ACTIVE
    ).sort((a, b) => String(b.expense_date || '').localeCompare(String(a.expense_date || '')));

    const allShares = Database.getTableRows(CONFIG.TABLES.EXPENSE_SHARES.name);
    const sharesByExp = {};
    const guestNameMap = {};

    allShares.forEach(s => {
      if (!sharesByExp[s.expense_id]) sharesByExp[s.expense_id] = [];
      sharesByExp[s.expense_id].push(s);
      if (s.user_id && s.display_name && !/^guest_/i.test(String(s.display_name).trim())) {
        guestNameMap[s.user_id] = String(s.display_name).trim();
      }
    });

    // Pindai formula_inputs_json lebih dulu agar seluruh nama guest terpetakan sempurna sebelum menyusun kolom
    allExpenses.forEach(exp => {
      if (!exp.formula_inputs_json) return;
      try {
        const parsed = JSON.parse(exp.formula_inputs_json);
        (parsed.participants || []).forEach(p => {
          if (p && p.user_id && p.display_name && !/^guest_/i.test(String(p.display_name).trim())) {
            guestNameMap[p.user_id] = String(p.display_name).trim();
          }
        });
        (parsed.customGuests || []).forEach(g => {
          if (g && g.user_id && g.display_name && !/^guest_/i.test(String(g.display_name).trim())) {
            guestNameMap[g.user_id] = String(g.display_name).trim();
          }
        });
      } catch (e) {}
    });

    // Kumpulkan semua peserta unik dengan nama tampilan bersih (bukan ID guest)
    const participantMap = {};
    allExpenses.forEach(exp => {
      const expShares = sharesByExp[exp.expense_id] || [];
      expShares.forEach(s => {
        if (s.user_id && !participantMap[s.user_id]) {
          participantMap[s.user_id] = this._resolveDisplayName(s.user_id, userMap, guestNameMap, s.display_name);
        }
      });
      if (exp.formula_inputs_json) {
        try {
          const parsed = JSON.parse(exp.formula_inputs_json);
          (parsed.participants || []).forEach(p => {
            if (p && p.user_id && !participantMap[p.user_id]) {
              participantMap[p.user_id] = this._resolveDisplayName(p.user_id, userMap, guestNameMap, p.display_name);
            }
          });
        } catch (e) {}
      }
    });

    const participants = Object.keys(participantMap)
      .map(uid => ({ user_id: uid, display_name: participantMap[uid] }))
      .sort((a, b) => a.display_name.localeCompare(b.display_name, 'id'));

    const rows = [];
    const grandCells = {};
    participants.forEach(p => { grandCells[p.user_id] = 0; });
    let grandTotal = 0;

    allExpenses.forEach(exp => {
      const expShares = sharesByExp[exp.expense_id] || [];
      const bonCells = {};
      participants.forEach(p => { bonCells[p.user_id] = 0; });
      let bonRowTotal = 0;

      expShares.forEach(s => {
        const amt = Math.round(Number(s.share_amount) || 0);
        if (bonCells[s.user_id] !== undefined) {
          bonCells[s.user_id] += amt;
          grandCells[s.user_id] += amt;
        }
        bonRowTotal += amt;
      });
      if (bonRowTotal === 0) bonRowTotal = Math.round(Number(exp.total_amount) || 0);
      grandTotal += bonRowTotal;

      const payerName = this._resolveDisplayName(exp.payer_user_id, userMap, guestNameMap, exp.payer_name);

      // Baris Judul Bon (Subtotal + Pembayar)
      rows.push({
        type: 'BON',
        label: exp.title || 'Patungan Bon',
        dateStr: this._formatDisplayDate(exp.expense_date),
        payerName: payerName,
        cells: bonCells,
        total: bonRowTotal
      });

      // Rincian Item (hanya jika bon memiliki rincian item/biaya di formula_inputs_json)
      if (exp.formula_inputs_json) {
        try {
          const parsed = JSON.parse(exp.formula_inputs_json);
          const pList = Array.isArray(parsed.participants) ? parsed.participants : [];
          const itemMap = {};
          const itemOrder = [];

          pList.forEach(p => {
            if (!p || !p.user_id) return;
            const pItems = Array.isArray(p.items) ? p.items : [];
            pItems.forEach(it => {
              const itemName = String((it && it.name) || '').trim();
              const itemAmt = Math.round(Number(it && (it.amount !== undefined ? it.amount : it.share)) || 0);
              if (!itemName || itemAmt === 0) return;
              const key = itemName.toLowerCase();
              if (!itemMap[key]) {
                itemMap[key] = { label: itemName, cells: {}, total: 0 };
                participants.forEach(pt => { itemMap[key].cells[pt.user_id] = 0; });
                itemOrder.push(key);
              }
              if (itemMap[key].cells[p.user_id] !== undefined) {
                itemMap[key].cells[p.user_id] += itemAmt;
              }
              itemMap[key].total += itemAmt;
            });

            [
              { field: 'tax', label: 'Pajak / PPN' },
              { field: 'service', label: 'Service Charge' },
              { field: 'discount', label: 'Diskon', negate: true }
            ].forEach(extra => {
              const rawVal = Math.round(Number(p[extra.field]) || 0);
              if (rawVal === 0) return;
              const signedVal = extra.negate ? -Math.abs(rawVal) : rawVal;
              const key = '__extra_' + extra.field;
              if (!itemMap[key]) {
                itemMap[key] = { label: extra.label, cells: {}, total: 0 };
                participants.forEach(pt => { itemMap[key].cells[pt.user_id] = 0; });
                itemOrder.push(key);
              }
              if (itemMap[key].cells[p.user_id] !== undefined) {
                itemMap[key].cells[p.user_id] += signedVal;
              }
              itemMap[key].total += signedVal;
            });
          });

          itemOrder.forEach(k => {
            rows.push({
              type: 'ITEM',
              label: itemMap[k].label,
              payerName: '',
              cells: itemMap[k].cells,
              total: itemMap[k].total
            });
          });
        } catch (e) {}
      }
    });

    rows.push({
      type: 'TOTAL',
      label: 'GRAND TOTAL',
      payerName: '',
      cells: grandCells,
      total: grandTotal
    });

    return {
      participants,
      rows,
      summary: {
        totalExpenses: allExpenses.length,
        totalParticipants: participants.length,
        grandTotal: grandTotal
      }
    };
  },

  /**
   * Menghasilkan PDF Enterprise Financial Report Landscape (Kop Ringkas + 1 Tabel Matriks + Kolom Pembayar)
   */
  generatePdfReport(userId, payload) {
    const matrix = this._buildMatrixData(userId);
    const { participants, rows, summary } = matrix;
    const colCount = participants.length + 3;
    const nowFormatted = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });

    const headerCells = participants.map(p =>
      `<th class="col-num">${this._escapeHtml(p.display_name)}</th>`
    ).join('');

    let bodyHtml = '';
    if (rows.length <= 1) {
      bodyHtml = `<tr><td colspan="${colCount}" style="text-align:center; padding:20px; color:#64748B;">Belum ada data bon aktif untuk ditampilkan.</td></tr>`;
    } else {
      let itemRowIdx = 0;
      bodyHtml = rows.map(r => {
        if (r.type === 'BON') {
          itemRowIdx = 0;
          const tds = participants.map(p =>
            `<td class="num bon-cell">${this._formatNumber(r.cells[p.user_id])}</td>`
          ).join('');
          return `<tr class="row-bon">
            <td class="label-bon">
              <div class="bon-title">${this._escapeHtml(r.label)}</div>
              <div class="date-tag">${this._escapeHtml(r.dateStr)}</div>
            </td>
            <td class="col-payer"><span class="payer-pill">${this._escapeHtml(r.payerName || '-')}</span></td>
            ${tds}
            <td class="num bon-total">${this._formatNumber(r.total)}</td>
          </tr>`;
        }
        if (r.type === 'ITEM') {
          itemRowIdx++;
          const stripeClass = itemRowIdx % 2 === 0 ? 'row-item row-item-alt' : 'row-item';
          const tds = participants.map(p =>
            `<td class="num item-cell">${this._formatNumber(r.cells[p.user_id])}</td>`
          ).join('');
          return `<tr class="${stripeClass}">
            <td class="label-item"><span class="item-dot">&rsaquo;</span> ${this._escapeHtml(r.label)}</td>
            <td class="col-payer"></td>
            ${tds}
            <td class="num item-total">${this._formatNumber(r.total)}</td>
          </tr>`;
        }
        const tds = participants.map(p =>
          `<td class="num grand-cell">${this._formatNumber(r.cells[p.user_id])}</td>`
        ).join('');
        return `<tr class="row-grand">
          <td class="label-grand" colspan="2">${this._escapeHtml(r.label)}</td>
          ${tds}
          <td class="num grand-total">${this._formatRupiah(r.total)}</td>
        </tr>`;
      }).join('');
    }

    const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Laporan Rekap Patungan Bon — Satu Bon</title>
  <style>
    @page { size: A4 landscape; margin: 12mm 10mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F141E; margin: 0; padding: 0; font-size: 9px; line-height: 1.35; }
    .accent-bar { height: 4px; background: linear-gradient(90deg, #FF7A18 0%, #F24E1E 60%, #0F141E 100%); border-radius: 2px; margin-bottom: 10px; }
    .report-header { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    .report-header td { border: none; padding: 0; vertical-align: bottom; }
    .brand-eyebrow { font-size: 8px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #F25C19; }
    .report-title { font-size: 16px; font-weight: 800; color: #0F141E; letter-spacing: -0.02em; margin-top: 2px; }
    .meta-strip { text-align: right; font-size: 8.5px; color: #475569; }
    .meta-item { display: inline-block; margin-left: 14px; text-align: right; }
    .meta-label { display: block; font-size: 7px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #94A3B8; }
    .meta-val { font-size: 9.5px; font-weight: 800; color: #0F141E; }
    .meta-val-accent { color: #EA580C; }

    table.matrix { width: 100%; border-collapse: collapse; table-layout: auto; border: 1px solid #CBD5E1; }
    table.matrix thead { display: table-header-group; }
    table.matrix tr { page-break-inside: avoid; break-inside: avoid; }
    table.matrix th { background: #0F141E; color: #FFFFFF; padding: 7px 8px; font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; text-align: left; border: 1px solid #1E293B; white-space: nowrap; }
    table.matrix th.col-num { text-align: right; }
    table.matrix td { padding: 5px 8px; border: 1px solid #E2E8F0; vertical-align: middle; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }

    .row-bon td { background: #FFF7ED; font-weight: 700; color: #0F141E; border-top: 1.5px solid #FDBA74; border-bottom: 1px solid #FED7AA; padding-top: 6px; padding-bottom: 6px; }
    .label-bon { border-left: 3px solid #F25C19 !important; }
    .bon-title { font-size: 9.5px; font-weight: 800; color: #0F141E; }
    .date-tag { font-weight: 500; font-size: 7.5px; color: #64748B; margin-top: 1px; }
    .col-payer { white-space: nowrap; }
    .payer-pill { display: inline-block; padding: 2px 7px; border-radius: 999px; background: #FFEDD5; color: #9A3412; border: 1px solid #FDBA74; font-size: 8px; font-weight: 700; }
    .bon-total { color: #C2410C; font-weight: 800; }

    .row-item td { background: #FFFFFF; color: #334155; font-size: 8.5px; }
    .row-item-alt td { background: #F8FAFC; }
    .label-item { padding-left: 16px !important; color: #475569; }
    .item-dot { color: #F25C19; font-weight: 800; margin-right: 3px; }
    .item-total { font-weight: 600; color: #334155; }

    .row-grand td { background: #0F141E; color: #FFFFFF; font-weight: 800; font-size: 9.5px; border: 1px solid #0F141E; padding: 7px 8px; }
    .label-grand { letter-spacing: 0.06em; text-transform: uppercase; }
    .grand-total { color: #FF7A18; font-size: 10px; }

    .report-footer { margin-top: 10px; padding-top: 6px; border-top: 1px solid #E2E8F0; font-size: 7.5px; color: #94A3B8; width: 100%; border-collapse: collapse; }
    .report-footer td { border: none; padding: 0; }
  </style>
</head>
<body>
  <div class="accent-bar"></div>
  <table class="report-header">
    <tr>
      <td>
        <div class="brand-eyebrow">Satu Bon &middot; Enterprise Expense Ledger</div>
        <div class="report-title">Laporan Rekap Matriks Patungan Bon</div>
      </td>
      <td class="meta-strip">
        <div class="meta-item"><span class="meta-label">Tanggal Cetak</span><span class="meta-val">${this._escapeHtml(nowFormatted)}</span></div>
        <div class="meta-item"><span class="meta-label">Total Bon</span><span class="meta-val">${summary.totalExpenses} Transaksi</span></div>
        <div class="meta-item"><span class="meta-label">Peserta</span><span class="meta-val">${summary.totalParticipants} Orang</span></div>
        <div class="meta-item"><span class="meta-label">Grand Total</span><span class="meta-val meta-val-accent">${this._escapeHtml(this._formatRupiah(summary.grandTotal))}</span></div>
      </td>
    </tr>
  </table>

  <table class="matrix">
    <thead>
      <tr>
        <th>Judul Bon / Item</th>
        <th>Pembayar</th>
        ${headerCells}
        <th class="col-num">Total</th>
      </tr>
    </thead>
    <tbody>
      ${bodyHtml}
    </tbody>
  </table>

  <table class="report-footer">
    <tr>
      <td>Dicetak otomatis oleh sistem Satu Bon &middot; Nominal dalam Rupiah (IDR)</td>
      <td style="text-align: right;">Dokumen Internal Super Admin</td>
    </tr>
  </table>
</body>
</html>`;

    const blob = Utilities.newBlob(htmlContent, 'text/html', 'rekap_satu_bon.html');
    const pdfBlob = blob.getAs('application/pdf');
    const base64 = Utilities.base64Encode(pdfBlob.getBytes());
    const dateStamp = new Date().toISOString().split('T')[0];

    return {
      base64: base64,
      fileName: `Rekap_Satu_Bon_${dateStamp}.pdf`
    };
  },

  _sanitizeExcelText(val) {
    let str = String(val === null || val === undefined ? '' : val);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    return this._escapeHtml(str);
  },

  /**
   * Menghasilkan file Excel (.xls berformat tabel matriks + kolom Pembayar + angka numerik asli) khusus Super Admin
   */
  generateExcelReport(userId, payload) {
    if (typeof AdminService !== 'undefined') AdminService.validateSuperAdmin(userId);
    const matrix = this._buildMatrixData(userId);
    const { participants, rows, summary } = matrix;
    const totalCols = participants.length + 3;
    const nowFormatted = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });

    const headerCells = participants.map(p =>
      `<th style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;text-align:right;">${this._sanitizeExcelText(p.display_name)}</th>`
    ).join('');

    const numCell = (val, bg, color, bold) => {
      const n = Math.round(Number(val) || 0);
      return `<td style="background:${bg};color:${color};font-weight:${bold ? 'bold' : 'normal'};border:1px solid #CBD5E1;padding:5px 10px;text-align:right;mso-number-format:'#,##0';">${n === 0 ? '' : n}</td>`;
    };

    const bodyHtml = rows.map(r => {
      if (r.type === 'BON') {
        const tds = participants.map(p => numCell(r.cells[p.user_id], '#FFF7ED', '#0F141E', true)).join('');
        return `<tr>
          <td style="background:#FFF7ED;color:#0F141E;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;">${this._sanitizeExcelText(r.label)} (${this._sanitizeExcelText(r.dateStr)})</td>
          <td style="background:#FFF7ED;color:#9A3412;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;">${this._sanitizeExcelText(r.payerName || '-')}</td>
          ${tds}
          ${numCell(r.total, '#FFF7ED', '#C2410C', true)}
        </tr>`;
      }
      if (r.type === 'ITEM') {
        const tds = participants.map(p => numCell(r.cells[p.user_id], '#FFFFFF', '#334155', false)).join('');
        return `<tr>
          <td style="background:#FFFFFF;color:#334155;border:1px solid #CBD5E1;padding:5px 10px 5px 22px;">- ${this._sanitizeExcelText(r.label)}</td>
          <td style="background:#FFFFFF;border:1px solid #CBD5E1;padding:5px 10px;"></td>
          ${tds}
          ${numCell(r.total, '#FFFFFF', '#334155', false)}
        </tr>`;
      }
      const tds = participants.map(p => numCell(r.cells[p.user_id], '#0F141E', '#FFFFFF', true)).join('');
      return `<tr>
        <td colspan="2" style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #0F141E;padding:6px 10px;">${this._sanitizeExcelText(r.label)}</td>
        ${tds}
        ${numCell(r.total, '#0F141E', '#FF7A18', true)}
      </tr>`;
    }).join('');

    const xlsHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"></head>
<body>
  <table border="1" cellspacing="0" cellpadding="0">
    <thead>
      <tr>
        <th colspan="${totalCols}" style="background:#FFFFFF;color:#0F141E;font-size:14px;font-weight:bold;text-align:left;padding:8px 10px;border:none;">
          LAPORAN REKAP MATRIKS PATUNGAN BON — SATU BON (${this._escapeHtml(nowFormatted)} | ${summary.totalExpenses} Transaksi)
        </th>
      </tr>
      <tr>
        <th style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;text-align:left;">Judul Bon / Item</th>
        <th style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;text-align:left;">Pembayar</th>
        ${headerCells}
        <th style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;text-align:right;">Total</th>
      </tr>
    </thead>
    <tbody>
      ${bodyHtml}
    </tbody>
  </table>
</body>
</html>`;

    const base64 = Utilities.base64Encode(Utilities.newBlob(xlsHtml, 'application/vnd.ms-excel', 'rekap.xls').getBytes());
    const dateStamp = new Date().toISOString().split('T')[0];

    return {
      base64: base64,
      fileName: `Rekap_Satu_Bon_${dateStamp}.xls`,
      mimeType: 'application/vnd.ms-excel'
    };
  },

  _sanitizeCsvCell(val) {
    if (typeof val === 'number') return String(val);
    let str = String(val === null || val === undefined ? '' : val);
    // Netralisir CSV/Excel Formula Injection (DDE)
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    return `"${str.replace(/"/g, '""')}"`;
  },

  /**
   * Backward compatibility CSV generator (dengan kolom Pembayar, nama guest bersih & proteksi formula injection)
   */
  generateCsvReport(groupId, userId) {
    if (typeof AdminService !== 'undefined') AdminService.validateSuperAdmin(userId);
    const matrix = this._buildMatrixData(userId);
    const header = ['Judul Bon / Item', 'Pembayar', ...matrix.participants.map(p => p.display_name), 'Total'];
    const lines = [header.map(v => this._sanitizeCsvCell(v)).join(',')];
    matrix.rows.forEach(r => {
      const label = r.type === 'BON' ? `${r.label} (${r.dateStr})` : (r.type === 'ITEM' ? `  - ${r.label}` : r.label);
      const payer = r.type === 'BON' ? (r.payerName || '-') : '';
      const vals = [label, payer, ...matrix.participants.map(p => Math.round(Number(r.cells[p.user_id]) || 0)), Math.round(Number(r.total) || 0)];
      lines.push(vals.map(v => this._sanitizeCsvCell(v)).join(','));
    });
    return lines.join('\n');
  }
};
