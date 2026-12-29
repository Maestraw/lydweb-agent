import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { business, stop, tel, fs, until } from '../server/testkit.js';
import { chatRef, notify } from '../server/queue.js';
import { locker, session } from './sessions.js';
import { onePerson, readMessage } from './link.js';
import { startWorker } from './worker.js';
import pino from 'pino';
after(stop);
const logger = pino({ level: 'silent' }), locks = locker('ab'.repeat(32));
/** A pretend WhatsApp: what each phone number sent, and every socket opened. */
function whatsapp(phone, { scan = true } = {}) {
  const w = { sent: [], sockets: [], failNext: 0 };
  w.connect = (o) => {
    const s = { ev: new EventEmitter(), user: { id: `${phone.slice(1)}:7@s.whatsapp.net` }, o, sendPresenceUpdate: async () => {}, end: () => { s.over = true; }, logout: async () => { s.out = true; }, requestPairingCode: async () => 'ABCD1234',
      sendMessage: async (to, m, x) => { if (w.failNext-- > 0) throw new Error('no'); w.sent.push({ to, text: m.text, id: x.messageId }); } };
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

test('scan, talk, restart, unlink', async () => {
  const b = await business(), phone = tel(), w = whatsapp(phone), one = work(w); await one.begin;
  await b.call('POST', '/link', {}); await until(async () => (await b.call('GET', '/link')).qr === 'qr-text'); last(w).open(); await until(async () => (await state(b)).state === 'on'); assert.equal((await state(b)).phone, phone);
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
  await b.call('DELETE', '/link'); await until(async () => (await state(b)).state === 'off' && !(await state(b)).forget); assert.equal(last(w).out, true); assert.equal((await fs.collection('agentSessions').doc(b.id).get()).exists, false);
  await two.stop();
});

test('typing a code, a code that ran out, a phone that unlinked, and a number used twice', async () => {
  const b = await business(), w = whatsapp(tel()), one = work(w); await one.begin;
  await b.call('POST', '/link', { phone: '0771234567' }); await until(async () => (await b.call('GET', '/link')).code === 'ABCD1234');
  last(w).close(408); await until(async () => (await state(b)).state === 'off'); assert.match((await state(b)).error, /ran out/);
  await b.call('POST', '/link', {}); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  const other = await business(); await other.call('POST', '/link', {}); await until(async () => (await state(other)).state === 'scan'); last(w).open(); await until(async () => /already linked/.test((await state(other)).error ?? ''));
  w.sockets.at(-2).close(401); await until(async () => /unlinked on the phone/.test((await state(b)).error ?? '')); await one.stop();
});

test('the database fails for a moment while unlinking: the program goes on and finishes it later', async () => {
  const b = await business(), w = whatsapp(tel()); let bad = 0;
  const shaky = new Proxy(fs, { get: (t, k) => (k === 'recursiveDelete' && bad > 0 ? async () => { bad -= 1; throw new Error('pretend: database busy'); } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  const one = work(w, { fs: shaky }); await one.begin; await b.call('POST', '/link', {}); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  bad = 2; await b.call('DELETE', '/link'); await until(async () => (await state(b)).state === 'off' && !(await state(b)).forget); assert.equal(bad, 0); assert.equal((await fs.collection('agentSessions').doc(b.id).get()).exists, false);
  await one.stop();
});

test('when one program dies, another takes over its businesses', async () => {
  const b = await business(), w = whatsapp(tel()), one = work(w); await one.begin; await b.call('POST', '/link', {}); await until(async () => (await state(b)).state === 'scan'); last(w).open(); await until(async () => (await state(b)).state === 'on');
  await fs.collection('agentWorkers').doc('dead').set({ at: Date.now() - 60000 }); await one.stop(); await fs.collection('agentLinks').doc(b.id).update({ owner: 'dead' });
  const n = w.sockets.length, two = work(w); await two.begin; await until(() => w.sockets.length === n + 1); assert.equal((await state(b)).owner, two.id); await new Promise((r) => setTimeout(r, 700)); assert.equal(w.sockets.length, n + 1, 'opened once'); await two.stop();
});
