// Your own lists: pasted text, a CSV, or the address of a directory page (members of an association, shops of a street...).
import { cleanUrl, hostOf, parsePhone, rootDomain } from '../util.js';
import { kindOfUrl } from './common.js';
import { request, robotsFor } from '../net.js';
import { SECTORS } from '../sectors.js';

export function splitCsv(line, sep) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"' && !cur) q = true; else if (c === sep) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim()); return out;
}
const HEAD = { name: /^(name|nom|naam|business|company|entreprise|bedrijf|title)$/i, website: /^(website|site|url|site web|web|domain)$/i, phone: /^(phone|tel|telephone|téléphone|telefoon|gsm|mobile)$/i, email: /^(e-?mail|mail|courriel)$/i, postcode: /^(postcode|zip|code postal|cp|postal code)$/i, locality: /^(city|ville|stad|commune|gemeente|locality|town)$/i, address: /^(address|adresse|adres|street|rue|straat)$/i, sector: /^(sector|secteur|category|catégorie|categorie|activity|activité|type)$/i, note: /^(note|notes|remark)$/i };
const guessSector = (t) => { const x = String(t || '').toLowerCase().trim(); if (!x) return null; const s = SECTORS.find((s) => s.id === x || s.label.toLowerCase() === x) || SECTORS.find((s) => s.re.test(x.replace(/\s+/g, '_'))); return s?.id || null; };

export function parseText(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')); if (!lines.length) return [];
  const sepOf = (l) => ['\t', ';', ','].map((s) => [s, splitCsv(l, s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const headSep = sepOf(lines[0]); const first = splitCsv(lines[0], headSep); let map = null;
  if (first.filter((h) => Object.values(HEAD).some((re) => re.test(h))).length >= Math.min(2, first.length)) { map = first.map((h) => Object.keys(HEAD).find((k) => HEAD[k].test(h)) || null); lines.shift(); }
  return lines.map((l) => {
    const cells = splitCsv(l, map ? headSep : sepOf(l)); const o = {};
    if (map) cells.forEach((c, i) => { if (map[i] && c) o[map[i]] = c; });
    else for (const c of cells) {
      if (!c) continue;
      if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(c)) o.email ??= c;
      else if (/^(https?:\/\/|www\.)\S+$/i.test(c) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(be|com|brussels|eu|net|org|fr|nl|vlaanderen|gent|shop|site|online|art|studio|lu|de|info|biz|me|co|io|pro|app|store|cafe|restaurant|beauty|photography|agency|company|services|immo|vet|dental|fit|yoga|tv|bio|care|design|test)(\/\S*)?$/i.test(c)) o.website ??= c;
      else if (/^[+()\d\s./-]{8,}$/.test(c) && parsePhone(c)) o.phone ??= c;
      else if (/^\d{4}(\s+\D+)?$/.test(c)) { o.postcode ??= c.slice(0, 4); if (c.length > 5) o.locality ??= c.slice(5); } else if (!o.name) o.name = c;
      else if (guessSector(c)) o.sector ??= c; else if (/\d/.test(c)) o.address ??= c; else o.locality ??= c;
    }
    if (!o.name && o.website) o.name = rootDomain(o.website).split('.')[0].replace(/[-_]/g, ' ');
    if (!o.name) return null;
    return { source: 'list', ref: o.website || o.phone || o.name, name: o.name, websites: [o.website].filter(Boolean), phones: [o.phone].filter(Boolean), emails: [o.email].filter(Boolean), postcode: o.postcode || /\b[1-9]\d{3}\b/.exec(o.address || '')?.[0], locality: o.locality, address: o.address, sector: guessSector(o.sector) || 'other', category: o.sector || '', note: o.note || '', confidence: 0.9 };
  }).filter(Boolean);
}

const strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/\s+/g, ' ').trim();
// These directories forbid automated copying in their terms. Looking something up by hand is fine.
const HANDS_OFF = /(^|\.)(goldenpages|pagesdor|goudengids|infobel|belgiumyp|companybelgium)\.(be|com)$|(^|\.)(kompass\.com|europages\.[a-z.]+|google\.[a-z.]+)$/;
/** Reads one directory page and returns the outside websites it links to. */
export async function readDirectory(url) {
  const u = cleanUrl(url); if (!u) throw new Error('That is not a web address'); if (HANDS_OFF.test(hostOf(u))) throw new Error(`${hostOf(u)} forbids automated copying in its terms. Look there yourself and type in the ones you want to call.`);
  const allowed = await robotsFor(new URL(u).origin); if (!allowed(new URL(u).pathname)) throw new Error('This site asks automated tools not to read that page. Copy the list and paste it instead.');
  const r = await request(u, { timeout: 20000 }); if (r.status !== 200) throw new Error(`The page answered ${r.status}. Copy the list and paste it instead.`);
  const own = rootDomain(r.finalUrl); const seen = new Map();
  for (const m of r.body.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let link; try { link = cleanUrl(new URL(m[1].replace(/&amp;/g, '&'), r.finalUrl).toString()); } catch { continue; }
    const root = rootDomain(link); if (!link || !root || root === own || kindOfUrl(link) !== 'own') continue;
    const label = strip(m[2]); const good = label.length > 2 && label.length < 70 && !/^(https?:|www\.|site|website|visit|voir|bezoek|meer|plus|lire|read|en savoir|more|→|click|cliquez)/i.test(label) ? label : '';
    if (!seen.has(root) || (!seen.get(root).named && good)) seen.set(root, { link, name: good || root.split('.')[0].replace(/[-_]/g, ' '), named: !!good });
  }
  return [...seen.values()].slice(0, 400).map((x) => ({ source: 'list', ref: x.link, name: x.name, websites: [x.link], phones: [], emails: [], sector: 'other', confidence: 0.85, note: `Found on ${hostOf(u)}` }));
}
