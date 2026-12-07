const crypto = require('crypto');

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

function verificationDigest(email, code, secret) {
  return crypto.createHmac('sha256', secret).update(`${email}\0${code}`).digest();
}

function createVerificationChallenge(email, secret, now = Date.now()) {
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  return {
    code,
    challenge: {
      email,
      digest: verificationDigest(email, code, secret).toString('hex'),
      expiresAt: now + CODE_TTL_MS,
      attempts: 0,
      lastSentAt: now,
      resends: 0
    }
  };
}

function checkVerificationCode(challenge, email, code, secret, now = Date.now()) {
  if (!challenge || challenge.expiresAt <= now) return 'expired';
  if (challenge.attempts >= MAX_CODE_ATTEMPTS) return 'locked';

  challenge.attempts += 1;
  const submitted = verificationDigest(email, String(code || ''), secret);
  const expected = Buffer.from(challenge.digest, 'hex');
  if (submitted.length !== expected.length || !crypto.timingSafeEqual(submitted, expected)) {
    return 'invalid';
  }
  return 'valid';
}

module.exports = {
  CODE_TTL_MS,
  MAX_CODE_ATTEMPTS,
  createVerificationChallenge,
  checkVerificationCode
};
