"use strict";
/* =====================================================================
   VÝLETY – samostatná časť appky (widget na Úvode, zložky výletov)
   Každý výlet je zložka: názov, od – do, mena, doprava, farba. Platby
   doň pridávaš ručne z importovaných výpisov (Financie), potiahnutím
   doľava ich vyradíš. Report: spolu, pred cestou / na mieste, na deň,
   kategórie a dni. Dáta a výpočty sú vo vyl-core.js (VYLC), pohyby sa
   len čítajú cez FIN (planovac-fin sa tu nemení).
   Kľúč úložiska planovac-vylety v ST (pri dočasnom prihlásení len
   sessionStorage), sync cez vylety.json (index.html: syncVyl).
   Používa spoločné pomôcky z index.html ($, esc, fmt, ICO, ST, openPush…).
   ===================================================================== */
const VYL = (() => {
  const VKEY = 'planovac-vylety';
  let D, broken = false;
  try { D = VYLC.norm(JSON.parse(ST.getItem(VKEY) || 'null')); } catch (e) { D = VYLC.norm(null); broken = true; }
  function write() { try { ST.setItem(VKEY, JSON.stringify(D)); return true; } catch (e) { alert('Uloženie výletov zlyhalo (asi je plné úložisko).'); return false; } }
  // uloženie po zmene výletu id (čas zmeny pre synchronizáciu)
  function save(id) {
    if (broken) { alert('Uložené výlety sa nedajú prečítať, preto ich neprepisujem. Daj mi vedieť.'); return false; }
    if (id) D.mod[id] = Date.now();
    if (!write()) return false;
    if (id && typeof vylChanged === 'function') vylChanged();
    return true;
  }

  /* ---------- Pomôcky ---------- */
  const SV = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const IC = {
    plane:SV('<path d="M2 16l20-8-7 13-3-6-6-2z"/>'), bed:SV('<path d="M3 18V6M3 14h18v4M21 14v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="10" r="2"/>'),
    fork:SV('<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2 0-4 2-4 6v4h4"/>'), cup:SV('<path d="M4 8h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M7 3v2M11 3v2"/>'),
    bus:SV('<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M8 18v3M16 18v3"/><circle cx="8.5" cy="14.5" r=".6" fill="currentColor"/><circle cx="15.5" cy="14.5" r=".6" fill="currentColor"/>'),
    tick:SV('<path d="M4 8a2 2 0 0 0 0 4v4h16v-4a2 2 0 0 0 0-4V4H4z"/><path d="M14 4v12"/>'), bag:SV('<path d="M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2"/>'),
    cash:SV('<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/>'), dots:SV('<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>'),
    trash:SV('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'), pen:SV('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>'),
    plus:SV('<path d="M12 5v14M5 12h14"/>'), ok:SV('<path d="M5 12l5 5 9-10"/>'), auto:SV('<path d="M12 3l2.2 4.8L19 10l-4.8 2.2L12 17l-2.2-4.8L5 10l4.8-2.2z"/>')
  };
  const HUE = { cesta:210, uby:265, jed:22, kav:38, mdo:190, vst:320, nak:150, hot:95, ost:-1 };
  const tcIc = c => { const h = HUE[c]; const ic = IC[(VYLC.TC.find(x => x[0] === c) || [])[2]] || IC.dots; return `<span class="fci${h >= 0 ? '' : ' gray'}"${h >= 0 ? ` style="--h:${h}"` : ''}>${ic}</span>`; };
  const TCN = VYLC.TCN;
  // sumy vo Výletoch: celé eurá bez centov, inak vždy dve desatinné (23,90 €, nie 23,9 €)
  const fmt = n => { const x = Math.round(n * 100) / 100; return x.toLocaleString('sk-SK', { style:'currency', currency:'EUR', minimumFractionDigits:Number.isInteger(x) ? 0 : 2, maximumFractionDigits:2 }); };
  const today = () => VYLC.iso(new Date());
  const dm = s => `${+s.slice(8, 10)}. ${+s.slice(5, 7)}.`;
  function range(T) {
    const [a, b] = [T.from, T.to];
    if (a === b) return `${dm(a)} ${a.slice(0, 4)}`;
    if (a.slice(0, 7) === b.slice(0, 7)) return `${+a.slice(8, 10)}. – ${dm(b)} ${b.slice(0, 4)}`;
    if (a.slice(0, 4) === b.slice(0, 4)) return `${dm(a)} – ${dm(b)} ${b.slice(0, 4)}`;
    return `${dm(a)} ${a.slice(0, 4)} – ${dm(b)} ${b.slice(0, 4)}`;
  }
  const dayIso = (s, i) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + i)).toISOString().slice(0, 10);
  const cnt = (n, a, b, c) => `${n} ${n === 1 ? a : n > 1 && n < 5 ? b : c}`;
  const dni = n => cnt(n, 'deň', 'dni', 'dní');
  const ini = n => { const w = n.trim().split(/\s+/); return (w.length > 1 && w[1].length > 2 ? w[0][0] + w[1][0] : n.trim().slice(0, 2)).toUpperCase(); };
  const money = (n, c) => c === 'EUR' ? fmt(n) : n.toLocaleString('sk-SK', { minimumFractionDigits:0, maximumFractionDigits:2 }) + ' ' + c;
  const hasFin = () => typeof FIN !== 'undefined' && !!FIN.txs;
  const TX = () => hasFin() ? FIN.txs() : {};
  const catName = id => hasFin() ? FIN.catName(id) : '';
  const nameOf = t => hasFin() ? FIN.name(t) : t.shop;
  const rep = id => VYLC.report(D.trips[id], TX(), catName, today());
  const cityOf = id => hasFin() && FIN.city ? FIN.city(id) : '';
  const kindOf = id => hasFin() && FIN.kind ? FIN.kind(id) : '';
  const sug = id => VYLC.suggest(D, id, TX(), kindOf, today());      // Na kontrolu
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // stav výletu do zoznamu: „deň 4 z 12“, „o 5 dní“, „12 dní“
  function stTxt(T, st) {
    if (st === 'run') return `deň ${VYLC.dn(today()) - VYLC.dn(T.from) + 1} z ${VYLC.len(T)}`;
    if (st === 'fut') { const n = VYLC.dn(T.from) - VYLC.dn(today()); return n === 1 ? 'zajtra' : `o ${dni(n)}`; }
    return dni(VYLC.len(T));
  }

  /* ---------- Obsah časti ---------- */
  document.body.insertAdjacentHTML('beforeend', `
    <div class="push" id="pVF"><div class="wrap stack" id="vform"></div></div>
    <div class="sheet" id="sVP" role="dialog" aria-label="Pridať platby do výletu">
      <div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2>Pridať platby</h2></div>
      <div class="vpq"><input class="inp" id="vpq" type="search" placeholder="Hľadať obchod alebo sumu" autocomplete="off" enterkeyhint="search"></div>
      <div class="sbody" id="vpb"></div>
      <div class="sfoot"><button class="btn gray" id="vpx">Zrušiť</button><button class="btn blue" id="vpok">Pridať</button></div></div>
    <div class="sheet" id="sVC" role="dialog" aria-label="Platba vo výlete">
      <div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2 id="vch"></h2></div>
      <div class="sbody" id="vcb"></div>
      <div class="sfoot"><button class="btn red" id="vcdrop">Vyradiť z výletu</button><button class="btn blue" id="vcok">Hotovo</button></div></div>
    <div class="sheet" id="sVH" role="dialog" aria-label="Hotovosť">
      <div class="grab" data-grab><i></i></div><div class="shd" data-grab><h2 id="vhh">Hotovosť</h2></div>
      <div class="sbody" id="vhb"></div>
      <div class="sfoot"><button class="btn gray" id="vhx">Zrušiť</button><button class="btn blue" id="vhok">Pridať</button></div></div>`);
  sheetDrag($('sVP')); sheetDrag($('sVC')); sheetDrag($('sVH')); pushSwipe($('pVF'));

  let cur = null, tab = 0;
  /* zoznam výletov */
  function drawList() {
    const L = VYLC.order(D, today()), G = { run:'Práve prebieha', fut:'Plánované', past:'Minulé' };
    let h = `<div class="ptop"><button class="back" data-go="home">${ICO.l}Úvod</button></div><div class="ph"><h1>Výlety</h1></div>`;
    if (!L.length) h += `<div class="card fempty">${IC.plane}<b>Zatiaľ žiadny výlet</b><span>Vytvor zložku pre dovolenku, zadaj dátumy a pridaj do nej platby z výpisu: letenky, ubytovanie aj každú kávu.</span><button class="btn blue" data-vnew>${IC.plus}Nový výlet</button></div>`;
    else {
      let st = null;
      for (const { id, T, st:s } of L) {
        if (s !== st) { h += `${st ? '</div>' : ''}<div class="sec">${G[s]}</div><div class="list vlst">`; st = s; }
        const R = rep(id), nS = sug(id).length;
        h += `<div class="vsw" data-vt="${id}"><div class="vsa"><button class="ed" data-ved="${id}" tabindex="-1">${IC.pen}Upraviť</button><button class="del" data-vdel="${id}" tabindex="-1">${IC.trash}Zmazať</button></div>
          <button class="li vrow${isPC() && id === cur ? ' pick' : ''}" data-vopen="${id}"><span class="vfi" style="--c:${T.col}">${esc(ini(T.name))}</span><div class="f"><div class="nm">${esc(T.name)}</div><div class="s">${range(T)} · ${stTxt(T, s)}</div></div><div class="r am">${R.n ? fmt(R.total) : ''}${nS ? `<span class="vbadge" title="Na kontrolu">${nS}</span>` : ''}</div>${ICO.chev}</button></div>`;
      }
      h += `</div><button class="btn blue vnew" data-vnew>${IC.plus}Nový výlet</button><p class="note">Potiahni výlet doľava a môžeš ho upraviť alebo zmazať.</p>`;
    }
    $('vlist').innerHTML = h;
  }

  /* detail výletu */
  function drawDet() {
    const T = D.trips[cur]; if (!T) { closeDet(); return; }
    const R = rep(cur), S = sug(cur);
    $('vdet').innerHTML = `<div class="ptop"><button class="back" data-vback>${ICO.l}Výlety</button><button class="vedb" data-ved="${cur}">Upraviť</button></div>
      <div class="ph"><span class="vfi" style="--c:${T.col}">${esc(ini(T.name))}</span><h1>${esc(T.name)}</h1></div>
      <p class="vsub">${range(T)} · ${dni(R.len)} · ${esc(T.how)}${T.cur !== 'EUR' ? ' · ' + T.cur : ''}</p>
      <div class="seg fseg" id="vtabs" role="tablist">${['Prehľad', 'Platby', 'Na kontrolu'].map((n, i) => `<button role="tab" data-vtab="${i}" class="${i === tab ? 'on' : ''}" aria-selected="${i === tab}">${n}${i === 1 && R.n ? `<span class="vbadge g">${R.n}</span>` : i === 2 && S.length ? `<span class="vbadge">${S.length}</span>` : ''}</button>`).join('')}</div>
      <div id="vtb">${tab === 0 ? sumHtml(T, R, S) : tab === 1 ? payHtml(T, R) : revHtml(T, S)}</div>`;
  }
  const rateNote = R => R.cash.norate.length ? `<button class="vrevn vwarn" data-vrate="${R.cash.norate[0]}"><span class="f">Chýba kurz pre ${R.cash.norate.join(', ')}. Hotovosť v tejto mene sa zatiaľ neráta – ťukni a zadaj kurz.</span>${ICO.chev}</button>` : '';
  // karta Hotovosť v Prehľade: vybraté, rozpísané, ostalo, nerozpísané
  function cashCard(T, R) {
    const C = R.cash; if (!C.has && T.cur === 'EUR') return '';
    const used = C.spent + C.left, w = Math.max(C.wd, used, 0.01);
    const L = [['Vybraté z bankomatu', C.wd], ['Rozpísané platby', C.spent], ['Ostalo ti', C.left], ['Nerozpísané', C.unit]].filter(([, a], i) => i < 2 || a);
    return `<div class="card vcard vcash"><div class="vch"><b class="vct">Hotovosť</b><button class="vcb" data-vcash>${IC.plus}Platba</button></div>
      ${C.has ? `<div class="vcbar"><i style="width:${Math.min(100, C.spent / w * 100)}%"></i><i class="l" style="width:${Math.min(100, C.left / w * 100)}%"></i></div>
      <div class="vcl2">${L.map(([n, a]) => `<span>${n}</span><b>${fmt(a)}</b>`).join('')}</div>` : `<p class="note">Výbery z bankomatu pridaj z výpisu. Platby v hotovosti zapíš sem, v ${esc(T.cur)} sa prepočítajú kurzom z tvojich platieb kartou.</p>`}
      ${C.has ? `<button class="btn gray vleft" data-vleft>Ostalo mi…</button>` : ''}</div>` + rateNote(R);
  }
  const missNote = R => R.miss.length ? `<p class="note">${cnt(R.miss.length, 'platba už nie je', 'platby už nie sú', 'platieb už nie je')} vo Financiách (vymazané), preto sa nerátajú.</p>` : '';
  function sumHtml(T, R, S) {
    const revBtn = S.length ? `<button class="btn blue" data-vtab="2">${IC.ok}Skontrolovať ${cnt(S.length, 'návrh', 'návrhy', 'návrhov')}</button>` : '';
    if (!R.n) return `<div class="card fempty">${IC.bag}<b>Zatiaľ tu nie sú platby</b><span>${S.length ? 'Appka našla platby, ktoré môžu patriť k výletu. Pozri ich a zaškrtni, čo patrí.' : 'Pridaj letenky, ubytovanie a platby z dní výletu z importovaného výpisu.'}</span>${revBtn || `<button class="btn blue" data-vpick>${IC.plus}Pridať platby</button>`}</div>` + missNote(R);
    const pos = Math.max(0, R.pre) + Math.max(0, R.here) || 1, mx = Math.max(...R.cats.map(c => c[1]), 1);
    const right = R.st === 'run' ? `dnes ${fmt(R.today)}<br>${fmt(R.perDay)} na deň` : R.st === 'past' ? `${fmt(R.perDay)} na deň<br>${dni(R.len)}` : `začína ${stTxt(T, 'fut')}`;
    let h = S.length ? `<button class="vrevn" data-vtab="2"><span class="vbadge">${S.length}</span><span class="f">${cnt(S.length, 'nová platba čaká', 'nové platby čakajú', 'nových platieb čaká')} na kontrolu</span>${ICO.chev}</button>` : '';
    h += `<div class="card vhero"><div class="vhr"><div><div class="k">Spolu</div><div class="v">${fmt(R.total)}</div></div><div class="k r">${right}</div></div>
      <div class="vsplit"><i class="p" style="width:${Math.max(0, R.pre) / pos * 100}%"></i><i class="o" style="width:${Math.max(0, R.here) / pos * 100}%"></i></div>
      <div class="vleg"><span><i class="p"></i>Pred cestou <b>${fmt(R.pre)}</b></span><span><i class="o"></i>Na mieste <b>${fmt(R.here)}</b></span></div></div>`;
    h += `<div class="card vcard"><b class="vct">Na čo</b>${R.cats.map(([c, a]) => `<button class="vcat" data-vcf="${c}">${tcIc(c)}<span class="n">${c === 'hot' ? 'Hotovosť (nerozpísaná)' : TCN[c]}</span><span class="a">${fmt(a)}</span><span class="b"><i style="width:${Math.max(0, a) / mx * 100}%"></i></span></button>`).join('')}</div>`;
    h += cashCard(T, R);
    if (R.st !== 'fut' && R.len <= 62 && R.byDay.some(v => v)) {
      const dmx = Math.max(...R.byDay, 1), last = R.st === 'run' ? R.day : R.len;
      h += `<div class="card vcard"><b class="vct">Po dňoch</b><div class="vdays" role="img" aria-label="Výdavky po dňoch výletu">${R.byDay.map((v, i) => `<i class="${i + 1 === R.day ? 't' : ''}${i + 1 > last ? ' f' : ''}" style="height:${i + 1 > last ? 3 : Math.max(3, Math.max(0, v) / dmx * 100)}%" title="${dm(dayIso(T.from, i))}: ${fmt(v)}"></i>`).join('')}</div>
        <div class="vdl"><span>${dm(T.from)}</span>${R.st === 'run' ? '<span>dnes</span>' : ''}<span>${dm(T.to)}</span></div></div>`;
    }
    return h + missNote(R);
  }
  function payHtml(T, R) {
    let h = `<div class="vadds"><button class="btn gray vadd" data-vpick>${IC.plus}Z výpisu</button><button class="btn gray vadd" data-vcash>${IC.cash}Hotovosť</button></div>`;
    if (!R.n) return h + `<p class="note">Vo výlete zatiaľ nie sú žiadne platby.</p>` + rateNote(R) + missNote(R);
    h += `<p class="note vhint">Potiahni platbu doľava a vyradíš ju z výletu. Ťuknutím zmeníš kategóriu.</p>` + rateNote(R);
    const grp = [];
    for (const it of R.items) {
      const k = it.ph === 'pre' ? 'Pred cestou' : it.ph === 'post' ? 'Po návrate' : `Deň ${VYLC.dn(it.d) - VYLC.dn(T.from) + 1} · ${dm(it.d)}`;
      let g = grp[grp.length - 1]; if (!g || g.k !== k) grp.push(g = { k, s:0, L:[] });
      if (!it.cash) g.s += it.s; g.L.push(it);          // hotovosť len rozpisuje výber, do súčtu dňa sa nepridáva
    }
    for (const g of grp) {
      h += `<div class="sec vsec"><span>${g.k}</span><span>${fmt(VYLC.r2(g.s))}</span></div><div class="list vpl">` + g.L.map(it => {
        if (it.cash) {
          const c = it.c, sub = ['Hotovosť', TCN[it.tc], it.ph !== 'on' ? dm(it.d) : '', c.cur !== 'EUR' ? money(c.a, c.cur) : ''].filter(Boolean).map(esc).join(' · ');
          return `<div class="vsw" data-vh="${c.id}"><div class="vsa"><button class="del" data-vhdel="${c.id}" tabindex="-1">${IC.trash}Zmazať</button></div>
            <button class="li ftx vtx" data-vhed="${c.id}">${tcIc(it.tc)}<div class="f"><div class="nm">${esc(c.n || TCN[it.tc])}</div><div class="s">${sub}</div></div><div class="r am vcam">−${fmt(it.s)}</div></button></div>`;
        }
        const t = it.t, sub = [TCN[it.tc], it.ph !== 'on' ? dm(it.d) : t.tm, cityOf(it.id), t.fcur ? money(t.fa, t.fcur) : ''].filter(Boolean).map(esc).join(' · ');
        return `<div class="vsw" data-vx="${it.id}"><div class="vsa"><button class="del" data-vdrop="${it.id}" tabindex="-1">${IC.trash}Vyradiť</button></div>
          <button class="li ftx vtx" data-vcat="${it.id}">${tcIc(it.tc)}<div class="f"><div class="nm">${esc(nameOf(t))}</div><div class="s">${sub}</div></div><div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${fmt(t.a)}</div></button></div>`;
      }).join('') + '</div>';
    }
    return h + missNote(R);
  }

  /* ---------- Na kontrolu ---------- */
  let sel = {};                                                       // id → zaškrtnuté (inak podľa návrhu)
  const isSel = x => x.id in sel ? sel[x.id] : x.pick;
  // dôvod návrhu len keď niečo hovorí (názov skupiny už povie „V dňoch výletu“ a „Pred cestou“)
  const why = x => x.why === 'V dňoch výletu' ? '' : x.g === 'pre' ? x.why.replace(/^Pred cestou · ./, m => m.slice(-1).toUpperCase()) : x.why;
  function revHtml(T, S) {
    if (!S.length) return `<div class="card fempty">${IC.ok}<b>Všetko skontrolované</b><span>${T.from > today() ? 'Letenky a ubytovanie kúpené vopred sa ukážu tu. Platby z dní výletu pribudnú po importe výpisu.' : 'Nové platby z dní výletu sa tu objavia po ďalšom importe výpisu vo Financiách.'}</span><button class="btn gray" data-vpick>${IC.plus}Pridať platbu z výpisu</button></div>`;
    const G = [['in', 'V dňoch výletu'], ['pre', 'Pred cestou'], ['no', 'Asi nesúvisí']], n = S.filter(isSel).length;
    let h = `<p class="note vhint">Zaškrtnuté pridáš do výletu. Nezaškrtnuté sa už nebudú navrhovať, ale nájdeš ich v Pridať platby.</p>`;
    for (const [g, name] of G) {
      const L = S.filter(x => x.g === g); if (!L.length) continue;
      const all = L.every(isSel);
      h += `<div class="sec vsec"><span>${name} · ${L.length}</span><button class="lnk vra" data-vra="${g}">${all ? 'Zrušiť všetky' : 'Vybrať všetky'}</button></div><div class="list">` + L.map(x => {
        const t = x.t, on = isSel(x), sub = [dm(x.d) + (t.tm ? ' ' + t.tm : ''), cityOf(x.id), t.fcur ? money(t.fa, t.fcur) : ''].filter(Boolean).map(esc).join(' · ');
        return `<button class="li ftx vpi vri${on ? ' on' : ''}" data-vr="${x.id}" aria-pressed="${on}"><span class="vchk">${IC.ok}</span><div class="f"><div class="nm">${esc(nameOf(t))}</div><div class="s">${sub}</div>${why(x) ? `<div class="vwhy">${esc(why(x))}</div>` : ''}</div><div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${fmt(t.a)}</div></button>`;
      }).join('') + '</div>';
    }
    return h + `<button class="lnk vrmore" data-vpick>${IC.plus}Pridať inú platbu z výpisu</button><div class="vrbar"><button class="btn blue" data-vrok>${n ? `Pridať ${cnt(n, 'platbu', 'platby', 'platieb')} do výletu` : 'Hotovo, nič nepridať'}</button></div>`;
  }
  function drawRev() { const y = $('vVD').scrollTop; drawDet(); $('vVD').scrollTop = y; }
  function revSave() {
    const T = D.trips[cur]; if (!T) return;
    const S = sug(cur); if (!S.length) return;
    const id = cur, prevTx = Object.assign({}, T.tx), prevDrop = T.drop.slice();
    let n = 0;
    for (const x of S) { if (isSel(x)) { T.tx[x.id] = ''; n++; } else if (!T.drop.includes(x.id)) T.drop.push(x.id); }
    sel = {};
    if (!save(id)) return;
    tab = n ? 0 : 2; redraw(); $('vVD').scrollTop = 0;
    toastU(n ? `Pridané: ${cnt(n, 'platba', 'platby', 'platieb')}` : 'Návrhy skryté', () => { const U = D.trips[id]; if (!U) return; U.tx = prevTx; U.drop = prevDrop; save(id); tab = 2; redraw(); });
  }

  /* ---------- Navigácia: zoznam ↔ detail ---------- */
  // w = z widgetu: výlet, ktorý už neprebieha a čaká na kontrolu, sa otvorí rovno na Na kontrolu
  function openTrip(id, w) {
    if (!D.trips[id]) return;
    const nS = sug(id).length;
    cur = id; sel = {}; tab = nS && (!rep(id).n || (w && VYLC.state(D.trips[id], today()) !== 'run')) ? 2 : 0; drawDet(); $('vVD').scrollTop = 0;
    const v = $('vyl'); v.classList.add('det'); $('vVD').style.transform = ''; $('vVL').inert = !isPC(); $('vVD').inert = false; if (isPC()) drawList();
  }
  function closeDet() {
    const v = $('vyl'); v.classList.remove('det'); $('vVD').style.transform = ''; $('vVL').inert = false; $('vVD').inert = true;
    cur = null; if (!openFirst()) drawList();
  }
  // počítač: zoznam aj výlet sú vedľa seba, preto je vždy jeden výlet otvorený
  function openFirst() { const L = isPC() ? VYLC.order(D, today()) : []; if (L.length) openTrip(L[0].id); return L.length > 0; }
  function layout() { if (cur) $('vVL').inert = !isPC(); if (PART === 'vyl') show(); }
  function setTab(i, dir) {
    if (i === tab || i < 0 || i > 2) return;
    tab = i; const y = $('vVD').scrollTop; drawDet(); $('vVD').scrollTop = Math.min(y, $('vtabs').offsetTop - 8);
    const b = $('vtb');
    if (dir && !RM()) { b.style.transition = 'none'; b.style.transform = `translateX(${dir * 36}%)`; b.style.opacity = '0'; b.offsetWidth;
      b.style.transition = 'transform .26s cubic-bezier(.2,.8,.2,1),opacity .26s'; b.style.transform = ''; b.style.opacity = ''; }
  }

  /* ---------- Toast so „Späť“ ---------- */
  let tT = 0, tU = null;
  function toastU(msg, undo) {
    const el = $('vtoast'); el.querySelector('span').textContent = msg; tU = undo || null; el.querySelector('button').hidden = !undo;
    el.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => { el.classList.remove('on'); tU = null; }, undo ? 5000 : 2400);
  }
  $('vtoast').querySelector('button').onclick = () => { const u = tU; tU = null; $('vtoast').classList.remove('on'); if (u) u(); };
  const redraw = () => { if (cur) drawDet(); drawList(); if (typeof renderHome === 'function' && PART === 'home') renderHome(); };

  /* ---------- Úpravy ---------- */
  function dropTx(xid) {
    const T = D.trips[cur]; if (!T || !(xid in T.tx)) return;
    const id = cur, was = T.tx[xid], t = TX()[xid];
    delete T.tx[xid]; if (!T.drop.includes(xid)) T.drop.push(xid);
    if (!save(id)) return;
    redraw();
    toastU(`Vyradené: ${t ? nameOf(t) : 'platba'}`, () => { const U = D.trips[id]; if (!U) return; U.tx[xid] = was; U.drop = U.drop.filter(x => x !== xid); save(id); redraw(); });
  }
  function delTrip(id) {
    const T = D.trips[id]; if (!T) return;
    if (!confirm(`Zmazať výlet „${T.name}“? Platby ostanú vo Financiách, zmaže sa len zložka výletu.`)) { closeRows(); return; }
    delete D.trips[id]; if (!save(id)) return;
    if (pushOpen === 'pVF') closePush();
    if (cur === id) closeDet(); else redraw();
    toastU(`Výlet ${T.name} zmazaný`, () => { D.trips[id] = T; save(id); redraw(); });
  }

  /* ---------- Formulár: nový výlet / úprava ---------- */
  let fId = null, fd = null;
  function openForm(id) {
    fId = id && D.trips[id] ? id : null; const T = fId ? D.trips[fId] : null;
    fd = T ? { name:T.name, from:T.from, to:T.to, cur:T.cur, how:T.how, col:T.col }
      : { name:'', from:'', to:'', cur:'EUR', how:'Lietadlo', col:VYLC.COLS[Object.keys(D.trips).length % VYLC.COLS.length] };
    closeRows(); drawForm(); openPush('pVF');
  }
  function drawForm() {
    const T = fId ? D.trips[fId] : null, C = VYLC.CURS.includes(fd.cur) ? VYLC.CURS : [fd.cur, ...VYLC.CURS];
    $('vform').innerHTML = `<div class="ptop"><button class="back" data-back>${ICO.l}${T && cur === fId ? esc(T.name) : 'Výlety'}</button></div>
      <div class="ph"><h1>${T ? 'Upraviť výlet' : 'Nový výlet'}</h1></div>
      <div class="list vform">
        <label class="li"><span class="f">Názov</span><input class="inp" id="vfn" maxlength="60" placeholder="napr. Japonsko" value="${esc(fd.name)}" autocomplete="off"></label>
        <label class="li"><span class="f">Od</span><input class="inp" type="date" id="vff" value="${fd.from}"></label>
        <label class="li"><span class="f">Do</span><input class="inp" type="date" id="vft" value="${fd.to}"${fd.from ? ` min="${fd.from}"` : ''}></label>
        <div class="li rel"><span class="f">Mena na mieste</span><span class="r" id="vfcl">${fd.cur}</span>${ICO.chev}
          <select id="vfc" aria-label="Mena na mieste">${C.map(c => `<option${c === fd.cur ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
      </div>
      <div class="sec">Ako cestuješ</div><div class="dchips vhow">${VYLC.HOW.map(x => `<button class="chip${x === fd.how ? ' on' : ' gray'}" data-vfh="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div class="sec">Farba zložky</div><div class="vcols">${VYLC.COLS.map(c => `<button style="background:${c}" class="${c === fd.col ? 'on' : ''}" data-vfc="${c}" aria-label="Farba ${c}"></button>`).join('')}</div>
      <p class="vferr" id="vferr" role="alert"></p>
      <button class="btn blue" id="vfok">${T ? 'Uložiť zmeny' : 'Vytvoriť výlet'}</button>
      ${T ? `<button class="btn red" id="vfdel">Zmazať výlet</button><p class="note">Platby ostanú vo Financiách, zmaže sa len zložka výletu.</p>` : '<p class="note">Platby do výletu potom pridáš z importovaného výpisu.</p>'}`;
  }
  $('vform').addEventListener('input', e => {
    const id = e.target.id; if (!fd) return;
    if (id === 'vfn') fd.name = e.target.value;
    else if (id === 'vff') { fd.from = e.target.value; $('vft').min = fd.from || ''; if (fd.from && (!fd.to || fd.to < fd.from)) { fd.to = fd.from; $('vft').value = fd.to; } }
    else if (id === 'vft') fd.to = e.target.value;
    else if (id === 'vfc') { fd.cur = e.target.value; $('vfcl').textContent = fd.cur; }
    $('vferr').textContent = ''; e.target.classList.remove('bad');
  });
  $('vform').addEventListener('change', e => { if (e.target.id === 'vfc') { fd.cur = e.target.value; $('vfcl').textContent = fd.cur; } });
  $('vform').addEventListener('click', e => {
    if (e.target.closest('[data-back]')) { closePush(); return; }
    const h = e.target.closest('[data-vfh]'); if (h) { fd.how = h.dataset.vfh; e.currentTarget.querySelectorAll('[data-vfh]').forEach(b => { const on = b === h; b.classList.toggle('on', on); b.classList.toggle('gray', !on); }); return; }
    const c = e.target.closest('[data-vfc]'); if (c) { fd.col = c.dataset.vfc; e.currentTarget.querySelectorAll('[data-vfc]').forEach(b => b.classList.toggle('on', b === c)); return; }
    if (e.target.closest('#vfdel')) { delTrip(fId); return; }
    if (!e.target.closest('#vfok')) return;
    const name = fd.name.trim(), bad = [];
    if (!name) bad.push(['vfn', 'Napíš názov výletu.']);
    if (!fd.from) bad.push(['vff', 'Vyber, kedy výlet začína.']);
    if (!fd.to) bad.push(['vft', 'Vyber, kedy výlet končí.']);
    else if (fd.from && fd.to < fd.from) bad.push(['vft', 'Koniec výletu je pred začiatkom.']);
    if (bad.length) { bad.forEach(([i]) => $(i).classList.add('bad')); $('vferr').textContent = bad[0][1]; return; }
    const T = fId ? D.trips[fId] : null, id = fId || VYLC.newId();
    const n = VYLC.normTrip(Object.assign({}, T || { tx:{}, drop:[] }, { name, from:fd.from, to:fd.to, cur:fd.cur, how:fd.how, col:fd.col }));
    if (!n) return;
    D.trips[id] = n; if (!save(id)) return;
    closePush();
    if (T) { redraw(); toastU('Zmeny uložené'); } else { drawList(); setTimeout(() => openTrip(id), 120); }
  });

  /* ---------- Pridať platby z výpisu ---------- */
  let pick = new Set();
  const amtTxt = t => [String(t.a), t.a.toFixed(2), t.a.toFixed(2).replace('.', ',')];
  const flat = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function drawPick() {
    const T = D.trips[cur]; if (!T) return;
    const q = flat($('vpq').value.trim()), all = TX(), fromN = VYLC.dn(T.from);
    const L = []; for (const id in all) if (!(id in T.tx)) L.push([id, all[id], VYLC.dayOf(all[id])]);
    const hit = ([, t]) => !q || flat(nameOf(t)).includes(q) || flat(t.shop).includes(q) || amtTxt(t).some(a => a.startsWith(q.replace(/\s/g, '')));
    const M = L.filter(hit);
    const inT = M.filter(x => x[2] >= T.from && x[2] <= T.to).sort((a, b) => a[2].localeCompare(b[2]) || (a[1].tm || '').localeCompare(b[1].tm || ''));
    const pre = M.filter(x => x[2] < T.from && fromN - VYLC.dn(x[2]) <= 92).sort((a, b) => b[2].localeCompare(a[2]));
    const rest = M.filter(x => !inT.includes(x) && !pre.includes(x)).sort((a, b) => b[2].localeCompare(a[2]));
    const cap = q ? 200 : 40;
    const row = ([id, t, d]) => `<button class="li ftx vpi${pick.has(id) ? ' on' : ''}" data-vp="${id}" aria-pressed="${pick.has(id)}"><span class="vchk">${IC.ok}</span><div class="f"><div class="nm">${esc(nameOf(t))}</div><div class="s">${[dm(d) + (t.tm ? ' ' + t.tm : ''), cityOf(id), t.fcur ? money(t.fa, t.fcur) : '', T.drop.includes(id) ? 'vyradená' : ''].filter(Boolean).map(esc).join(' · ')}</div></div><div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${fmt(t.a)}</div></button>`;
    const sec = (n, A, c) => A.length ? `<div class="sec">${n}</div><div class="list">${A.slice(0, c || A.length).map(row).join('')}</div>${c && A.length > c ? `<p class="note">Ďalších ${A.length - c} – napíš názov obchodu alebo sumu.</p>` : ''}` : '';
    let h = sec(`V dňoch výletu (${range(T)})`, inT) + sec('Pred cestou (3 mesiace)', pre, q ? 200 : 60) + sec(q ? 'Ostatné' : 'Ostatné (najnovšie)', rest, cap);
    if (!L.length) h = `<div class="fempty">${IC.bag}<b>Žiadne platby na výber</b><span>${hasFin() && Object.keys(all).length ? 'Všetky platby už sú vo výlete.' : 'Najprv načítaj výpis z banky vo Financiách.'}</span></div>`;
    else if (!M.length) h = `<p class="note" style="text-align:center;margin-top:20px">Nič sa nenašlo.</p>`;
    $('vpb').innerHTML = h; updPick();
  }
  const updPick = () => { const b = $('vpok'); b.textContent = pick.size ? `Pridať (${pick.size})` : 'Pridať'; b.disabled = !pick.size; };
  function openPick() { if (!cur) return; pick = new Set(); $('vpq').value = ''; drawPick(); $('vpb').scrollTop = 0; openSheet('sVP'); }
  $('vpq').addEventListener('input', () => { drawPick(); $('vpb').scrollTop = 0; });
  $('vpb').addEventListener('click', e => { const b = e.target.closest('[data-vp]'); if (!b) return; const id = b.dataset.vp; if (pick.has(id)) pick.delete(id); else pick.add(id); b.classList.toggle('on', pick.has(id)); b.setAttribute('aria-pressed', pick.has(id)); updPick(); });
  $('vpx').onclick = () => closeSheet();
  $('vpok').onclick = () => {
    const T = D.trips[cur]; if (!T || !pick.size) return;
    for (const id of pick) { T.tx[id] = ''; T.drop = T.drop.filter(x => x !== id); }
    const n = pick.size; pick = new Set();
    if (!save(cur)) return;
    closeSheet(); tab = 1; redraw(); toastU(`Pridané: ${cnt(n, 'platba', 'platby', 'platieb')}`);
  };

  /* ---------- Platba vo výlete: kategória a vyradenie ---------- */
  let cx = null;
  function openCat(xid) {
    const T = D.trips[cur], t = TX()[xid]; if (!T || !t) return;
    cx = xid; $('vch').textContent = nameOf(t); drawCat(); openSheet('sVC');
  }
  function drawCat() {
    const T = D.trips[cur], t = TX()[cx]; if (!T || !t) return;
    const man = T.tx[cx], auto = VYLC.autoCat(t, catName(cx), T), d = VYLC.dayOf(t);
    $('vcb').innerHTML = `<div class="vcinfo"><b class="${t.t === 'C' ? 'in' : ''}">${t.t === 'C' ? '+' : '−'}${fmt(t.a)}</b><span>${[dm(d) + ' ' + d.slice(0, 4) + (t.tm ? ' ' + t.tm : ''), t.fcur ? money(t.fa, t.fcur) : '', 'vo Financiách: ' + catName(cx)].filter(Boolean).map(esc).join(' · ')}</span></div>
      <div class="list vcl"><button class="li${!man ? ' on' : ''}" data-vc=""><span class="fci gray">${IC.auto}</span><div class="f"><div class="nm">Automaticky</div><div class="s">${esc(TCN[auto])}</div></div>${!man ? `<span class="vok">${IC.ok}</span>` : ''}</button>
      ${VYLC.TC.map(([c, n]) => `<button class="li${man === c ? ' on' : ''}" data-vc="${c}">${tcIc(c)}<div class="f"><div class="nm">${n}</div></div>${man === c ? `<span class="vok">${IC.ok}</span>` : ''}</button>`).join('')}</div>`;
  }
  $('vcb').addEventListener('click', e => {
    const b = e.target.closest('[data-vc]'); const T = D.trips[cur]; if (!b || !T || !(cx in T.tx)) return;
    T.tx[cx] = b.dataset.vc; if (!save(cur)) return;
    drawCat(); redraw(); setTimeout(closeSheet, 160);
  });
  $('vcok').onclick = () => closeSheet();
  $('vcdrop').onclick = () => { const x = cx; closeSheet(); dropTx(x); };

  /* ---------- Hotovosť: platba, „Ostalo mi“, ručný kurz ----------
     hm = 'add' | 'edit' | 'left' | 'rate'; hf = rozpracovaný formulár (uloží sa až tlačidlom) */
  let hm = 'add', hf = null, hcId = null, rateBack = null;
  const num = v => { const x = parseFloat(String(v || '').replace(/\s/g, '').replace(',', '.')); return isFinite(x) ? x : NaN; };
  const sv = n => n ? String(n).replace('.', ',') : '';
  function openCash(mode, arg) {
    const T = D.trips[cur]; if (!T) return;
    const td = today(), d0 = td >= T.from && td <= T.to ? td : T.from;
    const c = mode === 'edit' ? (T.cash || []).find(x => x.id === arg) : null; if (mode === 'edit' && !c) return;
    hm = mode; if (mode === 'edit') hcId = arg; if (mode !== 'rate') rateBack = null;
    if (mode === 'left') { const k = arg || (T.left ? Object.keys(T.left)[0] : null) || T.cur; hf = { a:T.left && T.left[k] ? sv(T.left[k]) : '', cur:k }; }
    else if (mode === 'rate') hf = { cur:arg, r:T.rate && T.rate[arg] ? sv(T.rate[arg]) : '' };
    else hf = c ? { a:sv(c.a), cur:c.cur, tc:c.tc, d:c.d, n:c.n || '' } : { a:'', cur:T.cur, tc:'jed', d:d0, n:'' };
    $('vhh').textContent = { add:'Platba v hotovosti', edit:'Platba v hotovosti', left:'Koľko hotovosti ti ostalo?', rate:`Kurz ${arg}` }[mode];
    $('vhok').textContent = mode === 'add' ? 'Pridať' : 'Uložiť';
    drawCash(); openSheet('sVH');
    if (mode !== 'edit') setTimeout(() => { const i = $(mode === 'rate' ? 'vhr' : 'vha'); if (i) i.focus(); }, 380);
  }
  // „≈ 12,40 € · 1 € = 330 LKR · kurz z 5 tvojich platieb kartou“
  function convHtml(RT) {
    const a = num(hf.a), r = RT[hf.cur], eur = a > 0 && r ? a / r.r : null;
    if (!r) return `<button class="lnk" data-vrate="${hf.cur}">Chýba kurz pre ${esc(hf.cur)} – zadať</button>`;
    if (hf.cur === 'EUR') return 'Suma v eurách';
    return `${eur != null ? `≈ <b>${fmt(eur)}</b> · ` : ''}1 € = ${r.r.toLocaleString('sk-SK', { maximumFractionDigits:r.r < 10 ? 4 : 2 })} ${esc(hf.cur)} · ${r.src === 'man' ? `tvoj kurz <button class="lnk" data-vrate="${hf.cur}">zmeniť</button>` : `kurz z ${cnt(r.n, 'tvojej platby', 'tvojich platieb', 'tvojich platieb')} kartou`}`;
  }
  function drawCash() {
    const T = D.trips[cur]; if (!T || !hf) return;
    const RT = VYLC.rates(T, TX()), C = [...new Set([T.cur, 'EUR', ...VYLC.CURS])];
    if (hm === 'rate') {
      $('vhb').innerHTML = `<p class="note">Pre ${esc(hf.cur)} nemám platbu kartou, z ktorej by som zistil kurz. Zadaj ho, napríklad podľa zmenárne. Keď pribudne platba kartou v ${esc(hf.cur)}, appka použije jej kurz.</p>
        <label class="vhrow"><span>1 € =</span><input class="inp" id="vhr" inputmode="decimal" placeholder="napr. 330" value="${esc(hf.r)}" autocomplete="off"><span>${esc(hf.cur)}</span></label>`;
      return;
    }
    let h = `<div class="vhamt"><input class="inp" id="vha" inputmode="decimal" placeholder="0" value="${esc(hf.a)}" autocomplete="off" aria-label="Suma">
      <div class="li rel vhcur"><span class="r" id="vhcl">${esc(hf.cur)}</span>${ICO.chev}<select id="vhc" aria-label="Mena">${C.map(c => `<option${c === hf.cur ? ' selected' : ''}>${c}</option>`).join('')}</select></div></div>
      <p class="note vhconv" id="vhconv">${convHtml(RT)}</p>`;
    if (hm === 'left') h += `<p class="note">Hotovosť, ktorú si priniesol domov, sa z výletu odpočíta. Prázdne pole = nič neostalo.</p>`;
    else h += `<div class="fl">Na čo</div><div class="dchips vhtc">${VYLC.TC.filter(c => c[0] !== 'hot').map(([c, n]) => `<button class="chip${c === hf.tc ? ' on' : ' gray'}" data-vhtc="${c}">${n}</button>`).join('')}</div>
      <div class="list vform"><label class="li"><span class="f">Deň</span><input class="inp" type="date" id="vhd" value="${hf.d}" min="${T.from}" max="${T.to}"></label>
      <label class="li"><span class="f">Poznámka</span><input class="inp" id="vhn" maxlength="60" placeholder="napr. tuk-tuk" value="${esc(hf.n)}" autocomplete="off"></label></div>
      ${hm === 'edit' ? '<button class="btn red" id="vhdel">Zmazať platbu</button>' : ''}`;
    h += '<p class="vferr" id="vherr" role="alert"></p>';
    $('vhb').innerHTML = h;
  }
  const updConv = () => { const T = D.trips[cur], el = $('vhconv'); if (T && el) el.innerHTML = convHtml(VYLC.rates(T, TX())); };
  $('vhb').addEventListener('input', e => {
    if (!hf) return; const id = e.target.id;
    if (id === 'vha') { hf.a = e.target.value; updConv(); } else if (id === 'vhr') hf.r = e.target.value; else if (id === 'vhn') hf.n = e.target.value; else if (id === 'vhd') hf.d = e.target.value;
    const er = $('vherr'); if (er) er.textContent = '';
  });
  $('vhb').addEventListener('change', e => {
    if (e.target.id !== 'vhc') return;
    const T = D.trips[cur]; hf.cur = e.target.value;
    if (hm === 'left') hf.a = T.left && T.left[hf.cur] ? sv(T.left[hf.cur]) : '';
    drawCash();
  });
  $('vhb').addEventListener('click', e => {
    const c = e.target.closest('[data-vhtc]'); if (c) { hf.tc = c.dataset.vhtc; $('vhb').querySelectorAll('[data-vhtc]').forEach(b => { const on = b === c; b.classList.toggle('on', on); b.classList.toggle('gray', !on); }); return; }
    const r = e.target.closest('[data-vrate]'); if (r) { const back = { m:hm, f:hf }; openCash('rate', r.dataset.vrate); rateBack = back; return; }
    if (e.target.closest('#vhdel')) { closeSheet(); delCash(hcId); }
  });
  // z kurzu späť do rozpracovanej platby
  function backFromRate() { hm = rateBack.m; hf = rateBack.f; rateBack = null; $('vhh').textContent = hm === 'left' ? 'Koľko hotovosti ti ostalo?' : 'Platba v hotovosti'; $('vhok').textContent = hm === 'add' ? 'Pridať' : 'Uložiť'; drawCash(); }
  $('vhx').onclick = () => { if (hm === 'rate' && rateBack) { backFromRate(); return; } closeSheet(); };
  $('vhok').onclick = () => {
    const T = D.trips[cur]; if (!T || !hf) return;
    const err = m => { const e = $('vherr'); if (e) e.textContent = m; else alert(m); };
    if (hm === 'rate') {
      const v = num(hf.r); if (!(v > 0)) { err('Zadaj kurz, napríklad 330.'); return; }
      T.rate = Object.assign({}, T.rate, { [hf.cur]:v }); if (!save(cur)) return;
      if (rateBack) { backFromRate(); redraw(); return; }
      closeSheet(); redraw(); toastU(`Kurz ${hf.cur} uložený`); return;
    }
    const a = num(hf.a);
    if (hm === 'left') {
      const prev = T.left ? Object.assign({}, T.left) : null, L = Object.assign({}, T.left);
      if (a > 0) L[hf.cur] = Math.round(a * 100) / 100; else if (!isNaN(a) && a < 0) { err('Suma nemôže byť záporná.'); return; } else delete L[hf.cur];
      if (Object.keys(L).length) T.left = L; else delete T.left;
      const id = cur; if (!save(id)) return; closeSheet(); redraw();
      toastU(a > 0 ? `Ostalo ti ${money(a, hf.cur)}` : 'Zvyšok hotovosti zmazaný', () => { const U = D.trips[id]; if (!U) return; if (prev) U.left = prev; else delete U.left; save(id); redraw(); });
      return;
    }
    if (!(a > 0)) { err('Zadaj sumu.'); $('vha').classList.add('bad'); return; }
    if (!hf.d) { err('Vyber deň.'); return; }
    const C = (T.cash || []).slice(), o = VYLC.normTrip(Object.assign({}, T, { cash:[{ id:hm === 'edit' ? hcId : VYLC.newCashId(), a, cur:hf.cur, tc:hf.tc, d:hf.d, n:hf.n }] }));
    const ne = o && o.cash && o.cash[0]; if (!ne) { err('Skontroluj sumu a deň.'); return; }
    const i = C.findIndex(x => x.id === ne.id); if (i >= 0) C[i] = ne; else C.push(ne);
    T.cash = C; const id = cur; if (!save(id)) return;
    closeSheet(); if (tab !== 1 && hm === 'add') tab = 1; redraw();
    const RT = VYLC.rates(T, TX()); if (!RT[ne.cur]) toastU(`Chýba kurz pre ${ne.cur} – platba sa zatiaľ neráta`);
    else toastU(hm === 'edit' ? 'Platba upravená' : `Pridané: ${money(ne.a, ne.cur)}`);
  };
  function delCash(hid) {
    const T = D.trips[cur]; if (!T || !T.cash) return;
    const i = T.cash.findIndex(x => x.id === hid); if (i < 0) return;
    const c = T.cash[i], id = cur; T.cash = T.cash.filter(x => x.id !== hid); if (!T.cash.length) delete T.cash;
    if (!save(id)) return; redraw();
    toastU(`Zmazané: ${c.n || TCN[c.tc]}`, () => { const U = D.trips[id]; if (!U) return; U.cash = [...(U.cash || []), c]; save(id); redraw(); });
  }

  /* ---------- Ťuknutia ---------- */
  $('vyl').addEventListener('click', e => {
    if (G.moved) return;
    const t = e.target;
    const o = t.closest('[data-vopen]'); if (o) { openTrip(o.dataset.vopen); return; }
    const ed = t.closest('[data-ved]'); if (ed) { openForm(ed.dataset.ved); return; }
    const dl = t.closest('[data-vdel]'); if (dl) { delTrip(dl.dataset.vdel); return; }
    if (t.closest('[data-vnew]')) { openForm(null); return; }
    if (t.closest('[data-vback]')) { closeDet(); return; }
    const tb = t.closest('[data-vtab]'); if (tb) { const i = +tb.dataset.vtab; setTab(i, i > tab ? 1 : -1); return; }
    if (t.closest('[data-vpick]')) { openPick(); return; }
    if (t.closest('[data-vcash]')) { openCash('add'); return; }
    if (t.closest('[data-vleft]')) { openCash('left'); return; }
    const rq = t.closest('[data-vrate]'); if (rq) { openCash('rate', rq.dataset.vrate); return; }
    const hd = t.closest('[data-vhdel]'); if (hd) { const r = hd.closest('.vsw'); collapse(r, () => delCash(hd.dataset.vhdel)); return; }
    const he = t.closest('[data-vhed]'); if (he) { openCash('edit', he.dataset.vhed); return; }
    const vr = t.closest('[data-vr]'); if (vr) { const S = sug(cur), x = S.find(y => y.id === vr.dataset.vr); if (x) { sel[x.id] = !isSel(x); drawRev(); } return; }
    const va = t.closest('[data-vra]'); if (va) { const L = sug(cur).filter(y => y.g === va.dataset.vra), on = !L.every(isSel); L.forEach(y => { sel[y.id] = on; }); drawRev(); return; }
    if (t.closest('[data-vrok]')) { revSave(); return; }
    const dr = t.closest('[data-vdrop]'); if (dr) { const r = dr.closest('.vsw'); collapse(r, () => dropTx(dr.dataset.vdrop)); return; }
    const c = t.closest('[data-vcat]'); if (c) { openCat(c.dataset.vcat); return; }
    if (t.closest('[data-vcf]')) { setTab(1, 1); return; }
  });

  /* ---------- Gestá ----------
     riadok doľava = akcie (Vyradiť / Upraviť, Zmazať), dlhé potiahnutie platby = hneď vyradiť (ako na iPhone);
     v detaile inde doľava/doprava = záložky Prehľad ↔ Platby, z Prehľadu doprava = späť na zoznam */
  const actW = r => r.querySelector('.vsa').children.length * 84;
  function setX(r, x, anim) {
    const f = r.querySelector('.li'); f.style.transition = anim && !RM() ? 'transform .24s cubic-bezier(.2,.8,.2,1)' : 'none';
    f.style.transform = x ? `translateX(${x}px)` : ''; r.classList.toggle('open', !!x);
  }
  function closeRows(except) { document.querySelectorAll('#vyl .vsw.open').forEach(r => { if (r !== except) setX(r, 0, true); }); }
  function collapse(r, fn) {
    if (!r || RM()) { fn(); return; }
    r.style.height = r.offsetHeight + 'px'; r.classList.add('gone'); r.offsetWidth; r.style.height = '0px';
    setTimeout(fn, 220);
  }
  let G = {};
  const V = $('vyl');
  V.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button) return;
    if (e.target.closest('.vsa,input,select,textarea')) { G = {}; return; }
    const row = e.target.closest('.vsw'), det = e.target.closest('#vVD');
    G = { x0:e.clientX, y0:e.clientY, row, det, axis:null, mode:null, moved:false, id:e.pointerId, at:performance.now(), base:row && row.classList.contains('open') ? -actW(row) : 0 };
    if (!row || !row.classList.contains('open')) closeRows(row);
  });
  V.addEventListener('pointermove', e => {
    if (e.pointerId !== G.id || G.x0 == null) return;
    const dx = e.clientX - G.x0, dy = e.clientY - G.y0;
    if (!G.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      G.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if (G.axis === 'y') { G.x0 = null; return; }
      G.moved = true;
      G.mode = G.row && (dx < 0 || G.base) ? 'row' : G.det && !isPC() && $('vyl').classList.contains('det') ? 'tab' : null;
      if (!G.mode) { G.x0 = null; return; }
      try { V.setPointerCapture(e.pointerId); } catch (_) {}
    }
    if (G.mode === 'row') {
      const w = actW(G.row), full = G.row.dataset.vx != null || G.row.dataset.vh != null; let x = Math.min(0, G.base + dx);
      if (x < -w) x = -w + (x + w) * (full ? 1 : .3);
      G.x = Math.max(-G.row.offsetWidth, x); setX(G.row, G.x);
    } else if (G.mode === 'tab') {
      if (tab === 0 && dx > 0) { G.back = true; const el = $('vVD'); el.style.transition = 'none'; el.style.transform = `translateX(${dx}px)`; G.x = dx; return; }
      G.back = false; const edge = tab === 2 && dx < 0, x = edge ? dx * .25 : dx, b = $('vtb');
      b.style.transition = 'none'; b.style.transform = `translateX(${x}px)`; b.style.opacity = String(1 - Math.min(.5, Math.abs(x) / 600)); G.x = x; G.edge = edge;
    }
  });
  function endG() {
    const g = G; G = { moved:g.moved }; setTimeout(() => { G.moved = false; }, 0);
    if (g.mode === 'row') {
      const r = g.row, x = g.x || 0;
      if (r.dataset.vx != null && x < -r.offsetWidth * .55) { setX(r, -r.offsetWidth, true); collapse(r, () => dropTx(r.dataset.vx)); }
      else if (r.dataset.vh != null && x < -r.offsetWidth * .55) { setX(r, -r.offsetWidth, true); collapse(r, () => delCash(r.dataset.vh)); }
      else setX(r, x < -actW(r) / 2 ? -actW(r) : 0, true);
    } else if (g.mode === 'tab') {
      const x = g.x || 0, fast = Math.abs(x) / Math.max(1, performance.now() - g.at) > .5;
      if (g.back) {
        const el = $('vVD');
        if (x > innerWidth * .3 || (fast && x > 40)) { el.style.transition = RM() ? 'none' : 'transform .25s ease-out'; el.style.transform = 'translateX(100%)'; setTimeout(closeDet, RM() ? 0 : 230); }
        else { el.style.transition = 'transform .25s cubic-bezier(.2,.8,.2,1)'; el.style.transform = ''; }
        return;
      }
      const b = $('vtb');
      if (!g.edge && (Math.abs(x) > 70 || (fast && Math.abs(x) > 30))) {
        const d = x < 0 ? 1 : -1; b.style.transition = RM() ? 'none' : 'transform .14s ease-in,opacity .14s'; b.style.transform = `translateX(${-d * 45}%)`; b.style.opacity = '0';
        setTimeout(() => setTab(tab + d, d), RM() ? 0 : 140);
      } else { b.style.transition = 'transform .24s cubic-bezier(.2,.8,.2,1),opacity .24s'; b.style.transform = ''; b.style.opacity = ''; }
    }
  }
  V.addEventListener('pointerup', e => { if (e.pointerId === G.id) endG(); });
  V.addEventListener('pointercancel', e => { if (e.pointerId === G.id) { if (G.mode) endG(); G = {}; } });
  // po potiahnutí nespúšťať ťuknutie; ťuknutie na otvorený riadok ho len zavrie
  V.addEventListener('click', e => {
    if (G.moved) { e.stopPropagation(); e.preventDefault(); return; }
    const r = e.target.closest('.vsw.open'); if (r && !e.target.closest('.vsa')) { e.stopPropagation(); e.preventDefault(); setX(r, 0, true); }
  }, true);

  /* ---------- Widget na Úvode ---------- */
  // čísla len počas prebiehajúceho výletu, inak názov a počet výletov
  const running = () => VYLC.order(D, today()).some(x => x.st === 'run');
  // sm = jeden riadok na Úvode (výlet práve neprebieha), inak veľká karta s číslami
  function wg(sm) {
    const L = VYLC.order(D, today()), run = L.find(x => x.st === 'run');
    let body, go = run ? run.id : '';
    const nk = n => `${cnt(n, 'platba', 'platby', 'platieb')} na kontrolu`;
    if (run) {
      const R = rep(run.id), n = sug(run.id).length;
      body = `<div class="row"><div><div class="k">${esc(run.T.name)} · deň ${R.day} z ${R.len}</div><div class="v">${fmt(R.total)}</div></div><div class="k">dnes ${fmt(R.today)}<br>${fmt(R.perDay)} na deň</div></div>${n ? `<div class="k vwk">${nk(n)}</div>` : ''}`;
    } else {
      const w = L.map(x => [x, sug(x.id).length]).find(([, n]) => n);         // výlet, ktorý čaká na kontrolu
      if (w) go = w[0].id;
      body = `<div class="k">${L.length ? cnt(L.length, 'výlet', 'výlety', 'výletov') : 'Zatiaľ žiadny výlet'}</div>${w ? `<div class="k vwk">${esc(w[0].T.name)}: ${nk(w[1])}</div>` : ''}`;
    }
    if (sm) { const u = run ? `<div class="k">${esc(run.T.name)} práve prebieha</div>` : body;
      return `<button class="wg v sm" data-go="vyl"${go ? ` data-vt="${go}"` : ''}><span class="ic">${IC.plane}</span><span class="f"><b>Výlety</b>${u}</span>${ICO.chev}</button>`; }
    return `<button class="wg v" data-go="vyl"${go ? ` data-vt="${go}"` : ''}><div class="h"><span>${IC.plane}</span>Výlety${ICO.chev}</div>${body}</button>`;
  }

  /* ---------- Rozhranie pre index.html ---------- */
  function show() { if (cur && D.trips[cur]) drawDet(); else if (cur) closeDet(); else if (!openFirst()) drawList(); }
  const syncOk = () => !broken;
  function syncMerge(doc, first) {
    const r = VYLC.merge(D, doc, first);
    if (r.changed) { write(); if (PART === 'vyl') show(); else if (PART === 'home') renderHome(); }
    return r;
  }
  // iné okno toho istého prehliadača uložilo výlety (index.html: fromWindow)
  function fromWindow(txt) {
    if (broken) return;
    const o = VYLC.norm(JSON.parse(txt)); if (o.done) D.done = true;
    if (syncMerge(VYLC.doc(o), false).newer) write();
  }
  function syncDone() { if (!D.done) { D.done = true; write(); } }
  const has = () => Object.keys(D.trips).length > 0 || Object.keys(D.mod).length > 0;
  // záloha: výlety idú do zálohy Financií (pole vylety)
  const backup = () => VYLC.backup(D);
  function restore(o) {
    const trips = VYLC.restore(o), now = Date.now();
    for (const id of new Set([...Object.keys(D.trips), ...Object.keys(trips)])) D.mod[id] = now;
    D.trips = trips; write(); if (typeof vylChanged === 'function') vylChanged();
    if (cur && !D.trips[cur]) cur = null; if (PART === 'vyl') show();
    return Object.keys(trips).length;
  }
  const count = () => Object.keys(D.trips).length;
  return { V:49, show, layout, open:id => openTrip(id, true), wg, running, syncOk, syncDoc:() => VYLC.doc(D), syncMerge, syncDone, fromWindow, first:() => !D.done, has, backup, restore, count, KEY:VKEY };
})();
if (PART === 'vyl') VYL.show(); else if (PART === 'home') renderHome();   // widget Výletov potrebuje VYL
