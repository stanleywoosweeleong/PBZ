/* Offline-copy (service worker) checks. Not part of the app. Run: node tests/sw.test.js
   Runs sw.js in plain Node with a pretend browser (tests/sw-harness.js): a pretend cache,
   a pretend network that serves the real repo files, and pretend open windows. */
var fs = require('fs'), path = require('path');
var H = require('./sw-harness'), boot = H.boot, u = H.u, SCOPE = H.SCOPE, ROOT = H.ROOT, SRC = H.SRC;
var fails = 0, n = 0;
function check(name, ok){ n++; if (!ok){ fails++; console.log('FAIL ' + name); } }

var INDEX = fs.readFileSync(path.join(ROOT, 'index.html'));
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
  var v2 = newIndex('v2'), icon2 = Buffer.from('new icon bytes');
  w.net.over[u('index.html')] = { body: v2 };
  w.net.over[u('icons/pbz-icon-192.png')] = { body: icon2 };
  await w.check();
  check('update: new index saved', w.cached('index.html').equals(v2));
  check('update: new icon saved with it', w.cached('icons/pbz-icon-192.png').equals(icon2));
  check('update: open window told once', w.msgs.length === 1 && w.msgs[0] === 'updated');

  /* 4. one file fails: nothing of the new version is saved */
  var v3 = newIndex('v3');
  w.net.over[u('index.html')] = { body: v3 };
  w.net.over[u('icons/pbz-icon-192.png')] = { body: Buffer.from('v3 icon') };
  w.net.over[u('og.png')] = { status: 503, body: 'busy' };
  await w.check();
  check('half update: old index kept', w.cached('index.html').equals(v2));
  check('half update: old icon kept', w.cached('icons/pbz-icon-192.png').equals(icon2));
  check('half update: no "updated" message', w.msgs.length === 1);
  delete w.net.over[u('og.png')];
  await w.check();
  check('next check after the failure: whole new version saved', w.cached('index.html').equals(v3) && w.cached('icons/pbz-icon-192.png').toString() === 'v3 icon');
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
  wd.net.over[u('og.png')] = { body: Buffer.from('new og') };
  wd.net.over[u('manifest.webmanifest')] = { status: 500, body: 'err' };
  await wd.check();
  check('daily re-check with a failure: nothing replaced', wd.cached('og.png').equals(fs.readFileSync(path.join(ROOT, 'og.png'))));
  delete wd.net.over[u('manifest.webmanifest')];
  await wd.check();
  check('daily re-check: changed file saved once all came back', wd.cached('og.png').toString() === 'new og');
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

  console.log((n - fails) + '/' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(function(e){ console.error(e); process.exit(1); });
