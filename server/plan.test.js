// The daily limit of each WhatsApp number, and the record of what was sent.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { fs, business, tel, stop } from './testkit.js';
import { today, addTime } from './util.js';
import { createPlan, dayOf } from './plan.js';
import { sendDue } from './daily.js';
import { sentResult } from './queue.js';
after(stop);
const outbox = async (id) => (await fs.collection('agentShops').doc(id).collection('outbox').get()).docs.map((d) => ({ id: d.id, ...d.data() }));

/** Room all day long, whatever the hour the tests run at. */
async function free(id) { await fs.collection('agentShops').doc(id).update({ 'remind.from': '00:00', 'remind.to': '23:59', 'remind.limit': 20 }); }
/** As if the time of everything that waits had come, today. */
async function goOut(id) { for (const d of (await fs.collection('agentSends').where('shop', '==', id).get()).docs) await d.ref.update({ at: Date.now() - 1000, day: today() }); await sendDue({ fs }); }

test('gym: ten a day from each number, the rest tomorrow, and every message accounted for', async () => {
  const g = await business('gym'), month = g.me.shop.items[0].id, D = (n) => addTime(today(), { days: n }), shop = fs.collection('agentShops').doc(g.id), noon = Date.parse(`${today()}T03:00:00Z`), waiting = async () => (await fs.collection('agentSends').where('shop', '==', g.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const link = (n) => fs.collection('agentLinks').doc(n ? `${g.id}-${n}` : g.id).set({ shop: g.id, state: 'on', wanted: false, phone: tel(), created: n }); await link(0); await link(1); await link(2);
  // 65 people, 3 numbers: 30 today (it is 5 in the morning), 30 tomorrow, 5 the day after. All at different times inside the hours.
  const items = Array.from({ length: 65 }, (_, i) => ({ id: `${g.id}~r~x${i}`, customer: `x${i}`, name: `P${i}`, kind: 'reminder', auto: true })), plan = createPlan(fs, g.id, (await shop.get()).data()), [a, b] = await Promise.all([plan.plan(items.slice(0, 40), { id: 'r-1', kind: 'reminders', title: 'Reminders' }, { now: noon }), plan.plan(items.slice(40), { id: 'r-1', kind: 'reminders', title: 'Reminders' }, { now: noon })]);
  assert.equal(a.planned + b.planned, 65); let all = await waiting(); const by = (f) => all.reduce((o, x) => ({ ...o, [f(x)]: (o[f(x)] ?? 0) + 1 }), {});
  assert.deepEqual(by((x) => x.day), { [D(0)]: 30, [D(1)]: 30, [D(2)]: 5 }); assert.ok(Object.values(by((x) => `${x.day}${x.via}`)).every((n) => n <= 10)); assert.ok(new Set(all.map((x) => x.at)).size > 60);
  for (const x of all) { const h = new Date(x.at + 2 * 3600e3), m = h.getUTCHours() * 60 + h.getUTCMinutes(); assert.ok(m >= 540 && m <= 1020 && dayOf(x.at) === x.day, h.toISOString()); }
  assert.equal((await plan.plan(items, { id: 'r-1' }, { now: noon })).planned, 0, 'never planned twice'); let p = await plan.progress(noon); assert.deepEqual([p.runs[0].total, p.runs[0].left, p.runs[0].last], [65, 65, Math.max(...all.map((x) => x.at))]); assert.deepEqual(p.numbers.map((n) => n.used), [10, 10, 10]);
  // Other days and a lower limit: all of them get a new time. Sunday and Saturday stay free.
  const r = createPlan(fs, g.id, { remind: { days: [1, 2, 3, 4, 5], limit: 5 } }); await r.again(noon); all = await waiting(); assert.equal(all.length, 65); assert.ok(all.every((x) => ![0, 6].includes(new Date(`${x.day}T12:00:00Z`).getUTCDay()))); assert.ok(Object.values(by((x) => `${x.day}${x.via}`)).every((n) => n <= 5));
  assert.equal(await plan.stop(await waiting(), noon), 65); p = await plan.progress(noon); assert.deepEqual([p.runs[0].left, p.runs[0].stopped, p.numbers[0].used], [0, 65, 0]);
  await shop.collection('runs').doc('r-1').update({ at: 1 }); // it was made at 5 in the morning, which may still be ahead
  // For real: one pays before their time, one number goes away, WhatsApp takes one and refuses one.
  await free(g.id); await fs.collection('agentLinks').doc(`${g.id}-2`).delete(); const people = []; for (const n of ['Ann', 'Ben', 'Cat']) people.push(await g.call('POST', '/customers', { name: n, phone: tel(), planId: month, paidUntil: D(-3) }));
  assert.equal((await g.call('POST', '/reminders', {})).planned, 3); await g.call('POST', '/pay', { customer: people[2].id, item: month, amount: 25 }); await fs.collection('agentLinks').doc(`${g.id}-1`).update({ state: 'off' });
  await goOut(g.id); await goOut(g.id); const out = await outbox(g.id); assert.equal(out.length, 2); assert.ok(out.every((x) => x.link === g.id && x.plan.run === `r-${today()}`)); p = await g.call('GET', '/sending'); assert.deepEqual([p.runs[0].total, p.runs[0].skipped, p.runs[0].left], [3, 1, 2], 'on its way is not done yet');
  await sentResult(fs, g.id, out[0].id, out[0].chat, 'sent', '', out[0].plan); await sentResult(fs, g.id, out[1].id, out[1].chat, 'failed', 'WhatsApp did not take it', out[1].plan); p = await g.call('GET', '/sending'); assert.deepEqual([p.runs[0].sent, p.runs[0].failed, p.runs[0].left, p.runs[0].problems.length, p.numbers[0].sent, p.next.length], [1, 1, 0, 2, 1, 0]);
  // Every number used up: one by hand goes tomorrow. Linking the number again does not give ten more.
  const phone = (await fs.collection('agentLinks').doc(g.id).get()).data().phone.slice(1); await shop.collection('days').doc(today()).set({ slots: { [phone]: Array.from({ length: 20 }, (_, i) => i) } }, { merge: true }); const dan = await g.call('POST', '/customers', { name: 'Dan', phone: tel(), planId: month, paidUntil: D(-3) });
  const later = (await g.call('POST', `/customers/${dan.id}/remind`)).at; assert.equal(dayOf(later), D(1)); assert.equal((await outbox(g.id)).filter((x) => x.chat === dan.id).length, 0); assert.equal((await g.call('POST', `/customers/${dan.id}/remind`)).at, later);
  // Yesterday's message that never got out does not use up more than today allows.
  await fs.collection('agentSends').doc(`${g.id}~r~${dan.id}`).update({ at: Date.now() - 1000, day: D(-1) }); await sendDue({ fs }); assert.equal((await waiting())[0].day, D(1));
  await g.call('PUT', '/shop', { remind: { auto: false, before: 3, again: 7, from: '10:00', to: '10:30' } }, 400); await g.call('PUT', '/shop', { remind: { auto: false, before: 3, again: 7, limit: 99 } }, 400); await g.call('PUT', '/shop', { remind: { auto: false, before: 3, again: 7, days: [] } }, 400);
  await g.call('PUT', '/shop', { remind: { auto: false, before: 3, again: 7, from: '08:00', to: '12:00', days: [6], limit: 4 } }); const [w] = await waiting(); assert.equal(new Date(`${w.day}T12:00:00Z`).getUTCDay(), 6); assert.equal((await g.call('POST', `/sending/${w.run.split('~')[1]}/stop`)).stopped, 1); assert.equal((await waiting()).length, 0);
});
