// Test prepínania mesiacov potiahnutím vo Financiách (Playwright, iPhone 13, dotyk cez CDP, vymyslené dáta z tests/vzor-pohyby-ofx.xml).
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-mesiace.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); const errs=[]; p.on('pageerror', e=>errs.push(e.message));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(500);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(500);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600);
  await p.click('#fimp [data-idone]'); await p.waitForTimeout(500);
  const cdp = await c.newCDPSession(p);
  const swipe = async (x, y, dx) => {
    await cdp.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x,y}] });
    for (let i=1;i<=8;i++){ await cdp.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{x:x+dx*i/8,y}] }); await p.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }); await p.waitForTimeout(700);
  };
  const mon = sel => p.evaluate(s => (document.querySelector(s + ' .hd.c h1')||{}).textContent||'', sel);
  const res = []; const ok = (n, c, i='') => { res.push(!!c); console.log((c?'OK  ':'ZLE ')+n+(c?'':' :: '+i)); };
  const subNow = () => p.evaluate(() => document.querySelector('.ftab.on, #ftabs .on')?.textContent || '');
  const m0 = await mon('#fexp'); ok('štart November', /November/.test(m0), m0);
  ok('hlavička má Import a Nastavenia', await p.$('#fexp .hd .fhb [data-fimp]') && await p.$('#fexp .hd .fhb [data-fset]'));
  ok('starý riadok nástrojov a výsledok importu vo Výdavkoch zmizli', !(await p.$('#fexp .ftools')) && !(await p.$('#fexp .fres')));
  await p.screenshot({ path:require('os').tmpdir() + '/mesiace-r1.png' });
  const bb = await (await p.$('#fcar')).boundingBox();
  await swipe(bb.x + bb.width*0.7, bb.y + bb.height/2, -200);
  let m = await mon('#fexp'); ok('karta doľava → December', /December/.test(m), m);
  { const b2 = await (await p.$('#fcar')).boundingBox(); await swipe(b2.x + b2.width*0.3, b2.y + b2.height/2, 200); }
  m = await mon('#fexp'); ok('karta doprava → November', /November/.test(m), m);
  const hb = await (await p.$('#fexp .hd')).boundingBox();
  await swipe(hb.x + 60, hb.y + hb.height/2, 200);
  m = await mon('#fexp'); ok('hlavička doprava → Október', /Október/.test(m), m);
  await p.click('#fcar .fedge.r'); await p.waitForTimeout(300);
  m = await mon('#fexp'); ok('šípka na karte → November', /November/.test(m), m);
  ok('pás mesiacov je vo Výdavkoch a zvýraznený je november', /nov/.test(await p.textContent('#fexp .fstrip .on')));
  await p.click('#fexp .fstrip [data-fmi="2026-12"]'); await p.waitForTimeout(500);
  m = await mon('#fexp'); ok('ťuk na pás → December', /December/.test(m), m);
  ok('karta sa posunula s pásom', /December/.test(await mon('#fsum')) && /dec/.test(await p.textContent('#fexp .fstrip .on')));
  ok('pás má všetky mesiace od januára minulého po december budúceho roka', await p.evaluate(() => { const y = new Date().getFullYear(), L = [...document.querySelectorAll('#fexp .fstrip [data-fmi]')].map(b => b.dataset.fmi); return L[0] === (y - 1) + '-01' && L[L.length - 1] === (y + 1) + '-12' && L.length === 36; }));
  { const s0 = await p.evaluate(() => document.querySelector('#fexp .fstrip').scrollLeft);
    const sb = await (await p.$('#fexp .fstrip')).boundingBox(); await swipe(sb.x + 100, sb.y + sb.height / 2, 200); await p.waitForTimeout(500);
    const s1 = await p.evaluate(() => document.querySelector('#fexp .fstrip').scrollLeft);
    ok('pás sa dá posunúť prstom', s1 < s0 - 50, s0 + ' → ' + s1); }
  m = await mon('#fexp'); ok('posunutie pásu nemení mesiac', /December/.test(m), m);
  ok('posunutie pásu neprepne na Prehľad', await p.evaluate(() => document.getElementById('vFExp').getBoundingClientRect().left === 0));
  await p.click('#fexp .fstrip [data-fmi="2026-11"]'); await p.waitForTimeout(500);
  m = await mon('#fexp'); ok('ťuk na november → November', /November/.test(m), m);
  ok('aj Prehľad má November', /November/.test(await mon('#fsum')));
  // inde = Prehľad
  await p.evaluate(() => document.getElementById('vFExp').scrollTo(0, 250)); await p.waitForTimeout(200);
  const lb = await p.evaluate(() => { const r = [...document.querySelectorAll('#flist .ftx')].map(e => e.getBoundingClientRect()).find(r => r.top > 80 && r.bottom < 560); return { y:r.top + r.height / 2 }; });
  await swipe(300, lb.y, -220);
  const t1 = await p.evaluate(() => document.getElementById('vFSum').getBoundingClientRect().left);
  ok('zoznam doľava → Prehľad', Math.abs(t1) < 5, t1);
  ok('Prehľad má November', /November/.test(await mon('#fsum')));
  ok('pás mesiacov je aj v Prehľade', /nov/.test(await p.textContent('#fsum .fstrip .on')));
  await p.screenshot({ path:require('os').tmpdir() + '/mesiace-r2.png' });
  const hh = await (await p.$('#fsum .fhero.fmz')).boundingBox();
  await swipe(hh.x + hh.width*0.7, hh.y + 30, -200);
  ok('Prehľad: hero doľava → December', /December/.test(await mon('#fsum')));
  ok('Prehľad: ostal na záložke Mesiac', await p.evaluate(() => document.querySelector('[data-ptab="0"]').classList.contains('on')));
  ok('Výdavky sa tiež prepli', /December/.test(await mon('#fexp')));
  const hero2 = await (await p.$('#fsum .fhero')).boundingBox();
  await swipe(300, hero2.y + hero2.height + 60, -220);
  ok('Prehľad mimo karty → Kategórie', await p.evaluate(() => document.querySelector('[data-ptab="1"]').classList.contains('on')));
  ok('mesiac sa nezmenil', /December/.test(await mon('#fsum')));
  await p.screenshot({ path:require('os').tmpdir() + '/mesiace-r3.png' });
  ok('bez chýb v konzole', !errs.length, errs.join('; '));
  console.log(res.filter(Boolean).length + '/' + res.length); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
