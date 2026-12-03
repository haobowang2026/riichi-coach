'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {measure}=require('./south-payout.cjs');
const ctx=vm.createContext({performance:{now:()=>0},chrome:{runtime:{onMessage:{addListener(){}}}}});
const extension=path.join(__dirname,'../extension');
ctx.importScripts=(...files)=>files.forEach(f=>vm.runInContext(fs.readFileSync(path.join(extension,f),'utf8'),ctx,{filename:f}));
ctx.importScripts('worker.js');
const api=vm.runInContext('({coachEvents,pointShape,shapeFor,xiangting,scoring,ruleCandidates,southValueLookahead,decisionReply})',ctx);
const tiles=s=>s.split(' '),groups=['5z 5z 5z','3p 3p 3p'].map(s=>({closed:false,tiles:tiles(s)}));
function sample(h,extra={}){
  return {kind:'rank',players:3,matchLength:'south',rankedRedFives:true,scores:[35000,35000,35000],
    seat:1,seatWind:1,wind:0,step:8,roundNumber:1,honba:0,sticks:0,hand:tiles(h),lastDraw:tiles(h).at(-1),
    groups,melds:2,tableMelds:[[],groups,[]],openCounts:[0,2,0],kitaCounts:[0,1,0],
    rivers:[['5z'],['1z','2z'],['3p']],visible:[...groups.flatMap(g=>g.tiles),'4z','1z','2z'],
    indicators:['3s'],threats:[],wall:44,blocked:[],calls:[],selfKans:[],riichi:false,furiten:false,
    allowReach:false,reachTiles:[],...extra};
}
function check(s,seed,physicalRed){
  const items=api.ruleCandidates(s),look=api.southValueLookahead(s,items,seed,{budgetMs:120});
  assert.ok(look&&look.rows.length>=2);
  assert.equal(look.rankedRedFives,physicalRed);
  for(const row of look.rows){
    const independent=measure(api,s,row.tile,{physicalRed});
    assert.equal(look.denominator,independent.den);
    assert.deepEqual([row.bigPaths,row.winPaths,row.pointMass,row.ronPaths],
      [independent.big,independent.wins,independent.points,independent.ron],row.tile);
  }
  return look;
}
// A red in the unseen pool changes the best cut, with exactly as many total
// winning paths. The two fixed open pons include an established white yaku.
const s=sample('8p 8s 5p 8p 3s 5p 9s 2s');
const withRed=check(s,'8p',true),without=check({...s,rankedRedFives:undefined},'8p',false);
assert.equal(withRed.denominator,8010);assert.equal(withRed.pick,'8s');assert.equal(without.pick,'8p');
const kept=withRed.rows.find(r=>r.tile==='8s'),original=withRed.rows.find(r=>r.tile==='8p');
assert.deepEqual([original.bigPaths,kept.bigPaths,original.winPaths,kept.winPaths],[0,8,64,64]);
const gain=measure(api,s,'8s',{physicalRed:true}).branches.filter(b=>b.big);
assert.deepEqual(gain.map(b=>[b.first,b.left,b.out,b.big]),[['4s',4,'9s',1],['0p',1,'9s',4]]);
assert.equal(api.decisionReply(s,api.ruleCandidates(s),null,0).advice.discard,'8s');
const checked=api.ruleCandidates(s),verifiedPick={pick:checked.find(r=>r.tile==='8p'),reach:false};
assert.equal(api.decisionReply(s,checked,verifiedPick,0,'Cloud fixture').advice.discard,'8p');

// Two ordinary 5s in hand plus the ordinary 5s indicator exhaust all three
// normal copies. Exactly one physical red 5s remains across BOTH draws.
const limited=sample('5s 4s 6s 4p 1s 5s 2p 4p',{indicators:['5s']});
const onlyRed=check(limited,'1s',true),oracle=measure(api,limited,'1s',{physicalRed:true});
assert.equal(oracle.branches.find(b=>b.first==='0s').left,1);assert.ok(!oracle.branches.some(b=>b.first==='5s'));
assert.equal(onlyRed.rows[0].bigPaths,4);
// The same rank as a red indicator removes the red from future draws. Also
// cover visible red discards, held reds, and a red five in a fixed meld.
check({...limited,indicators:['0s']},'1s',true);
check({...s,visible:[...s.visible,'0s','0p']},'8p',true);
const redRiver=check({...s,visible:[...s.visible,'0p','5p'],rivers:[s.rivers[0],[...s.rivers[1],'0p'],s.rivers[2]]},'8p',true);
assert.equal(redRiver.rows.find(r=>r.tile==='8s').bigPaths,0);
check({...s,hand:s.hand.map((t,i)=>i===2?'0p':t)},'8p',true);
const redSet=[groups[0],{closed:false,tiles:tiles('0s 5s 5s')}];
check({...s,groups:redSet,tableMelds:[[],redSet,[]],visible:[...redSet.flatMap(g=>g.tiles),'4z','1z','2z']},'8p',true);
check({...s,seatWind:0},'8p',true);
// If the observed mix contradicts the ranked preset, preserve the observed
// red bonuses and fall back to ordinary future fives.
check({...s,visible:[...s.visible,'0s','0s']},'8p',false);
console.log('Verified physical red fives in both draws, scoring, conservation, certified preset and fallback, and a genuine payout-changing discard.');
