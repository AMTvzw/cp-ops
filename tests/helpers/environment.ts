import crypto from 'node:crypto';
import path from 'node:path';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface TestDatabase {
  env: Record<string, string>;
  /** Enkel bij MySQL/MariaDB: de wegwerpdatabase die vooraf gemaakt en achteraf gewist wordt. */
  mysql?: { url: string; name: string };
}

/**
 * Kiest de database voor de tests. Nooit die uit `.env`: standaard een tijdelijk SQLite-bestand.
 * Met TEST_MYSQL_URL draait alles op een lokale MySQL/MariaDB, altijd in een nieuwe database
 * met een eigen naam. Een server op een andere computer wordt geweigerd.
 */
export const testDatabase = (tempDir: string, mysqlUrl = process.env.TEST_MYSQL_URL): TestDatabase => {
  if (!mysqlUrl) {
    return { env: { DB_CLIENT: 'sqlite3', DB_FILENAME: path.join(tempDir, 'test.sqlite'), DB_URL: '' } };
  }
  const url = new URL(mysqlUrl);
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(`Tests draaien enkel op een lokale databaseserver, niet op ${url.hostname}`);
  }
  const name = `cpops_test_${crypto.randomBytes(6).toString('hex')}`;
  url.pathname = '/';
  const server = url.toString();
  url.pathname = `/${name}`;
  return {
    env: { DB_CLIENT: 'mysql2', DB_URL: url.toString(), DB_SSL: 'false' },
    mysql: { url: server, name },
  };
};
