// Only numeric game facts and enumerated moves cross the cloud boundary.
const planPipe=coachNativePipe('org.riichicoach.desktop.plan',()=>{
  planStatusAt=0;planGeneration++;meldPlans.clear();clearAhead();
  for(const t of planTickets.values()){t.retired=true;}planTickets.clear();
  for(const view of planViews)if(view.name==='riichi-coach-view')try{view.postMessage({kind:'coach-link-lost'});}catch{}
});
const planViews=new Set(),planTickets=new Map(),meldPlans=new Map();
let planGeneration=0,planStatusAt=0,profileLookup=null;
function setPlanStatus(state,notify=false){
  if(!state)return;
  const old=planPipe.state;
  const reasoning=state.reasoning||coachReasoning.preferences({slug:state.model});
  const changed=!old || !!old.enabled!==!!state.enabled || !!old.sharing!==!!state.sharing || old.model!==state.model || !!old.anticipate!==!!state.anticipate||
    old.reasoning?.turn!==reasoning.turn||old.reasoning?.ahead!==reasoning.ahead||old.reasoning?.useBank!==reasoning.useBank;
  planPipe.state={enabled:!!state.enabled,sharing:!!state.sharing,anticipate:state.anticipate===true,reasoning,status:state.status,model:state.model||'',error:state.error||null,
    transportReady:state.transportReady===true,networkVerified:state.networkVerified===true};
  planStatusAt=Date.now();
  if(changed||notify){
    planGeneration++;meldPlans.clear();clearAhead();for(const ticket of planTickets.values())retireCloud(ticket);
    for(const view of planViews)try{view.postMessage({kind:'coach-engine-changed'});}catch{}
  }
}
async function lookupPlan(detail=false,fresh=false){
  if(!detail && profileLookup)return profileLookup;
  const action=readPlan(detail,fresh);
  if(detail)return action;
  profileLookup=action;
  try{return await action;}finally{if(profileLookup===action)profileLookup=null;}
}
async function readPlan(detail,fresh){
  if(!await planPipe.warm(5000))return null;
  if(!detail && !fresh && planPipe.state && Date.now()-planStatusAt<15000)return planPipe.state;
  const m=await planPipe.rpc({kind:'plan-status',detail,verify:detail && fresh===true},detail?23000:1600);
  if(m?.error)return detail?{error:m.error}:planPipe.state?{...planPipe.state,error:m.error,transportReady:false,networkVerified:false}:null;
  if(!m && fresh)return null;
  if(m?.data)setPlanStatus(m.data);
  return detail?m?.data||null:planPipe.state;
}
chrome.runtime.onConnect?.addListener(view=>{
  if(view.name!=='riichi-coach-view' && view.name!=='riichi-plan-settings')return;
  planViews.add(view);
  if(view.name==='riichi-coach-view'){void lookupPlan().catch(()=>{});void s42Native.warm().catch(()=>{});}
  view.onDisconnect.addListener(()=>{
    planViews.delete(view);
    if(view.sender){const owner=ownerOf(view.sender);meldPlans.delete(owner);stopAhead(owner);lastAheadSpend.delete(owner);}
    if(![...planViews].some(v=>v.name==='riichi-coach-view'))s42Pipe.close();
    if(!planViews.size){for(const ticket of planTickets.values())retireCloud(ticket);meldPlans.clear();planPipe.close();planStatusAt=0;}
  });
});
function planSetup(sender){
  return sender.id===chrome.runtime.id && (sender.url||'').split(/[?#]/)[0]===chrome.runtime.getURL('plan.html');
}
function loadedReceipt(sender){
  if(!planPipe.state || sender.id!==chrome.runtime.id)return;
  const path=(sender.url||'').split(/[?#]/)[0];
  const surface=path===chrome.runtime.getURL('upgrade.html')?'upgrade':path===chrome.runtime.getURL('plan.html')?'settings':sender.tab?'game':null;
  if(surface)void planPipe.rpc({kind:'plan-loaded',surface,version:chrome.runtime.getManifest().version,extension:chrome.runtime.id},1000);
}
function cloudMenu(s,items,options){
  if(eventTurns.custom(s))return new Map(items.map(c=>[c.key,{key:c.key}]));
  const menu=new Map(),byKey=new Map(items.map(c=>[c.key,c]));
  function cut(verb,c,reach=false){
    const action=verb+' '+c.tile,options=coachEvents.origins(s,c.tile);
    const entry=reach?{key:c.key,reach}:{key:c.key};
    menu.set(action,options.length?{...entry,origin:options[0]}:entry);
    if(options.length===2)menu.set(action+' held',{...entry,origin:'held'});
    if(reach&&s.eventRule==='stake')for(const bet of coachEvents.bets(s).filter(n=>n>1000))menu.set(action+' bet'+bet,{...entry,bet});
    if(s.eventRule==='night'&&s.scores[s.seat]>=(reach?2000:1000))menu.set(action+' hidden',{...entry,hide:true});
  }
  for(const opt of options){
    const c=byKey.get(opt.key);
    if(opt.kita)menu.set('kita',{key:opt.key});
    else if(opt.code===37)cut('riichi',c,true);
    else if(opt.type)menu.set((opt.type===4?'ankan ':'kakan ')+modelTiles[opt.tileCode],{key:opt.key});
    else if(opt.code===45)menu.set('pass',{key:opt.key});
    else if(c?.type===1)cut('discard',c);
    else if(c?.type===5)menu.set('daiminkan '+c.used.join(' '),{key:c.key});
    else if(c&&(c.type===2||c.type===3)){
      const blocked=kuikae(s.tile,c.used,c.type);
      for(const t of new Set(c.hand))if(!blocked.includes(normal(t))){
        const label=(c.type===2?'chi ':'pon ')+c.used.join(' ')+' then '+t;
        menu.set(label,{key:c.key,follow:[t]});
      }
    }
  }
  return menu;
}
// One-ply check for an open hand without an established value-honor set.
// Count a draw only if some legal subsequent discard leaves a live, ordinary
// ron wait. Returning null means the optional calculation was not completed.
function openTenpaiDraws(hand,groups,s,known,firstOut,deadline){
  const rivers=s.rivers.slice();
  if(firstOut)rivers[s.seat]=[...rivers[s.seat],firstOut];
  const next={...s,rivers};
  let copies=0;
  for(const draw of shapeDraws(hand,groups,s,known,1)){
    if(!draw.left)continue;
    const drawn=[...hand,draw.tile],newKnown={...known,[draw.tile]:(known[draw.tile]||0)+1};
    for(const out of new Set(drawn.map(normal))){
      if(performance.now()>=deadline)return null;
      const after=drawn.slice();after.splice(after.findIndex(t=>normal(t)===out),1);
      if(xiangting(shapeFor(after,groups))!==0)continue;
      const ready=evaluate(after,groups,next,newKnown,out);
      if(!ready.furiten && ready.yakuOuts>0){copies+=draw.left;break;}
    }
  }
  return copies;
}
// A pon may leave several legal tenpai discards. Send one additional line
// only when actual live mangan ron waits improve over the default follow.
function southPonAlternative(s,c,known,menu,deadline){
  if(c.type!==3||c.metrics.distance!==0||performance.now()>=deadline)return null;
  const limit=s.seatWind===0?12000:8000,threat=threats(s);
  const big=r=>r.wins.reduce((n,w)=>n+(w.ron>=limit?w.left:0),0);
  const base=c.ready||(c.ready=readyValue(afterMove(c),c.groups,s,known,c.follow));
  const benchmark=big(base),risk=danger(c.follow,s,threat);
  let best=null,most=benchmark;
  for(const follow of new Set(c.hand)){
    if(performance.now()>=deadline)break;
    if(follow===c.follow||!menu.has('pon '+c.used.join(' ')+' then '+follow)||danger(follow,s,threat)>risk)continue;
    const alt={...c,follow,ready:null,plans:null},hand=afterMove(alt);
    if(xiangting(shapeFor(hand,c.groups))!==0)continue;
    const ready=readyValue(hand,c.groups,s,known,follow),large=big(ready);
    if(large<=benchmark||large<most||large===most&&best&&ready.mass<=best.ready.mass)continue;
    alt.ready=ready;alt.metrics=evaluate(hand,c.groups,s,known,follow);
    best=alt;most=large;
  }
  return best;
}
function decisionEvidence(s,items,menu){
  const known=knownCounts(s),calls=[],waits=[],finishes=[],deadline=performance.now()+35;
  const measured=items.slice();
  if(s.kind==='call'&&coachEvents.sanmaStyle(s)==='value'){
    const until=performance.now()+10;
    for(const c of items){
      const alternate=southPonAlternative(s,c,known,menu,until);
      if(alternate)measured.push(alternate);
    }
  }
  for(const c of measured){
    const m=c.metrics;
    let action;
    if(c.type===1)action='discard '+c.tile;
    else if(c.type===0)action='pass';
    else if(c.type===5)action='daiminkan '+c.used.join(' ');
    else action=(c.type===2?'chi ':'pon ')+c.used.join(' ')+' then '+c.follow;
    if(!menu.has(action))continue;
    const hand=afterMove(c),out=c.type===1?c.tile:c.follow;
    if(s.kind==='call'){
      const fixedValueHan=c.groups.reduce((han,g)=>{
        const t=normal(g.tiles[0]);if(t[1]!=='z')return han;
        return han+Number(+t[0]>=5)+Number(+t[0]===s.wind+1)+Number(+t[0]===s.seatWind+1);
      },0);
      const bonus=hand.concat(c.groups.flatMap(g=>g.tiles)).reduce((sum,t)=>sum+tileCost(t,s),northBonus(s,s.seat));
      const live=m.open && m.distance===1 && !fixedValueHan && performance.now()<deadline ?
        openTenpaiDraws(hand,c.groups,s,known,out,deadline):null;
      calls.push([action,m.distance,m.outs,!m.open,fixedValueHan,bonus,live]);
    }
    // Pre-kan shapes await a replacement draw. Their final score is unknown.
    if(m.distance!==0 || c.type===5 || s.players===3&&!coachEvents.sanmaStyle(s))continue;
    const origins=c.type===1?coachEvents.origins(s,c.tile):[];
    for(const [i,origin] of (origins.length?origins:[null]).entries()){
      const value=!origin && c.ready || readyValue(hand,c.groups,s,known,out,origin);
      for(const plan of value.plans||[value,value.alternative].filter(Boolean)){
        const label=(plan.reach && c.type===1?'riichi '+c.tile:action)+(i===1?' held':'')+
          (s.eventRule==='stake'&&plan.reach&&c.type===1&&plan.bet>1000?' bet'+plan.bet:'');
        if(!menu.has(label))continue;
        const scores=plan.wins.filter(w=>w.ron>0).map(w=>w.ron);
        const limit=s.seatWind===0?12000:8000;
        const bigOuts=plan.wins.reduce((n,w)=>n+(w.ron>=limit?w.left:0),0);
        const row=[label,plan.ronOuts,scores.length?Math.min(...scores):0,Math.max(0,...plan.wins.map(w=>w.ronMax??w.ron)),Math.round(plan.mean),bigOuts];
        if(s.players===3){
          const ownDraw=plan.wins.filter(w=>w.tsumo>0);
          row.push(ownDraw.reduce((n,w)=>n+w.left,0),ownDraw.length?Math.min(...ownDraw.map(w=>w.tsumo)):0,Math.max(0,...ownDraw.map(w=>w.tsumo)));
        }
        waits.push(row);
        if(closingHand(s)){
          const p=placementOuts(s,plan);
          finishes.push([label,p.first,p.up,p.live]);
        }
      }
    }
    if(s.eventRule==='night'&&c.type===1){
      const hidden=readyValue(hand,c.groups,s,known,out,null,true);
      for(const p of hidden.plans){
        const label=(p.reach?'riichi ':'discard ')+out+' hidden';if(!menu.has(label))continue;
        const pts=p.wins.filter(w=>w.ron>0).map(w=>w.ron),limit=s.seatWind===0?12000:8000;
        waits.push([label,p.ronOuts,pts.length?Math.min(...pts):0,Math.max(0,...pts),Math.round(p.mean),p.wins.reduce((n,w)=>n+(w.ron>=limit?w.left:0),0)]);
      }
    }
  }
  const value=valueEvidence(s,items,menu);
  const opponents=threats(s);
  const pressure=opponents.filter(i=>openPressure(s,i)>0);
  const riverRiskRows=opponents.length&&regularDesk(s)?items.filter(c=>c.type===1).map(c=>
    ['discard '+c.tile,opponents.reduce((n,i)=>n+riverRisk(s,c.tile,i,known),0)]):[];
  return {calls,waits,...(value?{value}: {}),...(pressure.length?{pressure}:{}),
    ...(riverRiskRows.length?{riverRiskRows}:{}),...(finishes.length?{finishes}:{})};
}
function cloudBoard(s,items,menu,history){
  const melds=s.tableMelds||Array.from({length:s.players},(_,i)=>i===s.seat?s.groups:[]);
  const last=history?.events?.at(-1)?.move;
  const opponents=threats(s);
  const north=canExtractNorth(s)?afterNorth(s):null,custom=eventTurns.custom(s);
  const eventContext={};
  if(s.eventRule)for(const key of ['dragonSeat','outSeats','starPool','openTiles','fateCounts','gaps','burstState','spellCode','returnGroups','wild','reachBet','doubleReach','afterReachCuts'])
    if(s[key]!==undefined)eventContext[key]=s[key];
  const chants=s.chants,calledRiver=chants && last?.type==='discard' && s.kind==='call'?
    coachEvents.chants({...history,events:history.events.slice(0,-1)},s.players)?.[last.seat]:null;
  const eventMoves=custom?items.map(c=>[c.key,c.d,c.outs,c.score,
    ...(c.ready?[c.ready.status,c.ready.tsumoOuts]:c.openUnclear?['open-unclear',0]:[])]):null;
  const wildWaits=custom?items.filter(c=>c.ready).map(c=>{
    const r=c.ready;return [c.key,r.ronOuts,r.low,r.high,r.mean,r.bigOuts];
  }):[];
  return {players:s.players,seat:s.seat,seatWind:s.seatWind,roundWind:s.wind,handNo:(s.seat-s.seatWind+s.players)%s.players+1,
    honba:s.honba||0,sticks:s.sticks||0,remaining:s.wall,scores:s.scores,hand:s.hand,doraIndicators:s.indicators,
    rivers:s.rivers,melds:melds.map(r=>r.map(g=>({tiles:g.tiles,closed:!!g.closed}))),
    riichi:s.threats,passedAfterRiichi:s.passedRiichi||Array.from({length:s.players},()=>[]),furiten:!!s.furiten,offered:s.tile||null,drawn:s.lastDraw||null,
    ...(s.eventRule?{eventRule:s.eventRule,eventContext}:{}),...(custom?{eventPhase:s.kind,eventMoves}:{}),...(chants?{chantRows:chants,
      chantCutHan:[1,2].map(n=>coachEvents.chantHan(coachEvents.advance(chants[s.seat],n))),
      ...(calledRiver?{chantAfterClaim:calledRiver}:{})}:{}),
    ...(s.players===3?{kitaCounts:s.kitaCounts,...(s.matchLength?{matchLength:s.matchLength}:{})}:{}),...(north?{afterKita:[north.distance,north.outs]}:{}),
    fromSeat:s.kind==='call' && last?.type==='discard'?last.seat:null,
    efficiency:items.filter(c=>c.type===1).map(c=>[c.tile,c.metrics.distance,c.metrics.outs,c.metrics.yakuOuts,
      tileCost(c.tile,s),opponents.filter(i=>safeFor(c.tile,s,i)),!!c.metrics.furiten]),
    ...(custom?{calls:[],waits:wildWaits}:decisionEvidence(s,items,menu)),choices:[...menu.keys()].sort()};
}
function ownerOf(sender){return [sender.tab?.id,sender.frameId,sender.documentId||''].join('/');}
const tileSetKey=tiles=>[...tiles].sort().join(',');
const meldKey=groups=>groups.map(g=>[!!g.closed,tileSetKey(g.tiles)]);
function publicPosition(s){
  return JSON.stringify([s.eventRule,s.matchLength,!!s.rankedRedFives,s.dragonSeat,s.outSeats,s.starPool,s.openTiles,s.fateCounts,s.spellCode,s.burstState,s.roundNumber,s.players,s.seat,s.wind,s.seatWind,s.honba,s.sticks,s.wall,s.scores,s.indicators,
    s.rivers,s.threats,s.passedRiichi,!!s.riichi,!!s.furiten,s.kitaCounts,s.tableMelds?.map((g,i)=>i===s.seat?null:meldKey(g))]);
}
function rememberMeld(t,pick,receipt){
  if(t.s.kind!=='call' || t.s.eventRule&&!['eclipse','fever','wild'].includes(t.s.eventRule))return;
  meldPlans.delete(t.owner);
  if(!receipt.reported || ![2,3].includes(pick?.type))return;
  const offer=t.history.events.at(-1)?.move;
  if(offer?.type!=='discard' || offer.tile!==t.s.tile)return;
  meldPlans.set(t.owner,{step:t.s.step,expires:Date.now()+30000,round:t.s.roundNumber,state:publicPosition(t.s),
    prefix:JSON.stringify(t.history.events),type:pick.type===2?'chi':'pon',from:offer.seat,tile:offer.tile,
    used:tileSetKey(pick.used),hand:tileSetKey(pick.hand),groups:JSON.stringify(meldKey(pick.groups)),
    visible:tileSetKey([...t.s.visible,...pick.used]),discard:pick.follow,receipt});
}
function continuedMeld(s,items,options,history,start,owner){
  const p=meldPlans.get(owner);if(!p)return null;
  if(p.round===s.roundNumber && p.step===s.step && Date.now()<p.expires)return null;
  const move=history?.events?.at(-1)?.move;
  const discard=s.eventRule==='wild'?items.find(c=>c.key==='discard '+p.discard):items.find(c=>c.type===1&&c.tile===p.discard);
  const eligible=s.kind==='rank' && p.step+1===s.step && p.expires>Date.now() && !s.allowReach && !s.selfKans?.length && !s.canKita &&
    !s.lastDraw && !s.calls?.length && move?.type===p.type && move.seat===s.seat && discard && publicPosition(s)===p.state &&
    tileSetKey(s.hand)===p.hand && tileSetKey(s.visible)===p.visible && JSON.stringify(meldKey(s.groups))===p.groups &&
    JSON.stringify(history.events.slice(0,-1))===p.prefix;
  if(eligible && move.tiles?.length===3 && move.from?.length===3){
    const other=move.from.findIndex(i=>i!==s.seat);
    const used=move.tiles.filter((_,i)=>move.from[i]===s.seat);
    const chosen=used.length===2 && move.from[other]===p.from && move.tiles[other]===p.tile && tileSetKey(used)===p.used &&
      verifiedPick(s,items,{key:discard.key},options);
    if(chosen){
      const result=decisionReply(s,items,chosen,start,'ChatGPT 订阅 · '+p.receipt.reported+(s.players===3?' · 三麻':s.eventRule?' · '+coachEvents.names[s.eventRule]:'')+' · 鸣牌时已选');
      if(result.rechecked){meldPlans.delete(owner);return result;}
      return {...result,cloudReceipt:{...p.receipt,fromStep:p.step}};
    }
  }
  meldPlans.delete(owner);return null;
}
function retireCloud(t){
  t.retired=true;planTickets.delete(t.id);
  if(t.pendingAhead&&t.pendingAhead.job===aheadByView.get(t.owner))stopAhead(t.owner);
  if(t.sent && !t.settled)void planPipe.rpc({kind:'plan-release',ticket:t.id},350);
}
function releaseCloud(ticket,sender){
  const t=planTickets.get(ticket);
  if(t && t.owner===ownerOf(sender))retireCloud(t);
}
function cloudTicket(s,items,options,history,start,owner,defer=false){
  if(!planPipe.state.sharing)return {cloudNote:'套餐尚未授权'};
  if(planPipe.state.error)return {cloudNote:planPipe.state.error.message};
  if(!history)return {cloudNote:'当前手牌记录待同步'};
  // Do not spend plan usage for automatic wins, idle/hidden windows or a
  // forced action. A real foreground decision gets at most one request.
  const age=performance.now()-start;
  const now=Date.now(),policy=planPipe.state.reasoning||coachReasoning.preferences({slug:planPipe.state.model});
  const cap=coachReasoning.entry(policy.turn).turn;
  const clock=s.offerClock&&Number.isFinite(s.offerClock.start)&&s.offerClock.start<=now+1000?
    coachReasoning.window(s.offerClock,policy,now):null;
  const expiresAt=clock?Math.min(now+cap,clock.stop-60):
    Math.min(now+Math.min(cap,Math.max(0,(s.planWaitMs||0)-age)),Number.isFinite(s.planExpiresAt)?s.planExpiresAt:Infinity);
  if(expiresAt-now<350)return {cloudNote:'操作时间较短，已用本机建议'};
  const menu=cloudMenu(s,items,options);
  if(menu.size<2)return {};
  for(const t of planTickets.values())if(now>=t.expiresAt || t.owner===owner)retireCloud(t);
  const t={id:crypto.randomUUID(),owner,generation:planGeneration,s,items,options,menu,start,history,expiresAt};
  planTickets.set(t.id,t);
  if(s.cloudForeground===true&&!defer)queueMicrotask(()=>startCloud(t));
  return {cloudTicket:t.id,cloudWaitMs:Math.max(0,expiresAt-Date.now()),decisionBy:clock?.stop??expiresAt,reasoning:policy};
}
function fromCloudPlan(s,items,options,menu,prior,start,owner,history){
  if(!prior?.exact||!prior.covered||!prior.receipt?.reported||!planPipe.state?.sharing||!planPipe.state.anticipate)return null;
  const pick=verifiedPick(s,items,menu.get(prior.action),options);
  if(!pick)return null;
  const receipt={...prior.receipt,aheadStep:prior.step};
  const result=decisionReply(s,items,pick,start,'ChatGPT 订阅 · '+receipt.reported+(s.players===3?' · 三麻':s.eventRule?' · '+coachEvents.names[s.eventRule]:''));
  if(result.rechecked){meldPlans.delete(owner);return {...result,prior:{...prior,exact:false}};}
  if(aheadAction(result.advice)!==prior.action)return null;
  rememberMeld({s,history,owner},pick.pick,receipt);
  return {...result,prior,cloudReceipt:receipt};
}
async function prepareCloud(s,items,history,start,sender){
  const owner=ownerOf(sender),options=modelOptions(s,items);
  const synced=history?.events?.length && history.events.at(-1).step===s.step?history:null;
  const carried=planPipe.state?.sharing && synced && continuedMeld(s,items,options,synced,start,owner);
  if(carried){stopAhead(owner);return carried;}
  const aheadMenu=aheadByView.has(owner)?cloudMenu(s,items,options):null;
  const match=aheadMenu?takeAhead(s,synced,owner,aheadMenu,items,true):null,prior=match?.prior;
  const planned=fromCloudPlan(s,items,options,aheadMenu,prior,start,owner,synced);
  if(planned){
    for(const t of planTickets.values())if(t.owner===owner)retireCloud(t);
    return planned;
  }
  const budget=Math.min(90,Math.max(0,(s.modelWaitMs??0)-(performance.now()-start)));
  const available=s.players===4 && (!s.eventRule||coachEvents.ordinary(s.eventRule)) && synced && budget>=15 && options.length>1;
  const mode=available?s42ReviewMode(s,items):null;
  const consult=available&&(s.cloudForeground===true||!!mode||!!prior?.reported);
  // Reserve the original deadline before asking the specialist so a new turn
  // can retire this one even while S42 is running. Other turns start both now.
  const deferred=!!mode||!!match?.job;
  const ticket=cloudTicket(s,items,options,synced,start,owner,deferred);
  const t=planTickets.get(ticket.cloudTicket);
  if(t&&prior?.reported)t.ahead=prior;
  if(match?.job){
    if(t)t.pendingAhead=match;
    else if(aheadByView.get(owner)===match.job)stopAhead(owner);
  }
  let preferred=null;
  if(consult){
    const answer=await s42Native.ask({kind:s.kind,round:synced,seat:s.seat,hand:s.hand,step:s.step,options},budget).catch(()=>null);
    preferred=verifiedPick(s,items,answer,options);
  }
  const local=decisionReply(s,items,preferred,start);
  if(prior)local.prior=prior;
  if(deferred&&t&&!t.retired&&t.generation===planGeneration){
    let policy;
    // Incomplete scoring evidence can still use the normal cloud comparison.
    try{policy=assessS42(s,items,t.menu,mode,preferred,local);}catch{}
    if(policy?.direct&&!planPipe.state.anticipate){retireCloud(t);return confirmedS42(local,policy);}
    if(policy)t.specialist={local,policy};
    if(preferred?.pick?.type===1){
      const action=(preferred.reach?'riichi ':'discard ')+preferred.pick.tile;
      if(!s.eventRule&&t.menu.has(action))t.s42Action=action;
    }
    if(s.cloudForeground===true)setTimeout(()=>startCloud(t),0);
  }
  return {...local,...ticket,...(t?.pendingAhead?{awaitingPlan:true}:{})};
}
async function takeCloud(ticket,sender,foreground=true){
  const t=planTickets.get(ticket);
  if(!t || t.owner!==ownerOf(sender))return {cloudNote:'本巡已结束'};
  if(foreground)t.foreground=true;
  try{return await startCloud(t);}
  finally{if(planTickets.get(ticket)===t)planTickets.delete(ticket);}
}
function startCloud(t){
  if(!t.promise)t.promise=fetchCloud(t).catch(()=>({cloudNote:'云端暂不可用',cloudCode:'connection'})).finally(()=>{t.settled=true;});
  return t.promise;
}
async function fetchCloud(t){
  if(t.retired || t.generation!==planGeneration || !planPipe.state?.enabled)return {cloudNote:'本巡已结束'};
  const match=t.pendingAhead;
  if(match){
    const left=t.expiresAt-Date.now();
    if(left>0){
      let timer;
      try{await Promise.race([match.job.cloudWork,new Promise(resolve=>{timer=setTimeout(resolve,left);})]);}
      finally{clearTimeout(timer);}
    }
    const valid=!t.retired&&t.generation===planGeneration&&planPipe.state?.enabled&&
      !match.job.stopped&&aheadByView.get(t.owner)===match.job&&Date.now()<t.expiresAt;
    const prior=valid?match.read():null;
    t.pendingAhead=null;
    if(aheadByView.get(t.owner)===match.job&&(t.s.kind!=='call'||match.job.inflight))stopAhead(t.owner);
    if(t.retired||t.generation!==planGeneration||!planPipe.state?.enabled)return {cloudNote:'本巡已结束'};
    const planned=fromCloudPlan(t.s,t.items,t.options,t.menu,prior,t.start,t.owner,t.history);
    if(planned)return planned;
    if(prior?.reported)t.ahead=prior;
    if(!t.foreground&&!t.s.cloudForeground)return {cloudNote:'当前分支需要按实牌复核'};
  }
  if(t.expiresAt-Date.now()<150)return {cloudNote:'云端超时',cloudCode:'timeout'};
  const board=cloudBoard(t.s,t.items,t.menu,t.history);
  if(t.s.kind==='rank'&&coachEvents.sanmaStyle(t.s)==='value'&&t.expiresAt-Date.now()>=650){
    const seed=valuePlan(t.s,t.items)?.pick?.tile||rankDiscards(t.s)?.discard;
    const projection=seed&&southValueLookahead(t.s,t.items,seed,{budgetMs:24});
    if(projection?.rows?.length>=2)board.southLookahead={denominator:projection.denominator,...(projection.rankedRedFives?{rankedRedFives:true}:{}),
      rows:projection.rows.map(r=>['discard '+r.tile,r.bigPaths,r.winPaths,r.pointMass])};
  }
  if(t.s.kind==='rank'&&(!t.s.eventRule||coachEvents.ordinary(t.s.eventRule))&&t.expiresAt-Date.now()>=450){
    const cached=turnForecasts.get(t.items);
    const primary=t.s42Action?.split(' ')[1]||cached?.tile||valuePlan(t.s,t.items)?.pick?.tile||t.items.find(c=>c.type===1)?.tile;
    const forecast=turnForecast(t.s,t.items,primary,null,t.s42Action?.startsWith('riichi ')||false,10);
    if(forecast){
      board.drawProjection={unseen:forecast.unseen,draws:forecast.draws,rows:forecast.rows.map(r=>[
        (forecast.reachTile===r.tile?'riichi ':'discard ')+r.tile,r.distance,r.outs,r.both==null?null:Math.round(r.both*10000)])};
    }
  }
  const left=t.expiresAt-Date.now();
  if(left<150)return {cloudNote:'云端超时',cloudCode:'timeout'};
  if(t.s42Action)board.s42Action=t.s42Action;
  if(t.ahead?.exact&&t.menu.has(t.ahead.action)){board.aheadAction=t.ahead.action;board.aheadStyle=t.ahead.style;}
  t.sent=true;
  const m=await planPipe.rpc({kind:'plan-choice',ticket:t.id,board,expiresAt:t.expiresAt},left);
  if(t.retired || t.generation!==planGeneration || !planPipe.state?.enabled)return {cloudNote:'本巡已结束'};
  if(!m && Date.now()+50<t.expiresAt)return {cloudNote:'订阅连接未就绪',cloudCode:'connection'};
  if(!m || Date.now()>=t.expiresAt)return {cloudNote:'云端超时',cloudCode:'timeout'};
  if(m.error)return {cloudNote:m.error.stage==='catalog' && m.error.code==='timeout'?'等待模型目录超时':m.error.message||'云端暂不可用',cloudCode:m.error.code};
  const selected=t.menu.get(m.data?.action);
  const preferred=verifiedPick(t.s,t.items,selected,t.options);
  if(!preferred)return {cloudNote:'云端动作未通过牌桌校验',cloudCode:'invalid_choice'};
  const requested=m.data.requestedModel||m.data.model;
  const reported=m.data.reportedModel||null;
  const receipt={requested,reported,ms:m.data.ms,tier:m.data.reportedTier||null,transport:m.data.timing?.transport||null,
    effort:m.data.reportedEffort||null,requestedEffort:m.data.requestedEffort||null};
  if(t.specialist?.policy.blocked.has(m.data.action)){
    return confirmedS42(t.specialist.local,t.specialist.policy,{...receipt,action:m.data.action});
  }
  const label=(reported||('请求 '+requested))+(['fast','priority'].includes(m.data.reportedTier)?' · Fast':'')+
    (t.s.players===3?' · 三麻':t.s.eventRule?' · '+coachEvents.names[t.s.eventRule]:'');
  const result=decisionReply(t.s,t.items,preferred,t.start,'ChatGPT 订阅 · '+label);
  if(result.rechecked){meldPlans.delete(t.owner);return result;}
  if(result.advice?.pass && board.calls.some(row=>row[0]==='pass' && row[3])){
    const noRon=board.calls.find(row=>row[0].includes(' then ') && row[6]===0 && row[1]===1 && row[2]>0);
    if(noRon){
      const follow=noRon[0].split(' then ')[1],call=noRon[0].startsWith('pon ')?'碰':'吃';
      const line=call+guideTile(t.s.tile)+'后打'+guideTile(follow)+'仍为一向听，'+noRon[2]+'枚未见进张均不能直接变成可普通荣和的活听。跳过可保留门清。';
      result.advice.reason='保留门清和立直机会';if(result.guide)result.guide.lesson=line;
    }
  }
  if(!t.retired && Date.now()<t.expiresAt)rememberMeld(t,preferred.pick||preferred.eventPick?.meld,receipt);
  return {...result,cloudReceipt:receipt,...(t.ahead?{prior:t.ahead}:{})};
}
async function planSettings(msg){
  if(msg.action==='status'||msg.action==='verify')return await lookupPlan(true,msg.action==='verify')||{error:{message:'本机订阅连接未就绪'}};
  if(!await planPipe.warm(5000))return {error:{message:'本机订阅连接未就绪'}};
  let command,budget=12000;
  if(msg.action==='login'){command={kind:'plan-login'};budget=610000;}
  else if(msg.action==='cancel')command={kind:'plan-cancel'};
  else if(msg.action==='anticipate'&&typeof msg.enabled==='boolean')command={kind:'plan-configure',action:'anticipate',enabled:msg.enabled};
  else if(msg.action==='enable')command={kind:'plan-configure',action:'enable',model:msg.model,reasoning:msg.reasoning,anticipate:msg.anticipate};
  else if(['local','welcome','disconnect'].includes(msg.action))command={kind:'plan-configure',action:msg.action};
  else return {error:{message:'未知设置'}};
  const m=await planPipe.rpc(command,budget);
  if(m?.data){setPlanStatus(m.data,true);return m.data;}
  return {error:m?.error||{message:'连接暂时没有回应'}};
}
