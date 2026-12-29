// Customers, what is being done for them, and what they paid. Money is in cents.
import { TYPES, PERIOD, stageOf } from './types.js';
import { createMembers, goesOn, planOf, covers } from './members.js';
import { newId, phone, digits, cents, fail, text, today, isDay, niceDay, addTime, fill, usd, took, upTo, paidWords, METHODS } from './util.js';
import { shopRef, notify } from './queue.js';

export function createBook(fs, shopId, shop) {
  const ref = shopRef(fs, shopId), customers = ref.collection('customers'), jobs = ref.collection('jobs'), type = TYPES[shop.type];
  const read = async (r) => { const d = await r.get(); return d.exists ? { id: d.id, ...d.data() } : null; };
  const members = type.members ? createMembers(fs, shopId, shop, type, read) : null, dress = members?.dress ?? ((c) => ({ ...c, state: 'none' }));
  const list = async (q) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const log = (who, what) => ref.collection('log').add({ at: Date.now(), who, what }).catch(() => {});

  async function saveCustomer(b, by) {
    const tel = phone(b.phone) ?? fail(400, 'Enter their WhatsApp number.'), name = text(b.name, 80) || fail(400, 'Enter their name.');
    const paidUntil = b.paidUntil === undefined ? undefined : b.paidUntil === '' || b.paidUntil === null ? null : isDay(b.paidUntil) ? b.paidUntil : fail(400, 'That day does not look right.');
    const joined = b.joined === undefined ? undefined : b.joined ? (isDay(b.joined) && b.joined <= today() ? b.joined : fail(400, 'They cannot join after today.')) : null, plan = b.planId ? (shop.items ?? []).find((i) => i.id === b.planId) ?? fail(400, 'Choose a plan.') : null;
    const debt = b.debt === undefined ? undefined : text(b.debt) === '' ? 0 : cents(b.debt, 'old debt'); if (debt < 0) fail(400, 'Old debt cannot be below zero.');
    const id = digits(tel), was = type.members && b.id ? (await read(customers.doc(b.id)))?.debt ?? 0 : 0, row = { name, find: name.toLowerCase(), phone: tel, ...((b.note !== undefined || !b.id) && { note: text(b.note, 500) }), ...(type.members && { ...((b.planId !== undefined || !b.id) && { planId: plan?.id ?? null, plan: plan?.name ?? '' }), ...(debt !== undefined && { debt, ...(debt !== was && { remDebtTimes: 0 }) }), ...((joined !== undefined || !b.id) && { joined: joined ?? today() }),
      // Somebody new who has not paid yet owes from the day they joined.
      ...((paidUntil !== undefined || !b.id) && { paidUntil: paidUntil ?? (!b.id && goesOn(plan) ? joined ?? today() : null) }) }) };
    if (b.id && b.id !== id) { // the number is their name in the records, so a new number is a new card with the old one's history
      const { id: _, ...old } = await read(customers.doc(b.id)) ?? fail(404, 'Not found');
      if ((await customers.doc(id).get()).exists) fail(400, 'Somebody else already has that number.');
      const [mine, paid] = await Promise.all([jobs.where('customer', '==', b.id).get(), ref.collection('payments').where('customer', '==', b.id).get()]), w = fs.batch();
      w.set(customers.doc(id), { ...old, ...row }); w.delete(customers.doc(b.id));
      mine.docs.slice(0, 200).forEach((d) => w.update(d.ref, { customer: id, phone: tel })); paid.docs.slice(0, 250).forEach((d) => w.update(d.ref, { customer: id }));
      await w.commit();
    } else if (b.id) await customers.doc(id).set(row, { merge: true });
    else await customers.doc(id).create({ ...row, created: Date.now() }).catch((e) => { throw e.code === 6 ? Object.assign(new Error('Somebody already has that number.'), { status: 400 }) : e; });
    if (type.members && debt !== undefined && debt !== was) log(by, `Old debt of ${name}: ${usd(was)} to ${usd(debt)}`);
    return read(customers.doc(id));
  }
  /** The person of a chat, added when they are new. */
  async function customerOf(tel, name) {
    const id = digits(tel), had = await read(customers.doc(id));
    if (had) return had;
    const n = text(name, 80) || tel;
    await customers.doc(id).set({ name: n, find: n.toLowerCase(), phone: tel, note: '', created: Date.now(), ...(type.members && { plan: '', planId: null, joined: null, paidUntil: null }) });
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
    const money = took(b), id = /^[\w-]{8,60}$/.test(b.key ?? '') ? b.key : newId();
    const paidRef = ref.collection('payments').doc(id), n = Math.round(Number(b.times ?? 1)), on = b.day || today(), refNo = money.ref;
    if (!(n >= 1 && n <= 24)) fail(400, 'Enter how many times, from 1 to 24.');
    if (!isDay(on) || on > today()) fail(400, 'The day of the payment cannot be after today.');
    if (refNo && (await ref.collection('payments').where('ref', '==', refNo).get()).docs.some((d) => d.id !== id && !d.data().cancelled && d.data().method === money.method)) fail(400, 'That reference is already recorded.');
    const r = await fs.runTransaction(async (t) => {
      const count = ref.collection('counters').doc('receipts'), [had, no] = await t.getAll(paidRef, count);
      if (had.exists) return { id, paidUntil: had.data().paidUntil ?? null };
      const number = (no.data()?.n ?? 0) + 1, row = { ...money, at: Date.now(), day: on, by, receipt: `R-${String(number).padStart(5, '0')}` };
      if (b.job) {
        const j = (await t.get(jobs.doc(b.job))).data() ?? fail(404, 'Not found');
        const amount = row.amount = upTo(money, j.total - j.paid); if (amount > j.total - j.paid) fail(400, `They only owe ${usd(j.total - j.paid)}.`);
        t.set(count, { n: number }); t.update(jobs.doc(b.job), { paid: j.paid + amount });
        t.create(paidRef, { ...row, job: b.job, no: j.no, customer: j.customer, name: j.name });
        return { id };
      }
      const c = (await t.get(customers.doc(String(b.customer ?? '-')))).data() ?? fail(404, 'Not found');
      if (b.item === 'debt') {
        if (!(c.debt > 0)) fail(400, 'They have no old debt.');
        const amount = row.amount = upTo(money, c.debt); if (amount > c.debt) fail(400, `Their old debt is only ${usd(c.debt)}.`);
        t.set(count, { n: number }); t.update(customers.doc(b.customer), { debt: c.debt - amount, remDebtTimes: 0 });
        t.create(paidRef, { ...row, item: 'Old debt', debt: true, left: c.debt - amount, customer: b.customer, name: c.name });
        return { id };
      }
      const item = (shop.items ?? []).find((i) => i.id === b.item) ?? fail(400, 'Choose what they paid for.'), period = PERIOD[item.unit];
      if (c.left) fail(400, 'They have left. Take them back first.');
      // Paying early adds to what is left. Paying late starts on the day they pay, or carries on from the old day when they kept coming.
      const from = c.paidUntil && (c.paidUntil >= on || (b.carry && goesOn(item))) ? c.paidUntil : on;
      // Somebody with a monthly plan who buys one day keeps their plan as it was.
      const counts = period && (goesOn(item) || !goesOn(planOf(shop, c))), paidUntil = counts ? covers(item, from, n) : c.paidUntil ?? null;
      t.set(count, { n: number });
      if (counts) t.update(customers.doc(b.customer), { paidUntil, plan: item.name, planId: item.id, lastPay: id, ...(!c.joined && { joined: on }) });
      t.create(paidRef, { ...row, item: item.name, times: n, customer: b.customer, name: c.name, paidUntil: counts ? paidUntil : null, from: counts ? from : null, before: counts ? { paidUntil: c.paidUntil ?? null, plan: c.plan ?? '', planId: c.planId ?? null, lastPay: c.lastPay ?? null } : null });
      return { id, paidUntil };
    });
    if (money.currency !== 'USD' && shop.rates?.[money.currency] !== money.rate) await ref.update({ [`rates.${money.currency}`]: money.rate }); // offered the next time
    log(by, `Payment of ${paidWords(money)}`);
    return r;
  }
  const receipt = async (id) => { const p = await read(ref.collection('payments').doc(id)) ?? fail(404, 'Not found'); return { ...p, method: METHODS[p.method] ?? p.method, shop: { name: shop.name, address: shop.address } }; };
  /** Sends the receipt as a PDF, with the same in words. By itself after a payment (once), and again when somebody asks. */
  async function sendReceipt(id, again = true) {
    const p = await receipt(id), c = await read(customers.doc(p.customer)) ?? fail(404, 'Not found'); if (p.cancelled) fail(400, 'That payment was cancelled.');
    if (shop.held) return { why: 'your Lydweb Agent subscription is paused' };
    const what = p.item ? `${p.times > 1 ? `${p.times} x ` : ''}${p.item}` : `${type.jobs.label[0]} ${p.no}`, no = p.receipt ?? '', j = p.job ? await read(jobs.doc(p.job)) : null, left = j ? j.total - j.paid : p.debt ? p.left : 0;
    const pdf = { file: `Receipt ${no || id}.pdf`, title: `Receipt ${no}`.trim(), from: shop.name, where: shop.address || '', to: [c.name, c.phone], facts: [{ a: 'Paid on', b: niceDay(p.day) }, { a: 'Payment method', b: `${p.method}${p.ref ? `, ref ${p.ref}` : ''}` }, ...(p.paidUntil ? [{ a: 'Paid until', b: niceDay(p.paidUntil) }] : [])],
      items: [{ a: what, b: paidWords(p) }], sums: [{ a: 'Paid', b: paidWords(p), strong: true }, ...(left > 0 ? [{ a: 'Left to pay', b: usd(left) }] : [])], foot: ['Thank you.', 'Not a fiscal tax invoice'] };
    const why = await notify(fs, shopId, { phone: c.phone, name: c.name, id: again ? `p-${id}-${Math.floor(Date.now() / 60000)}` : `p-${id}`, pdf, text: [`${shop.name}: receipt ${no}`.trim(), `Hi ${c.name.startsWith('+') ? '' : c.name.split(' ')[0]}, thank you. We received ${paidWords(p)} (${p.method}${p.ref ? `, ref ${p.ref}` : ''}) on ${niceDay(p.day)} for ${what}.`.replace('Hi ,', 'Hi,'), p.paidUntil && `You are paid until ${niceDay(p.paidUntil)}.`, left > 0 && `Left to pay: ${usd(left)}.`].filter(Boolean).join('\n') });
    return { why };
  }
  /** Nothing is ever deleted: a wrong payment is cancelled, with a reason, the newest first. */
  async function cancelPay(id, why, by) {
    const reason = text(why, 200) || fail(400, 'Write why.');
    const p = await fs.runTransaction(async (t) => {
      const d = ref.collection('payments').doc(id), x = (await t.get(d)).data() ?? fail(404, 'Not found'), who = x.job ? jobs.doc(x.job) : customers.doc(x.customer), w = (await t.get(who)).data();
      if (x.cancelled) fail(400, 'This payment is already cancelled.');
      if (x.job) { if (w) t.update(who, { paid: Math.max(0, w.paid - x.amount) }); } else if (x.debt) { if (w) t.update(who, { debt: (w.debt ?? 0) + x.amount }); } else if (x.before && w) {
        if (w.lastPay && w.lastPay !== id) fail(400, 'Cancel the newer payment of this member first.');
        // When the day was changed by hand since, that is left alone.
        t.update(who, w.paidUntil === x.paidUntil ? x.before : { lastPay: x.before.lastPay });
      }
      t.update(d, { cancelled: today(), why: reason, was: x.amount, amount: 0 }); // zero, so that no sum counts it
      return x;
    });
    log(by, `Cancelled payment ${p.receipt ?? ''} of ${usd(p.amount)}: ${reason}`);
  }
  /** Somebody who left owes nothing more and gets no reminders. Taken back, they are where they were. */
  async function leave(id, left, by) {
    await fs.runTransaction(async (t) => { const c = (await t.get(customers.doc(id))).data() ?? fail(404, 'Not found'); if (Boolean(c.left) === left) return; t.update(customers.doc(id), left ? { left: today(), wasUntil: c.paidUntil ?? null, paidUntil: null } : { left: null, paidUntil: c.wasUntil ?? null, wasUntil: null }); });
    log(by, `${left ? 'Left' : 'Came back'}: ${id}`);
  }
  return {
    type, log, saveCustomer, customerOf, addJob, editJob, moveJob, pay, receipt, sendReceipt, cancelPay, leave, message, members,
    customer: async (id) => { const c = await read(customers.doc(id)) ?? fail(404, 'Not found'); return { ...dress(c), jobs: (await list(jobs.where('customer', '==', id).limit(100))).sort((a, b) => b.created - a.created), payments: (await list(ref.collection('payments').where('customer', '==', id).limit(100))).sort((a, b) => b.at - a.at) }; },
    findCustomer: async (tel) => { const c = await read(customers.doc(digits(tel) || '-')); return c && dress(c); },
    async customers({ q = '', filter = '' } = {}) {
      const s = q.trim().toLowerCase(), num = digits(q).replace(/^0/, '263');
      let rows;
      if (filter === 'over') { const q1 = customers.where('paidUntil', '<', today()).orderBy('paidUntil', 'desc').limit(200); rows = members ? await members.withDebt(q1) : await list(q1); }
      else if (filter === 'soon') rows = await list(customers.where('paidUntil', '>=', today()).where('paidUntil', '<=', addTime(today(), { days: 7 })).orderBy('paidUntil').limit(200));
      else if (filter === 'left') rows = await list(customers.where('left', '>', '').orderBy('left', 'desc').limit(200));
      else if (num.length >= 3) rows = await list(customers.orderBy('phone').startAt(`+${num}`).endAt(`+${num}\uf8ff`).limit(50));
      else if (s) rows = await list(customers.orderBy('find').startAt(s).endAt(`${s}\uf8ff`).limit(50));
      else rows = await list(customers.orderBy('find').limit(200));
      return rows.map(dress);
    },
    jobs: async (open) => (open ? (await list(jobs.where('open', '==', true).limit(500))).sort((a, b) => b.created - a.created) : list(jobs.orderBy('created', 'desc').limit(200))),
    jobsOf: async (id) => (await list(jobs.where('customer', '==', id).limit(50))).sort((a, b) => b.created - a.created),
  };
}
