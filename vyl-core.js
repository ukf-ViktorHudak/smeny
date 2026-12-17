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

  /* ---------- Report výletu ---------- */
  // TX = pohyby z Financií (len čítanie), catName(id) = názov mesačnej kategórie pohybu, today = 'YYYY-MM-DD'
  // Odchádzajúca platba sa pripočíta, prichádzajúca (vrátenie, refundácia) odpočíta.
  function report(T, TX, catName, today) {
    const L = len(T), byDay = new Array(L).fill(0), byCat = {}, items = [], miss = [];
    let pre = 0, on = 0, post = 0;
    for (const id in T.tx) {
      const t = TX[id]; if (!t) { miss.push(id); continue; }      // pohyb medzitým vymazaný z Financií
      const d = dayOf(t), s = t.t === 'C' ? -t.a : t.a, man = !!T.tx[id];
      const tc = man ? T.tx[id] : autoCat(t, catName ? catName(id) : '', T);
      const ph = d < T.from ? 'pre' : d > T.to ? 'post' : 'on';
      items.push({ id, t, d, s, tc, man, ph, tm:t.tm || '' });
      if (ph === 'pre') pre += s; else if (ph === 'post') post += s; else { on += s; byDay[dn(d) - dn(T.from)] += s; }
      byCat[tc] = (byCat[tc] || 0) + s;
    }
    items.sort((a, b) => a.d.localeCompare(b.d) || a.tm.localeCompare(b.tm) || b.s - a.s);
    const st = state(T, today), el = st === 'run' ? dn(today) - dn(T.from) + 1 : st === 'fut' ? 0 : L;
    const here = on + post, total = pre + here;
    const cats = Object.entries(byCat).map(([c, a]) => [c, r2(a)]).filter(([, a]) => Math.abs(a) >= 0.005).sort((a, b) => b[1] - a[1]);
    return { st, len:L, el, day:st === 'run' ? el : null, total:r2(total), pre:r2(pre), here:r2(here), post:r2(post),
      perDay:el ? r2(on / el) : null, today:st === 'run' ? r2(byDay[el - 1]) : null, byDay:byDay.map(r2), cats, items, miss, n:items.length };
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

  return { TC, TCN, COLS, HOW, CURS, r2, dn, iso, len, dayOf, newId, normTrip, norm, state, order, autoCat, report, doc, merge, backup, restore };
})();
if (typeof module !== 'undefined') module.exports = VYLC;
