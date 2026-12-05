const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('Clickable Elements: CSS contains touch-action manipulation for interactive elements', () => {
  const stylesHtml = fs.readFileSync(path.join(process.cwd(), 'src/styles/styles.html'), 'utf8');
  assert.ok(stylesHtml.includes('touch-action: manipulation !important'), 'styles.html must have touch-action manipulation rule');
  assert.ok(stylesHtml.includes('[onclick]'), 'styles.html must target [onclick]');
  assert.ok(stylesHtml.includes('[role="button"]'), 'styles.html must target [role="button"]');
});

test('Clickable Elements: view-split.html includes accessible button roles on 3-step stepper and method controls', () => {
  const splitHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-split.html'), 'utf8');

  // 3-step indicators have role="button" and touch-target
  for (let i = 1; i <= 3; i++) {
    const stepMatch = new RegExp(`id="step-indicator-${i}"[\\s\\S]{0,120}role="button"`);
    assert.ok(stepMatch.test(splitHtml), `Step indicator ${i} must have role="button"`);
  }

  // Input method switcher buttons have role="button"
  assert.ok(splitHtml.includes("setInputMethod('OCR')"), 'Must have setInputMethod OCR');
  assert.ok(splitHtml.includes("setInputMethod('MANUAL')"), 'Must have setInputMethod MANUAL');
  assert.ok(/id="btn-method-ocr"[\s\S]{0,120}role="button"/.test(splitHtml), 'OCR method button must have role="button"');
  assert.ok(/id="btn-method-manual"[\s\S]{0,120}role="button"/.test(splitHtml), 'Manual method button must have role="button"');

  // Expense type cards have role="button"
  assert.ok(/id="card-type-food"[\s\S]{0,120}role="button"/.test(splitHtml), 'FOOD type card must have role="button"');
  assert.ok(/id="card-type-custom"[\s\S]{0,120}role="button"/.test(splitHtml), 'CUSTOM type card must have role="button"');
});

test('Clickable Elements: view-home.html includes accessible touch-target on Buka Panduan', () => {
  const homeHtml = fs.readFileSync(path.join(process.cwd(), 'src/views/view-home.html'), 'utf8');
  assert.ok(homeHtml.includes('UI.openGuideModal()') || homeHtml.includes('UI.toggleGuideSlider()'), 'Must include guide button handler');
  assert.ok(homeHtml.includes('touch-target'), 'Buka Panduan button must have touch-target class');
});
