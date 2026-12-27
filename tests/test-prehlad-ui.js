// Test nového Prehľadu (Mesiac + Trendy + report mesiaca) – Playwright, iPhone 13, vymyslené dáta z tests/vzor-pohyby-ofx.xml.
// September a október sú vymyslená kópia novembra s inými sumami, smeny sú vymyslené. Ukladá sa len v testovacom prehliadači.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-prehlad-ui.js`.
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
  await p.click('#fexp .fstrip [data-fmi="2026-11"]'); await p.waitForTimeout(300);
  await p.click('[data-ftab="1"]'); await p.waitForTimeout(600);

  ok('3 záložky: Mesiac, Trendy, Obdobie', (await p.$$eval('#fsum [data-ptab]', L => L.map(x => x.textContent).join(','))) === 'Mesiac,Trendy,Obdobie');
  let t = await txt('#fpb');
  ok('hero: jedna veta Zarobil/minul', /Zarobil si [\d\s\u202f]+€ a minul [\d\s\u202f]+€\./.test(t), t.slice(0, 200));
  ok('Detail je zbalený', !(await p.$('#fpb .fhdet')));
  await p.click('#fpb [data-fop="hero"]'); await p.waitForTimeout(200);
  ok('Detail sa rozbalí (príjem, minuté)', /Príjem zo smien[\s\S]*Minuté/.test(await txt('#fpb .fhdet')));
  ok('kategórie: najviac 5 + Všetky', (await p.$$('#fpb .fcats .fcb')).length === 5 && /Všetky kategórie \(\d+\)/.test(await txt('#fpb .fcats')));
  await p.click('#fpb [data-fop="cats"]'); await p.waitForTimeout(200);
  ok('Všetky kategórie sa rozbalia', (await p.$$('#fpb .fcats .fcb')).length > 5);
  ok('Najväčšie platby: 3 riadky', (await p.$$eval('#fpb .fh2', L => L.some(x => x.textContent === 'Najväčšie platby'))) && (await p.$$('#fpb .fh2 + .list .ftx[data-open]')).length >= 3);
  const acc = await p.$$eval('#fpb .facc > button', L => L.map(x => x.dataset.fop));
  ok('Viac o mesiaci: zbalené riadky', ['ins', 'cum', 'cal', 'shop', 'work'].every(k => acc.includes(k)) && !(await p.$('#fpb .pane.on')), acc.join(','));
  await p.click('#fpb [data-fop="cal"]'); await p.waitForTimeout(200);
  ok('Výdavky po dňoch sa rozbalia', !!(await p.$('#fpb .pane.on .fheat')));
  await p.click('#fpb .fheat [data-fday="2026-11-03"]'); await p.waitForTimeout(200);
  ok('ťuknutie na deň ukáže platby', !!(await p.$('#fpb .fdsel')));
  await p.click('#fpb [data-fop="ins"]'); await p.waitForTimeout(200);
  const ins = await p.$('#fpb .pane.on [data-fins="t"]');
  if (ins) { await ins.click(); await p.waitForTimeout(400); ok('postreh Pravidelné platby → Trendy', await p.evaluate(() => document.querySelector('[data-ptab="1"]').classList.contains('on') && !!document.querySelector('#fprec + .list .ftx'))); }

  await p.click('[data-ptab="1"]'); await p.waitForTimeout(300);
  t = await txt('#fpb');
  ok('Trendy: priemer a Reporty mesiacov', /Mesačne ti zostáva v priemere[\s\S]*Reporty mesiacov[\s\S]*November[\s\S]*Október[\s\S]*September/.test(t), t.slice(0, 300));
  ok('graf má 3 klikateľné mesiace', (await p.$$('#fpb .fbars [data-frep]')).length === 3);
  await p.click('#fpb .fbars [data-frep="2026-10"]'); await p.waitForTimeout(500);
  ok('report sa otvorí', await p.evaluate(() => $('pFRep').classList.contains('on')));
  t = await txt('#frep');
  ok('report: Október, Zostalo, porovnanie, trio', /Október 2026[\s\S]*Zostalo[\s\S]*oproti mesiacu september[\s\S]*Príjem[\s\S]*Výdavky[\s\S]*Odložené/.test(t), t.slice(0, 300));
  ok('report: Čo sa zmenilo + smeny', /Čo sa zmenilo[\s\S]*Odpracoval si 13 dní/.test(t));
  ok('report: Top kategórie a Najväčšie platby', /Top kategórie[\s\S]*Najväčšie platby/.test(t));
  await p.click('#frep .fnav2 button:last-child'); await p.waitForTimeout(300);
  ok('šípka → ďalší mesiac', /November 2026/.test(await txt('#frep h1')));
  ok('za december nie je výpis → šípka vypnutá', await p.evaluate(() => document.querySelector('#frep .fnav2 button:last-child').disabled));
  await p.click('#frep [data-open]'); await p.waitForTimeout(500);
  ok('platba v reporte otvorí detail', await p.evaluate(() => $('sFTx').classList.contains('on')));
  await p.click('#ftxok'); await p.waitForTimeout(400);
  await p.click('#frep [data-back]'); await p.waitForTimeout(500);
  ok('Späť zatvorí report', await p.evaluate(() => !$('pFRep').classList.contains('on')));
  ok('dáta smien nezmenené testom Prehľadu', await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('planovac-m')).days).length === 39));
  ok('pás: „jan ’27“ v jednom riadku', await p.evaluate(() => { const b = [...document.querySelectorAll('#fsum .fstrip button')].find(x => /’27/.test(x.textContent)); const s = b && b.querySelector('span'); return !!s && s.getClientRects().length === 1 && s.offsetHeight < 24; }));
  ok('bez chýb v konzole', !errs.length, errs.join('; '));
  console.log(res.filter(Boolean).length + '/' + res.length); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
