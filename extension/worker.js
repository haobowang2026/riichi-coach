importScripts('event-rules.js','shanten.js','scoring.js','reasoning.js');

const tileTypes=Array.from({length:34},(_,i)=>(i%9+1)+'mpsz'[Math.floor(i/9)]);
const normal=t=>t.replace('0','5');
const coreTile=t=>t[1]+t[0];
const simple=t=>t[1]!=='z' && !['1','9'].includes(t[0]);
const priorityHonor=(t,s)=>t[1]==='z' &&
  (+t[0]>=5 || +t[0]===s.wind+1 || +t[0]===s.seatWind+1);

function shapeFor(hand,groups) {
  const shape=new Shoupai(hand.map(coreTile));
  shape._fulou=groups.map(g=>{
    const digits=g.tiles.map(t=>normal(t)[0]).sort().join('');
    return g.tiles[0][1]+digits+(g.closed?'':digits[0]===digits[1]?'+':'-');
  });
  return shape;
}
function knownCounts(s) {
  const known={};
  for(const tile of [...s.visible,...s.hand,...s.indicators,...(s.starPool||[])]) {
    const t=normal(tile);
    known[t]=(known[t]||0)+1;
    if(known[t]>4) throw Error('可见张数异常');
  }
  return known;
}
function preservedYaku(hand,groups,s) {
  const counts={};
  for(const t of hand.map(normal)) counts[t]=(counts[t]||0)+1;
  if(groups.some(g=>priorityHonor(g.tiles[0],s)) ||
     Object.keys(counts).some(t=>counts[t]>=3 && priorityHonor(t,s))) return '役牌';
  const all=hand.concat(groups.flatMap(g=>g.tiles));
  if(all.every(simple)) return '断幺九';
  if(new Set(all.filter(t=>t[1]!=='z').map(t=>t[1])).size<=1) return '染手';
  if(groups.every(g=>g.tiles.every(t=>normal(t)===normal(g.tiles[0]))) &&
     Object.values(counts).filter(n=>n>=2).length+groups.length>=5) return '对对和路线';
  return '';
}

function threats(s) {
  return s.rivers.map((_,seat)=>seat).filter(seat=>seat!==s.seat && !s.outSeats?.includes(seat) &&
    (s.threats.includes(seat) || openPressure(s,seat)>0 || (s.openCounts[seat]>=3 && s.wall<=35) ||
      s.openCounts[seat]>=2 && s.wall<=40 && (s.eventRule==='dragon'&&s.dragonSeat===seat ||
        s.eventRule==='comeback'&&coachEvents.multiple(s.scores[seat])>=3 || s.eventRule==='fate'&&s.fateCounts?.[seat]>=3)));
}
function leading(s) {
  const south=coachEvents.sanmaStyle(s);
  if(south)return south==='protect';
  if(s.eventRule==='league'){
    const sorted=s.scores.slice().sort((a,b)=>b-a);
    if(s.scores[s.seat]>=sorted[1]&&s.scores[s.seat]-sorted[2]>=8000)return true;
  }
  return s.scores[s.seat] - Math.max(...s.scores.filter((_,i)=>i!==s.seat)) >= 8000;
}
function safeFor(t,s,seat){
  const n=normal(t);
  return s.rivers[seat].some(x=>normal(x)===n) ||
    (s.threats.includes(seat) && !!s.passedRiichi?.[seat]?.includes(n));
}
function danger(t,s,opponents) {
  return opponents.reduce((n,i)=>n+Number(!safeFor(t,s,i)),0);
}
function tileCost(t,s) {
  return coachEvents.visibleValue(t,s);
}
// The table flag describes the current wait. After our own draw/call and
// a free discard, the new river and new waits determine discard furiten.
function tableFuritenAfter(s,discard){
  return !!s.furiten&&(!discard||!!s.riichi);
}

// Count a ready hand's winning tiles separately from structural improvements.
// Situational yaku such as haitei are deliberately excluded from ordinary outs.
function evaluate(hand,groups,s,known,discard) {
  const shape=shapeFor(hand,groups), distance=xiangting(shape);
  const open=groups.some(g=>!g.closed);
  const param=coachEvents.scoreParams({...s,groups});
  const waits=[], ownRiver=s.rivers[s.seat].map(normal);
  const held={};
  for(const t of hand.concat(groups.flatMap(g=>g.tiles)).map(normal)) held[t]=(held[t]||0)+1;
  if(discard) ownRiver.push(normal(discard));
  let outs=0, yakuOuts=0;
  for(const t of tileTypes) {
    const [digit,suit]=t, n=Number(digit), counts=shape._bingpai[suit];
    if((s.players===3 && /^[2-8]m$/.test(t)) || held[t]>=4) continue;
    const left=4-(known[t]||0);
    if(left<=0 && distance!==0) continue;
    counts[n]++;
    const improves=xiangting(shape)<distance;
    counts[n]--;
    if(!improves) continue;
    outs+=left;
    if(distance!==0) continue;
    waits.push(t);
    if(left && !(coachEvents.spell(s,0,1)&&s.seatWind===0&&!open&&!s.riichi) && scoring.hule(shape,coreTile(t)+'+',param)?.hupai?.length) yakuOuts+=left;
  }
  const selfDiscard=distance===0 && waits.some(t=>ownRiver.includes(t));
  const furiten=distance===0 && (selfDiscard||tableFuritenAfter(s,discard));
  const route=preservedYaku(hand,groups,s);
  let quality=distance;
  if(open && distance===0 && yakuOuts===0) quality+=1.5;
  if(open && distance>0 && !route) quality+=0.75;
  if(distance===0 && !outs) quality+=1;
  return {distance,quality,outs,yakuOuts,furiten,selfDiscard,route,open};
}

function rankDiscards(s,known=knownCounts(s)) {
  const options=[], opponents=threats(s);
  for(const discard of new Set(s.hand)) {
    if(s.blocked.some(t=>normal(t)===normal(discard))) continue;
    const hand=s.hand.slice();
    hand.splice(hand.indexOf(discard),1);
    const shape=shapeFor(hand,s.groups);
    options.push({discard,hand,distance:xiangting(shape),risk:danger(discard,s,opponents)});
  }
  if(!options.length) return null;
  const bestDistance=Math.min(...options.map(o=>o.distance));
  const bestRisk=Math.min(...options.map(o=>o.risk));
  const defend=opponents.length>0 && (leading(s) || bestDistance>=2);
  const pool=defend ? options.filter(o=>o.risk===bestRisk) : options;
  const floor=Math.min(...pool.map(o=>o.distance));
  const candidates=pool.filter(o=>o.distance<=floor+(s.groups.some(g=>!g.closed)?1:0));
  for(const o of candidates) {
    Object.assign(o,evaluate(o.hand,s.groups,s,known,o.discard));
    o.cost=tileCost(o.discard,s)+(s.eventRule==='fate'?2*coachEvents.markedLoss(s,o.discard):0);
    o.chant=s.chants?coachEvents.chantHan(coachEvents.projected(s,o.discard)):0;
    delete o.hand;
  }
  candidates.sort((a,b)=>a.quality-b.quality ||
    (a.distance===0 && b.distance===0 ? Number(a.furiten)-Number(b.furiten) ||
       b.yakuOuts-a.yakuOuts : 0) || b.outs-a.outs || a.risk-b.risk || b.chant-a.chant || a.cost-b.cost);
  const chosen=candidates[0];
  chosen.defense=defend && chosen.risk<Math.max(...options.map(o=>o.risk));
  chosen.threatCount=opponents.length;
  chosen.safeCount=opponents.length-chosen.risk;
  chosen.safeSeats=opponents.filter(i=>safeFor(chosen.discard,s,i));
  chosen.riskSeats=opponents.filter(i=>!safeFor(chosen.discard,s,i));
  return chosen;
}

function usableCombinations(option,s) {
  if(s.players===3 && option.type===2)return [];
  const count=option.type===5?3:2;
  const fromHand=s.hand.filter(t=>normal(t)===normal(s.tile));
  const generated=[];
  if(option.type!==2 && fromHand.length>=count) {
    for(let i=0;i<fromHand.length;i++) {
      generated.push(Array.from({length:count},(_,k)=>fromHand[(i+k)%fromHand.length]).join('|'));
    }
  }
  // A legal open kan always consumes all three matching concealed tiles.
  const offered=option.type===5 && fromHand.length===3 ? [fromHand.join('|')] :
    option.combinations.length?option.combinations:generated;
  return [...new Set(offered)].map(x=>x.split('|')).filter(parts=>{
    if(parts.length!==count || parts.some(t=>!tileTypes.includes(normal(t)))) return false;
    const all=[...parts,s.tile].map(normal).sort();
    if(option.type!==2) return all.every(t=>t===all[0]);
    return all[0][1]!=='z' && all.every(t=>t[1]===all[0][1]) &&
      +all[1][0]===+all[0][0]+1 && +all[2][0]===+all[1][0]+1;
  });
}
function kuikae(tile,used,type) {
  const blocked=[normal(tile)];
  if(type===2) {
    const [lo,hi]=used.map(t=>Number(normal(t)[0])).sort((a,b)=>a-b);
    const n=Number(normal(tile)[0]);
    if(n<lo && hi<9) blocked.push(hi+1+tile[1]);
    if(n>hi && lo>1) blocked.push(lo-1+tile[1]);
  }
  return blocked;
}
function adviseCall(s) {
  const known=knownCounts(s),pass=evaluate(s.hand,s.groups,s,known);
  const opponents=threats(s);
  if(opponents.length && (leading(s)||pass.distance>=2))
    return {pass:true,reason:'对手已形成威胁，保留手里的防守牌'};
  const candidates=[];
  for(const option of s.calls) for(const used of usableCombinations(option,s)) {
    const hand=s.hand.slice();
    if(!used.every(t=>{
      const i=hand.indexOf(t);
      if(i<0) return false;
      hand.splice(i,1);
      return true;
    })) continue;
    const groups=[...s.groups,{tiles:[...used,s.tile],closed:false}];
    const kan=option.type===5;
    const after=kan?evaluate(hand,groups,s,known):rankDiscards({
      ...s,hand,groups,melds:groups.length,blocked:kuikae(s.tile,used,option.type)
    },known);
    if(!after) continue;
    const legalReady=after.distance===0 && after.yakuOuts>0 && !after.furiten;
    if((after.distance===0 && !legalReady) || (!after.route && !legalReady)) continue;
    const improves=after.quality<pass.quality ||
      (after.distance===pass.distance && legalReady &&
        (pass.furiten || (!pass.open && pass.yakuOuts===0 ? after.yakuOuts>pass.outs : after.yakuOuts>pass.yakuOuts)));
    const gainsHonor=priorityHonor(s.tile,s) && option.type!==2 && !pass.route;
    if(kan) {
      if(opponents.length || leading(s) || s.wall<=12 || after.distance>1 ||
        after.distance>pass.distance || (!legalReady && !after.route)) continue;
    } else if(!improves && !(gainsHonor && after.distance<=pass.distance)) continue;
    candidates.push({type:option.type,used,...after});
  }
  candidates.sort((a,b)=>a.quality-b.quality ||
    b.yakuOuts-a.yakuOuts || b.outs-a.outs || (a.type===5)-(b.type===5));
  if(candidates.length) return candidates[0];
  return {pass:true,reason:s.calls.some(c=>c.type===5)?
    (s.indicators.length>=5?'已亮五张指示牌，本巡优先保留原形':'明杠会增加杠宝牌，本巡优先保留原形'):
    '保留原形，副露的速度或役种收益有限'};
}

function canExtractNorth(s){
  return s.players===3 && s.canKita===true && s.hand.includes('4z') && ['rank','kita','kan'].includes(s.kind);
}
function afterNorth(s){
  const hand=s.hand.slice();hand.splice(hand.indexOf('4z'),1);
  return evaluate(hand,s.groups,s,knownCounts(s));
}
function northBonus(s,seat){
  const n=s.kitaCounts?.[seat]||0;
  return s.players===3 && n?n*(1+tileCost('4z',s)):0;
}
importScripts('trained.js','hand-coach.js','value-routes.js','table-guide.js','turn-review.js','draw-forecast.js','event-turns.js','s42.js','s42-policy.js','ahead.js','plan.js','archive-store.js');
const turnForecasts=new WeakMap();
function turnForecast(s,items,tile,alternative,reach=false,budgetMs=16){
  if(s.kind!=='rank'||!tile||s.eventRule&&!coachEvents.ordinary(s.eventRule))return null;
  const cuts=items.filter(c=>c.type===1),chosen=cuts.find(c=>c.tile===tile);
  if(!chosen)return null;
  const old=turnForecasts.get(items);
  if(old?.s===s&&old.tile===tile&&old.reach===reach&&(!alternative||old.alternative===alternative))return old.result;
  const other=alternative?cuts.find(c=>c.tile===alternative):cuts.filter(c=>normal(c.tile)!==normal(tile)).sort((a,b)=>
    Math.abs(a.metrics.distance-chosen.metrics.distance)-Math.abs(b.metrics.distance-chosen.metrics.distance)||
    b.metrics.outs-a.metrics.outs||a.tile.localeCompare(b.tile))[0];
  const result=drawForecast(s,items,tile,other?.tile,{budgetMs,reachTile:reach?tile:null});
  if(result){
    result.choices=cuts.filter(c=>!s.riichi||c.tile===s.lastDraw).map(c=>c.tile);result.reachTile=reach?tile:null;
    const names=s.players===3?['自己','下家','上家']:['自己','下家','对家','上家'];
    for(const row of result.rows){
      row.bonusLost=tileCost(row.tile,s);
      row.safety=s.threats.map(seat=>({opponent:names[(seat-s.seat+s.players)%s.players],safe:safeFor(row.tile,s,seat)}));
    }
    turnForecasts.set(items,{s,tile,alternative:other?.tile,reach,result});
  }
  return result;
}
function eventCandidates(s){
  const items=ruleCandidates(s);
  if(items.length<2)return items;
  const first=s.kind==='rank'?rankDiscards(s):adviseCall(s);
  const key=s.kind==='rank'?first?.discard:first?.pass?'0':first?.used?[first.type,...first.used.slice().sort()].join(':'):null;
  const index=items.findIndex(c=>c.key===key);
  if(index>0)items.unshift(items.splice(index,1)[0]);
  return items;
}
chrome.runtime.onInstalled?.addListener(async()=>{
  const cache=await caches.open('coach-version-repair'),key='https://riichi-coach.invalid/version-repair';
  const response=await cache.match(key);if(!response)return;
  const request=await response.json();await cache.delete(key);
  if(request.target!==chrome.runtime.getManifest().version || Date.now()-request.time>90000)return;
  const url=chrome.runtime.getURL('upgrade.html');
  const existing=(await chrome.tabs.query({url:url+'*'}))[0];
  if(existing)await chrome.tabs.update(existing.id,{url,active:true});else await chrome.tabs.create({url});
});
function decisionReply(s,items,preferred,start,source,withForecast=true){
  const verified=!!preferred||!!source;
  const rulePass=!preferred && s.kind==='kan' && s.selfKans?.length>0;
  let engine=source||(s.eventRule&&!coachEvents.ordinary(s.eventRule)?'活动规则 · '+coachEvents.names[s.eventRule]:s.players===3?'三麻规则':preferred?'本机 S42':rulePass?'本机规则':'训练模型 V1');
  if(eventTurns.custom(s))return eventTurns.reply(s,preferred?.eventPick||items[0],engine);
  const south=coachEvents.sanmaStyle(s),southPlan=south?valuePlan(s,items):null;
  if(south&&!source)engine=south==='value'?'三人南 · 追大牌':'三人南 · 守领先';
  let localDiscard=null;
  if(!preferred && canExtractNorth(s)){
    let extract=s.riichi && s.lastDraw==='4z';
    if(!s.riichi){
      localDiscard=rankDiscards(s);
      const north=afterNorth(s);
      extract=!!localDiscard && (localDiscard.discard==='4z' ||
        (!localDiscard.defense && north.distance===localDiscard.distance && north.outs>=localDiscard.outs));
      if(extract&&south==='value'){
        const norths=s.hand.filter(t=>t==='4z').length,ends=tileTypes.filter(t=>t[1]==='z'||t[0]==='1'||t[0]==='9');
        const needed=ends.filter(t=>!s.hand.includes(t)),seen=knownCounts(s);
        const onlyPair=norths===2&&!ends.some(t=>t!=='4z'&&s.hand.filter(x=>x===t).length>=2);
        if(!s.groups.length&&needed.length<=2&&(norths===1||onlyPair)&&needed.every(t=>(seen[t]||0)<4)||
          norths===2&&['pairs','triplets'].includes(southPlan?.line.id))extract=false;
      }
    }
    if(extract)preferred={kita:true};
    else if(s.kind==='kita')preferred={skipKita:true};
  }
  if(preferred?.kita || preferred?.skipKita){
    const guide=tableGuide({...s,display:'kita'},null);
    if(guide){
      guide.main=preferred.kita?'等待补摸牌':'保留手里的北';
      guide.lesson=preferred.kita?'拔出一张北计入宝牌，补摸后再选弃牌。':'这次跳过拔北，按牌桌的下一步操作。';
    }
    return {advice:preferred,guide,engine,calc:performance.now()-start};
  }
  if(rulePass)preferred={skipKan:true};
  if(preferred?.selfKan || preferred?.skipKan){
    const a=preferred.selfKan;
    const guide=tableGuide({...s,display:'kan'},null);
    if(guide)guide.lesson=a?'先选'+(a.type===4?'暗杠':'加杠')+guideTile(a.tile)+'，等岭上牌出现再决定弃牌。':'这次跳过杠，照当前牌桌继续。';
    return {advice:preferred,guide,engine,calc:performance.now()-start};
  }
  if(s.kind==='kan')return {guide:tableGuide({...s,display:'kan'},null),engine};
  const plan=south?southPlan:valuePlan(s,items);
  let southLook=null;
  if((plan||south) && s.players===3 && !preferred){
    const base=s.kind==='call'?adviseCall(s):localDiscard||rankDiscards(s);
    const seed=items.find(c=>s.kind==='rank'?c.tile===base?.discard:base?.pass?c.type===0:
      c.type===base?.type&&c.used?.slice().sort().join()===base?.used?.slice().sort().join());
    if(south){
      const paid=southWaitChoice(s,items,seed);
      let pick=plan?.pick||paid?.pick||seed;
      if(withForecast&&pick?.type===1&&pick.metrics.distance===1&&(!s.planExpiresAt||s.planExpiresAt-Date.now()>=100)){
        southLook=southValueLookahead(s,items,pick.tile);
        if(southLook&&southLook.pick!==pick.tile)pick=items.find(c=>c.tile===southLook.pick);
      }
      if(pick)preferred={pick,reach:pick.type===1&&(paid?.pick===pick?paid.reach:!!pick.ready?.reach)};
    }else if(seed)preferred={pick:seed};
  }
  const usePick=s.players===4 || !!preferred?.pick;
  let decision=usePick?coachDecision(s,items,preferred,!source&&!south,plan):null;
  if(!source && decision?.changed==='value' && s.players===4 && !s.eventRule)engine='本机打点策略';
  let advice=usePick?decision?.advice:(s.kind==='call'?adviseCall(s):localDiscard||rankDiscards(s));
  let rechecked=false;
  if(withForecast&&regularDesk(s)&&advice){
    const original=decision?.pick||items.find(c=>s.kind==='rank'?c.tile===advice.discard:
      advice.pass?c.type===0:c.type===advice.type&&c.follow===advice.discard&&c.used?.join()===advice.used?.join());
    const check=reviewTurn(s,items,original,advice.reach);
    if(check){
      decision=coachDecision(s,items,{pick:check.pick,reach:!!check.reach},false,null);
      decision.reason=check.reason;advice=decision.advice;
      if(advice.pass)advice.reason=check.reason;
      if(check.defense)advice.defense=true;
      engine=check.defense?'本机牌河复核':'本机顺位复核';rechecked=true;
    }
  }
  let forecast=null;
  if(withForecast&&s.kind==='rank'&&advice?.discard&&(!s.planExpiresAt||s.planExpiresAt-Date.now()>=80)){
    forecast=turnForecast(s,items,advice.discard,null,!!advice.reach);
    const [one,two]=forecast?.rows||[];
    if(!verified&&!plan&&!southLook&&!advice.defense&&!s.riichi&&!s.allowReach&&!leading(s)&&!threats(s).length&&
       (!decision?.changed||decision.changed==='s42')&&one?.distance>0&&two?.distance===one.distance&&two.outs===one.outs&&
       one.both!=null&&two.both!=null&&two.both-one.both>=.015&&tileCost(two.tile,s)===tileCost(one.tile,s)){
      const left=items.find(c=>c.tile===one.tile),right=items.find(c=>c.tile===two.tile);
      if(left&&right&&left.metrics.route===right.metrics.route&&left.metrics.quality===right.metrics.quality){
        decision=coachDecision(s,items,{pick:right,reach:false},false,null);
        advice=decision.advice;engine='本机两摸推演';
        decision.reason='两种切法的向听和有效进张相同。按未见牌推算，打'+guideTile(two.tile)+'后连续两摸都推进的机会更高。';
        forecast={...forecast,rows:[two,one]};
      }
    }
  }
  let guide=null;
  try{guide=tableGuide(s,advice,decision);}catch{}
  if(guide&&advice?.discard&&south==='value'){
    const cached=southLookaheads.get(items);
    const priced=southLook||(cached?.s===s?cached.result:null);
    if(priced?.rows.some(row=>row.tile===advice.discard))guide.southLookahead={...priced,selected:advice.discard};
  }
  if(guide&&forecast)guide.drawForecast=forecast;
  return {advice,guide,review:decision?.review,engine,calc:performance.now()-start,...(rechecked?{rechecked:true}:{})};
}
chrome.runtime.onMessage.addListener((s,sender,reply)=>{
  if(s?.kind==='draw-comparison'){
    const v=s.position;
    if(!sender.tab||v?.kind!=='rank'||![3,4].includes(v.players)||!Array.isArray(v.hand)||v.hand.length>14||
       !Array.isArray(v.visible)||v.visible.length>144||!v.hand.includes(s.tile)||!v.hand.includes(s.alternative))return;
    try{
      if(s.history?.events?.length<=256)v.passedRiichi=passedAfterRiichi(s.history,v.players);
      reply({forecast:turnForecast(v,ruleCandidates(v),s.tile,s.alternative,!!s.reach,65)});
    }catch{reply({forecast:null});}
    return;
  }
  if(s?.kind==='ahead-stop'){if(sender.tab)stopAhead(ownerOf(sender));reply({ok:true});return;}
  if(s?.kind==='open-plan-settings'){
    chrome.runtime.openOptionsPage().then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
  }
  if(s?.kind==='plan-settings'){
    if(!planSetup(sender))return;
    planSettings(s).then(reply,()=>reply({error:{message:'套餐设置暂不可用'}}));return true;
  }
  if(s?.kind==='cloud-release'){
    if(sender.tab)releaseCloud(s.ticket,sender);reply({ok:true});return;
  }
  if(s?.kind==='cloud-result'){
    if(!sender.tab)return;
    takeCloud(s.ticket,sender,s.foreground!==false).then(reply,()=>reply({cloudNote:'云端暂不可用'}));return true;
  }
  if(s?.kind==='model-status'){
    (async()=>{
      const profile=await lookupPlan(false,s.refresh===true),v=chrome.runtime.getManifest().version;loadedReceipt(sender);
      if(profile?.enabled){
        const model='ChatGPT 订阅教练 '+v,err=profile.error,reasoning=profile.reasoning;
        const retry=['network_error','connection_error','catalog_timeout','timeout','socket_interrupted','stream_interrupted',
          'identity_verification_unavailable','subscription_sharing_usage_unavailable'].includes(err?.code);
        if(!profile.sharing)return {model,reasoning,source:err?.message||'套餐待授权，可在模型设置中连接',waiting:true,retry};
        if(err)return {model,reasoning,source:err.message||'云端暂时不可用',waiting:true,retry};
        if(profile.transportReady||profile.networkVerified)return {model,reasoning,source:'已授权，云端已连通'};
        return {model,reasoning,source:'订阅授权已保存，正在连接云端',retry:true,waiting:true};
      }
      const ok=await s42Native.warm();return {model:(ok?'S42 教练 ':'打点教练 ')+v,
        source:!profile?'本机建议可用，正在重连订阅组件':ok?'四麻模型已连接':'本机快速建议可用，正在连接 S42',retry:!profile||!ok};
    })().then(reply,()=>reply({model:'打点教练 '+chrome.runtime.getManifest().version,source:'本机快速建议可用，正在重连',retry:true}));return true;
  }
  if(!['rank','call','kan','kita','guide',...Object.keys(coachEvents.phases)].includes(s?.kind) || ![3,4].includes(s.players) || !Array.isArray(s.hand) || s.hand.length>(s.kind==='give'?17:14) ||
     !Array.isArray(s.visible) || s.visible.length>144) return;
  if(s.kind==='kita' && !canExtractNorth(s))return;
  try {
    const start=performance.now();
    if(sender?.tab && Date.now()-planStatusAt>15000)void lookupPlan().catch(()=>{});
    const history=s.history;delete s.history;delete s.chants;
    if(s.eventRule&&!coachEvents.allowed(s.eventRule,s.players)){reply({note:'请选择与桌上人数一致的玩法'});return;}
    if(s.outSeats?.includes(s.seat)){reply({note:'本小局已和，等待其他玩家'});return;}
    if(s.eventRule==='dragon'&&!Number.isInteger(s.dragonSeat)){reply({note:'等待本巡公开的目玉标记'});return;}
    if(s.eventRule==='arcana'&&!coachEvents.cards(s.spellCode||0).every(n=>n>=1&&n<=5)){reply({note:'等待桌面三张规则卡'});return;}
    if(s.eventRule==='fate'&&!s.fateCounts){reply({note:'等待已公开的命运牌'});return;}
    if(['opened','mirror'].includes(s.eventRule)&&!s.openTiles){reply({note:'等待牌桌同步公开手牌'});return;}
    if(s.eventRule==='blood'){
      if(s.hand.some(t=>!/^[1-9][mps]$/.test(t))||s.indicators.length){reply({note:'当前牌桌与赤羽的牌组不符，请核对玩法'});return;}
      s.allowReach=false;s.furiten=false;s.threats=[];
    }
    if(history?.events?.length>0 && history.events.length<=256){
      s.passedRiichi=passedAfterRiichi(history,s.players);
      if(s.eventRule==='chant')s.chants=coachEvents.chants(history,s.players);
      if(s.riichi&&s.eventRule){
        const ri=history.events.findIndex(e=>e.move.seat===s.seat&&e.move.reach);
        if(ri>=0){
          const after=history.events.slice(ri+1);
          s.afterReachCuts=after.filter(e=>e.move.seat===s.seat&&['discard','hidden_discard'].includes(e.move.type)).length;
          s.publicIppatsu=s.afterReachCuts<(coachEvents.spell(s,1,2)?3:1)&&
            !after.some(e=>['chi','pon','daiminkan','ankan','kakan','partial_win'].includes(e.move.type));
        }
      }
    }
    if(s.eventRule==='chant' && !s.chants){reply({note:'等待咏唱牌河同步'});return;}
    if(s.kind==='guide'){
      if(s.display==='win'&&s.eventRule){
        const win=eventTurns.actualWin(s);
        if(win){reply({guide:{situation:'持点 '+s.scores[s.seat],main:'确认桌面的'+s.win+'按钮',lesson:win.names,
          high:'按已公开牌估算 '+win.points+' 点，里宝、本场、供托另计。',eventLine:coachEvents.situation(s),opponents:opponentGuide(s)}});return;}
      }
      if(['blood','wild'].includes(s.eventRule)){reply({guide:{situation:'持点 '+s.scores[s.seat],lesson:coachEvents.situation(s),main:'等待牌桌操作',high:'',opponents:opponentGuide(s)}});return;}
      const preview=s.ponder===true?startAhead(s,history,sender):null;
      reply({guide:tableGuide(s,null),...(preview?{preview}:{})});return;
    }
    const regular=s.kind==='rank'||s.kind==='call';
    const distinctive=s.eventRule&&!coachEvents.ordinary(s.eventRule);
    const items=eventTurns.custom(s)?eventTurns.options(s):regular?(distinctive?eventCandidates(s):s.players===4?trainedPolicy(s):ruleCandidates(s)):[];
    if(eventTurns.custom(s)&&!items.length){reply({note:'等待与本场规则匹配的公开操作'});return;}
    if(planPipe.state?.enabled){
      prepareCloud(s,items,history,start,sender).then(reply,()=>reply(decisionReply(s,items,null,start)));return true;
    }
    const localPrior=aheadByView.size&&history?takeAhead(s,history,ownerOf(sender),cloudMenu(s,items,modelOptions(s,items)),items)?.prior:null;
    if(s.players===4 && !distinctive && history){
      const options=modelOptions(s,items);
      const budget=Math.min(200,Math.max(0,(s.modelWaitMs??200)-(performance.now()-start)));
      s42Native.ask({kind:s.kind,round:history,seat:s.seat,hand:s.hand,step:s.step,options},budget).then(answer=>{
        try{reply({...decisionReply(s,items,verifiedPick(s,items,answer,options),start),...(localPrior?{prior:localPrior}:{})});}
        catch{reply(decisionReply(s,items,null,start));}
      });return true;
    }
    reply({...decisionReply(s,items,null,start),...(localPrior?{prior:localPrior}:{})});
  } catch {reply({error:true});}
});
