// The call desk: a small page that only this computer can open.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as db from './db.js';
import { AREAS, loadConfig, ROOT, saveConfig, SHOTS } from './config.js';
import { SECTORS } from './sectors.js';
import { GROUP } from './score.js';
import { act, counts, csv, list } from './actions.js';
import { brief, callScript, email, lead, whatsapp } from './pitch.js';
import { asked, checkNow, ingest, langFor, runOnce, state, stop } from './pipeline.js';
import { parseText, readDirectory } from './sources/list.js';
import { communeOf } from './util.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const PUB = path.join(ROOT, 'public');
const slim = (b) => ({ ...b, town: communeOf(b.postcode, b.locality), problem: lead(b)?.title || (b.findings[0]?.title ?? ''), findings: undefined, fcount: b.findings.length });
function full(id) {
  const b = db.biz(id); if (!b) return null; const cfg = loadConfig(); b.lang = langFor(b); b.town = communeOf(b.postcode, b.locality);
  const history = db.all('SELECT at,action FROM log WHERE biz_id=? ORDER BY id DESC LIMIT 20', id); const look = b.facts ? { pages: b.facts.pagesRead, updated: b.facts.updated, builder: b.facts.desktop?.old?.builder } : null;
  const out = { ...b, groups: GROUP, script: callScript(b, cfg.me), whatsapp: whatsapp(b, cfg.me), mail: email(b, cfg.me), brief: brief(b), history, look }; delete out.facts; return out;
}
const settings = (c) => ({ areas: c.areas, skipSectors: c.skipSectors, dailyTarget: c.dailyTarget, maxChecksPerRun: c.maxChecksPerRun, autoRun: c.autoRun, problem: c.problem, hasSearch: !!c.keys.firecrawl, hasAi: !!c.keys.anthropic });

export function createServer(port) {
  const okHost = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  return http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json; charset=utf-8', extra = {}) => { const b = Buffer.isBuffer(body) ? body : typeof body === 'string' ? body : JSON.stringify(body); res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'", ...extra }); res.end(b); };
    try {
      // Other websites open in your browser must not be able to read or change this list.
      if (!okHost.has(req.headers.host)) return send(403, { error: 'Not allowed' });
      if (req.headers.origin && !okHost.has(req.headers.origin.replace(/^http:\/\//, ''))) return send(403, { error: 'Not allowed' });
      const u = new URL(req.url, `http://localhost:${port}`); const p = decodeURIComponent(u.pathname);
      if (req.method === 'GET') {
        if (p === '/api/state') return send(200, { run: { ...state, lines: state.lines.slice(-60) }, counts: counts(), settings: settings(loadConfig()), last: db.get("SELECT * FROM runs WHERE state<>'running' ORDER BY id DESC LIMIT 1") || null, sectors: SECTORS.map((s) => ({ id: s.id, label: s.label })), areas: Object.entries(AREAS).map(([id, a]) => ({ id, label: a.label })) });
        if (p === '/api/asked') return send(200, { state: asked.get(u.searchParams.get('id')) || 'none' });
        if (p === '/api/leads') return send(200, list(u.searchParams.get('view') || 'call', { search: (u.searchParams.get('q') || '').slice(0, 80).trim(), sector: u.searchParams.get('sector') || '' }).map(slim));
        const m = /^\/api\/lead\/([a-f0-9]+)$/.exec(p); if (m) { const b = full(m[1]); return b ? send(200, b) : send(404, { error: 'Not found' }); }
        if (p === '/api/export.csv') return send(200, csv(), 'text/csv; charset=utf-8', { 'content-disposition': `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"` });
        const shot = /^\/shots\/([a-f0-9]+-(?:phone|phonelong|desktop)\.jpg)$/.exec(p); const file = shot ? path.join(SHOTS, shot[1]) : path.join(PUB, p === '/' ? 'index.html' : path.normalize(p).replace(/^([/\\]|\.\.)+/, ''));
        if (!shot && !file.startsWith(PUB + path.sep)) return send(403, { error: 'Not allowed' });
        if (fs.existsSync(file) && fs.statSync(file).isFile()) return send(200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
        return send(404, { error: 'Not found' });
      }
      if (req.method !== 'POST' || !/^application\/json/.test(req.headers['content-type'] || '')) return send(405, { error: 'Not allowed' });
      let raw = ''; for await (const c of req) { raw += c; if (raw.length > 3e6) return send(413, { error: 'That list is too long. Paste it in parts.' }); }
      let d; try { d = JSON.parse(raw || '{}'); } catch { return send(400, { error: 'Bad request' }); }
      const m = /^\/api\/lead\/([a-f0-9]+)\/(\w+)$/.exec(p);
      if (m) { const b = act(m[1], m[2], d); if (['hassite', 'recheck'].includes(m[2])) { const queued = state.running; checkNow(b.id).catch((e) => asked.set(b.id, `failed: ${e.message}`)); return send(200, { ...full(b.id), queued }); } return send(200, full(b.id)); }
      if (p === '/api/run') { if (state.running) return send(409, { error: 'Already searching' }); runOnce({}); return send(200, { ok: true }); }
      if (p === '/api/stop') { stop(); return send(200, { ok: true }); }
      if (p === '/api/import') {
        const cfg = loadConfig(); const raws = d.url ? await readDirectory(d.url) : parseText(d.text); if (!raws.length) return send(400, { error: 'No businesses found in there. One per line works best: name, website, phone, postcode.' });
        const r = ingest(raws, { cfg, strict: false }); return send(200, { ...r, found: raws.length });
      }
      if (p === '/api/settings') {
        const patch = {}; if (Array.isArray(d.areas) && d.areas.some((a) => AREAS[a])) patch.areas = d.areas.filter((a) => AREAS[a]); if (Array.isArray(d.skipSectors)) patch.skipSectors = d.skipSectors.filter((x) => SECTORS.some((s) => s.id === x));
        if (Number(d.dailyTarget) >= 1) patch.dailyTarget = Math.min(500, Math.round(Number(d.dailyTarget))); if (typeof d.autoRun === 'boolean') patch.autoRun = d.autoRun; return send(200, settings(saveConfig(patch)));
      }
      return send(404, { error: 'Not found' });
    } catch (e) { if (!res.headersSent) send(400, { error: e.message || 'Something went wrong' }); else res.end(); }
  });
}
export async function startApp({ open = true } = {}) {
  const cfg = loadConfig(); const port = cfg.port; const server = createServer(port); const url = `http://localhost:${port}`;
  db.run("UPDATE runs SET state='interrupted', ended=COALESCE(ended,started) WHERE state='running'");
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  try { db.backup(); } catch (e) { console.log(`  No backup today: ${e.message}`); }
  console.log(`\n  Finder is open at ${url}\n  Keep this window open while you work. Close it, or press Ctrl+C, to stop.\n`);
  if (open && process.platform === 'darwin') { const { spawn } = await import('node:child_process'); spawn('open', [url], { stdio: 'ignore', detached: true }).unref(); }
  const auto = () => { const c = loadConfig(); if (!c.autoRun || state.running) return; const last = db.get("SELECT started FROM runs WHERE state IN ('done','stopped') ORDER BY id DESC LIMIT 1"); const tried = db.get('SELECT started FROM runs ORDER BY id DESC LIMIT 1'); const today = new Date().toDateString(); if (last && new Date(last.started).toDateString() === today) return; if (tried && Date.now() - Date.parse(tried.started) < 3600000) return; if (new Date().getHours() >= 6) runOnce({}); };
  if (process.env.FINDER_NO_AUTO !== '1') { setTimeout(auto, 1500); setInterval(auto, 600000).unref(); }
  return server;
}
