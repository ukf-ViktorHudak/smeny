// Test: nový Úvod – číslo „Zostáva“ a z čoho je, odvody na začiatku mesiaca, úlohy (výpis, zaradenie), Výlety.
// Playwright, iPhone 13, vymyslené smeny + tests/vzor-pohyby-ofx.xml (vymyslené pohyby, november 2026).
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-uvod.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch(), res = [], errs = [];
  const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  let c; const P0 = '#hm .hpn:not([inert])';
  // otvorí appku s daným dátumom a dátami (kľúče localStorage)
  async function open(date, data) {
    if (c) await c.close();
    c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.on('dialog', d => d.accept()); p.on('pageerror', e => errs.push(e.message));
    await p.clock.setFixedTime(new Date(date));
    if (data) await c.addInitScript(d => { if (sessionStorage.getItem('t')) return; sessionStorage.setItem('t', 1); for (const k in d) localStorage.setItem(k, d[k]); }, data);
    await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
    if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(300); }
    return p;
  }
  const txt = (p, s) => p.evaluate(q => { const e = document.querySelector(q); return e ? e.innerText.replace(/[\u00a0\u202f]/g, ' ') : ''; }, s);
  const keys = p => p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')].join());

  // prázdna appka
  let p = await open('2026-11-17T10:00:00'), t = await txt(p, P0);
  ok('bez dát: žiadny mínus, úloha načítať výpis', !/[-−]\d/.test(t) && t.includes('Zatiaľ tu nie sú žiadne smeny ani pohyby.') && t.includes('Načítaj výpis z banky'), t);
  await p.click(`${P0} [data-himp]`); await p.waitForTimeout(500);
  ok('úloha otvorí Import vo Financiách', await p.evaluate(() => PART === 'fin' && pushOpen === 'pFImp'));
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-idone]'); await p.waitForTimeout(300);
  // smeny: november a december párne dni 2.–28.; každý 4. deň hodinová práca 12 €/h (v novembri 9 h, v decembri bez časov), inak 200 €/deň
  await p.evaluate(() => {
    const o = JSON.parse(JSON.stringify(S)), H = o.cats.find(c => c.work && c.pay === 'hour'), D = o.cats.find(c => c.work && c.pay === 'day');
    H.rh = [{ from:'2000-01', rate:12, soloB:0, fond:0 }]; D.rh = [{ from:'2000-01', rate:200, soloB:0, fond:0 }]; o.tax.on = true; o.tax.res = 0;
    for (const m of ['11', '12']) for (let d = 2; d <= 28; d += 2) { const k = `2026-${m}-${String(d).padStart(2, '0')}`, h = d % 4 === 0; o.days[k] = String((h ? H : D).id); if (h && m === '11') o.t[k] = { s:'08:00', e:'17:00', b:0 }; }
    localStorage.setItem('planovac-m', JSON.stringify(o)); });
  const data = await p.evaluate(() => ({ ...localStorage }));

  // bežný deň: 17. 11. = 4 × 200 + 4 × 108 = 1232 hrubé, odvody 425,03 → 806,97 čisté
  p = await open('2026-11-17T10:00:00', data); const before = await keys(p);
  const W = await p.evaluate(() => FIN.widget()); t = await txt(p, `${P0} .hro`);
  ok('číslo = čistý zárobok k dnešku − minuté', Math.abs(W.inc - 806.97) < 0.01 && Math.abs(W.left - (806.97 - W.spent)) < 0.01 && t.replace(/ /g, '').includes(String(Math.abs(W.left)).replace('.', ',')), t + JSON.stringify(W));
  ok('ak je zárobok nižší ako výdavky, píše „Minul si viac o“', W.left < 0 ? t.includes('Minul si viac o') : t.includes('Zostáva ti z novembra'), t);
  await p.click(`${P0} [data-hod]`); await p.waitForTimeout(500); t = await txt(p, '#sOd');
  ok('panel: 1 232 € − 425,03 € − minuté', t.includes('1 232 €') && t.includes('425,03') && t.includes('Smeny: 8 dní') && t.replace(/ /g, '').includes(String(W.spent).replace('.', ',')), t);
  await p.click('#odok'); await p.waitForTimeout(500);
  ok('prezeranie Úvodu dáta nemení', before === await keys(p));

  // zaraďovanie z Úvodu
  const n0 = await p.evaluate(() => FIN.home().un.n); t = await txt(p, `${P0} [data-hzar]`);
  ok('úloha ukazuje počet platieb na zaradenie', t.startsWith(String(n0)), t);
  await p.click(`${P0} [data-hzar]`); await p.waitForTimeout(500);
  const h1 = await txt(p, '#fzab'); await p.click('#fzask'); await p.waitForTimeout(200);
  ok('Preskočiť ukáže ďalšiu platbu a nič neuloží', await txt(p, '#fzab') !== h1 && before === await keys(p));
  let i = 0; while (i++ < 20 && await p.evaluate(() => openSh === 'sFZa')) { await p.click('#fzab [data-zc] >> nth=0'); await p.waitForTimeout(250); }
  ok('po poslednej sa panel zavrie, preskočená ostane', await p.evaluate(() => !openSh && PART === 'home') && await p.evaluate(() => FIN.home().un && FIN.home().un.n) === 1);
  await p.waitForTimeout(500); await p.click(`${P0} [data-hzar]`); await p.waitForTimeout(500); await p.click('#fzab [data-zc] >> nth=0'); await p.waitForTimeout(500);
  ok('keď je všetko zaradené, úloha zmizne', !(await p.$(`${P0} [data-hzar]`)) && await p.evaluate(() => !FIN.home().un));
  ok('smeny sa zaraďovaním nezmenili', await p.evaluate(m => localStorage.getItem('planovac-m') === m, data['planovac-m']));

  // začiatok mesiaca: 3. 12. = 200 € z 425,03; 4. 12. hodinová bez času (priemer 9 h = 108), 6. 12. 200 → pokryté 6. 12.
  p = await open('2026-12-03T10:00:00', data); t = await txt(p, `${P0} .hro`);
  ok('odvody namiesto mínusu: 200 € / 425 €', /Najprv zarábaš na odvody\s*200 € \/ 425 €/.test(t) && !/[-−]\d/.test(await txt(p, P0)), t);
  ok('deň pokrytia: približne o 2 smeny, v nedeľu 6. 12.', t.includes('približne o 2 smeny, v nedeľu 6. 12.'), t);
  ok('výpis starý 3 dni: úloha na výpis sa neukáže', !(await p.$(`${P0} [data-himp]`)));
  await p.click(`${P0} [data-hod]`); await p.waitForTimeout(500);
  ok('presné číslo je v paneli', (await txt(p, '#sOd')).includes('225,03'));
  await p.evaluate(() => { closeSheet(); for (const k of Object.keys(S.t)) delete S.t[k]; renderHome(); });
  ok('bez časov sa odhad nerobí', !(await txt(p, `${P0} .hro`)).includes('približne'));

  // starý výpis
  p = await open('2026-12-12T10:00:00', data); t = await txt(p, `${P0} [data-himp]`);
  ok('výpis starší ako 7 dní: úloha s počtom dní', t.includes('starý 12 dní'), t);
  ok('platby z minulého mesiaca: úloha uvedie mesiac', (await txt(p, `${P0} [data-hzar]`)).includes('November: '));

  // Výlety
  ok('bez bežiaceho výletu je riadok pod kartami', !!(await p.$('#hm > .wg.v.sm')) && !(await p.$(`${P0} .wg.v`)));
  const trip = JSON.stringify({ trips:{ v1aaaa:{ name:'Skúška', from:'2026-12-10', to:'2026-12-14', cur:'EUR', col:28, how:'', tx:{} } }, mod:{ v1aaaa:1 }, done:false });
  p = await open('2026-12-12T10:00:00', { ...data, 'planovac-vylety':trip }); t = await txt(p, `${P0} .wg.v`);
  ok('bežiaci výlet je veľká karta hneď pod číslom', /deň 3 z 5/.test(t) && await p.evaluate(() => document.querySelector('#hm .hpn:not([inert]) .hro').nextElementSibling.matches('.wg.v')) && !(await p.$('#hm > .wg.v')), t);
  await p.click(`${P0} .wg.v`); await p.waitForTimeout(400); ok('ťuknutie otvorí Výlety', await p.evaluate(() => PART === 'vyl'));

  // režim Iba Financie
  p = await open('2026-11-17T10:00:00', { ...data, 'planovac-prof':'{"mode":"fin"}' }); t = await txt(p, P0);
  ok('Iba Financie: bez smien, odvodov a mužského rodu', !(await p.$('#hm .wg.s')) && !/odvody|zarobil|minul si/i.test(t) && !!(await p.$('#hm .wg.f')), t);
  // úzky displej: nič nepretečie
  await p.setViewportSize({ width:320, height:568 }); await p.waitForTimeout(200);
  ok('320 px: nič nepretečie', await p.evaluate(() => [...document.querySelectorAll('#hm .hpn:not([inert]) *')].every(e => e.getBoundingClientRect().right <= 320)));

  ok('bez chýb v konzole', !errs.length, errs.join(' | '));
  await b.close(); console.log(`${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.log('ZLE ' + e.message); process.exit(1); });
