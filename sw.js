/* Self-updating service worker.

   No version number to bump. The app opens instantly from the cache, then the
   page sends "check": index.html is re-fetched, and if it came back different
   every shell file is downloaded and checked first. Only then are they saved,
   index.html last. Cache Storage has no real transactions, so this is careful
   rather than atomic: if a write fails, the files already written are put back
   to their old copies where possible and the old index.html stays, so the app
   still opens. Only one update runs at a time, also across an installing and an
   active worker (Web Locks, where the browser has it). Every open window is then
   sent "updated" so it can show its "new version" toast. */
"use strict";

var CACHE_PREFIX = "pbzguide-";        /* unique to THIS app — see activate */
var CACHE = "pbzguide-shell";          /* fixed name; never changes between deploys */
var INDEX = "./index.html";

var SHELL = [
  INDEX,
  "./manifest.webmanifest",
  "./icons/pbz-icon-192.png",
  "./icons/pbz-icon-512.png",
  "./icons/pbz-icon-maskable-512.png",
  "./icons/pbz-apple-touch-icon.png",
  "./og.png"
];

/* Only this app's own folder and own cache: several apps share the
   stanleywoosweeleong.github.io origin, and a plain cache lookup would search all of them. */
var SCOPE = self.registration.scope;
function abs(u){ return new URL(u, SCOPE).href; }
var INDEX_URL = abs(INDEX);
var SHELL_URLS = SHELL.map(abs);
function fromCache(req){ return caches.open(CACHE).then(function(c){ return c.match(req); }); }

function sameBytes(a, b){
  if (a.byteLength !== b.byteLength) return false;
  var x = new Uint8Array(a), y = new Uint8Array(b);
  for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/* A good index.html carries the app's permanent marker (or, in copies made
   before the marker existed, the app's title) and ends with </html>. A cut-off
   download, or a 200 page from a hotspot or Wi-Fi login screen, does neither,
   so it is never saved in place of the app. The marker never changes, so the
   title can. */
var APP_ID = '<meta name="app-id" content="woo-pbz-guide">';
var APP_TITLE = "榴莲PBZ催花";
function looksLikeApp(buf){
  try {
    var t = new TextDecoder("utf-8").decode(buf);
    return (t.indexOf(APP_ID) >= 0 || t.indexOf(APP_TITLE) >= 0) && /<\/html>\s*$/i.test(t);
  } catch (err) { return false; }
}

/* Light checks that a downloaded shell file is what it says it is, so a login
   page or error page answering with 200 is never saved as the manifest or an
   icon: the manifest must be JSON with this app's id, a PNG must start with the
   PNG signature, index.html must look like the app (above). */
var MANIFEST_ID = "/PBZ/";
var PNG_SIG = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
function validFile(url, buf){
  var bare = url.split(/[?#]/)[0];
  if (bare === INDEX_URL) return looksLikeApp(buf);
  if (/\.webmanifest$/.test(bare)){
    try { var m = JSON.parse(new TextDecoder("utf-8").decode(buf)); return !!m && m.id === MANIFEST_ID; }
    catch (err) { return false; }
  }
  if (/\.png$/i.test(bare)){
    var b = new Uint8Array(buf);
    if (b.length <= PNG_SIG.length) return false;
    for (var i = 0; i < PNG_SIG.length; i++) if (b[i] !== PNG_SIG[i]) return false;
    return true;
  }
  return true;
}

/* Download one file past the HTTP cache. Resolves {url, buf, type}, or null on
   any error, a non-200 answer, or a file that fails validFile().
   Nothing is saved here. On a weak orchard signal a download can hang: after
   TIMEOUT_MS it is given up (browsers without AbortController just wait). */
var TIMEOUT_MS = 60000;
function download(url){
  var ctl = (typeof AbortController === "function") ? new AbortController() : null;
  var timer = ctl ? setTimeout(function(){ ctl.abort(); }, TIMEOUT_MS) : 0;
  var opts = ctl ? { cache: "no-cache", signal: ctl.signal } : { cache: "no-cache" };
  return fetch(url, opts).then(function(res){
    if (!res || res.status !== 200) return null;
    return res.arrayBuffer().then(function(buf){
      if (!validFile(abs(url), buf)) return null;
      return { url: abs(url), buf: buf, type: res.headers.get("Content-Type") || "" };
    });
  }).catch(function(){ return null; }).then(function(x){ clearTimeout(timer); return x; });
}
/* Download every file; resolves the list only if all of them came back good. */
function downloadAll(urls){
  return Promise.all(urls.map(download)).then(function(list){
    return list.every(Boolean) ? list : null;
  });
}
/* The one way any app shell file is written to the cache. Every file is
   checked again here, so no path (install, update, first visit) can save a bad
   one. The other files are written first, one by one, and index.html last, so
   index.html is only replaced once everything it needs is in place. If a write
   fails (storage full, say), the files already written get their old copies
   back where possible (best effort, not a transaction) and index.html is not
   touched. Resolves true or false. */
function asResponse(it){
  return new Response(it.buf, { status: 200, headers: it.type ? { "Content-Type": it.type } : {} });
}
function save(items){
  for (var i = 0; i < items.length; i++)
    if (!validFile(items[i].url, items[i].buf)) return Promise.resolve(false);
  var ordered = items.filter(function(it){ return it.url !== INDEX_URL; })
    .concat(items.filter(function(it){ return it.url === INDEX_URL; }));
  return caches.open(CACHE).then(function(c){
    var old = [], done = [];
    /* keep the old copies first, for putting back */
    return ordered.reduce(function(p, it){
      return p.then(function(){ return c.match(it.url); }).then(function(r){
          return r ? r.arrayBuffer().then(function(buf){ return { url: it.url, buf: buf, type: r.headers.get("Content-Type") || "" }; }) : null;
        }).then(function(o){ old.push(o); });
    }, Promise.resolve()).then(function(){
      return ordered.reduce(function(p, it){
        return p.then(function(){ return c.put(it.url, asResponse(it)); }).then(function(){ done.push(it); });
      }, Promise.resolve());
    }).then(function(){ return true; }, function(){
      return Promise.all(done.map(function(it){
        var o = old[ordered.indexOf(it)];
        return (o ? c.put(o.url, asResponse(o)) : c.delete(it.url)).catch(function(){});
      })).then(function(){ return false; });
    });
  }).catch(function(){ return false; });
}

/* Only one update at a time. A new worker installing and the active worker
   answering "check" could otherwise write the same cache at once; Web Locks
   (one lock for this app, shared by every worker of the origin) makes the second
   wait for the first. Browsers without Web Locks run as before. Only taken at the
   top (install, "check", first-visit save), never inside another locked call. */
function locked(fn){
  var L = self.navigator && self.navigator.locks;
  if (L && typeof L.request === "function") return L.request("pbzguide-update", function(){ return fn(); });
  return fn();
}
function cachedBuf(url){
  return fromCache(url).then(function(r){ return r ? r.arrayBuffer() : null; }).catch(function(){ return null; });
}

var OTHERS = SHELL_URLS.filter(function(u){ return u !== INDEX_URL; });

/* When the other files were last all re-checked, kept as a tiny entry in our
   own cache (a service worker has no localStorage). Icons, the manifest and
   og.png can change without index.html changing, so they are re-checked about
   once a day as well. */
var DAY = 24 * 60 * 60 * 1000;
var STAMP = abs("./__last-full-check");
function lastFull(){
  return fromCache(STAMP).then(function(r){ return r ? r.text().then(Number) : 0; }).catch(function(){ return 0; });
}
function markFull(ok){
  return caches.open(CACHE).then(function(c){
    return ok ? c.put(STAMP, new Response(String(Date.now()))) : c.delete(STAMP);
  }).catch(function(){});
}

/* An install that brought a new index.html leaves this marker, so that once
   the new worker is active it can still tell open windows to offer a reload
   (the worker may be stopped between install and activate, so it is kept in
   the cache, not in a variable). */
var PENDING = abs("./__pending-update");
function setPending(){
  return caches.open(CACHE).then(function(c){ return c.put(PENDING, new Response("1")); }).catch(function(){});
}
function takePending(){
  return caches.open(CACHE).then(function(c){
    return c.match(PENDING).then(function(hit){ return hit ? c.delete(PENDING).then(function(){ return true; }) : false; });
  }).catch(function(){ return false; });
}
function tellWindows(){
  return self.clients.matchAll({ type: "window" }).then(function(list){
    list.forEach(function(c){ c.postMessage("updated"); });
  });
}

/* Bring the saved app up to date, all or nothing.
   Resolves "changed" (a new version was saved), "same" (no new version) or
   "fail" (nothing new could be saved; the saved copy stays as it was).
   If index.html changed but any other shell file failed, nothing is saved and
   the next check tries again, so a new index.html is only saved together with
   its files (see save() for what happens if writing itself fails).
   With no saved app at all, a good index.html is saved on its own so the app
   still opens offline. */
function update(){
  return download(INDEX).then(function(ix){
    if (!ix) return "fail";
    return cachedBuf(INDEX_URL).then(function(old){
      var changed = !!old && !sameBytes(old, ix.buf);
      if (old && !changed){
        return lastFull().then(function(t){
          if (Date.now() - t <= DAY) return fillMissing().then(function(){ return "same"; });
          return downloadAll(OTHERS).then(function(o){
            if (!o) return markFull(false).then(function(){ return "same"; });
            return save(o).then(markFull).then(function(){ return "same"; });
          });
        });
      }
      return downloadAll(OTHERS).then(function(o){
        if (o) return save([ix].concat(o)).then(function(ok){
          return markFull(ok).then(function(){ return ok ? (changed ? "changed" : "same") : "fail"; });
        });
        if (old) return markFull(false).then(function(){ return "fail"; });
        return save([ix]).then(function(ok){ return markFull(false).then(function(){ return ok ? "same" : "fail"; }); });
      });
    });
  });
}
/* only shell files missing from the cache (e.g. after an install that lost one) */
function fillMissing(){
  return caches.open(CACHE).then(function(c){
    return Promise.all(OTHERS.map(function(u){
      return c.match(u).then(function(hit){ return hit ? null : download(u).then(function(x){ return x ? save([x]) : null; }); });
    }));
  });
}

/* Other pages and files fetched at run time are kept too, but only the newest
   RUNTIME_MAX of them, so the cache can't grow without end (every ?query is a
   separate entry). */
var RUNTIME_MAX = 20;
var KEEP = SHELL_URLS.concat([STAMP, PENDING]);
function trim(c){
  return c.keys().then(function(keys){
    var extra = keys.filter(function(k){ return KEEP.indexOf(k.url) < 0; });
    var drop = extra.slice(0, Math.max(0, extra.length - RUNTIME_MAX));
    return Promise.all(drop.map(function(k){ return c.delete(k); }));
  });
}
/* store a run-time copy and keep the event alive until it is written */
function keep(e, key, res){
  e.waitUntil(caches.open(CACHE).then(function(c){
    return c.put(key, res).then(function(){ return trim(c); });
  }).catch(function(){}));
}

/* Small page shown when another page of this folder is opened offline and
   was never saved, instead of silently showing the app in its place. */
function offlinePage(){
  var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Offline</title></head><body style="font:20px/1.5 system-ui,sans-serif;background:#FBF8F1;color:#161616;padding:1.5rem;max-width:32rem;margin:auto">' +
    '<p><b>这个页面没有存在手机里，要上网才能打开。</b></p>' +
    '<p><b>This page isn’t saved on this phone. Connect to the internet to open it.</b></p>' +
    '<p><b>Halaman ini tidak disimpan dalam telefon ini. Sambung ke internet untuk membukanya.</b></p>' +
    '<p><a href="./" style="color:#3D6B1F">榴莲PBZ催花 · PBZ Durian Flowering · Pembungaan Durian PBZ</a></p></body></html>';
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/* install: the app itself must be in the cache before this worker is allowed
   to take over; if index.html can't be fetched and none is saved, installing
   fails and the browser simply tries again on the next visit. Safe to take over
   at once because the cache name is stable. */
self.addEventListener("install", function(e){
  e.waitUntil(
    locked(update).then(function(st){
      if (st === "changed") return setPending();
      return fromCache(INDEX_URL).then(function(hit){ if (!hit) throw new Error("index.html not cached"); });
    }).then(function(){ return self.skipWaiting(); })
  );
});

/* activate: delete only THIS app's other caches (e.g. old versioned ones).
   Cache Storage is shared by the whole origin — on <user>.github.io that is
   every project page — so never delete caches without our prefix. */
self.addEventListener("activate", function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        return (k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE) ? caches.delete(k) : null;
      }));
    }).then(function(){ return self.clients.claim(); })
      .then(takePending).then(function(had){ if (had) return tellWindows(); })
  );
});

/* fetch:
   - the app's own page → the cached app, instantly; network only if nothing is
     cached, and then saved only through save(), which checks it is the app
   - other pages in this folder → network, then a saved copy, then an offline note
   - other same-origin files → cache first, then network (newest 20 kept)
   - cross-origin → left alone (API calls etc. are the page's business)
   Freshness is handled by the "check" message, not here. */
self.addEventListener("fetch", function(e){
  var req = e.request;
  if (req.method !== "GET") return;
  var url; try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (req.url.indexOf(SCOPE) !== 0) return;
  var bare = req.url.split(/[?#]/)[0];
  var appPage = (bare === SCOPE || bare === INDEX_URL);

  if (req.mode === "navigate" && !appPage){
    e.respondWith(
      fetch(req).then(function(res){
        if (res && res.ok && res.type === "basic") keep(e, bare, res.clone());
        return res;
      }).catch(function(){
        return fromCache(bare).then(function(hit){ return hit || offlinePage(); });
      })
    );
    return;
  }
  if (req.mode === "navigate"){
    e.respondWith(
      fromCache(INDEX_URL).then(function(hit){
        if (hit) return hit;
        return fetch(req).then(function(res){
          if (res && res.status === 200)
            e.waitUntil(res.clone().arrayBuffer().then(function(buf){
              return locked(function(){ return save([{ url: INDEX_URL, buf: buf, type: res.headers.get("Content-Type") || "" }]); });
            }).catch(function(){}));
          return res;
        }).catch(offlinePage);
      })
    );
    return;
  }
  e.respondWith(
    fromCache(req).then(function(hit){
      if (hit) return hit;
      return fetch(req).then(function(res){
        if (res && res.status === 200 && res.type === "basic" && SHELL_URLS.indexOf(bare) < 0) keep(e, req, res.clone());
        return res;
      });
    })
  );
});

/* "check" from a page: see update(). Several open windows can ask at once;
   they all share one run. */
var running = null;
function check(){
  return locked(update).then(function(st){ if (st === "changed") return tellWindows(); });
}
self.addEventListener("message", function(e){
  if (e.data !== "check") return;
  if (!running){
    running = check().then(function(){ running = null; }, function(){ running = null; });
  }
  e.waitUntil(running);
});
