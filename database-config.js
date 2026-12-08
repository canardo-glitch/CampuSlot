const fs = require('node:fs');

function createDatabaseConfig(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';
  const databaseUrl = String(env.DATABASE_URL || '').trim();
  let url;

  if (databaseUrl) {
    try {
      url = new URL(databaseUrl);
    } catch {
      throw new Error('DATABASE_URL must be a valid MySQL connection URL.');
    }

    if (!['mysql:', 'mariadb:'].includes(url.protocol)) {
      throw new Error('DATABASE_URL must use the mysql:// or mariadb:// scheme.');
    }
    if (!url.hostname || !url.pathname.slice(1)) {
      throw new Error('DATABASE_URL must include a MySQL host and database name.');
    }
  }

  const host = databaseUrl
    ? url.hostname
    : String(env.DB_HOST || (isProduction ? '' : '127.0.0.1')).trim();
  const port = databaseUrl
    ? (url.port ? Number(url.port) : 3306)
    : (env.DB_PORT === undefined || env.DB_PORT === '' ? 3306 : Number(env.DB_PORT));
  const sslCaPath = String(env.DB_SSL_CA || '').trim();
  const sslMode = url
    ? String(url.searchParams.get('ssl-mode') || url.searchParams.get('sslMode') || '').toUpperCase()
    : '';

  if (!host) {
    throw new Error('DB_HOST or DATABASE_URL must be configured in production.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be an integer between 1 and 65535.');
  }
  if (sslMode && !['PREFERRED', 'REQUIRED', 'VERIFY_CA', 'VERIFY_IDENTITY'].includes(sslMode)) {
    throw new Error('DATABASE_URL contains an unsupported or insecure ssl-mode.');
  }

  const config = {
    host,
    port,
    user: url ? decodeURIComponent(url.username) : (env.DB_USER || 'root'),
    password: url ? decodeURIComponent(url.password) : (env.DB_PASS || ''),
    database: url ? decodeURIComponent(url.pathname.slice(1)) : (env.DB_NAME || 'room_lab_reservation'),
    waitForConnections: true,
    connectionLimit: 10
  };

  if (sslCaPath || sslMode) {
    config.ssl = {
      ...(sslCaPath ? { ca: fs.readFileSync(sslCaPath, 'utf8') } : {}),
      rejectUnauthorized: true
    };
  }

  return config;
}

module.exports = { createDatabaseConfig };
