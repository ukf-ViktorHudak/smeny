// Test prihlásenia heslom pre dvoch používateľov a režimu „iba Financie“ (Playwright, vymyslené dáta a tokeny).
// Spustenie: v priečinku appky `python3 -m http.server 8765`, potom `node tests/test-prihlasenie.js`.
// GitHub API aj prihlasovacie súbory sú v teste podvrhnuté, nič sa neodosiela.
const { chromium } = require('playwright');
const BASE = 'http://localhost:8765/';
const res = []; const ok = (n, c, i = '') => { res.push([n, !!c]); console.log((c ? 'OK  ' : 'ZLE ') + n + (c ? '' : ' :: ' + i)); };
(async () => {
  const b = await chromium.launch();
  const mk = () => b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  // vygeneruj dva prihlasovacie súbory (vymyslené repozitáre a tokeny)
  let c = await mk(), p = await c.newPage(); await p.goto(BASE);
  const files = await p.evaluate(async () => {
    const make = async (pass, cred) => {
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const k = await deriveKey(pass, salt, LIT); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(cred)));
      return JSON.stringify({ app: 'smeny-login', v: 1, it: LIT, salt: b64e(salt), iv: b64e(iv), ct: b64e(ct) });
    };
    return { a: await make('alfa-heslo-jedna', { repo: 'test-a/data', token: 'tokA' }), b: await make('beta-heslo-dva', { repo: 'test-b/data', token: 'tokB', mode: 'fin' }) };
  });
  await c.close();
  const puts = [];
  const route = async (ctx) => {
    await ctx.route('**/login.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: files.a }));
    await ctx.route('**/login-2.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: files.b }));
    await ctx.route('https://api.github.com/**', r => {
      const u = new URL(r.request().url()), m = r.request().method(), auth = r.request().headers()['authorization'] || '';
      if (m === 'PUT') { puts.push(u.pathname + ' ' + auth); return r.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ content: { sha: 's1' } }) }); }
      if (/\/contents\//.test(u.pathname)) return r.fulfill({ status: 404, body: '{}' });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ private: true }) });
    });
  };
  // 1. spoločné PC: zlé heslo
  c = await mk(); await route(c); p = await c.newPage(); p.on('dialog', d => d.accept());
  await p.goto(BASE); await p.waitForSelector('#hlg', { timeout: 5000 }).catch(() => {});
  ok('Úvod ukazuje pole na heslo', await p.$('#hlg'));
  ok('Pred prihlásením nie sú na Úvode widgety', !(await p.$('#hm .wg')));
  await p.screenshot({ path: require('os').tmpdir() + '/1-uvod-login.png' });
  await p.waitForTimeout(800); await p.fill('#hlgpass', 'zle-heslo'); await p.click('#hlg button');
  await p.waitForFunction(() => $('hlgmsg').textContent, null, { timeout: 20000 });
  ok('Zlé heslo odmietnuté', /Nesprávne heslo/.test(await p.textContent('#hlgmsg')), await p.textContent('#hlgmsg'));
  // 2. heslo priateľky: jej repozitár, iba Financie, nič v localStorage
  await p.fill('#hlgpass', 'beta-heslo-dva'); await Promise.all([p.waitForNavigation({ timeout: 30000 }), p.click('#hlg button')]);
  await p.waitForTimeout(6000);
  let st = await p.evaluate(() => ({ only: document.body.dataset.only, part: document.body.dataset.part, sync: JSON.parse(sessionStorage.getItem('planovac-sync') || 'null'), lsSync: localStorage.getItem('planovac-sync'), lsProf: localStorage.getItem('planovac-prof'), homeb: getComputedStyle($('homeb')).display }));
  ok('Heslo 2 otvorí repozitár test-b', st.sync && st.sync.repo === 'test-b/data', JSON.stringify(st));
  ok('Je v režime iba Financie', st.only === 'fin' && st.part === 'home', JSON.stringify(st));
  ok('Tlačidlo Úvod je viditeľné (nastavenia appky sú na Úvode)', st.homeb !== 'none');
  ok('Nič trvalé v localStorage', !st.lsSync && !st.lsProf);
  ok('Financie sa synchronizovali do jej repa', puts.some(x => /test-b\/data\/contents\/financie\.json/.test(x) && /tokB/.test(x)), puts.join(' | '));
  ok('Do repa test-a nešlo nič', !puts.some(x => /test-a/.test(x)));
  await p.screenshot({ path: require('os').tmpdir() + '/2-ona-financie.png' });
  await p.click('[data-go="home"]').catch(() => p.evaluate(() => showPart('home'))); await p.waitForTimeout(300);
  ok('V režime iba Financie Úvod nemá widget Smien', !(await p.$('#hm .wg.s:not([aria-hidden])')) && !!(await p.$('#hm .wg.f:not([aria-hidden])')));
  await p.click('#appb'); await p.waitForTimeout(400);
  ok('Nastavenia appky ukazujú dočasné prihlásenie', /dočasne/.test(await p.evaluate(() => $('app').innerText)));
  await p.screenshot({ path: require('os').tmpdir() + '/6-nastavenia-appky.png' });
  await Promise.all([p.waitForNavigation({ timeout: 30000 }), p.click('[data-ap="out"]')]); await p.waitForTimeout(1500);
  st = await p.evaluate(() => ({ s: Object.keys(sessionStorage), only: document.body.dataset.only || '' }));
  ok('Po odhlásení nič neostane a režim zmizne', !st.s.some(k => /planovac-(sync|fin|prof|m)$/.test(k)) && !st.only, JSON.stringify(st));
  // 3. moje heslo: môj repozitár, plná appka
  puts.length = 0;
  await p.waitForSelector('#hlg'); await p.fill('#hlgpass', 'alfa-heslo-jedna'); await Promise.all([p.waitForNavigation({ timeout: 30000 }), p.click('#hlg button')]);
  await p.waitForTimeout(2000);
  st = await p.evaluate(() => ({ only: document.body.dataset.only || '', part: document.body.dataset.part, sync: JSON.parse(sessionStorage.getItem('planovac-sync') || 'null') }));
  ok('Heslo 1 otvorí repozitár test-a, Smeny + Financie', st.sync && st.sync.repo === 'test-a/data' && !st.only && st.part === 'home', JSON.stringify(st));
  ok('Do repa test-b nešlo nič', !puts.some(x => /test-b/.test(x)), puts.join(' | '));
  await c.close();
  // 4. cudzie trvalé dáta v prehliadači: prihlásenie odmietnuté
  c = await mk(); await route(c);
  await c.addInitScript(() => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('planovac-m', JSON.stringify({ v: 3, days: { '2026-12-01': 'r' } })); } });
  p = await c.newPage(); await p.goto(BASE); await p.waitForTimeout(1500);
  ok('S cudzími dátami sa pole na Úvode neukáže', !(await p.$('#hlg')));
  const err = await p.evaluate(async () => { try { await loginPw('alfa-heslo-jedna', false); return 'prešlo'; } catch (e) { return e.message; } });
  ok('S cudzími dátami je prihlásenie odmietnuté', /niekoho iného/.test(err), err);
  ok('Cudzie dáta ostali nedotknuté', await p.evaluate(() => !!localStorage.getItem('planovac-m')));
  await c.close();
  // 5. mobil priateľky: prepnutie na iba Financie + príjem z výpisu
  c = await mk(); p = await c.newPage(); p.on('dialog', d => d.accept()); await p.goto(BASE); await p.waitForTimeout(800);
  await p.click('[data-hl="local"]'); await p.waitForTimeout(300);
  ok('Bez prihlásenia sa Úvod ukáže s widgetmi', !!(await p.$('#hm .wg.s:not([aria-hidden])')));
  ok('Nastavenia Smien už nemajú synchronizáciu ani vzhľad', await p.evaluate(() => { renderSet(); return !$('set').querySelector('[data-push=pSync], #theme'); }));
  await p.click('.wg.f:not([aria-hidden])'); await p.waitForTimeout(500);
  await p.click('#fexp [data-fimp]'); await p.waitForTimeout(400);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fimp [data-fpick]')]);
  ok('Našiel som import výpisu', fc);
  await fc.setFiles(require('path').join(__dirname, 'vzor-pohyby-ofx.xml')); await p.waitForTimeout(1500);
  await p.evaluate(() => { if (typeof openSh !== 'undefined' && openSh) closeSheet(); while (pushOpen) closePush(); });
  await p.evaluate(() => showPart('home')); await p.waitForTimeout(300); await p.click('#appb'); await p.waitForTimeout(400);
  await Promise.all([p.waitForNavigation(), p.click('#afonly')]); await p.waitForTimeout(1200);
  st = await p.evaluate(() => ({ only: document.body.dataset.only, part: document.body.dataset.part, prof: localStorage.getItem('planovac-prof') }));
  ok('Prepnuté na iba Financie (nový kľúč planovac-prof)', st.only === 'fin' && st.part === 'home' && st.prof === '{"mode":"fin"}', JSON.stringify(st));
  await p.evaluate(() => showPart('fin')); await p.waitForTimeout(500);
  const cred = await p.$$('#flist .ftx .am.in');
  ok('Vo výpise sú prichádzajúce pohyby', cred.length > 0);
  if (cred.length) {
    await cred[0].click(); await p.waitForTimeout(400);
    await p.click('[data-sty="inc"]'); await p.waitForTimeout(300);
    await p.evaluate(() => { if (openSh) closeSheet(); }); await p.waitForTimeout(300);
  }
  await p.click('[data-ftab="1"]'); await p.waitForTimeout(600);
  const ftxt = await p.evaluate(() => $('fsum').innerText);
  ok('Prehľad počíta príjem z výpisu', /Prišlo ti/.test(ftxt), ftxt.slice(0, 300));
  ok('Prehľad nespomína smeny', !/smien|Smenách/.test(ftxt), ftxt.slice(0, 300));
  await p.screenshot({ path: require('os').tmpdir() + '/3-prehlad-vypis.png' });
  await p.click('[data-ftab="0"]'); await p.waitForTimeout(300); await p.click('[data-fset]'); await p.waitForTimeout(400);
  ok('Nastavenia Financií už nemajú režim appky', !(await p.$('#fonly')));
  await p.evaluate(() => closePush()); await p.waitForTimeout(200); await p.evaluate(() => showPart('home')); await p.waitForTimeout(300);
  await p.click('#appb'); await p.waitForTimeout(400); await p.click('[data-ap="sync"]'); await p.waitForTimeout(600);
  ok('Synchronizácia sa otvorí z Nastavení appky', await p.evaluate(() => pushOpen === 'pSync' && $('pSync').classList.contains('on')));
  await p.click('#pSync [data-back]'); await p.waitForTimeout(600);
  ok('Späť zo Synchronizácie vedie do Nastavení appky', await p.evaluate(() => pushOpen === 'pApp'));
  await p.screenshot({ path: require('os').tmpdir() + '/4-sync.png' });
  await b.close();
  console.log(res.filter(x => x[1]).length + '/' + res.length);
})();
