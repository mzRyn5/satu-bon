const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');

function createAuth(options = {}) {
  const users = [];
  const sentEmails = [];
  const cache = new Map();
  const scriptProperties = new Map([
    ['GOOGLE_OAUTH_CLIENT_ID', 'test-client-id']
  ]);
  let uuid = 0;
  const context = {
    CONFIG: {
      TABLES: { USERS: { name: 'USERS' } },
      ROLES: { USER: 'USER' },
      USER_STATUS: { ACTIVE: 'ACTIVE', SUSPENDED: 'SUSPENDED' },
      BANK_STATUS: { ACTIVE: 'ACTIVE', DELETED: 'DELETED' },
      BANK_VISIBILITY: { PUBLIC: 'PUBLIC', PRIVATE: 'PRIVATE' }
    },
    Database: {
      queryRows: (_table, predicate) => users.filter(predicate),
      insertRow: (_table, row) => users.push({ ...row }),
      getCurrentTimestamp: () => '2026-11-21T00:00:00Z',
      generateUUID: () => `user-${++uuid}`,
      updateRowById: (_table, pkCol, pkVal, updates) => {
        const target = users.find(u => u[pkCol] === pkVal);
        if (target) Object.assign(target, updates);
        return true;
      }
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_algorithm, value) => [...crypto.createHash('sha256').update(value).digest()].map(byte => byte > 127 ? byte - 256 : byte),
      getUuid: () => `${(++uuid).toString(16).padStart(8, '0')}-0000-0000-0000-000000000000`
    },
    CacheService: {
      getScriptCache: () => ({
        get: key => cache.get(key) || null,
        put: (key, value) => cache.set(key, value),
        remove: key => cache.delete(key)
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => scriptProperties.get(key) || null,
        setProperty: (key, value) => scriptProperties.set(key, value),
        deleteProperty: key => scriptProperties.delete(key)
      })
    },
    GmailApp: {
      sendEmail: (to, subject, body, options) => {
        sentEmails.push(Object.assign({ to, subject, body }, options || {}));
      }
    },
    MailApp: { sendEmail: message => sentEmails.push(message) },
    UrlFetchApp: {
      fetch: url => {
        if (String(url).includes('tokeninfo')) {
          return {
            getResponseCode: () => 200,
            getContentText: () => JSON.stringify(Object.assign({
              aud: 'test-client-id',
              iss: 'https://accounts.google.com',
              sub: 'google-subject-1',
              email: 'google@example.com',
              email_verified: 'true',
              name: 'Google Person',
              exp: String(Math.floor(Date.now() / 1000) + 3600)
            }, options.googleClaims || {}))
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      }
    },
    Logger: { log: () => {} }
  };
  const auth = vm.runInNewContext(`${fs.readFileSync('src/services/AuthService.js', 'utf8')}\nAuthService;`, context);
  return { auth, users, sentEmails };
}

test('registration accepts valid public email domains and rejects invalid email formats', () => {
  const { auth, users } = createAuth();
  assert.throws(() => auth.beginRegistration('not-an-email', 'secret1', 'Bad Email'), /tidak valid/);
  assert.throws(() => auth.beginRegistration('missing-domain@', 'secret1', 'Bad Domain'), /tidak valid/);
  const okYahoo = auth.beginRegistration('user@yahoo.com', 'secret1', 'User Yahoo');
  assert.equal(okYahoo.email, 'user@yahoo.com');
  const okOutlook = auth.beginRegistration('user@outlook.com', 'secret1', 'User Outlook');
  assert.equal(okOutlook.email, 'user@outlook.com');
  assert.equal(users.length, 0);
});

test('email signup only inserts a user after the emailed code is confirmed', () => {
  const { auth, users, sentEmails } = createAuth();

  const pending = auth.beginRegistration('New@Gmail.com', 'secret1', 'New Person');
  assert.equal(pending.email, 'new@gmail.com');
  assert.equal(users.length, 0);
  assert.match(sentEmails[0].body, /\d{6}/);

  const code = sentEmails[0].body.match(/\d{6}/)[0];
  const result = auth.verifyRegistration('new@gmail.com', code);
  assert.equal(users.length, 1);
  assert.equal(result.user.email, 'new@gmail.com');
  assert.ok(result.sessionToken);
  assert.throws(() => auth.verifyRegistration('new@gmail.com', code), /tidak ditemukan|kedaluwarsa/i);
  assert.equal(users.length, 1);
});

test('wrong email verification code does not create a user', () => {
  const { auth, users } = createAuth();
  auth.beginRegistration('new@gmail.com', 'secret1', 'New Person');

  assert.throws(() => auth.verifyRegistration('new@gmail.com', '000000'), /Kode verifikasi/);
  assert.equal(users.length, 0);
});

test('password login for an unknown email does not create a user', () => {
  const { auth, users } = createAuth();
  assert.throws(() => auth.login('new@example.com', 'secret1'), /Email atau password salah/);
  assert.equal(users.length, 0);
});

test('password login for an existing account does not add or rewrite users', () => {
  const { auth, users } = createAuth();
  users.push({
    user_id: 'existing', email: 'person@example.com', password_hash: auth.hashPassword('secret1'),
    auth_provider: 'local', auth_subject: 'person@example.com', display_name: 'Person',
    role: 'USER', status: 'ACTIVE'
  });
  const result = auth.login('person@example.com', 'secret1');
  assert.equal(users.length, 1);
  assert.equal(result.user.user_id, 'existing');
});

test('Google signin for an unknown verified account does not create a user', () => {
  const { auth, users } = createAuth();
  assert.throws(() => auth.loginWithGoogle('google-id-token'), /belum terdaftar/i);
  assert.equal(users.length, 0);
});

test('Google signin for an existing account does not insert another row', () => {
  const { auth, users } = createAuth();
  users.push({
    user_id: 'existing-google', email: 'google@example.com', password_hash: '',
    auth_provider: 'google', auth_subject: 'google-subject-1', display_name: 'Google Person',
    role: 'USER', status: 'ACTIVE'
  });
  const result = auth.loginWithGoogle('google-id-token');
  assert.equal(users.length, 1);
  assert.equal(result.user.user_id, 'existing-google');
});

test('Google signup cannot silently link an existing local account', () => {
  const { auth, users } = createAuth();
  users.push({ user_id: 'local', email: 'google@example.com', auth_provider: 'local', status: 'ACTIVE' });
  assert.throws(() => auth.signupWithGoogle('google-id-token'), /metode lain/i);
  assert.equal(users.length, 1);
});

test('explicit Google signup stores server-verified profile and stable subject', () => {
  const { auth, users } = createAuth();
  const result = auth.signupWithGoogle('google-id-token');
  assert.equal(users.length, 1);
  assert.equal(users[0].email, 'google@example.com');
  assert.equal(users[0].display_name, 'Google Person');
  assert.equal(users[0].auth_subject, 'google-subject-1');
  assert.equal(result.user.email, 'google@example.com');
});

test('Google claims with wrong audience or unverified email cannot create accounts', () => {
  for (const googleClaims of [{ aud: 'another-client' }, { email_verified: 'false' }]) {
    const { auth, users } = createAuth({ googleClaims });
    assert.throws(() => auth.signupWithGoogle('google-id-token'), /Token Google/);
    assert.equal(users.length, 0);
  }
});

test('password reset sends OTP email to registered local user', () => {
  const { auth, users, sentEmails } = createAuth();
  users.push({
    user_id: 'usr-1',
    email: 'member@example.com',
    password_hash: auth.hashPassword('oldpassword123'),
    auth_provider: 'local',
    status: 'ACTIVE'
  });

  const res = auth.beginPasswordReset('member@example.com');
  assert.equal(res.email, 'member@example.com');
  assert.equal(sentEmails.length, 1);
  assert.match(sentEmails[0].subject, /Reset Kata Sandi/i);
  assert.match(sentEmails[0].body, /\d{6}/);
  assert.match(sentEmails[0].htmlBody, /Reset Kata Sandi/);
});

test('password reset rejects unknown email or Google OAuth user', () => {
  const { auth, users } = createAuth();
  users.push({
    user_id: 'usr-g',
    email: 'googleuser@example.com',
    auth_provider: 'google',
    status: 'ACTIVE'
  });

  assert.throws(() => auth.beginPasswordReset('unknown@example.com'), /belum terdaftar/i);
  assert.throws(() => auth.beginPasswordReset('googleuser@example.com'), /Google Sign-In/i);
});

test('password reset verifies OTP and updates password hash successfully', () => {
  const { auth, users, sentEmails } = createAuth();
  users.push({
    user_id: 'usr-reset',
    email: 'resetme@example.com',
    password_hash: auth.hashPassword('oldpass123'),
    auth_provider: 'local',
    status: 'ACTIVE'
  });

  auth.beginPasswordReset('resetme@example.com');
  const code = sentEmails[0].body.match(/\d{6}/)[0];

  assert.throws(() => auth.verifyAndResetPassword('resetme@example.com', '999999', 'newpass123'), /Kode reset salah/);

  const resetResult = auth.verifyAndResetPassword('resetme@example.com', code, 'newpass123');
  assert.equal(resetResult.user.email, 'resetme@example.com');
  assert.ok(resetResult.sessionToken);

  const updatedUser = users.find(u => u.email === 'resetme@example.com');
  assert.ok(auth.verifyPassword('newpass123', updatedUser.password_hash).valid);
  assert.ok(updatedUser.password_hash.startsWith('v2$'));

  const loginResult = auth.login('resetme@example.com', 'newpass123');
  assert.equal(loginResult.user.email, 'resetme@example.com');
});
