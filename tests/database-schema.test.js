const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ensureBaseSchema } = require('../database-schema');

function createDbPool(tableSnapshots) {
  return {
    query: async () => [tableSnapshots.shift().map(tableName => ({ table_name: tableName }))]
  };
}

const connectionConfig = {
  host: 'mysql.example.com',
  port: 25060,
  user: 'app',
  password: 'secret',
  database: 'campus',
  ssl: { rejectUnauthorized: true }
};

test('initializes the selected empty database with the base schema', async () => {
  const dbPool = createDbPool([[], ['users', 'rooms']]);
  let connectionOptions;
  let executedSchema = '';
  let connectionClosed = false;
  const mysql = {
    createConnection: async options => {
      connectionOptions = options;
      return {
        query: async sql => {
          executedSchema = sql;
        },
        end: async () => {
          connectionClosed = true;
        }
      };
    }
  };

  await ensureBaseSchema({ dbPool, mysql, connectionConfig });

  assert.equal(connectionOptions.database, 'campus');
  assert.equal(connectionOptions.multipleStatements, true);
  assert.equal(connectionOptions.ssl, connectionConfig.ssl);
  assert.match(executedSchema, /CREATE TABLE IF NOT EXISTS users/);
  assert.doesNotMatch(executedSchema, /^\s*USE\s/m);
  assert.equal(connectionClosed, true);
});

test('initializes a database containing only the session table', async () => {
  const dbPool = createDbPool([['sessions'], ['sessions', 'users', 'rooms']]);
  let connectionCreated = false;
  const mysql = {
    createConnection: async () => {
      connectionCreated = true;
      return { query: async () => {}, end: async () => {} };
    }
  };

  await ensureBaseSchema({ dbPool, mysql, connectionConfig });

  assert.equal(connectionCreated, true);
});

test('does not seed a partially populated database missing core tables', async () => {
  const dbPool = createDbPool([['sessions', 'buildings']]);
  let connectionCreated = false;
  const mysql = {
    createConnection: async () => {
      connectionCreated = true;
      return { query: async () => {}, end: async () => {} };
    }
  };

  await assert.rejects(
    ensureBaseSchema({ dbPool, mysql, connectionConfig }),
    /partially initialized.*Missing required table\(s\): users, rooms/
  );
  assert.equal(connectionCreated, false);
});

test('leaves a database with core tables unchanged', async () => {
  const dbPool = createDbPool([['users', 'rooms']]);
  let connectionCreated = false;
  const mysql = {
    createConnection: async () => {
      connectionCreated = true;
      return { query: async () => {}, end: async () => {} };
    }
  };

  await ensureBaseSchema({ dbPool, mysql, connectionConfig });

  assert.equal(connectionCreated, false);
});
