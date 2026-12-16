import fs from 'node:fs';
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) { console.error(`This needs Node 22.13 or newer. You have ${process.versions.node}.\nInstall it from https://nodejs.org (the LTS button), or run: nvm install 22`); process.exit(1); }
const [cmd = 'app', ...args] = process.argv.slice(2);

if (cmd === 'app') {
  const { startApp } = await import('./server.js');
  try { await startApp({ open: !args.includes('--no-open') }); } catch (e) {
    if (e.code === 'EADDRINUSE') { const { loadConfig } = await import('./config.js'); const url = `http://localhost:${loadConfig().port}`; console.log(`Finder is already running at ${url}`); if (process.platform === 'darwin') (await import('node:child_process')).spawn('open', [url]); } else throw e;
  }
} else if (cmd === 'run') {
  process.env.FINDER_VERBOSE = '1'; const { runOnce } = await import('./pipeline.js'); const n = Number(args[0]) || undefined; process.exitCode = (await runOnce({ target: n })) === 'failed' ? 1 : 0;
} else if (cmd === 'check') {
  // npm run check -- salon.be hair   -> shows what the robot sees on one site, stores nothing
  const { cleanUrl, rootDomain } = await import('./util.js'); const url = cleanUrl(args[0]); if (!url) { console.log('Use: npm run check -- website.be hair'); process.exit(1); }
  const { probe } = await import('./website.js'); const { audit, closeBrowser } = await import('./audit/audit.js'); const { findings, goods, decide } = await import('./score.js'); const { SECTOR } = await import('./sectors.js'); const { BUILDER } = await import('./sources/common.js');
  const s = SECTOR[args[1]] || SECTOR.other; const p = await probe(url); console.log(`${url}: ${p.state}${p.why ? ` (${p.why})` : ''}`);
  if (['live', 'badcert'].includes(p.state)) { const a = await audit(p.finalUrl, { id: 'c0de' + rootDomain(url).replace(/[^a-f0-9]/g, ''), wants: s.wants }); if (a.state !== 'ok') console.log(a.state, a.why); else { const l = findings(a.facts, s.id, { certWhy: p.certWhy, has: a.has, builder: BUILDER.test(new URL(a.finalUrl).hostname) ? new URL(a.finalUrl).hostname : null }); const v = decide(l); console.log(`\nJudged as: ${s.label}. Decision: ${v.verdict.toUpperCase()} (need ${v.need}/100)\n`); for (const x of l) console.log(`  [${'!'.repeat(x.level)}] ${x.title}: ${x.seen}`); console.log(`\n  Good: ${goods(a.facts).join(', ') || 'nothing special'}`); } await closeBrowser(); }
} else if (cmd === 'import') {
  const { ingest } = await import('./pipeline.js'); const { parseText } = await import('./sources/list.js'); const { loadConfig } = await import('./config.js'); console.log(ingest(parseText(fs.readFileSync(args[0], 'utf8')), { cfg: loadConfig(), strict: false }));
} else if (cmd === 'doctor') {
  const t = async (name, fn) => { try { console.log(`  ok    ${name}${((r) => (r ? `: ${r}` : ''))(await fn())}`); } catch (e) { console.log(`  FAIL  ${name}: ${e.message}`); process.exitCode = 1; } };
  const { online, request } = await import('./net.js'); const { getBrowser, closeBrowser } = await import('./audit/audit.js'); const { latestRelease } = await import('./sources/overture.js'); const { loadConfig } = await import('./config.js'); const c = loadConfig();
  console.log('\nChecking Finder\n'); await t('Node', () => process.versions.node); await t('Settings file', () => { if (c.problem) throw new Error(c.problem); return c.areas.join(', '); });
  await t('Database', async () => { const { counts } = await import('./actions.js'); const n = counts(); return `${n.all} businesses, ${n.call} to call`; }); await t('Hidden browser', async () => (await getBrowser()).version()); await closeBrowser();
  await t('Internet', async () => { if (!(await online())) throw new Error('no connection'); }); await t('Overture Maps', () => latestRelease()); await t('OpenStreetMap', async () => { const r = await request('https://overpass-api.de/api/status', { timeout: 15000 }); if (r.status !== 200) throw new Error(`answer ${r.status}`); });
  console.log(`  ${c.keys.firecrawl ? 'ok   ' : 'off  '} Web search (Firecrawl key)\n  ${c.keys.anthropic ? 'ok   ' : 'off  '} AI look (Anthropic key)\n`); process.exit();
} else console.log('Commands: npm start, npm run find, npm run check -- website.be hair, npm run doctor');
