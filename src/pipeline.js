// The run: collect businesses, find their site, visit it, decide, stop when enough good leads are in.
import * as db from './db.js';
import { loadConfig, AREAS } from './config.js';
import { SECTOR, CHAINS, classify } from './sectors.js';
import { clean, dropChains, kindOfUrl, sectorByName, BUILDER } from './sources/common.js';
import * as overture from './sources/overture.js';
import * as osm from './sources/osm.js';
import { findSite, identity, looksParked, onBobex, SOCIAL } from './website.js';
import { bobexFinding, decideTrade, kindOf, rankTrade, reachFindings, siteProblems, staffOf, TRADE_SECTORS } from './trades.js';
import { findOwner } from './people.js';
import { audit, closeBrowser, getBrowser, opensInBrowser } from './audit/audit.js';
import { decide, findings, goods, rank, SITE_CASES } from './score.js';
import { judge, visionFindings } from './vision.js';
import { online, testMap } from './net.js';
import { ascii, hostOf, langOf, parseEmail, parsePhone, pool, rootDomain } from './util.js';

export const state = { running: false, mode: 'websites', stopping: false, phase: '', done: 0, total: 0, leads: 0, look: 0, fine: 0, out: 0, retry: 0, kept: 0, lines: [], startedAt: null, current: [], error: null };
export const say = (m) => { state.lines.push({ at: db.now(), m }); if (state.lines.length > 200) state.lines.shift(); if (process.env.FINDER_VERBOSE) console.log(m); };
const DAY = 86400000;

export function ingest(raws, { area, cfg, strict = true }) {
  const skip = {}; const good = [];
  for (const raw of raws) { const r = clean(raw, { area, cfg, strict }); if (r.skip) skip[r.skip] = (skip[r.skip] || 0) + 1; else good.push(r.biz); }
  const kept = strict ? dropChains(good) : good; if (kept.length < good.length) skip.chain = (skip.chain || 0) + good.length - kept.length;
  let added = 0; let merged = 0; db.tx(() => { for (const b of kept) { if (db.isNever(b)) { skip['on the never-call list'] = (skip['on the never-call list'] || 0) + 1; continue; } if (db.upsert(b) === 'added') added++; else merged++; } });
  return { added, merged, skip };
}
const RULES = 2; // raise this when checks change: waiting businesses are sorted again and earlier judgements are redone
export function applyRules() {
  if ((db.kv.get('rules') || 0) >= RULES) return 0; let n = 0;
  db.tx(() => {
    for (const r of db.all("SELECT id,category FROM biz WHERE stage='new' AND source='overture'")) { const c = classify([r.category]); if (c.skip) db.run("UPDATE biz SET stage='out', verdict='out', checked_at=?, note=? WHERE id=?", db.now(), `Left out: ${c.skip}`, r.id); }
    for (const r of db.all("SELECT id,name,sector,category FROM biz WHERE stage IN ('new','lead','look') AND status='none' AND category IS NOT NULL")) { const s = sectorByName(r.name, r.sector, r.category); if (s && s !== r.sector) db.run('UPDATE biz SET sector=? WHERE id=?', s, r.id); }
    // Judged by the old checks and never touched by Igor. A "fine" is only redone when the new checks could change it.
    for (const r of db.all("SELECT id,stage,facts FROM biz WHERE status='none' AND touched_at IS NULL AND stage IN ('lead','look','fine') AND (facts IS NOT NULL OR note LIKE 'Possible website%')")) {
      if (r.stage === 'fine') { let f = {}; try { f = JSON.parse(r.facts) || {}; } catch { /* old record */ } if (!f.brokenLinks?.length && !(f.phone?.smallShare > 0.55)) continue; }
      db.run('UPDATE biz SET prio=1 WHERE id=?', r.id); n++;
    }
    db.kv.set('rules', RULES);
  });
  return n;
}
/** Leads without a working website that never got a web search, or only the older and weaker one, are verified in the next run. q: 3 marks the current search. */
export function searchOld(cfg) {
  if (!cfg.keys.firecrawl) return 0;
  return Number(db.run(`UPDATE biz SET prio=1 WHERE status='none' AND touched_at IS NULL AND stage='lead' AND reason IN ('none','social','dead','parked','building') AND findings NOT LIKE '%"q":3%'`).changes);
}
async function collect(cfg, mode) {
  const main = cfg.skipSectors.join() + '|' + cfg.onlySectors.join(); if (mode === 'trades') cfg = { ...cfg, skipSectors: [], onlySectors: TRADE_SECTORS };
  const sectors = cfg.skipSectors.join() + '|' + cfg.onlySectors.join();
  for (const area of cfg.areas) {
    // The Trades list only downloads what the Websites list has not brought in already.
    if (mode === 'trades') { const w = db.kv.get(`loaded:${area}`); if (w?.sectors === '|' && main === '|' && !Array.isArray(w.from) && ['Overture Maps', 'OpenStreetMap'].every((k) => w.from?.[k] && Date.now() - Date.parse(w.from[k]) < 30 * DAY)) continue; }
    const key = mode === 'trades' ? `loaded:trades:${area}` : `loaded:${area}`; let last = db.kv.get(key) || {}; if (Array.isArray(last.from)) last = { sectors: last.sectors, from: Object.fromEntries(last.from.map((k) => [k, last.at])) }; // older format
    if (last.sectors !== sectors) last = { sectors, from: {} };
    for (const [label, job] of [['Overture Maps', async () => ingest(overture.read(await overture.download(area, { log: say })), { area, cfg })], ['OpenStreetMap', async () => ingest((await osm.download(area, { log: say })).map(osm.toRaw), { area, cfg })]]) {
      if (state.stopping) return; const at = last.from[label]; if (at && Date.now() - Date.parse(at) < 30 * DAY) continue; // each source once a month
      state.phase = `Collecting businesses: ${AREAS[area].label}`;
      try { const r = await job(); last.from[label] = db.now(); say(`${label}: ${r.added} new businesses, ${r.merged} already known. Left out: ${Object.entries(r.skip).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}.`); } catch (e) { say(`${label} could not be read: ${e.message}. Carrying on without it, next search tries again.`); }
      db.kv.set(key, last);
    }
  }
}

/** Next businesses to check. Your own lists first, then a mix of sectors so one trade never fills the day. */
export function nextUp(n, cfg) {
  const t = new Date(Date.now() - cfg.recheckFineAfterDays * DAY).toISOString(); const soon = new Date(Date.now() - 3 * DAY).toISOString();
  const rows = db.all(`SELECT id,sector,phone_kind,listed_site,confidence,source,tries,hours,socials,prio FROM biz WHERE prio=1 OR (status='none' AND (stage='new' OR (stage='retry' AND checked_at<?) OR (stage='fine' AND checked_at<?)))`, soon, t).filter((r) => r.prio || (!cfg.skipSectors.includes(r.sector) && (!cfg.onlySectors.length || cfg.onlySectors.includes(r.sector))) || /list|old finder/.test(r.source));
  const taste = {}; for (const r of db.all(`SELECT sector, SUM(status IN ('video','won','later')) pos, SUM(status IN ('skip','no')) neg FROM biz GROUP BY sector`)) taste[r.sector] = (r.pos + 2) / (r.pos + r.neg + 3);
  for (const r of rows) r.w = (r.prio ? 1000 : 0) + (/list|old finder/.test(r.source) ? 100 : 0) + (r.confidence || 0.5) * 3 + (r.phone_kind === 'mobile' ? 1.2 : r.phone_kind ? 1 : 0) + (r.listed_site ? 0 : 0.5) + (r.hours ? 0.3 : 0) + (r.socials !== '[]' ? 0.4 : 0) + (taste[r.sector] ?? 0.67) * 2 - r.tries + (parseInt(r.id.slice(0, 4), 16) / 65535) * 0.8;
  rows.sort((a, b) => b.w - a.w); const own = rows.filter((r) => r.w > 50); const lanes = new Map(); for (const r of rows) if (r.w <= 50) { if (!lanes.has(r.sector)) lanes.set(r.sector, []); lanes.get(r.sector).push(r); }
  const out = own.slice(0, n); const ls = [...lanes.values()]; for (let i = 0; out.length < n && ls.some((l) => i < l.length); i++) for (const l of ls) if (l[i] && out.length < n) out.push(l[i]);
  return out.map((r) => r.id);
}

let searches = 0; let searchOff = false; let ai = 0; let aiOff = false;
// Asked fresh before every negative verdict: when the Wi-Fi drops, every site looks dead within a second.
const searching = (cfg) => ({ keys: cfg.keys, search: !searchOff && searches < cfg.maxSearchesPerRun, onWarn: (m) => { searchOff = true; say(`Web search switched off for this run: ${m}`); } });
/** The listed address turned out to be empty in the browser: is there another site? Otherwise at least who still mentions them. */
async function lookElsewhere(b, site, cfg) {
  if (site.searched) return null; const here = hostOf(site.url); const o = await findSite({ ...b, listed_site: null, email: null, socials: [] }, { ...searching(cfg), not: here });
  if (['live', 'badcert'].includes(o.state)) return o; searches += o.asks || 0; Object.assign(site, { searched: o.searched, trace: o.trace, maybe: o.maybe }); return null;
}
let asking = null; const netOk = () => (asking ||= online().finally(() => { asking = null; }));

/** Sorts new arrivals into trades. Quick: only looks at businesses it has not sorted yet. */
export function sortTrades() {
  const rows = db.all(`SELECT id,name,sector,category FROM biz WHERE t_kind IS NULL AND sector IN (${TRADE_SECTORS.map((x) => `'${x}'`).join()}) AND NOT (stage='out' AND note LIKE 'Left out:%')`);
  db.tx(() => { for (const r of rows) db.run("UPDATE biz SET t_kind=?, t_stage=COALESCE(t_stage,'new') WHERE id=?", kindOf(r), r.id); }); return rows.length;
}
export function nextTrades(n, cfg) {
  const t = new Date(Date.now() - cfg.recheckFineAfterDays * DAY).toISOString(); const soon = new Date(Date.now() - 3 * DAY).toISOString(); const kinds = cfg.trades.kinds; const areas = new Set(cfg.areas);
  const rows = db.all(`SELECT id,area,t_kind,phone_kind,listed_site,confidence,source,t_tries,hours,socials,t_prio FROM biz WHERE t_kind<>'' AND (t_prio=1 OR (status='none' AND (t_stage='new' OR (t_stage='retry' AND t_checked_at<?) OR (t_stage='fine' AND t_checked_at<?))))`, soon, t).filter((r) => r.t_prio || ((!kinds.length || kinds.includes(r.t_kind)) && (!r.area || areas.has(r.area))));
  // The agreed profile first: a mobile number, good evidence they are in business, one of the five main trades.
  for (const r of rows) r.w = (r.t_prio ? 1000 : 0) + (/list/.test(r.source) ? 100 : 0) + (r.confidence || 0.5) * 3 + (r.phone_kind === 'mobile' ? 3 : r.phone_kind === 'landline' ? 1 : -3) + (['roofer', 'plumber', 'heating', 'electrician', 'renovation'].includes(r.t_kind) ? 0.6 : 0) + (r.hours ? 0.3 : 0) + (r.socials !== '[]' ? 0.5 : 0) - (r.t_tries || 0) + (parseInt(r.id.slice(0, 4), 16) / 65535) * 0.8;
  rows.sort((a, b) => b.w - a.w); const own = rows.filter((r) => r.w > 50); const lanes = new Map(); for (const r of rows) if (r.w <= 50) { if (!lanes.has(r.t_kind)) lanes.set(r.t_kind, []); lanes.get(r.t_kind).push(r); }
  const out = own.slice(0, n); const ls = [...lanes.values()]; for (let i = 0; out.length < n && ls.some((l) => i < l.length); i++) for (const l of ls) if (l[i] && out.length < n) out.push(l[i]);
  return out.map((r) => r.id);
}
const T_RULES = 4; // the same for the Trades list
export function applyTradeRules() {
  if ((db.kv.get('trade rules') || 0) >= T_RULES) return 0; let n = 0;
  db.tx(() => {
    for (const r of db.all("SELECT id,name,sector,category,t_kind,t_stage,t_note,owner_from FROM biz WHERE t_kind<>'' AND status='none'")) {
      const k = kindOf(r); if (k !== r.t_kind) db.run(`UPDATE biz SET t_kind=?${k ? '' : ", t_stage='out', t_prio=0, t_note='Not a building trade'"} WHERE id=?`, k, r.id);
      if (k && (['lead', 'look'].includes(r.t_stage) || (r.t_stage === 'fine' && r.owner_from === 'their website') || (r.t_stage === 'out' && /^Sells products/.test(r.t_note || '')))) { db.run('UPDATE biz SET t_prio=1 WHERE id=?', r.id); n++; }
    }
    db.kv.set('trade rules', T_RULES);
  });
  return n;
}
export const searchOldTrades = (cfg) => (cfg.keys.firecrawl ? Number(db.run(`UPDATE biz SET t_prio=1 WHERE status='none' AND t_stage='lead' AND t_reason IN ('none','social','dead','parked','building') AND t_findings NOT LIKE '%"q":3%'`).changes) : 0);

const WASHES = /(lavage|nettoyage) (de |des |à )?(vitres|vitrages)|laveur de vitres|glazenwass|ramen wassen/i;
/** The Trades check: the same visit, judged on what happens to a customer when the boss cannot pick up. Writes only its own columns. */
export async function checkTrade(id, cfg, given = null) {
  const b = db.biz(id); if (!b) return 'out'; const s = SECTOR[b.sector] || SECTOR.trade; const at = db.now(); let site = null;
  const finish = (stage, patch) => { db.update(id, { ...(site?.listEmail && b.email ? { email: null } : {}), t_stage: stage, t_checked_at: at, t_prio: 0, t_note: '', ...(stage === 'out' ? { t_findings: [] } : {}), ...patch, ...(stage === 'lead' && !b.t_lead_at ? { t_lead_at: at } : {}) }); return stage; };
  if (db.isNever(b)) return finish('out', { t_note: 'On your never-call list' });
  site = given || await findSite(b, searching(cfg));
  searches += site.asks || 0;
  if (!['live', 'badcert'].includes(site.state) && !(await netOk())) throw Object.assign(new Error('No internet connection'), { offline: true });
  if (site.state === 'dead' && !/no longer exists|not a valid/.test(site.why || '')) { const open = await opensInBrowser(site.url); if (open) site = { ...site, state: 'live', url: open }; }
  const twin = (p, root) => (p && db.get(`SELECT name FROM biz WHERE phone=? AND id<>? AND (t_stage='lead' OR status<>'none')`, p, id)) || (root && db.get(`SELECT name FROM biz WHERE t_site LIKE ? AND id<>? AND (t_stage='lead' OR status<>'none')`, `%//%${root}/%`, id));
  // A name read on their site is read again: the site is the source, and an earlier reading may have been wrong.
  const owner = (text) => { if (b.owner && !(text && b.owner_from === 'their website')) return {}; const o = findOwner(b, text); return o ? { owner: o.name, owner_from: o.from } : b.owner ? { owner: null, owner_from: null } : {}; };
  // Only for real leads, and only while there are searches left: is this one paying for requests?
  const bobex = async () => { if (b.t_bobex != null) return b.t_bobex; if (!cfg.keys.firecrawl || searchOff || searches >= cfg.maxSearchesPerRun * 0.7) return null; searches++; try { return (await onBobex(b, cfg.keys.firecrawl)) || ''; } catch (e) { searchOff = true; say(`Web search switched off for this run: ${e.message}`); return null; } };
  const deliver = async (nb, stage, reach, siteList, offer, f, patch) => {
    if (!nb.phone) return finish('out', { ...patch, t_note: 'No phone number to call' });
    const d = twin(nb.phone, null); if (d) return finish('out', { ...patch, t_note: `Same phone number as ${d.name}` });
    const paid = stage === 'fine' ? null : await bobex(); if (paid) reach = [...reach, bobexFinding(paid)];
    const v = decideTrade(reach, offer, f); const list = [...reach, ...siteList].sort((x, y) => y.level - x.level || y.points - x.points);
    const end = stage || (v.verdict === 'call' ? 'lead' : v.verdict); return finish(end, { ...patch, ...(paid == null ? {} : { t_bobex: paid }), t_offer: offer, t_need: v.need, t_score: Math.max(0, rankTrade(nb, v.need) - (patch.t_sure === 'check' ? 10 : 0)), t_findings: list });
  };
  const missing = () => {
    const c = SITE_CASES[site.state]; const had = ['dead', 'parked'].includes(site.state); const lost = site.searched && site.trace === '';
    // A site that is gone and nobody who mentions them any more: they may have stopped. That is a look on Google first, not a call.
    const gone = had && lost && !site.maybe; const sure = site.searched && !site.maybe && !lost && !(had && !SOCIAL.test(hostOf(site.trace || 'x.x'))) ? 'sure' : 'check';
    const note = [site.maybe ? `Possible website, look first: ${site.maybe}` : '', site.why && site.state !== 'social' ? `${hostOf(site.url)}: ${site.why}` : '', gone ? 'A web search finds no trace of them either, so they may have stopped. Look at the Google profile before you call' : lost ? 'A web search finds no trace of them. Check that they still exist' : had && !site.trace ? 'They may have a new address' : had ? (SOCIAL.test(hostOf(site.trace)) ? `They are still on ${/insta/.test(site.trace) ? 'Instagram' : 'Facebook'}: ${site.trace}` : `${b.socials?.[0] ? `They have a page: ${b.socials[0]}. Also found on ${hostOf(site.trace)}` : `Not found on Facebook or Instagram, only on ${hostOf(site.trace)}`}. Look at the Google profile to see if they are still active`) : ''].filter(Boolean).join('. ');
    return deliver(b, gone ? 'look' : 'lead', reachFindings(b, null), [{ id: site.state, searched: !!site.searched, q: site.searched ? 3 : 1, group: 'site', level: 3, points: 40, title: c.title, seen: note || (site.searched ? 'Checked the listing, likely web addresses and a web search' : 'Checked the listing and the likely web addresses'), say: { fr: c.fr, nl: c.nl, en: c.en } }], 'both', null, { t_reason: site.state, t_sure: sure, t_site: site.url || null, t_good: [], t_facts: null, t_shots: {}, t_note: note, ...owner('') });
  };
  if (SITE_CASES[site.state]) return missing();
  const unsure = (why) => ((b.t_tries || 0) >= 2 ? finish('look', { t_reason: 'unsure', t_site: site.url, t_need: 40, t_score: rankTrade(b, 40), t_note: `${why}, three times on different days. Open it yourself.`, t_findings: [] }) : finish('retry', { t_tries: (b.t_tries || 0) + 1, t_reason: 'unsure', t_note: why }));
  const blocked = (why) => finish('look', { t_reason: 'blocked', t_site: site.url, t_need: 35, t_score: rankTrade(b, 35), t_note: `${why}. Open it yourself.`, t_findings: [] });
  if (site.state === 'unsure') return unsure(site.why); if (site.state === 'blocked') return blocked(site.why);
  const root = kindOfUrl(site.url) === 'own' ? rootDomain(site.url) : null; const d = twin(null, root); if (d) return finish('out', { t_site: site.url, t_note: `Same website as ${d.name}` });
  const a = await audit(site.url, { id, wants: ['form', 'gallery', 'booking'] });
  if (a.state === 'blocked') return blocked(a.why);
  if (a.state !== 'ok') { if (!(await netOk())) throw Object.assign(new Error('No internet connection'), { offline: true }); return unsure(a.why); }
  if (['social', 'platform'].includes(kindOfUrl(a.finalUrl))) { Object.assign(site, { state: 'social', url: a.finalUrl }); return missing(); }
  const f = a.facts; const pages = [f.phone, ...f.inner, f.desktop]; const contact = {};
  if (!b.phone) for (const t of pages.flatMap((p) => [...p.tel, ...p.phoneText])) { const p = parsePhone(t); if (p && p.kind !== 'foreign') { Object.assign(contact, { phone: p.e164, phone_kind: p.kind, phone_show: p.display }); break; } }
  if (!b.email) { const ms = pages.flatMap((p) => [...p.mailto, ...p.emails]).map(parseEmail).filter(Boolean); const m = ms.find((x) => x.domain === root) || ms.find((x) => x.role) || ms[0]; if (m) contact.email = m.email; }
  if (Math.max(f.phone.words, f.desktop.words) < 200 && looksParked(f.desktop.title, f.desktop.words ? a.text.slice(0, 2400) : a.frameText || '')) { Object.assign(site, { state: 'parked', why: 'the address shows a parked, expired or default page' }); const other = await lookElsewhere(b, site, cfg); return other ? checkTrade(id, cfg, other) : missing(); }
  const nb = { ...b, ...contact }; const mine = site.how === 'listed' || site.how === 'email domain' ? identity(b, { title: f.desktop.title, text: a.text, html: a.html }) : 'yes';
  const base = { ...contact, t_site: a.finalUrl, t_reason: 'site', t_shots: a.shots, t_facts: { pagesRead: f.pagesRead, updated: f.updated, desktop: { lang: f.desktop.lang, langs: f.desktop.langs, old: { builder: f.desktop.old?.builder } } }, t_sure: 'sure', t_good: goods(f), ...(mine === 'no' ? {} : owner(a.text)) };
  if (pages.some((p) => p.cart)) return finish('out', { ...base, t_note: 'Sells products online, so more a shop than a trade' });
  if (CHAINS.test(ascii(f.desktop.title).toLowerCase()) && !CHAINS.test(ascii(b.name).toLowerCase())) return finish('out', { ...base, t_note: `The site belongs to a chain (${f.desktop.title.slice(0, 60)})` });
  if (WASHES.test(a.text) && !/ch[âa]ssis|volets|vitrier|rolluik|ramen en deuren|menuiserie/i.test(a.text)) return finish('out', { ...base, t_note: 'Cleans windows, does not fit them' });
  if (Math.max(f.phone.words, f.desktop.words) < 5) return finish('look', { ...base, t_sure: 'check', t_need: 40, t_score: rankTrade(nb, 40), t_offer: 'both', t_findings: [], t_note: 'The page opens empty here. Open it yourself: if it is empty for you too, they have no working site.' });
  const staff = staffOf(a.text); if (staff > 30) return finish('out', { ...base, t_note: `Too big: their site says ${staff} people. Somebody answers the phone there` });
  const extra = { certWhy: site.probe?.certWhy || null, builder: BUILDER.test(hostOf(a.finalUrl)) ? hostOf(a.finalUrl) : null, has: a.has, category: b.category };
  const all = findings(f, b.sector, extra); let bad = siteProblems(all); let v = decide(bad); let note = '';
  if (cfg.keys.anthropic && !aiOff && ai < cfg.ai.maxPerRun && v.verdict !== 'call' && a.shots.phone && a.shots.desktop) {
    ai++; try { const r = await judge(b, s, a.shots, { key: cfg.keys.anthropic, model: cfg.ai.model }); if (r) { bad = [...bad, ...visionFindings(r)].sort((x, y) => y.level - x.level || y.points - x.points); v = decide(bad); note = `AI look: modern ${r.modern}/10, clear ${r.clear}/10`; } } catch (e) { if (/ (400|401|403|404) ?/.test(e.message + ' ')) aiOff = true; say(`AI look skipped: ${e.message}`); }
  }
  // One simple question decides the offer: does the site need replacing, or only something behind it?
  const offer = v.verdict === 'call' ? 'both' : 'system'; const hasForm = pages.some((p) => p.forms.some((x) => x.n >= 2 && (x.area || x.mail))) || pages.some((p) => /typeform|jotform|forms\.gle|docs\.google\.com\/forms|hsforms|tally\.so|cognito/i.test((p.frames || []).join(' '))) || ['yes', 'unclear'].includes(f.booking.state);
  const reach = reachFindings(nb, f, a.text, hasForm); base.t_good = [...decideTrade(reach, offer, f).already, ...base.t_good];
  if (mine === 'no') return deliver(nb, 'look', reach, offer === 'both' ? bad : [], offer, f, { ...base, t_sure: 'check', t_note: 'The name and phone number were not found on this site. It may belong to someone else.' });
  return deliver(nb, null, reach, offer === 'both' ? bad : [], offer, f, { ...base, t_note: note });
}

/** Checks one business from start to finish and stores the result. */
export async function checkOne(id, cfg, given = null) {
  const b = db.biz(id); if (!b) return 'out'; const s = SECTOR[b.sector] || SECTOR.other; const at = db.now();
  const finish = (stage, patch) => { db.update(id, { stage, checked_at: at, prio: 0, ...patch, ...(stage === 'lead' && !b.lead_at ? { lead_at: at } : {}) }); return stage; };
  if (db.isNever(b)) return finish('out', { verdict: 'out', note: 'On your never-call list' });
  let site = given || await findSite(b, searching(cfg));
  searches += site.asks || 0;
  if (!['live', 'badcert'].includes(site.state) && !(await netOk())) throw Object.assign(new Error('No internet connection'), { offline: true });
  // "Your site does not open" is a strong thing to say. A real browser gets the last word.
  if (site.state === 'dead' && !/no longer exists|not a valid/.test(site.why || '')) { const open = await opensInBrowser(site.url); if (open) site = { ...site, state: 'live', url: open }; }
  const twin = (p, root) => (p && db.get(`SELECT name FROM biz WHERE phone=? AND id<>? AND (stage='lead' OR status<>'none')`, p, id)) || (root && db.get(`SELECT name FROM biz WHERE site_root=? AND id<>? AND (stage='lead' OR status<>'none')`, root, id));

  const missing = () => {
    if (!b.phone && !b.email) return finish('out', { verdict: 'out', reason: site.state, note: 'No phone or email to reach them' });
    const d = twin(b.phone, null); if (d) return finish('out', { verdict: 'out', note: `Same phone number as ${d.name}` });
    const c = SITE_CASES[site.state]; const sure = site.searched && !site.maybe ? 'sure' : 'check';
    const note = [site.maybe ? `Possible website, look first: ${site.maybe}` : '', site.why && site.state !== 'social' ? `${hostOf(site.url)}: ${site.why}` : '', site.state === 'social' && site.why ? site.why : ''].filter(Boolean).join('. ');
    return finish('lead', { verdict: 'call', reason: site.state, site: site.url || null, need: c.need, score: Math.max(0, rank(b, c.need) - (sure === 'check' && ['none', 'social'].includes(site.state) ? 14 : 0)), sure, findings: [{ id: site.state, searched: !!site.searched, q: site.searched ? 3 : 1, group: 'site', level: 3, points: c.need, title: c.title, seen: note || (site.searched ? 'Checked the listing, likely web addresses and a web search' : 'Checked the listing and the likely web addresses'), say: { fr: c.fr, nl: c.nl, en: c.en } }], good: [], facts: null, shots: {}, note });
  };
  if (SITE_CASES[site.state]) return missing();
  if (site.state === 'unsure') return b.tries >= 2 ? finish('look', { verdict: 'look', reason: 'unsure', site: site.url, need: 40, score: rank(b, 40), note: `${site.why}, three times on different days. Open it yourself.`, findings: [] }) : finish('retry', { tries: b.tries + 1, reason: 'unsure', note: site.why });
  if (site.state === 'blocked') return finish('look', { verdict: 'look', reason: 'blocked', site: site.url, need: 35, score: rank(b, 35), note: `${site.why}. Open it yourself.`, findings: [] });

  const root = kindOfUrl(site.url) === 'own' ? rootDomain(site.url) : null; const d = twin(null, root); if (d) return finish('out', { verdict: 'out', site: site.url, note: `Same website as ${d.name}` });
  const a = await audit(site.url, { id, wants: s.wants });
  if (a.state === 'blocked') return finish('look', { verdict: 'look', reason: 'blocked', site: site.url, need: 35, score: rank(b, 35), note: `${a.why}. Open it yourself.`, findings: [] });
  if (a.state !== 'ok') { if (!(await netOk())) throw Object.assign(new Error('No internet connection'), { offline: true }); return b.tries >= 2 ? finish('look', { verdict: 'look', reason: 'unsure', site: site.url, need: 40, score: rank(b, 40), note: `${a.why}. Open it yourself.`, findings: [] }) : finish('retry', { tries: b.tries + 1, reason: 'unsure', note: a.why }); }
  if (['social', 'platform'].includes(kindOfUrl(a.finalUrl))) { Object.assign(site, { state: 'social', url: a.finalUrl, why: `the web address only forwards to ${hostOf(a.finalUrl)}` }); return missing(); }
  const f = a.facts; const pages = [f.phone, ...f.inner, f.desktop]; const contact = {};
  if (!b.phone) for (const t of pages.flatMap((p) => [...p.tel, ...p.phoneText])) { const p = parsePhone(t); if (p && p.kind !== 'foreign') { Object.assign(contact, { phone: p.e164, phone_kind: p.kind, phone_show: p.display }); break; } }
  if (!b.email) { const ms = pages.flatMap((p) => [...p.mailto, ...p.emails]).map(parseEmail).filter(Boolean); const m = ms.find((x) => x.domain === root) || ms.find((x) => x.role) || ms[0]; if (m) contact.email = m.email; }
  const nb = { ...b, ...contact }; const base = { ...contact, site: a.finalUrl, site_root: root, shots: a.shots, facts: f, reason: 'site' };
  // Some parking pages are drawn by script and only show up in a real browser.
  if (Math.max(f.phone.words, f.desktop.words) < 200 && looksParked(f.desktop.title, f.desktop.words ? a.text.slice(0, 2400) : a.frameText || '')) { Object.assign(site, { state: 'parked', why: 'the address shows a parked, expired or default page' }); const other = await lookElsewhere(b, site, cfg); return other ? checkOne(id, cfg, other) : missing(); }
  if (pages.some((p) => p.cart)) return finish('out', { ...base, verdict: 'out', note: 'Has a web shop (left out for now)' });
  if (CHAINS.test(ascii(f.desktop.title).toLowerCase()) && !CHAINS.test(ascii(b.name).toLowerCase())) return finish('out', { ...base, verdict: 'out', note: `The site belongs to a chain (${f.desktop.title.slice(0, 60)})` });
  const mine = site.how === 'listed' || site.how === 'email domain' ? identity(b, { title: f.desktop.title, text: a.text, html: a.html }) : 'yes';
  const extra = { certWhy: site.probe?.certWhy || null, builder: BUILDER.test(hostOf(a.finalUrl)) ? hostOf(a.finalUrl) : null, has: a.has, category: b.category };
  let list = findings(f, b.sector, extra); let v = decide(list); let aiNote = ''; if (!b.owner && mine !== 'no') { const o = findOwner(nb, a.text); if (o) Object.assign(base, { owner: o.name, owner_from: o.from }); }
  if (cfg.keys.anthropic && !aiOff && ai < cfg.ai.maxPerRun && v.verdict !== 'call' && a.shots.phone && a.shots.desktop) {
    ai++; try { const r = await judge(b, s, a.shots, { key: cfg.keys.anthropic, model: cfg.ai.model }); if (r) { list = [...list, ...visionFindings(r)].sort((x, y) => y.level - x.level || y.points - x.points); v = decide(list); aiNote = `AI look: modern ${r.modern}/10, clear ${r.clear}/10`; } } catch (e) { if (/ (400|401|403|404) ?/.test(e.message + ' ')) aiOff = true; say(`AI look skipped: ${e.message}`); }
  }
  const patch = { ...base, need: v.need, findings: list, good: goods(f), score: rank(nb, v.need), verdict: v.verdict, sure: 'sure' };
  if (mine === 'no') return finish('look', { ...patch, verdict: 'look', sure: 'check', note: 'The name and phone number were not found on this site. It may belong to someone else.' });
  if (v.verdict === 'fine') return finish('fine', { ...patch, note: aiNote });
  if (!nb.phone && !nb.email) return finish('out', { ...patch, verdict: 'out', note: 'No phone or email to reach them' });
  const dup = twin(nb.phone, null); if (dup) return finish('out', { ...patch, verdict: 'out', note: `Same phone number as ${dup.name}` });
  return finish(v.verdict === 'call' ? 'lead' : 'look', { ...patch, note: aiNote });
}
export const langFor = (b) => { const l = b.facts?.desktop?.lang?.slice(0, 2); const many = b.facts?.desktop?.langs || []; if (l === 'nl' && !many.includes('fr')) return 'nl'; return langOf(b.postcode); };

/** One business checked on request ("Check again"). Waits for a running search, then goes by itself. */
export const asked = new Map();
export async function checkNow(id, mode = 'websites') {
  asked.set(id, 'waiting'); while (state.running) await new Promise((r) => setTimeout(r, 400));
  const end = await runOnce({ ids: [id], mode }); asked.set(id, end === 'failed' ? `failed: ${state.error}` : end === false ? 'failed: busy' : 'done');
}
export function stop() { if (state.running) { state.stopping = true; say('Stopping after the businesses being checked right now.'); } }
/** Called with the id after every check, so the vault can follow. */
export const hooks = { checked: () => {}, finished: () => {} };
export async function runOnce({ collectFirst = true, ids = null, target, max, mode = 'websites' } = {}) {
  if (state.running) return false; const cfg = loadConfig(); const T = mode === 'trades';
  Object.assign(state, { running: true, mode, stopping: false, phase: 'Starting', done: 0, total: 0, leads: 0, look: 0, fine: 0, out: 0, retry: 0, kept: 0, lines: [], startedAt: db.now(), current: [], error: null }); ai = 0; aiOff = false; searches = 0; searchOff = false;
  const rid = Number(db.run('INSERT INTO runs(started,state) VALUES(?,?)', state.startedAt, 'running').lastInsertRowid); target ??= T ? cfg.trades.dailyTarget : cfg.dailyTarget; max ??= cfg.maxChecksPerRun; let end = ids ? 'checked' : 'done';
  try {
    if (cfg.problem) say(cfg.problem); if (!(await netOk())) throw new Error('No internet connection. Connect and press Start again.');
    if (T) { sortTrades(); const again = ids ? 0 : applyTradeRules(); if (again) say(`The checks were improved. ${again} trades judged earlier are looked at again first.`); const u = ids ? 0 : searchOldTrades(cfg); if (u && !again) say(`${u} trades without a working website are searched for again first.`); }
    const redo = applyRules(); if (redo && !ids && !T) say(`The checks were improved. ${redo} businesses judged earlier are looked at again first.`);
    const unproven = ids || T ? 0 : searchOld(cfg); if (unproven) say(`${unproven} leads without a working website are searched for again first.`);
    await getBrowser(); if (collectFirst && !ids) { await collect(cfg, mode); if (T) sortTrades(); }
    const queue = ids || (T ? nextTrades : nextUp)(max, cfg); state.total = queue.length; state.phase = 'Checking websites';
    if (!queue.length && !state.stopping) say('Nothing left to check here. Add an area or a sector in Settings, or paste a list.');
    // Checking an earlier judgement again never uses up the number of new leads that was asked for.
    const redone = new Set(ids ? [] : db.all(`SELECT id FROM biz WHERE ${T ? 't_prio' : 'prio'}=1`).map((r) => r.id)); let fresh = 0; let offline = 0;
    await pool(queue, cfg.speed, async (id) => {
      if (state.stopping || state.error || (!ids && !redone.has(id) && fresh >= target)) return; const { name, stage: was } = db.get(`SELECT name,${T ? 't_stage' : 'stage'} stage FROM biz WHERE id=?`, id) || {}; if (!name) return; state.current.push(name);
      try { const r = await (T ? checkTrade : checkOne)(id, cfg); hooks.checked(id); state.done++; const k = r === 'lead' ? 'leads' : r; if (r === 'lead' && was === 'lead' && !ids) { state.kept++; return; } state[k]++; if (r === 'lead' && !redone.has(id)) fresh++; if (r === 'lead') { const b = db.biz(id); say(`Lead: ${b.name} (${(T ? b.t_findings : b.findings)[0]?.title})`); } } catch (e) {
        if (e.offline) { if (++offline >= 2 || !testMap) state.error = 'The internet connection dropped. Nothing was marked wrongly; press Start to carry on.'; } else if (/could not start/.test(e.message)) state.error = e.message; else { state.done++; say(`${name}: skipped (${String(e.message).split('\n')[0].slice(0, 140)})`); if (T) db.run("UPDATE biz SET t_tries=COALESCE(t_tries,0)+1, t_prio=0, t_stage=CASE WHEN t_stage IN ('lead','look') THEN t_stage WHEN COALESCE(t_tries,0)>=2 THEN 'out' ELSE 'retry' END, t_checked_at=?, t_note=? WHERE id=?", db.now(), 'The check failed: ' + String(e.message).split('\n')[0].slice(0, 140), id); else db.run("UPDATE biz SET tries=tries+1, prio=0, stage=CASE WHEN stage IN ('lead','look') THEN stage WHEN tries>=2 THEN 'out' ELSE 'retry' END, checked_at=?, note=? WHERE id=?", db.now(), 'The check failed: ' + String(e.message).split('\n')[0].slice(0, 140), id); }
      } finally { state.current.splice(state.current.indexOf(name), 1); }
    });
    if (state.error) throw new Error(state.error); if (state.stopping) end = 'stopped';
    say(`${end === 'stopped' ? 'Stopped' : 'Finished'}. ${state.done} checked: ${state.leads} to call, ${state.look} to look at, ${state.fine} fine, ${state.out} left out, ${state.retry} to try again later.${state.kept ? ` ${state.kept} earlier leads were checked again and stay on your list.` : ''}`);
  } catch (e) { end = 'failed'; state.error = e.message; say(e.message); } finally {
    await closeBrowser(); const { done, leads, look, fine, out, retry } = state; db.run('UPDATE runs SET ended=?,state=?,stats=?,message=? WHERE id=?', db.now(), end, JSON.stringify({ mode, done, leads, look, fine, out, retry, log: state.lines.slice(-200).map((l) => l.m) }), state.error, rid); Object.assign(state, { running: false, stopping: false, phase: '', current: [] }); hooks.finished();
  }
  return end;
}
