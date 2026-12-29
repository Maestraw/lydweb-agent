// Messages in and out. The rules that keep many chats going at once without missing or repeating one:
//
// - A message is saved before anyone thinks about it, and only once: WhatsApp's own message id is its name.
// - Every message from a customer gets the next number in its chat. `handled` is the last number that was dealt with.
// - A chat with something to answer has a document in agentWaiting. It goes only when nothing is left to answer.
// - One server at a time works on a chat (a lease). Different chats never wait for each other.
// - An answer and `handled` are saved together, so a chat cannot be answered twice for the same message.
// - What goes out has a fixed WhatsApp message id, so sending it again after a crash does not show it twice.
import { createHash } from 'node:crypto';
import { CONFIG } from './config.js';
import { newId, digits } from './util.js';

export const shopRef = (fs, shop) => fs.collection('agentShops').doc(shop);
export const chatRef = (fs, shop, chat) => shopRef(fs, shop).collection('chats').doc(chat);
export const waitingRef = (fs, shop, chat) => fs.collection('agentWaiting').doc(`${shop}~${chat}`);
/** The WhatsApp numbers of a business, the main one first. The first one linked has the business's own id. */
export async function numbers(fs, shop) {
  const all = await fs.collection('agentLinks').where('shop', '==', shop).get();
  return all.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => !l.remove).sort((a, b) => (b.main ?? 0) - (a.main ?? 0) || (a.created ?? 0) - (b.created ?? 0));
}
/** The number to send from: the one this customer wrote to, or else the main one. Answers { link } or { why }. */
export async function sendFrom(fs, shop, asked) {
  const all = await numbers(fs, shop), own = asked && all.find((l) => l.id === asked);
  if (own?.state === 'on') return { link: own.id };
  // It only lost its connection for a moment: another number would confuse the customer.
  if (own?.state === 'away') return { why: 'that WhatsApp number is connecting again' };
  const on = all.find((l) => l.state === 'on');
  return on ? { link: on.id } : { why: 'WhatsApp is not linked' };
}
/** Messages with one number share it with what the agent did because of them; the order in a chat is by `at`. */
const clip = (s) => String(s ?? '').slice(0, CONFIG.MAX_TEXT);
const waId = (s) => `3EB0${createHash('sha256').update(s).digest('hex').slice(0, 18).toUpperCase()}`;

/**
 * Saves a message a customer sent. Answers false when it was here already.
 * m: { chat, id, text, kind, name, phone, jid, at, test, link: the number they wrote to }
 * Somebody who writes to two numbers of a business has one chat; it is answered from the number of their last message.
 */
export async function receive(fs, shop, m) {
  const chat = chatRef(fs, shop, m.chat), msg = chat.collection('messages').doc(m.id), now = Date.now(), at = m.at ?? now;
  const stale = now - at > CONFIG.STALE_HOURS * 3600e3;
  return fs.runTransaction(async (t) => {
    const [c, had] = await t.getAll(chat, msg);
    if (had.exists || c.data()?.personal) return false; // a private chat is not kept here at all
    const seq = (c.data()?.seq ?? 0) + 1;
    t.create(msg, { who: 'customer', text: clip(m.text), kind: m.kind ?? 'text', at, seq, ...(m.link && { link: m.link }) });
    t.set(chat, {
      seq, last: at, preview: clip(m.text).slice(0, 140), lastWho: 'customer', lastIn: now, unread: (c.data()?.unread ?? 0) + 1,
      ...(m.name && !c.data()?.name && { name: String(m.name).slice(0, 80) }), ...(m.phone && { phone: m.phone }), ...(m.jid && { jid: m.jid }), ...(m.link && { link: m.link }), ...(m.test && { test: true }),
      ...(!c.exists && { handled: 0, created: now }),
    }, { merge: true });
    // `at` is when the trigger and the sweep look again; writing it wakes the function that answers.
    if (!stale) t.set(waitingRef(fs, shop, m.chat), { shop, chat: m.chat, seq, at: now, tries: 0 });
    return true;
  }, { maxAttempts: 10 });
}

/** Saves a message a person wrote, in the portal or on the phone itself, and keeps the agent quiet for a while. */
export async function personWrote(fs, shop, chatId, { id = newId(), text, by = '', sent = false, jid, phone, link, known = false }) {
  const chat = chatRef(fs, shop, chatId), msg = chat.collection('messages').doc(id), now = Date.now();
  return fs.runTransaction(async (t) => {
    const [c, had] = await t.getAll(chat, msg);
    // What the owner writes on the phone to somebody who never wrote to the business stays out of the records.
    if (had.exists || (known && (!c.exists || c.data().personal))) return false;
    t.create(msg, { who: 'person', text: clip(text), kind: 'text', at: now, by, state: sent ? 'sent' : 'waiting' });
    // What the customer wrote until now is answered by this. The agent stays on for what comes next, unless it was switched off here.
    t.set(chat, { last: now, preview: clip(text).slice(0, 140), lastWho: 'person', handled: c.data()?.seq ?? 0, seq: c.data()?.seq ?? 0, unread: 0, needs: null, needsAt: 0, ...(jid && { jid }), ...(phone && { phone }), ...(link && { link }) }, { merge: true });
    t.delete(waitingRef(fs, shop, chatId));
    if (!sent && !c.data()?.test) out(fs, t, shop, { id, chat: chatId, to: c.data()?.jid ?? jid, text, link: link ?? c.data()?.link });
    return true;
  });
}

/** Puts a message in the queue of the program that holds the WhatsApp link. */
export function out(fs, t, shop, { id, chat, to, text, link, slow = false, plan, pdf }) {
  t.set(shopRef(fs, shop).collection('outbox').doc(id), { chat, to, link: link ?? shop, text: clip(text), ...(slow && { slow }), ...(plan && { plan }), ...(pdf && { pdf }), at: Date.now(), state: 'waiting', tries: 0, waId: waId(`${shop}~${id}`) });
}

/** A message from the business itself, such as "your clothes are ready". Answers why it was not sent, or null.
 * pdf: what a file sent with it says, see connector/pdf.js.
 * slow: one of many, so answers to customers go first. link, plan: which number it was given to, and what counts it (plan.js). */
export async function notify(fs, shop, { phone, text, id = newId(), name, slow = false, link, plan, pdf }) {
  if (!phone) return 'there is no phone number';
  const chatId = digits(phone), chat = chatRef(fs, shop, chatId), msg = chat.collection('messages').doc(id), now = Date.now(), from = link ? { link } : await sendFrom(fs, shop, (await chat.get()).data()?.link);
  return fs.runTransaction(async (t) => {
    const [c, had] = await t.getAll(chat, msg);
    if (had.exists) return null;
    if (c.data()?.stopped) return 'they asked not to get messages';
    if (from.why) return from.why;
    t.create(msg, { who: 'shop', text: clip(text), ...(pdf && { file: pdf.file }), kind: 'text', at: now, state: 'waiting' });
    t.set(chat, { last: now, preview: clip(text).slice(0, 140), lastWho: 'shop', phone, jid: c.data()?.jid ?? `${chatId}@s.whatsapp.net`, link: from.link, ...(name && !c.data()?.name && { name }), ...(!c.exists && { seq: 0, handled: 0, unread: 0, created: now }) }, { merge: true });
    out(fs, t, shop, { id, chat: chatId, to: c.data()?.jid ?? `${chatId}@s.whatsapp.net`, text, link: from.link, slow, plan, pdf });
    return null;
  });
}

/** The program that sent a message says how it went. */
export async function sentResult(fs, shop, id, chat, state, error = '', plan = null) {
  const b = fs.batch(), how = state === 'sent' ? 'sent' : 'failed';
  if (plan) b.set(shopRef(fs, shop).collection('days').doc(plan.day), { day: plan.day, [how]: { [plan.key]: fs.add(1) } }, { merge: true });
  if (plan?.run) b.set(shopRef(fs, shop).collection('runs').doc(plan.run), { [how]: fs.add(1), ...(error && { problems: fs.union({ name: plan.name, why: error }) }) }, { merge: true });
  if (state === 'sent') b.delete(shopRef(fs, shop).collection('outbox').doc(id));
  else b.update(shopRef(fs, shop).collection('outbox').doc(id), { state, error });
  if (chat) b.set(chatRef(fs, shop, chat).collection('messages').doc(id), { state, ...(error && { error }) }, { merge: true });
  await b.commit();
}
/** WhatsApp took a message and refused it a moment later. It counts for the day's limit all the same. */
export async function refused(fs, shop, id, chat, plan, why) {
  const b = fs.batch(); b.set(chatRef(fs, shop, chat).collection('messages').doc(id), { state: 'failed', error: why }, { merge: true });
  if (plan?.run) b.set(shopRef(fs, shop).collection('runs').doc(plan.run), { sent: fs.add(-1), failed: fs.add(1), problems: fs.union({ name: plan.name, why }) }, { merge: true });
  await b.commit();
}
/** The number that tells somebody of the business: not their own, because WhatsApp does not ring for a message to yourself. */
export async function alertFrom(fs, shop, to, asked) {
  const on = (await numbers(fs, shop)).filter((l) => l.state === 'on'), others = on.filter((l) => l.phone !== to);
  return others.length ? { link: (others.find((l) => l.id === asked) ?? others[0]).id } : { why: on.length ? 'That is the WhatsApp number of the business itself. Use another phone.' : 'WhatsApp is not linked yet.' };
}
/** Tells the person who takes over that a customer needs them. */
export function alert(fs, t, shopId, shop, { id, chat, needs, link }) {
  const words = [`${chat.name || 'A customer'}${chat.phone ? ` (${chat.phone})` : ''} needs you: ${needs}`, chat.lastWho === 'customer' && chat.preview && `They wrote: "${chat.preview}"`, `Answer in Lydweb Agent or on the phone of the business.${chat.phone ? ` From your own phone: https://wa.me/${digits(chat.phone)}` : ''}`];
  out(fs, t, shopId, { id, chat: null, to: `${digits(shop.alert)}@s.whatsapp.net`, text: words.filter(Boolean).join('\n'), link });
}
/** Nothing more can go out from a number that was unlinked. */
export async function dropWaiting(fs, shop, link) {
  const all = await shopRef(fs, shop).collection('outbox').where('state', '==', 'waiting').where('link', '==', link).get();
  for (const d of all.docs) await sentResult(fs, shop, d.id, d.data().chat, 'failed', 'the WhatsApp number was unlinked', d.data().plan);
}
