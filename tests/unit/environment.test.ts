import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { testDatabase } from '../helpers/environment.ts';

test('tests raken nooit een echte database', async (t) => {
  await t.test('standaard een tijdelijk SQLite-bestand', () => {
    const { env, mysql } = testDatabase('/tmp/x', '');
    assert.equal(env.DB_CLIENT, 'sqlite3');
    assert.match(env.DB_FILENAME, /x.test\.sqlite$/);
    assert.equal(mysql, undefined);
  });
  await t.test('MySQL: altijd een nieuwe database met eigen naam', () => {
    const { env, mysql } = testDatabase('/tmp/x', 'mysql://u:p@localhost:3306/cp_ops');
    assert.match(mysql!.name, /^cpops_test_[0-9a-f]{12}$/);
    assert.ok(env.DB_URL.endsWith(`/${mysql!.name}`));
    assert.doesNotMatch(env.DB_URL + mysql!.url, /cp_ops(?!_test)/);
  });
  await t.test('een server elders wordt geweigerd', () => {
    assert.throws(() => testDatabase('/tmp/x', 'mysql://u:p@db.hosting.example/cp_ops'), /enkel op een lokale/);
  });
  await t.test('geen enkel testbestand opent de app buiten de hulpfunctie om', async () => {
    const root = new URL('../', import.meta.url);
    const files = (await fs.readdir(root, { recursive: true })).filter((f) => f.endsWith('.ts') && !f.startsWith('helpers') && !f.endsWith('environment.test.ts'));
    assert.ok(files.length > 5);
    for (const file of files) {
      assert.doesNotMatch(await fs.readFile(new URL(file.replaceAll('\\', '/'), root), 'utf8'), /\/(db|server)\.ts'/, file);
    }
  });
});
