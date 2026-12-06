const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('M1 Security: Remembered login never stores plaintext/Base64 password in localStorage', () => {
  const authExtra = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-auth-extra.html'), 'utf8');
  assert.ok(!authExtra.includes("pw: String(password"), 'Must NOT store password in localStorage');
  assert.ok(authExtra.includes("localStorage.removeItem('sb_remembered_cred_v1')"), 'Must clean legacy plaintext credential key');
});

test('M2 Security: State exposes escapeHtml & escapeJsAttr and critical renderers sanitize output', () => {
  const stateHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-state.html'), 'utf8');
  const apiHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-api.html'), 'utf8');
  const expensesHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8') +
    '\n' + fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-pwa-bank.html'), 'utf8');

  assert.ok(stateHtml.includes('escapeHtml(') && stateHtml.includes('escapeJsAttr('), 'State must define escapeHtml and escapeJsAttr');
  assert.ok(apiHtml.includes('State.escapeHtml(message)'), 'showToast must escape HTML message');
  assert.ok(expensesHtml.includes('State.escapeJsAttr(') && expensesHtml.includes('State.escapeHtml('), 'scripts-expenses must escape dynamic values');
  assert.ok(mainHtml.includes('State.escapeJsAttr(') && mainHtml.includes('State.escapeHtml('), 'scripts-main must escape dynamic bank values');
});

test('M4 & M6 A11y/UX: All modals have role="dialog" aria-modal="true" and zero native confirm()/prompt() remain', () => {
  const modalFiles = fs.readdirSync(path.join(process.cwd(), 'src/modals')).filter(f => f.endsWith('.html'));
  assert.ok(modalFiles.includes('modal-confirm.html'), 'modal-confirm.html must exist');
  for (const f of modalFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), 'src/modals', f), 'utf8');
    assert.ok(content.includes('role="dialog"') && content.includes('aria-modal="true"'), `${f} must include role="dialog" and aria-modal="true"`);
  }

  const scriptFiles = ['scripts-main.html', 'scripts-split.html', 'scripts-admin.html', 'scripts-expenses.html'];
  for (const f of scriptFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), 'src/scripts', f), 'utf8');
    assert.ok(!/\bconfirm\s*\(/.test(content), `${f} must not use native browser confirm()`);
    assert.ok(!/=\s*prompt\s*\(/.test(content), `${f} must not use native browser prompt()`);
  }
});

test('M5 Offline & m2/m6 Cleanup: Offline banner, RPC guard, removed GSI script, and origin validation', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  const apiHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-api.html'), 'utf8');
  const authExtra = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-auth-extra.html'), 'utf8');

  assert.ok(indexHtml.includes('id="offline-status-banner"'), 'index.html must include offline status banner');
  assert.ok(!indexHtml.includes('accounts.google.com/gsi/client'), 'index.html must not load unused Google GSI client');
  assert.ok(indexHtml.includes("include('modals/modal-confirm')"), 'index.html must include modal-confirm');
  assert.ok(apiHtml.includes('navigator.onLine === false') && apiHtml.includes('initOfflineMonitor'), 'scripts-api must guard offline state');
  assert.ok(authExtra.includes('isTrustedBridgeOrigin'), 'Biometric postMessage listener must validate event.origin');
  assert.ok(!fs.existsSync(path.join(process.cwd(), 'src/components/comp-slider.html')), 'Orphan comp-slider.html must be removed');
});
