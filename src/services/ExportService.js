/**
 * ExportService.js — Generator Laporan Matriks PDF & Excel Satu Bon (Khusus Super Admin)
 * Format 1 Tabel Matriks Landscape: Kolom = Peserta + Total, Baris = Judul Bon + Rincian Item + Grand Total.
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

  /**
   * Membangun struktur data matriks bersama untuk PDF & Excel:
   * - Kolom: seluruh peserta unik yang muncul pada bon aktif
   * - Baris: Judul Bon (bold/subtotal) diikuti rincian Item (+ Pajak/Service/Diskon bila ada), lalu Grand Total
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
    allShares.forEach(s => {
      if (!sharesByExp[s.expense_id]) sharesByExp[s.expense_id] = [];
      sharesByExp[s.expense_id].push(s);
    });

    // Kumpulkan semua peserta unik
    const participantMap = {};
    allExpenses.forEach(exp => {
      const expShares = sharesByExp[exp.expense_id] || [];
      expShares.forEach(s => {
        if (!participantMap[s.user_id]) {
          participantMap[s.user_id] = userMap[s.user_id] || s.display_name || s.user_id;
        }
      });
      if (exp.formula_inputs_json) {
        try {
          const parsed = JSON.parse(exp.formula_inputs_json);
          (parsed.participants || []).forEach(p => {
            if (p && p.user_id && !participantMap[p.user_id]) {
              participantMap[p.user_id] = p.display_name || userMap[p.user_id] || p.user_id;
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

      // Baris Judul Bon (Subtotal)
      rows.push({
        type: 'BON',
        label: exp.title || 'Patungan Bon',
        dateStr: this._formatDisplayDate(exp.expense_date),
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

            // Pajak / Service / Diskon per peserta bila tercatat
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
      cells: grandCells,
      total: grandTotal
    });

    return { participants, rows };
  },

  /**
   * Menghasilkan PDF berupa 1 Tabel Matriks Landscape saja (Kolom = Peserta, Baris = Judul Bon + Item + Grand Total)
   */
  generatePdfReport(userId, payload) {
    const matrix = this._buildMatrixData(userId);
    const { participants, rows } = matrix;
    const colCount = participants.length + 2;

    const headerCells = participants.map(p =>
      `<th style="text-align: right;">${this._escapeHtml(p.display_name)}</th>`
    ).join('');

    let bodyHtml = '';
    if (rows.length <= 1) {
      bodyHtml = `<tr><td colspan="${colCount}" style="text-align:center; padding:16px; color:#64748B;">Belum ada data bon aktif.</td></tr>`;
    } else {
      bodyHtml = rows.map(r => {
        if (r.type === 'BON') {
          const tds = participants.map(p =>
            `<td class="num bon-cell">${this._formatNumber(r.cells[p.user_id])}</td>`
          ).join('');
          return `<tr class="row-bon">
            <td class="label-bon">${this._escapeHtml(r.label)} <span class="date-tag">(${this._escapeHtml(r.dateStr)})</span></td>
            ${tds}
            <td class="num bon-total">${this._formatNumber(r.total)}</td>
          </tr>`;
        }
        if (r.type === 'ITEM') {
          const tds = participants.map(p =>
            `<td class="num item-cell">${this._formatNumber(r.cells[p.user_id])}</td>`
          ).join('');
          return `<tr class="row-item">
            <td class="label-item">&bull; ${this._escapeHtml(r.label)}</td>
            ${tds}
            <td class="num item-total">${this._formatNumber(r.total)}</td>
          </tr>`;
        }
        const tds = participants.map(p =>
          `<td class="num grand-cell">${this._formatNumber(r.cells[p.user_id])}</td>`
        ).join('');
        return `<tr class="row-grand">
          <td class="label-grand">${this._escapeHtml(r.label)}</td>
          ${tds}
          <td class="num grand-total">${this._formatNumber(r.total)}</td>
        </tr>`;
      }).join('');
    }

    const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Rekap Matriks Satu Bon</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #0F141E; margin: 0; padding: 0; font-size: 9.5px; }
    table { width: 100%; border-collapse: collapse; table-layout: auto; }
    th { background: #0F141E; color: #FFFFFF; padding: 6px 8px; font-size: 9px; font-weight: 700; text-align: left; border: 1px solid #1E293B; white-space: nowrap; }
    td { padding: 5px 8px; border: 1px solid #E2E8F0; vertical-align: middle; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .row-bon td { background: #FFF7ED; font-weight: 700; color: #0F141E; border-top: 1.5px solid #FDBA74; }
    .date-tag { font-weight: 400; font-size: 8.5px; color: #64748B; }
    .row-item td { background: #FFFFFF; color: #334155; font-size: 9px; }
    .label-item { padding-left: 18px; }
    .bon-total { color: #C2410C; }
    .row-grand td { background: #0F141E; color: #FFFFFF; font-weight: 800; font-size: 10px; border: 1px solid #0F141E; }
    .grand-total { color: #FF7A18; }
  </style>
</head>
<body>
  <table>
    <thead>
      <tr>
        <th>Judul Bon / Item</th>
        ${headerCells}
        <th style="text-align: right;">Total</th>
      </tr>
    </thead>
    <tbody>
      ${bodyHtml}
    </tbody>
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

  /**
   * Menghasilkan file Excel (.xls berformat tabel matriks & angka numerik asli) khusus Super Admin
   */
  generateExcelReport(userId, payload) {
    const matrix = this._buildMatrixData(userId);
    const { participants, rows } = matrix;
    const headerCells = participants.map(p =>
      `<th style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;text-align:right;">${this._escapeHtml(p.display_name)}</th>`
    ).join('');

    const numCell = (val, bg, color, bold) => {
      const n = Math.round(Number(val) || 0);
      return `<td style="background:${bg};color:${color};font-weight:${bold ? 'bold' : 'normal'};border:1px solid #CBD5E1;padding:5px 10px;text-align:right;mso-number-format:'#,##0';">${n === 0 ? '' : n}</td>`;
    };

    const bodyHtml = rows.map(r => {
      if (r.type === 'BON') {
        const tds = participants.map(p => numCell(r.cells[p.user_id], '#FFF7ED', '#0F141E', true)).join('');
        return `<tr>
          <td style="background:#FFF7ED;color:#0F141E;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;">${this._escapeHtml(r.label)} (${this._escapeHtml(r.dateStr)})</td>
          ${tds}
          ${numCell(r.total, '#FFF7ED', '#C2410C', true)}
        </tr>`;
      }
      if (r.type === 'ITEM') {
        const tds = participants.map(p => numCell(r.cells[p.user_id], '#FFFFFF', '#334155', false)).join('');
        return `<tr>
          <td style="background:#FFFFFF;color:#334155;border:1px solid #CBD5E1;padding:5px 10px 5px 22px;">- ${this._escapeHtml(r.label)}</td>
          ${tds}
          ${numCell(r.total, '#FFFFFF', '#334155', false)}
        </tr>`;
      }
      const tds = participants.map(p => numCell(r.cells[p.user_id], '#0F141E', '#FFFFFF', true)).join('');
      return `<tr>
        <td style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #0F141E;padding:6px 10px;">${this._escapeHtml(r.label)}</td>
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
        <th style="background:#0F141E;color:#FFFFFF;font-weight:bold;border:1px solid #CBD5E1;padding:6px 10px;text-align:left;">Judul Bon / Item</th>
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

  /**
   * Backward compatibility CSV generator
   */
  generateCsvReport(groupId, userId) {
    const matrix = this._buildMatrixData(userId);
    const header = ['Judul Bon / Item', ...matrix.participants.map(p => p.display_name), 'Total'];
    const lines = [header.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')];
    matrix.rows.forEach(r => {
      const label = r.type === 'BON' ? `${r.label} (${r.dateStr})` : (r.type === 'ITEM' ? `  - ${r.label}` : r.label);
      const vals = [label, ...matrix.participants.map(p => Math.round(Number(r.cells[p.user_id]) || 0)), Math.round(Number(r.total) || 0)];
      lines.push(vals.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(','));
    });
    return lines.join('\n');
  }
};
