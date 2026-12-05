const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

test('Client Script Lifecycle: scripts load in order without TypeError and attach all interactive UI methods', () => {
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

  const scriptFiles = [
    'src/scripts/scripts-state.html',
    'src/scripts/scripts-api.html',
    'src/scripts/scripts-main.html',
    'src/scripts/scripts-split.html',
    'src/scripts/scripts-expenses.html',
    'src/scripts/scripts-admin.html'
  ];

  for (const file of scriptFiles) {
    const raw = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    const code = raw.replace(/<\/?script>/g, '');
    assert.doesNotThrow(() => {
      vm.runInNewContext(code, context);
    }, `Evaluating ${file} should not throw any error`);
  }

  // Verifikasi objek window terpasang dengan benar
  assert.ok(context.window.State, 'window.State must be defined');
  assert.ok(context.window.API, 'window.API must be defined');
  assert.ok(context.window.UI, 'window.UI must be defined');

  // Verifikasi method interaktif yang sebelumnya tidak bisa diklik
  assert.strictEqual(typeof context.window.UI.toggleGuideSlider, 'function', 'UI.toggleGuideSlider must be a function');
  assert.strictEqual(typeof context.window.UI.chooseWizardMethod, 'function', 'UI.chooseWizardMethod must be a function');
  assert.strictEqual(typeof context.window.UI.goToWizardStep, 'function', 'UI.goToWizardStep must be a function');
  assert.strictEqual(typeof context.window.UI.navigate, 'function', 'UI.navigate must be a function');
});
