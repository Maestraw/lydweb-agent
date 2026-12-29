import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { business, person, online, stop, tel, fs } from './testkit.js';
import { addTime, today } from './util.js';
import { isInside, extract } from './extract.js';
import { find, linked, said, suggest } from './facebook.js';
after(stop);
const outbox = async (id) => (await fs.collection('agentShops').doc(id).collection('outbox').get()).docs.map((d) => d.data());

test('signing in, roles, and one business never sees another', async () => {
  const a = await business(), b = await business('gym'), nobody = person();
  await nobody('GET', '/me', undefined, 401); await person('x.y')('GET', '/me', undefined, 401);
  await nobody('POST', '/login', { login: a.login, password: 'wrong wrong' }, 401);
  await nobody('POST', '/setup', { type: 'laundry', name: 'Copy', person: 'X', login: a.login, password: 'long enough' }, 400);
  await nobody('POST', '/setup', { type: 'constructor', name: 'X', person: 'X', login: tel(), password: 'long enough' }, 400);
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

test('gym: plans run by the calendar, early payment adds on, late payment starts today', async () => {
  assert.equal(addTime('2027-01-31', { months: 1 }), '2027-02-28'); assert.equal(addTime('2026-12-31', { months: 12 }), '2027-12-31'); assert.equal(addTime('2026-12-29', { days: 7 }), '2027-01-05');
  const g = await business('gym'), plan = g.me.shop.items[0].id, m = await g.call('POST', '/customers', { name: 'Tatenda', phone: tel() });
  assert.equal((await g.call('POST', '/pay', { customer: m.id, item: plan, amount: 25 })).paidUntil, addTime(today(), { months: 1 }));
  assert.equal((await g.call('POST', '/pay', { customer: m.id, item: plan, amount: 25 })).paidUntil, addTime(addTime(today(), { months: 1 }), { months: 1 }));
  await g.call('PUT', `/customers/${m.id}`, { name: 'Tatenda', phone: m.phone, paidUntil: addTime(today(), { days: -40 }) });
  assert.deepEqual((await g.call('GET', '/customers?filter=over')).map((c) => c.id), [m.id]); assert.equal((await g.call('GET', '/home')).over, 1);
  await g.call('POST', `/customers/${m.id}/remind`, {}, 400); await online(g.id);
  await g.call('POST', `/customers/${m.id}/remind`); await g.call('POST', `/customers/${m.id}/remind`);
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
