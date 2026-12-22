// Reads finder.config.json and .env. Every setting has a safe default, so a missing or half-edited file never breaks a run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.FINDER_DATA || path.join(ROOT, 'data');
export const SHOTS = path.join(DATA, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const DEFAULTS = {
  me: { name: 'Igor Lopes Oliveira', phone: '+32 474 90 47 78', site: 'https://www.lpsigorr.com/' },
  areas: ['brussels'],
  dailyTarget: 30, maxChecksPerRun: 200, maxSearchesPerRun: 60, autoRun: true, speed: 4,
  skipSectors: ['roofing'], onlySectors: [], skipNames: ['prolux', 'farco'],
  recheckFineAfterDays: 180, port: 4747,
  ai: { model: 'claude-haiku-5-5', maxPerRun: 60 },
  mode: 'websites', trades: { kinds: [], dailyTarget: 30, proof: false }, vault: '',
};
// Boxes are [west, south, east, north]. Postcodes keep the result inside the area.
export const AREAS = {
  brussels: { label: 'Brussels (19 communes)', box: [4.244, 50.763, 4.482, 50.914], postcodes: [[1000, 1299]] },
  brabant_around: { label: 'Around Brussels (Zaventem, Vilvoorde, Halle, Dilbeek, Tervuren...)', box: [4.15, 50.70, 4.62, 50.98], postcodes: [[1500, 1999], [3080, 3090]] },
  walloon_brabant: { label: 'Walloon Brabant (Waterloo, Wavre, Nivelles...)', box: [4.20, 50.54, 4.95, 50.79], postcodes: [[1300, 1499]] },
  leuven: { label: 'Leuven', box: [4.62, 50.83, 4.79, 50.94], postcodes: [[3000, 3079]] },
  antwerp: { label: 'Antwerp', box: [4.28, 51.14, 4.52, 51.30], postcodes: [[2000, 2199], [2600, 2660]] },
  ghent: { label: 'Ghent', box: [3.62, 50.98, 3.83, 51.14], postcodes: [[9000, 9099]] },
  liege: { label: 'Liège', box: [5.48, 50.57, 5.69, 50.69], postcodes: [[4000, 4099]] },
  namur: { label: 'Namur', box: [4.75, 50.42, 4.95, 50.52], postcodes: [[5000, 5199]] },
  charleroi: { label: 'Charleroi', box: [4.35, 50.36, 4.52, 50.47], postcodes: [[6000, 6099]] },
  bruges: { label: 'Bruges', box: [3.14, 51.15, 3.29, 51.27], postcodes: [[8000, 8099], [8200, 8310]] },
};
export const inArea = (area, postcode) => AREAS[area].postcodes.some(([a, b]) => Number(postcode) >= a && Number(postcode) <= b);

export const CONFIG_FILE = process.env.FINDER_CONFIG || path.join(ROOT, 'finder.config.json');
const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Number(v))) : d);
const strs = (v, d) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : d);

export function loadConfig() {
  let raw = {}; let problem = null;
  try { raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') problem = `finder.config.json could not be read (${e.message}). Default settings are used.`; }
  const c = { ...DEFAULTS, ...raw, me: { ...DEFAULTS.me, ...raw.me }, ai: { ...DEFAULTS.ai, ...raw.ai }, trades: { ...DEFAULTS.trades, ...raw.trades } };
  c.areas = strs(c.areas, DEFAULTS.areas).filter((a) => AREAS[a]); if (!c.areas.length) c.areas = DEFAULTS.areas;
  c.dailyTarget = num(c.dailyTarget, 30, 1, 500); c.maxChecksPerRun = num(c.maxChecksPerRun, 200, 1, 3000);
  c.maxSearchesPerRun = num(c.maxSearchesPerRun, 60, 0, 2000); c.speed = num(c.speed, 4, 1, 8); c.port = num(c.port, 4747, 1024, 65535);
  c.recheckFineAfterDays = num(c.recheckFineAfterDays, 180, 1, 3650); c.autoRun = c.autoRun !== false;
  c.skipSectors = strs(c.skipSectors, DEFAULTS.skipSectors); c.onlySectors = strs(c.onlySectors, []); c.skipNames = strs(c.skipNames, DEFAULTS.skipNames);
  c.ai.maxPerRun = num(c.ai.maxPerRun, 60, 0, 1000);
  c.mode = c.mode === 'trades' ? 'trades' : 'websites'; c.trades.kinds = strs(c.trades.kinds, []); c.trades.dailyTarget = num(c.trades.dailyTarget, 30, 1, 500); c.trades.proof = c.trades.proof === true; c.vault = typeof c.vault === 'string' ? c.vault.trim() : '';
  c.problem = problem; c.keys = keys();
  return c;
}
export function saveConfig(patch) {
  let raw = {}; try { raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') fs.copyFileSync(CONFIG_FILE, CONFIG_FILE.replace(/\.json$/, '.bak.json')); /* keep the broken file, start from defaults */ }
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ ...DEFAULTS, ...raw, ...patch }, null, 2) + '\n');
  return loadConfig();
}
function keys() {
  const env = {};
  try {
    for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z_]+)\s*=\s*["']?([^"'\s#]+)/.exec(line); if (m) env[m[1]] = m[2]; }
  } catch { /* optional file */ }
  const g = (k) => process.env[k] || env[k] || '';
  return { firecrawl: g('FIRECRAWL_API_KEY'), anthropic: g('ANTHROPIC_API_KEY') };
}
