"use strict";
/* =====================================================================
   FINANCIE – import bankového výpisu (OFX / XML, Tatra banka)
   Spracovanie prebieha výlučne v prehliadači, súbor sa nikam neodosiela.
   Čisté funkcie bez UI: dekódovanie súboru, parsovanie, kľúč deduplikácie,
   pokrytie mesiacov. Používa ich fin.js aj testovacia stránka v tests/.
   Maskované číslo karty ani meno držiteľa z NAME sa neukladajú.
   ===================================================================== */
const OFX = (() => {
  const ENT = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'" };
  const unent = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] ?? m));
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  // maskované číslo karty (napr. 4000**0000, 400000******0000) sa nikdy neukladá ani nezobrazuje
  const nocard = s => clean(String(s == null ? '' : s).replace(/\b\d{4,6}\*{2,}\d{2,4}\b/g, ''));

  /* ---------- Súbor → text (UTF-8, prípadne kódovanie z hlavičky) ---------- */
  function decode(buf) {
    const u = new Uint8Array(buf);
    const head = new TextDecoder('latin1').decode(u.subarray(0, 600));
    let enc = (head.match(/encoding=["']([\w-]+)["']/i) || [])[1];
    const cs = (head.match(/CHARSET:\s*(\w+)/i) || [])[1];
    if (!enc && cs && /^\d+$/.test(cs)) enc = 'windows-' + cs;           // SGML hlavička OFX 1.x
    if (!enc) enc = 'utf-8';
    try { return new TextDecoder(enc).decode(u); } catch (e) { return new TextDecoder('utf-8').decode(u); }
  }

  /* ---------- Dátumy ---------- */
  const d8 = s => { const m = String(s || '').match(/^\s*(\d{4})(\d{2})(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
  const dn = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;   // 'YYYY-MM-DD' → číslo dňa
  const nd = n => new Date(n * 864e5).toISOString().slice(0, 10);

  /* ---------- Parsovanie ---------- */
  // Vráti { from, to, est (obdobie odhadnuté z transakcií), tx:[surové polia] }
  function parse(text) {
    text = String(text).replace(/^﻿/, '');
    const i = text.search(/<OFX[\s>]/i);
    if (i < 0) throw new Error('Súbor nie je bankový výpis OFX (chýba značka <OFX>).');
    const body = text.slice(i);
    let r = null;
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(body, 'application/xml');
      if (!doc.getElementsByTagName('parsererror').length) r = fromDom(doc);
    }
    if (!r) r = fromSgml(body);                                           // OFX 1.x bez uzatváracích značiek
    if (!r.tx.length) throw new Error('Vo výpise nie sú žiadne pohyby.');
    const ds = r.tx.map(t => d8(t.DTPOSTED)).filter(Boolean).sort();
    r.from = d8(r.DTSTART); r.to = d8(r.DTEND); r.est = false;
    if (!r.from || !r.to) { r.from = r.from || ds[0]; r.to = r.to || ds[ds.length - 1]; r.est = true; }
    if (r.from > r.to) [r.from, r.to] = [r.to, r.from];
    return r;
  }
  const FIELDS = ['TRNTYPE', 'DTPOSTED', 'TRNAMT', 'NAME', 'MEMO'];
  function fromDom(doc) {
    const one = (el, tag) => { const e = el.getElementsByTagName(tag)[0]; return e ? e.textContent : ''; };
    const tx = [...doc.getElementsByTagName('STMTTRN')].map(el => {
      const o = {}; FIELDS.forEach(f => { o[f] = one(el, f); });
      const to = el.getElementsByTagName('BANKACCTTO')[0] || el.getElementsByTagName('CCACCTTO')[0];
      o.IBAN = to ? one(to, 'IBAN') : ''; o.ACCTID = to ? one(to, 'ACCTID') : ''; o.BANKID = to ? one(to, 'BANKID') : '';
      const c = el.getElementsByTagName('CURRENCY')[0] || el.getElementsByTagName('ORIGCURRENCY')[0];
      o.CURRENCY = c ? (one(c, 'CURSYM') || c.textContent) : '';
      return o;
    });
    const bl = doc.getElementsByTagName('BANKTRANLIST')[0] || doc;
    return { tx, DTSTART:one(bl, 'DTSTART'), DTEND:one(bl, 'DTEND'), CURDEF:one(doc, 'CURDEF') };
  }
  function fromSgml(body) {
    const val = (s, tag) => { const m = s.match(new RegExp('<' + tag + '>([^<\\r\\n]*)', 'i')); return m ? unent(m[1]) : ''; };
    const blk = (s, tag) => { const m = s.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>', 'i')); return m ? m[1] : ''; };
    const tx = (body.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) || []).map(s => {
      const o = {}; FIELDS.forEach(f => { o[f] = val(s, f); });
      const to = blk(s, 'BANKACCTTO') || blk(s, 'CCACCTTO');
      o.IBAN = val(to, 'IBAN'); o.ACCTID = val(to, 'ACCTID'); o.BANKID = val(to, 'BANKID');
      o.CURRENCY = val(blk(s, 'CURRENCY'), 'CURSYM') || val(s, 'CURRENCY');
      return o;
    });
    return { tx, DTSTART:val(body, 'DTSTART'), DTEND:val(body, 'DTEND'), CURDEF:val(body, 'CURDEF') };
  }

  /* ---------- Platba kartou: obchod, dátum a čas platby z NAME ---------- */
  // <karta> <mesto> [<meno>] <YYYYMMDD> <HH:MM:SS> [<suma><MENA>] <obchod>
  // Reálny výpis Tatra banky (12/2026) sumu s menou ani meno držiteľa nemá: „<karta> BRATISLAVA PE 20261210 19:49:39 BILLA 113“.
  // Suma môže byť aj bez nuly pred desatinnou bodkou („.75EUR“ = 0,75 €), inak by sa dostala do názvu obchodu.
  const CARD = /(\d{8}) (\d{2}):(\d{2}):(\d{2}) (?:(\d+(?:[.,]\d{1,2})?|[.,]\d{1,2}) ?([A-Z]{3}) )?(.+)$/;
  function card(name) {
    const m = clean(name).match(CARD); if (!m) return null;
    const pd = d8(m[1]);
    return { pd, tm:`${m[2]}:${m[3]}`, sec:`${m[2]}:${m[3]}:${m[4]}`, fa:m[5] ? +('0' + m[5].replace(',', '.')) : NaN, fcur:m[6] || '', shop:m[7].trim() };
  }

  /* ---------- Mesto platby kartou ---------- */
  // NAME = „<karta> <mesto> <MENO DRŽITEĽA> <dátum> <čas> …“. Meno držiteľa je na konci pred dátumom.
  // Meno sa zistí podľa „Moje meno“ z Nastavení, inak ako slová, ktorými končia úvody VŠETKÝCH platieb
  // kartou v súbore (aspoň dva rôzne úvody, aby sa mesto neodrezalo s menom). Meno sa nikde neukladá.
  const PRE = /^\s*\S*\d\*{2,}\d\S*\s+(.+?)\s+\d{8} \d{2}:\d{2}:\d{2} /;
  const nw = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  function cities(raws, me) {
    const P = raws.map(r => { const m = clean(r && r.NAME).match(PRE); return m ? m[1].split(' ') : null; });
    const M = new Set(clean(me).split(' ').filter(Boolean).map(nw));
    let k = 0;                                                            // počet slov mena na konci
    const L = P.filter(Boolean);
    if (L.length && new Set(L.map(w => w.join(' '))).size > 1) {
      const mn = Math.min(...L.map(w => w.length)) - 1;
      while (k < mn && L.every(w => nw(w[w.length - 1 - k]) === nw(L[0][L[0].length - 1 - k]))) k++;
    }
    return P.map(w => {
      if (!w) return '';
      let n = 0;
      if (M.size) while (n < w.length - 1 && n < M.size && M.has(nw(w[w.length - 1 - n]))) n++;
      if (!M.size || n !== M.size) n = k;                                           // meno z Nastavení nesedí → podľa súboru
      return n ? w.slice(0, w.length - n).join(' ').slice(0, 40) : '';
    });
  }

  /* ---------- Suma ---------- */
  function amt(s) {
    s = clean(s).replace(/\s/g, '');
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');   // keby bola desatinná čiarka
    const n = Math.abs(parseFloat(s)); return isFinite(n) ? Math.round(n * 100) / 100 : NaN;
  }

  /* ---------- Kľúč deduplikácie a jeho hash (cyrb53 × 2) ---------- */
  // TRNTYPE + DTPOSTED + TRNAMT + celý NAME + MEMO (+ poradie rovnakých pohybov v jednom súbore)
  function key(raw, occ) {
    return [clean(raw.TRNTYPE).toUpperCase(), (String(raw.DTPOSTED).match(/\d{8}/) || [''])[0], amt(raw.TRNAMT).toFixed(2),
      clean(raw.NAME), clean(raw.MEMO), occ || 0].join('|');
  }
  function h53(str, seed) {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(11, '0');
  }
  const id = k => h53(k, 1) + h53(k, 7);

  /* ---------- Surová transakcia → uložená transakcia ---------- */
  // Uloží sa len to, čo appka potrebuje. NAME platby kartou (karta, meno držiteľa) sa neukladá.
  function toTx(raw, def) {
    const d = d8(raw.DTPOSTED), a = amt(raw.TRNAMT), ty = clean(raw.TRNTYPE).toUpperCase();
    if (!d || !isFinite(a)) return null;
    let t = ty === 'CREDIT' || ty === 'DEP' || ty === 'INT' || ty === 'DIV' ? 'C' : ty === 'DEBIT' || ty === 'PAYMENT' || ty === 'POS' || ty === 'ATM' || ty === 'FEE' || ty === 'SRVCHG' || ty === 'CHECK' ? 'D' : null;
    if (!t) t = /^\s*-/.test(raw.TRNAMT) ? 'D' : 'C';                     // iné typy podľa znamienka
    const cur = clean(raw.CURRENCY).toUpperCase() || clean(def).toUpperCase() || 'EUR';
    const c = card(raw.NAME), memo = nocard(raw.MEMO);
    const iban = clean(raw.IBAN).replace(/\s/g, '').toUpperCase();
    const acct = clean(raw.ACCTID);
    const o = { d, t, a, cur, shop:'', memo, cat:null };
    if (c) {
      o.card = 1; o.shop = c.shop;
      if (c.pd && Math.abs(dn(c.pd) - dn(d)) <= 31) o.pd = c.pd;          // dátum platby (môže byť o 1–2 dni skôr)
      o.tm = c.tm;
      if (c.fcur && c.fcur !== cur && isFinite(c.fa)) { o.fa = c.fa; o.fcur = c.fcur; }   // platba v cudzej mene
    } else {
      o.shop = nocard(raw.NAME) || memo || '(bez popisu)';   // prevod: NAME = protistrana (maskovanú kartu nikdy neukladať)
    }
    if (iban) o.iban = iban; else if (acct && !/^0+$/.test(acct)) o.acct = acct + (clean(raw.BANKID) ? '/' + clean(raw.BANKID) : '');
    return o;
  }

  /* ---------- Import do existujúcich dát ---------- */
  // Platba kartou má v NAME vlastný dátum a čas platby. Banka ju pri zaúčtovaní môže poslať s iným
  // DTPOSTED, MEMO alebo TRNTYPE (najprv rezervácia, potom zaúčtovaná platba), takže hlavný kľúč sa líši.
  // Druhý kľúč preto berie len to, čo sa nemení: smer, sumu, dátum a čas platby. Názov obchodu sa porovná
  // voľnejšie, lebo rezervácia môže mať kratší názov než zaúčtovaná platba („PUMPA“ → „PUMPA 1234“).
  const twin = t => t && t.card && t.pd && t.tm ? [t.t, (+t.a).toFixed(2), t.pd, t.tm].join('|') : null;
  const words = s => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  // rovnaký obchod: rovnaké prvé slovo, alebo všetky slová kratšieho názvu sú aj v dlhšom
  function sameShop(a, b) {
    const A = words(a), B = words(b);
    if (!A.length || !B.length || A[0] === B[0]) return true;
    const [S, L] = A.length <= B.length ? [A, B] : [B, A];
    return S.every(w => L.includes(w));
  }
  // fin = {tx:{}, imp:[]}; vráti súhrn. Opakovaný import toho istého súboru nepridá nič,
  // ani keď banka medzitým zmenila dátum zaúčtovania, popis alebo názov obchodu pri platbe kartou.
  function merge(fin, parsed, now, me) {
    const seen = {}, res = { n:0, dup:0, bad:0, from:parsed.from, to:parsed.to, est:parsed.est, ids:[], months:{}, city:{} };
    const CI = cities(parsed.tx, me);                                       // mesto aj pre už uložené platby (opätovný import)
    const TW = {};                                                        // druhý kľúč → staré pohyby
    for (const i in fin.tx) { const k = twin(fin.tx[i]); if (k) (TW[k] = TW[k] || []).push(i); }
    const used = new Set(), fresh = [], K0 = {}, SEC = {};               // pohyby pridané z tohto súboru: hlavný kľúč, čas so sekundami
    parsed.tx.forEach((raw, j) => {
      const k0 = key(raw, 0), occ = seen[k0] = (seen[k0] || 0) + 1;
      const tx = toTx(raw, parsed.CURDEF); if (!tx) { res.bad++; return; }
      const i = id(key(raw, occ - 1));
      if (fin.tx[i]) { res.dup++; used.add(i); if (CI[j]) res.city[i] = CI[j]; return; }
      const c = tx.card ? card(raw.NAME) : null;
      fresh.push([i, tx, CI[j], k0, c ? c.sec : '']);
    });
    // až po hlavnom kľúči: zvyšné platby kartou porovnať so starými pohybmi, ktoré tento súbor ešte nepokryl.
    // Aj rezervácia a zaúčtovaná platba v tom istom súbore sú jedna platba (iný hlavný kľúč, rovnaký čas na sekundu);
    // úplne rovnaké riadky z jedného súboru alebo iná sekunda sú skutočné dve platby.
    for (const [i, tx, ci, k0, sec] of fresh) {
      const k = twin(tx), old = k && (TW[k] || []).find(x => !used.has(x) && sameShop(fin.tx[x].shop, tx.shop) && (!(x in K0) || K0[x] !== k0 && !!sec && SEC[x] === sec));
      if (old) { res.dup++; used.add(old); if (ci) res.city[old] = ci; continue; }
      if (ci) res.city[i] = ci;
      tx.at = now; fin.tx[i] = tx; res.n++; res.ids.push(i);
      if (k) { (TW[k] = TW[k] || []).push(i); K0[i] = k0; SEC[i] = sec; }
      const mk = (tx.pd || tx.d).slice(0, 7); res.months[mk] = (res.months[mk] || 0) + 1;
    }
    fin.imp.push({ from:parsed.from, to:parsed.to, at:now, n:res.n, dup:res.dup, ...(parsed.est ? { est:1 } : {}) });
    return res;
  }

  // Už uložené zdvojené platby kartou: rovnaký druhý kľúč, ale z rôznych importov. Dve rovnaké platby
  // v tej istej minúte z jedného súboru sú skutočné dve platby, tie sa nerátajú.
  // Vráti [{ keep:[id…], extra:[id…] }], extra = kópie navyše (bežne tie novšie). Nič nemení – len hľadá.
  function twins(fin) {
    const G = {}, out = [];
    for (const i in fin.tx) {
      const k = twin(fin.tx[i]); if (!k) continue;
      const C = G[k] = G[k] || [], c = C.find(c => sameShop(fin.tx[c[0]].shop, fin.tx[i].shop));
      if (c) c.push(i); else C.push([i]);
    }
    for (const g of Object.values(G).flat()) {
      if (g.length < 2) continue;
      g.sort((a, b) => (fin.tx[a].at || 0) - (fin.tx[b].at || 0) || (a < b ? -1 : 1));
      const per = {}; for (const i of g) (per[fin.tx[i].at || 0] = per[fin.tx[i].at || 0] || []).push(i);
      // ponechá sa import s najviac kusmi (pri zhode najstarší), takže po čistení už nič nezostane na zmazanie
      const keep = Object.keys(per).sort((a, b) => per[b].length - per[a].length || a - b).map(k => per[k])[0];
      if (g.length > keep.length) out.push({ keep, extra:g.filter(i => !keep.includes(i)) });
    }
    return out;
  }

  // Zmaže novšie kópie z twins(). Ručné zaradenie novšej kópie sa prenesie na staršiu, len ak staršia
  // žiadne nemá (Nezapočítavať sa neprenáša – mohla to byť ručne skrytá kópia); odkaz vrátenia (rtx) na zmazanú kópiu sa presmeruje na staršiu. Vráti počet zmazaných.
  const MAN = ['ty', 'cat', 'rtx'];
  function untwin(fin, groups) {
    let n = 0; const to = {};
    for (const g of groups) g.extra.forEach((x, j) => { if (fin.tx[x] && fin.tx[g.keep[j % g.keep.length]]) to[x] = g.keep[j % g.keep.length]; });
    for (const x in to) {
      const o = fin.tx[x], k = fin.tx[to[x]];
      if (!MAN.some(f => k[f] != null) && MAN.some(f => o[f] != null)) for (const f of MAN) if (o[f] != null) k[f] = o[f];
      if (o.note && !k.note) k.note = o.note;
    }
    for (const x in to) { delete fin.tx[x]; n++; }
    for (const i in fin.tx) { const t = fin.tx[i]; if (t.rtx && to[t.rtx]) t.rtx = to[t.rtx]; if (t.rtx === i) delete t.rtx; }
    return n;
  }

  /* ---------- Pokrytie ---------- */
  // zlúčené intervaly [od, do] v číslach dní
  function ranges(imp) {
    const r = imp.filter(x => x.from && x.to).map(x => [dn(x.from), dn(x.to)]).sort((a, b) => a[0] - b[0]), out = [];
    for (const x of r) { const l = out[out.length - 1]; if (l && x[0] <= l[1] + 1) l[1] = Math.max(l[1], x[1]); else out.push(x.slice()); }
    return out;
  }
  const GRACE = 3;   // mesiac je úplný, až keď pokrytie siaha aspoň 3 dni do ďalšieho mesiaca
  // y, m (0–11) → { st:'none'|'full'|'wait'|'part'|'gap', miss:[[od,do] dni v mesiaci], to:posledný pokrytý deň, need:'YYYY-MM-DD' }
  function month(imp, y, m) {
    const R = ranges(imp), a = Date.UTC(y, m, 1) / 864e5, b = Date.UTC(y, m + 1, 0) / 864e5;
    const cov = n => R.some(r => n >= r[0] && n <= r[1]);
    const miss = []; let last = 0, any = false;
    for (let n = a; n <= b; n++) {
      if (cov(n)) { any = true; last = n - a + 1; continue; }
      const l = miss[miss.length - 1], dd = n - a + 1;
      if (l && l[1] === dd - 1) l[1] = dd; else miss.push([dd, dd]);
    }
    if (!any) return { st:'none', miss:[[1, b - a + 1]] };
    if (!miss.length) {
      let ok = true; for (let n = b + 1; n <= b + GRACE; n++) if (!cov(n)) { ok = false; break; }
      return ok ? { st:'full', miss } : { st:'wait', miss, need:nd(b + GRACE) };
    }
    const end = b - a + 1;
    if (miss.length === 1 && miss[0][1] === end) return { st:'part', miss, to:miss[0][0] - 1 };
    return { st:'gap', miss, to:last };
  }

  return { decode, parse, card, cities, key, id, toTx, merge, twins, untwin, ranges, month, nocard };
})();
if (typeof module !== 'undefined') module.exports = OFX;
