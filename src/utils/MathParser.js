/**
 * MathParser.js — Evaluator Formula Matematika Aman & Deterministik (AST-based, Zero Eval)
 * Menangani evaluasi formula patungan, pembagian rasio/bobot, dan pembulatan ke rupiah bulat.
 */

const MathParser = {
  /**
   * Tokenizer: Mengurai string rumus menjadi daftar token
   * @param {string} expr
   * @returns {Array<{type: string, value: string|number}>}
   */
  tokenize(expr) {
    const tokens = [];
    let i = 0;
    const cleanExpr = String(expr).trim();

    while (i < cleanExpr.length) {
      const ch = cleanExpr[i];

      if (/\s/.test(ch)) {
        i++;
        continue;
      }

      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(cleanExpr[i + 1]))) {
        let numStr = '';
        while (i < cleanExpr.length && (/[0-9]/.test(cleanExpr[i]) || cleanExpr[i] === '.')) {
          numStr += cleanExpr[i];
          i++;
        }
        tokens.push({ type: 'NUMBER', value: parseFloat(numStr) });
        continue;
      }

      if (/[a-zA-Z_]/.test(ch)) {
        let ident = '';
        while (i < cleanExpr.length && /[a-zA-Z0-9_]/.test(cleanExpr[i])) {
          ident += cleanExpr[i];
          i++;
        }
        tokens.push({ type: 'IDENTIFIER', value: ident.toLowerCase() });
        continue;
      }

      if ('+-*/()'.indexOf(ch) !== -1) {
        tokens.push({ type: 'OPERATOR', value: ch });
        i++;
        continue;
      }

      throw new Error(`Karakter tidak diizinkan dalam formula: '${ch}'`);
    }

    return tokens;
  },

  /**
   * Parser & Evaluator menggunakan Shunting-Yard & RPN
   * @param {string} expr
   * @param {Object} context
   * @returns {number}
   */
  evaluate(expr, context = {}) {
    const tokens = this.tokenize(expr);
    const outputQueue = [];
    const opStack = [];

    const precedence = { '+': 1, '-': 1, '*': 2, '/': 2 };

    tokens.forEach(token => {
      if (token.type === 'NUMBER') {
        outputQueue.push(token.value);
      } else if (token.type === 'IDENTIFIER') {
        const val = context[token.value];
        if (val === undefined || isNaN(Number(val))) {
          throw new Error(`Variabel '${token.value}' tidak memiliki nilai valid`);
        }
        outputQueue.push(Number(val));
      } else if (token.type === 'OPERATOR') {
        if (token.value === '(') {
          opStack.push(token.value);
        } else if (token.value === ')') {
          while (opStack.length > 0 && opStack[opStack.length - 1] !== '(') {
            outputQueue.push(opStack.pop());
          }
          if (opStack.length === 0) throw new Error('Tanda kurung buka-tutup tidak seimbang');
          opStack.pop(); // buang '('
        } else {
          while (
            opStack.length > 0 &&
            opStack[opStack.length - 1] !== '(' &&
            precedence[opStack[opStack.length - 1]] >= precedence[token.value]
          ) {
            outputQueue.push(opStack.pop());
          }
          opStack.push(token.value);
        }
      }
    });

    while (opStack.length > 0) {
      const op = opStack.pop();
      if (op === '(' || op === ')') throw new Error('Tanda kurung buka-tutup tidak seimbang');
      outputQueue.push(op);
    }

    // Evaluasi RPN
    const evalStack = [];
    outputQueue.forEach(item => {
      if (typeof item === 'number') {
        evalStack.push(item);
      } else {
        const b = evalStack.pop();
        const a = evalStack.pop();
        if (a === undefined || b === undefined) throw new Error('Format formula matematika salah');

        switch (item) {
          case '+': evalStack.push(a + b); break;
          case '-': evalStack.push(a - b); break;
          case '*': evalStack.push(a * b); break;
          case '/':
            if (b === 0) throw new Error('Pembagian dengan nol tidak diizinkan');
            evalStack.push(a / b);
            break;
        }
      }
    });

    if (evalStack.length !== 1) throw new Error('Ekspresi formula tidak lengkap');
    return evalStack[0];
  },

  /**
   * Pembagian sama rata (EQUAL) dengan penyesuaian selisih ke payer
   * @param {number} totalAmount
   * @param {Array<string>} participantUserIds
   * @param {string} payerUserId
   * @returns {Array<{user_id: string, share_amount: number}>}
   */
  calculateEqualSplit(totalAmount, participantUserIds, payerUserId) {
    const total = Math.round(Number(totalAmount));
    const count = participantUserIds.length;
    if (count === 0) return [];

    const baseShare = Math.floor(total / count);
    let remainder = total - (baseShare * count);

    const results = participantUserIds.map(uid => {
      let share = baseShare;
      // Berikan selisih sisa rupiah ke pembayar (payer) agar total 100% klop
      if (uid === payerUserId && remainder > 0) {
        share += remainder;
        remainder = 0;
      }
      return { user_id: uid, input_value: 1, share_amount: share };
    });

    // Fallback: jika payer bukan termasuk peserta, alokasikan sisa rupiah ke peserta pertama agar total tetap 100% klop
    if (remainder > 0 && results.length > 0) {
      results[0].share_amount += remainder;
      remainder = 0;
    }

    return results;
  },

  /**
   * Pembagian rasio porsi (misal 2:1:1) dengan deterministik rounding ke payer
   * @param {number} totalAmount
   * @param {Array<{user_id: string, weight: number}>} participants
   * @param {string} payerUserId
   * @returns {Array<{user_id: string, input_value: number, share_amount: number}>}
   */
  calculateRatioSplit(totalAmount, participants, payerUserId) {
    const total = Math.round(Number(totalAmount));
    const totalWeight = participants.reduce((sum, p) => sum + (Number(p.weight) || 0), 0);

    if (totalWeight <= 0) {
      throw new Error('Total bobot porsi peserta harus lebih besar dari 0');
    }

    let allocatedSum = 0;
    const results = participants.map(p => {
      const weight = Number(p.weight) || 0;
      const share = Math.round((weight / totalWeight) * total);
      allocatedSum += share;
      return {
        user_id: p.user_id,
        input_value: weight,
        share_amount: share
      };
    });

    // Sesuaikan selisih rounding jika ada ke payer
    const diff = total - allocatedSum;
    if (diff !== 0) {
      const payerShare = results.find(r => r.user_id === payerUserId) || results[0];
      if (payerShare) {
        payerShare.share_amount += diff;
      }
    }

    return results;
  },

  /**
   * Pembagian menggunakan formula kustom untuk setiap peserta
   * @param {string} formulaExpression
   * @param {number} totalAmount
   * @param {Array<{user_id: string, inputs: Object}>} participants
   * @param {string} payerUserId
   * @returns {Array<{user_id: string, input_value: number, share_amount: number}>}
   */
  calculateFormulaSplit(formulaExpression, totalAmount, participants, payerUserId) {
    const total = Math.round(Number(totalAmount));
    const globalContext = {
      total_amount: total,
      total_peserta: participants.length
    };

    let allocatedSum = 0;
    const results = participants.map(p => {
      const localContext = Object.assign({}, globalContext, p.inputs || {});
      const rawShare = this.evaluate(formulaExpression, localContext);
      const roundedShare = Math.round(rawShare);
      allocatedSum += roundedShare;

      return {
        user_id: p.user_id,
        input_value: p.inputs ? (p.inputs.porsi || p.inputs.bobot || 1) : 1,
        share_amount: roundedShare
      };
    });

    // Sesuaikan rounding difference ke payer
    const diff = total - allocatedSum;
    if (diff !== 0) {
      const payerShare = results.find(r => r.user_id === payerUserId) || results[0];
      if (payerShare) {
        payerShare.share_amount += diff;
      }
    }

    return results;
  }
};
