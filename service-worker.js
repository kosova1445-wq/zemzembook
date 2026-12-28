/* Network-only ZemZem PWA. Do not cache PDFs, account data, API responses, tokens or checkout. */
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{try{const keys=await caches.keys();await Promise.all(keys.filter(k=>/^zemzem-/i.test(k)).map(k=>caches.delete(k)))}catch{}await self.clients.claim()})()));
// No Cache Storage or fetch interceptor; the network remains authoritative.
