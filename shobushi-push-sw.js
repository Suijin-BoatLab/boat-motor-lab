const target=new URL('./?room=shobushi',self.registration.scope).href;
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{e.waitUntil((async()=>{let d;try{d=e.data.json();}catch{d={};}const expired=Date.parse(d.expires_at)<=Date.now();await self.registration.showNotification(expired?'SUIJIN WORKS｜通知期限切れ':(d.title||'SUIJIN WORKS'),{body:expired?'対象レースの締切が過ぎています。':(d.body||'勝負師の部屋を確認してください。'),tag:String(d.tag||'shobushi-dev'),data:{url:target}});})());});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of all){if(c.url.startsWith(self.registration.scope)){await c.navigate(target);return c.focus();}}return self.clients.openWindow(target);})());});
