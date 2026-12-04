'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {state}=require('./event-modes.cjs'),{cleanBoard,modelInput}=require('../cloud/plan-service.cjs');
const ctx=vm.createContext({performance:{now:()=>0},chrome:{runtime:{onMessage:{addListener(){}}}}});
ctx.importScripts=(...names)=>names.forEach(name=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx,{filename:name}));
ctx.importScripts('worker.js');
const a=vm.runInContext('({ruleCandidates,modelOptions,cloudMenu,verifiedPick,decisionReply,cloudBoard,threats,knownCounts,riverRisk,closingTarget,placementOuts,aheadEvidence,fromCloudPlan,planPipe})',ctx);
const plain=x=>JSON.parse(JSON.stringify(x)),tiles=s=>s.split(' ');
function test(s,action){
  const items=a.ruleCandidates(s),options=a.modelOptions(s,items),menu=a.cloudMenu(s,items,options);
  const seed=a.verifiedPick(s,items,menu.get(action),options);assert.ok(seed);
  const r=a.decisionReply(s,items,seed,0,'fixture');
  const board=cleanBoard(plain(a.cloudBoard(s,items,menu)));
  return {r,items,options,menu,board,packet:modelInput(board),facts:a.aheadEvidence(s,items,menu,action)};
}
const last=state(undefined,{wind:1,seatWind:2,scores:[31500,26500,20000,22000],wall:24});
const late=test(last,'discard 7z');
assert.deepEqual(late.board.finishes,[['discard 7z',0,0,32],['riichi 7z',8,8,32]]);
assert.equal(late.r.advice.reach,true);assert.ok(late.r.rechecked);
assert.ok(!test({...last,wind:0},'discard 7z').r.rechecked);
assert.ok(!test({...last,allowReach:false},'discard 7z').r.advice.reach);
assert.equal(a.closingTarget(last).direct,2600);
assert.equal(a.closingTarget({...last,honba:1,sticks:1}).direct,1800);
assert.equal(a.closingTarget({...last,scores:[20000,26500,31500,22000]}).direct,2500);
const tsumo={wins:[{left:3,tsumo:4000,tsumoPayments:[1000,0,1000,2000],ron:0}]};
assert.equal(a.placementOuts(last,tsumo).first,0);
assert.equal(a.placementOuts({...last,honba:1},tsumo).first,3);
const groups=['5z 5z 5z','3m 4m 0m'].map(t=>({tiles:tiles(t),closed:false}));
const hand='2m 3m 5m 7m 2s 3s 4s 5s 6s 8p 8p 7p 6p 4z';
const rank=state(undefined,{hand:tiles(hand),lastDraw:'4z',allowReach:false,wall:26,
  tableMelds:[groups,[],[],[]],openCounts:[2,0,0,0],rivers:[['4z'],[],[],[]],visible:['4z',...groups.flatMap(g=>g.tiles)]});
assert.deepEqual(plain(a.threats(rank)),[0]);assert.equal(a.riverRisk(rank,'4z',0,a.knownCounts(rank)),0);
const suji={...rank,rivers:[['1s','7s'],[],[],[]]};
assert.ok(a.riverRisk(suji,'4s',0,{})>0);assert.ok(a.riverRisk(suji,'4s',0,{})<a.riverRisk(rank,'4s',0,{}));
assert.equal(a.riverRisk({...rank,rivers:[['5s'],[],[],[]]},'0s',0,{}),0);
const held=test(rank,'discard 7m');
assert.deepEqual(held.packet.openThreats,[0]);assert.ok(held.packet.riverRisk.length);
const changed=test({...rank,rivers:[['4z','7m'],[],[],[]],visible:[...rank.visible,'7m']},'discard 7m');
assert.notEqual(held.facts,changed.facts);
assert.throws(()=>cleanBoard({...held.board,pressure:[2]}),{code:'invalid_board'});
a.planPipe.state={sharing:true,anticipate:true};
const reviewed=a.fromCloudPlan(last,late.items,late.options,late.menu,
  {action:'discard 7z',covered:true,exact:true,receipt:{reported:'fixture'},step:1},0,'owner',null);
assert.ok(reviewed.rechecked);assert.equal(reviewed.advice.reach,true);assert.ok(!reviewed.cloudReceipt);
console.log('Late rank conversion, live forecast recheck, open pressure, suji and safe tiles verified.');
