'use strict';
// يخزّن ملفات الصفحة فقط ليعمل العارض دون إنترنت. لا يخزّن أي بيانات؛ النسخة المشفّرة تُحفظ في IndexedDB.
const CACHE = 'lbm-shell-v1';
const FILES = ['./', './index.html', './core.js', './app.js', './style.css', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// الشبكة أولًا (لتصل التحديثات) ثم الذاكرة عند انقطاع الإنترنت.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html'))));
});
