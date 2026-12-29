import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { business, person, online, stop, tel, fs } from './testkit.js';
import { addTime, today } from './util.js';
import { isInside, extract } from './extract.js';
import { find, linked, said, suggest } from './facebook.js';
import { standing, due } from './members.js';
import { morning, sendDue } from './daily.js';
import { knows } from './brain.js';
after(stop);
const outbox = async (id) => (await fs.collection('agentShops').doc(id).collection('outbox').get()).docs.map((d) => d.data());

test('signing in, roles, and one business never sees another', async () => {
  const a = await business(), b = await business('gym'), nobody = person();
  await nobody('GET', '/me', undefined, 401); await person('x.y')('GET', '/me', undefined, 401);
  await nobody('POST', '/login', { login: a.login, password: 'wrong wrong' }, 401);
  // There is no signing up, and nothing that costs money is open to strangers.
  await nobody('POST', '/setup', { type: 'laundry', name: 'X', person: 'X', login: tel(), password: 'long enough' }, 404); await nobody('GET', '/types', undefined, 401); await nobody('POST', '/extract', { type: 'laundry', text: 'x' }, 401); await nobody('GET', '/facebook?q=sparkle', undefined, 401);
  const c = await a.call('POST', '/customers', { name: 'Rudo', phone: tel() });
  await b.call('GET', `/customers/${c.id}`, undefined, 404);
  const login = tel(); await a.call('POST', '/team', { name: 'Tino', login, password: 'long enough', role: 'staff' });
  const staff = person((await nobody('POST', '/login', { login, password: 'long enough' })).session);
  await staff('GET', '/customers'); await staff('PUT', '/shop', { on: true }, 403); await staff('GET', '/links', undefined, 403); await staff('GET', '/team', undefined, 403);
  const t = (await a.call('GET', '/team')).find((x) => x.role === 'staff');
  await b.call('PUT', `/team/${t.id}`, { active: false }, 404);
  await a.call('PUT', `/team/${t.id}`, { active: false });
  await nobody('POST', '/login', { login, password: 'long enough' }, 401);
  await a.call('PUT', `/team/${(await a.call('GET', '/team')).find((x) => x.role === 'owner').id}`, { active: false }, 400);
});

test('laundry: an order goes through its steps, and the customer is told once', async () => {
  const a = await business(), item = a.me.shop.items, phone = tel();
  const j = await a.call('POST', '/jobs', { key: 'same-key-1', phone, name: 'Chipo Moyo', stage: 'received', lines: [{ item: item[0].id, qty: 2.5 }, { item: item[1].id, qty: 1 }] });
  assert.equal(j.total, 1250); assert.equal(j.no, 1);
  assert.equal((await a.call('POST', '/jobs', { key: 'same-key-1', phone, name: 'Chipo Moyo', lines: [] })).no, 1, 'pressing twice makes one order');
  let m = await a.call('POST', `/jobs/${j.id}/move`, { stage: 'ready' });
  assert.equal(m.told, false); assert.match(m.why, /not linked/);
  await a.call('POST', `/jobs/${j.id}/move`, { stage: 'washing' }); await online(a.id);
  m = await a.call('POST', `/jobs/${j.id}/move`, { stage: 'ready' }); assert.equal(m.told, true);
  await a.call('POST', `/jobs/${j.id}/move`, { stage: 'ready' });
  const sent = await outbox(a.id); assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'Hi Chipo, your clothes are ready. Order 1. To pay: $12.50. Test laundry'); assert.equal(sent[0].to, `${phone.slice(1)}@s.whatsapp.net`);
  await a.call('POST', '/pay', { job: j.id, amount: '20' }, 400);
  await a.call('POST', '/pay', { key: 'same-key-2', job: j.id, amount: '12.50' }); await a.call('POST', '/pay', { key: 'same-key-2', job: j.id, amount: '12.50' });
  await a.call('POST', `/jobs/${j.id}/move`, { stage: 'done', tell: false }); await a.call('POST', `/jobs/${j.id}/move`, { stage: 'nonsense' }, 400);
  const c = await a.call('GET', `/customers/${phone.slice(1)}`); assert.equal(c.jobs[0].paid, 1250); assert.equal(c.payments.length, 1);
  assert.equal((await a.call('GET', '/jobs')).length, 0); assert.equal((await a.call('GET', '/jobs?all=1')).length, 1);
  assert.equal((await a.call('GET', '/home')).paid, 1250);
});

test('gym: plans run by the calendar, early payment adds on, late payment starts today unless they kept coming', async () => {
  assert.equal(addTime('2027-01-31', { months: 1 }), '2027-02-28'); assert.equal(addTime('2026-12-31', { months: 12 }), '2027-12-31'); assert.equal(addTime('2026-12-29', { days: 7 }), '2027-01-05');
  const g = await business('gym'), plan = g.me.shop.items[0].id, m = await g.call('POST', '/customers', { name: 'Tatenda', phone: tel() });
  assert.equal((await g.call('POST', '/pay', { customer: m.id, item: plan, amount: 25 })).paidUntil, addTime(today(), { months: 1 }));
  assert.equal((await g.call('POST', '/pay', { customer: m.id, item: plan, amount: 25 })).paidUntil, addTime(addTime(today(), { months: 1 }), { months: 1 }));
  await g.call('PUT', `/customers/${m.id}`, { name: 'Tatenda', phone: m.phone, paidUntil: addTime(today(), { days: -40 }) });
  assert.deepEqual((await g.call('GET', '/customers?filter=over')).map((c) => c.id), [m.id]); assert.equal((await g.call('GET', '/home')).over, 1);
  await g.call('POST', `/customers/${m.id}/remind`, {}, 400); await online(g.id);
  await g.call('POST', `/customers/${m.id}/remind`); await g.call('POST', `/customers/${m.id}/remind`, undefined, 400);
  const sent = await outbox(g.id); assert.equal(sent.length, 1, 'once a day'); assert.match(sent[0].text, /^Hi Tatenda, your membership at Test gym ended on /);
  assert.equal((await g.call('POST', '/pay', { customer: m.id, item: plan, amount: 25 })).paidUntil, addTime(today(), { months: 1 }));
  const phone = tel(), moved = await g.call('PUT', `/customers/${m.id}`, { name: 'Tatenda', phone }); assert.equal(moved.id, phone.slice(1)); assert.equal(moved.paidUntil, addTime(today(), { months: 1 }));
  assert.equal((await g.call('GET', `/customers?q=${phone.replace('+263', '0')}`)).length, 1); assert.equal((await g.call('GET', '/customers?q=tat')).length, 1);
});

test('reading a website never reaches the inside of the network', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '172.20.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1', '0.0.0.0', '100.64.1.1']) assert.equal(isInside(ip), true, ip);
  assert.equal(isInside('41.60.1.1'), false); assert.equal(isInside('2a00:1450::1'), false);
  const a = await business();
  for (const url of ['http://127.0.0.1:8115/', 'http://localhost/', 'http://169.254.169.254/computeMetadata/v1/', 'http://[::1]/', 'file:///etc/passwd', 'http://2130706433/']) await a.call('POST', '/extract', { type: 'laundry', url }, 400);
});

test('a Facebook page is found by name or link, and read', async () => {
  const some = find('Sparkle Laundry Services', 'laundry'); assert.ok(some.length && some.length <= 6); const one = some[0]; assert.match(one.name, /^Sparkle Laundry/);
  for (const q of ["sparkle laundry serv", "sparklelaundryservices", "SPARKLE LAUNDRY SERVICES"]) assert.equal(find(q, "laundry")[0]?.id, one.id, q);
  assert.ok(find('Sparkl laundry services', 'laundry').some((p) => p.id === one.id), 'a letter missing'); assert.deepEqual(find('a'), []); assert.deepEqual(find('zzqqxx vvkkjj'), []);
  for (const [v, want] of [['https://www.facebook.com/myshop/', 'myshop'], ['m.facebook.com/myshop?ref=x', 'myshop'], ['https://www.facebook.com/profile.php?id=100012345', '100012345'], ['https://facebook.com/people/My-Shop/100012345/', '100012345'], ['https://www.facebook.com/share/1AbCdEf/', 'share/1AbCdEf'],
    ['https://facebook.com.evil.co/x', null], ['https://evil.co/facebook.com/x', null], ['https://facebook.com@evil.co/x', null], ['https://www.facebook.com/groups/1234567', null], ['https://www.facebook.com/', null]]) assert.equal(linked(v), want, v);
  const html = '<meta property="og:title" content="Test &amp; Co | Harare " /><meta property="og:description" content="We wash" /><meta property="og:image" content="https://a.fbcdn.net/x.jpg?a=1&amp;b=2" />{"text":"1 Test Road\\u002C Harare"}';
  assert.equal(said(html).name, 'Test & Co'); assert.match(said(html).words, /1 Test Road, Harare/); assert.equal(said('<meta property="og:title" content="Log into Facebook" />'), null);
  const asked = [], read = async (u) => { asked.push(u); return html; }, blocked = async () => { throw new Error('no'); };
  assert.deepEqual((await suggest('facebook.com/testco', 'laundry', read))[0], { id: 'testco', name: 'Test & Co', where: 'facebook.com/testco', photo: 'https://a.fbcdn.net/x.jpg?a=1&b=2' });
  let given; await extract({ read: async (parts) => { given = parts[1].text; return { name: 'Test' }; } }, { type: 'laundry', facebook: one.id }, read); assert.match(given, /1 Test Road/); assert.deepEqual(asked, ['https://www.facebook.com/testco', `https://www.facebook.com/${one.id}`]);
  const little = await extract({}, { type: 'laundry', facebook: one.id }, blocked); assert.equal(little.name, one.name); assert.equal(little.little, true);
  await assert.rejects(extract({}, { type: 'laundry', facebook: 'groups/1234567' }, read), { status: 400 }); assert.equal(asked.length, 2);
});

test('gym: what members owe, reminders, receipts, cancelled payments, leaving, notices and the report', async () => {
  const g = await business('gym'), [month, pass] = g.me.shop.items.map((i) => i.id), D = (n) => addTime(today(), { days: n }), add = (name, more) => g.call('POST', '/customers', { name, phone: tel(), planId: month, ...more }), get = (c) => g.call('GET', `/customers/${c.id}`);
  const item = { name: 'Monthly membership', id: 'x', unit: 'month', price: 2500 }, S = { items: [item] }, c0 = (paidUntil, x) => ({ name: 'A', planId: 'x', paidUntil, ...x });
  assert.deepEqual([['2027-01-31', '2027-01-31'], ['2027-01-30', '2027-01-31'], ['2026-12-31', '2027-01-31'], ['2026-12-31', '2027-02-01'], ['2026-12-31', '2027-03-01']].map(([u, now]) => standing(S, c0(u), now).owed), [0, 2500, 2500, 5000, 7500], 'one more each time a new month begins');
  assert.equal(standing({ items: [{ ...item, unit: 'day' }] }, c0('2027-01-01'), '2027-03-01').owed, 0, 'a day pass is not owed again');
  assert.deepEqual([['2027-01-04', {}], ['2027-01-05', {}], ['2027-01-04', { remBefore: '2027-01-04' }], ['2027-01-01', {}], ['2026-12-31', {}], ['2026-12-20', { remLate: '2026-12-26' }], ['2026-12-20', { remLate: '2026-12-25' }], ['2026-12-20', { remLate: '2026-12-01', remFor: '2026-12-20', remTimes: 4 }]].map(([u, x]) => due(S, c0(u, x), '2027-01-01')), ['before', null, null, 'due', 'late', null, 'late', null]);
  const rudo = await add('Rudo Late', { paidUntil: D(-3) }), tino = await add('Tino Today', { paidUntil: D(0) }), fari = await add('Fari Fine', { paidUntil: D(25) }), newOne = await add('New One', { joined: D(-2) });
  assert.equal(newOne.paidUntil, D(-2)); assert.equal((await get(newOne)).owed, 2500); await g.call('POST', '/customers', { name: 'X', phone: tel(), joined: D(3) }, 400);
  let o = await g.call('GET', '/members/overview'); assert.deepEqual([o.members, o.over, o.owed, o.remind, o.ending.length], [4, 2, 5000, 3, 1]);
  await g.call('POST', '/reminders', {}, 400); await online(g.id); await free(g.id);
  assert.equal((await g.call('POST', `/customers/${rudo.id}/remind`)).at, null); assert.equal((await g.call('POST', '/reminders', {})).planned, 2); assert.equal((await g.call('POST', '/reminders', {})).planned, 0); assert.equal((await g.call('GET', '/reminders')).filter((r) => r.at).length, 2); await goOut(g.id);
  let out = await outbox(g.id); assert.equal(out.length, 3); assert.match(out.find((x) => x.chat === rudo.id).text, /ended on .* and \$25 is due/); assert.match(out.find((x) => x.chat === tino.id).text, /ends today. It is \$25/); assert.equal((await g.call('GET', '/reminders/sent')).length, 3);
  // They kept coming: the new month begins where the old one ended. The same reference is not taken twice.
  const p = await g.call('POST', '/pay', { customer: rudo.id, item: month, amount: 50, times: 2, carry: true, method: 'ecocash', ref: 'MP1' }); assert.equal(p.paidUntil, addTime(D(-3), { months: 2 })); await g.call('POST', '/pay', { customer: fari.id, item: month, amount: 25, method: 'ecocash', ref: 'MP1' }, 400); await g.call('POST', '/pay', { customer: fari.id, item: month, amount: 25, day: D(1) }, 400);
  assert.equal((await g.call('POST', `/payments/${p.id}/send`)).why, null); out = await outbox(g.id); assert.match(out.find((x) => x.chat === rudo.id && /receipt/.test(x.text)).text, /receipt R-00001\n.*\$50 \(EcoCash, ref MP1\)/);
  await g.call('POST', '/pay', { customer: fari.id, item: pass, amount: 3 }); assert.equal((await get(fari)).paidUntil, D(25), 'a day pass leaves the plan alone');
  const p2 = await g.call('POST', '/pay', { customer: rudo.id, item: month, amount: 25 }); await g.call('POST', `/payments/${p.id}/cancel`, { reason: 'wrong' }, 400); await g.call('POST', `/payments/${p2.id}/cancel`, {}, 400); await g.call('POST', `/payments/${p2.id}/cancel`, { reason: 'wrong person' }); await g.call('POST', `/payments/${p2.id}/cancel`, { reason: 'x' }, 400);
  assert.equal((await get(rudo)).paidUntil, p.paidUntil); await g.call('POST', `/payments/${p.id}/cancel`, { reason: 'bounced' }); assert.deepEqual([(await get(rudo)).paidUntil, (await get(rudo)).payments.length], [D(-3), 2]);
  await g.call('POST', `/customers/${rudo.id}/left`, { left: true }); assert.equal((await get(rudo)).state, 'left'); assert.deepEqual((await g.call('GET', '/customers?filter=left')).map((c) => c.id), [rudo.id]); await g.call('POST', `/customers/${rudo.id}/remind`, {}, 400);
  o = await g.call('GET', '/members/overview'); assert.deepEqual([o.members, o.owed, o.taken], [3, 2500, 300]); await g.call('POST', `/customers/${rudo.id}/left`, { left: false }); assert.equal((await get(rudo)).paidUntil, D(-3));
  // Notices: the agent knows them, and they go to the right people once.
  const n = await g.call('POST', '/notices', { title: 'Closed Friday', body: 'We are closed on New Year.', to: 'all' }); await g.call('POST', '/notices', { title: 'Old', body: 'gone', to: 'all', until: D(-1) }); const late = await g.call('POST', '/notices', { title: 'Pay up', body: 'secret', to: 'over' });
  const shop = (await g.call('GET', '/me')).shop; assert.match(knows({ ...shop, items: [] }), /Closed Friday: We are closed/); assert.doesNotMatch(knows({ ...shop, items: [] }), /gone|secret/); assert.deepEqual(await g.call('GET', '/notices/reach'), { all: 4, ok: 2, over: 2 });
  assert.equal((await g.call('POST', `/notices/${n.id}/send`)).planned, 4); await g.call('POST', `/notices/${n.id}/send`, undefined, 400); assert.equal((await g.call('POST', `/notices/${late.id}/send`)).planned, 2); await goOut(g.id); out = (await outbox(g.id)).filter((x) => x.slow && /Closed|Pay up/.test(x.text)); assert.equal(out.length, 6);
  const r = await g.call('GET', `/report/${today().slice(0, 7)}`); assert.deepEqual([r.taken, r.payments, r.reminders, r.stood.members, r.months.length, r.months[5].total, r.methods[0].name], [300, 1, 3, 4, 6, 300, 'Cash']); await g.call('GET', '/report/2099-01', undefined, 400);
  const login = tel(); await g.call('POST', '/team', { name: 'Desk', login, password: 'long enough', role: 'staff' }); const desk = person((await person()('POST', '/login', { login, password: 'long enough' })).session);
  await desk('GET', '/members/overview'); await desk('GET', `/report/${today().slice(0, 7)}`, undefined, 403); await desk('POST', '/notices', { title: 'a', body: 'b' }, 403); await desk('POST', `/payments/${p.id}/cancel`, { reason: 'x' }, 403);
  const l = await business(); await l.call('GET', '/reminders', undefined, 404); await l.call('GET', `/report/${today().slice(0, 7)}`, undefined, 404);
  // By itself, only where the owner switched it on.
  const a = await add('Auto', { paidUntil: D(2) }); assert.equal((await morning({ fs })).some(([id]) => id === g.id), false); await g.call('PUT', '/shop', { remind: { auto: true, before: 3, again: 7 } }); assert.equal((await g.call('GET', '/reminders')).filter((r) => r.at).length, 1, 'planned at once'); assert.equal((await morning({ fs })).find(([id]) => id === g.id)[1], 0); await goOut(g.id); assert.ok((await get(a)).reminded); await g.call('PUT', '/shop', { remind: { auto: true, before: 99, again: 7 } }, 400);
});

test('gym: old debt of new and existing members, and the words of the reminders', async () => {
  const g = await business('gym'), month = g.me.shop.items[0].id, D = (n) => addTime(today(), { days: n }), get = (c) => g.call('GET', `/customers/${c.id}`), put = (c, b, s) => g.call('PUT', `/customers/${c.id}`, { name: c.name, phone: c.phone, ...b }, s); await online(g.id);
  const add = (name, more) => g.call('POST', '/customers', { name, phone: tel(), planId: month, ...more }), ok = await add('Ona Old', { paidUntil: D(20), debt: '40' }), late = await add('Lena Late', { paidUntil: D(-3), debt: '10.50' }), was = await add('Wes Was', { paidUntil: D(20) });
  assert.deepEqual([(await get(ok)).owed, (await get(ok)).state, (await get(late)).owed, (await get(was)).owed], [4000, 'ok', 3550, 0]);
  await put(was, { debt: 15 }); assert.equal((await get(was)).owed, 1500); await put(was, { note: 'x' }); assert.equal((await get(was)).debt, 1500, 'left alone when not sent'); await put(was, { debt: '-5' }, 400); await put(was, { debt: '' }); assert.equal((await get(was)).owed, 0);
  assert.match((await g.call('GET', '/log')).map((l) => l.what).join('|'), /Old debt of Wes Was: \$0 to \$15/);
  const o = await g.call('GET', '/members/overview'); assert.deepEqual([o.members, o.over, o.owed], [3, 2, 7550]); assert.equal((await g.call('GET', '/customers?filter=over')).length, 2); assert.deepEqual(await g.call('GET', '/notices/reach'), { all: 3, ok: 1, over: 2 });
  await g.call('PUT', '/shop', { texts: { late: 'Hello {name}, pay {owde}' } }, 400); await g.call('PUT', '/shop', { texts: { late: 'Hello {name}, {owed} please.' } });
  assert.deepEqual((await g.call('GET', '/reminders')).map((r) => r.text).sort(), ['Hello Lena, $35.50 please.', 'Hi Ona, you still have an old balance of $40 at Test gym. If you have already paid, please tell us so we can put it right.']);
  await free(g.id); assert.equal((await g.call('POST', '/reminders', {})).planned, 2); await goOut(g.id); assert.equal((await g.call('GET', '/reminders')).length, 0); await put(ok, { paidUntil: D(2) }); assert.match((await g.call('GET', '/reminders'))[0].text, /to carry on. You also have an old balance of \$40\./);
  // Part of the debt is paid; the plan stays as it was. Cancelled, the debt is back.
  const until = (await get(ok)).paidUntil; await g.call('POST', '/pay', { customer: ok.id, item: 'debt', amount: 50 }, 400); const p = await g.call('POST', '/pay', { customer: ok.id, item: 'debt', amount: 15 }); assert.deepEqual([(await get(ok)).debt, (await get(ok)).paidUntil], [2500, until]);
  await g.call('POST', '/pay', { customer: ok.id, item: month, amount: 25 }); assert.equal((await get(ok)).debt, 2500); await g.call('POST', `/payments/${p.id}/cancel`, { reason: 'wrong' }); assert.equal((await get(ok)).debt, 4000);
  await g.call('POST', '/pay', { customer: was.id, item: 'debt', amount: 5 }, 400); await g.call('POST', `/customers/${late.id}/left`, { left: true }); assert.equal((await get(late)).owed, 1050); assert.equal((await g.call('GET', '/members/overview')).owed, 4000);
});

/** Room all day long, whatever the hour the tests run at. */
async function free(id) { await fs.collection('agentShops').doc(id).update({ 'remind.from': '00:00', 'remind.to': '23:59', 'remind.limit': 20 }); }
/** As if the time of everything that waits had come, today. */
async function goOut(id) { for (const d of (await fs.collection('agentSends').where('shop', '==', id).get()).docs) await d.ref.update({ at: Date.now() - 1000, day: today() }); await sendDue({ fs }); }
