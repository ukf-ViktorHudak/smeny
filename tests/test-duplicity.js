// Test čistenia zdvojených platieb v Importe (Playwright, iPhone 13, vymyslené dáta z tests/vzor-pohyby-ofx.xml).
// Zdvojenie sa nasimuluje kópiou platby kartou s iným dátumom zaúčtovania a popisom (ako po prekrývajúcich sa výpisoch).
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-duplicity.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); let dlg = 0; p.on('dialog', d => { dlg++; d.accept(); }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const res = []; const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  const sm0 = await p.evaluate(() => localStorage.getItem('planovac-m'));
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  ok('Bez zdvojení sa karta neukáže (prázdne dáta)', !(await p.$('#fimp .fdup')));
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-iagain]'); await p.waitForTimeout(300);
  ok('Po bežnom importe nič zdvojené', !(await p.$('#fimp .fdup')));
  // kópie 3 platieb kartou ako zo staršej verzie appky (iné id, iný dátum zaúčtovania a popis, neskorší import)
  const ids = await p.evaluate(() => {
    const F = JSON.parse(localStorage.getItem('planovac-fin')), C = Object.keys(F.tx).filter(i => F.tx[i].card && F.tx[i].pd && F.tx[i].tm && F.tx[i].t === 'D').slice(0, 3);
    C.forEach((i, k) => { F.tx['kopia' + k] = Object.assign({}, F.tx[i], { d:'2026-12-01', memo:'Zauctovane', at:F.tx[i].at + 1000 }); });
    F.tx.kopia0.cat = 'jedlo';
    localStorage.setItem('planovac-fin', JSON.stringify(F)); return C;
  });
  await p.reload(); await p.waitForTimeout(800);
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(300);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const card = await p.$('#fimp .fdup');
  ok('Karta so zdvojenými platbami sa ukáže', card);
  ok('Počet v nadpise', card && /3 platby sú uložené dvakrát/.test(await card.innerText()), card && await card.innerText());
  await p.click('#fimp .fdup summary'); await p.waitForTimeout(200);
  ok('Zoznam na kontrolu má 3 riadky', (await p.$$('#fimp .fdupl > div')).length === 3);
  await p.screenshot({ path:'/tmp/duplicity.png', fullPage:false });
  await p.click('#fimp [data-fdedup]'); await p.waitForTimeout(500);
  ok('Pred zmazaním sa pýta', dlg === 1);
  const F = await p.evaluate(() => JSON.parse(localStorage.getItem('planovac-fin')));
  ok('Kópie zmazané, pôvodné ostali', !F.tx.kopia0 && !F.tx.kopia1 && !F.tx.kopia2 && ids.every(i => F.tx[i]));
  ok('Ručné zaradenie z kópie prešlo na pôvodnú', F.tx[ids[0]].cat === 'jedlo');
  ok('Zmazanie je zapísané pre sync', ['t:kopia0', 't:kopia1', 't:kopia2'].every(k => F.mod && F.mod[k] > 0), JSON.stringify(F.mod));
  ok('Karta zmizla', !(await p.$('#fimp .fdup')));
  ok('Dáta smien sa nezmenili', (await p.evaluate(() => localStorage.getItem('planovac-m'))) === sm0);
  ok('Bez chýb v konzole', !errs.length, errs.join(' | '));
  await b.close();
  const bad = res.filter(x => !x).length; console.log(bad ? `${bad} z ${res.length} zlyhalo` : `Všetkých ${res.length} prešlo`); process.exit(bad ? 1 : 0);
})();
