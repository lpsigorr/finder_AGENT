// End to end: the whole run against the small fake internet in sites.js, with the real hidden browser.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { start } from './sites.js';
import { spawnSync } from 'node:child_process';

if (!process.env.FINDER_CHILD) { // node reads extra certificates only at startup, so the suite restarts itself once
  const net = await start(); const { spawn } = await import('node:child_process');
  test('fake internet suite', { timeout: 600000 }, async () => {
    const code = await new Promise((r) => { const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', new URL(import.meta.url).pathname], { env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k))), NODE_TEST_CONTEXT: '', FINDER_CHILD: '1', NODE_EXTRA_CA_CERTS: net.ca, FINDER_TEST_MAP: JSON.stringify(net.map), FINDER_DATA: path.join(net.dir, 'data'), FINDER_CONFIG: path.join(net.dir, 'data', 'c.json'), FIRECRAWL_API_KEY: '', ANTHROPIC_API_KEY: '' }, stdio: 'inherit' }); c.on('exit', r); });
    net.stop(); assert.equal(code, 0);
  });
} else {
  const { probe, findSite } = await import('../src/website.js'); const { audit, closeBrowser } = await import('../src/audit/audit.js'); const { findings, decide } = await import('../src/score.js'); const { SECTOR } = await import('../src/sectors.js'); const P = await import('../src/pipeline.js'); const db = await import('../src/db.js'); const { loadConfig } = await import('../src/config.js'); const { readDirectory, parseText } = await import('../src/sources/list.js'); const A = await import('../src/actions.js'); const { callScript, email, brief } = await import('../src/pitch.js');
  after(closeBrowser);
  const look = async (host, sector) => { const p = await probe(host); const a = await audit(p.finalUrl, { id: 'abc123', wants: SECTOR[sector].wants }); assert.equal(a.state, 'ok', `${host}: ${a.why}`); const l = findings(a.facts, sector, { certWhy: p.certWhy, has: a.has }); return { a, l, ids: l.map((x) => x.id), v: decide(l) }; };
  const is = (host, state) => test(`${host} is ${state}`, async () => { const p = await probe(host); assert.equal(p.state, state, p.why); });
  is('salongood.test', 'live'); is('parked.test', 'parked'); is('building.test', 'building'); is('error.test', 'dead'); is('gone.test', 'dead'); is('nowhere.test', 'dead'); is('blocked.test', 'blocked'); is('badcert.test', 'badcert'); is('loop.test', 'dead'); is('flaky.test', 'live'); is('cookieloop.test', 'live');

  for (const [h, s] of [['salongood.test', 'hair'], ['peintregood.test', 'trade'], ['lategood.test', 'hair'], ['widget.test', 'beauty'], ['tricky.test', 'hair']]) test(`${h} is left alone`, { timeout: 120000 }, async () => { const r = await look(h, s); assert.equal(r.v.verdict, 'fine', JSON.stringify(r.l, null, 1)); });
  const not = (host, sector, ids) => test(`${host} is not accused of ${ids}`, { timeout: 120000 }, async () => { const r = await look(host, sector); for (const i of ids) assert.ok(!r.ids.includes(i), JSON.stringify(r.l.find((x) => x.id === i))); });
  not('rdvframe.test', 'hair', ['no_booking', 'form_only']); not('splash.test', 'trade', ['thin', 'no_form', 'no_phone', 'no_gallery']); not('words.test', 'therapy', ['placeholder', 'covid', 'no_phone', 'no_booking']); not('words.test', 'hair', ['no_hours']); not('forms.test', 'trade', ['no_form']); not('contact503.test', 'trade', ['no_form', 'no_phone']); not('burger.test', 'trade', ['no_form', 'no_phone', 'no_gallery']);
  not('flags.test', 'wellness', ['no_booking', 'thin', 'no_phone']); not('appbook.test', 'hair', ['no_booking']); not('tapmenu.test', 'hair', ['no_booking']); not('shadow.test', 'tattoo', ['no_booking', 'thin', 'no_photos', 'no_phone']);
  test('a number next to a VAT number is read correctly', async () => { const r = await look('words.test', 'therapy'); assert.match(r.a.facts.phone.phoneText[0], /\(02\) 123 45 67/); assert.equal(r.a.facts.phone.phoneText.length, 1); });
  test('a page that freezes the browser is given up', { timeout: 120000 }, async () => { const a = await audit('https://frozen.test/', { id: 'abc124', wants: [] }); assert.equal(a.state, 'unsure'); const b = await audit('https://alerts.test/', { id: 'abc125', wants: [] }); assert.equal(b.state, 'ok', b.why); });
  const has = (host, sector, want, not = []) => test(`${host} shows ${want}`, { timeout: 120000 }, async () => { const r = await look(host, sector); for (const w of want) assert.ok(r.ids.includes(w), `${w} missing in ${JSON.stringify(r.l, null, 1)}`); for (const n of not) assert.ok(!r.ids.includes(n), `${n} should not be there: ${JSON.stringify(r.l.find((x) => x.id === n))}`); assert.equal(r.v.verdict, 'call'); });
  has('nobook.test', 'hair', ['no_booking'], ['not_mobile', 'dated', 'no_https', 'sideways']); has('telbook.test', 'hair', ['no_booking']); has('rdvcall.test', 'hair', ['no_booking']); has('keylink.test', 'optician', ['broken_links']); has('salonamelia.test', 'hair', ['no_booking']);
  has('old2009.test', 'garage', ['not_mobile', 'dated', 'no_https', 'title', 'broken_links', 'no_booking', 'fuzzy', 'no_tap_call']); has('sideways.test', 'trade', ['sideways'], ['not_mobile', 'no_form', 'no_https']);
  has('stale.test', 'beauty', ['covid', 'placeholder', 'broken_images', 'copyright'], ['no_booking']);
  test('broken links are found and named', async () => { const r = await look('brokenlink.test', 'trade'); const b = r.l.find((x) => x.id === 'broken_links'); assert.match(b.seen, /Nos services/); assert.match(b.seen, /quipe/); assert.equal(r.a.facts.brokenLinks.length, 2); });

  test('finding a website nobody listed', async () => {
    const z = await findSite({ name: 'Atelier Zébulon', phone: '+32470123456', postcode: '1050', address: 'Chaussée de Wavre 10', socials: [] }); assert.equal(z.state, 'live'); assert.equal(z.how, 'name check');
    const l = await findSite({ name: 'Boulangerie Lune', phone: '+3221112233', postcode: '1060', address: 'Rue X', socials: [] }); assert.equal(l.state, 'none'); assert.match(l.maybe, /boulangerielune/);
    const f = await findSite({ name: 'Chez Rien', socials: ['https://instagram.com/x'] }); assert.equal(f.state, 'social'); const d = await findSite({ name: 'Mort', listed_site: 'http://nowhere.test', socials: ['https://instagram.com/x'] }); assert.equal(d.state, 'dead'); assert.equal((await findSite({ name: 'Fb', listed_site: 'http://tofb.test', socials: [] })).state, 'social');
  });
  test('a web search finds the site, and never mistakes a directory for it', async () => { const keys = { firecrawl: 'k' }; const a = await findSite({ name: 'Zqx Mystere', phone: '+3221234567', postcode: '1060', socials: [] }, { keys }); assert.equal(a.state, 'live'); assert.match(a.url, /peintregood/); assert.equal(a.how, 'web search'); const b = await findSite({ name: 'Zqx Autre', phone: '+3229998877', socials: [] }, { keys }); assert.equal(b.state, 'none'); assert.equal(b.searched, true); });
  test('an old address is dead: the new site is found, and a business nobody mentions is not a call', { timeout: 60000 }, async () => {
    const keys = { firecrawl: 'k' }; const moved = await findSite({ name: 'Zqx Mystere', listed_site: 'http://nowhere.test', phone: '+3221234567', socials: [] }, { keys }); assert.equal(moved.state, 'live'); assert.match(moved.url, /peintregood/);
    const cfg = { ...loadConfig(), keys }; const add = (name, phone, o = {}) => { db.upsert({ name, sector: 'trade', source: 'overture', postcode: '1050', phone, phone_kind: 'mobile', phone_show: phone, listed_site: 'http://nowhere.test', socials: [], ...o }); const id = db.get('SELECT id FROM biz WHERE name=?', name).id; db.update(id, { t_kind: 'plumber', t_stage: 'new' }); return id; };
    const gone = add('Zqx Verdwenen', '+32470778801'); assert.equal(await P.checkTrade(gone, cfg), 'look'); let b = db.biz(gone); assert.equal(b.t_sure, 'check'); assert.match(b.t_note, /may have stopped/); assert.equal(b.t_findings.find((x) => x.id === 'dead').q, 3);
    const known = add('Peintregood', '+32470778802'); assert.equal(await P.checkTrade(known, cfg), 'lead'); b = db.biz(known); assert.equal(b.t_sure, 'check', b.t_note); assert.match(b.t_note, /only on peintregood\.test/);
    const unasked = add('Zqx Zondersleutel', '+32470778803'); assert.equal(await P.checkTrade(unasked, { ...cfg, keys: {} }), 'lead'); b = db.biz(unasked); assert.equal(b.t_sure, 'check'); assert.match(b.t_note, /new address/); assert.equal(P.searchOldTrades(cfg), 1); assert.equal(db.biz(unasked).t_prio, 1);
    for (const id of [gone, known, unasked]) db.run('DELETE FROM biz WHERE id=?', id);
  });
  test('a registrar page, an empty page, a window cleaner and a directory are not leads to call', { timeout: 200000 }, async () => {
    const keys = { firecrawl: 'k' }; const cfg = { ...loadConfig(), keys }; const go = async (name, site, o = {}, k = 'plumber') => { db.upsert({ name, sector: 'trade', source: 'overture', postcode: '1180', phone: '+3247077' + (9000 + name.length * 7 + (site || '').length), phone_kind: 'mobile', phone_show: '', listed_site: site, socials: [], ...o }); const id = db.get('SELECT id FROM biz WHERE name=?', name).id; db.update(id, { t_kind: k, t_stage: 'new' }); const end = await P.checkTrade(id, cfg); const b = db.biz(id); db.run('DELETE FROM biz WHERE id=?', id); return { end, ...b }; };
    const park = await go('Depanzqx', 'https://framepark.test/'); assert.equal(park.t_reason, 'parked', JSON.stringify(park.t_note)); assert.equal(park.end, 'look'); assert.equal(park.t_findings.find((x) => x.id === 'parked').q, 3);
    const empty = await go('Leegzqx', 'https://emptypage.test/'); assert.equal(empty.end, 'look'); assert.match(empty.t_note, /opens empty/); assert.equal(empty.t_findings.length, 0);
    const wash = await go('Westyn', 'https://ramenwas.test/', {}, 'windows'); assert.equal(wash.end, 'out', wash.t_note); assert.match(wash.t_note, /Cleans windows/);
    const stars = await go('Sterrenzqx', 'https://slotstars.test/', {}, 'locksmith'); assert.notEqual(stars.end, 'out', stars.t_note);
    const list = await go('Buch Electric', null, { email: 'contact@annuairelec.test' }, 'electrician'); assert.equal(list.t_reason, 'none', JSON.stringify([list.t_site, list.t_note])); assert.equal(list.email, null, 'the address of the directory is not theirs');
  });
  test('checking earlier judgements again never uses up the number of new leads', { timeout: 200000 }, async () => {
    const before = db.all('SELECT id FROM biz').length; const mk = (i, p) => { const name = `Herzqx Nummer${i}`; db.upsert({ name, sector: 'trade', source: 'list', postcode: '1050', phone: '+3247088100' + i, phone_kind: 'mobile', phone_show: '', socials: [] }); const id = db.get('SELECT id FROM biz WHERE name=?', name).id; db.update(id, { t_kind: 'plumber', t_prio: 0, t_stage: 'new', ...p }); return id; };
    const old = [1, 2, 3, 4, 5, 6].map((i) => mk(i, { t_stage: 'look', t_prio: 1 })); const fresh = [7, 8, 9].map((i) => mk(i, {})); db.kv.set('trade rules', 99); assert.equal(await P.runOnce({ collectFirst: false, mode: 'trades', target: 1 }), 'done', P.state.error);
    assert.ok(old.every((id) => !db.biz(id).t_prio), 'every earlier one was looked at again'); assert.ok(fresh.some((id) => db.biz(id).t_stage === 'lead'), 'and new ones after that'); for (const id of [...old, ...fresh]) db.run('DELETE FROM biz WHERE id=?', id); assert.equal(db.all('SELECT id FROM biz').length, before);
  });
  test('a directory page gives the outside websites', async () => { const r = await readDirectory('https://directory.test/'); assert.equal(r.length, 2); assert.equal(r[0].name, 'Salon Good'); await assert.rejects(readDirectory('https://directory.test/private/x'), /asks automated tools/); await assert.rejects(readDirectory('https://www.goldenpages.be/search/x/'), /forbids automated copying/); });

  test('a full run', { timeout: 300000 }, async () => {
    const cfg = loadConfig(); const list = `Name;Website;Phone;Postcode;Sector
Salon Good Coiffure;salongood.test;02 123 45 67;1060;hair
Barber Nobook;nobook.test;;1050;hair
Garage Peeters;old2009.test;;1070;garage
Boutique Vente;shop.test;02 555 44 33;1000;maker
Chez Vide;;0470 11 22 33;1060;hair
Sans Contact;;;1060;hair
Site Mort;nowhere.test;0470 99 88 77;1080;trade
Bloque;blocked.test;0470 99 88 00;1080;trade
Lent;error.test;0470 99 88 01;1080;trade
Trompé;someoneelse.test;0470 99 88 02;1080;restaurant
Double;;0470 11 22 33;1090;beauty`;
    const r = P.ingest(parseText(list), { cfg, strict: false }); assert.equal(r.added, 10, JSON.stringify(r)); assert.equal(r.merged, 1);
    assert.equal(await P.runOnce({ collectFirst: false }), 'done', P.state.error); const g = (n) => db.hydrate(db.get('SELECT * FROM biz WHERE name=?', n)); const st = Object.fromEntries(db.all('SELECT name,stage,reason,note,verdict FROM biz').map((x) => [x.name, `${x.stage}/${x.reason}`]));
    assert.equal(st['Salon Good Coiffure'], 'fine/site', JSON.stringify(g('Salon Good Coiffure').findings)); assert.equal(st['Barber Nobook'], 'lead/site'); assert.equal(g('Barber Nobook').phone, '+3221234567', 'phone taken from the site'); assert.equal(st['Garage Peeters'], 'lead/site'); assert.equal(g('Boutique Vente').stage, 'out'); assert.match(g('Boutique Vente').note, /web shop/); assert.equal(st['Chez Vide'], 'lead/none'); assert.equal(g('Chez Vide').sure, 'check'); assert.equal(g('Sans Contact').stage, 'out'); assert.equal(st['Site Mort'], 'lead/dead'); assert.equal(st.Bloque, 'look/blocked'); assert.equal(st.Lent, 'lead/dead'); assert.equal(g('Trompé').stage, 'look', JSON.stringify(g('Trompé').note));
    for (const b of A.list('call')) { const full = { ...db.biz(b.id), lang: 'fr' }; for (const l of ['fr', 'nl', 'en']) { const s = callScript(full, cfg.me)[l]; assert.equal(s.length, 5); const t = s.join(' ') + email(full, cfg.me)[l].body + brief(full); assert.doesNotMatch(t, /undefined|null|\[object|—/, b.name); } } 
    for (const n of ['Garage Peeters']) for (const s of Object.values(g(n).shots)) assert.ok(fs.statSync(path.join(process.env.FINDER_DATA, 'shots', s)).size > 1000);
    assert.equal(P.nextUp(50, cfg).length, 0, 'nothing is checked twice'); P.state.kept = 9; const again = await P.runOnce({ collectFirst: false }); assert.equal(again, 'done'); assert.equal(P.state.kept, 0);
  });
  test('a server that was only busy is not called dead', { timeout: 120000 }, async () => { P.ingest(parseText('Garage Occupe, busy.test, 0472 00 00 01, 1070'), { cfg: loadConfig(), strict: false }); const b = db.get("SELECT id FROM biz WHERE name='Garage Occupe'"); await P.runOnce({ ids: [b.id] }); assert.notEqual(db.biz(b.id).reason, 'dead'); });
  test('when the connection drops nobody is judged', { timeout: 60000 }, async () => {
    P.ingest(parseText(Array.from({ length: 40 }, (_, i) => `Coupure ${i} zed, 0473 00 ${String(1000 + i)}, 1060`).join('\n')), { cfg: loadConfig(), strict: false }); const before = A.counts().call; globalThis.FINDER_OFFLINE = false; const p = P.runOnce({ collectFirst: false }); globalThis.FINDER_OFFLINE = false; const iv = setInterval(() => { if (P.state.phase === 'Checking websites') globalThis.FINDER_OFFLINE = true; }, 0); setTimeout(() => { globalThis.FINDER_OFFLINE = true; }, 1); const end = await p; clearInterval(iv); globalThis.FINDER_OFFLINE = false; assert.equal(end, 'failed'); assert.match(P.state.error, /connection|internet/i); assert.equal(A.counts().call, before);
    const r = await P.runOnce({ collectFirst: false, target: 500 }); assert.equal(r, 'done'); assert.ok(A.counts().call >= before + 40);
  });
  test('check again keeps the lead when it cannot be checked, and undo brings everything back', { timeout: 120000 }, async () => {
    const id = db.get("SELECT id FROM biz WHERE name='Garage Peeters'").id; const was = db.biz(id); A.act(id, 'recheck'); globalThis.FINDER_OFFLINE = true; await P.runOnce({ ids: [id] }); globalThis.FINDER_OFFLINE = false; assert.equal(db.biz(id).stage, 'lead'); assert.ok(A.list('call').some((b) => b.id === id));
    A.act(id, 'hassite', { url: 'salongood.test' }); await P.runOnce({ ids: [id] }); const u = A.act(id, 'undo'); assert.equal(u.stage, 'lead'); assert.equal(u.findings.length, was.findings.length); assert.equal(u.score, was.score);
  });
  test('you say they do have a site', { timeout: 120000 }, async () => { const id = db.get("SELECT id FROM biz WHERE name='Chez Vide'").id; A.act(id, 'hassite', { url: 'peintregood.test' }); assert.equal(await P.runOnce({ ids: [id] }), 'checked'); assert.notEqual(db.biz(id).stage, 'new'); assert.notEqual(db.biz(id).reason, 'none'); });
  test('stop works and nothing is lost', { timeout: 60000 }, async () => { const cfg = loadConfig(); P.ingest(parseText(Array.from({ length: 300 }, (_, i) => `Stopper ${'abcdefghijkl'[i % 12]}x${i} zorro, 0471 00 ${String(1000 + i)}, 1060`).join('\n')), { cfg, strict: false }); const p = P.runOnce({ collectFirst: false }); setTimeout(() => P.stop(), 5); assert.equal(await p, 'stopped'); assert.ok(!P.state.running); assert.ok(P.state.done < 300); assert.ok(P.nextUp(400, cfg).length > 100); });
  test('a Bobex partner is recognised by its exact name only', async () => { const { onBobex } = await import('../src/website.js'); assert.match(await onBobex({ name: 'Plomberie Muet' }, 'k'), /plomberie-muet/); assert.equal(await onBobex({ name: 'Plomberie Muette Nord' }, 'k'), null); assert.equal(await onBobex({ name: 'Abc' }, 'k'), null); });
  test('the Trades list judges the same businesses its own way and leaves the Websites list alone', { timeout: 300000 }, async () => {
    const { scriptTrades, whatsappTrades, emailTrades, briefTrades } = await import('../src/pitch-trades.js'); const { asTrade } = await import('../src/trades.js'); const cfg = loadConfig(); db.run("DELETE FROM biz");
    P.ingest(parseText(`Name;Website;Phone;Postcode;Sector
Toiture Complet;toitcomplet.test;02 123 45 67;1060;roofing
Plomberie Muet;plombiermuet.test;0470 55 56 66;1060;trade
Gros Bati;grosbati.test;02 123 45 68;1060;trade
Chat Elec;chatelec.test;02 123 45 69;1060;trade
Renov Philippe Vingerhoets;;0470 55 56 77;1070;trade
Chauffage Vieux;old2009.test;0470 98 76 54;1070;trade
Salon Good Coiffure;salongood.test;02 999 88 77;1060;hair`), { cfg: { ...cfg, skipSectors: [] }, strict: false });
    const web = db.all('SELECT id,stage,findings,score,note,status FROM biz ORDER BY id'); assert.equal(await P.runOnce({ collectFirst: false, mode: 'trades' }), 'done', P.state.error); assert.deepEqual(db.all('SELECT id,stage,findings,score,note,status FROM biz ORDER BY id'), web, 'the Websites columns did not move');
    const g = (n) => db.hydrate(db.get('SELECT * FROM biz WHERE name=?', n)); const ids = (b) => b.t_findings.map((x) => x.id);
    assert.equal(g('Toiture Complet').t_stage, 'fine', JSON.stringify(g('Toiture Complet').t_findings)); const m = g('Plomberie Muet'); assert.equal(m.t_stage, 'lead', JSON.stringify(m)); assert.equal(m.t_offer, 'system', JSON.stringify(m.t_findings)); for (const x of ['no_form', 'one_mobile', 'urgent', 'no_whatsapp']) assert.ok(ids(m).includes(x), x); assert.equal(m.owner, 'Marc Dupont'); assert.equal(m.owner_from, 'their website');
    assert.equal(g('Gros Bati').t_stage, 'out'); assert.match(g('Gros Bati').t_note, /120 people/); assert.notEqual(g('Chat Elec').t_stage, 'lead'); assert.ok(g('Chat Elec').t_good?.some((x) => /tawk/.test(x)), (({ t_kind, t_stage, t_note, t_checked_at }) => JSON.stringify({ t_kind, t_stage, t_note, t_checked_at, k: P.state.lines }))(g('Chat Elec'))); const v = g('Renov Philippe Vingerhoets'); assert.equal(v.t_stage, 'lead'); assert.equal(v.t_offer, 'both'); assert.equal(v.owner, 'Philippe Vingerhoets'); const o = g('Chauffage Vieux'); assert.equal(o.t_offer, 'both'); assert.equal(o.t_kind, 'heating'); assert.ok(ids(o).includes('not_mobile')); assert.equal(g('Salon Good Coiffure').t_stage, null);
    for (const b0 of A.list('call', { mode: 'trades' })) for (const st of ['none', 'video']) for (const proof of [true, false]) { const b = { ...asTrade(db.biz(b0.id)), status: st, lang: 'fr' }; for (const l of ['fr', 'nl', 'en']) { const s = scriptTrades(b, cfg.me, { proof })[l]; assert.equal(s.length, st === 'video' ? 5 : 6); const t = [...s, whatsappTrades(b, cfg.me)[l], emailTrades(b, cfg.me, { proof })[l].body, briefTrades(b)].join(' '); assert.doesNotMatch(t, /undefined|null|\[object|—/, b.name); if (!proof) assert.doesNotMatch(t, /mon père|mijn vader|my dad/); } }
    const id = m.id; const p0 = asTrade(db.biz(id)).score; A.act(id, 'noanswer', { mode: 'trades' }); let b = A.list('due', { mode: 'trades' }).concat(A.list('planned', { mode: 'trades' })).find((x) => x.id === id); assert.equal(b.mode, 'trades'); assert.equal(b.findings[0].id, 'missed'); assert.ok(b.score > p0); assert.match(scriptTrades(b, cfg.me).fr[2], /déjà essayé de vous appeler/); assert.ok(!A.list('call').some((x) => x.id === id)); b = A.list('planned').concat(A.list('due')).find((x) => x.id === id); assert.equal(b.mode, 'trades', 'the Websites list shows the call was made from Trades');
    A.act(id, 'undo', { mode: 'trades' }); assert.equal(db.biz(id).status, 'none'); assert.equal(db.biz(id).track, null); A.act(id, 'reviews', { mode: 'trades' }); assert.equal(asTrade(db.biz(id)).findings[0].id, 'reviews'); A.act(id, 'reviews', { mode: 'trades' }); assert.equal(asTrade(db.biz(id)).findings[0].id, 'no_form'); A.act(id, 'fine', { mode: 'trades' }); assert.equal(db.biz(id).t_stage, 'fine'); assert.equal(db.biz(id).stage, 'new'); A.act(id, 'undo', { mode: 'trades' }); assert.equal(db.biz(id).t_stage, 'lead');
    assert.equal(P.nextTrades(50, cfg).length, 0, 'nothing is checked twice'); assert.ok(P.nextUp(50, cfg).includes(id), 'still waiting for the Websites list'); assert.match(A.csv(), /Plumber/);
  });
}
