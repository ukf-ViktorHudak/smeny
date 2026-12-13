"use strict";
/* =====================================================================
   FINANCIE – typy pohybov, kategórie, pravidlá a „Moje účty“ (fáza 4)
   Čisté funkcie bez UI, používa ich fin.js aj testy v tests/.
   Typ a kategória sa neukladajú natvrdo, počítajú sa z pravidiel pri
   každom zobrazení. Uložená je len ručná voľba (tx.ty, tx.cat, tx.rtx),
   takže nové alebo upravené pravidlo hneď platí aj pre staršie pohyby.
   IBAN-y a mená sú len v dátach appky, nikdy v kóde.
   ===================================================================== */
const CAT = (() => {
  const SCHEMA = 3;                                       // 3 = pribudli limity (lim), fin-lim.js
  const TYPES = { exp:'Výdavok', sav:'Sporenie / investícia', wd:'Výber zo sporenia', own:'Vlastný prevod',
    ref:'Vrátenie', inc:'Iný príjem', pend:'Čaká na rozhodnutie', ign:'Ignorované' };
  const TY_D = ['exp', 'sav', 'own'];                      // povolené typy pri odchádzajúcich pohyboch
  const TY_C = ['ref', 'inc', 'wd', 'own', 'ign'];         // pri prichádzajúcich (pend je len automatický)
  const KINDS = { sav:'Sporiaci', inv:'Investičný', cur:'Môj bežný účet' };
  const NEZ = 'nez';
  const DEF_CATS = [['jedlo', 'Jedlo', 100], ['rest', 'Reštaurácie', 25], ['dopr', 'Doprava', 210], ['benz', 'Benzín', 45],
    ['byv', 'Bývanie', 265], ['pred', 'Predplatné', 300], ['drog', 'Drogéria', 330], ['zdr', 'Zdravie', 355],
    ['sport', 'Šport', 150], ['elek', 'Elektronika', 190], ['obl', 'Oblečenie', 285], ['zab', 'Zábava', 55],
    ['ost', 'Ostatné', 230], [NEZ, 'Nezaradené', -1]];
  const DEF_RULES = [['LIDL', 'jedlo'], ['BILLA', 'jedlo'], ['TESCO', 'jedlo'], ['KAUFLAND', 'jedlo'],
    ['SLOVNAFT', 'benz'], ['OMV', 'benz'], ['BOLT', 'dopr'], ['DPB', 'dopr'],
    ['SPOTIFY', 'pred'], ['NETFLIX', 'pred'], ['APPLE.COM', 'pred'],
    ['DM DROGERIE', 'drog'], ['DR.MAX', 'zdr'], ['DECATHLON', 'sport'], ['ALZA', 'elek'], ['MCDONALD', 'rest'], ['WOLT', 'rest']];

  const isDef = r => { const m = /^d(\d+)$/.exec(r && r.id || ''); const d = m && DEF_RULES[+m[1]]; return !!d && d[0] === r.q && d[1] === r.cat; };

  /* ---------- Vstavaný slovník obchodov ----------
     Platí až po ručnej voľbe, pravidle pre účet a vlastných pravidlách. Je len v kóde,
     do dát sa neukladá, takže doplnenie slovníka hneď platí aj pre staršie pohyby.
     Slová sa hľadajú ako celé slová v názve obchodu, protistrane a popise
     (bez diakritiky, interpunkcia = medzera). Hviezdička na konci = začiatok slova.
     Poradie rozhoduje: prvá zhoda vyhráva (napr. BOLT FOOD skôr než BOLT). */
  const DICT = [
    ['rest', 'BOLT FOOD, WOLT, FOODORA, DAME JIDLO, MCDONALD*, KFC, BURGER KING, SUBWAY, STARBUCKS, COSTA COFFEE, PIZZ*, RESTAURA*, RESTIK, RESTO, BISTRO, BUFET, KAVIAREN, KAFE, CAFE, CAFFE, CAFFE*, COFFEE, ESPRESSO, KEBAB, SUSHI, RAMEN, PUB, KRCMA, HOSTINEC, GRILL, BURGER*, JEDALEN, KANTINA, CUKRAREN, ZMRZLIN*, GELATO, FOOD TRUCK, PAPAS, VIVA PIZZA'],
    ['jedlo', 'YEME, LIDL, BILLA, TESCO, KAUFLAND, COOP, JEDNOTA, FRESH, TERNO, KRAJ, CBA, LABAS, ALBERT, PENNY, POTRAVIN*, SAMOSKA, VEC ZA MALO, PEKAREN, PEKARNE, PEKARSTVO, MASIAREN, MASO, ZELENIN*, OVOCIE, DELIKATES*, BIOPOTRAVINY, POTRAVINY, MLIEKAREN, ROHLIK, KOSIK, POTRAVINAC, VINOTEKA, MERKURY MARKET'],
    ['benz', 'SLOVNAFT, OMV, SHELL, MOL, ORLEN, LUKOIL, JURKI, CERPACI*, BENZIN*, TANKOVANIE, NAFTA'],
    ['dopr', 'BOLT, UBER, HOPIN, TAXI, DPB, IDS BK, IDSBK, DPMK, DPMZ, ZSSK, REGIOJET, FLIXBUS, SLOVAK LINES, ARRIVA, LEO EXPRESS, CESKE DRAHY, OBB, PARKING, PARKOVANIE, PARKOVISKO, PARKDOTS, EASYPARK, NDS, EZNAMKA, DIALNICN*, MYTO, RYANAIR, WIZZ*, BLINKEE, LIME'],
    ['drog', 'DM, DM DROGERIE, DROGERI*, ROSSMANN, TETA, NOTINO, DOUGLAS, YVES ROCHER, MARIONNAUD, SEPHORA, FANN'],
    ['zdr', 'DR MAX, DRMAX, BENU, LEKAREN, LEKARNE, LEKARNA, PHARM*, ZUBN*, STOMATOLOG*, OPTIK*, OCNA OPTIKA, POLIKLIN*, NEMOCNIC*, AMBULANCI*, MEDIC*, SYNLAB, ALPHA MEDICAL, UNILABS'],
    ['pred', 'SPOTIFY, NETFLIX, APPLE COM, ITUNES, ICLOUD, GOOGLE ONE, GOOGLE PLAY, YOUTUBE, DISNEY, HBO, VOYO, SKYLINK, MICROSOFT, OPENAI, CHATGPT, ANTHROPIC, CLAUDE AI, ADOBE, PATREON, AMAZON PRIME, AUDIBLE, DUOLINGO, ORANGE, TELEKOM, O2, 4KA, SWAN, TESCO MOBILE, ANTIK TELECOM, ANTIK'],
    ['elek', 'ALZA, DATART, NAY, PLANEO, ELECTRO WORLD, ISTYLE, EURONICS, MALL SK, MOBILONLINE, CZC, ASBIS'],
    ['obl', 'H M, ZARA, RESERVED, PRIMARK, PEPCO, KIK, TAKKO, C A, NEW YORKER, BERSHKA, PULL BEAR, STRADIVARIUS, MANGO, CROPP, SINSAY, MOHITO, LINDEX, DEICHMANN, CCC, HUMANIC, ANSWEAR, ABOUT YOU, ZALANDO, SHEIN, TK MAXX, FOOTSHOP, TEXTIL*, OBUV, SECOND HAND, HUMANA'],
    ['sport', 'DECATHLON, SPORTISIMO, INTERSPORT, HERVIS, TOP4SPORT, A3 SPORT, FITNES*, GYM, POSILNOVN*, MULTISPORT, GOPASS, PLAVAREN, AQUAPARK, SPORT'],
    ['byv', 'IKEA, HORNBACH, OBI, BAUHAUS, MOBELIX, MOBEL*, JYSK, XXXLUTZ, ASKO, SIKO, MERKURY, KIKA, DOMACE POTREBY, ZSE, SPP, BVS, VODAREN*, NAJOMN*, NAJOM'],
    ['zab', 'CINEMA CITY, CINEMAX, KINO, STEAM, STEAMPOWERED, PLAYSTATION, PSN, XBOX, NINTENDO, TICKETPORTAL, TICKETMASTER, GOOUT, DIVADLO, MUZEUM, GALERIA UMENIA, BOWLING, BILIARD, MARTINUS, PANTA RHEI, KNIHY, KNIHKUP*, BOOKING, AIRBNB'],
  ];
  // jedno regulárne vyrážanie na kategóriu, slová oddelené medzerou alebo okrajom textu
  const DRX = DICT.map(([cat, list]) => [cat, new RegExp('(?:^| )(' + list.split(',').map(w => w.trim()).filter(Boolean)
    .map(w => w.endsWith('*') ? w.slice(0, -1) + '[A-Z0-9]*' : w).join('|') + ')(?= |$)', 'g')]);
  const flat = s => ' ' + nrm(s).replace(/[^A-Z0-9]+/g, ' ').trim() + ' ';

  /* ---------- Pomôcky ---------- */
  const nrm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const ibanN = s => String(s || '').replace(/\s/g, '').toUpperCase();
  const day = t => t.pd || t.d;
  const r2 = n => Math.round(n * 100) / 100;
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- Migrácia schémy 1 → 2 → 3 (pridá len chýbajúce polia, nič nemaže) ---------- */
  function upgrade(F) {
    if (!Array.isArray(F.cats)) F.cats = DEF_CATS.map(([id, name, h]) => ({ id, name, h }));
    if (!F.cats.some(c => c && c.id === NEZ)) F.cats.push({ id:NEZ, name:'Nezaradené', h:-1 });
    if (!Array.isArray(F.rules)) F.rules = DEF_RULES.map(([q, cat], i) => ({ id:'d' + i, q, cat }));
    if (!Array.isArray(F.accts)) F.accts = [];
    if (!F.trules || typeof F.trules !== 'object' || Array.isArray(F.trules)) F.trules = {};
    if (!Array.isArray(F.notMine)) F.notMine = [];
    if (typeof F.me !== 'string') F.me = '';
    if (!F.nick || typeof F.nick !== 'object' || Array.isArray(F.nick)) F.nick = {};   // prezývky účtov { IBAN:'Peter' } (výpis meno pri prevode neobsahuje)
    if (!F.lim || typeof F.lim !== 'object' || Array.isArray(F.lim)) F.lim = {};      // schéma 3: mesačné limity { kategória:{a,no} }
    F.schema = Math.max(SCHEMA, +F.schema || 0);
    return F;
  }

  /* ---------- Príprava (pravidlá, účty) ---------- */
  function prep(F) {
    const acc = {}; for (const a of F.accts) if (a && a.iban) acc[ibanN(a.iban)] = a;
    const cats = {}; for (const c of F.cats) cats[c.id] = c;
    // Pravidlo platí od začiatku slova („ALZA“ chytí „WWW.ALZA.SK“, „OMV“ nechytí „KOMVIN“), krátky text do 3 znakov
    // (napr. „DM“) len ako celé slovo. Predvolené pravidlá z fázy 4, ktoré používateľ nezmenil, sa preskočia: všetky sú
    // v slovníku, ktorý je presnejší (BOLT FOOD sú Reštaurácie, „BOLTIK“ nie je Bolt). V dátach ostávajú bez zmeny.
    const rules = F.rules.map((r, i) => { const q = nrm(r.q), f = flat(r.q).trim(); return { q, cat:r.cat, i, src:r.q, gen:generic(r.q), def:isDef(r),
      rx:f ? new RegExp('(?:^| )' + f + (f.length <= 3 ? '(?= |$)' : '')) : null }; }).filter(r => r.rx && cats[r.cat]);
    const me = nrm(F.me).split(' ').filter(w => w.length > 1);
    return { F, acc, cats, rules, me, memo:{} };
  }
  // popis pre pravidlá: pri platbe kartou len obchod (MEMO je tam iba „AP nakup POS / E-COMM“ a čas, spoločné pre všetky
  // platby, takže pravidlo by podľa neho chytilo aj iné obchody), pri prevode aj popis platby
  const desc = t => nrm(t.shop + ' ' + (t.card ? '' : t.memo || '') + ' ' + (t._nick || ''));
  // zobrazovaný názov: prezývka účtu, inak obchod / protistrana
  const label = (F, t) => (t.iban && F.nick && F.nick[t.iban]) || t.shop;
  // čitateľný názov obchodu len na zobrazenie (uložené dáta sa nemenia):
  // „LIDL 0412 BRATISLAVA“ → „Lidl Bratislava“, „BIEDRONKA S110“ → „Biedronka“, „IDS BK, aplikacia“ → „IDS BK“,
  // „PAYU *ESHOP“ → „Eshop“, „ParkDots EUR 2“ → „ParkDots“, „ZSSK.SK“ → „zssk.sk“. Krátke skratky (IDS, OMV) ostanú.
  const PROC = /^(?:PAYU|PAYPAL|PP|SUMUP|SUM UP|SQ|ZETTLE|IZ|GOPAY|STRIPE|COMGATE|GP|DL|SP)\s*\*\s*/i;
  const CITY = new Set('BRATISLAVA BA KOSICE KE ZILINA ZA NITRA NR TRNAVA TT PRESOV PO TRENCIN TN MARTIN POPRAD PIESTANY SENEC PEZINOK MALACKY'.split(' '));
  function cleanName(s) {
    const o = String(s || '').trim(); if (!o) return o;
    let x = o.replace(/^\d*[.,]?\d+ ?[A-Z]{3}\s+(?=\S)/, '').replace(PROC, '');   // „.50EUR ParkDots“ → „ParkDots“
    x = x.replace(/\s*\*.*$/, '').replace(/\s+[-–]\s+.*$/, '').replace(/,.*$/, '').replace(/\s+EUR\s*\d*$/i, '').trim();
    let W = x.split(/\s+/).filter((w, i) => i === 0 || !/\d/.test(w));
    const ci = W.findIndex((w, i) => i > 0 && CITY.has(nrm(w)));                // mesto a všetko za ním preč
    if (ci > 0) W = W.slice(0, ci);
    if (W.length > 1 && /^\d+$/.test(W[W.length - 1])) W.pop();
    const up = w => w === w.toUpperCase() && /[A-ZÁ-Ž]/.test(w);
    const big = W.some(w => up(w) && w.replace(/[^A-Za-zÀ-ž]/g, '').length >= 4);
    W = W.map(w => {
      if (!up(w)) return w;
      if (/\.(SK|CZ|COM|EU|CO|IO|NET|ORG|DE|AT|HU|PL|APP|ME|TV)(\/|$)/.test(w)) { const d = w.toLowerCase().replace(/\/.*$/, ''); return d.charAt(0).toUpperCase() + d.slice(1); }   // doména bez cesty
      const n = w.replace(/[^A-Za-zÀ-ž]/g, '').length;
      return n >= 4 || (n === 3 && big) ? w.toLowerCase().replace(/(^|[-&/.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : w;
    });
    x = W.join(' ').trim();
    return x || o;
  }
  // kategória zo slovníka (len ak kategória v appke ešte existuje). Hľadá sa len v názve obchodu / protistrany:
  // popis (MEMO) je pri karte len „AP nakup POS“, pri prevode text od človeka, a prezývky („teta“) sú moje
  // Vyhráva najdlhšia zhoda zo všetkých kategórií („TESCO MOBILE“ → Predplatné, nie „TESCO“ → Jedlo).
  function dictCat(P, t) {
    const s = flat(t.shop); let best = null, bl = 0;
    for (const [cat, rx] of DRX) {
      if (!P.cats[cat]) continue;
      rx.lastIndex = 0; let m;
      while ((m = rx.exec(s))) { if (m[1].length > bl) { bl = m[1].length; best = cat; } rx.lastIndex = m.index + 1; }
    }
    return best;
  }
  function ruleHit(P, t) {
    const x = t.iban && P.F.nick[t.iban] ? Object.assign({}, t, { _nick:P.F.nick[t.iban] }) : t, f = flat(desc(x));
    for (const r of P.rules) {
      if (r.gen) continue;                                 // „AP nakup“, „Platba“, jedno písmeno… nič nehovorí o obchode, chytilo by všetko
      if (r.def) continue;                                 // nezmenené predvolené pravidlo: všetky sú v slovníku, ten je presnejší
      if (r.rx.test(f)) return r;
    }
    return null;
  }
  function ruleCat(P, t) { const r = ruleHit(P, t); return r ? r.cat : null; }
  // text pravidla, ktorý nič nehovorí o obchode („AP nakup POS“, „E-COMM“, „Platba“, jedno písmeno) – také pravidlo sa nevytvorí
  const GEN = new Set('AP NAKUP POS E COMM ECOMM PLATBA PLATBY KARTOU KARTA KARTY EUR ZA NA Z SEPA PREVOD INKASO TRVALY PRIKAZ'.split(' '));
  const generic = q => { const w = flat(q).trim().split(' ').map(x => x.replace(/\d/g, '')).filter(x => x && !GEN.has(x)); return !w.length || w.join('').replace(/[^A-Z]/g, '').length < 2; };
  // protistrana nesie moje meno (poradie slov nerozhoduje)
  function isMe(P, t) { if (!P.me.length || t.card) return false; const w = new Set(nrm(t.shop).split(' ')); return P.me.every(x => w.has(x)); }

  /* ---------- Typ pohybu ---------- */
  // vráti [typ, zdroj]: man = ručne, acct = Moje účty, rule = pravidlo pre IBAN, auto
  function typeOf(P, t) {
    if (t.ty && (t.t === 'D' ? TY_D : TY_C).includes(t.ty)) return [t.ty, 'man'];
    const a = t.iban && P.acc[t.iban];
    if (a) return [a.k === 'cur' ? 'own' : t.t === 'D' ? 'sav' : 'wd', 'acct'];
    const r = t.iban && P.F.trules[t.iban];
    if (r && (t.t === 'D' ? TY_D : TY_C).includes(r.ty)) return [r.ty, 'rule'];
    if (t.t === 'D') return ['exp', 'auto'];
    if (t.card) return ['ref', 'auto'];                    // vrátenie od obchodu (CREDIT vo formáte platby kartou)
    return ['pend', 'auto'];
  }

  /* ---------- Úplné zaradenie pohybu ---------- */
  // { ty, src, cat (pri výdavku a vrátení), mk = mesiac, do ktorého sa započíta, link = id nákupu pri vrátení }
  function cls(P, id) {
    if (P.memo[id]) return P.memo[id];
    const t = P.F.tx[id]; if (!t) return null;
    const [ty, src] = typeOf(P, t);
    const o = { ty, src, cat:null, catBy:null, mk:day(t).slice(0, 7), link:null };
    P.memo[id] = o;
    if (ty === 'exp' || ty === 'ref') {
      const lt = ty === 'ref' && t.rtx && t.rtx !== id && P.F.tx[t.rtx];
      if (lt) { o.link = t.rtx; o.mk = day(lt).slice(0, 7); }
      const tr = src === 'rule' && P.F.trules[t.iban];
      if (t.cat && P.cats[t.cat]) { o.cat = t.cat; o.catBy = 'man'; }
      else if (lt) { const l = cls(P, t.rtx); o.cat = l && l.cat || NEZ; o.catBy = 'link'; }
      else if (tr && tr.cat && P.cats[tr.cat]) { o.cat = tr.cat; o.catBy = 'rule'; }
      else {
        const r = ruleHit(P, t), c = r && r.cat, d = c ? null : dictCat(P, t);
        o.cat = c || d || NEZ; o.catBy = c ? 'rule' : d ? 'dict' : null;
        if (r) { o.rq = r.src; o.ri = r.i; }               // ktoré pravidlo rozhodlo (zobrazí sa v detaile a v Nastaveniach)
      }
    }
    return o;
  }

  /* ---------- Súčty za mesiac ---------- */
  // mk = 'YYYY-MM'. Pohyby označené „nezapočítavať“ (off) sa vynechajú.
  function month(P, mk) {
    const s = { exp:0, ref:0, net:0, sav:0, wd:0, netSav:0, inc:0, own:0, byCat:{}, pend:0, nez:0, n:0 };
    for (const id in P.F.tx) {
      const t = P.F.tx[id], c = cls(P, id); if (c.mk !== mk) continue;
      s.n++; if (t.off) continue;
      if (c.ty === 'exp') { s.exp += t.a; s.byCat[c.cat] = (s.byCat[c.cat] || 0) + t.a; if (c.cat === NEZ) s.nez++; }
      else if (c.ty === 'ref') { s.ref += t.a; s.byCat[c.cat] = (s.byCat[c.cat] || 0) - t.a; }
      else if (c.ty === 'sav') s.sav += t.a;
      else if (c.ty === 'wd') s.wd += t.a;
      else if (c.ty === 'inc') s.inc += t.a;
      else if (c.ty === 'own') s.own += t.a;
      else if (c.ty === 'pend') s.pend++;
    }
    for (const k of ['exp', 'ref', 'sav', 'wd', 'inc', 'own']) s[k] = r2(s[k]);
    for (const k in s.byCat) s.byCat[k] = r2(s.byCat[k]);
    s.net = r2(s.exp - s.ref); s.netSav = r2(s.sav - s.wd);
    return s;
  }

  /* ---------- Otázka „je to môj účet?“ ---------- */
  // neznáme IBAN-y, kde je protistranou moje meno a ešte som na ne neodpovedal
  function askOwn(P) {
    const out = {};
    for (const id in P.F.tx) {
      const t = P.F.tx[id];
      if (!t.iban || P.acc[t.iban] || P.F.trules[t.iban] || P.F.notMine.includes(t.iban) || !isMe(P, t)) continue;
      (out[t.iban] = out[t.iban] || { iban:t.iban, name:t.shop, n:0 }).n++;
    }
    return Object.values(out);
  }

  /* ---------- Návrh textu pravidla z obchodu ---------- */
  // „SPOTIFY P2F3A1“ → „SPOTIFY“, „BILLA 113“ → „BILLA“ (koncové kódy s číslicami preč)
  function suggest(t) {
    let s = String(t.shop || '').trim().replace(/^\d*[.,]?\d+ ?[A-Z]{3}\s+(?=\S)/, '');   // „.55EUR IDS BK“ → „IDS BK“
    while (/\s\S*\d\S*$/.test(s)) s = s.replace(/\s+\S*\d\S*$/, '');
    return s.trim() || String(t.shop || '').trim();
  }

  /* ---------- Hromadné zaradenie: nezaradené výdavky zoskupené podľa obchodu ---------- */
  // Platba kartou (alebo pohyb bez účtu) → skupina podľa textu pravidla (suggest), prevod s IBAN → skupina podľa účtu.
  // Prevody, kde je len číslo účtu bez IBAN, sa nezoskupujú (nie je podľa čoho spoznať, kto to je).
  // Vráti [{ key, q | iban, name, n, sum, last }] od najčastejších.
  function groups(P) {
    const G = {};
    for (const id in P.F.tx) {
      const t = P.F.tx[id]; if (t.off || t.t !== 'D') continue;
      const c = cls(P, id); if (c.ty !== 'exp' || c.cat !== NEZ || c.catBy === 'man') continue;
      let k, g;
      if (t.iban && !t.card) { k = 'i:' + t.iban; g = { iban:t.iban, name:label(P.F, t) }; }
      else if (t.acct && !t.card) continue;
      else { const q = suggest(t); if (generic(q)) continue; k = 'q:' + nrm(q); g = { q, name:q }; }
      const o = G[k] || (G[k] = Object.assign({ key:k, n:0, sum:0, last:'' }, g));
      o.n++; o.sum += t.a; if (day(t) > o.last) o.last = day(t);
    }
    return Object.values(G).map(o => Object.assign(o, { sum:r2(o.sum) })).sort((a, b) => b.n - a.n || b.sum - a.sum || a.name.localeCompare(b.name));
  }
  // zaradí celú skupinu: pri obchode nové pravidlo, pri účte pravidlo pre IBAN (platí aj pre budúce pohyby)
  function setGroup(F, g, cat) {
    if (!cat || cat === NEZ || !F.cats.some(c => c.id === cat)) return false;
    if (g.iban) { F.trules[g.iban] = Object.assign({}, F.trules[g.iban], { ty:'exp', cat }); return true; }
    if (generic(g.q)) return false;
    return !!addRule(F, g.q, cat);
  }

  /* ---------- Návrh kategórie podľa podobných obchodov ----------
     Pri nezaradenej platbe hľadá spoločné slová s obchodmi, ktoré už majú kategóriu
     (ručne, pravidlom alebo slovníkom), napr. „PIZZERIA NAPOLI“ ~ „NAPOLI BISTRO“ (Reštaurácie).
     Je to len návrh: nič sa neukladá, kým ho používateľ nepotvrdí (potom setGroup = pravidlo).
     Všetko sa počíta lokálne z dát v zariadení. Prevody na účet (mená ľudí) sa neporovnávajú. */
  const STOP = new Set(('SRO SPOL GMBH LTD INC CORP COM WWW HTTP HTTPS THE AND FOR PRE POS NAKUP PLATBA KARTA KARTOU ONLINE SHOP STORE ' +
    'PAYPAL SUMUP GOPAY STRIPE CENTRUM CENTER CITY SLOVAKIA SLOVENSKO SLOVENSKA BRATISLAVA KOSICE NITRA ZILINA PRESOV TRNAVA ' +
    'BANSKA BYSTRICA TRENCIN MARTIN POPRAD PRAHA PRAGUE BRNO WIEN VIENNA EUR ' +
    // slová, ktoré nehovoria, aký je to obchod (spoločné pre rôzne druhy platieb)
    'APLIKACIA APLIKACE APP APPS MOBIL MOBILNY MOBILE PAYMENT PAY ORDER OBJEDNAVKA EXPRES EXPRESS SERVIS SERVICE SERVICES ' +
    'PREDAJNA PREDAJ OBCHOD PREVADZKA POBOCKA SPOLOCNOST SLUZBY GROUP HOLDING TRADE TRADING INTERNATIONAL EUROPE EU NAKUPY ' +
    'COMM ECOMM INTERNET WEB SHOPPING').split(' '));
  const toks = s => [...new Set(flat(s).trim().split(' ').filter(w => w.length >= 3 && !/\d/.test(w) && !STOP.has(w)))];
  const shopLike = t => t.t === 'D' && (t.card || !t.iban);
  // slovo zodpovedá, ak je rovnaké alebo majú spoločný začiatok aspoň 6 znakov (RESTAURANT ~ RESTAURACIA)
  const tokEq = (a, b) => { if (a === b) return true; if (a.length < 6 || b.length < 6) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; return i >= 6; };
  function simIndex(P) {
    if (P.sim) return P.sim;
    const W = {};                                            // slovo → { kategória → Set(obchody) }
    for (const id in P.F.tx) {
      const t = P.F.tx[id]; if (t.off || !shopLike(t)) continue;
      const c = cls(P, id); if (c.ty !== 'exp' || !c.cat || c.cat === NEZ || !['man', 'rule', 'dict'].includes(c.catBy)) continue;
      const nm = suggest(t);
      for (const w of toks(nm)) ((W[w] = W[w] || {})[c.cat] = W[w][c.cat] || new Set()).add(nm);
    }
    return (P.sim = W);
  }
  // vráti { cat, ex:[podobné obchody], w:[spoločné slová] } alebo null. Návrh len pri jasnej prevahe jednej kategórie.
  function similar(P, t) {
    if (!t || !shopLike(t)) return null;
    const W = simIndex(P), mine = toks(suggest(t)), sc = {}, ex = {}, ws = {};
    for (const w of mine) {
      const hit = {};                                        // kategória → obchody pre toto slovo
      for (const k in W) if (tokEq(w, k)) for (const c in W[k]) for (const nm of W[k][c]) (hit[c] = hit[c] || new Set()).add(nm);
      const cs = Object.keys(hit).filter(c => P.cats[c] && c !== NEZ); if (!cs.length) continue;
      for (const c of cs) {                                  // slovo vo viacerých kategóriách váži menej
        sc[c] = (sc[c] || 0) + Math.min(hit[c].size, 3) / cs.length;
        for (const nm of hit[c]) (ex[c] = ex[c] || new Set()).add(nm);
        (ws[c] = ws[c] || new Set()).add(w);
      }
    }
    const L = Object.entries(sc).sort((a, b) => b[1] - a[1]); if (!L.length) return null;
    const tot = L.reduce((a, x) => a + x[1], 0), [cat, best] = L[0];
    if (best < 0.75 * tot || best < 0.5) return null;
    return { cat, ex:[...ex[cat]].slice(0, 2), w:[...ws[cat]] };
  }

  /* ---------- Úpravy (vracajú nové id, ak vzniklo) ---------- */
  function addRule(F, q, cat) { q = String(q || '').trim(); if (!q) return null; const r = { id:uid('u'), q, cat }; F.rules.unshift(r); return r.id; }
  function addCat(F, name) { name = String(name || '').trim().slice(0, 40); if (!name) return null; const used = new Set(F.cats.map(c => c.h)); let h = 0; while (used.has(h) && h < 360) h += 37; const c = { id:uid('c'), name, h:h % 360 }; F.cats.splice(F.cats.length - (F.cats[F.cats.length - 1].id === NEZ ? 1 : 0), 0, c); return c.id; }
  // zmaže kategóriu: pohyby s ručnou voľbou a pravidlá s touto kategóriou sa vrátia na Nezaradené / zmažú
  function delCat(F, id) {
    if (id === NEZ) return false;
    F.cats = F.cats.filter(c => c.id !== id);
    F.rules = F.rules.filter(r => r.cat !== id);
    for (const k in F.tx) if (F.tx[k].cat === id) F.tx[k].cat = null;
    for (const k in F.trules) if (F.trules[k].cat === id) delete F.trules[k].cat;
    if (F.lim) delete F.lim[id];
    return true;
  }
  function setAcct(F, iban, name, k) {
    iban = ibanN(iban); if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(iban)) return false;
    const a = F.accts.find(x => ibanN(x.iban) === iban);
    if (a) Object.assign(a, { name, k }); else F.accts.push({ iban, name, k });
    F.notMine = F.notMine.filter(x => x !== iban);
    return true;
  }

  return { label, cleanName, SCHEMA, TYPES, TY_D, TY_C, KINDS, NEZ, nrm, ibanN, upgrade, prep, typeOf, cls, month, askOwn, isMe, suggest, addRule, addCat, delCat, setAcct, ruleCat, ruleHit, generic, dictCat, groups, setGroup, similar };
})();
if (typeof module !== 'undefined') module.exports = CAT;
