// The run: collect businesses, find their site, visit it, decide, stop when enough good leads are in.
import * as db from './db.js';
import { loadConfig, AREAS } from './config.js';
import { SECTOR, CHAINS, classify } from './sectors.js';
import { clean, dropChains, kindOfUrl, sectorByName, BUILDER } from './sources/common.js';
import * as overture from './sources/overture.js';
import * as osm from './sources/osm.js';
import { findSite, identity, looksParked } from './website.js';
import { audit, closeBrowser, getBrowser, opensInBrowser } from './audit/audit.js';
import { decide, findings, goods, rank, SITE_CASES } from './score.js';
import { judge, visionFindings } from './vision.js';
import { online, testMap } from './net.js';
import { ascii, hostOf, langOf, parseEmail, parsePhone, pool, rootDomain } from './util.js';

export const state = { running: false, stopping: false, phase: '', done: 0, total: 0, leads: 0, look: 0, fine: 0, out: 0, retry: 0, kept: 0, lines: [], startedAt: null, current: [], error: null };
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
/** "No website" leads that never got a web search (no key yet, or the search service was busy) are verified in the next run. */
export function searchOld(cfg) {
  if (!cfg.keys.firecrawl) return 0;
  return Number(db.run(`UPDATE biz SET prio=1 WHERE status='none' AND touched_at IS NULL AND stage='lead' AND sure='check' AND reason IN ('none','social') AND findings NOT LIKE '%"searched":true%'`).changes);
}
async function collect(cfg) {
  const sectors = cfg.skipSectors.join() + '|' + cfg.onlySectors.join();
  for (const area of cfg.areas) {
    const key = `loaded:${area}`; let last = db.kv.get(key) || {}; if (Array.isArray(last.from)) last = { sectors: last.sectors, from: Object.fromEntries(last.from.map((k) => [k, last.at])) }; // older format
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
let asking = null; const netOk = () => (asking ||= online().finally(() => { asking = null; }));

/** Checks one business from start to finish and stores the result. */
export async function checkOne(id, cfg) {
  const b = db.biz(id); if (!b) return 'out'; const s = SECTOR[b.sector] || SECTOR.other; const at = db.now();
  const finish = (stage, patch) => { db.update(id, { stage, checked_at: at, prio: 0, ...patch, ...(stage === 'lead' && !b.lead_at ? { lead_at: at } : {}) }); return stage; };
  if (db.isNever(b)) return finish('out', { verdict: 'out', note: 'On your never-call list' });
  let site = await findSite(b, { keys: cfg.keys, search: !searchOff && searches < cfg.maxSearchesPerRun, onWarn: (m) => { searchOff = true; say(`Web search switched off for this run: ${m}`); } });
  if (site.searched) searches++;
  if (!['live', 'badcert'].includes(site.state) && !(await netOk())) throw Object.assign(new Error('No internet connection'), { offline: true });
  // "Your site does not open" is a strong thing to say. A real browser gets the last word.
  if (site.state === 'dead' && !/no longer exists|not a valid/.test(site.why || '')) { const open = await opensInBrowser(site.url); if (open) site = { ...site, state: 'live', url: open }; }
  const twin = (p, root) => (p && db.get(`SELECT name FROM biz WHERE phone=? AND id<>? AND (stage='lead' OR status<>'none')`, p, id)) || (root && db.get(`SELECT name FROM biz WHERE site_root=? AND id<>? AND (stage='lead' OR status<>'none')`, root, id));

  const missing = () => {
    if (!b.phone && !b.email) return finish('out', { verdict: 'out', reason: site.state, note: 'No phone or email to reach them' });
    const d = twin(b.phone, null); if (d) return finish('out', { verdict: 'out', note: `Same phone number as ${d.name}` });
    const c = SITE_CASES[site.state]; const sure = site.searched && !site.maybe ? 'sure' : 'check';
    const note = [site.maybe ? `Possible website, look first: ${site.maybe}` : '', site.why && site.state !== 'social' ? `${hostOf(site.url)}: ${site.why}` : '', site.state === 'social' && site.why ? site.why : ''].filter(Boolean).join('. ');
    return finish('lead', { verdict: 'call', reason: site.state, site: site.url || null, need: c.need, score: Math.max(0, rank(b, c.need) - (sure === 'check' && ['none', 'social'].includes(site.state) ? 14 : 0)), sure, findings: [{ id: site.state, searched: !!site.searched, group: 'site', level: 3, points: c.need, title: c.title, seen: note || (site.searched ? 'Checked the listing, likely web addresses and a web search' : 'Checked the listing and the likely web addresses'), say: { fr: c.fr, nl: c.nl, en: c.en } }], good: [], facts: null, shots: {}, note });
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
  if (Math.max(f.phone.words, f.desktop.words) < 200 && looksParked(f.desktop.title, f.desktop.words ? a.text.slice(0, 2400) : '')) { Object.assign(site, { state: 'parked', why: 'the address shows a parked, expired or default page' }); return missing(); }
  if (pages.some((p) => p.cart)) return finish('out', { ...base, verdict: 'out', note: 'Has a web shop (left out for now)' });
  if (CHAINS.test(ascii(f.desktop.title).toLowerCase()) && !CHAINS.test(ascii(b.name).toLowerCase())) return finish('out', { ...base, verdict: 'out', note: `The site belongs to a chain (${f.desktop.title.slice(0, 60)})` });
  const mine = site.how === 'listed' || site.how === 'email domain' ? identity(b, { title: f.desktop.title, text: a.text, html: a.html }) : 'yes';
  const extra = { certWhy: site.probe?.certWhy || null, builder: BUILDER.test(hostOf(a.finalUrl)) ? hostOf(a.finalUrl) : null, has: a.has, category: b.category };
  let list = findings(f, b.sector, extra); let v = decide(list); let aiNote = '';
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
export async function checkNow(id) {
  asked.set(id, 'waiting'); while (state.running) await new Promise((r) => setTimeout(r, 400));
  const end = await runOnce({ ids: [id] }); asked.set(id, end === 'failed' ? `failed: ${state.error}` : end === false ? 'failed: busy' : 'done');
}
export function stop() { if (state.running) { state.stopping = true; say('Stopping after the businesses being checked right now.'); } }
export async function runOnce({ collectFirst = true, ids = null, target, max } = {}) {
  if (state.running) return false; const cfg = loadConfig();
  Object.assign(state, { running: true, stopping: false, phase: 'Starting', done: 0, total: 0, leads: 0, look: 0, fine: 0, out: 0, retry: 0, kept: 0, lines: [], startedAt: db.now(), current: [], error: null }); ai = 0; aiOff = false; searches = 0; searchOff = false;
  const rid = Number(db.run('INSERT INTO runs(started,state) VALUES(?,?)', state.startedAt, 'running').lastInsertRowid); target ??= cfg.dailyTarget; max ??= cfg.maxChecksPerRun; let end = ids ? 'checked' : 'done';
  try {
    if (cfg.problem) say(cfg.problem); if (!(await netOk())) throw new Error('No internet connection. Connect and press Start again.');
    const redo = applyRules(); if (redo && !ids) say(`The checks were improved. ${redo} businesses judged earlier are looked at again first.`);
    const unproven = ids ? 0 : searchOld(cfg); if (unproven) say(`${unproven} "no website" leads that had no web search yet are verified first.`);
    await getBrowser(); if (collectFirst && !ids) await collect(cfg);
    const queue = ids || nextUp(max, cfg); state.total = queue.length; state.phase = 'Checking websites';
    if (!queue.length && !state.stopping) say('Nothing left to check here. Add an area or a sector in Settings, or paste a list.');
    let offline = 0;
    await pool(queue, cfg.speed, async (id) => {
      if (state.stopping || state.error || (!ids && state.leads >= target)) return; const { name, stage: was } = db.get('SELECT name,stage FROM biz WHERE id=?', id) || {}; if (!name) return; state.current.push(name);
      try { const r = await checkOne(id, cfg); state.done++; const k = r === 'lead' ? 'leads' : r; if (r === 'lead' && was === 'lead' && !ids) { state.kept++; return; } state[k]++; if (r === 'lead') { const b = db.biz(id); say(`Lead: ${b.name} (${b.findings[0]?.title})`); } } catch (e) {
        if (e.offline) { if (++offline >= 2 || !testMap) state.error = 'The internet connection dropped. Nothing was marked wrongly; press Start to carry on.'; } else if (/could not start/.test(e.message)) state.error = e.message; else { state.done++; say(`${name}: skipped (${String(e.message).split('\n')[0].slice(0, 140)})`); db.run("UPDATE biz SET tries=tries+1, prio=0, stage=CASE WHEN stage IN ('lead','look') THEN stage WHEN tries>=2 THEN 'out' ELSE 'retry' END, checked_at=?, note=? WHERE id=?", db.now(), 'The check failed: ' + String(e.message).split('\n')[0].slice(0, 140), id); }
      } finally { state.current.splice(state.current.indexOf(name), 1); }
    });
    if (state.error) throw new Error(state.error); if (state.stopping) end = 'stopped';
    say(`${end === 'stopped' ? 'Stopped' : 'Finished'}. ${state.done} checked: ${state.leads} to call, ${state.look} to look at, ${state.fine} fine, ${state.out} left out, ${state.retry} to try again later.${state.kept ? ` ${state.kept} earlier leads were checked again and stay on your list.` : ''}`);
  } catch (e) { end = 'failed'; state.error = e.message; say(e.message); } finally {
    await closeBrowser(); const { done, leads, look, fine, out, retry } = state; db.run('UPDATE runs SET ended=?,state=?,stats=?,message=? WHERE id=?', db.now(), end, JSON.stringify({ done, leads, look, fine, out, retry, log: state.lines.slice(-200).map((l) => l.m) }), state.error, rid); Object.assign(state, { running: false, stopping: false, phase: '', current: [] });
  }
  return end;
}
