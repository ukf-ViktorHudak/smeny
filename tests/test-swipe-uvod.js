// Test: gesto späť na Úvod – potiahnutie od ľavého okraja doprava (ako v appkách na iPhone) v Smenách, Financiách a Výletoch.
// Zároveň kontroluje, že gestá ďalej od okraja (mesiace v kalendári, karty) fungujú ako predtým a že sa nezmenia uložené dáta.
// Playwright, iPhone 13, dotyk cez CDP, vymyslené dáta z tests/vzor-pohyby-ofx.xml. Dátum je pevne 17. 12. 2026.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-swipe-uvod.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-17T10:00:00'));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-idone]'); await p.waitForTimeout(400);
  const cdp = await c.newCDPSession(p);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints:pts });
  async function swipe(x, y, dx, { steps = 10, ms = 16, hold = false } = {}) {
    await touch('touchStart', [{ x, y }]);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', [{ x:x + dx * i / steps, y }]); await p.waitForTimeout(ms); }
    if (hold) return;
    await touch('touchEnd', []); await p.waitForTimeout(700);
  }
  const tap = async (x, y) => { await touch('touchStart', [{ x, y }]); await p.waitForTimeout(40); await touch('touchEnd', []); await p.waitForTimeout(500); };
  const part = () => p.evaluate(() => PART);
  const clean = () => p.evaluate(() => !document.body.classList.contains('bk') && ['home', 'views', 'tabs', 'homeb', 'fin', 'vyl'].every(id => !document.getElementById(id).style.translate) && !document.getElementById('home').style.clipPath);
  const res = []; const ok = (n, v, d = '') => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v ? '' : ' :: ' + d)); };
  const before = await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')]);

  // ---------- Smeny ----------
  await p.evaluate(() => showPart('smeny')); await p.waitForTimeout(400);
  const mon = () => p.evaluate(() => V.getMonth());
  const m0 = await mon();
  const cell = await p.evaluate(() => { const r = [...document.querySelectorAll('#g .day:not(.out)')].find(d => d.getBoundingClientRect().left < 40).getBoundingClientRect(); return { x:r.left, y:r.top + r.height / 2, w:r.width }; });
  ok('Monday v kalendári začína blízko okraja (test má zmysel)', cell.x < 22, JSON.stringify(cell));
  await swipe(200, cell.y, 120);
  ok('Smeny: potiahnutie v strede kalendára = predchádzajúci mesiac, ostáva Smeny', (await part()) === 'smeny' && (await mon()) === (m0 + 11) % 12, `${await part()} ${await mon()}`);
  await p.evaluate(() => moveMonth(1)); await p.waitForTimeout(1000);
  const m1 = await mon();
  // počas ťahania je pod Smenami vidieť Úvod
  await swipe(6, cell.y, 160, { hold:true });
  const mid = await p.evaluate(() => ({ bk:document.body.classList.contains('bk'), tr:document.getElementById('views').style.translate, hv:getComputedStyle(document.getElementById('home')).visibility }));
  await p.screenshot({ path:'/tmp/swipe-mid.png' });
  ok('Smeny: počas ťahania od okraja sa appka posúva a pod ňou je Úvod', mid.bk && /^160px/.test(mid.tr) && mid.hv === 'visible', JSON.stringify(mid));
  await touch('touchEnd', []); await p.waitForTimeout(700);
  ok('Smeny: po pustení (160 px) → Úvod', (await part()) === 'home', await part());
  ok('Smeny: mesiac v kalendári sa nezmenil', (await mon()) === m1);
  ok('Po návrate nezostali posunuté vrstvy', await clean());
  await p.screenshot({ path:'/tmp/swipe-home.png' });

  await p.evaluate(() => showPart('smeny')); await p.waitForTimeout(400);
  await swipe(6, cell.y, 60, { steps:10, ms:40 });
  ok('Smeny: krátke pomalé potiahnutie od okraja sa vráti, ostáva Smeny', (await part()) === 'smeny' && (await mon()) === m1);
  ok('Smeny: po vrátení nezostali posunuté vrstvy, Úvod skrytý', (await clean()) && await p.evaluate(() => getComputedStyle(document.getElementById('home')).visibility === 'hidden'));
  await tap(cell.x + 4, cell.y);
  ok('Smeny: ťuknutie na deň pri okraji ďalej otvorí deň', await p.evaluate(() => openSh === 'sDay'));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(400);
  await p.evaluate(() => openDay(Object.keys(S.days)[0] || '2026-12-17')).catch(() => {}); await p.waitForTimeout(400);
  if (await p.evaluate(() => !!openSh)) { await swipe(6, 400, 200); ok('Smeny: pri otvorenom okne dňa gesto nejde na Úvod', (await part()) === 'smeny'); await p.evaluate(() => closeSheet()); await p.waitForTimeout(400); }
  // karta Zárobok: v strede = späť na kalendár, od okraja = Úvod
  await p.evaluate(() => setTab(1)); await p.waitForTimeout(500);
  await swipe(200, 300, 160);
  ok('Zárobok: potiahnutie v strede = späť na kalendár', (await p.evaluate(() => tab)) === 0 && (await part()) === 'smeny');
  await p.evaluate(() => setTab(1)); await p.waitForTimeout(500);
  await swipe(5, 300, 180);
  ok('Zárobok: od okraja = Úvod', (await part()) === 'home');
  await p.evaluate(() => setTab(0)); await p.waitForTimeout(300);

  // ---------- Financie ----------
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(500);
  const strip = await p.evaluate(() => { const r = document.querySelector('#fexp .fstrip').getBoundingClientRect(); return { y:r.top + r.height / 2, sl:document.querySelector('#fexp .fstrip').scrollLeft }; });
  await swipe(5, strip.y, 200);
  const sl2 = await p.evaluate(() => document.querySelector('#fexp .fstrip').scrollLeft);
  ok('Financie: od okraja cez pás mesiacov = Úvod, pás sa neposunul', (await part()) === 'home' && Math.abs(sl2 - strip.sl) < 2, `${await part()} ${strip.sl}→${sl2}`);
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(500);
  await swipe(5, 450, 200);
  ok('Financie: od okraja cez pole Hľadať = Úvod', (await part()) === 'home');
  await p.evaluate(() => { showPart('fin'); }); await p.waitForTimeout(400);
  await p.click('#fexp [data-fset]'); await p.waitForTimeout(500);
  await swipe(5, 400, 220);
  ok('Financie: na otvorenej podstránke (Nastavenia) ide gesto len späť z nej', (await part()) === 'fin' && await p.evaluate(() => !pushOpen));
  ok('Po všetkom nezostali posunuté vrstvy', await clean());

  // ---------- Výlety ----------
  await p.evaluate(() => showPart('vyl')); await p.waitForTimeout(500);
  await swipe(5, 400, 200);
  ok('Výlety: od okraja = Úvod', (await part()) === 'home');

  const after = await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')]);
  ok('Uložené dáta smien a Financií sa nezmenili', before[0] === after[0] && before[1] === after[1]);
  ok('Bez chýb v konzole', !errs.length, errs.join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
