// Finds a business's Facebook page by name in our own list (places.json.gz, made by tools/places.py), or by its link.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fail, text } from './util.js';

const words = (s) => s.normalize('NFD').replace(/[\u0300-\u036f'’`]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
let list, byId;
const places = () => {
  if (!list) { list = JSON.parse(gunzipSync(readFileSync(new URL('./places.json.gz', import.meta.url)))).map(([id, name, where, kind]) => { const w = words(name); return { id, name, where, kind, w, all: w.join(''), more: words(where) }; }); byId = new Map(list.map((p) => [p.id, p])); }
  return list;
};
export const known = (id) => { places(); const p = byId.get(id); return p && { name: p.name, address: p.where }; };

/** One letter wrong, missing or too many. */
function near(a, b) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
/** The best few for what was typed. The kind of business only decides between equals. */
export function find(q, kind, most = 6) {
  const asked = words(text(q, 100)).slice(0, 8), joined = asked.join('');
  if (joined.length < 3) return [];
  const found = [];
  for (const p of places()) {
    let score = p.all === joined ? 100 : p.all.startsWith(joined) ? 60 : 0, hits = 0, own = 0;
    for (const a of asked) {
      if (p.w.includes(a)) { score += 10; hits++; own++; } else if (p.w.some((w) => w.startsWith(a))) { score += 7; hits++; own++; } else if (p.more.includes(a)) { score += 3; hits++; } else if (p.w.some((w) => near(a, w))) { score += 5; hits++; own++; }
    }
    if (score < 60 && (!own || hits < Math.max(1, Math.ceil(asked.length * 0.6)))) continue;
    if (p.kind && p.kind === kind) score += 4;
    found.push([score - Math.abs(p.w.length - asked.length) * 0.5, p]);
  }
  return found.sort((a, b) => b[0] - a[0]).slice(0, most).map(([, { id, name, where }]) => ({ id, name, where }));
}

/** The page in a Facebook link, as a number or a name. Anything else gives null, so only Facebook itself is ever opened. */
export function linked(v) {
  const s = text(v, 500); if (!/^(https?:\/\/)?([\w-]+\.)?(facebook|fb)\.com\//i.test(s)) return null;
  let u; try { u = new URL(/^https?:/i.test(s) ? s : `https://${s}`); } catch { return null; }
  const id = u.searchParams.get('id'), p = u.pathname.split('/').filter(Boolean);
  if (/^profile\.php$/i.test(p[0] ?? '')) return /^\d{5,20}$/.test(id ?? '') ? id : null;
  if (/^share$/i.test(p[0] ?? '')) return /^[\w-]{5,40}$/.test(p.at(-1)) && p.length > 1 ? p.join('/') : null; // the link behind the Share button
  const name = /^(pages|people|p)$/i.test(p[0] ?? '') ? /(\d{5,20})$/.exec(p.at(-1))?.[1] : p[0];
  return /^[\w.-]{3,80}$/.test(name ?? '') && !/^(login|watch|groups|events|marketplace|photo|photo\.php|story\.php|permalink\.php|reel|hashtag|search|help)$/i.test(name) ? name : null;
}
const clean = (s) => s.replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => { try { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); } catch { return ''; } }).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const about = (html, k) => clean(new RegExp(`<meta property="og:${k}" content="([^"]*)"`).exec(html)?.[1] ?? '');
/** What anybody sees on the page without signing in, or null when Facebook shows a sign-in page instead. */
export function said(html) {
  const name = about(html, 'title').replace(/ \| [^|]*$/, '').trim();
  if (!name || /^(facebook|log ?in|log into facebook)/i.test(name)) return null;
  const lines = new Set([about(html, 'description')]);
  for (const [, t] of html.matchAll(/"text":"((?:[^"\\]|\\.)*)"/g)) { try { const s = JSON.parse(`"${t}"`).trim(); if (s.length > 3) lines.add(s.slice(0, 1200)); } catch { /* cut off */ } }
  const id = /"(?:associated_page_id|delegate_page_id|userID|pageID)":"(\d{5,20})"/.exec(html)?.[1];
  return { name, id, photo: about(html, 'image'), words: [`Name: ${name}`, ...lines].join('\n').slice(0, 20000) };
}
const openPage = (read, page) => read(`https://www.facebook.com/${page}`, { most: 2.5e6 }).then(said, () => null);

/** What to show while somebody types: pages by name, or the one page behind a link. */
export async function suggest(q, kind, read) {
  if (!/facebook\.com|fb\.com/i.test(String(q))) return find(q, kind).map((p) => ({ ...p, photo: `https://graph.facebook.com/${p.id}/picture?width=96&height=96` }));
  const page = linked(q) ?? fail(400, 'Paste the link of the page itself, like facebook.com/yourshop.');
  const s = await openPage(read, page); if (!s) return [];
  return [{ id: page, name: s.name, where: `facebook.com/${page}`, photo: /^https:\/\/[\w.-]+\.fbcdn\.net\//.test(s.photo) ? s.photo : '' }];
}
/** The words on the page picked, or what our list knows when Facebook does not show it. */
export async function readPage(id, read) {
  const page = /^\d{5,20}$/.test(id) ? id : linked(`facebook.com/${id}`) ?? fail(400, 'Choose your page from the list.');
  const s = await openPage(read, page); if (s) return { words: s.words };
  return { only: known(page) ?? fail(400, 'Facebook does not show that page to us. Fill it in yourself, or use a flyer.') };
}
