const test = require('node:test');
const assert = require('node:assert/strict');
const { csrfProtection } = require('../csrf');

function request(method, headers = {}, options = {}) {
  const values = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    method,
    protocol: options.protocol || 'http',
    body: options.body || {},
    session: options.session || {},
    get(name) {
      return values[name.toLowerCase()];
    }
  };
}

function response() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    type() {
      return this;
    },
    send(message) {
      this.message = message;
      return this;
    }
  };
}

function invoke(req) {
  const res = response();
  let nextCalled = false;
  csrfProtection()(req, res, () => {
    nextCalled = true;
  });
  return { res, nextCalled };
}

test('allows safe methods without an origin or token', () => {
  const result = invoke(request('GET'));
  assert.equal(result.nextCalled, true);
  assert.equal(result.res.statusCode, 200);
});

test('allows same-origin form submissions', () => {
  const result = invoke(request('POST', { origin: 'http://localhost:3000', host: 'localhost:3000' }));
  assert.equal(result.nextCalled, true);
});

test('rejects cross-origin form submissions', () => {
  const result = invoke(request('POST', { origin: 'https://attacker.example', host: 'localhost:3000' }));
  assert.equal(result.nextCalled, false);
  assert.equal(result.res.statusCode, 403);
});

test('allows a valid synchronizer token when origin headers are unavailable', () => {
  const result = invoke(request('POST', { host: 'localhost:3000' }, {
    body: { _csrf: 'session-token' },
    session: { csrf: 'session-token' }
  }));
  assert.equal(result.nextCalled, true);
});

test('allows a valid synchronizer token when proxy headers make origins differ', () => {
  const result = invoke(request('POST', {
    origin: 'https://spacezy.example',
    host: 'internal:3000'
  }, {
    protocol: 'http',
    body: { _csrf: 'session-token' },
    session: { csrf: 'session-token' }
  }));
  assert.equal(result.nextCalled, true);
});

test('rejects an invalid token even when the request is same-origin', () => {
  const result = invoke(request('POST', {
    origin: 'http://localhost:3000',
    host: 'localhost:3000'
  }, {
    body: { _csrf: 'wrong-token' },
    session: { csrf: 'session-token' }
  }));
  assert.equal(result.nextCalled, false);
  assert.equal(result.res.statusCode, 403);
});

test('uses APP_ORIGIN when configured behind a reverse proxy', () => {
  const protect = csrfProtection('https://spacezy.example');
  const req = request('POST', {
    origin: 'https://spacezy.example',
    host: 'internal:3000'
  }, { protocol: 'http' });
  let nextCalled = false;
  protect(req, response(), () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});

test('rejects an invalid configured application origin', () => {
  assert.throws(() => csrfProtection('not-an-origin'), /APP_ORIGIN/);
});
