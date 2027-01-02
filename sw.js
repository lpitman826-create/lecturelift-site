/* LectureLift service worker: lets the app open offline.
   Bump CACHE when you upload a new index.html so people get the update. */
var CACHE = 'lecturelift-v151';
var FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './cy.js', './fonts/jakarta-latin.woff2', './fonts/jakarta-latin-ext.woff2'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* v149: session reminders. The "push" function sends {title, body, url}; a tap opens the planner. */
self.addEventListener('push', function (e) {
  var m = {};
  try { m = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(m.title || 'LectureLift', { body: m.body || '', icon: './icon-192.png', tag: 'll-session', renotify: true, data: { url: m.url || '/#planner' } }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var to = new URL((e.notification.data || {}).url || '/#planner', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(function (open) {
    return open.length ? open[0].focus() : self.clients.openWindow(to);
  }));
});

/* Network first (so updates show up), cache as the fallback. Same-origin GETs only.
   On a slow signal we do not wait for ever: after 4 seconds a saved copy is used if there is one, and the network answer still refreshes the cache. */
function saved(req) {
  return caches.match(req, { ignoreSearch: true }).then(function (hit) {
    if (hit || req.mode !== 'navigate') { return hit || null; }
    /* a page that was never opened with a signal: the app has the same things under #club, #captain and #cancel (v140), and the planner is the next best thing to the rugby page (v147) */
    var p = new URL(req.url).pathname;
    if (/^\/club\//.test(p)) { return Response.redirect('/#club'); }
    if (/^\/captain\//.test(p)) { return Response.redirect('/#captain'); }
    if (/^\/cancel\//.test(p)) { return Response.redirect('/#cancel'); }
    if (/^\/rugby-gym-programme\//.test(p)) { return Response.redirect('/#planner'); }
    return caches.match('./index.html');
  });
}
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) { return; }
  /* the visit count is fetched fresh with a new address each time: never keep copies of it */
  if (/\/stats\.json$/.test(url.pathname)) { return; }
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () {
      saved(req).then(function (hit) { if (hit && !done) { done = true; resolve(hit); } });
    }, 4000);
    fetch(req).then(function (res) {
      clearTimeout(timer);
      if (res && res.ok) {
        /* a page is kept under its plain address, so nothing after the ? is stored, such as the private key in a link from one of our emails (v144) */
        var copy = res.clone(), at = req.mode === 'navigate' ? url.origin + url.pathname : req;
        caches.open(CACHE).then(function (c) { c.put(at, copy); });
      }
      if (!done) { done = true; resolve(res); }
    }).catch(function () {
      clearTimeout(timer);
      if (done) { return; }
      /* offline: the saved copy, or the app itself for a page; anything else fails cleanly */
      saved(req).then(function (hit) { done = true; resolve(hit || Response.error()); });
    });
  }));
});
