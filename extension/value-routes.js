// Compare attainable yaku on the same public position, before choosing the action.
const valuePlans=new WeakMap();
const valueIndex=new Map(tileTypes.map((t,i)=>[t,i]));
const valueMelds=tileTypes.flatMap((t,i)=>[
  [[i,3]],...(i<27 && i%9<=6?[[[i,1],[i+1,1],[i+2,1]]]:[])
]);
function valueRouteName(id){
  const [kind,suit]=id.split('-');
  if(kind==='flush')return coachSuits[suit]+'子清一色';
  if(kind==='half')return coachSuits[suit]+'子混一色';
  if(kind==='straight')return coachSuits[suit]+'子一气通贯';
  if(kind==='mixed')return '三色同顺（'+[+suit,+suit+1,+suit+2].join('')+'）';
  if(kind==='tanyao')return '断幺九';
  if(kind==='honor')return guideTile(suit+'z')+'役牌';
  if(kind==='orphans')return '国士无双';
  return kind==='pairs'?'七对子':'对对和';
}
function valueAction(c){
  if(c.type===0)return 'pass';
  if(c.type===1)return 'discard '+c.tile;
  return (c.type===2?'chi ':'pon ')+c.used.join(' ')+' then '+c.follow;
}
function valueStats(c,s,left,cache){
  const tiles=afterMove(c),counts=Array(34).fill(0),lines=new Map(),fixed=c.groups;
  for(const t of tiles)counts[valueIndex.get(normal(t))]++;
  const open=fixed.some(g=>!g.closed),fixedTiles=fixed.flatMap(g=>g.tiles),all=[...tiles,...fixedTiles];
  const fixedValue=fixedTiles.reduce((n,t)=>n+tileCost(t,s),northBonus(s,s.seat));
  const maxDistance=Math.min(4,c.metrics.distance+1);
  function add(id,d,outs,han,bonus){
    if(d>=0 && d<=maxDistance && outs>0)lines.set(id,{id,d,outs,han,bonus});
  }
  function restricted(id,retained,groups,ok,han,bonus){
    const key=id+'|'+retained.slice().sort().join('')+'|'+groups.map(g=>g.tiles.join('')).join('/');
    let line=cache.get(key);
    if(!line){
      const shape=shapeFor(retained,groups),d=xiangting(shape);
      let outs=0;
      if(d<=4)for(let i=0;i<34;i++){
        const t=tileTypes[i];if(!left[i]||!ok(t))continue;
        const ns=shape._bingpai[t[1]],n=+t[0];ns[n]++;
        if(xiangting(shape)<d)outs+=left[i];
        ns[n]--;
      }
      line={d,outs};cache.set(key,line);
    }
    add(id,line.d,line.outs,han,bonus);
  }
  // In a flush, only draws in the chosen suit (plus honors for a half flush)
  // can advance the route. A tile already discarded remains publicly known.
  for(const suit of 'mps'){
    const suited=all.filter(t=>t[1]===suit).length,honors=all.filter(t=>t[1]==='z').length;
    if(suited<7)continue;
    for(const half of [false,true]){
      if(half?(!honors||suited+honors<10):suited<9)continue;
      const ok=t=>t[1]===suit||(half&&t[1]==='z');
      if(fixedTiles.some(t=>!ok(t)))continue;
      const retained=tiles.filter(ok),id=(half?'half-':'flush-')+suit;
      restricted(id,retained,fixed,ok,half?(open?2:3):(open?5:6),retained.reduce((n,t)=>n+tileCost(t,s),fixedValue));
    }
  }
  // A fast yaku with several dora is itself a scoring route. An isolated
  // bonus tile alone cannot justify breaking a complete shape.
  const connected=t=>{
    const i=valueIndex.get(normal(t));if(counts[i]>=2)return true;
    return i<27&&[-2,-1,1,2].some(n=>Math.floor((i+n)/9)===Math.floor(i/9)&&counts[i+n]);
  };
  const workingBonus=tiles.filter(connected).reduce((n,t)=>n+tileCost(t,s),fixedValue);
  if(workingBonus>=2){
    if(fixedTiles.every(simple) && tiles.filter(t=>!simple(t)).length<=2){
      const retained=tiles.filter(simple);
      const bonus=retained.filter(connected).reduce((n,t)=>n+tileCost(t,s),fixedValue);
      if(bonus>=2)restricted('tanyao',retained,fixed,simple,1,bonus);
    }
    for(const t of tileTypes.slice(27).filter(t=>priorityHonor(t,s))){
      const han=Number(+t[0]>=5)+Number(+t[0]===s.wind+1)+Number(+t[0]===s.seatWind+1);
      if(fixed.some(g=>g.tiles[0]===t))add('honor-'+t[0],c.metrics.distance,c.metrics.outs,han,workingBonus);
      else if(counts[valueIndex.get(t)]>=3){
        const retained=tiles.slice();
        for(let n=0;n<3;n++)retained.splice(retained.indexOf(t),1);
        restricted('honor-'+t[0],retained,[...fixed,{tiles:[t,t,t],closed:false}],()=>true,han,workingBonus);
      }
    }
  }
  const pairs=counts.filter(n=>n>=2).length;
  if(!fixed.length && pairs>=3){
    const liveSingles=counts.filter((n,i)=>n===1&&left[i]>0).length;
    const newPairs=Math.max(0,7-pairs-liveSingles);
    if(counts.filter((n,i)=>n===0&&left[i]>=2).length>=newPairs){
      const outs=counts.reduce((n,v,i)=>n+((v===1||(!v&&newPairs&&left[i]>=2))?left[i]:0),0);
      let bonus=northBonus(s,s.seat);
      for(let i=0;i<34;i++)if(counts[i]>=2){
        bonus+=2*tileCost(tileTypes[i],s);
        if(tileTypes[i][0]==='5')bonus+=Math.min(2,tiles.filter(t=>t==='0'+tileTypes[i][1]).length);
      }
      add('pairs',6-pairs+newPairs,outs,2,bonus);
    }
  }
  if(coachEvents.sanmaStyle(s)==='value'&&!fixed.length){
    const ends=tileTypes.map((t,i)=>t[1]==='z'||t[0]==='1'||t[0]==='9'?i:-1).filter(i=>i>=0);
    const missing=ends.filter(i=>!counts[i]),pair=ends.some(i=>counts[i]>=2);
    if(missing.length<=3&&missing.every(i=>left[i])&&(pair||ends.some(i=>counts[i]+left[i]>=2))){
      const outs=ends.reduce((n,i)=>n+(!counts[i]||!pair&&counts[i]===1?left[i]:0),0);
      add('orphans',missing.length-Number(pair),outs,13,0);
    }
  }
  if(fixed.every(g=>g.tiles.every(t=>normal(t)===normal(g.tiles[0]))) && fixed.length+pairs>=4){
    const sets=4-fixed.length,triplets=counts.map((n,i)=>({i,missing:Math.max(0,3-n)}))
      .filter(t=>counts[t.i]+left[t.i]>=3).sort((a,b)=>a.missing-b.missing);
    let best=Infinity,needed=new Set();
    for(let head=0;head<34;head++){
      if(counts[head]+left[head]<2)continue;
      const other=triplets.filter(t=>t.i!==head);
      if(other.length<sets)continue;
      const selected=other.slice(0,sets),pairMissing=Math.max(0,2-counts[head]);
      const missing=pairMissing+selected.reduce((n,t)=>n+t.missing,0);
      if(missing>best||missing>maxDistance+1)continue;
      if(missing<best){best=missing;needed.clear();}
      if(pairMissing)needed.add(head);
      const cutoff=selected.at(-1)?.missing||0;
      for(const t of other)if(t.missing>0&&t.missing<=cutoff)needed.add(t.i);
    }
    let bonus=fixedValue;
    for(let i=0;i<34;i++)if(counts[i]>=2){
      bonus+=Math.min(3,counts[i])*tileCost(tileTypes[i],s);
      if(tileTypes[i][0]==='5')bonus+=Math.min(3,tiles.filter(t=>t==='0'+tileTypes[i][1]).length);
    }
    add('triplets',best-1,[...needed].reduce((n,i)=>n+left[i],0),2,bonus);
  }
  const fixedSeq=fixed.map(g=>{
    const ids=g.tiles.map(t=>valueIndex.get(normal(t))).sort((a,b)=>a-b);
    return ids.length===3 && ids[1]===ids[0]+1 && ids[2]===ids[1]+1?ids[0]:-1;
  });
  function sequence(id,starts){
    const reserve=starts.slice();let free=true;
    for(const meld of fixedSeq){
      const at=reserve.indexOf(meld);
      if(at>=0)reserve.splice(at,1);else if(free)free=false;else return;
    }
    const required=reserve.flatMap(i=>[i,i+1,i+2]);
    const missing=required.filter(i=>!counts[i]);
    if(missing.length>2 || missing.some(i=>!left[i]))return;
    // Reserve the three named sequences, then fit the fourth meld and a
    // distinct pair. A single copy cannot fill two parts of the target.
    const rest=counts.slice();for(const i of required)rest[i]--;
    let best=maxDistance+2,needed=new Set();
    for(const meld of free?valueMelds:[[]]){
      let extra=0,possible=true;
      for(const [i,n] of meld){
        if(n>rest[i]+left[i]){possible=false;break;}
        extra+=Math.max(0,n-Math.max(0,rest[i]));
      }
      if(!possible || missing.length+extra>Math.min(best,maxDistance+1))continue;
      for(const [i,n] of meld)rest[i]-=n;
      let pairBest=3,heads=[];
      for(let i=0;i<34;i++)if(rest[i]+left[i]>=2){
        const cost=Math.max(0,2-Math.max(rest[i],0));
        if(cost<pairBest){pairBest=cost;heads=[];}
        if(cost===pairBest)heads.push(i);
      }
      const total=missing.length+extra+pairBest;
      if(heads.length&&total<=Math.min(best,maxDistance+1)){
        if(total<best){best=total;needed.clear();}
        missing.forEach(i=>needed.add(i));
        for(const [i] of meld)if(rest[i]<0)needed.add(i);
        if(pairBest)heads.forEach(i=>needed.add(i));
      }
      for(const [i,n] of meld)rest[i]+=n;
    }
    let bonus=fixedValue;
    for(const i of required)if(counts[i]){
      const t=tileTypes[i];bonus+=tileCost(t,s)+Number(t[0]==='5'&&tiles.includes('0'+t[1]));
    }
    add(id,best-1,[...needed].reduce((n,i)=>n+left[i],0),open?1:2,bonus);
  }
  for(let i=0;i<3;i++)if(i||s.players!==3)sequence('straight-'+'mps'[i],[9*i,9*i+3,9*i+6]);
  if(s.players===4)for(let i=0;i<7;i++)sequence('mixed-'+(i+1),[i,i+9,i+18]);
  return lines;
}
function valuePlan(s,items){
  const old=valuePlans.get(items);
  if(old?.s===s)return old.plan;
  const plan=compareValueRoutes(s,items);valuePlans.set(items,{s,plan});return plan;
}
// For the two competing one-shanten discards, enumerate public improving
// draws. Only compare two complete evaluations within the same time budget.
function nextDrawValue(s,c,known,deadline){
  if(performance.now()>=deadline)return null;
  const hand=afterMove(c),rivers=s.rivers.slice();
  rivers[s.seat]=rivers[s.seat].concat(c.tile);
  const next={...s,rivers,allowReach:s.scores[s.seat]>=1000&&c.groups.every(g=>g.closed),reachTiles:[]};
  const threshold=s.seatWind===0?12000:8000;
  let live=0,large=0,mass=0,copies=0;
  for(const draw of shapeDraws(hand,c.groups,s,known,1)){
    if(!draw.left)continue;
    const drawn=[...hand,draw.tile],seen={...known,[draw.tile]:(known[draw.tile]||0)+1};
    let best=null,canReachLimit=false;
    for(const out of new Set(drawn)){
      if(performance.now()>=deadline)return null;
      const after=drawn.slice();after.splice(after.indexOf(out),1);
      if(xiangting(shapeFor(after,c.groups))!==0)continue;
      const value=readyValue(after,c.groups,next,seen,out);
      for(const v of [value,value.alternative].filter(Boolean)){
        if(v.wins.some(w=>w.ron>=threshold))canReachLimit=true;
        if(!best||v.mass>best.mass)best=v;
      }
    }
    if(best?.ronOuts){live+=draw.left;mass+=draw.left*best.mass;copies+=draw.left*best.ronOuts;}
    if(canReachLimit)large+=draw.left;
  }
  return {live,large,mean:copies?Math.round(mass/copies):0,mass};
}
function southWaitChoice(s,items,seed){
  if(!items.some(c=>c.type<=3&&c.metrics.distance===0))return null;
  const known=knownCounts(s),enemies=threats(s),protect=coachEvents.sanmaStyle(s)==='protect';
  let best=null;
  for(const c of items){
    if(c.type>3||c.metrics.distance!==0||protect&&c!==seed)continue;
    const cut=c.type===1?c.tile:c.follow;
    const ready=c.ready||(c.ready=readyValue(afterMove(c),c.groups,s,known,cut));
    for(const line of ready.plans){
      const tsumo=line.wins.reduce((sum,w)=>sum+(w.tsumo?w.left:0),0);
      const copies=line.ronOuts+.35*tsumo;
      if(!copies)continue;
      const mass=line.mass+.35*line.wins.reduce((sum,w)=>sum+w.left*w.tsumo,0);
      const risk=cut?danger(cut,s,enemies):0;
      const score=mass/Math.sqrt(copies)*Math.pow(.72,risk)-(line.reach&&!s.riichi?(protect?3600:800):0);
      if(!best||score>best.score||score===best.score&&valueAction(c)<valueAction(best.pick))best={pick:c,reach:line.reach,score,line};
    }
  }
  return best;
}
const southLookaheads=new WeakMap();
// Count ordered own draws without replacement. Only a known ranked deck
// supplies the physical red/ordinary split for future fives.
function southValueLookahead(s,items,seedTile,{budgetMs=20}={}){
  if(coachEvents.sanmaStyle(s)!=='value'||s.kind!=='rank'||s.riichi||s.wall<12||threats(s).length||budgetMs<=0)return null;
  const redRule=s.rankedRedFives===true&&(!s.eventRule||s.eventRule==='standard')&&(!s.tableMode||s.tableMode==='standard');
  const cached=southLookaheads.get(items),prior=cached?.s===s&&cached.seed===seedTile&&cached.redRule===redRule?cached:null;
  if(prior&&(prior.complete||prior.budget>=budgetMs))return prior.result;
  const seed=items.find(c=>c.type===1&&c.tile===seedTile);
  if(seed?.metrics.distance!==1||!seed.metrics.outs)return null;
  const route=valuePlan(s,items);
  const rivals=items.filter(c=>{
    if(c.type!==1||normal(c.tile)===normal(seedTile)||c.metrics.distance!==1||!c.metrics.outs||
       tileCost(c.tile,s)>tileCost(seedTile,s))return false;
    if(route?.pick===seed){
      const alt=route.lines.get(c)?.get(route.line.id);
      if(!alt||alt.d>route.line.d||alt.han+alt.bonus<route.line.han+route.line.bonus)return false;
    }
    return true;
  }).sort((a,b)=>b.metrics.outs-a.metrics.outs||tileCost(a.tile,s)-tileCost(b.tile,s)||a.tile.localeCompare(b.tile));
  if(!rivals.length)return null;
  const deadline=performance.now()+Math.min(120,budgetMs),known=knownCounts(s);
  const faces=tileTypes.filter(t=>!/^[2-8]m$/.test(t));
  const seenRed={p:0,s:0};
  if(redRule)for(const tile of [...s.hand,...s.visible,...s.indicators,...(s.starPool||[])]){
    if(tile==='0p'||tile==='0s')seenRed[tile[1]]++;
  }
  const rankedRedFives=redRule&&['p','s'].every(suit=>seenRed[suit]<=1&&(known['5'+suit]||0)-seenRed[suit]<=3);
  const variants=new Map(faces.map(t=>{
    const left=4-(known[t]||0);
    if(rankedRedFives&&(t==='5p'||t==='5s')){
      const red=1-seenRed[t[1]];
      return [t,[{tile:t,face:t,left:left-red},{tile:'0'+t[1],face:t,left:red}]];
    }
    return [t,[{tile:t,face:t,left}]];
  }));
  const draws=[...variants.values()].flat().filter(draw=>draw.left>0);
  const unseen=faces.reduce((n,t)=>n+4-(known[t]||0),0);
  if(unseen<2)return null;
  const riichi=s.groups.every(g=>g.closed)&&s.scores[s.seat]>=1000&&s.wall-s.players>=4;
  const params=coachEvents.scoreParams(s,{lizhi:Number(riichi),baopai:s.indicators.map(coreTile)});
  const limit=s.seatWind===0?12000:8000,river=new Set(s.rivers[s.seat].map(normal));
  const fixed={};for(const g of s.groups)for(const t of g.tiles){const f=normal(t);fixed[f]=(fixed[f]||0)+1;}
  const waitsByHand=new Map(),suits=new Map();
  function suitBlocks(counts){
    let code=0;for(let i=1;i<=9;i++)code=5*code+counts[i];
    if(!suits.has(code))suits.set(code,mianzi(counts));return suits.get(code);
  }
  function waits(hand,shape){
    const key=hand.slice().sort().join('');
    if(waitsByHand.has(key))return waitsByHand.get(key);
    const result=[],scored=pointShape(hand,s.groups);
    for(const t of faces){
      const ns=shape._bingpai[t[1]],n=+t[0];
      if(ns[n]+(fixed[t]||0)>=4)continue;
      ns[n]++;const complete=xiangting(shape,suitBlocks)<0;ns[n]--;
      if(!complete)continue;
      for(const draw of variants.get(t)){
        let points=0,big=false,ron=false;
        if(draw.left){
          const tile=coreTile(draw.tile),win=scoring.hule(scored.clone().zimo(tile),null,params);
          points=coachEvents.payments(s,null,win).tsumo;big=(win?.defen||0)>=limit;
          ron=riichi||!!scoring.hule(scored,tile+'+',params)?.defen;
        }
        result.push({...draw,points,big,ron});
      }
    }
    waitsByHand.set(key,result);return result;
  }
  function measure(c){
    const shape=shapeFor(c.hand,c.groups),cuts=[...new Set(c.hand)].sort((a,b)=>tileCost(a,s)-tileCost(b,s)||a.localeCompare(b));
    const distinct=cuts.filter((t,i)=>cuts.findIndex(x=>normal(x)===normal(t))===i);
    const row={tile:c.tile,bigPaths:0,winPaths:0,pointMass:0,ronPaths:0};
    for(const draw of draws){
      if(performance.now()>=deadline)return null;
      const left=draw.left,ns=shape._bingpai[draw.face[1]],n=+draw.face[0];ns[n]++;
      if(xiangting(shape,suitBlocks)===0){
        let best=null;
        for(const cut of distinct){
          if(performance.now()>=deadline)return null;
          const t=normal(cut),cc=shape._bingpai[t[1]],k=+t[0];cc[k]--;
          if(xiangting(shape,suitBlocks)===0){
            const hand=c.hand.slice();hand.splice(hand.indexOf(cut),1);hand.push(draw.tile);
            const wins=waits(hand,shape),furiten=wins.some(w=>river.has(w.face)||w.face===normal(c.tile)||w.face===t);
            let big=0,win=0,mass=0,ron=0;
            for(const w of wins){
              const copies=w.left-Number(w.tile===draw.tile);
              if(w.big)big+=copies;
              if(w.points){win+=copies;mass+=copies*w.points;}
              if(!furiten&&w.ron)ron+=copies;
            }
            if(!best||big>best.big||big===best.big&&(win>best.win||win===best.win&&(mass>best.mass||mass===best.mass&&ron>best.ron)))
              best={big,win,mass,ron};
          }
          cc[k]++;
        }
        if(best){row.bigPaths+=left*best.big;row.winPaths+=left*best.win;row.pointMass+=left*best.mass;row.ronPaths+=left*best.ron;}
      }
      ns[n]--;
    }
    return row;
  }
  const distinct=rivals.filter((c,i)=>rivals.findIndex(r=>normal(r.tile)===normal(c.tile))===i);
  const rows=[],candidates=[seed,...distinct.slice(0,2)];
  for(const c of candidates){const row=measure(c);if(!row)break;rows.push(row);}
  let result=null;
  if(rows.length>=2){
    const base=rows[0];
    const improved=rows.slice(1).filter(r=>r.bigPaths>base.bigPaths&&r.winPaths>=base.winPaths&&
      r.pointMass>=base.pointMass&&r.ronPaths>=base.ronPaths)
      .sort((a,b)=>b.bigPaths-a.bigPaths||b.pointMass-a.pointMass||b.winPaths-a.winPaths);
    result={seed:seedTile,pick:improved[0]?.tile||seedTile,rows,denominator:unseen*(unseen-1),riichi,rankedRedFives};
  }
  const retained=prior?.result&&prior.result.rows.length>(result?.rows.length||0)?prior.result:result;
  southLookaheads.set(items,{s,seed:seedTile,redRule,budget:budgetMs,complete:rows.length===candidates.length,result:retained});
  return retained;
}
function southRoutes(s,items){
  const candidates=items.filter(c=>c.type<=3&&c.metrics.outs>0);
  if(candidates.length<2||s.wall<12)return null;
  const base=Math.min(...candidates.map(c=>c.metrics.distance));
  if(base<0||base>3)return null;
  const enemies=threats(s),width=Math.max(...candidates.filter(c=>c.metrics.distance===base).map(c=>c.metrics.outs));
  const delay=s.wall>=26&&!enemies.length?1:0;
  if(base===0){
    const wait=southWaitChoice(s,items,null);
    if(!delay||wait&&(wait.line.mean>=3900||wait.line.ronOuts>=5))return null;
  }
  const comparable=candidates.filter(c=>c.metrics.distance<=base+delay&&
    (c.metrics.distance>base||c.metrics.outs>=Math.max(1,Math.ceil(width*.50))));
  if(comparable.length<2)return null;
  const known=knownCounts(s),cache=new Map(),left=tileTypes.map(t=>/^[2-8]m$/.test(t)?0:4-(known[t]||0));
  const lines=new Map(comparable.map(c=>[c,valueStats(c,s,left,cache)]));
  const risk=c=>c.type===0?0:danger(c.type===1?c.tile:c.follow,s,enemies);
  const safe=Math.min(...comparable.map(risk));
  let best=null;
  for(const c of comparable)for(const line of lines.get(c).values()){
    const extra=line.d-base,han=line.han+line.bonus;
    if(extra>delay||line.outs<(extra>0?6:3)||han<(extra>0?5:3))continue;
    if(enemies.length&&risk(c)>safe&&(enemies.length>1||line.d>1||han<5||s.wall<18))continue;
    const rivals=comparable.filter(b=>{
      if(b===c)return false;
      const alt=lines.get(b).get(line.id);
      return !alt||alt.d>line.d||alt.han+alt.bonus<han;
    });
    if(!rivals.length)continue;
    const score=Math.min(13,han)-Math.max(0,extra)*1.8-.6*(c.metrics.distance-base)
      +Math.min(24,line.outs)/28+Math.min(1,c.metrics.outs/width)*.65-risk(c)*.9
      -(c.type===1?Math.max(0,tileCost(c.tile,s))*.25:0);
    if(!best||score>best.score||score===best.score&&(c.metrics.outs>best.pick.metrics.outs||
      c.metrics.outs===best.pick.metrics.outs&&valueAction(c)<valueAction(best.pick)))best={pick:c,line,rivals,score};
  }
  if(!best)return null;
  const compare=best.rivals.slice().sort((a,b)=>a.metrics.distance-b.metrics.distance||b.metrics.outs-a.metrics.outs)[0];
  return {...best,compare,lines,comparable,forecast:null};
}
function compareValueRoutes(s,items){
  if(!['rank','call'].includes(s.kind)||s.riichi||items.length<2)return null;
  if(coachEvents.sanmaStyle(s)==='value')return southRoutes(s,items);
  if(s.wall<22||threats(s).length)return null;
  const pos=tablePosition(s);if(pos.protect)return null;
  const candidates=items.filter(c=>c.type<=3);
  const base=Math.min(...items.map(c=>c.metrics.distance));
  if(base<1||base>3 || candidates.length<2)return null;
  const fastest=Math.max(0,...candidates.filter(c=>c.metrics.distance===base).map(c=>c.metrics.outs));
  if(s.tableMelds?.some((sets,i)=>i!==s.seat&&sets.filter(g=>!g.closed).length>=2&&
     sets.flatMap(g=>g.tiles).reduce((n,t)=>n+tileCost(t,s),0)>=3))return null;
  const chase=pos.rank>1&&pos.gap>=3900,ratio=chase ? 0.80 : 0.93;
  const comparable=candidates.filter(c=>c.metrics.distance===base&&c.metrics.outs>=Math.ceil(fastest*ratio));
  if(comparable.length<2||!fastest)return null;
  const known=knownCounts(s),cache=new Map();
  const left=tileTypes.map(t=>s.players===3&&/^[2-8]m$/.test(t)?0:4-(known[t]||0));
  const lines=new Map(comparable.map(c=>[c,valueStats(c,s,left,cache)]));
  let best=null;
  for(const c of comparable)for(const line of lines.get(c).values()){
    if(line.d!==base || line.id==='pairs'&&line.d>2 || line.outs<Math.max(3,Math.ceil(c.metrics.outs*.12)))continue;
    const value=line.han+line.bonus;if(value<2)continue;
    const comparisons=comparable.filter(b=>{
      if(c===b)return false;
      if(s.eventRule==='fate'&&c.type===1&&b.type===1&&coachEvents.markedLoss(s,c.tile)>coachEvents.markedLoss(s,b.tile))return false;
      if(c.type===1 && b.type===1 && tileCost(c.tile,s)-tileCost(b.tile,s)>=line.han)return false;
      if(s.chants && coachEvents.chantHan(coachEvents.projected(s,c.type===1?c.tile:c.follow))<
                     coachEvents.chantHan(coachEvents.projected(s,b.type===1?b.tile:b.follow)))return false;
      const alt=lines.get(b).get(line.id);
      return !alt||alt.d>line.d||alt.han+alt.bonus<value;
    });
    if(!comparisons.length)continue;
    const score=Math.min(8,value)+Math.min(1,line.outs/20)*.4+c.metrics.outs/fastest*.5-
      (c.type===1?Math.max(0,tileCost(c.tile,s))*.22:0);
    if(!best||score>best.score)best={pick:c,line,score,comparisons};
  }
  if(!best)return null;
  const {pick,line,comparisons}=best;
  const rivals=comparisons.filter(c=>![...lines.get(c).values()].some(p=>p.id!==line.id && p.d===base &&
    p.han+p.bonus>=line.han+line.bonus && p.outs>=line.outs*.85));
  if(!rivals.length)return null;
  const compare=rivals.slice().sort((a,b)=>b.metrics.outs-a.metrics.outs)[0];
  let forecast=null;
  if(base===1 && s.kind==='rank' && s.players===4 && !s.furiten && (!s.eventRule||['eclipse','fever','comeback'].includes(s.eventRule))){
    const deadline=performance.now()+42;
    const a=nextDrawValue(s,pick,known,deadline);
    const b=a&&nextDrawValue(s,compare,known,deadline);
    if(b){
      if(a.large<=b.large && a.mean<b.mean*.90 && a.mass<b.mass*.90)return null;
      forecast=[a,b];
    }
  }
  return {pick,line,compare,rivals,lines,comparable,forecast};
}
function valueChoiceLabel(c,s){
  if(c.type===0)return '跳过';
  if(c.type===1)return '打'+guideTile(c.tile);
  return (c.type===2?'吃':'碰')+guideTile(s.tile)+'后打'+guideTile(c.follow);
}
function valueGuide(plan,chosen,s){
  if(!plan||!chosen)return null;
  const active=plan.comparable.find(c=>c.key===chosen.key&&c.follow===chosen.follow);
  if(!active)return null;
  const own=plan.lines.get(active).get(plan.line.id);
  const follows=active===plan.pick || own?.d===plan.line.d && own.han+own.bonus>=plan.line.han+plan.line.bonus;
  if(!follows&&!plan.rivals.includes(active))return null;
  const pick=follows?active:plan.pick,line=follows?own:plan.line;
  const other=follows?plan.compare:active,alt=plan.lines.get(other).get(line.id);
  const target=valueRouteName(line.id),cut=valueChoiceLabel(pick,s),second=valueChoiceLabel(other,s);
  const cost=pick.type===1?tileCost(pick.tile,s):0;
  const compare=alt?(alt.d>line.d?'这条路线退到'+alt.d+'向听':'这条路线有'+alt.outs+'枚进张，相关宝牌价值 '+alt.bonus+' 番'):'这条大牌路线更远或已被拆开';
  const south=coachEvents.sanmaStyle(s)==='value',han=line.han+line.bonus;
  const limit=han>=13?'役满':han>=11?'三倍满':han>=8?'倍满':han>=6?'跳满':han>=5?'满贯':'';
  const cue=(follows?'追'+target:'追分备选 · '+cut+'走'+target)+(south&&limit?' · '+limit+'机会':'');
  const speed=south&&pick.metrics.distance!==other.metrics.distance?
    cut+'后全手'+guideProgress(pick.metrics.distance)+'，'+pick.metrics.outs+'枚进张。'+second+'后全手'+guideProgress(other.metrics.distance)+'，'+other.metrics.outs+'枚进张。':
    pick.metrics.outs===other.metrics.outs?'两种选择的全手进张同为'+pick.metrics.outs+'枚。':
    '两种选择的全手进张分别为'+pick.metrics.outs+'和'+other.metrics.outs+'枚。';
  const bonus=line.bonus>0?'，现有相关宝牌 '+line.bonus+' 番':line.bonus<0?'，现有宝牌与影牌净值 '+line.bonus+' 番':'';
  const detail=cut+'可留'+target+'，'+(line.id==='orphans'?'役满':'役种'+line.han+'番')+bonus+'。路线'+line.d+'向听，'+line.outs+'枚未见进张。'+
    second+'则'+compare+'。'+speed+
    (pick===plan.pick && other===plan.compare && plan.forecast && plan.forecast[0].large!==plan.forecast[1].large?
      '按可见牌推算，下一摸能听到满贯荣和张的进张分别有'+plan.forecast[0].large+'枚和'+plan.forecast[1].large+'枚。':'')+
    (cost>0?cut+'会舍掉'+cost+'番宝牌价值。':'');
  return {cue,detail};
}
function valueEvidence(s,items,menu){
  const plan=valuePlan(s,items);if(!plan)return null;
  const candidates=[plan.pick,plan.compare,...plan.comparable.filter(c=>c!==plan.pick&&c!==plan.compare)];
  const rows=candidates.slice(0,14).filter(c=>menu.has(valueAction(c))).map(c=>{
    const line=plan.lines.get(c).get(plan.line.id);
    return [valueAction(c),c.metrics.distance,c.metrics.outs,...(line?[line.d,line.outs,line.han,line.bonus]:[null,0,0,0])];
  });
  if(rows.length<2)return null;
  const forecast=plan.forecast?.map((f,i)=>[rows[i][0],f.live,f.large,f.mean]);
  return {id:plan.line.id,favor:valueAction(plan.pick),rows,...(forecast?{forecast}:{})};
}
