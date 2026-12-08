const fs = require('node:fs');
const path = require('node:path');

async function getTableNames(dbPool) {
  const [rows] = await dbPool.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = DATABASE()`
  );
  return rows.map(row => row.table_name);
}

async function ensureBaseSchema({ dbPool, mysql, connectionConfig, schemaPath = path.join(__dirname, 'database', 'schema.sql') }) {
  const tableNames = await getTableNames(dbPool);
  const requiredTables = ['users', 'rooms'];
  const missingTables = requiredTables.filter(tableName => !tableNames.includes(tableName));

  if (!missingTables.length) return;

  const unexpectedTables = tableNames.filter(tableName => tableName !== 'sessions');
  if (unexpectedTables.length) {
    throw new Error(
      `Configured MySQL database "${connectionConfig.database}" is partially initialized. ` +
      `Missing required table(s): ${missingTables.join(', ')}. ` +
      'Import database/schema.sql into this database; automatic initialization was skipped because other tables exist.'
    );
  }

  const schemaConnection = await mysql.createConnection({
    host: connectionConfig.host,
    port: connectionConfig.port,
    user: connectionConfig.user,
    password: connectionConfig.password,
    database: connectionConfig.database,
    ssl: connectionConfig.ssl,
    multipleStatements: true
  });

  try {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await schemaConnection.query(schemaSql);
  } finally {
    await schemaConnection.end();
  }

  const initializedTableNames = await getTableNames(dbPool);
  const stillMissingTables = requiredTables.filter(tableName => !initializedTableNames.includes(tableName));
  if (stillMissingTables.length) {
    throw new Error(
      `Base schema initialization did not create required table(s): ${stillMissingTables.join(', ')}.`
    );
  }
}

module.exports = { ensureBaseSchema };
