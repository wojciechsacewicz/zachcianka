const PREFIX = "zachcianka-static-";
const { version, assets } = self.shell ?? { version: "dev", assets: [] };
const CACHE = PREFIX + version;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    if (!assets.length) return;
    const cache = await caches.open(CACHE);
    await cache.addAll(["/", ...assets].map(path => new Request(path, { cache: "reload", credentials: "omit" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (!assets.length || request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && /^\/(login|connect)?\/?$/.test(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await caches.match("/", { cacheName: CACHE })) ?? Response.error()));
  } else if (!url.search && assets.includes(url.pathname)) {
    event.respondWith(caches.match(request, { cacheName: CACHE }).then(hit => hit ?? fetch(request)));
  }
});

const pushIcons = new Set(["message","heart","gift","cart","bell","star","calendar","check","coffee","home"]);
async function notificationIcon({icon,tag}) {
  if (pushIcons.has(icon)) return "/push/"+icon+".png";
  if (icon!=="custom") return "/icon-192.png";
  const id = /^message-([a-f0-9-]{36})$/i.exec(tag)?.[1];
  if (id) {
    try {
      const response=await fetch("/api/notifications/"+id+"/icon", {credentials:"include",cache:"no-store",signal:AbortSignal.timeout(2500)});
      const type=response.headers.get("content-type");
      if (response.ok && ["image/jpeg","image/webp"].includes(type)) {
        const bytes=new Uint8Array(await response.arrayBuffer());
        if (bytes.length<=24576) return "data:"+type+";base64,"+btoa(String.fromCharCode(...bytes));
      }
    } catch {}
  }
  return "/push/message.png";
}

self.addEventListener("push",event=>{
  let data={title:"Zachcianka",body:"Masz nową wiadomość",url:"/"};
  try{data={...data,...event.data?.json()};}catch{}
  event.waitUntil(notificationIcon(data).then(icon=>self.registration.showNotification(data.title,{
    body:data.body,icon,badge:"/icon-192.png",
    tag:data.tag??"zachcianka",data:{url:data.url??"/"},renotify:true
  })));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const url=new URL(event.notification.data?.url??"/",self.location.origin);
  if(url.origin!==self.location.origin)return;
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async windows=>{
    for(const client of windows) {
      if("focus" in client){await client.navigate(url.href);return client.focus();}
    }
    return self.clients.openWindow(url.href);
  }));
});
