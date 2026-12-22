// One brain: every lead is also a note in your Obsidian vault. Finder writes its own part of the note and nothing else.
// Text under "My notes", properties you add yourself, and notes you rename or move inside Leads stay as they are.
import fs from 'node:fs';
import path from 'node:path';
import * as db from './db.js';
import { loadConfig } from './config.js';
import { communeOf } from './util.js';
import { asTrade, KIND, OFFER } from './trades.js';
import { SECTOR } from './sectors.js';
import { findOwner } from './people.js';

const START = '%% finder:start (written by Finder, your changes here are lost) %%'; const END = '%% finder:end %%'; const MINE = '## My notes';
const STATUS = { video: 'Video promised', later: 'Call later', noanswer: 'No answer yet', no: 'Not interested', won: 'Client', skip: 'Skipped', never: 'Never call again' };
const ACTION = { video: 'Wants the video', later: 'Call back later', noanswer: 'No answer', no: 'Not interested', won: 'Said yes', skip: 'Skipped', never: 'Never call again', fine: 'Site is fine', call: 'Worth a call', hassite: 'Website added', recheck: 'Checked again', reviews: 'Reviews say they are hard to reach' };
const KEYS = ['finder_id', 'list', 'status', 'call_back', 'score', 'offer', 'trade', 'town', 'phone', 'email', 'website', 'owner', 'missed_calls', 'problem', 'checked'];
export const folder = () => { const v = loadConfig().vault; if (!v) return null; try { return fs.statSync(v).isDirectory() ? path.join(v, 'Leads') : null; } catch { return null; } };
export const problem = () => { const v = loadConfig().vault; return v && !folder() ? `The vault folder was not found: ${v}` : null; };

let index = null; // finder_id -> path of the note, wherever it was moved inside Leads
function scan(dir) {
  const m = new Map(); const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) { const id = /^finder_id: "?([a-f0-9]+)"?/m.exec(fs.readFileSync(p, 'utf8').slice(0, 2000)); if (id) m.set(id[1], p); } } };
  fs.mkdirSync(dir, { recursive: true }); walk(dir); return m;
}
const fileName = (b, dir, taken) => { const base = (b.name.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').replace(/^\.+/, '').trim().slice(0, 80) || 'Business'); for (const n of [base, `${base} ${b.postcode || ''}`.trim(), `${base} ${b.id.slice(0, 5)}`]) { const p = path.join(dir, `${n}.md`); if (!taken.has(p.toLowerCase()) && !fs.existsSync(p)) return p; } return path.join(dir, `${base} ${b.id}.md`); };
const y = (v) => (typeof v === 'number' ? String(v) : JSON.stringify(String(v)));
const day = (iso) => { const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

const WORTH = "(status<>'none' OR stage IN ('lead','look') OR t_stage IN ('lead','look') OR my_note<>'')";
export function render(b, old = '') {
  const t = asTrade(b); const inT = !!b.t_kind && ['lead', 'look'].includes(b.t_stage); const inW = ['lead', 'look'].includes(b.stage); const track = b.status !== 'none' ? b.track || 'websites' : ''; const main = track === 'trades' || (track !== 'websites' && inT) ? t : { ...b, label: (SECTOR[b.sector] || SECTOR.other).label };
  const lists = [inT || track === 'trades' ? 'Trades' : null, inW || track === 'websites' ? 'Websites' : null].filter(Boolean); const town = communeOf(b.postcode, b.locality); const own = b.owner ? { name: b.owner, from: b.owner_from } : findOwner(b, '');
  const status = b.status !== 'none' ? STATUS[b.status] : [b.stage, b.t_stage].includes('lead') ? 'To call' : [b.stage, b.t_stage].includes('look') ? 'Quick look' : [b.stage, b.t_stage].includes('fine') ? 'Fine for now' : 'Left out';
  const seen = new Set(); const found = [...(inT ? t.findings : []), ...(inW || !inT ? b.findings : [])].filter((x) => !seen.has(x.title) && seen.add(x.title)); const lead = found.find((x) => !x.opinion);
  const props = { finder_id: b.id, list: lists, status, call_back: b.callback_at ? day(b.callback_at) : null, score: main.score, offer: inT || track === 'trades' ? OFFER[b.t_offer] : 'Website', trade: b.t_kind ? KIND[b.t_kind]?.label : main.label, town, phone: b.phone_show, email: b.email, website: (inT ? t.site : null) || b.site || b.listed_site, owner: b.contact_name || own?.name, missed_calls: b.attempts || null, problem: lead?.title, checked: (main.checked_at || '').slice(0, 10) || null };
  const fm = KEYS.map((k) => { const v = props[k]; return v == null || v === '' ? `${k}:` : Array.isArray(v) ? `${k}:${v.length ? v.map((x) => `\n  - ${x}`).join('') : ' []'}` : ['call_back', 'checked'].includes(k) ? `${k}: ${v}` : `${k}: ${y(v)}`; });
  const log = db.all('SELECT at,action FROM log WHERE biz_id=? ORDER BY id DESC LIMIT 15', b.id);
  const body = [START, `${main.label}${town ? ` in [[${town}]]` : ''}. ${b.t_kind ? `Trade: [[${KIND[b.t_kind]?.label.replace(/[\\/]/g, '-').replace(/ - /g, ' and ')}]].` : ''}`.trim(), '',
    [b.phone_show ? `**${b.phone_show}**` : '', b.email || '', props.website ? `[website](${props.website})` : 'no website found'].filter(Boolean).join(', '), own && !b.contact_name ? `\nOwner, not confirmed: ${own.name} (from ${own.from})` : b.contact_name ? `\nContact: ${b.contact_name}` : '',
    '', '### What was found', ...(found.length ? found.map((x) => `- ${x.level === 3 ? `**${x.title}**` : x.title}: ${x.seen}`) : ['- Nothing noted']), ...(b.my_note ? ['', '### Notes from the calls', b.my_note] : []), ...(log.length ? ['', '### History', ...log.map((l) => `- ${day(l.at).replace('T', ' ')} ${ACTION[l.action] || l.action}`)] : []), END].join('\n').replace(/\n{3,}/g, '\n\n');
  if (!old) return `---\n${fm.join('\n')}\n---\n${body}\n\n${MINE}\n\n`;
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(old); const rest = m ? old.slice(m[0].length) : old; // your own properties stay
  const mineProps = m ? m[1].split(/\r?\n(?=\S)/).filter((x) => x.trim() && !KEYS.includes(x.split(':')[0].trim())) : [];
  const a = rest.indexOf(START.slice(0, 15)); const z = rest.indexOf(END); const text = a >= 0 && z > a ? rest.slice(0, a) + body + rest.slice(z + END.length) : `${body}\n\n${rest}`;
  return `---\n${[...fm, ...mineProps].join('\n')}\n---\n${text}`;
}
function writeOne(b, dir) {
  let p = index.get(b.id); if (p && !fs.existsSync(p)) { index = scan(dir); p = index.get(b.id); }
  const old = p ? fs.readFileSync(p, 'utf8') : ''; if (!p) { p = fileName(b, dir, new Set([...index.values()].map((x) => x.toLowerCase()))); index.set(b.id, p); }
  const next = render(b, old); if (next !== old) { fs.writeFileSync(p, next); return 1; } return 0;
}
/** After a click or a check. Never lets a vault problem stop the app. */
export function follow(id) { try { const dir = folder(); if (!dir) return; index ||= scan(dir); const b = db.biz(id); if (b && (index.has(id) || db.get(`SELECT 1 FROM biz WHERE id=? AND ${WORTH}`, id))) writeOne(b, dir); } catch (e) { console.log(`  Vault: ${e.message}`); } }
export function syncAll() {
  const dir = folder(); if (!dir) return null; index = scan(dir); let n = 0; const ids = new Set(db.all(`SELECT id FROM biz WHERE ${WORTH}`).map((r) => r.id)); for (const id of index.keys()) ids.add(id);
  for (const id of ids) { const b = db.biz(id); if (b) n += writeOne(b, dir); } writeStatus(path.dirname(dir)); return { notes: ids.size, changed: n };
}
export const noteOf = (id) => { try { const dir = folder(); if (!dir) return null; index ||= scan(dir); const p = index.get(id); if (!p || !fs.existsSync(p)) return null; const t = fs.readFileSync(p, 'utf8'); const i = t.indexOf(END); return { open: `obsidian://open?path=${encodeURIComponent(p)}`, mine: (i < 0 ? '' : t.slice(i + END.length)).replace(/^\s*## My notes\s*/, '').trim().slice(0, 4000) }; } catch { return null; } };

function writeStatus(vault) {
  const c = (w) => db.get(`SELECT COUNT(*) n FROM biz WHERE ${w}`).n; const did = (a, d) => db.get(`SELECT COUNT(*) n FROM log WHERE at>=? AND action IN (${a})`, new Date(Date.now() - d * 864e5).toISOString()).n; const calls = "'video','later','noanswer','no','won','never'";
  const runs = db.all("SELECT started,state,stats FROM runs WHERE state IN ('done','stopped','failed') ORDER BY id DESC LIMIT 10").map((r) => { let s = {}; try { s = JSON.parse(r.stats) || {}; } catch { /* old run */ } return `| ${day(r.started).replace('T', ' ')} | ${s.mode === 'trades' ? 'Trades' : 'Websites'} | ${r.state} | ${s.done ?? ''} | ${s.leads ?? ''} |`; });
  const text = ['---', 'type: status', '---', '# Finder status', '', 'Written by Finder. Do not edit: it is replaced after every search and every start.', '', '| | Trades | Websites |', '|---|---|---|', `| To call | ${c("t_stage='lead' AND status='none'")} | ${c("stage='lead' AND status='none'")} |`, `| Quick look | ${c("t_stage='look' AND status='none'")} | ${c("stage='look' AND status='none'")} |`, `| Still to check | ${c("t_kind<>'' AND t_stage='new' AND status='none'")} | ${c("stage='new' AND status='none'")} |`, '', `Calls in the last 7 days: ${did(calls, 7)}. In the last 30 days: ${did(calls, 30)}. Videos promised in 30 days: ${did("'video'", 30)}. Clients: ${c("status='won'")}.`, '', '## Last searches', '', '| When | List | Ended | Checked | New leads |', '|---|---|---|---|---|', ...runs, ''].join('\n');
  const p = path.join(vault, 'Finder status.md'); if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== text) fs.writeFileSync(p, text);
}
