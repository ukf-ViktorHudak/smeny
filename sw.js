// Offline režim: aplikácia sa uloží do telefónu a funguje aj bez internetu.
// Nová verzia z webu sa stiahne na pozadí a prejaví sa pri ďalšom otvorení.
const C='smeny-v35';
const FILES=['./','index.html','fin-ofx.js','fin-cat.js','fin-sync.js','fin-sum.js','fin-lim.js','fin.js','vyl-core.js','vylety.js','manifest.json','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
  // prihlasovacie súbory vždy z webu (nový alebo vymazaný súbor sa musí prejaviť hneď)
  if(/\/login(-\d+)?\.json$/.test(new URL(r.url).pathname))return;
  e.respondWith(caches.open(C).then(async c=>{
    const hit=await c.match(r,{ignoreSearch:true});
    const net=fetch(r).then(res=>{if(res&&res.ok)c.put(r,res.clone());return res}).catch(()=>null);
    e.waitUntil(net);
    return hit||(await net)||Response.error();
  }));
});
