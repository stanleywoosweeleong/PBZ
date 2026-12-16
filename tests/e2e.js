/* Real-browser checks (headless Chromium through Playwright). Not part of the app.
   Runs in the GitHub test run (.github/workflows/test.yml). To run it yourself:
   npm install && npx playwright install chromium && node tests/e2e.js
   Serves the repo on a local address under /PBZ/, like GitHub Pages, then checks the
   language switch, calculator warnings, opening offline and the update toast. */
var http = require('http'), fs = require('fs'), path = require('path');
var chromium = require('playwright').chromium;
var ROOT = path.join(__dirname, '..');
var fails = 0, n = 0;
function check(name, ok, extra){ n++; if (!ok){ fails++; console.log('FAIL ' + name + (extra ? ' :: ' + String(extra).slice(0, 300) : '')); } else console.log('ok   ' + name); }

var TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
var override = {};   /* path -> body, to pretend a new version was published */
var server = http.createServer(function(req, res){
  var p = decodeURIComponent(req.url.split('?')[0]);
  if (p.indexOf('/PBZ/') !== 0){ res.writeHead(404); return res.end(); }
  var rel = p.slice(5) || 'index.html';
  if (override[rel] !== undefined){ res.writeHead(200, { 'Content-Type': TYPES[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); return res.end(override[rel]); }
  var f = path.join(ROOT, rel);
  if (f.indexOf(ROOT) !== 0 || !fs.existsSync(f) || !fs.statSync(f).isFile()){ res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
});

(async function(){
  await new Promise(function(r){ server.listen(0, '127.0.0.1', r); });
  var BASE = 'http://127.0.0.1:' + server.address().port + '/PBZ/';
  var browser = await chromium.launch();
  var ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  var page = await ctx.newPage();
  var errs = []; page.on('pageerror', function(e){ errs.push(e.message); });

  await page.goto(BASE);
  check('first launch shows the language picker', await page.isVisible('#langpick'));
  await page.click('#langpick [data-lang="en"]');
  check('language button shows EN', (await page.textContent('#langbtn')) === 'EN');
  var order = [['ms', 'BM'], ['vi', 'VI'], ['km', 'KM'], ['zh', '中文'], ['en', 'EN']];
  for (var i = 0; i < order.length; i++){
    await page.click('#langbtn');
    var lang = await page.getAttribute('html', 'lang');
    check('switch to ' + order[i][0] + ': button and page language', (await page.textContent('#langbtn')) === order[i][1] && lang.indexOf(order[i][0]) === 0, lang);
  }

  /* calculator */
  await page.click('#nav button[data-tab="calc"]');
  await page.click('.chip[data-g="prod"][data-v="sc25"]');
  await page.click('.chip[data-g="tank"][data-v="200"]');
  await page.click('.chip[data-g="mode"][data-v="ppm"]');
  async function typeIn(id, v){ await page.fill('#' + id, v); }
  async function out(){ return page.textContent('#calcOut'); }
  await typeIn('ppmIn', '400');
  check('400 ppm: low warning and no-red-warning note', /Under 500 ppm/.test(await out()) && /not above 1,500 ppm/.test(await out()), await out());
  await typeIn('ppmIn', '1600');
  check('1,600 ppm: alarm, no survey line', /Too strong: this tank is 1,600 ppm/.test(await out()) && !/1,816/.test(await out()), await out());
  await typeIn('ppmIn', '2000');
  check('2,000 ppm: survey average line', /It is a survey average, not a second danger line\./.test(await out()), await out());
  await typeIn('ppmIn', '1200'); await typeIn('treesIn', '12345'); await typeIn('lptIn', '10');
  check('12,345 trees shown exactly', /12,345 trees need/.test(await out()), await out());
  await typeIn('lptIn', ''); await typeIn('flowLIn', '0.5'); await typeIn('flowSIn', '600');
  check('slow bucket test refused', /less than 0\.1 L a minute/.test(await out()), await out());
  await typeIn('flowLIn', ''); await typeIn('flowSIn', '');
  var fontPx = await page.evaluate(function(){
    var min = 99; document.querySelectorAll('#calcOut p, #calcOut li, #calcOut b, #calcOut .src').forEach(function(el){
      if (el.textContent.trim()) min = Math.min(min, parseFloat(getComputedStyle(el).fontSize)); });
    return min; });
  check('calculator result text at least 17px', fontPx >= 17, fontPx);

  /* offline: wait for the service worker, then reopen with no network */
  await page.evaluate(function(){ return navigator.serviceWorker.ready.then(function(){ return true; }); });
  await page.waitForFunction(function(){ return caches.open('pbzguide-shell').then(function(c){ return c.match('./index.html'); }).then(function(r){ return !!r; }); }, null, { timeout: 30000 });
  await ctx.setOffline(true);
  await page.reload();
  check('offline reopen: the app opens', (await page.textContent('#langbtn')) === 'EN' && await page.isVisible('#nav'));
  await ctx.setOffline(false);

  /* a new version is published: the open page offers a reload */
  var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  override['index.html'] = html.replace(/<\/html>\s*$/, '<!-- e2e version 2 -->\n</html>\n');
  /* the page's own check (sent when it came back online) may still be running with the old
     file, so ask again a few times rather than racing it */
  await page.waitForTimeout(2000);
  var toast = false;
  for (var t = 0; t < 5 && !toast; t++){
    await page.evaluate(function(){ return navigator.serviceWorker.ready.then(function(r){ r.active.postMessage('check'); }); });
    toast = await page.waitForSelector('#toast:not([hidden])', { timeout: 6000 }).then(function(){ return true; }, function(){ return false; });
  }
  check('new version: "new version" toast shown', toast);
  await page.click('#toastgo');
  await page.waitForLoadState('load');
  var hasNew = await page.evaluate(function(){ return document.documentElement.outerHTML.indexOf('e2e version 2') >= 0; });
  check('new version: reload shows it', hasNew);

  /* a hotspot login page answering 200 never replaces the saved app */
  override['index.html'] = '<html><body>Please log in to the Wi-Fi</body></html>';
  await page.evaluate(function(){ return navigator.serviceWorker.ready.then(function(r){ r.active.postMessage('check'); }); });
  await page.waitForTimeout(1500);
  await ctx.setOffline(true);
  await page.reload();
  check('login page never saved: offline app still opens', await page.isVisible('#nav'));
  await ctx.setOffline(false);

  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close(); server.close();
  console.log((n - fails) + '/' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(function(e){ console.error(e); try { server.close(); } catch (x) {} process.exit(1); });
