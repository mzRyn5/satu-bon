const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('PWA Bug: updateCategoryExpense does not call renderCategoryExpenses on text/formula input', () => {
  const scriptsSplit = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-split-items.html'), 'utf8');

  // Verify that updateCategoryExpense does not destructively re-render container on text input
  const updateCatFnMatch = scriptsSplit.match(/updateCategoryExpense\s*\([^)]*\)\s*\{([\s\S]*?)\n\s{4}\}/);
  assert.ok(updateCatFnMatch, 'updateCategoryExpense function must exist');
  const fnBody = updateCatFnMatch[1];

  // It must only call renderCategoryExpenses when field === 'splitMethod'
  assert.ok(!fnBody.includes('this.renderCategoryExpenses(exp.category);') || fnBody.includes("if (field === 'splitMethod')"), 'Must guard renderCategoryExpenses inside splitMethod check');
  assert.ok(!fnBody.includes('this.renderParticipantCards();\n      this.calculateItemizedLivePreview();'), 'Must not call renderParticipantCards unconditionally on every keystroke');
});

test('Clean Code: updateBillItem has no duplicate calculateItemizedLivePreview or stray syntax', () => {
  const scriptsSplit = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-split.html'), 'utf8');
  assert.ok(!scriptsSplit.includes('this.calculateItemizedLivePreview();\n    },\n      if (subtotalEl)'), 'Must not contain stray duplicated block in updateBillItem');
});

test('Date Format: State.formatDisplayDate converts ISO to dd-mm-yyyy', () => {
  const scriptsState = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-state.html'), 'utf8');
  assert.ok(scriptsState.includes('formatDisplayDate'), 'State must define formatDisplayDate');

  // Eval helper in sandbox
  const helperCode = scriptsState.match(/formatDisplayDate\s*\([^)]*\)\s*\{([\s\S]*?)\n\s{4}\}/)[1];
  const formatDisplayDate = new Function('dateStr', helperCode);

  assert.equal(formatDisplayDate('2026-11-22'), '22-11-2026');
  assert.equal(formatDisplayDate('2026-01-05T08:30:00.000Z'), '05-01-2026');
  assert.equal(formatDisplayDate(''), '-');
  assert.equal(formatDisplayDate(null), '-');
});

test('Date Format: Expense history and detail view use formatDisplayDate', () => {
  const scriptsExpenses = fs.readFileSync(path.join(__dirname, '../src/scripts/scripts-expenses.html'), 'utf8');
  assert.ok(scriptsExpenses.includes('formatDisplayDate(exp.expense_date'), 'History or detail must use formatDisplayDate');
});
