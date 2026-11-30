// Decide when a verified four-player S42 discard can be played immediately.
// All safety comparisons use the current hand's public riichi history.
function s42ReviewMode(s,items){
  if(s.players!==4 || s.eventRule || s.kind!=='rank' || s.riichi || s.selfKans?.length || s.calls?.length || items.length<2)return null;
  const pos=tablePosition(s);
  if(s.threats.length){
    if(pos.rank!==1 || pos.gap<16000 || s.wall<=8)return null;
    if(s.allowReach&&!s.rivers[s.seat].length&&!s.tableMelds?.some(row=>row.length))return null;
    return items.some(c=>s.threats.every(seat=>safeFor(c.tile,s,seat)))?'protect_lead':null;
  }
  // Leave close value/defense decisions, special offers and late hands on
  // the ordinary cloud path. Do not use agreement alone as confidence.
  if(s.groups.length||s.allowReach||s.furiten||s.wall<32||s.openCounts.some((n,i)=>i!==s.seat&&n>=2)||
     pos.rank>1&&pos.gap>=8000)return null;
  const c=items[0],t=c.tile;
  if(c.type!==1 || c.metrics.distance<1 || !c.metrics.outs || tileCost(t,s)!==0 ||
     s.hand.filter(x=>normal(x)===t).length!==1)return null;
  if(t[1]==='z'){
    if(priorityHonor(t,s)&&[...s.visible,...s.indicators].filter(x=>normal(x)===t).length<2)return null;
  }else if(s.hand.some(x=>x!==t&&x[1]===t[1]&&Math.abs(+normal(x)[0]-Number(t[0]))<=2))return null;
  const orphans=new Set(s.hand.map(normal).filter(x=>x[1]==='z'||x[0]==='1'||x[0]==='9'));
  if(orphans.size>=9)return null;
  return items.every(b=>b.metrics.distance>c.metrics.distance||
    b.metrics.distance===c.metrics.distance&&b.metrics.outs<=c.metrics.outs)?'clear_discard':null;
}

function assessS42(s,items,menu,mode,preferred,local){
  const anchor=preferred?.pick;
  if(!mode || anchor?.type!==1 || preferred.reach || local.engine!=='本机 S42' ||
     local.advice?.discard!==anchor.tile || local.advice.reach)return null;
  const action='discard '+anchor.tile;
  if(!menu.has(action))return null;
  if(mode==='clear_discard'){
    if(anchor.key!==items[0].key || valuePlan(s,items))return null;
    return {reason:mode,direct:true,lesson:'S42 和本机策略同选'+guideTile(anchor.tile)+'。打掉这张孤张保留最低向听和最多进张，共'+anchor.metrics.outs+'枚未见。'};
  }
  if(!threats(s).every(seat=>safeFor(anchor.tile,s,seat)))return null;
  const gap=tablePosition(s).gap,known=knownCounts(s),totalBonus=s.hand.concat(s.groups.flatMap(g=>g.tiles)).reduce((n,t)=>n+tileCost(t,s),0);
  const seen=new Set([...s.hand,...s.visible,...s.indicators]);
  const blocked=new Map(),byKey=new Map(items.map(c=>[c.key,c]));
  const extra=(s.sticks||0)*1000+(s.honba||0)*300,limit=s.seatWind===0?12000:8000;
  let bestSmall=null;
  for(const [label,move] of menu){
    const c=byKey.get(move.key);
    if(c?.type!==1 || s.threats.every(seat=>safeFor(c.tile,s,seat)))continue;
    if(c.metrics.distance>0){
      if(c.metrics.distance<anchor.metrics.distance || tileCost(anchor.tile,s)>tileCost(c.tile,s) || totalBonus-tileCost(c.tile,s)>=3)continue;
      const routes=c.plans||(c.plans=handRoutes(afterMove(c),c.groups,s,known,c.metrics.distance));
      if(routes.some(p=>p.han>=3&&p.d<=c.metrics.distance))continue;
      blocked.set(label,{distance:c.metrics.distance});continue;
    }
    const ready=c.ready||(c.ready=readyValue(afterMove(c),c.groups,s,known,c.tile));
    const plan=ready.plans.find(p=>p.reach===!!move.reach);
    if(!plan || (move.reach&&s.indicators.length>1))continue;
    const live=plan.wins.filter(w=>w.ron||w.tsumo),copies=live.reduce((n,w)=>n+w.left,0);
    // readyValue prices the drawn five as ordinary. Leave the attack open
    // when its unseen red counterpart could improve the payout.
    if(live.some(w=>w.tile[0]==='5'&&w.tile[1]!=='z'&&!seen.has('0'+w.tile[1])))continue;
    const ron=Math.max(0,...live.map(w=>w.ron)),top=Math.max(ron,0,...live.map(w=>w.tsumo));
    if(copies>4 || top+extra>=limit)continue;
    const attack={tile:c.tile,reach:!!move.reach,copies,ron};
    blocked.set(label,attack);
    if(!bestSmall||ron>bestSmall.ron)bestSmall=attack;
  }
  if(!blocked.size)return null;
  const safe=s.threats.length===1?'立直家':'所有已立直的对手';
  const lesson='领先第二 '+gap+' 点，'+guideTile(anchor.tile)+'是'+safe+'的现物。';
  return {reason:mode,direct:blocked.size===menu.size-1,blocked,bestSmall,lesson};
}

function confirmedS42(local,policy,review){
  const attack=review?policy.blocked.get(review.action):policy.bestSmall;
  let lesson=policy.lesson;
  if(review)lesson+=(review.reported||'云端')+' 提议'+(review.action.startsWith('riichi ')?'立直打':'打')+guideTile(review.action.split(' ')[1])+'。';
  if(attack?.distance>0)lesson+='这条路线仍为'+attack.distance+'向听。';
  else if(attack)lesson+=(review?'这条路线':(attack.reach?'改立直打':'改打')+guideTile(attack.tile))+'有'+attack.copies+
    '枚未见和张，'+(attack.ron?'按可见牌普通荣和最多 '+attack.ron+' 点。':'普通荣和活张为零。');
  return {...local,s42Reason:policy.reason,guide:local.guide?{...local.guide,lesson}:local.guide,
    ...(review?{cloudReview:review}:{})};
}
