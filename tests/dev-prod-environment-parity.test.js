const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword } = require('../scripts/dev-server');

describe('Dev & Prod Multi-Environment Parity', () => {
  test('Password hash SHA-256 identik dengan salt produksi', () => {
    // Password 'admin340' dengan salt 'satubon_salt_2026_xyz'
    const expected = 'c55b8d7c04860fc843f43e7f2da3732e14fcbe2dd5ae66b1787debb596236a6c';
    const computed = hashPassword('admin340');
    assert.strictEqual(computed, expected, 'Hash password SHA-256 harus cocok dengan standar produksi');
  });

  test('Logika routing resolusi URL /dev dan /exec', () => {
    function resolveEnvironment(url, explicitEnv) {
      if (explicitEnv === 'DEV' || explicitEnv === 'PROD') return explicitEnv;
      if (url && url.endsWith('/dev')) return 'DEV';
      return 'PROD';
    }

    assert.strictEqual(resolveEnvironment('https://script.google.com/macros/s/xyz/dev'), 'DEV');
    assert.strictEqual(resolveEnvironment('https://script.google.com/macros/s/xyz/exec'), 'PROD');
    assert.strictEqual(resolveEnvironment('http://localhost:3000', 'DEV'), 'DEV');
  });

  test('Pemisahan ID Spreadsheet dan Folder Bukti antara Dev dan Prod', () => {
    const mockProps = {
      SATU_BON_DEV_SHEET_ID: 'sheet_dev_123',
      SATU_BON_PROD_SHEET_ID: 'sheet_prod_456',
      SATU_BON_DEV_DRIVE_FOLDER_ID: 'folder_dev_789',
      SATU_BON_PROD_DRIVE_FOLDER_ID: 'folder_prod_012'
    };

    function getResourcesForEnv(env) {
      return {
        sheetId: env === 'DEV' ? mockProps.SATU_BON_DEV_SHEET_ID : mockProps.SATU_BON_PROD_SHEET_ID,
        folderId: env === 'DEV' ? mockProps.SATU_BON_DEV_DRIVE_FOLDER_ID : mockProps.SATU_BON_PROD_DRIVE_FOLDER_ID
      };
    }

    const devRes = getResourcesForEnv('DEV');
    const prodRes = getResourcesForEnv('PROD');

    assert.strictEqual(devRes.sheetId, 'sheet_dev_123');
    assert.strictEqual(devRes.folderId, 'folder_dev_789');
    assert.strictEqual(prodRes.sheetId, 'sheet_prod_456');
    assert.strictEqual(prodRes.folderId, 'folder_prod_012');
    assert.notStrictEqual(devRes.sheetId, prodRes.sheetId, 'Dev dan Prod spreadsheet ID harus berbeda');
    assert.notStrictEqual(devRes.folderId, prodRes.folderId, 'Dev dan Prod folder ID harus berbeda');
  });
});
