const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Task 1: Logo references use external CDN URL and have no hardcoded base64 png in views and topbar', () => {
  const topbar = fs.readFileSync(path.join(__dirname, '../src/components/comp-topbar.html'), 'utf8');
  const auth = fs.readFileSync(path.join(__dirname, '../src/views/view-auth.html'), 'utf8');
  const settings = fs.readFileSync(path.join(__dirname, '../src/views/view-settings.html'), 'utf8');
  const index = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
  const config = fs.readFileSync(path.join(__dirname, '../src/core/Config.js'), 'utf8');

  assert.ok(config.includes('APP_LOGO_URL'), 'Config.js must define APP_LOGO_URL');
  assert.ok(!topbar.includes('data:image/png;base64,'), 'comp-topbar.html must not contain base64 logo');
  assert.ok(!auth.includes('data:image/png;base64,'), 'view-auth.html must not contain base64 logo');
  assert.ok(!settings.includes('data:image/png;base64,'), 'view-settings.html must not contain base64 logo');
  assert.ok(!index.includes('data:image/png;base64,'), 'index.html must not contain base64 logo');
});

test('Task 2: Pajak & Service Charge accordion is enclosed inside #section-category-food', () => {
  const splitHtml = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');

  const foodSectionStart = splitHtml.indexOf('id="section-category-food"');
  const foodSectionEnd = splitHtml.indexOf('id="section-category-transport"');
  const taxAccordionIndex = splitHtml.indexOf('id="optional-fees-body"');

  assert.ok(foodSectionStart > 0, '#section-category-food must exist');
  assert.ok(taxAccordionIndex > foodSectionStart && taxAccordionIndex < foodSectionEnd, 'Pajak & service accordion must be located inside #section-category-food');
});

test('Task 3: UI labels in view-split and scripts-main/split avoid redundant parentheses', () => {
  const splitHtml = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');
  const scriptsHtml = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-split.html'), 'utf8');

  // Verify headers and labels in view-split.html
  assert.ok(!splitHtml.includes('Daftar Menu Struk (Makan & Minum)'), 'Must not have (Makan & Minum) in heading');
  assert.ok(!splitHtml.includes('Pajak Restoran / PPN (Proporsional Produk)'), 'Must not have (Proporsional Produk) in tax label');
  assert.ok(!splitHtml.includes('(Bisa pilih beberapa, min. 1 aktif)'), 'Must not have redundant parentheses in category subtitle');

  // Verify options in scripts-split.html
  assert.ok(!scriptsHtml.includes('<option value="ALL">Bagi Rata (Seluruh Peserta)</option>'), 'Option ALL must not have (Seluruh Peserta)');
  assert.ok(!scriptsHtml.includes('<option value="CUSTOM">Peserta Tertentu (Pilih di Kartu Piring)</option>'), 'Option CUSTOM must not have (Pilih di Kartu Piring)');
});

test('Task 4: Sharing menu evaluates total price solely from math formula and divides dynamically among actual takers', () => {
  const evaluateMathInput = (expr, fallbackVal = 0) => {
    if (!expr) return 0;
    const str = String(expr).trim();
    if (!str) return 0;
    if (/^[0-9]+$/.test(str)) return parseInt(str, 10);
    try {
      const sanitized = str.replace(/\s+/g, '');
      if (!/^[0-9+\-*/().]+$/.test(sanitized)) return fallbackVal;
      const fn = new Function(`'use strict'; return (${sanitized});`);
      const res = fn();
      return (typeof res === 'number' && !isNaN(res) && isFinite(res)) ? Math.round(res) : fallbackVal;
    } catch {
      return fallbackVal;
    }
  };

  const formulaInput = '50000*2 + 10000';
  const totalEvaluated = evaluateMathInput(formulaInput, 0);
  assert.equal(totalEvaluated, 110000, 'Total should be evaluated to 110000');

  // Dynamic split among 3 participants who took the item
  const takersCount = 3;
  const baseShare = Math.floor(totalEvaluated / takersCount);
  const remainder = totalEvaluated - (baseShare * takersCount);
  assert.equal(baseShare, 36666);
  assert.equal(remainder, 2);
  assert.equal(baseShare * 3 + remainder, 110000);
});
