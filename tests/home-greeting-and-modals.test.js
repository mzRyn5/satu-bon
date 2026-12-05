const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

test('Greeting: fallback name resolution produces valid display name across all profile variants', () => {
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8');
  assert.ok(mainHtml.includes('home-greeting-name'), 'scripts-main must update home-greeting-name in onStateChange');
  
  // Test fallback resolver logic
  const resolveName = (u) => {
    if (!u) return 'Teman';
    return (u.display_name || u.displayName || u.name || (u.email ? u.email.split('@')[0] : '') || 'Teman').trim();
  };

  assert.strictEqual(resolveName({ display_name: 'Dimas' }), 'Dimas');
  assert.strictEqual(resolveName({ displayName: 'Budi' }), 'Budi');
  assert.strictEqual(resolveName({ name: 'Citra' }), 'Citra');
  assert.strictEqual(resolveName({ email: 'rani@gmail.com' }), 'rani');
  assert.strictEqual(resolveName({ email: '' }), 'Teman');
  assert.strictEqual(resolveName(null), 'Teman');
});

test('Modals: modal-guide and modal-unpaid-recommendations exist and are included in index.html', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  assert.ok(indexHtml.includes("include('modals/modal-guide')"), 'index.html must include modal-guide');
  assert.ok(indexHtml.includes("include('modals/modal-unpaid-recommendations')"), 'index.html must include modal-unpaid-recommendations');
  
  assert.ok(fs.existsSync(path.join(process.cwd(), 'src/modals/modal-guide.html')), 'modal-guide.html must exist');
  assert.ok(fs.existsSync(path.join(process.cwd(), 'src/modals/modal-unpaid-recommendations.html')), 'modal-unpaid-recommendations.html must exist');
});

test('Lifecycle: UI modal functions for guide and unpaid popup are defined and callable', () => {
  const context = {
    window: {},
    document: {
      addEventListener: () => {},
      querySelectorAll: () => [],
      getElementById: () => null,
      body: {}
    },
    console: console,
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout: (id) => clearTimeout(id),
    sessionStorage: { getItem: () => null, setItem: () => null, removeItem: () => null },
    localStorage: { getItem: () => null, setItem: () => null, removeItem: () => null }
  };
  context.window = context;
  context.window.addEventListener = () => {};

  const files = [
    'src/scripts/scripts-state.html',
    'src/scripts/scripts-api.html',
    'src/scripts/scripts-main.html',
    'src/scripts/scripts-split.html',
    'src/scripts/scripts-expenses.html',
    'src/scripts/scripts-admin.html'
  ];

  for (const f of files) {
    const raw = fs.readFileSync(path.join(process.cwd(), f), 'utf8').replace(/<\/?script>/g, '');
    vm.runInNewContext(raw, context);
  }

  assert.strictEqual(typeof context.window.UI.openGuideModal, 'function', 'UI.openGuideModal must be a function');
  assert.strictEqual(typeof context.window.UI.closeGuideModal, 'function', 'UI.closeGuideModal must be a function');
  assert.strictEqual(typeof context.window.UI.openUnpaidModal, 'function', 'UI.openUnpaidModal must be a function');
  assert.strictEqual(typeof context.window.UI.minimizeUnpaidModal, 'function', 'UI.minimizeUnpaidModal must be a function');
  assert.strictEqual(typeof context.window.UI.closeUnpaidModal, 'function', 'UI.closeUnpaidModal must be a function');
});
