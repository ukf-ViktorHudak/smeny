"use strict";
/* =====================================================================
   FINANCIE – synchronizácia (fáza 5), čisté funkcie bez siete a UI
   Financie sa synchronizujú do samostatného súboru financie.json v tom
   istom súkromnom sync repozitári ako smeny.json, zašifrované tým istým
   kľúčom (AES-GCM). Sieť a šifrovanie rieši index.html, tu je len:
   rozdelenie dát na položky, zapamätanie času zmeny každej položky a
   spojenie s dátami z GitHubu (pri každej položke vyhráva novšia zmena,
   rovnako ako pri dňoch v smenách).
   Položky dokumentu { v:1, kind:'fin', schema, items:{ kľúč:{ts,v} } }:
     t:<id>                 jeden pohyb (v:null = zmazaný)
     i:<at>:<od>:<do>       jeden záznam o importe (pokrytie mesiacov)
     cats, rules, accts, trules, notMine, me, nick   celé nastavenia
     lim                    limity na kategórie (od schémy 3)
   Lokálne polia, ktoré sa nesynchronizujú: mod (časy zmien), fsync
   (s ktorým repozitárom už prebehlo prvé spojenie), lastExport.
   Keď budúca verzia pridá nový druh položiek, musí zvýšiť schému;
   staršia appka potom dáta z GitHubu len číta a nič neprepíše.
   Používa ho fin.js, index.html aj tests/test-sync.html.
   ===================================================================== */
const FSYNC = (() => {
  const WHOLE = ['cats', 'rules', 'accts', 'trules', 'notMine', 'me', 'nick', 'lim'];
  const KRE = /^(t:[0-9a-z]+|i:\d+:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}|cats|rules|accts|trules|notMine|me|nick|lim)$/;
  const ik = x => `i:${+x.at || 0}:${x.from}:${x.to}`;
  const okImp = x => x && typeof x === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(x.from) && /^\d{4}-\d{2}-\d{2}$/.test(x.to);

  // doplní lokálne polia (nič existujúce nemení)
  function init(F) {
    if (!F.mod || typeof F.mod !== 'object' || Array.isArray(F.mod)) F.mod = {};
    for (const x in F.mod) if (!KRE.test(x) || !(+F.mod[x] > 0)) delete F.mod[x];
    return F;
  }

  // položka → text (na zistenie, čo sa zmenilo)
  function keyMap(F) {
    const m = {};
    for (const id in F.tx) if (F.tx[id]) m['t:' + id] = JSON.stringify(F.tx[id]);
    for (const x of F.imp) if (okImp(x)) m[ik(x)] = JSON.stringify(x);
    for (const k of WHOLE) if (F[k] !== undefined) m[k] = JSON.stringify(F[k]);
    return m;
  }
  function val(F, x) {
    if (x.startsWith('t:')) return F.tx[x.slice(2)] || null;
    if (x.startsWith('i:')) return F.imp.find(i => okImp(i) && ik(i) === x) || null;
    return F[x] === undefined ? null : F[x];
  }
  function put(F, x, v) {
    if (x.startsWith('t:')) { const id = x.slice(2); if (v && typeof v === 'object' && !Array.isArray(v) && v.d && v.t) F.tx[id] = v; else delete F.tx[id]; return; }
    if (x.startsWith('i:')) {
      F.imp = F.imp.filter(i => !okImp(i) || ik(i) !== x);
      if (okImp(v) && ik(v) === x) { F.imp.push(v); F.imp.sort((a, b) => (+a.at || 0) - (+b.at || 0)); }
      return;
    }
    if (x === 'me') { if (typeof v === 'string') F.me = v; return; }
    if (x === 'trules' || x === 'nick' || x === 'lim') { if (v && typeof v === 'object' && !Array.isArray(v)) F[x] = v; return; }
    if (Array.isArray(v) && (x !== 'cats' || v.length)) F[x] = v;
  }

  // po každej úprave: položkám, ktoré sa zmenili oproti snímke, zapíše čas zmeny
  // vráti { snap: nová snímka, ch: či sa niečo zmenilo }
  function stamp(F, snap, now) {
    const m = keyMap(F); let ch = false;
    if (snap) {
      for (const x in m) if (m[x] !== snap[x]) { F.mod[x] = now; ch = true; }
      for (const x in snap) if (!(x in m)) { F.mod[x] = now; ch = true; }   // zmazané = položka s v:null
    }
    return { snap:m, ch };
  }

  function build(F) {
    const items = {}, m = keyMap(F);
    for (const x of new Set([...Object.keys(m), ...Object.keys(F.mod)])) items[x] = { ts:F.mod[x] || 0, v:val(F, x) };
    return { v:1, kind:'fin', schema:F.schema, items };
  }

  // spojenie s dokumentom z GitHubu; first = prvé spojenie tohto zariadenia s repozitárom
  // (vtedy pri rovnakom čase vyhrá GitHub). Vráti { changed, newer, snap }.
  function merge(F, doc, first) {
    const it = doc && doc.items && typeof doc.items === 'object' ? doc.items : {}, loc = keyMap(F);
    let newer = false, hit = false;
    for (const x of new Set([...Object.keys(loc), ...Object.keys(F.mod), ...Object.keys(it)])) {
      if (!KRE.test(x)) continue;
      const has = x in loc || x in F.mod, lt = !has ? -1 : x in F.mod ? F.mod[x] : first ? -0.5 : 0;
      const rt = x in it && it[x] ? +it[x].ts || 0 : -1;
      if (rt > lt) { put(F, x, it[x].v); if (rt > 0) F.mod[x] = rt; hit = true; }
      else if (lt > rt) newer = true;
    }
    const now = keyMap(F);
    const changed = hit && (Object.keys(now).length !== Object.keys(loc).length || Object.keys(now).some(x => now[x] !== loc[x]));
    return { changed, newer, snap:now };
  }

  /* ---------- Záloha do súboru ---------- */
  function backup(F) {
    const o = {}; for (const k in F) if (k !== 'mod' && k !== 'fsync') o[k] = F[k];
    return Object.assign({ app:'smeny-financie', saved:new Date().toISOString().slice(0, 10) }, o);
  }
  // overí súbor zálohy, vráti dáta Financií (bez lokálnych polí) alebo vyhodí chybu
  function restore(o) {
    if (!o || typeof o !== 'object' || o.app !== 'smeny-financie' || !o.tx || typeof o.tx !== 'object' || Array.isArray(o.tx) || !Array.isArray(o.imp))
      throw new Error('Toto nie je záloha Financií.');
    const n = Object.assign({}, o); delete n.app; delete n.saved; delete n.mod; delete n.fsync;
    return n;
  }

  return { init, keyMap, stamp, build, merge, backup, restore, KRE };
})();
if (typeof module !== 'undefined') module.exports = FSYNC;
