const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('Clean Code: index.html has no large embedded base64 data URIs and is under 30KB', () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
  assert.ok(indexHtml.length < 30000, `index.html should be under 30KB, but is ${indexHtml.length} bytes`);
  assert.ok(!indexHtml.includes('data:image/png;base64,'), 'index.html must not contain embedded base64 images');
});

test('Clean Code: script modules exist and are included in index.html', () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
  assert.ok(indexHtml.includes("include('scripts/scripts-split')"), 'index.html must include scripts-split');
  assert.ok(indexHtml.includes("include('scripts/scripts-expenses')"), 'index.html must include scripts-expenses');
  assert.ok(indexHtml.includes("include('scripts/scripts-admin')"), 'index.html must include scripts-admin');

  assert.ok(fs.existsSync(path.join(__dirname, '../src/scripts/scripts-split.html')), 'scripts-split.html must exist');
  assert.ok(fs.existsSync(path.join(__dirname, '../src/scripts/scripts-expenses.html')), 'scripts-expenses.html must exist');
  assert.ok(fs.existsSync(path.join(__dirname, '../src/scripts/scripts-admin.html')), 'scripts-admin.html must exist');
});

test('Clean Code: scripts-main.html is decoupled from god codebase (< 2000 lines) and all extracted modules exist', () => {
  const scriptsMain = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-main.html'), 'utf8');
  const lineCount = scriptsMain.split('\n').length;
  assert.ok(lineCount < 1500, `scripts-main.html line count should be under 1500, but is ${lineCount}`);

  const requiredModules = [
    'src/services/ReceiptOcrService.js',
    'src/services/DeviceAuthService.js',
    'src/core/DatabaseMaintenance.js',
    'src/scripts/scripts-pwa-bank.html',
    'src/scripts/scripts-admin-studio.html',
    'src/scripts/scripts-split-ocr.html',
    'src/scripts/scripts-split-wa.html',
    'src/scripts/scripts-split-items.html',
    'src/scripts/scripts-split-allocation.html'
  ];
  for (const mod of requiredModules) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', mod)), `${mod} must exist`);
  }
  assert.ok(!fs.existsSync(path.join(__dirname, '../src/services/GroupService.js')), 'Dead GroupService.js must be deleted');
  assert.ok(!fs.existsSync(path.join(__dirname, '../src/modals/modal-quick-pin.html')), 'Dead modal-quick-pin.html must be deleted');
});
