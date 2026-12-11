"use strict";
/* =====================================================================
   FINANCIE – samostatná časť appky (Výdavky | Prehľad)
   Fáza 2: len kostra a navigácia. Žiadne dáta sa zatiaľ neukladajú,
   kód smien sa odtiaľto nemení. Používa spoločné pomôcky z index.html
   ($, ICO, UI, saveUI).
   ===================================================================== */
const FIN = (() => {
  const ICO_RC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>';
  const SUBS = [['vFExp', 'Výdavky', ICO_RC], ['vFSum', 'Prehľad', ICO.stat]];
  let sub = UI.fin === 1 ? 1 : 0, drawn = false;

  const abar = `<div class="abar"><button class="back" data-go="home">${ICO.l}Menu</button><button class="lnk" data-go="smeny">Smeny${ICO.r}</button></div>`;
  const empty = (ico, t, s) => `<div class="card fempty">${ico}<b>${t}</b><span>${s}</span></div>`;

  function draw() {
    $('fexp').innerHTML = abar + `<div class="hd"><h1>Výdavky</h1></div>`
      + empty(ICO_RC, 'Zatiaľ tu nie sú žiadne výdavky', 'Import bankového výpisu (OFX) pribudne v ďalšej verzii.');
    $('fsum').innerHTML = abar + `<div class="hd"><h1>Prehľad</h1></div>`
      + empty(ICO.stat, 'Zatiaľ nie je čo zobraziť', 'Grafy a štatistiky sa ukážu po importe výpisu.');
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
  return { show };
})();
if (PART === 'fin') FIN.show();
