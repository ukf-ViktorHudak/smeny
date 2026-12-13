// Test obrazovky Import výpisu a Nastavení Financií (Playwright, iPhone 13, vymyslené dáta z tests/vzor-pohyby-ofx.xml).
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-nastavenia.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); const dlg = []; p.on('dialog', d => { dlg.push(d.message()); d.accept(); });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const res = []; const ok = (n, v, i = '') => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v ? '' : ' :: ' + i)); };
  const shot = n => p.screenshot({ path:require('os').tmpdir() + '/nast-' + n + '.png' });
  const txt = sel => p.evaluate(s => (document.querySelector(s) || {}).innerText || '', sel);
  const raw = sel => p.evaluate(s => (document.querySelector(s) || {}).textContent || '', sel);
  const F = () => p.evaluate(() => JSON.parse(localStorage.getItem('planovac-fin')));
  const pick = async () => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]); await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(700); };
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  await p.evaluate(() => localStorage.setItem('planovac-m', JSON.stringify({ test:'smeny-nemenit' })));
  const m0 = await p.evaluate(() => localStorage.getItem('planovac-m'));
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(500);

  // --- Import ---
  await p.click('#fexp .fempty [data-fimp]'); await p.waitForTimeout(500);
  ok('prázdny stav otvorí obrazovku Import výpisu', await p.evaluate(() => pushOpen === 'pFImp'));
  let t = await txt('#fimp');
  ok('bez importov radí stiahnuť výpis za obdobie', /Stiahni výpis za obdobie/.test(t), t.slice(0, 200));
  ok('návod Tatra banky je otvorený a má kroky', /Pohyby[\s\S]*filter[\s\S]*Exportovať[\s\S]*XML[\s\S]*Súborov/.test(t));
  await shot('1-import-prazdny');
  await pick();
  t = await txt('#fimp');
  ok('výsledok: 47 nových pohybov', /47 nových pohybov/.test(t), t.slice(0, 300));
  ok('výsledok má kroky na dokončenie', await p.$$eval('#fimp .fstep', x => x.length) >= 2);
  ok('výsledok importu sa vo Výdavkoch už neukazuje', !(await p.$('#fexp .fres')));
  await shot('2-import-vysledok');
  if (await p.$('#fimp [data-fzar]')) {
    await p.click('#fimp [data-fzar]'); await p.waitForTimeout(500);
    ok('krok Zaradiť otvorí zaraďovanie nad importom', await p.evaluate(() => pushOpen === 'pFZar') && /Import/.test(await txt('#fzar .back')));
    await p.click('#fzar [data-back]'); await p.waitForTimeout(500);
    ok('Späť sa vráti na Import', await p.evaluate(() => pushOpen === 'pFImp' && $('pFImp').classList.contains('on')));
  }
  await p.click('#fimp [data-iagain]'); await p.waitForTimeout(300);
  t = await txt('#fimp');
  ok('ďalší výpis stiahni od 1. 12. 2026', /Stiahni výpis od 1\. 12\. 2026/.test(t), t.slice(0, 300));
  ok('v návode je dátum od', /od 1\. 12\. 2026 po dnešok/.test(await raw('#fimp .fhow')), await raw('#fimp .fhow'));
  ok('mriežka 6 mesiacov', await p.$$eval('#fimp .fcovg div', x => x.length) === 6);
  ok('november v mriežke je takmer úplný alebo úplný', /nov\s*(takmer|úplný)/.test(await txt('#fimp .fcovg')), await txt('#fimp .fcovg'));
  ok('história importov má 1 riadok', /1\. 11\. – 30\. 11\. 2026[\s\S]*47 nových/.test(await txt('#fimp .flst')), await txt('#fimp .flst'));
  await shot('3-import-start');
  await pick();
  ok('druhý import toho istého: 0 nových, 47 duplicít', /0 nových pohybov[\s\S]*47 duplicít/.test(await txt('#fimp .fres2')), await txt('#fimp .fres2'));
  await p.click('#fimp [data-idone]'); await p.waitForTimeout(500);
  ok('Pozrieť zavrie Import a ukáže november', await p.evaluate(() => !pushOpen) && /November/.test(await txt('#fexp .hd h1')));

  // --- Nastavenia ---
  await p.click('#fexp .hd [data-fset]'); await p.waitForTimeout(500);
  t = await txt('#fset');
  ok('menu Nastavení má sekcie', /ZARAĎOVANIE[\s\S]*Kategórie[\s\S]*Pravidlá[\s\S]*Limity[\s\S]*ÚČTY[\s\S]*Moje účty[\s\S]*DÁTA[\s\S]*Import výpisu[\s\S]*Záloha/i.test(t), t.slice(0, 400));
  ok('mazanie pohybov je v Nastaveniach, nie vo Výdavkoch', await p.$('#fset #fdel') && !(await p.$('#fexp #fdel')));
  await shot('4-menu');
  await p.click('#fset [data-sp=kat]'); await p.waitForTimeout(500);
  ok('Kategórie sa otvoria nad menu', await p.evaluate(() => pushOpen === 'pFSub' && $('pFSet').classList.contains('on')));
  await shot('5-kategorie');
  await p.click('#fsub [data-ek=jedlo]'); await p.waitForTimeout(500);
  ok('panel kategórie má farbu a limit', await p.$('#sFEd.on [data-hue]') && await p.$('#sFEd #fel'));
  await p.click('#sFEd [data-hue="300"]'); await p.fill('#fel', '250'); await p.click('#fedok'); await p.waitForTimeout(400);
  let f = await F();
  ok('farba a limit kategórie uložené', f.cats.find(x => x.id === 'jedlo').h === 300 && f.lim.jedlo.a === 250, JSON.stringify([f.cats.find(x => x.id === 'jedlo'), f.lim]));
  await shot('6-kategorie-po');
  await p.click('#fsub [data-back]'); await p.waitForTimeout(500);
  ok('Späť z Kategórií na menu', await p.evaluate(() => pushOpen === 'pFSet'));
  ok('menu ukazuje 1 limit', /1 nastavený/.test(await txt('#fset')));
  await p.click('#fset [data-sp=pra]'); await p.waitForTimeout(500);
  const nr = (await F()).rules.length;
  await p.click('#fsub [data-er="-1"]'); await p.waitForTimeout(400);
  await p.fill('#feq', 'KAUFLAND'); await p.selectOption('#fec', 'jedlo'); await p.click('#fedok'); await p.waitForTimeout(400);
  f = await F(); ok('nové pravidlo pridané', f.rules.length === nr + 1 && f.rules[0].q === 'KAUFLAND' && f.rules[0].cat === 'jedlo');
  await p.click('#fsub [data-er="-1"]'); await p.waitForTimeout(400);
  await p.fill('#feq', 'PLATBA'); await p.click('#fedok'); await p.waitForTimeout(400);
  ok('príliš všeobecné pravidlo sa neuloží', (await F()).rules.length === nr + 1 && dlg.some(x => /príliš všeobecné/.test(x)));
  await p.click('#fedc'); await p.waitForTimeout(300);
  await p.fill('#frq', 'kauf'); await p.waitForTimeout(200);
  ok('hľadanie v pravidlách', /KAUFLAND/.test(await txt('#frl')) && !/LIDL/.test(await txt('#frl')), await txt('#frl'));
  await shot('7-pravidla');
  await p.click('#fsub [data-back]'); await p.waitForTimeout(500);
  await p.click('#fset [data-sp=uct]'); await p.waitForTimeout(500);
  await p.click('#fsub [data-ea="-1"]'); await p.waitForTimeout(400);
  await p.fill('#feib', 'SK00 0000 0000 0000 0000 0009'); await p.fill('#fean', 'Test sporenie'); await p.click('#fedok'); await p.waitForTimeout(400);
  f = await F(); ok('účet pridaný', f.accts.some(a => a.name === 'Test sporenie' && a.k === 'sav'));
  ok('IBAN v zozname je skrátený', /SK00 •••• 0009/.test(await txt('#fsub')));
  await shot('8-ucty');
  await p.click('#fsub [data-back]'); await p.waitForTimeout(500);
  await p.click('#fset [data-sp=lim]'); await p.waitForTimeout(500);
  ok('Limity z Nastavení: späť vedie do Nastavení', await p.evaluate(() => pushOpen === 'pFLim') && /Nastavenia/.test(await txt('#flim .back')));
  await p.click('#flim [data-back]'); await p.waitForTimeout(500);
  await p.click('#fset [data-fimp]'); await p.waitForTimeout(500);
  ok('Import z Nastavení: späť vedie do Nastavení', await p.evaluate(() => pushOpen === 'pFImp') && /Nastavenia/.test(await txt('#fimp .back')));
  await p.click('#fimp [data-back]'); await p.waitForTimeout(500);
  await p.click('#fset #fdel'); await p.waitForTimeout(500);
  f = await F(); ok('Vymazať pohyby: pohyby preč, kategórie a pravidlá ostali', !Object.keys(f.tx).length && !f.imp.length && f.rules.length === nr + 1 && f.lim.jedlo);
  ok('dáta smien sa nezmenili', (await p.evaluate(() => localStorage.getItem('planovac-m'))) === m0);
  await p.click('#fset [data-back]'); await p.waitForTimeout(500);
  ok('všetky podstránky zavreté', await p.evaluate(() => !pushOpen && !document.querySelector('.push.on')));
  ok('bez chýb v konzole', !errs.length, errs.join('; '));
  console.log(res.filter(Boolean).length + '/' + res.length); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
