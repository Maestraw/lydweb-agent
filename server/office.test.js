// Lydweb's own side: who gets in, invoices by the month, payments in any currency, and sending each invoice once.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { business, person, stop, tel, fs, auth } from './testkit.js';
import { createAuth } from './auth.js';
import { billAll, sendInvoices } from './office.js';
import { addTime, today, took, upTo, paidWords } from './util.js';
after(stop);
const D = (n) => addTime(today(), { days: n }), noon = Date.parse(`${today()}T12:00:00+02:00`), login = tel(), people = createAuth({ auth, fs, webKey: () => 'x' });
await people.admin({ login, password: 'first password', name: 'Boss' }); const enter = async (password) => person((await person()('POST', '/login', { login, password })).session); let boss = await enter('first password');
const outbox = async (id) => (await fs.collection('agentShops').doc(id).collection('outbox').get()).docs.map((d) => d.data()), get = (id) => boss('GET', `/admin/shops/${id}`), acc = async (id) => (await get(id)).account;
const make = async (more) => { const own = tel(), r = await boss('POST', '/admin/shops', { type: 'gym', name: 'Paying gym', person: 'Nyasha Moyo', login: own, password: 'long enough', items: [{ name: 'Monthly', price: '40', unit: 'month' }], setup: '5', monthly: '10', first: true, send: true, ...more }); return { ...r, own }; };
const fields = (a, x) => ({ contact: a.contact, phone: a.phone, setup: a.setup / 100, monthly: a.monthly / 100, ...x });

test('only the admin gets in, and nobody can make themselves one', async () => {
  const a = await business('gym'), routes = [['GET', '/admin/overview'], ['GET', `/admin/shops/${a.id}`], ['GET', '/admin/settings'], ['GET', '/admin/invoices'], ['GET', '/admin/payments'], ['POST', '/admin/pay'], ['POST', '/admin/shops'], ['PUT', '/admin/settings'], ['PUT', `/admin/shops/${a.id}`]];
  for (const [m, p] of routes) { await a.call(m, p, m === 'GET' ? undefined : {}, 404); await person()(m, p, m === 'GET' ? undefined : {}, 401); }
  const l = tel(); await a.call('POST', '/team', { name: 'Sly', login: l, password: 'long enough', role: 'admin' }); assert.equal((await a.call('GET', '/team')).find((x) => x.name === 'Sly').role, 'staff');
  const me = (await a.call('GET', '/team')).find((x) => x.name === 'Sly'); await a.call('PUT', `/team/${me.id}`, { role: 'admin' }, 400); await a.call('POST', '/admin/shops', { type: 'gym', name: 'X', person: 'X', login: tel(), password: 'long enough', setup: 0, monthly: 0 }, 404); await boss('POST', '/admin/shops', { type: 'constructor', name: 'X', person: 'X', login: tel(), password: 'long enough', setup: 0, monthly: 0 }, 400);
  assert.deepEqual([(await boss('GET', '/me')).admin, (await a.call('GET', '/me')).admin], [true, undefined]); await boss('GET', '/customers', undefined, 403); await boss('GET', '/links', undefined, 403);
  await assert.rejects(people.admin({ login: a.login, password: 'long enough', name: 'x' }), { status: 400 });
  await people.admin({ login, password: 'second password' }); await person()('POST', '/login', { login, password: 'first password' }, 401); boss = await enter('second password');
});

test('the test server in the cloud has accounts of its own', async () => {
  const live = createAuth({ auth, fs, webKey: () => 'x' }), trial = createAuth({ auth, fs, webKey: () => 'x', space: 'test' }), who = `${tel()}`, id = await live.add({ login: who, password: 'live password', name: 'L', shop: 's', role: 'owner' }), other = await trial.add({ login: who, password: 'test password', name: 'T', shop: 's', role: 'owner' });
  assert.notEqual(id, other); await live.signIn(who, 'live password'); await trial.signIn(who, 'test password'); await assert.rejects(live.signIn(who, 'test password')); await assert.rejects(trial.signIn(who, 'live password')); await Promise.all([live.remove(id), trial.remove(other)]);
});

test('the admin opens a business and gives new passwords, and the history says so', async () => {
  const a = await business('gym'), b = await business('gym'), { session } = await person()('POST', '/login', { login, password: 'second password' }), as = (shop, s = session) => person(s, { 'X-Shop': shop });
  const c = await a.call('POST', '/customers', { name: 'Rudo', phone: tel() }), v = as(a.id); assert.deepEqual([(await v('GET', '/me')).shop.name, (await v('GET', '/me')).user.visiting, (await v('GET', '/customers')).map((x) => x.id)], ['Test gym', true, [c.id]]); assert.deepEqual(await as(b.id)('GET', '/customers'), []);
  await v('PUT', '/shop', { on: true }); await boss('POST', `/admin/shops/${a.id}/open`, {}); await as('nothing-here')('GET', '/me', undefined, 404); await boss('POST', '/admin/shops/nothing-here/open', {}, 404);
  // The same words from an owner open nothing: they stay in their own business.
  assert.deepEqual(await as(a.id, b.session)('GET', '/customers'), []); await as(a.id, b.session)('GET', `/customers/${c.id}`, undefined, 404); await person(undefined, { 'X-Shop': a.id })('GET', '/me', undefined, 401);
  const owner = (await get(a.id)).people[0], path = `/admin/shops/${a.id}/people/${owner.id}/password`; await b.call('POST', path, { password: 'stolen password' }, 404); await boss('POST', path, { password: 'short' }, 400); await boss('POST', path, {}, 400); await boss('POST', `/admin/shops/${b.id}/people/${owner.id}/password`, { password: 'wrong business' }, 404);
  await boss('POST', path, { password: 'kepa-7263-tumi' }); await person()('POST', '/login', { login: a.login, password: 'long enough' }, 401); await person()('POST', '/login', { login: a.login, password: 'kepa-7263-tumi' });
  const log = (await v('GET', '/log')).map((l) => `${l.who}: ${l.what}`).join('|'); for (const x of ['Switched the agent on', 'Opened the account', 'Gave Owner a new password']) assert.ok(log.includes(`Boss (Lydweb): ${x}`), x); assert.doesNotMatch(log, /kepa/);
});

test('every payment says how and in which currency', async () => {
  assert.throws(() => took({ amount: 5, currency: 'USD' }), /payment method/); assert.throws(() => took({ amount: 5, method: 'cash' }), /currency/); assert.throws(() => took({ amount: 5, method: 'cash', currency: 'ZWG' }), /ZiG makes \$1/); assert.throws(() => took({ amount: 5, method: 'constructor', currency: 'USD' })); assert.throws(() => took({ amount: 0, method: 'cash', currency: 'USD' }));
  const z = took({ amount: '1060', method: 'ecocash', currency: 'ZWG', rate: '26.5' }); assert.deepEqual([z.amount, z.given, z.rate], [4000, 106000, 26.5]); assert.equal(paidWords(z), 'ZiG 1,060 ($40)'); assert.equal(upTo({ amount: 4001, currency: 'ZWG' }, 4000), 4000); assert.equal(upTo({ amount: 4001, currency: 'USD' }, 4000), 4001);
  const g = await business('gym'), item = g.me.shop.items[0].id, c = await g.call('POST', '/customers', { name: 'Rudo', phone: tel(), debt: 10 });
  await g.call('POST', '/pay', { customer: c.id, item, amount: 25, method: '' }, 400); await g.call('POST', '/pay', { customer: c.id, item, amount: 25, currency: '' }, 400); await g.call('POST', '/pay', { customer: c.id, item, amount: 700, currency: 'ZWG' }, 400);
  await g.call('POST', '/pay', { customer: c.id, item, amount: 662.5, currency: 'ZWG', rate: 26.5, method: 'ecocash' }); await g.call('POST', '/pay', { customer: c.id, item: 'debt', amount: 170, currency: 'ZAR', rate: 17 }); await g.call('POST', '/pay', { customer: c.id, item, amount: 25 });
  assert.equal((await g.call('GET', `/customers/${c.id}`)).debt, 0); const r = await g.call('GET', `/report/${today().slice(0, 7)}`); assert.equal(r.taken, 6000); assert.deepEqual(r.currencies.map((x) => [x.key, x.given, x.total]), [['USD', 2500, 2500], ['ZWG', 66250, 2500], ['ZAR', 17000, 1000]]); assert.deepEqual((await g.call('GET', '/me')).shop.rates, { ZWG: 26.5, ZAR: 17 });
});

test('a new business is invoiced, the invoice goes out once, and is paid in parts', async () => {
  // The number that sends: linked at a business of our own.
  const us = await business('gym'), num = tel(); await boss('PUT', '/admin/settings', { setup: 20, monthly: 10, dueDays: 7, auto: true, pay: 'EcoCash 0771 000 000', sender: num }, 400);
  await fs.collection('agentLinks').doc(us.id).set({ shop: us.id, state: 'away', wanted: false, phone: num, created: 1 }); await boss('PUT', '/admin/settings', { setup: 20, monthly: 10, dueDays: 7, auto: true, pay: 'EcoCash 0771 000 000', sender: num }); await boss('PUT', '/admin/settings', { setup: 20, monthly: 10, dueDays: 7, words: '{total} {oops}' }, 400);
  const g = await make(); assert.equal(g.invoices.length, 1); let s = await get(g.id); assert.deepEqual([s.invoices[0].total, s.invoices[0].lines.map((l) => l.amount), s.account.next, s.invoices[0].told], [1500, [500, 1000], addTime(today(), { months: 1 }), 'soon']);
  assert.equal((await person((await person()('POST', '/login', { login: g.own, password: 'long enough' })).session)('GET', '/me')).shop.name, 'Paying gym', 'the owner can sign in'); await make({ login: g.own }).then(() => assert.fail(), (e) => assert.match(e.message, /already signs in/));
  await sendInvoices({ fs }, Date.parse(`${today()}T05:00:00+02:00`)); assert.equal((await outbox(us.id)).length, 0); await sendInvoices({ fs }, noon); s = await get(g.id); assert.match(s.invoices[0].why, /connecting/); assert.equal(s.invoices[0].told, 'soon', 'it waits');
  await fs.collection('agentLinks').doc(us.id).update({ state: 'on' }); await Promise.all([sendInvoices({ fs }, noon), sendInvoices({ fs }, noon)]); await sendInvoices({ fs }, noon); const out = await outbox(us.id); assert.equal(out.length, 1); assert.equal(out[0].to, `${g.own.slice(1)}@s.whatsapp.net`);
  assert.match(out[0].text, /^Hi Nyasha, here is your Lydweb Agent invoice INV-\d{5} for Paying gym\.\n\nSetup fee: \$5\nSubscription .* to .*: \$10\nTo pay: \$15\n\nPlease pay by .*\. How to pay: EcoCash 0771 000 000\.\n/); const chat = (await fs.collection('agentShops').doc(us.id).collection('chats').doc(g.own.slice(1)).get()).data(); assert.ok(chat.pausedUntil > Date.now() + 20 * 864e5, 'the agent keeps out');
  const inv = s.invoices[0].id, pay = (b, st) => boss('POST', '/admin/pay', { shop: g.id, for: inv, ...b }, st); await pay({ amount: 20 }, 400); await pay({ amount: 5, method: '' }, 400); const key = 'pay-key-1'; await pay({ amount: 5, key }); await pay({ amount: 5, key }); assert.equal((await boss('GET', `/admin/invoices/${encodeURIComponent(inv)}`)).paid, 500);
  await boss('POST', `/admin/invoices/${encodeURIComponent(inv)}/cancel`, { reason: 'x' }, 400); await pay({ amount: 265.1, currency: 'ZWG', rate: 26.5, method: 'ecocash', ref: 'EC1' }); s = await get(g.id); assert.deepEqual([s.invoices[0].state, s.payments.length], ['paid', 2]); await boss('POST', `/admin/invoices/${encodeURIComponent(inv)}/send`, {}, 400);
  // With the payment, the invoice goes back as a PDF that says it is paid.
  const paidId = s.payments[0].id, bill = async () => (await outbox(us.id)).filter((m) => /We received/.test(m.text)); assert.equal((await bill()).length, 0, 'only when asked'); await boss('POST', `/admin/payments/${paidId}/send`, {}); const [m] = await bill(); assert.match(m.text, /ZiG 265\.10 \(\$10\) \(EcoCash, ref EC1\).*invoice INV-\d+\. It is paid in full\./); assert.deepEqual([m.pdf.stamp.text, m.pdf.items.length, m.pdf.sums.length, m.pdf.sums.at(-1).b], ['PAID', 2, 4, '$0']); assert.match(m.pdf.file, /^Invoice INV-/); assert.match(out[0].pdf.file, /^Invoice INV-/);
  await pay({ for: 'other', note: 'x', amount: 1, method: 'ecocash', ref: 'EC1' }, 400); const ahead = await pay({ for: 'other', note: 'Training', amount: 2, send: true, key: 'other-key' }); assert.deepEqual([ahead.told, ahead.why], [true, null]); assert.ok((await bill()).some((x) => x.pdf.title.startsWith('Receipt LR-'))); await boss('POST', `/admin/payments/${ahead.id}/cancel`, { reason: 'test' }); await boss('POST', `/admin/payments/${paidId}/cancel`, { reason: 'bounced' }); await boss('POST', `/admin/payments/${paidId}/cancel`, { reason: 'x' }, 400); s = await get(g.id); assert.deepEqual([s.invoices[0].state, s.invoices[0].paid], ['open', 500]);
  await boss('POST', `/admin/invoices/${encodeURIComponent(inv)}/send`, {}); assert.match((await outbox(us.id)).map((x) => x.text).join(' '), /Already paid: \$5\nTo pay: \$10/);
  const o = await boss('GET', '/admin/overview'); assert.equal(o.shops.find((x) => x.id === g.id).owed, 1000); assert.equal(o.shops.find((x) => x.id === us.id).own, true); assert.ok(o.active >= 1 && o.monthly >= 1000 && !o.sender.why);
  assert.equal((await boss('GET', '/admin/payments')).rows.filter((p) => p.shop === g.id).length, 3);
});

test('each month is invoiced once, paid ahead is not invoiced, and pausing stops the agent', async () => {
  const g = await make({ send: false, next: D(3) }); assert.deepEqual((await get(g.id)).invoices.map((i) => [i.total, i.told]), [[500, 'no']], 'only the setup fee'); await billAll({ fs }); assert.equal((await get(g.id)).invoices.length, 1);
  await boss('PUT', `/admin/shops/${g.id}`, fields(await acc(g.id), { next: addTime(today(), { months: -2 }) })); await Promise.all([billAll({ fs }), billAll({ fs })]); await billAll({ fs });
  let s = await get(g.id); assert.equal(s.invoices.length, 4, 'three months, each once'); assert.equal(s.account.next > today(), true); assert.ok(s.invoices.every((i) => i.lines.length === 1));
  const was = s.account.next, p = await boss('POST', '/admin/pay', { shop: g.id, for: 'months', months: 3, amount: 30 }); assert.equal((await acc(g.id)).next, addTime(addTime(today(), { months: -2 }), { months: 6 })); await boss('POST', `/admin/payments/${p.id}/cancel`, { reason: 'x' }); assert.equal((await acc(g.id)).next, was);
  await boss('POST', '/admin/pay', { shop: g.id, for: 'setup', amount: 5 }, 400); const open = s.invoices[0].id; await boss('POST', `/admin/invoices/${encodeURIComponent(open)}/cancel`, {}, 400); await boss('POST', `/admin/invoices/${encodeURIComponent(open)}/cancel`, { reason: 'gift' }); await billAll({ fs }); assert.equal((await get(g.id)).invoices.filter((i) => i.state === 'cancelled').length, 1);
  const call = person((await person()('POST', '/login', { login: g.own, password: 'long enough' })).session); await call('PUT', '/shop', { on: true }); await boss('PUT', `/admin/shops/${g.id}`, fields(await acc(g.id), { status: 'paused' })); assert.equal((await call('GET', '/me')).shop.held, true); await call('POST', '/reminders', {}, 400);
  await boss('PUT', `/admin/shops/${g.id}`, fields(await acc(g.id), { status: 'paused', next: D(-40) })); await billAll({ fs }); assert.equal((await get(g.id)).invoices.length, 4, 'nothing while paused'); await boss('PUT', `/admin/shops/${g.id}`, fields(await acc(g.id), { status: 'active' })); assert.deepEqual([(await acc(g.id)).next, (await call('GET', '/me')).shop.held], [today(), false]);
  const x = await boss('POST', `/admin/shops/${g.id}/invoices`, { lines: [{ what: 'Training', amount: 15 }] }); assert.equal((await boss('GET', `/admin/invoices/${encodeURIComponent(x.id)}`)).total, 1500); await boss('POST', `/admin/shops/${g.id}/invoices`, { lines: [] }, 400);
  const self = await business('gym'); await boss('POST', '/admin/pay', { shop: self.id, for: 'setup', amount: 20 }, 400); await boss('PUT', `/admin/shops/${self.id}`, { contact: 'Tendai', phone: tel(), setup: 20, monthly: 0, first: false }); await boss('POST', '/admin/pay', { shop: self.id, for: 'setup', amount: 20 }); assert.equal((await acc(self.id)).setupDone, true);
});
