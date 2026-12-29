// Signing in. One Firebase account per person, under a made-up address: the Firebase project is shared by every Lydweb
// product, so an account here must never be the same one as somewhere else.
import { sha, newId, phone, fail, text } from './util.js';
const HOURS = 12;
const loginOf = (v) => { const s = text(v, 200).toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return s; return /^[+\d][\d\s()-]{6,}$/.test(s) ? phone(s) : fail(400, 'Enter an email address or a phone number.'); };

/** space: 'test' for the test server in the cloud, so that its accounts are never the live ones. */
export function createAuth({ auth, fs, webKey, space = '' }) {
  const area = space ? `agent-${space}` : 'agent';
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const google = emulator ? `http://${emulator}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
  const users = fs.collection('agentUsers'), uid = (login) => `${area}-${sha(login).slice(0, 40)}`, email = (login) => `${sha(login).slice(0, 40)}@${area}.lydweb.invalid`;
  const strong = (p) => (String(p ?? '').length >= 8 && String(p).length <= 200 ? String(p) : fail(400, 'The password must be at least 8 characters.'));
  const known = new Map(); // people checked in the last 30 seconds

  async function add({ login, password, name, shop, role }) {
    const l = loginOf(login), id = uid(l), pw = strong(password), n = text(name, 80) || fail(400, 'Enter the name.');
    try { await auth.createUser({ uid: id, email: email(l), password: pw }); } catch (e) { if (/already-exists/.test(e.code)) fail(400, 'Somebody already signs in with that email or number.'); throw e; }
    try { await users.doc(id).create({ login: l, name: n, shop, role, active: true, version: newId(), created: Date.now() }); } catch (e) { await auth.deleteUser(id).catch(() => {}); throw e; }
    return id;
  }
  async function signIn(login, password) {
    const l = loginOf(login), r = await fetch(`${google}/v1/accounts:signInWithPassword?key=${webKey()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email(l), password: String(password ?? ''), returnSecureToken: true }) });
    const j = await r.json().catch(() => ({})), why = String(j.error?.message ?? '');
    if (!r.ok) { if (/^TOO_MANY/.test(why)) fail(429, 'Too many wrong tries. Wait a few minutes and try again.'); if (r.status === 400) fail(401, 'Wrong email, phone or password.'); throw new Error(`Firebase sign-in: ${r.status} ${why}`); }
    const u = (await users.doc(uid(l)).get()).data();
    if (!u?.active) fail(401, 'This account has been closed.');
    return `${u.version}.${await auth.createSessionCookie(j.idToken, { expiresIn: HOURS * 3600e3 })}`;
  }
  /** Whose request this is, or null. */
  async function who(header) {
    const [, version, cookie] = /^Session (\w+)\.([\w.-]+)$/.exec(header ?? '') ?? [];
    if (!cookie) return null;
    const key = sha(`${version}.${cookie}`), had = known.get(key);
    if (had && Date.now() < had.until) return had.user;
    let t; try { t = await auth.verifySessionCookie(cookie); } catch (e) { if (String(e.code).startsWith('auth/')) return null; throw e; }
    const u = (await users.doc(t.uid).get()).data();
    if (!u?.active || u.version !== version) return null; // closed, or the password was changed
    const user = { id: t.uid, name: u.name, role: u.role, shop: u.shop };
    if (known.size > 5000) known.clear();
    known.set(key, { user, until: Date.now() + 30000 });
    return user;
  }
  const mine = async (shop, id) => { const u = (await users.doc(id).get()).data(); return u?.shop === shop ? u : fail(404, 'Not found'); };
  /** Only for admin.js: the account of Lydweb itself. It belongs to no business. */
  async function admin({ login, password, name }) {
    const id = uid(loginOf(login)), had = (await users.doc(id).get()).data();
    if (!had) { await add({ login, password, name, shop: null, role: 'admin' }); return 'The admin account is made.'; }
    if (had.role !== 'admin') fail(400, 'Somebody of a business already signs in with that. Use another number or email.');
    await auth.updateUser(id, { password: strong(password) }); await users.doc(id).update({ version: newId() });
    return 'The admin account has the new password.';
  }
  /** Somebody changes their own password. Answers the new session; every other device is signed out. */
  async function changeMine(id, old, password) {
    const { login } = (await users.doc(id).get()).data(), next = strong(password); if (next.length < 12) fail(400, 'The new password must be at least 12 characters.');
    await signIn(login, String(old ?? '')).catch((e) => { throw e.status === 401 ? Object.assign(e, { status: 400, message: 'The password you use now is not right.' }) : e; });
    await auth.updateUser(id, { password: next }); await users.doc(id).update({ version: newId() });
    return signIn(login, next);
  }
  return {
    admin, changeMine, add, signIn, who, uid, remove: (id) => Promise.all([auth.deleteUser(id), users.doc(id).delete()]),
    team: async (shop) => (await users.where('shop', '==', shop).get()).docs.map((d) => ({ id: d.id, login: d.data().login, name: d.data().name, role: d.data().role, active: d.data().active })),
    async change(shop, id, b, me) {
      const u = await mine(shop, id), role = b.role ?? u.role, active = b.active ?? u.active;
      if (!['owner', 'staff'].includes(role)) fail(400, 'Choose what they may do.');
      if (id === me.id && (role !== 'owner' || !active)) fail(400, 'You cannot take away your own access.');
      if (b.password) await auth.updateUser(id, { password: strong(b.password) });
      await users.doc(id).update({ name: text(b.name ?? u.name, 80) || u.name, role, active: Boolean(active), ...((b.password || !active || role !== u.role) && { version: newId() }) });
    },
  };
}
