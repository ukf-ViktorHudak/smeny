// Test aktualizácie appky: súbory rôznych verzií sa nesmú pomiešať. Má vlastný server, spustenie: `node tests/test-verzia.js`.
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TYPE = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.png':'image/png' };
// service worker do verzie 48: každý súbor sa obnovoval zvlášť
const OLDSW = `const C='smeny-v48';const FILES=['./','index.html','fin-ofx.js','fin-cat.js','fin-sync.js','fin-sum.js','fin-lim.js','fin.js','vyl-core.js','vylety.js','manifest.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(self.clients.claim())});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||/login/.test(r.url))return;e.respondWith(caches.open(C).then(async c=>{const hit=await c.match(r,{ignoreSearch:true});const net=fetch(r).then(res=>{if(res&&res.ok)c.put(r,res.clone());return res}).catch(()=>null);e.waitUntil(net);return hit||(await net)||Response.error()}))});`;
(async () => {
  const res = [], ok = (n, v, d) => { res.push(!!v); console.log((v ? 'OK  ' : 'ZLE ') + n + (v || !d ? '' : ' :: ' + d)); };
  const nums = [/smeny-v(\d+)/.exec(rd('sw.js'))[1], /const APPV = (\d+)/.exec(rd('index.html'))[1], /return \{ V:(\d+)/.exec(rd('fin.js'))[1], /return \{ V:(\d+)/.exec(rd('vylety.js'))[1]], N = +nums[0];
  ok('číslo verzie je všade rovnaké', nums.every(x => +x === N), nums.join());
  // server: každý súbor má svoju verziu, odpovede sa v prehliadači pamätajú 10 minút ako na GitHub Pages
  const ver = {}; let all = N, sw = null;
  const at = (f, v) => rd(f).replace(/(smeny-v|const APPV = |return \{ V:)\d+/, '$1' + v);
  const srv = http.createServer((q, r) => {
    const f = decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html', p = path.join(ROOT, f);
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type':TYPE[path.extname(f)] || 'text/plain', 'Cache-Control':'max-age=600' });
    r.end(f === 'sw.js' && sw ? sw : /\.(js|html)$/.test(f) ? at(f, ver[f] || all) : fs.readFileSync(p));
  }).listen(0); await new Promise(o => srv.on('listening', o));
  const URL0 = `http://localhost:${srv.address().port}/`, b = await chromium.launch();
  const V = p => p.evaluate(() => [APPV, typeof FIN === 'undefined' ? 0 : FIN.V, typeof VYL === 'undefined' ? 0 : VYL.V].join());
  const same = v => [v, v, v].join();
  async function open(c, ms = 1500) { const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.goto(URL0); await p.waitForTimeout(ms); return p; }

  // bežná aktualizácia
  let c = await b.newContext(), p = await open(c); ok('prvé otvorenie', await V(p) === same(N) && !p.errs.length, await V(p)); await p.close();
  all = N + 1; p = await open(c, 2500);
  ok('po vydaní novej verzie beží najprv celá stará', await V(p) === same(N) && !p.errs.length, await V(p) + p.errs); await p.close();
  p = await open(c); ok('ďalšie otvorenie: celá nová', await V(p) === same(N + 1) && !p.errs.length, await V(p) + p.errs);
  await c.setOffline(true); await p.reload(); await p.waitForTimeout(800); ok('funguje aj bez internetu', await V(p) === same(N + 1)); await c.close();

  // telefón a počítač so starým service workerom, ktorý už súbory pomiešal
  all = N; ver['fin.js'] = ver['vylety.js'] = N - 1; sw = OLDSW; c = await b.newContext(); p = await open(c, 300);
  await p.evaluate(() => { localStorage.setItem('planovac-ui', '{"local":1}'); localStorage.setItem('skuska', 'x'); });
  const m = await V(p); await p.close(); delete ver['fin.js']; delete ver['vylety.js']; sw = null; p = await open(c, 3500);
  ok('skúška naozaj začala s pomiešanými súbormi', m === [N, N - 1, N - 1].join(), m);
  ok('pomiešané verzie sa samy opravia a dáta ostanú', await V(p) === same(N) && await p.evaluate(() => localStorage.getItem('skuska')) === 'x', await V(p));
  await p.close(); p = await open(c); ok('po oprave: znova celé, bez chýb', await V(p) === same(N) && !p.errs.length, await V(p) + p.errs);
  await p.reload(); await p.waitForTimeout(1500); ok('starú pamäť nahradila nová', (await p.evaluate(async () => (await caches.keys()).join())) === 'smeny-v' + N, await p.evaluate(async () => (await caches.keys()).join()));
  await c.close();

  // ak sa to opraviť nedá, appka sa nenačítava dokola
  ver['fin.js'] = N - 1; c = await b.newContext({ serviceWorkers:'block' }); p = await c.newPage(); let n = 0; p.on('load', () => n++); await p.goto(URL0); await p.waitForTimeout(3000);
  ok('oprava sa skúsi iba raz', n === 2, String(n));
  await b.close(); srv.close(); console.log(`\n${res.filter(x => x).length}/${res.length} OK`); process.exit(res.every(x => x) ? 0 : 1);
})();
