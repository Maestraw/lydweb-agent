import { createHash, randomBytes } from 'node:crypto';
export const problem = (status, message) => Object.assign(new Error(message), { status });
export const fail = (status, message) => { throw problem(status, message); };
export const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
export const newId = () => Date.now().toString(36).padStart(9, '0') + randomBytes(7).toString('hex');
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Harare' });
export const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
/** A phone number as +263771234567, or null when empty. */
export function phone(v) {
  const s = String(v ?? '').replace(/[\s()-]/g, '');
  if (!s) return null;
  const p = s.replace(/^00/, '+').replace(/^0/, '+263').replace(/^(?=[1-9]\d{9,})/, '+');
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : fail(400, 'That phone number does not look right.');
}
export const digits = (p) => String(p ?? '').replace(/\D/g, '');
/** What was typed as money, in cents. Empty gives null. */
export function cents(v, what = 'amount') {
  if (v === '' || v == null) return null;
  const s = String(v).trim().replace(/^(US)?\$/i, '');
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : fail(400, `The ${what} must be a number, like 12.50.`);
}
export const usd = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
export const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d ?? '') && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
export const niceDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** The day a plan runs to. 31 January and a month is 28 February, never 3 March. */
export function addTime(day, { months = 0, days = 0 }) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last) + days)).toISOString().slice(0, 10);
}
/** Puts values in a message: {name} becomes the name. */
export const fill = (t, values) => t.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '').replace(/ +([,.!])/g, '$1').replace(/ {2,}/g, ' ').trim();

// ---------- money that comes in ----------
export const METHODS = { cash: 'Cash', ecocash: 'EcoCash', innbucks: 'InnBucks', bank: 'Bank transfer', card: 'Card' };
/** What people pay with. Prices, debts and every sum are in US dollars; another currency is changed at the rate of that day. */
export const CURRENCIES = { USD: { name: 'US dollar', sign: '$' }, ZWG: { name: 'ZiG', sign: 'ZiG ' }, ZAR: { name: 'Rand', sign: 'R' } };
/** Reads a payment: { amount: cents in dollars, currency, given: cents as handed over, rate, method, ref }. */
export function took(b) {
  const method = Object.hasOwn(METHODS, b.method ?? '') ? b.method : fail(400, 'Choose the payment method.'), currency = Object.hasOwn(CURRENCIES, b.currency ?? '') ? b.currency : fail(400, 'Choose the currency.');
  const given = cents(b.amount) || fail(400, 'Enter the amount.'), rate = currency === 'USD' ? 1 : Number(String(b.rate ?? '').trim());
  if (!(rate > 0 && rate < 1e6)) fail(400, `Enter how much ${CURRENCIES[currency].name} makes $1.`);
  return { amount: Math.round(given / rate) || fail(400, 'That is less than one cent.'), currency, given, rate, method, ref: text(b.ref, 60) };
}
/** Changing money never comes out to the cent: a little too much in another currency pays exactly what is owed. */
export const upTo = (p, owed) => (p.currency !== 'USD' && p.amount > owed && p.amount <= owed * 1.01 + 1 ? owed : p.amount);
/** "$40", or "ZiG 1,060 ($40)". */
export const paidWords = (p) => (!p.currency || p.currency === 'USD' ? usd(p.amount) : `${CURRENCIES[p.currency].sign}${(p.given / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }).replace(/\.00$/, '')} (${usd(p.amount)})`);
