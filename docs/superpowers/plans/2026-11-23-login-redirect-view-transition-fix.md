# Login Redirect & View Transition Fix Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Memastikan bahwa setelah pengguna login berhasil dan toast "Selamat datang!" muncul, aplikasi segera dan dengan andal mengalihkan tampilan ke dashboard Home (`view-home`), tanpa tertahan di form login (`view-auth`).

**Architecture:**
1. **Enforce `.hidden { display: none !important; }` & Explicit Flex Removal:** 
   Elemen `#view-auth` memiliki kelas `flex items-center justify-center` pada tag `<section>`-nya. Di Tailwind CSS CDN, utilitas `.flex` (`display: flex;`) meng-override `.hidden` (`display: none;`) karena urutan deklarasi Flexbox yang berada setelah Display. Akibatnya, saat `classList.add('hidden')` dijalankan, `#view-auth` tetap berstatus `display: flex; min-h-[85vh]` dan menutupi `#view-home`. Solusinya adalah menegakkan `.hidden { display: none !important; }` di `src/styles/styles.html` dan menghapus/menambah kelas `flex` secara eksplisit pada `onStateChange`.
2. **Isolasi `this.navigate('home')` dari Blok `try...catch` API:**
   Di `handleLogin`, `this.navigate('home')` berada di dalam blok `try`. Jika terjadi pengecualian non-fatal saat proses transisi view, blok `catch (err)` akan memanggil `State.clearSession()` secara diam-diam dan mereset view kembali ke `auth`. Solusinya adalah memisahkan eksekusi `this.navigate('home')` setelah API login sukses tervalidasi.
3. **Pencegahan Zoom In/Out di PWA Mobile:**
   Ganti `touch-action: manipulation` dengan `touch-action: pan-x pan-y` agar peramban mobile tidak mengaktifkan pinch-zoom yang membuat rasio layar berubah.

**Tech Stack:** HTML5, CSS3, Vanilla JavaScript ES6+, Google Apps Script, Node.js Test Runner.

## Global Constraints

- Semua 53 unit test eksisting di `tests/*.test.js` harus tetap PASS 100%.
- Tidak boleh mengubah format payload atau protokol autentikasi server.
- Selalu deploy dan sinkronkan kode ke Google Apps Script production via clasp.

---

### Task 1: Enforce `.hidden` & Toggling `flex` pada View Auth

**Files:**
- Modify: `src/styles/styles.html:23-45`
- Modify: `src/scripts/scripts-main.html:240-250`
- Test: `tests/auth-view-transition.test.js`

**Interfaces:**
- Consumes: `State.subscribe(state => this.onStateChange(state))`
- Produces: Transisi bersih DOM di mana `#view-auth` tersembunyi sempurna (`display: none !important`, kelas `flex` dicabut) saat `state.currentView !== 'auth'`.

- [ ] **Step 1: Write failing test for view-auth hiding and .hidden !important rule**

Create `tests/auth-view-transition.test.js`:
```javascript
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Task 1.1: src/styles/styles.html menetapkan .hidden dengan display: none !important', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');
  assert.ok(stylesHtml.includes('.hidden') && stylesHtml.includes('display: none !important'), 'Styles harus memiliki .hidden { display: none !important; }');
});

test('Task 1.2: scripts-main.html onStateChange mencabut kelas flex pada view-auth saat berpindah ke view lain', () => {
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf-8');
  assert.ok(mainHtml.includes("el.classList.remove('flex')") || mainHtml.includes("classList.remove('flex')"), 'onStateChange harus mencabut kelas flex saat view disembunyikan');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/auth-view-transition.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `.hidden !important` & `flex` toggling**

In `src/styles/styles.html`:
Tambahkan:
```css
  /* Enforce hidden utility with !important against flex / grid class overrides */
  .hidden {
    display: none !important;
  }
```

In `src/scripts/scripts-main.html` (`onStateChange`):
```javascript
      // View switching
      ['auth', 'home', 'split', 'settings', 'admin'].forEach(v => {
        const el = document.getElementById(`view-${v}`);
        if (el) {
          if (state.currentView === v) {
            el.classList.remove('hidden');
            if (v === 'auth') el.classList.add('flex');
          } else {
            el.classList.add('hidden');
            if (v === 'auth') el.classList.remove('flex');
          }
        }
      });
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/auth-view-transition.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/styles/styles.html src/scripts/scripts-main.html tests/auth-view-transition.test.js
git commit -m "fix(auth): enforce .hidden !important and remove flex on view-auth when switching views"
```

---

### Task 2: Isolasi `navigate('home')` pada Alur Login & Pencegahan Zoom

**Files:**
- Modify: `src/scripts/scripts-main.html:930-985, 358-397`
- Modify: `src/styles/styles.html:68-80`
- Test: `tests/auth-view-transition.test.js`

**Interfaces:**
- Consumes: `API.call('login', ...)`
- Produces: Pemisahan alur login sukses dari blok `try...catch` sehingga rendering UI home tidak memicu `State.clearSession()`.

- [ ] **Step 1: Write failing test for login navigation isolation & touch-action**

Append to `tests/auth-view-transition.test.js`:
```javascript
test('Task 2.1: handleLogin memisahkan this.navigate("home") dari try-catch clearSession', () => {
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf-8');
  const loginFnMatch = mainHtml.match(/async handleLogin\s*\([^)]*\)\s*\{([\s\S]*?)\n\s{4}\},/);
  assert.ok(loginFnMatch, 'handleLogin harus ada');
  const body = loginFnMatch[1];

  assert.ok(body.includes('loginSuccess'), 'handleLogin harus menggunakan flag loginSuccess untuk mencegah clearSession');
});

test('Task 2.2: styles.html menggunakan touch-action: pan-x pan-y untuk mencegah pinch-zoom tidak diinginkan', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');
  assert.ok(stylesHtml.includes('touch-action: pan-x pan-y') || stylesHtml.includes('touch-action: pan-y'), 'Styles harus mencegah pinch zoom yang merusak rasio');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/auth-view-transition.test.js`
Expected: FAIL.

- [ ] **Step 3: Update `src/scripts/scripts-main.html` and `src/styles/styles.html`**

In `src/scripts/scripts-main.html`:
Update `handleLogin`:
```javascript
    async handleLogin(e) {
      e.preventDefault();
      const submitBtn = (e.target && e.target.querySelector('button[type="submit"]')) || e.submitter;
      const isRemember = Boolean(document.getElementById('login-remember-me')?.checked);

      // Selalu bersihkan sesi sebelum login baru
      State.clearSession();

      const emailInput = document.getElementById('login-email');
      const passInput = document.getElementById('login-password');
      const formLogin = document.getElementById('form-login');
      const email = emailInput ? emailInput.value.trim() : '';
      const pass = passInput ? passInput.value : '';

      // Bersihkan password dan input sesegera mungkin agar tidak tersimpan di cache DOM
      if (passInput) passInput.value = '';

      if (!email || !pass) {
        API.showToast('Email dan password wajib diisi', 'error');
        return;
      }

      let loginSuccess = false;
      this.setButtonLoading(submitBtn, true, 'Masuk...');
      try {
        const res = await API.call('login', { email, password: pass });
        if (!res || !res.user || !res.sessionToken) {
          throw new Error('Data login tidak valid dari server.');
        }
        State.setSession(res.user, res.sessionToken, isRemember);
        if (isRemember) {
          try { localStorage.setItem('sb_remember_email', email); } catch (e) {}
        } else {
          try { localStorage.removeItem('sb_remember_email'); } catch (e) {}
        }

        API.showToast(`Selamat datang, ${res.user.display_name}!`, 'success');
        
        // Reset form login total agar tidak di-cache oleh browser/autofill
        if (emailInput) emailInput.value = '';
        if (passInput) passInput.value = '';
        if (formLogin) formLogin.reset();
        loginSuccess = true;
      } catch (err) {
        console.warn('handleLogin error:', err);
        State.clearSession();
        if (emailInput) emailInput.value = '';
        if (passInput) passInput.value = '';
        if (formLogin) formLogin.reset();
      } finally {
        this.setButtonLoading(submitBtn, false);
      }

      if (loginSuccess) {
        this.navigate('home');
      }
    },
```

In `src/styles/styles.html`:
Ganti `touch-action: manipulation;` pada `body` menjadi `touch-action: pan-x pan-y;`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/auth-view-transition.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/scripts/scripts-main.html src/styles/styles.html tests/auth-view-transition.test.js
git commit -m "fix(auth): isolate home navigation from login error catching and prevent pinch-zoom"
```

---

### Task 3: Full Regression Verification & Clasp Deploy

**Files:**
- Test: Semua file di `tests/*.test.js`

- [ ] **Step 1: Run full test suite**

Run: `npm test`
Expected: 100% tests PASS (53+ unit tests).

- [ ] **Step 2: Push code to Google Apps Script and deploy**

Run:
```bash
npx clasp push -f
npx clasp deploy -d "Fix login redirect transition and view-auth flex override"
```

- [ ] **Step 3: Update production deployment ID (@43)**

Update deployment `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy` to the new version.
