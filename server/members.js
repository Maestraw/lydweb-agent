// What only businesses with members have (gyms): who owes what, reminders, notices, receipts and the monthly report.
import { PERIOD } from './types.js';
import { CONFIG } from './config.js';
import { newId, fail, text, today, isDay, niceDay, addTime, fill, usd } from './util.js';
import { shopRef, notify } from './queue.js';

const SOON = 7, METHODS = { cash: 'Cash', ecocash: 'EcoCash', innbucks: 'InnBucks', bank: 'Bank transfer', card: 'Card' };
const times = (p, n) => ({ months: (p.months ?? 0) * n, days: (p.days ?? 0) * n });
/** A plan that begins again when it ends. A day pass does not, so nobody owes for the next one. */
export const goesOn = (item) => { const p = PERIOD[item?.unit]; return p && (p.months || p.days) ? p : null; };
export const planOf = (shop, c) => (shop.items ?? []).find((i) => i.id === c.planId) ?? (shop.items ?? []).find((i) => i.name === c.plan) ?? null;
/** When a payment ends. from is the day it starts; n is how many times the plan is paid. */
export const covers = (item, from, n = 1) => addTime(from, times(PERIOD[item.unit], n));
/** How a membership stands today: ok, soon, over, left or none, and what is owed: one more period each time a new one began. */
export function standing(shop, c, now = today()) {
  const debt = c.debt ?? 0; // from before, written down by hand; it comes on top of the plan
  if (c.left) return { state: 'left', owed: debt };
  if (!c.paidUntil) return { state: 'none', owed: debt };
  const item = planOf(shop, c), period = goesOn(item), price = item?.price ?? null, state = c.paidUntil < now ? 'over' : c.paidUntil <= addTime(now, { days: SOON }) ? 'soon' : 'ok';
  let n = 0; if (period) while (n < 60 && addTime(c.paidUntil, times(period, n)) < now) n++;
  return { state, owed: n * (price ?? 0) + debt, price: period ? price : null };
}
export const rulesOf = (shop) => ({ auto: false, before: 3, again: 7, ...shop.remind });
/** Which reminder somebody should get today, or null. Each goes once; the overdue one again every few days, a few times. */
export function due(shop, c, now = today()) {
  const r = rulesOf(shop), s = standing(shop, c, now);
  if (s.state === 'left') return null;
  // Somebody whose plan is fine but who still has old debt. Not soon after another reminder.
  const old = c.debt > 0 && (c.remDebtTimes ?? 0) < CONFIG.LATE_REMINDERS && (!c.reminded || addTime(c.reminded, { days: r.again }) <= now) ? 'debt' : null;
  if (s.state === 'none' || !goesOn(planOf(shop, c))) return old;
  if (c.paidUntil > now) return c.paidUntil <= addTime(now, { days: r.before }) && c.remBefore !== c.paidUntil ? 'before' : old;
  if (c.paidUntil === now) return c.remDue === c.paidUntil ? old : 'due';
  const sent = c.remFor === c.paidUntil ? c.remTimes ?? 0 : 0;
  return sent < CONFIG.LATE_REMINDERS && (!c.remLate || addTime(c.remLate, { days: r.again }) <= now) ? 'late' : null;
}
const first = (c) => (c.name.startsWith('+') ? '' : c.name.split(' ')[0]);

export function createMembers(fs, shopId, shop, type, read) {
  const ref = shopRef(fs, shopId), customers = ref.collection('customers'), payments = ref.collection('payments'), list = async (q) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const dress = (c) => ({ ...c, ...standing(shop, c) });

  // ---------- reminders ----------
  const words = (c, kind) => { const s = standing(shop, c); return fill(shop.texts?.[kind] ?? type.remind[kind], { name: first(c), shop: shop.name, date: c.paidUntil ? niceDay(c.paidUntil) : '', debt: c.debt > 0 ? `You also have an old balance of ${usd(c.debt)}.` : '', price: s.price ? usd(s.price) : '', owed: s.owed ? usd(s.owed) : 'your next payment', pay: shop.payment ? `How to pay: ${shop.payment.replace(/\.$/, '')}.` : '' }); };
  /** Sends one, and notes it. The name of the message is always the same, so it cannot go twice on one day. */
  async function sendOne(c, kind, by, slow) {
    const id = `r-${c.id}-${kind === 'late' ? today() : kind === 'debt' ? `${today()}-debt` : `${c.paidUntil}-${kind}`}`, body = words(c, kind), why = await notify(fs, shopId, { phone: c.phone, name: c.name, text: body, id, slow });
    if (why) return why;
    const b = fs.batch();
    b.update(customers.doc(c.id), { reminded: today(), ...(kind === 'before' ? { remBefore: c.paidUntil } : kind === 'due' ? { remDue: c.paidUntil } : kind === 'debt' ? { remDebtTimes: (c.remDebtTimes ?? 0) + (c.reminded === today() ? 0 : 1) } : { remLate: today(), remFor: c.paidUntil, remTimes: c.remLate === today() ? c.remTimes ?? 1 : (c.remFor === c.paidUntil ? c.remTimes ?? 0 : 0) + 1 }) });
    b.set(ref.collection('reminders').doc(id), { customer: c.id, name: c.name, kind, text: body, day: today(), at: Date.now(), by });
    await b.commit();
    return null;
  }
  /** Those a query finds, and everybody with old debt, each once. */
  const withDebt = async (q) => { const [a, b] = await Promise.all([list(q), list(customers.where('debt', '>', 0).limit(2000))]), had = new Set(a.map((c) => c.id)); return [...a, ...b.filter((c) => !c.left && !had.has(c.id))]; };
  async function toRemind() {
    const all = await withDebt(customers.where('paidUntil', '<=', addTime(today(), { days: rulesOf(shop).before })).orderBy('paidUntil', 'desc').limit(2000));
    return all.map((c) => ({ ...dress(c), kind: due(shop, c) })).filter((c) => c.kind && c.phone).map((c) => ({ ...c, text: words(c, c.kind) }));
  }
  /** Everybody who is due, or only those chosen. */
  async function remindAll(by, only) {
    const all = (await toRemind()).filter((c) => !only || only.includes(c.id)), skipped = []; let sent = 0;
    for (const c of all) { const why = await sendOne(c, c.kind, by, all.length > 3); if (why) skipped.push({ name: c.name, why }); else sent++; if (/not linked/.test(why ?? '')) break; }
    return { sent, skipped };
  }
  /** Now, by hand, whether it is due or not. */
  async function remind(id, by) {
    const c = await read(customers.doc(id)) ?? fail(404, 'Not found');
    if (c.left || (!c.paidUntil && !c.debt)) fail(400, 'They have no plan to remind them of.');
    const s = standing(shop, c).state, debt = c.debt > 0 && (s === 'ok' || s === 'none' || !goesOn(planOf(shop, c)));
    const why = await sendOne(c, debt ? 'debt' : c.paidUntil < today() ? 'late' : c.paidUntil === today() ? 'due' : 'before', by, false);
    if (why) fail(400, `Not sent: ${why}.`);
  }

  // ---------- receipts ----------
  const receipt = async (id) => { const p = await read(payments.doc(id)) ?? fail(404, 'Not found'); return { ...p, method: METHODS[p.method] ?? p.method, shop: { name: shop.name, address: shop.address } }; };
  async function sendReceipt(id) {
    const p = await receipt(id), c = await read(customers.doc(p.customer)) ?? fail(404, 'Not found'); if (p.cancelled) fail(400, 'That payment was cancelled.');
    const why = await notify(fs, shopId, { phone: c.phone, name: c.name, id: `p-${id}`, text: [`${shop.name}: receipt ${p.receipt ?? ''}`.trim(), `Hi ${first(c)}, thank you. We received ${usd(p.amount)} (${p.method}${p.ref ? `, ref ${p.ref}` : ''}) on ${niceDay(p.day)}${p.item ? ` for ${p.item}` : ''}.`, p.paidUntil && `You are paid until ${niceDay(p.paidUntil)}.`].filter(Boolean).join('\n') });
    return { why };
  }

  // ---------- notices ----------
  const AUDIENCE = { all: () => true, ok: (c) => c.state !== 'over' && !c.owed, over: (c) => c.state === 'over' || c.owed > 0 };
  const members = async () => (await withDebt(customers.where('paidUntil', '>', '').limit(5000))).map(dress);
  /** Kept with the business, so the agent knows them without looking anything up. */
  const change = (fn) => fs.runTransaction(async (t) => { const s = (await t.get(ref)).data(); t.update(ref, { notices: fn(s.notices ?? []) }); });
  async function saveNotice(id, b, by) {
    const row = { title: text(b.title, 100) || fail(400, 'Enter a title.'), body: text(b.body, 1200) || fail(400, 'Write the notice.'), until: b.until ? (isDay(b.until) ? b.until : fail(400, 'That day does not look right.')) : null, to: AUDIENCE[b.to] ? b.to : 'all' }, key = id ?? newId();
    await change((all) => { if (!id) return [{ id: key, ...row, by, day: today() }, ...all].slice(0, 30); if (!all.some((n) => n.id === id)) fail(404, 'Not found'); return all.map((n) => (n.id === id ? { ...n, ...row } : n)); });
    return { id: key };
  }
  const noticeOf = async (id) => ((await ref.get()).data().notices ?? []).find((n) => n.id === id) ?? fail(404, 'Not found');
  const reach = async () => { const all = await members(); return Object.fromEntries(Object.entries(AUDIENCE).map(([k, f]) => [k, all.filter(f).length])); };
  /** Sends a notice to members on WhatsApp, slowly. Pressing twice does not send twice. */
  async function sendNotice(id) {
    const n = await noticeOf(id), to = (await members()).filter(AUDIENCE[n.to]), skipped = []; let sent = 0;
    if (!to.length) fail(400, 'There is nobody to send it to.');
    for (let i = 0; i < to.length; i += 10) for (const [c, why] of await Promise.all(to.slice(i, i + 10).map(async (c) => [c, await notify(fs, shopId, { phone: c.phone, name: c.name, id: `o-${id}-${c.id}`, text: `*${n.title}*\n${n.body}\n${shop.name}`, slow: true })]))) if (why) skipped.push({ name: c.name, why }); else sent++;
    if (!sent) fail(400, `Not sent: ${skipped[0].why}.`);
    await change((all) => all.map((x) => (x.id === id ? { ...x, sent, sentOn: today() } : x)));
    return { sent, skipped };
  }
  const dropNotice = (id) => change((all) => all.filter((n) => n.id !== id));

  // ---------- the first screen and the report ----------
  const paidBetween = (from, to) => list(payments.where('day', '>=', from).where('day', '<=', to).limit(10000));
  async function overview() {
    const all = await members(), over = all.filter((c) => c.owed > 0).sort((a, b) => b.owed - a.owed), brief = (c) => ({ id: c.id, name: c.name, paidUntil: c.paidUntil, state: c.state, owed: c.owed, debt: c.debt ?? 0, price: c.price ?? null });
    const month = today().slice(0, 7), taken = (await paidBetween(`${month}-01`, today())).reduce((a, p) => a + p.amount, 0), now = { members: all.length, over: over.length, owed: over.reduce((a, c) => a + c.owed, 0) };
    // How it stood on the last day of a month cannot be worked out afterwards, so it is written down.
    await ref.collection('months').doc(month).set({ ...now, day: today() });
    return { ...now, taken, late: over.slice(0, 200).map(brief), ending: all.filter((c) => c.state === 'soon').sort((a, b) => (a.paidUntil < b.paidUntil ? -1 : 1)).slice(0, 200).map(brief), remind: all.filter((c) => due(shop, c)).length };
  }
  async function report(month) {
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month ?? '') || month > today().slice(0, 7)) fail(400, 'Choose a month.');
    const from = `${month}-01`, last = addTime(addTime(from, { months: 1 }), { days: -1 }), start = addTime(from, { months: -5 }), between = (c, f) => c.where(f, '>=', from).where(f, '<=', last).count().get().then((r) => r.data().count);
    if (month === today().slice(0, 7)) await overview();
    const [paid, joined, left, reminders, stood] = await Promise.all([paidBetween(start, last), between(customers, 'joined'), between(customers, 'left'), between(ref.collection('reminders'), 'day'), ref.collection('months').doc(month).get()]);
    const real = paid.filter((p) => !p.cancelled), mine = real.filter((p) => p.day >= from), sum = (l) => l.reduce((a, p) => a + p.amount, 0);
    const by = (f) => Object.values(mine.reduce((o, p) => { const k = f(p); o[k] ??= { name: k, n: 0, total: 0 }; o[k].n++; o[k].total += p.amount; return o; }, {})).sort((a, b) => b.total - a.total);
    return { month, taken: sum(mine), payments: mine.length, methods: by((p) => METHODS[p.method] ?? p.method), plans: by((p) => p.item ?? 'Other'), joined, left, reminders, stood: stood.data() ?? null, months: Array.from({ length: 6 }, (_, i) => { const m = addTime(start, { months: i }).slice(0, 7); return { month: m, total: sum(real.filter((p) => p.day.startsWith(m))) }; }) };
  }
  return { dress, withDebt, toRemind, remindAll, remind, receipt, sendReceipt, saveNotice, sendNotice, dropNotice, reach, overview, report, sentReminders: () => list(ref.collection('reminders').orderBy('at', 'desc').limit(200)) };
}
