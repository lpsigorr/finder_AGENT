// One careful HTTP client for checking sites. It tells apart "dead", "blocked", "bad certificate"
// and "my own internet is down", because calling a live site dead would ruin a phone call.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';

export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

// Tests map fake hostnames to a local server: FINDER_TEST_MAP='{"salon.test":"127.0.0.1:8080"}'
const TEST_MAP = process.env.FINDER_TEST_MAP ? JSON.parse(process.env.FINDER_TEST_MAP) : null;
export const testMap = TEST_MAP;

const blocked = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(a, p, 'ipv4');
blocked.addAddress('::1', 'ipv6'); blocked.addAddress('::', 'ipv6'); blocked.addSubnet('fc00::', 7, 'ipv6'); blocked.addSubnet('fe80::', 10, 'ipv6');
export const isPrivateIp = (ip) => {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (m) ip = m[1];
  const v = net.isIP(ip); return v ? blocked.check(ip, v === 6 ? 'ipv6' : 'ipv4') : false;
};
const err = (code, message) => Object.assign(new Error(message || code), { code });

export function lookup(hostname, opts, cb) {
  if (TEST_MAP) return cb(err('ENOTFOUND')); // tests never touch the real internet
  dns.lookup(hostname, { ...opts, all: true }, (e, list) => {
    if (e) return cb(e);
    const ok = list.filter((x) => !isPrivateIp(x.address));
    if (!ok.length) return cb(err('EPRIVATE', 'Address is on a private network'));
    return opts.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
  });
}

function once(url, { method = 'GET', timeout = 12000, maxBytes = 3e6, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url); const tls = u.protocol === 'https:';
    const opt = {
      method, hostname: u.hostname, port: u.port || (tls ? 443 : 80), path: u.pathname + u.search, lookup, timeout,
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'fr-BE,fr;q=0.9,nl-BE;q=0.8,en;q=0.7', 'accept-encoding': 'gzip, deflate, br', ...headers },
    };
    if (TEST_MAP) {
      const t = TEST_MAP[(tls ? 'https://' : 'http://') + u.hostname] ?? (tls ? undefined : TEST_MAP[u.hostname]);
      if (!t) return reject(err(Object.keys(TEST_MAP).some((k) => k.endsWith(u.hostname)) ? 'ECONNREFUSED' : 'ENOTFOUND'));
      const [h, p] = t.split(':'); Object.assign(opt, { hostname: h, port: Number(p), lookup: undefined, servername: tls ? u.hostname : undefined });
      opt.headers.host = u.hostname;
    } else if (net.isIP(u.hostname.replace(/[[\]]/g, '')) && isPrivateIp(u.hostname.replace(/[[\]]/g, ''))) return reject(err('EPRIVATE'));
    let done = false; const fail = (e) => { if (!done) { done = true; clearTimeout(hard); reject(e); } };
    const req = (tls ? https : http).request(opt, (res) => {
      const enc = res.headers['content-encoding']; let stream = res;
      if (enc === 'gzip' || enc === 'deflate') stream = res.pipe(zlib.createUnzip());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      const chunks = []; let size = 0;
      const finish = () => { if (done) return; done = true; clearTimeout(hard); resolve({ url, status: res.statusCode, headers: res.headers, buffer: Buffer.concat(chunks), get body() { return decode(this.buffer, res.headers['content-type']); } }); };
      stream.on('data', (c) => { size += c.length; if (size <= maxBytes) chunks.push(c); else { finish(); req.destroy(); } });
      stream.on('end', finish); stream.on('error', (e) => (chunks.length ? finish() : fail(e))); res.on('error', fail);
    });
    const hard = setTimeout(() => { fail(err('ETIMEDOUT', 'Timed out')); req.destroy(); }, timeout + 3000);
    req.on('timeout', () => { fail(err('ETIMEDOUT', 'Timed out')); req.destroy(); });
    req.on('error', fail);
    if (body) req.write(body);
    req.end();
  });
}
function decode(buf, type = '') {
  let cs = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 2048).toString('latin1'))?.[1] || 'utf-8';
  try { return new TextDecoder(cs).decode(buf); } catch { return buf.toString('utf8'); }
}

/** Follows up to 6 redirects. Adds finalUrl and chain. */
export async function request(url, opts = {}) {
  let cur = url; const chain = []; const jar = new Map();
  for (let i = 0; i < 7; i++) {
    const host = new URL(cur).hostname;
    const cookie = jar.has(host) ? [...jar.get(host)].map(([k, v]) => `${k}=${v}`).join('; ') : '';
    const r = await once(cur, cookie ? { ...opts, headers: { ...opts.headers, cookie } } : opts);
    const sc = r.headers['set-cookie']; if (sc) { const m = jar.get(host) || new Map(); for (const c of sc) { const [k, ...v] = c.split(';')[0].split('='); m.set(k.trim(), v.join('=')); } jar.set(host, m); }
    chain.push({ url: cur, status: r.status });
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location && opts.redirect !== false) {
      let next; try { next = new URL(r.headers.location, cur); } catch { return Object.assign(r, { finalUrl: cur, chain }); }
      if (!/^https?:$/.test(next.protocol)) return Object.assign(r, { finalUrl: cur, chain });
      if (opts.stopAt?.(next.toString())) return Object.assign(r, { finalUrl: next.toString(), chain, stopped: true });
      cur = next.toString(); continue;
    }
    return Object.assign(r, { finalUrl: cur, chain });
  }
  throw err('ETOOMANYREDIRECTS', 'Redirects in a loop');
}

// Certificate problems a visitor really sees. An incomplete chain is left out: browsers repair it silently.
export const TLS_BAD = {
  CERT_HAS_EXPIRED: 'certificate expired', ERR_TLS_CERT_ALTNAME_INVALID: 'certificate is for another address',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'self-signed certificate', SELF_SIGNED_CERT_IN_CHAIN: 'self-signed certificate',
};
export const TLS_SOFT = new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_GET_ISSUER_CERT']);

export async function online() {
  if (TEST_MAP) return !globalThis.FINDER_OFFLINE;
  const tries = await Promise.all(['https://www.google.com/generate_204', 'https://www.wikipedia.org/', 'https://www.belgium.be/'].map((u) => request(u, { timeout: 8000, maxBytes: 1000 }).then(() => true, () => false)));
  return tries.filter(Boolean).length >= 1;
}

/** Minimal robots.txt check for our generic user agent. */
export async function robotsFor(origin) {
  let rules = [];
  try {
    const r = await request(origin + '/robots.txt', { timeout: 6000, maxBytes: 2e5 });
    if (r.status === 200 && !/<html/i.test(r.body.slice(0, 300))) {
      let on = false; let lastAgent = false;
      for (const line of r.body.split(/\r?\n/)) {
        const m = /^\s*(user-agent|disallow|allow)\s*:\s*([^#]*)/i.exec(line); if (!m) continue;
        const k = m[1].toLowerCase(); const v = m[2].trim();
        if (k === 'user-agent') { on = lastAgent ? on || v === '*' : v === '*'; lastAgent = true; } else { lastAgent = false; if (on && v) rules.push([k === 'allow', v]); }
      }
    }
  } catch { /* no robots.txt means no restrictions */ }
  const match = (p, path) => new RegExp('^' + p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\?\$$/, '$')).test(path);
  return (path) => { let best = [-1, true]; for (const [allow, p] of rules) { try { if (match(p, path) && p.length >= best[0]) best = [p.length, p.length === best[0] ? best[1] || allow : allow]; } catch { /* odd pattern */ } } return best[1]; };
}
