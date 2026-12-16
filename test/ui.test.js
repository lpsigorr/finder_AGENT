// Opens the real call desk in a browser and clicks through a working day.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path'; import fs from 'node:fs';
import { start } from './sites.js';

if (!process.env.FINDER_CHILD) {
  const net = await start(); const { spawn } = await import('node:child_process');
  test('call desk suite', { timeout: 300000 }, async () => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k))); const data = path.join(net.dir, 'data'); fs.mkdirSync(data); fs.writeFileSync(path.join(data, 'c.json'), '{"port":4799,"autoRun":false,"me":{"name":"Igor Test"}}');
    const code = await new Promise((r) => { const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', new URL(import.meta.url).pathname], { env: { ...env, NODE_TEST_CONTEXT: '', FINDER_CHILD: '1', NODE_EXTRA_CA_CERTS: net.ca, FINDER_TEST_MAP: JSON.stringify(net.map), FINDER_DATA: data, FINDER_CONFIG: path.join(data, 'c.json'), FINDER_NO_AUTO: '1', FIRECRAWL_API_KEY: '', ANTHROPIC_API_KEY: '' }, stdio: 'inherit' }); c.on('exit', r); });
    net.stop(); assert.equal(code, 0);
  });
} else {
  const { startApp } = await import('../src/server.js'); const { chromium } = await import('playwright'); const db = await import('../src/db.js');
  for (const a of ['brussels']) db.kv.set(`loaded:${a}`, { from: { 'Overture Maps': db.now(), OpenStreetMap: db.now() }, sectors: 'roofing|' }); // no map download in tests
  const server = await startApp({ open: false }); const b = await chromium.launch({ args: ['--no-proxy-server'] }); after(async () => { await b.close(); server.closeAllConnections(); server.close(); });
  const URL_ = 'http://localhost:4799'; const shots = process.env.FINDER_UI_SHOTS; const snap = async (p, n) => { if (shots) await p.screenshot({ path: path.join(shots, n + '.png') }); };
  const errors = []; const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/400|Failed to load/.test(m.text())) errors.push(m.text()); }); p.setDefaultTimeout(20000);

  test('other websites cannot reach it', async () => { for (const h of [{ host: 'evil.test:4799' }, { origin: 'https://evil.test' }]) { const r = await new Promise(async (ok) => { const http = await import('node:http'); http.get({ port: 4799, host: '127.0.0.1', path: '/api/state', headers: { host: 'localhost:4799', ...h } }, (x) => ok(x.statusCode)); }); assert.equal(r, 403); } assert.equal((await fetch(URL_ + '/..%2f..%2fpackage.json')).status, 404); assert.equal((await fetch(URL_ + '/%2e%2e/src/db.js')).status, 404); });
  test('a working day', { timeout: 200000 }, async () => {
    await p.goto(URL_); await p.waitForSelector('text=No one to call yet'); await snap(p, '1-empty');
    await p.click('#add'); await p.fill('#tx', 'Barber Nobook, nobook.test, 02 123 45 67, 1050\nGarage <b>Peeters</b>, old2009.test, 0470 98 76 54, 1070\nChez Vide, 0470 11 22 33, 1060\nBloque SA, blocked.test, 0470 99 88 00, 1080\nSalon Good Coiffure, salongood.test, 1060'); await p.click('#go'); await p.waitForSelector('text=5 added'); await snap(p, '2-add'); await p.click('[data-x]');
    await p.click('#run'); await p.waitForSelector('#run:has-text("Stop")'); await p.waitForFunction(() => document.querySelector('#run').textContent === 'Find leads', null, { timeout: 120000 }); await p.waitForFunction(() => document.querySelectorAll('.item').length === 3);
    await p.click('.item:has-text("Garage")'); await p.waitForSelector('h2:has-text("Garage <b>Peeters</b>")'); await p.waitForSelector('.shots img'); assert.ok(await p.locator('.script mark').count()); assert.match(await p.locator('.script .key').innerText(), /sur GSM|non sécurisé|mise en page/); await snap(p, '3-lead'); await p.click('.shots .ph'); await p.waitForSelector('dialog img'); await snap(p, '4-zoom'); await p.keyboard.press('Escape');
    await p.click('[data-lang=nl]'); assert.match(await p.locator('.script').innerText(), /Ik weet niet/); await p.fill('#cn', 'Jean'); await p.fill('#mn', 'Veut des photos');
    await p.keyboard.press('Escape'); await p.locator('h2').first().click(); await p.keyboard.press('v'); await p.waitForSelector('dialog:has-text("now build the draft")'); assert.match(await p.locator('dialog').innerText(), /Jean/); await snap(p, '5-video'); await p.click('dialog [data-c=b]'); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /one-page website draft/); await p.click('dialog [data-x]');
    assert.equal(await p.locator('.item').count(), 2); await p.click('#toast button'); await p.waitForFunction(() => document.querySelectorAll('.item').length === 3); await p.waitForSelector('h2:has-text("Garage")'); assert.equal(await p.inputValue('#cn'), 'Jean'); await p.click('[data-act=video]'); await p.click('dialog [data-x]');
    await p.click('[data-v=planned]'); await p.waitForSelector('.item:has-text("Garage")'); assert.match(await p.locator('#lead').innerText(), /Video promised/); await snap(p, '6-planned');
    await p.click('[data-v=call]'); await p.click('.item:has-text("Chez Vide")'); await p.waitForSelector('text=Look at the Google profile first'); await snap(p, '7-check'); await p.fill('#has input', 'salongood.test'); await p.click('#has button'); await p.waitForFunction(() => !document.querySelector('.item')?.parentElement.innerText.includes('Chez Vide'), null, { timeout: 90000 });
    await p.click('[data-v=look]'); await p.waitForSelector('h2:has-text("Bloque")'); await p.click('[data-act=call]'); await p.click('[data-v=call]'); await p.waitForSelector('.item:has-text("Bloque")'); await p.click('.item:has-text("Bloque")'); await p.waitForSelector('h2:has-text("Bloque")');
    await p.click('[data-act=later]'); await p.waitForSelector('input[type=datetime-local]'); await p.click('dialog button.main'); await p.waitForFunction(() => document.querySelectorAll('.item').length === 1); await p.click('.item'); await p.click('[data-act=never]'); await p.waitForSelector('text=No one to call yet');
    await p.click('[data-v=done]'); await p.waitForSelector('.item:has-text("Nobook")'); await p.click('[data-act=undo]'); await p.waitForFunction(() => !document.querySelector('.item')); await p.fill('#q', 'nobook'); await p.waitForSelector('.item:has-text("Nobook")'); await p.fill('#q', '');
    await p.click('#settings'); await p.fill('[name=t]', '12'); await snap(p, '8-settings'); await p.click('dialog button.main'); await p.waitForSelector('text=Settings saved'); assert.equal(JSON.parse(fs.readFileSync(process.env.FINDER_CONFIG, 'utf8')).dailyTarget, 12); assert.equal(JSON.parse(fs.readFileSync(process.env.FINDER_CONFIG, 'utf8')).me.name, 'Igor Test');
    const c = await (await fetch(URL_ + '/api/export.csv')).text(); assert.match(c, /Garage/);
    const m = await b.newPage({ viewport: { width: 390, height: 844 } }); await m.goto(URL_); await m.waitForSelector('.item'); assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'fits a phone'); await snap(m, '9-phone'); await m.close();
    assert.deepEqual(errors, []);
  });
}
