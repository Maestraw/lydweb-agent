// The address the portal talks to. owner: everything. staff: chats, customers and work; never the setup, the WhatsApp link or the team.
import express from 'express';
import { TYPES } from './types.js';
import { CONFIG } from './config.js';
import { createAuth } from './auth.js';
import { createBook } from './book.js';
import { shopRef, chatRef, waitingRef, receive, personWrote } from './queue.js';
import { answer, used } from './answer.js';
import { extract } from './extract.js';
import { newId, phone, cents, fail, problem, text, digits, today } from './util.js';

const OWNER = ['owner'], ANY = ['owner', 'staff'];
export const publicTypes = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, { label: t.label, customer: t.customer, members: !!t.members, fields: t.fields, items: t.items, jobs: t.jobs, tryAsk: t.tryAsk, reminder: t.reminder ?? null }]));

export function createApp({ fs, auth, model, webKey = () => 'emulator', pages = [] }) {
  const app = express(), people = createAuth({ auth, fs, webKey }), links = fs.collection('agentLinks');
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'private, no-store' }).vary('Origin');
    if (pages.includes(req.headers.origin)) {
      res.set('Access-Control-Allow-Origin', req.headers.origin);
      if (req.method === 'OPTIONS') return res.set({ 'Access-Control-Allow-Headers': 'authorization, content-type, x-app', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Max-Age': '7200' }).sendStatus(204);
    }
    return next(req.method !== 'GET' && req.headers['x-app'] !== 'lydweb' ? problem(403, 'Forbidden') : undefined);
  });
  app.use((req, res, next) => express.json({ limit: req.path === '/api/extract' ? '10mb' : '300kb' })(req, res, next));

  const recent = new Map();
  /** At most n times an hour for each server. */
  const slow = (key, n) => { const now = Date.now(), had = (recent.get(key) ?? []).filter((t) => now - t < 3600e3); if (had.length >= n) fail(429, 'Too many tries. Wait a while and try again.'); if (recent.size > 5000) recent.clear(); recent.set(key, [...had, now]); };
  const from = (req) => String(req.headers['x-forwarded-for']?.split(',').at(-1) ?? req.socket.remoteAddress).trim();
  const open = (method, path, fn) => app[method](`/api${path}`, async (req, res) => res.json((await fn(req)) ?? { ok: true }));
  /** fn(q): q.user, q.shopId, q.shop (the record), q.book, q.body, q.params, q.query */
  const route = (method, path, who, fn) => app[method](`/api${path}`, async (req, res) => {
    req.user = await people.who(req.headers.authorization) ?? fail(401, 'Please sign in.');
    if (!who.includes(req.user.role)) fail(403, 'Only the owner can do this.');
    req.shopId = req.user.shop;
    req.shop = (await shopRef(fs, req.shopId).get()).data() ?? fail(401, 'Please sign in.');
    req.book = createBook(fs, req.shopId, req.shop);
    req.body ??= {};
    res.json((await fn(req)) ?? { ok: true });
  });

  // ---------- the business ----------
  const items = (given, type) => (Array.isArray(given) ? given : []).slice(0, 300).map((i) => ({
    id: /^\w{4,40}$/.test(i.id ?? '') ? i.id : newId(), name: text(i.name, 80) || fail(400, 'Every line on the price list needs a name.'), price: cents(i.price, `price of ${text(i.name, 40)}`),
    unit: TYPES[type].items.units.includes(i.unit) ? i.unit : TYPES[type].items.units[0], note: text(i.note, 200),
  }));
  const row = (b, type) => ({
    name: text(b.name, 80) || fail(400, 'Enter the name of the business.'), about: text(b.about, 1000), address: text(b.address, 400), hours: text(b.hours, 400), payment: text(b.payment, 400), more: text(b.more, 4000),
    extra: Object.fromEntries(TYPES[type].fields.map((f) => [f.key, text(b.extra?.[f.key], 1000)])),
    faqs: (Array.isArray(b.faqs) ? b.faqs : []).slice(0, 60).map((f) => ({ q: text(f.q, 300), a: text(f.a, 800) })).filter((f) => f.q && f.a),
  });
  const typeOf = (v) => (Object.hasOwn(TYPES, v ?? '') ? v : fail(400, 'Choose what kind of business it is.'));
  open('get', '/types', () => publicTypes);
  open('post', '/setup', async (req) => {
    slow(from(req), 10); slow('all', 100);
    const b = req.body ?? {}, type = typeOf(b.type), id = newId();
    const shop = { type, ...row(b, type), items: items(b.items, type), agent: text(b.agent, 40) || 'the assistant', on: false, alert: phone(b.alert), pauseHours: CONFIG.PAUSE_HOURS, limit: CONFIG.FREE_REPLIES, created: Date.now() };
    const user = await people.add({ login: b.login, password: b.password, name: b.person, shop: id, role: 'owner' });
    try { await shopRef(fs, id).create(shop); } catch (e) { await people.remove(user); throw e; }
    return { session: await people.signIn(b.login, b.password) };
  });
  open('post', '/login', async (req) => { slow(`login ${from(req)}`, 60); return { session: await people.signIn(req.body?.login, req.body?.password) }; });
  // Reading a website or flyer is open to somebody who is setting up, so it is counted.
  open('post', '/extract', async (req) => { const u = await people.who(req.headers.authorization); slow(`read ${u?.id ?? from(req)}`, u ? 20 : 6); if (!u) slow('read all', 60); return extract(model, req.body ?? {}); });
  const view = (s) => ({ ...s, items: (s.items ?? []).map((i) => ({ ...i, price: i.price == null ? '' : String(i.price / 100) })) });
  route('get', '/me', ANY, async (q) => ({ user: q.user, shop: view(q.shop), type: publicTypes[q.shop.type], today: today(), link: (await links.doc(q.shopId).get()).data()?.state ?? 'off' }));
  route('put', '/shop', OWNER, async (q) => {
    const b = q.body, set = {};
    if (b.name !== undefined) Object.assign(set, row(b, q.shop.type));
    if (b.items) set.items = items(b.items, q.shop.type);
    if (b.agent !== undefined) set.agent = text(b.agent, 40) || 'the assistant';
    if (b.alert !== undefined) set.alert = phone(b.alert);
    if (b.pauseHours !== undefined) set.pauseHours = Math.min(168, Math.max(1, Number(b.pauseHours) || CONFIG.PAUSE_HOURS));
    if (b.on !== undefined) set.on = Boolean(b.on);
    if (b.texts) set.texts = Object.fromEntries([...q.book.type.jobs.stages.filter((s) => s.tell).map((s) => s.key), ...(q.book.type.reminder ? ['reminder'] : [])].filter((k) => text(b.texts[k], 600)).map((k) => [k, text(b.texts[k], 600)]));
    await shopRef(fs, q.shopId).update(set);
    q.book.log(q.user.name, b.on !== undefined ? `Switched the agent ${b.on ? 'on' : 'off'}` : 'Changed the setup');
  });
  route('get', '/home', ANY, async (q) => {
    const ref = shopRef(fs, q.shopId), chats = ref.collection('chats'), dayStart = Date.parse(`${today()}T00:00:00+02:00`), n = async (x) => (await x.count().get()).data().count;
    const [needs, chatsToday, openJobs, all, over, soon, replies, paid, link] = await Promise.all([
      chats.where('needsAt', '>', 0).orderBy('needsAt', 'desc').limit(30).get(), chats.where('last', '>=', dayStart).select('test').limit(1000).get().then((r) => r.docs.filter((d) => !d.data().test).length), n(ref.collection('jobs').where('open', '==', true)), n(ref.collection('customers')),
      q.book.type.members ? n(ref.collection('customers').where('paidUntil', '<', today())) : 0, q.book.type.members ? q.book.customers({ filter: 'soon' }).then((r) => r.length) : 0, used(fs, q.shopId, true), ref.collection('payments').where('day', '==', today()).get(), links.doc(q.shopId).get(),
    ]);
    return { link: link.data()?.state ?? 'off', on: q.shop.on, needs: needs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => c.needs && !c.test).map((c) => ({ id: c.id, name: c.name, phone: c.phone, needs: c.needs, at: c.needsAt })), chatsToday, openJobs, customers: all, over, soon, replies, limit: q.shop.limit, paid: paid.docs.reduce((a, d) => a + d.data().amount, 0) };
  });
  route('get', '/log', OWNER, async (q) => (await shopRef(fs, q.shopId).collection('log').orderBy('at', 'desc').limit(100).get()).docs.map((d) => ({ id: d.id, ...d.data() })));

  // ---------- chats ----------
  const brief = (id, c) => ({ id, name: c.name || '', phone: c.phone || '', preview: c.preview, lastWho: c.lastWho, last: c.last, unread: c.unread ?? 0, needs: c.needs || null, paused: (c.pausedUntil ?? 0) > Date.now(), pausedUntil: c.pausedUntil ?? 0, personal: !!c.personal, stopped: !!c.stopped });
  route('get', '/chats', ANY, async (q) => (await shopRef(fs, q.shopId).collection('chats').orderBy('last', 'desc').limit(150).get()).docs.filter((d) => !d.data().test).map((d) => brief(d.id, d.data())));
  const chatId = (q) => (/^[\w-]{1,80}$/.test(q.params.id) ? q.params.id : fail(404, 'Not found'));
  route('get', '/chats/:id', ANY, async (q) => {
    const ref = chatRef(fs, q.shopId, chatId(q)), [c, m] = await Promise.all([ref.get(), ref.collection('messages').orderBy('at', 'desc').limit(100).get()]);
    if (!c.exists) fail(404, 'Not found');
    return { ...brief(c.id, c.data()), busy: (c.data().seq ?? 0) > (c.data().handled ?? 0) && !((c.data().pausedUntil ?? 0) > Date.now()), messages: m.docs.map((d) => ({ id: d.id, ...d.data() })).reverse() };
  });
  route('post', '/chats/:id/read', ANY, (q) => chatRef(fs, q.shopId, chatId(q)).update({ unread: 0 }).then(() => null));
  route('post', '/chats/:id/send', ANY, async (q) => {
    const words = text(q.body.text, 4000) || fail(400, 'Write a message first.'), c = await chatRef(fs, q.shopId, chatId(q)).get();
    if (!c.exists) fail(404, 'Not found');
    if ((await links.doc(q.shopId).get()).data()?.state !== 'on') fail(400, 'WhatsApp is not linked, so nothing can be sent. Link it under Agent.');
    await personWrote(fs, q.shopId, c.id, { id: /^[\w-]{8,60}$/.test(q.body.key ?? '') ? q.body.key : undefined, text: words, by: q.user.name, hours: q.shop.pauseHours });
  });
  route('post', '/chats/:id/hand', ANY, async (q) => {
    const ref = chatRef(fs, q.shopId, chatId(q)), to = q.body.to;
    if (!['me', 'agent', 'private'].includes(to)) fail(400, 'Choose who answers.');
    await fs.runTransaction(async (t) => {
      const c = (await t.get(ref)).data() ?? fail(404, 'Not found');
      // Back to the agent: it answers what comes next, not what was said while a person had the chat.
      t.update(ref, to === 'me' ? { pausedUntil: Date.now() + 3650 * 86400e3, needs: null, needsAt: 0 } : to === 'agent' ? { pausedUntil: 0, personal: false, needs: null, needsAt: 0, handled: c.seq ?? 0 } : { personal: true, needs: null, needsAt: 0 });
      if (to !== 'agent') t.delete(waitingRef(fs, q.shopId, ref.id));
    });
  });
  /** Trying the agent out in the portal: the same agent and records, but nothing goes to WhatsApp. */
  route('post', '/try', OWNER, async (q) => {
    slow(`try ${q.shopId}`, 80);
    const id = `test-${q.user.id.slice(-12)}`, words = text(q.body.text, 1000) || fail(400, 'Write a message first.');
    if (q.body.fresh) await fs.recursiveDelete(chatRef(fs, q.shopId, id));
    await receive(fs, q.shopId, { chat: id, id: newId(), text: words, name: q.user.name, phone: phone(q.body.phone) ?? '+263000000000', test: true });
    // A chat for trying out does not keep quiet after it handed over, or trying would end there.
    await chatRef(fs, q.shopId, id).update({ pausedUntil: 0, personal: false, stopped: false, needs: null, needsAt: 0, lastIn: 0 });
    for (let i = 0; i < 25 && await answer({ fs, model }, q.shopId, id) === 'busy'; i++) await new Promise((r) => setTimeout(r, 1000));
    const [c, m] = await Promise.all([chatRef(fs, q.shopId, id).get(), chatRef(fs, q.shopId, id).collection('messages').orderBy('at', 'desc').limit(40).get()]);
    return { needs: c.data().needs || null, silent: !!c.data().personal, messages: m.docs.map((d) => ({ id: d.id, ...d.data() })).reverse() };
  });

  // ---------- WhatsApp ----------
  route('get', '/link', OWNER, async (q) => { const l = (await links.doc(q.shopId).get()).data() ?? {}; return { state: l.state ?? 'off', wanted: !!l.wanted, phone: l.phone ?? null, qr: l.state === 'scan' ? l.qr ?? null : null, code: l.state === 'scan' ? l.code ?? null : null, error: l.error ?? null }; });
  route('post', '/link', OWNER, async (q) => {
    slow(`link ${q.shopId}`, 30);
    // With a number, WhatsApp gives a code to type in: for owners who only have the one phone.
    const codeFor = q.body.phone ? digits(phone(q.body.phone)) : null;
    await links.doc(q.shopId).set({ shop: q.shopId, wanted: true, forget: false, state: 'starting', codeFor, qr: null, code: null, error: null, asked: Date.now() }, { merge: true });
    q.book.log(q.user.name, 'Started linking WhatsApp');
  });
  route('delete', '/link', OWNER, async (q) => { await links.doc(q.shopId).set({ shop: q.shopId, wanted: false, forget: true, qr: null, code: null, asked: Date.now() }, { merge: true }); q.book.log(q.user.name, 'Unlinked WhatsApp'); });

  // ---------- customers and work ----------
  route('get', '/customers', ANY, (q) => q.book.customers({ q: String(q.query.q ?? ''), filter: String(q.query.filter ?? '') }));
  route('get', '/customers/:id', ANY, (q) => q.book.customer(chatId(q)));
  route('post', '/customers', ANY, (q) => q.book.saveCustomer({ ...q.body, id: undefined }));
  route('put', '/customers/:id', ANY, (q) => q.book.saveCustomer({ ...q.body, id: chatId(q) }));
  route('post', '/customers/:id/remind', ANY, (q) => q.book.remind(chatId(q)));
  route('get', '/jobs', ANY, async (q) => (await q.book.jobs(q.query.all !== '1')).map((j) => ({ ...j, messages: Object.fromEntries(q.book.type.jobs.stages.filter((s) => s.tell).map((s) => [s.key, q.book.message(j, s.key)])) })));
  route('post', '/jobs', ANY, (q) => q.book.addJob({ ...q.body, by: q.user.name }, { id: /^[\w-]{8,60}$/.test(q.body.key ?? '') ? q.body.key : undefined }));
  route('put', '/jobs/:id', ANY, (q) => q.book.editJob(chatId(q), q.body));
  route('post', '/jobs/:id/move', ANY, (q) => q.book.moveJob(chatId(q), q.body.stage, q.body.tell !== false, q.user.name));
  route('post', '/pay', ANY, (q) => q.book.pay(q.body, q.user.name));

  // ---------- the team ----------
  route('get', '/team', OWNER, (q) => people.team(q.shopId));
  route('post', '/team', OWNER, async (q) => { if ((await people.team(q.shopId)).length >= 30) fail(400, 'That is the most people for one business.'); await people.add({ ...q.body, shop: q.shopId, role: q.body.role === 'owner' ? 'owner' : 'staff' }); });
  route('put', '/team/:id', OWNER, (q) => people.change(q.shopId, chatId(q), q.body, q.user));

  app.use('/api', () => fail(404, 'Not found'));
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : status === 413 ? 'That file is too large.' : err.message });
  });
  return app;
}
