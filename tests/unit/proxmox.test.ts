import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import test from 'node:test';

const dir = new URL('../../deploy/proxmox/', import.meta.url);

test('installatie op Proxmox', async (t) => {
  const names = (await fs.readdir(dir)).filter((name) => name.endsWith('.sh'));
  const scripts = new Map(await Promise.all(names.map(async (name) => [name, await fs.readFile(new URL(name, dir), 'utf8')] as const)));
  const root = new URL('../../', import.meta.url);

  await t.test('scripts stoppen bij een fout en blijven bruikbaar op Linux', async () => {
    assert.deepEqual(names.sort(), ['backup.sh', 'cert.sh', 'import.sh', 'install.sh', 'services.sh', 'setup.sh', 'update.sh']);
    for (const [name, text] of scripts) assert.match(text, /^#!\/usr\/bin\/env bash\r?\n[\s\S]*\nset -euo pipefail\r?\n/, name);
    assert.match(await fs.readFile(new URL('.gitattributes', root), 'utf8'), /^\*\.sh text eol=lf\r?$/m);
  });

  await t.test('ook na een commit vanaf Windows zijn de commando\'s uitvoerbaar', () => {
    assert.match(scripts.get('update.sh')!, /chmod 755 "\$release"\/deploy\/proxmox\/\*\.sh/);
  });

  await t.test('geen taalfouten in de scripts', { skip: process.platform === 'win32' ? 'bash nodig' : false }, () => {
    for (const [name, text] of scripts) assert.equal(spawnSync('bash', ['-n'], { input: text, encoding: 'utf8' }).stderr, '', name);
  });

  await t.test('elke instelling die het script schrijft, bestaat in de app', async () => {
    const source = await fs.readFile(new URL('server.ts', root), 'utf8') + await fs.readFile(new URL('db.ts', root), 'utf8');
    const block = scripts.get('setup.sh')!.match(/<<ENV\r?\n([\s\S]*?)\r?\nENV/)![1];
    const keys = [...block.matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]);
    assert.ok(keys.length > 10);
    for (const key of keys) assert.ok(source.includes(`process.env.${key}`), key);
  });

  await t.test('de app luistert enkel binnen de container en de netwerkgegevens staan niet in de repo', () => {
    assert.match(scripts.get('setup.sh')!, /^LISTEN_HOST=127\.0\.0\.1\r?$/m);
    for (const [name, text] of scripts) assert.doesNotMatch(text, /10\.0\.3\.|amt\.events|duckdns\.org\/|webhosting\.be/, name);
  });
});
