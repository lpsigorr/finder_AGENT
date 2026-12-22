// Step 2: does this business have a website of its own, and does it open?
// A missing link in a directory is not proof. Every other address it could have is tried first.
import dns from 'node:dns/promises';
import { request, TLS_BAD, TLS_SOFT, testMap, isPrivateIp } from './net.js';
import { ascii, hostOf, keyWords, nameWords, normName, parseEmail, rootDomain, sleep, cleanUrl } from './util.js';
import { kindOfUrl } from './sources/common.js';

const PARKED = /((this )?domain (name )?(is )?(for sale|available for|parked|has expired)|buy this domain|(nom de )domaine (est )?(à vendre|expiré|réservé|en vente|enregistré)|ce domaine (est|a été) (à vendre|en vente|enregistré|réservé|déposé|parqué)|(deze )?domeinnaam (is |werd )?(te koop|geregistreerd|gereserveerd)|sedoparking|parkingcrew|bodis\.com|hugedomains|\bdan\.com|afternic|site internet expiré|site expiré|website expired|account (has been )?suspended|ce site (n'est plus (actif|disponible|accessible)|est suspendu)|default (web )?(page|server page)|apache2 (ubuntu|debian) default|welcome to nginx|caddy works|index of \/|plesk (obsidian|onyx)|congratulations.{0,40}(new site|caddy)|domain not connected|looks like this domain isn.t connected|this site is currently unavailable|is registered (at|with|via|by) \w+|site (is )?not installed|site non installé|no website (is )?configured|web ?hosting (is )?(active|ready)|namecheap\.com\/market|the domain .{3,60} (is|has been) registered|domaine est déjà enregistré|domain is already registered|domeinnaam is al geregistreerd|domain ist bereits registriert|(would you like to|do you want to) register a domain name as well|get started with your domain name|domain isn.t connected to a site)/i;
// "En construction" is also what a builder does, so the word must be about the site itself.
const BUILDING = /((web)?site|page|boutique en ligne|webshop)\b[^.!?]{0,40}(under construction|en construction|in aanbouw|under maintenance|en maintenance|in onderhoud|en cours de (construction|cr[ée]ation|r[ée]alisation))|^\W*(under construction|en construction|in aanbouw|en maintenance)\b|site en cours de|(new|nouveau|nieuwe) (web)?site\b[^.!?]{0,40}(coming soon|bient[ôo]t|binnenkort)/i;
const SOON = /\bcoming soon\b|\bbient[ôo]t\b|\bbinnenkort\b/i; // only proof when there is nothing else on the page
export const looksUnbuilt = (title, text) => (text.length < 900 && (BUILDING.test(text) || BUILDING.test(title))) || (text.length < 160 && SOON.test(`${title} ${text}`));
const CHALLENGE = /(just a moment\.\.\.|attention required! \| cloudflare|cf-browser-verification|challenge-platform|captcha-delivery|ddos-guard|access denied.{0,80}(reference|edgesuite)|sgcaptcha|verifying you are human)/i;

export const looksParked = (title, text) => `${title} ${text}`.length < 2500 && PARKED.test(`${title} ${text}`);
const PARK_HOST = /(^|\.)(sedo(parking)?\.com|hugedomains\.com|\bdan\.com|afternic\.com|parkingcrew\.net|bodis\.com|above\.com|namecheap\.com|godaddy\.com|undeveloped\.com|atom\.com|brandbucket\.com|squadhelp\.com|sav\.com|domainmarket\.com)$/;
const textOf = (h) => h.replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&rsquo;|&#8217;|&#0?39;/g, "'").replace(/\s+/g, ' ').trim();

/** A list of other businesses, not a business: many phone numbers or many towns, and their name is not the name of the site. */
export function isDirectory(b, p) {
  const flat = (s) => ascii(s).toLowerCase().replace(/[^a-z0-9]+/g, ''); const k = keyWords(exactName(b.name)).join(''); if (k.length >= 3 && (flat(p.title).includes(k) || flat(hostOf(p.finalUrl || p.url)).includes(k))) return false;
  const phones = new Set([...p.text.matchAll(/(?:\+32\s?|\b0)\d(?:[\s./-]?\d){7,8}\b/g)].map((m) => m[0].replace(/\D/g, '').replace(/^32/, '0'))); if (phones.size >= 5) return true;
  const towns = new Set([...p.text.matchAll(/\b(1[0-9]{3})\s\p{Lu}/gu)].map((m) => m[1])); return towns.size >= 8 && !(b.phone?.startsWith('+32') && [...phones].some((x) => x.slice(1) === b.phone.slice(3)));
}

const elsewhere = (u) => ['social', 'platform'].includes(kindOfUrl(u));
/** Opens an address like a visitor would. state: live | dead | parked | building | blocked | badcert | unsure */
export async function probe(url) {
  const u0 = cleanUrl(url); if (!u0) return { state: 'dead', why: 'not a valid address' };
  const host = new URL(u0).hostname; const rest = new URL(u0).pathname + new URL(u0).search;
  const twin = host.startsWith('www.') ? host.slice(4) : host.split('.').length === 2 ? 'www.' + host : null;
  const tries = [`https://${host}${rest}`, `http://${host}${rest}`]; if (twin) tries.push(`https://${twin}${rest}`, `http://${twin}${rest}`);
  if (rest !== '/') tries.push(`https://${host}/`, `http://${host}/`); // the page moved, the site may still be there
  const errs = []; let cert = null; let http404 = null;
  for (const t of tries) {
    for (let n = 0; n < 2; n++) {
      try {
        const r = await request(t, { timeout: 15000, stopAt: elsewhere });
        if (r.stopped) return { state: 'live', url: t, finalUrl: r.finalUrl, html: '', text: '', title: '' }; // forwards to Facebook, Planity...
        const s = r.status; const text = textOf(r.body); const head = r.body.slice(0, 6000);
        const base = { url: t, finalUrl: r.finalUrl, status: s, html: r.body, text, title: textOf(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(r.body)?.[1] || '') };
        if ([401, 403, 406, 429, 503].includes(s) || (CHALLENGE.test(head) && text.length < 1500)) {
          if (s === 503 && !CHALLENGE.test(r.body) && n === 0) { await sleep(testMap ? 5 : 2500); continue; }
          return s === 503 && !CHALLENGE.test(r.body) ? { ...base, state: 'dead', why: 'the server answers "unavailable" (503)' } : { ...base, state: 'blocked', why: `the site refuses automated visits (${s})` };
        }
        if (s >= 500) { errs.push(`error ${s}`); if (n === 0) { await sleep(testMap ? 5 : 2500); continue; } break; }
        if (s >= 400) { http404 = `error ${s}`; break; }
        if (looksParked(base.title, text) || PARK_HOST.test(hostOf(r.finalUrl))) return { ...base, state: 'parked', why: 'the address shows a parked, expired or default page' };
        if (looksUnbuilt(base.title, text)) return { ...base, state: 'building', why: 'the site only says it is under construction' };
        return { ...base, state: 'live' };
      } catch (e) {
        const c = e.code || e.message;
        if (TLS_BAD[c]) { cert ||= TLS_BAD[c]; break; }
        if (TLS_SOFT.has(c)) return { state: 'live', url: t, finalUrl: t, html: '', text: '', title: '', softCert: true };
        errs.push(c); if (['ENOTFOUND', 'ERR_INVALID_URL', 'EPRIVATE', 'ECONNREFUSED'].includes(c)) break;
        if (n === 0) await sleep(testMap ? 5 : 1500);
      }
    }
  }
  if (cert) return { state: 'badcert', url: `https://${host}/`, finalUrl: `https://${host}/`, certWhy: cert, html: '', text: '', title: '' };
  if (http404 && !errs.some((e) => /^error 5/.test(e))) return { state: 'dead', why: `the page does not exist (${http404})` };
  // A certain "no": the name does not exist, or the server refuses or fails every time.
  const uniq = [...new Set(errs)];
  if (uniq.length && uniq.every((e) => ['ENOTFOUND', 'ECONNREFUSED', 'EHOSTUNREACH', 'ETOOMANYREDIRECTS', 'EPRIVATE'].includes(e) || /^error 5/.test(e))) return { state: 'dead', why: uniq.includes('ENOTFOUND') && uniq.length === 1 ? 'the domain no longer exists' : `the site does not open (${uniq.join(', ')})` };
  return { state: 'unsure', why: `the site did not answer (${uniq.join(', ') || 'unknown'})` };
}

/** Is this page about this business? Phone number is proof; name plus address is proof; name alone is a maybe. */
export function identity(b, p) {
  const t = ascii(`${p.title} ${p.text}`).toLowerCase(); const digits = [...(p.html || '').matchAll(/tel:([+\d\s().%/-]{8,25})/gi)].map((m) => m[1].replace(/%20/g, '').replace(/\D/g, '')).join('|') + '|' + t.replace(/\(0\)/g, '').replace(/(\d)[\s./()-]+(?=\d)/g, '$1');
  if (b.phone?.startsWith('+32') && digits.includes(b.phone.slice(3))) return 'yes';
  const kw = keyWords(b.name).filter((w) => w.length > 1); const flat = t.replace(/[^a-z0-9]+/g, '');
  const named = kw.length > 0 && (kw.every((w) => new RegExp(`\\b${w}`).test(t)) || (kw.join('').length >= 6 && flat.includes(kw.join(''))));
  if (!named) return 'no';
  const street = ascii(b.address || '').toLowerCase().replace(/\d.*$/, '').replace(/\b(rue|avenue|av|chaussee|boulevard|bd|place|de|du|des|la|le|les|straat|laan|steenweg|plein)\b/g, ' ').trim().split(/\s+/).filter((w) => w.length > 3);
  if (b.postcode && new RegExp(`\\b${b.postcode}\\b`).test(t) && kw.join('').length >= 4) return 'yes';
  if (street.length && street.every((w) => t.includes(w))) return 'yes';
  return 'maybe';
}

// Words that say what a business does. "Coiffure Jimmy Logan" often lives at jimmylogan.com.
const KIND = new Set('coiffure coiffeur coiffeuse coiffures hair hairdresser hairstylist barber barbershop kapsalon kapper salon institut beauty beaute esthetique nails spa massage studio garage carrosserie auto pneus restaurant resto brasserie pizzeria snack friterie cafe bar taverne boulangerie patisserie boucherie traiteur electricite electricien plomberie plombier chauffage chauffagiste renovation construction entreprise peinture menuiserie atelier cabinet centre center maison services service cleaning shop store group concept'.split(' '));
export function guesses(b) {
  const w = nameWords(b.name); const k = keyWords(b.name); const own = k.filter((x) => !KIND.has(x)); const set = new Set();
  const add = (a) => { for (const s of [a.join(''), a.join('-')]) if (s.length >= 4 && s.length <= 40) set.add(s); };
  add(w); add(k); const core = keyWords(coreName(b.name) || b.name); if (core.join('') !== k.join('')) add(core); if (own.length && own.length < k.length) add(own);
  const bases = [...set].slice(0, 6); const out = bases.flatMap((x) => [`${x}.be`, `${x}.com`]); if (bases[0]) out.push(`${bases[0]}.brussels`, `${bases[0]}.eu`);
  return out;
}
async function resolves(host) {
  if (testMap) return Object.keys(testMap).some((k) => k.replace(/^https?:\/\//, '') === host || k.replace(/^https?:\/\//, '') === 'www.' + host);
  for (const h of [host, 'www.' + host]) { try { const r = await dns.lookup(h, { all: true }); if (r.some((x) => !isPrivateIp(x.address))) return true; } catch { /* does not exist */ } }
  return false;
}
const GAP = process.env.FINDER_TEST_MAP ? 50 : 6500; let queue = Promise.resolve(); let nextAt = 0;
// Tried on real businesses, with the search set to Belgium: only the exact name in quotes finds them every time. Without the quotes, pages about the trade push the name out.
const DOES = { roofer: 'couvreur', plumber: 'plombier', heating: 'chauffagiste', electrician: 'électricien', locksmith: 'serrurier', carpenter: 'menuisier', painter: 'peintre', floors: 'carrelage', windows: 'châssis', garden: 'jardinier', renovation: 'rénovation',
  roofing: 'couvreur', hair: 'coiffeur', tattoo: 'tatouage', beauty: 'institut de beauté', wellness: 'massage', petcare: 'toilettage', vet: 'vétérinaire', restaurant: 'restaurant', cafe: 'café', food: 'alimentation', catering: 'traiteur', garage: 'garage', repair: 'réparation', moving: 'déménagement', cleaning: 'nettoyage', maker: 'atelier', fitness: 'sport', driving: 'auto-école', lessons: 'cours', photo: 'photographe', design: 'architecte', realestate: 'immobilier', legal: 'avocat', finance: 'comptable', therapy: 'thérapeute', dental: 'cabinet médical', stay: 'chambres', optician: 'opticien', funeral: 'pompes funèbres' };
export function exactName(name) {
  const cut = String(name || '').split(/\s+[-–—|]\s+|[(,;:|/]/)[0].replace(/["“”«»]/g, ' ').replace(/(^|\s)(srl|sprl|bvba|bv|sa|nv|scrl|asbl|vzw)\.?(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
  const short = cut.replace(/\s+(bruxelles|brussels?|bxl)$/i, ''); return short.length >= 4 ? short : cut.length >= 3 ? cut : String(name || '').replace(/["“”]/g, ' ').trim();
}
// The words around the name: "Plomberie et Chauffage D'Agostino" is D'Agostino to everybody else.
const AROUND = /^(plomb\w*|chauff\w*|toit\w*|couvr\w*|menuis\w*|electr\w*|elek\w*|renov\w*|carrel\w*|serrur\w*|peint\w*|schilder\w*|dakw\w*|loodgiet\w*|slotenm\w*|jardin\w*|tuin\w*|sanitaires?|general\w*|entreprise|ets|etablissements?|depann\w*|urgence|services?|travaux|installat\w*|climatisation|bruxelles|brussels?|bxl|belgium|belgique|et|en|and|de|du|des|la|le|les|d)$/;
export function coreName(name) {
  const w = exactName(name).split(/\s+/).filter((x) => x !== '&'); const soft = (x) => AROUND.test(ascii(x).toLowerCase().replace(/[^a-z]/g, ''));
  while (w.length > 1 && soft(w[0])) w.shift(); while (w.length > 1 && soft(w.at(-1))) w.pop(); const c = w.join(' '); return c.length >= 5 && c !== exactName(name) ? c : '';
}
/** First the name with the trade; when nobody mentions them, the name with the phone number. */
export function searchWords(b) {
  const n = exactName(b.name); const does = DOES[b.t_kind] || DOES[b.sector] || ''; const said = ascii(n).toLowerCase().includes(ascii(does).toLowerCase().slice(0, 6));
  const core = coreName(b.name);
  return [[`"${n}"`, said ? '' : does, 'Bruxelles'], [`"${n}"`, b.phone_show || (b.address || '').replace(/,.*$/, '')], core ? [`"${core}"`, does, 'Bruxelles'] : []].map((x) => x.filter(Boolean).join(' ')).filter(Boolean);
}
const HERE = /\b(bruxelles|brussels?|belgi(que|e|um)|anderlecht|auderghem|oudergem|berchem|etterbeek|evere|forest|vorst|ganshoren|ixelles|elsene|jette|koekelberg|molenbeek|saint-gilles|sint-gillis|saint-josse|schaerbeek|schaarbeek|uccle|ukkel|watermael|boitsfort|woluwe|laeken|laken|haren|neder-over)/;
export const SOCIAL = /(^|\.)(facebook|instagram)\.com$/i;
/** Does this search result talk about them? Their phone number, or their full name. Used to see whether a business still exists. */
export function mentions(b, r) {
  const t = ascii(`${r.title || ''} ${r.description || ''} ${decodeURIComponent((r.url || '').replace(/%(?![0-9a-f]{2})/gi, ''))}`).toLowerCase(); const digits = t.replace(/\(0\)/g, '').replace(/(\d)[\s./()-]+(?=\d)/g, '$1');
  if (b.phone?.startsWith('+32') && digits.includes(b.phone.slice(3))) return true;
  // A name alone can be somebody in Greece: it has to be in Belgium.
  if (!/\.(be|brussels)$/.test(hostOf(r.url)) && !HERE.test(t) && !(b.postcode && t.includes(b.postcode))) return false;
  // The short name can be anybody's, so the trade has to be next to it.
  const core = coreName(b.name); if (core && ascii(exactName(b.name)).toLowerCase().split(/[^a-z0-9]+/).some((x) => x.length > 4 && AROUND.test(x) && !HERE.test(x) && t.includes(x.slice(0, 5))) && new RegExp(`(^|[^a-z0-9])${ascii(core).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join('[^a-z0-9]*')}([^a-z0-9]|$)`).test(t)) return true;
  return [keyWords(exactName(b.name)), ascii(exactName(b.name)).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)].some((w) => w.join('').length >= 5 && new RegExp(`(^|[^a-z0-9])${w.join('[^a-z0-9]*')}([^a-z0-9]|$)`).test(t));
}
/** Is this one business a Bobex partner? One search by name; their list itself is never copied. */
export async function onBobex(b, key) {
  const want = normName(b.name); if (want.length < 5) return null;
  for (const r of await ask1(`site:bobex.be fournisseurs ${b.name}`, key)) if (/bobex\.be\/[a-z-]+\/(fournisseurs|leveranciers)\/[^/]+/i.test(r.url || '') && normName(String(r.title || '').split('|')[0]) === want) return r.url;
  return null;
}
async function ask1(query, key) {
  const body = JSON.stringify({ query, limit: 8, country: 'BE', location: 'Belgium', sources: [{ type: 'web' }] });
  const ask = () => request('https://api.firecrawl.dev/v2/search', { method: 'POST', body, timeout: 45000, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json', 'content-length': Buffer.byteLength(body) } });
  // The free plan allows 10 searches a minute: one at a time, 6.5 seconds apart, and patience when it says "too many".
  const r = await (queue = queue.catch(() => {}).then(async () => {
    let x; for (let i = 0; i < 4; i++) { await sleep(Math.max(0, nextAt - Date.now())); nextAt = Date.now() + GAP; x = await ask(); if (x.status !== 429) break; nextAt = Date.now() + GAP * 5; } return x;
  }));
  if (r.status !== 200) throw new Error(`Firecrawl search answered ${r.status}${{ 401: ' (check the key in .env)', 402: ' (no credits left this month)', 429: ' (too many searches)' }[r.status] || ''}`);
  return JSON.parse(r.body).data?.web || [];
}

/**
 * Returns { state, url, probe, how, why, maybe, searched, trace }. trace: where a web search still finds them, '' when nowhere, null when not known.
 * state: live | badcert | building | parked | dead | social | none | blocked | unsure
 */
export async function findSite(b, { keys = {}, search = true, onWarn = () => {}, not = '' } = {}) {
  let bad = null; const seen = new Set(not ? [not, not.replace(/^www\./, '')] : []); const maybes = []; let searched = false; let trace = null; let asks = 0; let listEmail = false; const known = () => ({ maybe: known.maybe, searched, trace, asks, listEmail });
  const check = async (url, how, trusted, about = null) => {
    const root = rootDomain(url); if (!root || seen.has(hostOf(url))) return null; seen.add(hostOf(url));
    const p = await probe(url);
    if (['live', 'badcert'].includes(p.state)) {
      const k = kindOfUrl(p.finalUrl); if (k === 'social' || k === 'platform') return trusted ? { state: 'social', url: p.finalUrl, why: `the web address only forwards to ${hostOf(p.finalUrl)}` } : null;
      // Found by guessing or searching, but not readable from here: never forget it, Igor has to look.
      if (!trusted && isDirectory(b, p)) { if (how === 'email domain') listEmail = true; return null; }
      if (!trusted && /(enregistré avec|registered with|geregistreerd (bij|via)) ionos|cdnpark|parkingcrew|sedoparking/i.test(p.html || '')) return null;
      if (!trusted && p.text.length < 200) { if (/1and1|sedo|parking|domaine|domeinnaam/i.test(p.html || '')) return null; if (how === 'web search' ? about && mentions(b, about) : how === 'email domain' || /\.(be|brussels|eu)$/.test(hostOf(url))) maybes.push(p.finalUrl || url); return null; }
      if (!trusted) { const id = identity(b, p); if (id === 'no') return null; if (id === 'maybe' && how !== 'email domain') { if (/\.(be|brussels|eu)$/.test(hostOf(p.finalUrl)) || /\b(bruxelles|brussels?|belgi(que|e|um))\b/.test(ascii(p.text).toLowerCase())) maybes.push(p.finalUrl); return null; } }
      return { state: p.state, url: p.finalUrl, probe: p, how };
    }
    if (p.state === 'blocked' || p.state === 'unsure') { if (trusted) return { state: p.state, url: p.finalUrl || url, why: p.why, how, probe: p }; maybes.push(p.finalUrl || url); return null; }
    if (trusted && !bad) bad = { state: p.state, url, why: p.why, how, probe: p };
    return null;
  };
  let hit = null;
  if (b.listed_site) { hit = await check(b.listed_site, 'listed', true); if (hit && !['unsure', 'social'].includes(hit.state)) return { ...hit, searched }; }
  const pending = hit;
  const mail = parseEmail(b.email); const mailDomain = mail && !mail.free ? mail.domain : '';
  const ok = (h) => h && ['live', 'badcert'].includes(h.state);
  if (mailDomain) { const h = await check(mailDomain, 'email domain', false); if (ok(h)) return { ...h, searched }; }
  // A site found on an earlier visit is never forgotten, but it has to prove itself again.
  for (const u of [b.t_site, b.site]) if (u && ['own', 'builder'].includes(kindOfUrl(u))) { const h = await check(u, 'name check', false); if (ok(h)) return { ...h, searched, listEmail }; }
  for (const g of guesses(b)) { if (await resolves(g)) { const h = await check(g, 'name check', false); if (ok(h)) return { ...h, searched, listEmail }; } }
  if (keys.firecrawl && search) {
    try { for (const words of searchWords(b)) {
      const found = (await ask1(words, keys.firecrawl)).filter((x) => x.url); asks++; const by = found.filter((x) => mentions(b, x)); const other = by.filter((x) => hostOf(x.url) !== hostOf(b.listed_site)); trace = (other.find((x) => SOCIAL.test(hostOf(x.url))) || other[0] || by[0])?.url || trace || '';
      for (const r of [...by, ...found.filter((x) => !by.includes(x))]) { const { url } = r; // Judged on the front page: a directory can list their phone number, but not on its front page.
      const k = kindOfUrl(url); if (k === 'own' || k === 'builder') { const h = await check(new URL(url).origin + '/', 'web search', false, r); if (ok(h)) return { ...h, searched: true, asks, listEmail }; } } if (trace) break; } searched = true; } catch (e) { onWarn(e.message); }
  }
  // Worth showing only when the address resembles the name and is not for sale.
  const words = nameWords(b.name).filter((w) => w.length > 3); const maybe = maybes.find((u) => { const h = hostOf(u); return !PARK_HOST.test(h) && (!words.length || words.some((w) => h.replace(/-/g, '').includes(w))); }) || null;
  known.maybe = maybe; if (pending) return { ...pending, ...known() };
  if (bad) return { ...bad, ...known() };
  const social = b.socials?.[0];
  return social ? { state: 'social', url: social, ...known() } : { state: 'none', ...known() };
}
