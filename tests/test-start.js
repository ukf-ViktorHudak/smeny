// Test: appka sa vždy otvorí na Úvode, nech bola naposledy otvorená ktorákoľvek časť – Playwright, iPhone 13.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-start.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch(), res = [], errs = [];
  const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const open = async () => { const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('http://localhost:8765/'); await p.waitForTimeout(600); return p; };
  const part = p => p.evaluate(() => document.body.dataset.part);
  let p = await open(); await p.click('[data-hl=local]'); await p.waitForTimeout(300);
  for (const x of ['smeny', 'fin', 'vyl']) {
    await p.click(`#hm [data-go=${x}] >> visible=true >> nth=0`).catch(() => p.evaluate(q => showPart(q), x)); await p.waitForTimeout(300);
    ok(`z Úvodu sa otvorí ${x}`, await part(p) === x, await part(p));
    await p.close(); p = await open();   // zatvorenie a nové otvorenie appky
    ok(`po zatvorení v časti ${x} sa appka otvorí na Úvode`, await part(p) === 'home' && await p.isVisible('#hm .wg'), await part(p));
  }
  // zariadenie so starou uloženou hodnotou z predošlej verzie
  await p.evaluate(() => localStorage.setItem('planovac-ui', JSON.stringify({ part:'fin', local:1 }))); await p.close(); p = await open();
  ok('stará zapamätaná časť sa ignoruje, „bez prihlásenia“ ostáva', await part(p) === 'home' && !(await p.$('#hlg')) && await p.isVisible('#hm .wg'));
  // režim Iba Financie
  await p.evaluate(() => { localStorage.setItem('planovac-prof', JSON.stringify({ mode:'fin' })); }); await p.close(); p = await open();
  ok('Iba Financie: začína na Úvode bez Smien', await part(p) === 'home' && !!(await p.$('#hm .wg.f')) && !(await p.$('#hm .wg.s')));
  await p.click('#homeb', { timeout:500 }).catch(() => {}); await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  await p.click('#homeb'); await p.waitForTimeout(400);
  ok('Iba Financie: tlačidlo Úvod vo Financiách vráti na Úvod', await part(p) === 'home');
  ok('bez chýb v konzole', !errs.length, errs.join(' | '));
  await b.close(); console.log(`${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
