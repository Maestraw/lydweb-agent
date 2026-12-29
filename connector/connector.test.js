import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { business, stop, tel, fs, until } from '../server/testkit.js';
import { chatRef, notify } from '../server/queue.js';
import { locker, session } from './sessions.js';
import { onePerson, readMessage } from './link.js';
import { drawPdf } from './pdf.js';
import { startWorker } from './worker.js';
import pino from 'pino';
after(stop);
const logger = pino({ level: 'silent' }), locks = locker('ab'.repeat(32));
/** A pretend WhatsApp: what each phone number sent, and every socket opened. */
function whatsapp(phone, { scan = true } = {}) {
  const w = { sent: [], sockets: [], failNext: 0 };
  w.connect = (o) => {
    const s = { ev: new EventEmitter(), user: { id: `${phone.slice(1)}:7@s.whatsapp.net` }, o, sendPresenceUpdate: async () => {}, end: () => { s.over = true; }, logout: async () => { s.out = true; }, requestPairingCode: async () => 'ABCD1234',
      sendMessage: async (to, m, x) => { if (w.failNext-- > 0) throw new Error('no'); w.sent.push({ to, text: m.text ?? m.caption, id: x.messageId, ...(m.document && { file: m.fileName, type: m.mimetype, bytes: m.document }) }); } };
    w.sockets.push(s);
    s.open = () => { o.auth.creds.me = { id: s.user.id }; o.auth.creds.account = { details: Buffer.from('x') }; s.ev.emit('creds.update'); s.ev.emit('connection.update', { connection: 'open' }); };
    s.close = (code) => s.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: code } } } });
    s.come = (from, text, id, more = {}) => s.ev.emit('messages.upsert', { messages: [{ key: { remoteJid: from, id, ...more }, message: { conversation: text }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: 'Rudo' }], type: 'notify' });
    setTimeout(() => (o.auth.creds.account || !scan ? s.open() : s.ev.emit('connection.update', { qr: 'qr-text' })), 10);
    return s;
  };
  return w;
}
const work = (w, more = {}) => startWorker({ fs, locks, logger, beat: 200, connect: w.connect, pace: [5, 10], ...more });
const state = async (b) => (await fs.collection('agentLinks').doc(b.id).get()).data();
const last = (w) => w.sockets.at(-1);

test('what counts as a message', () => {
  for (const [j, yes] of [['263771@s.whatsapp.net', true], ['123@lid', true], ['123-456@g.us', false], ['status@broadcast', false], ['1@newsletter', false], [undefined, false]]) assert.equal(onePerson(j), yes, j);
  assert.deepEqual(readMessage({ audioMessage: {} }), { kind: 'voice note', text: '[voice note]' }); assert.deepEqual(readMessage({ imageMessage: { caption: 'my receipt' } }), { kind: 'picture', text: '[picture] my receipt' });
  assert.equal(readMessage({ reactionMessage: { text: '👍' } }), null); assert.equal(readMessage({ protocolMessage: {} }), null); assert.equal(readMessage(undefined), null);
});

test('the link is stored locked, and only opens in its own place', async () => {
  const b = await business(), s = await session(fs, b.id, locks, logger); s.auth.creds.me = { id: 'SECRETNUMBER' }; await s.save(); await s.auth.keys.set({ session: { 'a.0': Buffer.from('SECRETKEY') } });
  const raw = (await fs.collection('agentSessions').doc(b.id).get()).data().v; assert.equal(Buffer.from(raw).includes('SECRETNUMBER'), false);
  const again = await session(fs, b.id, locks, logger); assert.equal(again.auth.creds.me.id, 'SECRETNUMBER'); assert.equal(Buffer.from((await again.auth.keys.get('session', ['a.0']))['a.0']).toString(), 'SECRETKEY');
  await assert.rejects(session(fs, b.id, locker('cd'.repeat(32)), logger)); assert.throws(() => locks.open(raw, 'another-shop'));
});

test('a paid invoice and a receipt go out as a PDF, once, and as words when it cannot be drawn', async () => {
  const b = await business('gym'), num = tel(), w = whatsapp(num), c = await b.call('POST', '/customers', { name: 'Rudo Moyo', phone: tel() });
  const k = work(w); await k.begin;
  try {
    await b.call('POST', '/links', {}); await until(async () => (await b.call('GET', '/links')).list[0]?.qr === 'qr-text'); last(w).open(); await until(async () => (await state(b)).state === 'on');
    const pay = { key: 'pdf-pay-key', customer: c.id, item: b.me.shop.items[0].id, amount: 662.5, currency: 'ZWG', rate: 26.5, method: 'ecocash', ref: 'E9', send: true }; assert.equal((await b.call('POST', '/pay', pay)).why, null); await b.call('POST', '/pay', pay);
    await until(() => w.sent.length); await new Promise((r) => setTimeout(r, 300)); assert.equal(w.sent.length, 1, 'pressed twice, sent once'); const [m] = w.sent; assert.deepEqual([m.file, m.type, m.bytes.subarray(0, 5).toString()], ['Receipt R-00001.pdf', 'application/pdf', '%PDF-']); assert.match(m.text, /We received ZiG 662\.50 \(\$25\) \(EcoCash, ref E9\)/);
    // Taken, and refused a moment later: the chat says so.
    const said = async () => (await b.call('GET', `/chats/${c.phone.slice(1)}`)).messages.at(-1); last(w).ev.emit('messages.update', [{ key: { id: w.sent[0].id }, update: { status: 3 } }]); assert.equal((await said()).state, 'sent'); last(w).ev.emit('messages.update', [{ key: { id: w.sent[0].id }, update: { status: 0, messageStubParameters: ['463'] } }]); await until(async () => (await said()).state === 'failed'); assert.match((await said()).error, /does not let this number write/);
    await notify(fs, b.id, { phone: c.phone, id: 'broken-pdf', text: 'only words', pdf: { file: 'x.pdf' } }); await until(() => w.sent.length === 2); assert.deepEqual([w.sent[1].text, w.sent[1].file], ['only words', undefined]);
  } finally { await k.stop(); await fs.collection('agentLinks').doc(b.id).delete(); }
  assert.ok((await drawPdf({ title: 'T', from: 'F', items: Array.from({ length: 80 }, (_, i) => ({ a: `Line ${i} with a long name that goes on and on and on, to the next line`, b: '$1' })) })).length > 2000);
});

test('scan, talk, restart, unlink', async () => {
  const b = await business(), phone = tel(), w = whatsapp(phone), one = work(w); await one.begin;
  await b.call('POST', '/links', {}); await until(async () => (await b.call('GET', '/links')).list[0]?.qr === 'qr-text'); last(w).open(); await until(async () => (await state(b)).state === 'on'); assert.equal((await state(b)).phone, phone);
  const c = tel(), chat = c.slice(1), jid = `${chat}@s.whatsapp.net`;
  last(w).come(jid, 'hello', 'IN1'); last(w).come(jid, 'hello', 'IN1'); last(w).come('5@g.us', 'group', 'G1'); last(w).come('777@lid', 'hidden number', 'IN2', { remoteJidAlt: `263771234567@s.whatsapp.net` });
  await until(async () => (await b.call('GET', '/chats')).length === 2); assert.equal((await b.call('GET', `/chats/${chat}`)).messages.length, 1); assert.equal((await b.call('GET', '/chats/263771234567')).phone, '+263771234567');
  await b.call('POST', `/chats/${chat}/send`, { text: 'from the portal', key: 'send-key-1' }); await until(() => w.sent.length === 1); assert.equal(w.sent[0].to, jid);
  await until(async () => (await b.call('GET', `/chats/${chat}`)).messages.at(-1).state === 'sent'); assert.equal((await fs.collection('agentShops').doc(b.id).collection('outbox').get()).size, 0);
  // Its own message coming back is not the owner typing on the phone; another one is.
  last(w).come(jid, 'from the portal', w.sent[0].id, { fromMe: true }); last(w).come(jid, 'typed on the phone', 'MINE1', { fromMe: true }); last(w).come('263779999999@s.whatsapp.net', 'to a friend', 'MINE2', { fromMe: true });
  await until(async () => (await b.call('GET', `/chats/${chat}`)).messages.length === 3); assert.equal((await b.call('GET', '/chats')).length, 2);
  // WhatsApp refuses twice: it is tried again and arrives once.
  w.failNext = 2; assert.equal(await notify(fs, b.id, { phone: c, text: 'ready!' }), null); await until(() => w.sent.length === 2, 12000);
  // The connection drops, then the program is restarted: no new scan, and what waited goes out.
  const before = w.sockets.length; last(w).close(428); await until(() => w.sockets.length > before && last(w).ev); await until(async () => (await state(b)).state === 'on');
  await one.stop(); assert.equal((await state(b)).owner, null); await notify(fs, b.id, { phone: c, text: 'while away' });
  const two = work(w); await two.begin; await until(() => w.sent.at(-1).text === 'while away');
  assert.equal(new Set(w.sent.map((m) => m.id)).size, w.sent.length);
  await b.call('DELETE', `/links/${b.id}`); await until(async () => !(await state(b))); assert.equal(last(w).out, true); assert.equal((await fs.collection('agentSessions').doc(b.id).get()).exists, false);
  await two.stop();
});

test('typing a code, a code that ran out, a phone that unlinked, and a number used twice', async () => {
  const b = await business(), w = whatsapp(tel()), one = work(w); await one.begin;
  await b.call('POST', '/links', { phone: '0771234567' }); await until(async () => (await b.call('GET', '/links')).list[0]?.code === 'ABCD1234');
  last(w).close(408); await until(async () => (await state(b)).state === 'off'); assert.match((await state(b)).error, /ran out/);
  await b.call('POST', `/links/${b.id}`, {}); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  const other = await business(); await other.call('POST', '/links', {}); await until(async () => (await state(other)).state === 'scan'); last(w).open(); await until(async () => /already linked/.test((await state(other)).error ?? ''));
  w.sockets.at(-2).close(401); await until(async () => /unlinked on the phone/.test((await state(b)).error ?? '')); await one.stop();
});

test('the database fails for a moment while unlinking: the program goes on and finishes it later', async () => {
  const b = await business(), w = whatsapp(tel()); let bad = 0;
  const shaky = new Proxy(fs, { get: (t, k) => (k === 'recursiveDelete' && bad > 0 ? async () => { bad -= 1; throw new Error('pretend: database busy'); } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  const one = work(w, { fs: shaky }); await one.begin; await b.call('POST', '/links', {}); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  bad = 2; await b.call('DELETE', `/links/${b.id}`); await until(async () => !(await state(b))); assert.equal(bad, 0); assert.equal((await fs.collection('agentSessions').doc(b.id).get()).exists, false);
  await one.stop();
});

test('when one program dies, another takes over its businesses', async () => {
  const b = await business(), w = whatsapp(tel()), one = work(w); await one.begin; await b.call('POST', '/links', {}); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  await fs.collection('agentWorkers').doc('dead').set({ at: Date.now() - 60000 }); await one.stop(); await fs.collection('agentLinks').doc(b.id).update({ owner: 'dead' });
  const n = w.sockets.length, two = work(w); await two.begin; await until(() => w.sockets.length === n + 1); assert.equal((await state(b)).owner, two.id); await new Promise((r) => setTimeout(r, 700)); assert.equal(w.sockets.length, n + 1, 'opened once'); await two.stop();
});

test('two numbers of one business: one chat for a customer, answered from the number they wrote to', async () => {
  for (const d of (await fs.collection('agentLinks').where('wanted', '==', true).get()).docs) await d.ref.delete(); // left by the test before
  const b = await business(), p1 = tel(), p2 = tel(), w = whatsapp(p1), v = whatsapp(p2), one = work(w, { connect: (o) => (v.on ? v : w).connect(o) }); await one.begin;
  await b.call('POST', '/links', { name: 'Avondale' }); await until(() => last(w)); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  v.on = true; const { id } = await b.call('POST', '/links', { name: 'Milton Park' }), second = () => state({ id }); assert.notEqual(id, b.id);
  await until(async () => (await second()).state === 'scan'); last(v).open(); await until(async () => (await second()).state === 'on');
  assert.deepEqual((await b.call('GET', '/me')).numbers.map((n) => [n.name, n.phone, n.state]), [['Avondale', p1, 'on'], ['Milton Park', p2, 'on']]);
  const c = tel(), chat = c.slice(1), jid = `${chat}@s.whatsapp.net`, send = (text, n) => b.call('POST', `/chats/${chat}/send`, { text, key: `two-key-${n}` });
  last(w).come(jid, 'hello Avondale', 'A1'); await until(async () => (await b.call('GET', '/chats')).length === 1); await send('one', 1); await until(() => w.sent.length === 1);
  last(v).come(jid, 'hello Milton Park', 'B1'); await until(async () => (await b.call('GET', '/chats'))[0].link === id); await send('two', 2); await until(() => v.sent.length === 1);
  assert.deepEqual([w.sent.map((m) => m.text), v.sent.map((m) => m.text)], [['one'], ['two']]); assert.equal((await b.call('GET', '/chats')).length, 1); assert.equal((await b.call('GET', `/chats/${chat}`)).messages.length, 4);
  // Its own numbers do not talk to each other, or the agent would answer itself for ever.
  last(v).come(`${p1.slice(1)}@s.whatsapp.net`, 'from our other number', 'B2'); last(w).come(`${tel().slice(1)}@s.whatsapp.net`, 'somebody else', 'A2'); await until(async () => (await b.call('GET', '/chats')).length === 2); await new Promise((r) => setTimeout(r, 300)); assert.equal((await b.call('GET', '/chats')).length, 2);
  // Somebody new gets the main number, and the owner chooses which that is.
  await notify(fs, b.id, { phone: tel(), text: 'new one' }); await until(() => w.sent.length === 2); await b.call('PUT', `/links/${id}`, { main: true }); await notify(fs, b.id, { phone: tel(), text: 'new two' }); await until(() => v.sent.length === 2);
  // A number that is away for a moment is waited for; one that is unlinked is replaced by the other, and the other goes on.
  await fs.collection('agentLinks').doc(id).update({ state: 'away' }); assert.match(await notify(fs, b.id, { phone: c, text: 'x' }), /connecting again/); await fs.collection('agentLinks').doc(id).update({ state: 'on' });
  await b.call('DELETE', `/links/${id}`); await until(async () => !(await second())); assert.equal(last(v).out, true); assert.equal((await fs.collection('agentSessions').doc(id).get()).exists, false); assert.ok(!last(w).out); assert.equal((await state(b)).state, 'on');
  assert.equal(await notify(fs, b.id, { phone: c, text: 'from the one that is left' }), null); await until(() => w.sent.at(-1).text === 'from the one that is left');
  const other = await business(); await other.call('DELETE', `/links/${b.id}`, undefined, 404); await other.call('PUT', `/links/${b.id}`, { name: 'x' }, 404); await one.stop();
});

test('a notice to many goes out slowly, and an answer does not wait for it', async () => {
  for (const d of (await fs.collection('agentLinks').where('wanted', '==', true).get()).docs) await d.ref.delete();
  const b = await business('gym'), w = whatsapp(tel()), one = work(w, { slowPace: [700, 800] }); await one.begin; await b.call('POST', '/links', {}); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  for (let i = 0; i < 3; i++) await notify(fs, b.id, { phone: tel(), text: `slow ${i}`, slow: true }); await until(() => w.sent.length === 1); await notify(fs, b.id, { phone: tel(), text: 'answer' });
  const began = Date.now(); await until(() => w.sent.length === 4); assert.equal(w.sent[1].text, 'answer'); assert.ok(Date.now() - began > 1000); await one.stop();
});
