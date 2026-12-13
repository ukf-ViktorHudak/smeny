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
  const bb = await (await p.$('#fexp .fbig')).boundingBox();
  await swipe(bb.x + bb.width*0.7, bb.y + bb.height/2, -200);
  let m = await mon('#fexp'); ok('karta doľava → December', /December/.test(m), m);
  { const b2 = await (await p.$('#fexp .fmz.card')).boundingBox(); await swipe(b2.x + b2.width*0.3, b2.y + b2.height/2, 200); }
  m = await mon('#fexp'); ok('karta doprava → November', /November/.test(m), m);
  const hb = await (await p.$('#fexp .hd')).boundingBox();
  await swipe(hb.x + 60, hb.y + hb.height/2, 200);
  m = await mon('#fexp'); ok('hlavička doprava → Október', /Október/.test(m), m);
  await p.click('#fexp .fedge.r'); await p.waitForTimeout(300);
  m = await mon('#fexp'); ok('šípka na karte → November', /November/.test(m), m);
  // inde = Prehľad
  const lb = await (await p.$('#flist')).boundingBox();
  await swipe(300, Math.min(lb.y + 40, 500), -220);
  const t1 = await p.evaluate(() => document.getElementById('vFSum').getBoundingClientRect().left);
  ok('zoznam doľava → Prehľad', Math.abs(t1) < 5, t1);
  ok('Prehľad má November', /November/.test(await mon('#fsum')));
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
