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
/** Messages with one number share it with what the agent did because of them; the order in a chat is by `at`. */
const clip = (s) => String(s ?? '').slice(0, CONFIG.MAX_TEXT);
const waId = (s) => `3EB0${createHash('sha256').update(s).digest('hex').slice(0, 18).toUpperCase()}`;

/**
 * Saves a message a customer sent. Answers false when it was here already.
 * m: { chat, id, text, kind, name, phone, jid, at, test }
 */
export async function receive(fs, shop, m) {
  const chat = chatRef(fs, shop, m.chat), msg = chat.collection('messages').doc(m.id), now = Date.now(), at = m.at ?? now;
  const stale = now - at > CONFIG.STALE_HOURS * 3600e3;
  return fs.runTransaction(async (t) => {
    const [c, had] = await t.getAll(chat, msg);
    if (had.exists || c.data()?.personal) return false; // a private chat is not kept here at all
    const seq = (c.data()?.seq ?? 0) + 1;
    t.create(msg, { who: 'customer', text: clip(m.text), kind: m.kind ?? 'text', at, seq });
    t.set(chat, {
      seq, last: at, preview: clip(m.text).slice(0, 140), lastWho: 'customer', lastIn: now, unread: (c.data()?.unread ?? 0) + 1,
      ...(m.name && !c.data()?.name && { name: String(m.name).slice(0, 80) }), ...(m.phone && { phone: m.phone }), ...(m.jid && { jid: m.jid }), ...(m.test && { test: true }),
      ...(!c.exists && { handled: 0, created: now }),
    }, { merge: true });
    // `at` is when the trigger and the sweep look again; writing it wakes the function that answers.
    if (!stale) t.set(waitingRef(fs, shop, m.chat), { shop, chat: m.chat, seq, at: now, tries: 0 });
    return true;
  }, { maxAttempts: 10 });
}

/** Saves a message a person wrote, in the portal or on the phone itself, and keeps the agent quiet for a while. */
export async function personWrote(fs, shop, chatId, { id = newId(), text, by = '', sent = false, jid, phone, known = false, hours = CONFIG.PAUSE_HOURS }) {
  const chat = chatRef(fs, shop, chatId), msg = chat.collection('messages').doc(id), now = Date.now();
  return fs.runTransaction(async (t) => {
    const [c, had] = await t.getAll(chat, msg);
    // What the owner writes on the phone to somebody who never wrote to the business stays out of the records.
    if (had.exists || (known && (!c.exists || c.data().personal))) return false;
    t.create(msg, { who: 'person', text: clip(text), kind: 'text', at: now, by, state: sent ? 'sent' : 'waiting' });
    const pausedUntil = Math.max(c.data()?.pausedUntil ?? 0, now + hours * 3600e3);
    t.set(chat, { last: now, preview: clip(text).slice(0, 140), lastWho: 'person', handled: c.data()?.seq ?? 0, seq: c.data()?.seq ?? 0, unread: 0, needs: null, pausedUntil, ...(jid && { jid }), ...(phone && { phone }) }, { merge: true });
    t.delete(waitingRef(fs, shop, chatId));
    if (!sent && !c.data()?.test) out(fs, t, shop, { id, chat: chatId, to: c.data()?.jid ?? jid, text });
    return true;
  });
}

/** Puts a message in the queue of the program that holds the WhatsApp link. */
export function out(fs, t, shop, { id, chat, to, text }) {
  t.set(shopRef(fs, shop).collection('outbox').doc(id), { chat, to, text: clip(text), at: Date.now(), state: 'waiting', tries: 0, waId: waId(`${shop}~${id}`) });
}

/** A message from the business itself, such as "your clothes are ready". Answers why it was not sent, or null. */
export async function notify(fs, shop, { phone, text, id = newId(), name }) {
  if (!phone) return 'there is no phone number';
  const chatId = digits(phone), chat = chatRef(fs, shop, chatId), msg = chat.collection('messages').doc(id), now = Date.now();
  return fs.runTransaction(async (t) => {
    const [c, had, link] = await t.getAll(chat, msg, fs.collection('agentLinks').doc(shop));
    if (had.exists) return null;
    if (c.data()?.stopped) return 'they asked not to get messages';
    if (link.data()?.state !== 'on') return 'WhatsApp is not linked';
    t.create(msg, { who: 'shop', text: clip(text), kind: 'text', at: now, state: 'waiting' });
    t.set(chat, { last: now, preview: clip(text).slice(0, 140), lastWho: 'shop', phone, jid: c.data()?.jid ?? `${chatId}@s.whatsapp.net`, ...(name && !c.data()?.name && { name }), ...(!c.exists && { seq: 0, handled: 0, unread: 0, created: now }) }, { merge: true });
    out(fs, t, shop, { id, chat: chatId, to: c.data()?.jid ?? `${chatId}@s.whatsapp.net`, text });
    return null;
  });
}

/** The program that sent a message says how it went. */
export async function sentResult(fs, shop, id, chat, state, error = '') {
  const b = fs.batch();
  if (state === 'sent') b.delete(shopRef(fs, shop).collection('outbox').doc(id));
  else b.update(shopRef(fs, shop).collection('outbox').doc(id), { state, error });
  if (chat) b.set(chatRef(fs, shop, chat).collection('messages').doc(id), { state, ...(error && { error }) }, { merge: true });
  await b.commit();
}
