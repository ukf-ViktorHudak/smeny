// Test záložky Obdobie v Prehľade (kde míňaš najviac za vybrané obdobie) – Playwright, iPhone 13, vymyslené dáta z tests/vzor-pohyby-ofx.xml.
// September a október sú vymyslená kópia novembra s inými sumami, smeny sú vymyslené. Ukladá sa len v testovacom prehliadači.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-obdobie.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const res = []; const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  const txt = s => p.evaluate(s => document.querySelector(s).innerText, s);
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(500);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-idone]'); await p.waitForTimeout(400);
  await p.evaluate(() => { const F = JSON.parse(localStorage.getItem('planovac-fin'));
    for (const [mo, k] of [['10', 1.3], ['09', 0.8]]) { for (const [id, t] of Object.entries(F.tx)) { if (!t.d.startsWith('2026-11')) continue; const n = { ...t, d:t.d.replace('2026-11', '2026-' + mo), a:Math.round(t.a * k * 100) / 100 }; if (n.pd) n.pd = n.pd.replace('2026-11', '2026-' + mo); F.tx[id + 'x' + mo] = n; }
      F.imp.push({ from:`2026-${mo}-01`, to:`2026-${mo}-${mo === '09' ? 30 : 31}`, at:Date.now(), n:40, dup:0 }); }
    localStorage.setItem('planovac-fin', JSON.stringify(F));
    const o = JSON.parse(JSON.stringify(S)), w = o.cats.find(c => c.work) || o.cats[0]; w.pay = 'day'; w.rh = [{ from:'2000-01', rate:150, soloB:0, fond:0 }];
    for (const mo of ['09', '10', '11']) for (let d = 2; d <= 26; d += 2) o.days[`2026-${mo}-${String(d).padStart(2, '0')}`] = String(w.id);
    localStorage.setItem('planovac-m', JSON.stringify(o)); });
  await p.reload(); await p.waitForTimeout(800); await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);

  const fin0 = await p.evaluate(() => localStorage.getItem('planovac-fin'));
  const E = v => v.toLocaleString('sk-SK', { style:'currency', currency:'EUR' }).replace(/\s/g, '');
  // čisté výpočty: súčet za celé obdobie = súčet mesiacov
  const calc = await p.evaluate(() => { const F = JSON.parse(localStorage.getItem('planovac-fin')), P = CAT.prep(F);
    const A = SUM.range(P, '2000-01-01', '2099-12-31'), mon = ['2026-09', '2026-10', '2026-11'].reduce((a, k) => a + SUM.totals(P, k).net, 0);
    const N = SUM.range(P, '2026-11-01', '2026-11-30'), C = SUM.range(P, '2026-11-01', '2026-11-30', { by:'cat' }), R = SUM.range(P, '2000-01-01', '2099-12-31', { noRec:true });
    const cv = SUM.rangeCov(F.imp, '2026-08-15', '2026-12-16');
    return { all:A.net, mon:Math.round(mon * 100) / 100, nov:N.net, novT:SUM.totals(P, '2026-11').net, catSum:Math.round(C.rows.reduce((a, r) => a + r.a, 0) * 100) / 100,
      shopSum:Math.round(N.rows.reduce((a, r) => a + r.a, 0) * 100) / 100, rec:R.net, nRec:SUM.recKeys(P).size, cv, big:A.big.length, bigOk:A.big.every((id, i, L) => !i || F.tx[L[i - 1]].a >= F.tx[id].a) }; });
  ok('celé obdobie = súčet mesiacov sep–nov', Math.abs(calc.all - calc.mon) < 0.01, JSON.stringify(calc));
  ok('november: rozsah = mesačný súčet', Math.abs(calc.nov - calc.novT) < 0.01, JSON.stringify(calc));
  ok('súčet riadkov = celok (obchody aj kategórie)', Math.abs(calc.shopSum - calc.nov) < 0.02 && Math.abs(calc.catSum - calc.nov) < 0.02, JSON.stringify(calc));
  ok('bez pravidelných platieb je menej', calc.nRec > 0 && calc.rec < calc.all, JSON.stringify(calc));
  ok('pokrytie: výpisy od 1. 9., bez medzier', calc.cv.from === '2026-09-01' && calc.cv.gap === 0, JSON.stringify(calc.cv));
  ok('najväčšie platby zoradené', calc.big === 5 && calc.bigOk);

  // UI
  await p.click('[data-ftab="1"]'); await p.waitForTimeout(500);
  ok('3 záložky', (await p.$$eval('#fsum [data-ptab]', L => L.map(x => x.textContent).join(','))) === 'Mesiac,Trendy,Obdobie');
  await p.click('[data-ptab="2"]'); await p.waitForTimeout(400);
  ok('Obdobie: bez pásu a hlavičky mesiaca', !(await p.$('#fsum .fstrip')) && (await txt('#fsum h1')) === 'Za obdobie');
  let t = await txt('#fpb');
  ok('poznámka, že nepatrí k mesiacu', /Nepatrí k jednému mesiacu/.test(t));
  ok('Všetko je predvolené', await p.evaluate(() => document.querySelector('[data-fobp="all"]').classList.contains('on')));
  const heroAll = await txt('#fpb .fhero .v');
  ok('Minuté za obdobie = celé obdobie', heroAll.replace(/\s/g, '') === E(calc.all), heroAll + ' vs ' + calc.all);
  ok('rozsah od 1. 9. 2026 + priemer mesačne', /1\. 9\. 2026 –[\s\S]*Priemerne [\d\s ]+ € mesačne/.test(t), t.slice(0, 400));
  ok('rebríček obchodov (max 8) + Všetky', (await p.$$('#fpb .fobl .fcb')).length === 8 && /Všetky obchody \(\d+\)/.test(await txt('#fpb .fobl')));
  await p.click('#fpb .fobl .fcb'); await p.waitForTimeout(250);
  ok('ťuknutie na obchod ukáže jeho platby', (await p.$$('#fpb .fobx .ftx')).length > 0);
  await p.click('#fpb .fobx .ftx'); await p.waitForTimeout(500);
  ok('platba otvorí detail', await p.evaluate(() => $('sFTx').classList.contains('on')));
  await p.click('#ftxok'); await p.waitForTimeout(400);
  ok('Najväčšie platby: 5', (await p.$$eval('#fpb .fh2', L => L.some(x => x.textContent === 'Najväčšie platby'))) && (await p.$$('#fpb .fh2 + .list .ftx')).length === 5);
  await p.click('[data-fob="cat"]'); await p.waitForTimeout(250);
  ok('prepínač Kategórie', await p.evaluate(() => document.querySelector('[data-fob="cat"]').classList.contains('on')) && (await p.$$('#fpb .fobl .fcb')).length > 0);
  await p.click('#fpb .fobr'); await p.waitForTimeout(300);
  const heroRec = await txt('#fpb .fhero');
  ok('Bez pravidelných platieb zmení súčet', /bez pravidelných platieb/.test(heroRec) && (await txt('#fpb .fhero .v')) !== heroAll, heroRec);
  await p.click('[data-fobp="own"]'); await p.waitForTimeout(250);
  await p.fill('#fobod', '2026-11-01'); await p.dispatchEvent('#fobod', 'change'); await p.waitForTimeout(250);
  await p.fill('#fobdo', '2026-11-30'); await p.dispatchEvent('#fobdo', 'change'); await p.waitForTimeout(250);
  t = await txt('#fpb');
  ok('Vlastné od–do: 1. 11. – 30. 11.', /1\. 11\. 2026 – 30\. 11\. 2026 · 30 dní/.test(t), t.slice(0, 300));
  await p.click('#fpb .fobr'); await p.waitForTimeout(250);
  const hv = await txt('#fpb .fhero .v');
  ok('Vlastné november = mesačný súčet', hv.replace(/\s/g, '') === E(calc.novT), hv + ' vs ' + calc.novT);
  await p.fill('#fobod', '2026-08-01'); await p.dispatchEvent('#fobod', 'change'); await p.waitForTimeout(250);
  ok('upozornenie, keď výpisy začínajú neskôr', /Výpisy máš až od 1\. 9\. 2026/.test(await txt('#fpb')));
  ok('voľba sa uloží len do planovac-fin-obdobie', await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('planovac-fin-obdobie')); return o.p === 'own' && o.od === '2026-08-01' && o.do === '2026-11-30' && o.by === 'cat'; }));
  await p.reload(); await p.waitForTimeout(800); await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  if (!(await p.$('#fsum [data-ptab]'))) { await p.click('[data-ftab="1"]'); await p.waitForTimeout(400); }
  await p.click('[data-ptab="2"]'); await p.waitForTimeout(300);
  ok('po znovuotvorení ostane Vlastné', await p.evaluate(() => document.querySelector('[data-fobp="own"]').classList.contains('on') && $('fobod').value === '2026-08-01'));
  await p.click('[data-fobp="3m"]'); await p.waitForTimeout(250);
  ok('Posledné 3 mesiace funguje', await p.evaluate(() => document.querySelector('[data-fobp="3m"]').classList.contains('on')) && !!(await p.$('#fpb .fhero')));
  ok('dáta Financií nezmenené', (await p.evaluate(() => localStorage.getItem('planovac-fin'))) === fin0);
  ok('dáta smien nezmenené', await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('planovac-m')).days).length === 39));
  ok('bez chýb v konzole', !errs.length, errs.join('; '));
  console.log(res.filter(Boolean).length + '/' + res.length); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
