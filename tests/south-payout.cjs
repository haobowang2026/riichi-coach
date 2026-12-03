'use strict';
// Independent exhaustive oracle for a one-shanten discard in ordinary sanma.
// All continuations choose the follow discard before the second draw.
const assert=require('node:assert/strict');
const faces=[...['1m','9m'],...'ps'.split('').flatMap(k=>Array.from({length:9},(_,i)=>(i+1)+k)),
  ...Array.from({length:7},(_,i)=>(i+1)+'z')];
const norm=t=>t.replace('0','5');
const core=t=>t[1]+t[0];
function remove(h,t){const after=h.slice(),i=after.indexOf(t);assert.notEqual(i,-1);after.splice(i,1);return after;}
function lexBetter(a,b){
  if(!b)return true;
  for(const field of ['big','wins','points','ron']){
    if(a[field]!==b[field])return a[field]>b[field];
  }
  return false;
}
function measure(api,s,discard,{physicalRed=false}={}){
  const held=remove(s.hand,discard),known=s.hand.concat(s.visible,s.indicators),copies=new Map(faces.map(t=>[t,4]));
  if(physicalRed)for(const suit of ['p','s']){copies.set('0'+suit,1);copies.set('5'+suit,3);}
  for(const t of known){const id=physicalRed?t:norm(t);assert.ok(copies.get(id)>0,'physical copy limit');copies.set(id,copies.get(id)-1);}
  const unseen=[...copies.values()].reduce((n,v)=>n+v,0),threshold=s.seatWind===0?12000:8000;
  const canReach=s.groups.every(g=>g.closed)&&s.scores[s.seat]>=1000&&s.wall-3>=4;
  const params=api.coachEvents.scoreParams(s,{baopai:s.indicators.map(core),lizhi:+canReach});
  const ownRiver=new Set([...s.rivers[s.seat],discard].map(norm)),payoutCache=new Map();
  function payout(after){
    const key=after.slice().sort().join('');if(payoutCache.has(key))return payoutCache.get(key);
    const sh=api.pointShape(after,s.groups),fixed=after.concat(s.groups.flatMap(g=>g.tiles)).map(norm);
    const waits=new Set(faces.filter(t=>fixed.filter(x=>x===t).length<4&&api.scoring.hule_mianzi(sh,core(t)+'+').length>0));
    const data=[];
    for(const [draw,left] of copies){
      if(!left||!waits.has(norm(draw)))continue;
      const ron=api.scoring.hule(sh,core(draw)+'+',params);
      const ts=api.scoring.hule(sh.clone().zimo(core(draw)),null,params);
      const actual=ts?.fenpei?.slice(0,3).reduce((n,p)=>n+Math.max(0,-p),0)||0;
      data.push({draw,left,big:!!ts&&ts.defen>=threshold,wins:actual>0,points:actual,ron:(ron?.defen||0)>0});
    }
    const out={waits,data};payoutCache.set(key,out);return out;
  }
  const result={unseen,den:unseen*(unseen-1),big:0,wins:0,points:0,ron:0,branches:[]};
  for(const [first,left] of copies){
    if(left===0)continue;
    const drawn=[...held,first];let best=null;
    for(const out of new Set(drawn)){
      const h=remove(drawn,out);
      if(api.xiangting(api.shapeFor(h,s.groups))!==0)continue;
      const {waits,data}=payout(h);
      const furiten=waits.has(norm(out))||[...waits].some(t=>ownRiver.has(t));
      const line={out,big:0,wins:0,points:0,ron:0};
      for(const w of data){
        const n=w.left-Number(first===w.draw);
        line.big+=n*Number(w.big);line.wins+=n*Number(w.wins);
        line.points+=n*w.points;line.ron+=n*Number(w.ron&&!furiten);
      }
      if(lexBetter(line,best))best=line;
    }
    if(!best)continue;
    result.branches.push({first,left,...best});
    for(const k of ['big','wins','points','ron'])result[k]+=left*best[k];
  }
  return result;
}
module.exports={measure};
if(require.main===module){
  const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
  let tick=0,clockStep=0;const ctx=vm.createContext({performance:{now:()=>{tick+=clockStep;return tick;}},chrome:{runtime:{onMessage:{addListener(){}}}}});
  ctx.importScripts=(...files)=>files.forEach(f=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',f),'utf8'),ctx,{filename:f}));
  ctx.importScripts('worker.js');const api=vm.runInContext('({southValueLookahead,ruleCandidates,decisionReply,pointShape,shapeFor,xiangting,scoring,coachEvents})',ctx);
  const tileList=s=>s.split(' '),g=['5z 5z 5z','3p 3p 3p'].map(s=>({tiles:tileList(s),closed:false}));
  const s={kind:'rank',players:3,seat:1,seatWind:1,wind:0,roundNumber:1,step:7,matchLength:'south',
    scores:[35000,35000,35000],groups:g,tableMelds:[[],g,[]],melds:2,openCounts:[0,2,0],kitaCounts:[0,1,0],
    visible:g.flatMap(g=>g.tiles).concat('4z','1z','2z'),rivers:[['5z'],['1z','2z'],['3p']],indicators:['9s'],
    hand:tileList('5s 4s 6s 4p 1s 5s 2p 4p'),lastDraw:'4p',threats:[],riichi:false,allowReach:false,
    reachTiles:[],furiten:false,honba:0,sticks:0,wall:44,blocked:[],calls:[],selfKans:[]};
  function verify(state,seed){
    const items=api.ruleCandidates(state),look=api.southValueLookahead(state,items,seed,{budgetMs:120});
    assert.ok(look?.rows.length>=2);
    for(const row of look.rows){
      const counter=measure(api,state,row.tile);
      assert.equal(look.denominator,counter.den);
      assert.deepEqual([row.bigPaths,row.winPaths,row.pointMass,row.ronPaths],[counter.big,counter.wins,counter.points,counter.ron]);
    }
    return look;
  }
  const open=verify(s,'1s');assert.equal(open.riichi,false);assert.equal(open.pick,'2p');
  const best=open.rows.find(r=>r.tile==='2p'),origin=open.rows.find(r=>r.tile==='1s'),weak=open.rows.find(r=>r.tile==='5s');
  assert.deepEqual([open.denominator,origin.bigPaths,best.bigPaths,origin.winPaths,best.winPaths],[8010,0,18,134,138]);
  assert.ok(best.pointMass>origin.pointMass&&best.ronPaths>=origin.ronPaths);
  assert.ok(weak&&weak.bigPaths>origin.bigPaths&&weak.winPaths<origin.winPaths);
  const active=api.ruleCandidates(s);
  assert.equal(api.decisionReply(s,active,null,0).advice.discard,'2p');
  const supplied={pick:active.find(c=>c.tile==='1s'),reach:false};
  assert.equal(api.decisionReply(s,active,supplied,0,'Verified cloud').advice.discard,'1s');
  for(const patch of [{scores:[27000,51000,27000]},{matchLength:'east'},{threats:[0]},{wall:11},{riichi:true}]){
    const v={...s,...patch};assert.equal(api.southValueLookahead(v,api.ruleCandidates(v),'1s'),null);
  }
  // Expired enumeration can never displace a legal answer, or poison a later
  // request which has enough time to complete the full comparison.
  const fresh=api.ruleCandidates(s);clockStep=5;
  assert.equal(api.southValueLookahead(s,fresh,'1s',{budgetMs:1}),null);
  clockStep=0;
  assert.equal(api.southValueLookahead(s,fresh,'1s',{budgetMs:120}).pick,'2p');
  const closed={...s,hand:tileList('1p 2p 3p 4p 0p 6p 1s 2s 4s 5s 3z 3z 7p 9p'),lastDraw:'9p',groups:[],tableMelds:[[],[],[]],
    melds:0,openCounts:[0,0,0],rivers:[[],['3s','6s'],[]],visible:['4z','3s','6s']};
  assert.equal(verify(closed,'1p').riichi,true);
  assert.equal(verify({...closed,scores:[52000,900,52100]},'1p').riichi,false);
  console.log('Verified independent sanma two-draw payout counts, dealer-independent physical pool accounting, retained reds, furiten, funded future riichi, anti-regression limits, timeout and verified cloud choice.');
}
