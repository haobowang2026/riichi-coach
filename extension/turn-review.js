// Only the acting hand, public melds, discards and current scores are used.
function regularDesk(s){
  return !s.eventRule||coachEvents.ordinary(s.eventRule);
}
function openPressure(s,i){
  if(!regularDesk(s)||s.openCounts[i]<2||s.threats.includes(i))return 0;
  const sets=(s.tableMelds?.[i]||[]).filter(g=>!g.closed);
  if(sets.length<2)return 0;
  const wind=(s.seatWind+i-s.seat+s.players)%s.players;
  const value=sets.some(g=>priorityHonor(g.tiles[0],{wind:s.wind,seatWind:wind}));
  const bonus=sets.flatMap(g=>g.tiles).reduce((n,t)=>n+tileCost(t,s),northBonus(s,i));
  const river=s.rivers[i].length;
  if(sets.length<3&&s.wall>28&&river<10&&!(s.wall<=40&&(value||bonus)))return 0;
  return 4+Number(value)+Math.min(3,bonus)+Number(wind===0)+Number(sets.length>=3);
}
function riverRisk(s,t,i,known){
  if(safeFor(t,s,i))return 0;
  const face=normal(t),n=+face[0],suit=face[1];
  const weight=s.threats.includes(i)?9:openPressure(s,i)||5;
  if(suit==='z')return weight*Math.max(1,4-(known[face]||0));
  // Both ends of a middle tile's suji must be covered. A wall of four
  // blocks sequences through it, but pairs and closed waits remain possible.
  const routes=[-1,1].filter(dir=>n+dir*3>=1&&n+dir*3<=9);
  const blocked=routes.filter(dir=>safeFor((n+dir*3)+suit,s,i)||
    [1,2].some(step=>known[(n+dir*step)+suit]===4)).length;
  const shape=blocked===routes.length?2:blocked?3:4;
  return weight*shape;
}
function closingHand(s){
  const dealer=(s.seat-s.seatWind+s.players)%s.players;
  return regularDesk(s)&&(s.wind>=2||s.wind===1&&dealer===s.players-1);
}
function placementOuts(s,line){
  const me=s.seat,now=s.scores,rank=points=>1+points.filter((p,i)=>p>points[me]||p===points[me]&&i<me).length;
  const start=rank(now),pot=(s.sticks||0)*1000,repeat=(s.honba||0)*100;
  let first=0,up=0,live=0;
  function score(paid,left){
    const points=now.map((p,i)=>p-paid[i]);
    points[me]+=pot+paid.reduce((a,b)=>a+b,0);
    const end=rank(points);
    live+=left;
    if(end<start)up+=left;
    if(end===1)first+=left;
  }
  for(const w of line.wins){
    if(w.ron)for(let payer=0;payer<s.players;payer++){
      if(payer===me)continue;
      score(now.map((_,i)=>i===payer?w.ron+(s.players-1)*repeat:0),w.left);
    }
    if(w.tsumo&&w.tsumoPayments)score(w.tsumoPayments.map((p,i)=>i===me?0:p+repeat),w.left);
  }
  return {first,up,live};
}
function closingTarget(s){
  const me=s.seat,points=s.scores[me],pot=(s.sticks||0)*1000,extra=(s.players-1)*(s.honba||0)*100;
  const ahead=s.scores.map((v,i)=>({v,i})).filter(x=>x.v>points||x.v===points&&x.i<me).sort((a,b)=>a.v-b.v||b.i-a.i);
  if(!ahead.length)return null;
  const next=ahead[0],gap=next.v-points;
  const need=factor=>Math.max(0,Math.ceil((gap+Number(next.i<me)-pot)/(100*factor))*100-extra);
  return {gap,seat:next.i,direct:need(2),other:need(1),place:ahead.length};
}
function placementText(s){
  const target=closingHand(s)&&closingTarget(s);
  if(!target)return '';
  const names=s.players===3?['自己','下家','上家']:['自己','下家','对家','上家'];
  const name=names[(target.seat-s.seat+s.players)%s.players];
  if(!target.other)return '计入本场和供托，荣和任一家可升到第'+target.place+'。';
  return '升到第'+target.place+'需直击'+name+'至少'+target.direct+'点，或荣和其他家至少'+target.other+'点（已计本场和供托）。';
}
// For a proposed cheap opening, prove that even the best ordinary
// one-draw-to-tenpai route cannot move up. A timeout never vetoes a call.
function nextPlacement(s,c,known,deadline){
  const held=afterMove(c),rivers=s.rivers.slice();
  rivers[s.seat]=rivers[s.seat].concat(c.type===1?c.tile:c.follow);
  const next={...s,rivers,reachTiles:[],allowReach:c.groups.every(g=>g.closed)&&s.wall-s.players>=4};
  let live=0,up=0,first=0;
  for(const d of shapeDraws(held,c.groups,s,known,1)){
    if(!d.left)continue;
    let canWin=false,canRise=false,canLead=false;
    const hand=held.concat(d.tile),counts={...known,[d.tile]:(known[d.tile]||0)+1};
    for(const cut of new Set(hand)){
      if(performance.now()>=deadline)return null;
      const after=hand.slice();after.splice(after.indexOf(cut),1);
      if(xiangting(shapeFor(after,c.groups))!==0)continue;
      for(const line of readyValue(after,c.groups,next,counts,cut).plans){
        const chances=placementOuts(s,line);
        canWin||=chances.live>0;canRise||=chances.up>0;canLead||=chances.first>0;
      }
    }
    if(canWin)live+=d.left;
    if(canRise)up+=d.left;
    if(canLead)first+=d.left;
  }
  return {live,up,first};
}
function cheapOpening(s,c,pass,known){
  const target=closingTarget(s);
  if(!target||s.seatWind===0||s.threats.length||s.wall<6*s.players||!pass||pass.metrics.open||
     pass.metrics.distance>2||![2,3].includes(c.type)||c.metrics.distance!==1||target.direct<3900||
     !s.scores.some(p=>p<s.scores[s.seat])||s.scores.some(p=>p<s.scores[s.seat]&&s.scores[s.seat]-p<8000))return false;
  return nextPlacement(s,c,known,performance.now()+35)?.up===0;
}
function reviewTurn(s,items,chosen,reach){
  if(!chosen||!regularDesk(s)||s.riichi)return null;
  const closing=closingHand(s),enemies=threats(s);
  if(!closing&&!enemies.length)return null;
  const known=knownCounts(s);
  if(s.kind==='call'){
    const pass=items.find(c=>c.type===0);
    if(closing&&cheapOpening(s,chosen,pass,known))return {pick:pass,reason:'这次鸣牌后，下一摸直接听牌的常规打点仍难升位。保留门清和立直机会。'};
    return null;
  }
  if(s.kind!=='rank'||chosen.type!==1)return null;
  const risk=t=>enemies.reduce((sum,i)=>sum+riverRisk(s,t,i,known),0);
  const baselineRisk=risk(chosen.tile);
  const eligible=c=>c.type===1&&c.metrics.distance===chosen.metrics.distance&&
    !s.threats.some(i=>safeFor(chosen.tile,s,i)&&!safeFor(c.tile,s,i));
  if(closing&&chosen.metrics.distance===0&&closingTarget(s)){
    let best=null,base=null;
    for(const c of items.filter(eligible)){
      if(risk(c.tile)>baselineRisk)continue;
      const ready=c.ready||(c.ready=readyValue(c.hand,c.groups,s,known,c.tile));
      for(const line of ready.plans){
        const v=placementOuts(s,line);
        if(c===chosen&&line.reach===!!reach)base=v;
        if(!best||v.first>best.first||v.first===best.first&&v.up>best.up)best={...v,pick:c,reach:line.reach};
      }
    }
    if(base&&best&&best.live*2>=base.live&&
       (best.first&&!base.first||best.up&&!base.up))return {...best,reason:'按当前点差，'+(best.reach?'立直后':'')+'这组等待有'+(best.first?'反超到第一':'提升顺位')+'的和牌机会。'};
  }
  if(!baselineRisk||chosen.metrics.distance<1||(!closing&&!leading(s)&&chosen.metrics.distance<2&&enemies.length<2))return null;
  const bonus=s.hand.concat(s.groups.flatMap(g=>g.tiles)).reduce((n,t)=>n+tileCost(t,s),northBonus(s,s.seat));
  if(chosen.metrics.distance===1&&bonus>=3&&!leading(s))return null;
  const better=items.filter(c=>eligible(c)&&c.metrics.quality<=chosen.metrics.quality&&
    c.metrics.outs>=Math.ceil(chosen.metrics.outs*.75)&&tileCost(c.tile,s)<=tileCost(chosen.tile,s)&&
    (!chosen.metrics.route||c.metrics.route===chosen.metrics.route)&&
    enemies.some(i=>safeFor(c.tile,s,i)&&!safeFor(chosen.tile,s,i))&&risk(c.tile)*4<=baselineRisk*3)
    .sort((a,b)=>risk(a.tile)-risk(b.tile)||b.metrics.outs-a.metrics.outs);
  if(!better.length)return null;
  const pick=better[0],safe=enemies.filter(i=>safeFor(pick.tile,s,i));
  if(closing&&chosen.metrics.distance===1&&closingTarget(s)){
    const end=performance.now()+35;
    const old=nextPlacement(s,chosen,known,end),alt=old&&nextPlacement(s,pick,known,end);
    if(!alt||old.first>alt.first||old.up>alt.up||old.live&&!alt.live)return null;
  }
  const relative=s.players===3?['自己','下家','上家']:['自己','下家','对家','上家'];
  const who=safe.map(i=>relative[(i-s.seat+s.players)%s.players]).join('、');
  return {pick,defense:true,reason:'打'+guideTile(pick.tile)+'是'+who+'的现物，仍为'+guideProgress(pick.metrics.distance)+'，保留'+pick.metrics.outs+'枚未见进张。'+
    (safe.length<enemies.length?'对其他威胁家仍有风险。':'')};
}
