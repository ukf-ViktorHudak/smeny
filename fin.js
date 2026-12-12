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
  //   trules:{ IBAN:{ty,cat} }, notMine:[IBAN], me:'meno', nick:{ IBAN:'prezývka' } }
  // Schéma 1 → 2: len pribudnú cats, rules, accts, trules, notMine, me (pohyby sa nemenia).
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
  const abar = `<div class="abar"><button class="back" data-go="home">${ICO.l}Menu</button><button class="lnk" data-go="smeny">Smeny${ICO.r}</button></div>`;
  const empty = (ico, t, s, extra) => `<div class="card fempty">${ico}<b>${t}</b><span>${s}</span>${extra || ''}</div>`;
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
      ${pend ? '<div class="note">Prichádzajúce platby od cudzích ľudí appka nezaraďuje sama. Rozhodni o nich nižšie.</div>' : ''}</div>`;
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

  function sumCard() {
    const s = CAT.month(P, mkey());
    const row = (l, v, c) => `<div><span>${l}</span><span${c ? ` class="${c}"` : ''}>${v}</span></div>`;
    let h = `<div class="card lines">
      ${row('Výdavky', eur(s.net), 'minus')}
      ${s.ref ? row('z toho odpočítané vrátenia', eur(s.ref)) : ''}
      ${row('Sporenie a investície (čisté)', eur(s.netSav))}
      ${s.wd ? row('z toho výbery zo sporenia', '−' + eur(s.wd)) : ''}
      ${s.inc ? row('Ostatné príjmy', '+' + eur(s.inc), 'fin') : ''}
      ${s.own ? row('Vlastné prevody (nerátajú sa)', eur(s.own)) : ''}
    </div>`;
    const w = [];
    if (s.pend) w.push(`${cnt(s.pend, 'pohyb čaká', 'pohyby čakajú', 'pohybov čaká')} na rozhodnutie`);
    if (s.nez) w.push(`${cnt(s.nez, 'výdavok je nezaradený', 'výdavky sú nezaradené', 'výdavkov je nezaradených')}`);
    if (w.length) h += `<div class="note">${w.join(', ')}. Ťukni na pohyb a vyber typ alebo kategóriu.</div>`;
    return h;
  }

  function fltOpts() {
    const s = CAT.month(P, mkey());
    const o = (v, l) => `<option value="${v}"${flt.c === v ? ' selected' : ''}>${esc(l)}</option>`;
    return o('', 'Všetky pohyby') + o('t:exp', 'Len výdavky') + o('t:pend', TY.pend)
      + `<optgroup label="Kategórie">${F.cats.map(c => o('c:' + c.id, c.name + (s.byCat[c.id] ? ` (${eur(s.byCat[c.id])})` : ''))).join('')}</optgroup>`
      + `<optgroup label="Typy">${['sav', 'wd', 'own', 'ref', 'inc', 'ign'].map(k => o('t:' + k, TY[k])).join('')}</optgroup>`;
  }

  function drawList() {
    const mk = mkey(), q = CAT.nrm(flt.q);
    let list = all().filter(([id, t]) => CAT.cls(P, id).mk === mk || txDay(t).slice(0, 7) === mk);
    if (flt.c) list = list.filter(([id]) => { const c = CAT.cls(P, id); return flt.c[0] === 't' ? c.ty === flt.c.slice(2) : (c.ty === 'exp' || c.ty === 'ref') && c.cat === flt.c.slice(2); });
    if (q) list = list.filter(([, t]) => CAT.nrm([t.shop, CAT.label(F, t), t.memo, t.note].join(' ')).includes(q));
    list.sort((a, b) => (txDay(b[1]) + (b[1].tm || '')).localeCompare(txDay(a[1]) + (a[1].tm || '')));
    let h = '', day = '', rows = '';
    const flush = () => { if (rows) h += `<div class="list">${rows}</div>`; rows = ''; };
    for (const [id, t] of list) {
      const d = txDay(t), c = CAT.cls(P, id);
      if (d !== day) { flush(); day = d; const w = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay(); h += `<div class="sec">${DW[w]} ${dmy(d)}${d.slice(0, 7) !== mk ? ' ' + d.slice(0, 4) : ''}</div>`; }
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

  function drawExp() {
    const mk = mkey();
    const list = all().filter(([, t]) => txDay(t).slice(0, 7) === mk);
    const any = all().length > 0;
    let h = abar + `<div class="hd"><div><div class="sub">${vy}</div><h1>${MN[vm]}</h1></div><div style="display:flex;gap:8px">
      <button class="gb" data-fmv="-1" aria-label="Predchádzajúci mesiac">${ICO.l}</button><button class="gb" data-fmv="1" aria-label="Ďalší mesiac">${ICO.r}</button></div></div>`;
    const tools = `<div class="ftools"><button class="lnk fimpl" data-fimp>${ICO_IN}Import</button><button class="lnk fimpl" data-fset aria-label="Nastavenia Financií">${ICO.set}Nastavenia</button></div>`;
    if (!any) {
      $('fexp').innerHTML = h + resCard() + empty(ICO_RC, 'Zatiaľ tu nie sú žiadne pohyby',
        'Stiahni z Tatra banky export pohybov vo formáte XML (OFX) a načítaj ho sem. Súbor sa spracuje len v tomto zariadení.',
        `<button class="btn blue fimp" data-fimp>${ICO_IN}Importovať výpis</button>`)
        + `<button class="lnk" data-fset style="align-self:center">Nastavenia Financií</button>`;
      return;
    }
    h += `<div class="row2">${tools}<span class="mut fcnt">${cnt(list.length, 'pohyb', 'pohyby', 'pohybov')}</span></div>`;
    h += resCard() + covCard() + ownCard() + pendCard();
    if (list.length) h += sumCard();
    h += `<div class="fflt"><input class="inp" id="fq" type="search" placeholder="Hľadať v popise" value="${esc(flt.q)}" autocomplete="off"><select class="inp" id="fc" aria-label="Filter">${fltOpts()}</select></div>`;
    h += `<div class="stack" id="flist"></div>`;
    h += `<button class="lnk fdel" id="fdel">Vymazať všetky importované pohyby</button>`;
    $('fexp').innerHTML = h;
    drawList();
  }
  function redraw() { re(); const y = $('vFExp').scrollTop, ys = $('vFSum').scrollTop; drawExp(); drawSum(); $('vFExp').scrollTop = y; $('vFSum').scrollTop = ys; if (txId && openSh === 'sFTx') drawTx(); if (pushOpen === 'pFSet') drawSet(); }

  /* ---------- Prehľad (fáza 6) ---------- */
  // príjem zo smien za mesiac: to isté číslo ako v Prehľade smien (čistý odhad, bez daní hrubý),
  // dáta smien sa len čítajú cez stats() z index.html, nič sa v nich nemení
  function smInc(y, m) {
    if (typeof stats !== 'function' || typeof S === 'undefined') return null;
    const R = stats(y, m); if (!S.cats.some(c => R.P[c.id] && R.P[c.id].d)) return null;
    return { v:Math.round((S.tax.on ? R.net : R.earn) * 100) / 100, net:!!S.tax.on, tips:R.tips };
  }
  const pct = n => (Math.round(n * 10) / 10).toLocaleString('sk-SK') + ' %';
  const dl = (d, good) => d == null || !isFinite(d) || Math.abs(d) < 0.05 ? '' : `<span class="fdl ${(d > 0) === good ? 'up' : 'dn'}">${d > 0 ? '▲' : '▼'} ${pct(Math.abs(d))}</span>`;
  function sumNav() {
    return abar + `<div class="hd"><div><div class="sub">${vy}</div><h1>${MN[vm]}</h1></div><div style="display:flex;gap:8px">
      <button class="gb" data-fmv="-1" aria-label="Predchádzajúci mesiac">${ICO.l}</button><button class="gb" data-fmv="1" aria-label="Ďalší mesiac">${ICO.r}</button></div></div>`;
  }
  function drawSum() {
    if (!all().length) {
      $('fsum').innerHTML = abar + `<div class="hd"><h1>Prehľad</h1></div>` + empty(ICO.stat, 'Zatiaľ nie je čo zobraziť', 'Grafy a štatistiky sa ukážu po importe výpisu vo Výdavkoch.');
      return;
    }
    const mk = mkey(), pk = SUM.prevMk(mk), py = +pk.slice(0, 4), pm = +pk.slice(5, 7) - 1, n = SUM.dim(mk), np = SUM.dim(pk);
    const cov = OFX.month(F.imp, vy, vm), days = SUM.covDays(cov, n), part = cov.st === 'part';
    const s = SUM.totals(P, mk), I = smInc(vy, vm), Ip = smInc(py, pm);
    const cut = part ? Math.min(cov.to, np) : 0;              // pri neúplnom mesiaci porovnávam rovnaké obdobie
    const sp = SUM.totals(P, pk, cut), covP = OFX.month(F.imp, py, pm), daysP = cut || SUM.covDays(covP, np);
    const C = SUM.cards(I ? I.v : null, s, days), Cp = SUM.cards(Ip ? Ip.v : null, sp, daysP);
    const hasP = covP.st !== 'none';
    const d = (k, good) => hasP || k === 'inc' ? dl(SUM.delta(C[k], Cp[k]), good) : '';
    const now = new Date(), fut = mk >= `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    let h = sumNav() + covCard();
    const w = [];
    if (s.pend) w.push(`${cnt(s.pend, 'pohyb čaká', 'pohyby čakajú', 'pohybov čaká')} na rozhodnutie`);
    if (s.nez) w.push(`${cnt(s.nez, 'výdavok je nezaradený', 'výdavky sú nezaradené', 'výdavkov je nezaradených')}`);
    if (w.length) h += `<div class="card fcov wait"><i></i><div><b>Prehľad môže byť nepresný</b><span>${w.join(', ')}.</span><button class="lnk" data-fgo="${s.pend ? 't:pend' : 'c:' + NEZ}" style="margin-top:4px">Zaradiť vo Výdavkoch</button></div></div>`;

    const box = (l, v, sub, cls, x) => `<div class="card box fbox"><div class="l">${l}</div><b${cls ? ` class="${cls}"` : ''}>${v}</b>${sub ? `<small>${sub}</small>` : ''}${x || ''}</div>`;
    const incSub = I ? (I.net ? 'čistý odhad' : 'hrubý, bez odvodov') + (fut ? ' · podľa plánu' : '') : 'žiadne smeny';
    h += `<div class="fbox2">
      ${box('Príjem zo smien', I ? eur(I.v) : '—', incSub, I && I.v < 0 ? 'neg' : '', d('inc', true))}
      ${box('Výdavky', cov.st === 'none' ? '—' : eur(C.exp), part ? `do ${cov.to}. ${vm + 1}.` : '', '', d('exp', false))}
      ${box('Sporenie', cov.st === 'none' ? '—' : eur(C.sav), C.savRate != null ? pct(C.savRate) + ' z príjmu' : '', '', d('sav', true))}
      ${box('Zostatok', C.bal != null && cov.st !== 'none' ? eur(C.bal) : '—', 'príjem − výdavky − sporenie', C.bal < 0 ? 'neg' : '', part ? '' : d('bal', true))}
      ${box('Miera úspor', C.rate != null && cov.st !== 'none' ? pct(C.rate) : '—', C.savRate != null ? 'z toho sporenie ' + pct(C.savRate) : '', C.rate < 0 ? 'neg' : '', '')}
      ${box('Denný priemer', C.avg != null ? eur(C.avg) : '—', part ? `odhad do konca: ${eur(Math.round(C.avg * n * 100) / 100)}` : 'výdavky na deň', '', d('avg', false))}
    </div>`;
    const ln = [];
    if (s.inc) ln.push(`<div><span>Ostatné príjmy (nerátajú sa do príjmu)</span><span class="fin">+${eur(s.inc)}</span></div>`);
    if (I && I.tips) ln.push(`<div><span>Tringelty zo smien (nie sú v príjme)</span><span>+${eur(I.tips)}</span></div>`);
    if (ln.length) h += `<div class="card lines">${ln.join('')}</div>`;
    h += `<p class="note">▲▼ oproti ${part ? `rovnakému obdobiu (1.–${cut}.) minulého mesiaca` : 'minulému mesiacu'}${hasP ? '' : ' (za minulý mesiac nie je výpis, porovnávam len príjem)'}. Príjem je ${I && I.net ? 'čistý odhad' : 'zárobok'} zo smien, rovnaký ako v Prehľade smien.${part ? ' Odhad do konca mesiaca = súčasné tempo × počet dní mesiaca.' : ''}</p>`;

    if (cov.st === 'none' && !s.net) { $('fsum').innerHTML = h + more(mk, s, I); return; }

    // výdavky podľa kategórií
    const cats = Object.entries(s.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);
    const pos = cats.reduce((x, [, a]) => x + a, 0);
    if (cats.length) {
      h += `<div class="sec">Výdavky podľa kategórií</div><div class="card fch">
        ${SUM.donut(cats.map(([id, a]) => ({ h:catOf(id).h, a })), esc(eur(s.net)), 'výdavky')}
        <div class="fct">${cats.map(([id, a]) => `<button class="fcr" data-fgo="c:${esc(id)}">${sq(id)}<span class="f">${esc(catOf(id).name)}</span><span class="r">${eur(a)}</span><span class="p">${pct(a / pos * 100)}</span></button>`).join('')}</div></div>
        <p class="note">Ťukni na kategóriu a zobrazia sa jej pohyby.${s.ref ? ` Vrátenia (${eur(s.ref)}) sú odpočítané v ich kategóriách.` : ''}</p>`;
    }

    // kumulatívne výdavky: tento vs. minulý mesiac
    const a = SUM.cum(P, mk), b = hasP ? SUM.cum(P, pk) : [];
    const upTo = cov.st === 'part' || cov.st === 'gap' ? cov.to : days ? n : 0;
    if (upTo || b.length) {
      const ai = upTo ? a[upTo - 1] : 0, bi = b.length ? b[Math.min(upTo || n, b.length) - 1] : null;
      const cmp = bi == null || !upTo ? '' : ai > bi ? `o ${eur(ai - bi)} viac ako minule k ${Math.min(upTo, b.length)}. dňu` : ai < bi ? `o ${eur(bi - ai)} menej ako minule k ${Math.min(upTo, b.length)}. dňu` : 'rovnako ako minule';
      h += `<div class="sec">Kumulatívne výdavky</div><div class="card fch fchl">${SUM.line(a, upTo, b, v => Math.round(v).toLocaleString('sk-SK') + ' €')}
        <div class="flg"><span><i class="c"></i>${MN[vm]}</span>${b.length ? `<span><i class="b"></i>${MN[pm]}</span>` : ''}</div>
        ${cmp ? `<div class="fcmp">${cmp}</div>` : ''}</div>`;
    }

    // top obchody a najväčšie výdavky
    const T = SUM.shops(P, mk, 5);
    const shopRow = (o, r) => `<div class="li fsh">${sq(o.cat)}<span class="f">${esc(o.name)}</span><span class="r">${r}</span></div>`;
    if (T.bySum.length) h += `<div class="sec">Top obchody podľa sumy</div><div class="list">${T.bySum.map(o => shopRow(o, `${eur(o.a)} <small>${o.n}×</small>`)).join('')}</div>`;
    if (T.byCnt.length) h += `<div class="sec">Top obchody podľa počtu nákupov</div><div class="list">${T.byCnt.map(o => shopRow(o, `${o.n}× <small>${eur(o.a)}</small>`)).join('')}</div>`;
    const big = SUM.biggest(P, mk, 5);
    if (big.length) h += `<div class="sec">Najväčšie výdavky</div><div class="list">${big.map(id => { const t = F.tx[id], c = CAT.cls(P, id);
      return `<button class="li ftx" data-open="${id}">${sq(c.cat)}<div class="f"><div class="nm">${esc(CAT.label(F, t))}</div><div class="s">${dmy(txDay(t))} · ${esc(catOf(c.cat).name)}</div></div><div class="r am">−${money(t.a, t.cur)}</div></button>`; }).join('')}</div>`;
    $('fsum').innerHTML = h + more(mk, s, I);
  }
  /* ---------- Prehľad, rozšírenie (fáza 7) ---------- */
  let selDay = null, trCat = '';
  const MS = ['jan', 'feb', 'mar', 'apr', 'máj', 'jún', 'júl', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const DWL = ['pondelok', 'utorok', 'stredu', 'štvrtok', 'piatok', 'sobotu', 'nedeľu'], DWS = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];
  const num = (n, d) => n.toLocaleString('sk-SK', { maximumFractionDigits:d == null ? 1 : d });
  const eur0 = v => Math.round(v).toLocaleString('sk-SK') + ' €';
  const r2 = n => Math.round(n * 100) / 100;
  // hlavná práca mesiaca (najviac odpracovaných dní) a jej sadzba zo smien – len čítanie
  function mainJob(y, m) {
    if (typeof stats !== 'function' || typeof S === 'undefined' || typeof cv !== 'function') return null;
    const R = stats(y, m), mk = mkey(); let best = null;
    for (const c of S.cats) { const p = R.P[c.id], v = cv(c, mk); if (c.work && p && p.d && v.rate > 0 && (!best || p.d > best.d)) best = { d:p.d, name:c.name, h:c.h, pay:c.pay, rate:v.rate }; }
    return best;
  }
  function more(mk, s, I) {
    let h = '';
    const cov = OFX.month(F.imp, vy, vm);
    // kalendár výdavkov (heatmapa)
    if (cov.st !== 'none') {
      const dd = SUM.daily(P, mk), n = dd.length, mx = Math.max(1, ...dd), off = (new Date(vy, vm, 1).getDay() + 6) % 7;
      const miss = new Set(); for (const [a, b] of cov.miss) for (let i = a; i <= b; i++) miss.add(i);
      let g = DWS.map(x => `<div class="hw">${x}</div>`).join('') + '<i></i>'.repeat(off);
      for (let d = 1; d <= n; d++) {
        const v = dd[d - 1], ds = `${mk}-${String(d).padStart(2, '0')}`, al = v > 0 ? (0.15 + 0.85 * Math.sqrt(v / mx)).toFixed(2) : 0;
        g += `<button class="hx${miss.has(d) ? ' miss' : ''}${selDay === ds ? ' sel' : ''}" data-fday="${ds}" style="--a:${al}" aria-label="${d}. ${vm + 1}.: ${eur(v)}"><b>${d}</b>${v > 0 ? `<small>${eur0(v)}</small>` : ''}</button>`;
      }
      h += `<div class="sec">Kalendár výdavkov</div><div class="card fch"><div class="fheat">${g}</div>`;
      if (selDay && selDay.slice(0, 7) === mk) {
        const L = SUM.dayTx(P, selDay);
        h += `<div class="fdsel"><b>${dmy(selDay)}</b>${L.length ? '' : '<span class="mut"> · žiadne výdavky</span>'}</div>` + (L.length ? `<div class="fdl2">${L.map(id => { const t = F.tx[id], c = CAT.cls(P, id);
          return `<button class="li ftx" data-open="${id}">${sq(c.cat)}<div class="f"><div class="nm">${esc(CAT.label(F, t))}</div><div class="s">${c.ty === 'ref' ? 'Vrátenie · ' : ''}${esc(catOf(c.cat).name)}${t.tm ? ' · ' + t.tm : ''}</div></div><div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</div></button>`; }).join('')}</div>` : '');
      } else h += `<div class="note" style="margin:0">Ťukni na deň a zobrazia sa jeho výdavky. Čím tmavší deň, tým viac.</div>`;
      h += `</div>`;
    }
    // prepojenie so smenami
    const J = mainJob(vy, vm), cats = Object.entries(s.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);
    if (J && cats.length) {
      const w = a => { const x = SUM.workCost(a, J); return x.unit === 'h' ? `${num(x.v)} h` : `${num(x.v)} ${(r => r === 1 ? 'deň' : r >= 2 && r <= 4 && Number.isInteger(r) ? 'dni' : r % 1 ? 'dňa' : 'dní')(Math.round(x.v * 10) / 10)}`; };
      h += `<div class="sec">Koľko práce to stojí</div><div class="list">${cats.slice(0, 6).map(([id, a]) => `<div class="li fsh">${sq(id)}<span class="f">${esc(catOf(id).name)}</span><span class="r">${w(a)} <small>${eur(a)}</small></span></div>`).join('')}
        <div class="li fsh"><span class="sq gray"></span><span class="f"><b>Všetky výdavky</b></span><span class="r">${w(s.net)}</span></div></div>
        <p class="note">Prepočet na prácu ${esc(J.name)} podľa ${J.pay === 'hour' ? 'hodinovej' : 'dennej'} sadzby ${eur(J.rate)} zo smien (hrubá suma, bez odvodov).</p>`;
    }

    // dlhodobé trendy: posledných 12 mesiacov od prvého mesiaca s pohybmi
    let first = mk; for (const [, t] of all()) if (txDay(t).slice(0, 7) < first) first = txDay(t).slice(0, 7);
    const mks = SUM.lastMks(mk, 12).filter(x => x >= first);
    if (mks.length < 2) return h + `<div class="sec">Trendy</div><div class="card fempty" style="padding:18px"><span>Trendy, deň v týždni a pravidelné platby sa ukážu, keď budú výpisy aspoň za 2 mesiace.</span></div>`;
    const lbl = x => MS[+x.slice(5) - 1] + (mks.length > 6 && x.slice(5) === '01' ? ` ${x.slice(2, 4)}` : '');
    const T = mks.map(x => { const ss = SUM.totals(P, x), cv0 = OFX.month(F.imp, +x.slice(0, 4), +x.slice(5) - 1), ii = smInc(+x.slice(0, 4), +x.slice(5) - 1);
      const has = cv0.st !== 'none'; return { x, inc:ii ? ii.v : null, exp:has ? ss.net : null, sav:has ? ss.netSav : null, bal:has && ii ? r2(ii.v - ss.net - ss.netSav) : null, byCat:ss.byCat, has }; });
    h += `<div class="sec">Príjem vs. výdavky</div><div class="card fch">${SUM.bars(T.map(o => ({ l:lbl(o.x), v:[o.inc, o.exp, o.sav] })), ['bi', 'be', 'bs'], T.map(o => o.bal), eur0)}
      <div class="flg"><span><i class="lsw bi"></i>Príjem</span><span><i class="lsw be"></i>Výdavky</span><span><i class="lsw bs"></i>Sporenie</span><span><i class="ln"></i>Zostatok</span></div></div>`;
    const ok = T.filter(o => o.has && o.inc != null);
    if (ok.length) {
      const avg = k => r2(ok.reduce((a, o) => a + o[k], 0) / ok.length);
      h += `<p class="note">Priemer za ${cnt(ok.length, 'mesiac', 'mesiace', 'mesiacov')} s výpisom aj smenami: príjem ${eur(avg('inc'))}, výdavky ${eur(avg('exp'))}, sporenie ${eur(avg('sav'))}, zostatok ${eur(avg('bal'))}. Mesiace bez výpisu majú len príjem.</p>`;
    }
    // vývoj kategórie
    const used = F.cats.filter(c => T.some(o => o.byCat[c.id] > 0));
    if (used.length) {
      if (!used.some(c => c.id === trCat)) trCat = (cats[0] && cats[0][0]) || used[0].id;
      const cc = catOf(trCat), vals = T.map(o => o.has ? Math.max(0, o.byCat[trCat] || 0) : null), have = vals.filter(v => v != null);
      h += `<div class="sec">Vývoj kategórie</div><div class="card fch"><select class="inp" id="ftrc" aria-label="Kategória">${used.map(c => `<option value="${c.id}"${c.id === trCat ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <div class="fbarc" style="--h:${cc.h < 0 ? 0 : cc.h}"${cc.h < 0 ? ' data-gray' : ''}>${SUM.bars(T.map((o, i) => ({ l:lbl(o.x), v:[vals[i]] })), ['bc'], null, eur0)}</div>
        <div class="fcmp">Priemer ${eur(r2(have.reduce((a, v) => a + v, 0) / Math.max(1, have.length)))} mesačne · spolu ${eur(r2(have.reduce((a, v) => a + v, 0)))}</div></div>`;
    }
    // deň v týždni
    const R = OFX.ranges(F.imp), covd = ds => { const x = OFX_dn(ds); return R.some(r => x >= r[0] && x <= r[1]); };
    const D = SUM.dow(P, mks, covd);
    if (D.top >= 0) {
      const mx = Math.max(...D.avg);
      h += `<div class="sec">Deň v týždni</div><div class="card fch"><div class="fcmp" style="color:var(--tx)">Najviac míňaš v ${DWL[D.top]}, v priemere ${eur(D.avg[D.top])}.</div>
        <div class="fdow">${D.avg.map((v, i) => `<div${i === D.top ? ' class="top"' : ''}><span style="height:calc((100% - 34px) * ${mx ? Math.max(0.02, v / mx).toFixed(3) : 0.02})"></span><b>${DWS[i]}</b><small>${eur0(v)}</small></div>`).join('')}</div>
        <div class="note" style="margin:0">Priemer platieb kartou na jeden deň za ${cnt(mks.length, 'mesiac', 'mesiace', 'mesiacov')} (nájom a prevody sa nerátajú).</div></div>`;
    }
    // pravidelné platby
    const Q = SUM.recurring(P, mk);
    if (Q.length) {
      const sm = r2(Q.reduce((a, o) => a + o.mon, 0));
      h += `<div class="sec">Pravidelné platby (${Q.length})</div><div class="list">${Q.map(o => `<button class="li ftx" data-open="${o.id}">${sq(o.cat)}<div class="f"><div class="nm">${esc(o.name)}</div><div class="s">${o.n}× · naposledy ${dmy(o.last)}</div></div><div class="r am">${eur(o.mon)}<small class="mut" style="display:block;font-size:12px;font-weight:500;text-align:right">${eur(o.yr)}/rok</small></div></button>`).join('')}
        <div class="li fsh"><span class="sq gray"></span><span class="f"><b>Spolu</b></span><span class="r">${eur(sm)} <small>${eur(r2(sm * 12))}/rok</small></span></div></div>
        <p class="note">Rozpoznané automaticky: ten istý obchod alebo účet s podobnou sumou aspoň v 2 z posledných 6 mesiacov. Skontroluj, či ešte všetky potrebuješ.</p>`;
    }
    return h;
  }
  $('fsum').addEventListener('click', e => {
    const t = e.target;
    const mv = t.closest('[data-fmv]');
    if (mv) { const d = new Date(vy, vm + +mv.dataset.fmv, 1); vy = d.getFullYear(); vm = d.getMonth(); last = null; drawSum(); drawExp(); return; }
    const go = t.closest('[data-fgo]');
    if (go) { flt = { q:'', c:go.dataset.fgo }; drawExp(); setSub(0); $('vFExp').scrollTo({ top:0 }); return; }
    const dy = t.closest('[data-fday]');
    if (dy) { selDay = selDay === dy.dataset.fday ? null : dy.dataset.fday; const y = $('vFSum').scrollTop; drawSum(); $('vFSum').scrollTop = y; return; }
    const op = t.closest('[data-open]'); if (op) openTx(op.dataset.open);
  });
  $('fsum').addEventListener('change', e => { if (e.target.id === 'ftrc') { trCat = e.target.value; const y = $('vFSum').scrollTop; drawSum(); $('vFSum').scrollTop = y; } });

  /* ---------- Detail pohybu (vysúvací panel) ---------- */
  document.body.insertAdjacentHTML('beforeend', `<div class="sheet" id="sFTx" role="dialog" aria-label="Detail pohybu">
    <div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2 id="ftxh"></h2></div>
    <div class="sbody" id="ftxb"></div>
    <div class="sfoot"><button class="btn red" id="ftxr">Zrušiť ručné zmeny</button><button class="btn blue" id="ftxok">Hotovo</button></div></div>
    <div class="push" id="pFSet"><div class="wrap stack" id="fset"></div></div>`);
  sheetDrag($('sFTx')); pushSwipe($('pFSet'));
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
      h += `<div><div class="fl">Kategória${c.catBy === 'rule' ? ' · podľa pravidla' : c.catBy === 'link' ? ' · podľa nákupu' : ''}</div><select class="inp" id="fcat">${F.cats.map(k => `<option value="${k.id}"${k.id === c.cat ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}</select></div>`;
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
        if (q && confirm(`Uložiť ako pravidlo pre všetky pohyby s „${q}“ → ${P.cats[v].name}?\nPlatí aj pre už importované pohyby (okrem ručne zmenených). Pravidlá upravíš v Nastaveniach Financií.`)) {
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
    const used = {}; for (const id in F.tx) { const c = CAT.cls(P, id); if (c.cat) used[c.cat] = (used[c.cat] || 0) + 1; }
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
      <div class="list">${F.rules.map((r, i) => `<div class="frow" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 36px"><input class="inp" data-rq="${i}" value="${esc(r.q)}">${cSel(r.cat, `data-rc="${i}"`)}${del(`data-rx="${i}"`, 'Zmazať pravidlo')}</div>`).join('')}
        <div class="frow" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 44px"><input class="inp" id="fnrq" placeholder="Popis obsahuje…">${cSel('jedlo', 'id="fnrc"')}<button class="add" id="fnradd" aria-label="Pridať pravidlo">+</button></div></div>
      <p class="note">Ak popis pohybu obsahuje text (bez ohľadu na veľké písmená a diakritiku), dostane kategóriu. Platí prvé zhodné pravidlo zhora, nové pravidlá sa pridávajú navrch. Ručne zmenené pohyby pravidlá neprepíšu.</p>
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
    const mv = t.closest('[data-fmv]');
    if (mv) { const d = new Date(vy, vm + +mv.dataset.fmv, 1); vy = d.getFullYear(); vm = d.getMonth(); last = null; drawExp(); drawSum(); return; }
    if (t.closest('#fresx')) { last = null; drawExp(); return; }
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
  $('fexp').addEventListener('change', e => { if (e.target.id === 'fc') { flt.c = e.target.value; drawList(); } });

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
  const typing = () => { const a = document.activeElement; return !!(a && a.closest && a.closest('#fin input, #fin textarea, #fin select, #sFTx input, #sFTx textarea, #sFTx select, #pFSet input, #pFSet select')); };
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
  function placeCap() { const c = $('fcap'); c.style.width = capW() + 'px'; c.style.transform = `translateX(${sub * capW()}px)`; }
  function setSub(i) {
    if (i === sub && $(SUBS[i][0]).classList.contains('on')) { $(SUBS[i][0]).scrollTo({ top:0, behavior:'smooth' }); return; }
    sub = i;
    SUBS.forEach(([id], j) => $(id).classList.toggle('on', j === i));
    document.querySelectorAll('.ftab').forEach((b, j) => b.classList.toggle('on', j === i));
    placeCap();
    if (UI.fin !== i) { UI.fin = i; saveUI(); }
  }
  function show() { if (!drawn) draw(); else drawSum(); setSub(sub); placeCap(); }   // príjem zo smien sa mohol zmeniť

  $('ftabs').addEventListener('click', e => { const b = e.target.closest('.ftab'); if (b) setSub(+b.dataset.ftab); });
  addEventListener('resize', () => { if (PART === 'fin') placeCap(); });
  return { show, KEY:FKEY, SCHEMA, syncOk:() => !broken, syncDoc:() => FSYNC.build(F), syncMerge, syncDone };
})();
if (PART === 'fin') FIN.show();
