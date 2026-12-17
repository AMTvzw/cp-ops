import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const SECRET = '[A-Z_]*(?:PASSWORD|SECRET|TOKEN|API_KEY|DB_URL|REDIS_URL)';
const PLACEHOLDER = /^$|^%s|^\/\/p|^\$|replace-|your-|example|user:password@|^mysql:\/\/u:p@|^redis:\/\/(localhost|redis):/;

/** Geeft enkel de naam terug, nooit de waarde: de uitvoer van een test komt ook in logs terecht. */
const findSecrets = (text: string) => {
  const found: string[] = [];
  const patterns = [
    // NAAM=waarde en NAAM: waarde, ook achter # of -e
    new RegExp(`\\b(${SECRET})[ \\t]*[=:][ \\t]*["']?([^\\s"'\\\\]*)`, 'g'),
    // Kubernetes: name en value op aparte regels
    new RegExp(`name:[ \\t]*["']?(${SECRET})["']?[ \\t]*\\r?\\n[#\\s]*value:[ \\t]*["']?([^\\s"']*)`, 'g'),
  ];
  for (const pattern of patterns) {
    for (const [, name, value] of text.matchAll(pattern)) if (!PLACEHOLDER.test(value)) found.push(name);
  }
  return found;
};

test('er staan geen wachtwoorden in de repo', async (t) => {
  await t.test('de controle herkent ze', () => {
    assert.deepEqual(findSecrets('DB_PASSWORD=geheim123'), ['DB_PASSWORD']);
    assert.deepEqual(findSecrets('# SESSION_SECRET="abc"'), ['SESSION_SECRET']);
    assert.deepEqual(findSecrets('- name: DB_PASSWORD\r\n  value: "geheim"'), ['DB_PASSWORD']);
    assert.deepEqual(findSecrets('DB_URL=mysql://jan:geheim@db.host.be/x'), ['DB_URL']);
    assert.deepEqual(findSecrets('DB_PASSWORD=replace-this\nMARIADB_PASSWORD: ${MARIADB_PASSWORD}\nSESSION_SECRET='), []);
  });

  let files: string[] = [];
  try {
    files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  } catch {
    return t.skip('geen git');
  }

  await t.test('geen enkel bestand met instellingen bevat een echte waarde', async () => {
    const settings = files.filter((f) => /\.(ya?ml|md|env|example|sh|ps1|conf|toml|ini|txt)$|Dockerfile|(^|\/)\.env/.test(f));
    assert.ok(settings.length >= 4);
    const bad: string[] = [];
    for (const file of settings) {
      const text = await fs.readFile(new URL(file, root), 'utf8').catch(() => '');
      for (const name of findSecrets(text)) bad.push(`${file}: ${name}`);
    }
    assert.deepEqual(bad, []);
  });

  await t.test('de Docker-image bevat geen .env, deploy, gegevens of git-geschiedenis', async () => {
    const ignored = (await fs.readFile(new URL('.dockerignore', root), 'utf8')).split(/\r?\n/);
    for (const entry of ['.env', '.env.*', '.git', 'deploy', 'data', 'uploads']) assert.ok(ignored.includes(entry), entry);
  });

  await t.test('.env, databases en sleutels worden niet meegestuurd', () => {
    assert.deepEqual(files.filter((f) => /(^|\/)\.env(?!\.example$)|\.(sqlite3?|sql|pem|key|p12|pfx)$/.test(f)), []);
  });
});
