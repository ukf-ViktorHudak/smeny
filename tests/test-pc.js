// Test rozloženia pre počítač (široké okno) – Playwright, vymyslené dáta.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-pc.js`.
const path = require('path');
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch(), errs = [], res = [];
  const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  async function open(data, o = {}) {
    const c = await b.newContext({ ...(o.dev ? devices[o.dev] : { viewport:{ width:o.w || 1280, height:o.h || 800 } }), serviceWorkers:'block', colorScheme:'dark' });
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.on('dialog', d => d.accept()); p.on('pageerror', e => errs.push(e.message));
    await p.clock.setFixedTime(new Date('2026-11-17T10:00:00'));
    if (data) await c.addInitScript(d => { for (const k in d) if (localStorage.getItem(k) == null) localStorage.setItem(k, d[k]); }, data);
    await p.goto('http://localhost:8765/'); await p.waitForTimeout(500);
    if (!o.stay && await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(300); }
    p.nav = async k => { await p.click(`#side [data-nav="${k}"]`); await p.waitForTimeout(450); };
    p.vis = s => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return c.visibility === 'visible' && c.display !== 'none' && +c.opacity > .5 && r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.top < innerHeight; }, s);
    p.box = s => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { l:r.left, r:r.right, t:r.top, b:r.bottom, w:r.width }; }, s);
    p.txt = s => p.evaluate(s => document.querySelector(s).innerText, s);
    p.wide = () => p.evaluate(() => [...document.querySelectorAll('#home,.view.on,.fview.on,.vv,#side')].filter(e => getComputedStyle(e).visibility === 'visible' && e.scrollWidth > e.clientWidth + 1).map(e => e.id).join());
    return p;
  }
  // pred prihlásením nie je menu
  let p = await open(null, { stay:true });
  ok('pred prihlásením nie je bočné menu', !(await p.vis('#side')) && await p.vis('#hm'));
  await p.click('[data-hl=local]'); await p.waitForTimeout(300);
  ok('po prihlásení sa ukáže menu, spodná lišta nie', await p.vis('#side') && !(await p.vis('#homeb')) && !(await p.vis('#tabs')));
  // import a dáta
  await p.nav('fin:0'); await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles(path.join(__dirname, 'vzor-pohyby-ofx.xml')); await p.waitForTimeout(600); await p.click('#fimp [data-idone]');
  await p.evaluate(() => {
    const o = JSON.parse(JSON.stringify(S)), w = o.cats.filter(c => c.work), a = w[0], h = w[1];
    a.pay = 'day'; a.name = 'Denná'; a.rh = [{ from:'2000-01', rate:260, soloB:0, fond:0 }]; h.pay = 'hour'; h.name = 'Hodinová'; h.rh = [{ from:'2000-01', rate:12, soloB:0, fond:0 }];
    for (let d = 2; d <= 28; d += 2) { const k = `2026-11-${String(d).padStart(2, '0')}`, H = d % 4 === 0; o.days[k] = String((H ? h : a).id); if (H) o.t[k] = { s:'08:00', e:'17:00', b:0 }; }
    o.tax.on = true; localStorage.setItem('planovac-m', JSON.stringify(o));
  });
  const T = (name, from, to) => ({ name, from, to, cur:'EUR', col:'#ff9f45', how:'Iné', tx:{} });
  const data = { ...await p.evaluate(() => ({ ...localStorage })), 'planovac-vylety':JSON.stringify({ trips:{ v1aaaa:T('Prvý', '2026-12-10', '2026-12-14'), v2bbbb:T('Druhý', '2026-08-01', '2026-08-05') }, mod:{ v1aaaa:1, v2bbbb:1 }, done:false }) };

  p = await open(data);
  // Úvod
  const H = '.hpn:not([inert]) ';
  let a = await p.box(H + '.hro'), c = await p.box(H + '[data-hzar]');
  ok('Úvod: číslo vľavo, úlohy vpravo', c.l > a.r && Math.abs(a.t - c.t) < 3, JSON.stringify([a, c]));
  ok('Úvod: posledné platby', await p.evaluate(s => document.querySelectorAll(s + '[data-open]').length, H) === 6);
  ok('Úvod: nič nepretŕča', await p.wide() === '', await p.wide());
  await p.click(H + '[data-hod]'); await p.waitForTimeout(300);
  a = await p.box('#sOd'); ok('panel je okno v strede', a.t > 50 && a.b < 750 && a.w === 480 && await p.vis('#sOd'), JSON.stringify(a));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); ok('Esc okno zavrie', !(await p.vis('#sOd')));
  const id0 = await p.evaluate(s => document.querySelector(s + '[data-open]').dataset.open, H);
  await p.click(H + '[data-open]'); await p.waitForTimeout(400);
  ok('platba z Úvodu sa otvorí vo Výdavkoch', await p.evaluate(id => PART === 'fin' && FIN.sub() === 0 && FIN.docked() && document.querySelector('#flist .pick').dataset.id === id, id0) && await p.vis('#sFTx'));

  // Kalendár
  await p.nav('smeny:0'); a = await p.box('#cw'); c = await p.box('#sDay');
  ok('Kalendár: dnešok je vybraný a jeho detail je vpravo', await p.vis('#sDay') && c.l >= a.r && await p.evaluate(() => dKey === '2026-11-17' && document.querySelector('.day.pick').dataset.k === dKey && !openSh));
  ok('Kalendár: nič nie je stmavené, detail platby zmizol', !(await p.vis('#sFTx')) && await p.evaluate(() => !$('dim').classList.contains('on')));
  await p.click('#g [data-k="2026-11-12"]'); await p.waitForTimeout(100);
  ok('ťuknutie na deň vymení detail', /12\. novembra/.test(await p.txt('#dt')) && /8:00/.test(await p.txt('#db')) && await p.evaluate(() => !openSh));
  ok('rámik vybraného dňa je celý v políčku (inak by ho okraj kalendára orezal)', await p.evaluate(() => { const c = getComputedStyle(document.querySelector('.day.pick')); return parseFloat(c.outlineWidth) >= 2 && parseFloat(c.outlineOffset) <= -parseFloat(c.outlineWidth); }));
  await p.fill('#dnote', 'Skúšobná'); await p.click('#g [data-k="2026-11-13"]'); await p.waitForTimeout(400);
  ok('poznámka sa uloží k správnemu dňu', await p.evaluate(() => S.t['2026-11-12'].n === 'Skúšobná' && !S.t['2026-11-13'] && dKey === '2026-11-13'));
  await p.click('#dch .chip'); await p.waitForTimeout(200);
  ok('priradenie práce z detailu', await p.evaluate(() => !!S.days['2026-11-13'] && document.querySelector('[data-k="2026-11-13"]').classList.contains('has') && document.querySelector('.day.pick').dataset.k === '2026-11-13'));
  await p.click('#evadd'); await p.waitForTimeout(100); await p.fill('#evn', 'Lekár'); await p.click('#g [data-k="2026-11-12"]'); await p.waitForTimeout(500);
  ok('rozpísaná udalosť ostane pri svojom dni', await p.evaluate(() => S.ev['2026-11-13'][0].n === 'Lekár' && !S.ev['2026-11-12'] && evEd === -1));
  await p.click('.view.on [data-mv="1"]'); await p.waitForTimeout(900);
  ok('ďalší mesiac: vyberie sa 1. deň, mesiac neskočí späť', await p.evaluate(() => V.getMonth() === 11 && dKey === '2026-12-01'));
  await p.click('#dp'); await p.waitForTimeout(200);
  ok('šípka v detaile prejde do predošlého mesiaca', await p.evaluate(() => V.getMonth() === 10 && dKey === '2026-11-30' && document.querySelector('.day.pick').dataset.k === dKey));
  await p.click('#ms'); await p.click('#g [data-k="2026-11-03"]'); await p.waitForTimeout(400);
  ok('výber viacerých dní: detail sa schová, lišta je pod kalendárom', !(await p.vis('#sDay')) && await p.vis('#selbar') && (await p.box('#selbar')).r <= (await p.box('#cw')).r + 2);
  await p.click('#selchips .chip'); await p.click('#ms'); await p.waitForTimeout(400);
  ok('po výbere je detail späť', await p.vis('#sDay') && await p.evaluate(() => !!S.days['2026-11-03']));

  // Zárobok
  await p.nav('smeny:1'); a = await p.box('.zhr'); c = await p.box('.ztab');
  ok('Zárobok: všetky čísla sú vpravo otvorené', c.l > a.r && await p.vis('.ztab') && !(await p.$('[data-zmo]')) && !(await p.vis('#sDay')));
  ok('v menu je vyznačené, kde som', await p.evaluate(() => [...document.querySelectorAll('#side .on')].map(x => x.dataset.nav).join()) === 'smeny:1');

  // Výdavky
  await p.nav('fin:0'); a = await p.box('#flist'); c = await p.box('#sFTx');
  ok('Výdavky: detail je vedľa zoznamu', c.l >= a.r && await p.vis('#sFTx') && await p.evaluate(() => !openSh && !!document.querySelector('#flist .pick')));
  ok('Výdavky: nič nepretŕča', await p.wide() === '', await p.wide());
  const ids = await p.evaluate(() => [...document.querySelectorAll('#flist .list:not(.finb) [data-id]')].map(x => x.dataset.id));
  const row = i => p.click(`#flist [data-id="${ids[i]}"]`), pick = () => p.evaluate(() => (document.querySelector('#flist .pick') || { dataset:{} }).dataset.id);
  await row(0); await p.waitForTimeout(100); ok('ťuknutie na platbu vymení detail', await pick() === ids[0]);
  await p.fill('#fnote', 'Moja poznámka'); await row(2); await p.waitForTimeout(300);
  ok('po písaní poznámky stačí jedno kliknutie na inú platbu', await pick() === ids[2] && await p.evaluate(i => FIN.txs()[i].note === 'Moja poznámka', ids[0]));
  const y0 = await p.evaluate(() => { $('vFExp').scrollTop = 500; return $('vFExp').scrollTop; });
  await p.evaluate(() => { const s = $('fcat'); s.value = [...s.options].find(o => o.value !== s.value && !o.selected).value; s.dispatchEvent(new Event('change', { bubbles:true })); }); await p.waitForTimeout(200);
  ok('zmena kategórie: platba ostane vybraná, zoznam neskočí', await pick() === ids[2] && await p.evaluate(() => $('vFExp').scrollTop) === y0);
  await p.evaluate(() => { $('vFExp').scrollTop = 0; }); await p.fill('#fq', 'lidl'); await p.waitForTimeout(200);
  ok('hľadanie vyberie prvú nájdenú platbu', /Lidl/i.test(await p.txt('#ftxh')) && await p.evaluate(() => document.activeElement.id === 'fq'));
  await p.fill('#fq', 'zzzz'); await p.waitForTimeout(200); ok('bez výsledku je namiesto detailu prázdna karta, zoznam sa neposunie', !(await p.vis('#sFTx')) && await p.vis('#fnone') && (await p.box('#fexp')).l === a.l);
  await p.fill('#fq', ''); await p.waitForTimeout(200); ok('po zmazaní hľadania je detail späť', await p.vis('#sFTx'));
  await p.click('#fexp [data-fset]'); await p.waitForTimeout(500); a = await p.box('#pFSet');
  ok('nastavenia sa otvoria vedľa menu', a.l === 216 && await p.vis('#side'));
  await p.nav('fin:1');
  ok('z nastavení sa dá odísť cez menu', await p.evaluate(() => !pushOpen && FIN.sub() === 1) && !(await p.vis('#sFTx')));
  a = await p.box('#fpb .fhero'); c = await p.box('#fpcats');
  ok('Prehľad: číslo vľavo, kategórie vpravo, priebeh mesiaca otvorený', c.l > a.r && await p.vis('#fa-cum') && !!(await p.$('#fpb .fch svg')));
  ok('Prehľad: ostali kategórie aj najväčšie platby', /Kategórie[\s\S]*Najväčšie platby/.test(await p.txt('#fpb')));
  // tie isté časti Prehľadu ako na mobile (nadpisy a rozbaľovacie riadky vo všetkých záložkách)
  const parts = async q => { const o = []; for (const i of [0, 1, 2]) { await q.evaluate(i => document.querySelector(`[data-ptab="${i}"]`).click(), i); await q.waitForTimeout(500); o.push(await q.evaluate(() => [...document.querySelectorAll('#fpb .fh2, #fpb [data-fop]')].map(e => e.dataset.fop || e.innerText).sort().join('|'))); } return o.join(' # '); };
  { const m = await open(data, { dev:'iPhone 13' }); await m.evaluate(() => { showPart('fin'); FIN.go(1); }); await m.waitForTimeout(400);
    const [x, y] = [await parts(p), await parts(m)]; ok('Prehľad: na počítači sú tie isté časti a grafy ako na mobile', x === y && /cum/.test(x) && /cal/.test(x), x + ' <> ' + y); await m.context().close(); await p.click('[data-ptab="0"]'); await p.waitForTimeout(400); }
  await p.click('#fpb [data-open]'); await p.waitForTimeout(400);
  ok('platba z Prehľadu sa otvorí ako okno', await p.evaluate(() => openSh === 'sFTx') && (await p.box('#sFTx')).w === 480);
  await p.click('#ftxok'); await p.waitForTimeout(300);
  for (const i of [1, 2]) { await p.click(`[data-ptab="${i}"]`); await p.waitForTimeout(400); ok('Prehľad, záložka ' + i + ': nič nepretŕča', await p.wide() === '', await p.wide()); }

  // Výlety
  await p.nav('vyl'); a = await p.box('#vlist'); c = await p.box('#vdet');
  ok('Výlety: zoznam aj výlet vedľa seba', c.l >= a.r && /Prvý/.test(await p.txt('#vdet h1')));
  await p.click('[data-vopen=v2bbbb]'); await p.waitForTimeout(200);
  ok('Výlety: ťuknutie na iný výlet', /Druhý/.test(await p.txt('#vdet h1')) && await p.evaluate(() => document.querySelector('.vrow.pick').dataset.vopen === 'v2bbbb'));

  // výberové zoznamy: písmo musí byť čitateľné v tmavom aj svetlom režime (kontrast aspoň 7)
  const con = () => p.evaluate(() => {
    const e = document.body.appendChild(document.createElement('select')), o = e.appendChild(document.createElement('option')), c = getComputedStyle(o);
    const L = s => { const [r, g, b] = s.match(/[\d.]+/g).map(x => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
    const a = L(c.color), b = L(c.backgroundColor), out = [(Math.max(a, b) + .05) / (Math.min(a, b) + .05), getComputedStyle(e).colorScheme]; e.remove(); return out; });
  let q = await con(); ok('zoznamy sú v tmavom režime čitateľné', q[0] >= 7 && q[1] === 'dark', q.join());
  await p.evaluate(() => document.body.classList.add('light')); q = await con(); ok('zoznamy sú vo svetlom režime čitateľné', q[0] >= 7 && q[1] === 'light', q.join());
  await p.evaluate(() => document.body.classList.remove('light'));

  // Nastavenia appky
  await p.nav('app'); ok('Nastavenia appky z menu', await p.vis('#pApp') && await p.evaluate(() => document.querySelector('#side .on').dataset.nav === 'app'));
  await p.nav('home'); ok('späť na Úvod', await p.evaluate(() => PART === 'home' && !pushOpen));

  // zmena šírky okna
  await p.nav('smeny:0'); await p.setViewportSize({ width:700, height:800 }); await p.waitForTimeout(400);
  ok('úzke okno = mobilné rozloženie', await p.vis('#tabs') && await p.vis('#homeb') && !(await p.vis('#side')) && !(await p.vis('#sDay')));
  await p.click('#g [data-k="2026-11-12"]'); await p.waitForTimeout(500);
  ok('úzke okno: deň sa otvorí ako panel zdola', await p.evaluate(() => openSh === 'sDay') && Math.abs((await p.box('#sDay')).b - 800) < 2);
  await p.setViewportSize({ width:1280, height:800 }); await p.waitForTimeout(400);
  ok('späť na široké: detail stojí vedľa', await p.evaluate(() => !openSh) && await p.vis('#sDay') && !(await p.vis('#tabs')));

  // Iba Financie, úzky a široký monitor
  p = await open({ ...data, 'planovac-prof':'{"mode":"fin"}' }, { w:1000, h:650 });
  ok('Iba Financie: v menu nie sú Smeny', !/Smeny|Kalendár/.test(await p.txt('#side')) && await p.vis('#side'));
  for (const k of ['fin:0', 'fin:1', 'vyl']) { await p.nav(k); ok('1000 px, ' + k + ': nič nepretŕča', await p.wide() === '', await p.wide()); }
  p = await open(data, { w:2560, h:1300 }); await p.nav('fin:0'); a = await p.box('#fexp'); c = await p.box('#sFTx');
  ok('veľký monitor: obsah je v strede a využije šírku', c.r - a.l > 1500 && c.r - a.l < 1700 && Math.abs((a.l - 240) - (2560 - c.r)) < 20, JSON.stringify([a, c]));

  await p.nav('smeny:0'); a = await p.box('#cw'); c = await p.box('#sDay');
  ok('veľký monitor: kalendár s detailom je v strede', Math.abs((a.l + 14 - 240) - (2560 - c.r)) < 20, JSON.stringify([a, c]));
  // pásik Minuté / Odložené / Voľné má všetky časti v jednej rovine
  await p.nav('fin:1'); ok('časti pásika v Prehľade sú v rovine', await p.evaluate(() => { const h = document.querySelector('.fhero'), d = h.appendChild(document.createElement('div')); d.className = 'fsplit'; d.innerHTML = '<i class="e"></i><i class="v"></i><i class="z"></i>'; const t = [...d.children].map(i => i.getBoundingClientRect().top); d.remove(); return t[0] === t[1] && t[1] === t[2]; }));

  // mobil je bez zmeny
  p = await open(data, { dev:'iPhone 13' });
  ok('mobil: bez menu a bez stĺpcov', !(await p.vis('#side')) && !(await p.$('.pc2')) && await p.evaluate(() => !document.body.classList.contains('pc')));
  ok('bez chýb v kóde', !errs.length, errs.join(' | '));
  console.log(`\n${res.filter(x => x).length}/${res.length} OK`); await b.close(); process.exit(res.every(x => x) ? 0 : 1);
})();
