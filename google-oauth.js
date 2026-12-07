const crypto = require('crypto');

const GOOGLE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

function createGoogleAuthorizationUrl({ clientId, redirectUri, state, codeVerifier }) {
  const challenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const authorizationUrl = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  authorizationUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  }).toString();
  return authorizationUrl.toString();
}

async function readGoogleJson(response, operation) {
  if (!response.ok) throw new Error(`Google ${operation} request failed.`);
  try {
    return await response.json();
  } catch {
    throw new Error(`Google ${operation} response was invalid.`);
  }
}

function normalizeGoogleProfile(profile) {
  if (!profile || typeof profile !== 'object' || profile.email_verified !== true) {
    throw new Error('Google did not provide a verified account.');
  }

  const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  const name = typeof profile.name === 'string' ? profile.name.trim() : '';
  if (!profile.sub || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 150 || !name || name.length > 150) {
    throw new Error('Google account profile is incomplete.');
  }

  return { sub: String(profile.sub), email, name };
}

async function fetchGoogleProfile({ code, codeVerifier, clientId, clientSecret, redirectUri }) {
  const tokenResponse = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      code_verifier: codeVerifier,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    }),
    signal: AbortSignal.timeout(10000)
  });
  const tokens = await readGoogleJson(tokenResponse, 'token exchange');
  if (typeof tokens.access_token !== 'string' || String(tokens.token_type).toLowerCase() !== 'bearer') {
    throw new Error('Google token response was incomplete.');
  }

  const profileResponse = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(10000)
  });
  return normalizeGoogleProfile(await readGoogleJson(profileResponse, 'profile lookup'));
}

module.exports = {
  createGoogleAuthorizationUrl,
  fetchGoogleProfile,
  normalizeGoogleProfile
};
