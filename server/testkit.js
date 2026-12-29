// Shared by the tests. It never runs against the real project.
import assert from 'node:assert/strict';
Object.assign(process.env, { QUIET_MS: '120', LEASE_MS: '4000' });
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Run the tests with npm test.');
const { fire } = await import('./fire.js');
const { createApp } = await import('./app.js');
const { pretend } = await import('./pretend.js');
const { createAuth } = await import('./auth.js');
export const { fs, auth } = fire({ projectId: process.env.GCLOUD_PROJECT });
export const model = pretend({ wait: [5, 30] });
const server = createApp({ fs, auth, model }).listen(0);
await new Promise((r) => server.once('listening', r));
export const stop = () => server.close();
export const tel = () => `+26377${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
export function person(session, more) {
  return async (method, path, body, status = 200) => {
    if (/\/pay$/.test(path)) body = { method: 'cash', currency: 'USD', ...body };
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-App': 'lydweb', ...(session && { Authorization: `Session ${session}` }), ...more }, body: body && JSON.stringify(body) });
    const j = await r.json();
    assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(j).slice(0, 300)}`);
    return j;
  };
}
const people = createAuth({ auth, fs, webKey: () => 'emulator' }); let boss;
export async function business(type = 'laundry', extra = {}) {
  const login = tel(), items = type === 'gym' ? [{ name: 'Monthly membership', price: '25', unit: 'month' }, { name: 'Day pass', price: '3', unit: 'day' }] : [{ name: 'Wash and fold', price: '2', unit: 'kg' }, { name: 'Suit', price: '7.50', unit: 'each' }, { name: 'Curtains', price: '', unit: 'kg' }];
  boss ??= (async () => { const b = tel(); await people.admin({ login: b, password: 'long enough', name: 'Boss' }); return person(await people.signIn(b, 'long enough')); })();
  const { id } = await (await boss)('POST', '/admin/shops', { type, name: `Test ${type}`, person: 'Owner', login, password: 'long enough', items, setup: 0, monthly: 0, ...extra });
  await fs.collection('agentAccounts').doc(id).delete(); // the tests of the subscriptions make their own
  const session = await people.signIn(login, 'long enough');
  const call = person(session), me = await call('GET', '/me');
  return { call, session, id, me, login };
}
export const online = (id) => fs.collection('agentLinks').doc(id).set({ shop: id, state: 'on', wanted: false, created: 1 }, { merge: true });
export const until = async (fn, ms = 8000) => { for (const end = Date.now() + ms; ;) { const v = await fn(); if (v) return v; assert.ok(Date.now() < end, 'it took too long'); await new Promise((r) => setTimeout(r, 40)); } };
