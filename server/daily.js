// What happens by the clock, for businesses with members. Once each morning the reminders of the day get their times;
// every minute, whatever has reached its time goes out.
import { TYPES } from './types.js';
import { CONFIG } from './config.js';
import { today, addTime } from './util.js';
import { shopRef, numbers } from './queue.js';
import { createBook } from './book.js';
import { rulesOf } from './members.js';
import { billAll, sendInvoices } from './office.js';
import { createPlan, openNow, keyOf, dayOf } from './plan.js';

const each = (list, n, fn) => Promise.all(Array.from({ length: n }, async () => { for (let x; (x = list.shift());) await fn(x); }));

/** Early each day. Safe to repeat: somebody who already has a time is not planned twice. */
export async function morning({ fs }) {
  const kinds = Object.keys(TYPES).filter((k) => TYPES[k].members), shops = (await fs.collection('agentShops').where('type', 'in', kinds).get()).docs, done = []; let failed = null;
  await each(shops, 10, async (d) => {
    try {
      const shop = d.data(), { members } = createBook(fs, d.id, shop);
      await members.overview();
      if (rulesOf(shop).auto && !shop.held) done.push([d.id, (await members.planReminders(true)).planned]);
      // Old records of the sending are thrown away, so they do not fill up the storage.
      for (const [c, keep] of [['days', CONFIG.KEEP_DAYS], ['runs', CONFIG.KEEP_DAYS], ['reminders', 400]]) { const old = await shopRef(fs, d.id).collection(c).where('day', '<', addTime(today(), { days: -keep })).limit(400).get(); if (old.empty) continue; const b = fs.batch(); old.docs.forEach((x) => b.delete(x.ref)); await b.commit(); }
    } catch (e) { console.error('morning', d.id, e.message); failed = e; }
  });
  await billAll({ fs });
  if (failed) throw failed; // so that the clock tries again
  return done;
}

/** Every minute, beside sendDue. */
export { sendInvoices };
/** Every minute. */
export async function sendDue({ fs }, { now = Date.now(), limit = 300 } = {}) {
  const got = await fs.collection('agentSends').where('at', '<=', now).orderBy('at').limit(limit).get(); if (got.empty) return 0;
  const by = {}; for (const d of got.docs) (by[d.data().shop] ??= []).push({ id: d.id, ...d.data() });
  await each(Object.entries(by), 10, async ([id, list]) => {
    const shop = (await shopRef(fs, id).get()).data(); if (!shop) { await Promise.all(list.map((x) => fs.collection('agentSends').doc(x.id).delete())); return; }
    const plan = createPlan(fs, id, shop), { members } = createBook(fs, id, shop), links = await numbers(fs, id), move = [];
    for (const x of list) {
      try {
        if (shop.held || (x.auto && !rulesOf(shop).auto)) { await plan.finish(x, 'stopped'); continue; }
        const link = links.find((l) => keyOf(l) === x.via && l.state === 'on');
        if (now - x.since > CONFIG.KEEP_WAITING * 864e5 && !links.some((l) => l.state === 'on')) { await plan.finish(x, 'failed', 'WhatsApp was not linked'); continue; }
        if (!link || x.day !== dayOf(now) || !openNow(plan.rules, now)) { move.push(x); continue; } // its number is away, or its time passed
        const { skip, fail, sent } = await members.sendPlanned(x, { link: link.id, plan: { run: x.run.split('~')[1], day: x.day, key: x.via, name: x.name } });
        if (sent) await fs.collection('agentSends').doc(x.id).delete(); // from here the answer of WhatsApp counts it
        else await plan.finish(x, skip ? 'skipped' : 'failed', skip ?? fail);
      } catch (e) { console.error('sendDue', id, x.id, e.message); }
    }
    if (move.length) {
      await plan.giveBack(move);
      const off = links.filter((l) => l.state !== 'on').map((l) => l.id), r = off.length < links.length ? await plan.plan(move, null, { now, moved: true, not: off }) : { why: 'off' };
      // No number works at the moment: look again in a while.
      if (r.why) { const b = fs.batch(); for (const x of move) { const at = now + 15 * 60e3; b.update(fs.collection('agentSends').doc(x.id), { at, key: `${id}~${at}` }); } await b.commit(); }
    }
  });
  return got.size;
}
