// A cloud plan can be played directly only for a submitted branch whose
// actual offer, current tactical line and rule evidence still match.
const aheadByView=new Map();
const lastAheadSpend=new Map();
const aheadStyles=['balance','speed','value','defend'];
const nextSlice=()=>new Promise(resolve=>setTimeout(resolve,0));
function aheadCycle(s,hand){
  return JSON.stringify([s.aheadRound,s.roundNumber,s.seat,s.rivers[s.seat].length,[...hand].sort()]);
}
function aheadSituation(s){
  return JSON.stringify([s.players,s.matchLength,!!s.rankedRedFives,s.wind,s.seatWind,s.scores,s.honba,s.sticks,s.indicators,s.riichi,!!s.furiten,
    s.threats,s.tableMelds,s.openCounts,s.kitaCounts,s.eventRule,s.dragonSeat,s.outSeats,s.spellCode,s.gaps,
    s.burstState,s.fateCounts,s.openTiles,s.starPool,s.wild,s.reachBet,s.doubleReach,
    s.threats.map(seat=>[s.rivers[seat],s.passedRiichi?.[seat]||[]])]);
}
function stopAhead(owner){
  const p=aheadByView.get(owner);if(!p)return;
  aheadByView.delete(owner);p.stopped=true;
  if(p.inflight)void planPipe.rpc({kind:'plan-release',ticket:p.ticket},350);
}
function clearAhead(){for(const owner of aheadByView.keys())stopAhead(owner);}
function aheadOffers(s,tile){
  const t=normal(tile),same=s.hand.filter(x=>normal(x)===t),sets=[];
  if(same.length>=2)sets.push({type:3,combinations:[]});
  if(same.length===3&&s.wall>1&&s.indicators.length<5)sets.push({type:5,combinations:[]});
  const chi=[];
  if(s.players===4&&t[1]!=='z'){
    const n=+t[0];
    for(const a of [[n-2,n-1],[n-1,n+1],[n+1,n+2]]){
      if(a[0]<1||a[1]>9)continue;
      const faces=a.map(d=>[...new Set(s.hand.filter(x=>normal(x)===d+t[1]))]);
      for(const x of faces[0])for(const y of faces[1])chi.push(x+'|'+y);
    }
  }
  return {sets,chi};
}
function aheadLiveFaces(s){
  const known=knownCounts(s),visible=[...s.hand,...s.visible,...s.indicators];
  return [...tileTypes,'0m','0p','0s'].filter(tile=>{
    const t=normal(tile);
    if(known[t]>=4||s.players===3&&/^[2-8]m$/.test(t))return false;
    if(tile[0]==='0')return !visible.includes(tile);
    return tile[0]!=='5'||tile[1]==='z'||visible.filter(x=>x===tile).length<3;
  });
}
function aheadCases(s){
  const known=knownCounts(s),shape=shapeFor(s.hand,s.groups);
  const improving=new Set(shapeDraws(s.hand,s.groups,s,known,xiangting(shape)).filter(w=>w.left>0).map(w=>w.tile));
  const draws=[],calls=[];
  for(const tile of aheadLiveFaces(s)){
    const t=normal(tile),left=4-(known[t]||0);
    const priority=Number(improving.has(t))*20+Math.min(3,tileCost(tile,s))*2+left;
    draws.push({when:'draw',tile,priority});
    const {sets,chi}=aheadOffers(s,tile);
    if(sets.length)calls.push({when:'pon',tile,calls:sets,priority:10+Number(priorityHonor(t,s))*20+Number(sets.length===2)*12+left});
    if(chi.length)calls.push({when:'left',tile,calls:[{type:2,combinations:chi},...sets],priority:2+Number(improving.has(t))*18+left});
  }
  draws.sort((a,b)=>b.priority-a.priority);calls.sort((a,b)=>b.priority-a.priority);
  // Reserve room for both future draws and future melds. Prefer different
  // physical ranks in the four expensive branches; still cover red copies locally.
  const selected=[];
  for(const list of [draws,calls]){
    const used=new Set();let n=0;
    for(const row of list){if(used.has(normal(row.tile)))continue;used.add(normal(row.tile));selected.push(row);if(++n===2)break;}
  }
  for(const row of [...draws,...calls]){if(selected.length>=4)break;if(!selected.includes(row))selected.push(row);}
  return {selected,rest:[...draws,...calls].filter(x=>!selected.includes(x))};
}
function aheadState(s,row){
  const tile=row.tile,draw=row.when==='draw';
  const from=row.when==='left'?(s.seat+s.players-1)%s.players:(s.seat+1)%s.players;
  const rivers=draw?s.rivers:s.rivers.map((r,i)=>i===from?[...r,tile]:r);
  const hand=draw?[...s.hand,tile]:s.hand,selfKans=[];
  if(draw&&s.wall>1&&s.indicators.length<5){
    const faces=hand.map(normal),closed=[...new Set(faces.filter(t=>faces.filter(f=>f===t).length===4))];
    const added=s.groups.filter(g=>!g.closed&&g.tiles.length===3&&g.tiles.every(t=>normal(t)===normal(g.tiles[0]))&&faces.includes(normal(g.tiles[0]))).map(g=>normal(g.tiles[0]));
    if(closed.length)selfKans.push({type:4,combinations:closed});
    if(added.length)selfKans.push({type:6,combinations:added});
  }
  return {...s,kind:draw?'rank':'call',tile:draw?null:tile,hand,
    lastDraw:draw?tile:null,calls:row.calls||[],selfKans,blocked:[],reachTiles:[],canKita:draw&&s.players===3&&hand.includes('4z')&&s.wall>1,
    allowReach:draw&&s.groups.every(g=>g.closed)&&s.scores[s.seat]>=1000&&s.wall>5,
    visible:draw?s.visible:[...s.visible,tile],rivers,wall:Math.max(0,s.wall-1),fromSeat:from};
}
function aheadAction(a){
  if(!a)return null;
  if(a.kita)return 'kita';
  if(a.selfKan)return (a.selfKan.type===4?'ankan ':'kakan ')+a.selfKan.tile;
  if(a.pass)return 'pass';
  if(a.type===5)return 'daiminkan '+a.used.join(' ');
  if(a.type===2||a.type===3)return (a.type===2?'chi ':'pon ')+a.used.join(' ')+' then '+a.discard;
  return a.discard?(a.reach?'riichi ':'discard ')+a.discard:null;
}
function aheadPlans(v,items,menu,baseline,board){
  const options=items.map(c=>{
    const action=c.type===0?'pass':c.type===1?'discard '+c.tile:c.type===5?'daiminkan '+c.used.join(' '):
      (c.type===2?'chi ':'pon ')+c.used.join(' ')+' then '+c.follow;
    const tile=c.type===1?c.tile:c.follow;
    return {c,action,risk:tile?danger(tile,v,threats(v)):0,cost:tile?tileCost(tile,v):0};
  }).filter(o=>menu.has(o.action)&&!(o.c.type===5&&v.threats.length));
  const viable=options.filter(o=>!board?.calls?.some(r=>r[0]===o.action&&r[1]===1&&r[6]===0&&!r[3]));
  const pace=(a,b)=>a.c.metrics.quality-b.c.metrics.quality||b.c.metrics.yakuOuts-a.c.metrics.yakuOuts||
    b.c.metrics.outs-a.c.metrics.outs||a.cost-b.cost||Number(a.action!==baseline)-Number(b.action!==baseline);
  const fast=viable.slice().sort(pace)[0]?.action||baseline;
  const normal=menu.has(baseline)?baseline:fast;
  const defense=v.kind==='call'?'pass':viable.slice().sort((a,b)=>a.risk-b.risk||pace(a,b))[0]?.action;
  const waits=board?.waits?.filter(r=>r[1]>0&&menu.has(r[0])).sort((a,b)=>b[1]*b[4]-a[1]*a[4]);
  const route=board?null:valuePlan(v,items);
  const value=coachEvents.sanmaStyle(v)==='value'?normal:board?.value?.favor||waits?.[0]?.[0]||options.find(o=>o.c===route?.pick)?.action||normal;
  return [normal,fast,value,threats(v).length&&defense?defense:normal];
}
function aheadEvidence(s,items,menu,action){
  const move=menu.get(action);
  let c=items.find(item=>item.key===move?.key);
  if(!c)return action;
  const cut=c.type===1?c.tile:move.follow?.[0]||c.follow;
  if((c.type===2||c.type===3)&&cut!==c.follow){
    c={...c,follow:cut,ready:null};c.metrics=evaluate(afterMove(c),c.groups,s,knownCounts(s),cut);
  }
  const m=c.metrics;
  const facts=[m.distance,!!m.furiten,!!m.open,m.outs,m.yakuOuts,cut?tileCost(cut,s):0,
    cut?threats(s).filter(i=>safeFor(cut,s,i)):[],c.type===0||c.type===5?null:cut];
  if(regularDesk(s)){
    const opponents=threats(s),known=knownCounts(s);
    const cuts=s.kind==='rank'?[...new Set(s.hand)].sort():cut?[cut]:[];
    facts.push(opponents.map(i=>[i,...cuts.map(t=>riverRisk(s,t,i,known))]));
    if(s.kind==='call')facts.push(items.map(x=>[x.key,x.follow,x.metrics.distance,x.metrics.outs,x.metrics.yakuOuts,!!x.metrics.furiten]));
  }
  if(m.distance===0&&c.type!==5){
    const ready=c.ready||readyValue(afterMove(c),c.groups,s,knownCounts(s),cut,c.origin);
    const line=ready.plans.find(w=>w.reach===!!move.reach);
    if(line)facts.push(line.wins.filter(w=>w.left>0).map(w=>[w.tile,w.left,w.ron,w.tsumo]));
  }
  return JSON.stringify(facts);
}
function evaluateAhead(v,row,full,items,menu,history){
  if(!menu.size)return {...row};
  const local=coachEvents.sanmaStyle(v)?decisionReply(v,items,null,performance.now(),null,false).advice:
    full&&v.players===4?coachDecision(v,items)?.advice:v.kind==='rank'?rankDiscards(v):adviseCall(v);
  const board=full?cloudBoard(v,items,menu,history):null;
  const plans=aheadPlans(v,items,menu,aheadAction(local),board);
  const facts=new Map([...new Set(plans)].filter(m=>menu.has(m)).map(m=>[m,aheadEvidence(v,items,menu,m)]));
  return {...row,action:plans[0],plans,board,full,from:v.fromSeat,wall:v.wall,legal:[...menu.keys()].sort(),facts};
}
function aheadBranch(s,row,full){
  const v=aheadState(s,row),draw=row.when==='draw';
  if(draw&&xiangting(shapeFor(v.hand,v.groups))<0)return {...row,complete:true};
  const special=v.eventRule&&!coachEvents.ordinary(v.eventRule);
  const items=special?eventCandidates(v):full&&v.players===4?trainedPolicy(v):ruleCandidates(v),menu=cloudMenu(v,items,modelOptions(v,items));
  const history=draw?null:{events:[{move:{type:'discard',seat:v.fromSeat,tile:row.tile}}]};
  return evaluateAhead(v,row,full,items,menu,history);
}
function aheadSummary(p){
  const choice=when=>[...p.branches.values()].find(b=>p.liveFaces.has(b.tile)&&(when==='draw'?b.when==='draw':b.when!=='draw')&&(b.cloudAction||b.action||b.complete));
  const draw=choice('draw'),call=choice('call');
  return {id:p.id,round:p.round,step:p.step,count:p.branches.size,done:p.done,examples:[draw,call].filter(Boolean).map(b=>({
    when:b.when,tile:b.tile,action:b.cloudAction||b.plans?.[aheadStyles.indexOf(p.style)]||b.action||null,complete:!!b.complete,cloud:!!b.cloudAction})),
    style:p.style||null,
    model:p.receipt?.reported||null,effort:p.receipt?.effort||null,requestedEffort:p.receipt?.requestedEffort||null,cloudCount:p.cloudCount||0,
    pending:!!p.inflight&&!p.receipt&&!p.cloudNote,note:p.cloudNote||null};
}
function notifyAhead(p){
  if(p.stopped)return;
  const preview=aheadSummary(p);
  for(const port of planViews)if(port.name==='riichi-coach-view'&&port.sender&&ownerOf(port.sender)===p.owner){
    try{port.postMessage({kind:'ahead-ready',preview});}catch{}
  }
}
async function cloudAhead(p,examples,rows){
  if(p.stopped||p.sent||!examples.length||!rows.length||!planPipe.state?.enabled||!planPipe.state.sharing||!planPipe.state.anticipate)return;
  p.sent=true;lastAheadSpend.set(p.owner,p.spendKey);p.inflight=true;p.ticket=crypto.randomUUID();notifyAhead(p);
  const sentAt=Date.now();
  const budget=coachReasoning.entry(planPipe.state.reasoning?.ahead).ahead;
  try{
    const cases={examples:examples.map(b=>({when:b.when,tile:b.tile,board:b.board,plans:b.plans})),
      table:rows.map(b=>({when:b.when,tile:b.tile,plans:b.plans}))};
    p.submitted=new Set(rows);
    const m=await planPipe.rpc({kind:'plan-ahead',cases,ticket:p.ticket,expiresAt:sentAt+budget},budget);
    const d=m?.data;
    if(p.stopped||p.generation!==planGeneration)return;
    if(d?.bound!==true||typeof d.reportedModel!=='string'||!d.reportedModel||!aheadStyles.includes(d.style)||
       !Array.isArray(d.actions)||!Array.isArray(d.slots)||d.actions.length!==rows.length||d.slots.length!==rows.length||
       !rows.every((b,i)=>Number.isInteger(d.slots[i])&&d.slots[i]>=0&&d.slots[i]<4&&b.plans[d.slots[i]]===d.actions[i]&&b.legal.includes(d.actions[i]))){
      p.cloudNote=m?.error?.message||(!m?(Date.now()-sentAt>=budget-250?'云端预案超时':'云端预案连接未就绪'):'云端预案未通过校验');return;
    }
    p.receipt={reported:d.reportedModel,requested:d.requestedModel||planPipe.state.model,effort:d.reportedEffort||null,
      requestedEffort:d.requestedEffort||null,ms:d.ms,tier:d.reportedTier||null,transport:d.timing?.transport||null};
    p.style=d.style;
    rows.forEach((b,i)=>{b.cloudAction=d.actions[i];b.slot=d.slots[i];});p.cloudCount=rows.length;
  }catch{p.cloudNote='云端预案连接中断';}finally{p.inflight=false;notifyAhead(p);}
}
async function runAhead(p,s){
  const {selected,rest}=aheadCases(s),examples=[],rows=[];
  for(const row of [...selected,...rest]){
    await nextSlice();if(p.stopped)return;
    const full=selected.includes(row);
    let b;
    try{b=aheadBranch(s,row,full);}catch{}
    if(b){
      p.branches.set(row.when+row.tile,b);
      if(b.legal?.length&&b.plans.every(a=>b.legal.includes(a))){rows.push(b);if(full&&b.legal.length>1)examples.push(b);}
    }
    if(row===selected.at(-1))notifyAhead(p);
  }
  p.done=true;notifyAhead(p);p.cloudWork=cloudAhead(p,examples,rows);
}
function startAhead(s,history,sender){
  const owner=ownerOf(sender),last=history?.events?.at(-1);
  if(!sender.tab||typeof s.aheadRound!=='string'||!s.aheadRound||s.aheadRound.length>1400||!last||last.step!==s.step||s.riichi||s.wall<2||
     s.hand.length!==13-3*s.groups.length||s.eventRule&&!coachEvents.ordinary(s.eventRule)&&
     !['asura','fever','eclipse','dragon','comeback','ancient','vulture'].includes(s.eventRule)){stopAhead(owner);return null;}
  const cycle=aheadCycle(s,s.hand),critical=aheadSituation(s),old=aheadByView.get(owner);
  const spendKey=JSON.stringify([s.aheadRound,s.matchLength,s.seat,s.rivers[s.seat].length,[...s.hand].sort()]);
  const intact=old&&old.cycle===cycle&&old.critical===critical&&old.count<=history.events.length&&
    old.prefix===JSON.stringify(history.events.slice(0,old.count));
  if(intact){old.liveFaces=new Set(aheadLiveFaces(s));return aheadSummary(old);}
  stopAhead(owner);
  const p={id:crypto.randomUUID(),owner,round:s.aheadRound,step:s.step,cycle,critical,prefix:JSON.stringify(history.events),count:history.events.length,
    generation:planGeneration,spendKey,sent:lastAheadSpend.get(owner)===spendKey,branches:new Map(),liveFaces:new Set(aheadLiveFaces(s)),started:Date.now(),done:false,stopped:false};
  aheadByView.set(owner,p);void runAhead(p,s).catch(()=>{if(aheadByView.get(owner)===p)stopAhead(owner);});
  return aheadSummary(p);
}
function takeAhead(s,history,owner,menu,items=[],join=false){
  const p=aheadByView.get(owner);if(!p)return null;
  const moves=history?.events;
  if(!moves||s.aheadRound!==p.round||s.step<=p.step||Date.now()-p.started>90000||p.generation!==planGeneration||
     aheadSituation(s)!==p.critical||p.prefix!==JSON.stringify(moves.slice(0,p.count))){stopAhead(owner);return null;}
  const after=moves.slice(p.count),last=after.at(-1)?.move;
  if(!last||moves.at(-1).step!==s.step||after.some((e,i)=>e.step!==p.step+1+i||!['draw','discard'].includes(e.move.type)||e.move.reach||
    i<after.length-1&&e.move.seat===s.seat)){stopAhead(owner);return null;}
  const hand=s.hand.slice();let b;
  if(s.kind==='rank'&&s.lastDraw&&last.type==='draw'&&last.seat===s.seat&&last.tile===s.lastDraw&&hand.includes(s.lastDraw)){
    hand.splice(hand.indexOf(s.lastDraw),1);b=p.branches.get('draw'+s.lastDraw);
  }else if(s.kind==='call'&&last.type==='discard'&&last.tile===s.tile&&last.seat!==s.seat){
    if(last.seat===(s.seat+s.players-1)%s.players)b=p.branches.get('left'+s.tile);
    b||=p.branches.get('pon'+s.tile);
  }
  if(!b?.plans||aheadCycle(s,hand)!==p.cycle){stopAhead(owner);return null;}
  const sameOffer=b.legal.length===menu.size&&b.legal.every(a=>menu.has(a))&&
    [4,8,16,24].every(n=>(s.wall<=n)===(b.wall<=n))&&
    (!s.eventRule||s.kind!=='call'||last.seat===b.from);
  let current=null;
  if(sameOffer&&(b.cloudAction||join&&p.inflight&&p.submitted?.has(b))){
    // New ordinary river tiles may reduce outs. Re-run the chosen column on
    // the real state; a different cut, wait, yaku or safety invalidates it.
    try{
      const realItems=b.full||s.eventRule&&!coachEvents.ordinary(s.eventRule)?items:ruleCandidates(s);
      current=evaluateAhead(s,b,b.full,realItems,menu,history);
    }catch{}
  }
  const pos=tablePosition(s);
  const read=()=>{
    const action=b.cloudAction||b.action;
    if(!action||!menu.has(action))return null;
    const cut=action.startsWith('riichi ')||action.startsWith('discard ')?action.split(' ')[1]:null;
    const protect=cut&&s.threats.length&&pos.gap>=16000&&pos.rank===1&&s.threats.some(seat=>!safeFor(cut,s,seat));
    return {action,step:p.step,when:b.when,tile:b.tile,reported:b.cloudAction?p.receipt?.reported:null,covered:!!b.cloudAction,style:p.style||null,
      exact:!!(b.cloudAction&&current&&current.plans[b.slot]===action&&current.facts.has(action)&&current.facts.get(action)===b.facts.get(action)&&!protect),
      effort:p.receipt?.effort||null,requestedEffort:p.receipt?.requestedEffort||null,receipt:b.cloudAction?p.receipt:null};
  };
  if(join&&current&&p.inflight&&p.submitted?.has(b))return {prior:read(),job:p,read};
  const prior=read();
  if(s.kind!=='call'||!p.done||p.inflight)stopAhead(owner);
  return prior?{prior}:null;
}
