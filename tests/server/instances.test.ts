import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

/** Twee exemplaren van de app op dezelfde database, zoals op de server achter de load balancer. */
test('meerdere exemplaren van de app naast elkaar', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const second = (await app.restart()).listen(0, '127.0.0.1');
  t.after(() => { second.closeAllConnections(); second.close(); });
  await new Promise<void>((resolve) => second.once('listening', resolve));
  const otherUrl = `http://127.0.0.1:${(second.address() as any).port}`;
  /** Dezelfde gebruiker, maar zijn vraag komt bij het andere exemplaar terecht. */
  const viaOther = (client: any, path: string, init: RequestInit = {}) =>
    fetch(otherUrl + path, { ...init, headers: { ...(init.headers || {}), cookie: client.cookie(), origin: otherUrl, 'content-type': 'application/json' } });

  await t.test('twee exemplaren die tegelijk opstarten, werken de database niet door elkaar bij', async () => {
    const { withInitLock } = app;
    const steps: string[] = [];
    const work = (name: string) => withInitLock(async () => {
      steps.push(`${name} begint`);
      if (app.db.client.config.client === 'mysql2') {
        // Een ander proces ziet de vergrendeling ook.
        const [[row]] = await app.db.raw("SELECT IS_USED_LOCK('cp_ops_init') AS used");
        assert.ok(row.used);
      }
      await new Promise((r) => setTimeout(r, 50));
      steps.push(`${name} klaar`);
    });
    await Promise.all([work('A'), work('B')]);
    assert.deepEqual(steps, ['A begint', 'A klaar', 'B begint', 'B klaar']);
    // Een fout laat de vergrendeling niet achter.
    await assert.rejects(withInitLock(async () => { throw new Error('stuk'); }), /stuk/);
    await withInitLock(async () => undefined);
  });

  await t.test('een aanmelding geldt op elk exemplaar', async () => {
    const response = await viaOther(s.operator, '/api/me');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).username, 'operator');
  });

  await t.test('een melding komt bij iedereen aan, ook als ze via het andere exemplaar verstuurd is', async () => {
    const controller = new AbortController();
    t.after(() => controller.abort());
    const stream = await fetch(`${app.baseUrl}/api/events/${s.eventId}/announcement/stream`, { headers: { cookie: s.viewer.cookie() }, signal: controller.signal });
    assert.equal(stream.status, 200);
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const next = async (ms: number) => {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        const end = buffer.indexOf('\n\n');
        if (end >= 0) {
          const chunk = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = chunk.split('\n').find((line) => line.startsWith('data: '));
          if (data) return JSON.parse(data.slice(6));
          continue;
        }
        const read = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), deadline - Date.now()))]);
        if (!read || read.done) break;
        buffer += decoder.decode(read.value, { stream: true });
      }
      return null;
    };
    assert.equal((await next(3000))?.is_active, 0);
    const posted = await viaOther(s.operator, `/api/events/${s.eventId}/announcement`, {
      method: 'POST', body: JSON.stringify({ message: 'Iedereen naar hulppost Noord', bg_color: '#ef4444', is_active: true }),
    });
    assert.equal(posted.status, 200);
    const started = Date.now();
    const received = await next(6000);
    assert.equal(received?.message, 'Iedereen naar hulppost Noord');
    assert.ok(Date.now() - started < 4000, `na ${Date.now() - started} ms`);
    // Een melding die niet verandert, wordt niet telkens opnieuw gestuurd.
    assert.equal(await next(4500), null);
  });

  await t.test('een wijziging op het ene exemplaar is meteen zichtbaar op het andere', async () => {
    const id = await s.intervention('Via A');
    const list = await (await viaOther(s.operator, `/api/events/${s.eventId}/interventions`)).json();
    assert.ok(list.some((i: any) => i.id === id));
  });
});
