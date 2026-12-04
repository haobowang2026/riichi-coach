// All calculations use the acting hand, indicators and publicly exposed tiles.
function afterMove(candidate) {
  if(!candidate.follow)return candidate.hand;
  const hand=candidate.hand.slice();
  hand.splice(hand.indexOf(candidate.follow),1);
  return hand;
}
function pointShape(hand,groups) {
  const shape=shapeFor(hand,groups);
  // A red five in a fixed meld still earns its red bonus.
  shape._fulou=groups.map(g=>{
    const tiles=g.tiles.slice().sort((a,b)=>+normal(a)[0]-Number(normal(b)[0]));
    const marker=g.closed?'':normal(tiles[0])===normal(tiles[1])?'+':'-';
    return tiles[0][1]+tiles.map(t=>t[0]).join('')+marker;
  });
  return shape;
}
function shapeDraws(hand,groups,s,known,base) {
  const shape=shapeFor(hand,groups), held={};
  for(const t of hand.concat(groups.flatMap(g=>g.tiles)).map(normal))held[t]=(held[t]||0)+1;
  const draws=[];
  for(const t of tileTypes){
    if(held[t]>=4 || (s.players===3 && /^[2-8]m$/.test(t)))continue;
    const left=4-(known[t]||0);
    if(left===0 && base!==0)continue;
    const counts=shape._bingpai[t[1]],n=+t[0];
    counts[n]++;
    const improves=xiangting(shape)<base;
    counts[n]--;
    if(improves)draws.push({tile:t,left});
  }
  return draws;
}
function readyValue(hand,groups,s,known,discard,origin,concealed=false) {
  const waits=shapeDraws(hand,groups,s,known,0);
  const river=new Set((s.rivers[s.seat]||[]).map(normal));
  if(discard&&!concealed)river.add(normal(discard));
  const selfDiscard=waits.some(w=>river.has(w.tile));
  const furiten=selfDiscard||tableFuritenAfter(s,discard);
  const closed=groups.every(g=>g.closed);
  const canReach=closed && s.allowReach && discard && s.scores[s.seat]>=coachEvents.cost(s) && (!s.reachTiles?.length || s.reachTiles.includes(discard));
  const shape=pointShape(hand,groups);
  const held=s.eventRule==='eclipse'?hand.concat(groups.flatMap(g=>g.tiles)):null;
  const projected=s.eventRule==='chant' && coachEvents.projected(s,discard,origin);
  const options=[{reach:!!s.riichi,bet:s.riichi?s.reachBet||1000:0}];
  if(canReach && !s.riichi)for(const bet of s.eventRule==='stake'?coachEvents.bets(s):[coachEvents.cost(s)])options.push({reach:true,bet});
  for(const plan of options){
    const specialized=['stake','burst','arcana','ancient'].includes(s.eventRule);
    const double=plan.reach&&specialized&&(s.riichi?s.doubleReach:!s.rivers[s.seat].length&&!s.tableMelds?.some(row=>row.length));
    const lizhi=plan.reach?(double?2:1):0;
    const params=coachEvents.scoreParams({...s,groups},{baopai:plan.reach&&coachEvents.spell(s,1,1)?[]:s.indicators.map(coreTile),lizhi});
    plan.wins=[];
    for(const w of waits.filter(w=>w.left>0)){
      const tile=coreTile(w.tile);
      if(held){
        const visible=coachEvents.doraCounts([...held,w.tile],s);
        // The base scorer already includes ordinary dora once and all red fives.
        params.coachEventHan=visible.dora-visible.shadow;
      }else if(projected)params.coachEventHan=coachEvents.chantHan(projected);
      else params.coachEventHan=(plan.reach&&s.eventRule==='stake'?coachEvents.betBonus(plan.bet):0)+
        (plan.reach&&s.eventRule==='burst'?1:0)+(coachEvents.spell(s,1,5)?lizhi:0)+
        (coachEvents.spell(s,1,3)?coachEvents.doraCounts(hand.concat(groups.flatMap(g=>g.tiles),w.tile),s).shadow:0);
      const ron=furiten || coachEvents.spell(s,0,1)&&s.seatWind===0&&closed&&!plan.reach?null:scoring.hule(shape,tile+'+',params);
      const tsumo=scoring.hule(shape.clone().zimo(tile),null,params);
      const amounts=coachEvents.payments(s,ron,tsumo,plan.reach&&!s.riichi?plan.bet:0,discard);
      if(tsumo?.fenpei&&closingHand(s))amounts.tsumoPayments=s.scores.map((_,i)=>
        Math.max(0,-tsumo.fenpei[(s.seatWind+i-s.seat+s.players)%s.players]));
      if(s.eventRule==='burst'){
        if(ron?.defen && s.burstState?.some(x=>x[1])){
          const boosted=scoring.hule(shape,tile+'+',{...params,coachEventHan:params.coachEventHan+2})?.defen||ron.defen;
          amounts.ronBySeat=s.scores.map((_,i)=>i===s.seat?0:s.burstState[i][1]?boosted:ron.defen);
          const payers=amounts.ronBySeat.filter((_,i)=>i!==s.seat);amounts.ron=Math.min(...payers);amounts.ronMax=Math.max(...payers);
        }
        if(plan.reach && (!s.riichi||!s.burstState?.[s.seat]?.[1]))
          amounts.burstTsumo=scoring.hule(shape.clone().zimo(tile),null,{...params,hupai:{...params.hupai,yifa:true}})?.defen||0;
      }
      if(ron?.defen && coachEvents.spell(s,0,5) && s.seatWind===0){
        const b=coachEvents.doraCounts(hand.concat(groups.flatMap(g=>g.tiles),w.tile),s);
        amounts.ron+=1000*(b.red+(plan.reach&&coachEvents.spell(s,1,1)?0:b.dora)+(coachEvents.spell(s,1,3)?b.shadow:0));
      }
      if(plan.reach&&coachEvents.spell(s,2,3)&&s.afterReachCuts>0){
        for(const k of ['ron','tsumo'])if(amounts[k])amounts[k]=Math.max(0,amounts[k]-300*s.afterReachCuts);
      }
      plan.wins.push({...w,...amounts});
    }
    plan.ronOuts=plan.wins.reduce((n,w)=>n+(w.ron?w.left:0),0);
    plan.mass=plan.wins.reduce((n,w)=>n+w.ron*w.left,0);
    plan.mean=plan.mass/(plan.ronOuts||1);
  }
  const [dama,reach]=options;
  const costlyLock=s.threats.length>0 || leading(s) || s.wall<=16;
  let chosen=reach && (dama.ronOuts===0 && !furiten || (!costlyLock && reach.mass>dama.mass*1.3) ||
    s.eventRule==='burst'&&!costlyLock&&reach.wins.some(w=>w.tsumo>0))?reach:dama;
  if(s.eventRule==='stake'&&reach&&!furiten&&!costlyLock){
    for(const v of options.slice(2))if(v.ronOuts>=3 && v.bet<=s.scores[s.seat]*.55 &&
      v.mean-chosen.mean>(v.bet-chosen.bet)*(v.ronOuts>=6?1:1.7))chosen=v;
  }
  return {...chosen,waits,furiten,selfDiscard,locked:!!s.riichi,plans:options,alternative:options.length>1?(chosen===dama?reach:dama):null};
}
function pointRange(wins,method){
  const points=wins.map(w=>w[method]).filter(n=>n>0);
  if(!points.length)return '';
  const lo=Math.min(...points),hi=Math.max(...wins.map(w=>method==='ron'?w.ronMax??w.ron:w[method]).filter(Number.isFinite));
  return (lo===hi?String(lo):lo+'–'+hi)+'点';
}
const coachSuits={m:'万',p:'筒',s:'条'};
function handRoutes(hand,groups,s,known,base) {
  const shape=shapeFor(hand,groups);
  const all=hand.concat(groups.flatMap(g=>g.tiles)).map(normal);
  const counts={};
  for(const t of hand.map(normal))counts[t]=(counts[t]||0)+1;
  const open=groups.some(g=>!g.closed),plans=[];
  function add(name,d,han,detail,priority=han) {
    if(Number.isFinite(d))plans.push({name,d,han,detail,priority});
  }
  function limited(ok){
    if(groups.some(g=>g.tiles.some(t=>!ok(normal(t)))))return Infinity;
    return xiangting(shapeFor(hand.filter(t=>ok(normal(t))),groups));
  }
  if(!open)add('门清立直',base,1,'先留两面搭子，听牌再比较立直与默听',0);
  if(all.filter(t=>!simple(t)).length<=3)add('断幺九',limited(simple),1,'留二至八的数牌，优先整理孤立幺九牌');
  const honors=tileTypes.filter(t=>priorityHonor(t,s));
  for(const t of honors){
    const made=groups.some(g=>normal(g.tiles[0])===t) || counts[t]>=3;
    const han=t[1]==='z' && +t[0]===s.wind+1 && s.wind===s.seatWind?2:1;
    if(made)add('役牌',base,han,guideTile(t)+'已成刻或杠，下一步可鸣牌提速',han+0.5);
    else if(counts[t]===2 && (known[t]||0)<4)add('役牌',base+1,han,'留'+guideTile(t)+'对子，还剩'+(4-(known[t]||0))+'枚未见；碰后可确立役种');
  }
  for(const suit of ['m','p','s']){
    const suited=all.filter(t=>t[1]===suit).length, honors=all.filter(t=>t[1]==='z').length;
    if(suited<7)continue;
    const suitName=coachSuits[suit];
    if(suited>=9)add('清一色',limited(t=>t[1]===suit),open?5:6,'留'+suitName+'子，优先整理字牌和异色孤张');
    if(honors && suited+honors>=10)add('混一色',limited(t=>t[1]===suit||t[1]==='z'),open?2:3,'留'+suitName+'子和成对字牌，优先整理异色孤张');
  }
  const pairs=Object.entries(counts).filter(([,n])=>n>=2);
  if(!groups.length && pairs.length>=4)add('七对子',xiangting_qidui(shape),2,'保留'+pairs.length+'种对子，单张先留同种牌未见较多的');
  if(groups.every(g=>g.tiles.every(t=>normal(t)===normal(g.tiles[0])))){
    const triplets=groups.length+Object.values(counts).filter(n=>n>=3).length;
    const usable=Object.keys(counts).filter(t=>counts[t]===2 && (known[t]||0)<4).length;
    const possibleHead=Object.values(counts).some(n=>n===2);
    const blocks=Math.min(4-triplets,usable);
    const head=possibleHead && (Object.values(counts).filter(n=>n===2).length>blocks);
    const dist=8-2*triplets-blocks-Number(head);
    if(triplets+usable>=4)add('对对和',dist,2,'已有'+triplets+'组刻杠，留活对子等碰，另留一对作雀头');
  }
  if(!groups.length && xiangting_guoshi(shape)<=2)add('国士无双',xiangting_guoshi(shape),13,'保持门清，留齐十三种幺九字牌和一对');
  plans.sort((a,b)=>a.d-b.d || b.priority-a.priority);
  return plans;
}
function sequenceRoute(hand,groups,s,known){
  const inHand=new Set(hand.map(normal)), fixed=groups.map(g=>g.tiles.map(normal).sort().join(''));
  const possible=[];
  function check(name,starts){
    const required=starts.map(([n,suit])=>[n+suit,(n+1)+suit,(n+2)+suit]);
    const keys=required.map(seq=>seq.join(''));
    const occupied=new Set();
    let other=0;
    for(const meld of fixed){
      if(keys.includes(meld) && !occupied.has(meld))occupied.add(meld);
      else other++;
    }
    if(other>1)return;
    const missing=required.filter((_,i)=>!occupied.has(keys[i])).flat().filter(t=>!inHand.has(t));
    if(missing.length>2 || missing.some(t=>(known[t]||0)>=4))return;
    const target=starts.length && (name==='一气通贯'?coachSuits[starts[0][1]]+'子一至九':starts[0][0]+'、'+(starts[0][0]+1)+'、'+(starts[0][0]+2)+'的万、筒、条各一组');
    possible.push({name,missing,target,han:groups.some(g=>!g.closed)?1:2});
  }
  for(const suit of ['m','p','s'])check('一气通贯',[[1,suit],[4,suit],[7,suit]]);
  if(s.players===4)for(let n=1;n<=7;n++)check('三色同顺',[[n,'m'],[n,'p'],[n,'s']]);
  return possible.sort((a,b)=>a.missing.length-b.missing.length)[0];
}
function tablePosition(s) {
  const mine=s.scores[s.seat],rivals=s.scores.filter((_,seat)=>seat!==s.seat);
  const rank=1+rivals.filter(score=>score>mine).length, tied=rivals.includes(mine);
  const gap=rank===1?mine-Math.max(...rivals):Math.max(...rivals)-mine;
  const next=rank>1?Math.min(...rivals.filter(v=>v>mine))-mine:0;
  const standing=(tied?'并列':'')+'第'+rank+'，'+(rank===1?(gap?'领先第二 '+gap+' 点':'首位同点'):'距首位 '+gap+' 点');
  return {rank,gap,next,standing,protect:rank===1 && gap>=(coachEvents.sanmaStyle(s)?coachEvents.southLead:8000)};
}
function coachDecision(s,items,preferred=null,allowValueChange=!preferred,plan=valuePlan(s,items)) {
  if(!items.length)return null;
  const baseline=items[0], known=knownCounts(s), pos=tablePosition(s);
  const enemies=threats(s);
  let pick=preferred?.pick||baseline,reason='',changed=preferred?'s42':'';
  const after=c=>c.type===1?c.tile:c.follow;
  const risk=c=>after(c)?danger(after(c),s,enemies):0;
  const ready=c=>{
    if(!c.ready)c.ready=readyValue(afterMove(c),c.groups,s,known,after(c),c.origin);
    return c.ready;
  };
  const routes=c=>{
    if(!c.plans)c.plans=handRoutes(afterMove(c),c.groups,s,known,c.metrics.distance);
    return c.plans;
  };
  const bestDistance=Math.min(...items.map(c=>c.metrics.distance));
  if(!changed && s.kind==='rank' && enemies.length && (pos.protect || bestDistance>=2 ||
     (bestDistance>0 && (enemies.length>=2 || (s.scores[s.seat]<=8000 && s.wall<=32))))){
    const fewest=Math.min(...items.map(risk));
    const safe=items.filter(c=>risk(c)===fewest);
    const keepReady=baseline.metrics.distance===0 && enemies.length===1 && ready(baseline).ronOuts>=5 && ready(baseline).mean>=3900;
    const pool=keepReady?safe.filter(c=>c.metrics.distance===0 && ready(c).ronOuts>=4 && ready(c).mean>=ready(baseline).mean*.75):safe;
    if(risk(baseline)>fewest && pool.length){
      const bestShape=Math.min(...pool.map(c=>c.metrics.distance));
      pick=pool.find(c=>c.metrics.distance===bestShape);
      reason='先避开放铳给已进攻的对手。'+(fewest?'这张只对部分威胁方是现物。':'这张对当前每个威胁方都是现物。');
      changed='defend';
    }
  }
  if(!changed && s.kind==='call' && baseline.type!==0){
    const pass=items.find(c=>c.type===0), m=baseline.metrics;
    const dead=m.distance===0 && (!m.yakuOuts || m.furiten);
    const guard=enemies.length && (pos.protect || pass.metrics.distance>=2) && (baseline.type===5 || risk(baseline)>0);
    if(guard || (dead && pass.metrics.distance<=1)){
      pick=pass; changed=guard?'defend':'call';
      reason=guard?'保留防守余地，避免鸣牌后被迫切危险张。':'鸣后这副听牌目前不能普通荣和，先保留原形。';
    }else if(!enemies.length && s.wall>=24 && !pos.protect && pass.metrics.distance>0 && m.distance===pass.metrics.distance &&
             !pass.metrics.open && m.outs<=pass.metrics.outs*1.15){
      const line=routes(pass).find(p=>p.han>=2 && p.d===pass.metrics.distance);
      if(line && !routes(baseline).some(p=>p.name===line.name && p.han>=line.han && p.d<=line.d)){
        pick=pass;changed='call';reason='鸣牌没有减少向听，保留门清还能走'+line.name+'（'+line.han+'番）。';
      }
    }
  }
  if(!changed && s.kind==='rank' && baseline.metrics.distance===0){
    const original=ready(baseline);
    const extra=300*(s.honba||0)+1000*(s.sticks||0);
    const alreadyEnough=pos.rank>1 && original.ronOuts>0 && original.wins.filter(w=>w.ron).every(w=>w.ron+extra>pos.gap);
    let mass=original.mass;
    for(const c of items.slice(1)){
      if(c.metrics.distance!==0 || risk(c)>risk(baseline))continue;
      const alt=ready(c);
      if(!alt.ronOuts || alt.ronOuts<Math.max(1,Math.ceil(original.ronOuts*.75)))continue;
      if(alreadyEnough && alt.ronOuts<original.ronOuts)continue;
      if(original.mass && (enemies.length || pos.protect || s.wall<=16 || alt.mean<original.mean*1.35))continue;
      if(alt.mass<=Math.max(mass,original.mass*1.12))continue;
      pick=c;mass=alt.mass;changed='points';
    }
    if(changed){
      const label=p=>(p.reach && !p.locked?'若立直':'当前')+'荣和'+pointRange(p.wins,'ron')+'，有'+p.ronOuts+'枚未见和张';
      reason='同样听牌。打'+guideTile(baseline.tile)+(original.ronOuts?'，'+label(original):'后暂时不能普通荣和')+'。打'+guideTile(pick.tile)+'，'+label(pick.ready)+'。';
    }
  }
  if(!changed && s.kind==='rank' && !enemies.length && !pos.protect && s.wall>=24 && baseline.metrics.distance>0){
    // Preserve speed. Only buy value when the original shanten and most of its
    // effective draws survive; the point bonus from dora needs a separate yaku.
    const value=c=>{
      const line=routes(c).find(p=>p.han>=2 && p.d===c.metrics.distance);
      return {line,units:(line?.han||0)-tileCost(c.tile,s)};
    };
    const start=value(baseline);
    let best=start.units;
    for(const c of items.slice(1)){
      if(c.metrics.distance!==baseline.metrics.distance || c.metrics.outs<Math.max(1,Math.ceil(baseline.metrics.outs*.85)))continue;
      const v=value(c);
      if(v.units<=best || (!v.line && tileCost(baseline.tile,s)<=tileCost(c.tile,s)))continue;
      pick=c;best=v.units;changed='route';
      const kept=tileCost(baseline.tile,s)>tileCost(c.tile,s)?'保留'+guideTile(baseline.tile)+'的宝牌价值':'保住'+v.line.name+'的'+v.line.han+'番路线';
      reason='两种切法都是'+c.metrics.distance+'向听，这样能'+kept+'。打'+guideTile(c.tile)+'有'+c.metrics.outs+'枚未见进张，打'+guideTile(baseline.tile)+'有'+baseline.metrics.outs+'枚。';
    }
  }
  if(allowValueChange && plan?.rivals.some(c=>c.key===pick.key&&c.follow===pick.follow)){
    pick=plan.pick;reason='';changed='value';
  }
  if(!preferred && s.kind==='call' && pick.type!==0 && s.eventRule==='arcana'){
    const fee=coachEvents.spell(s,2,4)?500:coachEvents.spell(s,2,5)&&tileCost(s.tile,s)>0?2000:0;
    const pass=items.find(c=>c.type===0);
    if(fee&&pass&&pick.metrics.distance>=pass.metrics.distance&&pick.metrics.outs<=pass.metrics.outs*1.15){
      pick=pass;changed='call';reason='此鸣牌需支付'+fee+'点，保持原形可保留点棒和当前向听。';
    }
  }
  let advice;
  if(s.kind==='rank'){
    const safeCount=enemies.length-risk(pick);
    const defend=changed==='defend'||(preferred && enemies.length>0 && safeCount===enemies.length && pick.metrics.distance>bestDistance);
    advice={...pick.metrics,discard:pick.tile,threatCount:enemies.length,defense:!!defend,safeCount,
      safeSeats:enemies.filter(i=>safeFor(pick.tile,s,i)),riskSeats:enemies.filter(i=>!safeFor(pick.tile,s,i))};
    if(s.players===4 && !preferred && pick.metrics.distance===0 && s.allowReach && !s.riichi)advice.reach=ready(pick).reach;
    if(preferred && pick.metrics.distance===0){
      const v=ready(pick);
      if(s.eventRule==='stake'){
        const selected=v.plans.find(p=>p.reach===preferred.reach&&(!p.reach||p.bet===(preferred.bet||1000)));
        if(selected)pick.ready={...v,...selected,alternative:v.plans.find(p=>p.reach!==selected.reach)};
      }else if(v.reach!==preferred.reach && v.alternative)pick.ready={...v,...v.alternative,alternative:v};
      advice.reach=preferred.reach;
      if(s.allowReach || s.riichi)reason=preferred.reach?'先按立直，再切'+guideTile(pick.tile)+'。':'切'+guideTile(pick.tile)+'后默听，保留下一巡换听或防守的选择。';
    }
    if(defend && !reason)reason='先打'+guideTile(pick.tile)+'，这张对当前'+safeCount+'家威胁方是现物。';
    if(preferred && !reason && enemies.length && pick.metrics.distance===0 && ready(pick).ronOuts>=4)
      reason='保住听牌，'+ready(pick).ronOuts+'枚有役荣和张未见。'+(safeCount<enemies.length?'这张对部分威胁方仍有放铳风险。':'这张对当前威胁方都是现物。');
  }
  else if(pick.type===0)advice={pass:true,reason:reason||'优先保留原形'};
  else advice={...pick.metrics,type:pick.type,used:pick.used,discard:pick.follow};
  if(advice?.discard && s.eventRule==='chant'){
    advice.origin=pick.origin||coachEvents.preferredOrigin(s,advice.discard);
    advice.heldCopy=advice.origin==='held' && coachEvents.origins(s,advice.discard).length===2;
  }
  if(s.kind==='rank'&&advice.reach&&s.eventRule==='stake')advice.bet=preferred?.bet||ready(pick).bet||1000;
  if(s.kind==='rank'&&s.eventRule==='night')advice.hide=preferred?preferred.hide:
    s.scores[s.seat]>=(advice.reach?2000:1000)&&enemies.length>0&&risk(pick)>0&&pick.metrics.distance<=1;
  if(advice.hide&&pick.metrics.distance===0){
    const v=readyValue(afterMove(pick),pick.groups,s,known,pick.tile,null,true);
    const p=v.plans.find(p=>p.reach===!!advice.reach)||v;
    pick={...pick,ready:{...v,...p,alternative:v.plans.find(k=>k.reach!==p.reach)}};
    advice.furiten=v.furiten;advice.selfDiscard=v.selfDiscard;advice.yakuOuts=p.ronOuts;
  }
  const review=s.kind==='rank'?{
    recommended:pick.tile,enemies:enemies.length,lowest:Math.min(...items.map(c=>c.metrics.distance)),
    choices:Object.fromEntries(items.map(c=>[c.tile,{d:c.metrics.distance,outs:c.metrics.outs,risk:risk(c),cost:tileCost(c.tile,s)}]))
  }:null;
  return {advice,pick,baseline,other:items.find(c=>c!==pick && (s.kind==='call'?(c.type===0 || pick.type===0):normal(c.tile)!==normal(pick.tile))),known,pos,reason,changed,review,value:valueGuide(plan,pick,s)};
}
