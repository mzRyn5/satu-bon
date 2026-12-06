/**
 * ReceiptOcrService.js — Engine Gemini Vision OCR, Model Auto-Discovery & Sanitasi Struk
 * Diekstrak dari ExpenseService.js untuk modularitas Clean Code.
 */

const ReceiptOcrService = {

  /**
   * Menyusun daftar kandidat model Gemini Flash (Free Tier & evergreen alias)
   * Memprioritaskan model terakhir yang sukses (cache 1 jam) agar scan cepat tanpa retry berulang.
   * @returns {Array<string>}
   */
  _getGeminiCandidateModels() {
    const props = PropertiesService.getScriptProperties();
    const customModel = String(props.getProperty(CONFIG.PROPERTIES.GEMINI_MODEL) || '').trim().replace(/^models\//, '');
    let cachedWorking = '';
    try {
      if (typeof CacheService !== 'undefined') {
        cachedWorking = String(CacheService.getScriptCache().get('gemini_last_working_model_v2') || '').trim();
      }
    } catch (e) {}

    const defaults = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-flash-latest'];
    const list = [];
    if (customModel) list.push(customModel);
    if (cachedWorking && list.indexOf(cachedWorking) === -1) list.push(cachedWorking);
    defaults.forEach(m => {
      if (list.indexOf(m) === -1) list.push(m);
    });
    return list;
  },

  /**
   * Membersihkan nama item hasil OCR dari kode barang, SKU, PLU, barcode, atau nomor urut
   * @param {string} rawName
   * @returns {string}
   */
  _sanitizeReceiptItemName(rawName) {
    let cleaned = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!cleaned) return '';
    // Hapus prefix kode barang/SKU/PLU/barcode (contoh: "8992761136014 INDOMIE", "PLU 10293 - KOPI", "[BRG-01] TEH")
    const stripped = cleaned
      .replace(/^[\[(]?(?:PLU|SKU|KD|KODE|ITEM|BRG|NO|#)\s*[:#.-]?\s*[A-Z0-9._-]{2,}[\])]?\s*[-:.)]?\s+/i, '')
      .replace(/^\d{4,}\s*[-:.)]?\s+/, '')
      .replace(/^[A-Z]{1,4}\d{3,}\s*[-:.)]?\s+/i, '')
      .replace(/\s*[\[(]?(?:PLU|SKU|KD)\s*[:#.-]?\s*[A-Z0-9._-]{2,}[\])]?$/i, '')
      .trim();
    return /[A-Za-z]/.test(stripped) ? stripped : cleaned;
  },

  /**
   * Auto-discovery model Gemini Flash aktif dari endpoint /v1beta/models (di-cache 6 jam)
   * Dipanggil otomatis sebagai fallback bila kandidat statis tidak tersedia.
   * @param {string} apiKey
   * @returns {Array<string>}
   */
  _discoverGeminiFlashModels(apiKey) {
    const cacheKey = 'gemini_discovered_flash_models_v1';
    try {
      if (typeof CacheService !== 'undefined') {
        const cached = CacheService.getScriptCache().get(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch (e) {}

    try {
      const url = 'https://generativelanguage.googleapis.com/v1beta/models';
      const res = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: { 'x-goog-api-key': apiKey },
        muteHttpExceptions: true
      });
      if (res.getResponseCode() !== 200) return [];
      const data = JSON.parse(res.getContentText() || '{}');
      const models = Array.isArray(data.models) ? data.models : [];
      const discovered = models
        .filter(m => {
          const name = String(m.name || '').toLowerCase();
          const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
          return methods.indexOf('generateContent') !== -1 &&
            name.indexOf('flash') !== -1 &&
            name.indexOf('tts') === -1 &&
            name.indexOf('audio') === -1 &&
            name.indexOf('embedding') === -1 &&
            name.indexOf('image-generation') === -1;
        })
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .sort()
        .reverse();

      if (discovered.length > 0 && typeof CacheService !== 'undefined') {
        try {
          CacheService.getScriptCache().put(cacheKey, JSON.stringify(discovered.slice(0, 6)), 21600);
        } catch (e) {}
      }
      return discovered.slice(0, 6);
    } catch (e) {
      Logger.log('Gagal auto-discovery model Gemini: ' + e.message);
      return [];
    }
  },

  /**
   * Eksekusi request generateContent ke Gemini API dengan fallback otomatis (404/429/503/400) + auto-discovery
   * @param {string} apiKey
   * @param {Object} requestBody
   * @returns {Object} { responseCode, responseText, modelUsed }
   */
  _callGeminiWithFallback(apiKey, requestBody) {
    const makeOptions = (bodyObj) => ({
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': apiKey },
      payload: JSON.stringify(bodyObj),
      muteHttpExceptions: true
    });

    const bodyMinimalConfig = JSON.parse(JSON.stringify(requestBody));
    if (bodyMinimalConfig.generationConfig) {
      delete bodyMinimalConfig.generationConfig.thinkingConfig;
      delete bodyMinimalConfig.generationConfig.mediaResolution;
    }

    const candidates = this._getGeminiCandidateModels();
    const tried = {};
    let responseCode = 0;
    let responseText = '';
    let modelUsed = '';

    const tryList = (modelList) => {
      for (let i = 0; i < modelList.length; i++) {
        const model = modelList[i];
        if (!model || tried[model]) continue;
        tried[model] = true;
        const apiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
        let res = UrlFetchApp.fetch(apiUrl, makeOptions(requestBody));
        responseCode = res.getResponseCode();
        responseText = res.getContentText();
        modelUsed = model;

        // Jika model menolak thinkingConfig atau mediaResolution (HTTP 400), segera retry model yang sama dengan config minimal
        if (responseCode === 400 && /thinking|media_resolution|mediaResolution/i.test(responseText)) {
          res = UrlFetchApp.fetch(apiUrl, makeOptions(bodyMinimalConfig));
          responseCode = res.getResponseCode();
          responseText = res.getContentText();
        }

        if (responseCode === 200) {
          try {
            if (typeof CacheService !== 'undefined') {
              CacheService.getScriptCache().put('gemini_last_working_model_v2', model, 3600);
            }
          } catch (e) {}
          return true;
        }
        // Lanjut fallback jika model tidak ditemukan (404), rate-limit Free Tier (429), sibuk (503), atau parameter/model tidak didukung (400)
        if ([400, 404, 429, 503].indexOf(responseCode) === -1) return false;
      }
      return false;
    };

    if (!tryList(candidates) && [400, 404, 429, 503].indexOf(responseCode) !== -1) {
      const discovered = this._discoverGeminiFlashModels(apiKey);
      if (discovered.length > 0) {
        tryList(discovered);
      }
    }

    return { responseCode, responseText, modelUsed };
  },

  /**
   * Tes koneksi API Key Gemini AI (Khusus Super Admin)
   * @returns {Object} { ok: boolean, modelUsed: string, latencyMs: number }
   */
  testGeminiConnection() {
    const apiKey = PropertiesService.getScriptProperties().getProperty(CONFIG.PROPERTIES.GEMINI_API_KEY);
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY belum dikonfigurasi.');
    }
    const startMs = Date.now();
    const requestBody = {
      contents: [{ parts: [{ text: 'Balas hanya JSON valid: {"ok":true}' }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 64,
        thinkingConfig: { thinkingLevel: 'minimal' },
        response_mime_type: 'application/json'
      }
    };
    const callRes = this._callGeminiWithFallback(apiKey, requestBody);
    if (callRes.responseCode !== 200) {
      let errorMsg = 'Koneksi Gemini gagal (Status: ' + callRes.responseCode + ')';
      try {
        const errObj = JSON.parse(callRes.responseText);
        if (errObj.error && errObj.error.message) {
          errorMsg += ': ' + errObj.error.message;
        }
      } catch (e) {}
      throw new Error(errorMsg);
    }
    return {
      ok: true,
      modelUsed: callRes.modelUsed,
      latencyMs: Date.now() - startMs
    };
  },

  /**
   * Normalisasi kategori & tipe struk hasil klasifikasi OCR (ITEMIZED vs NON_ITEMIZED)
   * @param {string} rawType
   * @param {string} rawCategory
   * @param {Array<Object>} items
   * @returns {{ receiptType: string, category: string }}
   */
  _normalizeReceiptClassification(rawType, rawCategory, items) {
    const cleanCat = String(rawCategory || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const catLower = cleanCat.toLowerCase();
    const typeUpper = String(rawType || '').trim().toUpperCase();

    let category = cleanCat || 'Makan & Minum';
    if (/makan|minum|resto|kafe|cafe|kopi|kuliner|food|beverage|warung/i.test(catLower)) {
      category = 'Makan & Minum';
    } else if (/belanja|mart|supermarket|grocery|minimarket|toko|retail|shop/i.test(catLower)) {
      category = 'Belanja';
    } else if (/transport|bensin|spbu|bbm|tol|parkir|ojol|grab|gojek|taxi|taksi|kereta|tiket pesawat|travel/i.test(catLower)) {
      category = 'Transportasi';
    } else if (/hiburan|bioskop|cinema|tiket|wisata|karaoke|bowling|lapangan|sport|futsal|badminton|game|konser/i.test(catLower)) {
      category = 'Hiburan';
    } else if (/hotel|villa|penginapan|homestay|kos|resort|stay/i.test(catLower)) {
      category = 'Penginapan';
    } else if (!cleanCat) {
      category = (typeUpper === 'NON_ITEMIZED') ? 'Lainnya' : 'Makan & Minum';
    }

    const isItemizedCategory = (category === 'Makan & Minum' || category === 'Belanja');
    let receiptType = typeUpper === 'NON_ITEMIZED' ? 'NON_ITEMIZED' : (typeUpper === 'ITEMIZED' ? 'ITEMIZED' : '');
    if (!receiptType) {
      receiptType = isItemizedCategory ? 'ITEMIZED' : 'NON_ITEMIZED';
    }
    // Jaga konsistensi: kategori Transportasi/Hiburan/Penginapan/Lainnya selalu NON_ITEMIZED; Makan & Minum / Belanja selalu ITEMIZED
    if (isItemizedCategory) {
      receiptType = 'ITEMIZED';
    } else {
      receiptType = 'NON_ITEMIZED';
    }

    return { receiptType: receiptType, category: category };
  },

  /**
   * Sanitasi 1 objek struk hasil ekstraksi Gemini (anti-SKU & guard matematis anti-PPN fiktif)
   * @param {Object} rawReceipt
   * @param {number} receiptIndex
   * @param {string} todayStr
   * @returns {Object}
   */
  _sanitizeSingleReceipt(rawReceipt, receiptIndex, todayStr) {
    const self = this;
    const r = rawReceipt || {};
    const itemsRaw = Array.isArray(r.items) ? r.items : [];
    const sanitizedItems = itemsRaw
      .map(function(it, idx) {
        const name = self._sanitizeReceiptItemName(it.name);
        const qty = Math.max(1, parseInt(it.qty, 10) || 1);
        const price = Math.max(0, Math.round(Number(it.price !== undefined ? it.price : it.amount) || 0));
        return {
          id: 'item_ocr_' + Date.now() + '_' + receiptIndex + '_' + idx,
          name: name,
          qty: qty,
          price: price,
          isSharing: false,
          sharingCount: qty
        };
      })
      .filter(function(it) { return it.name && it.price > 0; });

    const classification = this._normalizeReceiptClassification(r.receiptType, r.category, sanitizedItems);

    let subtotal = Math.round(Number(r.subtotal) || 0);
    if (subtotal <= 0 && sanitizedItems.length > 0) {
      subtotal = sanitizedItems.reduce(function(sum, it) { return sum + (it.price * it.qty); }, 0);
    }

    const discount = Math.max(0, Math.round(Number(r.discount) || 0));
    const service = Math.max(0, Math.round(Number(r.service) || 0));
    let grandTotal = Math.round(Number(r.grandTotal) || 0);

    // Jika struk NON_ITEMIZED tidak punya item tapi punya grandTotal/subtotal, buatkan 1 baris biaya bersih
    if (classification.receiptType === 'NON_ITEMIZED' && sanitizedItems.length === 0 && (grandTotal > 0 || subtotal > 0)) {
      const baseAmt = subtotal > 0 ? subtotal : grandTotal;
      sanitizedItems.push({
        id: 'item_ocr_' + Date.now() + '_' + receiptIndex + '_0',
        name: String(r.title || classification.category || 'Biaya').trim(),
        qty: 1,
        price: baseAmt,
        isSharing: false,
        sharingCount: 1
      });
      if (subtotal <= 0) subtotal = baseAmt;
    }

    let hasExplicitTax = r.hasExplicitTax === true;
    let tax = Math.max(0, Math.round(Number(r.tax) || 0));
    let taxRate = Math.max(0, Number(r.taxRate) || 0);
    const netBase = Math.max(0, subtotal - discount);

    // Guard Matematis Anti-PPN Fiktif:
    // Jika grandTotal sudah sama dengan (subtotal - discount + service), maka PPN di struk hanyalah info DPP/Tax-Included.
    const expectedWithoutTax = netBase + service;
    const tolerance = Math.max(500, Math.round(subtotal * 0.01));
    if (tax <= 0 || r.hasExplicitTax === false || (grandTotal > 0 && subtotal > 0 && Math.abs(grandTotal - expectedWithoutTax) <= tolerance)) {
      tax = 0;
      taxRate = 0;
      hasExplicitTax = false;
    } else {
      hasExplicitTax = true;
      if (netBase > 0 && taxRate <= 0) {
        taxRate = Math.round((tax / netBase) * 100);
      }
    }

    if (grandTotal <= 0) {
      grandTotal = expectedWithoutTax + tax;
    }

    return {
      title: String(r.title || '').trim() || ('Struk ' + (receiptIndex + 1)),
      date: String(r.date || '').trim() || todayStr,
      receiptType: classification.receiptType,
      category: classification.category,
      items: sanitizedItems,
      subtotal: subtotal,
      discount: discount,
      tax: tax,
      taxRate: taxRate,
      hasExplicitTax: hasExplicitTax,
      service: service,
      grandTotal: grandTotal
    };
  },

  /**
   * Scan & OCR 1 hingga 5 Struk Belanja / Restoran / Transportasi / Hiburan menggunakan Gemini Vision API (Free Tier)
   * Otomatis membedakan struk Per Item (ITEMIZED) vs Bukan Per Item (NON_ITEMIZED) dan kategorinya.
   * @param {string} userId
   * @param {Object} payload { base64Image?: string, mimeType?: string, images?: Array<{ base64Image: string, mimeType?: string }> }
   * @returns {Object} Extracted receipt(s) data
   */
  scanReceiptOCR(userId, payload) {
    const startMs = Date.now();
    const rawImages = (payload && Array.isArray(payload.images) && payload.images.length > 0)
      ? payload.images
      : (payload && payload.base64Image ? [{ base64Image: payload.base64Image, mimeType: payload.mimeType }] : []);

    if (rawImages.length === 0) {
      throw new Error('Data gambar struk tidak ditemukan');
    }
    if (rawImages.length > 5) {
      throw new Error('Maksimal 5 foto struk dapat dipindai dalam satu kali proses.');
    }

    // Rate-limit per user untuk mencegah penyalahgunaan kuota Gemini API pada rilis publik (maks 15 scan/jam)
    try {
      if (typeof CacheService !== 'undefined' && userId) {
        const ocrCache = CacheService.getScriptCache();
        const ocrRateKey = 'ocr_rate_' + String(userId);
        const ocrCount = Number(ocrCache.get(ocrRateKey) || 0);
        if (ocrCount >= 15) {
          throw new Error('Batas pemindaian struk tercapai (maksimal 15 kali per jam). Coba lagi beberapa saat lagi.');
        }
        ocrCache.put(ocrRateKey, String(ocrCount + 1), 3600);
      }
    } catch (rateErr) {
      if (rateErr && rateErr.message && rateErr.message.includes('Batas pemindaian')) throw rateErr;
    }

    const apiKey = PropertiesService.getScriptProperties().getProperty(CONFIG.PROPERTIES.GEMINI_API_KEY);
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY belum dikonfigurasi di Admin Console atau Script Properties Google Apps Script.');
    }

    const allowedOcrMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const imageParts = rawImages.map(function(imgObj) {
      let base64Data = String((imgObj && imgObj.base64Image) || '');
      let mimeType = String((imgObj && imgObj.mimeType) || 'image/jpeg').trim().toLowerCase();
      if (!base64Data) {
        throw new Error('Salah satu gambar struk kosong atau rusak.');
      }
      if (base64Data.includes(',')) {
        const parts = base64Data.split(',');
        const meta = parts[0];
        base64Data = parts[1];
        const mimeMatch = meta.match(/data:([^;]+);/i);
        if (mimeMatch) mimeType = mimeMatch[1].trim().toLowerCase();
      }
      if (allowedOcrMimes.indexOf(mimeType) === -1) {
        throw new Error('Format gambar struk tidak didukung. Gunakan JPG, PNG, atau WEBP.');
      }
      if (base64Data.length > 7 * 1024 * 1024) {
        throw new Error('Ukuran gambar struk terlalu besar (maksimal 5 MB per foto).');
      }
      return {
        inline_data: {
          mime_type: mimeType,
          data: base64Data
        }
      };
    });

    const isMulti = imageParts.length > 1;
    const prompt = 'Ekstrak ' + (isMulti ? ('seluruh ' + imageParts.length + ' foto struk/kuitansi') : 'foto struk/kuitansi') + ' ini menjadi JSON murni:\n' +
      '{"title":"Judul ringkas gabungan","date":"YYYY-MM-DD","receipts":[{"title":"Nama toko/merchant","date":"YYYY-MM-DD","receiptType":"ITEMIZED","category":"Makan & Minum","items":[{"name":"Nama produk bersih","qty":1,"price":25000}],"subtotal":0,"discount":0,"tax":0,"taxRate":0,"hasExplicitTax":false,"service":0,"grandTotal":0}]}\n' +
      'Aturan KETAT:\n' +
      '1. Buat 1 objek di dalam array "receipts" untuk SETIAP foto struk yang dikirim (urut sesuai foto).\n' +
      '2. Klasifikasi "receiptType" & "category" secara akurat:\n' +
      '   - "ITEMIZED": struk restoran, kafe, warung, makanan/minuman, atau supermarket/minimarket/belanja dengan daftar produk per satuan -> category: "Makan & Minum" atau "Belanja".\n' +
      '   - "NON_ITEMIZED": struk bensin/SPBU, tol, parkir, ojol/taksi, tiket masuk/bioskop/wahana, hotel/penginapan, sewa lapangan/karaoke, atau kuitansi 1 biaya gabungan -> category: "Transportasi", "Hiburan", "Penginapan", atau "Lainnya".\n' +
      '3. "name": HANYA nama produk/biaya yang bersih. KECUALIKAN/HAPUS semua kode barang, SKU, PLU, barcode, angka kode produk, atau nomor urut (contoh: "8992761136014 INDOMIE GORENG" -> "Indomie Goreng", "PLU012 Kopi Susu" -> "Kopi Susu"). Untuk NON_ITEMIZED, isi 1 item ringkas deskriptif (mis. "Bensin Pertamax", "Parkir Mall", "Tiket Bioskop").\n' +
      '4. "price": harga SATUAN bulat tanpa Rp/titik/koma. Jika struk menulis total baris, bagi dengan qty. "qty" minimal 1.\n' +
      '5. Jangan masukkan baris subtotal, diskon, pajak/PPN, service, tunai, atau kembalian ke dalam "items".\n' +
      '6. "hasExplicitTax", "tax", "taxRate": HANYA isi true dan angka > 0 jika di struk tertulis jelas baris biaya pajak terpisah (PPN/PB1/Tax/VAT) yang DITAMBAHKAN di atas subtotal untuk membentuk grandTotal. Jika tidak ada baris pajak tambahan, ATAU hanya tertera info DPP / PPN termasuk / Harga sudah termasuk PPN / Tax Included, WAJIB isi "hasExplicitTax": false, "tax": 0, "taxRate": 0.\n' +
      '7. "discount" (angka positif) dan "service" hanya diisi jika barisnya tertera terpisah pada struk; jika tidak ada wajib 0.\n' +
      '8. Balas HANYA JSON valid tanpa markdown atau penjelasan.';

    const requestBody = {
      contents: [
        {
          parts: [{ text: prompt }].concat(imageParts)
        }
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: isMulti ? 3072 : 1536,
        mediaResolution: 'MEDIA_RESOLUTION_MEDIUM',
        thinkingConfig: { thinkingLevel: 'minimal' },
        response_mime_type: 'application/json'
      }
    };

    const callRes = this._callGeminiWithFallback(apiKey, requestBody);
    const responseCode = callRes.responseCode;
    const responseText = callRes.responseText;
    const modelUsed = callRes.modelUsed;

    if (responseCode !== 200) {
      Logger.log('Gemini API Error (' + modelUsed + '): ' + responseText);
      let errorMsg = 'Gagal memproses struk dengan Gemini AI (Status: ' + responseCode + ')';
      try {
        const errObj = JSON.parse(responseText);
        if (errObj.error && errObj.error.message) {
          errorMsg += ': ' + errObj.error.message;
        }
      } catch (e) {}
      throw new Error(errorMsg);
    }

    const resJson = JSON.parse(responseText);
    const candidateText = resJson.candidates && resJson.candidates[0] &&
      resJson.candidates[0].content && resJson.candidates[0].content.parts &&
      resJson.candidates[0].content.parts[0] && resJson.candidates[0].content.parts[0].text;

    if (!candidateText) {
      throw new Error('Gemini AI tidak menghasilkan teks ekstraksi dari struk');
    }

    let cleaned = candidateText.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json\s*/i, '').replace(/\s*```$/, '');
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
    }

    let parsedData = {};
    try {
      parsedData = JSON.parse(cleaned);
    } catch (parseErr) {
      Logger.log('Gagal parsing JSON Gemini: ' + cleaned);
      throw new Error('Format respon AI tidak valid: ' + parseErr.message);
    }

    const self = this;
    const todayStr = new Date().toISOString().split('T')[0];
    const rawReceiptsList = (Array.isArray(parsedData.receipts) && parsedData.receipts.length > 0)
      ? parsedData.receipts
      : [parsedData];

    const sanitizedReceipts = rawReceiptsList.map(function(rObj, idx) {
      return self._sanitizeSingleReceipt(rObj, idx, todayStr);
    });

    // Backward-compatible top-level summary fields (diambil dari struk pertama / gabungan)
    const primary = sanitizedReceipts[0] || {
      title: 'Struk ' + todayStr,
      date: todayStr,
      receiptType: 'ITEMIZED',
      category: 'Makan & Minum',
      items: [],
      subtotal: 0,
      discount: 0,
      tax: 0,
      taxRate: 0,
      hasExplicitTax: false,
      service: 0,
      grandTotal: 0
    };

    const allItemsFlat = [];
    sanitizedReceipts.forEach(function(sr) {
      (sr.items || []).forEach(function(it) { allItemsFlat.push(it); });
    });

    const combinedTitle = String(parsedData.title || '').trim() ||
      (sanitizedReceipts.length > 1
        ? sanitizedReceipts.map(function(sr) { return sr.title; }).filter(Boolean).slice(0, 2).join(' & ')
        : primary.title);

    return {
      title: combinedTitle || ('Struk ' + todayStr),
      date: String(parsedData.date || primary.date || todayStr).trim(),
      receiptType: primary.receiptType,
      category: primary.category,
      items: sanitizedReceipts.length === 1 ? primary.items : allItemsFlat,
      subtotal: sanitizedReceipts.reduce(function(s, r) { return s + r.subtotal; }, 0),
      discount: sanitizedReceipts.reduce(function(s, r) { return s + r.discount; }, 0),
      tax: sanitizedReceipts.reduce(function(s, r) { return s + r.tax; }, 0),
      taxRate: primary.taxRate,
      hasExplicitTax: sanitizedReceipts.some(function(r) { return r.hasExplicitTax; }),
      service: sanitizedReceipts.reduce(function(s, r) { return s + r.service; }, 0),
      grandTotal: sanitizedReceipts.reduce(function(s, r) { return s + r.grandTotal; }, 0),
      receipts: sanitizedReceipts,
      receiptCount: sanitizedReceipts.length,
      modelUsed: modelUsed,
      latencyMs: Date.now() - startMs
    };
  }
};
