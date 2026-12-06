const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Global styles enforce overflow-x clipping and responsive viewport boundaries', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf-8');
  assert.ok(stylesHtml.includes('overflow-x: hidden') || stylesHtml.includes('overflow-x: clip'), 'Must contain global overflow-x restraint');
  assert.ok(stylesHtml.includes('max-width: 100%') || stylesHtml.includes('max-width: 100vw'), 'Must contain max-width boundary for viewport');
});

test('renderBillItems avoids rigid widths that overflow 360px screens in sharing mode', () => {
  const scriptsHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-items.html'), 'utf-8');
  assert.ok(!scriptsHtml.includes('relative flex-1 sm:w-44 shrink-0'), 'Should remove conflicting flex-1 sm:w-44 shrink-0');
  assert.ok(scriptsHtml.includes('item-subtotal-'), 'Subtotal element exists');
});

test('renderParticipantCards has ellipsis constraint on menu dropdown and headers', () => {
  const scriptsHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-allocation.html'), 'utf-8');
  assert.ok(scriptsHtml.includes('select-item-for-'), 'Dropdown exists');
  assert.ok(scriptsHtml.includes('min-w-0'), 'Must contain min-w-0 for flex children');
});

test('view-admin avoids unconstrained min-w classes on mobile filter controls', () => {
  const adminHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-admin.html'), 'utf-8');
  assert.ok(!adminHtml.includes(' min-w-[180px]'), 'Search user should not have un-prefixed min-w-[180px]');
  assert.ok(!adminHtml.includes(' min-w-[160px]'), 'Search rows should not have un-prefixed min-w-[160px]');
  assert.ok(!adminHtml.includes(' min-w-[220px]'), 'Table select should not have un-prefixed min-w-[220px]');
});
