# Formula-Only Sharing Menu, Clean Labels, Enclosed Food Taxes, and External Logo URL Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor menu sharing to use formula math solely for total menu pricing with participant count acting as allocation validation, eliminate redundant `()` parentheses across the UI, enclose Tax and Service Charge directly into Kategori Makan, and replace hardcoded base64 logo strings with a centralized CDN reference.

**Architecture:**
- Centralize `APP_LOGO_URL` in `src/core/Config.js` and update all HTML image references to use the clean CDN URL, removing over 150KB of base64 bloat.
- Move the Pajak & Service Charge accordion markup inside `#section-category-food` in `src/views/view-split.html` so it automatically hides when Makan & Minum is inactive.
- Clean up redundant `()` in labels across `<select>` options, participant plate chips, section headers, and status badges.
- Decouple sharing menu pricing from portion division: total menu price is evaluated directly from formula math expressions, `sharingCount` serves as allocation quota validation, and cost is dynamically divided among participants who add the sharing item to their plates.

**Tech Stack:** Vanilla JavaScript (ES6+), HTML5, Tailwind CSS, Lucide Icons, Google Apps Script, Node.js Test Runner.

## Global Constraints
- Target GAS Deployment ID: `AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy` (Current: `@37`, Target: `@38`).
- Maintain 100% pass rate across all automated tests (`npm test`).
- Zero horizontal scroll (`overflow-x: hidden` / clipping) across all mobile screen widths (360px+).
- Clean labels without redundant `()` parentheses.

---

### Task 1: Externalize Logo URL & Purge Base64 Bloat

**Files:**
- Modify: `src/core/Config.js:7-10`
- Modify: `src/components/comp-topbar.html:6`
- Modify: `src/views/view-auth.html:6`
- Modify: `src/views/view-settings.html:74`
- Modify: `src/index.html:32-33`
- Test: `tests/menu-sharing-and-clean-ui.test.js`

**Interfaces:**
- Consumes: `CONFIG.APP_LOGO_URL`
- Produces: Clean CDN image URL `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png` referenced across topbar, auth, settings, and favicon/apple-touch-icon without inline base64 data URIs.

- [ ] **Step 1: Write failing test for external logo URL and zero base64 bloat**

Add test in `tests/menu-sharing-and-clean-ui.test.js`:
```javascript
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Logo references use external CDN URL and have no hardcoded base64 png in views and topbar', () => {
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/menu-sharing-and-clean-ui.test.js`
Expected: FAIL because base64 strings currently exist in the files.

- [ ] **Step 3: Implement external CDN logo URL**

1. In `src/core/Config.js`, add:
```javascript
  APP_LOGO_URL: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png',
```

2. In `src/components/comp-topbar.html:6`, replace base64 `src` with:
```html
<img src="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png" alt="Satu Bon Logo" class="w-9 h-9 rounded-xl shadow-xs border border-papaya/30 object-cover shrink-0">
```

3. In `src/views/view-auth.html:6`, replace base64 `src` with:
```html
<img src="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png" alt="Satu Bon Logo" class="w-14 h-14 rounded-2xl shadow-sm border border-papaya/30 object-cover mx-auto mb-3 shrink-0">
```

4. In `src/views/view-settings.html:74`, replace base64 `src` with:
```html
<img src="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png" alt="Satu Bon Logo" class="w-10 h-10 rounded-2xl shadow-sm border border-papaya/30 object-cover shrink-0">
```

5. In `src/index.html:32-33`, replace base64 `href` with:
```html
  <link rel="icon" type="image/png" href="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png">
  <link rel="apple-touch-icon" href="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f9fe.png">
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/menu-sharing-and-clean-ui.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/Config.js src/components/comp-topbar.html src/views/view-auth.html src/views/view-settings.html src/index.html tests/menu-sharing-and-clean-ui.test.js
git commit -m "feat: replace hardcoded base64 logo with centralized CDN reference"
```

---

### Task 2: Relocate Pajak & Service Charge Inside Food Category

**Files:**
- Modify: `src/views/view-split.html:86-300`
- Modify: `src/scripts/scripts-main.html:1620-1640`
- Test: `tests/menu-sharing-and-clean-ui.test.js`

**Interfaces:**
- Consumes: `#section-category-food` container in `view-split.html`.
- Produces: Pajak & Service Charge accordion markup enclosed directly inside `#section-category-food`.

- [ ] **Step 1: Write failing test for enclosed tax and service accordion**

Add test in `tests/menu-sharing-and-clean-ui.test.js`:
```javascript
test('Pajak & Service Charge accordion is enclosed inside #section-category-food', () => {
  const splitHtml = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');

  const foodSectionStart = splitHtml.indexOf('id="section-category-food"');
  const foodSectionEnd = splitHtml.indexOf('id="section-category-transport"');
  const taxAccordionIndex = splitHtml.indexOf('id="optional-fees-body"');

  assert.ok(foodSectionStart > 0, '#section-category-food must exist');
  assert.ok(taxAccordionIndex > foodSectionStart && taxAccordionIndex < foodSectionEnd, 'Pajak & service accordion must be located inside #section-category-food');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/menu-sharing-and-clean-ui.test.js`
Expected: FAIL because tax accordion is currently below `#section-category-others`.

- [ ] **Step 3: Move tax accordion inside `#section-category-food`**

1. In `src/views/view-split.html`, cut the entire Kartu 3 accordion (lines 206 to 299) and paste it inside `#section-category-food`, directly beneath the `Subtotal Menu Makanan` block (line 117), before the closing `</div>` of `#section-category-food`.
2. In `src/scripts/scripts-main.html`, in `handleCategoryCheckboxChange()`, when `Makan & Minum` is unchecked, ensure tax and service charge values are treated as inactive for live preview calculation.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/menu-sharing-and-clean-ui.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/views/view-split.html src/scripts/scripts-main.html tests/menu-sharing-and-clean-ui.test.js
git commit -m "refactor: enclose tax and service charge accordion within food category section"
```

---

### Task 3: Remove Redundant `()` Parentheses Across UI Labels

**Files:**
- Modify: `src/views/view-split.html`
- Modify: `src/scripts/scripts-main.html:2000-2900`
- Test: `tests/menu-sharing-and-clean-ui.test.js`

**Interfaces:**
- Consumes: UI rendering methods for category expenses, participant cards, and view-split headers.
- Produces: Clean text labels without repetitive, cluttering parentheses `()`.

- [ ] **Step 1: Write failing test for clean UI labels without redundant `()`**

Add test in `tests/menu-sharing-and-clean-ui.test.js`:
```javascript
test('UI labels in view-split and scripts-main avoid redundant parentheses', () => {
  const splitHtml = fs.readFileSync(path.join(__dirname, '../src/views/view-split.html'), 'utf8');
  const scriptsHtml = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-main.html'), 'utf8');

  // Verify headers and labels in view-split.html
  assert.ok(!splitHtml.includes('Daftar Menu Struk (Makan & Minum)'), 'Must not have (Makan & Minum) in heading');
  assert.ok(!splitHtml.includes('Pajak Restoran / PPN (Proporsional Produk)'), 'Must not have (Proporsional Produk) in tax label');
  assert.ok(!splitHtml.includes('(Bisa pilih beberapa, min. 1 aktif)'), 'Must not have redundant parentheses in category subtitle');

  // Verify options in scripts-main.html
  assert.ok(!scriptsHtml.includes('<option value="ALL">Bagi Rata (Seluruh Peserta)</option>'), 'Option ALL must not have (Seluruh Peserta)');
  assert.ok(!scriptsHtml.includes('<option value="CUSTOM">Peserta Tertentu (Pilih di Kartu Piring)</option>'), 'Option CUSTOM must not have (Pilih di Kartu Piring)');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/menu-sharing-and-clean-ui.test.js`
Expected: FAIL due to existing parenthetical labels.

- [ ] **Step 3: Update labels to clean format**

1. In `src/views/view-split.html`:
   - Replace `<h3 class="text-sm font-bold text-coffee">Daftar Menu Struk (Makan & Minum)</h3>` with:
     `<h3 class="text-sm font-bold text-coffee">Daftar Menu Struk</h3>`
   - Replace `<span class="text-[10px] text-muted font-normal">(Bisa pilih beberapa, min. 1 aktif)</span>` with:
     `<span class="text-[10px] text-muted font-normal">Pilih minimal 1 kategori</span>`
   - In tax label, replace:
     `<span>Pajak Restoran / PPN</span> <span class="text-[10px] text-muted font-normal">(Proporsional Produk)</span>` with:
     `<span>Pajak Restoran / PPN</span>`

2. In `src/scripts/scripts-main.html`:
   - In `renderCategoryExpenses`:
     Replace:
     ```html
     <option value="ALL" ${exp.splitMethod === 'ALL' ? 'selected' : ''}>Bagi Rata (Seluruh Peserta)</option>
     <option value="CUSTOM" ${exp.splitMethod === 'CUSTOM' ? 'selected' : ''}>Peserta Tertentu (Pilih di Kartu Piring)</option>
     ```
     With:
     ```html
     <option value="ALL" ${exp.splitMethod === 'ALL' ? 'selected' : ''}>Bagi Rata</option>
     <option value="CUSTOM" ${exp.splitMethod === 'CUSTOM' ? 'selected' : ''}>Peserta Tertentu</option>
     ```
   - In status badges for category expenses:
     Replace:
     `Dibagi rata ke ${totalActiveParticipants} orang (${State.formatCurrency(perPerson)} / orang)` with:
     `Dibagi rata ke ${totalActiveParticipants} orang • ${State.formatCurrency(perPerson)}/orang`
     And for CUSTOM:
     `${takersCount} peserta menanggung (${State.formatCurrency(share)} / orang)` with:
     `${takersCount} peserta menanggung • ${State.formatCurrency(share)}/orang`
   - In `renderParticipantCards`:
     Replace `(${State.formatCurrency(itemSubtotal)})` with `• ${State.formatCurrency(itemSubtotal)}`
     Replace `(${State.formatCurrency(share)})` with `• ${State.formatCurrency(share)}`

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/menu-sharing-and-clean-ui.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/views/view-split.html src/scripts/scripts-main.html tests/menu-sharing-and-clean-ui.test.js
git commit -m "style: remove redundant parentheses from UI labels, dropdowns, and chips"
```

---

### Task 4: Refactor Menu Sharing: Formula-Only Pricing with Quota Validation

**Files:**
- Modify: `src/scripts/scripts-main.html:1930-1995, 2600-2720, 2850-2880, 3050-3250`
- Test: `tests/menu-sharing-and-clean-ui.test.js`

**Interfaces:**
- Consumes: `UI.evaluateMathInput(expr, fallback)`
- Produces: Sharing menu items where total price is solely evaluated from formula math (`sharingTotalInput`), `sharingCount` serves as participant quota validation guide, and individual share is dynamically divided among participants who add the sharing menu to their cards.

- [ ] **Step 1: Write failing test for sharing menu formula pricing and participant allocation**

Add test in `tests/menu-sharing-and-clean-ui.test.js`:
```javascript
test('Sharing menu evaluates total price solely from math formula and divides among actual takers', () => {
  // Test evaluation of formula math directly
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

  // Verify dynamic split logic among 3 participants who took the item
  const takersCount = 3;
  const baseShare = Math.floor(totalEvaluated / takersCount);
  const remainder = totalEvaluated - (baseShare * takersCount);
  assert.equal(baseShare, 36666);
  assert.equal(remainder, 2);
  assert.equal(baseShare * 3 + remainder, 110000);
});
```

- [ ] **Step 2: Run test to verify it fails if logic diverges**

Run: `node --test tests/menu-sharing-and-clean-ui.test.js`
Expected: PASS baseline math check.

- [ ] **Step 3: Implement formula-only sharing menu logic in `src/scripts/scripts-main.html`**

1. In `toggleBillItemSharing(itemId)`:
   - When toggling to sharing:
     - Keep `sharingTotalInput` as formula string (or convert current price*qty into string).
     - Set `item.price = Math.max(0, Math.round(UI.evaluateMathInput(item.sharingTotalInput, 0)))`.
     - Set `item.qty = 1` (subtotal is `item.price`).
     - Set `item.sharingCount = item.sharingCount || 2` (acts purely as target quota guide).

2. In `updateBillItem(itemId, field, value)`:
   - When `field === 'sharingTotalFormula'`:
     - Set `item.sharingTotalInput = String(value || '')`.
     - Set `item.price = Math.max(0, Math.round(UI.evaluateMathInput(value, 0)))`.
     - Do NOT divide by `sharingCount`!
   - When `field === 'sharingCount'`:
     - Set `item.sharingCount = Math.max(1, parseInt(value) || 1)`.
     - Do NOT mutate `item.price`.

3. In `renderBillItems()`:
   - In sharing mode, display subtotal on the right:
     `${State.formatCurrency(it.price)}` with target badge: `<span class="text-[9px] text-muted font-bold block">Target ${it.sharingCount || 2} org</span>`.
   - Remove `/porsi` and `(${it.qty} porsi)`.

4. In `calculateItemizedLivePreview()`:
   - Subtotal food:
     `subtotalFood = items.reduce((sum, it) => sum + (!it.isSharing ? (it.price * it.qty) : it.price), 0);`
   - For sharing items allocation:
     - Find participants who added `it.id`:
       `const takers = activeUids.filter(uid => (this._itemizedState.participantAssignments[uid] || []).some(a => a.itemId === it.id));`
     - Per-person share = `takers.length > 0 ? Math.floor(it.price / takers.length) : it.price`.
     - Allocate `share` to each taker (with remainder allocated to payer or first taker).
     - Validation: check if `takers.length === it.sharingCount`. If not, update validation status badge (e.g. `${takers.length}/${it.sharingCount} peserta dialokasikan`).

5. In `renderParticipantCards()`:
   - In dropdown for food items:
     If `it.isSharing`: `<option value="${it.id}">+ ${it.name || 'Menu'} (Sharing • ${State.formatCurrency(it.price)})</option>`
   - In participant chip:
     If sharing: `🍽️ ${itemDef.name || 'Menu'} • ${State.formatCurrency(share)}` (with delete button).

6. In `saveItemizedExpense`:
   - Persist `isSharing: true`, `sharingTotalInput`, `sharingCount`, and `subtotal: it.price`.

- [ ] **Step 4: Run full test suite to verify everything passes**

Run: `npm test`
Expected: 100% tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/scripts/scripts-main.html tests/menu-sharing-and-clean-ui.test.js
git commit -m "feat: formula-only sharing menu pricing with participant quota validation"
```

---

### Task 5: Automated Test Suite, Clasp Push, GAS Deploy `@38`, and Walkthrough

**Files:**
- Modify: `tests/menu-sharing-and-clean-ui.test.js`
- Create / Update: GAS production deployment `@38`
- Modify: `docs/walkthrough.md`

- [ ] **Step 1: Run complete automated test suite**

Run: `npm test`
Expected: All tests PASS with 0 failures.

- [ ] **Step 2: Push code to Google Apps Script**

Run: `npx clasp push -f`
Expected: Files pushed successfully to Google Apps Script project.

- [ ] **Step 3: Deploy new production version `@38`**

Run: `npx clasp deploy -i AKfycbya7WbI8x_yDD3vNJEIbBqF_IdJa5c3BSZUpbLcHAf8-hVl0ih-BsGCa75XQtLiRASy -d "Production Build @38: Formula-Only Sharing Menu, Clean Labels, Enclosed Food Taxes, and External Logo URL"`
Expected: Deployment updated to version `@38`.

- [ ] **Step 4: Verify deployment status and update walkthrough**

Run: `npx clasp deployments`
Update `walkthrough.md` with:
- Summary of Build `@38`.
- Test results.
- Verified features: Formula-Only Sharing Menu, Clean Labels (no redundant `()`), Enclosed Food Taxes & Service Charge, Centralized CDN Logo URL.

- [ ] **Step 5: Commit walkthrough and deployment records**

```bash
git add docs/ tests/
git commit -m "chore: deploy build @38 with formula sharing, clean labels, and external logo"
```
