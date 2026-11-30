'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const {cleanBoard,modelInput}=require('../cloud/plan-service.cjs');
const ext=path.resolve(__dirname,'../extension');
const listeners=[];
const ctx=vm.createContext({performance,crypto:webcrypto,setTimeout,clearTimeout,queueMicrotask,
  chrome:{runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener:cb=>listeners.push(cb)}}}});
ctx.importScripts=(...names)=>names.forEach(n=>vm.runInContext(fs.readFileSync(path.join(ext,n),'utf8'),ctx,{filename:n}));
ctx.importScripts('worker.js');
const api=vm.runInContext('({s42ReviewMode,assessS42,prepareCloud,takeCloud,releaseCloud,setPlanStatus,planPipe,s42Native,planTickets,trainedPolicy,modelOptions,cloudMenu,verifiedPick,decisionReply})',ctx);
const split=s=>s.split(' ');
const sample=(extra={})=>({kind:'rank',players:4,seat:2,seatWind:0,wind:1,wall:36,roundNumber:4,step:1,
  hand:split('1m 2m 3m 4p 5p 6p 6s 7s 8s 2s 2s 6m 8m 7z'),lastDraw:'7z',indicators:['8p'],
  scores:[25000,19000,46000,9000],threats:[0],rivers:[['4p'],[],['4z'],[]],visible:['4p','4z'],groups:[],melds:0,
  openCounts:[0,0,0,0],tableMelds:[[],[],[],[]],selfKans:[],calls:[],blocked:[],riichi:false,furiten:false,
  allowReach:true,reachTiles:['7z'],honba:1,sticks:1,cloudForeground:true,modelWaitMs:170,planWaitMs:5000,...extra});
const simple=()=>sample({hand:split('5m 2m 8s 7s 9s 2m 2p 5p 2s 9m 7s 1m 5m 3z'),lastDraw:'3z',indicators:['8p'],
  scores:[25000,25000,25000,25000],threats:[],rivers:[[],[],[],[]],visible:[],wall:58,allowReach:false,reachTiles:[]});
function evaluate(s,tile,reach=false){
  const items=api.trainedPolicy(s),opts=api.modelOptions(s,items),menu=api.cloudMenu(s,items,opts);
  const verified=api.verifiedPick(s,items,{key:tile,reach},opts);
  const local=api.decisionReply(s,items,verified,performance.now());
  const mode=api.s42ReviewMode(s,items);return {mode,menu,items,verified,local,policy:api.assessS42(s,items,menu,mode,verified,local)};
}
const base=sample(),test=evaluate(base,'4p');
assert.equal(test.mode,'protect_lead');assert.equal(test.policy.direct,true);
assert.ok(test.policy.blocked.has('riichi 7z'));assert.equal(test.policy.blocked.get('riichi 7z').copies,4);
assert.equal(api.assessS42(base,test.items,test.menu,test.mode,null,test.local),null);
assert.equal(api.assessS42(base,test.items,test.menu,test.mode,test.verified,{...test.local,engine:'训练模型 V1'}),null);
assert.equal(evaluate(base,'7z',true).policy,null);
const twoSafe=sample({rivers:[['4p','1m'],[],['4z'],[]],visible:['4p','1m','4z']});
const review=evaluate(twoSafe,'4p');assert.ok(!review.policy.direct&&!review.policy.blocked.has('discard 1m'));
assert.equal(evaluate(sample({threats:[0,1],rivers:[['4p'],['5p'],['4z'],[]]}),'4p').policy,null);
const passed=sample({rivers:[[],[],['4z'],[]],passedRiichi:[['4p'],[],[],[]]});
assert.equal(evaluate(passed,'4p').policy.direct,true);
for(const change of [{scores:[33000,26000,32000,9000]},{scores:[31100,18000,47000,2900]},
  {eventRule:'fever'},{eventRule:'league'},{riichi:true},{selfKans:[{type:4,combinations:['2s']}]},{calls:[{type:2}]},{wall:6},{kind:'call'}]){
  assert.equal(api.s42ReviewMode({...base,...change},test.items),null);
}
const wide=sample({hand:base.hand.map(x=>x==='8m'?'7m':x)});
assert.ok(!evaluate(wide,'4p').policy?.blocked.has('riichi 7z'));
const redWait=sample({hand:base.hand.map(t=>t==='6m'?'4m':t==='8m'?'6m':t)});
assert.ok(!evaluate(redWait,'4p').policy?.blocked.has('riichi 7z'));
assert.ok(evaluate({...redWait,visible:[...redWait.visible,'0m']},'4p').policy?.blocked.has('riichi 7z'));
assert.ok(!evaluate(sample({sticks:11}),'4p').policy?.blocked.has('riichi 7z'));
assert.ok(!evaluate(sample({indicators:['1s','1s']}),'4p').policy?.blocked.has('riichi 7z'));
const routine=simple(),early=evaluate(routine,'3z');
assert.equal(early.mode,'clear_discard');assert.equal(early.policy?.direct,true);
assert.equal(evaluate(routine,'7s').policy,null);
for(const delta of [{allowReach:true},{wall:20},{eventRule:'chant'},{openCounts:[2,0,0,0]},{scores:[40000,16000,23000,21000]}])
  assert.equal(api.s42ReviewMode({...routine,...delta},early.items),null);

async function integration(){
  const sender={tab:{id:7},frameId:0,documentId:'test'};
  const history={events:[{step:0,move:{type:'start'}},{step:1,move:{type:'draw',seat:2}}]};
  let requests=0,choice='riichi 7z';
  api.setPlanStatus({enabled:true,sharing:true,model:'test'});
  api.s42Native.ask=async()=>({key:'4p'});
  api.planPipe.rpc=async m=>{
    if(m.kind!=='plan-choice')return {data:{}};
    requests++;assert.ok(m.board.choices.includes(choice));
    const packet=modelInput(cleanBoard(m.board));
    if(m.board.s42Action)assert.equal(packet.choices[packet.s42Move],m.board.s42Action);
    return {data:{action:choice,requestedModel:'test-requested',reportedModel:'test-served',reportedTier:'default',timing:{transport:'socket'},ms:25}};
  };
  const prepare=(s,h=history)=>api.prepareCloud(s,api.trainedPolicy(s),h,performance.now(),sender);
  const defended=await prepare(base);
  assert.equal(defended.s42Reason,'protect_lead');assert.equal(defended.advice.discard,'4p');
  assert.equal(defended.cloudTicket,undefined);assert.equal(requests,0);assert.equal(api.planTickets.size,0);
  api.s42Native.ask=async()=>({key:'3z'});
  const clear=await prepare(routine);assert.equal(clear.s42Reason,'clear_discard');assert.equal(requests,0);
  api.s42Native.ask=async()=>({key:'4p'});
  const first=await prepare(twoSafe);assert.ok(first.cloudTicket);
  const kept=await api.takeCloud(first.cloudTicket,sender);
  assert.equal(kept.advice.discard,'4p');assert.equal(kept.engine,'本机 S42');
  assert.equal(kept.cloudReview.action,'riichi 7z');assert.equal(kept.cloudReview.reported,'test-served');
  assert.equal(kept.cloudReceipt,undefined);assert.match(kept.guide.lesson,/test-served 提议立直打中/);
  choice='discard 1m';
  const other=await prepare(twoSafe),adopted=await api.takeCloud(other.cloudTicket,sender);
  assert.equal(adopted.advice.discard,'1m');assert.equal(adopted.cloudReceipt.reported,'test-served');
  choice='riichi 7z';
  const attack=await prepare(wide),wideReply=await api.takeCloud(attack.cloudTicket,sender);
  assert.equal(wideReply.advice.reach,true);assert.equal(wideReply.cloudReceipt.reported,'test-served');
  api.s42Native.ask=async()=>null;
  const fallback=await prepare(base),remote=await api.takeCloud(fallback.cloudTicket,sender);
  assert.equal(remote.advice.discard,'7z');assert.equal(remote.cloudReceipt.reported,'test-served');
  api.s42Native.ask=async()=>({key:'4p'});const before=requests;
  const hidden=await prepare({...twoSafe,cloudForeground:false});assert.equal(requests,before);assert.ok(hidden.cloudTicket);
  api.releaseCloud(hidden.cloudTicket,sender);assert.equal(requests,before);
  // An older S42 callback cannot create a request or cancel the newer hand.
  let resume;api.s42Native.ask=()=>new Promise(ok=>{resume=ok;});
  const old=prepare(twoSafe);api.s42Native.ask=async()=>({key:'4p'});
  const later=await prepare(base);resume({key:'4p'});const obsolete=await old;
  assert.equal(later.s42Reason,'protect_lead');assert.equal(requests,before);
  assert.ok(!api.planTickets.has(obsolete.cloudTicket));assert.equal(api.planTickets.size,0);
  const missing=await prepare(base,null);assert.equal(missing.s42Reason,undefined);assert.ok(missing.cloudNote);
  const inventory=vm.runInContext('cloudBoard',ctx)(base,test.items,test.menu,history);
  assert.throws(()=>cleanBoard({...inventory,s42Action:'discard 9m'}),{code:'invalid_board'});
  assert.throws(()=>cleanBoard({...inventory,eventRule:'fever',s42Action:'discard 4p'}),{code:'invalid_board'});
  api.setPlanStatus({enabled:false,sharing:false});api.planPipe.warm=async()=>true;
  api.s42Native.warm=async()=>false;
  const status=()=>new Promise(resolve=>listeners.some(cb=>cb({kind:'model-status'},{id:'test-page'},resolve)));
  assert.equal((await status()).retry,true);
  api.s42Native.warm=async()=>true;
  const warmed=await status();assert.equal(warmed.retry,false);assert.match(warmed.model,/S42/);
  console.log('Verified S42-only final choices, checked disagreements and actual receipts, valuable and equally safe alternatives, missing S42, hidden tabs and stale turns.');
}
integration().catch(e=>{console.error(e);process.exitCode=1;});
