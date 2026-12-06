const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Solar Ember on Carbon: styles.html uses orange gradient tokens, Light/Dark modes, and removes legacy Coffee/Papaya hexes', () => {
  const styles = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf8');

  assert.ok(styles.includes('#FF7A18') && styles.includes('#F24E1E'), 'Must define Solar Ember orange gradient tokens');
  assert.ok(styles.includes('#F7F8FA') && styles.includes('#0B0D11'), 'Must define Cool Carbon light and dark canvases');
  assert.ok(styles.includes('html[data-theme="dark"]'), 'Must define dark theme token block');
  assert.ok(!styles.includes('#563A30'), 'Must not retain legacy Coffee hex #563A30');
  assert.ok(!styles.includes('#FF986A'), 'Must not retain legacy Papaya hex #FF986A');
  assert.ok(!styles.includes('border-left: 4px solid'), 'Must not use 4px side-stripe anti-pattern on selected rows');
  assert.ok(styles.includes('Plus Jakarta Sans') && styles.includes('JetBrains Mono'), 'Must define fintech typography');
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'), 'Must respect prefers-reduced-motion');
  assert.ok(styles.includes('ocr-scan-line') && styles.includes('sb-skeleton'), 'Must include OCR scan line and skeleton utilities');
});

test('Zero-Flash Theme Engine: index.html boots theme before paint and UI exposes setTheme/toggleTheme', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  assert.ok(indexHtml.includes("localStorage.getItem('sb_theme')"), 'index.html must boot theme preference before paint');
  assert.ok(indexHtml.includes('Plus Jakarta Sans') && indexHtml.includes('JetBrains Mono'), 'index.html must load Plus Jakarta Sans and JetBrains Mono');

  const settingsHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-settings.html'), 'utf8');
  assert.ok(settingsHtml.includes("UI.setTheme('system')"), 'Settings must include System theme option');
  assert.ok(settingsHtml.includes("UI.setTheme('light')"), 'Settings must include Light theme option');
  assert.ok(settingsHtml.includes("UI.setTheme('dark')"), 'Settings must include Dark theme option');

  const topbarHtml = fs.readFileSync(path.join(process.cwd(), 'src/components/comp-topbar.html'), 'utf8');
  assert.ok(topbarHtml.includes('UI.toggleTheme()'), 'Topbar must expose quick Light/Dark toggle');

  const store = {};
  const context = {
    window: {},
    document: {
      documentElement: {
        dataset: {},
        classList: { add: () => {}, remove: () => {} }
      },
      addEventListener: () => {},
      querySelectorAll: () => [],
      getElementById: () => null,
      body: {}
    },
    console,
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout: (id) => clearTimeout(id),
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    }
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

  assert.strictEqual(typeof context.window.UI.setTheme, 'function');
  assert.strictEqual(typeof context.window.UI.toggleTheme, 'function');
  assert.strictEqual(typeof context.window.UI.togglePasswordVisibility, 'function');

  context.window.UI.setTheme('dark');
  assert.strictEqual(store.sb_theme, 'dark');
  assert.strictEqual(context.document.documentElement.dataset.theme, 'dark');

  context.window.UI.toggleTheme();
  assert.strictEqual(store.sb_theme, 'light');
  assert.strictEqual(context.document.documentElement.dataset.theme, 'light');
});

test('Signature Fintech Surfaces: Auth 6-Box OTP, Home SVG Chart & Hero Card, Split OCR Scan & Allocation Meter', () => {
  const authHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-auth.html'), 'utf8');
  assert.ok(authHtml.includes('reg-otp-boxes') && authHtml.includes('reset-otp-boxes'), 'Auth view must include 6-box OTP containers');
  assert.ok(authHtml.includes('togglePasswordVisibility'), 'Auth view must include password visibility toggles');

  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');
  assert.ok(homeHtml.includes('sb-hero-card') && homeHtml.includes('home-stat-net-balance'), 'Home must include Carbon Hero Cashflow card');
  assert.ok(homeHtml.includes('unpaid-floating-pill'), 'Home must include unpaid floating pill');
  assert.ok(homeHtml.includes('receipt-edge-top'), 'Home detail panel must include tactile receipt edge');

  const expensesJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  assert.ok(expensesJs.includes('<svg viewBox='), 'Monthly chart must render as interactive SVG');
  assert.ok(expensesJs.includes('toggleChartMonthFilter'), 'Monthly chart must support click-to-filter month');

  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  assert.ok(splitHtml.includes('ocr-preview-wrapper') && splitHtml.includes('ocr-scan-laser'), 'Split view must include OCR preview & laser scan');
  assert.ok(splitHtml.includes('sticky-allocation-bar'), 'Split view must include live gradient allocation meter');

  const pwaHtml = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf8');
  assert.ok(pwaHtml.includes('SATUBON_THEME'), 'PWA wrapper must synchronize theme via postMessage');
});


test('Footer v1.0, Mobile/PWA Login-Only Visibility, and OS Dark Mode Isolation', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'src/index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8');
  const pwaHtml = fs.readFileSync(path.join(process.cwd(), 'pwa-wrapper/index.html'), 'utf8');

  // 1. Footer content
  assert.ok(indexHtml.includes('id="app-footer"'), 'index.html must include #app-footer');
  assert.ok(indexHtml.includes('v1.0'), 'Footer must show v1.0 badge');
  assert.ok(indexHtml.includes('Created by') && indexHtml.includes('mzyan'), 'Footer must credit Created by mzyan');
  assert.ok(!indexHtml.includes('Privasi &amp; Keamanan Terjaga'), 'Footer must not include Privasi & Keamanan label');
  assert.ok(!indexHtml.includes('Semua bon, beres bareng.'), 'Footer must not include old tagline');

  // 2. Mobile/PWA footer hiding outside auth view
  assert.ok(mainJs.includes("document.getElementById('app-footer')") && mainJs.includes("state.currentView === 'auth'"), 'onStateChange must toggle #app-footer visibility based on auth view');

  // 3. Default Light theme (OS Dark Mode must not auto-override app)
  assert.ok(indexHtml.includes("localStorage.getItem('sb_theme') || 'light'"), 'index.html must default theme to light');
  assert.ok(indexHtml.includes('name="color-scheme" content="light"'), 'index.html must declare color-scheme light');
  assert.ok(pwaHtml.includes("saved : 'light'"), 'pwa-wrapper must default theme to light');
  assert.ok(pwaHtml.includes('name="color-scheme" content="light"'), 'pwa-wrapper must declare color-scheme light');
});
