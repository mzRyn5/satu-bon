const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('Guest Display Name: ExpenseService extracts real guest names from formula_inputs_json', () => {
  const expenseServiceCode = fs.readFileSync(path.join(__dirname, '../src/services/ExpenseService.js'), 'utf8');

  // Verify that ExpenseService inspects formula_inputs_json for guest participants
  assert.ok(
    expenseServiceCode.includes('formula_inputs_json') &&
    (expenseServiceCode.includes('guestNames') || expenseServiceCode.includes('_getParticipantNameMap')),
    'ExpenseService must extract guest participant names from formula_inputs_json'
  );
});

test('Guest Display Name: getExpenses and getExpenseDetail resolve guest display names properly', () => {
  // Mock Database & Config environment
  const mockExpense = {
    expense_id: 'exp_guest_test_1',
    group_id: 'direct_p2p',
    title: 'Makan Bersama',
    category: 'Makan & Minum',
    total_amount: 100000,
    status: 'ACTIVE',
    payer_user_id: 'usr_owner_1',
    created_by_user_id: 'usr_owner_1',
    created_at: '2026-11-22T10:00:00.000Z',
    expense_date: '2026-11-22',
    formula_inputs_json: JSON.stringify({
      participants: [
        { user_id: 'usr_owner_1', display_name: 'Pemilik Akun' },
        { user_id: 'guest_pak_rt_99', display_name: 'Pak RT' }
      ]
    })
  };

  const mockUsers = [
    { user_id: 'usr_owner_1', display_name: 'Pemilik Akun', role: 'MEMBER' }
  ];

  const mockShares = [
    { expense_share_id: 's1', expense_id: 'exp_guest_test_1', user_id: 'usr_owner_1', input_value: 1, share_amount: 50000 },
    { expense_share_id: 's2', expense_id: 'exp_guest_test_1', user_id: 'guest_pak_rt_99', input_value: 1, share_amount: 50000 }
  ];

  // Load ExpenseService with mock globals
  global.CONFIG = {
    TABLES: {
      EXPENSES: { name: 'EXPENSES' },
      EXPENSE_SHARES: { name: 'EXPENSE_SHARES' },
      USERS: { name: 'USERS' },
      REIMBURSEMENTS: { name: 'REIMBURSEMENTS' },
      BANK_ACCOUNTS: { name: 'BANK_ACCOUNTS' }
    },
    ROLES: { SUPER_ADMIN: 'SUPER_ADMIN', MEMBER: 'MEMBER' },
    EXPENSE_STATUS: { ACTIVE: 'ACTIVE', CANCELLED: 'CANCELLED' },
    REIMBURSEMENT_STATUS: { RECORDED: 'RECORDED', PAID: 'PAID', SETTLED: 'SETTLED' },
    SPLIT_METHOD: { EQUAL: 'EQUAL' }
  };

  global.Database = {
    getTableRows: (tableName) => {
      if (tableName === 'EXPENSES') return [mockExpense];
      if (tableName === 'EXPENSE_SHARES') return mockShares;
      if (tableName === 'USERS') return mockUsers;
      if (tableName === 'REIMBURSEMENTS') return [];
      if (tableName === 'BANK_ACCOUNTS') return [];
      return [];
    },
    queryRows: (tableName, pred) => {
      return global.Database.getTableRows(tableName).filter(pred);
    },
    getCurrentTimestamp: () => '2026-11-22T10:00:00.000Z',
    generateUUID: () => 'uuid_' + Math.random().toString(36).substring(2, 6)
  };

  global.AuthService = {
    getBankAccounts: () => []
  };

  // Require/eval ExpenseService
  const expenseServiceCode = fs.readFileSync(path.join(__dirname, '../src/services/ExpenseService.js'), 'utf8');
  const factory = new Function('CONFIG', 'Database', 'AuthService', expenseServiceCode + '\nreturn ExpenseService;');
  const ExpenseService = factory(global.CONFIG, global.Database, global.AuthService);

  const expenses = ExpenseService.getUserExpenses('usr_owner_1');
  assert.equal(expenses.length, 1);
  const guestShareInHistory = expenses[0].shares.find(s => s.user_id === 'guest_pak_rt_99');
  assert.ok(guestShareInHistory, 'Guest share must exist in history');
  assert.equal(guestShareInHistory.display_name, 'Pak RT', 'Guest display name in history must be "Pak RT" instead of "Teman"');

  const detail = ExpenseService.getExpenseDetail('exp_guest_test_1', 'usr_owner_1');
  const guestShareInDetail = detail.shares.find(s => s.user_id === 'guest_pak_rt_99');
  assert.ok(guestShareInDetail, 'Guest share must exist in detail');
  assert.equal(guestShareInDetail.display_name, 'Pak RT', 'Guest display name in detail must be "Pak RT" instead of "Peserta Tanpa Akun"');
});
