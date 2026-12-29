// The address the portal talks to. owner: everything. staff: chats, customers and work; never the setup, the WhatsApp link or the team.
import express from 'express';
import { TYPES } from './types.js';
import { CONFIG } from './config.js';
import { createAuth } from './auth.js';
import { createBook } from './book.js';
import { createOffice } from './office.js';
import { hoursOf } from './plan.js';
import { shopRef, chatRef, waitingRef, receive, personWrote, numbers, sendFrom, dropWaiting, alertFrom, out } from './queue.js';
import { answer, used } from './answer.js';
import { extract, page } from './extract.js';
import { suggest } from './facebook.js';
import { newId, phone, cents, fail, problem, text, digits, today, isDay } from './util.js';

const OWNER = ['owner'], ANY = ['owner', 'staff'];
const REMIND_WORDS = ['name', 'shop', 'date', 'price', 'owed', 'debt', 'pay'];
export const publicTypes = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, { label: t.label, customer: t.customer, members: !!t.members, fields: t.fields, items: t.items, jobs: t.jobs, tryAsk: t.tryAsk, remind: t.remind ?? null }]));

export function createApp({ fs, auth, model, webKey = () => 'emulator', pages = [], space }) {
  const app = express(), people = createAuth({ auth, fs, webKey, space }), links = fs.collection('agentLinks');
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'private, no-store' }).vary('Origin');
    if (pages.includes(req.headers.origin)) {
      res.set('Access-Control-Allow-Origin', req.headers.origin);
      if (req.method === 'OPTIONS') return res.set({ 'Access-Control-Allow-Headers': 'authorization, content-type, x-app, x-shop', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Max-Age': '7200' }).sendStatus(204);
    }
    return next(req.method !== 'GET' && req.headers['x-app'] !== 'lydweb' ? problem(403, 'Forbidden') : undefined);
  });
  app.use((req, res, next) => express.json({ limit: req.path === '/api/extract' ? '10mb' : '300kb' })(req, res, next));

  const recent = new Map();
  /** At most n times an hour for each server. */
  const slow = (key, n) => { const now = Date.now(), had = (recent.get(key) ?? []).filter((t) => now - t < 3600e3); if (had.length >= n) fail(429, 'Too many tries. Wait a while and try again.'); if (recent.size > 5000) recent.clear(); recent.set(key, [...had, now]); };
  const from = (req) => String(req.headers['x-forwarded-for']?.split(',').at(-1) ?? req.socket.remoteAddress).trim();
  const open = (method, path, fn) => app[method](`/api${path}`, async (req, res) => res.json((await fn(req)) ?? { ok: true }));
  const idOf = (v) => (/^[\w~-]{1,140}$/.test(v ?? '') ? v : fail(404, 'Not found'));
  /** fn(q): q.user, q.shopId, q.shop (the record), q.book, q.body, q.params, q.query */
  const route = (method, path, who, fn) => app[method](`/api${path}`, async (req, res) => {
    req.user = await people.who(req.headers.authorization) ?? fail(401, 'Please sign in.');
    // The admin may open any business and then has what its owner has. The name says so in the history of the business.
    const visit = req.user.role === 'admin' && req.headers['x-shop'] ? idOf(req.headers['x-shop']) : null;
    if (visit) req.user = { ...req.user, role: 'owner', shop: visit, name: `${req.user.name} (Lydweb)`, visiting: true };
    if (!who.includes(req.user.role)) fail(403, 'Only the owner can do this.');
    req.shopId = req.user.shop;
    req.shop = (await shopRef(fs, req.shopId).get()).data() ?? fail(visit ? 404 : 401, visit ? 'Not found' : 'Please sign in.');
    req.book = createBook(fs, req.shopId, req.shop);
    req.body ??= {};
    res.json((await fn(req)) ?? { ok: true });
  });

  // ---------- Lydweb's own side ----------
  const office = createOffice({ fs });
  /** Only for the admin. Somebody else hears that there is nothing here. */
  const admin = (method, path, fn) => open(method, `/admin${path}`, async (req) => { const u = await people.who(req.headers.authorization) ?? fail(401, 'Please sign in.'); if (u.role !== 'admin') fail(404, 'Not found'); req.user = u; req.body ??= {}; return fn(req); });
  app.get('/api/me', async (req, res, next) => { const u = await people.who(req.headers.authorization); return u?.role === 'admin' && !req.headers['x-shop'] ? res.json({ admin: true, user: { name: u.name, role: u.role }, today: today(), rates: (await office.settings()).rates }) : next(); });
  admin('get', '/overview', () => office.overview());
  admin('get', '/shops/:id', async (q) => { const id = idOf(q.params.id), s = await office.shop(id); return { ...s, people: (await people.team(id)).map(({ id: user, name, login, role, active }) => ({ id: user, name, login, role, active })) }; });
  const visitLog = async (q, what) => { const id = idOf(q.params.id); if (!(await shopRef(fs, id).get()).exists) fail(404, 'Not found'); await shopRef(fs, id).collection('log').add({ at: Date.now(), who: `${q.user.name} (Lydweb)`, what }); };
  admin('post', '/shops/:id/open', (q) => visitLog(q, 'Opened the account'));
  /** Signs them out everywhere; they come back in with the new password. */
  admin('post', '/shops/:id/people/:user/password', async (q) => {
    const id = idOf(q.params.id), user = idOf(q.params.user), one = (await people.team(id)).find((p) => p.id === user) ?? fail(404, 'Not found'); if (!q.body.password) fail(400, 'Enter the new password.');
    await people.change(id, user, { password: q.body.password }, q.user); await visitLog(q, `Gave ${one.name} a new password`);
  });
  admin('post', '/shops', async (q) => {
    const b = q.body, tel = phone(b.contactPhone) ?? (String(b.login).includes('@') ? fail(400, 'Enter the WhatsApp number the invoices go to.') : phone(b.login)); cents(b.setup, 'setup fee') ?? fail(400, 'Enter the setup fee.'); cents(b.monthly, 'monthly fee') ?? fail(400, 'Enter the monthly fee.'); if (b.next && !isDay(b.next)) fail(400, 'That day does not look right.'); // before anything is made
    const id = await makeShop(b), r = await office.saveAccount(id, { contact: b.person, phone: tel, setup: b.setup, monthly: b.monthly, next: b.next, first: b.first, send: b.send }, q.user.name);
    return { id, invoices: r?.invoices ?? [] };
  });
  admin('put', '/shops/:id', (q) => office.saveAccount(idOf(q.params.id), q.body, q.user.name));
  admin('post', '/shops/:id/invoices', (q) => office.addInvoice(idOf(q.params.id), q.body, q.user.name));
  admin('get', '/invoices', (q) => office.invoices(q.query.all !== '1'));
  admin('get', '/invoices/:id', (q) => office.invoice(idOf(q.params.id)));
  admin('post', '/invoices/:id/send', async (q) => { const r = await office.send(idOf(q.params.id)); if (r.why) fail(400, `Not sent: ${r.why}.`); });
  admin('post', '/invoices/:id/cancel', (q) => office.cancelInvoice(idOf(q.params.id), q.body.reason, q.user.name));
  admin('get', '/payments', (q) => office.payments(q.query.month));
  admin('post', '/pay', async (q) => { const r = await office.pay(q.body, q.user.name); return q.body.send ? { ...r, told: true, why: await office.sendPaid(r.id, false).then((x) => x.why, () => 'something went wrong') } : r; });
  admin('post', '/payments/:id/send', async (q) => { const r = await office.sendPaid(idOf(q.params.id)); if (r.why) fail(400, `Not sent: ${r.why}.`); });
  admin('post', '/payments/:id/cancel', (q) => office.cancelPay(idOf(q.params.id), q.body.reason, q.user.name));
  admin('get', '/settings', async () => { const s = await office.settings(); return { ...s, senders: await office.senders() }; });
  admin('post', '/password', async (q) => { slow(`password ${q.user.id}`, 10); return { session: await people.changeMine(q.user.id, q.body.old, q.body.password) }; });
  admin('put', '/settings', (q) => office.saveSettings(q.body));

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
  /** For anybody who is signed in, the admin too. */
  const inside = (method, path, fn) => open(method, path, async (req) => { req.user = await people.who(req.headers.authorization) ?? fail(401, 'Please sign in.'); return fn(req); });
  inside('get', '/types', () => publicTypes);
  /** A new business with its owner. Only the admin makes one: there is no signing up. */
  async function makeShop(b) {
    const type = typeOf(b.type), id = newId();
    const shop = { type, ...row(b, type), items: items(b.items, type), agent: text(b.agent, 40) || 'the assistant', on: false, alert: phone(b.alert), alertName: text(b.alertName, 40), alertShare: Boolean(b.alertShare), pauseHours: CONFIG.PAUSE_HOURS, limit: CONFIG.FREE_REPLIES, created: Date.now() };
    const user = await people.add({ login: b.login, password: b.password, name: b.person, shop: id, role: 'owner' });
    try { await shopRef(fs, id).create(shop); } catch (e) { await people.remove(user); throw e; }
    return id;
  }
  open('post', '/login', async (req) => { slow(`login ${from(req)}`, 60); return { session: await people.signIn(req.body?.login, req.body?.password) }; });
  // Reading a website, flyer or Facebook page costs something, so it is counted.
  inside('post', '/extract', async (req) => { slow(`read ${req.user.id}`, 20); return extract(model, req.body ?? {}); });
  inside('get', '/facebook', async (req) => { const q = text(req.query.q, 500), link = /\.com/i.test(q); slow(`${link ? 'link' : 'find'} ${req.user.id}`, link ? 20 : 300); return suggest(q, req.query.kind, page); });
  const view = (s) => ({ ...s, items: (s.items ?? []).map((i) => ({ ...i, price: i.price == null ? '' : String(i.price / 100) })) });
  /** How the numbers are together: on when any of them works. */
  const linked = (all) => ({ link: ['on', 'away', 'scan', 'starting'].find((s) => all.some((l) => l.state === s)) ?? 'off', numbers: all.map((l) => ({ id: l.id, name: l.name ?? '', phone: l.phone ?? '', state: l.state ?? 'off' })) });
  route('get', '/me', ANY, async (q) => ({ user: q.user, shop: view(q.shop), type: publicTypes[q.shop.type], today: today(), ...linked(await numbers(fs, q.shopId)) }));
  route('put', '/shop', OWNER, async (q) => {
    const b = q.body, set = {};
    if (b.name !== undefined) Object.assign(set, row(b, q.shop.type));
    if (b.items) set.items = items(b.items, q.shop.type);
    if (b.agent !== undefined) set.agent = text(b.agent, 40) || 'the assistant';
    if (b.alert !== undefined) {
      Object.assign(set, { alert: phone(b.alert), alertName: text(b.alertName, 40), alertShare: Boolean(b.alertShare) });
      if (set.alertName && !set.alert) fail(400, `Enter the WhatsApp number of ${set.alertName}.`);
      const own = await numbers(fs, q.shopId); if (set.alert && own.length && own.every((l) => l.phone === set.alert)) fail(400, 'That is the WhatsApp number of the business itself. Use another phone, or nobody hears it ring.');
    }
    if (b.pauseHours !== undefined) set.pauseHours = Math.min(168, Math.max(1, Number(b.pauseHours) || CONFIG.PAUSE_HOURS));
    if (b.on !== undefined) set.on = Boolean(b.on);
    if (b.remind) { const days = (v, least, most, d) => (Number.isInteger(Number(v)) && v !== '' && Number(v) >= least && Number(v) <= most ? Number(v) : fail(400, `Enter ${d} from ${least} to ${most}.`)); const at = (v, d) => (v === undefined ? d : /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fail(400, 'Enter the times like 09:00.')), was = hoursOf(q.shop), from = at(b.remind.from, was.from), to = at(b.remind.to, was.to), min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
      if (min(to) - min(from) < 60) fail(400, 'Leave at least one hour between the first and the last message.');
      const on = b.remind.days === undefined ? was.days : [...new Set((Array.isArray(b.remind.days) ? b.remind.days : []).map(Number))].filter((d) => d >= 0 && d <= 6).sort(); if (!on.length) fail(400, 'Choose at least one day of the week.');
      set.remind = { auto: Boolean(b.remind.auto), before: days(b.remind.before, 0, 30, 'the days before'), again: days(b.remind.again, 2, 60, 'the days between'), from, to, days: on, limit: days(b.remind.limit ?? was.limit, 1, CONFIG.DAILY_MOST, 'the most a day') }; }
    // A word in { } that does not exist would silently be left out of the message.
    if (b.texts) for (const k of Object.keys(q.book.type.remind ?? {})) for (const [all, w] of String(b.texts[k] ?? '').matchAll(/\{([^}]*)\}/g)) if (!REMIND_WORDS.includes(w)) fail(400, `There is no ${all}. Use ${REMIND_WORDS.map((x) => `{${x}}`).join(', ')}.`);
    if (b.texts) set.texts = Object.fromEntries([...q.book.type.jobs.stages.filter((s) => s.tell).map((s) => s.key), ...Object.keys(q.book.type.remind ?? {})].filter((k) => text(b.texts[k], 600)).map((k) => [k, text(b.texts[k], 600)]));
    await shopRef(fs, q.shopId).update(set);
    if (set.remind && q.book.type.members) await createBook(fs, q.shopId, { ...q.shop, ...set }).members.rulesChanged(q.shop.remind);
    q.book.log(q.user.name, b.on !== undefined ? `Switched the agent ${b.on ? 'on' : 'off'}` : 'Changed the setup');
  });
  /** So the owner can see that the message arrives. */
  route('post', '/handover/test', OWNER, async (q) => {
    slow(`handover ${q.shopId}`, 10);
    if (!q.shop.alert) fail(400, 'Save a name and number first.');
    const from = await alertFrom(fs, q.shopId, q.shop.alert); if (from.why) fail(400, from.why);
    await fs.runTransaction(async (t) => out(fs, t, q.shopId, { id: `t-${newId()}`, chat: null, to: `${digits(q.shop.alert)}@s.whatsapp.net`, text: `Hi ${q.shop.alertName || 'there'}, this is a test from ${q.shop.name}. You get a message like this when a customer wants to speak to a person.`, link: from.link }));
  });
  route('get', '/home', ANY, async (q) => {
    const ref = shopRef(fs, q.shopId), chats = ref.collection('chats'), dayStart = Date.parse(`${today()}T00:00:00+02:00`), n = async (x) => (await x.count().get()).data().count;
    const [needs, chatsToday, openJobs, all, over, soon, replies, paid, link] = await Promise.all([
      chats.where('needsAt', '>', 0).orderBy('needsAt', 'desc').limit(30).get(), chats.where('last', '>=', dayStart).select('test').limit(1000).get().then((r) => r.docs.filter((d) => !d.data().test).length), n(ref.collection('jobs').where('open', '==', true)), n(ref.collection('customers')),
      q.book.type.members ? n(ref.collection('customers').where('paidUntil', '<', today())) : 0, q.book.type.members ? q.book.customers({ filter: 'soon' }).then((r) => r.length) : 0, used(fs, q.shopId, true), ref.collection('payments').where('day', '==', today()).get(), numbers(fs, q.shopId),
    ]);
    return { ...linked(link), on: q.shop.on, needs: needs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => c.needs && !c.test).map((c) => ({ id: c.id, name: c.name, phone: c.phone, needs: c.needs, at: c.needsAt })), chatsToday, openJobs, customers: all, over, soon, replies, limit: q.shop.limit, paid: paid.docs.reduce((a, d) => a + d.data().amount, 0) };
  });
  route('get', '/log', OWNER, async (q) => (await shopRef(fs, q.shopId).collection('log').orderBy('at', 'desc').limit(100).get()).docs.map((d) => ({ id: d.id, ...d.data() })));

  // ---------- chats ----------
  const brief = (id, c) => ({ id, name: c.name || '', phone: c.phone || '', preview: c.preview, lastWho: c.lastWho, last: c.last, unread: c.unread ?? 0, needs: c.needs || null, paused: (c.pausedUntil ?? 0) > Date.now(), pausedUntil: c.pausedUntil ?? 0, personal: !!c.personal, stopped: !!c.stopped, link: c.link ?? null });
  // The portal asks every few seconds. With `sig` from the last answer it hears `same` after one or two reads instead of 150.
  route('get', '/chats', ANY, async (q) => {
    if (q.query.sig === undefined) return chatList(q);
    const chats = shopRef(fs, q.shopId).collection('chats'), [a, b] = await Promise.all([chats.orderBy('last', 'desc').limit(1).get(), chats.where('needsAt', '>', 0).orderBy('needsAt', 'desc').limit(1).get()]), c = a.docs[0]?.data() ?? {}, sig = [a.docs[0]?.id, c.last, c.unread, c.needsAt, c.pausedUntil, c.personal, b.docs[0]?.id, b.docs[0]?.data().needsAt].map((x) => x ?? '').join('.');
    return q.query.sig === sig ? { same: true } : { sig, list: await chatList(q) };
  });
  const chatList = async (q) => (await shopRef(fs, q.shopId).collection('chats').orderBy('last', 'desc').limit(150).get()).docs.filter((d) => !d.data().test).map((d) => brief(d.id, d.data()));
  const chatId = (q) => (/^[\w-]{1,80}$/.test(q.params.id) ? q.params.id : fail(404, 'Not found'));
  route('get', '/chats/:id', ANY, async (q) => {
    const ref = chatRef(fs, q.shopId, chatId(q)), c = await ref.get(); if (!c.exists) fail(404, 'Not found');
    const d = c.data(), sig = [d.last, d.seq, d.handled, d.unread, d.needsAt, (d.pausedUntil ?? 0) > Date.now(), d.personal, d.stopped].map((x) => x ?? '').join('.'); if (q.query.sig === sig) return { same: true };
    const m = await ref.collection('messages').orderBy('at', 'desc').limit(100).get();
    return { sig, ...brief(c.id, c.data()), busy: (c.data().seq ?? 0) > (c.data().handled ?? 0) && !((c.data().pausedUntil ?? 0) > Date.now()), messages: m.docs.map((d) => ({ id: d.id, ...d.data() })).reverse() };
  });
  route('post', '/chats/:id/read', ANY, (q) => chatRef(fs, q.shopId, chatId(q)).update({ unread: 0 }).then(() => null));
  route('post', '/chats/:id/send', ANY, async (q) => {
    const words = text(q.body.text, 4000) || fail(400, 'Write a message first.'), c = await chatRef(fs, q.shopId, chatId(q)).get();
    if (!c.exists) fail(404, 'Not found');
    const from = await sendFrom(fs, q.shopId, c.data().link); if (from.why) fail(400, from.why === 'WhatsApp is not linked' ? 'WhatsApp is not linked, so nothing can be sent. Link it under Agent.' : 'That WhatsApp number is connecting again. Try once more in a minute.');
    await personWrote(fs, q.shopId, c.id, { id: /^[\w-]{8,60}$/.test(q.body.key ?? '') ? q.body.key : undefined, text: words, by: q.user.name, hours: q.shop.pauseHours, link: from.link });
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
  // A business can link several numbers. The document of each says what is wanted; the connector does it and writes back how it is.
  const linkId = async (q) => { const d = await links.doc(chatId(q)).get(); return d.data()?.shop === q.shopId && !d.data().remove ? d.id : fail(404, 'Not found'); };
  // With a number, WhatsApp gives a code to type in: for owners who only have the one phone.
  const start = (b) => ({ wanted: true, forget: false, state: 'starting', codeFor: b.phone ? digits(phone(b.phone)) : null, qr: null, code: null, error: null, asked: Date.now() });
  route('get', '/links', OWNER, async (q) => ({ most: q.shop.numbers ?? CONFIG.NUMBERS, list: (await numbers(fs, q.shopId)).map((l) => ({ id: l.id, name: l.name ?? '', state: l.state ?? 'off', phone: l.phone ?? null, qr: l.state === 'scan' ? l.qr ?? null : null, code: l.state === 'scan' ? l.code ?? null : null, error: l.error ?? null })) }));
  route('post', '/links', OWNER, async (q) => {
    slow(`link ${q.shopId}`, 30);
    const all = await numbers(fs, q.shopId), most = q.shop.numbers ?? CONFIG.NUMBERS, name = text(q.body.name, 40), set = { shop: q.shopId, name, created: Date.now(), ...start(q.body) };
    if (all.length >= most) fail(400, `A business can link ${most} numbers here.`);
    const id = (await links.doc(q.shopId).get()).exists ? `${q.shopId}-${newId().slice(-8)}` : q.shopId;
    await links.doc(id).create(set);
    q.book.log(q.user.name, `Started linking WhatsApp${name ? `: ${name}` : ''}`);
    return { id };
  });
  route('post', '/links/:id', OWNER, async (q) => { slow(`link ${q.shopId}`, 30); await links.doc(await linkId(q)).update(start(q.body)); q.book.log(q.user.name, 'Started linking WhatsApp again'); });
  route('put', '/links/:id', OWNER, async (q) => { await links.doc(await linkId(q)).update({ ...(q.body.name !== undefined && { name: text(q.body.name, 40) }), ...(q.body.main && { main: Date.now() }) }); });
  route('delete', '/links/:id', OWNER, async (q) => {
    const id = await linkId(q), l = (await links.doc(id).get()).data();
    await links.doc(id).update({ wanted: false, forget: true, remove: true, qr: null, code: null, asked: Date.now() });
    await dropWaiting(fs, q.shopId, id);
    q.book.log(q.user.name, `Unlinked WhatsApp${l.phone ? ` ${l.phone}` : ''}`);
  });

  // ---------- customers and work ----------
  route('get', '/customers', ANY, (q) => q.book.customers({ q: String(q.query.q ?? ''), filter: String(q.query.filter ?? '') }));
  route('get', '/customers/:id', ANY, (q) => q.book.customer(chatId(q)));
  route('post', '/customers', ANY, (q) => q.book.saveCustomer({ ...q.body, id: undefined }, q.user.name));
  route('put', '/customers/:id', ANY, (q) => q.book.saveCustomer({ ...q.body, id: chatId(q) }, q.user.name));
  // ---------- members: only for a kind of business that has them ----------
  const m = (method, path, who, fn) => route(method, path, who, (q) => fn(q, q.book.members ?? fail(404, 'Not found')));
  /** Nothing goes to many people while the subscription is paused. */
  const running = (q) => (q.shop.held ? fail(400, 'Your Lydweb Agent subscription is paused, so nothing is sent.') : q);
  m('post', '/customers/:id/remind', ANY, (q, x) => x.remind(chatId(running(q)), q.user.name));
  m('post', '/customers/:id/left', ANY, (q) => q.book.leave(chatId(q), Boolean(q.body.left), q.user.name));
  m('get', '/members/overview', ANY, (_q, x) => x.overview());
  m('get', '/reminders', ANY, (_q, x) => x.ready());
  m('get', '/reminders/sent', ANY, (_q, x) => x.sentReminders());
  m('post', '/reminders', ANY, async (q, x) => { running(q); slow(`reminders ${q.shopId}`, 60); const r = await x.planReminders(); if (r.why) fail(400, `Not sent: ${r.why}.`); return r; });
  m('get', '/sending', ANY, (_q, x) => x.progress());
  m('post', '/sending/:id/stop', OWNER, async (q, x) => { const r = await x.stopRun(chatId(q)); q.book.log(q.user.name, `Stopped ${r.stopped} messages that were waiting`); return r; });
  m('get', '/notices/reach', OWNER, (_q, x) => x.reach());
  m('post', '/notices', OWNER, (q, x) => x.saveNotice(null, q.body, q.user.name));
  m('put', '/notices/:id', OWNER, (q, x) => x.saveNotice(chatId(q), q.body, q.user.name));
  m('delete', '/notices/:id', OWNER, (q, x) => x.dropNotice(chatId(q)));
  m('post', '/notices/:id/send', OWNER, async (q, x) => { running(q); slow(`notice ${q.shopId}`, 5); const r = await x.sendNotice(chatId(q)); q.book.log(q.user.name, `Sent a notice to ${r.planned}`); return r; });
  m('get', '/report/:id', OWNER, (q, x) => x.report(q.params.id));
  route('get', '/payments/:id', ANY, (q) => q.book.receipt(chatId(q)));
  route('post', '/payments/:id/send', ANY, (q) => q.book.sendReceipt(chatId(q)));
  route('post', '/payments/:id/cancel', OWNER, (q) => q.book.cancelPay(chatId(q), q.body.reason, q.user.name));
  route('get', '/jobs', ANY, async (q) => (await q.book.jobs(q.query.all !== '1')).map((j) => ({ ...j, messages: Object.fromEntries(q.book.type.jobs.stages.filter((s) => s.tell).map((s) => [s.key, q.book.message(j, s.key)])) })));
  route('post', '/jobs', ANY, (q) => q.book.addJob({ ...q.body, by: q.user.name }, { id: /^[\w-]{8,60}$/.test(q.body.key ?? '') ? q.body.key : undefined }));
  route('put', '/jobs/:id', ANY, (q) => q.book.editJob(chatId(q), q.body));
  route('post', '/jobs/:id/move', ANY, (q) => q.book.moveJob(chatId(q), q.body.stage, q.body.tell !== false, q.user.name));
  route('post', '/pay', ANY, async (q) => { const r = await q.book.pay(q.body, q.user.name); return q.body.send ? { ...r, told: true, why: await q.book.sendReceipt(r.id, false).then((x) => x.why, () => 'something went wrong') } : r; }); // the payment stands, whether or not the receipt could go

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
