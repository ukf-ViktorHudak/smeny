// Test synchronizácie so sieťou: zmena hesla, neúspešné odoslanie, odhlásenie (Playwright, vymyslené dáta).
// GitHub je napodobený v pamäti (súbory, sha, ETag/304, konflikt 409), nič sa neodosiela.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-sync-siet.js`.
const { chromium } = require('playwright');
const BASE = 'http://localhost:8765/', OLD = 'stare-heslo-1', NEW = 'nove-heslo-2';
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'OK  ' : 'ZLE ') + n + (c ? '' : ' :: ' + JSON.stringify(i))); };
(async () => {
  const b = await chromium.launch();
  const H = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag' };
  const hub = () => ({ f: {}, n: 0, fail: '' });                  // fail = súbor, ktorého zápis vráti chybu 502
  async function device(g) {
    const c = await b.newContext({ serviceWorkers: 'block' });
    await c.route('https://api.github.com/**', r => {
      const q = r.request(), m = q.method(), f = (new URL(q.url()).pathname.match(/contents\/(.+)$/) || [])[1];
      const J = (status, o, h) => r.fulfill({ status, contentType: 'application/json', headers: { ...H, ...h }, body: JSON.stringify(o) });
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...H, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      if (!f) return J(200, { private: true });
      const x = g.f[f];
      if (m === 'PUT') {
        const o = JSON.parse(q.postData()); if (g.fail === f) return J(502, {});
        if (x && x.sha !== o.sha) return J(409, {});
        g.f[f] = { content: o.content, sha: 's' + (++g.n) }; return J(200, { content: { sha: g.f[f].sha } });
      }
      if (!x) return J(404, {});
      const tag = `"${x.sha}"`;
      if (q.headers()['if-none-match'] === tag) return r.fulfill({ status: 304, headers: { ...H, ETag: tag } });
      return J(200, { sha: x.sha, content: x.content, size: x.content.length }, { ETag: tag });
    });
    const p = await c.newPage(); p.dlg = []; p.on('dialog', d => { p.dlg.push(d.message()); d.accept(); });
    p.on('pageerror', e => ok('Bez chýb v kóde', false, e.message));
    await p.goto(BASE); await p.waitForFunction(() => typeof VYL !== 'undefined'); return p;
  }
  const connect = (p, pass) => p.evaluate(async h => { try { await syncConnect('t/data', 'tok', h); await waitIdle(); return syErr || fiErr; } catch (e) { return e.message; } }, pass);
  const settle = p => p.evaluate(async () => { for (let i = 0; i < 2; i++) { await waitIdle(); await sync(); await waitIdle(); } });
  const state = p => p.evaluate(() => ({ err: syErr || fiErr, label: syLabel(), unsent: unsent(), days: Object.keys(S.days), bon: Object.keys(BON.b), trips: VYL.count() }));
  const day = (p, d) => p.evaluate(d => { S.days[d] = 'a'; save(); }, d);
  const bonus = (p, mk) => p.evaluate(mk => { BON.b[mk] = { a: { a: 50, n: 'test' } }; saveBon(mk); }, mk);
  const trip = p => p.evaluate(() => VYL.restore({ trips: { vtest1: { name: 'Test', from: '2026-12-01', to: '2026-12-03' } } }));
  // prečíta súbory na „GitHube“ daným heslom: { súbor: položky | null }
  const read = (p, g, pass) => p.evaluate(async ([F, pass]) => {
    const o = {}; for (const f in F) { const t = atob(F[f].content); try { o[f] = Object.keys((await decDoc(t, await deriveKey(pass, b64d(JSON.parse(t).salt)))).items); } catch (e) { o[f] = null; } } return o;
  }, [g.f, pass]);
  const FILES = ['smeny.json', 'financie.json', 'bonusy.json', 'vylety.json'];

  async function heslo() {
    const g = hub(), A = await device(g), B = await device(g);
    await connect(A, OLD); await day(A, '2026-12-01'); await bonus(A, '2026-12'); await trip(A); await settle(A);
    await connect(B, OLD); await settle(B);
    let s = await state(B); ok('Druhé zariadenie dostane dni, bonusy aj výlety', s.days.length === 1 && s.bon.length === 1 && s.trips === 1, s);
    const e = await A.evaluate(async h => { try { await changePass(h, h); return ''; } catch (e) { return e.message; } }, NEW);
    let r = await read(A, g, NEW); ok('Zmena hesla prešifruje všetky štyri súbory', !e && FILES.every(f => r[f]), [e, r]);
    await day(A, '2026-12-10'); await settle(A);
    // zariadenie so starým heslom: chyba ostane viditeľná a nič neprepíše
    await settle(B); s = await state(B); ok('Staré heslo: chyba nezmizne', /Heslo sa zmenilo/.test(s.err) && /chyba/.test(s.label), s);
    const sha = g.f['smeny.json'].sha; await day(B, '2026-12-11'); await bonus(B, '2026-11'); await settle(B); await settle(B);
    r = await read(A, g, NEW); ok('Staré heslo: súbory na GitHube sa neprepíšu', g.f['smeny.json'].sha === sha && FILES.every(f => r[f]) && r['smeny.json'].includes('d:2026-12-10'), r);
    ok('Staré heslo: zmena ostane neodoslaná', (await state(B)).unsent);
    await B.evaluate(h => rekey(h), NEW); await settle(B); await settle(A);
    const sa = await state(A), sb = await state(B), D = '2026-12-01,2026-12-10,2026-12-11';
    ok('Po zadaní nového hesla majú obe zariadenia všetko', sa.days.sort().join() === D && sb.days.sort().join() === D && sa.bon.length === 2 && sb.bon.length === 2 && !sa.err && !sb.err, [sa, sb]);
    const N = await device(g); await connect(N, NEW); s = await state(N);
    ok('Nové zariadenie dostane dni, bonusy aj výlety', s.days.length === 3 && s.bon.length === 2 && s.trips === 1 && !s.err, s);
  }
  async function zapis() {
    const g = hub(), p = await device(g); await connect(p, OLD); await bonus(p, '2026-12'); await trip(p); await settle(p);
    const CH = { 'smeny.json': () => day(p, '2026-12-02'), 'bonusy.json': () => bonus(p, '2026-10'), 'vylety.json': () => p.evaluate(() => vylChanged()), 'financie.json': () => p.evaluate(() => finChanged()) };
    for (const f of FILES) {
      g.fail = f; const sha = g.f[f].sha; await CH[f](); await settle(p); const s = await state(p);
      ok(`${f}: po neúspešnom zápise vidno chybu a zmena čaká`, /502/.test(s.err) && s.unsent, s);
      g.fail = ''; await settle(p); const t = await state(p);
      ok(`${f}: zmena sa odošle bez ďalšej úpravy`, g.f[f].sha !== sha && !t.err && !t.unsent, t);
    }
    g.fail = 'bonusy.json'; const fs = g.f['financie.json'].sha; await bonus(p, '2026-09'); await p.evaluate(() => finChanged()); await settle(p);
    ok('Chyba v bonusoch nezastaví Financie', g.f['financie.json'].sha !== fs);
    // samočinné opakovanie bez zásahu
    g.fail = ''; await p.waitForFunction(() => !syErr && !unsent(), null, { timeout: 30000 }).then(() => ok('Appka odoslanie zopakuje sama', true), () => ok('Appka odoslanie zopakuje sama', false));
  }
  async function odhlasenie() {
    const out = p => Promise.all([p.waitForNavigation(), p.evaluate(() => { logout(); })]);
    let g = hub(), p = await device(g); await connect(p, OLD); await settle(p);
    await p.evaluate(() => { BON.b['2026-12'] = { a: { a: 77, n: '' } }; saveBon('2026-12'); }); await trip(p); await out(p); await p.waitForFunction(() => typeof VYL !== 'undefined');
    const r = await read(p, g, OLD); ok('Odhlásenie najprv odošle bonus aj výlet', r['bonusy.json'] && r['bonusy.json'].includes('2026-12') && r['vylety.json'] && r['vylety.json'].includes('vtest1') && !p.dlg.length, [r, p.dlg]);
    g = hub(); p = await device(g); await connect(p, OLD); await settle(p); g.fail = 'smeny.json'; await day(p, '2026-12-05'); await settle(p); await out(p);
    ok('Odhlásenie varuje, keď sa zmena nedá odoslať', p.dlg.some(x => /neodoslali/.test(x)), p.dlg);
  }
  // súbor, ktorý ostal pod starým heslom po zmene hesla v staršej verzii appky
  async function stary() {
    const g = hub(), p = await device(g); await connect(p, OLD); await bonus(p, '2026-12'); await settle(p); const old = g.f['bonusy.json'];
    await p.evaluate(h => changePass(h, h), NEW); g.f['bonusy.json'] = { content: old.content, sha: 'stary' }; await settle(p);
    ok('Bonusy pod starým heslom: chyba je viditeľná', /Bonusy/.test((await state(p)).err));
    await p.evaluate(() => { drawSync(); openPush('pSync'); }); await p.waitForTimeout(500); await p.click('#bnforce'); await settle(p);
    const r = await read(p, g, NEW), s = await state(p); ok('Tlačidlo ich nahradí dátami zo zariadenia', r['bonusy.json'] && r['bonusy.json'].includes('2026-12') && !s.err, [r, s]);
  }
  await Promise.all([heslo(), zapis(), odhlasenie(), stary()]);
  await b.close(); console.log(`\n${res.filter(Boolean).length}/${res.length} OK`); process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
