// Lydweb's own side: what each business pays for Lydweb Agent. Subscriptions, invoices, payments, and the invoices on WhatsApp.
// Only the role `admin` reaches it, and nothing in the portal can give somebody that role: see admin.js.
//
// agentAccounts/{shop}   the subscription: status, setup and monthly fee, who to invoice. The next invoice is on `next`.
// agentInvoices/{id}     the id says what it is for (shop~day), so one month is never invoiced twice
// agentPayments/{id}     never deleted: a wrong one is cancelled
// agentOffice/settings, agentOffice/counters
import { CONFIG } from './config.js';
import { newId, phone, digits, cents, fail, text, today, isDay, niceDay, addTime, fill, usd, took, upTo, paidWords, METHODS, CURRENCIES } from './util.js';
import { shopRef, chatRef, notify } from './queue.js';

export const INVOICE = 'Hi {name}, here is your Lydweb Agent invoice {no} for {shop}.\n\n{lines}\nTo pay: {total}\n\nPlease pay by {due}. {pay}\nThank you. This is not a fiscal tax invoice.';
export const INVOICE_WORDS = ['name', 'shop', 'no', 'lines', 'total', 'due', 'pay'];
const STATUS = ['active', 'paused'], DAY = 864e5;

export function createOffice({ fs }) {
  const accounts = fs.collection('agentAccounts'), invoices = fs.collection('agentInvoices'), payments = fs.collection('agentPayments'), settingsRef = fs.collection('agentOffice').doc('settings'), counters = fs.collection('agentOffice').doc('counters');
  const list = async (q) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() })), read = async (r) => { const d = await r.get(); return d.exists ? { id: d.id, ...d.data() } : null; };
  const settings = async () => ({ setup: CONFIG.SETUP_FEE, monthly: CONFIG.MONTHLY_FEE, dueDays: CONFIG.DUE_DAYS, auto: true, pay: '', words: INVOICE, sender: null, rates: {}, ...(await settingsRef.get()).data() });
  const pad = (n) => String(n).padStart(5, '0'), nextOf = (start, n) => addTime(start, { months: n }), money = (v, what) => cents(v, what) ?? fail(400, `Enter the ${what}. Write 0 for nothing.`);
  const span = (from, to) => `${niceDay(from).replace(/^\w+, /, '')} to ${niceDay(addTime(to, { days: -1 })).replace(/^\w+, /, '')}`;

  // ---------- WhatsApp ----------
  const senders = async () => (await fs.collection('agentLinks').get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.phone && !l.remove);
  /** The linked number that invoices go out from: { link, shop } or { why }. */
  async function sender(set) {
    if (!set.sender) return { why: 'Choose under Settings which WhatsApp number sends the invoices' };
    const l = (await senders()).filter((x) => x.phone === set.sender).sort((a, b) => (b.state === 'on') - (a.state === 'on'))[0];
    return !l ? { why: `${set.sender} is not linked to WhatsApp` } : l.state !== 'on' ? { why: `${set.sender} is connecting to WhatsApp again` } : { link: l.id, shop: l.shop };
  }
  const wordsOf = (i, set) => fill(set.words || INVOICE, { name: i.contact.split(' ')[0], shop: i.name, no: i.no, lines: i.lines.map((l) => `${l.what}: ${usd(l.amount)}`).concat(i.paid ? [`Already paid: ${usd(i.paid)}`] : []).join('\n'), total: usd(i.total - i.paid), due: niceDay(i.due), pay: set.pay ? `How to pay: ${set.pay.replace(/\.$/, '')}.` : '' });
  /** A message about money from Lydweb's own number. Answers { msg } or { why }. */
  async function deliver(set, { id, phone: to, ...m }) {
    const from = await sender(set); if (from.why) return from;
    const why = await notify(fs, from.shop, { ...m, phone: to, id, link: from.link }); if (why) return { why, never: /asked not/.test(why) };
    // What they answer is about money, so it is for a person: the agent keeps out of this chat for a while.
    const msg = { shop: from.shop, chat: digits(to), id }, chat = chatRef(fs, from.shop, msg.chat); await chat.set({ pausedUntil: Math.max((await chat.get()).data()?.pausedUntil ?? 0, Date.now() + CONFIG.INVOICE_QUIET_DAYS * DAY) }, { merge: true });
    return { msg };
  }
  /** The invoice as a PDF: what is on it, what was paid, and what is left. */
  async function paper(i, set) {
    const paid = (await list(payments.where('invoice', '==', i.id))).filter((p) => !p.cancelled).sort((a, b) => a.at - b.at), left = i.total - i.paid;
    return { file: `Invoice ${i.no}.pdf`, title: `Invoice ${i.no}`, from: 'Lydweb', where: 'Lydweb Agent', to: [i.name, `${i.contact}, ${i.phone}`], stamp: left > 0 ? null : { text: 'PAID', ok: true }, facts: [{ a: 'Date', b: niceDay(i.day) }, ...(left > 0 ? [{ a: 'Pay by', b: niceDay(i.due) }] : [])], items: i.lines.map((l) => ({ a: l.what, b: usd(l.amount) })),
      sums: [{ a: 'Total', b: usd(i.total), strong: true }, ...paid.map((p) => ({ a: `Paid ${niceDay(p.day).replace(/^\w+, /, '')}, ${METHODS[p.method]}${p.ref ? `, ref ${p.ref}` : ''}`, b: paidWords(p) })), ...(paid.length ? [{ a: 'Left to pay', b: usd(left), strong: true }] : [])], foot: [...(left > 0 && set.pay ? [`How to pay: ${set.pay}`] : []), 'Not a fiscal tax invoice'] };
  }
  /** After a payment: the invoice with the payment on it, or a receipt when there was no invoice. */
  async function sendPaid(id, again = true) {
    const p = await read(payments.doc(id)) ?? fail(404, 'Not found'), [a, i, set] = await Promise.all([read(accounts.doc(p.shop)), p.invoice ? read(invoices.doc(p.invoice)) : null, settings()]); if (p.cancelled) fail(400, 'That payment was cancelled.');
    if (!a?.phone) return { why: 'there is no WhatsApp number to send it to' }; if (a.phone === set.sender) return { why: 'that is the number the invoices are sent from' };
    const left = i ? i.total - i.paid : 0, what = i ? `invoice ${i.no}` : p.what, how = `${METHODS[p.method]}${p.ref ? `, ref ${p.ref}` : ''}`;
    const pdf = i ? await paper(i, set) : { file: `Receipt ${p.receipt}.pdf`, title: `Receipt ${p.receipt}`, from: 'Lydweb', where: 'Lydweb Agent', to: [p.name, `${a.contact}, ${a.phone}`], stamp: { text: 'PAID', ok: true }, facts: [{ a: 'Paid on', b: niceDay(p.day) }, { a: 'Payment method', b: how }], items: [{ a: p.what, b: paidWords(p) }], sums: [{ a: 'Paid', b: paidWords(p), strong: true }], foot: ['Not a fiscal tax invoice'] };
    const r = await deliver(set, { phone: a.phone, name: a.contact, id: again ? `paid-${id}-${Math.floor(Date.now() / 60000)}` : `paid-${id}`, pdf, text: `Hi ${a.contact.split(' ')[0]}, thank you. We received ${paidWords(p)} (${how}) on ${niceDay(p.day)} for ${what}.${i ? (left > 0 ? ` Left to pay: ${usd(left)}.` : ' It is paid in full.') : ''}` });
    return { why: r.why ?? null };
  }
  /** Sends an invoice. Pressed twice at the same moment, it still goes out once: the message has the number of the try as its name. */
  async function send(id, set) {
    const i = await read(invoices.doc(id)) ?? fail(404, 'Not found'); set ??= await settings();
    if (i.cancelled || !i.open) return { why: i.cancelled ? 'the invoice is cancelled' : 'the invoice is paid', never: true };
    if (!i.phone) return { why: 'there is no WhatsApp number to invoice', never: true };
    if (i.phone === set.sender) return { why: 'that is the number the invoices are sent from', never: true };
    const n = (i.sends ?? 0) + 1, { why, never, msg } = await deliver(set, { phone: i.phone, name: i.contact, id: `inv-${sha8(id)}-${n}`, text: wordsOf(i, set), slow: true, pdf: await paper(i, set) });
    if (why) return { why, never };
    await invoices.doc(id).update({ sends: n, send: false, sentAt: Date.now(), msg, why: null });
    return { why: null };
  }
  const sha8 = (s) => s.replace(/\W/g, '-');
  /** How the last message went: waiting, sent or failed. */
  async function withState(rows) {
    const asked = rows.filter((i) => i.msg), got = asked.length ? await fs.getAll(...asked.map((i) => chatRef(fs, i.msg.shop, i.msg.chat).collection('messages').doc(i.msg.id))) : [], by = new Map(asked.map((i, n) => [i.id, got[n].data()]));
    return rows.map(({ msg, ...i }) => ({ ...i, state: i.cancelled ? 'cancelled' : !i.open ? 'paid' : i.due < today() ? 'late' : 'open', told: by.get(i.id)?.state ?? (i.send ? 'soon' : 'no'), why: by.get(i.id)?.error ?? i.why ?? null }));
  }

  // ---------- invoices ----------
  /** Puts an invoice in a transaction. The reads must be done. */
  const put = (t, count, id, a, shop, lines, set, sendIt, by) => { const n = (count.data()?.invoices ?? 0) + 1, total = lines.reduce((x, l) => x + l.amount, 0); t.set(counters, { invoices: n }, { merge: true }); t.create(invoices.doc(id), { no: `INV-${pad(n)}`, shop, name: a.name, contact: a.contact, phone: a.phone ?? null, lines, total, paid: 0, open: true, day: today(), due: addTime(today(), { days: set.dueDays }), send: Boolean(sendIt), sends: 0, by, created: Date.now() }); return id; };
  /** What is due to be invoiced, one month at a time. first: the setup fee, even when the subscription starts later. */
  async function bill(shop, { first = false, sendIt, by = 'by itself' } = {}) {
    const set = await settings(), made = [];
    for (let i = 0; i < 12; i++) {
      const id = await fs.runTransaction(async (t) => {
        const [d, count] = await t.getAll(accounts.doc(shop), counters), a = d.data();
        if (a?.status !== 'active') return null;
        const next = nextOf(a.start, a.n), due = next <= today(), setup = !a.setupDone && a.setup > 0 && (due || first);
        if (!due && !setup) return null;
        const lines = [...(setup ? [{ what: 'Setup fee', amount: a.setup, for: 'setup' }] : []), ...(due && a.monthly > 0 ? [{ what: `Subscription ${span(next, nextOf(a.start, a.n + 1))}`, amount: a.monthly, for: 'month' }] : [])], name = `${shop}~${due ? next : 'setup'}`;
        const had = lines.length ? await t.get(invoices.doc(name)) : null;
        t.update(d.ref, { ...(setup && !had?.exists && { setupDone: true }), ...(due && { n: a.n + 1, next: nextOf(a.start, a.n + 1) }) });
        return lines.length && !had.exists ? put(t, count, name, a, shop, lines, set, sendIt ?? set.auto, by) : 'nothing';
      });
      if (!id) break;
      if (id !== 'nothing') made.push(id);
    }
    return made;
  }
  async function addInvoice(shop, b, by) {
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 20).map((l) => ({ what: text(l.what, 120) || fail(400, 'Write what each line is for.'), amount: cents(l.amount) || fail(400, 'Enter the amount of each line.'), for: 'other' }));
    if (!lines.length) fail(400, 'Write what the invoice is for.');
    const set = await settings(), id = `${shop}~${/^[\w-]{8,60}$/.test(b.key ?? '') ? b.key : newId()}`;
    await fs.runTransaction(async (t) => { const [d, count, had] = await t.getAll(accounts.doc(shop), counters, invoices.doc(id)); if (!had.exists) put(t, count, id, d.data() ?? fail(400, 'Set up the subscription first.'), shop, lines, set, false, by); });
    return { id, why: b.send ? (await send(id, set)).why : null };
  }
  async function cancelInvoice(id, why, by) {
    const reason = text(why, 200) || fail(400, 'Write why.');
    await fs.runTransaction(async (t) => { const i = (await t.get(invoices.doc(id))).data() ?? fail(404, 'Not found'); if (i.cancelled) fail(400, 'This invoice is already cancelled.'); if (i.paid > 0) fail(400, 'Cancel its payments first.'); t.update(invoices.doc(id), { cancelled: today(), cancelledWhy: reason, cancelledBy: by, open: false, send: false }); });
  }

  // ---------- subscriptions ----------
  /** Makes or changes a subscription. */
  async function saveAccount(shop, b, by) {
    const s = (await shopRef(fs, shop).get()).data() ?? fail(404, 'Not found'), contact = text(b.contact, 80) || fail(400, 'Enter the name of who pays.'), tel = phone(b.phone) ?? fail(400, 'Enter the WhatsApp number the invoices go to.');
    const setup = money(b.setup, 'setup fee'), monthly = money(b.monthly, 'monthly fee'), status = STATUS.includes(b.status) ? b.status : 'active', asked = b.next ? (isDay(b.next) ? b.next : fail(400, 'That day does not look right.')) : null;
    if (asked && asked < addTime(today(), { months: -11 })) fail(400, 'The next invoice cannot be that long ago.');
    await fs.runTransaction(async (t) => {
      const ref = accounts.doc(shop), a = (await t.get(ref)).data(), back = a?.status === 'paused' && status === 'active';
      let next = asked ?? a?.next ?? today(); if (back && next < today()) next = today(); // the months it was paused are not invoiced
      t.set(ref, { name: s.name, contact, phone: tel, setup, monthly, status, ...((!a || next !== a.next) && { start: next, n: 0, next }), ...(!a && { setupDone: Boolean(b.setupDone), created: Date.now() }), changed: Date.now(), by }, { merge: true });
      t.update(shopRef(fs, shop), { held: status === 'paused' });
    });
    return b.first ? { invoices: await bill(shop, { first: true, sendIt: Boolean(b.send), by }) } : null;
  }

  // ---------- payments ----------
  /** b.for: an invoice's id, or `setup`, `months` (paid ahead, without an invoice) or `other`. */
  async function pay(b, by) {
    const cash = took(b), id = /^[\w-]{8,60}$/.test(b.key ?? '') ? b.key : newId(), day = b.day || today(), months = Math.round(Number(b.months ?? 1)), shop = String(b.shop ?? '-'), what = String(b.for ?? '');
    if (!isDay(day) || day > today()) fail(400, 'The day of the payment cannot be after today.');
    if (cash.ref && (await list(payments.where('ref', '==', cash.ref))).some((p) => p.id !== id && !p.cancelled && p.method === cash.method)) fail(400, 'That reference is already recorded.');
    await fs.runTransaction(async (t) => {
      const direct = ['setup', 'months', 'other'].includes(what), [had, count, acc, inv] = await t.getAll(payments.doc(id), counters, accounts.doc(shop), invoices.doc(direct || !what ? '-' : what)), a = acc.data() ?? fail(400, 'Set up the subscription first.');
      if (had.exists) return;
      const n = (count.data()?.receipts ?? 0) + 1, row = { ...cash, shop, name: a.name, day, by, at: Date.now(), receipt: `LR-${pad(n)}` };
      if (!direct) {
        const i = inv.data(); if (!i || i.shop !== shop) fail(400, 'Choose what they paid for.'); if (!i.open) fail(400, 'That invoice is not open any more.');
        row.amount = upTo(cash, i.total - i.paid); if (row.amount > i.total - i.paid) fail(400, `Only ${usd(i.total - i.paid)} is left to pay on ${i.no}.`);
        const paid = i.paid + row.amount, done = paid >= i.total; t.update(inv.ref, { paid, open: !done, ...(done && { send: false }) }); Object.assign(row, { invoice: what, what: `Invoice ${i.no}` });
      } else if (what === 'setup') {
        if (a.setupDone) fail(400, 'The setup fee is already invoiced or paid. Choose its invoice.');
        t.update(acc.ref, { setupDone: true }); Object.assign(row, { what: 'Setup fee', setup: true });
      } else if (what === 'months') {
        if (!(months >= 1 && months <= 24)) fail(400, 'Enter how many months, from 1 to 24.');
        const next = nextOf(a.start, a.n + months); t.update(acc.ref, { n: a.n + months, next }); Object.assign(row, { what: `Subscription ${span(a.next, next)}`, ahead: { months, next } });
      } else row.what = text(b.note, 120) || fail(400, 'Write what it was for.');
      t.set(counters, { receipts: n }, { merge: true }); t.create(payments.doc(id), row);
    });
    if (cash.currency !== 'USD') await settingsRef.set({ rates: { [cash.currency]: cash.rate } }, { merge: true });
    return { id };
  }
  async function cancelPay(id, why, by) {
    const reason = text(why, 200) || fail(400, 'Write why.');
    await fs.runTransaction(async (t) => {
      const ref = payments.doc(id), p = (await t.get(ref)).data() ?? fail(404, 'Not found'); if (p.cancelled) fail(400, 'This payment is already cancelled.');
      const acc = accounts.doc(p.shop), a = (await t.get(acc)).data(), i = p.invoice && (await t.get(invoices.doc(p.invoice))).data();
      if (i) t.update(invoices.doc(p.invoice), { paid: Math.max(0, i.paid - p.amount), open: !i.cancelled });
      if (p.setup && a) t.update(acc, { setupDone: false });
      if (p.ahead && a) { if (a.next !== p.ahead.next || a.n < p.ahead.months) fail(400, 'Something was invoiced or changed after this payment. Set the day of the next invoice by hand first.'); t.update(acc, { n: a.n - p.ahead.months, next: nextOf(a.start, a.n - p.ahead.months) }); }
      t.update(ref, { cancelled: today(), why: reason, cancelledBy: by, was: p.amount, amount: 0 }); // zero, so that no sum counts it
    });
  }
  const shown = (p) => ({ ...p, how: METHODS[p.method] ?? p.method, words: paidWords(p.cancelled ? { ...p, amount: p.was } : p) }), newest = (rows) => rows.sort((x, y) => (y.created ?? y.at) - (x.created ?? x.at));

  // ---------- what the admin sees ----------
  async function shops() {
    const [all, acc, open, links, set] = await Promise.all([fs.collection('agentShops').select('name', 'type', 'created', 'on', 'held').get(), list(accounts), list(invoices.where('open', '==', true)), senders(), settings()]), by = new Map(acc.map((a) => [a.id, a]));
    return all.docs.map((d) => { const s = d.data(), a = by.get(d.id), mine = open.filter((i) => i.shop === d.id), its = links.filter((l) => l.shop === d.id); return { id: d.id, name: s.name, type: s.type, created: s.created, on: s.on, link: its.some((l) => l.state === 'on') ? 'on' : its.length ? 'away' : 'off', own: Boolean(set.sender) && its.some((l) => l.phone === set.sender), status: a?.status ?? 'none', monthly: a?.monthly ?? 0, next: a?.next ?? null, owed: mine.reduce((x, i) => x + i.total - i.paid, 0), late: mine.filter((i) => i.due < today()).reduce((x, i) => x + i.total - i.paid, 0) }; }).sort((a, b) => b.late - a.late || b.created - a.created);
  }
  return {
    settings, bill, send, sendPaid, addInvoice, cancelInvoice, saveAccount, pay, cancelPay, shops,
    async overview() {
      const [all, set, taken] = await Promise.all([shops(), settings(), list(payments.where('day', '>=', `${today().slice(0, 7)}-01`))]), sum = (k, l = all) => l.reduce((a, s) => a + s[k], 0), active = all.filter((s) => s.status === 'active');
      return { shops: all, businesses: all.length, active: active.length, monthly: sum('monthly', active), owed: sum('owed'), late: sum('late'), taken: taken.reduce((a, p) => a + p.amount, 0), sender: { phone: set.sender, ...(await sender(set)) } };
    },
    async shop(id) {
      const s = (await shopRef(fs, id).get()).data() ?? fail(404, 'Not found'), [a, inv, paid, set] = await Promise.all([read(accounts.doc(id)), list(invoices.where('shop', '==', id)), list(payments.where('shop', '==', id)), settings()]);
      return { id, name: s.name, type: s.type, on: s.on, account: a, invoices: await withState(newest(inv).slice(0, 60)), payments: newest(paid).slice(0, 60).map(shown), fees: { setup: set.setup, monthly: set.monthly } };
    },
    invoices: async (open) => withState(newest(open ? await list(invoices.where('open', '==', true)) : await list(invoices.orderBy('created', 'desc').limit(200)))),
    invoice: async (id) => { const i = await read(invoices.doc(id)) ?? fail(404, 'Not found'), set = await settings(); return { ...(await withState([i]))[0], text: wordsOf(i, set), pay: set.pay, payments: newest(await list(payments.where('invoice', '==', id))).map(shown) }; },
    payments: async (month) => { const m = /^20\d\d-(0[1-9]|1[0-2])$/.test(month ?? '') ? month : today().slice(0, 7); return { month: m, rows: newest(await list(payments.where('day', '>=', `${m}-01`).where('day', '<=', `${m}-31`))).map(shown) }; },
    senders: async () => { const all = await senders(), names = new Map(await Promise.all([...new Set(all.map((l) => l.shop))].map(async (s) => [s, (await shopRef(fs, s).get()).data()?.name ?? '']))); return all.map((l) => ({ phone: l.phone, state: l.state, shop: names.get(l.shop) })); },
    async saveSettings(b) {
      const days = Number(b.dueDays), sent = phone(b.sender), words = text(b.words, 1500) || INVOICE;
      if (!(Number.isInteger(days) && days >= 0 && days <= 60)) fail(400, 'Enter the days to pay, from 0 to 60.');
      if (sent && !(await senders()).some((l) => l.phone === sent)) fail(400, 'That number is not linked to WhatsApp.');
      for (const [all, w] of words.matchAll(/\{([^}]*)\}/g)) if (!INVOICE_WORDS.includes(w)) fail(400, `There is no ${all}. Use ${INVOICE_WORDS.map((x) => `{${x}}`).join(', ')}.`);
      if (!words.includes('{total}')) fail(400, 'The message must have {total} in it.');
      await settingsRef.set({ setup: money(b.setup, 'setup fee'), monthly: money(b.monthly, 'monthly fee'), dueDays: days, auto: Boolean(b.auto), pay: text(b.pay, 400), words, sender: sent }, { merge: true });
    },
  };
}

/** Once a day: the invoices of every subscription whose month begins. Safe to repeat. */
export async function billAll({ fs }) {
  const o = createOffice({ fs }), due = await fs.collection('agentAccounts').where('next', '<=', today()).get(); let made = 0;
  for (const d of due.docs) try { made += (await o.bill(d.id)).length; } catch (e) { console.error('billing', d.id, e.message); }
  return made;
}
/** Each minute, in the daytime: the invoices that wait to go out. One that cannot go now is tried again, and says why. */
export async function sendInvoices({ fs }, now = Date.now()) {
  const hour = new Date(now + 2 * 3600e3).getUTCHours(); if (hour < CONFIG.INVOICE_FROM || hour >= CONFIG.INVOICE_TO) return 0;
  const wait = await fs.collection('agentInvoices').where('send', '==', true).limit(20).get(); if (wait.empty) return 0;
  const o = createOffice({ fs }), set = await o.settings(); let sent = 0;
  for (const d of wait.docs) try { const r = await o.send(d.id, set); if (!r.why) sent++; else if (r.never || d.data().why !== r.why) await d.ref.update({ why: r.why, ...(r.never && { send: false }) }); } catch (e) { console.error('invoice', d.id, e.message); }
  return sent;
}
