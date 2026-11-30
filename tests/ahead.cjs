'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),os=require('node:os'),{webcrypto}=require('node:crypto');
const {PlanService}=require('../cloud/plan-service.cjs');
const ext=path.resolve(__dirname,'../extension'),ctx=vm.createContext({performance,crypto:webcrypto,setTimeout,clearTimeout,queueMicrotask,chrome:{runtime:{onMessage:{addListener(){}}}}});
ctx.importScripts=(...files)=>files.forEach(n=>vm.runInContext(fs.readFileSync(path.join(ext,n),'utf8'),ctx,{filename:n}));
ctx.importScripts('worker.js');
const a=vm.runInContext('({startAhead,stopAhead,aheadSummary,aheadByView,lastAheadSpend,aheadCases,aheadState,planPipe,s42Native,setPlanStatus,ownerOf,prepareCloud,takeCloud,takeAhead,modelOptions,cloudMenu,trainedPolicy})',ctx);
const plain=o=>JSON.parse(JSON.stringify(o)),wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f){const end=Date.now()+10000;while(!f()){if(Date.now()>end)throw Error('waiting for ponder timed out');await wait(5);}}
const s={aheadRound:'test-hand',kind:'guide',players:4,seat:1,seatWind:1,wind:0,scores:[25000,24000,25000,26000],wall:45,
  hand:'3s 4s 6s 6s 2p 3p 4p 6p 7p 1m 2m 4m 4m'.split(' '),groups:[],melds:0,step:0,roundNumber:2,furiten:false,riichi:false,
  visible:['8s'],indicators:['8p'],rivers:[[],[],['8s'],[]],tableMelds:[[],[],[],[]],openCounts:[0,0,0,0],threats:[],calls:[],selfKans:[],blocked:[],honba:0,sticks:0};
const sender={tab:{id:5},frameId:0,documentId:'test'},owner=a.ownerOf(sender);
const history={wind:0,dealer:0,honba:0,events:[{step:0,move:{type:'start',hand:s.hand,scores:s.scores,indicators:s.indicators},markers:s.indicators}]};
const planDir=fs.mkdtempSync(path.join(os.tmpdir(),'riichi-ponder-test-'));
async function run(){
  let calls=0,live=0,body,wire,override;
  const client={getSession:async()=>({sharing:true,profileId:'fixture',status:'connected'}),listModels:async()=>[{slug:'gpt-6.2-astra'}],
    streamResponse:async r=>{
      wire=r;
      if(r.reasoningEffort==='high'){calls++;const data=JSON.parse(r.input);assert.ok(data.cases&&data.cases.length<=4);
        assert.ok(data.cases.every(c=>c.byStrategy.length===4&&c.byStrategy.every(id=>c.alternatives[id-1])));
        if(data.table){
          const ids=data.table.flatMap(g=>g.on);assert.equal(new Set(ids).size,body.table.length);
          override=body.table.find(r=>r.when==='draw'&&r.plans.some(m=>m!==r.plans[0])&&!body.examples.some(e=>e.tile===r.tile&&e.when===r.when));
          assert.ok(override);const slot=override.plans.findIndex(m=>m!==override.plans[0])+1;
          return {text:JSON.stringify([1,['D'+override.tile,slot]]),reportedModel:'gpt-6.2-astra',reportedEffort:'high'};
        }
        return {text:'1',reportedModel:'gpt-6.2-astra',reportedEffort:'high'};
      }
      live++;const p=JSON.parse(r.input);return {text:Object.keys(p.choices)[0],reportedModel:'gpt-6.2-astra',reportedEffort:'low'};
    }};
  const service=new PlanService(client,planDir);
  await service.configure({action:'enable',model:'gpt-6.2-astra'});
  await assert.rejects(service.choose([],Date.now()+2000,null,null,null,true),{code:'local'});
  const setting=await service.configure({action:'anticipate',enabled:true});assert.ok(setting.anticipate);
  a.setPlanStatus(setting);
  a.planPipe.rpc=async m=>{
    if(m.kind==='plan-release')return {data:true};
    if(m.kind==='plan-ahead'){body=plain(m.cases);return {data:await service.choose(body,m.expiresAt,null,null,null,true)};}
    if(m.kind==='plan-choice')return {data:await service.choose(plain(m.board),m.expiresAt)};
  };
  a.startAhead(s,history,sender);const p=a.aheadByView.get(owner);
  await until(()=>p.done&&p.receipt);
  assert.equal(calls,1);assert.equal(live,0);assert.equal(wire.reasoningEffort,'high');
  assert.ok(p.branches.size>30&&p.cloudCount>30);assert.ok(p.receipt.effort==='high');
  assert.ok(a.aheadSummary(p).examples.some(b=>b.when==='draw')&&a.aheadSummary(p).examples.some(b=>b.when!=='draw'));
  const b=p.branches.get('draw'+override.tile);
  assert.ok(!b.full&&b.cloudAction!==b.plans[0]);
  // No change to the wait position was needed to obtain this answer.
  assert.equal(a.startAhead({...s,step:1}, {...history,events:[...history.events,{step:1,move:{type:'draw',seat:0,tile:null}}]},sender).id,p.id);
  const draw={...a.aheadState(s,b),aheadRound:s.aheadRound,step:1,cloudForeground:true,planWaitMs:6300,modelWaitMs:190};
  const after={...history,events:[...history.events,{step:1,move:{type:'draw',seat:s.seat,tile:b.tile},markers:s.indicators}]};
  const menu=()=>{const items=a.trainedPolicy(draw);return a.cloudMenu(draw,items,a.modelOptions(draw,items));};
  const action=b.cloudAction,cut=action.split(' ')[1];
  let localQueries=0;
  a.s42Native.ask=async()=>{localQueries++;return {key:draw.hand.find(t=>t!==cut)};};
  const rsp=await a.prepareCloud(draw,a.trainedPolicy(draw),after,performance.now(),sender);
  assert.equal(rsp.prior.action,action);assert.equal(rsp.prior.step,0);assert.equal(rsp.prior.effort,'high');
  assert.equal(rsp.cloudTicket,undefined);assert.equal(rsp.cloudReceipt?.aheadStep,0);assert.equal(rsp.cloudReceipt.effort,'high');
  assert.equal(localQueries,0);assert.equal(live,0);assert.equal(rsp.advice.discard,cut);
  assert.ok(!a.aheadByView.has(owner));
  // Even after a pass or restore the host gets at most one speculation per hand/discard.
  a.startAhead(s,history,sender);await until(()=>a.aheadByView.get(owner).done);assert.equal(calls,1);
  const more={...draw,scores:[25000,23000,26000,26000]};assert.equal(a.takeAhead(more,after,owner,menu()),null);
  for(const delta of [{indicators:['1p']},{threats:[2]},{roundNumber:9},{furiten:true},{groups:[{tiles:['7z','7z','7z'],closed:false}],tableMelds:[[],[{tiles:['7z','7z','7z'],closed:false}],[],[]]}]){
    a.startAhead(s,history,sender);assert.equal(a.takeAhead({...draw,...delta},after,owner,menu()),null);
  }
  a.startAhead(s,history,sender);
  assert.equal(a.takeAhead(draw,{...after,events:[{...history.events[0],markers:['5z']},after.events[1]]},owner,menu()),null);
  const invalid=plain(body);invalid.table[0].tile='8z';await assert.rejects(service.choose(invalid,Date.now()+1000,null,null,null,true),{code:'invalid_board'});
  const illegal=plain(body);illegal.table[0].plans[1]='discard 8z';await assert.rejects(service.choose(illegal,Date.now()+1000,null,null,null,true),{code:'invalid_board'});
  const badClient={...client,streamResponse:async()=>({text:'[999]',reportedModel:'gpt-6.2-astra'})};
  const other=new PlanService(badClient,planDir);await assert.rejects(other.choose(body,Date.now()+1000,null,null,null,true),{code:'invalid_choice'});
  const unsupported=new PlanService({...client,streamResponse:async r=>{
    if(r.reasoningEffort==='high')throw Object.assign(Error(),{code:'subscription_sharing_unsupported_capability'});
    return {text:'1',reportedModel:r.model};
  }},planDir);
  await assert.rejects(unsupported.choose(body,Date.now()+1500,null,null,null,true),{code:'subscription_sharing_unsupported_capability'});
  assert.ok((await unsupported.choose(body.examples[0].board,Date.now()+1500)).action);
  const legacy=await service.choose(body.examples,Date.now()+1500,null,null,null,true);
  assert.equal(legacy.bound,undefined);assert.equal(legacy.actions.length,body.examples.length);
  await service.configure({action:'anticipate',enabled:false});await assert.rejects(service.choose(body,Date.now()+1000,null,null,null,true),{code:'local'});
  const san={...s,players:3,seat:1,hand:'1m 9m 1p 2p 3p 5p 6p 7p 7s 8s 9s 4z 4z'.split(' '),scores:[35000,35000,35000],rivers:[[],[],[]],tableMelds:[[],[],[]],openCounts:[0,0,0],kitaCounts:[0,0,0]};
  const all=a.aheadCases(san);assert.ok([...all.selected,...all.rest].every(c=>c.when!=='left'&&!/^[02-8]m$/.test(c.tile)));
  assert.ok(a.startAhead({...s,eventRule:'wild',wild:true},history,sender)===null);
  // Supersede an in-flight request. A late reply cannot revive a discarded
  // plan or spend again for the same 13 tiles after an opponent declares.
  let late,cancelled=0,started=0;
  a.planPipe.rpc=m=>{
    if(m.kind==='plan-release'){cancelled++;return Promise.resolve({data:true});}
    assert.equal(m.kind,'plan-ahead');started++;
    return new Promise(done=>{late=()=>done({data:{bound:true,style:'value',slots:m.cases.table.map(()=>2),actions:m.cases.table.map(c=>c.plans[2]),reportedModel:'late',reportedEffort:'high'}});});
  };
  a.lastAheadSpend.delete(owner);a.startAhead({...s,cloudForeground:false},history,sender);
  await until(()=>!!late);const stale=a.aheadByView.get(owner);
  a.startAhead({...s,threats:[0]},history,sender);late();
  await until(()=>a.aheadByView.get(owner).done);
  assert.ok(!stale.receipt&&stale.stopped&&!a.aheadByView.get(owner).receipt);
  assert.equal(cancelled,1);assert.equal(started,1);
  late=null;a.lastAheadSpend.delete(owner);a.startAhead(s,history,sender);await until(()=>!!late);
  const pending=await a.prepareCloud({...draw,cloudForeground:false},a.trainedPolicy(draw),after,performance.now(),sender);
  assert.ok(pending.awaitingPlan&&pending.cloudTicket);
  const pendingResult=a.takeCloud(pending.cloudTicket,sender,false);late();
  const joined=await pendingResult;assert.equal(joined.cloudReceipt?.aheadStep,0);assert.equal(joined.cloudReceipt.reported,'late');
  assert.equal(live,0);
  console.log(JSON.stringify({listed:p.cloudCount,examples:body.examples.length,override:rsp.prior.action,zeroLiveRequests:true,joinedPending:true,reportedEffort:rsp.cloudReceipt.effort}));
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{a.stopAhead(owner);if(path.dirname(planDir)===path.resolve(os.tmpdir())&&path.basename(planDir).startsWith('riichi-ponder-test-'))fs.rmSync(planDir,{recursive:true,force:true});});
