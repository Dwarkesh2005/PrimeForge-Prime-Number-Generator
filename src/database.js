import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DB_PATH = path.resolve(__dirname, '..', 'data', 'primeforge.db');

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS executions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    range_from INTEGER NOT NULL,
    range_to INTEGER NOT NULL,
    algorithm TEXT NOT NULL,
    elapsed_ms REAL NOT NULL,
    prime_count INTEGER NOT NULL
  );
`;

/**
 * Opens a single reusable SQLite connection, initializes the schema,
 * and prepares parameterized queries.
 */
export function createDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(CREATE_TABLE_SQL);

  const insertStmt = db.prepare(`
    INSERT INTO executions (timestamp, range_from, range_to, algorithm, elapsed_ms, prime_count)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const selectStmt = db.prepare(`
    SELECT
      id,
      timestamp,
      range_from AS "from",
      range_to AS "to",
      algorithm,
      elapsed_ms AS elapsedMs,
      prime_count AS count
    FROM executions
    ORDER BY id DESC
    LIMIT ? OFFSET ?
  `);

  const countStmt = db.prepare('SELECT COUNT(*) AS total FROM executions');

  let closed = false;

  function recordExecution({ from, to, algorithm, elapsedMs, count, timestamp = new Date().toISOString() }) {
    const result = insertStmt.run(timestamp, from, to, algorithm, elapsedMs, count);
    return Number(result.lastInsertRowid);
  }

  function getExecutions(limit, offset) {
    const executions = selectStmt.all(limit, offset);
    const { total } = countStmt.get();
    return {
      executions,
      limit,
      offset,
      total,
    };
  }

  function close() {
    if (!closed) {
      closed = true;
      db.close();
    }
  }

  return {
    recordExecution,
    getExecutions,
    close,
  };
}
