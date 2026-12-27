// Offline režim: aplikácia sa uloží do telefónu a funguje aj bez internetu.
// Nová verzia sa stiahne na pozadí celá naraz a prejaví sa pri ďalšom otvorení. Súbory rôznych verzií sa nesmú
// miešať (27. 12. 2026: nový index.html so starým fin.js), preto sa jednotlivo neobnovujú.
// Pri každej zmene appky treba zvýšiť číslo tu aj APPV v index.html, fin.js a vylety.js (stráži tests/test-verzia.js).
const C='smeny-v50';
const FILES=['./','index.html','fin-ofx.js','fin-cat.js','fin-sync.js','fin-sum.js','fin-lim.js','fin.js','vyl-core.js','vylety.js','manifest.json','icon-180.png','icon-192.png','icon-512.png'];
// cache:'reload' = priamo z webu, nie z pamäte prehliadača, v ktorej môže byť ešte stará verzia
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))))});
// nová verzia nastúpi, až keď má otvorená appka načítané všetky súbory (index.html pošle správu)
self.addEventListener('message',e=>{if(e.data==='nova')self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
  // prihlasovacie súbory vždy z webu (nový alebo vymazaný súbor sa musí prejaviť hneď)
  if(/\/login(-\d+)?\.json$/.test(new URL(r.url).pathname))return;
  e.respondWith(caches.open(C).then(async c=>{
    const hit=await c.match(r,{ignoreSearch:true});
    if(hit)return hit;
    const res=await fetch(r).catch(()=>null);
    if(res&&res.ok)e.waitUntil(c.put(r,res.clone()));
    return res||Response.error();
  }));
});
