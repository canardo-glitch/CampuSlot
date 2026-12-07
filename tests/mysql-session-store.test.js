const test = require('node:test');
const assert = require('node:assert/strict');
const { MysqlSessionStore } = require('../mysql-session-store');

function createSessionPool() {
  const sessions = new Map();
  return {
    sessions,
    async execute(query, parameters = []) {
      if (query.startsWith('INSERT INTO sessions')) {
        sessions.set(parameters[0], { expires: parameters[1], data: parameters[2] });
        return [{ affectedRows: 1 }];
      }
      if (query.startsWith('SELECT data, expires FROM sessions')) {
        const record = sessions.get(parameters[0]);
        return [record ? [{ data: record.data, expires: record.expires }] : []];
      }
      if (query.startsWith('DELETE FROM sessions WHERE session_id = ? AND expires')) {
        const record = sessions.get(parameters[0]);
        if (record && record.expires <= Math.floor(Date.now() / 1000)) sessions.delete(parameters[0]);
        return [{ affectedRows: 1 }];
      }
      if (query.startsWith('UPDATE sessions SET expires')) {
        const record = sessions.get(parameters[1]);
        if (record) record.expires = parameters[0];
        return [{ affectedRows: record ? 1 : 0 }];
      }
      if (query.startsWith('DELETE FROM sessions WHERE session_id = ?')) {
        sessions.delete(parameters[0]);
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected session query: ${query}`);
    }
  };
}

function callStore(store, method, ...args) {
  return new Promise((resolve, reject) => {
    store[method](...args, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });
  });
}

test('persists a session that another store instance can retrieve', async () => {
  const pool = createSessionPool();
  const firstStore = new MysqlSessionStore(() => pool);
  const restartedStore = new MysqlSessionStore(() => pool);
  const savedSession = {
    user_id: 12,
    cookie: { expires: new Date(Date.now() + 60_000).toISOString() }
  };

  await callStore(firstStore, 'set', 'session-1', savedSession);
  assert.deepEqual(await callStore(restartedStore, 'get', 'session-1'), savedSession);
});

test('removes expired sessions when they are loaded', async () => {
  const pool = createSessionPool();
  const store = new MysqlSessionStore(() => pool);
  pool.sessions.set('expired', {
    expires: Math.floor(Date.now() / 1000) - 1,
    data: JSON.stringify({ user_id: 12 })
  });

  assert.equal(await callStore(store, 'get', 'expired'), null);
  assert.equal(pool.sessions.has('expired'), false);
});

test('updates expiration on touch and removes sessions on destroy', async () => {
  const pool = createSessionPool();
  const store = new MysqlSessionStore(() => pool);
  await callStore(store, 'set', 'session-1', {
    user_id: 12,
    cookie: { expires: new Date(Date.now() + 60_000).toISOString() }
  });

  const newExpiration = new Date(Date.now() + 120_000).toISOString();
  await callStore(store, 'touch', 'session-1', { cookie: { expires: newExpiration } });
  assert.equal(pool.sessions.get('session-1').expires, Math.floor(new Date(newExpiration).getTime() / 1000));
  await callStore(store, 'destroy', 'session-1');
  assert.equal(pool.sessions.has('session-1'), false);
});
