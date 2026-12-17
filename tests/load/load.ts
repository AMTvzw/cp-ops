/**
 * Belastingstest: veel gebruikers die tegelijk een evenement openhebben, zoals op een groot festival.
 * Elke gebruiker vraagt om de 15 seconden hetzelfde op als de app zelf.
 *
 *   npx tsx tests/load/load.ts https://cpops.example.org gebruiker wachtwoord 200
 *
 * Gebruik dit nooit op een server waar een echt evenement loopt: het maakt een testevenement aan en verwijdert het weer.
 */
const [base, username, password, usersArg = '100', secondsArg = '60'] = process.argv.slice(2);
if (!base || !username || !password) throw new Error('gebruik: load.ts URL gebruiker wachtwoord [gebruikers] [seconden]');
const USERS = Number(usersArg);
const SECONDS = Number(secondsArg);

const login = async () => {
  const response = await fetch(`${base}/api/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ username, password }),
  });
  if (!response.ok) throw new Error(`aanmelden: ${response.status}`);
  return response.headers.get('set-cookie')!.split(';')[0];
};
const cookie = await login();
const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(base + path, {
    method, headers: { cookie, origin: base, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
};

// Een evenement zo groot als Nerdland: 100 interventies, 10 ploegen, berichten en logboek.
const name = `Belastingstest ${Date.now()}`;
const today = new Date().toISOString().slice(0, 10);
const { id: eventId } = await call('POST', '/api/events', { name, date: today, end_date: today });
const posts = await call('GET', `/api/events/${eventId}/aid-posts`);
const teams: number[] = [];
for (let k = 1; k <= 10; k += 1) teams.push(Number((await call('POST', `/api/events/${eventId}/teams`, { name: `Ploeg ${k}`, type: 'Terrein', aid_post_id: posts[0].id })).id));
const statuses = await call('GET', `/api/events/${eventId}/statuses`);
const closing = statuses.find((s: any) => s.is_closed || /hulppost/i.test(s.name));
for (let k = 1; k <= 100; k += 1) {
  const team = teams[k % 10];
  const { id } = await call('POST', `/api/events/${eventId}/interventions`, { title: `Interventie ${k}`, location: `Zone ${k % 7}`, urgency: ['T1', 'T2', 'T3'][k % 3], team_ids: k > 95 ? [] : [team] });
  for (let m = 0; m < 3; m += 1) await call('POST', `/api/interventions/${id}/messages`, { message: `Opmerking ${m} bij ${k}` });
  if (k <= 92 && closing) await call('PATCH', `/api/interventions/${id}/teams/${team}`, { status_id: closing.id });
}

const POLL = ['', '/interventions', '/teams', '/statuses', '/team-types', '/aid-posts'].map((p) => `/api/events/${eventId}${p}`);
const times: number[] = [];
let errors = 0;
const user = async (stop: number) => {
  await new Promise((r) => setTimeout(r, Math.random() * 15_000));
  while (Date.now() < stop) {
    const started = performance.now();
    const results = await Promise.all(POLL.map((path) => fetch(base + path, { headers: { cookie } }).then(async (r) => { await r.arrayBuffer(); return r.ok; }).catch(() => false)));
    times.push(performance.now() - started);
    errors += results.filter((ok) => !ok).length;
    await new Promise((r) => setTimeout(r, 15_000));
  }
};
console.log(`${USERS} gebruikers, ${SECONDS} s ...`);
await Promise.all(Array.from({ length: USERS }, () => user(Date.now() + SECONDS * 1000)));
await call('DELETE', `/api/events/${eventId}`, { confirm_name: name });

times.sort((a, b) => a - b);
const at = (q: number) => Math.round(times[Math.min(times.length - 1, Math.floor(q * times.length))]);
console.log(JSON.stringify({ gebruikers: USERS, verversingen: times.length, mediaan_ms: at(0.5), p95_ms: at(0.95), max_ms: at(1), fouten: errors }));
