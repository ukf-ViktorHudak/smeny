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
// starší index.html z pamäte prehliadača tieto funkcie nepozná: do opravy verzie funguj ako na mobile
if (typeof isPC === 'undefined') { window.isPC = () => false; window.syncPC = () => {}; }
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

  /* ---------- Import výpisu (vlastná podstránka) ---------- */
  const fi = document.createElement('input');
  fi.type = 'file'; fi.accept = '.xml,.ofx,text/xml,application/xml,application/x-ofx'; fi.style.display = 'none';
  document.body.appendChild(fi);
  let impRes = false;
  async function importFile(f) {
    try {
      const p = OFX.parse(OFX.decode(await f.arrayBuffer()));
      const r = OFX.merge(F, p, Date.now(), F.me);
      if (!persist()) { F = norm(JSON.parse(ST.getItem(FKEY) || 'null')); snap = FSYNC.keyMap(F); return; }
      last = r; re(); addCities(r.city);
      const ms = Object.keys(r.months).sort(), mk = ms.length ? ms[ms.length - 1] : r.to.slice(0, 7);
      vy = +mk.slice(0, 4); vm = +mk.slice(5, 7) - 1;
      drawExp(); drawSum(); $('vFExp').scrollTo({ top:0 });
      impRes = true; drawImp(); $('pFImp').scrollTop = 0;
      if (pushOpen !== 'pFImp') openPush('pFImp', !!pushOpen);
    } catch (e) { alert('Import zlyhal: ' + (e.message || e)); }
  }
  fi.onchange = () => { const f = fi.files[0]; fi.value = ''; if (f) importFile(f); };
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // pokrytie: od ktorého dňa stiahnuť ďalší výpis, ktoré mesiace chýbajú, posledných 6 mesiacov
  function covInfo() {
    const now = new Date(), today = iso(now);
    let mx = '', mn = ''; for (const i of F.imp) { if (i.to > mx) mx = i.to; if (!mn || i.from < mn) mn = i.from; }
    const M = [];
    for (let k = 5; k >= 0; k--) { const d = new Date(now.getFullYear(), now.getMonth() - k, 1), y = d.getFullYear(), m = d.getMonth(), mk = `${y}-${String(m + 1).padStart(2, '0')}`;
      M.push({ y, m, mk, c:OFX.month(F.imp, y, m), before:!mn || mk < mn.slice(0, 7) }); }
    if (!mx) return { M, next:null, miss:[], short:'zatiaľ žiadny výpis' };
    const nd = new Date(+mx.slice(0, 4), +mx.slice(5, 7) - 1, +mx.slice(8, 10) + 1), next = iso(nd) <= today ? iso(nd) : null;
    const miss = M.filter(o => !o.before && o.mk < mx.slice(0, 7) && (o.c.st === 'none' || o.c.st === 'gap')).map(o => o.c.st === 'none' ? MN[o.m].toLowerCase() : `dni v mesiaci ${MN[o.m].toLowerCase()}`);
    return { M, next, mx, miss, short:next ? `ďalší výpis stiahni od ${dmy(next)}` : 'výpisy máš až po dnešok' };
  }
  const covL = o => o.before ? '—' : { full:'úplný', wait:'takmer', part:`do ${o.c.to}.`, gap:'medzera', none:'chýba' }[o.c.st];
  const covC = o => o.before ? '' : { full:'ok', wait:'wait', part:'wait', gap:'bad', none:'bad' }[o.c.st];
  function drawImp() {
    const top = `<div class="ptop"><button class="back" data-back>${ICO.l}${impBack}</button></div><div class="ph"><h1>Import výpisu</h1></div>`;
    if (impRes && last) { $('fimp').innerHTML = top + impResult(); return; }
    const C = covInfo();
    const lead = !C.mx ? `<div class="card fnext">${fic(ICO_IN, '#FF9F0A')}<div><b>Stiahni výpis za obdobie, ktoré chceš sledovať</b><span>Napríklad od začiatku minulého mesiaca. Neskôr už len doplníš nové dni.</span></div></div>`
      : C.next ? `<div class="card fnext">${fic(ICO_IN, '#FF9F0A')}<div><b>Stiahni výpis od ${dmy(C.next, true)}</b><span>Posledný import končí ${dmy(C.mx, true)}.${C.miss.length ? ` Chýba ešte: ${esc(C.miss.join(', '))}.` : ''}</span></div></div>`
      : `<div class="card fnext">${fic(IC.ok, '#30D158')}<div><b>Výpisy máš až po dnešok</b><span>Posledný import končí ${dmy(C.mx, true)}.${C.miss.length ? ` Chýba ešte: ${esc(C.miss.join(', '))}.` : ''}</span></div></div>`;
    const grid = C.mx ? `<div class="card fcovc"><b class="fct">Posledných 6 mesiacov</b><div class="fcovg">${C.M.map(o => `<div class="${covC(o)}">${MN[o.m].slice(0, 3).toLowerCase()}<small>${covL(o)}</small></div>`).join('')}</div>
      <div class="fleg"><span><i class="ok"></i>úplný</span><span><i class="wait"></i>neúplný</span><span><i class="bad"></i>chýba</span></div></div>` : '';
    const H = F.imp.slice().sort((a, b) => b.at - a.at).slice(0, 8);
    $('fimp').innerHTML = top + lead + dupCard() + grid + `
      <button class="fdrop" data-fpick>${ICO_IN}<b>Vybrať súbor XML (OFX)</b><span>${matchMedia('(hover: hover)').matches ? 'Súbor sem môžeš aj pretiahnuť myšou. ' : ''}Spracuje sa len v tomto zariadení.</span></button>
      <details class="card fhow"${C.mx ? '' : ' open'}><summary>Ako stiahnuť výpis z Tatra banky</summary><ol>
        <li>V mobile otvor appku Tatra banky a choď na <b>Pohyby</b>.</li>
        <li>Vpravo hore ťukni na <b>filter</b> a vyber rozsah dátumu${C.next ? ` od <b>${dmy(C.next, true)}</b> po dnešok` : ''}.</li>
        <li>Ťukni <b>Exportovať</b> a vyber <b>XML</b>.</li>
        <li>Súbor ulož do <b>Súborov</b>.</li>
        <li>Tu ťukni <b>Vybrať súbor</b> a nájdi ho v Súboroch.</li></ol></details>
      ${H.length ? `<div class="sec">Posledné importy</div><div class="list flst">${H.map(i => `<div class="li" style="cursor:default"><span class="f">${dmy(i.from, i.from.slice(0, 4) !== i.to.slice(0, 4))} – ${dmy(i.to, true)}${sub2(`importované ${new Date(i.at).toLocaleDateString('sk-SK')} · ${cnt(i.n, 'nový', 'nové', 'nových')}${i.dup ? `, ${cnt(i.dup, 'duplicita', 'duplicity', 'duplicít')}` : ''}`)}</span></div>`).join('')}</div>` : ''}`;
  }
  // platby kartou uložené dvakrát zo starších prekrývajúcich sa importov: zoznam na kontrolu + zmazanie novších kópií
  function dupCard() {
    const X = OFX.twins(F).flatMap(g => g.extra).map(i => [i, F.tx[i]]).sort((a, b) => txDay(b[1]).localeCompare(txDay(a[1])) || (b[1].tm || '').localeCompare(a[1].tm || ''));
    if (!X.length) return '';
    return `<div class="card fnext fdup">${fic(IC.del, '#FF9F0A')}<div><b>${cnt(X.length, 'platba je uložená dvakrát', 'platby sú uložené dvakrát', 'platieb je uložených dvakrát')}</b>
      <span>Prišli z prekrývajúcich sa výpisov. Zmaže sa novšia kópia, staršia ostane aj so zaradením.</span>
      <details><summary>Zobraziť zoznam</summary><div class="fdupl">${X.map(([, t]) => `<div><span>${dmy(txDay(t))} ${esc(t.tm || '')} · ${esc(shown(t))}</span><b>${money(t.a, t.cur)}</b></div>`).join('')}</div></details>
      <button class="btn blue" data-fdedup>Zmazať ${cnt(X.length, 'kópiu', 'kópie', 'kópií')}</button></div></div>`;
  }
  // výsledok importu: číslo a očíslované kroky, čo treba dokončiť
  function impResult() {
    const r = last, ms = Object.keys(r.months).sort();
    let nez = 0, pend = 0;
    for (const id of r.ids) { const c = CAT.cls(P, id); if (!c) continue; if (c.ty === 'pend') pend++; else if (c.ty === 'exp' && c.cat === NEZ) nez++; }
    const g = CAT.groups(P).length, own = CAT.askOwn(P).length, auto = Math.max(0, r.n - nez - pend);
    const S = []; let k = 0;
    const step = (attr, t, s) => `<button class="fstep" ${attr}><span class="n">${++k}</span><span class="f"><b>${t}</b>${s ? `<span>${s}</span>` : ''}</span>${ICO.chev}</button>`;
    if (g) S.push(step('data-fzar', `Zaradiť ${cnt(g, 'obchod', 'obchody', 'obchodov')}`, 'jednou voľbou sa zaradia aj ďalšie platby z obchodu'));
    else if (nez) S.push(step(`data-igo="c:${NEZ}"`, `Zaradiť ${cnt(nez, 'nezaradený výdavok', 'nezaradené výdavky', 'nezaradených výdavkov')}`, ''));
    if (pend) S.push(step('data-igo="todo"', `Rozhodnúť o ${cnt(pend, 'platbe', 'platbách', 'platbách')} od ľudí`, 'vrátenie za nákup, iný príjem alebo ignorovať'));
    if (own) S.push(step('data-igo="todo"', `Potvrdiť ${cnt(own, 'neznámy účet', 'neznáme účty', 'neznámych účtov')}`, 'je to tvoj účet?'));
    if (auto) S.push(`<div class="fstep"><span class="n ok">${IC.ok}</span><span class="f"><b>${cnt(auto, 'pohyb sa zaradil sám', 'pohyby sa zaradili samy', 'pohybov sa zaradilo samo')}</b></span></div>`);
    const mk = ms.length ? ms[ms.length - 1] : r.to.slice(0, 7);
    return `<div class="card fres2"><div class="k">Import hotový · ${dmy(r.from)} – ${dmy(r.to, true)}</div>
        <div class="v">${cnt(r.n, 'nový pohyb', 'nové pohyby', 'nových pohybov')}</div>
        <div class="s">${[cnt(r.dup, 'duplicita preskočená', 'duplicity preskočené', 'duplicít preskočených'), ...ms.map(x => `${MN[+x.slice(5) - 1].toLowerCase()} ${r.months[x]}`)].join(' · ')}</div></div>
      ${S.length ? `${k ? '<div class="sec">Ešte treba dokončiť</div>' : ''}<div class="list fsteps">${S.join('')}</div>` : ''}
      ${r.bad ? `<p class="note">${cnt(r.bad, 'pohyb sa nedal prečítať', 'pohyby sa nedali prečítať', 'pohybov sa nedalo prečítať')} a ${r.bad === 1 ? 'bol vynechaný' : 'boli vynechané'}.</p>` : ''}
      ${r.est ? '<p class="note">Výpis neobsahoval obdobie (DTSTART/DTEND), pokrytie som odhadol z dátumov pohybov.</p>' : ''}
      <button class="btn blue" data-idone>Pozrieť ${MN[+mk.slice(5) - 1].toLowerCase()}</button>
      <button class="btn gray" data-iagain>Importovať ďalší výpis</button>`;
  }
  let impBack = 'Výdavky';
  function openImp(stack) { impRes = false; impBack = stack ? 'Nastavenia' : 'Výdavky'; drawImp(); openPush('pFImp', !!stack); }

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
  let flt = { q:'', c:'', s:null };
  const ICO_SRT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>';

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
    return `<div class="card fbig"><div class="k">Minuté</div><div class="v">${eur(s.net)}</div>
      <div class="s">${cnt(n, 'pohyb', 'pohyby', 'pohybov')}${ok ? ' · <span class="fok">celý mesiac</span>' : ''}</div>${x.length ? `<div class="s2">${esc(x.join(' · '))}</div>` : ''}</div>`;
  }

  // tlačidlo na hromadné zaradenie (všetky mesiace naraz)
  function zarBtn() {
    const g = CAT.groups(P); if (!g.length) return '';
    return `<button class="btn blue fzarb" data-fzar>Zaradiť podľa obchodu (${cnt(g.length, 'obchod', 'obchody', 'obchodov')})</button>`;
  }
  // obrazovka „Zaradiť“: nezaradené výdavky zo všetkých mesiacov zoskupené podľa obchodu / účtu
  let zarL = [];
  let zarBack = 'Výdavky';
  function drawZar(back) {
    if (back) zarBack = back;
    zarL = CAT.groups(P);
    const opts = F.cats.filter(c => c.id !== NEZ).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    const n = zarL.reduce((a, g) => a + g.n, 0);
    $('fzar').innerHTML = `<div class="ptop"><button class="back" data-back>${ICO.l}${zarBack}</button></div>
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

  /* ---------- Zoznam platieb: ovládanie (nastavenie len v tomto zariadení, kľúč planovac-fin-vzhlad) ----------
     Ikonka kategórie, typ platby, čas a čisté názvy sú pevné (Viktor, 27. 12. 2026); staré uložené voľby ic, kind, time, clean sa ignorujú. */
  const VZK = 'planovac-fin-vzhlad';
  const VZ = Object.assign({ zar:'tap', merge:true, sort:'d' }, (() => { try { return JSON.parse(localStorage.getItem(VZK)) || {}; } catch (e) { return {}; } })());
  const saveVZ = () => { try { localStorage.setItem(VZK, JSON.stringify(VZ)); } catch (e) {} };
  /* ---------- Mesto platby kartou (nový kľúč planovac-fin-mesto { idPohybu:'mesto' }, len v tomto zariadení) ----------
     Pohyby v planovac-fin sa nemenia. Mesto sa doplní pri importe výpisu, aj pre platby, ktoré už sú uložené. */
  const MSK = 'planovac-fin-mesto';
  let MESTA = (() => { try { const o = JSON.parse(ST.getItem(MSK) || 'null'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } })();
  function addCities(c) {
    let ch = false; for (const id in c) if (typeof c[id] === 'string' && c[id] && MESTA[id] !== c[id]) { MESTA[id] = c[id].slice(0, 40); ch = true; }
    if (ch) try { ST.setItem(MSK, JSON.stringify(MESTA)); } catch (e) {}
  }
  // „BRATISLAVA PE“ → „Bratislava PE“, „Bernolakovo“ ostane
  const city = id => { const c = MESTA[id]; return typeof c === 'string' && c ? c.split(' ').map(w => w.length > 2 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w).join(' ') : ''; };
  // zobrazený názov: prezývka účtu, inak čistý názov obchodu (pôvodný ostáva v dátach a v detaile)
  const shown = t => { const l = CAT.label(F, t) || ''; return t.iban && F.nick && F.nick[t.iban] ? l : CAT.cleanName(l); };
  const LSV = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const CIC = { cart:LSV('<path d="M3 4h2l2.4 11h10.2l2-8H6.2"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>'), fork:LSV('<path d="M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M16 21V3c-2 1-3 4-3 7h3"/>'),
    bus:LSV('<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M8 21v-3M16 21v-3"/>'), med:LSV('<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/>'),
    fuel:LSV('<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8l3 2v7a1.5 1.5 0 0 0 3 0V8l-3-3"/>'), rep:LSV('<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/>'),
    tick:LSV('<path d="M4 8a2 2 0 0 0 0 4v4h16v-4a2 2 0 0 0 0-4V4H4z"/><path d="M14 4v12"/>'), park:LSV('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M10 16V8h3a2.5 2.5 0 0 1 0 5h-3"/>'),
    sport:LSV('<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/>'), shirt:LSV('<path d="M8 3l-5 4 3 4 2-1v11h8V10l2 1 3-4-5-4a4 4 0 0 1-8 0z"/>'), drop:LSV('<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>'),
    home:LSV('<path d="M3 11l9-7 9 7M5 10v10h14V10"/>'), bolt:LSV('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'), gift:LSV('<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13M12 8S10 3 7.5 4.5 9 8 12 8zM12 8s2-5 4.5-3.5S15 8 12 8z"/>'),
    book:LSV('<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>'), plane:LSV('<path d="M10 14L3 11l1-2 8 1 4-6h2l-2 7 5 1v2l-5 1 2 7h-2l-4-6-8 1-1-2 7-3"/>'),
    q:LSV('<path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>'), dots:LSV('<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>') };
  const CIK = [[/JEDL|POTRAVIN|NAKUP/, 'cart'], [/RESTAUR|BISTRO|KAV|JEDALE|OBED/, 'fork'], [/DOPRAV|MHD|VLAK|TAXI/, 'bus'], [/ZDRAV|LEKAR|LIEK/, 'med'], [/BENZIN|PALIV|NAFT|AUTO/, 'fuel'],
    [/PREDPLAT|STREAM/, 'rep'], [/ZABAV|KINO|KULT/, 'tick'], [/PARKOV/, 'park'], [/SPORT|FIT/, 'sport'], [/OBLEC|MODA|TOPAN/, 'shirt'], [/DROGER|KOZMET|HYGIEN/, 'drop'],
    [/BYVAN|NAJOM|ENERG|DOMAC/, 'home'], [/ELEKTR|TECHN/, 'bolt'], [/DAR/, 'gift'], [/VZDELA|SKOL|KNIH/, 'book'], [/CEST|DOVOLEN|LET/, 'plane'], [/NEZARAD/, 'q'], [/INE|OSTATN/, 'dots']];
  // ikonka kategórie: podľa názvu kategórie, inak prvé písmeno
  function catIc(id) {
    const c = catOf(id), n = CAT.nrm(c.name), k = (CIK.find(([r]) => r.test(n)) || [])[1];
    const g = id === NEZ ? CIC.q : k ? CIC[k] : `<b>${esc((c.name || '?').charAt(0).toUpperCase())}</b>`;
    return `<span class="fci${c.h >= 0 && id !== NEZ ? '' : ' gray'}"${c.h >= 0 ? ` style="--h:${c.h}"` : ''}>${g}</span>`;
  }
  const TYI = { card:LSV('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/>'), web:LSV('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
    tr:LSV('<path d="M4 8h14l-3-3M20 16H6l3 3"/>'), oth:LSV('<path d="M5 12h14M13 6l6 6-6 6"/>') };
  const TYN = { card:'karta', web:'online', tr:'prevod', oth:'iný pohyb' };
  const kindOf = t => t.card ? (/E-?COMM|INTERNET/i.test(t.memo || '') ? 'web' : 'card') : t.iban || t.acct ? 'tr' : 'oth';
  const kindIc = t => { const k = kindOf(t); return `<i class="fk" title="${TYN[k]}" aria-label="${TYN[k]}">${TYI[k]}</i>`; };

  let grpOpen = {}, sortOpen = false;
  const SRT = { d:'Dátum', a:'Suma', n:'Obchod' };
  // jeden riadok pohybu (riadok C: ikonka kategórie, názov, typ platby · kategória · čas)
  function txRowE(id, t, kid) {
    const c = CAT.cls(P, id), isC = c.ty === 'exp' || c.ty === 'ref', nc = !(isC || c.ty === 'pend');
    const am = `<div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</div>`;
    if (kid) return `<button class="li ftx fkid${t.off ? ' off' : ''}" data-id="${id}"><div class="f"><div class="nm">${t.tm ? esc(t.tm) : dmy(txDay(t))}${t.note ? ' · ' + esc(t.note) : ''}</div></div>${am}</button>`;
    const lab = isC ? (c.ty === 'ref' ? `<span class="ty">Vrátenie</span> · ` : '') + esc(catOf(c.cat).name) : `<span class="ty${c.ty === 'pend' ? ' pend' : ''}">${TY[c.ty]}</span>`;
    const s = [t.tm, t.note, t.fcur ? money(t.fa, t.fcur) : '', !t.card && kindOf(t) === 'tr' ? OFX.nocard(t.memo) : ''].filter(Boolean).map(esc);
    return `<button class="li ftx${nc ? ' nc' : ''}${t.off ? ' off' : ''}" data-id="${id}">${isC ? catIc(c.cat) : `<span class="fci gray">${TYI[kindOf(t)]}</span>`}<div class="f"><div class="nm">${esc(shown(t))}</div><div class="s">${kindIc(t)}${[lab, ...s].join(' · ')}</div></div>${am}</button>`;
  }
  // nezaradené výdavky mesiaca: idú hore do „Na zaradenie“
  const isInbox = (id, t, mk) => { if (t.off) return false; const c = CAT.cls(P, id); return c.ty === 'exp' && c.cat === NEZ && c.catBy !== 'man' && c.mk === mk; };
  // návrhy kategórií: podobný obchod (ak je), potom najčastejšie kategórie mesiaca
  function sugCats(t, mk) {
    const sg = CAT.similar(P, t), best = sg && P.cats[sg.cat] ? sg.cat : null;
    const s = CAT.month(P, mk), L = F.cats.filter(c => c.id !== NEZ && c.id !== best).sort((a, b) => (s.byCat[b.id] || 0) - (s.byCat[a.id] || 0)).map(c => c.id);
    return { best, L:(best ? [best] : []).concat(L).slice(0, 3) };
  }
  function inboxHtml(L, mk) {
    const sw = VZ.zar === 'swipe';
    let h = `<div class="sec finbh"><span>Na zaradenie <b class="fcnt">${L.length}</b></span><span>${sw ? '→ návrh · ← iná' : 'ťukni na kategóriu'}</span></div><div class="list finb">`;
    for (const [id, t] of L) {
      const g = sugCats(t, mk), r = txRowE(id, t);
      if (sw) { const c0 = g.L[0];
        h += `<div class="fsw" data-sw="${id}" data-c="${c0 || ''}"><div class="fsa"><div class="l">${ICO_OK}${c0 ? esc(P.cats[c0].name) : 'Vybrať'}</div><div class="r">Iná kategória</div></div>${r}</div>`; }
      else h += `<div class="fib">${r}<div class="fsugc">${g.L.map((c, i) => `<button class="chip${i === 0 && g.best ? ' best' : ' gray'}" data-qc="${id}" data-c="${c}">${sq(c)}${esc(P.cats[c].name)}</button>`).join('')}<button class="chip gray" data-id="${id}">Iná…</button></div></div>`;
    }
    return h + '</div>';
  }
  const ICO_OK = LSV('<path d="M5 12l5 5 9-10"/>');
  // rýchle zaradenie: pri obchode pravidlo (platí aj pre ďalšie platby, ako „Zaradiť podľa obchodu“), inak len táto platba
  function quickCat(id, cat) {
    const t = F.tx[id]; if (!t || !P.cats[cat] || cat === NEZ) return;
    const nm = shown(t); let all2 = false;
    if (t.card || !t.iban) { const q = CAT.suggest(t); if (q && !CAT.generic(q) && CAT.addRule(F, q, cat)) { delete t.cat; all2 = true; } }
    if (!all2) t.cat = cat;
    save(); redraw(); toast(`${nm} → ${P.cats[cat].name}${all2 ? ' (aj ďalšie platby)' : ''}`);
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
    const am = v => v === '' ? s.net : v.slice(0, 2) === 'c:' ? s.byCat[v.slice(2)] : 0;
    return `<div class="fchips" id="fchips">${L.map(([v, l, cid]) => `<button class="chip gray${flt.c === v ? ' fon' : ''}" data-fflt="${esc(v)}">${cid ? sq(cid) : ''}${esc(l)}${am(v) > 0 ? ` <small>${eur0(am(v))}</small>` : ''}</button>`).join('')}</div>`;
  }

  /* počítač: detail platby stojí vedľa zoznamu; v zozname je vždy jedna vybraná (po zmene mesiaca alebo filtra prvá) */
  const docked = () => isPC() && PART === 'fin' && sub === 0 && !!F.tx[txId];
  const nopick = () => isPC() && PART === 'fin' && sub === 0 && !F.tx[txId] && all().length > 0;
  let pickKey = '', ptr = false;
  addEventListener('pointerdown', () => { ptr = true; }, true);
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { ptr = false; }, true);
  // poznámka sa uloží pri kliknutí inam; zoznam sa prekreslí až po kliknutí, inak by sa kliknutie stratilo
  function redrawSoon() { if (isPC() && ptr) addEventListener('pointerup', () => setTimeout(redraw, 30), { once:true }); else redraw(); }
  function markTx() { $('flist').querySelectorAll('[data-id]').forEach(r => r.classList.toggle('pick', docked() && r.dataset.id === txId)); }
  function pickTx(ids) {
    if (!isPC() || openSh === 'sFTx') return;
    const k = [mkey(), flt.c, flt.q].join('|');
    if (k !== pickKey || !F.tx[txId]) {
      pickKey = k;
      if (!ids.includes(txId)) { const r = $('flist').querySelector('[data-id]'); txId = r ? r.dataset.id : ids[0] || null; }
      if (txId) { drawTx(); $('ftxb').scrollTop = 0; }
    }
    markTx(); syncPC();
  }
  function drawList() {
    if (!flt.s) flt.s = VZ.sort || 'd';
    const mk = mkey(), q = CAT.nrm(flt.q), srt = flt.s;
    let list = all().filter(([id, t]) => CAT.cls(P, id).mk === mk || txDay(t).slice(0, 7) === mk);
    if (flt.c) list = list.filter(([id]) => { const c = CAT.cls(P, id); return flt.c[0] === 't' ? c.ty === flt.c.slice(2) : (c.ty === 'exp' || c.ty === 'ref') && c.cat === flt.c.slice(2); });
    if (q) list = list.filter(([, t]) => CAT.nrm([t.shop, CAT.label(F, t), shown(t), t.memo, t.note].join(' ')).includes(q));
    const tk = t => txDay(t) + (t.tm || '');
    list.sort(srt === 'a' ? (a, b) => b[1].a - a[1].a : srt === 'n' ? (a, b) => shown(a[1]).localeCompare(shown(b[1]), 'sk') || tk(b[1]).localeCompare(tk(a[1])) : (a, b) => tk(b[1]).localeCompare(tk(a[1])));
    const ids = list.map(x => x[0]);
    let h = '';
    if (flt.c && flt.c[0] === 'c') { const v = CAT.month(P, mk).byCat[flt.c.slice(2)]; if (v) h += `<div class="note">${esc(catOf(flt.c.slice(2)).name)}: spolu ${eur(v)} v tomto mesiaci</div>`; }
    if (flt.c === 'c:' + NEZ) h += zarBtn();
    // nezaradené výdavky mesiaca hore, so zaradením jedným ťuknutím / potiahnutím
    if (!flt.c && !q) { const L = list.filter(([id, t]) => isInbox(id, t, mk)); if (L.length) { h += inboxHtml(L, mk); list = list.filter(([id, t]) => !isInbox(id, t, mk)); } }
    if (srt !== 'd') { if (list.length) h += `<div class="list">${list.map(([id, t]) => txRowE(id, t)).join('')}</div>`; }
    else {
      // súčet výdavkov dňa (len výdavky − vrátenia zo zobrazených pohybov, aj tých hore v „Na zaradenie“)
      const dsum = {};
      for (const [id, t] of all()) { if (t.off || txDay(t).slice(0, 7) !== mk && CAT.cls(P, id).mk !== mk) continue; const c = CAT.cls(P, id);
        if (flt.c && !list.some(x => x[0] === id)) continue; if (q && !list.some(x => x[0] === id)) continue;
        if (c.ty === 'exp') dsum[txDay(t)] = (dsum[txDay(t)] || 0) + t.a; else if (c.ty === 'ref') dsum[txDay(t)] = (dsum[txDay(t)] || 0) - t.a; }
      const td = new Date(), dk = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`, today = dk(td), yest = dk(new Date(td.getFullYear(), td.getMonth(), td.getDate() - 1));
      const days = [...new Set(list.map(([, t]) => txDay(t)))];
      for (const d of days) {
        const w = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay(), ds = Math.round((dsum[d] || 0) * 100) / 100;
        h += `<div class="sec fday"><span>${d === today ? 'Dnes · ' : d === yest ? 'Včera · ' : DW[w] + ' '}${dmy(d)}${d.slice(0, 7) !== mk ? ' ' + d.slice(0, 4) : ''}</span>${ds > 0 ? `<span>−${eur(ds)}</span>` : ''}</div><div class="list">`;
        const D = list.filter(([, t]) => txDay(t) === d), done = new Set();
        for (const [id, t] of D) {
          if (done.has(id)) continue;
          const c = CAT.cls(P, id), key = `${d}|${shown(t)}|${c.ty}|${c.cat}`;
          const G = VZ.merge && c.ty === 'exp' && !t.off && !t.fcur && t.t === 'D' ? D.filter(([i2, x]) => !done.has(i2) && !x.off && !x.fcur && x.t === 'D' && `${d}|${shown(x)}|${CAT.cls(P, i2).ty}|${CAT.cls(P, i2).cat}` === key) : [];
          if (G.length > 1) {
            G.forEach(([i2]) => done.add(i2));
            const sum = Math.round(G.reduce((a, [, x]) => a + x.a, 0) * 100) / 100, same = G.every(([, x]) => x.a === t.a), op = !!grpOpen[key];
            h += `<div class="fgrp${op ? ' open' : ''}"><button class="li ftx" data-grp="${esc(key)}" aria-expanded="${op}">${catIc(c.cat)}<div class="f"><div class="nm">${esc(shown(t))}<b class="fcnt">${G.length}×</b></div>
              <div class="s">${kindIc(t)}${esc(catOf(c.cat).name)} · ${same ? `${G.length} × ${money(t.a, t.cur)}` : cnt(G.length, 'platba', 'platby', 'platieb')}</div></div><div class="r am">−${eur(sum)}</div><span class="fchv">${ICO.r}</span></button>
              ${op ? `<div class="fkids">${G.map(([i2, x]) => txRowE(i2, x, true)).join('')}</div>` : ''}</div>`;
          } else { done.add(id); h += txRowE(id, t); }
        }
        h += '</div>';
      }
    }
    if (!list.length && !h.includes('finb')) h = `<div class="note" style="text-align:center;margin:14px 4px">${flt.q || flt.c ? 'Nič sa nenašlo.' : 'V tomto mesiaci nie sú žiadne pohyby.'}</div>`;
    $('flist').innerHTML = h;
    bindSw(); pickTx(ids);
  }
  // potiahnutie riadku v „Na zaradenie“: doprava = navrhnutá kategória, doľava = vybrať inú (detail)
  let swUsed = 0;
  function bindSw() {
    for (const w of $('flist').querySelectorAll('.fsw')) {
      const r = w.querySelector('.ftx'); let g = null;
      r.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button) return; g = { x:e.clientX, y:e.clientY, on:false, dx:0 }; });
      r.addEventListener('pointermove', e => {
        if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y;
        if (!g.on) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g = null; return; } if (Math.abs(dx) > 10) { g.on = true; r.setPointerCapture && r.setPointerCapture(e.pointerId); r.style.transition = 'none'; } else return; }
        g.dx = dx; r.style.transform = `translate3d(${dx}px,0,0)`; w.classList.toggle('lt', dx < 0);
      });
      const end = () => {
        if (!g) return; const on = g.on, dx = g.dx; g = null; r.style.transition = ''; if (!on) return;
        swUsed = Date.now();
        if (dx > 90 && w.dataset.c) { r.style.transform = 'translate3d(110%,0,0)'; setTimeout(() => quickCat(w.dataset.sw, w.dataset.c), 200); }
        else { r.style.transform = ''; if (dx < -90 || (dx > 90 && !w.dataset.c)) openTx(w.dataset.sw); }
      };
      r.addEventListener('pointerup', end); r.addEventListener('pointercancel', end);
    }
  }

  // horná karta Výdavkov pre mesiac o d vedľa zobrazeného (susedné karty idú pri potiahnutí za prstom)
  function topCard(d) {
    const y0 = vy, m0 = vm, x = new Date(vy, vm + d, 1); vy = x.getFullYear(); vm = x.getMonth();
    const mk = mkey(), n = all().filter(([, t]) => txDay(t).slice(0, 7) === mk).length;
    const h = n ? spentCard(n) : `<div class="card fcov bad"><i></i><div><b>${d ? `${MN[vm]} ${vy}: ` : ''}V tomto mesiaci nie sú žiadne pohyby</b>${OFX.month(F.imp, vy, vm).st === 'none' ? '<span>Za tento mesiac nie je importovaný výpis.</span>' : ''}</div></div>`;
    vy = y0; vm = m0; return h;
  }
  // pás mesiacov pod hlavičkou: suma a pokrytie výpisom, ťuknutím sa vyberie mesiac
  function strip() {
    let lo = '', hi = '';
    for (const [, t] of all()) { const d = txDay(t).slice(0, 7); if (!lo || d < lo) lo = d; if (d > hi) hi = d; }
    for (const i of F.imp) { if (!lo || i.from.slice(0, 7) < lo) lo = i.from.slice(0, 7); if (i.to.slice(0, 7) > hi) hi = i.to.slice(0, 7); }
    if (!lo) return '';
    const now = new Date(), cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, mk = mkey();
    // ako v kalendári: všetky mesiace od januára minulého roka po december budúceho (aj bez výpisu)
    const a0 = `${now.getFullYear() - 1}-01`, b0 = `${now.getFullYear() + 1}-12`;
    if (a0 < lo) lo = a0; if (b0 > hi) hi = b0; if (mk > hi) hi = mk; if (mk < lo) lo = mk;
    const L = []; let y = +lo.slice(0, 4), m = +lo.slice(5, 7) - 1;
    while (L.length < 120) { const k = `${y}-${String(m + 1).padStart(2, '0')}`; L.push([y, m, k]); if (k >= hi) break; if (++m > 11) { m = 0; y++; } }
    const ny = now.getFullYear();
    return `<div class="fstrip">${L.map(([y, m, k]) => { const st = OFX.month(F.imp, y, m).st, v = CAT.month(P, k).net;
      const fut = k > cur, dt = st === 'full' ? 'ok' : st !== 'none' ? 'wait' : fut ? 'off' : 'bad';
      return `<button data-fmi="${k}" class="${[k === mk ? 'on' : '', k === cur ? 'now' : '', fut ? 'fut' : ''].join(' ').trim()}"${k === mk ? ' aria-current="true"' : ''}><span>${MN[m].slice(0, 3).toLowerCase()}${y !== ny ? ` <i>’${String(y).slice(2)}</i>` : ''}</span>
        <small><span class="fdt ${dt}"></span>${st === 'none' && !v ? '—' : eur0(v)}</small></button>`; }).join('')}</div>`;
  }
  // pás sa dá voľne posúvať prstom, mesiac sa vyberie až ťuknutím; vybraný mesiac sa posunie do stredu
  function centerStrip(root, sx) {
    const s = root.querySelector('.fstrip'), b = s && s.querySelector('.on'); if (!b) return;
    if (sx != null) s.scrollLeft = sx;
    const sr = s.getBoundingClientRect(), br = b.getBoundingClientRect();
    const to = Math.max(0, s.scrollLeft + br.left + br.width / 2 - (sr.left + sr.width / 2));
    if (sx == null || matchMedia('(prefers-reduced-motion: reduce)').matches) s.scrollLeft = to; else s.scrollTo({ left:to, behavior:'smooth' });
  }
  // potiahnutie po hlavičke mesiaca a po hornej karte (.fmz) prepína mesiac, inde Výdavky ↔ Prehľad
  const monthHd = exp => abar + `<div class="hd c fmz"><h1>${MN[vm]} <small>${vy}</small></h1>${exp
      ? `<div class="fhb"><button class="gb" data-fimp aria-label="Import výpisu">${ICO_IN}</button><button class="gb" data-fset aria-label="Nastavenia Financií">${ICO.set}</button></div>`
      : `<div class="mp"><button class="gb" data-fmv="-1" aria-label="Predchádzajúci mesiac">${ICO.l}</button><button class="gb" data-fmv="1" aria-label="Ďalší mesiac">${ICO.r}</button></div>`}</div>`;
  const edges = `<button class="fedge l" data-fmv="-1" aria-label="Predchádzajúci mesiac">${ICO.l}</button><button class="fedge r" data-fmv="1" aria-label="Ďalší mesiac">${ICO.r}</button>`;
  function drawExp() {
    if (!flt.s) flt.s = VZ.sort || 'd';
    const mk = mkey();
    const list = all().filter(([, t]) => txDay(t).slice(0, 7) === mk);
    let h = monthHd(true);
    if (!all().length) {
      $('fexp').innerHTML = h + empty(ICO_RC, 'Zatiaľ tu nie sú žiadne pohyby',
        'Stiahni z Tatra banky export pohybov vo formáte XML (OFX) a načítaj ho sem. Súbor sa spracuje len v tomto zariadení.',
        `<button class="btn blue fimp" data-fimp>${ICO_IN}Importovať výpis</button>`)
        + `<button class="lnk" data-fset style="align-self:center">Nastavenia Financií</button>`;
      return;
    }
    h += strip() + `<div class="fcar fmz" id="fcar"><div class="ftrk" id="ftrk">${[-1, 0, 1].map(topCard).join('')}</div>${edges}</div>`;
    h += todoCard();
    h += `<div class="fsq"><input class="inp" id="fq" type="search" placeholder="Hľadať obchod alebo popis" value="${esc(flt.q)}" autocomplete="off"><button class="fsortb" data-fsort aria-expanded="${sortOpen}">${ICO_SRT}${SRT[flt.s || 'd']}</button></div>`
      + (sortOpen ? `<div class="list fsortm">${Object.entries({ d:'Dátum (najnovšie hore)', a:'Suma (najvyššie hore)', n:'Obchod (A – Z)' }).map(([k, l]) => `<button class="li${(flt.s || 'd') === k ? ' on' : ''}" data-fso="${k}"><span class="f">${l}</span>${(flt.s || 'd') === k ? ICO_OK : ''}</button>`).join('')}</div>` : '') + chips();
    h += `<div class="stack" id="flist"></div>`;
    const sl = $('fexp').querySelector('.fstrip'), sx = sl ? sl.scrollLeft : null;
    $('fexp').innerHTML = h; centerStrip($('fexp'), sx);
    const cc = $('ftrk').children[1]; $('fcar').style.height = cc.offsetHeight + 'px';
    const fc = $('fchips').querySelector('.fon'); if (fc && fc.offsetLeft > $('fchips').clientWidth - 40) $('fchips').scrollLeft = fc.offsetLeft - 16;
    drawList();
  }
  function redraw() { re(); const y = $('vFExp').scrollTop, ys = $('vFSum').scrollTop; drawExp(); drawSum(); $('vFExp').scrollTop = y; $('vFSum').scrollTop = ys; if (txId && (openSh === 'sFTx' || docked())) drawTx(); const on = id => $(id).classList.contains('on'); if (on('pFSet')) drawSet(); if (on('pFSub')) drawSub(); if (on('pFImp') && !impRes) drawImp(); if (on('pFZar')) drawZar(); if (on('pFLim')) drawLim(); if (on('pFRep')) drawRep(); }

  /* ---------- Prehľad: záložky Mesiac | Kategórie | Trendy ---------- */
  // príjem zo smien za mesiac: to isté číslo ako v Prehľade smien (čistý odhad, bez daní hrubý),
  // dáta smien sa len čítajú cez stats() z index.html, nič sa v nich nemení
  function smInc(y, m) {
    if (FO) { const v = SUM.totals(P, `${y}-${String(m + 1).padStart(2, '0')}`).inc; return v > 0 ? { v, vyp:true, net:true, tips:0 } : null; }
    if (typeof stats !== 'function' || typeof S === 'undefined') return null;
    const R = stats(y, m); if (!S.cats.some(c => R.P[c.id] && R.P[c.id].d) && !R.bon && !R.adj) return null;
    const val = Q => Math.round((S.tax.on ? Q.net : Q.earn) * 100) / 100, n = new Date();
    // aktuálny mesiac: len to, čo je odpracované k dnešku (kalendár ďalej je len plán); celé mesačné odvody sa
    // odpočítajú hneď, takže na začiatku mesiaca môže byť čistý zárobok záporný. Ručná faktúra má prednosť (stats).
    if (y === n.getFullYear() && m === n.getMonth()) { const T = stats(y, m, todayKey()); const od = T.zp + T.sp; return { v:val(T), plan:val(R), cur:true, T, od, odv:!!S.tax.on && od > 0 && T.earn < od, net:!!S.tax.on, tips:T.tips }; }
    return { v:val(R), net:!!S.tax.on, tips:R.tips };
  }
  // súhrn mesiaca pre widget na Úvode (len čítanie); bez argumentov aktuálny mesiac
  function widget(y, m) {
    if (!all().length) return null;
    const n = new Date(); if (y == null) { y = n.getFullYear(); m = n.getMonth(); }
    const mk = `${y}-${String(m + 1).padStart(2, '0')}`;
    if (OFX.month(F.imp, y, m).st === 'none') return { none:true };
    const s = SUM.totals(P, mk), I = smInc(y, m);
    const top = Object.entries(s.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1])[0];
    let np = 0; for (const [id] of all()) { const c = CAT.cls(P, id); if (c.ty === 'exp' && c.mk === mk && !F.tx[id].off) np++; }
    return { n:np, inc:I ? I.v : null, net:!!(I && I.net), vyp:!!(I && I.vyp), spent:s.net, left:I ? Math.round((I.v - s.net) * 100) / 100 : null, top:top ? catOf(top[0]).name : '' };
  }
  // podklady pre úlohy na Úvode (len čítanie): dokedy je výpis a platby bez kategórie v tomto alebo minulom mesiaci
  const inboxOf = mk => all().filter(([id, t]) => isInbox(id, t, mk)).sort((a, b) => (txDay(b[1]) + (b[1].tm || '')).localeCompare(txDay(a[1]) + (a[1].tm || '')));
  function inboxNow() {
    const n = new Date();
    for (const k of [0, -1]) { const d = new Date(n.getFullYear(), n.getMonth() + k, 1), mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, L = inboxOf(mk); if (L.length) return { L, mk, m:d.getMonth(), now:!k }; }
    return null;
  }
  function home() {
    const to = covInfo().mx || '', I = inboxNow();
    const age = to ? Math.round((Date.UTC(...todayKey().split('-').map((x, i) => i === 1 ? x - 1 : +x)) - Date.UTC(...to.split('-').map((x, i) => i === 1 ? x - 1 : +x))) / 864e5) : 0;
    return { to, age, un:I ? { n:I.L.length, names:I.L.slice(0, 2).map(([, t]) => shown(t)), m:I.m, now:I.now } : null };
  }
  let ptab = 0, selDay = null, opn = { cum:isPC() };   // opn = rozbalené časti Prehľadu (len v pamäti)
  const PTABS = ['Mesiac', 'Trendy', 'Obdobie'];
  const MS = ['jan', 'feb', 'mar', 'apr', 'máj', 'jún', 'júl', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const DWS = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];
  const eur0 = v => Math.round(v).toLocaleString('sk-SK') + ' €';
  const r2 = n => Math.round(n * 100) / 100;
  const ins = (k, ic, t, s, go) => `<button class="fin1"${go ? ` data-fins="${go}"` : ''}><span class="fic ${k}">${ic}</span><span class="t"><b>${esc(t)}</b><span>${esc(s)}</span></span>${go ? `<span class="ch">${ICO.r}</span>` : ''}</button>`;
  // hlavná práca mesiaca (najviac odpracovaných dní) a jej sadzba zo smien – len čítanie
  function mainJob(y, m) {
    if (FO || typeof stats !== 'function' || typeof S === 'undefined' || typeof cv !== 'function') return null;
    const R = stats(y, m), mk = `${y}-${String(m + 1).padStart(2, '0')}`; let best = null;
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
  const colBr = () => isPC() ? '</div><div class="stack">' : '';   // počítač: odtiaľto druhý stĺpec
  function drawSum() {
    if (!all().length) {
      $('fsum').innerHTML = abar + `<div class="hd"><h1>Prehľad</h1></div>` + empty(ICO.stat, 'Zatiaľ nie je čo zobraziť', 'Grafy a štatistiky sa ukážu po importe výpisu vo Výdavkoch.');
      return;
    }
    const X = ctx();
    // Obdobie nepatrí k mesiacu: bez hlavičky mesiaca a bez pásu mesiacov
    let h = (ptab === 2 ? abar + `<div class="hd c"><h1>Za obdobie</h1></div>` : monthHd(false) + strip()) + `<div class="seg fseg">${PTABS.map((l, i) => `<button data-ptab="${i}"${i === ptab ? ' class="on"' : ''}>${l}</button>`).join('')}</div>`;
    const tb = [tabMonth, tabTrend, tabRange][ptab](X);
    h += `<div class="stack" id="fpb">${isPC() ? `<div class="pc2"><div class="stack">${tb}</div></div>` : tb}</div>`;
    const sl = $('fsum').querySelector('.fstrip'), sx = sl ? sl.scrollLeft : null;
    $('fsum').innerHTML = h; centerStrip($('fsum'), sx);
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
    return `<div class="fstat${c.st === 'gap' ? ' bad' : ''}"><i></i><span>${w.join(', ').replace(/^./, m => m.toUpperCase()).replace(/\.?$/, '.')}${go ? ` <button class="lnk" data-fgo="${go}">Zaradiť</button>` : ''}</span></div>`;
  }

  /* --- Mesiac: jedno číslo + jedna veta, zvyšok po ťuknutí --- */
  const PSV = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const PIC = { bulb:PSV('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>'), line:PSV('<path d="M3 17l6-6 4 4 8-8"/>'),
    cal:PSV('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'), clock:PSV('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    shop:PSV('<path d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0"/>'), rep:PSV('<path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4"/>'), info:PSV('<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>'), r:PSV('<path d="M9 5l7 7-7 7"/>'), l:PSV('<path d="M15 5l-7 7 7 7"/>') };
  const chev = `<span class="fchev">${PIC.r}</span>`;
  const more = (k, t) => `<button class="fmore${opn[k] ? ' open' : ''}" data-fop="${k}" aria-expanded="${!!opn[k]}">${PIC.r}${t}</button>`;
  const acc = (k, ic, col, t, s, body) => `<button class="${opn[k] ? 'open' : ''}" data-fop="${k}" id="fa-${k}" aria-expanded="${!!opn[k]}"><span class="ic" style="background:${col}">${ic}</span><span class="f">${esc(t)}<small>${esc(s)}</small></span>${chev}</button><div class="pane${opn[k] ? ' on' : ''}">${opn[k] ? body() : ''}</div>`;
  const dm = ds => `${+ds.slice(8, 10)}. ${+ds.slice(5, 7)}.`;
  // riadok platby (najväčšie platby, report)
  const txRow = id => { const t = F.tx[id], c = CAT.cls(P, id);
    return `<button class="li ftx" data-open="${id}">${sq(c.cat)}<div class="f"><div class="nm">${esc(shown(t))}</div><div class="s">${esc(catOf(c.cat).name)} · ${dm(txDay(t))}</div></div><div class="r am">−${money(t.a, t.cur)}</div></button>`; };
  // zmena kategórie oproti priemeru – len pri výraznej odchýlke (≥ 15 % a ≥ 10 €)
  function catDelta(v, av) {
    if (!av) return null; const df = v - av, pc = Math.round(df / av * 100);
    return Math.abs(pc) >= 15 && Math.abs(df) >= 10 ? { pc, df } : null;
  }
  function catRows(X, n) {
    const { cats, A } = X, mx = cats[0][1];
    return cats.slice(0, n).map(([id, v]) => {
      const c = catOf(id); let d = '', cls = '';
      if (id === NEZ) d = 'Zaraď ich vo Výdavkoch, aby boli čísla presné.';
      else if (A && X.full) { const q = catDelta(v, A.avg[id] || 0); if (q) { d = `${q.pc > 0 ? '▲' : '▼'} ${Math.abs(q.pc)} % oproti priemeru (${eur0(A.avg[id])})`; cls = q.pc > 0 ? 'up' : 'dn'; } }
      return `<button class="fcb" data-fgo="c:${esc(id)}"><div class="top">${sq(id)}<span class="f">${esc(c.name)}</span><span class="a">${eur(v)}</span></div>
        <div class="tr"><i class="${c.h >= 0 ? '' : 'gray'}" style="width:${(v / mx * 100).toFixed(1)}%;--h:${c.h}"></i></div>${d ? `<div class="d ${cls}">${esc(d)}</div>` : ''}</button>`;
    }).join('');
  }
  function tabMonth(X) {
    const { s, I, cov, mk } = X, has = cov.st !== 'none', sofar = !X.full ? 'zatiaľ ' : '';
    let h = '';
    // začiatok mesiaca: kým zárobok nepokryje mesačné odvody, namiesto mínusu sa ukáže, koľko z nich už je (ako na Úvode)
    const odv = I && I.odv ? `<div class="k">Najprv zarábaš na odvody</div><div class="v">${eur0(I.T.earn)} <small>/ ${eur0(I.od)}</small></div>${jobSegs(I.T.P, I.od)}` : '';
    if (has && I) {
      // zostatok = príjem − výdavky; sporenie nie je výdavok, ukazuje sa zvlášť
      const bal = r2(I.v - s.net), neg = bal < 0, sv = s.netSav;
      h += odv ? `<div class="card fhero">${odv}<div class="s">Minuté zatiaľ <b>${eur0(s.net)}</b></div>` : `<div class="card fhero"><div class="k">${neg ? (I.vyp ? 'Výdavky sú vyššie ako príjem' : 'Minul si viac, ako si zarobil') : sofar ? 'Zatiaľ ti zostalo' : 'Zostalo ti'}</div>
        <div class="v ${neg ? 'neg' : 'pos'}">${eur(bal)}</div>
        <div class="s">${I.vyp ? `Prišlo ti <b>${eur0(I.v)}</b> a minul si <b>${eur0(s.net)}</b>.` : `Zarobil si <b>${eur0(I.v)}</b> a minul <b>${eur0(s.net)}</b>.`}</div>`;
      if (I.v > 0 && s.net >= 0 && !neg) {
        const p = v => (v / I.v * 100), fr = r2(bal - Math.max(0, sv));
        h += fr >= 0 && sv > 0
          ? `<div class="fsplit"><i class="e" style="width:${p(s.net).toFixed(1)}%"></i><i class="v" style="width:${p(sv).toFixed(1)}%"></i><i class="z" style="width:${p(fr).toFixed(1)}%"></i></div>
          <div class="fsplitl"><span><i class="e"></i>Minuté ${Math.round(p(s.net))} %</span><span><i class="v"></i>Odložené ${Math.round(p(sv))} %</span><span><i class="z"></i>Voľné ${Math.round(p(fr))} %</span></div>`
          : `<div class="fsplit"><i class="e" style="width:${p(s.net).toFixed(1)}%"></i><i class="z" style="width:${p(bal).toFixed(1)}%"></i></div>
          <div class="fsplitl"><span><i class="e"></i>Minuté ${Math.round(p(s.net))} %</span><span><i class="z"></i>Zostalo ${Math.round(p(bal))} %</span></div>`;
      }
      const D = [[I.vyp ? 'Príjem z výpisu' : `Príjem zo smien ${I.cur ? 'k dnešku ' : ''}(${I.net ? (I.cur ? 'čistý' : 'čistý odhad') : 'hrubý, bez odvodov'})`, eur(I.v)], ['Minuté', '−' + eur(s.net)]];
      if (odv) D.splice(0, 1, ['Zarobené k dnešku (hrubé)', eur(I.T.earn)], ['Odvody za celý mesiac', '−' + eur(I.od)]);
      if (sv > 0) D.push(['Odložené na sporenie', eur(sv)]); else if (sv < 0) D.push(['Vybrané zo sporenia', eur(-sv)]);
      if (s.ref) D.push(['Vrátenia (už odpočítané)', '+' + eur(s.ref)]);
      if (I.tips) D.push(['Tringelty (nie sú v príjme)', '+' + eur(I.tips)]);
      if (s.inc && !FO) D.push(['Ostatné príjmy (nie sú v príjme)', '+' + eur(s.inc)]);
      const nt = sv > bal && sv > 0 ? `Na sporenie si ${sofar}odložil viac, ako ${neg ? 'ti zostalo' : 'je tento zostatok'}. Rozdiel išiel z peňazí z predošlých mesiacov.` : '';
      const pl = I.cur && Math.abs(I.plan - I.v) >= 0.005 ? `Ak odrobíš plán z kalendára do konca mesiaca, zarobíš ${I.net ? 'čisto ' : ''}${eur(I.plan)}.` : '';
      h += more('hero', 'Detail') + (opn.hero ? `<div class="fhdet">${D.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}${pl ? `<p>${pl}</p>` : ''}${nt ? `<p>${nt}</p>` : ''}</div>` : '') + `</div>`;
    } else if (has) {
      h += `<div class="card fhero"><div class="k">${sofar ? 'Zatiaľ minuté' : 'Minuté'}</div><div class="v">${eur(s.net)}</div><div class="s">${s.netSav ? `Odložené <b>${eur0(s.netSav)}</b>. ` : ''}${FO ? 'V tomto mesiaci zatiaľ nie je žiadny príjem, preto zostatok nepočítam.' : 'Za tento mesiac nie sú v Smenách žiadne smeny, preto zostatok nepočítam.'}</div></div>`;
    } else {
      h += odv ? `<div class="card fhero">${odv}<div class="s">Za tento mesiac nie je výpis.</div></div>` : `<div class="card fhero"><div class="k">Za tento mesiac nie je výpis</div><div class="v">${I ? eur(I.v) : '—'}</div><div class="s">${I ? `Toľko si ${I.cur ? 'k dnešku ' : ''}${I.net ? (I.cur ? 'čisto ' : 'podľa odhadu čisto ') : ''}zarobil zo smien. Výdavky uvidíš po importe výpisu.` : 'Importuj výpis vo Výdavkoch.'}</div></div>`;
      return h + statLine(X);
    }
    h += statLine(X);
    const top0 = h; h = '';

    // kategórie: top 5, ostatné po ťuknutí
    const nL = Object.keys(LIM.list(P)).length;
    if (X.cats.length) {
      h += `<div class="fh2 flh" id="fpcats"><span>Kategórie</span>${nL ? '' : '<button class="lnk" data-flim>Nastaviť limity</button>'}</div><div class="card list fcats">${catRows(X, opn.cats ? 99 : 5)}
        ${X.cats.length > 5 ? more('cats', opn.cats ? 'Menej' : `Všetky kategórie (${X.cats.length})`) : ''}</div>`;
    } else h += `<div class="card fempty" style="padding:18px"><span>V tomto mesiaci nie sú žiadne výdavky.</span></div>`;
    h += limCard(X);

    // najväčšie platby
    const B = SUM.biggest(P, mk, 3);
    if (B.length) h += `<div class="fh2">Najväčšie platby</div><div class="list">${B.map(txRow).join('')}</div>`;

    // Viac o mesiaci – všetko ostatné zbalené, každý riadok má krátke zhrnutie
    const a = SUM.cum(P, mk), b = X.hasP ? SUM.cum(P, X.pk) : [];
    const J = mainJob(vy, vm), dd = SUM.daily(P, mk);
    let top = null; dd.forEach((v, i) => { if (v > 0 && (!top || v > top.a)) top = { d:i + 1, a:v }; });
    if (top) { const L = SUM.dayTx(P, `${mk}-${String(top.d).padStart(2, '0')}`), t0 = L[0] && F.tx[L[0]]; if (t0 && (L.length === 1 || t0.a >= top.a * 0.5)) { top.name = CAT.label(F, t0); top.ta = t0.a; } }
    const shopsAll = SUM.shops(P, mk, 100).bySum;
    const I2 = SUM.insights({ a, b, upTo:X.upTo, n:X.n, full:X.full, byCat:s.byCat, avg:X.A ? X.A.avg : null, mon:vm + 1,
      name:id => catOf(id).name, shop:id => shopsAll.find(o => o.cat === id) || null, rec:SUM.recurring(P, mk),
      work:null, job:null, day:top }).filter(o => o.go !== 'cal' && o.go !== 'cum');
    const tempo = SUM.insights({ a, b, upTo:X.upTo, n:X.n, full:X.full, byCat:{}, avg:null, mon:vm + 1, name:() => '', shop:() => null, rec:[], work:null, job:null, day:null }).find(o => o.go === 'cum');
    const W = J && s.net > 0 ? SUM.workCost(s.net, J) : null;
    let v = '';
    if (I2.length) v += acc('ins', PIC.bulb, '#FF9F0A', 'Čo z toho vyplýva', `${cnt(I2.length, 'postreh', 'postrehy', 'postrehov')} · ${I2[0].t}`,
      () => `<div class="fins">${I2.map(o => ins(o.k, o.ic, o.t, o.s, o.go)).join('')}</div>`);
    if (X.upTo || b.length) v += acc('cum', PIC.line, 'var(--acc)', 'Priebeh mesiaca', tempo ? tempo.t : 'Koľko si mal minuté ku každému dňu',
      () => `${tempo ? `<p class="fsub" style="margin:0">${esc(tempo.s)}</p>` : ''}<div class="fch fchl">${SUM.line(a, X.upTo, b, v => Math.round(v).toLocaleString('sk-SK') + ' €')}
        <div class="flg"><span><i class="c"></i>${MN[vm]}</span>${b.length ? `<span><i class="b"></i>${MN[X.pm]}</span>` : ''}</div></div>`);
    if (top) v += acc('cal', PIC.cal, '#FF453A', 'Výdavky po dňoch', `najdrahší deň ${top.d}. ${vm + 1}.${top.name ? ` (${top.name})` : ''}`, () => heat(X, dd));
    if (shopsAll.length) v += acc('shop', PIC.shop, '#0A84FF', 'Kde míňaš najviac', `${shopsAll[0].name} · ${eur0(shopsAll[0].a)}`,
      () => `<div class="fdl2">${shopsAll.slice(0, 5).map(o => `<div class="li fsh">${sq(o.cat)}<span class="f">${esc(o.name)}<small>${cnt(o.n, 'nákup', 'nákupy', 'nákupov')}</small></span><span class="r">${eur(o.a)}</span></div>`).join('')}</div>`);
    if (W) v += acc('work', PIC.clock, '#5E5CE6', 'Koľko práce to stojí', `výdavky = ${SUM.workTxt(W)} práce`,
      () => `<p class="fsub" style="margin:0">Za výdavky tohto mesiaca by si musel odpracovať <b>${SUM.workTxt(W)}</b> pri ${J.pay === 'hour' ? 'hodinovej' : 'dennej'} sadzbe ${eur(J.rate)} (${esc(J.name)}), hrubá suma zo Smien.</p>`);
    if (v) v = `<div class="fh2">Viac o mesiaci</div><div class="list facc">${v}</div>`;
    return isPC() ? top0 + v + colBr() + h : top0 + h + v;
  }
  // výdavky po dňoch (kalendár)
  function heat(X, dd) {
    const mk = X.mk, n = dd.length, mx = Math.max(1, ...dd), off = (new Date(vy, vm, 1).getDay() + 6) % 7;
    const miss = new Set(); for (const [p, q] of X.cov.miss) for (let i = p; i <= q; i++) miss.add(i);
    let g = DWS.map(x => `<div class="hw">${x}</div>`).join('') + '<i></i>'.repeat(off);
    for (let d = 1; d <= n; d++) {
      const v = dd[d - 1], ds = `${mk}-${String(d).padStart(2, '0')}`, al = v > 0 ? (0.15 + 0.85 * Math.sqrt(v / mx)).toFixed(2) : 0;
      g += `<button class="hx${miss.has(d) ? ' miss' : ''}${selDay === ds ? ' sel' : ''}" data-fday="${ds}" style="--a:${al}" aria-label="${d}. ${vm + 1}.: ${eur(v)}"><b>${d}</b>${v > 0 ? `<small>${eur0(v)}</small>` : ''}</button>`;
    }
    let h = `<p class="fsub" style="margin:0">Čím červenší deň, tým viac. Ťukni na deň a uvidíš, za čo.</p><div class="fheat">${g}</div>`;
    if (selDay && selDay.slice(0, 7) === mk) {
      const L = SUM.dayTx(P, selDay);
      h += `<div class="fdsel"><b>${dmy(selDay)}</b>${L.length ? '' : '<span class="mut"> · žiadne výdavky</span>'}</div>` + (L.length ? `<div class="fdl2">${L.map(id => { const t = F.tx[id], c = CAT.cls(P, id);
        return `<button class="li ftx" data-open="${id}">${sq(c.cat)}<div class="f"><div class="nm">${esc(CAT.label(F, t))}</div><div class="s">${c.ty === 'ref' ? 'Vrátenie · ' : ''}${esc(catOf(c.cat).name)}${t.tm ? ' · ' + t.tm : ''}</div></div><div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</div></button>`; }).join('')}</div>` : '');
    }
    return h;
  }

  /* --- Trendy: graf mesiacov, ťuknutím report mesiaca --- */
  // súhrn jedného mesiaca (Trendy aj report)
  function mon(x) {
    const y = +x.slice(0, 4), m = +x.slice(5) - 1, ss = SUM.totals(P, x), cv0 = OFX.month(F.imp, y, m), ii = smInc(y, m), has = cv0.st !== 'none';
    return { x, y, m, s:ss, ii, has, inc:ii ? ii.v : null, exp:has ? ss.net : null, sav:has ? ss.netSav : null, bal:has && ii ? r2(ii.v - ss.net) : null, part:cv0.st === 'part' || cv0.st === 'gap', st:cv0.st };
  }
  function firstMk() { let f = mkey(); for (const [, t] of all()) if (txDay(t).slice(0, 7) < f) f = txDay(t).slice(0, 7); for (const i of F.imp) if (i.from.slice(0, 7) < f) f = i.from.slice(0, 7); return f; }
  function tabTrend(X) {
    const mk = X.mk, first = firstMk();
    const T = SUM.lastMks(mk, 6).filter(x => x >= first).map(mon);
    const Q = SUM.recurring(P, mk);
    let h = '';
    if (T.filter(o => o.has).length < 2) h += `<div class="card fempty" style="padding:18px"><span>Trendy sa ukážu, keď budú výpisy aspoň za 2 mesiace.</span></div>`;
    else {
      const ok = T.filter(o => o.bal != null && !o.part), cur = T[T.length - 1];
      if (ok.length) {
        const avg = r2(ok.reduce((a, o) => a + o.bal, 0) / ok.length), savT = r2(T.reduce((a, o) => a + (o.sav || 0), 0));
        h += `<div class="card fhero"><div class="k">Mesačne ti zostáva v priemere</div><div class="v ${avg < 0 ? 'neg' : 'pos'}">${eur0(avg)}</div>
          <div class="s">${ok.length === 1 ? 'Za 1 mesiac' : ok.length < 5 ? `Za posledné ${ok.length} mesiace` : `Za posledných ${ok.length} mesiacov`}.${cur.bal != null ? ` ${MN[vm]} je ${cur.bal >= avg ? 'nad' : 'pod'} priemerom o <b>${eur0(Math.abs(cur.bal - avg))}</b>${cur.part ? ' (zatiaľ)' : ''}.` : ''}${savT > 0 ? ` Odložil si spolu <b>${eur0(savT)}</b>.` : ''}</div></div>`;
        const m2 = Math.max(1, ...T.filter(o => o.bal != null).map(o => Math.abs(o.bal)));
        h += `<div class="fh2">Čo ti zostalo</div><div class="card fch"><div class="fbars">${T.map((o, i) => `<button${o.has ? ` data-frep="${o.x}"` : ' disabled'} class="${i === T.length - 1 ? 'cur' : ''}" aria-label="Report ${MN[o.m]}"><em>${o.bal == null ? '—' : eur0(o.bal)}</em><i class="${o.bal < 0 ? 'neg' : ''}" style="height:calc((100% - 44px) * ${o.bal == null ? 0 : (Math.abs(o.bal) / m2).toFixed(3)})"></i><small>${MS[o.m]}</small></button>`).join('')}
          ${avg > 0 ? `<span class="avg" style="bottom:calc(22px + (100% - 44px) * ${(avg / m2).toFixed(3)})"></span>` : ''}</div>
          <p class="fsub" style="margin:8px 0 0">Príjem ${FO ? 'z výpisu' : 'zo smien'} − výdavky, sporenie sem nerátam. Čiarkovaná čiara je priemer. Ťukni na mesiac a otvorí sa jeho report.</p></div>`;
      } else {
        // bez príjmu: aspoň výdavky po mesiacoch, tiež s reportom po ťuknutí
        const E = T.filter(o => o.exp != null && !o.part), avg = r2(E.reduce((a, o) => a + o.exp, 0) / Math.max(1, E.length)), m2 = Math.max(1, ...T.filter(o => o.exp != null).map(o => o.exp));
        h += `<div class="card fhero"><div class="k">Mesačne minieš v priemere</div><div class="v">${eur0(avg)}</div><div class="s">${FO ? 'Zostatok nepočítam, lebo v týchto mesiacoch nie je žiadny príjem.' : 'Zostatok nepočítam, lebo v Smenách nie sú smeny za tieto mesiace.'}</div></div>
          <div class="fh2">Výdavky po mesiacoch</div><div class="card fch"><div class="fbars fbx">${T.map((o, i) => `<button${o.has ? ` data-frep="${o.x}"` : ' disabled'} class="${i === T.length - 1 ? 'cur' : ''}" aria-label="Report ${MN[o.m]}"><em>${o.exp == null ? '—' : eur0(o.exp)}</em><i style="height:calc((100% - 44px) * ${o.exp == null ? 0 : (o.exp / m2).toFixed(3)})"></i><small>${MS[o.m]}</small></button>`).join('')}
          ${E.length ? `<span class="avg" style="bottom:calc(22px + (100% - 44px) * ${(avg / m2).toFixed(3)})"></span>` : ''}</div>
          <p class="fsub" style="margin:8px 0 0">Čiarkovaná čiara je priemer. Ťukni na mesiac a otvorí sa jeho report.</p></div>`;
      }
    }
    // reporty mesiacov: všetky mesiace s výpisom za posledný rok
    const R = SUM.lastMks(mk, 12).filter(x => x >= first).map(mon).filter(o => o.has).reverse();
    h += colBr();
    if (R.length) h += `<div class="fh2">Reporty mesiacov</div><div class="list">${R.map(o => `<button class="li frow2" data-frep="${o.x}"><span class="f">${MN[o.m]}${o.y !== vy ? ` ${o.y}` : ''}<small>${o.part ? 'zatiaľ · ' : ''}${o.inc != null ? `príjem ${eur0(o.inc)} · ` : ''}výdavky ${eur0(o.exp)}</small></span>${o.bal != null ? `<span class="r ${o.bal < 0 ? 'neg' : 'pos'}">${eur0(o.bal)}</span>` : ''}${chev}</button>`).join('')}</div>`;
    if (Q.length) {
      const sm = r2(Q.reduce((a, o) => a + o.mon, 0));
      h += `<div class="fh2" id="fprec">Pravidelné platby</div><div class="list"><button class="li frow2${opn.rec ? ' open' : ''}" data-fop="rec" aria-expanded="${!!opn.rec}"><span class="f">${cnt(Q.length, 'pravidelná platba', 'pravidelné platby', 'pravidelných platieb')}<small>spolu ${eur(sm)} mesačne · ${eur0(sm * 12)} za rok</small></span>${chev}</button>
        ${opn.rec ? `${Q.map(o => `<button class="li ftx" data-open="${o.id}">${sq(o.cat)}<div class="f"><div class="nm">${esc(o.name)}</div><div class="s">${o.n}× · naposledy ${dmy(o.last)}</div></div><div class="r am">${eur(o.mon)}<small class="mut" style="display:block;font-size:12px;font-weight:500;text-align:right">${eur0(o.yr)} za rok</small></div></button>`).join('')}
          <p class="note" style="padding:8px 16px 12px;margin:0">Rozpoznané samé. Skontroluj, či ešte všetky potrebuješ.</p>` : ''}</div>`;
    }
    return h;
  }

  /* --- Obdobie: kde míňaš najviac za vybrané obdobie (nezávisle od mesiaca) --- */
  // voľba obdobia sa pamätá len v tomto zariadení (kľúč planovac-fin-obdobie), dáta Financií sa nemenia
  const OBK = 'planovac-fin-obdobie';
  const OB = Object.assign({ p:'all', od:'', do:'', noRec:false, by:'shop' }, (() => { try { return JSON.parse(localStorage.getItem(OBK)) || {}; } catch (e) { return {}; } })());
  const saveOB = () => { try { localStorage.setItem(OBK, JSON.stringify(OB)); } catch (e) {} };
  let obOpen = null, obAll = false, obMore = false;   // rozbalený riadok, všetky riadky, všetky platby riadku (len v pamäti)
  const isoD = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const OBP = [['all', 'Všetko'], ['year', 'Tento rok'], ['3m', '3 mesiace'], ['own', 'Vlastné']];
  function firstDay() {
    const R = OFX.ranges(F.imp); let f = R.length ? isoD(new Date(R[0][0] * 864e5 + 432e5)) : '';
    for (const [, t] of all()) if (!f || txDay(t) < f) f = txDay(t);
    return f || isoD(new Date());
  }
  function obRange() {
    const n = new Date(), to = isoD(n);
    if (OB.p === 'year') return [`${n.getFullYear()}-01-01`, to];
    if (OB.p === '3m') { const d = new Date(n.getFullYear(), n.getMonth() - 3, n.getDate() + 1); return [isoD(d), to]; }
    if (OB.p === 'own') { const a = OB.od || firstDay(), b = OB.do || to; return a <= b ? [a, b] : [b, a]; }
    return [firstDay(), to];
  }
  function tabRange() {
    const [od, to] = obRange(), cv = SUM.rangeCov(F.imp, od, to), X = SUM.range(P, od, to, { by:OB.by, noRec:OB.noRec, big:5 });
    let h = `<div class="fnote">${PIC.info}<span>Nepatrí k jednému mesiacu. Ráta všetky výpisy vo vybranom období.</span></div>
      <div class="seg fseg fobp">${OBP.map(([k, l]) => `<button data-fobp="${k}"${OB.p === k ? ' class="on" aria-pressed="true"' : ''}>${l}</button>`).join('')}</div>`;
    if (OB.p === 'own') h += `<div class="fobd"><label>Od<input type="date" id="fobod" value="${od}" max="${isoD(new Date())}"></label><span>–</span><label>Do<input type="date" id="fobdo" value="${to}"></label></div>`;
    if (cv.none) return h + `<div class="card fempty" style="padding:18px"><span>Za toto obdobie nemáš žiadny výpis.</span></div>`;
    const w = [];
    if (cv.from > od) w.push(`Výpisy máš až od ${dmy(cv.from, true)}.`);
    if (cv.gap) w.push(`Vo výpisoch chýba ${cnt(cv.gap, 'deň', 'dni', 'dní')}, súčet môže byť nižší.`);
    h += `<p class="fsub fobi">${dmy(cv.from, true)} – ${dmy(cv.to, true)} · ${cnt(cv.days + cv.gap, 'deň', 'dni', 'dní')}</p>`;
    if (w.length) h += `<div class="fstat"><i></i><span>${w.join(' ')}</span></div>`;
    const span = cv.days + cv.gap, mon = span / 30.44, pm = v => span >= 28 ? `≈ ${eur0(v / mon)}/mes.` : '';
    h += `<div class="card fhero"><div class="k">Minuté za obdobie${OB.noRec ? ' (bez pravidelných platieb)' : ''}</div><div class="v">${eur(X.net)}</div>
      <div class="s">${span >= 28 ? `Priemerne <b>${eur0(X.net / mon)}</b> mesačne · ` : ''}${cnt(X.n, 'platba', 'platby', 'platieb')}</div></div>`;
    h += colBr() + `<div class="fh2">Kde míňaš najviac</div><div class="seg fseg"><button data-fob="shop"${OB.by !== 'cat' ? ' class="on"' : ''}>Obchody</button><button data-fob="cat"${OB.by === 'cat' ? ' class="on"' : ''}>Kategórie</button></div>
      <div class="list"><label class="li fobr"><span class="f">Bez pravidelných platieb<small>skryje nájom, predplatné a pod.</small></span><input type="checkbox" class="sw" id="fobrec"${OB.noRec ? ' checked' : ''}></label></div>`;
    if (!X.rows.length) return h + `<div class="card fempty" style="padding:18px"><span>V tomto období nie sú žiadne výdavky.</span></div>`;
    const mx = X.rows[0].a, N = obAll ? X.rows.length : 8;
    h += `<div class="card list fcats fobl">${X.rows.slice(0, N).map((r, i) => {
      const nm = OB.by === 'cat' ? catOf(r.cat).name : r.name, op = obOpen === r.key, c = catOf(r.cat), M = obMore && op ? r.ids : r.ids.slice(0, 5);
      return `<button class="fcb" data-fok="${esc(r.key)}" aria-expanded="${op}"><div class="top"><span class="fobn">${i + 1}</span>${sq(r.cat)}<span class="f">${esc(nm)}<small>${cnt(r.n, 'platba', 'platby', 'platieb')} · ${Math.round(r.a / X.net * 100)} %</small></span><span class="a">${eur(r.a)}${pm(r.a) ? `<small>${pm(r.a)}</small>` : ''}</span></div>
        <div class="tr"><i class="${c.h >= 0 ? '' : 'gray'}" style="width:${(r.a / mx * 100).toFixed(1)}%;--h:${c.h}"></i></div></button>${op ? `<div class="fdl2 fobx">${M.map(txRow).join('')}${r.ids.length > 5 && !obMore ? `<button class="lnk" data-fomore>Všetky platby (${r.ids.length})</button>` : ''}</div>` : ''}`;
    }).join('')}${X.rows.length > 8 ? `<button class="fmore${obAll ? ' open' : ''}" data-foall aria-expanded="${obAll}">${PIC.r}${obAll ? 'Menej' : `Všetky ${OB.by === 'cat' ? 'kategórie' : 'obchody'} (${X.rows.length})`}</button>` : ''}</div>`;
    if (X.big.length) h += `<div class="fh2">Najväčšie platby</div><div class="list">${X.big.map(txRow).join('')}</div>`;
    return h;
  }

  /* --- Report mesiaca (podstránka) --- */
  let repMk = null;
  function drawRep(x) {
    if (x) repMk = x; if (!repMk) return;
    const o = mon(repMk), pk = SUM.prevMk(repMk), pv = mon(pk), hasPv = pv.has, nk = SUM.addMk(repMk, 1), nx = mon(nk);
    const prevOk = hasPv, nextOk = nx.has;
    let h = `<div class="ptop"><button class="back" data-back>${PIC.l}Trendy</button></div>
      <div class="frh"><small>Report mesiaca${o.part || o.st === 'wait' ? ' · zatiaľ neúplný' : ''}</small><h1>${MN[o.m]} ${o.y}</h1></div>`;
    if (!o.has) { $('frep').innerHTML = h + `<div class="card fempty" style="padding:18px"><span>Za tento mesiac nie je výpis.</span></div>`; return; }
    const d = o.bal != null && pv.bal != null ? r2(o.bal - pv.bal) : null;
    h += `<div class="card fhero"><div class="k">${o.bal != null ? 'Zostalo' : 'Minuté'}</div><div class="v ${o.bal == null ? '' : o.bal < 0 ? 'neg' : 'pos'}">${eur(o.bal != null ? o.bal : o.exp)}</div>
      ${d != null ? `<div class="fvs"><span class="fpill ${d >= 0 ? 'g' : 'r'}">${d >= 0 ? '▲' : '▼'} ${eur0(Math.abs(d))}</span><span>oproti mesiacu ${MN[pv.m].toLowerCase()}</span></div>` : ''}
      <div class="ftrio"><div><small>Príjem</small><b>${o.inc != null ? eur0(o.inc) : '—'}</b></div><div><small>Výdavky</small><b>${eur0(o.exp)}</b></div><div><small>Odložené</small><b>${eur0(o.sav || 0)}</b></div></div></div>`;
    // čo sa zmenilo oproti predošlému mesiacu
    const C = Object.entries(o.s.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);
    const dx = id => hasPv ? r2((o.s.byCat[id] || 0) - (pv.s.byCat[id] || 0)) : 0;
    const ids = new Set([...C.map(c => c[0]), ...(hasPv ? Object.keys(pv.s.byCat) : [])]);
    const ch = hasPv ? [...ids].filter(id => id !== NEZ).map(id => [id, dx(id)]).filter(([id, x]) => Math.abs(x) >= 25 && Math.abs(x) >= 0.15 * Math.max(pv.s.byCat[id] || 0, o.s.byCat[id] || 0)).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3) : [];
    const L = [];
    for (const [id, x] of ch) L.push(['', x > 0 ? '#FF453A' : '#30D158', x > 0 ? '▲' : '▼', `${esc(catOf(id).name)}: o <b>${eur0(Math.abs(x))}</b> ${x > 0 ? 'viac' : 'menej'} ako v predošlom mesiaci (${eur0(o.s.byCat[id] || 0)}).`]);
    if (!FO && typeof stats === 'function' && typeof S !== 'undefined') {
      const Rs = stats(o.y, o.m), J = mainJob(o.y, o.m), W = J && o.exp > 0 ? SUM.workCost(o.exp, J) : null;
      if (Rs.w) L.push(['', '#5E5CE6', String(Rs.w), `Odpracoval si ${Rs.w} ${Rs.w === 1 ? 'deň' : Rs.w < 5 ? 'dni' : 'dní'}${W ? `, výdavky zodpovedajú ${SUM.workTxt(W)} práce` : ''}.`]);
    }
    const LR = LIM.rows(P, o.s, { upTo:SUM.dim(repMk), n:SUM.dim(repMk), full:true });
    if (LR.length) { const k = LR.filter(r => r.st !== 'over').length; L.push(['', k === LR.length ? '#30D158' : '#FF9F0A', String(k), `Dodržal si ${k} z ${LR.length} ${LR.length === 1 ? 'limitu' : 'limitov'}.`]); }
    if (!hasPv) L.push(['', '#8E8E93', 'i', 'Za predošlý mesiac nie je výpis, preto nie je s čím porovnať.']);
    if (L.length) h += `<div class="fh2">Čo sa zmenilo</div><div class="card fchg">${L.map(([, c, i, t]) => `<div><i style="background:${c}">${i}</i><span>${t}</span></div>`).join('')}</div>`;
    if (C.length) {
      const mx = C[0][1];
      h += `<div class="fh2">Top kategórie</div><div class="card list fcats">${C.slice(0, 5).map(([id, v]) => { const c = catOf(id), x = dx(id);
        return `<div class="fcb"><div class="top">${sq(id)}<span class="f">${esc(c.name)}</span><span class="a">${eur(v)}</span></div><div class="tr"><i class="${c.h >= 0 ? '' : 'gray'}" style="width:${(v / mx * 100).toFixed(1)}%;--h:${c.h}"></i></div>${hasPv && Math.abs(x) >= 1 && id !== NEZ ? `<div class="d ${x > 0 ? 'up' : 'dn'}">${x > 0 ? '+' : '−'}${eur0(Math.abs(x))} oproti predošlému mesiacu</div>` : ''}</div>`; }).join('')}</div>`;
    }
    const B = SUM.biggest(P, repMk, 3);
    if (B.length) h += `<div class="fh2">Najväčšie platby</div><div class="list">${B.map(txRow).join('')}</div>`;
    h += `<div class="fnav2"><button data-frep="${pk}"${prevOk ? '' : ' disabled'}>${PIC.l}${prevOk ? MN[pv.m] : ''}</button><button data-frep="${nk}"${nextOk ? '' : ' disabled'}>${nextOk ? MN[nx.m] : ''}${PIC.r}</button></div>`;
    $('frep').innerHTML = h;
  }
  function openRep(x) { if (!x) return; const on = $('pFRep').classList.contains('on'); drawRep(x); $('pFRep').scrollTop = 0; if (!on) openPush('pFRep'); }
  $('fsum').addEventListener('click', e => {
    const t = e.target;
    const mv = t.closest('[data-fmv]');
    if (mv) { moveMonth(+mv.dataset.fmv); return; }
    const fm = t.closest('[data-fmi]'); if (fm) { pickMonth(fm.dataset.fmi); return; }
    const pt = t.closest('[data-ptab]');
    if (pt) { ptab = +pt.dataset.ptab; drawSum(); return; }
    const kp = () => { const y = $('vFSum').scrollTop; drawSum(); $('vFSum').scrollTop = y; };
    let ob;
    if ((ob = t.closest('[data-fobp]'))) { OB.p = ob.dataset.fobp; obOpen = null; obAll = obMore = false; saveOB(); kp(); return; }
    if ((ob = t.closest('[data-fob]'))) { OB.by = ob.dataset.fob; obOpen = null; obAll = obMore = false; saveOB(); kp(); return; }
    if ((ob = t.closest('[data-fok]'))) { obOpen = obOpen === ob.dataset.fok ? null : ob.dataset.fok; obMore = false; kp(); return; }
    if (t.closest('[data-fomore]')) { obMore = true; kp(); return; }
    if (t.closest('[data-foall]')) { obAll = !obAll; kp(); return; }
    if (t.closest('[data-flim]')) { drawLim('Prehľad'); openPush('pFLim'); return; }
    const op2 = t.closest('[data-fop]'); if (op2) { const k = op2.dataset.fop, y = $('vFSum').scrollTop; opn[k] = !opn[k]; drawSum(); $('vFSum').scrollTop = y; return; }
    const rp = t.closest('[data-frep]'); if (rp) { openRep(rp.dataset.frep); return; }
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
      if (g === 'k') { opn.cats = true; drawSum(); const el = $('fpcats'); if (el) el.scrollIntoView({ behavior:'smooth', block:'start' }); }
      else if (g === 't') { ptab = 1; opn.rec = true; drawSum(); const el = $('fprec'); if (el) el.scrollIntoView({ behavior:'smooth', block:'start' }); }
      else { opn[g] = true; drawSum(); const el = $('fa-' + g); if (el) el.scrollIntoView({ behavior:'smooth', block:'start' }); }
      return;
    }
    const go = t.closest('[data-fgo]');
    if (go) { flt = { q:'', c:go.dataset.fgo, s:flt.s }; drawExp(); setSub(0); $('vFExp').scrollTo({ top:0 }); return; }
    const dy = t.closest('[data-fday]');
    if (dy) { selDay = selDay === dy.dataset.fday ? null : dy.dataset.fday; const y = $('vFSum').scrollTop; drawSum(); $('vFSum').scrollTop = y; return; }
    const op = t.closest('[data-open]'); if (op) openTx(op.dataset.open);
  });

  $('fsum').addEventListener('change', e => {
    const t = e.target, y = $('vFSum').scrollTop;
    if (t.id === 'fobrec') { OB.noRec = t.checked; obOpen = null; obMore = false; }
    else if (t.id === 'fobod' || t.id === 'fobdo') { const [a, b] = obRange(); OB.od = t.id === 'fobod' ? t.value || a : a; OB.do = t.id === 'fobdo' ? t.value || b : b; obOpen = null; }
    else return;
    saveOB(); drawSum(); $('vFSum').scrollTop = y;
  });

  /* ---------- Detail pohybu (vysúvací panel) ---------- */
  document.body.insertAdjacentHTML('beforeend', `<div class="sheet" id="sFTx" role="dialog" aria-label="Detail pohybu">
    <div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2 id="ftxh"></h2></div>
    <div class="sbody" id="ftxb"></div>
    <div class="sfoot"><button class="btn red" id="ftxr">Zrušiť ručné zmeny</button><button class="btn blue" id="ftxok">Hotovo</button></div></div>
    <div class="sheet" id="sFZa" role="dialog" aria-label="Zaradiť platbu"><div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2 id="fzah"></h2></div>
    <div class="sbody" id="fzab"></div>
    <div class="sfoot"><button class="btn gray" id="fzask">Preskočiť</button><button class="btn blue" id="fzaok">Zavrieť</button></div></div>
    <div class="push" id="pFSet"><div class="wrap stack" id="fset"></div></div>
    <div class="push" id="pFZar"><div class="wrap stack" id="fzar"></div></div>
    <div class="push" id="pFLim"><div class="wrap stack" id="flim"></div></div>
    <div class="push" id="pFImp"><div class="wrap stack" id="fimp"></div></div>
    <div class="push" id="pFSub"><div class="wrap stack" id="fsub"></div></div>
    <div class="push" id="pFRep"><div class="wrap stack" id="frep"></div></div>
    <div class="sheet" id="sFEd" role="dialog" aria-label="Úprava">
    <div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2 id="fedh"></h2></div>
    <div class="sbody" id="fedb"></div>
    <div class="sfoot"><button class="btn gray" id="fedc">Zrušiť</button><button class="btn blue" id="fedok">Uložiť</button></div></div>`);
  // zaraďovanie z Úvodu: platby jedna po druhej, uloží sa rovnako ako v „Na zaradenie“ (quickCat)
  let zaSkip = new Set(), zaId = null;
  function openZar() { zaSkip = new Set(); if (nextZar()) openSheet('sFZa'); }
  function nextZar() {
    const I = inboxNow(), L = I ? I.L.filter(([id]) => !zaSkip.has(id)) : []; if (!L.length) return false;
    const [id, t] = L[0], g = sugCats(t, I.mk), best = g.best, d = new Date(txDay(t) + 'T12:00'); zaId = id;
    $('fzah').textContent = L.length === 1 ? 'Kam patrí?' : `Kam patrí? Ešte ${L.length}`;
    const rest = [...new Set([...g.L, ...F.cats.map(c => c.id)])].filter(c => c !== NEZ && c !== best && P.cats[c]);
    $('fzab').innerHTML = `<div class="card" style="padding:14px 16px"><b style="font-size:18px;overflow-wrap:anywhere">${esc(shown(t))}</b><div style="font-size:30px;font-weight:700;letter-spacing:-.02em">−${money(t.a, t.cur)}</div><span class="mut" style="font-size:14px">${esc(d.toLocaleDateString('sk-SK', { weekday:'long', day:'numeric', month:'numeric' }))}${t.tm ? ' o ' + esc(t.tm) : ''}${t.note ? ' · ' + esc(t.note) : ''}</span></div>
      ${best ? `<button class="btn blue" data-zc="${esc(best)}">${esc(P.cats[best].name)} (môj návrh)</button>` : ''}
      <div class="fzc">${rest.map(c => `<button class="chip gray" data-zc="${esc(c)}">${sq(c)}${esc(P.cats[c].name)}</button>`).join('')}</div>
      <p class="note" style="margin:0">Pri obchode sa zaradia aj jeho ďalšie platby.</p>`;
    $('fzab').scrollTop = 0; $('fzask').disabled = L.length < 2; return true;
  }
  const zaDone = m => { closeSheet(); if (m) toast(m); if (PART === 'home') renderHome(); };
  $('fzab').addEventListener('click', e => { const b = e.target.closest('[data-zc]'); if (!b || !zaId) return; const id = zaId; zaId = null; if (!drawn) draw(); quickCat(id, b.dataset.zc); if (PART === 'home') renderHome(); if (!nextZar()) zaDone(inboxNow() ? '' : 'Hotovo, všetko je zaradené'); });
  $('fzask').onclick = () => { if (zaId) zaSkip.add(zaId); if (!nextZar()) zaDone(''); };
  $('fzaok').onclick = () => zaDone('');
  sheetDrag($('sFZa')); sheetDrag($('sFTx')); sheetDrag($('sFEd')); ['pFSet', 'pFZar', 'pFLim', 'pFImp', 'pFSub', 'pFRep'].forEach(id => pushSwipe($(id)));
  $('frep').addEventListener('click', e => { const t = e.target; if (t.closest('[data-back]')) { closePush(); return; }
    const r = t.closest('[data-frep]'); if (r && !r.disabled) { openRep(r.dataset.frep); return; } const op = t.closest('[data-open]'); if (op) openTx(op.dataset.open); });

  /* ---------- Limity na kategórie (podstránka z Prehľadu) ---------- */
  const limTxt = a => String(a).replace('.', ',');
  let limBack = 'Prehľad';
  function drawLim(back) {
    if (back) limBack = back;
    const H = histMks(mkey()), A = H.length ? SUM.catAvg(P, H) : { n:0, avg:{} }, L = F.lim || {};
    $('flim').innerHTML = `<div class="ptop"><button class="back" data-back>${ICO.l}${limBack}</button></div>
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
  function openTx(id) {
    txId = id; drawTx(); $('ftxb').scrollTop = 0;
    if (docked() && !openSh && !pushOpen) { markTx(); syncPC(); return; }
    openSheet('sFTx');
  }
  function drawTx() {
    const t = F.tx[txId]; if (!t) { txId = null; return; }
    const c = CAT.cls(P, txId), isC = c.ty === 'exp' || c.ty === 'ref';
    $('ftxh').textContent = shown(t);
    const det = (l, v) => v ? `<div class="li"><span class="f">${l}</span><span class="r">${esc(v)}</span></div>` : '';
    const tys = (t.t === 'D' ? CAT.TY_D : CAT.TY_C);
    const src = { acct:'podľa Moje účty', rule:'podľa pravidla pre účet', auto:'automaticky', man:'ručne' }[c.src];
    let h = `<div class="fam"><b class="${t.t === 'C' ? 'in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</b><span>${dmy(txDay(t), true)}${t.tm ? ' · ' + t.tm : ''}</span></div>
      <div class="list fdet">${shown(t) !== CAT.label(F, t) ? det('Názov z banky', CAT.label(F, t)) : ''}${det('Popis', OFX.nocard(t.memo))}${det('Zaúčtované', t.pd && t.pd !== t.d ? dmy(t.d, true) : '')}${det('Mesto', city(txId))}${det('Pôvodná suma', t.fcur ? money(t.fa, t.fcur) : '')}${det('Protiúčet', t.iban || t.acct)}</div>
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
    $('ftxr').style.visibility = t.ty || t.cat || t.rtx ? '' : 'hidden'; $('sFTx').classList.toggle('nor', !(t.ty || t.cat || t.rtx));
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
    if (el.id === 'fnick') { const v = el.value.trim().slice(0, 40); if (v) F.nick[t.iban] = v; else delete F.nick[t.iban]; save(); redrawSoon(); return; }
    if (el.id === 'fnote') { const v = el.value.trim().slice(0, 300); if (v) t.note = v; else delete t.note; save(); redrawSoon(); return; }
    if (el.id === 'foff') { if (el.checked) t.off = 1; else delete t.off; save(); redraw(); return; }
    if (el.id === 'ftrule') { if (el.checked) setTRule(t); else delete F.trules[t.iban]; save(); redraw(); }
  });
  $('ftxr').onclick = () => { const t = F.tx[txId]; if (!t) return; delete t.ty; delete t.cat; delete t.rtx; save(); redraw(); };
  $('ftxok').onclick = () => { if (document.activeElement && document.activeElement.id === 'fnote') document.activeElement.blur(); closeSheet(); txId = null; };

  /* ---------- Nastavenia Financií: menu s podstránkami, úpravy vo vysúvacom paneli ---------- */
  // ikonky pre riadky menu
  const SV = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const IC = {
    me: SV('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
    lst: SV('<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>'),
    tag: SV('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'),
    rule: SV('<path d="M4 6h10M4 12h16M4 18h7"/><path d="M17 4l3 2-3 2"/>'),
    lim: SV('<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-5"/>'),
    bank: SV('<path d="M3 9l9-5 9 5zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>'),
    nick: SV('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
    no: SV('<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>'),
    bk: SV('<path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-1 9z"/>'),
    del: SV('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
    plus: SV('<path d="M12 5v14M5 12h14"/>'),
    q: SV('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
    ok: SV('<path d="M5 12l5 5 9-10"/>')
  };
  const fic = (ic, c) => `<span class="fic" style="background:${c}">${ic}</span>`;
  const ib4 = ib => { const s = String(ib).replace(/\s/g, ''); return s.length > 8 ? `${s.slice(0, 4)} •••• ${s.slice(-4)}` : ib; };
  const sub2 = s => s ? `<div class="s">${s}</div>` : '';
  let sp = '', rq = '';
  function setStats() {
    const used = {}, rhit = {};
    for (const id in F.tx) { const c = CAT.cls(P, id); if (c.cat && (c.ty === 'exp' || c.ty === 'ref')) used[c.cat] = (used[c.cat] || 0) + 1; if (c.ri != null) rhit[c.ri] = (rhit[c.ri] || 0) + 1; }
    return { used, rhit };
  }
  function drawSet() {
    const nL = Object.keys(LIM.list(P)).length, gen = F.rules.filter(r => CAT.generic(r.q)).length, nn = Object.keys(F.nick).length, cov = covInfo();
    $('fset').innerHTML = `<div class="ptop"><button class="back" data-back>${ICO.l}Výdavky</button></div>
      <div class="ph"><h1>Nastavenia Financií</h1></div>
      <div class="list flst"><button class="li" data-sp="me">${fic(IC.me, '#22C3A6')}<span class="f">Moje meno${sub2(F.me ? esc(F.me) : 'nezadané · podľa neho spoznám tvoje iné účty')}</span>${ICO.chev}</button></div>
      <div class="sec">Zaraďovanie</div>
      <div class="list flst">
        <button class="li" data-sp="kat">${fic(IC.tag, '#30B0C7')}<span class="f">Kategórie</span><span class="r">${F.cats.length}</span>${ICO.chev}</button>
        <button class="li" data-sp="pra">${fic(IC.rule, '#5E5CE6')}<span class="f">Pravidlá${sub2(gen ? `<b class="fwarn">${cnt(gen, 'príliš všeobecné', 'príliš všeobecné', 'príliš všeobecných')}</b>` : 'obchod → kategória')}</span><span class="r">${F.rules.length}</span>${ICO.chev}</button>
        <button class="li" data-sp="lim">${fic(IC.lim, '#FF9F0A')}<span class="f">Limity</span><span class="r">${nL ? nL + (nL === 1 ? ' nastavený' : nL < 5 ? ' nastavené' : ' nastavených') : 'žiadne'}</span>${ICO.chev}</button>
      </div>
      <div class="sec">Vzhľad</div>
      <div class="list flst"><button class="li" data-sp="vz">${fic(IC.lst, '#FF375F')}<span class="f">Zoznam platieb${sub2(`zaraďovanie ${VZ.zar === 'swipe' ? 'potiahnutím' : 'ťuknutím'}${VZ.merge ? ' · zlúčené platby' : ''}`)}</span>${ICO.chev}</button></div>
      <div class="sec">Účty</div>
      <div class="list flst">
        <button class="li" data-sp="uct">${fic(IC.bank, '#0A84FF')}<span class="f">Moje účty${sub2('sporenie a investície nie sú výdavky')}</span><span class="r">${F.accts.length}</span>${ICO.chev}</button>
        <button class="li" data-sp="nick">${fic(IC.nick, '#64D2FF')}<span class="f">Prezývky účtov</span><span class="r">${nn}</span>${ICO.chev}</button>
        ${F.notMine.length ? `<button class="li" data-sp="nm">${fic(IC.no, '#8E8E93')}<span class="f">Účty, ktoré nie sú moje</span><span class="r">${F.notMine.length}</span>${ICO.chev}</button>` : ''}
      </div>
      <div class="sec">Dáta</div>
      <div class="list flst">
        <button class="li" data-fimp>${fic(ICO_IN, '#30D158')}<span class="f">Import výpisu${sub2(esc(cov.short))}</span>${ICO.chev}</button>
        <button class="li" data-sp="zal">${fic(IC.bk, '#BF5AF2')}<span class="f">Záloha a synchronizácia${sub2(F.lastExport ? 'záloha ' + new Date(F.lastExport).toLocaleDateString('sk-SK') : 'záloha ešte nikdy')}</span>${ICO.chev}</button>
      </div>
      ${all().length ? `<div class="list flst"><button class="li red" id="fdel">${fic(IC.del, '#FF453A')}<span class="f">Vymazať všetky importované pohyby</span></button></div>
      <p class="note">Kategórie, pravidlá a účty pri vymazaní pohybov ostanú. Dáta smien sa nezmenia.</p>` : ''}`;
  }
  const SPT = { vz:'Zoznam platieb', me:'Moje meno', kat:'Kategórie', pra:'Pravidlá', uct:'Moje účty', nick:'Prezývky účtov', nm:'Účty, ktoré nie sú moje', zal:'Záloha a synchronizácia' };
  function rulesList(rh) {
    const q = CAT.nrm(rq), L = F.rules.map((r, i) => [r, i]).filter(([r]) => !CAT.generic(r.q) && (!q || CAT.nrm(r.q).includes(q)));
    let h = '';
    for (const c of F.cats) {
      const R = L.filter(([r]) => r.cat === c.id); if (!R.length) continue;
      h += `<div class="sec fsech">${sq(c.id)}${esc(c.name)}</div><div class="list flst">${R.map(([r, i]) => `<button class="li" data-er="${i}"><span class="f">${esc(r.q)}${sub2(rh[i] ? cnt(rh[i], 'pohyb', 'pohyby', 'pohybov') : 'zatiaľ žiadny pohyb')}</span>${ICO.chev}</button>`).join('')}</div>`;
    }
    const orph = L.filter(([r]) => !P.cats[r.cat]);
    if (orph.length) h += `<div class="sec">Bez kategórie</div><div class="list flst">${orph.map(([r, i]) => `<button class="li" data-er="${i}"><span class="f">${esc(r.q)}</span>${ICO.chev}</button>`).join('')}</div>`;
    if (!h) h = `<p class="note" style="text-align:center">${q ? 'Nič sa nenašlo.' : 'Zatiaľ nemáš žiadne pravidlá. Vzniknú aj pri zaraďovaní podľa obchodu.'}</p>`;
    return h;
  }
  function drawSub() {
    if (!sp) return;
    const top = `<div class="ptop"><button class="back" data-back>${ICO.l}Nastavenia</button></div><div class="ph"><h1>${SPT[sp]}</h1></div>`;
    const { used, rhit } = setStats(), L = F.lim || {};
    let h = '';
    if (sp === 'me') h = `<div class="list"><div class="frow" style="grid-template-columns:1fr"><input class="inp" id="fme" placeholder="Meno a priezvisko ako vo výpise" value="${esc(F.me)}" autocomplete="off" enterkeyhint="done"></div></div>
      <p class="note">Napíš ho presne ako vo výpise. Podľa mena appka spozná prevody z tvojich iných účtov a opýta sa, či je účet tvoj. Uloží sa len v dátach appky.</p>`;
    else if (sp === 'vz') {
      h = `<div class="sec">Zaraďovanie nezaradených platieb</div><div class="seg fseg fvzs"><button data-vz="tap"${VZ.zar === 'tap' ? ' class="on"' : ''}>Jedno ťuknutie</button><button data-vz="swipe"${VZ.zar === 'swipe' ? ' class="on"' : ''}>Potiahnutie</button></div>
        <p class="note">${VZ.zar === 'swipe' ? 'V „Na zaradenie“ potiahni platbu doprava = navrhnutá kategória, doľava = vybrať inú.' : 'V „Na zaradenie“ sú pod platbou navrhnuté kategórie, stačí ťuknúť.'} Pri obchode sa uloží pravidlo, takže sa zaradia aj jeho ďalšie platby (zmeníš ho v Pravidlách).</p>
        <div class="sec">Predvolené zoradenie</div><div class="seg fseg fvzs">${Object.entries(SRT).map(([k, l]) => `<button data-vzs="${k}"${(VZ.sort || 'd') === k ? ' class="on"' : ''}>${l}</button>`).join('')}</div>
        <div class="list flst"><label class="li" style="font-size:16px"><span class="f">Zlučovať opakované platby${sub2('rovnaký obchod v jeden deň v 1 riadku')}</span><input type="checkbox" class="sw" data-vzb="merge"${VZ.merge ? ' checked' : ''}></label></div>
        <p class="note">Platí len v tomto zariadení. Dáta pohybov sa nemenia.</p>`;
    }
    else if (sp === 'kat') h = `<div class="list flst">${F.cats.map(c => { const nr = F.rules.filter(r => r.cat === c.id).length, x = [cnt(used[c.id] || 0, 'pohyb', 'pohyby', 'pohybov')];
        if (L[c.id] && L[c.id].a > 0) x.push('limit ' + eur0(L[c.id].a)); if (nr) x.push(cnt(nr, 'pravidlo', 'pravidlá', 'pravidiel'));
        return c.id === NEZ ? `<div class="li" style="cursor:default">${sq(c.id)}<span class="f">${esc(c.name)}${sub2(x[0] + ' · nedá sa zmazať')}</span></div>`
          : `<button class="li" data-ek="${esc(c.id)}">${sq(c.id)}<span class="f">${esc(c.name)}${sub2(x.join(' · '))}</span>${ICO.chev}</button>`; }).join('')}
        <button class="li blue" data-ek="">${IC.plus}<span class="f">Nová kategória</span></button></div>
      <p class="note">Ťukni na kategóriu: zmeníš názov, farbu a limit a uvidíš jej pravidlá.</p>`;
    else if (sp === 'pra') {
      const G = F.rules.map((r, i) => [r, i]).filter(([r]) => CAT.generic(r.q)), tr = Object.entries(F.trules);
      h = `<div class="fsrch">${IC.q}<input class="inp" id="frq" type="search" placeholder="Hľadať obchod" value="${esc(rq)}" autocomplete="off"></div>
        ${G.map(([r, i]) => `<div class="card fgen"><b>!</b><span>Pravidlo „${esc(r.q)}“ je príliš všeobecné, appka ho nepoužíva.</span><button class="lnk" data-rx="${i}">Zmazať</button></div>`).join('')}
        <div class="stack" id="frl">${rulesList(rhit)}</div>
        <div class="list flst"><button class="li blue" data-er="-1">${IC.plus}<span class="f">Nové pravidlo</span></button></div>
        ${tr.length ? `<div class="sec">Pravidlá podľa účtu</div><div class="list flst">${tr.map(([ib, r]) => `<div class="li" style="cursor:default"><span class="f">${esc(F.nick[ib] || ib4(ib))}${sub2(esc((TY[r.ty] || r.ty) + (r.cat && P.cats[r.cat] ? ' · ' + P.cats[r.cat].name : '')))}</span><button class="lnk fx" data-tx="${esc(ib)}">Zmazať</button></div>`).join('')}</div><p class="note">Vznikajú v detaile pohybu, keď zvolíš „pre všetky pohyby s týmto účtom“.</p>` : ''}
        <details class="card fhow"><summary>Ako fungujú pravidlá</summary><p>Ak názov obchodu (pri prevode aj popis platby) obsahuje text, pohyb dostane kategóriu. Veľké písmená a diakritika nerozhodujú, krátky text do 3 znakov musí byť celé slovo. Keď sedí viac pravidiel, platí novšie. Ručne zmenené pohyby pravidlá neprepíšu. Keď nesedí žiadne, appka skúsi vstavaný slovník bežných obchodov (Lidl, YEME, Bolt, DM…); tvoje pravidlá majú vždy prednosť.</p></details>`;
    }
    else if (sp === 'uct') h = `<div class="list flst">${F.accts.map((a, i) => `<button class="li" data-ea="${i}">${fic(IC.bank, a.k === 'sav' ? '#30D158' : a.k === 'inv' ? '#0A84FF' : '#8E8E93')}<span class="f">${esc(a.name || CAT.KINDS[a.k])}${sub2(esc(ib4(a.iban)))}</span><span class="fpill ${a.k}">${CAT.KINDS[a.k] || a.k}</span>${ICO.chev}</button>`).join('')}
        <button class="li blue" data-ea="-1">${IC.plus}<span class="f">Pridať účet</span></button></div>
      <p class="note">Pohyby na sporiaci a investičný účet sú sporenie (nie výdavky), pohyby z nich sú výbery zo sporenia. Prevody s tvojím bežným účtom sa ignorujú. Celý IBAN uvidíš po ťuknutí.</p>`;
    else if (sp === 'nick') { const N = Object.entries(F.nick);
      h = (N.length ? `<div class="list flst">${N.map(([ib, n]) => `<div class="li" style="cursor:default"><span class="f">${esc(n)}${sub2(esc(ib4(ib)))}</span><button class="lnk fx" data-nk="${esc(ib)}">Zmazať</button></div>`).join('')}</div>` : '<p class="note" style="text-align:center">Zatiaľ žiadne prezývky.</p>')
        + `<p class="note">Prezývku pridáš alebo zmeníš v detaile pohybu. Hodí sa, lebo pri prevodoch výpis neukazuje meno, len IBAN.</p>`; }
    else if (sp === 'nm') h = F.notMine.length ? `<div class="list flst">${F.notMine.map(ib => `<div class="li" style="cursor:default"><span class="f">${esc(F.nick[ib] || ib4(ib))}</span><button class="lnk" data-nm="${esc(ib)}">Znova sa pýtať</button></div>`).join('')}</div>
      <p class="note">Pri týchto účtoch si povedal, že nie sú tvoje, aj keď sa protistrana volá ako ty.</p>` : '<p class="note" style="text-align:center">Žiadne.</p>';
    else if (sp === 'zal') h = `${SY ? `<div class="card fsyc">${fic(IC.bk, '#30D158')}<div><b>Synchronizácia je zapnutá</b><span>Financie sa ukladajú do súboru financie.json v tvojom súkromnom repozitári.</span></div></div>` : ''}
      <div class="sec">Záloha do súboru</div><div class="list flst">
        <button class="li blue" id="fbexp"><span class="f">Exportovať zálohu</span><span class="r" style="font-size:13px">${F.lastExport ? 'naposledy ' + new Date(F.lastExport).toLocaleDateString('sk-SK') : 'ešte nikdy'}</span></button>
        <button class="li blue" id="fbimp"><span class="f">Načítať zálohu</span></button></div>
      <p class="note">Záloha obsahuje pohyby, pokrytie, kategórie, pravidlá a Moje účty (aj IBAN-y), preto ju ulož na bezpečné miesto. Dáta smien sa zálohujú zvlášť v Nastaveniach smien.</p>`;
    $('fsub').innerHTML = top + h;
  }
  function openSub(k) {
    if (k === 'lim') { drawLim('Nastavenia'); openPush('pFLim', true); return; }
    sp = k; rq = ''; drawSub(); openPush('pFSub', true);
  }
  $('fset').addEventListener('click', e => {
    const t = e.target, b = t.closest('[data-sp]');
    if (t.closest('[data-back]')) { closePush(); return; }
    if (b) { openSub(b.dataset.sp); return; }
    if (t.closest('[data-fimp]')) { openImp(true); return; }
    if (t.closest('#fdel')) {
      const n = all().length;
      if (!confirm(`Vymazať všetkých ${n} importovaných pohybov a záznamy o pokrytí ${SY ? 'v tomto zariadení aj (cez synchronizáciu) v ostatných zariadeniach' : 'v tomto zariadení'}? Kategórie, pravidlá a Moje účty ostanú. Dáta smien sa nezmenia.`)) return;
      F.tx = {}; F.imp = []; if (save()) { MESTA = {}; try { ST.removeItem(MSK); } catch (e) {} last = null; redraw(); toast('Pohyby vymazané'); }
    }
  });
  $('fsub').addEventListener('click', e => {
    const t = e.target; let b;
    if (t.closest('[data-back]')) { closePush(); return; }
    if ((b = t.closest('[data-ek]'))) { openEd('cat', b.dataset.ek); return; }
    if ((b = t.closest('[data-er]'))) { openEd('rule', +b.dataset.er); return; }
    if ((b = t.closest('[data-ea]'))) { openEd('acct', +b.dataset.ea); return; }
    if ((b = t.closest('[data-rx]'))) { F.rules.splice(+b.dataset.rx, 1); save(); redraw(); toast('Pravidlo zmazané'); return; }
    if ((b = t.closest('[data-tx]'))) { delete F.trules[b.dataset.tx]; save(); redraw(); return; }
    if ((b = t.closest('[data-nk]'))) { delete F.nick[b.dataset.nk]; save(); redraw(); return; }
    if ((b = t.closest('[data-nm]'))) { F.notMine = F.notMine.filter(x => x !== b.dataset.nm); save(); redraw(); toast('Appka sa znova opýta'); return; }
    if ((b = t.closest('[data-vz]'))) { VZ.zar = b.dataset.vz; saveVZ(); redraw(); return; }
    if ((b = t.closest('[data-vzs]'))) { VZ.sort = flt.s = b.dataset.vzs; saveVZ(); redraw(); return; }
    if (t.closest('#fbexp')) { exportBk(); return; }
    if (t.closest('#fbimp')) { bi.click(); }
  });
  $('fsub').addEventListener('input', e => { if (e.target.id === 'frq') { rq = e.target.value; $('frl').innerHTML = rulesList(setStats().rhit); } });
  $('fsub').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'fme') e.target.blur(); });
  $('fsub').addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.vzb; if (k) { VZ[k] = e.target.checked; saveVZ(); redraw(); } });
  $('fsub').addEventListener('change', e => { if (e.target.id === 'fme') { F.me = e.target.value.trim().slice(0, 80); save(); redraw(); } });

  /* úprava kategórie / pravidla / účtu vo vysúvacom paneli; uloží sa až tlačidlom Uložiť */
  const HUES = [0, 20, 40, 55, 90, 140, 165, 190, 210, 235, 270, 300, 330];
  let ed = null;
  function openEd(kind, k) { ed = { kind, k, h:null }; drawEd(); $('fedb').scrollTop = 0; openSheet('sFEd'); }
  function drawEd() {
    const cSel = v => `<select class="inp" id="fec">${F.cats.filter(c => c.id !== NEZ).map(c => `<option value="${esc(c.id)}"${c.id === v ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
    let t = '', h = '', del = '';
    if (ed.kind === 'cat') {
      const c = ed.k ? P.cats[ed.k] : null; if (ed.k && !c) { closeSheet(); return; }
      const hue = ed.h != null ? ed.h : c ? c.h : null, L = c && F.lim && F.lim[c.id];
      const hs = HUES.includes(hue) || hue == null || hue < 0 ? HUES : [hue, ...HUES];
      const R = c ? F.rules.map((r, i) => [r, i]).filter(([r]) => r.cat === c.id) : [];
      t = c ? c.name : 'Nová kategória';
      h = `<label class="flbl">Názov<input class="inp" id="fen" value="${esc(c ? c.name : '')}" placeholder="Napr. Darčeky" maxlength="40" autocomplete="off"></label>
        <div class="flbl">Farba<div class="fhues">${hs.map(x => `<button class="sq${x === hue ? ' on' : ''}" style="--h:${x}" data-hue="${x}" aria-label="Farba ${x}"></button>`).join('')}</div></div>
        <label class="flbl">Mesačný limit<div class="flin"><input class="inp" id="fel" inputmode="decimal" placeholder="bez limitu" value="${L && L.a > 0 ? limTxt(L.a) : ''}" autocomplete="off"><span>€</span></div></label>
        ${c ? `<div class="flbl">Pravidlá (${R.length})${R.length ? `<div class="list flst">${R.map(([r, i]) => `<button class="li" data-er="${i}"><span class="f">${esc(r.q)}</span>${ICO.chev}</button>`).join('')}</div>` : '<span class="note" style="margin:0">Zatiaľ žiadne. Pridáš ich v Pravidlách alebo pri zaraďovaní podľa obchodu.</span>'}</div>` : ''}`;
      if (c) del = 'Zmazať kategóriu';
    } else if (ed.kind === 'rule') {
      const r = F.rules[ed.k]; if (ed.k >= 0 && !r) { closeSheet(); return; }
      const hit = r ? setStats().rhit[ed.k] || 0 : 0;
      t = r ? 'Pravidlo' : 'Nové pravidlo';
      h = `<label class="flbl">Keď obchod alebo popis obsahuje<input class="inp" id="feq" value="${esc(r ? r.q : '')}" placeholder="Napr. KAUFLAND" autocomplete="off"></label>
        <label class="flbl">Zaradiť do${cSel(r ? r.cat : 'jedlo')}</label>
        ${r ? `<p class="note" style="margin:0">Teraz platí pre ${cnt(hit, 'pohyb', 'pohyby', 'pohybov')}. Ručne zmenené pohyby pravidlo neprepíše.</p>` : ''}`;
      if (r) del = 'Zmazať pravidlo';
    } else {
      const a = F.accts[ed.k]; if (ed.k >= 0 && !a) { closeSheet(); return; }
      t = a ? (a.name || CAT.KINDS[a.k]) : 'Pridať účet';
      const kSel = v => `<select class="inp" id="feak">${Object.entries(CAT.KINDS).map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
      h = `${a ? `<div class="flbl">IBAN<div class="fiban2">${esc(a.iban)}</div></div>` : `<label class="flbl">IBAN<input class="inp" id="feib" placeholder="SK12 …" autocomplete="off" autocapitalize="characters"></label>`}
        <label class="flbl">Názov<input class="inp" id="fean" value="${esc(a ? a.name || '' : '')}" placeholder="voliteľný" maxlength="40" autocomplete="off"></label>
        <label class="flbl">Druh účtu${kSel(a ? a.k : 'sav')}</label>`;
      if (a) del = 'Odstrániť z Moje účty';
    }
    $('fedh').textContent = t;
    $('fedb').innerHTML = h + (del ? `<button class="btn fdelb" id="fedx">${del}</button>` : '');
  }
  function saveEd() {
    if (ed.kind === 'cat') {
      const name = $('fen').value.trim().slice(0, 40); if (!name) { alert('Zadaj názov kategórie.'); return; }
      const raw = $('fel').value.replace(/\s|€/g, '').replace(',', '.'), v = raw === '' ? 0 : +raw;
      if (!isFinite(v) || v < 0 || v > 1e6) { alert('Limit zadaj v eurách, napr. 500 alebo 149,90. Prázdne pole = bez limitu.'); return; }
      let id = ed.k;
      if (!id) { id = CAT.addCat(F, name); if (!id) return; }
      const c = F.cats.find(x => x.id === id); if (!c) return;
      c.name = name; if (ed.h != null && c.id !== NEZ) c.h = ed.h;
      LIM.set(F, id, v);
      save(); closeSheet(); redraw(); drawSum(); toast(ed.k ? 'Kategória uložená' : 'Kategória pridaná');
    } else if (ed.kind === 'rule') {
      const q = $('feq').value.trim(), cat = $('fec').value; if (!q) { alert('Napíš text, ktorý má obchod obsahovať.'); return; }
      if (CAT.generic(q)) { alert(`„${q}“ je príliš všeobecné (sedelo by na veľa rôznych pohybov). Skús presnejší názov obchodu.`); return; }
      const r = F.rules[ed.k];
      if (r) { r.q = q; r.cat = cat; } else CAT.addRule(F, q, cat);
      save(); closeSheet(); redraw(); drawSum(); toast(r ? 'Pravidlo uložené' : 'Pravidlo pridané');
    } else {
      const a = F.accts[ed.k], name = $('fean').value.trim().slice(0, 40), k = $('feak').value;
      if (a) { a.name = name; a.k = k; }
      else if (!CAT.setAcct(F, $('feib').value, name || CAT.KINDS[k], k)) { alert('Toto nevyzerá ako IBAN (napr. SK12 3456 …).'); return; }
      save(); closeSheet(); redraw(); drawSum(); toast(a ? 'Účet uložený' : 'Účet pridaný');
    }
  }
  function delEd() {
    if (ed.kind === 'cat') {
      const c = P.cats[ed.k]; if (!c) return;
      const nr = F.rules.filter(r => r.cat === c.id).length;
      if (!confirm(`Zmazať kategóriu „${c.name}“?${nr ? ` Zmaže sa aj ${cnt(nr, 'pravidlo', 'pravidlá', 'pravidiel')}.` : ''} Jej pohyby budú nezaradené.`)) return;
      CAT.delCat(F, c.id);
    } else if (ed.kind === 'rule') { if (!F.rules[ed.k]) return; F.rules.splice(ed.k, 1); }
    else { const a = F.accts[ed.k]; if (!a || !confirm(`Odstrániť účet ${a.iban} z Moje účty?`)) return; F.accts.splice(ed.k, 1); }
    save(); closeSheet(); redraw(); drawSum(); toast('Zmazané');
  }
  $('sFEd').addEventListener('click', e => {
    const t = e.target; let b;
    if ((b = t.closest('[data-hue]'))) { ed.h = +b.dataset.hue; $('fedb').querySelectorAll('[data-hue]').forEach(x => x.classList.toggle('on', x === b)); return; }
    if ((b = t.closest('[data-er]'))) { ed = { kind:'rule', k:+b.dataset.er, h:null }; drawEd(); $('fedb').scrollTop = 0; return; }
    if (t.closest('#fedx')) { delEd(); return; }
    if (t.closest('#fedok')) { if (document.activeElement) document.activeElement.blur(); saveEd(); return; }
    if (t.closest('#fedc')) closeSheet();
  });

  $('fimp').addEventListener('click', e => {
    const t = e.target; let b;
    if (t.closest('[data-back]')) { closePush(); return; }
    if (t.closest('[data-fpick]')) { fi.click(); return; }
    if (t.closest('[data-iagain]')) { impRes = false; drawImp(); $('pFImp').scrollTop = 0; return; }
    if (t.closest('[data-fzar]')) { drawZar('Import'); openPush('pFZar', true); return; }
    if (t.closest('[data-fdedup]')) {
      const G = OFX.twins(F), n = G.reduce((s, g) => s + g.extra.length, 0);
      if (!n || !confirm(`Zmazať ${cnt(n, 'novšiu kópiu', 'novšie kópie', 'novších kópií')} zdvojených platieb? Staršie ostanú. Zmazanie sa nedá vrátiť, pre istotu si najprv urob zálohu Financií v Nastaveniach.`)) return;
      const bak = JSON.stringify(F.tx);
      OFX.untwin(F, G);
      if (!save()) { F.tx = JSON.parse(bak); re(); return; }
      drawImp(); drawExp(); drawSum(); return;
    }
    const leave = () => { while (pushOpen) closePush(); setSub(0); };
    if (t.closest('[data-idone]')) { leave(); $('vFExp').scrollTo({ top:0 }); return; }
    if ((b = t.closest('[data-igo]'))) {
      leave();
      if (b.dataset.igo === 'todo') { todoOpen = true; drawExp(); $('vFExp').scrollTo({ top:0 }); }
      else { flt = { q:'', c:b.dataset.igo, s:flt.s }; drawExp(); setTimeout(() => $('flist').scrollIntoView({ behavior:'smooth', block:'start' }), 400); }
    }
  });
  // na PC sa dá súbor pretiahnuť myšou
  $('pFImp').addEventListener('dragover', e => { e.preventDefault(); $('pFImp').classList.add('fdrag'); });
  $('pFImp').addEventListener('dragleave', e => { if (e.target === $('pFImp')) $('pFImp').classList.remove('fdrag'); });
  $('pFImp').addEventListener('drop', e => { e.preventDefault(); $('pFImp').classList.remove('fdrag'); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) importFile(f); });

  /* ---------- Udalosti zoznamu ---------- */
  $('fexp').addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-fimp]')) { openImp(false); return; }
    if (t.closest('[data-fset]')) { drawSet(); openPush('pFSet'); return; }
    if (t.closest('[data-fzar]')) { drawZar('Výdavky'); openPush('pFZar'); return; }
    const mv = t.closest('[data-fmv]');
    if (mv) { moveMonth(+mv.dataset.fmv); return; }
    const fm = t.closest('[data-fmi]'); if (fm) { pickMonth(fm.dataset.fmi); return; }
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
    if (t.closest('[data-fsort]')) { sortOpen = !sortOpen; const y = $('vFExp').scrollTop; drawExp(); $('vFExp').scrollTop = y; return; }
    const so = t.closest('[data-fso]'); if (so) { flt.s = so.dataset.fso; sortOpen = false; const y = $('vFExp').scrollTop; drawExp(); $('vFExp').scrollTop = y; return; }
    const gr = t.closest('[data-grp]'); if (gr) { const k = gr.dataset.grp, y = $('vFExp').scrollTop; grpOpen[k] = !grpOpen[k]; drawList(); $('vFExp').scrollTop = y; return; }
    const qc = t.closest('[data-qc]'); if (qc) { quickCat(qc.dataset.qc, qc.dataset.c); return; }
    if (Date.now() - swUsed < 400) return;                          // po potiahnutí riadku neotvárať detail
    const op = t.closest('[data-open]'); if (op) { openTx(op.dataset.open); return; }
    const row = t.closest('[data-id]'); if (row) { openTx(row.dataset.id); return; }
  });
  $('fexp').addEventListener('input', e => { if (e.target.id === 'fq') { flt.q = e.target.value; drawList(); } });
  $('fexp').addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('ftodo')) todoOpen = e.target.open; }, true);

  /* ---------- Záloha Financií do súboru ---------- */
  async function exportBk() {
    const d = new Date(), ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const bk = FSYNC.backup(F); if (typeof VYL !== 'undefined' && VYL.count()) bk.vylety = VYL.backup();   // výlety idú do tej istej zálohy
    if (Object.keys(MESTA).length) bk.mesta = MESTA;                                                              // mestá platieb kartou
    const ok = await shareFile(`financie-zaloha-${ds}.json`, JSON.stringify(bk, null, 1));
    if (!ok) return;
    F.lastExport = Date.now(); persist(); redraw(); toast('Záloha Financií vytvorená');
  }
  const bi = document.createElement('input');
  bi.type = 'file'; bi.accept = '.json,application/json'; bi.style.display = 'none';
  document.body.appendChild(bi);
  bi.onchange = async () => {
    const f = bi.files[0]; bi.value = ''; if (!f) return;
    try {
      const o = FSYNC.restore(JSON.parse(await f.text())), vy = o.vylety, ms = o.mesta; delete o.vylety; delete o.mesta;   // výlety (ak sú v zálohe) patria do planovac-vylety
      if (+o.schema > SCHEMA) throw new Error('Zálohu vytvorila novšia verzia appky. Zavri appku a otvor ju znova, aby sa aktualizovala.');
      const n = Object.keys(o.tx).length;
      const nv = vy && vy.trips && typeof vy.trips === 'object' ? Object.keys(vy.trips).length : 0;
      if (!confirm(`Načítať zálohu Financií (${cnt(n, 'pohyb', 'pohyby', 'pohybov')}, ${cnt(o.imp.length, 'import', 'importy', 'importov')}${nv ? ', ' + cnt(nv, 'výlet', 'výlety', 'výletov') : ''})? Všetky súčasné Financie ${SY ? 'v tomto zariadení aj (cez synchronizáciu) v ostatných zariadeniach' : 'v tomto zariadení'} sa nahradia.${nv ? " Výlety sa tiež nahradia výletmi zo zálohy." : ""} Dáta smien sa nezmenia.`)) return;
      if (broken) { broken = false; snap = FSYNC.keyMap(F); }   // poškodené dáta sa nahrádzajú zálohou
      const keep = { mod:F.mod, fsync:F.fsync, lastExport:F.lastExport };
      F = norm(o); F.mod = keep.mod; if (keep.fsync) F.fsync = keep.fsync; else delete F.fsync;
      const le = Math.max(+o.lastExport || 0, +keep.lastExport || 0); if (le) F.lastExport = le; else delete F.lastExport;
      if (!persist()) return;
      if (ms && typeof ms === 'object' && !Array.isArray(ms)) addCities(ms);
      if (vy && typeof VYL !== 'undefined') try { VYL.restore(vy); } catch (e) { alert('Výlety zo zálohy sa nenačítali: ' + (e.message || e)); }
      last = null; initMonth(); redraw(); drawSum(); toast('Záloha Financií načítaná');
    } catch (e) { alert('Import zálohy zlyhal: ' + (e.message || e)); }
  };

  /* ---------- Synchronizácia (sieť rieši index.html) ---------- */
  let pendDraw = false;
  const typing = () => { const a = document.activeElement; return !!(a && a.closest && a.closest('#fin input, #fin textarea, #fin select, #sFTx input, #sFTx textarea, #sFTx select, #pFSet input, #pFSub input, #pFZar select, #pFLim input, #sFEd input, #sFEd select')); };
  function remoteDraw() {
    if (!drawn) return;
    if (typing()) { pendDraw = true; return; }
    pendDraw = false;
    if (txId && !F.tx[txId] && openSh === 'sFTx') { closeSheet(); txId = null; }
    redraw(); drawSum();
  }
  document.addEventListener('focusout', () => { if (pendDraw) setTimeout(() => { if (pendDraw && !typing()) remoteDraw(); }, 50); });
  // posledný spoločný stav kategórií, pravidiel, účtov, prezývok a limitov s GitHubom: nový kľúč { repo, v }, len v zariadení
  const SPK = 'planovac-fin-spol';
  // SP je v pamäti spolu s F: iné okno ho zmení až po uložení svojich Financií (fromWindow), nikdy skôr
  const readBase = t => { try { const o = JSON.parse(t || 'null'); return o && o.v && typeof o.v === 'object' ? o : null; } catch (e) { return null; } };
  let SP = readBase(ST.getItem(SPK));
  const baseTxt = (doc, repo) => JSON.stringify({ repo, v:FSYNC.baseOf(doc) });
  function setBase(t) { SP = readBase(t); try { if (ST.getItem(SPK) !== t) ST.setItem(SPK, t); } catch (e) {} }
  function syncMerge(doc, repo) {
    const was = all().length, b = baseTxt(doc, repo), r = FSYNC.merge(F, doc, F.fsync !== repo, SP && SP.repo === repo ? SP.v : null);
    let done = true;
    if (r.changed) { CAT.upgrade(F); snap = FSYNC.keyMap(F); done = write(); re(); if (!was) initMonth(); remoteDraw(); }
    if (done) setBase(b);   // spoločný stav nesmie predbehnúť uložené dáta, chýbajúci riadok by vyzeral ako zmazaný
    return r;
  }
  // iné okno toho istého prehliadača uložilo Financie alebo mestá platieb (index.html: fromWindow); vráti, či kľúč patrí sem
  function fromWindow(key, txt) {
    if (key === SPK) { SP = readBase(txt); return true; }
    if (key === MSK) { MESTA = JSON.parse(txt || '{}'); return true; }
    if (key !== FKEY || !txt || broken) return key === FKEY;
    const o = JSON.parse(txt);
    if (+o.schema > SCHEMA) { location.reload(); return true; }   // v druhom okne už beží novšia verzia appky
    const n = norm(o), was = all().length;
    for (const k of ['fsync', 'lastExport']) if (n[k] !== undefined) F[k] = n[k];
    const r = FSYNC.merge(F, FSYNC.build(n), false);
    if (r.changed) { CAT.upgrade(F); snap = FSYNC.keyMap(F); re(); if (!was) initMonth(); remoteDraw(); if (PART === 'home') renderHome(); }
    if (r.newer) write();
    return true;
  }
  function syncDone(repo) { if (F.fsync !== repo) { F.fsync = repo; write(); } }

  /* ---------- Navigácia ---------- */
  function draw() {
    drawExp(); drawSum();
    document.querySelectorAll('.ftab').forEach((b, i) => { b.innerHTML = SUBS[i][2] + `<span class="lb">${SUBS[i][1]}</span>`; });
    drawn = true;
  }
  function capW() { return ($('ftabs').clientWidth - NAVX - 6) / 2; }
  function placeCap(px) { const c = $('fcap'); navHi('.ftab', px != null ? Math.round(px / capW()) : sub); c.style.width = capW() + 'px'; c.style.transform = `translateX(${px != null ? px : sub * capW()}px)`; }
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
      placeCap(); if (!how) $(SUBS[i][0]).scrollTo({ top:0, behavior:'smooth' }); if (isPC()) repick(); return;
    }
    sub = i;
    SUBS.forEach(([id], j) => $(id).classList.toggle('on', j === i));
    document.querySelectorAll('.ftab').forEach((b, j) => b.classList.toggle('on', j === i));
    placeCap(); navFull();
    if (UI.fin !== i) { UI.fin = i; saveUI(); }
    const rem = Math.abs(i - FP);
    if (how === 'now' || PART !== 'fin' || isPC()) { cancelAnimationFrame(fRaf); fAnim = false; setFP(i); if (isPC()) repick(); }
    else animFP(i, how === 'drag' ? 240 + 320 * Math.min(1, rem) : 380 + 90 * rem, how === 'drag' ? easeO : easeIO);
  }
  // počítač: po príchode do Výdavkov musí vybraná platba patriť do zobrazeného zoznamu
  function repick() { if (sub === 0 && $('flist')) { pickKey = ''; drawList(); } else syncPC(); }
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

  // mesiac zvonku (ťuknutie na widget na Úvode, návrat appky na aktuálny mesiac); redraw = prekresliť aj Prehľad
  function setMonth(y, m, redraw) {
    if (y === vy && m === vm) return; vy = y; vm = m; last = null;
    if (drawn) { drawExp(); if (redraw) drawSum(); }
  }
  function pickMonth(k) { const y = +k.slice(0, 4), m = +k.slice(5, 7) - 1; if (y === vy && m === vm) return; vy = y; vm = m; last = null; drawExp(); drawSum(); }
  function moveMonth(d) { const x = new Date(vy, vm + d, 1); vy = x.getFullYear(); vm = x.getMonth(); last = null; drawExp(); drawSum(); }
  // zóna mesiaca ide za prstom; po pustení odíde a nový mesiac priletí z druhej strany
  let mAnim = false;
  const mzEls = () => (sub === 1 ? $('fsum') : $('fexp')).querySelectorAll('.fmz');
  function setMZ(d, tr) {
    const W = innerWidth;
    for (const el of mzEls()) { el.style.transition = tr || 'none'; el.style.transform = d ? `translate3d(${d}px,0,0)` : ''; el.style.opacity = d ? Math.max(0, 1 - Math.abs(d) / W * 1.4) : ''; }
  }
  // Výdavky: karty mesiacov sa posúvajú ako v kalendári, susedná karta ide za prstom
  function setCar(d, tr) { const t = $('ftrk'); if (!t) return; t.style.transition = tr || 'none'; t.style.transform = `translate3d(calc(-100% - 10px + ${d}px),0,0)`; }
  function swipeCar(dir, ok) {
    const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!ok) { setCar(0, rm ? 'none' : 'transform .25s cubic-bezier(.2,.8,.2,1)'); return; }
    if (rm) { moveMonth(dir); return; }
    mAnim = true; const W = $('fcar').clientWidth + 10;
    setCar(-dir * W, 'transform .26s cubic-bezier(.2,.8,.2,1)');
    setTimeout(() => { moveMonth(dir); mAnim = false; }, 260);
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
      if (e.target.closest('#ftabs,input,select,textarea,.sw,.fchips,.fstrip,.fsw')) return;   // vodorovne posúvateľné časti nechať tak
      g = { x:e.clientX, y:e.clientY, t:performance.now(), on:false, dx:0, mode:null, mz:!!e.target.closest('.fmz') };
    });
    FV.addEventListener('pointermove', e => {
      if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (isPC() && !g.mz) { g = null; return; }   // na počítači sa časti prepínajú v menu, myšou sa ťahá len mesiac
          g.on = true; FV.setPointerCapture && FV.setPointerCapture(e.pointerId);
          // v Prehľade sa najprv listuje medzi jeho záložkami, z Mesiaca doprava sa ide späť na Výdavky
          const hasPB = sub === 1 && $('fpb');
          g.mode = g.mz ? 'mon' : hasPB && (dx < 0 || ptab > 0) ? 'p' : 'm';
        } else return;
      }
      g.dx = dx; const W = innerWidth;
      if (g.mode === 'mon') { if (sub === 0 && $('ftrk')) setCar(dx); else setMZ(dx); return; }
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
      if (st.mode === 'mon') { if (sub === 0 && $('ftrk')) swipeCar(dir, far); else swipeMonth(dir, far); return; }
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
      setSub(Math.max(0, Math.min(1, Math.floor((e.clientX - r.left - NAVX) / capW()))), moved ? 'drag' : undefined);
    });
    nav.addEventListener('pointercancel', () => { sx = null; $('fcap').classList.remove('drag'); setSub(sub, 'drag'); });
    // klávesnica (Enter/medzerník na tlačidle) – ťuknutie už vybavil pointerup
    nav.addEventListener('click', e => { if (Date.now() - ptrAt < 500) return; const b = e.target.closest('.ftab'); if (b) setSub(+b.dataset.ftab); });
  })();
  addEventListener('resize', () => { if (PART === 'fin') { placeCap(); if (!fAnim) setFP(FP); } });
  // len čítanie pre Výlety (vylety.js): pohyby, ich mesačná kategória a zobrazovaný názov
  const txs = () => F.tx;
  const catName = id => { const c = F.tx[id] && CAT.cls(P, id); return c && c.cat ? catOf(c.cat).name : c ? TY[c.ty] || '' : ''; };
  // počítač: posledné platby mesiaca na Úvode
  const last6 = (y, m, n) => { const mk = `${y}-${String(m + 1).padStart(2, '0')}`, k = t => txDay(t) + (t.tm || '');
    return all().filter(([, t]) => t.t === 'D' && !t.off && txDay(t).slice(0, 7) === mk).sort((a, b) => k(b[1]).localeCompare(k(a[1]))).slice(0, n).map(x => txRow(x[0])).join(''); };
  function layout() { opn.cum = isPC(); if (drawn) draw(); setSub(sub, 'now'); }
  return { V:49, nopick, docked, sub:() => sub, go:i => setSub(i, 'now'), open:openTx, last:last6, layout, show, widget, home, openZar, openImp:() => openImp(false), setMonth, KEY:FKEY, SCHEMA, syncOk:() => !broken, syncDoc:() => FSYNC.build(F), syncMerge, syncDone, baseTxt, setBase, fromWindow, txs, catName, name:shown, city, kind:id => { const c = F.tx[id] && CAT.cls(P, id); return c ? c.ty : ''; } };
})();
if (PART === 'fin') FIN.show(); else if (PART === 'home') renderHome();   // widget Financií potrebuje FIN
