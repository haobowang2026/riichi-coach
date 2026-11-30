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
  hand:'1m 2m 3m 4p 6p 7p 5s 6s 7s 2z 2z 7z 7z'.split(' '),groups:[],melds:0,step:0,roundNumber:2,furiten:false,riichi:false,
  visible:['8s'],indicators:['8p'],rivers:[[],[],['8s'],[]],tableMelds:[[],[],[],[]],openCounts:[0,0,0,0],threats:[],calls:[],selfKans:[],blocked:[],honba:0,sticks:0};
const sender={tab:{id:5},frameId:0,documentId:'test'},owner=a.ownerOf(sender);
const history={wind:0,dealer:0,honba:0,events:[{step:0,move:{type:'start',hand:s.hand,scores:s.scores,indicators:s.indicators},markers:s.indicators}]};
const planDir=fs.mkdtempSync(path.join(os.tmpdir(),'riichi-ponder-test-'));
async function run(){
  let calls=0,live=0,body,wire;
  const client={getSession:async()=>({sharing:true,profileId:'fixture',status:'connected'}),listModels:async()=>[{slug:'gpt-6.2-astra'}],
    streamResponse:async r=>{
      wire=r;
      if(r.reasoningEffort==='high'){calls++;const data=JSON.parse(r.input);assert.ok(data.cases&&data.cases.length<=4);
        assert.ok(data.cases.every(c=>c.byStrategy.length===4&&c.byStrategy.every(id=>c.alternatives[id-1])));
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
  assert.ok(p.branches.size>30&&p.cloudCount>=2);assert.ok(p.receipt.effort==='high');
  assert.ok(a.aheadSummary(p).examples.some(b=>b.when==='draw')&&a.aheadSummary(p).examples.some(b=>b.when!=='draw'));
  const outgoing=p.branches.values(),b=[...outgoing].find(r=>r.when==='draw'&&r.cloudAction);
  // No change to the wait position was needed to obtain this answer.
  assert.equal(a.startAhead({...s,step:1}, {...history,events:[...history.events,{step:1,move:{type:'draw',seat:0,tile:null}}]},sender).id,p.id);
  const draw={...a.aheadState(s,b),aheadRound:s.aheadRound,step:1,cloudForeground:true,planWaitMs:6300,modelWaitMs:190};
  const after={...history,events:[...history.events,{step:1,move:{type:'draw',seat:s.seat,tile:b.tile},markers:s.indicators}]};
  const menu=()=>{const items=a.trainedPolicy(draw);return a.cloudMenu(draw,items,a.modelOptions(draw,items));};
  const action=b.cloudAction,cut=action.split(' ')[1];
  a.s42Native.ask=async()=>({key:cut,reach:action.startsWith('riichi ')});
  const rsp=await a.prepareCloud(draw,a.trainedPolicy(draw),after,performance.now(),sender);
  assert.equal(rsp.prior.action,action);assert.equal(rsp.prior.step,0);assert.equal(rsp.prior.effort,'high');
  if(rsp.cloudTicket){const result=await a.takeCloud(rsp.cloudTicket,sender);assert.ok(result.cloudReceipt);assert.ok(JSON.parse(wire.input).earlierConditionalMove);}
  assert.ok(!a.aheadByView.has(owner));
  // Even after a pass or restore the host gets at most one speculation per hand/discard.
  a.startAhead(s,history,sender);await until(()=>a.aheadByView.get(owner).done);assert.equal(calls,1);
  const more={...draw,scores:[25000,23000,26000,26000]};assert.equal(a.takeAhead(more,after,owner,menu()),null);
  for(const delta of [{indicators:['1p']},{threats:[2]},{roundNumber:9},{furiten:true},{groups:[{tiles:['7z','7z','7z'],closed:false}],tableMelds:[[],[{tiles:['7z','7z','7z'],closed:false}],[],[]]}]){
    a.startAhead(s,history,sender);assert.equal(a.takeAhead({...draw,...delta},after,owner,menu()),null);
  }
  a.startAhead(s,history,sender);
  assert.equal(a.takeAhead(draw,{...after,events:[{...history.events[0],markers:['5z']},after.events[1]]},owner,menu()),null);
  const invalid=plain(body);invalid[0].tile='8z';await assert.rejects(service.choose(invalid,Date.now()+1000,null,null,null,true),{code:'invalid_board'});
  const illegal=plain(body);illegal[0].plans[1]='discard 8z';await assert.rejects(service.choose(illegal,Date.now()+1000,null,null,null,true),{code:'invalid_board'});
  const badClient={...client,streamResponse:async()=>({text:'[999]',reportedModel:'gpt-6.2-astra'})};
  const other=new PlanService(badClient,planDir);await assert.rejects(other.choose(body,Date.now()+1000,null,null,null,true),{code:'invalid_choice'});
  const unsupported=new PlanService({...client,streamResponse:async r=>{
    if(r.reasoningEffort==='high')throw Object.assign(Error(),{code:'subscription_sharing_unsupported_capability'});
    return {text:'1',reportedModel:r.model};
  }},planDir);
  await assert.rejects(unsupported.choose(body,Date.now()+1500,null,null,null,true),{code:'subscription_sharing_unsupported_capability'});
  assert.ok((await unsupported.choose(body[0].board,Date.now()+1500)).action);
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
    return new Promise(done=>{late=()=>done({data:{style:'value',actions:m.cases.map(c=>c.plans[2]),reportedModel:'late',reportedEffort:'high'}});});
  };
  a.lastAheadSpend.delete(owner);a.startAhead({...s,cloudForeground:false},history,sender);
  await until(()=>!!late);const stale=a.aheadByView.get(owner);
  a.startAhead({...s,threats:[0]},history,sender);late();
  await until(()=>a.aheadByView.get(owner).done);
  assert.ok(!stale.receipt&&stale.stopped&&!a.aheadByView.get(owner).receipt);
  assert.equal(cancelled,1);assert.equal(started,1);
  console.log(JSON.stringify({branches:p.branches.size,highCases:p.cloudCount,observedAheadBeforeOwnTurn:true,forecasts:calls,foreground:live,receipt:rsp.prior.effort,decision:rsp.prior.action,confirmedByS42:!!rsp.aheadAgreed}));
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{a.stopAhead(owner);if(path.dirname(planDir)===path.resolve(os.tmpdir())&&path.basename(planDir).startsWith('riichi-ponder-test-'))fs.rmSync(planDir,{recursive:true,force:true});});
