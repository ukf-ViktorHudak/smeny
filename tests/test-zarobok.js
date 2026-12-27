// Test nového Zárobku, karty v Kalendári, kopírovania mesiaca a začiatku mesiaca vo Financiách – Playwright, vymyslené dáta.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-zarobok.js`.
const path = require('path');
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch(), errs = [], res = [];
  const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  const sp = s => s.replace(/\s/g, '');
  async function open(date, data, dev = 'iPhone 13') {
    const c = await b.newContext({ ...devices[dev], serviceWorkers:'block', colorScheme:'dark' }); await c.grantPermissions(['clipboard-read', 'clipboard-write']);
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.on('dialog', d => d.accept()); p.on('pageerror', e => errs.push(date + ' ' + e.message));
    await p.clock.setFixedTime(new Date(date));
    if (data) await c.addInitScript(d => { for (const k in d) if (localStorage.getItem(k) == null) localStorage.setItem(k, d[k]); }, data);
    await p.goto('http://localhost:8765/'); await p.waitForTimeout(500);
    if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(300); }
    p.txt = s => p.evaluate(s => document.querySelector(s).innerText, s);
    p.col = s => p.evaluate(s => getComputedStyle(document.querySelector(s)).color === getComputedStyle(Object.assign(document.body.appendChild(document.createElement('i')), { style:'color:var(--green)' })).color, s);
    p.smeny = async t => { await p.evaluate(t => { showPart('smeny'); setTab(t); }, t); await p.waitForTimeout(600); };
    return p;
  }
  // Denná práca 260 €, Hodinová 12 €/h; november: párne dni, každý štvrtý hodinová 08:00 – 17:00 (9 h); december to isté bez časov
  let p = await open('2026-11-17T10:00:00');
  await p.evaluate(() => showPart('fin')); await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles(path.join(__dirname, 'vzor-pohyby-ofx.xml')); await p.waitForTimeout(600); await p.click('#fimp [data-idone]');
  await p.evaluate(() => {
    const o = JSON.parse(JSON.stringify(S)), w = o.cats.filter(c => c.work), a = w[0], h = w[1];
    a.pay = 'day'; a.name = 'Denná'; a.rh = [{ from:'2000-01', rate:260, soloB:0, fond:0 }]; h.pay = 'hour'; h.name = 'Hodinová'; h.rh = [{ from:'2000-01', rate:12, soloB:0, fond:0 }];
    for (const m of ['11', '12']) for (let d = 2; d <= 28; d += 2) { const k = `2026-${m}-${String(d).padStart(2, '0')}`, H = d % 4 === 0; o.days[k] = String((H ? h : a).id); if (H && m === '11') o.t[k] = { s:'08:00', e:'17:00', b:0 }; }
    o.tax.on = true; localStorage.setItem('planovac-m', JSON.stringify(o));
  });
  const data = await p.evaluate(() => ({ ...localStorage }));

  // bežný deň v mesiaci
  p = await open('2026-11-17T10:00:00', data); await p.smeny(1);
  const N = await p.evaluate(() => { const T = stats(2026, 10, todayKey()), R = stats(2026, 10); return { t:fmt(T.net), r:fmt(R.net), tg:fmt(T.earn), rg:fmt(R.earn), tw:T.w, rw:R.w, odv:fmt(T.zp + T.sp), n:S.cats.length }; });
  let t = await p.txt('#sum');
  ok('hlavné číslo je čisto k dnešku', /Čisto k dnešku/.test(t) && sp(await p.txt('.zhr .v')) === sp(N.t), t);
  ok('hlavné číslo je zelené', await p.col('.zhr .v'));
  ok('plán celého mesiaca je pod ním', sp(t).includes(sp('plán ' + N.r)) && t.includes(`${N.tw} z ${N.rw} dní`), t);
  ok('práce ukazujú sumu k dnešku', (await p.evaluate(() => [...document.querySelectorAll('.jc .am')].map(e => e.textContent).sort().join('|'))).replace(/\s/g, '') === '1040€|432€', await p.txt('.jc'));
  ok('podrobnosti sú zbalené', !/Hrubý zárobok/.test(t) && /Viac o mesiaci/.test(t));
  ok('kopírovanie už nie je v Zárobku', !/Kopírovať/.test(t));
  await p.click('#sum [data-zmo]'); await p.waitForTimeout(200); t = sp(await p.txt('.ztab'));
  ok('Viac o mesiaci: k dnešku aj plán mesiaca, aj po prácach', ['1040€1820€', '432€756€', 'Hrubýzárobok' + sp(N.tg) + sp(N.rg), 'Čistýodhad' + sp(N.t) + sp(N.r), `Pracovnédni${N.tw}${N.rw}`, '−' + sp(N.odv)].every(x => t.includes(x)), t);
  ok('Viac o mesiaci: hodiny, tringelty, priemer', /Hodiny36h63h/.test(t) && /Tringelty/.test(t) && /Priemernadeň184€/.test(t), t);
  await p.click('#sum [data-smv="-1"]'); await p.waitForTimeout(300); t = await p.txt('#sum');
  ok('prázdny mesiac nemá mínus', /V kalendári nie sú žiadne smeny/.test(t) && !/−/.test(t), t);
  await p.click('#sum [data-smv="1"]'); await p.click('#sum [data-smv="1"]'); await p.waitForTimeout(300); t = await p.txt('#sum');
  ok('budúci mesiac je plán', /Plán na december/.test(t) && !/k dnešku/.test(t), t);
  await p.click('#sum [data-smv="-1"]');

  // Kalendár
  await p.smeny(0); t = await p.txt('#sumc');
  ok('Kalendár: čisto k dnešku zelenou a plán', sp(t).includes('Čistokdnešku' + sp(N.t)) && sp(t).includes('plán' + sp(N.r)) && await p.col('#sumc .big'), t);
  await p.click('#kop'); await p.waitForTimeout(500);
  ok('Kopírovať ponúkne obe práce', await p.evaluate(() => $('sKop').classList.contains('on') && $('kopb').querySelectorAll('[data-mcp]').length === 2));
  await p.click('#kopb [data-mcp]'); await p.waitForTimeout(500);
  const [cl, mt] = await p.evaluate(async () => [await navigator.clipboard.readText(), monthText(S.cats.filter(c => c.work)[0].id)]);
  ok('skopíruje sa ten istý text ako doteraz', cl.replace(/\r/g, '') === mt && /^November/.test(mt), cl);
  ok('panel sa po skopírovaní zavrie', await p.evaluate(() => !$('sKop').classList.contains('on')));
  await p.click('#ms'); await p.waitForTimeout(300);
  ok('pri výbere dní je Kopírovať skryté', !(await p.isVisible('#kop'))); await p.click('#ms');
  await p.evaluate(() => { V = new Date(2026, 9, 1); renderAll(); });
  ok('mesiac bez smien: bez kopírovania a bez mínusu', !(await p.isVisible('#kop')) && /Zatiaľ žiadne smeny/.test(await p.txt('#sumc')));

  // začiatok mesiaca: odvody ešte nie sú pokryté
  p = await open('2026-12-03T10:00:00', data); await p.smeny(1); t = await p.txt('#sum');
  ok('začiatok mesiaca: najprv odvody, bez mínusu', /Najprv zarábaš na odvody/.test(t) && /Pokryješ ich/.test(t) && !/−/.test(await p.txt('.zhr')), t);
  await p.smeny(0); t = await p.txt('#sumc');
  ok('Kalendár: odvody a zelený plán mesiaca', /najprv odvody/.test(t) && /Čistý plán mesiaca/.test(t) && !/−/.test(t) && await p.col('#sumc .big'), t);
  await p.evaluate(() => { showPart('fin'); FIN.setMonth(2026, 11, true); document.querySelector('[data-ftab="1"]').click(); }); await p.waitForTimeout(600); t = await p.txt('#fpb .fhero');
  ok('Financie bez výpisu: odvody, bez mínusu', /Najprv zarábaš na odvody/.test(t) && /nie je výpis/.test(t) && !/−/.test(t), t);
  p = await open('2026-11-03T10:00:00', data);
  await p.evaluate(() => { showPart('fin'); document.querySelector('[data-ftab="1"]').click(); }); await p.waitForTimeout(600); t = await p.txt('#fpb .fhero');
  ok('Financie s výpisom: odvody a minuté, bez mínusu', /Najprv zarábaš na odvody/.test(t) && /Minuté zatiaľ/.test(t) && !/−/.test(t), t);
  await p.click('#fpb [data-fop=hero]'); await p.waitForTimeout(200); t = await p.txt('#fpb .fhdet');
  ok('Detail rozpíše zárobok, odvody a minuté', /Zarobené k dnešku/.test(t) && /Odvody za celý mesiac/.test(t) && /Minuté/.test(t), t);

  // bez odvodov, úzky mobil
  const D2 = { ...data }; { const o = JSON.parse(data['planovac-m']); o.tax.on = false; D2['planovac-m'] = JSON.stringify(o); }
  p = await open('2026-11-17T10:00:00', D2, 'iPhone SE'); await p.smeny(1); t = await p.txt('#sum');
  ok('bez odvodov ukazuje hrubé číslo', /Hrubo k dnešku/.test(t) && !/odvod[yov]+ /.test(await p.txt('.zhr')), t);
  await p.click('#sum [data-zmo]'); await p.waitForTimeout(200);
  const fit = () => p.evaluate(() => [...document.querySelectorAll('.view.on *')].filter(e => e.getClientRects().length && !e.closest('.calwrap') && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.className || e.tagName));
  const f1 = await fit(); await p.smeny(0); const f2 = await fit();
  ok('úzky mobil: nič nepretŕča', !f1.length && !f2.length, JSON.stringify([f1, f2]));
  ok('dáta smien sa nezmenili', await p.evaluate(d => localStorage.getItem('planovac-m') === d, D2['planovac-m']));
  ok('žiadne chyby v konzole', !errs.length, errs.join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
