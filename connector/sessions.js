// Keeps the WhatsApp links in Firestore, locked with a key that is not in Firestore. Whoever has a link can read and
// write that WhatsApp, so without the key (SESSION_KEY) what is stored is useless.
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { initAuthCreds, BufferJSON, makeCacheableSignalKeyStore, proto } from 'baileys';

export function locker(hexKey) {
  if (!/^[a-f0-9]{64}$/i.test(hexKey ?? '')) throw new Error('SESSION_KEY must be 64 letters and digits (32 bytes in hex).');
  const key = Buffer.from(hexKey, 'hex');
  return {
    // The place it is kept is part of the lock, so one business's link cannot be put in the place of another's.
    lock(value, place) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(place)); const d = Buffer.concat([c.update(JSON.stringify(value, BufferJSON.replacer), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), d]); },
    open(b, place) { const x = Buffer.from(b), d = createDecipheriv('aes-256-gcm', key, x.subarray(0, 12)).setAAD(Buffer.from(place)).setAuthTag(x.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'), BufferJSON.reviver); },
  };
}
// Secrets for reading poll votes and edits, one for every message for ever. The agent uses neither.
const SKIP = new Set(['message-secret']);

export async function session(fs, shop, { lock, open }, logger) {
  const home = fs.collection('agentSessions').doc(shop), keys = home.collection('keys'), name = (type, id) => `${type}~${createHash('sha256').update(id).digest('hex').slice(0, 40)}`;
  const had = await home.get(), creds = had.exists ? open(had.data().v, shop) : initAuthCreds();
  let gone = false, saving = Promise.resolve();
  const store = {
    async get(type, ids) {
      if (SKIP.has(type) || !ids.length) return {};
      const docs = await fs.getAll(...ids.map((i) => keys.doc(name(type, i)))), out = {};
      docs.forEach((d, n) => { if (!d.exists) return; const v = open(d.data().v, `${shop}/${d.id}`); out[ids[n]] = type === 'app-state-sync-key' ? proto.Message.AppStateSyncKeyData.fromObject(v) : v; });
      return out;
    },
    async set(data) {
      if (gone) return;
      const all = Object.entries(data).filter(([t]) => !SKIP.has(t)).flatMap(([t, rows]) => Object.entries(rows).map(([id, v]) => [name(t, id), v]));
      for (let i = 0; i < all.length; i += 400) {
        const b = fs.batch();
        for (const [id, v] of all.slice(i, i + 400)) if (v) b.set(keys.doc(id), { v: lock(v, `${shop}/${id}`) }); else b.delete(keys.doc(id));
        await b.commit();
      }
    },
  };
  return {
    auth: { creds, keys: makeCacheableSignalKeyStore(store, logger) }, linked: () => Boolean(creds.me?.id && creds.account),
    save: () => (saving = saving.catch(() => {}).then(() => (gone ? undefined : home.set({ v: lock(creds, shop) })))),
    async forget() { gone = true; await saving.catch(() => {}); await fs.recursiveDelete(home); },
  };
}
