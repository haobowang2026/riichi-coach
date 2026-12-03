'use strict';
const assert=require('node:assert/strict');
const {api:a,state}=require('./event-modes.cjs');
const {cleanBoard,modelInput}=require('../cloud/plan-service.cjs');
const tiles=s=>s.split(' '),plain=v=>JSON.parse(JSON.stringify(v));
function south(h,edit={}){
  return state(undefined,{players:3,matchLength:'south',hand:tiles(h),seat:1,seatWind:1,wind:0,
    scores:[35000,35000,35000],rivers:[[],[],[]],tableMelds:[[],[],[]],openCounts:[0,0,0],kitaCounts:[0,1,0],
    visible:['4z'],indicators:['3s'],wall:43,allowReach:false,reachTiles:[],lastDraw:null,...edit});
}
function evaluate(s){
  const items=a.ruleCandidates(s),opts=a.modelOptions(s,items),menu=a.cloudMenu(s,items,opts);
  const reply=a.decisionReply(s,items,null,0),action=a.aheadAction(reply.advice);
  assert.ok(menu.has(action),action);
  const board=cleanBoard(plain(a.cloudBoard(s,items,menu))),packet=modelInput(board);
  return {items,reply,action,board,packet,plan:a.valuePlan(s,items)};
}
const h=south('5s 3s 6s 3s 4s 1s 9s 4s 8s 4p 6z 2p 7p 5p');
const attack=evaluate(h),fast=evaluate({...h,matchLength:'east'}),unidentified=evaluate({...h,matchLength:undefined});
assert.match(attack.action,/^discard [247]p$/);assert.equal(attack.plan.line.id,'half-s');
assert.deepEqual([attack.plan.line.han,attack.plan.line.bonus],[3,3]);
assert.equal(attack.reply.advice.distance,fast.reply.advice.distance+1);
assert.equal(fast.action,unidentified.action);assert.equal(fast.packet.sanmaStrategy,undefined);
assert.equal(evaluate({...h,wind:1,matchLength:'east'}).packet.sanmaStrategy,undefined);
assert.equal(attack.packet.sanmaStrategy,'value');assert.equal(attack.packet.valueRoute.target,'half flush s');
assert.match(attack.reply.guide.high,/混一色/);assert.match(attack.reply.guide.valueHint,/跳满机会/);
assert.match(attack.reply.guide.high,/全手3向听/);assert.match(attack.reply.guide.eventLine,/追大牌/);
const protect=evaluate({...h,scores:[27000,51000,27000]});
assert.equal(protect.packet.sanmaStrategy,'protect');assert.equal(protect.plan,null);
assert.equal(protect.action,fast.action);assert.match(protect.reply.guide.eventLine,/守住第一/);
assert.equal(a.coachEvents.sanmaStyle({...h,scores:[27001,51000,26999]}),'value');
assert.equal(evaluate({...h,scores:[65000,10000,30000]}).packet.sanmaStrategy,'value');
assert.equal(a.coachEvents.sanmaStyle({...h,players:4}),null);
assert.equal(a.coachEvents.sanmaStyle({...h,eventRule:'blood'}),null);
assert.throws(()=>cleanBoard({...attack.board,matchLength:'north'}),{code:'invalid_board'});
const held=h.hand.filter(t=>t!=='4p'),before={...h,hand:held,kind:'guide',aheadRound:'synthetic-south'};
const branch=a.aheadBranch(before,{when:'draw',tile:'4p'},true);
assert.deepEqual([branch.plans[0],branch.plans[2]],[attack.action,attack.action]);
assert.equal(modelInput(cleanBoard(plain(branch.board))).sanmaStrategy,'value');
assert.notEqual(a.aheadSituation(h),a.aheadSituation({...h,matchLength:'east'}));

// Sanma ends of characters indicate one another. Nuki and dora add value
// only to a hand with yaku. A self draw collects from East/South/West seats.
const hand=tiles('9m 9m 9m 2p 3p 4p 3s 4s 5s 6s 7s 5z 5z');
const s=south(hand.concat('1z').join(' '),{indicators:['1m'],kitaCounts:[0,2,0],visible:['4z','4z'],allowReach:true,reachTiles:['1z']});
function value(seatWind,indicators,reach,held=hand){
  const sh=a.pointShape(held,[]),v={...s,seatWind,indicators};
  const p=a.coachEvents.scoreParams(v,{lizhi:Number(reach),baopai:indicators.map(t=>t[1]+t[0])});
  const ron=a.scoring.hule(sh,'s8+',p),tsumo=a.scoring.hule(sh.clone().zimo('s8'),null,p);
  return {r:ron?.defen||0,bonus:ron?.hupai||[],tsumo:a.coachEvents.payments(v,null,tsumo).tsumo};
}
const scored=value(1,['1m'],true);
assert.equal(scored.bonus.find(x=>x.name==='ドラ').fanshu,3);
assert.equal(scored.bonus.find(x=>x.name==='抜きドラ').fanshu,2);
assert.deepEqual([scored.r,scored.tsumo],[12000,9000]);
assert.deepEqual([value(0,['1m'],true).r,value(0,['1m'],true).tsumo],[18000,12000]);
assert.equal(value(1,['9m'],true,hand.map(t=>t==='9m'?'1m':t)).r,12000);
assert.equal(value(1,['3z'],true).bonus.find(x=>x.name==='抜きドラ').fanshu,4);
assert.equal(value(1,['1m'],false).r,0);
const live=evaluate(s);
const riichi=live.board.waits.find(r=>r[0]==='riichi 1z'),dama=live.board.waits.find(r=>r[0]==='discard 1z');
assert.ok(riichi[1]>0&&riichi[5]>0&&riichi[6]>0);assert.equal(riichi.length,9);
assert.equal(dama[1],0);assert.ok(dama[6]>0);
assert.ok(live.packet.waits.some(r=>r.length===9));
const dead=evaluate({...s,rivers:[[],['8s'],[]],visible:[...s.visible,'8s']});
assert.equal(dead.board.waits.find(r=>r[0]==='riichi 1z')[1],0);
const kokushi=south('1m 9m 1p 9p 1s 9s 1z 2z 3z 4z 5z 5z 4s 5p',{kitaCounts:[0,0,0],visible:[],canKita:true});
const rare=evaluate(kokushi);
assert.equal(rare.plan.line.id,'orphans');assert.equal(rare.packet.valueRoute.target,'thirteen orphans');
assert.notEqual(rare.action,'kita');assert.notEqual(rare.action,'discard 4z');
assert.notEqual(evaluate({...kokushi,visible:['6z','6z','6z','6z']}).plan?.line.id,'orphans');

// The chosen format follows the match through a tab reload, not into the
// next unclassified game. Legacy South labels do not identify the red setup.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),saved=new Map();
function journal(){
  const document=new EventTarget(),sessionStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
  const ctx=vm.createContext({document,sessionStorage,Event,crypto:require('node:crypto').webcrypto,
    chrome:{runtime:{sendMessage:()=>Promise.resolve()}}});
  for(const f of ['event-rules.js','archive-bridge.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',f),'utf8'),ctx);
  function send(name,detail){const e=new Event(name);e.detail=detail;document.dispatchEvent(e);}
  return {format:()=>vm.runInContext('coachJournal.matchLength()',ctx),
    rankedReds:()=>vm.runInContext('coachJournal.rankedRedFives()',ctx),
    manualSouth:()=>vm.runInContext("coachJournal.selectRule('sanma-south')",ctx),
    notice:label=>send('local-riichi-match-format-v1',label),
    record:payload=>send('local-riichi-postgame-v1',JSON.stringify(payload))};
}
const handStart=(key,wind,dealer,players=3)=>({rows:[{hand:{key,wind,dealer,honba:0,players,seat:0},
  record:{step:0,move:{type:'start'},markers:['1p']}}]});
let j=journal();j.notice('south');j.record(handStart('hands-1',0,0));assert.equal(j.format(),'south');
assert.equal(j.rankedReds(),false);
j.record(handStart('hands-2',0,1));j=journal();j.record(handStart('hands-2',0,1));assert.equal(j.format(),'south');
j.record({settlement:{handKey:'hands-2'}});assert.equal(j.format(),null);
j.record(handStart('friend-midmatch',1,2));assert.equal(j.format(),null);
j.notice('east');j.record(handStart('east-1',0,0));assert.equal(j.format(),'east');
j.record(handStart('four-1',0,0,4));assert.equal(j.format(),null);
j.notice('ranked-south');j.record(handStart('ranked-1',0,0));assert.equal(j.rankedReds(),true);
j=journal();j.record(handStart('ranked-1',0,0));j.manualSouth();assert.equal(j.rankedReds(),true);
j.notice('south');j.record(handStart('other-south',0,0));assert.equal(j.rankedReds(),false);
j.notice('');j.record(handStart('friend-1',0,0));j.manualSouth();
assert.equal(j.format(),'south');assert.equal(j.rankedReds(),false);
console.log('Verified South attack, a real shanten tradeoff, large-lead protection, East isolation, pending branches, sanma payments, nuki, furiten and legal choices.');
