// Tracker — service worker (mesma estratégia do Control): o app abre sem rede e as atualizações chegam sozinhas.
//  · Navegação: REDE PRIMEIRO com limite de 3 s; offline (ou rede lenta) abre a última versão guardada
//    (o app como shell; a página das fichas pela própria URL).
//  · Google Fonts: cache primeiro.
//  · Supabase (fase 3): nunca passa pelo cache.
// Este arquivo NÃO precisa mudar a cada versão do app (a versão vive no index.html).
const CACHE = "tracker-shell-v1";
const SHELL = "./index.html";
const NET_TIMEOUT = 3000;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.add(new Request(SHELL, { cache: "no-cache" }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  // só apaga caches do próprio Tracker (o Control pode estar na mesma origem)
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("tracker-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// key: SHELL para o app; a própria URL para outras páginas (ex.: fichas/Fichas_Treino.html)
function networkFirst(req, key) {
  return caches.open(CACHE).then(cache => new Promise(resolve => {
    let done = false;
    const fallback = () => cache.match(key).then(hit => { if (!done) { done = true; resolve(hit || Response.error()); } });
    const timer = setTimeout(fallback, NET_TIMEOUT);
    fetch(req, { cache: "no-cache" }).then(resp => {
      clearTimeout(timer);
      if (resp && resp.ok) cache.put(key, resp.clone());
      if (!done) { done = true; resolve(resp); }
    }).catch(() => { clearTimeout(timer); fallback(); });
  }));
}

function cacheFirst(req) {
  return caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req);
    if (hit) return hit;
    try {
      const resp = await fetch(req);
      if (resp && (resp.ok || resp.type === "opaque")) cache.put(req, resp.clone());
      return resp;
    } catch (err) {
      return Response.error();
    }
  });
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("supabase.co")) return;
  // navegação: rede primeiro; o app (/ ou /index.html) cai no shell, as outras páginas na própria cópia
  if (req.mode === "navigate") {
    const isShell = url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
    e.respondWith(networkFirst(req, isShell ? SHELL : url.origin + url.pathname)); return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") e.respondWith(cacheFirst(req));
  // ícones do app (logo do cabeçalho e abertura, v2.12): cache primeiro, para aparecerem também sem rede
  else if (url.origin === self.location.origin && /\/icons\/[^/]+\.png$/.test(url.pathname)) e.respondWith(cacheFirst(req));
});

// AU10 (v2.70): tocar na notificação do descanso traz o app de volta (a janela aberta, senão abre uma)
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    return c ? c.focus() : self.clients.openWindow(url);
  }));
});
