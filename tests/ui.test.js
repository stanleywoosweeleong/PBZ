/* Page checks in a simulated browser (jsdom): the real index.html runs, and the test taps
   buttons and types into boxes the way a farmer would. Also runs the real sw.js beside it
   (tests/sw-harness.js) for the update toast and opening the app offline.
   Not part of the app. Needs jsdom (npm install). Run: node tests/ui.test.js */
var fs = require('fs'), path = require('path');
var JSDOM = require('jsdom').JSDOM;
var H = require('./sw-harness');
var HTML = fs.readFileSync(path.join(H.ROOT, 'index.html'), 'utf8');
var fails = 0, n = 0;
function check(name, ok, extra){ n++; if (!ok){ fails++; console.log('FAIL ' + name + (extra ? ' :: ' + String(extra).slice(0, 300) : '')); } }
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

function open(opt){
  opt = opt || {};
  var errs = [];
  var dom = new JSDOM(opt.html || HTML, { runScripts: 'dangerously', url: H.SCOPE, pretendToBeVisual: true,
    beforeParse: function(w){
      w.onerror = function(m){ errs.push(String(m)); };
      w.scrollTo = function(){};
      w.HTMLElement.prototype.scrollIntoView = function(){};
      if (opt.store) Object.keys(opt.store).forEach(function(k){ w.localStorage.setItem('pbz.' + k, opt.store[k]); });
      if (opt.sw) Object.defineProperty(w.navigator, 'serviceWorker', { value: opt.sw(w), configurable: true });
    } });
  var w = dom.window, d = w.document;
  function $(s){ return d.querySelector(s); }
  return { w: w, d: d, $: $, errs: errs,
    tap: function(sel){ var el = $(sel); if (!el) throw new Error('no element ' + sel); el.click(); },
    chip: function(g, v){ var el = $('.chip[data-g="' + g + '"][data-v="' + v + '"]'); if (!el) throw new Error('no chip ' + g + '=' + v); el.click(); },
    type: function(id, val){ var el = d.getElementById(id); if (!el) throw new Error('no box ' + id); el.value = val; el.dispatchEvent(new w.Event('input', { bubbles: true })); },
    text: function(sel){ var el = $(sel); return el ? el.textContent : ''; },
    tab: function(t){ $('#nav button[data-tab="' + t + '"]').click(); } };
}

(async function(){
  /* ---------- first launch and language switch ---------- */
  var p = open();
  check('first launch shows the language picker', !p.$('#langpick').hidden);
  p.tap('#langpick [data-lang="en"]');
  check('picking English closes the picker', p.$('#langpick').hidden);
  check('language button shows the current language (EN)', p.text('#langbtn') === 'EN');
  check('page language is English', p.d.documentElement.lang === 'en');
  var seen = {};
  [['ms','BM'], ['vi','VI'], ['km','KM'], ['zh','中文'], ['en','EN']].forEach(function(x){
    p.tap('#langbtn');
    var body = ['header', 'main', '#nav'].map(function(q){ return p.text(q); }).join(' ');
    check('switch to ' + x[0] + ': button shows ' + x[1], p.text('#langbtn') === x[1], p.text('#langbtn'));
    check('switch to ' + x[0] + ': page language set', p.d.documentElement.lang.indexOf(x[0]) === 0, p.d.documentElement.lang);
    check('switch to ' + x[0] + ': no "undefined" on the page', !/undefined|\[object/.test(body));
    seen[x[0]] = p.text('#apptitle');
  });
  check('title changes with the language', seen.zh !== seen.en && seen.vi !== seen.en && seen.km !== seen.en);
  check('chosen language remembered', p.w.localStorage.getItem('pbz.lang') === 'en');
  var p2 = open({ store: { lang: 'vi' } });
  check('reopening keeps the language and skips the picker', p2.$('#langpick').hidden && p2.text('#langbtn') === 'VI');
  var navIcons = p.d.querySelectorAll('#nav button svg').length;
  check('nav buttons carry icons', navIcons >= 5, navIcons);

  /* ---------- PBZ calculator, typed the way a farmer would ---------- */
  var c = open({ store: { lang: 'en' } });
  c.tab('calc');
  function out(){ return c.text('#calcOut'); }
  function stop(){ return !!c.$('#calcOut .stop'); }
  check('calculator starts with every box blank', ['ppmIn','treesIn','lptIn','flowLIn','flowSIn','tsecIn','canIn'].every(function(id){ var e = c.d.getElementById(id); return !e || e.value === ''; }));
  check('no dropdowns anywhere', c.d.querySelectorAll('select').length === 0);
  c.chip('prod', 'sc25'); c.chip('tank', '200'); c.chip('mode', 'ppm');
  c.type('ppmIn', '400');
  check('400 ppm: "under 500 ppm" warning', out().indexOf('Under 500 ppm') >= 0, out());
  check('400 ppm: no-red-warning note', out().indexOf('No red warning only means the strength is not above 1,500 ppm') >= 0, out());
  check('400 ppm: 200 L tank needs 320 mL', /320 mL/.test(out()), out());
  c.type('ppmIn', '1200');
  check('1,200 ppm: no alarm, no low warning', out().indexOf('Too strong') < 0 && out().indexOf('Under 500') < 0, out());
  c.type('ppmIn', '1600');
  check('1,600 ppm: alarm shown', out().indexOf('Too strong: this tank is 1,600 ppm') >= 0, out());
  check('1,600 ppm: alarm is a red card', stop());
  check('1,600 ppm: no "no red warning" note', out().indexOf('No red warning') < 0);
  check('1,600 ppm: survey line not shown', out().indexOf('1,816') < 0);
  c.type('ppmIn', '2000');
  check('2,000 ppm: survey line as an average, not a danger line', out().indexOf('It is a survey average, not a second danger line.') >= 0, out());
  c.type('ppmIn', '1200');
  c.type('treesIn', '12345'); c.type('lptIn', '10');
  check('12,345 trees shown exactly', out().indexOf('12,345 trees need') >= 0, out());
  check('12,345 trees: not rounded to 12,350', out().indexOf('12,350') < 0);
  c.type('lptIn', '');
  c.type('flowLIn', '0.5'); c.type('flowSIn', '600');
  check('slow bucket test refused', stop() && out().indexOf('less than 0.1 L a minute') >= 0, out());
  c.type('flowLIn', '10'); c.type('flowSIn', '5'); c.type('tsecIn', '180');
  check('bucket timing giving 360 L a tree refused', stop() && /200 L/.test(out()), out());
  c.type('tsecIn', '60');
  check('bucket timing 2 L/s x 60 s = 120 L a tree accepted', !stop() && /120 L/.test(out()), out());
  c.type('flowLIn', ''); c.type('flowSIn', ''); c.type('tsecIn', ''); c.type('lptIn', '10');
  check('result again with the test boxes cleared', !stop() && out().indexOf('12,345 trees need') >= 0, out());

  /* overflow: numbers too big or small to work out */
  c.chip('prod', 'sc25'); c.chip('mode', 'ppm');
  c.type('treesIn', '100000'); c.type('lptIn', '200'); c.type('ppmIn', '1' + new Array(308).join('0'));
  check('overflow: plain message, no Infinity or NaN shown', stop() && out().indexOf('too big or too small to work out') >= 0 && !/Infinity|NaN/.test(out()), out());
  c.type('treesIn', '12345'); c.type('lptIn', '10');
  /* practical minimums: a missing digit gets a plain message, never a result of 0 */
  c.type('ppmIn', '0.05');
  check('0.05 ppm: "at least" message', stop() && out().indexOf('“Strength” must be at least 0.1 ppm') >= 0, out());
  c.type('ppmIn', '1200'); c.type('lptIn', '0.05');
  check('0.05 L a tree: "at least" message', stop() && out().indexOf('must be at least 0.1 L') >= 0, out());
  c.type('lptIn', '10');
  c.chip('prod', 'other'); c.chip('form', 'liquid'); c.chip('lu', 'wv');
  c.type('pctIn', '0.' + new Array(301).join('0') + '1');
  check('tiny label strength: "at least" message', stop() && out().indexOf('“Strength on the label” must be at least 0.01') >= 0 && !/Infinity|NaN/.test(out()), out());

  /* too much product: grams vs mL wording */
  c.chip('prod', 'p10'); c.chip('mode', 'ml'); c.chip('tank', '16'); c.chip('amtU', 'g');
  c.type('amtIn', '30000');
  check('powder over the tank: says "weighs more", in grams', stop() && out().indexOf('weighs more than all the water in the tank') >= 0 && out().indexOf('Check the grams') >= 0, out());
  c.chip('prod', 'sc25'); c.chip('amtU', 'ml');
  c.type('amtIn', '30000');
  check('liquid over the tank: says "more product", in mL', stop() && out().indexOf('more product than the water in the whole tank') >= 0, out());
  check('no errors in the calculator', c.errs.length === 0, c.errs);

  /* ---------- GA3 mixer ---------- */
  function gout(){ return c.text('#gaOut'); }
  c.chip('gform', 'powder'); c.chip('gtank', '16'); c.chip('gmode', 'ppm');
  c.type('gpctIn', '10'); c.type('gppmIn', '10');
  check('GA3 10 ppm: no alarm, note says not above 15 ppm', gout().indexOf('Too strong') < 0 && gout().indexOf('not above 15 ppm') >= 0, gout());
  c.type('gppmIn', '20');
  check('GA3 20 ppm: alarm', gout().indexOf('Too strong: this tank is 20 ppm GA3') >= 0, gout());

  /* ---------- readiness check ---------- */
  c.tab('steps');
  var boxes = c.d.querySelectorAll('.chk[data-rd]');
  check('readiness list has boxes', boxes.length >= 5, boxes.length);
  check('readiness empty state', c.text('#readyOut').indexOf('this says the checks are done') >= 0, c.text('#readyOut'));
  boxes[0].click();
  check('one box ticked: not ready yet', c.text('#readyOut').indexOf('Not ready yet') >= 0);
  Array.prototype.slice.call(boxes, 1).forEach(function(b){ b.click(); });
  var rd = c.text('#readyOut');
  check('all ticked: "All checks done" and read the label', rd.indexOf('All checks done') >= 0 && rd.indexOf('Read your product’s label before you spray') >= 0, rd);
  check('never says "Ready to spray"', rd.indexOf('Ready to spray') < 0);

  /* ---------- saved names that are built-in words ("constructor") ---------- */
  var k = open({ store: { lang: 'constructor', tab: 'calc', calc: '{"prod":"constructor","ppm":"1000","tank":"20"}', plan: '{"v":"constructor","date":"2026-12-01"}' } });
  check('saved language "constructor": picker shown, no errors', !k.$('#langpick').hidden && k.errs.length === 0, k.errs);
  check('saved product "constructor": no result, no errors', k.text('#calcOut').indexOf('NaN') < 0 && k.errs.length === 0, k.text('#calcOut'));
  k.tab('steps');
  check('saved variety "constructor": planner opens without errors', k.errs.length === 0, k.errs);

  /* ---------- saved data that is broken still opens ---------- */
  ['zh', 'en', 'ms', 'vi', 'km'].forEach(function(l){
    var b = open({ store: { lang: l, tab: 'calc', calc: '{bad json', ga: 'null', ready: '[1,2', plan: '"x"', fs: '9' } });
    check('broken saved data, ' + l + ': opens without errors', b.errs.length === 0 && !!b.$('#calcOut'), b.errs);
  });

  /* ---------- update toast and opening offline, with the real sw.js ---------- */
  var page = null, pageSW = null;
  var worker = H.boot({ clients: function(){ return page ? [{ postMessage: function(m){ pageSW.emit(m); } }] : []; } });
  await worker.install();
  function fakeSW(w){
    var hs = [];
    pageSW = { addEventListener: function(t, f){ if (t === 'message') hs.push(f); },
      emit: function(m){ hs.forEach(function(f){ f({ data: m }); }); },
      register: function(){ return Promise.resolve({}); },
      ready: Promise.resolve({ active: { postMessage: function(m){ worker.fire('message', { data: m }); } } }) };
    return pageSW;
  }
  var v2 = HTML.replace(/<\/html>\s*$/, '<!-- version 2 -->\n</html>\n');
  worker.net.over[H.u('index.html')] = { body: v2 };
  page = open({ store: { lang: 'en' }, sw: fakeSW });
  for (var i = 0; i < 100 && page.$('#toast').hidden; i++) await sleep(20);
  check('new version: the page shows the "new version" toast', !page.$('#toast').hidden);
  check('new version: toast text', page.text('#toastmsg') === 'A new version is ready.', page.text('#toastmsg'));
  worker.net.offline = true;
  var res = await worker.nav('');
  var saved = await res.text();
  check('offline reopen: the saved app is the new version', saved.indexOf('<!-- version 2 -->') > 0);
  var off = open({ html: saved, store: { lang: 'en', tab: 'calc' } });
  check('offline reopen: app runs and shows the calculator', off.errs.length === 0 && !!off.$('#calcOut') && off.text('#langbtn') === 'EN', off.errs);

  console.log((n - fails) + '/' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(function(e){ console.error(e); process.exit(1); });
