// Answers one chat. Called when a message arrives (the Firestore trigger) and by the sweep for anything left behind.
import { CONFIG } from './config.js';
import { newId, sha } from './util.js';
import { chatRef, shopRef, waitingRef, out, alert, alertFrom } from './queue.js';
import { think } from './brain.js';
import { TYPES } from './types.js';
import { createBook } from './book.js';
import { rulesOf } from './members.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const month = () => new Date().toISOString().slice(0, 7);
const SHARDS = 8; // the count is spread out, so many chats can finish at the same moment

const seen = new Map(); // replies used per business, looked up at most every 30 seconds
export async function used(fs, shop, fresh = false) {
  const key = `${shop}~${month()}`, had = seen.get(key);
  if (!fresh && had && Date.now() < had.until) return had.n;
  const docs = await fs.getAll(...Array.from({ length: SHARDS }, (_, i) => shopRef(fs, shop).collection('usage').doc(`${month()}-${i}`)));
  const n = docs.reduce((a, d) => a + (d.data()?.n ?? 0), 0);
  if (seen.size > 5000) seen.clear();
  seen.set(key, { n, until: Date.now() + 30000 });
  return n;
}

/** Answers 'answered', 'busy' (another server has this chat), 'quiet' (nothing to say) or 'later' (it will be tried again). */
export async function answer(deps, shopId, chatId) {
  // When even the start does not work, the chat is still in agentWaiting and the sweep comes back to it.
  try { return await work(deps, shopId, chatId); } catch (e) { console.error('answer', shopId, chatId, e.message); return 'later'; }
}
async function work({ fs, model }, shopId, chatId) {
  const me = newId(), chat = chatRef(fs, shopId, chatId), waiting = waitingRef(fs, shopId, chatId);
  const claimed = await fs.runTransaction(async (t) => {
    const [c, w] = await t.getAll(chat, waiting);
    if (!c.exists || !w.exists) return 'quiet';
    if (c.data().lease && c.data().leaseUntil > Date.now()) return 'busy';
    t.update(chat, { lease: me, leaseUntil: Date.now() + CONFIG.LEASE_MS });
    return null;
  }, { maxAttempts: 10 });
  if (claimed) return claimed;
  /** Ends the work on this chat. fn adds what is saved with it. Answers false when more came in, or the lease went to another. */
  const settle = (seq, fn) => fs.runTransaction(async (t) => {
    const c = (await t.get(chat)).data();
    if (!c || c.lease !== me) return 'lost';
    const more = c.seq > seq, extra = fn?.(t, c) ?? {};
    t.update(chat, { handled: Math.max(seq, c.handled ?? 0), ...extra, ...(more ? { leaseUntil: Date.now() + CONFIG.LEASE_MS } : { lease: null, leaseUntil: 0 }) });
    if (!more) t.delete(waiting);
    return more ? 'more' : 'done';
  }, { maxAttempts: 10 });
  let result = 'quiet';
  try {
    for (let round = 0; round < 20; round++) {
      // Wait until they stopped typing for a moment, but never longer than a few times that.
      let c;
      for (let i = 0; i < 4; i++) {
        c = (await chat.get()).data();
        const left = c.lastIn + CONFIG.QUIET_MS - Date.now();
        if (left <= 0) break;
        await sleep(left);
      }
      const [s, log] = await Promise.all([shopRef(fs, shopId).get(), chat.collection('messages').orderBy('at', 'desc').limit(CONFIG.HISTORY).get()]);
      const shop = s.data(), seq = c.seq, read = log.docs.map((d) => d.data()).reverse(), fresh = (m) => m.who === 'customer' && m.seq > (c.handled ?? 0);
      // What still needs an answer goes last: it may have come in while the answer before it was being written, and would
      // otherwise look answered. What came after `seq` is for the next round.
      const messages = [...read.filter((m) => !fresh(m)), ...read.filter((m) => fresh(m) && m.seq <= seq)];
      const via = messages.findLast((m) => m.who === 'customer' && m.link)?.link ?? c.link; // the number they wrote to
      const now = Date.now(), hour = new Date(now).toISOString().slice(0, 13), inHour = c.hour === hour ? c.hourN ?? 0 : 0;
      const quiet = async (extra = {}) => settle(seq, () => extra);
      let state;
      if (!shop || c.personal || c.stopped || (c.pausedUntil ?? 0) > now || (!shop.on && !c.test) || seq <= (c.handled ?? 0)) state = await quiet();
      else if (inHour >= CONFIG.CHAT_PER_HOUR) state = await quiet({ needs: 'Very many messages in an hour. The agent stopped in case it is another robot.', needsAt: now });
      else if (!c.test && await used(fs, shopId) >= (shop.limit ?? CONFIG.FREE_REPLIES)) state = await quiet({ needs: 'The agent has used all its replies for this month.', needsAt: now });
      else {
        const wroteTo = via && (await fs.collection('agentLinks').doc(via).get()).data()?.name;
        const r = await think({ fs, model, shopId, shop, wroteTo, chatId, chat: c, messages, seq });
        const tell = r.chat.needs && shop.alert && !c.test ? (await alertFrom(fs, shopId, shop.alert, via)).link : null;
        state = await settle(seq, (t, cur) => {
          // Somebody of the business wrote or took over while the agent was thinking: keep out of it.
          if ((cur.pausedUntil ?? 0) > Date.now()) return {};
          const at = Date.now(), extra = { ...r.chat };
          if (r.reply) {
            const id = `a${seq}-${sha(`${shopId}${chatId}`).slice(0, 10)}`;
            t.set(chat.collection('messages').doc(id), { who: 'agent', text: r.reply, kind: 'text', at, state: c.test ? 'sent' : 'waiting' });
            if (!c.test) {
              out(fs, t, shopId, { id, chat: chatId, to: c.jid, text: r.reply, link: via });
              t.set(shopRef(fs, shopId).collection('usage').doc(`${month()}-${Math.floor(Math.random() * SHARDS)}`), { n: fs.add(1) }, { merge: true });
            }
            Object.assign(extra, { last: at, preview: r.reply.slice(0, 140), lastWho: 'agent', hour, hourN: inHour + 1, ...(!r.chat.needs && { unread: 0 }) });
          }
          if (tell) alert(fs, t, shopId, shop, { id: `n${seq}-${chatId}`, chat: { ...cur, ...r.chat, name: r.chat.name || cur.name }, needs: r.chat.needs, link: tell });
          return extra;
        });
        if (r.reply && state !== 'lost') result = 'answered';
      }
      if (state === 'lost') return 'busy';
      if (state === 'done') return result;
    }
    return result;
  } catch (e) {
    console.error('answer', shopId, chatId, e.message);
    // Give the chat back. The sweep tries again; after a few times a person is asked.
    const s = (await shopRef(fs, shopId).get().catch(() => null))?.data(), from = s?.alert ? (await alertFrom(fs, shopId, s.alert).catch(() => ({}))).link : null;
    await fs.runTransaction(async (t) => {
      const [c, w] = await t.getAll(chat, waiting);
      if (c.data()?.lease !== me) return;
      const tries = (w.data()?.tries ?? 0) + 1, over = tries >= CONFIG.TRIES;
      t.update(chat, { lease: null, leaseUntil: 0, ...(over && { handled: c.data().seq, needs: 'The agent could not answer. Please reply yourself.', needsAt: Date.now() }) });
      if (over && from && !c.data().test) alert(fs, t, shopId, s, { id: `f${c.data().seq}-${chatId}`, chat: c.data(), needs: 'The agent could not answer.', link: from });
      if (over) t.delete(waiting); else if (w.exists) t.update(waiting, { tries, at: Date.now(), failed: true });
    }).catch((x) => console.error('answer: giving back', x.message));
    return 'later';
  }
}

/** Looks for chats that have waited too long: a server stopped half way, or the model was down. */
export async function sweep(deps, { olderThan = 60000, limit = 200 } = {}) {
  const late = await deps.fs.collection('agentWaiting').where('at', '<', Date.now() - olderThan).orderBy('at').limit(limit).get();
  const list = late.docs.map((d) => d.data()), done = [];
  await Promise.all(Array.from({ length: 20 }, async () => { for (let w; (w = list.shift());) done.push(await answer(deps, w.shop, w.chat)); }));
  return done;
}

/** Every hour in the day: writes down how the month stands, and sends the reminders of businesses that switched that on. */
export async function morning({ fs }) {
  const kinds = Object.keys(TYPES).filter((k) => TYPES[k].members), shops = (await fs.collection('agentShops').where('type', 'in', kinds).get()).docs, done = [];
  await Promise.all(Array.from({ length: 10 }, async () => { for (let d; (d = shops.shift());) { try { const shop = d.data(), { members } = createBook(fs, d.id, shop); await members.overview(); if (rulesOf(shop).auto) done.push([d.id, (await members.remindAll('the agent')).sent]); } catch (e) { console.error('morning', d.id, e.message); } } }));
  return done;
}
