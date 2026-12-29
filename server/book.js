// Customers, what is being done for them, and what they paid. Money is in cents.
import { TYPES, PERIOD, stageOf } from './types.js';
import { newId, phone, digits, cents, fail, text, today, isDay, niceDay, addTime, fill, usd } from './util.js';
import { shopRef, notify } from './queue.js';

export function createBook(fs, shopId, shop) {
  const ref = shopRef(fs, shopId), customers = ref.collection('customers'), jobs = ref.collection('jobs'), type = TYPES[shop.type];
  const read = async (r) => { const d = await r.get(); return d.exists ? { id: d.id, ...d.data() } : null; };
  const list = async (q) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const log = (who, what) => ref.collection('log').add({ at: Date.now(), who, what }).catch(() => {});

  async function saveCustomer(b) {
    const tel = phone(b.phone) ?? fail(400, 'Enter their WhatsApp number.'), name = text(b.name, 80) || fail(400, 'Enter their name.');
    const paidUntil = b.paidUntil === undefined ? undefined : b.paidUntil === '' || b.paidUntil === null ? null : isDay(b.paidUntil) ? b.paidUntil : fail(400, 'That day does not look right.');
    const id = digits(tel), row = { name, find: name.toLowerCase(), phone: tel, ...((b.note !== undefined || !b.id) && { note: text(b.note, 500) }), ...(type.members && { ...((b.plan !== undefined || !b.id) && { plan: text(b.plan, 80) }), ...((paidUntil !== undefined || !b.id) && { paidUntil: paidUntil ?? null }) }) };
    if (b.id && b.id !== id) { // the number is their name in the records, so a new number is a new card with the old one's history
      const { id: _, ...old } = await read(customers.doc(b.id)) ?? fail(404, 'Not found');
      if ((await customers.doc(id).get()).exists) fail(400, 'Somebody else already has that number.');
      const mine = await jobs.where('customer', '==', b.id).get(), w = fs.batch();
      w.set(customers.doc(id), { ...old, ...row }); w.delete(customers.doc(b.id));
      mine.docs.slice(0, 400).forEach((d) => w.update(d.ref, { customer: id, phone: tel }));
      await w.commit();
    } else if (b.id) await customers.doc(id).set(row, { merge: true });
    else await customers.doc(id).create({ ...row, created: Date.now() }).catch((e) => { throw e.code === 6 ? Object.assign(new Error('Somebody already has that number.'), { status: 400 }) : e; });
    return read(customers.doc(id));
  }
  /** The person of a chat, added when they are new. */
  async function customerOf(tel, name) {
    const id = digits(tel), had = await read(customers.doc(id));
    if (had) return had;
    const n = text(name, 80) || tel;
    await customers.doc(id).set({ name: n, find: n.toLowerCase(), phone: tel, note: '', created: Date.now(), ...(type.members && { plan: '', paidUntil: null }) });
    return read(customers.doc(id));
  }

  /** What was ordered, with the prices of today: a later change on the price list does not change old orders. */
  const lines = (given) => (Array.isArray(given) ? given : []).slice(0, 50).map((l) => {
    const item = (shop.items ?? []).find((i) => i.id === l.item), qty = Number(l.qty);
    if (!(qty > 0 && qty < 10000)) fail(400, 'Enter how many.');
    const price = l.price === undefined || l.price === '' ? item?.price ?? null : cents(l.price, 'price');
    return { item: item?.id ?? null, name: item?.name ?? (text(l.name, 80) || fail(400, 'Choose what it is.')), unit: item?.unit ?? 'each', qty, price };
  });
  const total = (ls) => ls.reduce((a, l) => a + Math.round((l.price ?? 0) * l.qty), 0);

  /** id makes it safe to repeat: the same id is never added twice. */
  async function addJob(b, { id = newId(), stage } = {}) {
    const c = await customerOf(phone(b.phone) ?? fail(400, 'Enter their WhatsApp number.'), b.name), ls = lines(b.lines), at = Date.now();
    if (b.day && !isDay(b.day)) fail(400, 'That day does not look right.');
    const first = stage ?? (stageOf(shop.type, b.stage)?.key || type.jobs.stages[0].key), count = ref.collection('counters').doc('jobs');
    await fs.runTransaction(async (t) => {
      const [had, n] = await t.getAll(jobs.doc(id), count);
      if (had.exists) return;
      const no = (n.data()?.n ?? 0) + 1;
      t.set(count, { n: no });
      t.create(jobs.doc(id), { no, customer: c.id, name: c.name, phone: c.phone, lines: ls, total: total(ls), paid: 0, what: text(b.what, 300), address: text(b.address, 200), day: b.day || null, time: text(b.time, 20), stage: first, open: !stageOf(shop.type, first).end, by: b.by || '', created: at, moved: at });
    });
    return read(jobs.doc(id));
  }
  const values = (j) => ({ name: j.name.startsWith('+') ? '' : j.name.split(' ')[0], no: String(j.no), shop: shop.name, what: j.what || j.lines.map((l) => l.name).join(', '), when: [j.day && niceDay(j.day), j.time].filter(Boolean).join(' at '), owing: j.total > j.paid ? `To pay: ${usd(j.total - j.paid)}.` : '' });
  const message = (j, stage) => { const t = shop.texts?.[stage] ?? stageOf(shop.type, stage)?.tell; return t ? fill(t, values(j)) : null; };

  async function editJob(id, b) {
    const j = await read(jobs.doc(id)) ?? fail(404, 'Not found'), ls = b.lines ? lines(b.lines) : j.lines;
    if (b.day && !isDay(b.day)) fail(400, 'That day does not look right.');
    await jobs.doc(id).update({ lines: ls, total: total(ls), what: text(b.what ?? j.what, 300), address: text(b.address ?? j.address, 200), day: b.day === undefined ? j.day : b.day || null, time: text(b.time ?? j.time, 20) });
    return read(jobs.doc(id));
  }
  /** Moves a job to its next step, and tells the customer when asked to. */
  async function moveJob(id, stage, tell, by) {
    const s = stageOf(shop.type, stage) ?? fail(400, 'There is no such step.');
    const from = await fs.runTransaction(async (t) => {
      const j = (await t.get(jobs.doc(id))).data() ?? fail(404, 'Not found');
      if (j.stage !== stage) t.update(jobs.doc(id), { stage, open: !s.end, moved: Date.now() });
      return j.stage;
    });
    const j = await read(jobs.doc(id)), words = message(j, stage);
    if (from !== stage) log(by, `${type.jobs.label[0]} ${j.no}: ${s.label}`);
    // One message for each step of a job, however often the button is pressed.
    const why = tell && words ? await notify(fs, shopId, { phone: j.phone, name: j.name, text: words, id: `j-${id}-${stage}` }) : null;
    return { ...j, told: Boolean(tell && words && !why), why };
  }
  async function pay(b, by) {
    const amount = cents(b.amount) ?? fail(400, 'Enter the amount.'), id = /^[\w-]{8,60}$/.test(b.key ?? '') ? b.key : newId();
    if (amount <= 0) fail(400, 'Enter the amount.');
    const paidRef = ref.collection('payments').doc(id);
    const r = await fs.runTransaction(async (t) => {
      if ((await t.get(paidRef)).exists) return {};
      const row = { amount, at: Date.now(), day: today(), by, method: text(b.method, 20) || 'cash', ref: text(b.ref, 60) };
      if (b.job) {
        const j = (await t.get(jobs.doc(b.job))).data() ?? fail(404, 'Not found');
        if (amount > j.total - j.paid) fail(400, `They only owe ${usd(j.total - j.paid)}.`);
        t.update(jobs.doc(b.job), { paid: j.paid + amount });
        t.create(paidRef, { ...row, job: b.job, no: j.no, customer: j.customer, name: j.name });
        return {};
      }
      const c = (await t.get(customers.doc(String(b.customer ?? '-')))).data() ?? fail(404, 'Not found');
      const item = (shop.items ?? []).find((i) => i.id === b.item) ?? fail(400, 'Choose what they paid for.'), period = PERIOD[item.unit];
      // Paying early adds to what is left. Paying late starts today: nobody pays for days they stayed away.
      const from = c.paidUntil && c.paidUntil >= today() ? c.paidUntil : today(), paidUntil = period ? addTime(from, period) : c.paidUntil ?? null;
      if (period) t.update(customers.doc(b.customer), { paidUntil, plan: item.name });
      t.create(paidRef, { ...row, item: item.name, customer: b.customer, name: c.name, paidUntil });
      return { paidUntil };
    });
    log(by, `Payment of ${usd(amount)}`);
    return r;
  }
  const membership = (c) => (!c.paidUntil ? 'none' : c.paidUntil < today() ? 'over' : c.paidUntil <= addTime(today(), { days: 7 }) ? 'soon' : 'ok');
  const remindText = (c) => fill(shop.texts?.reminder ?? type.reminder, { name: c.name.startsWith('+') ? '' : c.name.split(' ')[0], shop: shop.name, ends: c.paidUntil < today() ? `ended on ${niceDay(c.paidUntil)}` : `ends on ${niceDay(c.paidUntil)}` });
  async function remind(id) {
    const c = await read(customers.doc(id)) ?? fail(404, 'Not found');
    if (!type.reminder || !c.paidUntil) fail(400, 'They have no plan to remind them of.');
    const why = await notify(fs, shopId, { phone: c.phone, name: c.name, text: remindText(c), id: `r-${id}-${today()}` });
    if (why) fail(400, `Not sent: ${why}.`);
    await customers.doc(id).update({ reminded: today() });
  }
  return {
    type, log, saveCustomer, customerOf, addJob, editJob, moveJob, pay, remind, remindText, message, membership,
    customer: async (id) => { const c = await read(customers.doc(id)) ?? fail(404, 'Not found'); return { ...c, state: membership(c), jobs: (await list(jobs.where('customer', '==', id).limit(100))).sort((a, b) => b.created - a.created), payments: (await list(ref.collection('payments').where('customer', '==', id).limit(100))).sort((a, b) => b.at - a.at) }; },
    findCustomer: (tel) => read(customers.doc(digits(tel) || '-')),
    async customers({ q = '', filter = '' } = {}) {
      const s = q.trim().toLowerCase(), num = digits(q).replace(/^0/, '263');
      let rows;
      if (filter === 'over') rows = await list(customers.where('paidUntil', '<', today()).orderBy('paidUntil', 'desc').limit(200));
      else if (filter === 'soon') rows = await list(customers.where('paidUntil', '>=', today()).where('paidUntil', '<=', addTime(today(), { days: 7 })).orderBy('paidUntil').limit(200));
      else if (num.length >= 3) rows = await list(customers.orderBy('phone').startAt(`+${num}`).endAt(`+${num}\uf8ff`).limit(50));
      else if (s) rows = await list(customers.orderBy('find').startAt(s).endAt(`${s}\uf8ff`).limit(50));
      else rows = await list(customers.orderBy('find').limit(200));
      return rows.map((c) => ({ ...c, state: membership(c) }));
    },
    jobs: async (open) => (open ? (await list(jobs.where('open', '==', true).limit(500))).sort((a, b) => b.created - a.created) : list(jobs.orderBy('created', 'desc').limit(200))),
    jobsOf: async (id) => (await list(jobs.where('customer', '==', id).limit(50))).sort((a, b) => b.created - a.created),
  };
}
