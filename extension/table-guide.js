function guideTile(t) {
  const [n,s]=t;
  if(s==='z')return '东南西北白发中'[Number(n)-1];
  return (n==='0'?'赤五':'一二三四五六七八九'[Number(n)-1])+coachSuits[s];
}
const guideProgress=n=>n===0?'听牌':n+'向听';
function opponentGuide(s){
  const names=s.players===3?['自己','下家','上家']:['自己','下家','对家','上家'];
  const results=[];
  for(let i=1;i<s.players;i++){
    const seat=(s.seat+i)%s.players, melds=s.tableMelds?.[seat]||[], river=s.rivers[seat]||[];
    const wind=(s.seatWind+i)%s.players, gap=s.scores[seat]-s.scores[s.seat];
    const head=names[i]+(wind===0?'（庄）':'')+'　'+(gap>0?'领先你 '+gap:gap<0?'落后你 '+(-gap):'同点');
    const signs=[];
    if(s.outSeats?.includes(seat)){results.push(head+' · 本小局已和，已退出收付');continue;}
    if(s.openTiles?.[seat]?.length)signs.push('公开手牌 '+s.openTiles[seat].map(guideTile).join('、'));
    if(s.eventRule==='fate'&&s.fateCounts)signs.push('和牌 ×'+(1+s.fateCounts[seat]));
    if(s.eventRule==='comeback')signs.push('和牌 ×'+coachEvents.multiple(s.scores[seat]));
    if(s.eventRule==='dragon' && s.dragonSeat===seat)signs.push('目玉标记 · 与其收付翻倍');
    if(s.eventRule==='burst' && s.burstState?.[seat]?.[1])signs.push('已过载 · 放铳多计两番');
    if(s.eventRule==='blood'&&s.gaps)signs.push('定缺'+coachSuits[s.gaps[seat]]);
    if(s.threats.includes(seat))signs.push('已立直');
    else if(openPressure(s,seat))signs.push(s.openCounts[seat]+'副露，注意放铳');
    if(s.players===3 && s.kitaCounts?.[seat])signs.push('已拔北 '+s.kitaCounts[seat]+' 张');
    const suited=melds.filter(g=>g.tiles[0][1]!=='z'),suits=new Set(suited.map(g=>g.tiles[0][1]));
    if(suited.length>=2 && suits.size===1)signs.push('两组以上'+coachSuits[[...suits][0]]+'子面子，可能染手');
    const dragons=new Set(melds.map(g=>normal(g.tiles[0])).filter(t=>/^[567]z$/.test(t)));
    if(dragons.size===2)signs.push('已有两组三元刻杠，慎打'+guideTile(['5z','6z','7z'].find(t=>!dragons.has(t))));
    const bonus=melds.flatMap(g=>g.tiles).reduce((n,t)=>n+tileCost(t,s),0);
    if(bonus>=2)signs.push('公开面子已带'+bonus+'番宝牌');
    if(s.eventRule==='eclipse' && bonus<0)signs.push('公开面子宝牌与影牌合计 '+bonus+' 番');
    if(s.chants?.[seat])signs.push('牌河咏唱 +'+coachEvents.chantHan(s.chants[seat])+' 番');
    if(!signs.length && s.openCounts[seat])signs.push('已副露'+s.openCounts[seat]+'组');
    if(!signs.length)signs.push('待牌线索不足');
    if(s.eventRule!=='blood'&&(s.threats.includes(seat) || s.openCounts[seat]>=2)){
      const safe=[...new Set(s.hand.map(normal))].filter(t=>safeFor(t,s,seat));
      signs.push(safe.length?'对该家现物 '+safe.slice(-3).map(guideTile).join('、'):'手中未见该家现物');
    }
    results.push(head+' · '+signs.join(' · '));
  }
  return results;
}
function scoreLine(p,sanma=false) {
  const ron=pointRange(p.wins,'ron'),tsumo=pointRange(p.wins,'tsumo');
  const method=p.locked?'已立直':p.reach?'若立直':'当前';
  if(!ron && !tsumo)return '目前未见能靠常规役种和出的活张';
  const alt=p.alternative, otherRon=alt && pointRange(alt.wins,'ron');
  const comparison=alt && ron && otherRon!==ron ? '；'+(alt.reach?'若立直':'默听')+(otherRon?'荣和 '+otherRon:'不能普通荣和'):'';
  const points=[ron?'荣和 '+ron:'',tsumo&&(sanma||!ron)?(sanma?'自摸两家合计 ':'自摸合计 ')+tsumo:''].filter(Boolean).join('，');
  return method+points+comparison+'。按普通和牌估算，不计和张为赤五、里宝、本场、供托';
}
function compareDefense(s,advice,decision,ready){
  if(s.players!==4 || s.kind!=='rank' || s.riichi || s.threats.length<2 || !advice?.discard || !ready?.ronOuts || !decision?.review)return null;
  const opponents=s.threats,dealer=(s.seat-s.seatWind+4)%4;
  const safe=tile=>opponents.filter(seat=>safeFor(tile,s,seat));
  const current=safe(advice.discard);
  if(current.length===opponents.length)return null;
  const alternatives=Object.entries(decision.review.choices)
    .map(([tile,shape])=>({tile,shape,seats:safe(tile)}))
    .filter(a=>a.seats.length>current.length && current.every(seat=>a.seats.includes(seat)));
  alternatives.sort((a,b)=>b.seats.length-a.seats.length || Number(b.seats.includes(dealer))-Number(a.seats.includes(dealer)) ||
    a.shape.d-b.shape.d || b.shape.outs-a.shape.outs || a.shape.cost-b.shape.cost);
  const alt=alternatives[0];
  if(!alt)return null;
  const name=seat=>seat===dealer?'庄家':['自己','下家','对家','上家'][(seat-s.seat+4)%4];
  const uncertain=opponents.filter(seat=>!alt.seats.includes(seat)).map(name);
  let shape='会退到'+guideProgress(alt.shape.d);
  if(alt.shape.d===0){
    const hand=s.hand.slice();hand.splice(hand.indexOf(alt.tile),1);
    const value=readyValue(hand,s.groups,s,decision.known,alt.tile);
    shape=value.ronOuts?'仍听牌，'+(value.reach?'立直后':'')+'有'+value.ronOuts+'枚未见荣和张':'仍听牌，当前普通荣和活张为零';
  }
  const extras=[];
  if(s.honba)extras.push('本场加'+(s.honba*300)+'点');
  if(s.sticks)extras.push('桌上有'+(s.sticks*1000)+'点供托');
  const attack='打'+guideTile(advice.discard)+'保听，'+ready.ronOuts+'枚未见荣和张，'+(ready.reach?'立直后':'')+
    '普通荣和'+pointRange(ready.wins,'ron')+(extras.length?'，'+extras.join('，'):'')+'。';
  const defend='若守可打'+guideTile(alt.tile)+'，是'+alt.seats.map(name).join('、')+'的现物'+
    (uncertain.length?'，'+uncertain.join('、')+'仍可能荣和':'')+'，'+shape+'。';
  return {tile:alt.tile,lesson:attack+defend};
}
function scoreGoal(s,pos,ready){
  if(pos.protect)return '你有'+pos.gap+'点缓冲，有威胁时优先守位';
  if(pos.rank===1)return pos.gap?'优势只有'+pos.gap+'点，能快和就先扩大领先':'同点争先，先争有役听牌';
  if(ready?.ronOuts){
    const points=ready.wins.map(w=>w.ron).filter(Boolean),min=Math.min(...points);
    const pot=1000*(s.sticks||0), honba=300*(s.honba||0);
    // Newly offered riichi sticks come from our own score and cancel on a win.
    if(min+honba+pot>pos.gap)return '按当前点差，荣和任一家就能超过现首位';
    const leader=s.scores.indexOf(Math.max(...s.scores));
    const direct=ready.wins.map(w=>w.ronBySeat?.[leader]??w.ron).filter(Boolean);
    if(direct.length&&2*(Math.max(...direct)+honba)+pot>pos.gap)return '若直击现首位，'+(2*(Math.min(...direct)+honba)+pot>pos.gap?'当前打点够超过该家':'高打点的和张能超过该家');
  }
  if(pos.rank>2 && pos.next<pos.gap)return '先追前一位还差'+pos.next+'点，再看能否争一';
  return pos.gap>=8000?'差距较大，进张相近时多留高番路线':'先争有役好形，避免一味等大牌';
}
function selfKanGuide(s,known,base){
  const lessons=[];
  for(const offer of s.selfKans||[]){
    const targets=new Set(offer.combinations.flatMap(c=>c.split('|')).filter(t=>/^[0-9][mpsz]$/.test(t)).map(normal));
    for(const target of targets){
      const hand=s.hand.slice(),consumed=hand.filter(t=>normal(t)===target);
      let groups=s.groups.slice();
      if(offer.type===4 && consumed.length===4){
        for(const t of consumed)hand.splice(hand.indexOf(t),1);
        groups.push({tiles:consumed,closed:true});
      }else if(offer.type===6 && consumed.length===1){
        const idx=groups.findIndex(g=>!g.closed && g.tiles.length===3 && g.tiles.every(t=>normal(t)===target));
        if(idx<0)continue;
        hand.splice(hand.indexOf(consumed[0]),1);
        groups[idx]={tiles:groups[idx].tiles.concat(consumed[0]),closed:false};
      }else continue;
      const m=evaluate(hand,groups,s,known);
      const label=(offer.type===4?'暗杠':'加杠')+guideTile(target);
      if(s.threats.length || s.wall<=12)lessons.push(label+(s.indicators.length>=5?'时指示牌已满五张':'会增加杠宝牌')+(offer.type===6?'，也可能被抢杠':'')+'。目前倾向先不杠。');
      else if(Number.isFinite(base) && m.distance>base)lessons.push(label+'会拆开牌形，比直接弃牌多'+(m.distance-base)+'向听，先不杠。');
      else lessons.push('可以考虑'+label+'。岭上摸牌前为'+guideProgress(m.distance)+'，补牌后再选弃牌。');
    }
  }
  return lessons.join(' ');
}
function handGuide(s,advice,decision){
  const known=decision?.known||knownCounts(s), pos=decision?.pos||tablePosition(s);
  let hand=s.hand.slice(),groups=s.groups;
  if(decision){hand=afterMove(decision.pick);groups=decision.pick.groups;}
  else{
    if(advice?.used){
      for(const t of advice.used){const i=hand.indexOf(t);if(i>=0)hand.splice(i,1);}
      groups=[...groups,{tiles:[...advice.used,s.tile],closed:false}];
    }
    if(advice?.discard){const i=hand.indexOf(advice.discard);if(i>=0)hand.splice(i,1);}
  }
  const situation=pos.standing+' · 持点 '+s.scores[s.seat]+(s.seatWind===0?' · 自己坐庄':'')+' · 余牌'+s.wall+'张';
  if(hand.length!==13-3*groups.length || s.display==='win'){
    const lesson=s.display==='win'?'已有和牌机会，先确认桌面的和牌按钮。':s.display==='kan'?(selfKanGuide(s,known) || '先看已有杠选项。开杠后等岭上牌再重算手牌。'):'等待下一次摸打，再比较具体进张。';
    return {situation,lesson,main:'等待当前动作完成',high:'',opponents:opponentGuide(s)};
  }
  const base=decision?.pick.metrics.distance??xiangting(shapeFor(hand,groups));
  const plans=decision?.pick.plans||handRoutes(hand,groups,s,known,base);
  const primary=plans.find(p=>p.d<=base+1);
  const bonus=hand.concat(groups.flatMap(g=>g.tiles)).reduce((n,t)=>n+tileCost(t,s),northBonus(s,s.seat));
  const open=groups.some(g=>!g.closed);
  let high='',main='',lesson=decision?.reason||'',ready;
  if(base===0){
    ready=decision?.pick.ready||readyValue(hand,groups,s,known,advice?.discard,advice?.origin);
    const live=ready.waits.filter(w=>w.left>0);
    main=live.length?'听'+live.map(w=>guideTile(w.tile)+'×'+w.left).join('、')+'（未见）':'形上听牌，等待牌已全部可见';
    if(ready.furiten)main+=' · '+(ready.selfDiscard?'舍牌振听':'当前振听')+'，只能自摸';
    const legal=ready.wins.filter(w=>w.ron>0);
    if(!ready.furiten && legal.length && legal.length<live.length)main+=' · 普通荣和只可和'+legal.map(w=>guideTile(w.tile)).join('、');
    if(!ready.furiten && !legal.length && live.length)main+=' · 当前不能普通荣和';
    if(s.players===4||coachEvents.sanmaStyle(s))high=scoreLine(ready,s.players===3);
    else high=primary?primary.name+' · '+primary.detail:'先确认役种与和牌条件';
    if(!lesson){
      if(ready.reach && !ready.locked)lesson='这次可选立直。'+(ready.alternative?.ronOuts?'若想保留弃和余地，也可默听。':'这组等待靠立直取得荣和役。');
      else if(ready.alternative?.reach && ready.ronOuts)lesson='默听已有役，可以荣和，也保留下一巡改听或撤退的余地。';
      else if(ready.furiten)lesson=ready.selfDiscard?'自己的牌河里有其中一张和张，整组等待都无法荣和。先看自摸或换听。':'桌面标记了振听，这一刻只能自摸。等下一次状态更新再看能否荣和。';
      else lesson=ready.ronOuts?'已有'+ready.ronOuts+'枚未见有役荣和张，先保住这组等待。':'先看能否自摸，或换成有役且能荣和的等待。';
    }
  }else{
    main=primary?primary.name+' · '+primary.detail:'先组好面子和雀头，保留相连的数牌';
    const maxDelay=s.wall<=20 || s.threats.length?0:1;
    const line=plans.find(p=>p.han>=2 && p.d<=base+maxDelay);
    if(line)high=line.name+' · '+guideProgress(line.d)+'，'+(line.name==='国士无双'?'役满':line.han+'番')+'。'+(line===primary?'成牌还需保住这条路线':line.detail);
    const seq=(!line || line.han===2) && s.wall>16?sequenceRoute(hand,groups,s,known):null;
    if(seq && (!line || seq.missing.length===0) && (seq.han>=2 || bonus>=2))high=seq.name+' · '+seq.han+'番。'+seq.target+(seq.missing.length?'还缺'+seq.missing.map(guideTile).join('、'):'所需三组顺子已齐')+'，还要配齐另一组面子和雀头'+(bonus>0?'；目前另持'+bonus+'番宝牌价值':'');
    if(!high && bonus>0)high='手上已有'+bonus+'番宝牌价值，先确定'+(primary?primary.name:'能和牌的役种')+'，再把宝牌带进和牌';
    if(!high)high=(s.wall<=20 || s.threats.length)?'当前优先速度和安全，暂不为大牌多退一向听':'暂时看不到近的大牌路线，先保留有效搭子';
    if(!lesson && s.kind==='call'){
      if(advice?.pass){
        const m=decision?.other?.metrics;
        lesson=m?'跳过维持'+guideProgress(base)+'；鸣牌后'+guideProgress(m.distance)+(m.distance===0 && !m.yakuOuts?'，普通荣和无役':'，有效进张'+m.outs+'枚未见')+'。':'保留原形，等能推进听牌或确立役种的鸣牌。';
      }else if(advice?.type===5)lesson='手中三张用于明杠。岭上摸牌和新宝牌出现后，再决定下一张弃牌。';
      else if(advice?.used)lesson='鸣后打'+guideTile(advice.discard)+'可到'+guideProgress(base)+'，'+(advice.route?'保留'+advice.route+'路线。':'下一步先确认可成立的役。');
    }
    if(!lesson){
      const next=shapeDraws(hand,groups,s,known,base).filter(w=>w.left).sort((a,b)=>b.left-a.left);
      const best=next.slice(0,3).map(w=>guideTile(w.tile)).join('、');
      lesson=best?'下一摸若来'+best+'等，可从'+guideProgress(base)+'推进到'+guideProgress(base-1)+'。':'当前未见能立刻减少向听的进张，先保住安全牌。';
      if(decision?.other && s.kind==='rank'){
        const other=decision.other,m=other.metrics,cur=decision.pick.metrics;
        if(m.distance>base)lesson+='改打'+guideTile(other.tile)+'会退到'+guideProgress(m.distance)+'。';
        else if(m.distance===base && cur.outs>m.outs)lesson+='改打'+guideTile(other.tile)+'少'+(cur.outs-m.outs)+'枚未见进张。';
      }
    }
  }
  if(advice?.pass && base===0 && !decision?.reason)lesson='跳过可保留当前听牌。'+lesson;
  if(decision?.pick.type===5 && base===0)lesson='先摸岭上牌，再按新牌和新宝牌重算。';
  if(!decision?.reason && !advice?.pass && threats(s).length && (pos.protect || base>=2) && advice?.discard){
    const foes=threats(s),risk=danger(advice.discard,s,foes);
    if(risk<foes.length)lesson='这张是'+(foes.length-risk)+'家威胁方的现物。'+(risk?'另有'+risk+'家未确认安全。':'先降低这巡的放铳风险。');
  }
  const defense=compareDefense(s,advice,decision,ready);
  if(defense)lesson=defense.lesson;
  const kan=selfKanGuide(s,known,base);
  if(kan)lesson=kan+' '+lesson;
  let eventLine=coachEvents.situation(s);
  if(s.eventRule==='eclipse'){
    const b=coachEvents.doraCounts(hand.concat(groups.flatMap(g=>g.tiles)),s);
    eventLine='明宝 +'+2*b.dora+' 番，影牌 −'+b.shadow+' 番，赤宝 +'+b.red+' 番';
  }else if(s.eventRule==='fever'){
    eventLine='已亮 '+s.indicators.length+'/5 张指示牌，现有宝牌合计 '+bonus+' 番';
  }else if(s.eventRule==='chant'){
    const row=coachEvents.projected(s,advice?.discard,advice?.origin);
    if(row)eventLine=(advice?.discard?'打后':'当前')+'最长手切 '+row[2]+' 张、摸切 '+row[3]+' 张，咏唱 +'+coachEvents.chantHan(row)+' 番';
  }
  if(decision?.value)high=decision.value.detail;
  if(s.eventRule==='stake'&&ready?.plans?.length>1)high+='。'+ready.plans.filter(p=>p.reach).map(p=>p.bet+'点立直可荣和 '+(pointRange(p.wins,'ron')||'无活张')).join('，');
  if(s.eventRule==='burst'&&ready?.wins.some(w=>w.burstTsumo))high+='。连摸效果持续期间自摸可收 '+pointRange(ready.wins,'burstTsumo')+'。';
  if(s.eventRule==='fate'&&advice?.discard&&s.openTiles?.[s.seat]?.includes(advice.discard))
    lesson=(coachEvents.markedLoss(s,advice.discard)?'此切法消耗一枚命运牌。':'先点击同面的普通牌，保留命运倍率。')+lesson;
  if(s.eventRule==='arcana')lesson=coachEvents.cards(s.spellCode||0).map((id,i)=>coachEvents.spellHints[i][id-1]).filter(Boolean).join('。')+'。'+lesson;
  if(s.eventRule==='mirror'&&advice?.used)lesson='同面牌可以选时，优先用已公开的透明牌副露，保留不透明牌。'+lesson;
  if(s.eventRule==='night'&&advice?.hide)lesson='盖牌支出1000点。若被开牌，再按当时的4000点锁定成本决定。'+lesson;
  if(s.eventRule==='vulture'&&s.threats.length)lesson+=' 放铳还会让和牌者获得下一局的强夺机会。';
  return {situation:situation+'。'+scoreGoal(s,pos,s.players===4?ready:null),lesson,main,high,eventLine,valueHint:decision?.value?.cue,opponents:opponentGuide(s),
    ...(defense?{defenseTile:defense.tile}:{})};
}
function tableGuide(s,advice,decision){
  if(!Number.isInteger(s.seat))return null;
  const guide=handGuide(s,advice,decision),style=coachEvents.sanmaStyle(s);
  const target=placementText(s);
  if(target)guide.situation=tablePosition(s).standing+' · 余牌'+s.wall+'张。'+target;
  if(style)guide.eventLine=style==='protect'?'三人南 · 大幅领先，优先守住第一':'三人南 · 追大牌，比较满贯和跳满机会';
  return guide;
}
