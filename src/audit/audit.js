// Step 3: visit the site the way a customer would. Phone first, then desktop, then the pages that matter for that kind of business.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { pageProbe } from './page-probe.js';
import { request, robotsFor, testMap, UA } from '../net.js';
import { SHOTS } from '../config.js';
import { CHAT, WA_WIDGET } from '../trades.js';
import { hostOf, rootDomain, sleep, withTimeout } from '../util.js';
import { kindOfUrl } from '../sources/common.js';
const frameWords = async (page) => (await Promise.all(page.frames().slice(1, 6).map((f) => withTimeout(f.evaluate(() => document.body?.innerText || ''), 5000).catch(() => '')))).join(' ').replace(/\s+/g, ' ').trim().slice(0, 2000);

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' };
const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, userAgent: UA };
const PRIVATE = /^https?:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[)/i;

// Booking services, matched on the host name only, so "optical.com" is never taken for "cal.com".
const BOOK_NAMES = 'planity salonkee treatwell fresha booksy reservio setmore simplybook calendly optios barberbooking acuityscheduling timify phorest wellnessliving mindbodyonline mindbody momence bsport eversports glofox virtuagym resengo thefork lafourchette zenchef formitable tablebooker guestplan opentable resdiary quandoo bookatable sevenrooms covermanager doctoranytime doctena doctolib progenda introlution crossuite mobminder agendize appointlet bookeo checkfront cubilis stardekk airbnb smoobu lodgify amenitiz beds24 mews cloudbeds hotelrunner d-edge fastbooking roomraccoon appointy picktime tidycal garagebooking planyo regiondo bookwhen trafft koalendar zohobookings vagaro belbo bookitit clinicminds helloasso leadconnectorhq';
const BOOK_HOST = new RegExp(`(^|\\.)((${BOOK_NAMES.split(' ').join('|')})\\.[a-z.]{2,8}|(cal|booking|shore|tebi)\\.com|as\\.me|rosa\\.be|tebi\\.co|youcanbook\\.me|book\\.squareup\\.com|reserve\\.google\\.com|bookings\\.microsoft\\.com|outlook\\.office(365)?\\.com|meetings[a-z0-9-]*\\.hubspot\\.com|calendar\\.app\\.google)$`, 'i');
const BOOK_SCRIPT = /\/plugins\/[^/]*(amelia|bookly|latepoint|booking|appointment|reservation|rdv)[^/]*\/|wix-?bookings|bookings-(widget|calendar)|square\.site\/book|calendar\.google\.com\/calendar\/(u\/\d\/)?appointments/i;
export const isBookingUrl = (u) => BOOK_HOST.test(hostOf(u)) || BOOK_SCRIPT.test(u);
const BOOK_WORDS = /(r[ée]serv(er|ez|ations?|aties?)\b|reserve (a|your|now)|rendez[- ]?vous|\brdv\b|\bbook(ing)?\b|appointment|reserve(er|ren)|afspra(ak|ken)|\bboek(en|ing)?\b|online agenda|agenda en ligne|agendar|marcar hor[áa]rio|cita previa|\btermin\b|randevu|(choisissez|choisir|kies|select|choose|escolha)\b.{0,20}\b(date|datum|cr[ée]neau|heure|uur|time|hor[áa]rio|barb(er|ier|eiro)|coiffeu|kapper))/i;
const APP_LINK = /(^|\.)(apps\.apple\.com|play\.google\.com|onelink\.me|app\.link)$/i;
const KEY_WORDS = /(contact|devis|offerte|quote|rendez|\brdv\b|r[ée]serv|afspra|\bbook|tarif|prijs|prijzen|menu|carte)/i;
const MENU_BUTTON = /(hamburger|burger|\bmenu\b|navigation|☰|≡)/i;
const FORM_WORDS = /(devis|offerte|quote|estimation|formulaire|formulier|contactez|[ée]crivez|stuur (ons )?een bericht)/i;
const FORM_HOST = /(^|\.)(typeform|jotform|tally|cognitoforms|123formbuilder|formstack|paperform|wufoo|hsforms|fillout|formspree|zohopublic|airtable|monday)\.[a-z.]{2,8}$|(^|\.)forms\.(gle|office\.com|microsoft\.com)$/i;
// Frames that can never hold a form or a calendar.
const PLAIN_FRAME = /(google\.[a-z.]+\/maps|maps\.google|openstreetmap|youtube|youtu\.be|vimeo|dailymotion|facebook\.com\/plugins|instagram|spotify|soundcloud|recaptcha|googletagmanager|doubleclick|cookie|consent|trustpilot|tripadvisor|about:blank)/i;
const oddFrames = (p) => (p.frames || []).filter((f) => !PLAIN_FRAME.test(f));
const CHALLENGE = /^(just a moment|attention required|access denied|un instant|even geduld|ddos-guard|verify you are human|security check)/i;

let browser = null; let launching = null;
export async function getBrowser() {
  if (browser?.isConnected()) return browser;
  launching ||= (async () => {
    const args = ['--disable-blink-features=AutomationControlled', '--mute-audio'];
    if (testMap) args.push('--no-proxy-server', `--host-resolver-rules=${Object.entries(testMap).map(([k, v]) => `MAP ${k.replace(/^https?:\/\//, '')}${k.startsWith('https') ? ':443' : ':80'} ${v}`).join(',')},MAP * ~NOTFOUND`);
    let last; for (const channel of [undefined, 'chrome', 'msedge']) { try { return (browser = await chromium.launch({ channel, args })); } catch (e) { last = e; } }
    throw Object.assign(new Error('The hidden browser could not start. Open a terminal in this folder and run: npx playwright install chromium'), { cause: last });
  })().finally(() => { launching = null; });
  return launching;
}
export async function closeBrowser() { const b = browser; browser = null; await b?.close().catch(() => {}); }

async function settle(page) {
  await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: testMap ? 1500 : 6000 }).catch(() => {});
  // Some builders write their text late. Wait until the amount of text stops growing.
  let prev = -1; for (let i = 0; i < 8; i++) { const n = await page.evaluate(() => document.body?.innerText.length || 0).catch(() => 0); if (n === prev && (n > 200 || i >= 4)) break; prev = n; await sleep(testMap ? 250 : 600); }
}
async function cookies(page) {
  const clicked = await page.evaluate(() => {
    const re = /^(tout refuser|refuser( tout)?|je refuse|continuer sans accepter|reject( all)?|decline( all)?|deny|alles? weigeren|weiger(en)?|only necessary|necessary only|uniquement (les )?(cookies )?n[ée]cessaires|alleen noodzakelijke?( cookies)?|essential only)\b/i;
    const b = [...document.querySelectorAll('button,a,[role=button],input[type=button]')].find((e) => e.getClientRects().length && re.test((e.innerText || e.value || '').trim())); if (b && !(b.tagName === 'A' && /^https?:/.test(b.getAttribute('href') || ''))) { b.click(); return true; } return false;
  }).catch(() => false);
  if (clicked) await sleep(testMap ? 50 : 700);
  // No refuse button: hide the banner for the pictures only. Nothing is accepted.
  await page.evaluate(() => { for (const e of document.querySelectorAll('body *')) { const c = getComputedStyle(e); if (/fixed|sticky/.test(c.position) && /cookie|rgpd|gdpr|consent/i.test((e.id + ' ' + e.className + ' ' + (e.innerText || '').slice(0, 600))) && !/^(HEADER|NAV|MAIN)$/.test(e.tagName) && e.getBoundingClientRect().height > 40) e.style.setProperty('display', 'none', 'important'); } }).catch(() => {});
}
const scrollThrough = (page) => page.evaluate(async (step) => { const h = Math.min(document.body?.scrollHeight || 0, 14000); for (let y = 0; y < h; y += innerHeight * 0.8) { scrollTo(0, y); await new Promise((r) => setTimeout(r, step)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, step * 2)); }, testMap ? 30 : 140).catch(() => {});

async function open(ctx, url, { throttle = false } = {}) {
  const page = await ctx.newPage(); page.on('dialog', (d) => d.dismiss().catch(() => {}));
  let bytes = 0; const insecure = new Set(); page.on('requestfailed', () => {});
  page.on('request', (r) => { if (page.url().startsWith('https://') && r.url().startsWith('http://') && r.resourceType() !== 'document') insecure.add(r.url().slice(0, 120)); });
  const cdp = await ctx.newCDPSession(page).catch(() => null);
  if (cdp) { await cdp.send('Network.enable').catch(() => {}); cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength || 0; }); if (throttle && !testMap) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 85, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (3 * 1024 * 1024) / 8 }).catch(() => {}); }
  await page.addInitScript(() => { window.__lcp = 0; let loaded = 0; addEventListener('load', () => { loaded = performance.now(); }); try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!window.__lcp || !loaded || e.startTime < loaded + 800) window.__lcp = e.startTime; /* a later slide of a carousel is not loading time */ }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch { /* old page */ } });
  const t0 = Date.now(); const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
  await settle(page);
  const lcp = await page.evaluate(() => window.__lcp).catch(() => 0);
  return { page, status: res?.status() || 0, lcp: Math.round(lcp || 0), bytes: () => bytes, took: Date.now() - t0, insecure };
}

const RANK = {
  contact: /(contact|nous trouver|adresse|bereikbaarheid|kontakt)/i, booking: BOOK_WORDS, prices: /(tarif|prix|price|prijs|prijzen|prestation|soins|behandeling|treatments?)/i,
  menu: /(\bmenu|la carte|notre carte|\bkaart\b|\bcarte\b|speisekarte)/i, gallery: /(galerie|gallery|r[ée]alisation|portfolio|projet|project|realisatie|fotos?|photos?|nos travaux|our work|werken)/i,
  form: /(devis|offerte|quote|estimate|demande|aanvraag|contact)/i, hours: /(horaire|openingsuren|ouverture|contact|infos? pratiques?)/i, timetable: /(horaire|planning|schedule|rooster|cours|lessen|agenda)/i,
  services: /(services?|diensten|activit|sp[ée]cialit|wat we doen|prestations)/i, about: /(propos|about|over ons|qui sommes|[ée]quipe|team)/i,
};
export function pickPages(links, home, wants, limit = 5) {
  const root = rootDomain(home); const seen = new Set([strip(home)]); const out = [];
  function strip(u) { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/(index\.\w+)?$/, '')).toLowerCase() + (x.search || ''); } catch { return u; } }
  const inside = links.filter((l) => { try { const u = new URL(l.href); return /^https?:$/.test(u.protocol) && rootDomain(u.hostname) === root && !/\.(jpe?g|png|gif|webp|svg|zip|docx?|mp4|ics)$/i.test(u.pathname) && !/(login|wp-admin|logout|cart|panier|checkout|account)/i.test(u.pathname); } catch { return false; } });
  for (const want of [...new Set(['contact', ...wants, 'services', 'about', 'gallery'])]) {
    const l = inside.find((x) => !/\.pdf$/i.test(new URL(x.href).pathname) && !seen.has(strip(x.href)) && RANK[want]?.test(`${x.t} ${decodeURI_(new URL(x.href).pathname)}`));
    if (l) { seen.add(strip(l.href)); out.push({ url: l.href, want, label: l.t }); } if (out.length >= limit) break;
  }
  return { pages: out, inside: [...new Map(inside.map((l) => [strip(l.href), l])).values()] };
}
const decodeURI_ = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

const pathOf = (u) => { try { return new URL(u).pathname.replace(/\/(index\.\w+)?$/, '').toLowerCase(); } catch { return u; } };
/** Can a customer book online? yes | form | unclear | none. "none" is only said when nothing at all points to booking. */
export function bookingState(pages, missed = []) {
  let unclear = missed.includes('booking'); let form = false; let via = '';
  for (const p of pages) {
    if ((p.links || []).some((l) => l.shown && APP_LINK.test(hostOf(l.href)))) unclear = true; // booking through their own app
    const links = p.links || []; const ext = [...(p.frames || []), ...(p.scripts || []), ...links.map((l) => l.href)].find((u) => rootDomain(u) !== rootDomain(p.url) ? isBookingUrl(u) : BOOK_SCRIPT.test(new URL(u, p.url).pathname) && /\/plugins\//.test(u)); if (ext) return { state: 'yes', via: rootDomain(ext) === rootDomain(p.url) ? 'on the site' : hostOf(ext) };
    for (const f of p.forms || []) { if (/book|reserv|r%C3%A9serv|rdv|appointment|afspraak|amelia|bookly/i.test(f.sig) || (f.shown && f.date && f.n >= 2)) return { state: 'yes', via: 'form on the site' }; if (f.shown && f.n >= 2 && (f.area || f.mail)) form = true; }
    for (const l of links) {
      if (!l.shown || !BOOK_WORDS.test(l.t)) continue; if (/^(tel|mailto|sms):/i.test(l.raw) || /wa\.me|whatsapp/i.test(l.href)) { via ||= 'phone or message only'; continue; }
      const k = kindOfUrl(l.href); if (k === 'social') { via ||= 'social media only'; continue; } if (rootDomain(l.href) !== rootDomain(p.url)) return { state: 'yes', via: hostOf(l.href) };
      if (l.raw === '#' || /^javascript:/i.test(l.raw)) { unclear = true; continue; } // opens something this check cannot see into
      // The page behind the link was read: no calendar, form, button or unknown frame on it means booking really goes by phone.
      const target = pages.find((x) => pathOf(x.url) === pathOf(l.href)); if (!target || oddFrames(target).length || (target.forms || []).some((f) => f.n >= 1) || (target.buttons || []).some((b) => BOOK_WORDS.test(b))) unclear = true; else via ||= 'phone or message only';
    }
    if ((p.buttons || []).some((b) => BOOK_WORDS.test(b))) unclear = true;
  }
  return unclear ? { state: 'unclear', via: '' } : form ? { state: 'form', via } : { state: 'none', via };
}
/** Is there perhaps a form we cannot see: a popup, a frame of an unknown service, a page that did not load? */
export function formMaybe(pages, missed = []) {
  if (missed.some((m) => ['contact', 'form'].includes(m))) return true;
  return pages.some((p) => (p.buttons || []).some((b) => FORM_WORDS.test(b)) || [...(p.frames || []), ...(p.links || []).map((l) => l.href)].some((u) => FORM_HOST.test(hostOf(u)))
    || (p.links || []).some((l) => l.shown && FORM_WORDS.test(l.t) && (l.raw === '#' || /^javascript:/i.test(l.raw) || (/^https?:/.test(l.href) && rootDomain(l.href) !== rootDomain(p.url) && kindOfUrl(l.href) === 'own'))) || (['contact', 'form'].includes(p.want) && oddFrames(p).length > 0));
}

async function brokenLinks(inside, allowed) {
  const todo = inside.filter((l) => l.shown && l.t).slice(0, 14); const bad = [];
  await Promise.all([0, 1, 2].map(async (k) => {
    for (let i = k; i < todo.length; i += 3) {
      const u = todo[i].href; if (!allowed(new URL(u).pathname)) continue;
      try { const r = await request(u, { timeout: 12000, maxBytes: 2e4 }); if ([404, 410].includes(r.status)) { await sleep(testMap ? 5 : 1200); const again = await request(u, { timeout: 12000, maxBytes: 2e4 }); if ([404, 410].includes(again.status)) bad.push({ url: u, label: todo[i].t, status: r.status }); } } catch { /* only a clear 404 counts */ }
    }
  }));
  return bad;
}
async function newestUpdate(origin) {
  for (const f of ['/sitemap.xml', '/wp-sitemap.xml', '/sitemap_index.xml']) {
    try {
      let r = await request(origin + f, { timeout: 8000 }); if (r.status !== 200 || !/<(urlset|sitemapindex)/i.test(r.body)) continue; let body = r.body;
      const child = /<sitemapindex/i.test(body) ? [...body.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map((m) => m[1].trim()).filter((u) => rootDomain(u) === rootDomain(origin)).slice(0, 4) : [];
      for (const c of child) { try { body += (await request(c, { timeout: 8000 })).body; } catch { /* skip */ } }
      const d = [...body.matchAll(/<lastmod>\s*(\d{4}-\d{2}-\d{2})/gi)].map((m) => m[1]).sort(); return d.at(-1) || '';
    } catch { /* try the next name */ }
  }
  return '';
}

const LANG_LINK = /^(fr|fran[cç]ais|nl|nederlands)$/i;
/** Language of a link: by its text, or by a flag picture and its address. */
const langOfLink = (l) => { if (LANG_LINK.test(l.t)) return /^fr/i.test(l.t) ? 'fr' : 'nl'; if (l.t && (!l.img || l.t.length > 20)) return ''; const path = pathOf(l.href); if (/^\/(fr|francais|french|accueil)\b|[-_/](fr|francais|french)$/.test(path) || /\b(fr|france|french|francais)\b/i.test(l.img || '')) return 'fr'; return /^\/(nl|nederlands|dutch)\b|[-_/](nl|dutch)$/.test(path) || /\b(nl|netherlands|dutch|belgi)\b/i.test(l.img || '') ? 'nl' : ''; };
/** Opens the menu with one tap when its links are only made on demand, and returns the links that appear. */
async function tapMenu(page) {
  const before = page.url(); const ok = await page.evaluate((src) => { const re = new RegExp(src, 'i'); const b = [...document.querySelectorAll('button,[role=button],[aria-expanded],a[href="#"]')].find((e) => { const r = e.getBoundingClientRect(); return r.width > 10 && r.top < 260 && re.test(`${e.innerText || ''} ${e.getAttribute('aria-label') || ''} ${e.title || ''} ${e.className?.baseVal ?? e.className} ${e.id}`); }); if (!b) return false; b.click(); return true; }, MENU_BUTTON.source).catch(() => false);
  if (!ok) return null; await sleep(testMap ? 100 : 1200); if (page.url() !== before) return []; return (await page.evaluate(pageProbe).catch(() => null))?.links || [];
}
async function doAudit(url, { id, wants = [] }, ctxs) {
  const b = await getBrowser(); const shots = {};
  const mk = async (o) => { const c = await b.newContext({ ...o, ignoreHTTPSErrors: true, locale: 'fr-BE', acceptDownloads: false, serviceWorkers: 'block' }); ctxs.push(c); if (!testMap) await c.route(PRIVATE, (r) => r.abort()); await c.addInitScript(() => { window.open = () => null; }); /* no popups */ c.setDefaultTimeout(20000); return c; };
  const save = async (p, name, opt = {}) => { const f = `${id}-${name}.jpg`; await p.screenshot({ path: path.join(SHOTS, f), type: 'jpeg', quality: 68, animations: 'disabled', timeout: 15000, ...opt }).then(() => { shots[name] = f; }).catch(() => {}); };
  const ctx = await mk(PHONE); let h = await open(ctx, url, { throttle: true }); let { page } = h;
  if (CHALLENGE.test(await page.title().catch(() => '')) || [401, 403, 429].includes(h.status)) return { state: 'blocked', why: `the site refuses automated visits (${h.status})` };
  if (h.status >= 500) return { state: 'unsure', why: `the site answered ${h.status} in the browser` };
  await cookies(page); let phone = await page.evaluate(pageProbe);
  // A front page that only asks for a language is not the site. Choose French, then Dutch.
  if (phone.words < 60) { const ls = phone.links.filter((x) => (x.shown || x.img) && langOfLink(x) && /^https?:/.test(x.href) && rootDomain(x.href) === rootDomain(phone.url)); const l = ls.find((x) => langOfLink(x) === 'fr') || ls[0]; if (l && l.href.split('#')[0] !== phone.url.split('#')[0]) { const next = await open(ctx, l.href, { throttle: true }).catch(() => null); if (next && next.status < 400) { await page.close(); h = next; page = h.page; await cookies(page); } } }
  await save(page, 'phone'); await scrollThrough(page); await settle(page);
  phone = await page.evaluate(pageProbe); phone.lcp = h.lcp; phone.bytes = h.bytes(); phone.status = h.status; const finalUrl = page.url();
  if (/[?&]clickcease=block/i.test(finalUrl)) return { state: 'blocked', why: 'the site refuses automated visits' };
  if (!/^https?:/.test(finalUrl)) return { state: 'unsure', why: 'the page did not open in the browser' };
  const total = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 844); const width = await page.evaluate(() => document.documentElement.clientWidth).catch(() => 390);
  await save(page, 'phonelong', { fullPage: true, clip: { x: 0, y: 0, width: Math.min(width, 1200), height: Math.min(total, width > 600 ? 9000 : 5200) }, scale: 'css', quality: 60 });

  // Desktop before the inner pages: many phone menus only create their links when you tap them.
  const dctx = await mk(DESK); const d = await open(dctx, finalUrl); await cookies(d.page); await save(d.page, 'desktop'); await scrollThrough(d.page); const desktop = await d.page.evaluate(pageProbe);
  const frameText = Math.max(phone.words, desktop.words) < 5 ? await frameWords(d.page) : ''; // an empty page can hold another one, often the registrar's
  const homeLinks = [...phone.links, ...desktop.links];
  const pageCount = () => new Set(homeLinks.filter((l) => /^https?:/.test(l.href) && rootDomain(l.href) === rootDomain(finalUrl)).map((l) => pathOf(l.href))).size; let menuShut = false;
  if (pageCount() < 3) { const more = await tapMenu(page); homeLinks.push(...(more || [])); menuShut = !!more && pageCount() < 2 && !homeLinks.some((l) => /^#\w/.test(l.raw)); }
  const allowed = await robotsFor(new URL(finalUrl).origin); const { pages, inside } = pickPages(homeLinks, finalUrl, wants); const inner = []; const missed = menuShut ? ['booking', 'contact', 'form', 'hours', 'prices', 'menu', 'gallery'] : [];
  for (const p of pages) {
    if (!allowed(new URL(p.url).pathname)) { missed.push(p.want); continue; }
    try { const r = await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 22000 }); const st = r?.status() || 200; await settle(page); if (st < 400) { await scrollThrough(page); inner.push({ ...(await page.evaluate(pageProbe)), want: p.want, label: p.label }); } else if (![404, 410].includes(st)) missed.push(p.want); } catch { missed.push(p.want); }
  }
  const menuPdf = homeLinks.concat(...inner.map((p) => p.links)).find((l) => /\.pdf($|\?)/i.test(l.href) && RANK.menu.test(l.t + ' ' + l.href))?.href || '';
  const [maybeBroken, updated] = await Promise.all([brokenLinks([...new Map(inside.filter((l) => l.shown && l.t).map((l) => [l.href, l])).values()], allowed), newestUpdate(new URL(finalUrl).origin)]);
  // A dead link is only reported when the real browser gets the error page too.
  const broken = []; for (const l of maybeBroken.sort((a, b) => KEY_WORDS.test(b.label) - KEY_WORDS.test(a.label)).slice(0, 5)) { const r = await d.page.goto(l.url, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => null); if (r && [404, 410].includes(r.status())) broken.push({ ...l, key: KEY_WORDS.test(l.label) }); }
  let httpOnly = false; let noRedirect = false; const u = new URL(finalUrl);
  if (u.protocol === 'http:') httpOnly = true; else { try { const r = await request(`http://${u.hostname}/`, { timeout: 10000, maxBytes: 5000 }); noRedirect = r.status === 200 && r.finalUrl.startsWith('http://'); } catch { /* port 80 closed is fine */ } }
  const all = [phone, ...inner, desktop]; const loads = all.flatMap((p) => [...(p.scripts || []), ...(p.frames || [])]).join(' '); const light = (p) => { const { links, scripts, frames, text, ...rest } = p; return rest; };
  return { state: 'ok', finalUrl, shots, frameText, facts: {
    finalUrl, httpOnly, noRedirect, brokenLinks: broken, updated, menuPdf, booking: bookingState(all, missed), formMaybe: formMaybe(all, missed), missed, pagesRead: 1 + inner.length, chat: CHAT.exec(loads)?.[0].toLowerCase() || '', waMaybe: WA_WIDGET.test(loads),
    phone: light(phone), desktop: light(desktop), inner: inner.map((p) => ({ ...light(p), want: p.want })),
  }, text: all.map((p) => `${p.title} ${p.text}`).join(' ').slice(0, 60000), html: all.flatMap((p) => p.tel.map((t) => `tel:${t} `)).join(''), has: { menu: inner.some((p) => p.want === 'menu') || missed.includes('menu') || RANK.menu.test(homeLinks.map((l) => l.t).join(' | ')), gallery: inner.some((p) => p.want === 'gallery') || missed.includes('gallery') || homeLinks.some((l) => RANK.gallery.test(l.t)), timetable: homeLinks.some((l) => RANK.timetable.test(l.t)) } };
}
const shut = (ctxs) => Promise.all(ctxs.map((c) => withTimeout(c.close(), 8000).catch(() => {})));

export async function audit(url, opt) {
  for (let i = 0; ; i++) {
    const ctxs = []; // kept outside, so a frozen page is closed even when it never answers
    try { return await withTimeout(doAudit(url, opt, ctxs), testMap ? 45000 : 120000, 'the visit took too long'); } catch (e) {
      if (/could not start/.test(e.message)) throw e; const slow = /took too long/.test(e.message); if (slow || i >= 1) return { state: 'unsure', why: slow ? 'the page freezes or is extremely slow' : `the visit failed (${String(e.message).split('\n')[0].slice(0, 120)})` };
    } finally { await shut(ctxs); }
    await sleep(testMap ? 20 : 2000);
  }
}
/** Last check before saying a site is down: does a real browser get in? */
export async function opensInBrowser(url) {
  const ctxs = []; try { return await withTimeout((async () => { const c = await (await getBrowser()).newContext({ ...DESK, ignoreHTTPSErrors: true, serviceWorkers: 'block' }); ctxs.push(c); if (!testMap) await c.route(PRIVATE, (r) => r.abort()); const p = await c.newPage(); for (let i = 0; i < 2; i++) { const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => null); if (r && r.status() < 400 && /^https?:/.test(p.url())) return p.url(); await sleep(testMap ? 20 : 8000); } return null; })(), 75000); } catch (e) { if (/could not start/.test(e.message)) throw e; return null; } finally { await shut(ctxs); }
}
export const removeShots = (id) => { for (const n of ['phone', 'phonelong', 'desktop']) fs.rmSync(path.join(SHOTS, `${id}-${n}.jpg`), { force: true }); };
