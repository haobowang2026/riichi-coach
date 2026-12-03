// Uniform sampling from all unseen physical copies (including other hands and
// the dead wall). Condition on an uninterrupted turn order and ordinary draws.
// Misses are discarded unchanged in the cumulative one/two-draw calculation.
function drawForecast(s,items,chosenTile,comparisonTile,options={}){
  if(s?.kind!=='rank'||![3,4].includes(s.players)||!Number.isInteger(s.wall)||s.wall<s.players||
     s.wild||s.exchangeGame||s.starPool?.length||s.tableMode&&!coachEvents.ordinary(s.tableMode)||
     s.eventRule&&s.eventRule!=='standard'&&!coachEvents.ordinary(s.eventRule)||
     !Array.isArray(items)||s.hand.length!==14-3*s.groups.length)return null;
  const legal=items.filter(c=>c.type===1&&s.hand.includes(c.tile)&&
    !s.blocked?.some(t=>normal(t)===normal(c.tile))&&(!s.riichi||c.tile===s.lastDraw));
  const chosen=legal.find(c=>c.tile===chosenTile);
  if(!chosen)return null;
  const different=legal.filter(c=>normal(c.tile)!==normal(chosen.tile));
  const other=comparisonTile?legal.find(c=>c.tile===comparisonTile&&c.tile!==chosen.tile):
    different.sort((a,b)=>a.metrics.distance-b.metrics.distance||b.metrics.outs-a.metrics.outs||
      tileCost(a.tile,s)-tileCost(b.tile,s)||a.tile.localeCompare(b.tile))[0];
  const known=knownCounts(s);
  const faces=tileTypes.filter(t=>s.players!==3||!/^[2-8]m$/.test(t));
  const pool=faces.map(tile=>({tile,left:4-(known[tile]||0)})).filter(w=>w.left>0);
  const unseen=pool.reduce((total,w)=>total+w.left,0);
  if(!unseen)return null;
  const draws=s.wall>=2*s.players&&unseen>=2?2:1;
  const budget=Number.isFinite(options.budgetMs)?Math.max(0,Math.min(250,options.budgetMs)):45;
  const deadline=performance.now()+budget;
  // Many branches share two whole suits. Keep their unmodified top-level
  // decompositions for this evaluation only. Red fives share the five count.
  const suitMemo=new Map();
  function solveSuit(counts){
    let code=0;
    for(let i=1;i<=9;i++)code=code*5+counts[i];
    let blocks=suitMemo.get(code);
    if(!blocks){
      blocks=mianzi(counts);
      if(suitMemo.size<4096)suitMemo.set(code,blocks);
    }
    return blocks;
  }
  const fixedYaku=s.groups.every(g=>g.closed)||s.groups.some(g=>
    priorityHonor(g.tiles[0],s)&&g.tiles.every(t=>normal(t)===normal(g.tiles[0])));
  const params=coachEvents.scoreParams(s,{baopai:s.indicators.map(coreTile),lizhi:Number(!!s.riichi)});
  function effective(shape,d,hand,seenDraw,paramsForCut,collect){
    let outs=0,scoreShape=null;
    for(const w of pool){
      const left=w.left-Number(w.tile===seenDraw);
      if(left<=0)continue;
      const counts=shape._bingpai[w.tile[1]],n=+w.tile[0];
      counts[n]++;
      const improves=xiangting(shape,solveSuit)<d;
      counts[n]--;
      if(!improves)continue;
      if(d===0&&!fixedYaku){
        if(!scoreShape)scoreShape=pointShape(hand,s.groups);
        const payout=scoring.hule(scoreShape.clone().zimo(coreTile(w.tile)),null,paramsForCut);
        if(!payout?.defen)continue;
      }
      outs+=left;
      if(collect)collect.push(w);
    }
    return outs;
  }
  const tasks=[];
  const rows=[chosen,other].filter(Boolean).map(c=>{
    const shape=shapeFor(c.hand,s.groups),distance=c.metrics.distance,gains=[];
    const declared=distance===0&&options.reachTile===c.tile&&s.allowReach&&s.groups.every(g=>g.closed)&&
      s.scores[s.seat]>=coachEvents.cost(s)&&(!s.reachTiles?.length||s.reachTiles.includes(c.tile));
    const paramsForCut=declared?coachEvents.scoreParams(s,{baopai:s.indicators.map(coreTile),lizhi:1}):params;
    const outs=effective(shape,distance,c.hand,null,paramsForCut,gains);
    const misses=unseen-outs;
    const result={tile:c.tile,distance,outs,gains,first:outs/unseen,
      second:draws===2?1-misses*(misses-1)/(unseen*(unseen-1)):null,both:null,branches:[]};
    if(distance>0&&draws===2)tasks.push({c,shape,gains,result});
    return result;
  });
  for(const {c,shape,gains,result} of tasks){
    // A productive draw must be retained to keep the shanten gain. Only a
    // tile already in the original 13-tile equivalent can be the next cut.
    const cuts=[...new Set(c.hand)].sort((a,b)=>tileCost(a,s)-tileCost(b,s)||a.localeCompare(b));
    const representatives=cuts.filter((t,i)=>cuts.findIndex(other=>normal(other)===normal(t))===i);
    const branches=[];
    let paths=0;
    for(const gain of gains){
      if(performance.now()>=deadline)break;
      const count=shape._bingpai[gain.tile[1]],rank=+gain.tile[0];
      count[rank]++;
      let best=null,complete=true;
      for(const cut of representatives){
        if(performance.now()>=deadline){complete=false;break;}
        const face=normal(cut),counts=shape._bingpai[face[1]],n=+face[0];
        counts[n]--;
        const d=result.distance-1;
        if(xiangting(shape,solveSuit)===d){
          let hand=null;
          if(d===0&&!fixedYaku){hand=c.hand.slice();hand.splice(hand.indexOf(cut),1);hand.push(gain.tile);}
          const outs=effective(shape,d,hand,gain.tile,params,null);
          if(!best||outs>best.outs)best={draw:gain.tile,left:gain.left,follow:cut,outs};
        }
        counts[n]++;
      }
      count[rank]--;
      if(!complete||!best)break;
      branches.push(best);paths+=gain.left*best.outs;
    }
    result.branches=branches;
    if(branches.length===gains.length)result.both=paths/(unseen*(unseen-1));
  }
  return {unseen,draws,rows};
}
