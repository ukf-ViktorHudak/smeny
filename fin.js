"use strict";
/* =====================================================================
   FINANCIE – samostatná časť appky (Výdavky | Prehľad)
   Fáza 3: import výpisu OFX (XML), uloženie pohybov, deduplikácia,
   mesačné pokrytie a súhrn po importe.
   Dáta sú pod vlastným kľúčom planovac-fin (dáta smien planovac-m sa tu
   nečítajú ani nemenia). Úložisko ST je to isté ako pri smenách, takže
   pri dočasnom prihlásení idú aj Financie len do sessionStorage.
   Používa spoločné pomôcky z index.html ($, esc, ICO, MN, UI, saveUI, ST).
   ===================================================================== */
const FIN = (() => {
  const FKEY = 'planovac-fin', SCHEMA = 1;
  const ICO_RC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>';
  const ICO_IN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>';
  const SUBS = [['vFExp', 'Výdavky', ICO_RC], ['vFSum', 'Prehľad', ICO.stat]];
  const DW = ['Ne', 'Po', 'Ut', 'St', 'Št', 'Pi', 'So'];
  let sub = UI.fin === 1 ? 1 : 0, drawn = false, last = null;

  /* ---------- Dáta ---------- */
  // { schema:1, tx:{ id:{d,pd,tm,t:'D'|'C',a,cur,fa,fcur,shop,memo,iban,acct,card,cat,at} }, imp:[{from,to,at,n,dup,est}] }
  let F, broken = false;
  function norm(o) {
    const n = { schema:SCHEMA, tx:{}, imp:[] };
    if (!o || typeof o !== 'object') return n;
    Object.assign(n, o);                                 // neznáme polia (z budúcich verzií) sa zachovajú
    n.schema = Math.max(SCHEMA, +o.schema || 0);
    if (!o.tx || typeof o.tx !== 'object' || Array.isArray(o.tx)) n.tx = {};
    if (!Array.isArray(o.imp)) n.imp = [];
    return n;
  }
  try { F = norm(JSON.parse(ST.getItem(FKEY) || 'null')); } catch (e) { F = norm(null); broken = true; }
  function persist() {
    if (broken) { alert('Uložené dáta Financií sa nedajú prečítať, preto ich neprepisujem. Daj mi vedieť.'); return false; }
    try { ST.setItem(FKEY, JSON.stringify(F)); return true; }
    catch (e) { alert('Uloženie Financií zlyhalo (asi je plné úložisko).'); return false; }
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
      if (!persist()) { F = norm(JSON.parse(ST.getItem(FKEY) || 'null')); return; }
      last = r;
      const ms = Object.keys(r.months).sort(), mk = ms.length ? ms[ms.length - 1] : r.to.slice(0, 7);
      vy = +mk.slice(0, 4); vm = +mk.slice(5, 7) - 1;
      drawExp(); $('vFExp').scrollTo({ top:0 });
    } catch (e) { alert('Import zlyhal: ' + (e.message || e)); }
  };

  /* ---------- Výdavky ---------- */
  const abar = `<div class="abar"><button class="back" data-go="home">${ICO.l}Menu</button><button class="lnk" data-go="smeny">Smeny${ICO.r}</button></div>`;
  const empty = (ico, t, s, extra) => `<div class="card fempty">${ico}<b>${t}</b><span>${s}</span>${extra || ''}</div>`;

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
    const row = (l, v, c) => `<div${c ? ` class="${c}"` : ''}><span>${l}</span><span>${v}</span></div>`;
    return `<div class="card fres"><div class="frh"><b>Import hotový</b><button class="lnk" id="fresx">Zavrieť</button></div>
      <div class="lines">
        ${row('Obdobie výpisu', `${dmy(r.from)} – ${dmy(r.to, true)}`)}
        ${row('Nové pohyby', r.n, 'tot')}
        ${row('Preskočené duplicity', r.dup)}
        ${row('Nezaradené', r.n)}
        ${r.bad ? row('Nečitateľné pohyby (vynechané)', r.bad, 'minus') : ''}
        ${ms.map(mk => row(`${MN[+mk.slice(5) - 1]} ${mk.slice(0, 4)}`, r.months[mk] + ' nových')).join('')}
      </div>
      ${r.est ? '<div class="note">Výpis neobsahoval obdobie (DTSTART/DTEND), pokrytie som odhadol z dátumov pohybov.</div>' : ''}
      ${r.n ? '<div class="note">Kategórie a triedenie (sporenie, vlastné prevody, vrátenia) pribudnú v ďalšej verzii, zatiaľ sú všetky nové pohyby nezaradené.</div>' : ''}</div>`;
  }

  function drawExp() {
    const mk = `${vy}-${String(vm + 1).padStart(2, '0')}`;
    const list = all().filter(([, t]) => txDay(t).slice(0, 7) === mk)
      .sort((a, b) => (txDay(b[1]) + (b[1].tm || '')).localeCompare(txDay(a[1]) + (a[1].tm || '')));
    const any = all().length > 0;
    let h = abar + `<div class="hd"><div><div class="sub">${vy}</div><h1>${MN[vm]}</h1></div><div style="display:flex;gap:8px">
      <button class="gb" data-fmv="-1" aria-label="Predchádzajúci mesiac">${ICO.l}</button><button class="gb" data-fmv="1" aria-label="Ďalší mesiac">${ICO.r}</button></div></div>`;
    if (!any) {
      $('fexp').innerHTML = h + resCard() + empty(ICO_RC, 'Zatiaľ tu nie sú žiadne pohyby',
        'Stiahni z Tatra banky export pohybov vo formáte XML (OFX) a načítaj ho sem. Súbor sa spracuje len v tomto zariadení.',
        `<button class="btn blue fimp" data-fimp>${ICO_IN}Importovať výpis</button>`);
      return;
    }
    h += `<div class="row2"><button class="lnk fimpl" data-fimp>${ICO_IN}Importovať výpis</button><span class="mut">${list.length} ${list.length === 1 ? 'pohyb' : list.length < 5 && list.length ? 'pohyby' : 'pohybov'}</span></div>`;
    h += resCard() + covCard();
    if (list.length) {
      let out = 0, inn = 0, no = 0, ni = 0;
      for (const [, t] of list) { if (t.t === 'D') { out += t.a; no++; } else { inn += t.a; ni++; } }
      h += `<div class="card lines">
        <div><span>Odišlo z účtu (${no})</span><span class="minus">−${eur(out)}</span></div>
        <div><span>Prišlo na účet (${ni})</span><span class="fin">+${eur(inn)}</span></div></div>
        <div class="note">Zatiaľ hrubé súčty všetkých pohybov. Rozdelenie na výdavky, sporenie a vlastné prevody pribudne v ďalšej verzii.</div>`;
      let day = '', rows = '';
      const flush = () => { if (rows) h += `<div class="list">${rows}</div>`; rows = ''; };
      for (const [id, t] of list) {
        const d = txDay(t);
        if (d !== day) { flush(); day = d; const w = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay(); h += `<div class="sec">${DW[w]} ${dmy(d)}</div>`; }
        const s = [t.memo, t.tm, t.fcur ? money(t.fa, t.fcur) : '', t.pd && t.pd !== t.d ? 'zaúčt. ' + dmy(t.d) : ''].filter(Boolean).map(esc).join(' · ');
        rows += `<div class="li ftx" data-id="${id}"><div class="f"><div class="nm">${esc(t.shop)}</div>${s ? `<div class="s">${s}</div>` : ''}</div>
          <div class="r am${t.t === 'C' ? ' in' : ''}">${t.t === 'C' ? '+' : '−'}${money(t.a, t.cur)}</div></div>`;
      }
      flush();
    } else h += `<div class="note" style="text-align:center;margin:14px 4px">V tomto mesiaci nie sú žiadne pohyby.</div>`;
    h += `<button class="lnk fdel" id="fdel">Vymazať všetky importované pohyby</button>`;
    $('fexp').innerHTML = h;
  }

  function drawSum() {
    $('fsum').innerHTML = abar + `<div class="hd"><h1>Prehľad</h1></div>`
      + empty(ICO.stat, 'Zatiaľ nie je čo zobraziť', all().length ? 'Grafy a štatistiky pribudnú v ďalšej verzii.' : 'Grafy a štatistiky sa ukážu po importe výpisu.');
  }

  $('fexp').addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-fimp]')) { fi.click(); return; }
    const mv = t.closest('[data-fmv]');
    if (mv) { const d = new Date(vy, vm + +mv.dataset.fmv, 1); vy = d.getFullYear(); vm = d.getMonth(); last = null; drawExp(); return; }
    if (t.closest('#fresx')) { last = null; drawExp(); return; }
    if (t.closest('#fdel')) {
      const n = all().length;
      if (!confirm(`Vymazať všetkých ${n} importovaných pohybov a záznamy o pokrytí v tomto zariadení? Dáta smien sa nezmenia.`)) return;
      F.tx = {}; F.imp = []; if (persist()) { last = null; drawExp(); drawSum(); }
    }
  });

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
  function show() { if (!drawn) draw(); setSub(sub); placeCap(); }

  $('ftabs').addEventListener('click', e => { const b = e.target.closest('.ftab'); if (b) setSub(+b.dataset.ftab); });
  addEventListener('resize', () => { if (PART === 'fin') placeCap(); });
  return { show, KEY:FKEY };
})();
if (PART === 'fin') FIN.show();
