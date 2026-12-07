const test = require('node:test');
const assert = require('node:assert/strict');
const { activeSessionUser } = require('../session-auth');

test('keeps an active user authenticated', () => {
  const req = { session: { user_id: 12 } };
  const user = { id: 12, role: 'student', status: 'active' };
  assert.equal(activeSessionUser(req, user), user);
  assert.equal(req.session.user_id, 12);
});

test('revokes the existing session identity for an inactive user', () => {
  const req = { session: { user_id: 12 } };
  assert.equal(activeSessionUser(req, { id: 12, status: 'inactive' }), null);
  assert.equal(Object.hasOwn(req.session, 'user_id'), false);
});

test('revokes the existing session identity if its account no longer exists', () => {
  const req = { session: { user_id: 12 } };
  assert.equal(activeSessionUser(req, undefined), null);
  assert.equal(Object.hasOwn(req.session, 'user_id'), false);
});

test('does not require a session for anonymous requests', () => {
  const req = { session: {} };
  assert.equal(activeSessionUser(req, null), null);
  assert.deepEqual(req.session, {});
});
