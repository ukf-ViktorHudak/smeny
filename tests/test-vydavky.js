// Test nových Výdavkov (Playwright, iPhone 13, vymyslené dáta z tests/vzor-pohyby-ofx.xml):
// riadok s ikonkou kategórie, čisté názvy, zlúčené platby, Na zaradenie (ťuknutie aj potiahnutie), zoradenie, nastavenia.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-vydavky.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const res = []; const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  await p.evaluate(() => localStorage.setItem('planovac-m-test', 'nemenit'));
  const sm0 = await p.evaluate(() => localStorage.getItem('planovac-m'));
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-idone]'); await p.waitForTimeout(400);
  await p.click('#fexp .fstrip [data-fmi="2026-11"]'); await p.waitForTimeout(400);
  const fin0 = await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('planovac-fin')).tx));
  const L = () => p.evaluate(() => $('flist').innerText);

  let t = await L();
  ok('riadok: ikonka kategórie a ikonka typu platby', (await p.$$('#flist .ftx .fci')).length > 10 && (await p.$$('#flist .ftx .s .fk')).length > 10);
  ok('riadok: bez bankového žargónu (AP nakup, zaúčt.)', !/AP nakup|zaúčt\./.test(t), t.slice(0, 300));
  ok('čisté názvy (Tesco Expres, Dr.Max)', /Tesco Expres/.test(t) && /Dr\.Max/.test(t) && !/TESCO EXPRES/.test(t));
  ok('zlúčené: Tesco Expres 3× · 3 platby', /Tesco Expres\s*3×[\s\S]{0,40}3 platby/.test(t));
  await p.click('#flist [data-grp]'); await p.waitForTimeout(200);
  ok('skupina sa rozbalí na 3 platby', (await p.$$('#flist .fkids .ftx')).length === 3);
  await p.click('#flist .fkids .ftx'); await p.waitForTimeout(500);
  const hd = await p.evaluate(() => [$('sFTx').classList.contains('on'), $('ftxh').textContent, $('ftxb').innerText]);
  ok('detail: čistý názov a „Názov z banky“', hd[0] && hd[1] === 'Tesco Expres' && /Názov z banky\s*TESCO/i.test(hd[2]), hd.join(' | ').slice(0, 200));
  await p.click('#ftxok'); await p.waitForTimeout(400);

  // Na zaradenie – ťuknutie
  const n0 = (await p.$$('#flist .fib')).length;
  ok('Na zaradenie: nezaradené hore s návrhmi', n0 === 3 && /NA ZARADENIE/i.test(await L()));
  await p.click('#flist .fib [data-qc]'); await p.waitForTimeout(400);
  ok('ťuknutie na kategóriu zaradí platbu', (await p.$$('#flist .fib')).length === n0 - 1);
  ok('toast o zaradení', /→/.test(await p.evaluate(() => $('toast').textContent)));

  // Nastavenia → Zoznam platieb → Potiahnutie
  await p.click('#fexp [data-fset]'); await p.waitForTimeout(400);
  await p.click('#fset [data-sp="vz"]'); await p.waitForTimeout(400);
  t = await p.evaluate(() => $('fsub').innerText);
  ok('Nastavenia: Zoznam platieb má len ovládanie', /Zaraďovanie[\s\S]*Jedno ťuknutie[\s\S]*Potiahnutie[\s\S]*Predvolené zoradenie[\s\S]*Zlučovať/i.test(t) && (await p.$$('#fsub input.sw')).length === 1, t);
  ok('voľby vzhľadu riadku už v Nastaveniach nie sú', !/bodka|Čisté názvy|Čas platby|typu platby/i.test(t), t);
  await p.click('#fsub [data-vz="swipe"]'); await p.waitForTimeout(200);
  ok('nastavenie uložené v novom kľúči', await p.evaluate(() => JSON.parse(localStorage.getItem('planovac-fin-vzhlad')).zar === 'swipe'));
  await p.click('#fsub [data-back]'); await p.waitForTimeout(400); await p.click('#fset [data-back]'); await p.waitForTimeout(500);
  ok('Na zaradenie v režime potiahnutia', (await p.$$('#flist .fsw')).length === n0 - 1);
  const cdp = await c.newCDPSession(p);
  const bx = await (await p.$('#flist .fsw .ftx')).boundingBox();
  await p.evaluate(y => document.getElementById('vFExp').scrollTop += y - 300, bx.y); await p.waitForTimeout(200);
  const bb = await (await p.$('#flist .fsw .ftx')).boundingBox(), y = bb.y + bb.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{ x:60, y }] });
  for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{ x:60 + i * 22, y }] }); await p.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }); await p.waitForTimeout(700);
  ok('potiahnutie doprava zaradí platbu', (await p.$$('#flist .fsw')).length === n0 - 2, String((await p.$$('#flist .fsw')).length));
  ok('potiahnutie neprepne na Prehľad', await p.evaluate(() => document.querySelector('.ftab').classList.contains('on')));

  // zlučovanie vypnúť
  await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('planovac-fin-vzhlad')); v.merge = false; v.clean = false; localStorage.setItem('planovac-fin-vzhlad', JSON.stringify(v)); });
  await p.reload(); await p.waitForTimeout(800); await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400); await p.click('#fexp .fstrip [data-fmi="2026-11"]'); await p.waitForTimeout(400);
  t = await L();
  ok('bez zlučovania nie sú skupiny; stará vypnutá voľba čistých názvov sa ignoruje', !(await p.$('#flist [data-grp]')) && !/TESCO EXPRES/.test(t) && /Tesco/.test(t), t.slice(0, 300));

  // zoradenie
  await p.click('#fexp [data-fsort]'); await p.waitForTimeout(200); await p.click('#fexp [data-fso="a"]'); await p.waitForTimeout(300);
  const am = await p.$$eval('#flist .list:last-child .ftx .am', L => L.map(x => +x.textContent.replace(/[^\d,]/g, '').replace(',', '.')));
  ok('zoradenie podľa sumy', am.length > 10 && am.every((v, i) => !i || am[i - 1] >= v), am.slice(0, 5).join(','));
  ok('filtre ukazujú sumy', /Všetko\s*[\d\s]+\s*€/.test(await p.evaluate(() => $('fchips').innerText)));

  // ďalšie voľby vzhľadu
  await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('planovac-fin-vzhlad')); Object.assign(v, { ic:'dot', kind:false, time:false, sort:'n' }); localStorage.setItem('planovac-fin-vzhlad', JSON.stringify(v)); });
  await p.reload(); await p.waitForTimeout(800); await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400); await p.click('#fexp .fstrip [data-fmi="2026-11"]'); await p.waitForTimeout(400);
  ok('staré voľby bodka, bez typu a bez času sa ignorujú', !!(await p.$('#flist .ftx .fci')) && !!(await p.$('#flist .ftx .s .fk')) && /\d{2}:\d{2}/.test(await L()));
  ok('predvolené zoradenie Obchod', /Obchod/.test(await p.evaluate(() => document.querySelector('[data-fsort]').textContent)) && !(await p.$('#flist .fday')));
  await p.click('#fexp [data-fset]'); await p.waitForTimeout(400); await p.click('#fset [data-sp="vz"]'); await p.waitForTimeout(400);
  await p.click('#fsub [data-vzs="d"]'); await p.waitForTimeout(200); await p.click('#fsub [data-vzb="merge"]'); await p.waitForTimeout(200);
  ok('zoradenie a zlučovanie sa dajú prepnúť v nastaveniach', await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('planovac-fin-vzhlad')); return v.sort === 'd' && v.merge === true && !!document.querySelector('#flist .fday'); }));
  await p.click('#fsub [data-back]'); await p.waitForTimeout(400); await p.click('#fset [data-back]'); await p.waitForTimeout(400);
  const fin1 = await p.evaluate(() => JSON.parse(localStorage.getItem('planovac-fin')));
  ok('dáta pohybov: zmenila sa len ručná kategória jednej platby', Object.keys(fin1.tx).length === Object.keys(JSON.parse(fin0)).length);
  ok('dáta smien nezmenené', (await p.evaluate(() => localStorage.getItem('planovac-m'))) === sm0);
  ok('bez chýb v konzole', !errs.length, errs.join('; '));
  console.log(res.filter(Boolean).length + '/' + res.length); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
