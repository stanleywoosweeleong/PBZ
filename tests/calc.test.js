/* Calculator checks. Not part of the app. Run: node tests/calc.test.js
   Pulls the pure functions (between the TESTABLE markers) out of index.html and checks known answers. */
var fs = require('fs'), path = require('path'), vm = require('vm');
var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
var a = html.indexOf('/* ---------- TESTABLE START'), b = html.indexOf('/* ---------- TESTABLE END');
if (a < 0 || b < 0) { console.error('TESTABLE markers not found'); process.exit(1); }
var ctx = {}; vm.createContext(ctx); vm.runInContext(html.slice(a, b), ctx);
var fails = 0, n = 0;
function check(name, got, want, tol){
  n++; var ok = (typeof want === 'number') ? Math.abs(got - want) <= (tol || 1e-9) : got === want;
  if (!ok){ fails++; console.log('FAIL ' + name + ': got ' + got + ', want ' + want); }
}
/* number reading: dot decimal, comma only for thousands */
check('num 2.5', ctx.num('2.5'), 2.5);
check('num 1,250', ctx.num('1,250'), 1250);
check('num 2,5 rejected', isNaN(ctx.num('2,5')), true);
check('num blank', isNaN(ctx.num('')), true);
check('num -3 rejected', isNaN(ctx.num('-3')), true);
check('qfmt 5000', ctx.qfmt(5000), '5,000');
check('qfmt 0.1111', ctx.qfmt(1/9), '0.1111');
/* Thai protocol: 1,000–1,500 ppm per 20 L = 10% 200–300 g, 15% 130–200 g, 25% 80–120 */
var r = ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20'});
check('10% 1000ppm 20L', r.perTank, 200); check('10% per L', r.perL, 10); check('a.i. per tank g', r.aiPerTank, 20);
check('10% 1500ppm 20L', ctx.pbzCalc({prod:'p10', ppm:'1500', tank:'20'}).perTank, 300);
check('15% 1000ppm 20L', ctx.pbzCalc({prod:'p15', ppm:'1000', tank:'20'}).perTank, 133.333333, 1e-4);
check('15% 1500ppm 20L', ctx.pbzCalc({prod:'p15', ppm:'1500', tank:'20'}).perTank, 200);
check('25% SC 1000ppm 20L mL', ctx.pbzCalc({prod:'sc25', ppm:'1000', tank:'20'}).perTank, 80);
check('25% SC 1250ppm per L', ctx.pbzCalc({prod:'sc25', ppm:'1250', tank:'20'}).perL, 5);
check('25% SC is liquid', ctx.pbzCalc({prod:'sc25', ppm:'1000', tank:'20'}).form, 'liquid');
/* follow-up 500–700 ppm: 10% 100–150 g, 25% 40–60 */
check('10% 500ppm', ctx.pbzCalc({prod:'p10', ppm:'500', tank:'20'}).perTank, 100);
check('25% 700ppm', ctx.pbzCalc({prod:'sc25', ppm:'700', tank:'20'}).perTank, 56);
/* power pump */
check('15% 1200ppm 200L', ctx.pbzCalc({prod:'p15', ppm:'1200', tank:'200'}).perTank, 1600);
/* per tree: Musang King trial 1,250 ppm x 10 L = 12.5 g a.i.; 20 L at 1,000 ppm = 20 g a.i. (Thai trial) */
var t = ctx.pbzCalc({prod:'p10', ppm:'1250', tank:'200', lpt:'10', trees:'45', canopy:'8'});
check('a.i. per tree', t.aiPerTree, 12.5); check('product per tree', t.prodPerTree, 125);
check('trees per tank', t.treesPerTank, 20); check('total L', t.totalL, 450); check('tanks', t.tanks, 2.25); check('tanks up', t.tanksUp, 3);
check('total product', t.totalProd, 5625); check('a.i. per m', t.aiPerM, 1.5625); check('fert kg (8 m canopy -> 4 kg)', t.fertKg, 4); check('fert total', t.fertTotal, 180);
check('20L 1000ppm a.i.', ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20', lpt:'20'}).aiPerTree, 20);
check('exact tanks not rounded up', ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20', lpt:'10', trees:'4'}).tanksUp, 2);
/* other product */
check('other 5% powder', ctx.pbzCalc({prod:'other', pct:'5', form:'powder', ppm:'1000', tank:'20'}).perTank, 400);
check('other no form', ctx.pbzCalc({prod:'other', pct:'5', ppm:'1000', tank:'20'}), null);
/* liquid labels: mL only for g/L or % w/v; % w/w or plain % is weighed */
check('other liquid, no label unit', ctx.pbzCalc({prod:'other', pct:'25', form:'liquid', ppm:'1000', tank:'20'}), null);
check('other liquid 250 g/L', ctx.pbzCalc({prod:'other', pct:'250', form:'liquid', lu:'gl', ppm:'1000', tank:'20'}).perTank, 80);
check('other liquid g/L is mL', ctx.pbzCalc({prod:'other', pct:'250', form:'liquid', lu:'gl', ppm:'1000', tank:'20'}).form, 'liquid');
check('other liquid 25% w/v', ctx.pbzCalc({prod:'other', pct:'25', form:'liquid', lu:'wv', ppm:'1000', tank:'20'}).perTank, 80);
check('other liquid 25% w/w grams', ctx.pbzCalc({prod:'other', pct:'25', form:'liquid', lu:'ww', ppm:'1000', tank:'20'}).perTank, 80);
check('other liquid w/w is weighed', ctx.pbzCalc({prod:'other', pct:'25', form:'liquid', lu:'ww', ppm:'1000', tank:'20'}).form, 'liqw');
check('g/L over 1000 rejected', ctx.pbzCalc({prod:'other', pct:'1200', form:'liquid', lu:'gl', ppm:'1000', tank:'20'}), null);
check('impossible liquid', ctx.pbzCalc({prod:'other', pct:'0.05', form:'liquid', lu:'wv', ppm:'1000', tank:'20'}).impossible, true);
/* density turns % w/w into mL: 25% w/w at 1.1 g/mL = 27.5 g per 100 mL */
check('w/w with density is mL', ctx.pbzCalc({prod:'other', pct:'25', form:'liquid', lu:'ww', dens:'1.1', ppm:'1100', tank:'20'}).form, 'liquid');
check('w/w with density amount', ctx.pbzCalc({prod:'other', pct:'25', form:'liquid', lu:'ww', dens:'1.1', ppm:'1100', tank:'20'}).perTank, 80, 1e-9);
check('density out of range', ctx.pbzCalc({prod:'other', pct:'25', form:'liquid', lu:'ww', dens:'5', ppm:'1000', tank:'20'}), null);
check('density ignored for g/L', ctx.pbzCalc({prod:'other', pct:'250', form:'liquid', lu:'gl', dens:'5', ppm:'1000', tank:'20'}).perTank, 80);
/* mL and litres: 40 mL of 250 g/L in 10 L = 1,000 ppm; scaled to a 200 L tank = 800 mL */
/* "By mL, L or g": amount per tank in the farmer's unit, water = the tank */
var m = ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'ml', amt:'800', tank:'200'});
check('mL mode ppm', m.ppm, 1000); check('mL mode per tank', m.perTank, 800); check('mL mode per L', m.perL, 4); check('mL mode unit', m.unit, 'ml');
check('mL mode default unit for a liquid is mL', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'80', tank:'20'}).ppm, 1000);
check('L unit: 0.8 L in 200 L = 1000 ppm', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'l', amt:'0.8', tank:'200'}).ppm, 1000);
check('L unit stored as mL', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'l', amt:'0.8', tank:'200'}).perTank, 800);
check('g for a powder: 250 g of 10% in 20 L', ctx.pbzCalc({prod:'p10', mode:'ml', amtU:'g', amt:'250', tank:'20'}).ppm, 1250);
check('powder default unit is g', ctx.pbzCalc({prod:'p10', mode:'ml', amt:'250', tank:'20'}).unit, 'g');
check('w/w liquid weighed in g', ctx.pbzCalc({prod:'other', form:'liquid', lu:'ww', pct:'25', mode:'ml', amtU:'g', amt:'80', tank:'20'}).ppm, 1000);
var w = ctx.pbzCalc({prod:'other', form:'liquid', lu:'ww', pct:'25', mode:'ml', amtU:'ml', amt:'80', tank:'20'});
check('w/w liquid in mL: no ppm', w.ppm, undefined); check('w/w liquid in mL: why', w.why, 'unit'); check('w/w liquid in mL still scales per L', w.perL, 4);
check('w/w with density in mL', ctx.pbzCalc({prod:'other', form:'liquid', lu:'ww', pct:'25', dens:'1.1', mode:'ml', amtU:'ml', amt:'800', tank:'200'}).ppm, 1100, 1e-9);
check('g/L liquid weighed in g: no ppm', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'g', amt:'80', tank:'20'}).why, 'unit');
check('powder measured in mL: no ppm', ctx.pbzCalc({prod:'p10', mode:'ml', amtU:'ml', amt:'80', tank:'20'}).why, 'unit');
var np = ctx.pbzCalc({mode:'ml', amt:'800', tank:'200', lpt:'20', trees:'25'});
check('no product: amounts still scale', np.prodPerTree, 80); check('no product: total', np.totalProd, 2000); check('no product: why', np.why, 'noprod'); check('no product: no a.i.', np.aiPerTree, undefined);
check('mL mode low flag', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'20', tank:'20'}).low, true);
check('mL mode ignores ppm box', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'80', ppm:'5000', tank:'20'}).ppm, 1000);
check('mL mode needs the tank', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'40'}), null);
check('mL mode needs an amount', ctx.pbzCalc({prod:'sc25', mode:'ml', tank:'20'}), null);
check('mL mode: more product than water', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'l', amt:'25', tank:'20'}).impossible, true);
check('mL mode: unreadable typed strength gives nothing', ctx.pbzCalc({prod:'other', form:'liquid', lu:'gl', pct:'5000', mode:'ml', amt:'80', tank:'20'}), null);
check('mL mode per tree with product', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'800', tank:'200', lpt:'20'}).aiPerTree, 20);
check('ppm mode ignores mL boxes', ctx.pbzCalc({prod:'sc25', mode:'ppm', amt:'40', amtU:'g', ppm:'1200', tank:'20'}).ppm, 1200);
check('strength g/L', ctx.strength('liquid','gl','250').pct, 25);
check('strength plain % liquid is weighed', ctx.strength('liquid','ww','25').form, 'liqw');
check('strength liquid no unit', ctx.strength('liquid','','25'), null);
check('high flag', ctx.pbzCalc({prod:'p10', ppm:'1600', tank:'20'}).high, true);
check('very high flag', ctx.pbzCalc({prod:'p10', ppm:'2100', tank:'20'}).veryHigh, true);
check('1500 not high', ctx.pbzCalc({prod:'p10', ppm:'1500', tank:'20'}).high, false);
check('missing tank', ctx.pbzCalc({prod:'p10', ppm:'1000'}), null);
/* GA3: 5 ppm = 100 mg per 20 L; 10% product -> 1 g */
var g = ctx.gaCalc({pct:'10', ppm:'5', tank:'20'});
check('GA3 10% 5ppm 20L g', g.perTank, 1); check('GA3 mg a.i.', g.aiMg, 100);
check('GA3 90% 15ppm 200L', ctx.gaCalc({pct:'90', ppm:'15', tank:'200'}).perTank, 3.333333, 1e-4);
check('GA3 old state still powder', ctx.gaCalc({pct:'10', ppm:'5', tank:'20'}).form, 'powder');
check('GA3 liquid 40 g/L 10 ppm 20 L mL', ctx.gaCalc({form:'liquid', lu:'gl', pct:'40', ppm:'10', tank:'20'}).perTank, 5);
check('GA3 liquid is mL', ctx.gaCalc({form:'liquid', lu:'gl', pct:'40', ppm:'10', tank:'20'}).form, 'liquid');
check('GA3 liquid plain % weighed', ctx.gaCalc({form:'liquid', lu:'ww', pct:'4', ppm:'10', tank:'20'}).form, 'liqw');
check('GA3 liquid no unit', ctx.gaCalc({form:'liquid', pct:'4', ppm:'10', tank:'20'}), null);
check('GA3 mL mode: 5 mL of 40 g/L in 20 L = 10 ppm', ctx.gaCalc({form:'liquid', lu:'gl', pct:'40', mode:'ml', amtU:'ml', amt:'5', tank:'20'}).ppm, 10);
check('GA3 mL mode amount kept', ctx.gaCalc({form:'liquid', lu:'gl', pct:'40', mode:'ml', amtU:'ml', amt:'5', tank:'20'}).perTank, 5);
check('GA3 g mode: 1 g of 10% powder in 20 L = 5 ppm', ctx.gaCalc({form:'powder', pct:'10', mode:'ml', amtU:'g', amt:'1', tank:'20'}).ppm, 5);
check('GA3 powder default unit g', ctx.gaCalc({pct:'10', mode:'ml', amt:'1', tank:'20'}).unit, 'g');
check('GA3 mL mode mg a.i.', ctx.gaCalc({form:'liquid', lu:'gl', pct:'40', mode:'ml', amt:'5', tank:'20'}).aiMg, 200);
check('GA3 no strength yet: why', ctx.gaCalc({form:'liquid', mode:'ml', amt:'5', tank:'20'}).why, 'noprod');
check('GA3 liquid in g: why', ctx.gaCalc({form:'liquid', lu:'gl', pct:'40', mode:'ml', amtU:'g', amt:'5', tank:'20'}).why, 'unit');
/* dates */
var d = ctx.dayOf('2027-01-10');
check('iso round trip', ctx.isoOf(d), '2027-01-10');
check('bad date', isNaN(ctx.dayOf('2027-02-30')), true);
var mk = {b2b:[49,49], h:[97,97]}, mt = {b2b:[55,60], h:[115,120]};
var e = ctx.planCalc(d, mk);
check('MKP 7 days before', e.mkp[0] - d, -7); check('plastic day before', e.plastic[0] - d, -1);
check('stop water 10..7 before', e.stopWater[0] - d, -10); check('stop water end', e.stopWater[1] - d, -7);
check('buds 13..33 after spray', e.buds[0] - d, 13); check('buds end', e.buds[1] - d, 33);
check('MK bloom', e.bloom[0] - d, 62); check('MK harvest', e.harvest[0] - d, 159); check('MK harvest late', e.harvest[1] - d, 179);
check('NPK 14 days after bloom', e.feed2[0] - e.bloom[0], 14);
check('GA flush with buds', e.gaFlush[0], e.buds[0]); check('GA3 fruit drop 21 days after bloom start', e.gaFruit[0] - e.bloom[0], 21); check('GA3 fruit drop end', e.gaFruit[1] - e.bloom[1], 35);
check('flower thinning 20 days after buds', e.thinFlower[0] - e.buds[0], 20); check('flower thinning end', e.thinFlower[1] - e.buds[1], 20);
check('no-buds check on last bud day', e.noBuds[0], e.buds[1]);
check('fruit thinning 4 weeks after fruit set', e.thinFruit[0] - e.bloom[0], 35); check('fruit thinning end 6 weeks after fruit set', e.thinFruit[1] - e.bloom[1], 49);
var m = ctx.planCalc(d, mt);
check('Monthong harvest early', m.harvest[0] - d, 13 + 55 + 115); check('Monthong harvest late', m.harvest[1] - d, 33 + 60 + 120);
/* reverse: the spray window must give back the target harvest at its two ends */
var H = ctx.dayOf('2027-06-15'), w = ctx.sprayFor(H, mt);
check('reverse late end', ctx.planCalc(w[1], mt).harvest[0], H);
check('reverse early end', ctx.planCalc(w[0], mt).harvest[1], H);
/* spray gun timing: litres caught in seconds -> seconds per tree */
check('flow 15 L in 60 s', ctx.flowRate('15','60'), 0.25);
check('flow blank seconds', ctx.flowRate('15',''), 0);
var fr = ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'ml', amt:'800', tank:'200', lpt:'10', flowL:'15', flowS:'60'});
check('10 L per tree at 0.25 L/s = 40 s', fr.secPerTree, 40);
check('200 L tank lasts 800 s', fr.tankSec, 800);
check('typed L/tree wins over tree seconds', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'800', tank:'200', lpt:'10', flowL:'15', flowS:'60', treeSec:'100'}).lpt, 10);
var ft = ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'800', tank:'200', flowL:'15', flowS:'60', treeSec:'36'});
check('tree test 36 s -> 9 L per tree', ft.lpt, 9); check('tree test flagged', ft.lptFromTest ? 1 : 0, 1);
check('tree test: trees per tank', ft.treesPerTank, 200/9, 1e-9); check('tree test: product per tree 36 mL', ft.prodPerTree, 36, 1e-9);
check('no flow: no seconds', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'800', tank:'200', lpt:'10'}).secPerTree === undefined ? 1 : 0, 1);
check('tree seconds without flow ignored', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'800', tank:'200', treeSec:'36'}).lpt === undefined ? 1 : 0, 1);

/* strength alarm: above the top sourced rate (PBZ 1,500 ppm Thailand/Vietnam; GA 15 ppm Vietnam) */
check('alarm none at 1500', ctx.strengthAlarm('pbz',1500), null);
var al=ctx.strengthAlarm('pbz',1600,20);
check('alarm 1600 over', al.over, 100);
check('alarm 1600 pct', al.pct, 6.666667, 1e-4);
check('alarm 1600 not survey', al.survey, false);
check('alarm 1600 max per tank', al.maxPerTank, 18.75, 1e-9);
check('alarm 2000 survey', ctx.strengthAlarm('pbz',2000).survey, true);
check('alarm 1816 not survey', ctx.strengthAlarm('pbz',1816).survey, false);
check('GA alarm none at 15', ctx.strengthAlarm('ga',15), null);
check('GA alarm 20 over', ctx.strengthAlarm('ga',20).over, 5);
check('GA alarm 20 pct', ctx.strengthAlarm('ga',20).pct, 33.33333, 1e-4);
var hm=ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'ml', amt:'160', tank:'20'});
check('mL mode 160 mL in 20 L = 2000 ppm', hm.ppm, 2000, 1e-9);
check('mL mode alarm present', !!hm.alarm, true);
check('mL mode alarm max 120 mL', hm.alarm.maxPerTank, 120, 1e-9);
check('mL mode 120 mL no alarm', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'ml', amt:'120', tank:'20'}).alarm, null);
var gm=ctx.gaCalc({mode:'ml', form:'liquid', lu:'gl', pct:'10', amtU:'ml', amt:'5', tank:'20'});
check('GA mL mode 5 mL of 10 g/L in 20 L', gm && gm.ppm, 2.5, 1e-9);
check('GA ppm mode 20 ppm alarm', !!ctx.gaCalc({pct:'10', ppm:'20', tank:'20'}).alarm, true);
check('GA ppm mode 15 ppm no alarm', ctx.gaCalc({pct:'10', ppm:'15', tank:'20'}).alarm, null);
check('no ppm, no alarm (g of a liquid)', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'g', amt:'160', tank:'20'}).alarm, undefined);

/* code review fixes */
check('full-width digits read', ctx.num('\uFF11\uFF16'), 16);
check('Chinese full stop as decimal', ctx.num('1\u30025'), 1.5);
check('full-width comma thousands', ctx.num('1\uFF0C000'), 1000);
check('Other powder, % blank: unit g', ctx.amtUnit('', ctx.chipForm({prod:'other', form:'powder'})), 'g');
check('Other powder, % typed: same unit', ctx.pbzCalc({prod:'other', form:'powder', pct:'10', mode:'ml', amt:'200', tank:'16'}).unit, 'g');
check('Other liquid default unit mL', ctx.amtUnit('', ctx.chipForm({prod:'other', form:'liquid'})), 'ml');
check('strength problem: no label unit', ctx.strengthProblem('liquid', '', '25', ''), 'lu');
check('strength problem: % over 100', ctx.strengthProblem('liquid', 'ww', '250', '1.1'), 'pct');
check('strength problem: bad density', ctx.strengthProblem('liquid', 'ww', '25', '5'), 'dens');
check('strength problem: g/L 250 fine', ctx.strengthProblem('liquid', 'gl', '250', ''), null);
check('strength problem: powder 120%', ctx.strengthProblem('powder', '', '120', ''), 'pct');
var tf=ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'100', tank:'20', lpt:'1.1', trees:'200'});
check('tanks 1.1 L x 200 / 20 L = exactly 11', tf.tanks, 11); check('tanks up 11', tf.tanksUp, 11);
check('half a tank rounds up to 1', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'100', tank:'20', lpt:'1', trees:'10'}).tanksUp, 1);
check('more powder (g) than water is impossible', ctx.pbzCalc({prod:'p10', mode:'ml', amtU:'g', amt:'30000', tank:'20'}).impossible, true);
check('normal powder amount not impossible', ctx.pbzCalc({prod:'p10', mode:'ml', amtU:'g', amt:'200', tank:'20'}).impossible, false);
check('flow without L per tree still gives tank time', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'100', tank:'20', flowL:'5', flowS:'30'}).tankSec, 120, 1e-9);
/* input limits: whole trees, sensible upper limits (an extra zero is caught) */
check('trees 12.5 blocked', ctx.rangeProblem({trees:'12.5'}, ['trees']).whole, true);
check('trees 12 fine', ctx.rangeProblem({trees:'12'}, ['trees']), null);
check('pbzCalc refuses 12.5 trees', ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20', lpt:'10', trees:'12.5'}), null);
check('tank 100000 L blocked', ctx.rangeProblem({tank:'100000'}, ['tank']).max, 10000);
check('tank 10000 L fine', ctx.rangeProblem({tank:'10000'}, ['tank']), null);
check('canopy 80 m blocked', ctx.rangeProblem({canopy:'80'}, ['canopy']).k, 'canopy');
check('litres per tree 500 blocked', ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'200', lpt:'500'}), null);
check('fields without a limit pass', ctx.rangeProblem({ppm:'999999', pct:'50'}, ['ppm','pct']), null);
check('gaCalc refuses a 50000 L tank', ctx.gaCalc({form:'powder', pct:'10', tank:'50000', ppm:'10'}), null);
/* GA3 by ppm: product more than the tank is flagged, as in the PBZ mixer */
check('GA3 ppm impossible', ctx.gaCalc({form:'powder', pct:'0.01', tank:'20', ppm:'1000'}).impossible, true);
check('GA3 ppm normal not impossible', ctx.gaCalc({form:'powder', pct:'10', tank:'20', ppm:'10'}).impossible, false);

/* second review: results worked out from the bucket test are checked too */
check('bucket test 10 L in 5 s x 180 s = 360 L per tree blocked', ctx.testProblem({flowL:'10', flowS:'5', treeSec:'180'}).k, 'lptTest');
check('pbzCalc refuses 360 L per tree from timing', ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'100', tank:'200', flowL:'10', flowS:'5', treeSec:'180'}), null);
check('typed L per tree wins over timing', ctx.testProblem({flowL:'10', flowS:'5', treeSec:'180', lpt:'20'}), null);
check('tiny seconds: 1 L in 0.001 s blocked', ctx.testProblem({flowL:'1', flowS:'0.001'}).k, 'flow');
check('2 L a second still allowed', ctx.testProblem({flowL:'10', flowS:'5'}), null);
var nt=ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'100', tank:'20', flowL:'10', flowS:'30', treeSec:'60'});
check('normal timing 10 L / 30 s x 60 s = 20 L', nt.lpt, 20, 1e-9);
check('huge typed number is not a number', isNaN(ctx.num(new Array(401).join('9'))), true);
var zt=ctx.pbzCalc({prod:'sc25', mode:'ml', amt:'100', tank:'10000', lpt:'0.1', trees:'1'});
check('tiny tank need is never 0 tanks', zt.tanks > 0, true); check('tiny tank need rounds up to 1', zt.tanksUp, 1);
check('% w/w 80 x density 1.5 refused (over 1,000 g/L)', ctx.strength('liquid', 'ww', '80', '1.5'), null);
check('% w/w 80 x density 1.5 says why', ctx.strengthProblem('liquid', 'ww', '80', '1.5'), 'over');
check('% w/w 50 x density 1.2 fine', ctx.strength('liquid', 'ww', '50', '1.2').pct, 60, 1e-9);
check('g/L 1001 refused like % w/v 100.1', ctx.strength('liquid', 'gl', '1001', '') === null && ctx.strength('liquid', 'wv', '100.1', '') === null, true);
/* wording that a review found misleading stays out */
check('no "within the range" claim', html.indexOf('strength is within the Thai and Vietnamese range'), -1);
check('no fixed "under 2%" claim', html.indexOf('under 2%'), -1);
check('no bare "Ready to spray"', html.indexOf("'Ready to spray'"), -1);
check('GA3 mixer has the no-red-warning note', /noAlarmNote\('ga'\)/.test(html), true);

/* round I: results that overflow are refused, nested values too; slow flow; exact counts */
var BIG=new Array(301).join('9'), TINY='0.'+new Array(301).join('0')+'1';
/* round J: lower limits make the old overflow route (a tiny label strength) a plain "at least" message; a huge strength can still overflow the farm total */
var HUGE='1'+new Array(308).join('0');
var ovc={prod:'sc25', ppm:HUGE, tank:'200', lpt:'200', trees:'100000'};
check('overflow: raw result really has Infinity', ctx.pbzRaw(ovc).totalProd === Infinity, true);
check('overflow: PBZ result refused', ctx.pbzCalc(ovc), null);
check('overflow: GA3 result refused', ctx.gaCalc({form:'powder', lu:'pct', pct:'0.01', ppm:HUGE, tank:'200'}), null);
check('tiny label strength gets a minimum, not an overflow', ctx.rangeProblem({prod:'other', pct:TINY}, ['pct']).min, 0.01);
check('pbzCalc refuses a tiny label strength', ctx.pbzCalc({prod:'other', form:'liquid', lu:'wv', pct:TINY, ppm:'1000', tank:'20'}), null);
check('finiteResult sees a nested Infinity', ctx.finiteResult({a:1, alarm:{maxPerTank:Infinity}}), false);
check('finiteResult sees a nested NaN', ctx.finiteResult({a:1, alarm:{x:NaN}}), false);
check('finiteResult passes normal numbers', ctx.finiteResult({a:1, alarm:{x:2}}), true);
check('normal mix still works after the check', ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20'}).perTank, 200);
check('flow under 0.1 L a minute refused', ctx.testProblem({flowL:'1', flowS:'1000'}).k, 'flowLow');
check('flow under 0.1 L a minute: no result', ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20', flowL:'1', flowS:'1000'}), null);
check('flow of 0.5 L a minute allowed', ctx.testProblem({flowL:'1', flowS:'120'}), null);
check('intFmt 12345 exact', ctx.intFmt(12345), '12,345');
check('intFmt 99999 exact', ctx.intFmt(99999), '99,999');
check('cntFmt whole tanks exact', ctx.cntFmt(12345), '12,345');
check('cntFmt part tanks', ctx.cntFmt(2.5), '2.5');
check('trees shown with intFmt', /intFmt\(r\.trees\)/.test(html), true);
check('1,816 described as a survey average', html.indexOf('It is a survey average, not a second danger line.') > 0, true);
check('app-id marker in index.html', html.indexOf('<meta name="app-id" content="woo-pbz-guide">') > 0, true);

/* round J: practical minimums, own-key look-ups, tank rounding, one calculation */
check('tank 0.4 L under the minimum', ctx.rangeProblem({tank:'0.4'}, ['tank']).min, 0.5);
check('tank 0.5 L allowed', ctx.rangeProblem({tank:'0.5'}, ['tank']), null);
check('ppm 0.05 under the minimum', ctx.rangeProblem({ppm:'0.05'}, ['ppm']).min, 0.1);
check('mL amount 0.001 under the minimum', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'ml', amt:'0.001', tank:'20'}), null);
check('mL amount 0.01 still works', ctx.pbzCalc({prod:'sc25', mode:'ml', amtU:'ml', amt:'0.01', tank:'20'}) !== null, true);
check('L per tree 0.05 under the minimum', ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20', lpt:'0.05', trees:'5'}), null);
check('GA3 tank 0.1 L under the minimum', ctx.gaCalc({form:'powder', pct:'10', tank:'0.1', ppm:'10'}), null);
check('GA3 label 0.001% under the minimum', ctx.gaCalc({form:'powder', pct:'0.001', tank:'20', ppm:'10'}), null);
check('rangeMsg has an "at least" text', /must be at least \{1\}/.test(html), true);
check('own() ignores built-in names', ctx.own(ctx.PRODS, 'constructor'), false);
check('own() finds a real product', ctx.own(ctx.PRODS, 'sc25'), true);
check('product "constructor" gives no strength', ctx.prodOf({prod:'constructor'}), null);
check('product "toString" gives no form', ctx.chipForm({prod:'toString'}), '');
check('pbzCalc with product "constructor" is null', ctx.pbzCalc({prod:'constructor', ppm:'1000', tank:'20'}), null);
check('no bare PRODS[...] look-up left', /PRODS\[(?!k\])/.test(html), false);
var ru=ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'20', lpt:'20.0000000002', trees:'1'});
check('20.0000000002 L in a 20 L tank is 2 tanks, not 1', ru.tanksUp, 2);
var rn=ctx.pbzCalc({prod:'p10', ppm:'1000', tank:'0.6', lpt:'0.6', trees:'3'});
check('float noise 3 x 0.6 / 0.6 is exactly 3 tanks', rn.tanksUp, 3);
check('calcOut reuses the first sum', /var r=raw;/.test(html) && /var r=graw;/.test(html), true);
console.log((n - fails) + '/' + n + ' checks passed');
process.exit(fails ? 1 : 0);
