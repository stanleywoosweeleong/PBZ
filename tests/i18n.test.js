/* Translation checks. Not part of the app. Run: node tests/i18n.test.js
   Vietnamese and Khmer are word lists keyed by the exact English text. If an English sentence is
   edited and its key isn't, the app quietly shows English there. This finds every English string
   written in X('中文','English','Malay'), T(...) or TF(...) and checks both lists have it. */
var fs = require('fs'), path = require('path'), vm = require('vm');
var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

/* the XL word lists */
var a = html.indexOf('var XL = {'), b = html.indexOf('\n};', a);
if (a < 0 || b < 0) { console.error('XL block not found'); process.exit(1); }
var ctx = {}; vm.createContext(ctx); vm.runInContext(html.slice(a, b + 3), ctx);
var XL = ctx.XL;

/* read one JS string literal starting at i; returns [value, end] or null */
function lit(src, i){
  var q = src[i]; if (q !== "'" && q !== '"') return null;
  var j = i + 1, out = '';
  while (j < src.length && src[j] !== q){
    if (src[j] === '\\'){ out += src.slice(j, j + 2); j += 2; } else { out += src[j]; j++; }
  }
  if (j >= src.length) return null;
  return [vm.runInNewContext(q + out + q), j + 1];
}
function skipWs(src, i){ while (/\s/.test(src[i])) i++; return i; }

var script = html.slice(html.indexOf('<script>'), a) + html.slice(b);   /* the code, without the word lists */
var re = /(?:^|[^A-Za-z0-9_$.])(X|T|TF)\(/g, m, en = new Set();
while ((m = re.exec(script))){
  var i = skipWs(script, m.index + m[0].length), r1 = lit(script, i); if (!r1) continue;
  i = skipWs(script, r1[1]); if (script[i] !== ',') continue;
  var r2 = lit(script, skipWs(script, i + 1)); if (r2) en.add(r2[0]);
}

/* proper names and bare units that stay as they are */
var KEEP = new Set(['Musang King', 'Monthong']);
function needs(e){ return /[A-Za-z]{3,}/.test(e.replace(/<[^>]*>/g, '')) && !KEEP.has(e); }

var fails = 0, n = 0;
['vi', 'km'].forEach(function(lang){
  var miss = []; en.forEach(function(e){ if (needs(e)){ n++; if (XL[lang][e] === undefined) miss.push(e); } });
  if (miss.length){ fails += miss.length; console.log('FAIL ' + lang + ' missing ' + miss.length + ':'); miss.slice(0, 20).forEach(function(e){ console.log('  ' + e.slice(0, 110)); }); }
  var empty = Object.keys(XL[lang]).filter(function(k){ return !String(XL[lang][k]).trim(); });
  n++; if (empty.length){ fails++; console.log('FAIL ' + lang + ' empty entries: ' + empty.length); }
  /* placeholders like {0} must survive translation */
  Object.keys(XL[lang]).forEach(function(k){
    var ph = (k.match(/\{\d\}/g) || []).sort().join(), got = (String(XL[lang][k]).match(/\{\d\}/g) || []).sort().join();
    n++; if (ph !== got){ fails++; console.log('FAIL ' + lang + ' placeholders differ: ' + k.slice(0, 80)); }
  });
});
/* Khmer text in this app uses the same digits as the rest of the app (0–9) */
var kd = Object.keys(XL.km).filter(function(k){ return /[០-៩]/.test(XL.km[k]); });
n++; if (kd.length){ fails++; console.log('FAIL km entries with Khmer digits: ' + kd.length); }
/* Stanley: the trade name is spelled "Cultar" only */
n++; if (/cutlar/i.test(html)){ fails++; console.log('FAIL the misspelling Cutlar is in index.html'); }
/* keys that no English string uses any more: usually an English sentence that was edited (warning only) */
['vi', 'km'].forEach(function(lang){
  var stale = Object.keys(XL[lang]).filter(function(k){ return !en.has(k); });
  if (stale.length) console.log('note: ' + lang + ' has ' + stale.length + ' entries not found as a literal in the code (may be built from parts)');
});
console.log((n - fails) + '/' + n + ' checks passed (' + en.size + ' English strings found)');
process.exit(fails ? 1 : 0);
