'use strict';

// Webook Service Worker — Ice Cyan Edition
// Cache version updated so installed clients replace the previous shell.
const CACHE = 'webook-ice-v3';
const ASSETS = [
  '/Webook/',
  '/Webook/index.html',
  '/Webook/manifest.json',
  '/Webook/css/app.css',
  '/Webook/js/app.js'
];

// Install: cache the application shell. Do not fail installation if an
// optional asset is temporarily unavailable.
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

// Activate: remove older Webook caches and take control of open pages.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith('webook-') && key !== CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Fetch: leave Firebase / Google service requests to the network.
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== 'GET') return;

  if (
    url.hostname.includes('firebase') ||
    url.hostname.includes('googleapis') ||
    url.hostname.includes('gstatic')
  ) {
    return;
  }

  // Only handle same-origin requests. Cross-origin assets are not cached here.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;

      return fetch(request).then(response => {
        // Cache successful same-origin responses for the next visit.
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
