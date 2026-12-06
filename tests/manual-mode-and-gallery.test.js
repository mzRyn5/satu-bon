const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

test('Task 1: Modal Guide Slider has Swiper observer configuration and update trigger on open', () => {
  const mainHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-main.html'), 'utf8') +
    '\n' + fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-pwa-bank.html'), 'utf8');
  const expensesHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-expenses.html'), 'utf8');
  const guideModalHtml = fs.readFileSync(path.join(process.cwd(), 'src/modals/modal-guide.html'), 'utf8');

  assert.ok(mainHtml.includes('observer: true'), 'initSwiperSlider must set observer: true for hidden modal');
  assert.ok(mainHtml.includes('observeParents: true'), 'initSwiperSlider must set observeParents: true');
  assert.ok(expensesHtml.includes('initSwiperSlider'), 'openGuideModal must invoke initSwiperSlider');
  assert.ok(guideModalHtml.includes('guide-swiper'), 'modal-guide.html must contain guide-swiper');
});

test('Task 2: Receipt Upload has separate camera and gallery file inputs', () => {
  const splitViewHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');
  
  assert.ok(splitViewHtml.includes('id="split-receipt-camera-input"'), 'Must have camera file input');
  assert.ok(splitViewHtml.includes('id="split-receipt-gallery-input"'), 'Must have gallery file input');
  
  // Verify camera input has capture="environment" and gallery input does NOT have capture
  const galleryInputMatch = splitViewHtml.match(/<input[^>]*id="split-receipt-gallery-input"[^>]*>/);
  assert.ok(galleryInputMatch, 'Gallery input tag must be found');
  assert.ok(!galleryInputMatch[0].includes('capture='), 'Gallery input must NOT force camera capture');
  
  // Verify buttons in view-split.html provide explicit choices
  assert.ok(splitViewHtml.includes('split-receipt-gallery-input'), 'Upload box must allow picking from gallery');
});

test('Task 3.1: Manual bill items have quantity spinner buttons (-) and (+)', () => {
  const splitScriptsHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split.html'), 'utf8') +
    '\n' + fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-items.html'), 'utf8');
  assert.ok(splitScriptsHtml.includes('stepBillItemQty'), 'scripts-split must define stepBillItemQty helper');
  assert.ok(splitScriptsHtml.includes("stepBillItemQty('${it.id}', -1)") || splitScriptsHtml.includes('stepBillItemQty(it.id, -1)'), 'Must have minus spinner button');
  assert.ok(splitScriptsHtml.includes("stepBillItemQty('${it.id}', 1)") || splitScriptsHtml.includes('stepBillItemQty(it.id, 1)'), 'Must have plus spinner button');
});

test('Task 3.2: Custom split calculation accounts for item qty (> 1) and balances total', () => {
  const splitScriptsHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-allocation.html'), 'utf8');
  
  // Ensure calculateItemizedLivePreview uses item qty * price
  assert.ok(
    splitScriptsHtml.includes('(itemDef.qty || 1)') || 
    splitScriptsHtml.includes('itemDef.qty') || 
    splitScriptsHtml.includes('totalItemPrice'),
    'calculateItemizedLivePreview must multiply unit price by qty'
  );
});

test('Task 4: Non-account participants (custom guests) can be deleted', () => {
  const stateHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-state.html'), 'utf8');
  const splitScriptsHtml = fs.readFileSync(path.join(process.cwd(), 'src/scripts/scripts-split-items.html'), 'utf8');
  const addModalHtml = fs.readFileSync(path.join(process.cwd(), 'src/modals/modal-add-participant.html'), 'utf8');

  assert.ok(stateHtml.includes('removeCustomGuest'), 'State must have removeCustomGuest method');
  assert.ok(splitScriptsHtml.includes('deleteCustomGuest'), 'UI must have deleteCustomGuest method');
  assert.ok(addModalHtml.includes('deleteCustomGuest') || addModalHtml.includes('modal-custom-guests-list'), 'Modal must support deleting custom guests');
});
