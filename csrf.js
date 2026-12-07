const crypto = require('crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function requestOrigin(req) {
  const origin = req.get('origin');
  if (origin) return origin;

  const referer = req.get('referer');
  if (!referer) return '';

  try {
    return new URL(referer).origin;
  } catch {
    return '';
  }
}

function csrfProtection(configuredOrigin = '') {
  let expectedConfiguredOrigin = '';
  if (configuredOrigin) {
    try {
      expectedConfiguredOrigin = new URL(configuredOrigin).origin;
    } catch {
      throw new Error('APP_ORIGIN must be a valid absolute URL.');
    }
  }

  return function verifyRequestOrigin(req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next();

    const host = req.get('host');
    const expectedOrigin = expectedConfiguredOrigin || (host ? `${req.protocol}://${host}` : '');
    const origin = requestOrigin(req);
    const submittedToken = req.body?._csrf || req.get('x-csrf-token');
    const sessionToken = req.session?.csrf;

    if (submittedToken) {
      const submitted = Buffer.from(String(submittedToken));
      const expected = Buffer.from(String(sessionToken || ''));
      if (submitted.length !== expected.length || !crypto.timingSafeEqual(submitted, expected)) {
        return res.status(403).type('text').send('Request verification failed. Reload the page and try again.');
      }
      return next();
    }

    if (origin && origin !== expectedOrigin) {
      return res.status(403).type('text').send('Request verification failed. Reload the page and try again.');
    }

    if (origin && origin === expectedOrigin) return next();

    return res.status(403).type('text').send('Request verification failed. Reload the page and try again.');
  };
}

module.exports = { csrfProtection };
