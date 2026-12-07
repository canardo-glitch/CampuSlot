const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  createGoogleAuthorizationUrl,
  normalizeGoogleProfile
} = require('../google-oauth');

test('creates a Google authorization URL that prompts for account selection', () => {
  const state = 'random-state';
  const codeVerifier = 'random-code-verifier';
  const authorizationUrl = new URL(createGoogleAuthorizationUrl({
    clientId: 'client-id',
    redirectUri: 'https://spacezy.example/auth/google/callback',
    state,
    codeVerifier
  }));

  assert.equal(authorizationUrl.origin, 'https://accounts.google.com');
  assert.equal(authorizationUrl.searchParams.get('prompt'), 'select_account');
  assert.equal(authorizationUrl.searchParams.get('state'), state);
  assert.equal(authorizationUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(
    authorizationUrl.searchParams.get('code_challenge'),
    crypto.createHash('sha256').update(codeVerifier).digest('base64url')
  );
});

test('normalizes a verified Google profile for account lookup', () => {
  assert.deepEqual(normalizeGoogleProfile({
    sub: 'google-user-id',
    email: ' Example@Email.com ',
    email_verified: true,
    name: 'Example User'
  }), {
    sub: 'google-user-id',
    email: 'example@email.com',
    name: 'Example User'
  });
});

test('rejects unverified or incomplete Google profiles', () => {
  assert.throws(() => normalizeGoogleProfile({
    sub: 'google-user-id',
    email: 'person@example.com',
    email_verified: false,
    name: 'Example User'
  }), /verified/);
  assert.throws(() => normalizeGoogleProfile({
    sub: 'google-user-id',
    email: 'person@example.com',
    email_verified: true,
    name: ''
  }), /incomplete/);
});
