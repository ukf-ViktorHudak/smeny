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
  // bal = príjem − výdavky; sporenie nie je výdavok, ukazuje sa zvlášť (sav)
  function cards(inc, s, days) {
    const o = { inc, exp:s.net, sav:s.netSav, bal:null, rate:null, savRate:null, avg:days ? r2(s.net / days) : null };
    if (inc != null) {
      o.bal = r2(inc - s.net);
      if (inc > 0) { o.rate = o.bal / inc * 100; o.savRate = s.netSav / inc * 100; }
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

  /* ---------- Prehľad za obdobie (od–do, nezávisle od mesiaca) ---------- */
  // od, to = 'YYYY-MM-DD'; o.by = 'shop' | 'cat'; o.noRec = vynechať pravidelné platby (recKeys)
  // rovnaké pravidlá ako mesiac: výdavky − vrátenia (vrátenie patrí k dátumu nákupu), off sa nepočíta
  function range(P, od, to, o) {
    o = o || {}; const by = o.by === 'cat' ? 'cat' : 'shop', rk = o.noRec ? recKeys(P) : null;
    const m = {}, B = []; let exp = 0, ref = 0, n = 0;
    for (const id in P.F.tx) {
      const t = P.F.tx[id], c = CAT.cls(P, id); if (t.off || (c.ty !== 'exp' && c.ty !== 'ref')) continue;
      const lt = c.link && P.F.tx[c.link], d = day(lt || t); if (d < od || d > to) continue;
      const src = lt || t, nm = shopName(P.F, src), sk = CAT.nrm(nm);
      if (rk && rk.has(sk)) continue;
      const key = by === 'cat' ? c.cat : sk;
      const g = m[key] || (m[key] = { key, name:by === 'cat' ? null : nm, cat:c.cat, a:0, n:0, ids:[] });
      if (c.ty === 'exp') { g.a += t.a; g.n++; exp += t.a; n++; B.push([id, t.a]); } else { g.a -= t.a; ref += t.a; }
      g.ids.push(id);
    }
    const rows = Object.values(m).map(g => Object.assign(g, { a:r2(g.a), ids:g.ids.sort((x, y) => day(P.F.tx[y]) < day(P.F.tx[x]) ? -1 : 1) }))
      .filter(g => g.a > 0).sort((x, y) => y.a - x.a || y.n - x.n);
    return { exp:r2(exp), ref:r2(ref), net:r2(exp - ref), n, rows, big:B.sort((x, y) => y[1] - x[1]).slice(0, o.big || 5).map(x => x[0]) };
  }
  // pokrytie výpismi v rozsahu: prvý a posledný pokrytý deň, počet pokrytých dní a chýbajúcich dní medzi nimi
  function rangeCov(imp, od, to) {
    const dn = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
    const ds = n => new Date(n * 864e5).toISOString().slice(0, 10);
    const a = dn(od), b = dn(to); let lo = null, hi = null, days = 0;
    for (const [x, y] of OFX.ranges(imp)) { const p = Math.max(a, x), q = Math.min(b, y); if (p > q) continue; days += q - p + 1; if (lo == null || p < lo) lo = p; if (hi == null || q > hi) hi = q; }
    if (lo == null) return { none:true, days:0 };
    return { from:ds(lo), to:ds(hi), days, gap:hi - lo + 1 - days };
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

  /* =====================================================================
     Fáza 7: trendy, heatmapa, deň v týždni, pravidelné platby, smeny
     ===================================================================== */
  const addMk = (mk, n) => { const d = new Date(+mk.slice(0, 4), +mk.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  // n mesiacov končiacich mesiacom mk (najstarší prvý)
  const lastMks = (mk, n) => Array.from({ length:n }, (_, i) => addMk(mk, i - n + 1));

  // výdavky (výdavky − vrátenia) po dňoch mesiaca, nie kumulatívne
  function daily(P, mk) { const c = cum(P, mk); return c.map((v, i) => r2(v - (i ? c[i - 1] : 0))); }
  // pohyby (výdavky a vrátenia) z daného dňa, najväčšie prvé
  function dayTx(P, ds) {
    const L = [];
    for (const id in P.F.tx) { const t = P.F.tx[id], c = CAT.cls(P, id); if (!t.off && (c.ty === 'exp' || c.ty === 'ref') && day(t) === ds) L.push(id); }
    return L.sort((a, b) => P.F.tx[b].a - P.F.tx[a].a);
  }

  // výdavky podľa dňa v týždni: len platby kartou (nájom a prevody by to skreslili),
  // priemer na jeden pokrytý deň daného dňa v týždni; cov(ds) = je deň pokrytý výpisom
  function dow(P, mks, cov) {
    const sum = new Array(7).fill(0), days = new Array(7).fill(0), set = new Set(mks);
    for (const mk of mks) for (let d = 1; d <= dim(mk); d++) {
      const ds = `${mk}-${String(d).padStart(2, '0')}`; if (cov(ds)) days[(new Date(+mk.slice(0, 4), +mk.slice(5, 7) - 1, d).getDay() + 6) % 7]++;
    }
    for (const id in P.F.tx) {
      const t = P.F.tx[id], c = CAT.cls(P, id), ds = day(t);
      if (t.off || !t.card || !set.has(ds.slice(0, 7)) || !cov(ds) || (c.ty !== 'exp' && c.ty !== 'ref')) continue;
      sum[(new Date(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10)).getDay() + 6) % 7] += c.ty === 'exp' ? t.a : -t.a;
    }
    const avg = sum.map((v, i) => days[i] ? r2(v / days[i]) : 0);
    let top = -1; avg.forEach((v, i) => { if (v > 0 && (top < 0 || v > avg[top])) top = i; });
    return { sum:sum.map(r2), days, avg, top };
  }

  // pravidelné platby: ten istý obchod / účet s podobnou sumou aspoň v 2 mesiacoch
  // z posledných 6 (do mesiaca mk), posledná platba najviac mesiac pred mk
  // výdavky zoskupené podľa obchodu; win = množina mesiacov 'YYYY-MM' (null = všetky)
  function recGroups(P, win) {
    const g = {};
    for (const id in P.F.tx) {
      const t = P.F.tx[id], c = CAT.cls(P, id), m = day(t).slice(0, 7);
      if (t.off || c.ty !== 'exp' || (win && !win.has(m))) continue;
      const k = shopName(P.F, t), key = CAT.nrm(k);
      (g[key] = g[key] || { key, name:k, cat:c.cat, p:[] }).p.push({ a:t.a, m, d:day(t), id });
    }
    return Object.values(g);
  }
  // pravidelná platba: aspoň 2 mesiace, podobná suma (±15 %), najviac 2× mesačne
  function recOf(o) {
    const ms = new Set(o.p.map(x => x.m)); if (ms.size < 2) return null;
    const am = o.p.map(x => x.a).sort((a, b) => a - b), med = am[Math.floor(am.length / 2)];
    if (!o.p.every(x => Math.abs(x.a - med) <= Math.max(1, med * 0.15))) return null;   // podobná suma
    const per = o.p.length / ms.size; if (per > 2) return null;                         // nie bežné nákupy
    return { ms, med, per };
  }
  // kľúče obchodov (CAT.nrm), ktoré sú pravidelné platby kdekoľvek vo výpisoch
  function recKeys(P) { return new Set(recGroups(P, null).filter(recOf).map(o => o.key)); }
  function recurring(P, mk) {
    const out = [];
    for (const o of recGroups(P, new Set(lastMks(mk, 6)))) {
      const R = recOf(o); if (!R) continue;
      const { ms, med, per } = R;
      const last = o.p.reduce((a, x) => x.d > a ? x.d : a, '');
      if (last.slice(0, 7) < addMk(mk, -1)) continue;                                    // už sa neplatí
      const mon = r2(med * per);
      out.push({ name:o.name, cat:o.cat, a:med, n:ms.size, mon, yr:r2(mon * 12), last, id:o.p.find(x => x.d === last).id });
    }
    return out.sort((a, b) => b.mon - a.mon);
  }

  // koľko práce „stojí“ suma: pri dennej sadzbe v dňoch, pri hodinovej v hodinách (hrubé sadzby zo smien)
  function workCost(amt, job) { if (!job || !(job.rate > 0)) return null; return { v:amt / job.rate, unit:job.pay === 'hour' ? 'h' : 'd' }; }

  // stĺpcový graf po mesiacoch: G = [{l, v:[…]}], cls = triedy sérií, ln = čiara (napr. zostatok) alebo null
  function bars(G, cls, ln, fmtY) {
    const W = 320, H = 170, L = 6, Rt = 6, T = 14, B = 20, n = G.length, k = cls.length;
    const vals = G.flatMap(g => g.v).concat(ln || []).filter(v => v != null);
    const mx = Math.max(1, ...vals), mn = Math.min(0, ...vals), span = nice(mx - mn), top = mn < 0 ? nice(mx) : span, bot = mn < 0 ? -nice(-mn) : 0;
    const y = v => T + (H - T - B) * (top - v) / (top - bot || 1), gw = (W - L - Rt) / Math.max(1, n), bw = Math.min(14, (gw - 4) / k);
    let h = '';
    for (const f of [bot, 0, top].filter((v, i, a) => a.indexOf(v) === i)) h += `<line class="lg${f === 0 ? ' z' : ''}" x1="${L}" x2="${W - Rt}" y1="${y(f).toFixed(1)}" y2="${y(f).toFixed(1)}"/>` + (f ? `<text class="lt" x="${L}" y="${(y(f) - 3).toFixed(1)}">${fmtY(f)}</text>` : '');
    G.forEach((g, i) => {
      const x0 = L + gw * i + (gw - bw * k) / 2;
      g.v.forEach((v, j) => { if (v == null || !v) return; const a = y(Math.max(0, v)), b = y(Math.min(0, v)); h += `<rect class="${cls[j]}" x="${(x0 + j * bw).toFixed(1)}" y="${a.toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${Math.max(1, b - a).toFixed(1)}" rx="2"/>`; });
      if (n <= 7 || i % 2 === (n - 1) % 2) h += `<text class="lt" x="${(L + gw * i + gw / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle">${g.l}</text>`;
    });
    if (ln) {
      const pts = ln.map((v, i) => v == null ? null : [L + gw * i + gw / 2, y(v)]);
      let d = '', pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; pen = true; }
      h += `<path class="bl" d="${d}"/>` + pts.filter(Boolean).map(p => `<circle class="bld" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.5"/>`).join('');
    }
    return `<svg class="fbar" viewBox="0 0 ${W} ${H}" role="img">${h}</svg>`;
  }

  /* =====================================================================
     Prehľadnejší Prehľad: priemer kategórií a vety „Čo z toho vyplýva“
     ===================================================================== */
  // priemerné výdavky po kategóriách za mesiace ms (volajúci vyberie len mesiace s úplným výpisom)
  function catAvg(P, ms) {
    const avg = {}; if (!ms.length) return { n:0, avg };
    for (const mk of ms) { const s = totals(P, mk); for (const k in s.byCat) avg[k] = (avg[k] || 0) + s.byCat[k]; }
    for (const k in avg) avg[k] = r2(avg[k] / ms.length);
    return { n:ms.length, avg };
  }
  const e0 = v => Math.round(v).toLocaleString('sk-SK') + ' €';
  const e2 = v => v.toLocaleString('sk-SK', { minimumFractionDigits:2, maximumFractionDigits:2 }) + ' €';
  const n1 = v => (Math.round(v * 10) / 10).toLocaleString('sk-SK');
  // „11,7 dňa“, „3 dni“, „1 deň“, „42 h“
  function workTxt(x) {
    if (!x) return '';
    if (x.unit === 'h') return `${n1(x.v)} h`;
    const r = Math.round(x.v * 10) / 10;
    return `${n1(x.v)} ${r === 1 ? 'deň' : r % 1 ? 'dňa' : r >= 2 && r <= 4 ? 'dni' : 'dní'}`;
  }
  // o = { a, b, upTo, n, full, byCat, avg (alebo null), name(id), shop(id) → {name,n}|null,
  //       rec (recurring), work ({v,unit}|null), job ({name,pay,rate}|null), day ({d,a,name,ta}|null), mon (číslo mesiaca 1–12) }
  // vráti najviac 5 viet [{k:'good'|'bad'|'inf', ic, t, s, go}]
  function insights(o) {
    const out = [], inc = [], dec = [];
    // tempo oproti minulému mesiacu (rovnaký deň)
    let tempo = null;
    if (o.upTo > 0 && o.b && o.b.length) {
      const d = Math.min(o.upTo, o.b.length), ai = o.a[o.upTo - 1], bi = o.b[d - 1], df = ai - bi;
      const fc = !o.full && o.upTo >= 10 && o.upTo < o.n ? ` Ak to tak pôjde ďalej, mesiac skončíš okolo ${e0(ai / o.upTo * o.n)}.` : '';
      if (bi > 0 && Math.abs(df) >= Math.max(10, bi * 0.05)) {
        const less = df < 0;
        tempo = { k:less ? 'good' : 'bad', ic:less ? '↓' : '↑', t:`Míňaš ${less ? 'menej' : 'viac'} ako minulý mesiac`,
          s:(o.full ? `Za celý mesiac o ${e0(Math.abs(df))} ${less ? 'menej' : 'viac'}.` : `K ${d}. dňu o ${e0(Math.abs(df))} ${less ? 'menej' : 'viac'}.`) + fc, go:'cum' };
      } else if (bi > 0) tempo = { k:'inf', ic:'=', t:'Míňaš podobne ako minulý mesiac', s:`K ${d}. dňu ${e0(ai)}, minule ${e0(bi)}.` + fc, go:'cum' };
    }
    if (tempo) out.push(tempo);
    // kategórie nad / pod priemerom
    if (o.avg) {
      const ids = new Set(Object.keys(o.byCat).concat(Object.keys(o.avg)));
      for (const id of ids) {
        if (id === CAT.NEZ) continue;
        const cur = Math.max(0, o.byCat[id] || 0), av = o.avg[id] || 0, df = cur - av, th = Math.max(15, av * 0.15);
        if (df >= th) inc.push({ id, cur, av, df }); else if (o.full && -df >= th && av > 0) dec.push({ id, cur, av, df });
      }
      inc.sort((x, y) => y.df - x.df); dec.sort((x, y) => x.df - y.df);
      for (const c of inc.slice(0, 2)) {
        const sh = o.shop(c.id);
        out.push({ k:'bad', ic:'↑', t:c.av ? `${o.name(c.id)}: o ${e0(c.df)} viac ako zvyčajne` : `${o.name(c.id)}: nové výdavky`,
          s:(c.av ? `${e0(c.cur)} tento mesiac, priemer je ${e0(c.av)}.` : `${e0(c.cur)} tento mesiac, predtým tu nebolo nič.`) + (sh ? ` Najviac ${sh.name} (${sh.n}×).` : ''), go:'k' });
      }
    }
    if (o.rec && o.rec.length) {
      const sm = r2(o.rec.reduce((a, x) => a + x.mon, 0)), nm = o.rec.slice(0, 3).map(x => x.name).join(', ') + (o.rec.length > 3 ? ' …' : '');
      out.push({ k:'inf', ic:'↻', t:`Pravidelné platby: ${e2(sm)} mesačne`, s:`${nm} = ${e0(sm * 12)} za rok.`, go:'t' });
    }
    for (const c of dec.slice(0, 1)) out.push({ k:'good', ic:'↓', t:`${o.name(c.id)}: o ${e0(-c.df)} menej ako zvyčajne`, s:`${e0(c.cur)} tento mesiac, priemer je ${e0(c.av)}.`, go:'k' });
    if (o.work && o.job) out.push({ k:'inf', ic:'⏱', t:`Výdavky ťa stáli ${workTxt(o.work)} práce`, s:`Pri ${o.job.pay === 'hour' ? 'hodinovej' : 'dennej'} sadzbe ${e2(o.job.rate)} (${o.job.name}) zo smien, hrubá suma.`, go:'' });
    if (o.day && o.day.a > 0) out.push({ k:'inf', ic:'!', t:`Najdrahší deň: ${o.day.d}. ${o.mon}.`, s:`${e0(o.day.a)}${o.day.name ? `, z toho ${o.day.name} ${e0(o.day.ta)}` : ''}.`, go:'cal' });
    return out.slice(0, 5);
  }

  return { range, rangeCov, recKeys, catAvg, insights, workTxt, addMk, lastMks, daily, dayTx, dow, recurring, workCost, bars, totals, cards, covDays, delta, cum, shops, biggest, shopName, donut, line, nice, dim, prevMk };
})();
if (typeof module !== 'undefined') module.exports = SUM;
