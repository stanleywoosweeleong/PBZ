/* Real-browser checks through Playwright, on a pretend Android phone (Chromium, Pixel)
   and a pretend iPhone (WebKit, the engine of Safari). Not part of the app.
   Runs in the GitHub test run (.github/workflows/test.yml). To run it yourself:
   npm install && npx playwright install chromium webkit && node tests/e2e.js
   (add "chromium" or "webkit" at the end to run one phone only).
   Serves the repo on a local address under /PBZ/, like GitHub Pages, and walks through
   the outside reviewer's phone checklist as far as a headless browser can:
    1 first visit online          2 reopen with no network       3 reopen after closing the browser
    4 an update while the calculator is in use                     5 an update cut off part-way
    6 inputs kept after updating  7 all five languages            8 broken saved data
    9 calculator warnings         10 season planner dates         11 sharing and install steps
    12 the larger-text button (no sideways scrolling on any page)
   What still needs a real phone: the app installed on the home screen in airplane mode,
   the phone's own system text size, the native share sheet and install prompt, and how
   long iPhone Safari keeps saved data. On the iPhone run, "no network" means the server
   stops answering, because WebKit under Playwright refuses every page load in its own offline mode. */
var http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
var pw = require('playwright');
var ROOT = path.join(__dirname, '..');
var fails = 0, n = 0, TAG = '';
function check(name, ok, extra){ n++; name = TAG + name; if (!ok){ fails++; console.log('FAIL ' + name + (extra ? ' :: ' + String(extra).slice(0, 300) : '')); } else console.log('ok   ' + name); }

var TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
var override = {};   /* path -> body, to pretend a new version was published */
var broken = {};     /* path -> true: the connection drops while sending it */
var down = false;    /* true: every connection drops, as if the phone had no signal */
var server = http.createServer(function(req, res){
  var p = decodeURIComponent(req.url.split('?')[0]);
  if (p.indexOf('/PBZ/') !== 0){ res.writeHead(404); return res.end(); }
  var rel = p.slice(5) || 'index.html';
  if (down || broken[rel]){ req.socket.destroy(); return; }
  if (override[rel] !== undefined){ res.writeHead(200, { 'Content-Type': TYPES[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); return res.end(override[rel]); }
  var f = path.join(ROOT, rel);
  if (f.indexOf(ROOT) !== 0 || !fs.existsSync(f) || !fs.statSync(f).isFile()){ res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
});
var HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function version(tag){ return HTML.replace(/<\/html>\s*$/, '<!-- e2e ' + tag + ' -->\n</html>\n'); }
var SHELL = ['index.html', 'manifest.webmanifest', 'icons/pbz-icon-192.png', 'icons/pbz-icon-512.png',
  'icons/pbz-icon-maskable-512.png', 'icons/pbz-apple-touch-icon.png', 'og.png'];

function phone(name){ var d = Object.assign({}, pw.devices[name]); delete d.defaultBrowserType; return d; }
var RUNS = [
  { tag: 'Android ', engine: 'chromium', opts: phone(pw.devices['Pixel 7'] ? 'Pixel 7' : 'Pixel 5'), install: 'Install on Android' },
  { tag: 'iPhone ', engine: 'webkit', opts: phone(pw.devices['iPhone 14'] ? 'iPhone 14' : 'iPhone 13'), install: 'Install on iPhone or iPad' }
];

async function suite(run, BASE){
  TAG = run.tag; override = {}; broken = {}; down = false;
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbz-e2e-'));
  var engine = pw[run.engine];
  var ctx = await engine.launchPersistentContext(dir, run.opts);
  var page = ctx.pages()[0] || await ctx.newPage();
  var errs = []; page.on('pageerror', function(e){ errs.push(e.message); });
  async function typeIn(id, v){ await page.fill('#' + id, v); }
  async function out(){ return page.textContent('#calcOut'); }
  async function tab(t){ await page.click('#nav button[data-tab="' + t + '"]'); }
  async function savedIndexHas(tag){
    return page.evaluate(function(t){ return caches.open('pbzguide-shell').then(function(c){ return c.match('./index.html'); })
      .then(function(r){ return r ? r.text() : ''; }).then(function(s){ return s.indexOf(t) >= 0; }); }, tag);
  }
  /* No network. Chromium: the browser's own offline switch. WebKit under Playwright
     refuses every page load while that switch is on, even one the offline copy would
     answer, so there the server stops answering instead (the same as no signal). */
  async function noNetwork(on){ if (run.engine === 'webkit') down = on; else await ctx.setOffline(on); }
  /* open the app again with the network off; resolves true, or the browser's error */
  async function reopenOffline(){
    await noNetwork(true);
    return page.reload().then(function(){ return true; }, function(e){
      return page.goto(BASE).then(function(){ return true; }, function(e2){ return String(e2.message).split('\n')[0]; });
    });
  }
  async function askForUpdate(){
    var toast = false;
    for (var t = 0; t < 5 && !toast; t++){
      await page.evaluate(function(){ return navigator.serviceWorker.ready.then(function(r){ r.active.postMessage('check'); }); });
      toast = await page.waitForSelector('#toast:not([hidden])', { timeout: 6000 }).then(function(){ return true; }, function(){ return false; });
    }
    return toast;
  }

  /* 1. first visit online: language picker, then the whole app saved for offline */
  await page.goto(BASE);
  check('1 first visit: language picker shown', await page.isVisible('#langpick'));
  await page.click('#langpick [data-lang="en"]');
  await page.evaluate(function(){ return navigator.serviceWorker.ready.then(function(){ return true; }); });
  var allSaved = await page.waitForFunction(function(files){
    return caches.open('pbzguide-shell').then(function(c){ return Promise.all(files.map(function(f){ return c.match('./' + f); })); })
      .then(function(list){ return list.every(Boolean); });
  }, SHELL, { timeout: 30000 }).then(function(){ return true; }, function(){ return false; });
  check('1 first visit: all ' + SHELL.length + ' app files saved for offline', allSaved);

  /* 7. all five languages */
  check('7 language button shows EN', (await page.textContent('#langbtn')) === 'EN');
  var order = [['ms', 'BM'], ['vi', 'VI'], ['km', 'KM'], ['zh', '中文'], ['en', 'EN']];
  for (var i = 0; i < order.length; i++){
    await page.click('#langbtn');
    var lang = await page.getAttribute('html', 'lang');
    var body = await page.textContent('main');
    check('7 switch to ' + order[i][0] + ': button, page language, no "undefined"', (await page.textContent('#langbtn')) === order[i][1] && lang.indexOf(order[i][0]) === 0 && !/undefined|\[object/.test(body), lang);
  }

  /* 9. calculator warnings, including typing mistakes */
  await tab('calc');
  await page.click('.chip[data-g="prod"][data-v="sc25"]');
  await page.click('.chip[data-g="tank"][data-v="200"]');
  await page.click('.chip[data-g="mode"][data-v="ppm"]');
  await typeIn('ppmIn', '400');
  check('9 400 ppm: low warning and no-red-warning note', /Under 500 ppm/.test(await out()) && /not above 1,500 ppm/.test(await out()), await out());
  await typeIn('ppmIn', '1600');
  check('9 1,600 ppm: alarm', /Too strong: this tank is 1,600 ppm/.test(await out()), await out());
  await typeIn('ppmIn', '0.05');
  check('9 0.05 ppm (missing digit): "at least" message, no result of 0', /must be at least 0\.1 ppm/.test(await out()), await out());
  await typeIn('ppmIn', '1200'); await typeIn('treesIn', '12345'); await typeIn('lptIn', '2,5');
  check('9 "2,5" with a comma: asks for a dot', /Use a dot for decimals/.test(await out()), await out());
  await typeIn('lptIn', '10');
  check('9 12,345 trees shown exactly', /12,345 trees need/.test(await out()), await out());
  await typeIn('lptIn', ''); await typeIn('flowLIn', '0.5'); await typeIn('flowSIn', '600');
  check('9 slow bucket test refused', /less than 0\.1 L a minute/.test(await out()), await out());
  await typeIn('flowLIn', ''); await typeIn('flowSIn', ''); await typeIn('lptIn', '10');
  var fontPx = await page.evaluate(function(){
    var min = 99; document.querySelectorAll('#calcOut p, #calcOut li, #calcOut b, #calcOut .src').forEach(function(el){
      if (el.textContent.trim()) min = Math.min(min, parseFloat(getComputedStyle(el).fontSize)); });
    return min; });
  check('9 calculator result text at least 17px', fontPx >= 17, fontPx);

  /* 10. season planner: pick a variety and a date, the step dates appear */
  await tab('steps');
  await page.click('.chip[data-g="pmode"][data-v="spray"]');
  await page.click('.chip[data-g="pvar"][data-v="mk"]');
  await typeIn('pDate', '2027-01-10');
  await page.dispatchEvent('#pDate', 'change');
  var steps = await page.$$eval('#planOut .tl li', function(l){ return l.length; });
  var planTxt = await page.textContent('#planOut');
  check('10 planner lists the step dates', steps >= 5 && /2027/.test(planTxt), steps + ' ' + planTxt.slice(0, 120));

  /* 11. sharing and install steps */
  await tab('safe');
  var shareTxt = await page.inputValue('#shareTxt');
  check('11 share message carries the app link', shareTxt.indexOf('stanleywoosweeleong.github.io/PBZ') >= 0, shareTxt);
  await typeIn('shareTxt', 'Durian PBZ guide test');
  var wa = await page.getAttribute('#shareWa', 'href');
  check('11 WhatsApp link follows the edited message', wa === 'https://wa.me/?text=' + encodeURIComponent('Durian PBZ guide test'), wa);
  var steps11 = await page.evaluate(function(){ return instSteps().t; });
  check('11 install steps are the ones for this phone', steps11 === run.install, steps11);
  if (run.engine === 'webkit'){
    check('11 iPhone: Install button shown (no browser prompt there)', await page.isVisible('#instbtn'));
    await page.click('#instbtn');
    check('11 iPhone: Install opens the Add to Home Screen steps', (await page.textContent('#insth')) === 'Install on iPhone or iPad' && /Add to Home Screen/.test(await page.textContent('#instsheet')));
    await page.click('#instok');
  }

  /* 12. larger text: no page scrolls sideways at the largest size */
  await page.click('#fsbtn'); await page.click('#fsbtn');
  check('12 larger-text button reaches the largest size', await page.evaluate(function(){ return document.documentElement.classList.contains('fs2'); }));
  var wide = [];
  for (var t of ['home', 'steps', 'calc', 'world', 'safe']){
    await tab(t);
    var w = await page.evaluate(function(){
      var W = window.innerWidth, worst = [];
      document.querySelectorAll('main *, header *, #nav *').forEach(function(el){
        var r = el.getBoundingClientRect(); if (r.width && r.right > W + 1) worst.push([r.right, el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').join('.') : '') + ' "' + (el.textContent || '').trim().slice(0, 30) + '"']); });
      worst.sort(function(a, b){ return a[0] - b[0]; });
      return [document.documentElement.scrollWidth, W, worst.slice(0, 3).map(function(x){ return Math.round(x[0]) + ' ' + x[1]; }).join(' ; ')]; });
    if (w[0] > w[1] + 1) wide.push(t + ' ' + w[0] + '>' + w[1] + ' [' + w[2] + ']');
  }
  check('12 largest text: no page wider than the screen', wide.length === 0, wide.join(', '));
  await page.click('#fsbtn');

  /* 2. reopen with no network (airplane mode in the browser) */
  await tab('calc');
  var ctl = await page.evaluate(function(){ return !!navigator.serviceWorker.controller; });
  check('2 the offline copy is in charge of this page', ctl);
  var off2 = await reopenOffline();
  check('2 offline reopen: the app opens in English on the calculator', off2 === true && (await page.textContent('#langbtn')) === 'EN' && await page.isVisible('#tab-calc'), off2);
  if (off2 === true){ await typeIn('ppmIn', '1000');
    check('2 offline: the calculator still works', /mL/.test(await out()) && !/Infinity|NaN/.test(await out()), await out()); }
  await noNetwork(false);
  if (off2 !== true){ await page.goto(BASE); await tab('calc'); }

  /* 4 + 6. a new version arrives while the calculator is in use; inputs survive the reload */
  await typeIn('ppmIn', '1200'); await typeIn('treesIn', '50');
  await page.waitForTimeout(1500);
  override['index.html'] = version('version 2');
  var toast = await askForUpdate();
  check('4 update while calculating: "new version" toast shown', toast);
  check('4 toast leaves the typed numbers alone', (await page.inputValue('#ppmIn')) === '1200' && (await page.inputValue('#treesIn')) === '50');
  if (toast) await page.click('#toastgo');
  await page.waitForLoadState('load');
  check('4 reload shows the new version', await page.evaluate(function(){ return document.documentElement.outerHTML.indexOf('e2e version 2') >= 0; }));
  check('6 after the update: still on the calculator with the same numbers', await page.isVisible('#tab-calc') && (await page.inputValue('#ppmIn')) === '1200' && (await page.inputValue('#treesIn')) === '50');

  /* 5. an update cut off part-way: the connection drops on one file */
  override['index.html'] = version('version 3');
  broken['og.png'] = true;
  await page.evaluate(function(){ return navigator.serviceWorker.ready.then(function(r){ r.active.postMessage('check'); }); });
  await page.waitForTimeout(4000);
  check('5 cut-off update: no toast', !(await page.isVisible('#toast')));
  check('5 cut-off update: saved app is still the whole old version', await savedIndexHas('e2e version 2') && !(await savedIndexHas('e2e version 3')));
  var off5 = await reopenOffline();
  check('5 cut-off update: app still opens offline', off5 === true && await page.isVisible('#nav'), off5);
  await noNetwork(false);
  if (off5 !== true) await page.goto(BASE);
  delete broken['og.png'];
  var toast5 = await askForUpdate();
  check('5 next check with a good connection: new version offered', toast5 && await savedIndexHas('e2e version 3'));

  /* a hotspot login page answering 200 never replaces the saved app */
  override['index.html'] = '<html><body>Please log in to the Wi-Fi</body></html>';
  await page.evaluate(function(){ return navigator.serviceWorker.ready.then(function(r){ r.active.postMessage('check'); }); });
  await page.waitForTimeout(1500);
  check('login page answering 200 never saved', await savedIndexHas('e2e version 3'));
  delete override['index.html'];

  /* 8. broken saved data */
  await page.evaluate(function(){ ['calc', 'ga', 'ready', 'plan', 'fs', 'tab'].forEach(function(k, i){
    localStorage.setItem('pbz.' + k, ['{bad json', 'null', '[1,2', '"x"', '9', 'constructor'][i]); }); });
  await page.reload();
  check('8 broken saved data: app opens on Home in English', await page.isVisible('#nav') && (await page.textContent('#langbtn')) === 'EN' && await page.isVisible('#tab-home'));
  await page.evaluate(function(){ localStorage.setItem('pbz.lang', 'constructor'); });
  await page.reload();
  check('8 saved language "constructor": picker shown', await page.isVisible('#langpick'));
  await page.click('#langpick [data-lang="en"]');
  await tab('calc');
  await page.click('.chip[data-g="prod"][data-v="sc25"]'); await page.click('.chip[data-g="mode"][data-v="ppm"]');
  await typeIn('ppmIn', '1000');

  check('no page errors', errs.length === 0, errs.join(' | '));

  /* 3. close the browser, then open the app again with no network */
  await ctx.close();
  ctx = await engine.launchPersistentContext(dir, run.opts);
  page = ctx.pages()[0] || await ctx.newPage();
  await noNetwork(true);
  var opened = await page.goto(BASE).then(function(){ return true; }, function(e){ return String(e.message).split('\n')[0]; });
  check('3 browser closed and reopened offline: the app opens', opened === true && await page.isVisible('#nav'), opened);
  check('3 reopened: language and typed number remembered', opened === true && (await page.textContent('#langbtn')) === 'EN' && (await page.inputValue('#ppmIn').catch(function(){ return ''; })) === '1000');
  await ctx.close();
}

(async function(){
  await new Promise(function(r){ server.listen(0, '127.0.0.1', r); });
  var BASE = 'http://127.0.0.1:' + server.address().port + '/PBZ/';
  var only = process.argv[2];
  for (var i = 0; i < RUNS.length; i++){
    if (only && RUNS[i].engine !== only) continue;
    try { await suite(RUNS[i], BASE); }
    catch (e){ n++; fails++; console.log('FAIL ' + RUNS[i].tag + 'stopped: ' + String(e && e.stack || e).slice(0, 600)); }
  }
  server.close();
  console.log((n - fails) + '/' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(function(e){ console.error(e); try { server.close(); } catch (x) {} process.exit(1); });
