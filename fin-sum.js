"use strict";
/* =====================================================================
   FINANCIE – Prehľad, základ (fáza 6)
   Čisté výpočty a kreslenie grafov (SVG bez knižníc), bez UI a bez
   úložiska. Používa fin.js aj testy v tests/. Príjem zo smien sem
   prichádza ako hotové číslo (počíta ho index.html, tu sa nepočíta).
   ===================================================================== */
const SUM = (() => {
  const r2 = n => Math.round(n * 100) / 100;
  const day = t => t.pd || t.d;
  const dim = mk => new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate();
  const prevMk = mk => { const d = new Date(+mk.slice(0, 4), +mk.slice(5, 7) - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

  // deň v mesiaci mk, do ktorého pohyb patrí (vrátenie k nákupu z iného mesiaca → deň nákupu)
  function dayIn(P, t, c, mk) {
    const d = day(t); if (d.slice(0, 7) === mk) return +d.slice(8, 10);
    const l = c.link && P.F.tx[c.link]; return l && day(l).slice(0, 7) === mk ? +day(l).slice(8, 10) : 1;
  }

  /* ---------- Súčty mesiaca ---------- */
  // rovnaké pravidlá ako CAT.month; cut = počítať len dni 1..cut (porovnanie rovnakého obdobia)
  function totals(P, mk, cut) {
    const s = { exp:0, ref:0, net:0, sav:0, wd:0, netSav:0, inc:0, pend:0, nez:0, byCat:{} };
    for (const id in P.F.tx) {
      const t = P.F.tx[id], c = CAT.cls(P, id); if (c.mk !== mk || t.off) continue;
      if (cut && dayIn(P, t, c, mk) > cut) continue;
      if (c.ty === 'exp') { s.exp += t.a; s.byCat[c.cat] = (s.byCat[c.cat] || 0) + t.a; if (c.cat === CAT.NEZ) s.nez++; }
      else if (c.ty === 'ref') { s.ref += t.a; s.byCat[c.cat] = (s.byCat[c.cat] || 0) - t.a; }
      else if (c.ty === 'sav') s.sav += t.a;
      else if (c.ty === 'wd') s.wd += t.a;
      else if (c.ty === 'inc') s.inc += t.a;
      else if (c.ty === 'pend') s.pend++;
    }
    for (const k of ['exp', 'ref', 'sav', 'wd', 'inc']) s[k] = r2(s[k]);
    for (const k in s.byCat) s.byCat[k] = r2(s.byCat[k]);
    s.net = r2(s.exp - s.ref); s.netSav = r2(s.sav - s.wd);
    return s;
  }

  /* ---------- Kartičky ---------- */
  // inc = príjem zo smien (null = nie je známy), s = totals, days = počet pokrytých dní
  function cards(inc, s, days) {
    const o = { inc, exp:s.net, sav:s.netSav, bal:null, rate:null, savRate:null, avg:days ? r2(s.net / days) : null };
    if (inc != null) {
      o.bal = r2(inc - s.net - s.netSav);
      if (inc > 0) { o.rate = (s.netSav + o.bal) / inc * 100; o.savRate = s.netSav / inc * 100; }
    }
    return o;
  }
  // počet dní mesiaca, ktoré pokrýva výpis (z OFX.month)
  function covDays(cov, n) {
    if (cov.st === 'none') return 0;
    if (cov.st === 'part') return cov.to;
    return n - cov.miss.reduce((a, [x, y]) => a + y - x + 1, 0);
  }
  // zmena oproti minulému mesiacu v %, null ak sa nedá porovnať
  const delta = (a, b) => a == null || b == null || !b ? null : (a - b) / Math.abs(b) * 100;

  /* ---------- Kumulatívne výdavky ---------- */
  // pole dĺžky dní v mesiaci: koľko som minul (výdavky − vrátenia) k danému dňu
  function cum(P, mk) {
    const n = dim(mk), a = new Array(n).fill(0);
    for (const id in P.F.tx) {
      const t = P.F.tx[id], c = CAT.cls(P, id); if (c.mk !== mk || t.off) continue;
      if (c.ty !== 'exp' && c.ty !== 'ref') continue;
      a[dayIn(P, t, c, mk) - 1] += c.ty === 'exp' ? t.a : -t.a;
    }
    for (let i = 1; i < n; i++) a[i] += a[i - 1];
    return a.map(r2);
  }

  /* ---------- Obchody a najväčšie výdavky ---------- */
  // obchod bez koncových kódov („BILLA 113“ → „BILLA“), pri prevode prezývka účtu
  function shopName(F, t) { const l = CAT.label(F, t); return l === t.shop ? CAT.suggest(t) || l || '—' : l; }
  function shops(P, mk, n) {
    const m = {};
    for (const id in P.F.tx) {
      const t = P.F.tx[id], c = CAT.cls(P, id); if (c.mk !== mk || t.off || c.ty !== 'exp') continue;
      const k = shopName(P.F, t), key = CAT.nrm(k);
      const o = m[key] || (m[key] = { name:k, a:0, n:0, cat:c.cat }); o.a += t.a; o.n++;
    }
    const L = Object.values(m).map(o => Object.assign(o, { a:r2(o.a) }));
    return {
      bySum:L.slice().sort((x, y) => y.a - x.a || y.n - x.n).slice(0, n),
      byCnt:L.filter(o => o.n > 1).sort((x, y) => y.n - x.n || y.a - x.a).slice(0, n),
    };
  }
  function biggest(P, mk, n) {
    const L = [];
    for (const id in P.F.tx) { const t = P.F.tx[id], c = CAT.cls(P, id); if (c.mk === mk && !t.off && c.ty === 'exp') L.push([id, t.a]); }
    return L.sort((x, y) => y[1] - x[1]).slice(0, n).map(x => x[0]);
  }

  /* ---------- Grafy (SVG) ---------- */
  // prstencový graf; seg = [{h, a}] (h = odtieň kategórie, -1 = sivá)
  function donut(seg, center, sub) {
    const tot = seg.reduce((x, s) => x + s.a, 0), R = 46, C = 2 * Math.PI * R;
    let off = 0, arcs = '';
    if (tot > 0) for (const s of seg) {
      const len = s.a / tot * C; if (len <= 0) continue;
      const gap = seg.length > 1 && len > 2 ? 1.2 : 0;
      arcs += `<circle class="dseg${s.h < 0 ? ' gray' : ''}" style="--h:${s.h}" cx="60" cy="60" r="${R}" stroke-dasharray="${(len - gap).toFixed(2)} ${(C - len + gap).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`;
      off += len;
    }
    return `<svg class="fdon" viewBox="0 0 120 120" role="img" aria-label="Výdavky podľa kategórií"><g transform="rotate(-90 60 60)"><circle class="dbg" cx="60" cy="60" r="${R}"/>${arcs}</g>
      <text x="60" y="58" text-anchor="middle" class="dv">${center}</text><text x="60" y="74" text-anchor="middle" class="dl">${sub}</text></svg>`;
  }
  // čiarový graf kumulatívnych výdavkov: a = tento mesiac (po deň upTo), b = minulý mesiac
  function line(a, upTo, b, fmtY) {
    const W = 320, H = 150, L = 6, Rt = 6, T = 12, B = 20;
    const nx = Math.max(a.length, b.length), mx = Math.max(1, ...a.slice(0, upTo), ...b);
    const top = nice(mx), x = i => L + (W - L - Rt) * (nx > 1 ? i / (nx - 1) : 0), y = v => T + (H - T - B) * (1 - v / top);
    const path = (v, n) => v.slice(0, n).map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(Math.max(0, p)).toFixed(1)}`).join('');
    let g = '';
    for (const f of [0, .5, 1]) g += `<line class="lg" x1="${L}" x2="${W - Rt}" y1="${y(top * f).toFixed(1)}" y2="${y(top * f).toFixed(1)}"/>`
      + (f ? `<text class="lt" x="${L}" y="${(y(top * f) - 3).toFixed(1)}">${fmtY(top * f)}</text>` : '');
    for (const d of [1, 10, 20, nx]) g += `<text class="lt" x="${x(d - 1).toFixed(1)}" y="${H - 5}" text-anchor="${d === 1 ? 'start' : d === nx ? 'end' : 'middle'}">${d}.</text>`;
    const end = upTo > 0 ? `<circle class="la" cx="${x(upTo - 1).toFixed(1)}" cy="${y(Math.max(0, a[upTo - 1])).toFixed(1)}" r="3.5"/>` : '';
    return `<svg class="fline" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kumulatívne výdavky v mesiaci">${g}
      ${b.length ? `<path class="lb" d="${path(b, b.length)}"/>` : ''}${upTo > 0 ? `<path class="lc" d="${path(a, upTo)}"/>` : ''}${end}</svg>`;
  }
  // „pekná“ horná hranica osi (1, 2, 2.5, 5 × 10^n)
  function nice(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return 10 * p; }

  return { totals, cards, covDays, delta, cum, shops, biggest, shopName, donut, line, nice, dim, prevMk };
})();
if (typeof module !== 'undefined') module.exports = SUM;
