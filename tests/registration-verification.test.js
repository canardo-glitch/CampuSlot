const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CODE_TTL_MS,
  MAX_CODE_ATTEMPTS,
  createVerificationChallenge,
  checkVerificationCode
} = require('../registration-verification');

const secret = 'test-session-secret';

test('creates a six-digit code with a ten-minute challenge', () => {
  const now = 1_000_000;
  const { code, challenge } = createVerificationChallenge('person@example.com', secret, now);

  assert.match(code, /^\d{6}$/);
  assert.equal(challenge.expiresAt, now + CODE_TTL_MS);
  assert.equal(challenge.attempts, 0);
  assert.equal(checkVerificationCode(challenge, challenge.email, code, secret, now), 'valid');
});

test('rejects wrong codes and email changes, and locks after five attempts', () => {
  const { code, challenge } = createVerificationChallenge('person@example.com', secret);
  const wrongCode = code === '000000' ? '000001' : '000000';

  assert.equal(checkVerificationCode(challenge, challenge.email, wrongCode, secret), 'invalid');
  assert.equal(checkVerificationCode(challenge, 'other@example.com', code, secret), 'invalid');
  while (challenge.attempts < MAX_CODE_ATTEMPTS) {
    checkVerificationCode(challenge, challenge.email, 'wrong!', secret);
  }
  assert.equal(checkVerificationCode(challenge, challenge.email, code, secret), 'locked');
});

test('rejects expired verification codes', () => {
  const now = 1_000_000;
  const { code, challenge } = createVerificationChallenge('person@example.com', secret, now);

  assert.equal(checkVerificationCode(challenge, challenge.email, code, secret, now + CODE_TTL_MS), 'expired');
});
