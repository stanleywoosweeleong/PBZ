/* Offline-copy (service worker) checks. Not part of the app. Run: node tests/sw.test.js
   Runs sw.js in plain Node with a pretend browser (tests/sw-harness.js): a pretend cache,
   a pretend network that serves the real repo files, and pretend open windows. */
var fs = require('fs'), path = require('path');
var H = require('./sw-harness'), boot = H.boot, u = H.u, SCOPE = H.SCOPE, ROOT = H.ROOT, SRC = H.SRC;
var fails = 0, n = 0;
function check(name, ok){ n++; if (!ok){ fails++; console.log('FAIL ' + name); } }

var INDEX = fs.readFileSync(path.join(ROOT, 'index.html'));
var PNG_SIG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
function png(tag){ return Buffer.concat([PNG_SIG, Buffer.from(tag)]); }
function newIndex(tag){ return Buffer.from(INDEX.toString('utf8').replace(/<\/html>\s*$/, '<!-- ' + tag + ' -->\n</html>\n')); }
var SHELL_FILES = ['index.html', 'manifest.webmanifest', 'icons/pbz-icon-192.png', 'icons/pbz-icon-512.png',
  'icons/pbz-icon-maskable-512.png', 'icons/pbz-apple-touch-icon.png', 'og.png'];

(async function(){
  /* the shell list in sw.js matches files that really exist */
  var listed = (SRC.match(/var SHELL = \[([\s\S]*?)\];/)[1].match(/"\.\/[^"]+"/g) || []).map(function(s){ return s.slice(3, -1); });
  check('sw.js lists ' + SHELL_FILES.length + ' shell files', listed.length === SHELL_FILES.length - 1);
  SHELL_FILES.forEach(function(f){ check('shell file exists: ' + f, fs.existsSync(path.join(ROOT, f))); });
  check('index.html carries the permanent app marker', INDEX.toString().indexOf('<meta name="app-id" content="woo-pbz-guide">') > 0);

  /* index.html check: new marker, old title marker, and things that are not the app */
  var w0 = boot(), L = function(s){ return w0.ctx.looksLikeApp(Buffer.from(s)); };
  check('real index.html accepted', w0.ctx.looksLikeApp(INDEX));
  check('page with only the app-id marker accepted', L('<html><head><meta name="app-id" content="woo-pbz-guide"><title>New name</title></head></html>'));
  check('older page with only the title accepted', L('<html><head><title>榴莲PBZ催花</title></head></html>\n'));
  check('Wi-Fi login page refused', !L('<html><body>Please sign in to the hotspot</body></html>'));
  check('cut-off download refused', !w0.ctx.looksLikeApp(INDEX.slice(0, INDEX.length - 200)));

  /* 1. first install saves every shell file */
  var w = boot();
  await w.install();
  check('install: every shell file saved', SHELL_FILES.every(function(f){ return !!w.cached(f); }));
  check('install: saved index is the app', w.cached('index.html').equals(INDEX));
  check('install: no "new version" note on a first install', !w.cached('__pending-update'));

  /* 2. offline: the app still opens */
  w.net.offline = true;
  var r = await w.nav('');
  var txt = await r.text();
  check('offline: app opens from the saved copy', txt.indexOf('woo-pbz-guide') > 0);
  var r2 = await w.nav('2026-1215_pbz-guide.html');
  check('offline: unsaved other page shows the offline note', r2.status === 503);
  w.net.offline = false;

  /* 3. a new version: all files downloaded, then saved together, windows told */
  var v2 = newIndex('v2'), icon2 = png('new icon bytes');
  w.net.over[u('index.html')] = { body: v2 };
  w.net.over[u('icons/pbz-icon-192.png')] = { body: icon2 };
  await w.check();
  check('update: new index saved', w.cached('index.html').equals(v2));
  check('update: new icon saved with it', w.cached('icons/pbz-icon-192.png').equals(icon2));
  check('update: open window told once', w.msgs.length === 1 && w.msgs[0] === 'updated');

  /* 4. one file fails: nothing of the new version is saved */
  var v3 = newIndex('v3');
  w.net.over[u('index.html')] = { body: v3 };
  w.net.over[u('icons/pbz-icon-192.png')] = { body: png('v3 icon') };
  w.net.over[u('og.png')] = { status: 503, body: 'busy' };
  await w.check();
  check('half update: old index kept', w.cached('index.html').equals(v2));
  check('half update: old icon kept', w.cached('icons/pbz-icon-192.png').equals(icon2));
  check('half update: no "updated" message', w.msgs.length === 1);
  delete w.net.over[u('og.png')];
  await w.check();
  check('next check after the failure: whole new version saved', w.cached('index.html').equals(v3) && w.cached('icons/pbz-icon-192.png').equals(png('v3 icon')));
  check('next check after the failure: window told', w.msgs.length === 2);

  /* 5. a login page answering with 200 never replaces the app */
  w.net.over[u('index.html')] = { body: '<html><body>Login to Wi-Fi</body></html>' };
  await w.check();
  check('login page: saved app untouched', w.cached('index.html').equals(v3));
  check('login page: no "updated" message', w.msgs.length === 2);
  w.net.over[u('index.html')] = { status: 404, body: 'gone' };
  await w.check();
  check('404: saved app untouched', w.cached('index.html').equals(v3));

  /* 6. a download that hangs is given up */
  var wt = boot(); await wt.install();
  wt.ctx.TIMEOUT_MS = 30;
  wt.net.hang[u('index.html')] = true;
  var t0 = Date.now(); await wt.check();
  check('hanging download given up after the time limit', Date.now() - t0 < 2000);
  check('hanging download: saved app untouched', wt.cached('index.html').equals(INDEX));

  /* 7. first visit with nothing saved: the page shown is saved only if it is the app */
  var wn = boot();
  wn.net.over[u('index.html')] = { body: '<html><body>Login</body></html>' };
  wn.net.over[SCOPE] = { body: '<html><body>Login</body></html>' };
  await wn.nav('');
  check('first visit, login page: not saved', !wn.cached('index.html'));
  delete wn.net.over[u('index.html')]; delete wn.net.over[SCOPE];
  await wn.nav('');
  check('first visit, real app: saved', !!wn.cached('index.html') && wn.cached('index.html').equals(INDEX));

  /* 8. install with no network and nothing saved fails (the browser tries again later) */
  var wo = boot(); wo.net.offline = true;
  var failed = false; try { await wo.install(); } catch (e) { failed = true; }
  check('offline first install fails instead of installing an empty app', failed);

  /* 9. install of a new version leaves a note, and activating tells the window */
  var wa = boot(); await wa.install();
  var wb = boot({ caches: wa.caches }); wb.net.over[u('index.html')] = { body: newIndex('v9') };
  await wb.install();
  check('install of a new version leaves the "new version" note', !!wb.cached('__pending-update'));
  await wb.fire('activate').settled();
  check('activate tells the window and clears the note', wb.msgs.length === 1 && !wb.cached('__pending-update'));

  /* 10. the daily re-check of the other files is all or nothing too */
  var wd = boot(); await wd.install();
  var s = wd.store(); s.e = s.e.filter(function(x){ return x.url !== u('__last-full-check'); });
  wd.net.over[u('og.png')] = { body: png('new og') };
  wd.net.over[u('manifest.webmanifest')] = { status: 500, body: 'err' };
  await wd.check();
  check('daily re-check with a failure: nothing replaced', wd.cached('og.png').equals(fs.readFileSync(path.join(ROOT, 'og.png'))));
  delete wd.net.over[u('manifest.webmanifest')];
  await wd.check();
  check('daily re-check: changed file saved once all came back', wd.cached('og.png').equals(png('new og')));
  check('daily re-check: no "updated" message (index unchanged)', wd.msgs.length === 0);

  /* 11. other files kept at run time are capped */
  var wr = boot(); await wr.install();
  for (var i = 0; i < 35; i++) await wr.get('README.md?v=' + i);
  var extra = wr.store().e.filter(function(x){ return x.url.indexOf('?v=') > 0; });
  check('run-time copies capped at ' + wr.ctx.RUNTIME_MAX + ' (kept ' + extra.length + ')', extra.length === wr.ctx.RUNTIME_MAX);
  check('run-time cap keeps the newest', extra.some(function(x){ return /\?v=34$/.test(x.url); }) && !extra.some(function(x){ return /\?v=0$/.test(x.url); }));
  check('run-time cap never drops the app', SHELL_FILES.every(function(f){ return !!wr.cached(f); }));

  /* 12. another app's caches on the same site are left alone */
  var wc = boot(); await wc.install();
  await wc.caches.open('other-app-cache'); await wc.caches.open('pbzguide-v1');
  await wc.fire('activate').settled();
  var names = await wc.caches.keys();
  check('activate removes only this app\'s old caches', names.indexOf('other-app-cache') >= 0 && names.indexOf('pbzguide-v1') < 0 && names.indexOf('pbzguide-shell') >= 0);

  /* 13. round J: manifest and pictures are checked, not only index.html */
  var vf = boot().ctx.validFile;
  check('real manifest accepted', vf(u('manifest.webmanifest'), fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'))));
  check('manifest that is not JSON refused', !vf(u('manifest.webmanifest'), Buffer.from('<html>Login</html>')));
  check('manifest of another app refused', !vf(u('manifest.webmanifest'), Buffer.from('{"id":"/other/"}')));
  check('real PNG icon accepted', vf(u('icons/pbz-icon-192.png'), fs.readFileSync(path.join(ROOT, 'icons/pbz-icon-192.png'))));
  check('error page served as a PNG refused', !vf(u('og.png'), Buffer.from('<html>502 Bad Gateway</html>')));
  check('empty PNG refused', !vf(u('og.png'), Buffer.alloc(0)));
  var wv = boot(); await wv.install(); wv.msgs.length = 0;
  wv.net.over[u('index.html')] = { body: newIndex('v13') };
  wv.net.over[u('og.png')] = { body: '<html><body>Sign in to Wi-Fi</body></html>' };
  await wv.check();
  check('update with a login page as og.png: nothing saved', wv.cached('index.html').equals(INDEX) && wv.msgs.length === 0);
  wv.net.over[u('og.png')] = { body: png('v13 og') };
  wv.net.over[u('manifest.webmanifest')] = { body: 'not json' };
  await wv.check();
  check('update with a broken manifest: nothing saved', wv.cached('index.html').equals(INDEX) && wv.msgs.length === 0);

  /* 14. round J: index.html is written last; a failed write puts the old files back */
  var wx = boot(); await wx.install();
  wx.caches.putLog.length = 0;
  wx.net.over[u('index.html')] = { body: newIndex('v14') };
  wx.net.over[u('icons/pbz-icon-512.png')] = { body: png('v14 icon') };
  await wx.check();
  var shellPuts = wx.caches.putLog.filter(function(k){ return SHELL_FILES.map(u).indexOf(k) >= 0; });
  check('index.html is the last shell file written', shellPuts[shellPuts.length - 1] === u('index.html') && shellPuts.length === SHELL_FILES.length);
  var icon14 = wx.cached('icons/pbz-icon-512.png'), idx14 = wx.cached('index.html');
  wx.net.over[u('index.html')] = { body: newIndex('v15') };
  wx.net.over[u('icons/pbz-icon-512.png')] = { body: png('v15 icon') };
  wx.caches.failPut[u('og.png')] = true;   /* storage full part-way */
  await wx.check();
  check('failed write: old index.html kept', wx.cached('index.html').equals(idx14));
  check('failed write: icon written before the failure put back', wx.cached('icons/pbz-icon-512.png').equals(icon14));
  check('failed write: no "updated" message', wx.msgs.filter(function(m){ return m === 'updated'; }).length === 1);
  delete wx.caches.failPut[u('og.png')];
  wx.caches.failPut[u('index.html')] = true;   /* even the last write can fail */
  await wx.check();
  check('failed index write: old index and old icon kept', wx.cached('index.html').equals(idx14) && wx.cached('icons/pbz-icon-512.png').equals(icon14));
  delete wx.caches.failPut[u('index.html')];
  await wx.check();
  check('next check after a failed write: new version saved', wx.cached('icons/pbz-icon-512.png').equals(png('v15 icon')) && wx.cached('index.html').equals(newIndex('v15')));

  /* 15. round J: an installing worker and the active worker never update at once */
  var locks = H.makeLocks(), shared = H.makeCaches();
  var oldW = boot({ caches: shared, locks: locks }); await oldW.install();
  var newW = boot({ caches: shared, locks: locks });
  var v16 = newIndex('v16');
  oldW.net.over[u('index.html')] = { body: v16 }; newW.net.over[u('index.html')] = { body: v16 };
  locks.log.maxHeld = 0;
  await Promise.all([oldW.check(), newW.install()]);
  check('install and background update take turns (one at a time)', locks.log.maxHeld === 1 && locks.log.requests >= 3);
  check('after both: one whole new version saved', newW.cached('index.html').equals(v16));
  check('no lock support: still works', !boot().ctx.self.navigator.locks);

  console.log((n - fails) + '/' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(function(e){ console.error(e); process.exit(1); });
