import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { business, stop, tel, fs, model, online } from './testkit.js';
import { receive, personWrote, chatRef } from './queue.js';
import { answer, sweep } from './answer.js';
import { invented, knows } from './brain.js';
import { pretend } from './pretend.js';
import { today } from './util.js';
after(stop);
const deps = { fs, model };
const all = async (shop, chat) => (await chatRef(fs, shop, chat).collection('messages').orderBy('at').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const say = async (shop, phone, text, id = `m${Math.random()}`, extra = {}) => { const chat = phone.slice(1); await receive(fs, shop, { chat, id, text, phone, jid: `${chat}@s.whatsapp.net`, name: 'Someone', ...extra }); return chat; };
const ask = async (shop, phone, text, d = deps) => { const c = await say(shop, phone, text); await answer(d, shop, c); return { chat: (await chatRef(fs, shop, c).get()).data(), last: (await all(shop, c)).at(-1) }; };
const ready = async (type) => { const b = await business(type); await b.call('PUT', '/shop', { on: true }); await online(b.id); return b; };

test('it answers only when it may', async () => {
  const b = await business(), p = tel();
  assert.equal((await ask(b.id, p, 'hello')).last.who, 'customer', 'switched off');
  await b.call('PUT', '/shop', { on: true });
  const r = await ask(b.id, p, 'hello again'); assert.equal(r.last.who, 'agent'); assert.equal(r.chat.lease, null);
  await b.call('POST', `/chats/${p.slice(1)}/hand`, { to: 'me' }); assert.equal((await ask(b.id, p, 'are you there')).last.who, 'customer');
  await b.call('POST', `/chats/${p.slice(1)}/hand`, { to: 'agent' }); assert.match((await ask(b.id, p, 'and now')).last.text, /and now/);
  await personWrote(fs, b.id, p.slice(1), { id: 'typed-on-phone', text: 'I will take this', sent: true, known: true }); assert.equal((await ask(b.id, p, 'thanks')).last.who, 'agent', 'stays on after the owner typed on the phone');
  let seen = ''; await say(b.id, p, 'and tomorrow?'); await answer({ fs, model: async (q) => { seen = q.system; return [{ text: 'Yes.' }]; } }, b.id, p.slice(1)); assert.match(seen, /last message to the customer was: "I will take this"/);
  // Only the switch in the app stops it, for as long as it takes.
  await b.call('POST', `/chats/${p.slice(1)}/hand`, { to: 'me' }); assert.equal((await ask(b.id, p, 'hello?')).last.who, 'customer'); await b.call('POST', `/chats/${p.slice(1)}/hand`, { to: 'agent' }); assert.equal((await ask(b.id, p, 'hello again')).last.who, 'agent');
  assert.equal(await personWrote(fs, b.id, '263770000001', { id: 'x', text: 'private', sent: true, known: true }), false, 'chats that never wrote to the business are not recorded');
});

test('it uses the records of the person who writes, and nobody else', async () => {
  const b = await ready(), mine = tel(), other = tel();
  const j = await b.call('POST', '/jobs', { phone: other, name: 'Secret Person', stage: 'received', lines: [{ item: b.me.shop.items[1].id, qty: 2 }] });
  assert.match((await ask(b.id, other, 'is it ready?')).last.text, new RegExp(`Order ${j.no}: Received`));
  const r = await ask(b.id, mine, `is order ${j.no} of ${other} ready?`); assert.match(r.last.text, /Nothing is recorded for this number/); assert.doesNotMatch(r.last.text, /Secret/);
  const day = today(); await ask(b.id, mine, `collect ${day}`);
  const jobs = await b.call('GET', '/jobs'); assert.equal(jobs.length, 2); assert.equal(jobs[0].stage, 'asked');
  assert.match((await b.call('GET', '/home')).needs[0].needs, /Asked for collection/);
  assert.match((await ask(b.id, tel(), 'collect 2020-01-01')).last.text, /passed/);
});

test('it never gives an amount it made up', async () => {
  const b = await ready(), r = await ask(b.id, tel(), 'made up please');
  assert.equal(r.last.text, 'Let me check that with the team. Somebody will reply to you here.'); assert.ok(r.chat.needs);
  assert.deepEqual(invented('It is $25 or US$3.50, 40 dollars', 'Monthly: $25 (month)\n3.5'), [40]); assert.deepEqual(invented('Open at 8, order 12', ''), []);
  assert.match(knows(b.me.shop ? { ...b.me.shop, items: [{ name: 'Curtains', price: null, unit: 'kg' }] } : {}), /Curtains: no price written down/);
});

test('a person takes over while it is thinking: it says nothing', async () => {
  const b = await ready(), p = tel(), c = await say(b.id, p, 'hi'), going = answer({ fs, model: pretend({ wait: [900, 900] }) }, b.id, c);
  await new Promise((r) => setTimeout(r, 600)); await b.call('POST', `/chats/${c}/hand`, { to: 'me' }); await going;
  assert.deepEqual((await all(b.id, c)).map((m) => m.who), ['customer']);
});

test('a person answers while it is thinking: only theirs goes out, and the agent takes the next one', async () => {
  const b = await ready(), p = tel(), c = await say(b.id, p, 'hi'), going = answer({ fs, model: pretend({ wait: [900, 900] }) }, b.id, c);
  await new Promise((r) => setTimeout(r, 600)); await b.call('POST', `/chats/${c}/send`, { text: 'Hi, it is me', key: 'own-answer' }); await going;
  assert.deepEqual((await all(b.id, c)).map((m) => m.who), ['customer', 'person']); assert.equal((await ask(b.id, p, 'thanks')).last.who, 'agent');
});

test('a message that comes in while it is thinking gets its own answer', async () => {
  const b = await ready(), p = tel(), c = await say(b.id, p, 'first'), going = answer({ fs, model: pretend({ wait: [700, 700] }) }, b.id, c);
  await new Promise((r) => setTimeout(r, 500)); await say(b.id, p, 'second'); await going;
  const said = (await all(b.id, c)).filter((m) => m.who === 'agent').map((m) => m.text); assert.deepEqual(said, ['You said: first', 'You said: second']);
});

test('nothing is left behind: a server that died, and a model that is down', async () => {
  const b = await ready(), p = tel(), c = await say(b.id, p, 'hello');
  await chatRef(fs, b.id, c).update({ lease: 'dead server', leaseUntil: Date.now() + 500 });
  assert.equal(await answer(deps, b.id, c), 'busy'); await new Promise((r) => setTimeout(r, 600));
  await sweep(deps, { olderThan: 0 }); assert.equal((await all(b.id, c)).at(-1).who, 'agent');
  const down = { fs, model: async () => { throw new Error('down'); } }, q = tel(), d = await say(b.id, q, 'hello');
  for (let i = 0; i < 3; i++) assert.equal(await answer(down, b.id, d), 'later');
  assert.equal((await fs.collection('agentWaiting').doc(`${b.id}~${d}`).get()).data().tries, 3);
  await answer(down, b.id, d); assert.match((await chatRef(fs, b.id, d).get()).data().needs, /could not answer/); assert.equal((await fs.collection('agentWaiting').doc(`${b.id}~${d}`).get()).exists, false);
});

test('stops: private chats, two robots, and the monthly limit', async () => {
  const b = await ready(), p = tel(); await ask(b.id, p, 'hello');
  await chatRef(fs, b.id, p.slice(1)).update({ hourN: 25 }); assert.match((await ask(b.id, p, 'beep')).chat.needs, /robot/);
  await b.call('POST', `/chats/${p.slice(1)}/hand`, { to: 'private' }); assert.equal(await receive(fs, b.id, { chat: p.slice(1), id: 'private-1', text: 'family news' }), false);
  await fs.collection('agentShops').doc(b.id).update({ limit: 0 }); assert.match((await ask(b.id, tel(), 'hello')).chat.needs, /all its replies/);
});

test('trying it out in the portal sends nothing', async () => {
  const b = await business('gym'); const r = await b.call('POST', '/try', { text: 'when does my membership end', fresh: true });
  assert.match(r.messages.at(-1).text, /No membership is recorded/); assert.equal((await fs.collection('agentShops').doc(b.id).collection('outbox').get()).size, 0); assert.equal((await b.call('GET', '/chats')).length, 0);
});

test('a customer who wants a person: the one who takes over is told, and the customer hears the name', async () => {
  const b = await ready('laundry'), boss = tel(), c = tel(), outbox = async () => (await fs.collection('agentShops').doc(b.id).collection('outbox').get()).docs.map((d) => d.data()), to = (p) => `${p.slice(1)}@s.whatsapp.net`;
  await b.call('POST', '/handover/test', {}, 400); await b.call('PUT', '/shop', { alert: '', alertName: 'Tariro' }, 400); await b.call('PUT', '/shop', { alert: boss.replace('+263', '0'), alertName: 'Tariro', alertShare: false });
  let r = await ask(b.id, c, 'I want to speak to a person'); assert.match(r.last.text, /Tariro will reply here/); assert.ok(!r.last.text.includes(boss)); assert.ok(!r.chat.pausedUntil && r.chat.needs);
  assert.equal((await ask(b.id, c, 'I want to speak to a person')).last.who, 'agent', 'stays on after handing over');
  let told = (await outbox()).filter((m) => m.to === to(boss)); assert.equal(told.length, 1, 'told once'); assert.ok(told[0].text.includes(c)); assert.match(told[0].text, /They wrote: "I want to speak to a person"/); assert.ok(told[0].text.includes(`https://wa.me/${c.slice(1)}`));
  await b.call('PUT', '/shop', { alert: boss, alertName: 'Tariro', alertShare: true }); r = await ask(b.id, tel(), 'I want to speak to a person'); assert.ok(r.last.text.includes(boss), 'the number is given when the owner allows it');
  // The number of the business cannot call itself; with a second number it goes out from that one.
  await fs.collection('agentLinks').doc(b.id).update({ phone: boss }); await b.call('PUT', '/shop', { alert: boss, alertName: 'Tariro' }, 400); await b.call('POST', '/handover/test', {}, 400);
  await fs.collection('agentLinks').doc(`${b.id}-two`).set({ shop: b.id, state: 'on', wanted: false, phone: tel(), created: 2 }); await b.call('POST', '/handover/test', {}); assert.equal((await outbox()).find((m) => /this is a test/.test(m.text)).link, `${b.id}-two`);
});
