import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ROOT, serverProcessEnv } from '../helpers/app.ts';

const root = path.resolve(import.meta.dirname, '../..');

/**
 * Bij een update herstart elk exemplaar apart. Wat er op dat moment loopt, mag niet zomaar afbreken:
 * de load balancer stuurt nieuwe vragen al naar het andere exemplaar.
 */
test('netjes stoppen bij een herstart', { skip: process.platform === 'win32' ? 'Windows kent geen SIGTERM' : false }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-ops-stop-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const port = 32000 + Math.floor(Math.random() * 2000);
  const env = serverProcessEnv(dir, port);

  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  const base = `http://127.0.0.1:${port}`;
  for (let k = 0; k < 100 && !output.includes('Server running'); k += 1) await new Promise((r) => setTimeout(r, 100));
  assert.match(output, /Server running/);

  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(ROOT) });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const created = await fetch(`${base}/api/events`, { method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/json' }, body: '{"name":"Stop","date":"2026-01-01"}' });
  const { id } = await created.json();
  const stream = await fetch(`${base}/api/events/${id}/announcement/stream`, { headers: { cookie } });
  const reader = stream.body!.getReader();
  await reader.read();

  const stopped = Date.now();
  child.kill('SIGTERM');
  // Het meldingskanaal sluit meteen, zodat de browser opnieuw verbindt, bij het andere exemplaar.
  let ended = false;
  while (!ended) ended = (await reader.read()).done;
  assert.equal(await exited, 0, output);
  assert.ok(Date.now() - stopped < 5000, `stoppen duurde ${Date.now() - stopped} ms`);
  assert.match(output, /stopt/);
});
