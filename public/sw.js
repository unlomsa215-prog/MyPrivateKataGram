const C='kg-v23';
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(['/','/manifest.json','/icon-192.png'])).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api')||u.pathname.startsWith('/media')||u.pathname.startsWith('/socket.io'))return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open(C).then(x=>x.put(e.request,c))}return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('/'))))});

self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(_){}
 e.waitUntil(self.registration.showNotification(d.title||'KataGram',{body:d.body||'Новое сообщение',icon:'/icon-192.png',badge:'/icon-192.png',tag:'chat'+d.chat,renotify:!d.silent,silent:!!d.silent,data:{chat:d.chat}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const chat=e.notification.data&&e.notification.data.chat;
 e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{if(l.length){l[0].postMessage({openChat:chat});return l[0].focus()}return clients.openWindow('/?chat='+chat)}))});
