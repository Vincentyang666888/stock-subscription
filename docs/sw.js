// 優先用網路，離線時才讀快取
const CACHE = 'stock-subscription-v1';
const FILES = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'data/data.json'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || Response.error()));
});
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* 內容讀不到時仍要顯示通知，否則系統可能取消訂閱 */ }
  e.waitUntil(self.registration.showNotification(m.title || '股票申購', { body: m.body || '有新的資訊，打開 App 查看。', icon: 'icon-192.png', data: { tab: m.tab } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const tab = e.notification.data?.tab || 'now';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (list) => {
    if (!list.length) return self.clients.openWindow('./#' + tab);
    await list[0].focus();
    list[0].postMessage({ tab });
  }));
});
