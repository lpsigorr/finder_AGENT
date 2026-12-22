// What happens when Igor clicks a result after a call. Every click can be undone.
import * as db from './db.js';
import { cleanUrl, nextWorkday, normName, rootDomain } from './util.js';
export { nextWorkday };
import { kindOfUrl } from './sources/common.js';
import { asTrade, KIND, OFFER } from './trades.js';

const FIELDS = ['stage', 'status', 'attempts', 'callback_at', 'listed_site', 'site', 'verdict', 'reason', 'note', 'tries', 'site_root', 'prio', 'findings', 'need', 'score', 'sure', 'good', 'facts', 'shots'];
const T_FIELDS = ['status', 'attempts', 'callback_at', 'track', 'listed_site', 't_stage', 't_note', 't_tries', 't_prio', 't_findings', 't_need', 't_score', 't_sure', 't_good', 't_facts', 't_shots', 't_site', 't_reason', 't_offer', 't_reviews', 't_checked_at'];
const CLOSED = { no: 'Not interested', won: 'Client', skip: 'Skipped', fine: 'Site is fine', never: 'Never call again' };

/** Calls are shared by both lists (one phone call is one phone call). What Finder thinks of the site is kept per list. */
export function act(id, action, data = {}) {
  const T = data.mode === 'trades';
  const b = db.biz(id); if (!b) throw new Error('This business is no longer in the list');
  if (action === 'save') { const p = {}; if (typeof data.my_note === 'string') p.my_note = data.my_note.slice(0, 4000); if (typeof data.contact_name === 'string') p.contact_name = data.contact_name.slice(0, 80); db.update(id, p); return db.biz(id); }
  if (action === 'undo') {
    const l = db.get("SELECT id,detail,action FROM log WHERE biz_id=? AND detail LIKE '{%' ORDER BY id DESC LIMIT 1", id); if (!l) throw new Error('Nothing to undo');
    db.tx(() => { db.update(id, { ...JSON.parse(l.detail), touched_at: db.now() }); db.run('DELETE FROM log WHERE id=?', l.id); if (l.action === 'never') db.run('DELETE FROM never WHERE value IN (?,?,?,?)', b.phone || '', b.email || '', b.site_root || '', `${normName(b.name)}|${b.postcode || ''}`); }); return db.biz(id);
  }
  const before = JSON.stringify(Object.fromEntries((T ? T_FIELDS : [...FIELDS, 'track']).map((k) => [k, b[k]]))); const p = { touched_at: db.now() }; if (['video', 'later', 'noanswer', 'no', 'won', 'skip', 'never'].includes(action)) p.track = T ? 'trades' : 'websites';
  switch (action) {
    case 'video': p.status = 'video'; p.attempts = 0; p.callback_at = when(data.at) || nextWorkday().toISOString(); break;
    case 'later': p.status = 'later'; p.attempts = 0; p.callback_at = when(data.at) || nextWorkday().toISOString(); break;
    case 'noanswer': { p.attempts = b.attempts + 1; if (p.attempts >= 4) { p.status = 'no'; p.callback_at = null; } else { if (b.status === 'none' || b.status === 'noanswer') p.status = 'noanswer'; const d = nextWorkday(); d.setHours(d.getHours() >= 14 ? 10 : 16, 30); p.callback_at = d.toISOString(); } break; }
    case 'call': if (T) { p.t_stage = 'lead'; break; } p.stage = 'lead'; p.verdict = 'call'; break; // from "Quick look": yes, worth a call
    case 'no': case 'won': case 'skip': p.status = action; p.callback_at = null; break;
    case 'reviews': p.t_reviews = b.t_reviews ? 0 : 1; if (!b.t_reviews && b.t_stage !== 'lead') p.t_stage = 'lead'; break; // he read it himself on Google; only this yes or no is stored
    case 'fine': if (T) { p.status = 'none'; p.t_stage = 'fine'; p.callback_at = null; p.t_note = 'You said they are fine'; break; } p.status = 'none'; p.stage = 'fine'; p.verdict = 'fine'; p.callback_at = null; p.note = 'You said the site is fine'; break;
    case 'never': p.status = 'never'; p.callback_at = null; break;
    case 'hassite': { const u = cleanUrl(data.url); if (!u || kindOfUrl(u) === 'social') throw new Error('Paste the address of their website, for example salon.be'); p.listed_site = u; if (T) { p.t_prio = 1; p.t_tries = 0; break; } p.site_root = kindOfUrl(u) === 'own' ? rootDomain(u) : null; p.prio = 1; p.tries = 0; break; }
    case 'recheck': if (T) { p.t_prio = 1; p.t_tries = 0; break; } p.prio = 1; p.tries = 0; break; // it keeps its place in the list until the new check is done
    default: throw new Error('Unknown action');
  }
  db.tx(() => { db.update(id, p); db.logAction(id, action, before); if (action === 'never') { db.neverAdd('phone', b.phone, b.name); db.neverAdd('email', b.email, b.name); db.neverAdd('site', b.site_root, b.name); db.neverAdd('name', `${normName(b.name)}|${b.postcode || ''}`, b.name); } });
  return db.biz(id);
}
function when(v) { if (!v) return null; const d = new Date(v); if (Number.isNaN(d.getTime())) throw new Error('That date could not be read'); return d.toISOString(); }

const COLS = `id,name,sector,category,address,postcode,locality,phone,phone_kind,phone_show,email,site,listed_site,stage,verdict,reason,need,score,sure,findings,note,status,attempts,callback_at,contact_name,my_note,source,checked_at,touched_at,socials,track,owner,owner_from,t_kind,t_stage,t_reason,t_offer,t_need,t_score,t_sure,t_findings,t_note,t_site,t_reviews,t_checked_at`;
export const VIEWS = {
  due: ["status IN ('video','later','noanswer') AND callback_at<=?", 'callback_at', () => [endOfToday()]],
  call: ["stage='lead' AND status='none'", 'score DESC, id'],
  planned: ["status IN ('video','later','noanswer') AND callback_at>?", 'callback_at', () => [endOfToday()]],
  look: ["stage='look' AND status='none'", 'score DESC, id'],
  done: ["status IN ('no','won','skip','never')", 'touched_at DESC'],
  fine: ["stage='fine' AND status='none'", 'checked_at DESC'],
  out: ["stage IN ('out','retry') AND status='none'", 'checked_at DESC'],
};
// Call-backs and closed calls are the same in both lists. In Trades, promised calls come first, then the people who did not pick up.
export const T_VIEWS = {
  ...VIEWS,
  due: [VIEWS.due[0], "(status='noanswer'), CASE WHEN status='noanswer' THEN -attempts ELSE 0 END, callback_at", VIEWS.due[2]],
  call: ["t_stage='lead' AND status='none'", 't_score DESC, id'],
  look: ["t_stage='look' AND status='none'", 't_score DESC, id'],
  fine: ["t_stage='fine' AND status='none'", 't_checked_at DESC'],
  out: ["t_stage IN ('out','retry') AND status='none'", 't_checked_at DESC'],
};
/** Which list a business is shown from: the one the call was made from, otherwise the one you are in. */
export const seenFrom = (b, mode) => (((b.status !== 'none' && (b.track || 'websites')) || mode) === 'trades' && b.t_kind ? asTrade(b) : { ...b, mode: 'websites' });
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.toISOString(); };
export function list(view, { limit = 400, search = '', sector = '', mode = 'websites' } = {}) {
  const T = mode === 'trades'; const V = T ? T_VIEWS : VIEWS; const v = V[view] || V.call; const args = v[2]?.() || []; let where = v[0];
  if (sector) { where += T ? ' AND t_kind=?' : ' AND sector=?'; args.push(sector); }
  if (search) { where = `(name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR site LIKE ? ESCAPE '\\' OR locality LIKE ? ESCAPE '\\') AND ${T ? "t_kind<>'' AND (t_stage<>'new' OR source LIKE '%list%')" : "(stage<>'new' OR source LIKE '%list%')"}`; args.length = 0; const e = (s) => `%${s.replace(/[\\%_]/g, '\\$&')}%`; const digits = search.replace(/\D/g, '').replace(/^0/, ''); args.push(e(search), digits.length > 4 ? e(digits) : e(search), e(search), e(search)); }
  return db.all(`SELECT ${COLS} FROM biz WHERE ${where} ORDER BY ${v[1]} LIMIT ?`, ...args, limit).map(db.hydrate).map((b) => seenFrom(b, mode));
}
export function counts(mode = 'websites') {
  const T = mode === 'trades'; const o = {}; for (const [k, v] of Object.entries(T ? T_VIEWS : VIEWS)) o[k] = db.get(`SELECT COUNT(*) n FROM biz WHERE ${v[0]}`, ...(v[2]?.() || [])).n;
  o.waiting = db.get(T ? "SELECT COUNT(*) n FROM biz WHERE t_kind<>'' AND t_stage='new' AND status='none'" : "SELECT COUNT(*) n FROM biz WHERE stage='new' AND status='none'").n; o.all = db.get('SELECT COUNT(*) n FROM biz').n;
  const day = new Date(); day.setHours(0, 0, 0, 0); const c = (a) => db.get(`SELECT COUNT(*) n FROM log WHERE at>=? AND action IN (${a})`, day.toISOString()).n;
  o.today = { calls: c("'video','later','noanswer','no','won','never'"), videos: c("'video'"), won: c("'won'") }; o.won = db.get("SELECT COUNT(*) n FROM biz WHERE status='won'").n; return o;
}
export function csv() {
  const q = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = db.all("SELECT * FROM biz WHERE stage IN ('lead','look') OR t_stage IN ('lead','look') OR status<>'none' ORDER BY score DESC").map(db.hydrate);
  return '﻿' + [['Name', 'Sector', 'Phone', 'Email', 'Website', 'Address', 'Postcode', 'Town', 'Score', 'Problems', 'Status', 'Call back', 'Contact', 'My note', 'Source', 'Name on their site', 'Trade', 'Trades list', 'Trades score', 'Trades offer', 'Trades problems'], ...rows.map((b) => [b.name, b.sector, b.phone_show, b.email, b.site, b.address, b.postcode, b.locality, b.score, b.findings.map((f) => f.title).join('; '), CLOSED[b.status] || b.status, b.callback_at, b.contact_name, b.my_note, b.source, b.owner, KIND[b.t_kind]?.label, b.t_stage, b.t_score, OFFER[b.t_offer], (b.t_findings || []).map((f) => f.title).join('; ')])].map((r) => r.map(q).join(',')).join('\r\n');
}
