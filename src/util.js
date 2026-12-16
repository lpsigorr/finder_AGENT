// Small shared helpers: names, phones, domains, text.
import { createHash } from 'node:crypto';

/** Next working day, same time. */
export function nextWorkday(from = new Date(), days = 1) { const d = new Date(from); d.setDate(d.getDate() + days); while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1); d.setSeconds(0, 0); return d; }
/** "demain" on a Tuesday, "lundi" on a Friday. */
export function dayWord(when, from = new Date()) {
  const a = new Date(from); a.setHours(0, 0, 0, 0); const b = new Date(when); b.setHours(0, 0, 0, 0); const n = Math.round((b - a) / 864e5);
  if (n === 1) return { fr: 'demain', nl: 'morgen', en: 'tomorrow' }; if (n === 0) return { fr: "aujourd'hui", nl: 'vandaag', en: 'today' };
  const f = (l) => new Intl.DateTimeFormat(l, { weekday: 'long' }).format(b); const far = n > 6 || n < 0; const dm = (l) => new Intl.DateTimeFormat(l, { weekday: 'long', day: 'numeric', month: 'long' }).format(b);
  return far ? { fr: dm('fr-BE'), nl: dm('nl-BE'), en: `on ${dm('en-GB')}` } : { fr: f('fr-BE'), nl: f('nl-BE'), en: `on ${f('en-GB')}` };
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const hash = (s) => createHash('sha1').update(String(s)).digest('hex').slice(0, 14);
export const ascii = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').replace(/ß/g, 'ss');
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

const LEGAL = /\b(srl|sprl|s\.?p\.?r\.?l\.?|s\.?r\.?l\.?|sa|nv|bv|bvba|b\.?v\.?b\.?a\.?|scs|snc|comm\.?v|commv|vof|cvba|scrl|asbl|vzw|ltd|llc|gmbh)\b/gi;
const PLACES = /\b(bruxelles|brussels|brussel|bxl|belgium|belgique|belgie)\b/gi;

/** Name without legal form, brackets and city words, as plain lowercase words. */
export function nameWords(name) {
  const base = ascii(name).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/&/g, ' ').replace(/['’`]/g, ' ').replace(/\b(?:[a-z]\.){2,}/g, (m) => m.replace(/\./g, '') + ' ');
  const strip = (s) => s.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const full = strip(base.replace(LEGAL, ' ').replace(PLACES, ' '));
  return full.length ? full : strip(base);
}
const STOP = new Set('le la les de du des d l the a au aux et en and van de het een of chez by'.split(' '));
/** Words that identify the business (no articles). */
export const keyWords = (name) => { const w = nameWords(name); const k = w.filter((x) => !STOP.has(x)); return k.length ? k : w; };
/** Comparable key for duplicates. */
export const normName = (name) => keyWords(name).join('');

/** Belgian-first phone parsing. Returns {e164, kind, display} or null. */
export function parsePhone(raw) {
  if (!raw) return null;
  let s = String(raw).split(/[;,]|\s\/\s| ou | of /i)[0].replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^0\d/.test(s)) s = '+32' + s.slice(1);
  else if (/^32\d{8,9}$/.test(s)) s = '+' + s;
  if (!s.startsWith('+')) return null;
  if (s.startsWith('+320')) s = '+32' + s.slice(4);
  if (s.startsWith('+32')) {
    const n = s.slice(3);
    if (/^4[5-9]\d{7}$/.test(n)) return { e164: s, kind: 'mobile', display: `0${n.slice(0, 3)} ${n.slice(3, 5)} ${n.slice(5, 7)} ${n.slice(7)}` };
    if (/^800\d{5}$/.test(n)) return { e164: s, kind: 'freephone', display: `0800 ${n.slice(3, 5)} ${n.slice(5)}` };
    if (/^(70|78|90)\d+$/.test(n)) return null; // shared-cost and premium lines are call centres
    if (/^[2349]\d{7}$/.test(n)) return { e164: s, kind: 'landline', display: `0${n[0]} ${n.slice(1, 4)} ${n.slice(4, 6)} ${n.slice(6)}` };
    if (/^[15678]\d{7}$/.test(n)) return { e164: s, kind: 'landline', display: `0${n.slice(0, 2)} ${n.slice(2, 4)} ${n.slice(4, 6)} ${n.slice(6)}` };
    return null;
  }
  return /^\+\d{8,15}$/.test(s) ? { e164: s, kind: 'foreign', display: s } : null;
}

const TWO_LEVEL = new Set(['co.uk', 'com.br', 'com.au', 'co.jp', 'com.tr', 'org.uk']);
export function hostOf(url) {
  if (!url) return '';
  try { return new URL(/^[a-z]+:\/\//i.test(url) ? url : 'http://' + url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}
export function rootDomain(urlOrHost) {
  const h = hostOf(urlOrHost); if (!h) return '';
  const p = h.split('.'); if (p.length <= 2) return h;
  return TWO_LEVEL.has(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.');
}
export function cleanUrl(raw) {
  const s = String(raw ?? '').trim().split(/[;\s]+/)[0]; if (!s) return ''; // some map entries hold two addresses in one field
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'http://' + s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return '';
    u.hash = ''; for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mci|_t|_r|igsh)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch { return ''; }
}

const FREE_MAIL = /^(gmail|googlemail|hotmail|outlook|live|yahoo|ymail|msn|icloud|me|aol|gmx|proton|protonmail|skynet|telenet|scarlet|proximus|belgacom|voo|base|orange|free|wanadoo|laposte|pandora|brutele|swing|tvcablenet|edpnet|euphonynet|chello|mail|email|web|bluewin|tiscali|sfr|numericable|bbox|ziggo|kpnmail|planet|hetnet|fastmail|zoho|tutanota|hushmail)\./i;
export function parseEmail(raw) {
  const m = String(raw ?? '').trim().split(/[;,\s]+/)[0].toLowerCase().match(/^[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})$/);
  if (!m) return null;
  const domain = m[1]; const local = m[0].split('@')[0];
  if (/\.(png|jpe?g|gif|webp|svg|css|js)$/.test(domain) || /^(example|domain|yourdomain|votredomaine|sentry|wixpress)\./.test(domain) || /sentry|wixpress/.test(domain)) return null;
  if (/^(no-?reply|postmaster|abuse|webmaster|privacy|dpo|gdpr)$/.test(local)) return null;
  const free = FREE_MAIL.test(domain);
  const role = /^(info|contact|hello|bonjour|hallo|welkom|bienvenue|office|admin|reservations?|booking|rdv|shop|atelier|salon|garage|secretariat|accueil|mail|commande|devis|studio)$/.test(local);
  return { email: m[0], domain, free, role };
}

const COMMUNES = { 1000: 'Bruxelles', 1020: 'Laeken', 1030: 'Schaerbeek', 1040: 'Etterbeek', 1050: 'Ixelles', 1060: 'Saint-Gilles', 1070: 'Anderlecht', 1080: 'Molenbeek', 1081: 'Koekelberg', 1082: 'Berchem-Sainte-Agathe', 1083: 'Ganshoren', 1090: 'Jette', 1120: 'Neder-Over-Heembeek', 1130: 'Haren', 1140: 'Evere', 1150: 'Woluwe-Saint-Pierre', 1160: 'Auderghem', 1170: 'Watermael-Boitsfort', 1180: 'Uccle', 1190: 'Forest', 1200: 'Woluwe-Saint-Lambert', 1210: 'Saint-Josse' };
export const communeOf = (postcode, fallback = '') => COMMUNES[postcode] || fallback || '';
/** Dutch first in Flanders, French first elsewhere (Brussels included). */
export function langOf(postcode) {
  const p = Number(postcode);
  if (!p) return 'fr';
  return (p >= 1500 && p <= 1999) || (p >= 2000 && p <= 3999) || (p >= 8000 && p <= 9999) ? 'nl' : 'fr';
}
export const titleCase = (s) => {
  const t = String(s ?? '').trim();
  return t && t === t.toUpperCase() && /[A-Z]{4}/.test(t) ? t.toLowerCase().replace(/(^|[\s'’-])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase()) : t;
};
export async function pool(items, size, fn) {
  let i = 0; const out = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
export const withTimeout = (p, ms, label = 'timeout') => {
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label)), ms); })]).finally(() => clearTimeout(t));
};
