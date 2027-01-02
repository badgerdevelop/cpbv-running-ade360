"use strict";

const scope = self.registration.scope;
const prefix = `cpbv-shell:${scope}:`;
const cacheName = `${prefix}1.0.0`;
const shell = ["./index.html", "./style.css", "./app.js", "./data.js", "./manifest.webmanifest", "./icon.png"]
  .map((path) => new URL(path, scope).href);
const index = shell[0];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(prefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate" && (url.origin + url.pathname === scope || url.origin + url.pathname === index)) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(cacheName);
      return cache.match(index);
    }));
  } else if (url.href === new URL("./data.js", scope).href) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      let response;
      try { response = await fetch(request, { cache: "no-cache" }); }
      catch { return cache.match(request); }
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })());
  } else if (shell.includes(url.href)) {
    event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(request)) ?? fetch(request)));
  }
});
