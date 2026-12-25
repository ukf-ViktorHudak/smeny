// Test: appka otvorená v dvoch oknách toho istého prehliadača, dĺžka hesla a pripomienka tokenu (Playwright, vymyslené dáta).
// GitHub je napodobený v pamäti, nič sa neodosiela.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-dve-okna.js`.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765/';
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'OK  ' : 'ZLE ') + n + (c ? '' : ' :: ' + JSON.stringify(i))); };
(async () => {
  const b = await chromium.launch();
  const H = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag' };
  // jeden prehliadač s napodobeným GitHubom; login = či na webe leží prihlasovací súbor
  async function browser(g = { f: {}, n: 0 }, login = false) {
    const c = await b.newContext({ serviceWorkers: 'block' });
    await c.route('**/login*.json', r => login && /login\.json/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"app":"smeny-login"}' }) : r.fulfill({ status: 404, body: '' }));
    await c.route('https://api.github.com/**', r => {
      const q = r.request(), m = q.method(), f = (new URL(q.url()).pathname.match(/contents\/(.+)$/) || [])[1];
      const J = (status, o, h) => r.fulfill({ status, contentType: 'application/json', headers: { ...H, ...h }, body: JSON.stringify(o) });
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...H, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      if (!f) return J(200, { private: true });
      const x = g.f[f];
      if (m === 'PUT') {
        const o = JSON.parse(q.postData()); if (x && x.sha !== o.sha) return J(409, {});
        g.f[f] = { content: o.content, sha: 's' + (++g.n) }; return J(200, { content: { sha: g.f[f].sha } });
      }
      if (!x) return J(404, {});
      const tag = `"${x.sha}"`;
      if (q.headers()['if-none-match'] === tag) return r.fulfill({ status: 304, headers: { ...H, ETag: tag } });
      return J(200, { sha: x.sha, content: x.content, size: x.content.length }, { ETag: tag });
    });
    const win = async () => {
      const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => ok('Bez chýb v kóde', false, e.message));
      await p.goto(BASE); await p.waitForFunction(() => typeof VYL !== 'undefined'); return p;
    };
    return { g, win };
  }
  const wait = p => p.waitForTimeout(250);
  const day = (p, d, id = 'a') => p.evaluate(([d, id]) => { S.days[d] = id; save(); }, [d, id]);
  const stored = p => p.evaluate(() => { const g = k => JSON.parse(localStorage.getItem(k) || 'null') || {}, m = g('planovac-m'), f = g('planovac-fin'); return {
    days: Object.keys(m.days || {}).sort().join(), cats: (m.cats || []).map(c => c.id + ':' + c.name).join('|'), theme: m.theme,
    bon: Object.keys(g('planovac-bonus').b || {}).sort().join(), trips: Object.keys(g('planovac-vylety').trips || {}).sort().join(), tx: Object.keys(f.tx || {}).length, me: f.me, nick: Object.keys(f.nick || {}).length }; });
  const connect = (p, h) => p.evaluate(async h => { try { await syncConnect('t/data', 'tok', h); await waitIdle(); return syErr || fiErr; } catch (e) { return e.message; } }, h);

  async function bezSync() {
    const { win } = await browser(), A = await win(), B = await win();
    await day(A, '2026-12-01'); await wait(B); await day(B, '2026-12-02'); await wait(A);
    let s = await stored(A); ok('Dni zapísané v oboch oknách ostanú', s.days === '2026-12-01,2026-12-02', s);
    ok('Druhé okno zmenu hneď ukáže', await A.evaluate(() => S.days['2026-12-02'] === 'a'));
    await A.evaluate(() => { delete S.days['2026-12-01']; save(); }); await wait(B); await day(B, '2026-12-03'); await wait(A);
    s = await stored(A); ok('Deň zmazaný v jednom okne sa nevráti', s.days === '2026-12-02,2026-12-03', s);
    await A.evaluate(() => { S.cats.push(normCat({ id: 'cnova', name: 'Nová', work: true, h: 20, pay: 'day', rate: 100 })); S.days['2026-12-05'] = 'cnova'; save(); }); await wait(B);
    await B.evaluate(() => { S.cats[0].name = 'Premenovaná'; save(); }); await wait(A);
    s = await stored(A); ok('Nová práca aj premenovanie z druhého okna ostanú', /cnova/.test(s.cats) && /Premenovaná/.test(s.cats) && /12-05/.test(s.days), s);
    await A.evaluate(() => { S.theme = 'light'; save(); }); await wait(B); await day(B, '2026-12-06'); await wait(A);
    s = await stored(A); ok('Vzhľad zmenený v jednom okne platí aj v druhom', s.theme === 'light' && await B.evaluate(() => document.body.classList.contains('light')), s);
    const bon = (p, mk) => p.evaluate(mk => { BON.b[mk] = { a: { a: 50, n: '' } }; saveBon(mk); }, mk);
    await bon(A, '2026-11'); await wait(B); await bon(B, '2026-12'); await wait(A);
    s = await stored(A); ok('Bonusy z oboch okien ostanú', s.bon === '2026-11,2026-12', s);
    // výlety a Financie cez bežné ovládanie appky (import vzorového výpisu, prezývka, moje meno)
    await A.evaluate(() => VYL.restore({ trips: { vtest1: { name: 'Prvý', from: '2026-12-01', to: '2026-12-03' } } })); await wait(B);
    ok('Výlet z jedného okna je aj v druhom', await B.evaluate(() => VYL.count()) === 1);
    await B.evaluate(() => VYL.restore({ trips: Object.assign(JSON.parse(localStorage.getItem('planovac-vylety')).trips, { vtest2: { name: 'Druhý', from: '2026-12-05', to: '2026-12-06' } }) })); await wait(A);
    s = await stored(A); ok('Výlety z oboch okien ostanú', s.trips === 'vtest1,vtest2', s);
    await A.evaluate(() => { UI.local = 1; saveUI(); showPart('fin'); }); await B.evaluate(() => showPart('fin'));
    const [fc] = await Promise.all([A.waitForEvent('filechooser'), A.evaluate(() => document.querySelector('input[type=file][accept*=".ofx"]').click())]);
    await fc.setFiles(require('path').join(__dirname, 'vzor-pohyby-ofx.xml')); await A.waitForTimeout(1500);
    s = await stored(A); const n = s.tx, nB = await B.evaluate(() => Object.keys(FIN.txs()).length);
    ok('Import v jednom okne vidno aj v druhom', n > 10 && nB === n, [n, nB]);
    await B.evaluate(() => { const id = Object.keys(FIN.txs())[0]; FIN.txs()[id].note = 'poznamka z B'; });   // ručná úprava platby v okne B
    await B.evaluate(() => { const d = FIN.syncDoc(), id = Object.keys(FIN.txs())[0]; d.items['t:' + id].ts = Date.now(); FIN.syncMerge({ ...d, items: { ...d.items, me: { ts: Date.now(), v: 'TEST USER' } } }, 'x'); }); await wait(A);
    s = await stored(A); ok('Úprava Financií v druhom okne nezmaže import', s.tx === n && s.me === 'TEST USER' && await A.evaluate(() => FIN.syncDoc().items.me.v === 'TEST USER'), s);
    // uspaté okno, ktoré správu nedostalo: po návrate si dáta prečíta samo
    await B.evaluate(() => { const o = JSON.parse(localStorage.getItem('planovac-m')); o.days['2026-12-09'] = 'a'; o.mod['d:2026-12-09'] = Date.now(); localStorage.setItem('planovac-m', JSON.stringify(o)); document.dispatchEvent(new Event('resume')); });
    ok('Okno po uspatí načíta uložené zmeny', await B.evaluate(() => S.days['2026-12-09'] === 'a'));
    // súbeh: obe okná uložia naraz, žiadna zmena sa nesmie stratiť a okná sa nesmú donekonečna prepisovať
    await Promise.all([day(A, '2026-12-20'), day(B, '2026-12-21')]); await A.waitForTimeout(500);
    s = await stored(A); ok('Súčasné uloženie v oboch oknách nič nestratí', /12-20,2026-12-21/.test(s.days), s);
    const w = await A.evaluate(async () => { let n = 0; addEventListener('storage', () => n++); await new Promise(r => setTimeout(r, 800)); return n; }); ok('Okná si potom už nič neposielajú', w === 0, w);
  }
  async function soSync() {
    const { g, win } = await browser(), A = await win(), B = await win(), nav = B.waitForNavigation({ timeout: 15000 }).then(() => 1, () => 0);
    ok('Pripojenie v jednom okne', !(await connect(A, 'dlhe-heslo-123')));
    ok('Druhé okno sa po pripojení načíta znova', await nav); await B.waitForFunction(() => typeof VYL !== 'undefined');
    ok('Druhé okno je tiež pripojené', await B.evaluate(() => !!SY)); await B.waitForTimeout(500);
    await day(A, '2026-12-01'); await wait(B); await day(B, '2026-12-02'); await A.waitForTimeout(3500);
    const s = await A.evaluate(async () => { await waitIdle(); await sync(); await waitIdle(); return [Object.keys(S.days).sort().join(), syErr || fiErr, unsent()]; });
    ok('So synchronizáciou: dni z oboch okien', s[0] === '2026-12-01,2026-12-02' && !s[1] && !s[2], s);
    const other = await (await browser(g)).win(); await connect(other, 'dlhe-heslo-123');
    ok('Iné zariadenie dostane oboje', await other.evaluate(() => Object.keys(S.days).sort().join()) === '2026-12-01,2026-12-02');
    const nav2 = B.waitForNavigation({ timeout: 15000 }).then(() => 1, () => 0);
    await Promise.all([A.waitForNavigation(), A.evaluate(() => { logout(); })]); ok('Odhlásenie sa prejaví aj v druhom okne', await nav2);
    await B.waitForFunction(() => typeof VYL !== 'undefined'); await B.waitForTimeout(3500);
    ok('Po odhlásení druhé okno dáta nevráti', await B.evaluate(() => !SY && !Object.keys(S.days).length && !localStorage.getItem('planovac-sync')), await stored(B));
  }
  async function heslo() {
    const { g, win } = await browser(undefined, true), p = await win();
    ok('Nové krátke heslo sa odmietne', /aspoň 12/.test(await connect(p, 'kratke-hes1')));
    ok('Heslo s 12 znakmi stačí', !(await connect(p, 'dvanast-znak')));
    // dáta založené staršou verziou appky s krátkym heslom
    const old = { g: { f: {}, n: 0 } }; const mk = await browser(old.g), q = await mk.win();
    old.g.f['smeny.json'] = await q.evaluate(async () => { const salt = crypto.getRandomValues(new Uint8Array(16)); CK = await deriveKey('stare6', salt); SY = { salt: b64e(salt) }; const t = await encDoc({ v: 1, items: { 'd:2026-12-01': { ts: 5, v: ['a', null] } } }); SY = null; CK = null; return { content: btoa(t), sha: 'x1' }; });
    ok('K starším dátam sa kratšie heslo pripojí', !(await connect(q, 'stare6')) && await q.evaluate(() => !!S.days['2026-12-01']));
    const e = await q.evaluate(async () => { try { await makeLoginFile('stare6', 'login.json'); return ''; } catch (e) { return e.message; } });
    ok('Verejný prihlasovací súbor s krátkym heslom nevznikne', /krátke/.test(e), e);
    await p.evaluate(async () => { await checkLogin(); syUi.chp = true; drawSync(); openPush('pSync'); }); await p.waitForTimeout(500);
    await p.fill('#chp1', 'kratke'); await p.fill('#chp2', 'kratke'); await p.click('#chpgo'); await p.waitForFunction(() => $('chpmsg').textContent);
    ok('Zmena na krátke heslo sa odmietne', /aspoň 12/.test(await p.textContent('#chpmsg')));
    await p.fill('#chp1', 'nove-dlhe-heslo'); await p.fill('#chp2', 'nove-dlhe-heslo'); await p.click('#chpgo'); await p.waitForSelector('#toktip', { timeout: 15000 }).catch(() => {});
    ok('Po zmene hesla appka pripomenie výmenu tokenu', !!(await p.$('#toktip')));
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  }
  for (const f of [bezSync, soSync, heslo]) try { await f(); } catch (e) { ok(f.name + ' spadol', false, e.message); }
  await b.close(); console.log(`${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
