/* Tesla Trip Library service worker.
 * Makes the installed home-screen app launch offline, while network-first
 * delivery keeps fresh deployments visible on the next load. Photos are
 * cached as they are viewed; the 240/480/1280 renditions are used by the app.
 */
"use strict";

var VERSION = "ttl-v1";
var SHELL_CACHE = VERSION + "-shell";
var RUNTIME_CACHE = VERSION + "-runtime";
var SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon.svg"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return cache.addAll(SHELL);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== SHELL_CACHE && key !== RUNTIME_CACHE) return caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function put(request, response) {
  if (!response || !response.ok) return response;
  var copy = response.clone();
  caches.open(RUNTIME_CACHE).then(function (cache) { cache.put(request, copy); });
  return response;
}

function offline(request, fallback) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    if (fallback) {
      return caches.match(fallback).then(function (shell) {
        return shell || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
      });
    }
    return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(SHELL_CACHE).then(function (cache) { cache.put("./index.html", copy); });
        }
        return response;
      }).catch(function () { return offline(request, "./index.html"); })
    );
    return;
  }

  // Photos are immutable enough for cache-first; everything else is network-first.
  if (url.pathname.indexOf("/photos/") !== -1) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        if (cached) return cached;
        return fetch(request).then(function (response) { return put(request, response); })
          .catch(function () { return offline(request); });
      })
    );
    return;
  }

  event.respondWith(
    fetch(request).then(function (response) { return put(request, response); })
      .catch(function () { return offline(request); })
  );
});
