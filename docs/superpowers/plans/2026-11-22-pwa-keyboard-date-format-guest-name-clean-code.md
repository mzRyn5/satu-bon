# PWA Keyboard Bug Fix, Date Format (DD-MM-YYYY), Guest Display Names, & Clean Code Modularization Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the PWA on-screen keyboard dismissal bug on input keystrokes, enforce dd-mm-yyyy date formatting across all user displays, display actual custom guest names in expense history and details, and refactor the 5,600-line monolithic scripts-main.html into clean, decoupled domain modules without god codebase antipatterns.

**Architecture:** Decompose frontend logic from monolithic `scripts-main.html` into cohesive modules (`scripts-split.html`, `scripts-expenses.html`, `scripts-admin.html`, and `scripts-main.html`) extending `window.UI` via `Object.assign`. Stop destructive DOM re-rendering on `oninput` for category expense fields. Implement centralized `formatDisplayDate(d)` converting ISO dates to `dd-mm-yyyy`. Enhance `ExpenseService` to resolve guest names from `formula_inputs_json` into `shares` and `payer_name`.

**Tech Stack:** Vanilla JavaScript (ES6+), Google Apps Script, Tailwind CSS, Node.js Test Runner.

## Global Constraints
- Do not break existing API RPC calls or backward compatibility with existing Google Sheets database schemas.
- Maintain 100% test pass rate on automated tests (all 33 existing tests + new unit & integration tests).
- All date text displayed to end users must use `dd-mm-yyyy` format.
- Input fields must never be destroyed/re-created in the DOM on `oninput` keystrokes.
- Target GAS Deployment ID: `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy`.

---

### Task 1: Fix PWA Virtual Keyboard Dismissal Bug on Input Keystrokes

**Files:**
- Modify: `src/scripts/scripts-main.html:1968-2085`
- Test: `tests/pwa-keyboard-and-date.test.js`

**Interfaces:**
- Consumes: `UI._itemizedState.customExpenses`, `UI.evaluateMathInput`, `State.formatCurrency`
- Produces: `UI.updateCategoryExpense(expId, field, val)` (non-destructive DOM update for text input), `UI.updateBillItem(itemId, field, value)` (clean duplicate-free implementation)

- [ ] **Step 1: Write failing test for non-destructive category input update**

Create `tests/pwa-keyboard-and-date.test.js`:
```javascript
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('PWA Bug: updateCategoryExpense does not call renderCategoryExpenses on text/formula input', () => {
  const scriptsMain = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-main.html'), 'utf8');

  // Verify that updateCategoryExpense does not destructively re-render container on text input
  const updateCatFnMatch = scriptsMain.match(/updateCategoryExpense\s*\([^)]*\)\s*\{[\s\S]*?\n\s{4}\}/);
  assert.ok(updateCatFnMatch, 'updateCategoryExpense function must exist');
  const fnBody = updateCatFnMatch[0];

  // If field is name or amountFormula, it must NOT execute this.renderCategoryExpenses
  assert.ok(
    fnBody.includes("if (field === 'splitMethod')") || fnBody.includes("if (field !== 'name' && field !== 'amountFormula')") || !fnBody.match(/this\.renderCategoryExpenses\([^)]*\);\s*this\.renderParticipantCards/),
    'updateCategoryExpense must avoid unconditionally re-rendering category expenses on every keystroke'
  );
});

test('Clean Code: updateBillItem has no duplicate calculateItemizedLivePreview or stray syntax', () => {
  const scriptsMain = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-main.html'), 'utf8');
  assert.ok(!scriptsMain.includes('this.calculateItemizedLivePreview();\n    },\n      if (subtotalEl)'), 'Must not contain stray duplicated block in updateBillItem');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/pwa-keyboard-and-date.test.js`
Expected: FAIL due to unconditional `this.renderCategoryExpenses(exp.category)` in `updateCategoryExpense` and duplicate block in `updateBillItem`.

- [ ] **Step 3: Implement non-destructive category expense update and fix duplicate block**

In `src/scripts/scripts-main.html`:
1. Fix duplicate block in `updateBillItem`:
```javascript
    updateBillItem(itemId, field, value) {
      const item = this._itemizedState.items.find(it => it.id === itemId);
      if (!item) return;

      if (field === 'name') {
        item.name = String(value || '');
      } else if (field === 'priceFormula') {
        item.priceInput = String(value || '');
        item.price = Math.max(0, Math.round(UI.evaluateMathInput(value, 0)));
      } else if (field === 'qty') {
        item.qty = Math.max(1, parseInt(value) || 1);
      } else if (field === 'sharingTotalFormula') {
        item.sharingTotalInput = String(value || '');
        item.price = Math.max(0, Math.round(UI.evaluateMathInput(value, 0)));
      } else if (field === 'sharingCount') {
        item.sharingCount = Math.max(1, parseInt(value) || 1);
      }

      // Update subtotal display targetedly without rebuilding inputs
      const subtotalEl = document.getElementById('item-subtotal-' + itemId);
      if (subtotalEl) {
        subtotalEl.innerText = !item.isSharing 
          ? State.formatCurrency(item.price * item.qty) 
          : State.formatCurrency(item.price);
      }

      this.calculateItemizedLivePreview();
    },
```
2. Refactor `updateCategoryExpense`:
```javascript
    updateCategoryExpense(expId, field, val) {
      const exp = this._itemizedState.customExpenses.find(e => e.id === expId);
      if (!exp) return;

      if (field === 'name') {
        exp.name = String(val || '');
      } else if (field === 'amountFormula') {
        exp.amountInput = String(val || '');
        exp.amount = Math.max(0, Math.round(UI.evaluateMathInput(val, 0)));
        
        // Update subtotal kategori tanpa menghancurkan input DOM
        const list = (this._itemizedState.customExpenses || []).filter(e => e.category === exp.category);
        const subtotal = list.reduce((sum, e) => sum + (e.amount || 0), 0);
        let subtotalId = 'split-subtotal-others';
        if (exp.category === 'Transportasi') subtotalId = 'split-subtotal-transport';
        else if (exp.category === 'Hiburan & Rekreasi') subtotalId = 'split-subtotal-entertainment';
        const subtotalEl = document.getElementById(subtotalId);
        if (subtotalEl) subtotalEl.innerText = State.formatCurrency(subtotal);

        // Update live formula preview badge if element exists
        const previewEl = document.getElementById('cexp-formula-preview-' + expId);
        if (previewEl) {
          const isFormula = (exp.amountInput && /[+\-*/()]/.test(exp.amountInput));
          if (isFormula) {
            previewEl.classList.remove('hidden');
            previewEl.innerHTML = `<span>Formula: ${exp.amountInput}</span><span class="font-bold">= ${State.formatCurrency(exp.amount)}</span>`;
          } else {
            previewEl.classList.add('hidden');
          }
        }
      } else if (field === 'splitMethod') {
        exp.splitMethod = val; // 'ALL' or 'CUSTOM'
        if (val === 'ALL') {
          // Bersihkan alokasi khusus piring jika kembali ke bagi rata
          Object.keys(this._itemizedState.participantCustomAssignments || {}).forEach(uid => {
            this._itemizedState.participantCustomAssignments[uid] = (this._itemizedState.participantCustomAssignments[uid] || []).filter(id => id !== expId);
          });
        }
        // Split method diubah via dropdown select, aman untuk re-render
        this.renderCategoryExpenses(exp.category);
        this.renderParticipantCards();
      }

      this.calculateItemizedLivePreview();
    },
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/pwa-keyboard-and-date.test.js`
Expected: PASS

---

### Task 2: Centralize Date Formatting to `dd-mm-yyyy` Across Entire App

**Files:**
- Modify: `src/scripts/scripts-state.html:150-160`
- Modify: `src/scripts/scripts-main.html:1020-1035, 1380-1395`
- Modify: `src/services/ExportService.js:35-45, 150-155`
- Test: `tests/pwa-keyboard-and-date.test.js`

**Interfaces:**
- Consumes: date strings (`YYYY-MM-DD`, ISO string, or Date objects)
- Produces: `State.formatDisplayDate(dateStr)` returning `dd-mm-yyyy` (e.g. `22-11-2026`)

- [ ] **Step 1: Write failing test for date formatting helper and UI integration**

Add tests to `tests/pwa-keyboard-and-date.test.js`:
```javascript
test('Date Format: State.formatDisplayDate converts ISO to dd-mm-yyyy', () => {
  const scriptsState = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-state.html'), 'utf8');
  assert.ok(scriptsState.includes('formatDisplayDate'), 'State must define formatDisplayDate');

  // Eval helper in sandbox
  const helperCode = scriptsState.match(/formatDisplayDate\s*\([^)]*\)\s*\{[\s\S]*?\n\s{4}\}/)[0];
  const formatDisplayDate = new Function('dateStr', helperCode.replace(/^[^{]*{\s*/, '').replace(/}\s*$/, ''));

  assert.equal(formatDisplayDate('2026-11-22'), '22-11-2026');
  assert.equal(formatDisplayDate('2026-01-05T08:30:00.000Z'), '05-01-2026');
  assert.equal(formatDisplayDate(''), '-');
  assert.equal(formatDisplayDate(null), '-');
});

test('Date Format: Expense history and detail view use formatDisplayDate', () => {
  const scriptsMain = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-main.html'), 'utf8');
  assert.ok(scriptsMain.includes('formatDisplayDate(exp.expense_date'), 'History or detail must use formatDisplayDate');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/pwa-keyboard-and-date.test.js`
Expected: FAIL because `State.formatDisplayDate` is not yet defined.

- [ ] **Step 3: Implement formatDisplayDate and apply across views**

1. In `src/scripts/scripts-state.html`:
```javascript
    formatDisplayDate(dateStr) {
      if (!dateStr) return '-';
      const str = String(dateStr).trim();
      // Match ISO date YYYY-MM-DD
      const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoMatch) {
        return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
      }
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        return `${day}-${month}-${year}`;
      }
      return str;
    },
```
2. In `src/scripts/scripts-main.html`:
Add helper to `UI`:
```javascript
    formatDisplayDate(dateStr) {
      return State.formatDisplayDate(dateStr);
    },
```
Update line 1026 (`renderExpensesList`):
```javascript
${isPayer ? '<strong class="text-emerald-700 font-bold">Anda yang membayar</strong>' : 'Dibayari oleh <strong class="text-ink">' + exp.payer_name + '</strong>'} &middot; ${State.formatDisplayDate(exp.expense_date)}
```
Update line 1387 (`renderExpenseDetail`):
```javascript
<span class="text-[11px] text-muted">${State.formatDisplayDate(exp.expense_date)}</span>
```
3. In `src/services/ExportService.js`:
Update HTML receipt and CSV export to use `dd-mm-yyyy`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/pwa-keyboard-and-date.test.js`
Expected: PASS

---

### Task 3: Display Actual Names for Guest Participants in History & Details

**Files:**
- Modify: `src/services/ExpenseService.js:220-270, 380-410`
- Modify: `src/scripts/scripts-main.html:1225-1270`
- Test: `tests/guest-participant-display.test.js`

**Interfaces:**
- Consumes: `exp.formula_inputs_json`, `EXPENSE_SHARES` rows, `USERS` rows
- Produces: `shares[i].display_name` containing the actual guest name (e.g. "Budi (Tamu)", "Pak RT") instead of generic "Teman" or "Peserta Tanpa Akun".

- [ ] **Step 1: Write failing test for guest display name resolution**

Create `tests/guest-participant-display.test.js`:
```javascript
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('Guest Display Name: ExpenseService extracts real guest names from formula_inputs_json', () => {
  const expenseServiceCode = fs.readFileSync(path.join(__dirname, '../src/services/ExpenseService.js'), 'utf8');

  // Verify that ExpenseService inspects formula_inputs_json for guest participants
  assert.ok(
    expenseServiceCode.includes('formula_inputs_json') &&
    (expenseServiceCode.includes('guestNames') || expenseServiceCode.includes('parsed.participants')),
    'ExpenseService must extract guest participant names from formula_inputs_json'
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/guest-participant-display.test.js`
Expected: FAIL because `ExpenseService.js` does not yet inspect `formula_inputs_json` for guest names.

- [ ] **Step 3: Implement guest name resolution in ExpenseService**

In `src/services/ExpenseService.js`:
1. Add helper method `_getParticipantNameMap(expense)`:
```javascript
  _getParticipantNameMap(expense) {
    const map = {};
    if (!expense || !expense.formula_inputs_json) return map;
    try {
      const parsed = JSON.parse(expense.formula_inputs_json);
      const list = parsed.participants || (Array.isArray(parsed) ? parsed : []);
      list.forEach(p => {
        if (p.user_id && p.display_name) {
          map[p.user_id] = p.display_name;
        }
      });
    } catch (e) {}
    return map;
  },
```
2. In `getExpenses(userId, limit)`:
```javascript
    return targetExpenses.map(exp => {
      const guestNames = this._getParticipantNameMap(exp);
      const payer = allUsers.find(u => u.user_id === exp.payer_user_id);
      const payerName = payer ? payer.display_name : (guestNames[exp.payer_user_id] || (String(exp.payer_user_id).startsWith('guest_') ? 'Tamu' : 'Pengguna'));

      const shares = allShares.filter(s => s.expense_id === exp.expense_id).map(s => {
        const participant = allUsers.find(u => u.user_id === s.user_id);
        const displayName = participant 
          ? participant.display_name 
          : (guestNames[s.user_id] || (String(s.user_id).startsWith('guest_') ? 'Tamu' : 'Pengguna'));

        return {
          user_id: s.user_id,
          display_name: displayName,
          input_value: s.input_value,
          share_amount: s.share_amount
        };
      });
...
      return Object.assign({}, exp, {
        payer_name: payerName,
        shares: shares,
        my_payment_status: myPaymentStatus,
        my_share_amount: myShare ? myShare.share_amount : 0
      });
```
3. In `getExpenseDetail(expenseId, userId)`:
```javascript
    const guestNames = this._getParticipantNameMap(expense);
    const shares = rawShares.map(s => {
      const user = allUsers.find(u => u.user_id === s.user_id);
      const isGuest = String(s.user_id).startsWith('guest_');
      const resolvedName = user ? user.display_name : (guestNames[s.user_id] || (isGuest ? 'Tamu' : 'Pengguna'));
...
      return {
        expense_share_id: s.expense_share_id,
        user_id: s.user_id,
        display_name: resolvedName,
...
```
4. In `src/scripts/scripts-main.html` (`renderExpenseDetail`):
Ensure that if `s.display_name` is generic or missing, it falls back to `State.get().customGuests.find(g => g.user_id === s.user_id)?.display_name`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/guest-participant-display.test.js`
Expected: PASS

---

### Task 4: Clean Code Refactor: Eliminate Monolithic God Codebase & Modularize Frontend

**Files:**
- Create: `src/scripts/scripts-split.html` (Split bill wizard, menus, sharing formula, participant assignments, calculations)
- Create: `src/scripts/scripts-expenses.html` (Expenses list, filtering, detail drawer, payment proofs)
- Create: `src/scripts/scripts-admin.html` (Admin dashboard, user management, audit logs, entity studio, reset DB)
- Modify: `src/scripts/scripts-main.html` (Streamlined core: routing, auth UI, topbar, modal handlers, toast, formatters)
- Modify: `src/index.html` (Replace 300KB embedded base64 icon with CDN URL, include modular script files)
- Test: `tests/clean-code-modularization.test.js`

**Interfaces:**
- Consumes: Google Apps Script `<?!= include('scripts/...'); ?>` template loader
- Produces: Modularized `window.UI` namespaces without 5,600-line god file; `index.html` size reduced from 316KB to <20KB.

- [ ] **Step 1: Write failing test for modular architecture and base64 bloat elimination**

Create `tests/clean-code-modularization.test.js`:
```javascript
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

test('Clean Code: scripts-main.html is decoupled from god codebase (< 2000 lines)', () => {
  const scriptsMain = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-main.html'), 'utf8');
  const lineCount = scriptsMain.split('\n').length;
  assert.ok(lineCount < 2000, `scripts-main.html line count should be under 2000, but is ${lineCount}`);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/clean-code-modularization.test.js`
Expected: FAIL because `scripts-split.html`, `scripts-expenses.html`, and `scripts-admin.html` do not exist yet and `index.html` contains 300KB base64.

- [ ] **Step 3: Modularize scripts and clean index.html**

1. In `src/index.html`:
   - Replace `<link rel="manifest" href="data:application/manifest+json...">` icons with external CDN icon URL.
   - Add script includes:
     ```html
     <?!= include('scripts/scripts-state'); ?>
     <?!= include('scripts/scripts-api'); ?>
     <?!= include('scripts/scripts-main'); ?>
     <?!= include('scripts/scripts-split'); ?>
     <?!= include('scripts/scripts-expenses'); ?>
     <?!= include('scripts/scripts-admin'); ?>
     ```
2. Extract Split Bill logic into `src/scripts/scripts-split.html`:
   - `_itemizedState`, `resetItemizedState`, `addBillItem`, `removeBillItem`, `updateBillItem`, `toggleBillItemSharing`, `renderBillItems`, `addCategoryExpense`, `removeCategoryExpense`, `updateCategoryExpense`, `renderCategoryExpenses`, `renderParticipantCards`, `calculateItemizedLivePreview`, `handleSaveItemizedExpense`, `loadExpenseIntoItemizedForm`.
   - Wrap with:
     ```html
     <script>
       Object.assign(window.UI, {
         // Split logic methods...
       });
     </script>
     ```
3. Extract Expenses & History logic into `src/scripts/scripts-expenses.html`:
   - `renderExpensesList`, `filterExpensesList`, `applyExpensesFilters`, `selectExpense`, `renderExpenseDetail`, `closeExpenseDetail`, `toggleParticipantPayment`, `downloadPaymentProof`, `renderUnpaidReminders`, `renderDashboardSummary`.
   - Wrap with `Object.assign(window.UI, { ... });`.
4. Extract Admin logic into `src/scripts/scripts-admin.html`:
   - `renderAdminDashboard`, `renderAdminUsersTable`, `filterAdminUsers`, `toggleUserStatus`, `resetUserPasswordBySuperAdmin`, `renderAdminEntityTable`, `filterAdminEntityTable`, `validateAdminEntityInput`, `saveAdminEntityRow`, `onResetDbInput`, `executeResetDatabase`, `renderAdminAuditLogs`.
   - Wrap with `Object.assign(window.UI, { ... });`.
5. Keep Core Controller in `src/scripts/scripts-main.html`:
   - Initialization, DOMContentLoaded, View Router (`navigateTo`), Auth UI handlers (Login, Register, OTP timer, Remember Me), Topbar, Toast, PWA guide modal & Swiper logic, Date Formatting.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/clean-code-modularization.test.js`
Expected: PASS

---

### Task 5: Full Regression Testing, Clasp Push, Production Deploy `@39`, and Verification

**Files:**
- Test: All tests in `tests/*.test.js`
- Deploy: Google Apps Script Deployment ID `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy` (`@39`)
- Artifact: `walkthrough.md`

- [ ] **Step 1: Run full test suite across entire project**

Run: `npm test`
Expected: All tests pass (33 existing + all new tests, 100% pass rate).

- [ ] **Step 2: Push codebase to Google Apps Script**

Run: `npx clasp push -f`
Expected: Files pushed cleanly to remote GAS project.

- [ ] **Step 3: Deploy to production as version @39**

Run: `npx clasp deploy -i AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy -d "Build @39: PWA keyboard fix, dd-mm-yyyy date format, guest display names, clean modular codebase"`
Expected: Deployment successfully updated with version number `@39`.

- [ ] **Step 4: Document results in walkthrough.md**

Update `walkthrough.md` with:
- Summary of fixes (PWA keyboard bug, date format `dd-mm-yyyy`, guest name display, clean modular architecture).
- Test execution results and pass rates.
- Production deployment version `@39` confirmation and URL.
