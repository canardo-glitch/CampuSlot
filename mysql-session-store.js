const session = require('express-session');

class MysqlSessionStore extends session.Store {
  constructor(getPool) {
    super();
    this.getPool = getPool;
  }

  run(callback, operation) {
    const done = typeof callback === 'function'
      ? callback
      : error => {
          if (error) console.error('Session store operation failed:', error);
        };

    Promise.resolve()
      .then(operation)
      .then(result => done(null, result), done);
  }

  expiration(sessionData) {
    const value = sessionData.cookie?.expires;
    if (value == null) return null;

    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) {
      throw new TypeError('Session cookie expiration must be a valid date.');
    }
    return Math.floor(timestamp / 1000);
  }

  get(sessionId, callback) {
    this.run(callback, async () => {
      const [rows] = await this.getPool().execute(
        'SELECT data, expires FROM sessions WHERE session_id = ?',
        [sessionId]
      );
      const storedSession = rows[0];
      if (!storedSession) return null;

      if (storedSession.expires != null && Number(storedSession.expires) <= Math.floor(Date.now() / 1000)) {
        await this.getPool().execute(
          'DELETE FROM sessions WHERE session_id = ? AND expires <= UNIX_TIMESTAMP()',
          [sessionId]
        );
        return null;
      }

      return JSON.parse(storedSession.data);
    });
  }

  set(sessionId, sessionData, callback) {
    this.run(callback, async () => {
      const expires = this.expiration(sessionData);
      const data = JSON.stringify(sessionData);
      await this.getPool().execute(
        `INSERT INTO sessions (session_id, expires, data)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE expires = VALUES(expires), data = VALUES(data)`,
        [sessionId, expires, data]
      );
    });
  }

  touch(sessionId, sessionData, callback) {
    this.run(callback, async () => {
      await this.getPool().execute(
        'UPDATE sessions SET expires = ? WHERE session_id = ?',
        [this.expiration(sessionData), sessionId]
      );
    });
  }

  destroy(sessionId, callback) {
    this.run(callback, async () => {
      await this.getPool().execute(
        'DELETE FROM sessions WHERE session_id = ?',
        [sessionId]
      );
    });
  }

  clear(callback) {
    this.run(callback, async () => {
      await this.getPool().execute('DELETE FROM sessions');
    });
  }

  length(callback) {
    this.run(callback, async () => {
      const [rows] = await this.getPool().execute(
        'SELECT COUNT(*) AS count FROM sessions WHERE expires IS NULL OR expires > UNIX_TIMESTAMP()'
      );
      return Number(rows[0].count);
    });
  }

  all(callback) {
    this.run(callback, async () => {
      const [rows] = await this.getPool().execute(
        'SELECT data FROM sessions WHERE expires IS NULL OR expires > UNIX_TIMESTAMP()'
      );
      return rows.map(row => JSON.parse(row.data));
    });
  }
}

module.exports = { MysqlSessionStore };
