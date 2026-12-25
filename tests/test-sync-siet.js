// Test synchronizácie so sieťou: zmena hesla, neúspešné odoslanie, odhlásenie, práce a Financie na dvoch zariadeniach (Playwright, vymyslené dáta).
// GitHub je napodobený v pamäti (súbory, sha, ETag/304, konflikt 409), nič sa neodosiela.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-sync-siet.js`.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765/', OLD = 'stare-heslo-1', NEW = 'nove-heslo-2';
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
  // práce upravené na dvoch zariadeniach, kým je jedno bez internetu
  async function prace() {
    const g = hub(), A = await device(g), B = await device(g);
    const off = v => B.context().setOffline(v);
    const both = async () => { await off(false); for (const p of [B, A, B, A]) { await p.evaluate(async () => { await waitIdle(); await sync(); await waitIdle(); }); } };
    const jobs = p => p.evaluate(() => ({ j: S.cats.map(c => `${c.id}:${c.name}:${c.rh[c.rh.length - 1].rate}`).sort().join('|'), d: Object.entries(S.days).map(x => x.join('=')).sort().join('|') }));
    const add = (p, id, days) => p.evaluate(([id, days]) => { S.cats.push(normCat({ id, name: 'N-' + id, work: true, h: 20, pay: 'day', rate: 100 })); days.forEach(d => { S.days[d] = id; }); save(); }, [id, days]);
    const same = async (n, f) => { const a = await jobs(A), c = await jobs(B); ok(n, a.j === c.j && a.d === c.d && f(a), [a, c]); };
    await connect(A, OLD); await settle(A); await connect(B, OLD); await settle(B);
    await off(true); await add(A, 'cnova', ['2026-12-03', '2026-12-04']); await settle(A);
    await B.evaluate(() => { S.cats[0].name = 'Premenovaná'; save(); }); await both();
    await same('Nová práca s dňami prežije premenovanie inej práce', x => /cnova/.test(x.j) && /Premenovaná/.test(x.j) && x.d === '2026-12-03=cnova|2026-12-04=cnova');
    await off(true); await add(A, 'cbezdni', []); await settle(A); await add(B, 'cdruha', ['2026-12-08']); await both();
    await same('Nové práce z oboch zariadení ostanú (aj bez dní)', x => /cbezdni/.test(x.j) && /cdruha/.test(x.j) && /08=cdruha/.test(x.d));
    await off(true); await A.evaluate(() => { cat('a').rh[0].rate = 12; save(); }); await settle(A); await B.evaluate(() => { cat('b').rh[0].rate = 90; save(); }); await both();
    await same('Sadzby dvoch rôznych prác zmenené naraz platia obe', x => /a:Premenovaná:12/.test(x.j) && /b:[^|]*:90/.test(x.j));
    const del = (p, id) => p.evaluate(id => { S.cats = S.cats.filter(c => c.id !== id); for (const d in S.days) if (S.days[d] === id) delete S.days[d]; save(); }, id);
    await off(true); await del(A, 'cnova'); await settle(A); await B.evaluate(() => { cat('b').name = 'Iná'; save(); }); await both();
    await same('Zmazaná práca sa nevráti ani s dňami', x => !/cnova/.test(x.j + x.d) && /Iná/.test(x.j));
    await off(true); await del(A, 'cdruha'); await settle(A); await B.evaluate(() => { S.days['2026-12-20'] = 'cdruha'; save(); }); await both();
    await same('Zmazaná práca, ktorej medzitým pribudol deň, ostane', x => /cdruha/.test(x.j) && x.d === '2026-12-20=cdruha');
    const sha = g.f['smeny.json'].sha; await both(); ok('Po zosúladení sa už nič neodosiela', g.f['smeny.json'].sha === sha);
    // staršia verzia appky zapísala zoznam bez práce a dni s ňou vynulovala s rovnakým časom
    await B.evaluate(async () => {
      const d = buildDoc(), t = Date.now() + 5; d.items.cats = { ts: t, v: d.items.cats.v.filter(c => c.id !== 'cdruha') }; d.items['d:2026-12-20'].v = null;
      await waitIdle(); syEtag = null; const x = await ghGet(SY.repo, SY.token, null); sySha = x.sha; await ghPut(await encDoc(d));
    });
    await A.evaluate(async () => { await waitIdle(); await sync(); await waitIdle(); }); await both();
    await same('Dni zahodené staršou verziou appky sa obnovia', x => /cdruha/.test(x.j) && x.d === '2026-12-20=cdruha');
    // prvá synchronizácia po aktualizácii (posledný spoločný stav ešte nie je známy) a deň s prácou, ktorá nikde nie je
    const u = await A.evaluate(() => { const J = id => normCat({ id, name: id, rate: 5 }), n = l => l.map(c => c.id + ':' + c.name).join();
      return [n(mergeCats(null, [J('a'), J('x')], [J('a'), J('y')], true, new Set(['x']))), n(mergeCats([J('a')], [J('a')], [J('a')], true, new Set(['q'])))]; });
    ok('Bez spoločného stavu ostane novší zoznam a práce, ktoré majú dni', u[0] === 'a:a,y:y,x:x', u);
    ok('Deň s neznámou prácou sa nezmaže', u[1] === 'a:a,q:Neznáma práca', u);
    ok('Nový kľúč zmizne po odhlásení', await A.evaluate(() => !!localStorage.getItem('planovac-prace')) && (await Promise.all([A.waitForNavigation(), A.evaluate(() => { logout(); })]), await A.evaluate(() => !localStorage.getItem('planovac-prace'))));
  }
  // Financie: kategórie, pravidlá, účty, prezývky a limity upravené na dvoch zariadeniach, kým je jedno bez internetu
  async function financie() {
    const g = hub(), A = await device(g), B = await device(g), off = v => B.context().setOffline(v), I1 = 'SK0000000000000000000001', I2 = 'SK0000000000000000000002';
    const turn = p => p.evaluate(async () => { await waitIdle(); await sync(); await waitIdle(); });
    const both = async () => { await off(false); for (const p of [B, A, B, A]) await turn(p); };
    // úprava uložených Financií tak, ako ju spraví appka: zmena + čas zmeny položky, potom načítanie a odoslanie
    const edit = (p, fn, arg) => p.evaluate(async ([fn, arg]) => {
      await waitIdle(); const o = JSON.parse(localStorage.getItem('planovac-fin') || 'null') || {}; CAT.upgrade(o); o.tx = o.tx || {}; o.imp = o.imp || []; FSYNC.init(o);
      const s = FSYNC.keyMap(o); (0, eval)('(' + fn + ')')(o, arg); FSYNC.stamp(o, s, Date.now()); const t = JSON.stringify(o); localStorage.setItem('planovac-fin', t); FIN.fromWindow('planovac-fin', t); finChanged();
    }, [String(fn), arg]);
    const st = p => p.evaluate(() => { const i = FIN.syncDoc().items, v = k => i[k].v; return { cats: v('cats').map(c => c.id + ':' + c.name), rules: v('rules').filter(r => !/^d\d/.test(r.id)).map(r => r.q + '>' + r.cat), def: v('rules').filter(r => /^d\d/.test(r.id)).length, nick: v('nick'), lim: v('lim'), accts: v('accts').map(a => a.iban + a.k), nm: v('notMine'), tr: v('trules') }; });
    const same = async (n, f) => { const a = await st(A), c = await st(B); ok(n, JSON.stringify(a) === JSON.stringify(c) && f(a), [a, c]); };
    await connect(A, OLD); await settle(A); await connect(B, OLD); await settle(B); await both();
    await off(true);
    await edit(A, (F, i) => { CAT.addCat(F, 'Zo zariadenia A'); CAT.addRule(F, 'OBCHOD-A', 'zab'); F.nick[i] = 'Prvý'; F.lim.jedlo = { a: 300 }; CAT.setAcct(F, i, 'A', 'sav'); F.trules[i] = { ty: 'exp', cat: 'jedlo' }; }, I1); await turn(A);
    await edit(B, (F, i) => { CAT.addCat(F, 'Zo zariadenia B'); F.cats[0].name = 'Potraviny'; CAT.addRule(F, 'OBCHOD-B', 'jedlo'); F.nick[i] = 'Druhý'; F.lim.rest = { a: 80 }; CAT.setAcct(F, i, 'B', 'inv'); F.notMine.push('SK0000000000000000000003'); }, I2); await both();
    await same('Financie: nové kategórie z oboch zariadení a premenovanie ostanú', x => /Zo zariadenia A/.test(x.cats) && /Zo zariadenia B/.test(x.cats) && /jedlo:Potraviny/.test(x.cats) && /^nez:/.test(x.cats[x.cats.length - 1]));
    await same('Financie: pravidlá z oboch zariadení ostanú', x => /OBCHOD-A>zab/.test(x.rules) && /OBCHOD-B>jedlo/.test(x.rules) && x.rules.length === 2 && x.def > 5);
    await same('Financie: prezývky, limity a účty z oboch zariadení ostanú', x => x.nick[I1] === 'Prvý' && x.nick[I2] === 'Druhý' && x.lim.jedlo.a === 300 && x.lim.rest.a === 80 && x.accts.length === 2 && x.nm.length === 1 && x.tr[I1].cat === 'jedlo');
    await off(true); await edit(A, F => { F.rules = F.rules.filter(r => r.q !== 'OBCHOD-B'); CAT.delCat(F, F.cats.find(c => c.name === 'Zo zariadenia B').id); delete F.lim.rest; }); await turn(A);
    await edit(B, F => { CAT.addRule(F, 'OBCHOD-C', 'zab'); F.lim.jedlo = { a: 350 }; F.cats[1].name = 'Jedlo vonku'; }); await both();
    await same('Financie: zmazané sa nevráti, úpravy z druhého zariadenia ostanú', x => !/OBCHOD-B/.test(x.rules) && /OBCHOD-C/.test(x.rules) && !/zariadenia B/.test(x.cats) && /Jedlo vonku/.test(x.cats) && !x.lim.rest && x.lim.jedlo.a === 350);
    await off(true); await edit(A, F => { CAT.delCat(F, F.cats.find(c => c.name === 'Zo zariadenia A').id); }); await turn(A);
    await edit(B, F => { CAT.addRule(F, 'OBCHOD-D', F.cats.find(c => c.name === 'Zo zariadenia A').id); }); await both();
    await same('Financie: zmazaná kategória, ku ktorej medzitým pribudlo pravidlo, ostane', x => /Zo zariadenia A/.test(x.cats) && /OBCHOD-D/.test(x.rules));
    await off(true); await edit(A, F => { CAT.addRule(F, 'ROVNAKY', 'zab'); }); await turn(A); await edit(B, F => { CAT.addRule(F, 'Rovnaky', 'jedlo'); }); await both();
    await same('Financie: to isté pravidlo z oboch zariadení je tam raz, platí novšie', x => x.rules.filter(r => /rovnaky/i.test(r)).join() === 'Rovnaky>jedlo');
    const sha = g.f['financie.json'].sha; await both(); ok('Financie: po zosúladení sa už nič neodosiela', g.f['financie.json'].sha === sha);
    ok('Financie: nový kľúč zmizne po odhlásení', await A.evaluate(() => !!localStorage.getItem('planovac-fin-spol')) && (await Promise.all([A.waitForNavigation(), A.evaluate(() => { logout(); })]), await A.evaluate(() => !localStorage.getItem('planovac-fin-spol'))));
  }
  await Promise.all([heslo(), zapis(), odhlasenie(), stary(), prace(), financie()]);
  await b.close(); console.log(`\n${res.filter(Boolean).length}/${res.length} OK`); process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
