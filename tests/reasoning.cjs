'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const timing=require('../extension/reasoning.js'),{PlanService}=require('../cloud/plan-service.cjs');
const ids=['low','medium','high','xhigh','max'];
const rows=[{slug:'gpt-6.2-astra',reasoningLevels:[...ids,'ultra'],defaultReasoning:'low'},{slug:'other',reasoningLevels:['medium'],defaultReasoning:'medium'},{slug:'fixed',reasoningLevels:[]}];
const charge=[3500,5000,7000,9000,12000],ponder=[8000,11000,14000,20000,26000];
const sample={players:4,seat:0,seatWind:0,roundWind:0,handNo:1,honba:0,sticks:0,remaining:58,scores:[25000,25000,25000,25000],
  hand:'1m 2m 3m 2p 3p 4p 1s 2s 3s 5s 6s 7z 7z 4z'.split(' '),drawn:'4z',doraIndicators:['9p'],rivers:[[],[],[],[]],
  melds:[[],[],[],[]],riichi:[],passedAfterRiichi:[[],[],[],[]],choices:['discard 4z','discard 1m'],calls:[],waits:[],efficiency:[]};
const ahead=[{when:'draw',tile:'4z',board:sample,plans:['discard 4z','discard 4z','discard 1m','discard 4z']}];
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'riichi-level-test-'));
const ext=path.resolve(__dirname,'../extension'),ctx=vm.createContext({performance,crypto:webcrypto,setTimeout,clearTimeout,queueMicrotask,chrome:{runtime:{onMessage:{addListener(){}}}}});
ctx.importScripts=(...names)=>names.forEach(n=>vm.runInContext(fs.readFileSync(path.join(ext,n),'utf8'),ctx,{filename:n}));
ctx.importScripts('worker.js');const wk=vm.runInContext('({setPlanStatus,cloudTicket,releaseCloud,planPipe})',ctx);
const sender={tab:{id:4},frameId:0,documentId:'clock'},state={...sample,kind:'rank',planWaitMs:1,planExpiresAt:0,cloudForeground:false,groups:[],blocked:[],threats:[]};
const items=sample.choices.map(a=>({type:1,key:a.slice(8),tile:a.slice(8)})),opts=items.map((c,i)=>({code:i,key:c.key}));
async function run(){
 let profile='one',sent=0,rejected=false,last;
 const client={getSession:async()=>({sharing:true,status:'connected',profileId:profile}),listModels:async()=>rows,
   streamResponse:async r=>{sent++;last=r;if(rejected)throw Object.assign(Error(),{status:400,param:'reasoning.effort'});
     return {text:'1',reportedModel:r.model,reportedEffort:r.reasoningEffort};}};
 const guest=new PlanService({...client,getSession:async()=>({sharing:false,status:'disconnected'})},tmp);
 for(const detailed of [false,true]){
   const state=await guest.status(detailed);assert.equal(state.enabled,false);assert.equal(state.sharing,false);
   assert.equal(state.status,'disconnected');assert.equal(state.reasoningByModel,undefined);assert.equal(state.error,undefined);
 }
 const service=new PlanService(client,tmp);
 let s=await service.configure({action:'enable',model:rows[0].slug});
 assert.deepEqual(s.reasoning,{turn:'low',ahead:'high',useBank:false});
 for(const [i,turn] of ids.entries()){
   const forecast=ids[ids.length-1-i],p={turn,ahead:forecast,useBank:true};
   s=await service.configure({action:'enable',model:rows[0].slug,reasoning:p,anticipate:true});
   assert.deepEqual(s.reasoning,p);assert.deepEqual(s.reasoningByModel[rows[0].slug],p);
   const c={start:100,baseMs:5000,bankMs:20000,budget:25000};
   assert.equal(timing.window(c,p,100).stop-100,charge[i]);
   assert.equal(timing.window(c,{...p,useBank:false},100).stop-100,Math.min(charge[i],3800));
   assert.equal(timing.window({...c,bankMs:0,budget:5000},p,100).stop-100,2650);
   assert.ok(timing.window({...c,baseMs:1500,bankMs:0,budget:1500},p,100).stop<100);
   assert.equal(timing.window({start:100,budget:0},p,100).stop-100,3500);
   assert.equal(timing.entry(turn).ahead,ponder[i]);
   const live=await service.choose(sample,Date.now()+10000);assert.equal(last.reasoningEffort,turn);assert.equal(live.reportedEffort,turn);
   const plan=await service.choose(ahead,Date.now()+10000,null,null,null,true);assert.equal(last.reasoningEffort,forecast);assert.equal(plan.requestedEffort,forecast);
   const receipts=await service.status(true);assert.equal(receipts.lastReply.reportedEffort,turn);assert.equal(receipts.lastAheadReply.reportedEffort,forecast);
   const before=sent;await service.choose(sample,Date.now()+10000);assert.equal(sent,before,'same setting may share its result');
   wk.setPlanStatus(s);
   const now=Date.now(),offerClock={...c,start:now-1000};
   const t=wk.cloudTicket({...state,offerClock},items,opts,{events:[]},performance.now(),'4/0/clock');
   assert.ok(t.cloudTicket);assert.equal(t.decisionBy,offerClock.start+charge[i]);assert.equal(t.reasoning.turn,turn);
   wk.releaseCloud(t.cloudTicket,sender);
 }
 const reload=new PlanService(client,tmp);
 s=await reload.status(true);assert.equal(s.reasoning.turn,'max');assert.equal(s.reasoning.ahead,'low');assert.ok(s.reasoning.useBank);
 const attempts=sent;
 await assert.rejects(reload.configure({action:'enable',model:rows[0].slug,reasoning:{turn:'ultra',ahead:'high',useBank:true}}),{code:'effort_unavailable'});
 assert.equal(sent,attempts,'catalog-only levels cannot start a paid request');
 await assert.rejects(reload.configure({action:'enable',model:'other',reasoning:{turn:'ultra',ahead:'medium',useBank:false}}),{code:'effort_unavailable'});
 assert.equal(reload.prefs().model,rows[0].slug);
 s=await reload.configure({action:'enable',model:'other'});assert.deepEqual(s.reasoning,{turn:'medium',ahead:'medium',useBank:false});
 s=await reload.configure({action:'enable',model:rows[0].slug});assert.equal(s.reasoning.turn,'max');
 rejected=true;await assert.rejects(reload.choose(sample,Date.now()+1000),{code:'effort_unavailable'});assert.equal(last.reasoningEffort,'max');
 const rejectedRow=(await reload.status(true)).models.find(m=>m.slug===rows[0].slug);
 assert.ok(rejectedRow.unavailableReasoningLevels.includes('max'));assert.ok(!timing.choices(rejectedRow).includes('max'));
 await reload.configure({action:'enable',model:'fixed',reasoning:{turn:'default',ahead:'default',useBank:false}});
 rejected=false;await reload.choose(sample,Date.now()+1000);assert.equal(last.reasoningEffort,undefined);
 profile='two';s=await reload.configure({action:'enable',model:rows[0].slug});assert.deepEqual(s.reasoning,{turn:'low',ahead:'high',useBank:false});assert.equal(s.anticipate,false);
 console.log('Verified all five available Astra levels on both phases, clock caps, bank opt-in, persistence, model/account isolation, disabled catalog-only ultra and model-specific rejection.');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(path.dirname(tmp)===path.resolve(os.tmpdir())&&path.basename(tmp).startsWith('riichi-level-test-'))fs.rmSync(tmp,{recursive:true,force:true});});
