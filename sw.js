// Service Worker (Bau 80680e9a7b6405fe): hält nur die App-Dateien auf dem Gerät, damit sie schnell startet.
// Rezepte, GitHub und Gemini laufen immer übers Netz; fremde Adressen werden nicht angefasst.
var BAU='80680e9a7b6405fe';
var BEREICH=new URL(self.registration.scope).pathname;
var PRAEFIX='rezepte:'+BEREICH+':';
var SPEICHER=PRAEFIX+BAU;
var DATEIEN=["./","speicher.js","lesen.js","app.js","style.css","manifest.webmanifest","icon-192.png","icon-512.png"];
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(SPEICHER).then(function(c){
    return c.addAll(DATEIEN.map(function(u){ return new Request(u,{cache:'reload'}); }));
  }).then(function(){ return self.skipWaiting(); })); // neue Version sofort übernehmen, ohne Antippen
});
// nur für Seiten bis 1.10, die noch die Leiste „Neue Version“ zeigen: Antippen lädt neu
self.addEventListener('message',function(e){ if(e.data==='uebernehmen'&&e.source&&e.source.navigate) e.waitUntil(e.source.navigate(e.source.url).catch(function(){})); });
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(k){
    return Promise.all(k.filter(function(n){ return n.indexOf(PRAEFIX)===0&&n!==SPEICHER; }).map(function(n){ return caches.delete(n); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch',function(e){
  var r=e.request, u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==self.location.origin||u.pathname.indexOf(BEREICH)!==0) return;
  var ziel=r.mode==='navigate'?new URL('./',self.registration.scope).href:r;
  e.respondWith(caches.open(SPEICHER).then(function(c){
    return c.match(ziel,{ignoreSearch:true}).then(function(t){ return t||fetch(r); });
  }));
});
