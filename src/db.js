// One SQLite file holds everything: businesses, findings, your decisions, the never-call list and run history.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './config.js';
import { hash, normName, rootDomain } from './util.js';

const db = new DatabaseSync(process.env.FINDER_DB || path.join(DATA, 'finder.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS biz(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT, sector TEXT, category TEXT, area TEXT,
  address TEXT, postcode TEXT, locality TEXT, lat REAL, lon REAL,
  phone TEXT, phone_kind TEXT, phone_show TEXT, email TEXT, socials TEXT DEFAULT '[]',
  listed_site TEXT, site TEXT, site_root TEXT, confidence REAL, source TEXT, source_ref TEXT, hours TEXT,
  stage TEXT NOT NULL DEFAULT 'new', verdict TEXT, reason TEXT, need INTEGER, score INTEGER, sure TEXT,
  findings TEXT DEFAULT '[]', good TEXT DEFAULT '[]', facts TEXT, shots TEXT DEFAULT '{}', note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'none', attempts INTEGER NOT NULL DEFAULT 0, callback_at TEXT, contact_name TEXT DEFAULT '', my_note TEXT DEFAULT '',
  tries INTEGER NOT NULL DEFAULT 0, prio INTEGER NOT NULL DEFAULT 0, added_at TEXT NOT NULL, checked_at TEXT, lead_at TEXT, touched_at TEXT);
CREATE INDEX IF NOT EXISTS biz_stage ON biz(stage, status);
CREATE INDEX IF NOT EXISTS biz_phone ON biz(phone);
CREATE INDEX IF NOT EXISTS biz_name ON biz(name_key);
CREATE INDEX IF NOT EXISTS biz_root ON biz(site_root);
CREATE TABLE IF NOT EXISTS never(kind TEXT, value TEXT, why TEXT, at TEXT, PRIMARY KEY(kind, value));
CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, biz_id TEXT, at TEXT, action TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, started TEXT, ended TEXT, state TEXT, stats TEXT, message TEXT);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);`);

// Second set of results for the Trades list. The columns above belong to the Websites list and are never touched by it.
const has = new Set(db.prepare('PRAGMA table_info(biz)').all().map((c) => c.name));
for (const [c, type] of Object.entries({ track: 'TEXT', owner: 'TEXT', owner_from: 'TEXT', t_kind: 'TEXT', t_stage: 'TEXT', t_reason: 'TEXT', t_offer: 'TEXT', t_need: 'INTEGER', t_score: 'INTEGER', t_sure: 'TEXT', t_findings: 'TEXT', t_good: 'TEXT', t_facts: 'TEXT', t_shots: 'TEXT', t_note: 'TEXT', t_site: 'TEXT', t_reviews: 'INTEGER', t_bobex: 'TEXT', t_tries: 'INTEGER', t_prio: 'INTEGER', t_checked_at: 'TEXT', t_lead_at: 'TEXT' })) if (!has.has(c)) db.exec(`ALTER TABLE biz ADD COLUMN ${c} ${type}`);
db.exec('CREATE INDEX IF NOT EXISTS biz_t ON biz(t_stage, status)');

export const now = () => new Date().toISOString();
const cache = new Map();
const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, (s = db.prepare(sql))); return s; };
export const get = (sql, ...a) => q(sql).get(...a);
export const all = (sql, ...a) => q(sql).all(...a);
export const run = (sql, ...a) => q(sql).run(...a);
export function tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
export const kv = { get: (k) => { const r = get('SELECT v FROM kv WHERE k=?', k); return r ? JSON.parse(r.v) : null; }, set: (k, v) => run('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)) };
export const logAction = (id, action, detail = '') => run('INSERT INTO log(biz_id,at,action,detail) VALUES(?,?,?,?)', id, now(), action, String(detail));

const JSONS = ['socials', 'findings', 'good', 'facts', 'shots', 't_findings', 't_good', 't_facts', 't_shots'];
export function hydrate(r) {
  if (!r) return null; const o = { ...r };
  for (const k of JSONS) { try { o[k] = o[k] == null ? null : JSON.parse(o[k]); } catch { o[k] = null; } }
  o.socials ??= []; o.findings ??= []; o.good ??= []; o.shots ??= {}; return o;
}
export const biz = (id) => hydrate(get('SELECT * FROM biz WHERE id=?', id));
export function update(id, patch) {
  const ks = Object.keys(patch); if (!ks.length) return;
  db.prepare(`UPDATE biz SET ${ks.map((k) => `${k}=?`).join(',')} WHERE id=?`).run(...ks.map((k) => { const v = patch[k]; return JSONS.includes(k) && v != null ? JSON.stringify(v) : v === undefined ? null : typeof v === 'boolean' ? Number(v) : v; }), id);
}

/** Same business already stored? Phone first, then own domain, then same name in the same place. */
export function findSame(b) {
  if (b.phone) { const r = get('SELECT id,name_key FROM biz WHERE phone=?', b.phone); if (r) return r.id; }
  if (b.site_root) { const r = get('SELECT id FROM biz WHERE site_root=?', b.site_root); if (r) return r.id; }
  const key = normName(b.name);
  if (key.length >= 4) {
    for (const r of all('SELECT id,postcode,phone FROM biz WHERE name_key=?', key)) if (!b.postcode || !r.postcode || r.postcode === b.postcode) return r.id;
  }
  return null;
}
/** Adds a business, or fills the gaps of the one already stored. Returns 'added' | 'merged'. */
export function upsert(b) {
  const same = findSame(b);
  if (same) {
    const old = get('SELECT * FROM biz WHERE id=?', same); const patch = {};
    for (const k of ['address', 'postcode', 'locality', 'email', 'hours', 'listed_site', 'lat', 'lon', 'phone', 'phone_kind', 'phone_show']) if (!old[k] && b[k]) patch[k] = b[k];
    if (patch.phone && get('SELECT 1 FROM biz WHERE phone=? AND id<>?', patch.phone, same)) { delete patch.phone; delete patch.phone_kind; delete patch.phone_show; }
    const soc = new Set(JSON.parse(old.socials || '[]')); const n = soc.size; for (const s of b.socials || []) soc.add(s); if (soc.size > n) patch.socials = [...soc];
    if (old.status === 'none' && ((patch.listed_site && ['lead', 'look'].includes(old.stage)) || ((patch.phone || patch.email) && old.stage === 'out' && /^No phone or email/.test(old.note || '')))) patch.prio = 1; // something new turned up: look again before anyone calls
    if (!(old.source || '').split('+').includes(b.source)) { patch.source = [old.source, b.source].filter(Boolean).join('+'); patch.confidence = Math.min(1, Math.max(old.confidence || 0, b.confidence || 0) + 0.1); }
    update(same, patch); return 'merged';
  }
  const id = hash(`${b.source}|${b.source_ref || ''}|${b.name}|${b.postcode || ''}|${b.phone || ''}`);
  const row = { id, name_key: normName(b.name), added_at: now(), socials: [], ...b };
  const ks = Object.keys(row);
  db.prepare(`INSERT OR IGNORE INTO biz(${ks.join(',')}) VALUES(${ks.map(() => '?').join(',')})`).run(...ks.map((k) => (JSONS.includes(k) ? JSON.stringify(row[k]) : row[k] ?? null)));
  return 'added';
}
export const neverAdd = (kind, value, why) => value && run('INSERT OR REPLACE INTO never(kind,value,why,at) VALUES(?,?,?,?)', kind, value, why, now());
export const isNever = (b) => !!((b.phone && get("SELECT 1 FROM never WHERE kind='phone' AND value=?", b.phone)) || (b.email && get("SELECT 1 FROM never WHERE kind='email' AND value=?", b.email)) || (b.site_root && get("SELECT 1 FROM never WHERE kind='site' AND value=?", b.site_root)) || get("SELECT 1 FROM never WHERE kind='name' AND value=?", `${normName(b.name)}|${b.postcode || ''}`));
/** One copy a day, the last five are kept. */
export function backup() {
  const f = path.join(DATA, `backup-${new Date().toISOString().slice(0, 10)}.db`); if (fs.existsSync(f)) return f;
  db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); for (const x of fs.readdirSync(DATA).filter((n) => /^backup-.*\.db$/.test(n)).sort().slice(0, -5)) fs.rmSync(path.join(DATA, x), { force: true }); return f;
}
export const close = () => db.close();
export { rootDomain };
