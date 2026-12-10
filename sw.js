// عامل خدمة بسيط: يجعل «محرّر الخرائط» قابلاً للتثبيت كتطبيق، ويفتحه من النسخة المحفوظة إن انقطع الإنترنت
const CACHE = 'kharita-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // الشبكة أولاً (حتى تصلك التعديلات فوراً)، والنسخة المحفوظة عند انقطاع الاتصال
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req)));
});
