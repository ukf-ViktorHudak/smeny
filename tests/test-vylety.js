// Test: Výlety (fáza 1, 2: Na kontrolu, mesto platby, 3: hotovosť) – výpočty vo vyl-core.js (report, kategórie, sync) a obrazovky vo vylety.js:
// widget na Úvode, nový výlet, pridanie platieb z výpisu, kategória, vyradenie potiahnutím + Späť,
// prepínanie záložiek potiahnutím, úprava a zmazanie výletu, dáta Financií a smien sa nemenia.
// Playwright, iPhone 13, tests/vzor-pohyby-ofx.xml (vymyslené pohyby, november 2026).
// Dátum v prehliadači je pevne nastavený na 23. 11. 2026 (výlet 20. – 26. 11. práve prebieha, deň 4 zo 7).
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-vylety.js`.
const { chromium, devices } = require('playwright');
const V = require('../vyl-core.js');
const res = []; const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || d == null ? '' : ' :: ' + d)); };

/* ---------- 1. Čisté funkcie (vyl-core.js) ---------- */
{
  const T = V.normTrip({ name:' Japonsko ', from:'2027-04-03', to:'2027-04-14', how:'Lietadlo', x:1, tx:{ a1:'', a2:'', a3:'uby', a4:'', a5:'', zz:'', 'BAD!':'' } });
  ok('normTrip: orezaný názov, neznáme pole ostane, zlé id pohybu preč', T.name === 'Japonsko' && T.x === 1 && !('BAD!' in T.tx) && T.cur === 'EUR');
  ok('normTrip: bez názvu alebo dátumu = neplatný', !V.normTrip({ name:'', from:'2027-01-01', to:'2027-01-02' }) && !V.normTrip({ name:'A', from:'2027-1-1', to:'2027-01-02' }));
  ok('normTrip: prehodené dátumy sa otočia', V.normTrip({ name:'A', from:'2027-02-05', to:'2027-02-01' }).from === '2027-02-01');
  const TX = { a1:{ d:'2027-01-18', t:'D', a:1012, shop:'QATAR AIRWAYS', card:1 }, a2:{ d:'2027-04-06', pd:'2027-04-05', t:'D', a:20, shop:'FAMILYMART SHIBUYA', card:1 },
    a3:{ d:'2027-02-01', t:'D', a:400, shop:'BOOKING.COM', card:1 }, a4:{ d:'2027-04-05', t:'C', a:50, shop:'BOOKING.COM', card:1 }, a5:{ d:'2027-04-20', t:'D', a:10, shop:'HOBBY SHOP', card:1 } };
  const R = V.report(T, TX, () => 'Ostatné', '2027-04-06');
  ok('report: spolu = 1012 + 400 + 20 − 50 (vrátenie) + 10', R.total === 1392, R.total);
  ok('report: pred cestou 1412, na mieste −20 (vrátenie) + 10 po návrate', R.pre === 1412 && R.here === -20 && R.post === 10, JSON.stringify([R.pre, R.here, R.post]));
  ok('report: dátum platby (pd) rozhoduje o dni výletu', R.byDay[2] === -30, R.byDay.slice(0, 4));
  ok('report: vymazaný pohyb sa neráta a je v miss', R.miss.join() === 'zz' && R.n === 5);
  ok('report: prebieha, deň 4 z 12', R.st === 'run' && R.day === 4 && R.len === 12);
  const cat = id => R.items.find(i => i.id === id).tc;
  ok('autoCat: letenka, ručne Ubytovanie, obchod pri stanici = Káva a snacky, HOBBY ≠ vlak OBB', cat('a1') === 'cesta' && cat('a3') === 'uby' && cat('a2') === 'kav' && cat('a5') === 'ost');
  ok('autoCat: benzín autom = cesta, inak miestna doprava', V.autoCat({ shop:'SHELL' }, 'Benzín', { how:'Auto' }) === 'cesta' && V.autoCat({ shop:'SHELL' }, 'Benzín', { how:'Lietadlo' }) === 'mdo');
  ok('autoCat: reštaurácia podľa mesačnej kategórie', V.autoCat({ shop:'ICHIRAN' }, 'Reštaurácie', T) === 'jed');
  ok('stav: budúci a minulý výlet', V.report(T, TX, null, '2027-03-01').st === 'fut' && V.report(T, TX, null, '2027-05-01').perDay === V.r2(-30 / 12));
  // sync
  const D = V.norm({ trips:{ v1aaaa:T }, mod:{ v1aaaa:100 } });
  const doc = V.doc(D);
  ok('sync doc: položka = výlet s časom', doc.kind === 'vylety' && doc.items.v1aaaa.ts === 100 && doc.items.v1aaaa.v.name === 'Japonsko');
  const D2 = V.norm(null); let r = V.merge(D2, doc, true);
  ok('sync: nové zariadenie prevezme výlet', r.changed && D2.trips.v1aaaa && D2.mod.v1aaaa === 100);
  D2.trips.v1aaaa.name = 'Japonsko 2'; D2.mod.v1aaaa = 200; r = V.merge(D2, doc, false);
  ok('sync: novšia lokálna zmena vyhrá a odošle sa', !r.changed && r.newer && D2.trips.v1aaaa.name === 'Japonsko 2');
  r = V.merge(D, { items:{ v1aaaa:{ ts:300, v:null } } }, false);
  ok('sync: zmazanie z iného zariadenia', r.changed && !D.trips.v1aaaa && D.mod.v1aaaa === 300);
  const D3 = V.norm({ trips:{ v2bbbb:Object.assign({}, T, { name:'Lokálny' }) } }); r = V.merge(D3, { items:{} }, true);
  ok('sync: prvé spojenie – lokálny výlet bez času sa odošle', r.newer && D3.trips.v2bbbb);
  // fáza 2: Na kontrolu
  const K = { name:'Japonsko', from:'2027-04-03', to:'2027-04-14', tx:{ c1:'' }, drop:['c2'] };
  const TXK = {
    b1:{ d:'2027-01-18', t:'D', a:1012, shop:'QATAR AIRWAYS', card:1 }, b2:{ d:'2027-02-01', t:'D', a:400, shop:'BOOKING.COM', card:1 },
    b3:{ d:'2027-03-01', t:'D', a:20, shop:'LIDL', card:1 }, b4:{ d:'2027-04-05', t:'D', a:12.4, shop:'FAMILYMART', card:1, memo:'AP nakup POS zahr.', fa:2000, fcur:'JPY' },
    b5:{ d:'2027-04-06', t:'D', a:13.99, shop:'NETFLIX.COM', card:1 }, b6:{ d:'2027-04-05', t:'D', a:450, shop:'Nájom', memo:'Trvalý príkaz' },
    b7:{ d:'2027-04-04', t:'D', a:59.9, shop:'ALZA.SK', card:1 }, b8:{ d:'2027-04-07', t:'D', a:30, shop:'GYM X', card:1 }, b9:{ d:'2027-03-07', t:'D', a:30, shop:'GYM X', card:1 },
    b10:{ d:'2027-04-08', t:'C', a:15, shop:'UNIQLO', card:1 }, b11:{ d:'2027-04-09', t:'D', a:100, shop:'', memo:'VYBER Z BANKOMATU' }, b12:{ d:'2027-04-09', t:'C', a:1500, shop:'Výplata' },
    b14:{ d:'2027-04-12', t:'D', a:9, shop:'LAWSON', card:1 }, b15:{ d:'2027-02-10', t:'D', a:300, shop:'RYANAIR', card:1 }, b16:{ d:'2026-09-01', t:'D', a:500, shop:'EMIRATES', card:1 },
    b17:{ d:'2027-03-20', t:'D', a:38, shop:'UNION CESTOVNE POISTENIE', card:1 }, b18:{ d:'2027-04-10', t:'D', a:5, shop:'7-ELEVEN', card:1, memo:'AP nakup POS zahr.' },
    c1:{ d:'2027-04-05', t:'D', a:1, shop:'A', card:1 }, c2:{ d:'2027-04-05', t:'D', a:1, shop:'B', card:1 }, c3:{ d:'2027-04-05', t:'D', a:1, shop:'C', card:1 } };
  const DK = V.norm({ trips:{ vjjjjj:K, voooo1:{ name:'Iný', from:'2027-02-08', to:'2027-02-12', tx:{ c3:'' } } } });
  const kind = id => TXK[id].t === 'C' ? (TXK[id].card ? 'ref' : 'inc') : 'exp';
  const S = V.suggest(DK, 'vjjjjj', TXK, kind, '2027-04-10'), sg = id => S.find(x => x.id === id);
  ok('Na kontrolu: letenka, ubytovanie a poistenie pred cestou, nezaškrtnuté', sg('b1') && sg('b1').g === 'pre' && !sg('b1').pick && /letenka/.test(sg('b1').why) && /ubytovanie/.test(sg('b2').why) && /poistenie/.test(sg('b17').why));
  ok('Na kontrolu: bežný nákup pred cestou, let počas iného výletu a let spred 7 mesiacov sa nenavrhnú', !sg('b3') && !sg('b15') && !sg('b16'));
  ok('Na kontrolu: platba v cudzine v dňoch výletu je zaškrtnutá', sg('b4').pick && sg('b4').why === 'Platba v cudzine' && sg('b18').pick);
  ok('Na kontrolu: predplatné, prevod, internet a mesačná platba nezaškrtnuté', !sg('b5').pick && /Predplatné/.test(sg('b5').why) && !sg('b6').pick && /Prevod/.test(sg('b6').why)
    && !sg('b7').pick && /internet/.test(sg('b7').why) && !sg('b8').pick && /mesiac/.test(sg('b8').why), JSON.stringify([sg('b5'), sg('b6'), sg('b7'), sg('b8')].map(x => x && x.why)));
  ok('Na kontrolu: vrátenie nezaškrtnuté, výber z bankomatu zaškrtnutý, výplata sa nenavrhne', !sg('b10').pick && sg('b11').pick && /hotovosti/.test(sg('b11').why) && !sg('b12'));
  ok('Na kontrolu: platby vo výlete, vyradené, v inom výlete a po dnešku sa nenavrhnú', !sg('c1') && !sg('c2') && !sg('c3') && !sg('b14'));
  ok('Na kontrolu: skupiny V dňoch výletu / Pred cestou / Asi nesúvisí', S.filter(x => x.g === 'in').length === 3 && S.filter(x => x.g === 'pre').length === 3 && S.filter(x => x.g === 'no').length === 5, S.map(x => x.id + x.g).join());
  // fáza 3: hotovosť
  const H = V.normTrip({ name:'Srí Lanka', from:'2027-01-10', to:'2027-01-14', tx:{ a:'', b:'', c:'' },
    cash:[{ id:'h1aaaa', a:3300, cur:'LKR', tc:'jed', d:'2027-01-11', n:'kari' }, { id:'zle', a:1, cur:'LKR', tc:'jed', d:'2027-01-11' }, { id:'h2bbbb', a:-5, cur:'EUR', tc:'jed', d:'2027-01-11' }, { id:'h3cccc', a:5, cur:'EUR', tc:'hot', d:'2027-01-12' }],
    left:{ LKR:1650, EUR:0, x:1 }, rate:{ USD:0 } });
  ok('normTrip: hotovosť – zlé id a záporná suma preč, kategória Výbery → Ostatné, prázdne ostalo a kurz preč', H.cash.length === 2 && H.cash[1].tc === 'ost' && JSON.stringify(H.left) === '{"LKR":1650}' && !H.rate);
  const HX = { a:{ d:'2027-01-10', t:'D', a:10, fa:3300, fcur:'LKR', card:1, shop:'X' }, b:{ d:'2027-01-11', t:'D', a:50, shop:'', memo:'VYBER ATM' }, c:{ d:'2027-01-12', t:'D', a:20, shop:'HOTEL', card:1 } };
  let HR = V.report(H, HX, null, '2027-01-20');
  ok('Hotovosť: výber 50 €, rozpísané 10 € + 5 €, ostalo 5 € → nerozpísané 30 €', HR.cash.wd === 50 && HR.cash.spent === 15 && HR.cash.left === 5 && HR.cash.unit === 30, JSON.stringify(HR.cash));
  ok('Hotovosť: spolu = 10 + 20 (karta) + 45 (výber − ostalo), nič dvakrát', HR.total === 75 && HR.cats.find(c => c[0] === 'hot')[1] === 30 && HR.cats.find(c => c[0] === 'jed')[1] === 10, HR.total);
  ok('Hotovosť: kurz LKR z platby kartou výletu (3300 LKR = 10 €)', HR.rates.LKR.r === 330 && HR.rates.LKR.src === 'trip');
  ok('Hotovosť: v Platbách ako položka s dňom', HR.items.some(i => i.cash && i.id === 'h1aaaa' && i.s === 10 && i.ph === 'on'));
  const H2 = Object.assign({}, H, { tx:{ c:'' }, left:null, cash:[{ id:'h4dddd', a:6600, cur:'LKR', tc:'jed', d:'2027-01-11' }, { id:'h5eeee', a:100, cur:'USD', tc:'nak', d:'2027-01-12' }] });
  HR = V.report(V.normTrip(H2), HX, null, '2027-01-20');
  ok('Hotovosť z domu (bez výberu): ráta sa minuté, kurz z inej platby kartou', HR.cash.wd === 0 && HR.cash.spent === 20 && HR.total === 40 && HR.rates.LKR.src === 'card', JSON.stringify([HR.cash, HR.total]));
  ok('Hotovosť: bez kurzu USD sa nepočíta a hlási sa', HR.cash.norate.join() === 'USD' && !HR.items.some(i => i.id === 'h5eeee'));
  HR = V.report(V.normTrip(Object.assign({}, H2, { rate:{ USD:1.25 } })), HX, null, '2027-01-20');
  ok('Hotovosť: ručný kurz USD (1 € = 1,25 USD) → 80 €', HR.cash.spent === 100 && !HR.cash.norate.length && HR.rates.USD.src === 'man');
  // mesto platby kartou (fin-ofx.js)
  const O = require('../fin-ofx.js'), NM = (c, d) => ({ NAME:`400000******0000 ${c} HUDAK JOZEF ${d} 10:00:00 8240.00LKR SHOP` });
  ok('Mesto: meno držiteľa sa zistí zo súboru (viac miest)', O.cities([NM('NUWARA ELIYA', '20261101'), NM('KANDY', '20261102'), { NAME:'NIEKTO' }], '').join('|') === 'NUWARA ELIYA|KANDY|');
  ok('Mesto: jedno mesto v súbore – len podľa Moje meno, inak nič', O.cities([NM('KANDY', '20261101'), NM('KANDY', '20261102')], '').join('|') === '|' && O.cities([NM('KANDY', '20261101')], 'Jozef Hudák')[0] === 'KANDY');
  ok('záloha: restore vráti len platné výlety', Object.keys(V.restore({ trips:{ v3cccc:T, zle:{ name:'x' } } })).join() === 'v3cccc');
}

/* ---------- 2. Obrazovky ---------- */
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const c = await b.newContext({ ...devices['iPhone 13'], serviceWorkers:'block', colorScheme:'dark' });
  const p = await c.newPage(); p.on('dialog', d => d.accept()); p.on('pageerror', e => errs.push(e.message));
  await p.clock.setFixedTime(new Date('2026-11-23T10:00:00'));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(600);
  if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(400); }
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  await fc.setFiles('tests/vzor-pohyby-ofx.xml'); await p.waitForTimeout(600); await p.click('#fimp [data-idone]'); await p.waitForTimeout(400);
  await p.evaluate(() => showPart('home')); await p.waitForTimeout(400);
  const before = await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')]);
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/[\u00a0\u202f]/g, ' ') : ''; }, sel);
  const VD = () => p.evaluate(() => JSON.parse(localStorage.getItem('planovac-vylety') || 'null'));
  async function swipe(sel, dx, dy = 0) {
    const r = await p.locator(sel).first().boundingBox(), x = r.x + r.width * (dx < 0 ? .75 : .25), y = r.y + Math.min(r.height / 2, 30);
    await p.mouse.move(x, y); await p.mouse.down();
    for (let i = 1; i <= 10; i++) { await p.mouse.move(x + dx * i / 10, y + dy * i / 10); await p.waitForTimeout(16); }
    await p.mouse.up(); await p.waitForTimeout(450);
  }

  let t = await txt('#hm .wg.v');
  ok('Úvod: widget Výlety bez výletu', /Výlety/.test(t) && /Zatiaľ žiadny výlet/.test(t), t);
  await p.click('#hm .wg.v'); await p.waitForTimeout(400);
  ok('Widget otvorí Výlety (prázdny zoznam)', await p.evaluate(() => document.body.dataset.part) === 'vyl' && /Zatiaľ žiadny výlet/.test(await txt('#vlist')));

  // nový výlet
  await p.click('#vlist [data-vnew]'); await p.waitForTimeout(450);
  await p.click('#vfok'); await p.waitForTimeout(150);
  ok('Formulár: bez názvu ukáže chybu', /Napíš názov/.test(await txt('#vferr')));
  await p.fill('#vfn', 'Test výlet'); await p.fill('#vff', '2026-11-20'); await p.fill('#vft', '2026-11-18'); await p.click('#vfok'); await p.waitForTimeout(150);
  ok('Formulár: koniec pred začiatkom ukáže chybu', /pred začiatkom/.test(await txt('#vferr')), await txt('#vferr'));
  await p.fill('#vft', '2026-11-26'); await p.click('#pVF [data-vfh="Auto"]'); await p.click('#vfok'); await p.waitForTimeout(700);
  ok('Vytvorenie: otvorí sa detail výletu', await p.evaluate(() => document.getElementById('vyl').classList.contains('det')) && /Test výlet/.test(await txt('#vdet h1')));
  ok('Detail: 20. – 26. 11. 2026 · 7 dní · Auto', /20\. – 26\. 11\. 2026 · 7 dní · Auto/.test(await txt('#vdet .vsub')), await txt('#vdet .vsub'));
  ok('Nový výlet bez platieb sa otvorí na Na kontrolu s počtom návrhov', /Na kontrolu/.test(await txt('#vtabs .on')) && /Na kontrolu\s*\d+/.test(await txt('#vtabs')), await txt('#vtabs'));
  const nRev = (await p.$$('#vtb .vri')).length;
  ok('Na kontrolu: platby kartou z dní výletu zaškrtnuté, Spotify v Asi nesúvisí nezaškrtnuté', nRev >= 5 && (await p.$$('#vtb .vri.on')).length >= 4
    && /Asi nesúvisí/.test(await txt('#vtb')) && /Predplatné/.test(await txt('#vtb .vri:not(.on)')), nRev);
  ok('Na kontrolu: riadok ukazuje mesto (Bratislava)', /Bratislava/.test(await txt('#vtb')));
  const spot = await p.$eval('#vtb .vri:not(.on)', e => e.dataset.vr), nOn = (await p.$$('#vtb .vri.on')).length;
  await p.click(`#vtb [data-vr="${spot}"]`); await p.waitForTimeout(200);
  ok('Ťuknutie zaškrtne, tlačidlo ukáže počet', await p.evaluate(id => document.querySelector(`#vtb [data-vr="${id}"]`).classList.contains('on'), spot) && new RegExp(`Pridať ${nOn + 1} `).test(await txt('#vtb [data-vrok]')), await txt('#vtb [data-vrok]'));
  await p.click(`#vtb [data-vr="${spot}"]`); await p.waitForTimeout(200);
  let d = await VD(); const vid = Object.keys(d.trips)[0];
  ok('Zaškrtávanie nič neukladá, kým nepotvrdíš', !Object.keys(d.trips[vid].tx).length && !d.trips[vid].drop.length);
  ok('Uložené pod planovac-vylety s časom zmeny', vid && d.trips[vid].from === '2026-11-20' && d.mod[vid] > 0);

  // pridanie platieb
  await p.click('#vdet [data-vpick]'); await p.waitForTimeout(450);
  const inTrip = await p.$$eval('#vpb .sec + .list', L => L[0] ? L[0].querySelectorAll('.vpi').length : 0);
  ok('Pridať platby: sekcia V dňoch výletu má platby', inTrip > 3 && /V dňoch výletu/i.test(await txt('#vpb')), inTrip);
  const ids = await p.$$eval('#vpb .vpi', L => L.slice(0, 3).map(e => e.dataset.vp));
  for (const id of ids) await p.click(`#vpb [data-vp="${id}"]`);
  await p.fill('#vpq', 'alza'); await p.waitForTimeout(250);
  const alza = await p.$$eval('#vpb .vpi', L => L.map(e => e.dataset.vp));
  ok('Hľadanie: ALZA sa nájde (a nič iné)', alza.length >= 1 && /alza/i.test(await txt('#vpb')) && !/LIDL|Lidl/.test(await txt('#vpb')), alza.length);
  await p.click(`#vpb [data-vp="${alza[0]}"]`);
  ok('Tlačidlo ukazuje počet: Pridať (4)', /Pridať \(4\)/.test(await txt('#vpok')), await txt('#vpok'));
  await p.click('#vpok'); await p.waitForTimeout(500);
  ok('Po pridaní: záložka Platby, 4 platby, odznak 4', (await p.$$('#vtb .vtx')).length === 4 && /Platby\s*4/.test(await txt('#vtabs')), await txt('#vtabs'));
  const sum = await p.evaluate(ids => { const F = JSON.parse(localStorage.getItem('planovac-fin')); return Math.round(ids.reduce((s, id) => s + (F.tx[id].t === 'C' ? -1 : 1) * F.tx[id].a, 0) * 100) / 100; }, [...ids, alza[0]]);
  await p.click('#vtabs [data-vtab="0"]'); await p.waitForTimeout(400);
  t = await txt('#vtb .vhero');
  ok('Prehľad: Spolu = súčet pridaných platieb', t.includes(sum.toLocaleString('sk-SK', { minimumFractionDigits:0, maximumFractionDigits:2 }).replace(/\u00a0/g, ' ')), `${sum} :: ${t}`);
  ok('Prehľad: kategórie a dni', (await p.$$('#vtb .vcat')).length >= 1 && (await p.$$('#vtb .vdays i')).length === 7);

  // záložky potiahnutím
  await swipe('#vtb .vhero', -220); await p.waitForTimeout(250);
  ok('Potiahnutie doľava: Prehľad → Platby', /Platby/.test(await txt('#vtabs .on')));
  await swipe('#vtb .vsec', 220); await p.waitForTimeout(250);
  ok('Potiahnutie doprava: Platby → Prehľad', /Prehľad/.test(await txt('#vtabs .on')));
  await p.click('#vtabs [data-vtab="1"]'); await p.waitForTimeout(400);

  // kategória
  const first = await p.$eval('#vtb .vtx', e => e.dataset.vcat);
  await p.click(`#vtb [data-vcat="${first}"]`); await p.waitForTimeout(450);
  ok('Ťuknutie na platbu: panel s kategóriami', await p.evaluate(() => document.getElementById('sVC').classList.contains('on')) && /Automaticky/.test(await txt('#vcb')));
  await p.click('#vcb [data-vc="uby"]'); await p.waitForTimeout(500);
  d = await VD();
  ok('Kategória Ubytovanie uložená pri platbe, panel sa zavrie', d.trips[vid].tx[first] === 'uby' && !(await p.evaluate(() => document.getElementById('sVC').classList.contains('on'))));
  ok('Riadok ukazuje Ubytovanie', /Ubytovanie/.test(await txt(`#vtb [data-vcat="${first}"]`)));

  // vyradenie potiahnutím
  await swipe(`#vtb .vsw[data-vx="${first}"]`, -110); await p.waitForTimeout(200);
  ok('Krátke potiahnutie: ukáže Vyradiť', await p.evaluate(id => document.querySelector(`#vtb .vsw[data-vx="${id}"]`).classList.contains('open'), first));
  await p.click(`#vtb [data-vdrop="${first}"]`); await p.waitForTimeout(600);
  ok('Vyradiť: 3 platby + toast so Späť', (await p.$$('#vtb .vtx')).length === 3 && /Vyradené/.test(await txt('#vtoast')) && await p.isVisible('#vtoast button'));
  d = await VD();
  ok('Vyradená platba je v zozname drop (už sa nenavrhne)', d.trips[vid].drop.includes(first) && !(first in d.trips[vid].tx));
  await p.click('#vtoast button'); await p.waitForTimeout(400);
  d = await VD();
  ok('Späť vráti platbu aj s kategóriou', (await p.$$('#vtb .vtx')).length === 4 && d.trips[vid].tx[first] === 'uby' && !d.trips[vid].drop.includes(first));
  const sec = await p.$eval('#vtb .vtx >> nth=1', e => e.dataset.vcat).catch(() => null) || await p.$$eval('#vtb .vtx', L => L[1].dataset.vcat);
  await swipe(`#vtb .vsw[data-vx="${sec}"]`, -320); await p.waitForTimeout(500);
  ok('Dlhé potiahnutie vyradí hneď', (await p.$$('#vtb .vtx')).length === 3);
  await p.click('#vdet [data-vpick]'); await p.waitForTimeout(400);
  ok('Vyradená platba sa dá ručne pridať späť (označená „vyradená“)', /vyradená/.test(await txt(`#vpb [data-vp="${sec}"]`)));
  await p.click('#vpx'); await p.waitForTimeout(400);

  // Úvod: widget prebiehajúceho výletu
  await p.click('#vtabs [data-vtab="0"]'); await p.waitForTimeout(300);
  await swipe('#vtb .vhero', 260); await p.waitForTimeout(400);
  ok('Z Prehľadu potiahnutie doprava = späť na zoznam', !(await p.evaluate(() => document.getElementById('vyl').classList.contains('det'))) && /Práve prebieha/i.test(await txt('#vlist')));
  await p.click('#vlist [data-go=home]'); await p.waitForTimeout(400);
  t = await txt('#hm .wg.v');
  ok('Widget počas výletu: názov, deň 4 zo 7, suma, dnes a na deň', /Test výlet · deň 4 z 7/.test(t) && /dnes/.test(t) && /na deň/.test(t), t);
  ok('Widget počas výletu ukazuje platby na kontrolu', /na kontrolu/.test(t), t);
  await p.click('#hm .wg.v'); await p.waitForTimeout(600);
  ok('Ťuknutie na widget otvorí rovno detail výletu', await p.evaluate(() => document.getElementById('vyl').classList.contains('det')));
  await p.click('#vtabs [data-vtab="2"]'); await p.waitForTimeout(400);
  d = await VD(); const tx0 = Object.keys(d.trips[vid].tx).length, dr0 = d.trips[vid].drop.length;
  const onIds = await p.$$eval('#vtb .vri.on', L => L.map(e => e.dataset.vr)), offIds = await p.$$eval('#vtb .vri:not(.on)', L => L.map(e => e.dataset.vr));
  await p.click('#vtb [data-vrok]'); await p.waitForTimeout(500);
  d = await VD();
  ok('Potvrdenie: zaškrtnuté pribudnú do výletu, ostatné do vyradených', onIds.every(id => id in d.trips[vid].tx) && offIds.every(id => d.trips[vid].drop.includes(id))
    && Object.keys(d.trips[vid].tx).length === tx0 + onIds.length && d.trips[vid].drop.length === dr0 + offIds.length);
  ok('Po potvrdení: Prehľad, bez odznaku Na kontrolu, toast so Späť', /Prehľad/.test(await txt('#vtabs .on')) && !/Na kontrolu\s*\d/.test(await txt('#vtabs')) && /Pridané/.test(await txt('#vtoast')));
  await p.click('#vtoast button'); await p.waitForTimeout(400);
  d = await VD();
  ok('Späť vráti návrhy na kontrolu', Object.keys(d.trips[vid].tx).length === tx0 && d.trips[vid].drop.length === dr0 && /Na kontrolu/.test(await txt('#vtabs .on')));
  await p.click('#vtb [data-vrok]'); await p.waitForTimeout(500);
  await p.click('#vtabs [data-vtab="2"]'); await p.waitForTimeout(300);
  ok('Všetko skontrolované: prázdny stav', /Všetko skontrolované/.test(await txt('#vtb')));

  // hotovosť
  await p.click('#vtabs [data-vtab="0"]'); await p.waitForTimeout(300);
  const tot0 = await p.evaluate(id => VYLC.report(JSON.parse(localStorage.getItem('planovac-vylety')).trips[id], FIN.txs(), FIN.catName, '2026-11-23').total, vid);
  await p.click('#vtabs [data-vtab="1"]'); await p.waitForTimeout(300);
  await p.click('#vtb [data-vcash]'); await p.waitForTimeout(450);
  ok('Hotovosť: panel s eurami a kategóriami', await p.evaluate(() => document.getElementById('sVH').classList.contains('on')) && /Suma v eurách/.test(await txt('#vhconv')) && /Jedlo/.test(await txt('#vhb')));
  await p.click('#vhok'); await p.waitForTimeout(200);
  ok('Hotovosť: bez sumy chyba', /Zadaj sumu/.test(await txt('#vherr')));
  await p.fill('#vha', '12,50'); await p.click('#vhb [data-vhtc="kav"]'); await p.fill('#vhn', 'langoš'); await p.click('#vhok'); await p.waitForTimeout(500);
  d = await VD(); let hc = d.trips[vid].cash || [];
  ok('Hotovosť uložená vo výlete (12,5 € · Káva · poznámka · dnešný deň)', hc.length === 1 && hc[0].a === 12.5 && hc[0].cur === 'EUR' && hc[0].tc === 'kav' && hc[0].n === 'langoš' && hc[0].d === '2026-11-23', JSON.stringify(hc));
  ok('Hotovosť v Platbách: riadok „langoš · Hotovosť“', /langoš/.test(await txt('#vtb')) && /Hotovosť/.test(await txt(`#vtb [data-vhed="${hc[0].id}"]`)));
  let tot1 = await p.evaluate(id => VYLC.report(JSON.parse(localStorage.getItem('planovac-vylety')).trips[id], FIN.txs(), FIN.catName, '2026-11-23').total, vid);
  ok('Hotovosť bez výberu z bankomatu zvýši Spolu o 12,50 €', Math.abs(tot1 - tot0 - 12.5) < 0.001, [tot0, tot1]);
  // cudzia mena bez kurzu → zadať kurz
  await p.click('#vtb [data-vcash]'); await p.waitForTimeout(450);
  await p.selectOption('#vhc', 'CZK'); await p.waitForTimeout(150);
  ok('CZK bez platby kartou: „Chýba kurz – zadať“', /Chýba kurz pre CZK/.test(await txt('#vhconv')));
  await p.fill('#vha', '500'); await p.click('#vhconv [data-vrate]'); await p.waitForTimeout(250);
  await p.fill('#vhr', '25'); await p.click('#vhok'); await p.waitForTimeout(300);
  ok('Po zadaní kurzu späť v platbe: 500 CZK ≈ 20 €', /≈\s*20(,00)?\s*€/.test(await txt('#vhconv')) && await p.inputValue('#vha') === '500', await txt('#vhconv'));
  await p.click('#vhok'); await p.waitForTimeout(500);
  d = await VD(); hc = d.trips[vid].cash;
  ok('Uložený ručný kurz a platba v CZK', d.trips[vid].rate && d.trips[vid].rate.CZK === 25 && hc.length === 2 && hc[1].cur === 'CZK' && hc[1].a === 500);
  // úprava a zmazanie potiahnutím
  await p.click(`#vtb [data-vhed="${hc[0].id}"]`); await p.waitForTimeout(450);
  ok('Ťuknutie otvorí úpravu s hodnotami', await p.inputValue('#vha') === '12,5' && /Uložiť/.test(await txt('#vhok')));
  await p.fill('#vha', '15'); await p.click('#vhok'); await p.waitForTimeout(500);
  d = await VD();
  ok('Úprava uložená (15 €), počet ostal 2', d.trips[vid].cash.length === 2 && d.trips[vid].cash.find(x => x.id === hc[0].id).a === 15);
  await swipe(`#vtb .vsw[data-vh="${hc[1].id}"]`, -320); await p.waitForTimeout(500);
  d = await VD();
  ok('Dlhé potiahnutie zmaže platbu v hotovosti, toast so Späť', d.trips[vid].cash.length === 1 && /Zmazané/.test(await txt('#vtoast')));
  await p.click('#vtoast button'); await p.waitForTimeout(400);
  d = await VD();
  ok('Späť vráti platbu v hotovosti', d.trips[vid].cash.length === 2);
  // Prehľad: karta Hotovosť a Ostalo mi
  await p.click('#vtabs [data-vtab="0"]'); await p.waitForTimeout(300);
  ok('Prehľad: karta Hotovosť (rozpísané 35 €)', /Hotovosť/.test(await txt('#vtb .vcash')) && /Rozpísané platby\s*35(,00)?\s*€/.test(await txt('#vtb .vcash')), await txt('#vtb .vcash'));
  await p.click('#vtb [data-vleft]'); await p.waitForTimeout(450);
  await p.selectOption('#vhc', 'EUR'); await p.fill('#vha', '10'); await p.click('#vhok'); await p.waitForTimeout(500);
  d = await VD();
  ok('Ostalo mi: uložené 10 € a ukázané v karte', d.trips[vid].left && d.trips[vid].left.EUR === 10 && /Ostalo ti\s*10(,00)?\s*€/.test(await txt('#vtb .vcash')));
  ok('Ostalo bez výberu z bankomatu Spolu neznižuje (ráta sa minuté)', Math.abs(await p.evaluate(id => VYLC.report(JSON.parse(localStorage.getItem('planovac-vylety')).trips[id], FIN.txs(), FIN.catName, '2026-11-23').total, vid) - tot0 - 35) < 0.001);
  await p.click('#vdet [data-vback]'); await p.waitForTimeout(450);

  // úprava cez potiahnutie zložky
  await swipe('#vlist .vsw', -150); await p.waitForTimeout(200);
  ok('Potiahnutie zložky: Upraviť a Zmazať', await p.evaluate(() => document.querySelector('#vlist .vsw').classList.contains('open')));
  await p.click('#vlist [data-ved]'); await p.waitForTimeout(450);
  ok('Upraviť: formulár s vyplnenými údajmi', await p.inputValue('#vfn') === 'Test výlet' && await p.inputValue('#vff') === '2026-11-20');
  await p.fill('#vfn', 'Test výlet 2'); await p.fill('#vft', '2026-11-27'); await p.click('#pVF [data-vfc="#1F9E6E"]'); await p.click('#vfok'); await p.waitForTimeout(500);
  d = await VD();
  ok('Úprava uložená (názov, koniec, farba), platby ostali', d.trips[vid].name === 'Test výlet 2' && d.trips[vid].to === '2026-11-27' && d.trips[vid].col === '#1F9E6E' && Object.keys(d.trips[vid].tx).length === tx0 + onIds.length);
  ok('Zoznam ukazuje nový názov a 8 dní', /Test výlet 2/.test(await txt('#vlist')) && /deň 4 z 8/.test(await txt('#vlist')), await txt('#vlist'));

  // zmazanie a Späť
  await swipe('#vlist .vsw', -150); await p.waitForTimeout(200);
  await p.click('#vlist [data-vdel]'); await p.waitForTimeout(500);
  ok('Zmazať (potvrdené): zoznam prázdny, toast so Späť', /Zatiaľ žiadny výlet/.test(await txt('#vlist')) && /zmazaný/.test(await txt('#vtoast')));
  d = await VD();
  ok('Zmazaný výlet má čas zmeny (zmazanie sa zosynchronizuje)', !d.trips[vid] && d.mod[vid] > 0);
  await p.click('#vtoast button'); await p.waitForTimeout(400);
  ok('Späť vráti výlet', /Test výlet 2/.test(await txt('#vlist')));

  // mesto platby kartou: nový kľúč, v detaile platby vo Financiách
  const ms = await p.evaluate(() => JSON.parse(localStorage.getItem('planovac-fin-mesto') || '{}'));
  ok('Mesto: uložené pod planovac-fin-mesto pre platby kartou', Object.values(ms).includes('BRATISLAVA') && Object.values(ms).includes('Bernolakovo') && !Object.values(ms).some(v => /NOVAK/.test(v)), JSON.stringify(Object.values(ms).slice(0, 5)));
  const fid = Object.keys(ms).find(k => ms[k] === 'SENEC');
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(400);
  await p.click(`#fin .ftx[data-id="${fid}"]`); await p.waitForTimeout(450);
  ok('Mesto: v detaile platby vo Financiách (Senec)', /Mesto\s*Senec/.test(await txt('#ftxb')), await txt('#ftxb'));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);
  await p.evaluate(() => showPart('vyl')); await p.waitForTimeout(300);

  // dáta Financií a smien sa nezmenili; sync dokument
  const after = await p.evaluate(() => [localStorage.getItem('planovac-m'), localStorage.getItem('planovac-fin')]);
  ok('planovac-m a planovac-fin sa nezmenili', after[0] === before[0] && after[1] === before[1]);
  const sd = await p.evaluate(() => VYL.syncDoc());
  ok('Sync dokument vylety.json: 1 výlet', sd.kind === 'vylety' && Object.keys(sd.items).length === 1);
  ok('Záloha Financií: výlety sa dajú zálohovať a obnoviť', await p.evaluate(() => { const b = VYL.backup(); return VYL.restore(JSON.parse(JSON.stringify(b))) === 1; }));

  // režim Iba Financie (mobil priateľky): Úvod má widget Financie aj Výlety
  await p.evaluate(() => localStorage.setItem('planovac-prof', JSON.stringify({ mode:'fin' }))); await p.reload(); await p.waitForTimeout(800);
  await p.evaluate(() => showPart('home')); await p.waitForTimeout(400);
  ok('Iba Financie: na Úvode je widget Výlety, Smeny nie', !!(await p.$('#hm .wg.v')) && !(await p.$('#hm .wg.s')));
  await p.click('#hm .wg.v'); await p.waitForTimeout(600);
  ok('Iba Financie: widget otvorí Výlety', await p.evaluate(() => document.body.dataset.part) === 'vyl');
  await p.evaluate(() => { localStorage.removeItem('planovac-prof'); }); await p.reload(); await p.waitForTimeout(800); await p.evaluate(() => showPart('vyl')); await p.waitForTimeout(400);
  // svetlý režim a malá obrazovka bez vodorovného posúvania
  await p.evaluate(() => { S.theme = 'light'; applyTheme(); });
  await p.click('#vlist [data-vopen]'); await p.waitForTimeout(500);
  ok('Svetlý režim: detail bez vodorovného pretečenia', await p.evaluate(() => document.getElementById('vVD').scrollWidth <= document.getElementById('vVD').clientWidth + 1));
  ok('Žiadne chyby v konzole', !errs.length, errs.join(' | '));

  await b.close();
  const n = res.filter(x => !x).length;
  console.log(n ? `\n${n} z ${res.length} kontrol ZLYHALO` : `\nVšetkých ${res.length} kontrol prešlo`);
  process.exit(n ? 1 : 0);
})();
