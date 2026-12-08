const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDatabaseConfig } = require('../database-config');

test('uses the configured host and port for MySQL connections', () => {
  const config = createDatabaseConfig({
    NODE_ENV: 'production',
    DB_HOST: 'mysql.example.com',
    DB_PORT: '25060',
    DB_USER: 'app',
    DB_PASS: 'secret',
    DB_NAME: 'campus'
  });

  assert.equal(config.host, 'mysql.example.com');
  assert.equal(config.port, 25060);
  assert.equal(config.user, 'app');
  assert.equal(config.password, 'secret');
  assert.equal(config.database, 'campus');
});

test('requires a database host in production', () => {
  assert.throws(
    () => createDatabaseConfig({ NODE_ENV: 'production' }),
    /DB_HOST or DATABASE_URL must be configured in production/
  );
});

test('rejects invalid database ports', () => {
  assert.throws(
    () => createDatabaseConfig({ DB_PORT: 'not-a-port' }),
    /DB_PORT must be an integer/
  );
});

test('loads a configured CA certificate and verifies the MySQL TLS peer', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'campuslot-db-config-'));
  const caPath = path.join(directory, 'ca.pem');

  try {
    fs.writeFileSync(caPath, 'test CA certificate');
    const config = createDatabaseConfig({ DB_SSL_CA: caPath });

    assert.equal(config.ssl.ca, 'test CA certificate');
    assert.equal(config.ssl.rejectUnauthorized, true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('parses a MySQL DATABASE_URL including encoded credentials, port, and TLS mode', () => {
  const config = createDatabaseConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'mysql://campus:p%40ss%3Aword@db.example.com:25060/campus_db?ssl-mode=REQUIRED',
    DB_HOST: 'ignored.example.com'
  });

  assert.equal(config.host, 'db.example.com');
  assert.equal(config.port, 25060);
  assert.equal(config.user, 'campus');
  assert.equal(config.password, 'p@ss:word');
  assert.equal(config.database, 'campus_db');
  assert.equal(config.ssl.rejectUnauthorized, true);
});

test('rejects non-MySQL URLs and insecure TLS modes', () => {
  assert.throws(
    () => createDatabaseConfig({ DATABASE_URL: 'postgres://host/db' }),
    /must use the mysql:\/\/ or mariadb:\/\//
  );
  assert.throws(
    () => createDatabaseConfig({ DATABASE_URL: 'mysql://host/db?ssl-mode=DISABLED' }),
    /unsupported or insecure ssl-mode/
  );
});
