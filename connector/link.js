// One business's WhatsApp: passes on what comes in, sends what is waiting to go out.
import makeWASocket, { Browsers, jidNormalizedUser, normalizeMessageContent, getContentType } from 'baileys';
import { receive, personWrote, sentResult, shopRef, refused } from '../server/queue.js';
import { session } from './sessions.js';
import { drawPdf } from './pdf.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KIND = { audioMessage: 'voice note', imageMessage: 'picture', videoMessage: 'video', documentMessage: 'file', documentWithCaptionMessage: 'file', stickerMessage: 'sticker', locationMessage: 'location', liveLocationMessage: 'location', contactMessage: 'contact', contactsArrayMessage: 'contact' };

/** What a message says: { kind, text }, or null for things that are not messages, like reactions and receipts. */
export function readMessage(message) {
  const c = normalizeMessageContent(message), type = getContentType(c);
  if (!type) return null;
  const v = c[type], words = typeof v === 'string' ? v : v?.text ?? v?.caption ?? v?.selectedDisplayText ?? v?.title ?? '';
  if (['conversation', 'extendedTextMessage', 'buttonsResponseMessage', 'templateButtonReplyMessage', 'listResponseMessage'].includes(type)) return words.trim() ? { kind: 'text', text: words } : null;
  if (KIND[type]) return { kind: KIND[type], text: `[${KIND[type]}]${words && type !== 'contactMessage' ? ` ${words}` : ''}` };
  return null;
}
/** Only chats with one person: never groups, statuses, channels or broadcasts. */
export const onePerson = (jid) => /^\d+(:\d+)?@(s\.whatsapp\.net|lid|hosted|hosted\.lid)$/.test(jid ?? '');
const isPhone = (jid) => /@(s\.whatsapp\.net|hosted)$/.test(jid ?? '');
const number = (jid) => jid.replace(/[:@].*$/, '');

/**
 * status(fields): saves how the link is. ended(why): the link is over and needs a new scan. codeFor: a phone number, when
 * the owner types a code instead of scanning. connect: makes the socket; the tests give a pretend one.
 */
export function openLink({ fs, shop, id: linkId = shop, locks, logger, status, ended, codeFor, linkedSince = 0, taken = async () => false, ours = () => false, connect = makeWASocket, pace = [900, 1600], slowPace = [9000, 20000] }) {
  let sock, stopped = false, tries = 0, watching = null, timer = null, open = false;
  const queue = new Map(), mine = new Set(), ready = session(fs, linkId, locks, logger), since = Date.now();
  const say = (f) => status(f).catch((e) => console.error(linkId, 'status', e.message));

  async function whoIs(key) {
    const jid = jidNormalizedUser(key.remoteJid);
    const pn = isPhone(jid) ? jid : isPhone(key.remoteJidAlt) ? jidNormalizedUser(key.remoteJidAlt) : await sock.signalRepository?.lidMapping?.getPNForLID(jid).catch(() => null);
    return { jid, phone: pn ? `+${number(pn)}` : null, chat: pn ? number(pn) : `lid-${number(jid)}` };
  }
  async function came(m) {
    const { key } = m;
    if (!onePerson(key.remoteJid) || !key.id) return;
    const what = readMessage(m.message), at = Number(m.messageTimestamp) * 1000 || Date.now();
    if (!what || at < linkedAt - 60000) return; // from before the agent was linked: not its business
    const { jid, phone, chat } = await whoIs(key);
    if (phone && ours(phone)) return; // two numbers of one business writing to each other: the agent must not answer itself
    if (key.fromMe) { if (!mine.has(key.id)) await personWrote(fs, shop, chat, { id: key.id, text: what.text, by: 'on the phone', sent: true, jid, phone, link: linkId, known: true }); return; }
    await receive(fs, shop, { chat, id: key.id, text: what.text, kind: what.kind, name: m.pushName, phone, jid, at, link: linkId });
  }
  /** WhatsApp gives a message once, so it is tried until the records take it. */
  async function save(m) { for (let i = 0; i < 8; i++) { try { await came(m); return; } catch (e) { console.error(linkId, 'incoming', e.message); await sleep(500 * 2 ** i); } } console.error(linkId, 'LOST a message'); }
  let linkedAt = since, fresh = false;

  // ---------- sending ----------
  const given = new Map(); // handed to WhatsApp, by its own id
  let working = false, slowAt = 0;
  /** Answers go first. One of many (a notice, reminders) waits its turn, or WhatsApp takes the number for a spammer. */
  const next = () => { const all = [...queue]; return all.find(([, m]) => !m.slow) ?? (Date.now() >= slowAt ? all[0] : null); };
  async function send() {
    if (working) return;
    working = true;
    try {
      while (open && !stopped && queue.size) {
        const one = next(); if (!one) { await sleep(Math.min(400, Math.max(10, slowAt - Date.now()))); continue; }
        const [id, m] = one; queue.delete(id); if (m.slow) slowAt = Date.now() + slowPace[0] + Math.random() * (slowPace[1] - slowPace[0]);
        try {
          if (Date.now() - m.at > 12 * 3600e3) { await sentResult(fs, shop, id, m.chat, 'failed', 'WhatsApp was away too long', m.plan); continue; }
          // Looks like a person typing, and never a burst: WhatsApp blocks numbers that send too fast.
          await sock.sendPresenceUpdate('composing', m.to).catch(() => {});
          await sleep(queue.size > 10 ? pace[0] / 2 : pace[0] + Math.random() * (pace[1] - pace[0]));
          mine.add(m.waId); if (mine.size > 3000) mine.delete(mine.values().next().value);
          // Without its file the words still say everything, so they go out alone when it cannot be drawn.
          const file = m.pdf && await drawPdf(m.pdf).catch((e) => console.error(linkId, 'drawing', e.message));
          let done; if (m.chat) { const on = new Promise((r) => { done = r; }); given.set(m.waId, { id, chat: m.chat, plan: m.plan, on }); if (given.size > 500) given.delete(given.keys().next().value); }
          await sock.sendMessage(m.to, file ? { document: file, mimetype: 'application/pdf', fileName: m.pdf.file, caption: m.text } : { text: m.text }, { messageId: m.waId });
          for (let i = 0; ; i++) { try { await sentResult(fs, shop, id, m.chat, 'sent', '', m.plan); break; } catch (e) { if (i > 3) throw e; await sleep(500 * (i + 1)); } }
          done?.();
        } catch (e) {
          console.error(linkId, 'sending', e.message);
          m.tries += 1;
          if (m.tries >= 4) await sentResult(fs, shop, id, m.chat, 'failed', 'WhatsApp did not take it', m.plan).catch(() => {});
          else { queue.set(id, m); await sleep(1500 * m.tries); }
        }
      }
    } finally { working = false; }
  }
  /** What WhatsApp says about a message after taking it: refused (0), on the server (2), on their phone (3), read (4). */
  async function heard({ key, update }) {
    const one = given.get(key?.id), n = update?.status; if (!one || n === undefined || n === null) return;
    const code = String(update.messageStubParameters?.[0] ?? ''); console.log(linkId, 'message', one.id.slice(-6), n === 0 ? `REFUSED ${code}` : `status ${n}`);
    if (n !== 0) return;
    given.delete(key.id); await one.on; // so that "sent" is not written over it
    await refused(fs, shop, one.id, one.chat, one.plan, code === '463' || update.messageStubParameters?.[1] ? 'WhatsApp does not let this number write to this person now. Write to them from the phone.' : `WhatsApp refused it${code && ` (${code})`}`);
  }
  const watch = () => { watching ??= shopRef(fs, shop).collection('outbox').where('state', '==', 'waiting').where('link', '==', linkId).onSnapshot((s) => {
    for (const c of s.docChanges()) if (c.type === 'added') queue.set(c.doc.id, { ...c.doc.data() });
    send();
  }, (e) => { console.error(linkId, 'outbox', e.message); watching = null; if (!stopped) setTimeout(watch, 5000); }); };

  // ---------- the link ----------
  async function start() {
    const s = await ready;
    if (stopped) return;
    const asked = { code: false };
    const now = sock = connect({ auth: s.auth, logger, browser: Browsers.ubuntu('Chrome'), markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false, emitOwnEvents: false, getMessage: async () => undefined });
    now.ev.on('creds.update', () => s.save().catch((e) => console.error(linkId, 'saving the link', e.message)));
    now.ev.on('messages.update', (all) => { for (const u of all) heard(u).catch((e) => console.error(linkId, 'refused', e.message)); });
    now.ev.on('messages.upsert', ({ messages }) => { for (const m of messages) save(m); });
    now.ev.on('connection.update', (u) => changed(u).catch((e) => console.error(linkId, 'link', e.message)));
    async function changed(u) {
      if (u.reachoutTimeLock) console.log(linkId, 'WhatsApp limits this number', JSON.stringify(u.reachoutTimeLock));
      if (stopped || now !== sock) return;
      if (u.qr) {
        fresh = true;
        if (codeFor) {
          if (!asked.code) { asked.code = true; try { say({ state: 'scan', code: await now.requestPairingCode(codeFor), qr: null }); } catch (e) { console.error(linkId, 'code', e.message); finish('WhatsApp gave no code for that number. Check it, or scan the QR code.'); } }
        } else say({ state: 'scan', qr: u.qr, code: null });
      }
      if (u.connection === 'open') {
        const phone = `+${number(now.user.id)}`;
        if (await taken(phone)) { await now.logout().catch(() => {}); return finish('That WhatsApp number is already linked here.'); }
        tries = 0; open = true;
        // A link that was only away catches up on what came in meanwhile; a new one starts from now.
        if (!fresh) linkedAt = Math.max(linkedSince, Date.now() - 12 * 3600e3);
        await say({ state: 'on', phone, qr: null, code: null, error: null, ...(fresh && { since }) });
        watch(); send();
      }
      if (u.connection === 'close') {
        open = false;
        const why = u.lastDisconnect?.error?.output?.statusCode;
        if (why === 401) return finish('WhatsApp was unlinked on the phone. Link it again to go on.');
        if (why === 403) return finish('WhatsApp has blocked this number.');
        if (why !== 515 && !s.linked()) return finish('The code ran out. Try again when you have the phone in your hand.');
        if (why !== 515) say({ state: 'away' });
        const wait = why === 515 ? 0 : why === 440 ? 60000 : Math.min(60000, 1000 * 2 ** tries++) * (0.7 + Math.random() * 0.6);
        timer = setTimeout(() => start().catch((e) => console.error(linkId, 'starting', e.message)), wait);
      }
      return undefined;
    }
  }
  function halt() { stopped = true; open = false; clearTimeout(timer); watching?.(); watching = null; }
  async function finish(error) {
    if (stopped) return;
    halt();
    for (let i = 0; i < 6; i++) { try { await (await ready).forget(); await ended(error); return; } catch (e) { console.error(linkId, 'ending', e.message); await sleep(500 * 2 ** i); } }
  }
  start().catch((e) => { console.error(linkId, 'starting', e.message); halt(); ended('The link could not be started. Try again.', { keep: true }).catch(() => {}); });
  return {
    waiting: () => queue.size,
    /** Lets go, so another program can take over. */
    close: async () => { halt(); try { await sock?.end(undefined); } catch { /* it was closed already */ } },
    /** Unlinks: WhatsApp takes this device off the owner's list. */
    async unlink() { const was = open; halt(); if (was) await sock.logout().catch(() => {}); else try { sock?.end(undefined); } catch { /* closed */ } await (await ready).forget(); },
  };
}
