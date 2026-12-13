"use strict";
/* =====================================================================
   FINANCIE – samostatná časť appky (Výdavky | Prehľad)
   Fáza 3: import výpisu OFX (XML), uloženie pohybov, deduplikácia,
   mesačné pokrytie a súhrn po importe.
   Fáza 4: typy pohybov, kategórie, pravidlá, „Moje účty“ (fin-cat.js),
   zoznam pohybov s filtrom a úpravou, nastavenia Financií.
   Fáza 5: synchronizácia do financie.json (fin-sync.js + index.html)
   a vlastná záloha Financií do súboru.
   Fáza 6: Prehľad – kartičky, graf kategórií, kumulatívne výdavky,
   top obchody (výpočty a SVG v fin-sum.js). Príjem zo smien sa len
   číta cez stats() z index.html, planovac-m sa nemení.
   Fáza 7: trendy 12 mesiacov, kalendár výdavkov, vývoj kategórie, deň
   v týždni, pravidelné platby, prepočet výdavkov na prácu zo smien.
   Prehľadnejšie obrazovky: Prehľad má záložky Mesiac | Kategórie | Trendy,
   hore jedno hlavné číslo a vety „Čo z toho vyplýva“ (SUM.insights);
   Výdavky majú jedno číslo, riadok „Treba sa pozrieť“ a filter ako čipy.
   Fáza 8 (časť): mesačné limity na kategórie (fin-lim.js) – karta Limity
   v Prehľade (Mesiac), úprava v paneli Limity, návrh nového limitu.
   Dáta sú pod vlastným kľúčom planovac-fin (dáta smien planovac-m sa tu
   nemenia; Prehľad z nich len číta odhad zárobku cez stats()). Úložisko ST je to isté ako pri smenách, takže
   pri dočasnom prihlásení idú aj Financie len do sessionStorage.
   Používa spoločné pomôcky z index.html ($, esc, ICO, MN, UI, saveUI, ST).
   ===================================================================== */
const FIN = (() => {
  const FKEY = 'planovac-fin', SCHEMA = CAT.SCHEMA;
  const ICO_RC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>';
  const ICO_IN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>';
  const SUBS = [['vFExp', 'Výdavky', ICO_RC], ['vFSum', 'Prehľad', ICO.stat]];
  const DW = ['Ne', 'Po', 'Ut', 'St', 'Št', 'Pi', 'So'];
  let sub = UI.fin === 1 ? 1 : 0, drawn = false, last = null;

  /* ---------- Dáta ---------- */
  // { schema:2, tx:{ id:{d,pd,tm,t:'D'|'C',a,cur,fa,fcur,shop,memo,iban,acct,card,at,
  //                       ručne: cat, ty, rtx (nákup, ku ktorému patrí vrátenie), note, off (nezapočítavať)} },
  //   imp:[{from,to,at,n,dup,est}], cats:[{id,name,h}], rules:[{id,q,cat}], accts:[{iban,name,k:'sav'|'inv'|'cur'}],
  //   trules:{ IBAN:{ty,cat} }, notMine:[IBAN], me:'meno', nick:{ IBAN:'prezývka' }, lim:{ kategória:{a,no} } }
  // Schéma 1 → 2: len pribudnú cats, rules, accts, trules, notMine, me (pohyby sa nemenia). 2 → 3: pribudne lim.
  let F, broken = false;
  function norm(o) {
    const n = { schema:SCHEMA, tx:{}, imp:[] };
    if (!o || typeof o !== 'object') return FSYNC.init(CAT.upgrade(n));
    Object.assign(n, o);                                 // neznáme polia (z budúcich verzií) sa zachovajú
    n.schema = Math.max(SCHEMA, +o.schema || 0);
    if (!o.tx || typeof o.tx !== 'object' || Array.isArray(o.tx)) n.tx = {};
    if (!Array.isArray(o.imp)) n.imp = [];
    return FSYNC.init(CAT.upgrade(n));
  }
  try { F = norm(JSON.parse(ST.getItem(FKEY) || 'null')); } catch (e) { F = norm(null); broken = true; }
  // snímka položiek pre synchronizáciu: pri uložení sa zmeneným položkám zapíše čas zmeny (F.mod)
  let snap = FSYNC.keyMap(F);
  const write = () => { try { ST.setItem(FKEY, JSON.stringify(F)); return true; } catch (e) { alert('Uloženie Financií zlyhalo (asi je plné úložisko).'); return false; } };
  function persist() {
    if (broken) { alert('Uložené dáta Financií sa nedajú prečítať, preto ich neprepisujem. Daj mi vedieť.'); return false; }
    const r = FSYNC.stamp(F, snap, Date.now()); snap = r.snap;
    if (!write()) return false;
    if (r.ch && typeof finChanged === 'function') finChanged();
    return true;
  }

  /* ---------- Pomôcky ---------- */
  const eur = n => n.toLocaleString('sk-SK', { style:'currency', currency:'EUR', minimumFractionDigits:2, maximumFractionDigits:2 });
  const money = (n, c) => c === 'EUR' ? eur(n) : n.toLocaleString('sk-SK', { minimumFractionDigits:2, maximumFractionDigits:2 }) + ' ' + c;
  const dmy = (s, year) => { const [y, m, d] = s.split('-'); return `${+d}. ${+m}.` + (year ? ` ${y}` : ''); };
  const txDay = t => t.pd || t.d;                        // v prehľadoch platí dátum platby, ak existuje
  const all = () => Object.entries(F.tx);
  let vy, vm;                                            // zobrazený mesiac
  function initMonth() {
    let mx = ''; for (const [, t] of all()) if (txDay(t) > mx) mx = txDay(t);
    const d = mx ? new Date(+mx.slice(0, 4), +mx.slice(5, 7) - 1, 1) : new Date();
    vy = d.getFullYear(); vm = d.getMonth();
  }
  initMonth();

  /* ---------- Import ---------- */
  const fi = document.createElement('input');
  fi.type = 'file'; fi.accept = '.xml,.ofx,text/xml,application/xml,application/x-ofx'; fi.style.display = 'none';
  document.body.appendChild(fi);
  fi.onchange = async () => {
    const f = fi.files[0]; fi.value = ''; if (!f) return;
    try {
      const p = OFX.parse(OFX.decode(await f.arrayBuffer()));
      const r = OFX.merge(F, p, Date.now());
      if (!persist()) { F = norm(JSON.parse(ST.getItem(FKEY) || 'null')); snap = FSYNC.keyMap(F); return; }
      last = r; re();
      const ms = Object.keys(r.months).sort(), mk = ms.length ? ms[ms.length - 1] : r.to.slice(0, 7);
      vy = +mk.slice(0, 4); vm = +mk.slice(5, 7) - 1;
      drawExp(); drawSum(); $('vFExp').scrollTo({ top:0 });
    } catch (e) { alert('Import zlyhal: ' + (e.message || e)); }
  };

  /* ---------- Výdavky ---------- */
  const abar = `<div class="appn"><i>${ICO.wal}</i>Financie</div>`;   // názov appky hore (späť na Úvod vedie tlačidlo vedľa lišty)
  const empty = (ico, t, s, extra) => `<div class="card fempty">${ico}<b>${t}</b><span>${s}</span>${extra || ''}</div>`;
  // režim „iba Financie“ (FINONLY z index.html): príjem sa berie z pohybov typu „Príjem“ vo výpise, nie zo smien
  const FO = typeof FINONLY !== 'undefined' && FINONLY;
  if (FO) CAT.TYPES.inc = 'Príjem (výplata)';
  const TY = CAT.TYPES, NEZ = CAT.NEZ;
  let P = CAT.prep(F);
  const re = () => { P = CAT.prep(F); };
  const save = () => { const ok = persist(); re(); return ok; };
  const catOf = id => P.cats[id] || P.cats[NEZ];
  const sq = id => { const c = catOf(id); return c && c.h >= 0 ? `<span class="sq" style="--h:${c.h}"></span>` : '<span class="sq gray"></span>'; };
  const mkey = () => `${vy}-${String(vm + 1).padStart(2, '0')}`;
  const cnt = (n, a, b, c) => `${n} ${n === 1 ? a : n > 1 && n < 5 ? b : c}`;
  let flt = { q:'', c:'' };

  function covCard() {
    const c = OFX.month(F.imp, vy, vm), M = vm + 1;
    const dd = ([a, b]) => a === b ? `${a}. ${M}.` : `${a}.–${b}. ${M}.`;
    let cls = 'ok', t, s = '';
    if (c.st === 'full') { t = 'Úplný mesiac'; s = 'Výpis pokrýva všetky dni.'; }
    else if (c.st === 'wait') {
      cls = 'wait'; t = 'Takmer úplný mesiac';
      s = `Všetky dni sú pokryté, ale platby kartou z konca mesiaca sa môžu zaúčtovať až o 1–2 dni. Úplný bude po importe výpisu aspoň do ${dmy(c.need, true)}.`;
    }
    else if (c.st === 'part') { cls = 'wait'; t = `Neúplný mesiac: údaje do ${c.to}. ${M}.`; s = `Na doplnenie stiahni výpis od ${c.to + 1}. ${M}.`; }
    else if (c.st === 'gap') { cls = 'bad'; t = 'Medzera vo výpisoch'; s = 'Chýbajú dni ' + c.miss.map(dd).join(', ') + '. Stiahni výpis za tieto dni.'; }
    else { cls = 'bad'; t = 'Za tento mesiac nie je importovaný výpis'; }
    return `<div class="card fcov ${cls}"><i></i><div><b>${t}</b>${s ? `<span>${s}</span>` : ''}</div></div>`;
  }

  function resCard() {
    if (!last) return '';
    const r = last, ms = Object.keys(r.months).sort();
    let nez = 0, pend = 0;
    for (const id of r.ids) { const c = CAT.cls(P, id); if (!c) continue; if (c.ty === 'pend') pend++; else if (c.ty === 'exp' && c.cat === NEZ) nez++; }
    const row = (l, v, c) => `<div${c ? ` class="${c}"` : ''}><span>${l}</span><span>${v}</span></div>`;
    return `<div class="card fres"><div class="frh"><b>Import hotový</b><button class="lnk" id="fresx">Zavrieť</button></div>
      <div class="lines">
        ${row('Obdobie výpisu', `${dmy(r.from)} – ${dmy(r.to, true)}`)}
        ${row('Nové pohyby', r.n, 'tot')}
        ${row('Preskočené duplicity', r.dup)}
        ${row('Nezaradené výdavky', nez)}
        ${row('Čaká na rozhodnutie', pend, pend ? 'minus' : '')}
        ${r.bad ? row('Nečitateľné pohyby (vynechané)', r.bad, 'minus') : ''}
        ${ms.map(mk => row(`${MN[+mk.slice(5) - 1]} ${mk.slice(0, 4)}`, r.months[mk] + ' nových')).join('')}
      </div>
      ${r.est ? '<div class="note">Výpis neobsahoval obdobie (DTSTART/DTEND), pokrytie som odhadol z dátumov pohybov.</div>' : ''}
      ${pend ? '<div class="note">Prichádzajúce platby od cudzích ľudí appka nezaraďuje sama. Rozhodni o nich nižšie.</div>' : ''}${nez ? zarBtn() : ''}</div>`;
  }

  // „Je tento účet tvoj?“ – neznámy IBAN, kde je protistranou tvoje meno
  function ownCard() {
    const L = CAT.askOwn(P); if (!L.length) return '';
    return L.map(o => `<div class="card fask"><b>Je účet ${esc(o.iban)} tvoj?</b>
      <span>Protistrana je „${esc(o.name)}“ (${cnt(o.n, 'pohyb', 'pohyby', 'pohybov')}). Ak je to tvoj účet, pohyby sa nebudú rátať ako výdavky ani príjmy.</span>
      <div class="dchips">${Object.entries(CAT.KINDS).map(([k, n]) => `<button class="chip gray" data-own="${esc(o.iban)}" data-k="${k}">${n}</button>`).join('')}
      <button class="chip gray" data-own="${esc(o.iban)}" data-k="no">Nie je môj</button></div></div>`).join('');
  }

  // prichádzajúce platby, ktoré čakajú na rozhodnutie (zo všetkých mesiacov)
  function pendCard() {
    const L = all().filter(([id, t]) => !t.off && CAT.cls(P, id).ty === 'pend').sort((a, b) => txDay(b[1]).localeCompare(txDay(a[1])));
    if (!L.length) return '';
    return `<div class="sec">Čaká na rozhodnutie (${L.length})</div><div class="list">${L.map(([id, t]) => `<div class="fpd">
      <div class="fpt" data-open="${id}" style="cursor:pointer"><span>${esc(CAT.label(F, t))}${t.iban && !F.nick[t.iban] ? ' <small class="mut">· ťukni a pomenuj</small>' : ''}</span><span>+${money(t.a, t.cur)}</span></div>
      <div class="s">${esc([dmy(txDay(t), true), OFX.nocard(t.memo)].filter(Boolean).join(' · '))}</div>
      <div class="dchips"><button class="chip gray" data-pd="${id}" data-ty="ref">Vrátenie za nákup</button><button class="chip gray" data-pd="${id}" data-ty="inc">Iný príjem</button><button class="chip gray" data-pd="${id}" data-ty="ign">Ignorovať</button></div>
    </div>`).join('')}</div>`;
  }

  // hlavné číslo Výdavkov: koľko som minul, ostatné typy len drobným písmom
  function spentCard(n) {
    const s = CAT.month(P, mkey()), x = [];
    if (s.netSav) x.push(`odložené ${eur(s.netSav)}`);
    if (s.ref) x.push(`odpočítané vrátenia ${eur(s.ref)}`);
    if (s.wd) x.push(`výbery zo sporenia ${eur(s.wd)}`);
    if (s.inc) x.push(`ostatné príjmy +${eur(s.inc)}`);
    if (s.own) x.push(`vlastné prevody ${eur(s.own)} (nerátajú sa)`);
    const ok = OFX.month(F.imp, vy, vm).st === 'full';
    return `<div class="card fbig fmz">${edges}<div class="k">Minuté</div><div class="v">${eur(s.net)}</div>
      <div class="s">${cnt(n, 'pohyb', 'pohyby', 'pohybov')}${ok ? ' · <span class="fok">celý mesiac</span>' : ''}</div>${x.length ? `<div class="s2">${esc(x.join(' · '))}</div>` : ''}</div>`;
  }

  // tlačidlo na hromadné zaradenie (všetky mesiace naraz)
  function zarBtn() {
    const g = CAT.groups(P); if (!g.length) return '';
    return `<button class="btn blue fzarb" data-fzar>Zaradiť podľa obchodu (${cnt(g.length, 'obchod', 'obchody', 'obchodov')})</button>`;
  }
  // obrazovka „Zaradiť“: nezaradené výdavky zo všetkých mesiacov zoskupené podľa obchodu / účtu
  let zarL = [];
  function drawZar() {
    zarL = CAT.groups(P);
    const opts = F.cats.filter(c => c.id !== NEZ).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    const n = zarL.reduce((a, g) => a + g.n, 0);
    $('fzar').innerHTML = `<div class="ptop"><button class="back" data-back>${ICO.l}Výdavky</button></div>
      <div class="ph"><h1>Zaradiť podľa obchodu</h1></div>
      ${zarL.length ? `<p class="note">${cnt(n, 'nezaradená platba', 'nezaradené platby', 'nezaradených platieb')} zo všetkých mesiacov, zoskupené podľa obchodu. Keď obchodu vyberieš kategóriu, zaradia sa všetky jeho platby aj tie, ktoré prídu v ďalších výpisoch. Uloží sa ako pravidlo, ktoré zmeníš alebo zmažeš v Nastaveniach Financií.</p>
      <div class="list">${zarL.map((g, i) => `<div class="fzr"><div class="f"><div class="nm">${esc(g.name)}</div>
        <div class="s">${cnt(g.n, 'platba', 'platby', 'platieb')} · ${eur(g.sum)} · naposledy ${dmy(g.last, true)}${g.iban ? ' · prevod na účet …' + esc(g.iban.slice(-4)) : ''}</div></div>
        <select class="inp" data-zg="${i}" aria-label="Kategória pre ${esc(g.name)}"><option value="">Kategória…</option>${opts}</select>${sugBox(g.q ? CAT.similar(P, { t:'D', card:1, shop:g.q }) : null, `data-zs="${i}"`)}</div>`).join('')}</div>`
      : `<div class="card fempty"><b>Všetko je zaradené</b><span>Nezaradené ostali len prevody, pri ktorých je iba číslo účtu. Tie zaradíš v detaile pohybu.</span></div>`}`;
  }
  // návrh kategórie podľa podobných obchodov: jedno ťuknutie ho potvrdí (uloží pravidlo), dovtedy sa nič neukladá
  const sugBox = (sg, attr) => sg && P.cats[sg.cat] ? `<div class="fsug"><button class="chip" ${attr} data-cat="${sg.cat}" style="--h:${P.cats[sg.cat].h}">✓ ${esc(P.cats[sg.cat].name)}</button>
    <span>Návrh: podobné ako ${sg.ex.map(esc).join(', ')}</span></div>` : '';
  // jeden riadok „Treba sa pozrieť“: pokrytie výpisu, nové účty, čakajúce platby, nezaradené výdavky
  let todoOpen = false;
  function todoCard() {
    const c = OFX.month(F.imp, vy, vm), own = CAT.askOwn(P).length, s = CAT.month(P, mkey());
    const pend = all().filter(([id, t]) => !t.off && CAT.cls(P, id).ty === 'pend').length, nez = s.nez, n = own + pend + nez;
    const covBad = c.st !== 'full' && c.st !== 'none';
    if (!n && !covBad) return '';
    const parts = [];
    if (pend) parts.push(cnt(pend, 'platba od ľudí', 'platby od ľudí', 'platieb od ľudí'));
    if (nez) parts.push(cnt(nez, 'nezaradený výdavok', 'nezaradené výdavky', 'nezaradených výdavkov'));
    if (own) parts.push(cnt(own, 'neznámy účet', 'neznáme účty', 'neznámych účtov'));
    if (covBad) parts.push(c.st === 'gap' ? 'chýbajú dni vo výpise' : c.st === 'part' ? `výpis len do ${c.to}. ${vm + 1}.` : 'mesiac ešte nie je úplný');
    const t = n ? `Treba sa pozrieť na ${cnt(n, 'vec', 'veci', 'vecí')}` : 'Výpis za mesiac nie je úplný';
    return `<details class="card ftodo${c.st === 'gap' ? ' bad' : ''}"${todoOpen ? ' open' : ''}><summary><i></i><span class="t">${t}<span>${esc(parts.join(', '))}</span></span>${ICO.r}</summary>
      <div class="ftb">${covBad ? covCard() : ''}${ownCard()}${pendCard()}${nez ? `<button class="lnk" data-fflt="c:${NEZ}">Ukázať ${cnt(nez, 'nezaradený výdavok', 'nezaradené výdavky', 'nezaradených výdavkov')}</button>` : ''}${zarBtn()}</div></details>`;
  }

  // filter ako posuvné čipy: kategórie a typy, ktoré sa v mesiaci vyskytujú
  function chips() {
    const mk = mkey(), s = CAT.month(P, mk), ty = {};
    for (const [id, t] of all()) { const c = CAT.cls(P, id); if (c.mk === mk || txDay(t).slice(0, 7) === mk) ty[c.ty] = 1; }
    const L = [['', 'Všetko', null]];
    if (ty.pend) L.push(['t:pend', TY.pend, null]);
    for (const c of F.cats.filter(c => s.byCat[c.id] > 0).sort((a, b) => s.byCat[b.id] - s.byCat[a.id])) L.push(['c:' + c.id, c.name, c.id]);
    for (const k of ['sav', 'wd', 'inc', 'ref', 'own', 'ign']) if (ty[k]) L.push(['t:' + k, TY[k], null]);
    if (flt.c && !L.some(x => x[0] === flt.c)) L.push([flt.c, flt.c[0] === 'c' ? catOf(flt.c.slice(2)).name : TY[flt.c.slice(2)] || flt.c, flt.c[0] === 'c' ? flt.c.slice(2) : null]);
    return `<div class="fchips" id="fchips">${L.map(([v, l, cid]) => `<button class="chip gray${flt.c === v ? ' fon' : ''}" data-fflt="${esc(v)}">${cid ? sq(cid) : ''}${esc(l)}</button>`).join('')}</div>`;
  }

  function drawList() {
    const mk = mkey(), q = CAT.nrm(flt.q);
    let list = all().filter(([id, t]) => CAT.cls(P, id).mk === mk || txDay(t).slice(0, 7) === mk);
    if (flt.c) list = list.filter(([id]) => { const c = CAT.cls(P, id); return flt.c[0] === 't' ? c.ty === flt.c.slice(2) : (c.ty === 'exp' || c.ty === 'ref') && c.cat === flt.c.slice(2); });
    if (q) list = list.filter(([, t]) => CAT.nrm([t.shop, CAT.label(F, t), t.memo, t.note].join(' ')).includes(q));
    list.sort((a, b) => (txDay(b[1]) + (b[1].tm || '')).localeCompare(txDay(a[1]) + (a[1].tm || '')));
    // súčet výdavkov dňa (len výdavky − vrátenia zo zobrazených pohybov)
    const dsum = {};
    for (const [id, t] of list) { const c = CAT.cls(P, id); if (t.off) continue; if (c.ty === 'exp') dsum[txDay(t)] = (dsum[txDay(t)] || 0) + t.a; else if (c.ty === 'ref') dsum[txDay(t)] = (dsum[txDay(t)] || 0) - t.a; }
    let h = '', day = '', rows = '';
    if (flt.c && flt.c[0] === 'c') { const v = CAT.month(P, mk).byCat[flt.c.slice(2)]; if (v) h += `<div class="note">${esc(catOf(flt.c.slice(2)).name)}: spolu ${eur(v)} v tomto mesiaci</div>`; }
    if (flt.c === 'c:' + NEZ) h += zarBtn();
    const flush = () => { if (rows) h += `<div class="list">${rows}</div>`; rows = ''; };
    for (const [id, t] of list) {
      const d = txDay(t), c = CAT.cls(P, id);
      if (d !== day) {
        flush(); day = d; const w = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay(), ds = Math.round((dsum[d] || 0) * 100) / 100;
        h += `<div class="sec fday"><span>${DW[w]} ${dmy(d)}${d.slice(0, 7) !== mk ? ' ' + d.slice(0, 4) : ''}</span>${ds > 0 ? `<span>−${eur(ds)}</span>` : ''}</div>`;
      }
      const isC = c.ty === 'exp' || c.ty === 'ref';
      const lab = isC ? (c.ty === 'ref' ? `<span class="ty">Vrátenie</span> · ` : '') + esc(catOf(c.cat).name) : `<span class="ty${c.ty === 'pend' ? ' pend' : ''}">${TY[c.ty]}</span>`;
      const s = [t.note, OFX.nocard(t.memo), t.tm, t.fcur ? money(t.fa, t.fcur) : '', t.pd && t.pd !== t.d ? 'zaúčt. ' + dmy(t.d) : ''].filter(Boolean).map(esc);
      const nc = !(c.ty === 'exp' || c.ty === 'ref' || c.ty === 'pend');
      rows += `<button class="li ftx${nc ? ' nc' : ''}${t.off ? ' off' : ''}" data-id="${id}">${isC ? sq(c.cat) : '<span class="sq gray"></span>'}<div class="f"><div class="nm">${esc(CAT.label(F, t))}</div><div class="s">${[lab, ...s].join(' · ')}</div></div>
        <div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</div></button>`;
    }
    flush();
    if (!list.length) h = `<div class="note" style="text-align:center;margin:14px 4px">${flt.q || flt.c ? 'Nič sa nenašlo.' : 'V tomto mesiaci nie sú žiadne pohyby.'}</div>`;
    $('flist').innerHTML = h;
  }

  // potiahnutie po hlavičke mesiaca a po hornej karte (.fmz) prepína mesiac, inde Výdavky ↔ Prehľad
  const monthHd = exp => abar + `<div class="hd c fmz"><h1>${MN[vm]} <small>${vy}</small></h1>${exp
      ? `<div class="fhb"><button class="gb" data-fimp aria-label="Import výpisu">${ICO_IN}</button><button class="gb" data-fset aria-label="Nastavenia Financií">${ICO.set}</button></div>`
      : `<div class="mp"><button class="gb" data-fmv="-1" aria-label="Predchádzajúci mesiac">${ICO.l}</button><button class="gb" data-fmv="1" aria-label="Ďalší mesiac">${ICO.r}</button></div>`}</div>`;
  const edges = `<button class="fedge l" data-fmv="-1" aria-label="Predchádzajúci mesiac">${ICO.l}</button><button class="fedge r" data-fmv="1" aria-label="Ďalší mesiac">${ICO.r}</button>`;
  function drawExp() {
    const mk = mkey();
    const list = all().filter(([, t]) => txDay(t).slice(0, 7) === mk);
    let h = monthHd(true);
    if (!all().length) {
      $('fexp').innerHTML = h + resCard() + empty(ICO_RC, 'Zatiaľ tu nie sú žiadne pohyby',
        'Stiahni z Tatra banky export pohybov vo formáte XML (OFX) a načítaj ho sem. Súbor sa spracuje len v tomto zariadení.',
        `<button class="btn blue fimp" data-fimp>${ICO_IN}Importovať výpis</button>`)
        + `<button class="lnk" data-fset style="align-self:center">Nastavenia Financií</button>`;
      return;
    }
    h += resCard();
    h += list.length ? spentCard(list.length) : `<div class="card fcov bad fmz">${edges}<i></i><div><b>V tomto mesiaci nie sú žiadne pohyby</b>${OFX.month(F.imp, vy, vm).st === 'none' ? '<span>Za tento mesiac nie je importovaný výpis.</span>' : ''}</div></div>`;
    h += todoCard();
    h += `<input class="inp" id="fq" type="search" placeholder="Hľadať obchod alebo popis" value="${esc(flt.q)}" autocomplete="off">` + chips();
    h += `<div class="stack" id="flist"></div>`;
    h += `<button class="lnk fdel" id="fdel">Vymazať všetky importované pohyby</button>`;
    $('fexp').innerHTML = h;
    const fc = $('fchips').querySelector('.fon'); if (fc && fc.offsetLeft > $('fchips').clientWidth - 40) $('fchips').scrollLeft = fc.offsetLeft - 16;
    drawList();
  }
  function redraw() { re(); const y = $('vFExp').scrollTop, ys = $('vFSum').scrollTop; drawExp(); drawSum(); $('vFExp').scrollTop = y; $('vFSum').scrollTop = ys; if (txId && openSh === 'sFTx') drawTx(); if (pushOpen === 'pFSet') drawSet(); if (pushOpen === 'pFZar') drawZar(); if (pushOpen === 'pFLim') drawLim(); }

  /* ---------- Prehľad: záložky Mesiac | Kategórie | Trendy ---------- */
  // príjem zo smien za mesiac: to isté číslo ako v Prehľade smien (čistý odhad, bez daní hrubý),
  // dáta smien sa len čítajú cez stats() z index.html, nič sa v nich nemení
  function smInc(y, m) {
    if (FO) { const v = SUM.totals(P, `${y}-${String(m + 1).padStart(2, '0')}`).inc; return v > 0 ? { v, vyp:true, net:true, tips:0 } : null; }
    if (typeof stats !== 'function' || typeof S === 'undefined') return null;
    const R = stats(y, m); if (!S.cats.some(c => R.P[c.id] && R.P[c.id].d)) return null;
    return { v:Math.round((S.tax.on ? R.net : R.earn) * 100) / 100, net:!!S.tax.on, tips:R.tips };
  }
  // súhrn aktuálneho mesiaca pre widget na Úvode (len čítanie)
  function widget() {
    if (!all().length) return null;
    const n = new Date(), y = n.getFullYear(), m = n.getMonth(), mk = `${y}-${String(m + 1).padStart(2, '0')}`;
    if (OFX.month(F.imp, y, m).st === 'none') return { none:true };
    const s = SUM.totals(P, mk), I = smInc(y, m);
    const top = Object.entries(s.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1])[0];
    return { spent:s.net, left:I ? Math.round((I.v - s.net) * 100) / 100 : null, top:top ? catOf(top[0]).name : '' };
  }
  let ptab = 0, selDay = null;
  const PTABS = ['Mesiac', 'Kategórie', 'Trendy'];
  const MS = ['jan', 'feb', 'mar', 'apr', 'máj', 'jún', 'júl', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const DWS = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];
  const eur0 = v => Math.round(v).toLocaleString('sk-SK') + ' €';
  const r2 = n => Math.round(n * 100) / 100;
  const ins = (k, ic, t, s, go) => `<button class="fin1"${go ? ` data-fins="${go}"` : ''}><span class="fic ${k}">${ic}</span><span class="t"><b>${esc(t)}</b><span>${esc(s)}</span></span>${go ? `<span class="ch">${ICO.r}</span>` : ''}</button>`;
  // hlavná práca mesiaca (najviac odpracovaných dní) a jej sadzba zo smien – len čítanie
  function mainJob(y, m) {
    if (FO || typeof stats !== 'function' || typeof S === 'undefined' || typeof cv !== 'function') return null;
    const R = stats(y, m), mk = mkey(); let best = null;
    for (const c of S.cats) { const p = R.P[c.id], v = cv(c, mk); if (c.work && p && p.d && v.rate > 0 && (!best || p.d > best.d)) best = { d:p.d, name:c.name, h:c.h, pay:c.pay, rate:v.rate }; }
    return best;
  }
  // mesiace, ktoré idú do priemeru kategórií: 3 predošlé s úplným výpisom
  const okMonth = x => ['full', 'wait'].includes(OFX.month(F.imp, +x.slice(0, 4), +x.slice(5) - 1).st);
  function histMks(mk) { return SUM.lastMks(SUM.prevMk(mk), 3).filter(okMonth); }

  /* --- Limity na kategórie (fin-lim.js) --- */
  function limCard(X) {
    if (X.cov.st === 'none') return '';
    const R = LIM.rows(P, X.s, { upTo:X.upTo, n:X.n, full:X.full }); if (!R.length) return '';
    const G = LIM.suggest(P, X.mk, okMonth), M = vm + 1;
    let h = `<div class="fh2 flh"><span>Limity</span><button class="lnk" data-flim>Upraviť</button></div>
      <p class="fsub">${X.full ? 'Ako dopadol mesiac.' : 'Každý mesiac začína nanovo.'} Ťukni a uvidíš pohyby.</p><div class="card list">`;
    for (const r of R) {
      let d, c = '', d2 = '';
      if (r.st === 'over') { d = r.spent > r.a ? `Limit prekročený o ${eur(r.spent - r.a)}.` : 'Limit je vyčerpaný.'; c = 'up'; }
      else if (X.full) { d = `Mesiac skončil v limite, zostalo ${eur0(r.left)}.`; c = 'dn'; }
      else if (r.st === 'warn') { d = `Pozor, ${Math.floor(r.pct)} % limitu. Zostáva ${eur0(r.left)}.`; c = 'wr'; }
      else d = `Zostáva ${eur0(r.left)} (${Math.round(r.pct)} %).`;
      if (!X.full && r.st !== 'over') {
        if (r.hit) { d2 = `Týmto tempom limit minieš okolo ${r.hit}. ${M}. (za celý mesiac asi ${eur0(r.end)}).`; if (c !== 'wr') c = 'wr'; }
        else if (r.end != null) d2 = `Týmto tempom skončíš okolo ${eur0(r.end)}, v limite.`;
        if (r.perDay) d2 += `${d2 ? ' ' : ''}Do konca mesiaca môžeš míňať asi ${eur(r.perDay)} denne.`;
      }
      h += `<button class="fcb" data-fgo="c:${esc(r.cat)}"><div class="top">${sq(r.cat)}<span class="f">${esc(catOf(r.cat).name)}</span><span class="a">${eur0(r.spent)} <small class="mut">z ${eur0(r.a)}</small></span></div>
        <div class="tr flt"><i class="${r.st}" style="width:${Math.min(100, r.pct).toFixed(1)}%"></i><b></b></div><div class="d ${c}">${esc(d)}</div>${d2 ? `<div class="d2">${esc(d2)}</div>` : ''}</button>`;
    }
    for (const g of G) {
      const ms = g.ms.map(x => MS[+x.slice(5) - 1]).join(', ');
      h += `<div class="flsg"><b>${esc(catOf(g.cat).name)}: 3 mesiace po sebe nad limitom</b><span>V mesiacoch ${ms} to bolo v priemere ${eur0(g.avg)} pri limite ${eur0(g.a)}. Možno je limit nastavený príliš nízko.</span>
        <div class="bt"><button class="btn blue" data-flset="${esc(g.cat)}:${g.nw}">Zvýšiť na ${eur0(g.nw)}</button><button class="btn" data-flno="${esc(g.cat)}:${g.ms[2]}">Nechať ${eur0(g.a)}</button></div></div>`;
    }
    return h + `</div>`;
  }
  // spoločné údaje pre všetky záložky
  function ctx() {
    const mk = mkey(), pk = SUM.prevMk(mk), py = +pk.slice(0, 4), pm = +pk.slice(5, 7) - 1, n = SUM.dim(mk);
    const cov = OFX.month(F.imp, vy, vm), s = SUM.totals(P, mk), I = smInc(vy, vm);
    const covP = OFX.month(F.imp, py, pm), hasP = covP.st !== 'none';
    const upTo = cov.st === 'part' || cov.st === 'gap' ? cov.to : cov.st !== 'none' ? n : 0;
    const cats = Object.entries(s.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);
    const H = histMks(mk), A = H.length ? SUM.catAvg(P, H) : null;
    return { mk, pk, pm, n, cov, s, I, hasP, upTo, cats, A, full:cov.st === 'full' || cov.st === 'wait' };
  }
  function drawSum() {
    if (!all().length) {
      $('fsum').innerHTML = abar + `<div class="hd"><h1>Prehľad</h1></div>` + empty(ICO.stat, 'Zatiaľ nie je čo zobraziť', 'Grafy a štatistiky sa ukážu po importe výpisu vo Výdavkoch.');
      return;
    }
    const X = ctx();
    let h = monthHd(false) + `<div class="seg fseg">${PTABS.map((l, i) => `<button data-ptab="${i}"${i === ptab ? ' class="on"' : ''}>${l}</button>`).join('')}</div>`;
    h += `<div class="stack" id="fpb">${[tabMonth, tabCats, tabTrend][ptab](X)}</div>`;
    $('fsum').innerHTML = h;
    const hc = ptab === 0 && $('fpb').querySelector('.fhero'); if (hc) hc.classList.add('fmz');   // v záložke Mesiac aj horná karta
  }
  // upozornenie, že čísla ešte nie sú presné (neúplný výpis, nezaradené, čakajúce)
  function statLine(X) {
    const w = [], c = X.cov;
    if (c.st === 'part') w.push(`výpis je zatiaľ do ${c.to}. ${vm + 1}.`); else if (c.st === 'gap') w.push('vo výpisoch chýbajú dni'); else if (c.st === 'wait') w.push('platby z konca mesiaca sa ešte môžu doplniť');
    if (X.s.pend) w.push(cnt(X.s.pend, 'platba čaká', 'platby čakajú', 'platieb čaká') + ' na rozhodnutie');
    if (X.s.nez) w.push(cnt(X.s.nez, 'výdavok je nezaradený', 'výdavky sú nezaradené', 'výdavkov je nezaradených'));
    if (!w.length) return '';
    const go = X.s.pend ? 't:pend' : X.s.nez ? 'c:' + NEZ : '';
    return `<div class="fstat${c.st === 'gap' ? ' bad' : ''}"><i></i><span>${w.join(', ').replace(/^./, m => m.toUpperCase())}.${go ? ` <button class="lnk" data-fgo="${go}">Zaradiť</button>` : ''}</span></div>`;
  }

  /* --- Mesiac --- */
  function tabMonth(X) {
    const { s, I, cov, mk } = X, has = cov.st !== 'none';
    let h = '';
    if (has && I) {
      // zostatok = príjem − výdavky; sporenie nie je výdavok, ukazuje sa zvlášť
      const bal = r2(I.v - s.net), neg = bal < 0, sofar = !X.full ? 'zatiaľ ' : '', sv = s.netSav;
      h += `<div class="card fhero"><div class="k">${I.vyp ? (neg ? 'Výdavky sú vyššie ako príjem' : sofar ? 'Zatiaľ zostalo z príjmu' : 'Zostalo z príjmu') : neg ? 'Minul si viac, ako si zarobil' : sofar ? 'Zatiaľ ti zostalo' : 'Zostalo ti'}</div>
        <div class="v ${neg ? 'neg' : 'pos'}">${eur(bal)}</div>
        <div class="s">${I.vyp ? `Príjem z výpisu <b>${eur0(I.v)}</b> − minuté <b>${eur0(s.net)}</b>.`
          : `Zo smien si ${sofar}zarobil <b>${eur0(I.v)}</b>${I.net ? ' (čistý odhad)' : ' (hrubý, bez odvodov)'} − minul <b>${eur0(s.net)}</b>.`}
          ${sv > 0 ? `<br>Na sporenie si ${sofar}odložil <b>${eur0(sv)}</b>${sv > bal ? `, viac ako ${neg ? 'ti zostalo' : 'tento zostatok'}. Rozdiel išiel z peňazí z predošlých mesiacov` : ''}.`
          : sv < 0 ? `<br>Zo sporenia si ${sofar}vybral <b>${eur0(-sv)}</b>.` : ''}</div>`;
      if (I.v > 0 && s.net >= 0 && !neg) {
        const p = v => (v / I.v * 100), fr = r2(bal - Math.max(0, sv));
        h += fr >= 0 && sv > 0
          ? `<div class="fsplit"><i class="e" style="width:${p(s.net).toFixed(1)}%"></i><i class="v" style="width:${p(sv).toFixed(1)}%"></i><i class="z" style="width:${p(fr).toFixed(1)}%"></i></div>
          <div class="fsplitl"><span><i class="e"></i>Minuté ${Math.round(p(s.net))} %</span><span><i class="v"></i>Odložené ${Math.round(p(sv))} %</span><span><i class="z"></i>Voľné ${Math.round(p(fr))} %</span></div>`
          : `<div class="fsplit"><i class="e" style="width:${p(s.net).toFixed(1)}%"></i><i class="z" style="width:${p(bal).toFixed(1)}%"></i></div>
          <div class="fsplitl"><span><i class="e"></i>Minuté ${Math.round(p(s.net))} %</span><span><i class="z"></i>Zostalo ${Math.round(p(bal))} %</span></div>`;
      }
      h += `</div>`;
    } else if (has) {
      h += `<div class="card fhero"><div class="k">Minuté</div><div class="v">${eur(s.net)}</div><div class="s">${s.netSav ? `Odložené <b>${eur0(s.netSav)}</b>. ` : ''}${FO ? 'V tomto mesiaci zatiaľ nie je žiadny príjem (pohyb typu Príjem), preto zostatok nepočítam.' : 'Za tento mesiac nie sú v Smenách žiadne smeny, preto zostatok nepočítam.'}</div></div>`;
    } else {
      h += `<div class="card fhero"><div class="k">Za tento mesiac nie je výpis</div><div class="v">${I ? eur(I.v) : '—'}</div><div class="s">${I ? `Toľko si ${I.net ? 'podľa odhadu čisto ' : ''}zarobil zo smien. Výdavky uvidíš po importe výpisu.` : 'Importuj výpis vo Výdavkoch.'}</div></div>`;
      return h + statLine(X);
    }
    const ex = [];
    if (s.inc && !FO) ex.push(`ostatné príjmy +${eur(s.inc)} (nie sú v príjme)`);
    if (I && I.tips) ex.push(`tringelty +${eur(I.tips)} (nie sú v príjme)`);
    if (ex.length) h += `<p class="note">${ex.join(' · ').replace(/^./, m => m.toUpperCase())}</p>`;
    h += statLine(X) + limCard(X);

    // vety „Čo z toho vyplýva“
    const a = SUM.cum(P, mk), b = X.hasP ? SUM.cum(P, X.pk) : [];
    const J = mainJob(vy, vm), dd = SUM.daily(P, mk);
    let top = null; dd.forEach((v, i) => { if (v > 0 && (!top || v > top.a)) top = { d:i + 1, a:v }; });
    if (top) { const L = SUM.dayTx(P, `${mk}-${String(top.d).padStart(2, '0')}`), t0 = L[0] && F.tx[L[0]]; if (t0 && t0.a >= top.a * 0.5 && L.length > 1) { top.name = CAT.label(F, t0); top.ta = t0.a; } else if (t0 && L.length === 1) { top.name = CAT.label(F, t0); top.ta = t0.a; } }
    const shopsAll = SUM.shops(P, mk, 100).bySum;
    const I2 = SUM.insights({ a, b, upTo:X.upTo, n:X.n, full:X.full, byCat:s.byCat, avg:X.A ? X.A.avg : null, mon:vm + 1,
      name:id => catOf(id).name, shop:id => shopsAll.find(o => o.cat === id) || null, rec:SUM.recurring(P, mk),
      work:J && s.net > 0 ? SUM.workCost(s.net, J) : null, job:J, day:top });
    if (I2.length) h += `<div class="fh2">Čo z toho vyplýva</div><div class="card fins">${I2.map(o => ins(o.k, o.ic, o.t, o.s, o.go)).join('')}</div>`;

    // priebeh mesiaca
    if (X.upTo || b.length) {
      h += `<div class="fh2" id="fpcum">Priebeh mesiaca</div><p class="fsub">Koľko si mal minuté ku každému dňu${b.length ? ', v porovnaní s minulým mesiacom' : ''}.</p>
        <div class="card fch fchl">${SUM.line(a, X.upTo, b, v => Math.round(v).toLocaleString('sk-SK') + ' €')}
        <div class="flg"><span><i class="c"></i>${MN[vm]}</span>${b.length ? `<span><i class="b"></i>${MN[X.pm]}</span>` : ''}</div></div>`;
    }
    // výdavky po dňoch (kalendár)
    const n = dd.length, mx = Math.max(1, ...dd), off = (new Date(vy, vm, 1).getDay() + 6) % 7;
    const miss = new Set(); for (const [p, q] of cov.miss) for (let i = p; i <= q; i++) miss.add(i);
    let g = DWS.map(x => `<div class="hw">${x}</div>`).join('') + '<i></i>'.repeat(off);
    for (let d = 1; d <= n; d++) {
      const v = dd[d - 1], ds = `${mk}-${String(d).padStart(2, '0')}`, al = v > 0 ? (0.15 + 0.85 * Math.sqrt(v / mx)).toFixed(2) : 0;
      g += `<button class="hx${miss.has(d) ? ' miss' : ''}${selDay === ds ? ' sel' : ''}" data-fday="${ds}" style="--a:${al}" aria-label="${d}. ${vm + 1}.: ${eur(v)}"><b>${d}</b>${v > 0 ? `<small>${eur0(v)}</small>` : ''}</button>`;
    }
    h += `<div class="fh2" id="fpcal">Výdavky po dňoch</div><p class="fsub">Čím červenší deň, tým viac. Ťukni na deň a uvidíš, za čo.</p><div class="card fch"><div class="fheat">${g}</div>`;
    if (selDay && selDay.slice(0, 7) === mk) {
      const L = SUM.dayTx(P, selDay);
      h += `<div class="fdsel"><b>${dmy(selDay)}</b>${L.length ? '' : '<span class="mut"> · žiadne výdavky</span>'}</div>` + (L.length ? `<div class="fdl2">${L.map(id => { const t = F.tx[id], c = CAT.cls(P, id);
        return `<button class="li ftx" data-open="${id}">${sq(c.cat)}<div class="f"><div class="nm">${esc(CAT.label(F, t))}</div><div class="s">${c.ty === 'ref' ? 'Vrátenie · ' : ''}${esc(catOf(c.cat).name)}${t.tm ? ' · ' + t.tm : ''}</div></div><div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</div></button>`; }).join('')}</div>` : '');
    }
    return h + `</div>`;
  }

  /* --- Kategórie --- */
  function tabCats(X) {
    const { s, cats, A } = X;
    if (!cats.length) return statLine(X) + `<div class="card fempty" style="padding:18px"><span>V tomto mesiaci nie sú žiadne výdavky.</span></div>`;
    const tot = cats.reduce((a, [, v]) => a + v, 0), mx = cats[0][1], named = cats.filter(([id]) => id !== NEZ), [tid, tv] = named[0] || cats[0], second = named[1];
    let h = `<div class="card fhero"><div class="k">Najviac ide na</div><div class="v vt">${esc(catOf(tid).name)}</div>
      <div class="s"><b>${eur(tv)}</b> z ${eur(s.net)}, teda ${Math.round(tv / tot * 100)} % výdavkov${second ? `. Na druhom mieste: ${esc(catOf(second[0]).name)} (${Math.round(second[1] / tot * 100)} %)` : ''}.</div></div>` + statLine(X);
    const L = LIM.list(P), nL = Object.keys(L).length;
    h += `<div class="fh2 flh"><span>Kategórie</span><button class="lnk" data-flim>${nL ? 'Limity' : 'Nastaviť limity'}</button></div><p class="fsub">${A ? (A.n === 1 ? 'Porovnanie s predošlým mesiacom. ' : `Porovnanie s priemerom posledných ${A.n} mesiacov. `) : ''}Ťukni a uvidíš pohyby.</p><div class="card list">`;
    for (const [id, v] of cats) {
      const c = catOf(id); let d = '', cls = '';
      if (id === NEZ) d = 'Zaraď ich vo Výdavkoch, aby boli čísla presné.';
      else if (A) {
        const av = A.avg[id] || 0, df = v - av;
        if (!av) d = 'predtým tu nebolo nič';
        else if (Math.abs(df) < Math.max(5, av * 0.05)) d = 'ako zvyčajne';
        else { d = `o ${eur0(Math.abs(df))} ${df > 0 ? 'viac' : 'menej'} ako zvyčajne (${eur0(av)})`; cls = df > 0 ? 'up' : 'dn'; }
      } else d = `${Math.round(v / tot * 100)} % výdavkov`;
      const pc = L[id] ? Math.round(v / L[id] * 100) : 0, lt = L[id] ? `<span class="${pc >= 100 ? 'lo' : pc >= LIM.WARN ? 'lw' : 'ln'}">${d ? ' · ' : ''}limit ${eur0(L[id])} (${pc} %)</span>` : '';
      h += `<button class="fcb" data-fgo="c:${esc(id)}"><div class="top">${sq(id)}<span class="f">${esc(c.name)}</span><span class="a">${eur(v)}</span></div>
        <div class="tr"><i class="${c.h >= 0 ? '' : 'gray'}" style="width:${(v / mx * 100).toFixed(1)}%;--h:${c.h}"></i></div><div class="d ${cls}">${esc(d)}${lt}</div></button>`;
    }
    h += `</div>`;
    if (s.ref) h += `<p class="note">Vrátenia (${eur(s.ref)}) sú odpočítané v ich kategóriách.</p>`;
    const T = SUM.shops(P, X.mk, 5).bySum;
    if (T.length) h += `<div class="fh2">Kde míňaš najviac</div><div class="list">${T.map(o => `<div class="li fsh">${sq(o.cat)}<span class="f">${esc(o.name)}<small>${cnt(o.n, 'nákup', 'nákupy', 'nákupov')}</small></span><span class="r">${eur(o.a)}</span></div>`).join('')}</div>`;
    return h;
  }

  /* --- Trendy --- */
  function tabTrend(X) {
    const mk = X.mk;
    let first = mk; for (const [, t] of all()) if (txDay(t).slice(0, 7) < first) first = txDay(t).slice(0, 7);
    const mks = SUM.lastMks(mk, 6).filter(x => x >= first);
    const Q = SUM.recurring(P, mk);
    let h = '';
    if (mks.length < 2) h += `<div class="card fempty" style="padding:18px"><span>Trendy sa ukážu, keď budú výpisy aspoň za 2 mesiace.</span></div>`;
    else {
      const T = mks.map(x => { const ss = SUM.totals(P, x), cv0 = OFX.month(F.imp, +x.slice(0, 4), +x.slice(5) - 1), ii = smInc(+x.slice(0, 4), +x.slice(5) - 1), has = cv0.st !== 'none';
        return { x, inc:ii ? ii.v : null, exp:has ? ss.net : null, sav:has ? ss.netSav : null, bal:has && ii ? r2(ii.v - ss.net) : null, part:cv0.st === 'part' || cv0.st === 'gap' }; });
      const ok = T.filter(o => o.bal != null && !o.part), cur = T[T.length - 1];
      if (ok.length) {
        const avg = r2(ok.reduce((a, o) => a + o.bal, 0) / ok.length), savT = r2(T.reduce((a, o) => a + (o.sav || 0), 0));
        h += `<div class="card fhero"><div class="k">${ok.length === 1 ? 'Za 1 mesiac' : ok.length < 5 ? `Za posledné ${ok.length} mesiace` : `Za posledných ${ok.length} mesiacov`} ti mesačne zostáva v priemere</div><div class="v ${avg < 0 ? 'neg' : 'pos'}">${eur0(avg)}</div>
          <div class="s">${cur.bal != null ? `${MN[vm]} je ${cur.bal >= avg ? 'nad' : 'pod'} priemerom o <b>${eur0(Math.abs(cur.bal - avg))}</b>${cur.part ? ' (zatiaľ)' : ''}. ` : ''}${savT ? `Za ten čas si odložil spolu <b>${eur0(savT)}</b>.` : ''}</div></div>`;
        const vals = T.map(o => o.bal), m2 = Math.max(1, ...vals.filter(v => v != null).map(Math.abs));
        h += `<div class="fh2">Čo ti zostalo každý mesiac</div><p class="fsub">Príjem ${FO ? 'z výpisu' : 'zo smien'} − výdavky. Sporenie sem nerátam, je zvlášť v tabuľke nižšie. Čiarkovaná čiara je priemer.</p>
          <div class="card fch"><div class="fbars">${T.map((o, i) => `<div class="${i === T.length - 1 ? 'cur' : ''}"><em>${o.bal == null ? '—' : eur0(o.bal)}</em><i class="${o.bal < 0 ? 'neg' : ''}" style="height:calc((100% - 44px) * ${o.bal == null ? 0 : (Math.abs(o.bal) / m2).toFixed(3)})"></i><small>${MS[+o.x.slice(5) - 1]}</small></div>`).join('')}
          ${avg > 0 ? `<span class="avg" style="bottom:calc(22px + (100% - 44px) * ${(avg / m2).toFixed(3)})"></span>` : ''}</div></div>`;
      } else h += `<div class="card fhero"><div class="k">Mesačne minieš v priemere</div><div class="v">${eur0(r2(T.filter(o => o.exp != null).reduce((a, o) => a + o.exp, 0) / Math.max(1, T.filter(o => o.exp != null).length)))}</div><div class="s">${FO ? 'Zostatok nepočítam, lebo v týchto mesiacoch nie je žiadny príjem.' : 'Zostatok nepočítam, lebo v Smenách nie sú smeny za tieto mesiace.'}</div></div>`;
      const c = v => v == null ? '—' : eur0(v);
      h += `<div class="fh2">Mesiac po mesiaci</div><div class="card list"><table class="ftab2"><tr><th></th><th>Príjem</th><th>Výdavky</th><th>Zostalo</th><th>Odložené</th></tr>
        ${T.slice().reverse().map(o => `<tr><td>${MS[+o.x.slice(5) - 1]} ${o.x.slice(2, 4)}${o.part ? '*' : ''}</td><td>${c(o.inc)}</td><td>${c(o.exp)}</td><td class="${o.bal == null ? '' : o.bal < 0 ? 'neg' : 'pos'}">${c(o.bal)}</td><td>${c(o.sav)}</td></tr>`).join('')}</table></div>
        ${T.some(o => o.part) ? '<p class="note">* mesiac nemá úplný výpis</p>' : ''}`;
    }
    if (Q.length) {
      const sm = r2(Q.reduce((a, o) => a + o.mon, 0));
      h += `<div class="fh2" id="fprec">Pravidelné platby</div><p class="fsub">Rozpoznané samé. Skontroluj, či ešte všetky potrebuješ.</p><div class="list">${Q.map(o => `<button class="li ftx" data-open="${o.id}">${sq(o.cat)}<div class="f"><div class="nm">${esc(o.name)}</div><div class="s">${o.n}× · naposledy ${dmy(o.last)}</div></div><div class="r am">${eur(o.mon)}<small class="mut" style="display:block;font-size:12px;font-weight:500;text-align:right">${eur0(o.yr)} za rok</small></div></button>`).join('')}
        <div class="li fsh"><span class="sq gray"></span><span class="f"><b>Spolu</b></span><span class="r">${eur(sm)} <small>${eur0(sm * 12)} za rok</small></span></div></div>`;
    }
    return h;
  }
  $('fsum').addEventListener('click', e => {
    const t = e.target;
    const mv = t.closest('[data-fmv]');
    if (mv) { moveMonth(+mv.dataset.fmv); return; }
    const pt = t.closest('[data-ptab]');
    if (pt) { ptab = +pt.dataset.ptab; drawSum(); return; }
    if (t.closest('[data-flim]')) { drawLim(); openPush('pFLim'); return; }
    let lb;
    if ((lb = t.closest('[data-flset]'))) {
      const [c, v] = lb.dataset.flset.split(':'); if (!P.cats[c]) return;
      if (LIM.set(F, c, +v)) { const y = $('vFSum').scrollTop; save(); drawSum(); $('vFSum').scrollTop = y; toast(`Limit ${P.cats[c].name}: ${eur0(+v)}`); }
      return;
    }
    if ((lb = t.closest('[data-flno]'))) {
      const [c, v] = lb.dataset.flno.split(':');
      if (LIM.dismiss(F, c, v)) { const y = $('vFSum').scrollTop; save(); drawSum(); $('vFSum').scrollTop = y; }
      return;
    }
    const fi2 = t.closest('[data-fins]');
    if (fi2) {
      const g = fi2.dataset.fins;
      if (g === 'k') { ptab = 1; drawSum(); $('vFSum').scrollTo({ top:0 }); }
      else if (g === 't') { ptab = 2; drawSum(); const el = $('fprec'); if (el) el.scrollIntoView({ behavior:'smooth', block:'start' }); }
      else { const el = $(g === 'cum' ? 'fpcum' : 'fpcal'); if (el) el.scrollIntoView({ behavior:'smooth', block:'start' }); }
      return;
    }
    const go = t.closest('[data-fgo]');
    if (go) { flt = { q:'', c:go.dataset.fgo }; drawExp(); setSub(0); $('vFExp').scrollTo({ top:0 }); return; }
    const dy = t.closest('[data-fday]');
    if (dy) { selDay = selDay === dy.dataset.fday ? null : dy.dataset.fday; const y = $('vFSum').scrollTop; drawSum(); $('vFSum').scrollTop = y; return; }
    const op = t.closest('[data-open]'); if (op) openTx(op.dataset.open);
  });

  /* ---------- Detail pohybu (vysúvací panel) ---------- */
  document.body.insertAdjacentHTML('beforeend', `<div class="sheet" id="sFTx" role="dialog" aria-label="Detail pohybu">
    <div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2 id="ftxh"></h2></div>
    <div class="sbody" id="ftxb"></div>
    <div class="sfoot"><button class="btn red" id="ftxr">Zrušiť ručné zmeny</button><button class="btn blue" id="ftxok">Hotovo</button></div></div>
    <div class="push" id="pFSet"><div class="wrap stack" id="fset"></div></div>
    <div class="push" id="pFZar"><div class="wrap stack" id="fzar"></div></div>
    <div class="push" id="pFLim"><div class="wrap stack" id="flim"></div></div>`);
  sheetDrag($('sFTx')); pushSwipe($('pFSet')); pushSwipe($('pFZar')); pushSwipe($('pFLim'));

  /* ---------- Limity na kategórie (podstránka z Prehľadu) ---------- */
  const limTxt = a => String(a).replace('.', ',');
  function drawLim() {
    const H = histMks(mkey()), A = H.length ? SUM.catAvg(P, H) : { n:0, avg:{} }, L = F.lim || {};
    $('flim').innerHTML = `<div class="ptop"><button class="back" data-back>${ICO.l}Prehľad</button></div>
      <div class="ph"><h1>Limity</h1></div>
      <p class="note">Mesačný limit pre kategóriu, napr. Jedlo 500 €. Každý mesiac začína nanovo, nevyčerpaný zvyšok sa neprenáša. V Prehľade uvidíš, koľko zostáva, upozornenie pri 80 % a 100 % a odhad, kedy limit týmto tempom minieš. Keď limit prekročíš 3 mesiace po sebe, appka navrhne nový podľa priemeru.</p>
      <div class="list">${F.cats.filter(c => c.id !== NEZ).map(c => `<div class="frow" style="grid-template-columns:14px minmax(0,1fr) 124px">${sq(c.id)}
          <span style="font-size:16px;min-width:0;overflow-wrap:anywhere">${esc(c.name)}${A.avg[c.id] > 0 ? `<span class="note" style="display:block">priemer ${eur0(A.avg[c.id])} mesačne</span>` : ''}</span>
          <div class="flin"><input class="inp" inputmode="decimal" enterkeyhint="done" data-lim="${esc(c.id)}" value="${L[c.id] && L[c.id].a > 0 ? limTxt(L[c.id].a) : ''}" placeholder="bez limitu" autocomplete="off" aria-label="Limit ${esc(c.name)} v eurách"><span>€</span></div></div>`).join('')}</div>
      <p class="note">Prázdne pole = bez limitu. ${A.n ? `Priemer je z ${A.n === 1 ? 'posledného úplného mesiaca' : `posledných ${A.n} úplných mesiacov`}.` : 'Priemer sa ukáže, keď bude importovaný aspoň jeden úplný mesiac.'}${SY ? ' Limity sa synchronizujú spolu s Financiami.' : ''}</p>`;
  }
  $('flim').addEventListener('click', e => { if (e.target.closest('[data-back]')) closePush(); });
  $('flim').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.lim != null) e.target.blur(); });
  $('flim').addEventListener('change', e => {
    const el = e.target, c = el.dataset.lim; if (c == null || !P.cats[c]) return;
    const raw = el.value.replace(/\s|€/g, '').replace(',', '.'), v = raw === '' ? 0 : +raw;
    if (!isFinite(v) || v < 0 || v > 1e6) { alert('Zadaj sumu v eurách, napr. 500 alebo 149,90.'); el.value = F.lim[c] ? limTxt(F.lim[c].a) : ''; return; }
    if (LIM.set(F, c, v)) { save(); drawSum(); }
    el.value = F.lim[c] ? limTxt(F.lim[c].a) : '';
  });
  $('fzar').addEventListener('click', e => {
    if (e.target.closest('[data-back]')) { closePush(); return; }
    const b = e.target.closest('[data-zs]'); if (!b) return;
    const g = zarL[+b.dataset.zs], cat = b.dataset.cat; if (!g || !CAT.setGroup(F, g, cat)) return;
    const y = $('pFZar').scrollTop; save(); redraw(); $('pFZar').scrollTop = y;
    toast(`${g.name}: ${cnt(g.n, 'platba', 'platby', 'platieb')} → ${P.cats[cat].name}`);
  });
  $('fzar').addEventListener('change', e => {
    const el = e.target; if (el.dataset.zg == null) return;
    const g = zarL[+el.dataset.zg]; if (!g || !el.value) return;
    if (!CAT.setGroup(F, g, el.value)) return;
    const y = $('pFZar').scrollTop; save(); redraw(); $('pFZar').scrollTop = y;
    toast(`${g.name}: ${cnt(g.n, 'platba', 'platby', 'platieb')} → ${P.cats[el.value].name}`);
  });

  let txId = null;
  function openTx(id) { txId = id; drawTx(); $('ftxb').scrollTop = 0; openSheet('sFTx'); }
  function drawTx() {
    const t = F.tx[txId]; if (!t) { txId = null; return; }
    const c = CAT.cls(P, txId), isC = c.ty === 'exp' || c.ty === 'ref';
    $('ftxh').textContent = CAT.label(F, t);
    const det = (l, v) => v ? `<div class="li"><span class="f">${l}</span><span class="r">${esc(v)}</span></div>` : '';
    const tys = (t.t === 'D' ? CAT.TY_D : CAT.TY_C);
    const src = { acct:'podľa Moje účty', rule:'podľa pravidla pre účet', auto:'automaticky', man:'ručne' }[c.src];
    let h = `<div class="fam"><b class="${t.t === 'C' ? 'in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</b><span>${dmy(txDay(t), true)}${t.tm ? ' · ' + t.tm : ''}</span></div>
      <div class="list fdet">${det('Popis', OFX.nocard(t.memo))}${det('Zaúčtované', t.pd && t.pd !== t.d ? dmy(t.d, true) : '')}${det('Pôvodná suma', t.fcur ? money(t.fa, t.fcur) : '')}${det('Protiúčet', t.iban || t.acct)}</div>
      ${t.iban && !P.acc[t.iban] ? `<div><div class="fl">Kto je to? (prezývka účtu)</div><input class="inp" id="fnick" placeholder="napr. Peter – ukáže sa pri všetkých platbách z tohto účtu" value="${esc(F.nick[t.iban] || '')}" autocomplete="off"></div>` : ''}
      <div><div class="fl">Typ · ${src}</div><div class="dchips">${c.ty === 'pend' ? `<button class="chip on" disabled style="--h:35">${TY.pend}</button>` : ''}
        ${tys.map(k => `<button class="chip${c.ty === k ? ' on' : ' gray'}" data-sty="${k}"${c.ty === k ? ' style="--h:210"' : ''}>${TY[k]}</button>`).join('')}</div></div>`;
    if (t.iban && !P.acc[t.iban]) {
      const r = F.trules[t.iban];
      h += `<label class="list li" style="padding:0 16px;font-size:15px"><span class="f">Vždy takto pre účet ${esc(t.iban)}${r ? `<span class="s" style="display:block">Pravidlo: ${TY[r.ty]}${r.cat && P.cats[r.cat] ? ' · ' + esc(P.cats[r.cat].name) : ''}</span>` : ''}</span><input type="checkbox" class="sw" id="ftrule"${r ? ' checked' : ''}></label>`;
    }
    if (isC) {
      h += `<div><div class="fl">Kategória${c.catBy === 'rule' ? (c.rq ? ` · podľa pravidla „${esc(c.rq)}“` : ' · podľa pravidla') : c.catBy === 'dict' ? ' · podľa slovníka obchodov' : c.catBy === 'link' ? ' · podľa nákupu' : ''}</div><select class="inp" id="fcat">${F.cats.map(k => `<option value="${k.id}"${k.id === c.cat ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}</select>${c.cat === NEZ && c.catBy !== 'man' ? sugBox(CAT.similar(P, t), 'data-tsug') : ''}</div>`;
    }
    if (c.ty === 'ref' && t.t === 'C') {
      const d0 = OFX_dn(txDay(t));
      const buys = all().filter(([id, x]) => x.t === 'D' && CAT.cls(P, id).ty === 'exp' && OFX_dn(txDay(x)) <= d0 && d0 - OFX_dn(txDay(x)) <= 92)
        .sort((a, b) => (txDay(b[1]) + (b[1].tm || '')).localeCompare(txDay(a[1]) + (a[1].tm || ''))).slice(0, 150);
      h += `<div><div class="fl">Patrí ku konkrétnemu nákupu (voliteľné)</div><select class="inp" id="frtx"><option value="">Nie, len kategória (odpočíta sa v mesiaci vrátenia)</option>
        ${buys.map(([id, x]) => `<option value="${id}"${t.rtx === id ? ' selected' : ''}>${dmy(txDay(x))} · ${esc(x.shop)} · ${money(x.a, x.cur)}</option>`).join('')}</select>
        <div class="note" style="margin-top:6px">Pri konkrétnom nákupe sa vrátenie odpočíta v mesiaci nákupu a v jeho kategórii.</div></div>`;
    }
    h += `<div><div class="fl">Poznámka</div><textarea class="inp" id="fnote" rows="1" placeholder="Voliteľná poznámka">${esc(t.note || '')}</textarea></div>
      <label class="list li" style="padding:0 16px;font-size:15px"><span class="f">Nezapočítavať<span class="s" style="display:block">Pohyb sa nezapočíta do žiadnych súčtov.</span></span><input type="checkbox" class="sw" id="foff"${t.off ? ' checked' : ''}></label>`;
    $('ftxb').innerHTML = h;
    $('ftxr').style.visibility = t.ty || t.cat || t.rtx ? '' : 'hidden';
  }
  const OFX_dn = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  // uloží pravidlo pre IBAN podľa aktuálneho zaradenia pohybu
  function setTRule(t) { const c = CAT.cls(P, txId); F.trules[t.iban] = Object.assign({ ty:c.ty }, (c.ty === 'exp' || c.ty === 'ref') && c.cat !== NEZ ? { cat:c.cat } : {}); }

  $('ftxb').addEventListener('click', e => {
    const t = F.tx[txId]; if (!t) return;
    const sb = e.target.closest('[data-tsug]');
    if (sb) {                                                // potvrdený návrh = pravidlo „Zaradiť podľa obchodu“
      const q = CAT.suggest(t), cat = sb.dataset.cat;
      if (!CAT.setGroup(F, { q }, cat)) return;
      re(); save(); redraw(); toast(`Pravidlo „${q}“ → ${P.cats[cat].name}`); return;
    }
    const b = e.target.closest('[data-sty]'); if (!b) return;
    const ty = b.dataset.sty, [auto] = CAT.typeOf(Object.assign({}, P, { F:Object.assign({}, F, { trules:{} }) }), Object.assign({}, t, { ty:null }));
    if (ty === auto && !P.F.trules[t.iban]) delete t.ty; else t.ty = ty;
    if (ty !== 'ref') delete t.rtx;
    re(); if (t.iban && F.trules[t.iban]) setTRule(t);
    save(); redraw();
  });
  $('ftxb').addEventListener('change', e => {
    const t = F.tx[txId]; if (!t) return; const el = e.target;
    if (el.id === 'fcat') {
      const v = el.value, rc = CAT.ruleCat(P, t);
      t.cat = v;
      if (v !== NEZ && rc !== v && !t.rtx && (t.t === 'D' || t.card)) {   // pri vrátení od človeka slúži pravidlo pre účet
        const q = CAT.suggest(t);
        if (q && !CAT.generic(q) && confirm(`Uložiť ako pravidlo pre všetky pohyby s „${q}“ → ${P.cats[v].name}?\nPlatí aj pre už importované pohyby (okrem ručne zmenených). Pravidlá upravíš v Nastaveniach Financií.`)) {
          CAT.addRule(F, q, v); delete t.cat;
        }
      }
      re(); if (t.iban && F.trules[t.iban]) setTRule(t);
      save(); redraw(); return;
    }
    if (el.id === 'frtx') { if (el.value) { t.rtx = el.value; delete t.cat; } else delete t.rtx; save(); redraw(); return; }
    if (el.id === 'fnick') { const v = el.value.trim().slice(0, 40); if (v) F.nick[t.iban] = v; else delete F.nick[t.iban]; save(); redraw(); return; }
    if (el.id === 'fnote') { const v = el.value.trim().slice(0, 300); if (v) t.note = v; else delete t.note; save(); redraw(); return; }
    if (el.id === 'foff') { if (el.checked) t.off = 1; else delete t.off; save(); redraw(); return; }
    if (el.id === 'ftrule') { if (el.checked) setTRule(t); else delete F.trules[t.iban]; save(); redraw(); }
  });
  $('ftxr').onclick = () => { const t = F.tx[txId]; if (!t) return; delete t.ty; delete t.cat; delete t.rtx; save(); redraw(); };
  $('ftxok').onclick = () => { if (document.activeElement && document.activeElement.id === 'fnote') document.activeElement.blur(); closeSheet(); txId = null; };

  /* ---------- Nastavenia Financií (podstránka) ---------- */
  function drawSet() {
    const kSel = (v, attr) => `<select class="inp" ${attr}>${Object.entries(CAT.KINDS).map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
    const cSel = (v, attr) => `<select class="inp" ${attr}>${F.cats.map(c => `<option value="${c.id}"${c.id === v ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
    const del = (attr, l) => `<button class="del" ${attr} aria-label="${l}">✕</button>`;
    const used = {}, rhit = {}; for (const id in F.tx) { const c = CAT.cls(P, id); if (c.cat) used[c.cat] = (used[c.cat] || 0) + 1; if (c.ri != null) rhit[c.ri] = (rhit[c.ri] || 0) + 1; }
    const tr = Object.entries(F.trules);
    $('fset').innerHTML = `<div class="ptop"><button class="back" data-back>${ICO.l}Výdavky</button></div>
      <div class="ph"><h1>Nastavenia Financií</h1></div>
      <div class="sec">Moje meno</div>
      <div class="list"><div class="frow" style="grid-template-columns:1fr"><input class="inp" id="fme" placeholder="Meno a priezvisko ako vo výpise" value="${esc(F.me)}" autocomplete="off"></div></div>
      <p class="note">Podľa mena appka spozná prevody z tvojich iných účtov a opýta sa, či je účet tvoj. Uloží sa len v dátach appky v tomto zariadení.</p>
      <div class="sec">Moje účty</div>
      <div class="list">${F.accts.map((a, i) => `<div class="frow" style="grid-template-columns:minmax(0,1fr) minmax(0,.9fr) 36px">
          <div class="fiban">${esc(a.iban)}</div><input class="inp" data-an="${i}" value="${esc(a.name || '')}" placeholder="Názov">${kSel(a.k, `data-ak="${i}"`)}${del(`data-ax="${i}"`, 'Odstrániť účet')}</div>`).join('')}
        <div class="frow" style="grid-template-columns:minmax(0,1fr) minmax(0,.9fr) 44px"><input class="inp" id="fnib" placeholder="IBAN, napr. SK12 …" autocomplete="off" autocapitalize="characters" style="grid-column:1/-1">
          <input class="inp" id="fnan" placeholder="Názov (voliteľný)">${kSel('sav', 'id="fnak"')}<button class="add" id="fnadd" aria-label="Pridať účet">+</button></div></div>
      <p class="note">Pohyby na sporiaci a investičný účet sú sporenie (nie výdavky), pohyby z nich sú výbery zo sporenia. Prevody s tvojím bežným účtom sa ignorujú. IBAN-y sú len v dátach appky.</p>
      ${tr.length ? `<div class="sec">Pravidlá podľa účtu</div><div class="list">${tr.map(([ib, r]) => `<div class="frow" style="grid-template-columns:minmax(0,1fr) 36px"><div style="font-size:15px">${esc(ib)}<div class="note">${TY[r.ty] || r.ty}${r.cat && P.cats[r.cat] ? ' · ' + esc(P.cats[r.cat].name) : ''}</div></div>${del(`data-tx="${esc(ib)}"`, 'Zmazať pravidlo')}</div>`).join('')}</div>` : ''}
      ${Object.keys(F.nick).length ? `<div class="sec">Prezývky účtov</div><div class="list">${Object.entries(F.nick).map(([ib, n]) => `<div class="frow" style="grid-template-columns:minmax(0,1fr) 36px"><div style="font-size:15px">${esc(n)}<div class="note">${esc(ib)}</div></div>${del(`data-nk="${esc(ib)}"`, 'Zmazať prezývku')}</div>`).join('')}</div><p class="note">Prezývku zadáš alebo zmeníš v detaile pohybu.</p>` : ''}
      ${F.notMine.length ? `<div class="sec">Účty, ktoré nie sú moje</div><div class="list">${F.notMine.map(ib => `<div class="frow" style="grid-template-columns:minmax(0,1fr) auto"><span style="font-size:15px">${esc(ib)}</span><button class="lnk" data-nm="${esc(ib)}">Znova sa pýtať</button></div>`).join('')}</div>` : ''}
      <div class="sec">Kategórie</div>
      <div class="list">${F.cats.map(c => `<div class="frow" style="grid-template-columns:14px minmax(0,1fr) auto 36px">${c.h >= 0 ? `<span class="sq" style="--h:${c.h}"></span>` : '<span class="sq gray"></span>'}
          <input class="inp" data-cn="${c.id}" value="${esc(c.name)}"><span class="mut" style="font-size:13px">${used[c.id] || ''}</span>${c.id === NEZ ? '<span></span>' : del(`data-cx="${c.id}"`, 'Zmazať kategóriu')}</div>`).join('')}
        <div class="frow" style="grid-template-columns:minmax(0,1fr) 44px"><input class="inp" id="fncat" placeholder="Nová kategória"><button class="add" id="fncadd" aria-label="Pridať kategóriu">+</button></div></div>
      <div class="sec">Pravidlá</div>
      <div class="list">${F.rules.map((r, i) => `<div class="frow" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 36px"><input class="inp" data-rq="${i}" value="${esc(r.q)}">${cSel(r.cat, `data-rc="${i}"`)}${del(`data-rx="${i}"`, 'Zmazať pravidlo')}
        <div class="note" style="grid-column:1/-1;margin:-4px 0 0">${rhit[i] ? cnt(rhit[i], 'pohyb', 'pohyby', 'pohybov') : 'zatiaľ žiadny pohyb'}${CAT.generic(r.q) ? ' · <b style="color:var(--red)">príliš všeobecné, appka ho nepoužíva, môžeš ho zmazať</b>' : ''}</div></div>`).join('')}
        <div class="frow" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 44px"><input class="inp" id="fnrq" placeholder="Popis obsahuje…">${cSel('jedlo', 'id="fnrc"')}<button class="add" id="fnradd" aria-label="Pridať pravidlo">+</button></div></div>
      <p class="note">Ak názov obchodu (pri prevode aj popis platby) obsahuje text, pohyb dostane kategóriu. Veľké písmená a diakritika nerozhodujú, krátky text do 3 znakov musí byť celé slovo. Platí prvé zhodné pravidlo zhora, nové pravidlá sa pridávajú navrch. Ručne zmenené pohyby pravidlá neprepíšu. Keď žiadne pravidlo nesedí, appka skúsi vstavaný slovník bežných obchodov (Lidl, YEME, Bolt, DM…); tvoje pravidlá majú vždy prednosť.</p>
      <div class="sec">Záloha Financií</div>
      <div class="list">
        <button class="li blue" id="fbexp"><span class="f">Exportovať zálohu</span><span class="r" style="font-size:13px">${F.lastExport ? 'naposledy ' + new Date(F.lastExport).toLocaleDateString('sk-SK') : 'ešte nikdy'}</span></button>
        <button class="li blue" id="fbimp"><span class="f">Importovať zálohu</span></button>
      </div>
      <p class="note">Záloha obsahuje pohyby, pokrytie, kategórie, pravidlá a Moje účty (aj IBAN-y), preto ju ulož na bezpečné miesto. Dáta smien sa zálohujú zvlášť v Nastaveniach smien. ${SY ? 'Financie sa zároveň synchronizujú do súboru financie.json v tvojom súkromnom repozitári.' : ''}</p>`;
  }
  $('fset').addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-back]')) { closePush(); return; }
    let b;
    if ((b = t.closest('[data-ax]'))) { const a = F.accts[+b.dataset.ax]; if (a && confirm(`Odstrániť účet ${a.iban} z Moje účty?`)) { F.accts.splice(+b.dataset.ax, 1); save(); redraw(); } return; }
    if ((b = t.closest('[data-tx]'))) { delete F.trules[b.dataset.tx]; save(); redraw(); return; }
    if ((b = t.closest('[data-nk]'))) { delete F.nick[b.dataset.nk]; save(); redraw(); return; }
    if ((b = t.closest('[data-nm]'))) { F.notMine = F.notMine.filter(x => x !== b.dataset.nm); save(); redraw(); return; }
    if ((b = t.closest('[data-cx]'))) {
      const c = P.cats[b.dataset.cx]; if (!c) return;
      const nr = F.rules.filter(r => r.cat === c.id).length;
      if (!confirm(`Zmazať kategóriu „${c.name}“?${nr ? ` Zmaže sa aj ${cnt(nr, 'pravidlo', 'pravidlá', 'pravidiel')}.` : ''} Jej pohyby budú nezaradené.`)) return;
      CAT.delCat(F, c.id); save(); redraw(); return;
    }
    if ((b = t.closest('[data-rx]'))) { F.rules.splice(+b.dataset.rx, 1); save(); redraw(); return; }
    if (t.closest('#fnadd')) {
      const ib = $('fnib').value;
      if (!CAT.setAcct(F, ib, $('fnan').value.trim().slice(0, 40) || CAT.KINDS[$('fnak').value], $('fnak').value)) { alert('Toto nevyzerá ako IBAN (napr. SK12 3456 …).'); return; }
      save(); redraw(); toast('Účet pridaný'); return;
    }
    if (t.closest('#fbexp')) { exportBk(); return; }
    if (t.closest('#fbimp')) { bi.click(); return; }
    if (t.closest('#fncadd')) { if (CAT.addCat(F, $('fncat').value)) { save(); redraw(); } return; }
    if (t.closest('#fnradd')) { if (CAT.addRule(F, $('fnrq').value, $('fnrc').value)) { save(); redraw(); toast('Pravidlo pridané'); } }
  });
  $('fset').addEventListener('change', e => {
    const el = e.target, d = el.dataset;
    if (el.id === 'fme') { F.me = el.value.trim().slice(0, 80); save(); redraw(); return; }
    if (d.an != null) { const a = F.accts[+d.an]; if (a) { a.name = el.value.trim().slice(0, 40); save(); redraw(); } return; }
    if (d.ak != null) { const a = F.accts[+d.ak]; if (a) { a.k = el.value; save(); redraw(); } return; }
    if (d.cn != null) { const c = P.cats[d.cn], v = el.value.trim().slice(0, 40); if (c && v) { c.name = v; save(); } redraw(); return; }
    if (d.rq != null) { const r = F.rules[+d.rq], v = el.value.trim(); if (r && v) { r.q = v; save(); } redraw(); return; }
    if (d.rc != null) { const r = F.rules[+d.rc]; if (r) { r.cat = el.value; save(); redraw(); } }
  });

  /* ---------- Udalosti zoznamu ---------- */
  $('fexp').addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-fimp]')) { fi.click(); return; }
    if (t.closest('[data-fset]')) { drawSet(); openPush('pFSet'); return; }
    if (t.closest('[data-fzar]')) { drawZar(); openPush('pFZar'); return; }
    const mv = t.closest('[data-fmv]');
    if (mv) { moveMonth(+mv.dataset.fmv); return; }
    if (t.closest('#fresx')) { last = null; drawExp(); return; }
    const ff = t.closest('[data-fflt]');
    if (ff) { flt.c = ff.dataset.fflt; const y = $('vFExp').scrollTop; drawExp(); $('vFExp').scrollTop = y; if (ff.closest('.ftodo')) $('flist').scrollIntoView({ behavior:'smooth', block:'start' }); return; }
    const own = t.closest('[data-own]');
    if (own) {
      const ib = own.dataset.own, k = own.dataset.k;
      if (k === 'no') { if (!F.notMine.includes(ib)) F.notMine.push(ib); }
      else CAT.setAcct(F, ib, CAT.KINDS[k], k);
      save(); redraw(); toast(k === 'no' ? 'Účet nie je tvoj, pohyby sa rátajú bežne' : 'Účet pridaný do Moje účty'); return;
    }
    const pd = t.closest('[data-pd]');
    if (pd) {
      const x = F.tx[pd.dataset.pd]; if (!x) return;
      x.ty = pd.dataset.ty; save(); redraw();
      if (x.ty === 'ref') openTx(pd.dataset.pd); else toast(x.ty === 'inc' ? 'Zaradené ako iný príjem' : 'Pohyb sa nezapočíta');
      return;
    }
    const op = t.closest('[data-open]'); if (op) { openTx(op.dataset.open); return; }
    const row = t.closest('.ftx'); if (row) { openTx(row.dataset.id); return; }
    if (t.closest('#fdel')) {
      const n = all().length;
      if (!confirm(`Vymazať všetkých ${n} importovaných pohybov a záznamy o pokrytí ${SY ? 'v tomto zariadení aj (cez synchronizáciu) v ostatných zariadeniach' : 'v tomto zariadení'}? Kategórie, pravidlá a Moje účty ostanú. Dáta smien sa nezmenia.`)) return;
      F.tx = {}; F.imp = []; if (save()) { last = null; drawExp(); drawSum(); }
    }
  });
  $('fexp').addEventListener('input', e => { if (e.target.id === 'fq') { flt.q = e.target.value; drawList(); } });
  $('fexp').addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('ftodo')) todoOpen = e.target.open; }, true);

  /* ---------- Záloha Financií do súboru ---------- */
  async function exportBk() {
    const d = new Date(), ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const ok = await shareFile(`financie-zaloha-${ds}.json`, JSON.stringify(FSYNC.backup(F), null, 1));
    if (!ok) return;
    F.lastExport = Date.now(); persist(); if (pushOpen === 'pFSet') drawSet(); toast('Záloha Financií vytvorená');
  }
  const bi = document.createElement('input');
  bi.type = 'file'; bi.accept = '.json,application/json'; bi.style.display = 'none';
  document.body.appendChild(bi);
  bi.onchange = async () => {
    const f = bi.files[0]; bi.value = ''; if (!f) return;
    try {
      const o = FSYNC.restore(JSON.parse(await f.text()));
      if (+o.schema > SCHEMA) throw new Error('Zálohu vytvorila novšia verzia appky. Zavri appku a otvor ju znova, aby sa aktualizovala.');
      const n = Object.keys(o.tx).length;
      if (!confirm(`Načítať zálohu Financií (${cnt(n, 'pohyb', 'pohyby', 'pohybov')}, ${cnt(o.imp.length, 'import', 'importy', 'importov')})? Všetky súčasné Financie ${SY ? 'v tomto zariadení aj (cez synchronizáciu) v ostatných zariadeniach' : 'v tomto zariadení'} sa nahradia. Dáta smien sa nezmenia.`)) return;
      if (broken) { broken = false; snap = FSYNC.keyMap(F); }   // poškodené dáta sa nahrádzajú zálohou
      const keep = { mod:F.mod, fsync:F.fsync, lastExport:F.lastExport };
      F = norm(o); F.mod = keep.mod; if (keep.fsync) F.fsync = keep.fsync; else delete F.fsync;
      const le = Math.max(+o.lastExport || 0, +keep.lastExport || 0); if (le) F.lastExport = le; else delete F.lastExport;
      if (!persist()) return;
      last = null; initMonth(); redraw(); drawSum(); toast('Záloha Financií načítaná');
    } catch (e) { alert('Import zálohy zlyhal: ' + (e.message || e)); }
  };

  /* ---------- Synchronizácia (sieť rieši index.html) ---------- */
  let pendDraw = false;
  const typing = () => { const a = document.activeElement; return !!(a && a.closest && a.closest('#fin input, #fin textarea, #fin select, #sFTx input, #sFTx textarea, #sFTx select, #pFSet input, #pFSet select, #pFZar select, #pFLim input')); };
  function remoteDraw() {
    if (!drawn) return;
    if (typing()) { pendDraw = true; return; }
    pendDraw = false;
    if (txId && !F.tx[txId] && openSh === 'sFTx') { closeSheet(); txId = null; }
    redraw(); drawSum();
  }
  document.addEventListener('focusout', () => { if (pendDraw) setTimeout(() => { if (pendDraw && !typing()) remoteDraw(); }, 50); });
  function syncMerge(doc, repo) {
    const was = all().length, r = FSYNC.merge(F, doc, F.fsync !== repo);
    if (r.changed) { CAT.upgrade(F); snap = FSYNC.keyMap(F); write(); re(); if (!was) initMonth(); remoteDraw(); }
    return r;
  }
  function syncDone(repo) { if (F.fsync !== repo) { F.fsync = repo; write(); } }

  /* ---------- Navigácia ---------- */
  function draw() {
    drawExp(); drawSum();
    document.querySelectorAll('.ftab').forEach((b, i) => { b.innerHTML = SUBS[i][2] + SUBS[i][1]; });
    drawn = true;
  }
  function capW() { return ($('ftabs').clientWidth - 12) / 2; }
  function placeCap(px) { const c = $('fcap'); c.style.width = capW() + 'px'; c.style.transform = `translateX(${px != null ? px : sub * capW()}px)`; }
  // karty sa prelínajú rovnako ako v Smenách: posun + zmenšenie + stmievanie do pozadia
  let FP = sub, fRaf = 0, fAnim = false;
  function setFP(P) {
    FP = P; const W = innerWidth;
    SUBS.forEach(([id], i) => {
      const q = i - P, a = Math.min(1, Math.abs(q)), v = $(id);
      v.style.transform = a < .0005 ? '' : `translate3d(${(q * W).toFixed(1)}px,0,0) scale(${(1 - .14 * a).toFixed(4)})`;
      v.style.opacity = Math.pow(1 - a, 1.25).toFixed(3);
      v.style.visibility = a >= 1 ? 'hidden' : 'visible';
    });
  }
  function animFP(to, ms, ease) {
    cancelAnimationFrame(fRaf); fAnim = true;
    const from = FP, t0 = performance.now();
    const step = now => {
      const t = Math.min(1, (now - t0) / ms); setFP(from + (to - from) * ease(t));
      if (t < 1) fRaf = requestAnimationFrame(step); else fAnim = false;
    };
    fRaf = requestAnimationFrame(step);
  }
  function setSub(i, how) {   // how: nič = s animáciou, 'drag' = po potiahnutí, 'now' = bez animácie
    if (i === sub && Math.abs(FP - i) < .001 && $(SUBS[i][0]).classList.contains('on')) {
      placeCap(); if (!how) $(SUBS[i][0]).scrollTo({ top:0, behavior:'smooth' }); return;
    }
    sub = i;
    SUBS.forEach(([id], j) => $(id).classList.toggle('on', j === i));
    document.querySelectorAll('.ftab').forEach((b, j) => b.classList.toggle('on', j === i));
    placeCap();
    if (UI.fin !== i) { UI.fin = i; saveUI(); }
    const rem = Math.abs(i - FP);
    if (how === 'now' || PART !== 'fin') { cancelAnimationFrame(fRaf); fAnim = false; setFP(i); }
    else animFP(i, how === 'drag' ? 240 + 320 * Math.min(1, rem) : 380 + 90 * rem, how === 'drag' ? easeO : easeIO);
  }
  function show() { if (!drawn) draw(); else drawSum(); setSub(sub, 'now'); placeCap(); }   // príjem zo smien sa mohol zmeniť

  // záložky Prehľadu (Mesiac / Kategórie / Trendy): obsah ide za prstom, potom sa vymení
  let pAnim = false;
  function setPB(d) {
    const b = $('fpb'); if (!b) return; const a = Math.min(1, Math.abs(d) / innerWidth);
    b.style.transform = d ? `translate3d(${d.toFixed(1)}px,0,0) scale(${(1 - .08 * a).toFixed(4)})` : '';
    b.style.opacity = d ? Math.pow(1 - a, 1.25).toFixed(3) : '';
  }
  function animPB(from, to, ms, ease, done) {
    pAnim = true; const t0 = performance.now();
    const step = now => {
      const t = Math.min(1, (now - t0) / ms); setPB(from + (to - from) * ease(t));
      if (t < 1) requestAnimationFrame(step); else { pAnim = false; if (done) done(); }
    };
    requestAnimationFrame(step);
  }
  function swipePtab(dir, dx) {   // dir +1 = ďalšia záložka, −1 = predošlá
    const W = innerWidth;
    animPB(dx, -dir * W, 200, t => t, () => {
      const y = $('vFSum').scrollTop;
      ptab += dir; drawSum(); $('vFSum').scrollTop = y;
      setPB(dir * W * .5); animPB(dir * W * .5, 0, 300, easeO);
    });
  }

  function moveMonth(d) { const x = new Date(vy, vm + d, 1); vy = x.getFullYear(); vm = x.getMonth(); last = null; drawExp(); drawSum(); }
  // zóna mesiaca ide za prstom; po pustení odíde a nový mesiac priletí z druhej strany
  let mAnim = false;
  const mzEls = () => (sub === 1 ? $('fsum') : $('fexp')).querySelectorAll('.fmz');
  function setMZ(d, tr) {
    const W = innerWidth;
    for (const el of mzEls()) { el.style.transition = tr || 'none'; el.style.transform = d ? `translate3d(${d}px,0,0)` : ''; el.style.opacity = d ? Math.max(0, 1 - Math.abs(d) / W * 1.4) : ''; }
  }
  function swipeMonth(dir, ok) {   // dir +1 = ďalší mesiac
    if (!ok || matchMedia('(prefers-reduced-motion: reduce)').matches) { setMZ(0, ok ? 'none' : 'transform .25s ease-out, opacity .25s'); if (ok) moveMonth(dir); return; }
    mAnim = true; setMZ(-dir * innerWidth * .6, 'transform .16s ease-in, opacity .16s');
    setTimeout(() => {
      moveMonth(dir); setMZ(dir * innerWidth * .3);
      const els = mzEls(); if (els[0]) void els[0].offsetWidth;
      setMZ(0, 'transform .26s cubic-bezier(.2,.8,.2,1), opacity .26s');
      setTimeout(() => { mAnim = false; for (const el of mzEls()) el.style.transition = ''; }, 280);
    }, 160);
  }

  /* potiahnutie prstom: Výdavky ↔ Prehľad a v Prehľade medzi jeho záložkami (Mesiac → Kategórie → Trendy) */
  (() => {
    const FV = $('fin'); let g = null, swiped = 0;
    FV.addEventListener('pointerdown', e => {
      g = null;
      if (PART !== 'fin' || openSh || pushOpen || fAnim || pAnim || mAnim || (e.pointerType === 'mouse' && e.button)) return;
      if (e.target.closest('#ftabs,input,select,textarea,.sw,.fchips')) return;   // vodorovne posúvateľné časti nechať tak
      g = { x:e.clientX, y:e.clientY, t:performance.now(), on:false, dx:0, mode:null, mz:!!e.target.closest('.fmz') };
    });
    FV.addEventListener('pointermove', e => {
      if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          g.on = true; FV.setPointerCapture && FV.setPointerCapture(e.pointerId);
          // v Prehľade sa najprv listuje medzi jeho záložkami, z Mesiaca doprava sa ide späť na Výdavky
          const hasPB = sub === 1 && $('fpb');
          g.mode = g.mz ? 'mon' : hasPB && (dx < 0 || ptab > 0) ? 'p' : 'm';
        } else return;
      }
      g.dx = dx; const W = innerWidth;
      if (g.mode === 'mon') { setMZ(dx); return; }
      if (g.mode === 'p') {
        let d = dx;
        if ((d > 0 && ptab === 0) || (d < 0 && ptab === PTABS.length - 1)) d *= .25;   // pri okraji len jemne pruží
        setPB(Math.max(-W, Math.min(W, d)));
        return;
      }
      let P = sub - dx / W;
      if (P < 0) P *= .25; else if (P > 1) P = 1 + (P - 1) * .25;
      P = Math.max(sub - 1, Math.min(sub + 1, P));
      setFP(P); $('fcap').classList.add('drag'); placeCap(Math.max(0, Math.min(1, P)) * capW());
    });
    const end = () => {
      if (!g) return; const st = g; g = null; if (!st.on) return;
      swiped = Date.now(); $('fcap').classList.remove('drag');
      const W = innerWidth, v = st.dx / Math.max(1, performance.now() - st.t), dir = st.dx < 0 ? 1 : -1;
      const far = Math.abs(st.dx) > W * .25 || Math.abs(v) > .4;
      if (st.mode === 'mon') { swipeMonth(dir, far); return; }
      if (st.mode === 'p') {
        const nb = ptab + dir;
        if (far && nb >= 0 && nb < PTABS.length) swipePtab(dir, st.dx);
        else { const b = $('fpb'), m = b && b.style.transform.match(/translate3d\((-?[\d.]+)px/); animPB(m ? +m[1] : 0, 0, 280, easeO); }
        return;
      }
      const nb = sub + dir;
      setSub(far && nb >= 0 && nb <= 1 ? nb : sub, 'drag');
    };
    FV.addEventListener('pointerup', end);
    FV.addEventListener('pointercancel', () => { if (g && g.on) end(); g = null; });
    // po potiahnutí nespúšťať ťuknutie na tlačidlo
    FV.addEventListener('click', e => { if (Date.now() - swiped < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
  })();

  /* spodná lišta: ťuknutie alebo posun prsta, bublina ide za prstom (ako v Smenách) */
  (() => {
    const nav = $('ftabs'); let sx = null, moved = false, base = 0, ptrAt = 0;
    nav.addEventListener('pointerdown', e => { sx = e.clientX; moved = false; base = sub * capW(); nav.setPointerCapture && nav.setPointerCapture(e.pointerId); });
    nav.addEventListener('pointermove', e => {
      if (sx == null) return; const dx = e.clientX - sx; if (Math.abs(dx) > 6) moved = true; if (!moved) return;
      const x = Math.max(0, Math.min(capW(), base + dx)); $('fcap').classList.add('drag'); placeCap(x);
      cancelAnimationFrame(fRaf); fAnim = false; setFP(x / capW());          // obsah ide s bublinou
    });
    nav.addEventListener('pointerup', e => {
      if (sx == null) return; const r = nav.getBoundingClientRect(); sx = null; ptrAt = Date.now(); $('fcap').classList.remove('drag');
      setSub(Math.max(0, Math.min(1, Math.floor((e.clientX - r.left - 6) / capW()))), moved ? 'drag' : undefined);
    });
    nav.addEventListener('pointercancel', () => { sx = null; $('fcap').classList.remove('drag'); setSub(sub, 'drag'); });
    // klávesnica (Enter/medzerník na tlačidle) – ťuknutie už vybavil pointerup
    nav.addEventListener('click', e => { if (Date.now() - ptrAt < 500) return; const b = e.target.closest('.ftab'); if (b) setSub(+b.dataset.ftab); });
  })();
  addEventListener('resize', () => { if (PART === 'fin') { placeCap(); if (!fAnim) setFP(FP); } });
  return { show, widget, KEY:FKEY, SCHEMA, syncOk:() => !broken, syncDoc:() => FSYNC.build(F), syncMerge, syncDone };
})();
if (PART === 'fin') FIN.show(); else if (PART === 'home') renderHome();   // widget Financií potrebuje FIN
