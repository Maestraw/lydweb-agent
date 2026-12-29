import { useCallback, useEffect, useRef, useState } from 'react';

import { inApp } from './phone.js';

// The live server, and two for trying things: the one of `npm start` on the computer this device is plugged into, and one in the
// cloud for when no computer is near. The app uses the live one until the admin switches that device. In a browser the address decides.
const CLOUD = 'https://africa-south1-project-14189b3c-4261-408c-b93.cloudfunctions.net/agent', COMPUTER = 'http://localhost:5031/demo-lydweb-agent/africa-south1/agent';
const onThis = !inApp && location.hostname === 'localhost';
export const server = inApp ? (localStorage.getItem('server') === 'test' ? 'test' : 'live') : onThis ? 'test' : 'live';
/** Where the test server is: computer or cloud. */
export let place = 'computer';
const near = () => fetch(`${COMPUTER}/api/me`, { signal: AbortSignal.timeout(2500) }).then(() => true, () => false);
/** Before anything is drawn, and again when the app comes back to the screen: the computer when it answers, otherwise the cloud. */
export async function choose() {
  if (server === 'live' || onThis) return;
  place = await near() ? 'computer' : 'cloud';
  const back = async () => { if (document.visibilityState === 'visible' && !document.querySelector('.MuiModal-root') && (await near() ? 'computer' : 'cloud') !== place) again(); };
  for (const e of ['resume', 'visibilitychange']) document.addEventListener(e, back); // Android itself says resume
}
const again = () => { visit.set(null); location.hash = ''; location.reload(); };
const address = () => (server === 'live' ? CLOUD : place === 'cloud' ? `${CLOUD}Test` : COMPUTER);
/** For this device only. Each server has its own sign-in, so going back needs no new one. */
export const useServer = (v) => { localStorage.setItem('server', v); again(); };
/** The signed-in session, kept on this device until they sign out or it runs out after 12 hours. */
const KEY = () => `session-${server}${server === 'test' && place === 'cloud' ? '-cloud' : ''}`;
export const session = { get: () => localStorage.getItem(KEY()), set: (v) => (v ? localStorage.setItem(KEY(), v) : localStorage.removeItem(KEY())) };
/** The business the admin has opened, until they go back or close the page. */
export const visit = { get: () => sessionStorage.getItem('visit'), set: (v) => (v ? sessionStorage.setItem('visit', v) : sessionStorage.removeItem('visit')) };
export async function api(path, body, method) {
  const mine = session.get(), headers = { 'Content-Type': 'application/json', 'X-App': 'lydweb', ...(mine && { Authorization: `Session ${mine}` }), ...(mine && visit.get() && !path.startsWith('/admin') && { 'X-Shop': visit.get() }) };
  const res = await fetch(`${address()}/api${path}`, { method: method || (body === undefined ? 'GET' : 'POST'), headers, body: body === undefined ? undefined : JSON.stringify(body) })
    .catch(async () => {
      if (inApp && server === 'test' && place === 'computer' && !(await near())) again(); // the cable was pulled out: go on in the cloud
      throw new Error(onThis ? 'The test server does not answer. Start it on this computer.' : 'No connection. Check the internet and try again.');
    });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { if (res.status === 401 && mine && path !== '/login') { session.set(null); visit.set(null); dispatchEvent(new Event('signed-out')); } throw Object.assign(new Error(json.error || 'Something went wrong.'), { status: res.status }); }
  if (json.session) session.set(json.session);
  return json;
}
/**
 * Loads an address, and again every `every` ms while the page is on the screen. sign: the address can say that nothing changed
 * (`same`), which costs almost nothing; still, everything is read again every 5 minutes. sign(data) is false when it must be read whole.
 */
export function useLoad(path, every = 0, sign = null) {
  const [state, set] = useState({ data: null, error: null, loading: true }), [n, bump] = useState(0), was = useRef(path);
  useEffect(() => {
    if (!path) { set({ data: null, error: null, loading: false }); return undefined; }
    let live = true, timer, sig = '', whole = 0;
    const fresh = was.current !== path; was.current = path;
    set((s) => ({ ...s, loading: true, ...(fresh && { data: null }) }));
    const ask = async () => {
      if (!sign) return api(path);
      const r = await api(`${path}?sig=${Date.now() - whole > 300000 ? '' : encodeURIComponent(sig)}`);
      if (!r.same) { whole = Date.now(); sig = sign(r) ? r.sig : ''; }
      return r;
    };
    const go = async () => {
      if (document.visibilityState === 'visible') await ask().then((data) => live && !data.same && set({ data: sign ? data.list ?? data : data, error: null, loading: false })).catch((error) => live && set((s) => (s.data && every ? s : { data: null, error, loading: false })));
      if (live && every) timer = setTimeout(go, every);
    };
    go();
    return () => { live = false; clearTimeout(timer); };
  }, [path, n, every]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: useCallback(() => bump((x) => x + 1), []) };
}
/** Money as it was handed over: $40, or ZiG 1,060 ($40). Also for a payment that was cancelled. */
const SIGN = { ZWG: 'ZiG ', ZAR: 'R' };
export const inCash = (p) => { const d = usd(p.cancelled ? p.was : p.amount); return SIGN[p.currency] ? `${SIGN[p.currency]}${usd(p.given).slice(1)} (${d})` : d; };
export const newKey = () => crypto.randomUUID();
export const usd = (c) => `$${((c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\.00$/, '')}`;
export const day = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== String(new Date().getFullYear()) && { year: 'numeric' }) }) : '');
export const ago = (t) => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
export const qty = (q) => String(q);
export const METHODS = [['cash', 'Cash'], ['ecocash', 'EcoCash'], ['innbucks', 'InnBucks'], ['bank', 'Bank transfer'], ['card', 'Card']];
/** A moment in words: today 14:20, tomorrow 09:12, Fri 1 Jan 10:05. */
export const when = (t) => { const d = new Date(t), days = Math.round((new Date(d).setHours(12, 0, 0, 0) - new Date().setHours(12, 0, 0, 0)) / 864e5), h = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${h}`; };
