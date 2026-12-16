/* Pretend browser for running sw.js in plain Node: a pretend Cache Storage, a pretend
   network that serves the real repo files (with overrides), and pretend open windows.
   Used by tests/sw.test.js and tests/ui.test.js. Not part of the app. */
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.join(__dirname, '..');
var SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
var SCOPE = 'https://example.test/PBZ/';
function u(rel){ return new URL(rel, SCOPE).href; }

/* ---- pretend Cache Storage ---- */
function makeCaches(){
  var stores = new Map(), putLog = [], failPut = {};
  function Store(){ this.e = []; }
  function key(r){ return typeof r === 'string' ? new URL(r, SCOPE).href : r.url; }
  Store.prototype.match = function(r){ var k = key(r), hit = this.e.find(function(x){ return x.url === k; });
    return Promise.resolve(hit ? new Response(hit.buf.slice(0), { status: hit.status, headers: hit.headers }) : undefined); };
  Store.prototype.put = function(r, res){ var self = this, k = key(r);
    putLog.push(k);
    if (failPut[k]) return Promise.reject(new Error('QuotaExceededError'));
    return res.arrayBuffer().then(function(buf){
      self.e = self.e.filter(function(x){ return x.url !== k; });
      self.e.push({ url: k, buf: buf, status: res.status, headers: Object.fromEntries(res.headers) }); }); };
  Store.prototype.delete = function(r){ var k = key(r), before = this.e.length;
    this.e = this.e.filter(function(x){ return x.url !== k; }); return Promise.resolve(this.e.length < before); };
  Store.prototype.keys = function(){ return Promise.resolve(this.e.map(function(x){ return { url: x.url }; })); };
  return {
    stores: stores, putLog: putLog, failPut: failPut,
    open: function(name){ if (!stores.has(name)) stores.set(name, new Store()); return Promise.resolve(stores.get(name)); },
    keys: function(){ return Promise.resolve(Array.from(stores.keys())); },
    delete: function(name){ return Promise.resolve(stores.delete(name)); }
  };
}

/* ---- pretend network: serves the repo, with overrides ---- */
function makeNet(){
  var net = { offline: false, over: {}, hang: {}, log: [] };
  net.fetch = function(r, opts){
    var url = typeof r === 'string' ? new URL(r, SCOPE).href : r.url;
    net.log.push(url);
    if (net.offline) return Promise.reject(new TypeError('offline'));
    var bare = url.split(/[?#]/)[0];
    if (net.hang[bare]) return new Promise(function(res, rej){
      if (opts && opts.signal) opts.signal.addEventListener('abort', function(){ rej(new Error('aborted')); });
    });
    var o = net.over[bare], body, status = 200;
    if (o){ status = o.status || 200; body = o.body; }
    else {
      var rel = bare.indexOf(SCOPE) === 0 ? bare.slice(SCOPE.length) || 'index.html' : null;
      var f = rel && path.join(ROOT, rel);
      if (f && fs.existsSync(f) && fs.statSync(f).isFile()) body = fs.readFileSync(f); else { status = 404; body = 'Not found'; }
    }
    var res = new Response(status === 204 ? null : body, { status: status, headers: { 'Content-Type': /\.html$|\/$/.test(bare) ? 'text/html' : 'application/octet-stream' } });
    Object.defineProperty(res, 'type', { value: 'basic' });
    return Promise.resolve(res);
  };
  return net;
}

/* ---- load sw.js into a fresh pretend worker ---- */
function boot(opt){
  opt = opt || {};
  var handlers = {}, msgs = [];
  var caches = opt.caches || makeCaches(), net = opt.net || makeNet();
  var self = {
    navigator: opt.locks ? { locks: opt.locks } : {},
    registration: { scope: SCOPE },
    location: { origin: new URL(SCOPE).origin },
    addEventListener: function(t, f){ handlers[t] = f; },
    skipWaiting: function(){ return Promise.resolve(); },
    clients: { claim: function(){ return Promise.resolve(); },
               matchAll: function(){ var list = [{ postMessage: function(m){ msgs.push(m); } }]; return Promise.resolve(opt.clients ? list.concat(opt.clients()) : list); } }
  };
  var ctx = { self: self, caches: caches, fetch: net.fetch, Response: Response, URL: URL, TextDecoder: TextDecoder,
              AbortController: AbortController, setTimeout: setTimeout, clearTimeout: clearTimeout, console: console };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  function fire(type, extra){
    var waits = [], responded = null;
    var ev = Object.assign({ waitUntil: function(p){ waits.push(p); }, respondWith: function(p){ responded = p; } }, extra || {});
    handlers[type](ev);
    return { waits: waits, responded: responded,
      done: function(){ var seen = 0; function more(){ if (seen === waits.length) return Promise.resolve();
        var batch = waits.slice(seen); seen = waits.length; return Promise.allSettled(batch).then(more); }
        return Promise.resolve(responded).then(function(r){ return more().then(function(){ return r; }); }); },
      settled: function(){ return Promise.allSettled(waits); } };
  }
  return { ctx: ctx, caches: caches, net: net, msgs: msgs, fire: fire,
    store: function(){ return caches.stores.get('pbzguide-shell'); },
    cached: function(rel){ var s = caches.stores.get('pbzguide-shell'), k = u(rel);
      var hit = s && s.e.find(function(x){ return x.url === k; }); return hit ? Buffer.from(hit.buf) : null; },
    install: function(){ var f = fire('install'); return Promise.all(f.waits); },
    check: function(){ return fire('message', { data: 'check' }).settled(); },
    nav: function(rel){ return fire('fetch', { request: { url: u(rel), method: 'GET', mode: 'navigate' } }).done(); },
    get: function(rel){ return fire('fetch', { request: { url: u(rel), method: 'GET', mode: 'no-cors' } }).done(); } };
}

/* ---- pretend Web Locks: requests for the same name run one after another ---- */
function makeLocks(){
  var tails = {}, log = { held: 0, maxHeld: 0, requests: 0 };
  return { log: log, request: function(name, fn){
    log.requests++;
    var prev = tails[name] || Promise.resolve();
    var run = prev.then(function(){ log.held++; log.maxHeld = Math.max(log.maxHeld, log.held);
      return Promise.resolve().then(fn).finally(function(){ log.held--; }); });
    tails[name] = run.catch(function(){});
    return run;
  } };
}

module.exports = { makeLocks: makeLocks, boot: boot, makeCaches: makeCaches, makeNet: makeNet, SCOPE: SCOPE, ROOT: ROOT, SRC: SRC, u: u };
