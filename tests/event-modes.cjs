'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {cleanBoard,modelInput}=require('../cloud/plan-service.cjs');
const root=path.join(__dirname,'../extension');let receive;
const ctx=vm.createContext({performance,chrome:{runtime:{onMessage:{addListener(f){receive=f;}}}}});
ctx.importScripts=(...names)=>names.forEach(n=>vm.runInContext(fs.readFileSync(path.join(root,n),'utf8'),ctx,{filename:n}));
ctx.importScripts('worker.js');
const a=vm.runInContext('({coachEvents,eventTurns,eventCandidates,knownCounts,readyValue,modelOptions,cloudMenu,cloudBoard,verifiedPick,decisionReply,scoring,pointShape,ruleCandidates,valuePlan,aheadAction,aheadBranch,aheadSituation})',ctx);
const e=a.coachEvents,t=a.eventTurns,plain=x=>JSON.parse(JSON.stringify(x)),tiles=s=>s?s.split(' '):[];
const h=tiles('2m 3m 4p 5p 6p 2s 3s 4s 6s 7s 8s 2p 2p 7z');
const state=(id,extra={})=>({eventRule:id,players:4,seat:1,seatWind:1,wind:0,kind:'rank',step:0,roundNumber:1,
  hand:h.slice(),lastDraw:'7z',scores:[27000,20100,25600,27300],rivers:[[],['8p'],[],[]],visible:['8p'],
  honba:0,sticks:0,wall:50,indicators:['9s'],tableMelds:[[],[],[],[]],groups:[],melds:0,openCounts:[0,0,0,0],threats:[],
  blocked:[],calls:[],selfKans:[],allowReach:true,reachTiles:['7z'],riichi:false,furiten:false,...extra});
const opened=[['9p'],['2m'],['1z'],['3z']];
const samples={
  eclipse:{indicators:['4m','5m','4m']},fever:{indicators:['4m','5m','4m']},chant:{chants:Array.from({length:4},()=>[0,0,0,0])},
  dragon:{dragonSeat:2,indicators:['4m','5m','4m']},asura:{outSeats:[2]},stars:{starPool:['1m','9p']},stake:{},comeback:{},
  blood:{hand:tiles('1m 2m 3m 1p 2p 3p 3s 3s 4s 5s 6s 6p 7p 8p'),lastDraw:'8p',indicators:[],allowReach:false,gaps:['s','m','p','m'],outSeats:[3]},
  wild:{hand:h.slice(1),wild:true,outSeats:[],allowReach:false},opened:{openTiles:opened},mirror:{openTiles:opened},
  night:{},fate:{openTiles:opened,fateCounts:[1,1,1,1]},arcana:{spellCode:20304},burst:{burstState:[[0,true],[0,false],[0,false],[0,false]]},
  vulture:{},ancient:{},trial:{},league:{},summer:{}
};
function menu(s){
  const items=t.custom(s)?t.options(s):a.eventCandidates(s),options=a.modelOptions(s,items),legal=a.cloudMenu(s,items,options);
  assert.ok(legal.size,s.eventRule+' '+s.kind);
  const board=plain(a.cloudBoard(s,items,legal,null)),clean=cleanBoard(board),packet=modelInput(clean);
  assert.equal(packet.eventRule,s.eventRule);
  for(const act of Object.values(packet.choices))assert.ok(a.verifiedPick(s,items,legal.get(act),options),act);
  return {legal,board,packet,items,options};
}
if(require.main===module){
assert.deepEqual(Object.keys(e.names).sort(),Object.keys(samples).sort());
assert.equal(Object.keys(e.names).filter(id=>!e.ordinary(id)).length,18);
for(const [id,extra] of Object.entries(samples)){
  const s=state(id,extra),{items}=menu(s),reply=a.decisionReply(s,items,null,performance.now());
  assert.ok(reply.advice?.discard||reply.advice?.eventAction,id);assert.ok(reply.guide?.eventLine,id);
}
assert.deepEqual([9900,10000,19900,20000,29900,30000].map(e.multiple),[4,3,3,2,2,1]);
const rv={defen:1000},tv={defen:1100,fenpei:[-500,1100,-300,-300]};
assert.equal(e.payments(state('comeback'),rv,tv,0).ron,2000);assert.equal(e.payments(state('comeback'),rv,tv,1000).ron,3000);
assert.deepEqual(plain(e.payments(state('dragon',{dragonSeat:0}),rv,tv)),{ron:1000,ronMax:2000,ronBySeat:[2000,0,1000,1000],tsumo:1600});
assert.equal(e.payments(state('dragon',{dragonSeat:1}),rv,tv).tsumo,2200);
assert.equal(e.payments(state('asura',{outSeats:[0,3]}),rv,tv).tsumo,300);
assert.equal(e.payments(state('fate',{openTiles:opened,fateCounts:[1,1,1,1]}),rv,tv,0,'2m').ron,1000);
assert.equal(e.payments(state('fate',{openTiles:opened,fateCounts:[1,1,1,1]}),rv,tv,0,'7z').ron,2000);
const stakes=menu(state('stake'));
assert.ok(stakes.legal.has('riichi 7z bet10000'));assert.ok(stakes.board.waits.find(r=>r[0]==='riichi 7z bet5000'));
assert.ok(!menu(state('stake',{scores:[30000,4900,30000,35100]})).legal.has('riichi 7z bet5000'));
assert.throws(()=>cleanBoard({...stakes.board,scores:[30000,4900,30000,35100]}),{code:'invalid_board'});
const betChoice=a.verifiedPick(state('stake'),stakes.items,stakes.legal.get('riichi 7z bet5000'),stakes.options);
assert.equal(a.decisionReply(state('stake'),stakes.items,betChoice,0,'test cloud').advice.bet,5000);
const night=menu(state('night',{threats:[0]}));assert.ok(night.legal.has('discard 7z hidden'));
for(const [phase,cost] of [['unveil',2000],['lock',4000]]){
  const s=state('night',{kind:phase,hand:h.slice(0,-1)});assert.ok(menu(s).legal.has(phase));
  assert.deepEqual([...menu({...s,scores:[10000,cost-1,30000,45000]}).legal.keys()],['pass']);
}
const pool=menu(state('stars',{kind:'star',hand:h.slice(0,-1),starPool:['1m','1z','0p']}));
assert.equal(pool.items[0].key,'take 1m');assert.deepEqual([...pool.legal.keys()].sort(),['take 0p','take 1m','take 1z']);
assert.throws(()=>cleanBoard({...pool.board,choices:['take 9s']}),{code:'invalid_board'});
for(const id of ['asura','wild','blood']){
  const s=state(id,{...samples[id],kind:'exchange'}),m=menu(s);
  for(const act of m.legal.keys()){const pack=act.split(' ').slice(1);assert.equal(pack.length,3);
    assert.ok(!pack.includes('bd'));if(id==='blood')assert.equal(new Set(pack.map(t=>t[1])).size,1);}
}
const sc=state('blood',{...samples.blood,kind:'gap'});assert.deepEqual([...menu(sc).legal.keys()].sort(),['gap m','gap p','gap s']);
const seven=tiles('1m 1m 1m 1m 2m 2m 3p 3p 5m 5m 7p 7p 9p');
assert.equal(t.bloodWin(seven,[],'9p','s').han,4);assert.equal(t.bloodWin(seven,[],'9p','p'),null);
assert.equal(t.bloodWin(tiles('1m 2m 3m 4m 5m 6m 6p 7p 8p 3p 4p 5p 7m'),[],'7m','s').points,1000);
const joker=state('wild',{wild:true,hand:tiles('1m 1m 1m 1m 2m 3m 4p 5p 6p 2s 3s 4s'),indicators:[],outSeats:[]});
assert.ok(t.wildForms(joker.hand,[]).best<=0);
const wildWin=t.actualWin({...joker,hand:tiles('1m 1m 1m 1m 2p 3p 4p 2s 3s 4s 7p 8p'),win:'荣和',tile:'9p',riichi:true,winFacts:{payer:0}});
assert.ok(wildWin?.points>0,'the joker may be a virtual fifth copy of 1m to form a triplet and a pair');
const ancient=state('ancient',{hand:tiles('2p 2p 3p 3p 4p 4p 5p 5p 6p 6p 7p 7p 8p'),win:'荣和',tile:'8p',winFacts:{payer:0},indicators:[]});
assert.equal(t.actualWin(ancient).points,32000);assert.equal(t.actualWin({...ancient,eventRule:undefined}).points,24000);
const returns=menu(state('vulture',{kind:'give',returnGroups:[[0,1],[2,1],[3,1]],hand:[...h,'2z','3z','4z']}));
assert.ok(returns.items[0].note.includes('给下家')&&returns.items[0].note.includes('给对家'));
for(const code of [10101,20202,30303,40404,50505]){
  const p=menu(state('arcana',{spellCode:code})).packet;assert.equal(p.spells.length,3);assert.ok(p.spells.every(Boolean));
}
console.log('Verified all 18 special tables, three ordinary event formats, legal public cloud menus, event payouts and special action prompts.');
}
module.exports={state,samples,menu,hand:h,api:a};
