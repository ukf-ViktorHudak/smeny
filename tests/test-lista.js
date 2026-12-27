// Test spodnej lišty: Úvod je jej súčasťou, aktívna karta má farbu časti, pri posúvaní sa lišta stenčí – Playwright, vymyslené dáta.
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-lista.js`.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch(), errs = [], res = [];
  const ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  for (const [dev, light] of [['iPhone 13', false], ['iPhone SE', true]]) {
    const c = await b.newContext({ ...devices[dev], serviceWorkers:'block', colorScheme:light ? 'light' : 'dark' }), p = await c.newPage(), T = n => `${dev}: ${n}`;
    p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.goto('http://localhost:8765/'); await p.waitForTimeout(500);
    if (await p.$('[data-hl=local]')) { await p.click('[data-hl=local]'); await p.waitForTimeout(300); }
    ok(T('na Úvode lišta nie je'), await p.evaluate(() => getComputedStyle($('homeb')).opacity === '0' && getComputedStyle($('tabs')).opacity === '0'));
    const box = (nav, tab, cap) => p.evaluate(([nav, tab, cap]) => {
      const r = s => document.querySelector(s).getBoundingClientRect(), n = r(nav), h = r('#homeb'), k = r(cap), on = r(tab + '.on'), all = [...document.querySelectorAll(tab)], lb = [...document.querySelectorAll(tab + ' .lb,#homeb .lb')];
      const a = document.querySelector(tab + '.on'), probe = document.body.appendChild(document.createElement('i')); probe.style.color = 'var(--acc)'; const acc = getComputedStyle(probe).color; probe.remove();
      return { inBar:h.left >= n.left - 1 && h.right <= r(tab).left + 3 && Math.abs(h.top - n.top) < 1 && Math.abs(h.height - n.height) < 1, cap:Math.abs(k.left - on.left) < 2 && Math.abs(k.width - on.width) < 2,
        fit:n.left >= 0 && n.right <= innerWidth && lb.every(e => e.scrollWidth <= e.parentElement.clientWidth + 1), hi:a.classList.contains('hi') && all.filter(x => x.classList.contains('hi')).length === 1,
        col:getComputedStyle(document.querySelector(cap)).backgroundColor, acc, h:n.height, lb:getComputedStyle(a.querySelector('.lb')).opacity };
    }, [nav, tab, cap]);
    for (const [part, nav, tab, cap, n] of [['smeny', '#tabs', '.tab', '#cap', 3], ['fin', '#ftabs', '.ftab', '#fcap', 2]]) {
      await p.evaluate(x => showPart(x), part); await p.waitForTimeout(500);
      let r = await box(nav, tab, cap);
      ok(T(`${part}: Úvod je v lište, kapsula na karte, nič nepretŕča`), r.inBar && r.cap && r.fit && r.hi, JSON.stringify(r));
      ok(T(`${part}: aktívna karta má plnú farbu časti`), light ? !/rgba|\//.test(r.col) : r.col === r.acc, r.col + ' ' + r.acc);
      for (let i = n - 1; i >= 0; i--) {
        await p.click(`${tab} >> nth=${i}`); await p.waitForTimeout(700); r = await box(nav, tab, cap);
        ok(T(`${part}: ťuknutie na kartu ${i + 1}`), r.cap && r.hi && await p.evaluate(([t, i]) => document.querySelectorAll(t)[i].classList.contains('on'), [tab, i]), JSON.stringify(r));
      }
      // ťahanie kapsuly prstom na poslednú kartu
      const q = await p.evaluate(t => [...document.querySelectorAll(t)].map(e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }), tab);
      await p.mouse.move(...q[0]); await p.mouse.down(); await p.mouse.move(q[n - 1][0], q[0][1], { steps:8 });
      ok(T(`${part}: pri ťahaní sa zvýrazní karta pod kapsulou`), await p.evaluate(([t, i]) => document.querySelectorAll(t)[i].classList.contains('hi'), [tab, n - 1]));
      await p.mouse.up(); await p.waitForTimeout(700); ok(T(`${part}: po pustení ostane na nej`), await p.evaluate(([t, i]) => document.querySelectorAll(t)[i].classList.contains('on'), [tab, n - 1]));
      // stenčenie pri posúvaní (obsah umelo predĺžený)
      const v = part === 'smeny' ? '.view.on' : '.fview.on', sc = y => p.evaluate(([v, y]) => { document.querySelector(v).scrollTop = y; }, [v, y]);
      await p.evaluate(v => { const d = document.createElement('div'); d.style.height = '2500px'; d.className = 'dlhy'; document.querySelector(v).firstElementChild.append(d); }, v);
      await sc(300); await p.waitForTimeout(400); r = await box(nav, tab, cap);
      ok(T(`${part}: posun nadol lištu stenčí a schová popisy`), r.h === 50 && r.lb === '0' && r.inBar && r.cap, JSON.stringify(r));
      await sc(200); await p.waitForTimeout(400); r = await box(nav, tab, cap); ok(T(`${part}: posun nahor ju vráti`), r.h === 64 && r.lb === '1', JSON.stringify(r));
      await sc(600); await p.waitForTimeout(300); await sc(99999); await p.waitForTimeout(400); r = await box(nav, tab, cap); ok(T(`${part}: na konci obsahu je celá`), r.h === 64);
      await sc(300); await p.waitForTimeout(100); await sc(600); await p.waitForTimeout(400); await p.click(`${tab} >> nth=0`); await p.waitForTimeout(700);
      ok(T(`${part}: aj stenčená prepína karty a znova sa roztiahne`), await p.evaluate(t => document.querySelector(t).classList.contains('on') && !document.body.classList.contains('nmin'), tab));
      await p.evaluate(() => document.querySelectorAll('.dlhy').forEach(e => e.remove()));
      await p.click('#homeb'); await p.waitForTimeout(500); ok(T(`${part}: Úvod v lište vráti na Úvod`), await p.evaluate(() => PART === 'home'));
    }
    await p.evaluate(() => { showPart('smeny'); setMulti(true); }); await p.waitForTimeout(500);
    ok(T('pri výbere dní je celá lišta skrytá'), await p.evaluate(() => getComputedStyle($('homeb')).opacity === '0' && getComputedStyle($('tabs')).opacity === '0'));
    await c.close();
  }
  ok('žiadne chyby v konzole', !errs.length, errs.join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`); await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
