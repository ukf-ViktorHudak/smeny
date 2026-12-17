"use strict";
/* =====================================================================
   VÝLETY – dáta, report a synchronizácia (čisté funkcie bez UI a siete)
   Výlet je zložka nad platbami z Financií: pamätá si len, ktoré pohyby
   k nemu patria (id pohybu z planovac-fin), prípadne ručne zvolenú
   výletovú kategóriu. Pohyby vo Financiách sa nemenia a v mesačných
   prehľadoch aj limitoch sa rátajú ďalej ako doteraz.
   Kľúč úložiska planovac-vylety (nový, nič existujúce sa nemení):
     { v:1, trips:{ id:{ name, from, to, cur, col, how,
                         tx:{ idPohybu:'kategória' | '' (= automaticky) },
                         drop:[idPohybu] (ručne vyradené, už sa nenavrhnú) } },
       mod:{ id:čas zmeny }, done:true = prvé spojenie so syncom prebehlo }
   Sync: samostatný súbor vylety.json v tom istom súkromnom repozitári,
   položka = jeden výlet {ts,v}, pri každom výlete vyhráva novšia zmena
   (rovnako ako bonusy). Staršie verzie appky tento súbor nepoznajú.
   Používa ho vylety.js, index.html aj tests/test-vylety.js.
   ===================================================================== */
const VYLC = (() => {
  // výletové kategórie: [id, názov, ikonka]
  const TC = [['cesta', 'Cesta tam a späť', 'plane'], ['uby', 'Ubytovanie', 'bed'], ['jed', 'Jedlo a reštaurácie', 'fork'],
    ['kav', 'Káva a snacky', 'cup'], ['mdo', 'Miestna doprava', 'bus'], ['vst', 'Vstupy a zážitky', 'tick'],
    ['nak', 'Nákupy a suveníry', 'bag'], ['hot', 'Výbery hotovosti', 'cash'], ['ost', 'Ostatné', 'dots']];
  const TCN = Object.fromEntries(TC.map(c => [c[0], c[1]]));
  const COLS = ['#E8772E', '#2F6FD1', '#7A4FD6', '#1F9E6E', '#C23A6B', '#8A7A2A', '#0E8FA8'];
  const HOW = ['Lietadlo', 'Auto', 'Vlak', 'Autobus', 'Loď', 'Iné'];
  const CURS = ['EUR', 'CZK', 'HUF', 'PLN', 'GBP', 'CHF', 'USD', 'NOK', 'SEK', 'DKK', 'TRY', 'AED', 'EGP', 'JPY', 'CNY', 'KRW', 'THB', 'IDR', 'VND', 'LKR', 'INR', 'MXN', 'CAD', 'AUD'];
  const ISO = /^\d{4}-\d{2}-\d{2}$/, TID = /^v[0-9a-z]{4,30}$/, XID = /^[0-9a-z]{1,40}$/;
  const r2 = n => Math.round(n * 100) / 100;
  const flat = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const dn = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const len = T => dn(T.to) - dn(T.from) + 1;
  const dayOf = t => t.pd || t.d;                                  // dátum platby, ak ho výpis má
  const newCashId = () => 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const newId = () => 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- Dáta ---------- */
  function normTrip(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const name = String(v.name || '').trim().slice(0, 60);
    if (!name || !ISO.test(v.from) || !ISO.test(v.to)) return null;
    const o = Object.assign({}, v);                                // neznáme polia (z budúcich verzií) sa zachovajú
    o.name = name; if (o.to < o.from) { o.from = v.to; o.to = v.from; }
    o.cur = /^[A-Z]{3}$/.test(v.cur) ? v.cur : 'EUR';
    o.col = /^#[0-9a-fA-F]{6}$/.test(v.col) ? v.col : COLS[0];
    o.how = HOW.includes(v.how) ? v.how : 'Iné';
    o.tx = {};
    if (v.tx && typeof v.tx === 'object' && !Array.isArray(v.tx)) for (const id in v.tx) if (XID.test(id)) o.tx[id] = TCN[v.tx[id]] ? v.tx[id] : '';
    o.drop = Array.isArray(v.drop) ? [...new Set(v.drop.filter(x => typeof x === 'string' && XID.test(x) && !(x in o.tx)))] : [];
    // hotovosť (fáza 3): platby v hotovosti, čo ostalo a ručný kurz – len keď sú
    const C = Array.isArray(v.cash) ? v.cash.map(normCash).filter(Boolean) : [];
    if (C.length) o.cash = [...new Map(C.map(c => [c.id, c])).values()]; else delete o.cash;
    const cm = (x, min) => { const r = {}; if (x && typeof x === 'object' && !Array.isArray(x)) for (const k in x) if (CUR.test(k) && isFinite(+x[k]) && +x[k] >= min && (min > 0 || +x[k] > 0)) r[k] = r2(+x[k]) || +x[k]; return Object.keys(r).length ? r : null; };
    const lf = cm(v.left, 0), rt = cm(v.rate, 1e-9);
    if (lf) o.left = lf; else delete o.left;
    if (rt) o.rate = rt; else delete o.rate;
    return o;
  }
  const CUR = /^[A-Z]{3}$/, HID = /^h[0-9a-z]{4,30}$/;
  // platba v hotovosti: { id, a: suma v mene cur, cur, tc: výletová kategória, d: deň, n: poznámka }
  function normCash(c) {
    if (!c || typeof c !== 'object' || !HID.test(c.id) || !ISO.test(c.d) || !CUR.test(c.cur)) return null;
    const a = r2(+c.a); if (!(a > 0) || a > 1e9) return null;
    const o = Object.assign({}, c, { a, tc:TCN[c.tc] && c.tc !== 'hot' ? c.tc : 'ost', n:String(c.n || '').trim().slice(0, 60) });
    if (!o.n) delete o.n;
    return o;
  }
  function norm(o) {
    const n = { v:1, trips:{}, mod:{}, done:false };
    if (!o || typeof o !== 'object' || Array.isArray(o)) return n;
    if (o.trips && typeof o.trips === 'object') for (const id in o.trips) { if (!TID.test(id)) continue; const t = normTrip(o.trips[id]); if (t) n.trips[id] = t; }
    if (o.mod && typeof o.mod === 'object') for (const id in o.mod) if (TID.test(id) && +o.mod[id] > 0) n.mod[id] = +o.mod[id];
    n.done = !!o.done;
    return n;
  }
  // stav výletu k dnešku: run = práve prebieha, fut = ešte len bude, past = skončil
  const state = (T, today) => today < T.from ? 'fut' : today > T.to ? 'past' : 'run';
  // poradie v zozname: prebiehajúce, potom najbližšie budúce, potom minulé od najnovšieho
  function order(D, today) {
    const L = Object.entries(D.trips).map(([id, T]) => ({ id, T, st:state(T, today) }));
    const rk = { run:0, fut:1, past:2 };
    return L.sort((a, b) => rk[a.st] - rk[b.st] || (a.st === 'fut' ? a.T.from.localeCompare(b.T.from) : b.T.from.localeCompare(a.T.from)) || a.T.name.localeCompare(b.T.name));
  }

  /* ---------- Výletová kategória platby (automaticky, ak ju používateľ nezmenil) ---------- */
  // podľa názvu obchodu, potom podľa mesačnej kategórie z Financií (len jej názov)
  const W = s => new RegExp('(?:^|[^A-Z0-9])(?:' + s + ')(?=[^A-Z0-9]|$)');
  const SHOP = [
    ['hot', W('ATM|BANKOMAT|VYBER|CASH ?WITHDRAWAL')],
    ['uby', /BOOKING|AIRBNB|HOTEL|HOSTEL|APARTM|PENZI|PENSION|RESORT|GUEST ?HOUSE|AGODA|EXPEDIA|MOTEL|RYOKAN/],
    ['cesta', /AIRWAYS|AIRLINE|RYANAIR|WIZZ|EASYJET|LUFTHANSA|QATAR|EMIRATES|TURKISH|AUSTRIAN|SMARTWINGS|ETIHAD|FLYDUBAI|SKYSCANNER|KIWI\.COM|LETENK|FLIXBUS|REGIOJET|LEO ?EXPRESS|ZSSK|AEROFLOT|AIR ?FRANCE|FINNAIR|AIR ?ASIA|AIRBALTIC|LOT POLISH|EUROWINGS|NORWEGIAN/],
    ['cesta', W('KLM|OBB|OEBB|SAS|JET2|CD|IC ?BUS')],
    ['kav', /CAFE|CAFFE|COFFEE|KAVIAREN|STARBUCKS|COSTA |7-?ELEVEN|SEVEN ?ELEVEN|FAMILY ?MART|LAWSON|BAKERY|PEKAREN|DOUTOR|TULLY|VENDING|AUTOMAT/],
    ['mdo', W('UBER|BOLT|GRAB|TAXI|METRO|SUICA|PASMO|RAILWAY|JR|BUS|TRANSIT|PARKING|PARKOVANIE|TOLL|DIALNIC\\w*|VIGNETTE|FERRY')],
    ['vst', /MUSEUM|MUZEUM|TICKET|VSTUP|TEMPLE|SHRINE|ZOO|AQUAPARK|TOUR|GALLERY|GALERIA|CASTLE|HRAD|TEAMLAB/],
    ['nak', /SOUVENIR|SUVENIR|GIFT|DUTY ?FREE|DON QUIJOTE|HANDICRAFT/],
  ];
  const CATN = [[/REST|BISTRO|JEDL|POTRAV|OBED|FOOD/, 'jed'], [/KAV|CAFE/, 'kav'], [/BENZIN|PALIV|NAFT|TANKOV/, 'fuel'], [/DOPRAV|MHD|TAXI|PARKOV|CESTOV/, 'mdo'],
    [/ZABAV|KULT|VSTUP|SPORT|KINO/, 'vst'], [/OBLEC|ELEKTR|DROGER|DAR|KOZMET|NAKUP/, 'nak'], [/UBYTOV|HOTEL/, 'uby']];
  function autoCat(t, catName, T) {
    const s = flat((t.shop || '') + ' ' + (t.card ? '' : t.memo || ''));
    for (const [c, rx] of SHOP) if (rx.test(s)) return c;
    if (!t.card && /VYBER|ATM|BANKOMAT/.test(flat(t.memo))) return 'hot';
    const n = flat(catName); for (const [rx, c] of CATN) if (rx.test(n)) return c === 'fuel' ? (T && T.how === 'Auto' ? 'cesta' : 'mdo') : c;
    return 'ost';
  }

  /* ---------- Na kontrolu: návrhy platieb do výletu ----------
     Platby z dní výletu a z 6 mesiacov pred odchodom, ktoré ešte nie sú v žiadnom výlete ani vyradené.
     pick = predvybraná (platba kartou v dňoch výletu), inak ju musí zaškrtnúť používateľ.
     kind(id) = typ pohybu z Financií (exp výdavok, ref vrátenie, own/sav/wd/inc/pend sa nenavrhujú). */
  const SUB = /NETFLIX|SPOTIFY|APPLE\.COM|ITUNES|GOOGLE|YOUTUBE|HBO|DISNEY|ICLOUD|MICROSOFT|XBOX|PLAYSTATION|ADOBE|OPENAI|CHATGPT|ANTHROPIC|CLAUDE\.AI|PATREON|AUDIBLE|DEEZER|TIDAL|SKYLINK|VOYO|DAZN/;
  const WEB = /ALZA|AMAZON|AMZN|ALIEXPRESS|TEMU|SHEIN|NOTINO|ZALANDO|ABOUT ?YOU|EBAY|MALL\.SK|DATART|NAY\.SK|WOLT|FOODORA|BOLT ?FOOD|PAYPAL/;
  const INS = /CESTOVN|TRAVEL ?INS|POISTENIE ?CEST|ASSISTANCE/, RENT = /RENT ?A ?CAR|RENTALCARS|HERTZ|AVIS|SIXT|EUROPCAR|DISCOVER ?CARS|BUDGET RENT/;
  const shopCat = t => { const s = flat(t.shop); for (const [c, rx] of SHOP) if (rx.test(s)) return c; return ''; };
  const PRE_DAYS = 183;
  function suggest(D, tid, TX, kind, today) {
    const T = D.trips[tid]; if (!T) return [];
    const taken = new Set(T.drop);
    const R = [];                                                         // iné výlety: ich platby a dni
    for (const id in D.trips) { const U = D.trips[id]; for (const x in U.tx) taken.add(x); if (id !== tid) R.push([U.from, U.to]); }
    const f0 = dn(T.from), last = T.to < today ? T.to : today;
    // opakované platby: rovnaký obchod a suma o 25 – 35 dní skôr alebo neskôr
    const rep = {};
    for (const id in TX) { const t = TX[id]; if (t.t === 'D' && t.shop) (rep[flat(t.shop) + '|' + t.a] = rep[flat(t.shop) + '|' + t.a] || []).push(dn(dayOf(t))); }
    const monthly = t => (rep[flat(t.shop) + '|' + t.a] || []).some(x => { const g = Math.abs(x - dn(dayOf(t))); return g >= 25 && g <= 35; });
    const out = [];
    for (const id in TX) {
      if (taken.has(id)) continue;
      const t = TX[id], d = dayOf(t); if (!d || t.off) continue;
      const ty = kind ? kind(id) : t.t === 'D' ? 'exp' : '';
      if (d >= T.from && d <= last) {
        let pick = false, why;
        if (ty === 'ref') why = 'Vrátené peniaze';
        else if (ty !== 'exp') continue;
        else if (!t.card) { const atm = /VYBER|ATM|BANKOMAT/.test(flat(t.memo + ' ' + t.shop)); pick = atm; why = atm ? 'Výber hotovosti' : 'Prevod alebo trvalý príkaz, asi nesúvisí'; }
        else {
          const sc = shopCat(t), abroad = /ZAHR/.test(flat(t.memo)) || !!t.fcur;
          if (sc && sc !== 'kav' && sc !== 'mdo' && sc !== 'vst' && sc !== 'nak') { pick = true; why = sc === 'hot' ? 'Výber hotovosti' : abroad ? 'Platba v cudzine' : 'V dňoch výletu'; }
          else if (SUB.test(flat(t.shop))) why = 'Predplatné, asi nesúvisí';
          else if (monthly(t)) why = 'Opakuje sa každý mesiac, asi nesúvisí';
          else if (WEB.test(flat(t.shop))) why = 'Nákup cez internet?';
          else { pick = true; why = abroad ? 'Platba v cudzine' : 'V dňoch výletu'; }
        }
        out.push({ id, t, d, g:pick ? 'in' : 'no', pick, why });
      } else if (d < T.from && f0 - dn(d) <= PRE_DAYS && ty === 'exp' && !R.some(([a, b]) => d >= a && d <= b)) {
        const s = flat(t.shop + ' ' + (t.card ? '' : t.memo)), sc = shopCat(t);
        const why = sc === 'cesta' ? 'Letenka alebo lístok?' : sc === 'uby' ? 'Ubytovanie?' : INS.test(s) ? 'Cestovné poistenie?' : RENT.test(s) ? 'Požičanie auta?' : '';
        if (why) out.push({ id, t, d, g:'pre', pick:false, why:'Pred cestou · ' + why[0].toLowerCase() + why.slice(1) });
      }
    }
    const tm = x => x.d + (x.t.tm || '');
    return out.sort((a, b) => a.g === 'pre' && b.g === 'pre' ? tm(b).localeCompare(tm(a)) : tm(a).localeCompare(tm(b)));
  }

  /* ---------- Report výletu ---------- */
  // TX = pohyby z Financií (len čítanie), catName(id) = názov mesačnej kategórie pohybu, today = 'YYYY-MM-DD'
  // Odchádzajúca platba sa pripočíta, prichádzajúca (vrátenie, refundácia) odpočíta.
  /* ---------- Kurz pre hotovosť ----------
     Z platieb kartou v tej mene (banka pošle eurá aj pôvodnú sumu): najprv platby tohto výletu, potom
     všetky platby v tej mene za posledný rok pred koncom výletu, inak ručný kurz výletu (T.rate).
     Vráti { CUR: { r: koľko jednotiek za 1 €, src: 'trip' | 'card' | 'man', n: počet platieb } } */
  function rates(T, TX) {
    const acc = (ids, keep) => { const S = {}; for (const id of ids) { const t = TX[id]; if (!t || !t.fcur || !(t.fa > 0) || !(t.a > 0) || !keep(t)) continue; const x = S[t.fcur] = S[t.fcur] || { fa:0, a:0, n:0 }; x.fa += t.fa; x.a += t.a; x.n++; } return S; };
    const R = { EUR:{ r:1, src:'eur', n:0 } }, end = dn(T.to);
    for (const [k, x] of Object.entries(acc(Object.keys(TX), t => { const g = end - dn(dayOf(t)); return g >= -31 && g <= 366; }))) R[k] = { r:x.fa / x.a, src:'card', n:x.n };
    for (const [k, x] of Object.entries(acc(Object.keys(T.tx), () => true))) R[k] = { r:x.fa / x.a, src:'trip', n:x.n };
    if (T.rate) for (const k in T.rate) if (!R[k]) R[k] = { r:T.rate[k], src:'man', n:0 };
    return R;
  }
  const toEur = (a, cur, RT) => RT[cur] ? a / RT[cur].r : null;

  function report(T, TX, catName, today) {
    const L = len(T), byDay = new Array(L).fill(0), byCat = {}, items = [], miss = [];
    let pre = 0, on = 0, post = 0, wd = 0;
    const atm = [];                                                  // výbery hotovosti vo výlete (deň, suma)
    for (const id in T.tx) {
      const t = TX[id]; if (!t) { miss.push(id); continue; }      // pohyb medzitým vymazaný z Financií
      const d = dayOf(t), s = t.t === 'C' ? -t.a : t.a, man = !!T.tx[id];
      const tc = man ? T.tx[id] : autoCat(t, catName ? catName(id) : '', T);
      const ph = d < T.from ? 'pre' : d > T.to ? 'post' : 'on';
      items.push({ id, t, d, s, tc, man, ph, tm:t.tm || '' });
      if (tc === 'hot') { wd += s; atm.push([Math.min(L - 1, Math.max(0, dn(d) - dn(T.from))), s]); continue; }   // výber sa ráta nižšie spolu s hotovosťou
      if (ph === 'pre') pre += s; else if (ph === 'post') post += s; else { on += s; byDay[dn(d) - dn(T.from)] += s; }
      byCat[tc] = (byCat[tc] || 0) + s;
    }
    // hotovosť: výber sa ráta celý, platby v hotovosti ho len rozpisujú, čo ostalo sa odpočíta.
    // Keď v hotovosti minieš viac, než si vo výlete vybral (peniaze z domu), ráta sa to, čo si minul.
    const RT = rates(T, TX), norate = new Set();
    let spent = 0, left = 0;
    for (const c of T.cash || []) {
      const e = toEur(c.a, c.cur, RT); if (e == null) { norate.add(c.cur); continue; }
      const ph = c.d < T.from ? 'pre' : c.d > T.to ? 'post' : 'on';
      items.push({ id:c.id, c, d:c.d, s:r2(e), tc:c.tc, man:true, ph, tm:'', cash:true });
      spent += e; byCat[c.tc] = (byCat[c.tc] || 0) + e;
      if (ph === 'on') byDay[dn(c.d) - dn(T.from)] += e;
    }
    for (const k in T.left || {}) { const e = toEur(T.left[k], k, RT); if (e == null) norate.add(k); else left += e; }
    const cost = Math.max(wd - left, spent), unit = Math.max(0, cost - spent);
    if (unit >= 0.005) { byCat.hot = (byCat.hot || 0) + unit; const W = atm.reduce((a, x) => a + Math.max(0, x[1]), 0); for (const [i, a] of atm) if (W > 0) byDay[i] += unit * Math.max(0, a) / W; }
    on += cost;
    items.sort((a, b) => a.d.localeCompare(b.d) || a.tm.localeCompare(b.tm) || b.s - a.s);
    const st = state(T, today), el = st === 'run' ? dn(today) - dn(T.from) + 1 : st === 'fut' ? 0 : L;
    const here = on + post, total = pre + here;
    const cats = Object.entries(byCat).map(([c, a]) => [c, r2(a)]).filter(([, a]) => Math.abs(a) >= 0.005).sort((a, b) => b[1] - a[1]);
    return { st, len:L, el, day:st === 'run' ? el : null, total:r2(total), pre:r2(pre), here:r2(here), post:r2(post),
      perDay:el ? r2(on / el) : null, today:st === 'run' ? r2(byDay[el - 1]) : null, byDay:byDay.map(r2), cats, items, miss, n:items.length,
      cash:{ wd:r2(wd), spent:r2(spent), left:r2(left), cost:r2(cost), unit:r2(unit), n:(T.cash || []).length, norate:[...norate], has:wd !== 0 || !!(T.cash || []).length || !!T.left }, rates:RT };
  }

  /* ---------- Synchronizácia (vylety.json) ---------- */
  function doc(D) {
    const items = {};
    for (const id of new Set([...Object.keys(D.trips), ...Object.keys(D.mod)])) items[id] = { ts:D.mod[id] || 0, v:D.trips[id] || null };
    return { v:1, kind:'vylety', items };
  }
  // spojenie s dokumentom z GitHubu; first = prvé spojenie (lokálne výlety bez času majú prednosť pred „prázdnom“)
  // vráti { changed, newer }
  function merge(D, d, first) {
    const it = d && d.items && typeof d.items === 'object' ? d.items : {};
    let changed = false, newer = false;
    for (const id of new Set([...Object.keys(D.trips), ...Object.keys(D.mod), ...Object.keys(it)])) {
      if (!TID.test(id)) continue;
      const has = id in D.trips || id in D.mod, lt = !has ? -1 : id in D.mod ? D.mod[id] : first ? -0.5 : 0;
      const rt = it[id] && typeof it[id] === 'object' ? +it[id].ts || 0 : -1;
      if (rt > lt) {
        const v = normTrip(it[id].v);
        if (JSON.stringify(v) !== JSON.stringify(D.trips[id] || null)) changed = true;
        if (v) D.trips[id] = v; else delete D.trips[id];
        if (rt > 0) D.mod[id] = rt;
      } else if (lt > rt) newer = true;
    }
    return { changed, newer };
  }

  /* ---------- Záloha (súčasť zálohy Financií) ---------- */
  const backup = D => ({ trips:D.trips });
  function restore(o) {
    if (!o || typeof o !== 'object' || !o.trips || typeof o.trips !== 'object') throw new Error('Záloha výletov nemá správny tvar.');
    return norm({ trips:o.trips }).trips;
  }

  return { TC, TCN, COLS, HOW, CURS, r2, dn, iso, len, dayOf, newId, normTrip, norm, state, order, autoCat, suggest, rates, toEur, newCashId, report, doc, merge, backup, restore };
})();
if (typeof module !== 'undefined') module.exports = VYLC;
