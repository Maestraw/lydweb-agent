// When reminders and notices go out. Each WhatsApp number may send only so many a day (10 unless the owner changes it),
// at different times, so WhatsApp does not take it for a spammer. What does not fit today gets a time tomorrow, and so on.
//
//   agentSends/{id}            one small document for each message that waits for its time; gone when it was dealt with
//   agentShops/{s}/days/{day}  which times each number has given away that day, and what it sent
//   agentShops/{s}/runs/{id}   one for the reminders of a day, and one for each notice: how many, and how it went
//
// Nothing is copied into the waiting documents: the words are written when it goes out, so somebody who paid meanwhile
// gets no reminder. The look for what is due costs one read a minute, for all businesses together, when there is nothing.
import { createHash } from 'node:crypto';
import { CONFIG } from './config.js';
import { digits, addTime } from './util.js';
import { shopRef, numbers } from './queue.js';

const ZONE = 2 * 3600e3; // Zimbabwe, all year
export const dayOf = (now = Date.now()) => new Date(now + ZONE).toISOString().slice(0, 10);
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();
export const hoursOf = (shop) => ({ from: '09:00', to: '17:00', days: [0, 1, 2, 3, 4, 5, 6], limit: CONFIG.DAILY, ...shop.remind });
/** The day is cut into as many parts as a number may send; each message goes somewhere inside its part, elsewhere for every number and day. */
export function slotAt(r, day, key, k) {
  const a = minutes(r.from), step = (minutes(r.to) - a) / r.limit, h = createHash('sha256').update(`${key}${day}${k}`).digest().readUInt16BE(0) / 65536;
  return Date.parse(`${day}T00:00:00Z`) - ZONE + Math.round((a + (k + 0.05 + h * 0.85) * step) * 60e3);
}
/** May something go out now? A little after the end is fine: that is one that was just late. */
export const openNow = (r, now) => { const d = new Date(now + ZONE), m = d.getUTCHours() * 60 + d.getUTCMinutes(); return r.days.includes(d.getUTCDay()) && m >= minutes(r.from) && m <= minutes(r.to) + 15; };
/** A number is counted by its phone number, so linking it again does not start its day anew. */
export const keyOf = (link) => digits(link.phone) || link.id;

export function createPlan(fs, shopId, shop) {
  const ref = shopRef(fs, shopId), sends = fs.collection('agentSends'), r = hoursOf(shop), dayRef = (d) => ref.collection('days').doc(d), runRef = (id) => ref.collection('runs').doc(id);
  const usable = async () => (await numbers(fs, shopId)).filter((l) => l.state === 'on' || l.state === 'away');
  const docs = async (q) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const mine = (limit) => { const q = sends.where('key', '>=', `${shopId}~`).where('key', '<', `${shopId}~\uf8ff`).orderBy('key'); return docs(limit ? q.limit(limit) : q); };

  /**
   * Gives each its time. items: { id, customer, name, kind: 'reminder' | 'notice', notice, auto, hand, chatLink }
   * run: { id, kind, title }. moved: they had a time already, which passed or no longer fits.
   */
  async function plan(items, run, { now = Date.now(), moved = false, not = [], fresh = false } = {}) {
    const links = (await usable()).filter((l) => !not.includes(l.id)), out = { planned: 0, first: null, last: null };
    if (!links.length) return { ...out, why: 'WhatsApp is not linked' };
    const keys = links.map(keyOf), seen = new Set(), runOf = (x) => run?.id ?? x.run.split('~')[1];
    for (let i = 0; i < items.length; i += 150) {
      const part = items.slice(i, i + 150), refs = part.map((x) => sends.doc(x.id));
      const got = await fs.runTransaction(async (t) => {
        const had = await t.getAll(...refs), names = [...new Set(part.map(runOf))], was = await t.getAll(...names.map(runRef)), ends = {}, days = [], times = []; let day = dayOf(now);
        const open = async (n) => { // the next day on which something may go out
          while (days.length <= n) {
            while (!r.days.includes(weekday(day))) day = addTime(day, { days: 1 });
            const slots = (await t.get(dayRef(day))).data()?.slots ?? {}, free = {};
            for (const k of keys) { const used = slots[k] ?? []; free[k] = Array.from({ length: r.limit }, (_, s) => s).filter((s) => !used.includes(s) && slotAt(r, day, k, s) > now).slice(0, Math.max(0, r.limit - used.length)); }
            days.push({ day, slots, free, changed: false }); day = addTime(day, { days: 1 });
          }
          return days[n];
        };
        const rows = []; let from = 0;
        for (let j = 0; j < part.length; j++) {
          const x = part[j]; if (moved ? !had[j].exists : had[j].exists) continue;
          for (let n = from; ; n++) {
            const d = await open(n), left = keys.filter((k) => d.free[k].length);
            if (!left.length) { if (n === from) from++; continue; }
            // From the number they know, when it still can that day; or else from the one with the most room.
            const own = links.find((l) => l.id === x.chatLink), k = own && left.includes(keyOf(own)) ? keyOf(own) : left.sort((a, b) => d.free[b].length - d.free[a].length)[0], s = d.free[k].shift(), at = slotAt(r, d.day, k, s);
            d.slots[k] = [...(d.slots[k] ?? []), s]; d.changed = true; times.push(at); ends[runOf(x)] = Math.max(ends[runOf(x)] ?? 0, at);
            rows.push([refs[j], { shop: shopId, key: `${shopId}~${at}`, run: `${shopId}~${runOf(x)}`, customer: x.customer, name: x.name, kind: x.kind, ...(x.notice && { notice: x.notice }), ...(x.auto && { auto: true }), ...(x.hand && { hand: true }), via: k, day: d.day, slot: s, at, since: x.since ?? now }]);
            break;
          }
        }
        for (const [a, b] of rows) t.set(a, b);
        for (const d of days) if (d.changed) t.set(dayRef(d.day), { day: d.day, slots: d.slots }, { merge: true });
        // When the last one goes out, kept here so that nobody has to read all that wait to know it.
        names.forEach((n, j) => { if (ends[n]) t.set(runRef(n), { last: Math.max(ends[n], fresh && !seen.has(n) ? 0 : was[j].data()?.last ?? 0) }, { merge: true }); });
        if (run && !moved && rows.length) t.set(runRef(run.id), { kind: run.kind, title: run.title, at: now, day: dayOf(now), total: fs.add(rows.length) }, { merge: true });
        return { times, names };
      }, { maxAttempts: 10 });
      got.names.forEach((n) => seen.add(n));
      out.planned += got.times.length; for (const at of got.times) { out.first = Math.min(out.first ?? at, at); out.last = Math.max(out.last ?? at, at); }
    }
    return out;
  }
  /** For one that goes out now, by hand: takes one of today's places of a number, or answers null when they are all gone. */
  async function takeNow(chatLink, now = Date.now()) {
    const links = (await usable()).filter((l) => l.state === 'on'), day = dayOf(now); if (!links.length) return { why: 'WhatsApp is not linked' };
    return fs.runTransaction(async (t) => {
      const slots = (await t.get(dayRef(day))).data()?.slots ?? {}, room = links.filter((l) => (slots[keyOf(l)] ?? []).length < r.limit), used = (l) => (slots[keyOf(l)] ?? []).length;
      const l = room.find((x) => x.id === chatLink) ?? room.sort((a, b) => used(a) - used(b))[0]; if (!l) return null;
      const k = keyOf(l), s = Array.from({ length: r.limit }, (_, i) => i).find((i) => !(slots[k] ?? []).includes(i)) ?? r.limit;
      t.set(dayRef(day), { day, slots: { [k]: [...(slots[k] ?? []), s] } }, { merge: true });
      return { link: l.id, key: k, day, slot: s };
    });
  }
  /** Gives a place back that was not used. */
  const giveBack = (list) => fs.runTransaction(async (t) => {
    const names = [...new Set(list.map((x) => x.day))], got = names.length ? await t.getAll(...names.map(dayRef)) : [];
    got.forEach((d, i) => { const slots = d.data()?.slots; if (!slots) return; for (const x of list) if (x.day === names[i] && slots[x.via]) slots[x.via] = slots[x.via].filter((s) => s !== x.slot); t.update(d.ref, { slots }); });
  });
  /** One is dealt with without being sent. Counted once, however often this is tried. */
  const finish = (x, how, why = '') => fs.runTransaction(async (t) => {
    const s = sends.doc(x.id); if (!(await t.get(s)).exists) return false;
    t.delete(s); t.set(runRef(x.run.split('~')[1]), { [how]: fs.add(1), ...(why && { problems: fs.union({ name: x.name, why }) }) }, { merge: true }); return true;
  });
  /** Takes back what still waits: all of it, or what the test picks. */
  async function stop(list, now = Date.now()) {
    let n = 0;
    for (let i = 0; i < list.length; i += 100) { const part = list.slice(i, i + 100), gone = (await Promise.all(part.map(async (x) => ((await finish(x, 'stopped')) ? x : null)))).filter(Boolean); n += gone.length; await giveBack(gone.filter((x) => x.at > now)); }
    return n;
  }
  const waitingOf = (run) => docs(sends.where('run', '==', `${shopId}~${run}`));
  /** New hours, days or limit: everything that waits gets a new time. */
  async function again(now = Date.now()) { const all = await mine(); for (let i = 0; i < all.length; i += 150) await giveBack(all.slice(i, i + 150).filter((x) => x.at > now)); return all.length ? plan(all, null, { now, moved: true, fresh: true }) : null; }
  /** What the owner sees: today for each number, what waits, and whether everything was done. */
  async function progress(now = Date.now()) {
    const day = dayOf(now), [links, ahead, runs, next] = await Promise.all([numbers(fs, shopId), docs(ref.collection('days').where('day', '>=', day).orderBy('day').limit(60)), docs(ref.collection('runs').orderBy('at', 'desc').limit(20)), mine(40)]), t = ahead.find((d) => d.day === day) ?? {};
    return {
      limit: r.limit, from: r.from, to: r.to, days: r.days,
      numbers: links.map((l) => { const k = keyOf(l); return { id: l.id, name: l.name ?? '', phone: l.phone ?? '', state: l.state ?? 'off', used: (t.slots?.[k] ?? []).length, sent: t.sent?.[k] ?? 0, failed: t.failed?.[k] ?? 0, later: ahead.filter((d) => d.day > day).reduce((a, d) => a + (d.slots?.[k] ?? []).length, 0) }; }),
      runs: runs.map((x) => ({ id: x.id, kind: x.kind, title: x.title, day: x.day, total: x.total ?? 0, sent: x.sent ?? 0, failed: x.failed ?? 0, skipped: x.skipped ?? 0, stopped: x.stopped ?? 0, left: Math.max(0, (x.total ?? 0) - done(x)), last: x.last ?? null, problems: (x.problems ?? []).slice(-20) })),
      next: next.map((x) => ({ id: x.id, name: x.name, customer: x.customer, kind: x.kind, at: x.at, via: links.find((l) => keyOf(l) === x.via)?.name || `+${x.via}` })),
    };
  }
  return { rules: r, plan, takeNow, finish, stop, again, progress, waitingOf, mine, giveBack, dayRef, runRef };
}
const done = (x) => (x.sent ?? 0) + (x.failed ?? 0) + (x.skipped ?? 0) + (x.stopped ?? 0);
