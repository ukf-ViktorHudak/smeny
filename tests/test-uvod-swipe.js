// Test: Úvod – potiahnutie do strany (aj šípka na karte) posunie mesiac čísla aj kariet naraz, ťuknutie otvorí appku v tom mesiaci,
// návrat na Úvod a dlhší pobyt v pozadí vrátia aktuálny mesiac. Playwright, iPhone 13, vymyslené smeny +
// tests/vzor-pohyby-ofx.xml (vymyslené pohyby, november 2026). Dátum v prehliadači je pevne nastavený na 17. 12. 2026.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-uvod-swipe.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const res = []; const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  const errs = [];
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => errs.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-17T10:00:00'));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  // príprava: výpis za november + smeny 100 €/deň každý párny deň novembra a decembra
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-idone]'); await p.waitForTimeout(400);
  await p.evaluate(() => {
    const o = JSON.parse(JSON.stringify(S)), w = o.cats.find(c => c.work) || o.cats[0]; w.pay = 'day'; w.rh = [{ from:'2000-01', rate:100, soloB:0, fond:0 }];
    o.tax.on = false;
    for (const m of ['11', '12']) for (let d = 2; d <= 28; d += 2) o.days[`2026-${m}-${String(d).padStart(2, '0')}`] = String(w.id);
    localStorage.setItem('planovac-m', JSON.stringify(o)); localStorage.setItem('planovac-ui', JSON.stringify({ part:'home', local:1 })); });
  await p.reload(); await p.waitForTimeout(800);
  const before = await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')]);
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/[\u00a0\u202f]/g, ' ') : ''; }, sel);
  const P0 = "#hm .hpn:not([inert])", cur = w => `${P0} .wg.${w}`, hero = `${P0} .hro`, off = () => p.evaluate(() => HMO);
  const arrow = async d => { await p.click(`${P0} [data-hmv="${d}"]`); await p.waitForTimeout(450); };
  async function drag(w, dx) {
    const r = await p.locator(cur(w)).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    await p.mouse.move(x, y); await p.mouse.down();
    for (let i = 1; i <= 8; i++) { await p.mouse.move(x + dx * i / 8, y + 2); await p.waitForTimeout(16); }
    await p.mouse.up(); await p.waitForTimeout(450);
  }

  ok('Úvod: aktuálny mesiac, bez tlačidla „Späť na …“', await off() === 0 && !(await p.$('[data-hmnow]')));
  let t = await txt(cur('s'));
  ok('Smeny dnes: 800 € Hrubo k dnešku (8 dní do 17. 12.)', /800 €\s*Hrubo k dnešku/.test(t), t);

  await drag('s', 200);   // doprava = predošlý mesiac
  t = await txt(cur('s'));
  ok('po potiahnutí: Smeny 1 400 € Hrubo za november (14 dní), bez „z plánu“', /1 400 €\s*Hrubo za november/.test(t) && !t.includes('z plánu') && t.includes('14 dní'), t);
  t = await txt(cur('f'));
  ok('Financie idú na november spolu so Smenami', t.includes('Minuté v novembri'), t);
  const W = await p.evaluate(() => FIN.widget(2026, 10));
  t = await txt(hero);
  ok('číslo hore: november = zárobok − výdavky', Math.abs(W.left - (1400 - W.spent)) < 0.01 && (W.left < 0 ? /Minul si viac o/ : /Zostalo ti z novembra/).test(t) && t.replace(/\s/g, '').includes(String(Math.abs(W.left)).replace('.', ',')), t);
  ok('v minulom mesiaci sa úlohy neukazujú', !(await p.$(`${P0} .tsk`)));
  ok('tlačidlo „Späť na december“ sa ukázalo', (await txt('[data-hmnow]')) === 'Späť na december');

  await drag('f', 60); await drag('s', -20);   // krátke ťahanie: mesiac sa nemení
  ok('krátke potiahnutie mesiac nezmení', await off() === -1);
  ok('po potiahnutí sa appka neotvorila', await p.evaluate(() => PART === 'home'));
  await arrow(1); ok('šípka doprava: december', await off() === 0);
  await arrow(-1); ok('šípka doľava: november', await off() === -1);

  // ťuknutie: Smeny v novembri
  await p.click(cur('s')); await p.waitForTimeout(500);
  ok('ťuknutie otvorí Smeny v novembri 2026', await p.evaluate(() => PART === 'smeny' && V.getMonth() === 10 && V.getFullYear() === 2026));
  await p.click('#homeb'); await p.waitForTimeout(500);
  ok('návrat na Úvod: znova aktuálny mesiac', await off() === 0 && !(await p.$('[data-hmnow]')));

  // budúci mesiac a Financie
  await drag('s', -200); t = await txt(P0);
  ok('január 2027: Plán na január', t.includes('Plán na január 2027'), t);
  await arrow(-1); await arrow(-1); await arrow(-1); t = await txt(cur('f'));
  ok('Financie október 2026 bez výpisu', t.includes('Výpis za október ešte nie je načítaný.'), t);
  await arrow(1);
  await p.click(cur('f')); await p.waitForTimeout(600);
  ok('ťuknutie otvorí Financie v novembri 2026', await p.evaluate(() => PART === 'fin' && !!document.querySelector('#fexp .fstrip [data-fmi="2026-11"].on')));

  // dlhší pobyt v pozadí: Financie aj Smeny späť na aktuálny mesiac; krátky odskok nič nemení
  const vis = async (hidden, at) => { if (at) await p.clock.setFixedTime(new Date(at));
    await p.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable:true, get:() => h }); document.dispatchEvent(new Event('visibilitychange')); }, hidden); await p.waitForTimeout(300); };
  await vis(true, '2026-12-17T10:05:00'); await vis(false, '2026-12-17T10:05:20');
  ok('krátky odskok (20 s): Financie ostali na novembri', await p.evaluate(() => !!document.querySelector('#fexp .fstrip [data-fmi="2026-11"].on')));
  await vis(true, '2026-12-17T10:06:00'); await vis(false, '2026-12-17T10:08:00');
  ok('po 2 min v pozadí: Financie na decembri', await p.evaluate(() => !!document.querySelector('#fexp .fstrip [data-fmi="2026-12"].on')));
  await p.click('#homeb'); await p.waitForTimeout(400);
  await drag('s', 200); await p.click(cur('s')); await p.waitForTimeout(400);
  await vis(true, '2026-12-17T10:10:00'); await vis(false, '2026-12-17T10:12:00');
  ok('po 2 min v pozadí: Smeny na decembri', await p.evaluate(() => V.getMonth() === 11));
  await p.click('#homeb'); await p.waitForTimeout(400);
  await drag('f', 200); await vis(true, '2026-12-17T10:15:00'); await vis(false, '2026-12-17T10:17:00');
  ok('po 2 min v pozadí: Úvod na aktuálnom mesiaci', await off() === 0);

  // „Späť na december“ a okraj rozsahu
  await drag('s', 200); await p.click('[data-hmnow]'); await p.waitForTimeout(300);
  ok('„Späť na december“ vráti aktuálny mesiac', await off() === 0);
  await p.evaluate(() => { HMO = hmRange()[1]; renderHome(); });
  ok('rozsah končí decembrom 2027, šípka je vypnutá', (await txt(hero)).includes('december 2027') && await p.isDisabled(`${P0} [data-hmv="1"]`));
  await drag('s', -200);
  ok('za december 2027 sa ďalej nedá', (await txt(hero)).includes('december 2027'));
  await p.evaluate(() => { HMO = hmRange()[0]; renderHome(); });
  ok('rozsah začína januárom 2025, šípka je vypnutá', (await txt(hero)).includes('2025') && await p.isDisabled(`${P0} [data-hmv="-1"]`));

  ok('dáta smien a Financií sa nezmenili', JSON.stringify(before) === JSON.stringify(await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')])));
  ok('bez chýb v konzole', !errs.length, errs.join(' | '));
  await p.screenshot({ path:'/tmp/uvod.png' });
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
