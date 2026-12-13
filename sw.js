self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('push',e=>{
 let p={}
 try{p=e.data.json()}catch{}
 if(p.until&&p.until<=Date.now())p={title:'USMAN GOLD · expired',body:'Old paper update. Check the dashboard for current levels.'}
 e.waitUntil(self.registration.showNotification(p.title||'USMAN GOLD',{body:p.body||'Check dashboard',tag:p.tag,icon:'./gold.svg'}))
})
self.addEventListener('notificationclick',e=>{
 e.notification.close()
 e.waitUntil((async()=>{
  const url=self.registration.scope
  for(const c of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
   if(c.url.startsWith(url)){await c.focus();return c.navigate(url)}
  }
  return self.clients.openWindow(url)
 })())
})
