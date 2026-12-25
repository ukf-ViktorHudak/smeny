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
   Zoznamy (cats, rules, accts, trules, notMine, nick, lim) majú v dokumente
   jeden čas, ale spájajú sa po jednotlivých riadkoch (mergeList), aby sa
   úpravy z dvoch zariadení nestratili. Treba na to posledný spoločný
   stav s GitHubom (base); drží ho fin.js pod kľúčom planovac-fin-spol.
   Lokálne polia, ktoré sa nesynchronizujú: mod (časy zmien), fsync
   (s ktorým repozitárom už prebehlo prvé spojenie), lastExport.
   Keď budúca verzia pridá nový druh položiek, musí zvýšiť schému;
   staršia appka potom dáta z GitHubu len číta a nič neprepíše.
   Používa ho fin.js, index.html aj tests/test-sync.html.
   ===================================================================== */
const FSYNC = (() => {
  const WHOLE = ['cats', 'rules', 'accts', 'trules', 'notMine', 'me', 'nick', 'lim'];
  // zoznamy spájané po riadkoch; cats až nakoniec, lebo závisí od pravidiel a platieb
  const LISTS = ['rules', 'accts', 'trules', 'notMine', 'nick', 'lim', 'cats'];
  const isMap = k => k === 'trules' || k === 'nick' || k === 'lim';
  const okList = (k, v) => isMap(k) ? !!v && typeof v === 'object' && !Array.isArray(v) : Array.isArray(v);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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

  // zoznam → [[kľúč riadka, riadok]]; opakovaný kľúč dostane poradové číslo, aby sa žiadny riadok nestratil
  function rows(k, v) {
    if (isMap(k)) return Object.entries(v);
    const n = {}, id = x => k === 'notMine' ? String(x) : k === 'accts' ? String(x && x.iban || '').replace(/\s/g, '').toUpperCase() : String(x && x.id || x && x.q || '');
    return v.map(x => { const i = id(x); n[i] = (n[i] || 0) + 1; return [n[i] > 1 ? i + '#' + n[i] : i, x]; });
  }
  // spojí zoznam k po riadkoch: base = posledný spoločný stav, W = novší zoznam, O = starší, used = id kategórií, ktoré sa používajú
  // upravené len na jednej strane → platí úprava; na oboch → novší zoznam; chýba na jednej a na druhej je bez zmeny → bol zmazaný
  function mergeList(k, base, W, O, used) {
    const w = new Map(rows(k, W)), o = new Map(rows(k, O)), b = new Map(rows(k, base)), out = new Map();
    const lost = (x, i) => b.has(i) && same(x, b.get(i)) && !(k === 'cats' && used.has(i));
    for (const [i, x] of w) {
      if (o.has(i)) out.set(i, b.has(i) && same(x, b.get(i)) ? o.get(i) : x);
      else if (!lost(x, i)) out.set(i, x);
    }
    // riadky len zo staršieho zoznamu idú za svojho predchodcu (poradie pravidiel rozhoduje, nové sú navrchu)
    const L = [...out], txt = r => String(r && r.q || '').trim().toUpperCase(); let at = 0;
    for (const [i, x] of o) {
      const p = L.findIndex(e => e[0] === i); if (p >= 0) { at = p + 1; continue; }
      if (w.has(i) || lost(x, i)) continue;
      if (k === 'rules' && [...out.values()].some(r => txt(r) === txt(x))) continue;   // to isté pravidlo pridané na oboch: platí novšie
      L.splice(at++, 0, [i, x]);
    }
    return isMap(k) ? Object.fromEntries(L) : L.map(e => e[1]);
  }
  // časť dokumentu, ktorá sa pamätá ako posledný spoločný stav
  function baseOf(doc) { const o = {}, it = doc && doc.items || {}; for (const k of LISTS) if (it[k] && okList(k, it[k].v)) o[k] = it[k].v; return o; }

  // spojenie s dokumentom z GitHubu; first = prvé spojenie tohto zariadenia s repozitárom
  // (vtedy pri rovnakom čase vyhrá GitHub). base = posledný spoločný stav zoznamov; bez neho platí novší celý zoznam.
  // Vráti { changed, newer, snap }.
  function merge(F, doc, first, base) {
    const it = doc && doc.items && typeof doc.items === 'object' ? doc.items : {}, loc = keyMap(F);
    let newer = false, hit = false;
    const byRow = k => !!(base && it[k] && okList(k, base[k]) && okList(k, it[k].v) && okList(k, F[k]));
    for (const x of new Set([...Object.keys(loc), ...Object.keys(F.mod), ...Object.keys(it)])) {
      if (!KRE.test(x) || (LISTS.includes(x) && byRow(x))) continue;
      const has = x in loc || x in F.mod, lt = !has ? -1 : x in F.mod ? F.mod[x] : first ? -0.5 : 0;
      const rt = x in it && it[x] ? +it[x].ts || 0 : -1;
      if (rt > lt) { put(F, x, it[x].v); if (rt > 0) F.mod[x] = rt; hit = true; }
      else if (lt > rt) newer = true;
    }
    for (const k of LISTS) {
      if (!byRow(k)) continue;
      const R = it[k].v, rt = +it[k].ts || 0, lt = F.mod[k] || 0; if (rt === lt) continue;
      const used = new Set(k === 'cats' ? [...Object.values(F.tx), ...F.rules || [], ...Object.values(F.trules || {})].map(x => x && x.cat).filter(Boolean) : []);
      const M = rt > lt ? mergeList(k, base[k], R, F[k], used) : mergeList(k, base[k], F[k], R, used);
      if (same(M, R)) { if (rt > 0) F.mod[k] = rt; }
      else { newer = true; if (rt > lt || !same(M, F[k])) F.mod[k] = Math.max(Date.now(), rt + 1, lt + 1); }
      if (!same(M, F[k]) && (k !== 'cats' || M.length)) F[k] = M;
      hit = true;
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

  return { init, keyMap, stamp, build, merge, mergeList, baseOf, backup, restore, KRE };
})();
if (typeof module !== 'undefined') module.exports = FSYNC;
