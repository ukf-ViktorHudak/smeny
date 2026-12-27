// Test úpravy mesiaca podľa faktúry a bonusu (kľúč planovac-bonus) – Playwright, iPhone 13, vymyslené smeny.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-bonus.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const res = []; const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  const txt = s => p.evaluate(s => document.querySelector(s).innerText, s);
  const sp = s => s.replace(/[\s  ]/g, '');
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  // vymyslené smeny: Fixná práca 100 €/deň, 10 dní v novembri 2026; Hodinová 10 €/h, 2 dni × 8 h
  await p.evaluate(() => {
    const o = JSON.parse(JSON.stringify(S)); o.tax.on = false;
    const f = o.cats.find(c => c.id === 'b'), h = o.cats.find(c => c.id === 'a');
    f.rh = [{ from:'2000-01', rate:100, soloB:0, fond:0 }]; h.rh = [{ from:'2000-01', rate:10, soloB:0, fond:0 }];
    for (let d = 2; d <= 20; d += 2) o.days[`2026-11-${String(d).padStart(2, '0')}`] = 'b';
    o.days['2026-11-03'] = 'a'; o.days['2026-11-05'] = 'a';
    o.t = { '2026-11-03':{ s:'08:00', e:'16:00', b:0 }, '2026-11-05':{ s:'08:00', e:'16:00', b:0 } };
    localStorage.setItem('planovac-m', JSON.stringify(o)); });
  await p.reload(); await p.waitForTimeout(800);
  const before = await p.evaluate(() => localStorage.getItem('planovac-m'));
  await p.evaluate(() => { showPart('smeny'); V = new Date(2026, 10, 1); renderAll(); setTab(1); }); await p.waitForTimeout(700);
  await p.click('#sum [data-zmo]'); await p.waitForTimeout(200);   // hrubý zárobok a priemer sú v „Viac o mesiaci“
  let t = await txt('#sum');
  ok('bez úprav: hrubý zárobok 1160 €', sp(t).includes('Hrubýzárobok1160'), t);
  ok('tlačidlo na úpravu je v Zárobku', /Upraviť podľa faktúry \/ pridať bonus/.test(t));

  // pridanie bonusu k Fixnej práci (predvolená = najviac dní)
  await p.click('#sum [data-bon=""]'); await p.waitForTimeout(500);
  ok('panel sa otvoril s Fixnou prácou', await p.evaluate(() => $('sBon').classList.contains('on') && $('bj').value === 'b'));
  await p.fill('#ba', '250,50'); await p.fill('#bn', 'koncoročný bonus'); await p.click('#bok'); await p.waitForTimeout(500);
  t = await txt('#sum');
  ok('hrubý zárobok s bonusom 1410,50 €', sp(t).includes('Hrubýzárobok') && sp(t).includes('1410,5'), t);
  ok('pri práci je riadok bonusu s poznámkou', /\+ bonus 250,5.*koncoročný bonus/.test(t), t);
  ok('karta Fixná práca 1250,50 €', sp(t).includes('1250,5'), t);
  ok('priemer na deň bez bonusu (1160/12 = 96,67)', sp(t).includes('96,67'), t);

  // úprava podľa faktúry pre Hodinovú prácu: vypočítané 160 → faktúra 175
  await p.click('#sum [data-bon=""]'); await p.waitForTimeout(400);
  await p.selectOption('#bj', 'a'); await p.waitForTimeout(300);
  ok('po výbere práce sú polia prázdne a ukáže vypočítanú sumu', await p.evaluate(() => $('ba').value === '' && $('bf').value === '' && /160/.test($('bfn').textContent)));
  await p.fill('#bf', '175'); await p.click('#bok'); await p.waitForTimeout(500);
  t = await txt('#sum');
  ok('hodinová: podľa faktúry 175 (vypočítané 160)', /podľa faktúry 175.*vypočítané 160/.test(t), t);
  ok('hrubý zárobok 1425,50 €', sp(t).includes('1425,5'), t);
  ok('riadok úprava podľa faktúry +15 €', /úprava podľa faktúry \+15/.test(t), t);
  ok('bonus Fixnej ostal', /\+ bonus 250,5/.test(t));

  // text na faktúru
  const mt = await p.evaluate(() => [monthText('b'), monthText('a')]);
  ok('text na faktúru Fixnej obsahuje bonus', /Bonus \(koncoročný bonus\) = 250,5€/.test(mt[0]), mt[0]);
  ok('text na faktúru Hodinovej obsahuje sumu podľa faktúry', /Podľa faktúry = 175€/.test(mt[1]), mt[1]);
  { const sc = await p.evaluate(() => $('sumc').textContent); ok('lišta v kalendári ukazuje hrubý 1425,50', sp(sc).includes('1425,5'), sc); }
  ok('Financie berú upravený zárobok', await p.evaluate(() => { const R = stats(2026, 10); return Math.abs(R.earn - 1425.5) < 0.001; }));
  ok('k dnešku (cutoff) platí ručná faktúra aj bonus', await p.evaluate(() => Math.abs(stats(2026, 10, '2026-11-30').earn - 1425.5) < 0.001));

  // úložisko
  const st = await p.evaluate(() => ({ m:localStorage.getItem('planovac-m'), b:JSON.parse(localStorage.getItem('planovac-bonus')) }));
  ok('dáta smien planovac-m sa nezmenili', st.m === before);
  ok('nový kľúč planovac-bonus má obe úpravy', st.b.b['2026-11'].b.a === 250.5 && st.b.b['2026-11'].a.f === 175 && st.b.mod['2026-11'] > 0, JSON.stringify(st.b));

  // sync: dokument a spájanie (bez siete)
  const sy = await p.evaluate(() => {
    const d = bonDoc(); const save = JSON.stringify(BON);
    const r1 = bonMerge({ items:{ '2026-11':{ ts:1, v:null } } }, false);                 // staršia zmena z GitHubu nevyhrá
    const r2 = bonMerge({ items:{ '2026-12':{ ts:Date.now() + 1000, v:{ b:{ a:50, n:'x' } } } } }, false);  // nový mesiac z GitHubu
    const out = { kind:d.kind, has:!!d.items['2026-11'], r1, r2, dec:BON.b['2026-12'] && BON.b['2026-12'].b.a };
    const r3 = bonMerge({ items:{ '2026-12':{ ts:Date.now() + 5000, v:null } } }, false);   // zmazanie na inom zariadení
    out.del = !BON.b['2026-12']; out.r3 = r3; return out;
  });
  ok('sync dokument kind=bonus s mesiacom', sy.kind === 'bonus' && sy.has);
  ok('staršia vzdialená zmena neprepíše lokálnu (newer)', !sy.r1.changed && sy.r1.newer);
  ok('novší mesiac z GitHubu sa načíta', sy.r2.changed && sy.dec === 50);
  ok('zmazanie z GitHubu sa prejaví', sy.del && sy.r3.changed);

  // záloha obsahuje bonusy a obnoví ich
  const bk = await p.evaluate(async () => {
    let txt = ''; const oc = URL.createObjectURL; URL.createObjectURL = bl => { bl.text().then(t => txt = t); return 'blob:x'; };
    const sh = navigator.canShare; navigator.canShare = () => false; await exportData(); await new Promise(r => setTimeout(r, 100));
    URL.createObjectURL = oc; navigator.canShare = sh; const o = JSON.parse(txt);
    return { has:!!(o.bonus && o.bonus['2026-11'] && o.bonus['2026-11'].b.a === 250.5), cats:Array.isArray(o.cats) };
  });
  ok('záloha obsahuje bonusy a pôvodný formát smien', bk.has && bk.cats);

  // vymazanie
  await p.click('#sum [data-bon="b"]'); await p.waitForTimeout(400); await p.click('#bclr'); await p.waitForTimeout(400);
  t = await txt('#sum');
  ok('po vymazaní bonusu ostáva len úprava faktúry (1175 €)', sp(t).includes('1175') && !/\+ bonus/.test(t), t);

  // Úvod
  ok('tmavý režim zachovaný', await p.evaluate(() => !document.body.classList.contains('light')));
  await p.screenshot({ path:'/tmp/bonus-zarobok.png' });
  await p.click('#sum [data-bon="a"]'); await p.waitForTimeout(400); await p.screenshot({ path:'/tmp/bonus-panel.png' });
  ok('žiadne chyby v konzole', errs.length === 0, errs.join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
