// Overture Maps: open data on 60M+ places (Meta, Microsoft, Foursquare, AllThePlaces...), free to keep and reuse.
// It is the main source because, unlike Google Maps, its licence allows storing the list.
import fs from 'node:fs';
import path from 'node:path';
import { request } from '../net.js';
import { AREAS, DATA } from '../config.js';

const BUCKET = 'https://overturemaps-us-west-2.s3.amazonaws.com';
export async function latestRelease(fetcher = request) {
  const r = await fetcher(`${BUCKET}/?list-type=2&prefix=release/&delimiter=/`, { timeout: 20000 });
  const all = [...r.body.matchAll(/<Prefix>release\/(\d{4}-\d{2}-\d{2}\.\d+)\/<\/Prefix>/g)].map((m) => m[1]).sort();
  if (!all.length) throw new Error('Could not read the list of Overture releases');
  return all.at(-1);
}
const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;

export async function download(area, { release, files, log = () => {} } = {}) {
  const { DuckDBInstance } = await import('@duckdb/node-api');
  release ||= files ? 'local' : await latestRelease();
  const out = path.join(DATA, `overture-${area}-${release}.ndjson`);
  if (!files && fs.existsSync(out) && fs.statSync(out).size > 1000) { log(`Using the ${release} map data already on this Mac`); return out; }
  const [w, s, e, n] = AREAS[area].box;
  const inst = await DuckDBInstance.create(':memory:'); const c = await inst.connect();
  const tmp = out + '.part';
  try {
    if (!files) await c.run("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'; SET http_retries=5; SET http_timeout=120;");
    const src = files || `s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*`;
    const cols = (await c.runAndReadAll(`DESCRIBE SELECT * FROM read_parquet(${sqlStr(src)}, hive_partitioning=false) LIMIT 0`)).getRowObjects().map((r) => r.column_name);
    const opt = (k) => (cols.includes(k) ? k : `NULL AS ${k}`); // columns come and go between monthly releases
    log(`Downloading the ${release} map data for ${AREAS[area].label} (about 1 to 4 minutes, once a month)`);
    await c.run(`COPY (SELECT id, names, ${opt("categories")}, ${opt('taxonomy')}, ${opt('basic_category')}, confidence, ${opt("operating_status")}, ${["websites", "socials", "emails", "phones", "brand", "addresses"].map(opt).join(", ")},
        (bbox.xmin+bbox.xmax)/2 AS lon, (bbox.ymin+bbox.ymax)/2 AS lat
      FROM read_parquet(${sqlStr(src)}, hive_partitioning=false)
      WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}) TO ${sqlStr(tmp)} (FORMAT json)`);
    fs.renameSync(tmp, out);
    for (const f of fs.readdirSync(DATA)) if (f.startsWith(`overture-${area}-`) && path.join(DATA, f) !== out) fs.unlinkSync(path.join(DATA, f));
    return out;
  } finally { c.closeSync?.(); inst.closeSync?.(); fs.rmSync(tmp, { force: true }); }
}

/** Accepts both the raw Overture schema and the flat one used by data APIs. */
export function toRaw(p) {
  const a = p.addresses?.[0] || {}; const brand = p.brand?.names?.primary || (typeof p.brand === 'string' ? p.brand : p.brand?.name) || p.brand?.wikidata || null;
  const cats = [p.category, p.categories?.primary, p.taxonomy?.primary, p.basic_category, ...(p.taxonomy?.hierarchy || p.category_hierarchy || []).slice().reverse(), ...(p.categories?.alternate || [])].filter(Boolean);
  return {
    source: 'overture', ref: p.id, name: p.names?.primary || p.name, cats: [...new Set(cats)], confidence: p.confidence, status: p.operating_status,
    websites: p.websites || [], socials: p.socials || [], emails: p.emails || [], phones: p.phones || [], brand,
    address: a.freeform, postcode: a.postcode, locality: a.locality, lat: p.lat ?? p.latitude, lon: p.lon ?? p.longitude,
  };
}
export function* read(file) {
  const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(1 << 20); let rest = Buffer.alloc(0);
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null); if (!n) break;
      let chunk = Buffer.concat([rest, buf.subarray(0, n)]); let i;
      while ((i = chunk.indexOf(10)) >= 0) { const line = chunk.subarray(0, i).toString('utf8'); chunk = chunk.subarray(i + 1); if (line.trim()) { try { yield toRaw(JSON.parse(line)); } catch { /* skip a broken line */ } } }
      rest = Buffer.from(chunk);
    }
    if (rest.length) { try { yield toRaw(JSON.parse(rest.toString('utf8'))); } catch { /* incomplete last line */ } }
  } finally { fs.closeSync(fd); }
}
