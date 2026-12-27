// Test: Financie a Úvod rátajú zárobok k dnešku (nie plán celého mesiaca) – Playwright, iPhone 13,
// vymyslené smeny + tests/vzor-pohyby-ofx.xml (vymyslené pohyby). Dátum v prehliadači je pevne nastavený.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-k-dnesku.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const res = []; const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  const sp = s => s.replace(/[\s\u00a0\u202f]/g, '');
  const errs = [];
  // otvorí appku s daným dátumom; prvý raz naimportuje výpis a pripraví smeny
  async function open(date, first) {
    const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
    const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => errs.push(e.message));
    await p.clock.setFixedTime(new Date(date));
    if (first) await c.addInitScript(([f, m]) => { if (!localStorage.getItem('planovac-fin') && f) { localStorage.setItem('planovac-fin', f); localStorage.setItem('planovac-m', m); } }, first);
    await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
    if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
    return { p, c };
  }
  // príprava dát: import výpisu (november 2026) + smeny 150 €/deň každý párny deň 2.–26. 11. (13 dní)
  let { p, c } = await open('2026-11-17T10:00:00');
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(500);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-idone]'); await p.waitForTimeout(400);
  await p.evaluate(() => {
    const o = JSON.parse(JSON.stringify(S)), w = o.cats.find(c => c.work) || o.cats[0]; w.pay = 'day'; w.rh = [{ from:'2000-01', rate:150, soloB:0, fond:0 }];
    o.tax.on = true; o.tax.res = 0;
    for (let d = 2; d <= 26; d += 2) o.days[`2026-11-${String(d).padStart(2, '0')}`] = String(w.id);
    localStorage.setItem('planovac-m', JSON.stringify(o)); });
  const data = await p.evaluate(() => [localStorage.getItem('planovac-fin'), localStorage.getItem('planovac-m')]);
  await c.close();

  const hero = async (p, mk) => {
    await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
    await p.click('[data-ftab="0"]'); await p.waitForTimeout(400);
    await p.click(`#fexp .fstrip [data-fmi="${mk}"]`); await p.waitForTimeout(300);
    await p.click('[data-ftab="1"]'); await p.waitForTimeout(500);
    if (!(await p.$('#fpb .fhdet'))) { await p.click('#fpb [data-fop="hero"]'); await p.waitForTimeout(200); }
    return p.evaluate(() => document.querySelector('#fpb .fhero').innerText);
  };
  // 17. 11.: odpracované 2., 4., … 16. = 8 dní × 150 = 1200 hrubé, odvody 2026 = 121,92 + 303,11 = 425,03
  ({ p, c } = await open('2026-11-17T10:00:00', data));
  const before = await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')]);
  let t = await hero(p, '2026-11');
  ok('Zarobil si 775 € (k dnešku, čisto)', /Zarobil si 775\s€/.test(t), t);
  ok('Detail: Príjem zo smien k dnešku (čistý) 774,97 €', /Príjem zo smien k dnešku \(čistý\)\s*774,97/.test(t), t);
  ok('Detail: plán do konca mesiaca 1 524,97 €', sp(t).includes('Akodrobíšplánzkalendáradokoncamesiaca,zarobíščisto1524,97€'), t);
  await p.evaluate(() => showPart('home')); await p.waitForTimeout(400);
  let hm = await p.evaluate(() => document.querySelector('#hm .hpn:not([inert])').innerText);
  ok('Úvod Smeny: Čisto k dnešku 774,97 €', /774,97\s€\s*Čisto k dnešku/.test(hm), hm);
  ok('karty na Úvode majú len názov, číslo a jeden riadok', await p.evaluate(() => [...document.querySelectorAll('#hm .hpn:not([inert]) .hm2 .wg')].every(e => e.children.length === 3 && e.querySelectorAll('.k').length === 1)), hm);
  ok('Úvod Financie: Ostáva počíta so zárobkom k dnešku', await p.evaluate(() => { const W = FIN.widget(); return W && Math.abs(W.left - (774.97 - W.spent)) < 0.01; }));
  // ručná faktúra má prednosť aj pri „k dnešku“
  await p.evaluate(() => { const id = String((S.cats.find(c => c.work) || S.cats[0]).id); BON.b['2026-11'] = { [id]:{ a:0, n:'', f:2000 } }; });
  t = await hero(p, '2026-11');
  ok('s faktúrou 2000 €: príjem 1 574,97 € (2000 − 425,03)', sp(t).includes('1574,97'), t);
  ok('s faktúrou: riadok plánu sa neukazuje', !/Ak odrobíš plán/.test(t), t);
  await p.evaluate(() => { delete BON.b['2026-11']; });
  ok('dáta smien a Financií sa nezmenili', JSON.stringify(before) === JSON.stringify(await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')])));
  await c.close();

  // 3. 11.: 1 deň (150 €) − celé odvody = záporný čistý zárobok
  ({ p, c } = await open('2026-11-03T10:00:00', data));
  t = await hero(p, '2026-11');
  ok('3. 11.: najprv odvody 150 € / 425 €, bez mínusu v čísle', /Najprv zarábaš na odvody\s*150\s€\s*\/\s*425\s€/.test(t) && !/Minul si viac/.test(t), t);
  ok('3. 11.: Detail rozpíše 150 € a odvody −425,03 €', /Zarobené k dnešku \(hrubé\)\s*150,00\s€/.test(t) && /Odvody za celý mesiac\s*[−-]425,03/.test(t), t);
  await c.close();

  // 17. 12.: november je minulý mesiac → celý mesiac, bez riadku plánu
  ({ p, c } = await open('2026-12-17T10:00:00', data));
  t = await hero(p, '2026-11');
  ok('minulý mesiac: príjem 1 524,97 € (čistý odhad)', /Príjem zo smien \(čistý odhad\)\s*1\s?524,97/.test(t.replace(/[\u00a0\u202f]/g, ' ')), t);
  ok('minulý mesiac: bez riadku plánu', !/Ak odrobíš plán/.test(t));
  await c.close();

  ok('bez chýb v konzole', !errs.length, errs.join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
