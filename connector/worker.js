// Shares the links between however many of these programs run. Each says every few seconds that it is alive; when one
// goes quiet, the others take over its businesses.
import { randomUUID } from 'node:crypto';
import { openLink } from './link.js';

export function startWorker({ fs, locks, logger, most = 150, beat = 15000, id = randomUUID(), open = openLink, ...linkOptions }) {
  const links = fs.collection('agentLinks'), workers = fs.collection('agentWorkers'), held = new Map(), wanted = new Map(), busy = new Set(), alive = new Map(), DEAD = beat * 4;
  let stopped = false;
  const dead = (w) => !w || Date.now() - (alive.get(w) ?? 0) > DEAD;

  /** One business's trouble must never stop the program: it holds everybody's links. The next look tries again. */
  const take = (shop) => grab(shop).catch((e) => console.error(shop, 'taking', e.message));
  async function grab(shop) {
    if (stopped || busy.has(shop)) return;
    let d = wanted.get(shop); const had = held.get(shop);
    if (had && (!d?.wanted || had.asked !== d.asked)) { busy.add(shop); try { held.delete(shop); await (d?.forget || !d?.wanted ? had.link.unlink() : had.link.close()); } finally { busy.delete(shop); } d = wanted.get(shop); }
    if (held.has(shop)) return;
    if (!d || (!d.wanted && !d.forget) || (d.owner !== id && !dead(d.owner)) || (d.wanted && held.size >= most)) return;
    busy.add(shop);
    try {
      const mine = await fs.runTransaction(async (t) => {
        const x = (await t.get(links.doc(shop))).data();
        if (!x || (x.owner && x.owner !== id && !dead(x.owner)) || (!x.wanted && !x.forget)) return null;
        t.update(links.doc(shop), { owner: id });
        return x;
      });
      if (!mine) return;
      if (!mine.wanted) { await fs.recursiveDelete(fs.collection('agentSessions').doc(shop)); await links.doc(shop).update({ state: 'off', forget: false, owner: null, phone: null, qr: null, code: null }); return; }
      const save = (f) => links.doc(shop).update(f);
      held.set(shop, { asked: mine.asked, link: open({
        fs, shop, locks, logger, codeFor: mine.codeFor, linkedSince: mine.since, ...linkOptions, status: save,
        taken: async (phone) => (await links.where('phone', '==', phone).get()).docs.some((x) => x.id !== shop && x.data().wanted),
        ended: async (error, { keep = false } = {}) => { held.delete(shop); await save({ state: 'off', error, qr: null, code: null, owner: null, ...(!keep && { phone: null }), wanted: false }); },
      }) });
      console.log(`holding ${held.size} link(s)`);
    } catch (e) { console.error(shop, 'taking', e.message); } finally { busy.delete(shop); }
  }
  const look = () => { for (const s of new Set([...wanted.keys(), ...held.keys()])) take(s); };
  const heartbeat = async () => {
    await workers.doc(id).set({ at: Date.now(), links: held.size });
    const all = await workers.get(); alive.clear();
    for (const w of all.docs) { alive.set(w.id, w.data().at); if (Date.now() - w.data().at > 86400e3) w.ref.delete().catch(() => {}); }
  };
  const seen = (s) => { for (const c of s.docChanges()) { if (c.type === 'removed') wanted.set(c.doc.id, { ...c.doc.data(), wanted: false, forget: wanted.get(c.doc.id)?.forget }); else wanted.set(c.doc.id, c.doc.data()); take(c.doc.id); } };
  let stops = [], timer;
  const begin = heartbeat().then(() => {
    stops = [links.where('wanted', '==', true), links.where('forget', '==', true)].map((q) => q.onSnapshot(seen, (e) => { console.error('links', e.message); process.exit(1); })); // whatever starts it, starts it again
    timer = setInterval(() => heartbeat().then(look).catch((e) => console.error('heartbeat', e.message)), beat);
  });
  return { id, begin, held, async stop() { stopped = true; await begin; clearInterval(timer); stops.forEach((f) => f()); await Promise.all([...held].map(async ([shop, h]) => { await h.link.close(); await links.doc(shop).update({ owner: null }); })); held.clear(); await workers.doc(id).delete(); } };
}
