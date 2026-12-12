"use strict";
/* =====================================================================
   FINANCIE – mesačné limity na kategórie (fáza 8, časť Rozpočty)
   Čisté výpočty bez UI a bez úložiska, používa ich fin.js aj testy.
   Dáta: nové pole planovac-fin.lim (schéma 3), existujúce polia sa
   nemenia:  lim:{ idKategórie:{ a:500, no:'2026-11' } }
     a   mesačný limit v €
     no  posledný mesiac trojice prekročení, pri ktorej som návrh na
         nový limit odmietol (návrh sa znova ukáže až pri ďalšej trojici)
   Každý mesiac začína nanovo, nevyčerpaný zvyšok sa neprenáša.
   Výdavky kategórie = SUM.totals (výdavky − vrátenia), rovnako ako
   všade v Prehľade.
   ===================================================================== */
const LIM = (() => {
  const r2 = n => Math.round(n * 100) / 100;
  const WARN = 80, MIN_DAYS = 5;

  // nastaví limit (a <= 0 alebo prázdne = zmazať). Vráti true, ak sa niečo zmenilo.
  function set(F, cat, a) {
    if (!F.lim || typeof F.lim !== 'object' || Array.isArray(F.lim)) F.lim = {};
    const v = r2(+a);
    if (!(v > 0)) { if (!F.lim[cat]) return false; delete F.lim[cat]; return true; }
    if (F.lim[cat] && F.lim[cat].a === v) return false;
    F.lim[cat] = { a:v };                                  // nový limit = aj odmietnutý návrh sa zabudne
    return true;
  }
  // platné limity: len existujúce kategórie okrem Nezaradených
  function list(P) {
    const o = {}, L = P.F.lim || {};
    for (const id in L) if (L[id] && +L[id].a > 0 && P.cats[id] && id !== CAT.NEZ) o[id] = +L[id].a;
    return o;
  }

  /* ---------- Stav limitu v mesiaci ----------
     s = SUM.totals(P, mk); o = { upTo: posledný deň s údajmi, n: dní v mesiaci, full: úplný mesiac }
     vráti [{ cat, a, spent, pct, left, st:'ok'|'pace'|'warn'|'over', hit, end, perDay }], najkritickejšie navrchu
       hit    deň, kedy týmto tempom minie limit (len ak ešte neminul a stihne to do konca mesiaca)
       end    odhad výdavkov za celý mesiac týmto tempom (len neúplný mesiac s aspoň 5 dňami údajov)
       perDay koľko môže míňať denne do konca mesiaca, aby ostal v limite */
  function rows(P, s, o) {
    const L = list(P), out = [];
    const pace = !o.full && o.upTo >= MIN_DAYS && o.upTo < o.n;
    for (const cat in L) {
      const a = L[cat], spent = Math.max(0, r2(s.byCat[cat] || 0)), pct = spent / a * 100, left = r2(a - spent);
      let hit = null, end = null, perDay = null;
      if (pace && spent > 0) {
        const rate = spent / o.upTo; end = r2(rate * o.n);
        if (spent < a) { const d = Math.ceil(a / rate); if (d <= o.n) hit = d; }
      }
      if (!o.full && o.upTo < o.n && left > 0) perDay = r2(left / (o.n - o.upTo));
      const st = pct >= 100 ? 'over' : pct >= WARN ? 'warn' : hit ? 'pace' : 'ok';
      out.push({ cat, a, spent, pct, left, st, hit, end, perDay });
    }
    const w = { over:0, warn:1, pace:2, ok:3 };
    return out.sort((x, y) => w[x.st] - w[y.st] || y.pct - x.pct);
  }

  /* ---------- Návrh nového limitu ----------
     Ak bola kategória nad limitom 3 úplné mesiace po sebe, navrhne nový limit = priemer
     týchto mesiacov zaokrúhlený nahor na 10 €. Trojica končí mesiacom mk, ak je úplný
     (okMonth(mk)), inak predošlým. Vráti [{ cat, a, avg, nw, ms }]. */
  function suggest(P, mk, okMonth) {
    const L = list(P), end = okMonth(mk) ? mk : SUM.prevMk(mk), ms = SUM.lastMks(end, 3);
    if (!ms.every(okMonth)) return [];
    const T = ms.map(x => SUM.totals(P, x).byCat), out = [];
    for (const cat in L) {
      const a = L[cat], v = T.map(b => Math.max(0, b[cat] || 0));
      if (!v.every(x => x > a)) continue;
      if (P.F.lim[cat].no && P.F.lim[cat].no >= end) continue;
      const avg = r2(v.reduce((p, x) => p + x, 0) / 3), nw = Math.ceil(avg / 10) * 10;
      if (nw > a) out.push({ cat, a, avg, nw, ms });
    }
    return out;
  }
  // odmietnutie návrhu: ukáže sa znova, až keď bude prekročený aj ďalší mesiac
  function dismiss(F, cat, end) { if (F.lim && F.lim[cat]) { F.lim[cat].no = end; return true; } return false; }

  return { set, list, rows, suggest, dismiss, WARN, MIN_DAYS };
})();
if (typeof module !== 'undefined') module.exports = LIM;
