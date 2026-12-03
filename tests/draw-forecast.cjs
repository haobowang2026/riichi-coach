'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dir=path.join(__dirname,'../extension');
// Use a fixed clock for the exhaustive oracle. Real-budget handling is exercised separately.
const ctx=vm.createContext({performance:{now:()=>0},chrome:{runtime:{onMessage:{addListener(){}}}}});
ctx.importScripts=(...files)=>files.forEach(f=>vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx,{filename:f}));
ctx.importScripts('worker.js');
const api=vm.runInContext('({drawForecast,ruleCandidates,trainedPolicy,decisionReply,cloudBoard,modelOptions,cloudMenu})',ctx);
const tiles=s=>s.split(' '),normal=t=>t[0]==='0'?'5'+t[1]:t;
const faces=Array.from({length:34},(_,i)=>(1+i%9)+'mpsz'[Math.floor(i/9)]);
const group=s=>({tiles:tiles(s),closed:false});
function state(hand,groups=[],other={}){
  const n=other.players||4,seat=1;
  return {kind:'rank',seat,players:n,seatWind:1,wind:0,roundNumber:1,step:4,
    hand:tiles(hand),groups,melds:groups.length,tableMelds:Array.from({length:n},(_,i)=>i===seat?groups:[]),
    visible:groups.flatMap(g=>g.tiles),indicators:['8s'],scores:Array(n).fill(n===3?35000:25000),
    rivers:Array.from({length:n},()=>[]),openCounts:Array.from({length:n},(_,i)=>i===seat?groups.length:0),threats:[],
    selfKans:[],calls:[],blocked:[],allowReach:false,reachTiles:[],riichi:false,furiten:false,wall:45,honba:0,sticks:0,...other};
}
function remove(hand,t){const h=hand.slice(),i=h.indexOf(t);assert.notEqual(i,-1,t+' must be held');h.splice(i,1);return h;}
function unseen(s){
  const shoe=faces.filter(t=>s.players===4||!/^[2-8]m$/.test(t)).flatMap(t=>Array(4).fill(t));
  for(const t of [...s.hand,...s.visible,...s.indicators]){const i=shoe.indexOf(normal(t));assert.notEqual(i,-1);shoe.splice(i,1);}
  return shoe;
}
const close=(a,b)=>{assert.equal(typeof a,'number');assert.ok(Math.abs(a-b)<1e-9,a+' versus '+b);};
function simulate(shoe,firstHits){
  let first=0,either=0;
  for(const [i,one] of shoe.entries()){
    if(firstHits.has(one))first++;
    for(const [j,two] of shoe.entries())if(i!==j&&(firstHits.has(one)||firstHits.has(two)))either++;
  }
  return {first:first/shoe.length,either:either/(shoe.length*(shoe.length-1)),outs:first};
}
function analyze(s,choice,other){
  const before=JSON.stringify(s),data=api.drawForecast(s,api.ruleCandidates(s),choice,other);
  assert.equal(JSON.stringify(s),before,'forecast must preserve the live state');return data;
}
function forecast(s,choice,comparison){
  const data=analyze(s,choice,comparison);assert.ok(data);
  assert.equal(data.unseen,unseen(s).length);
  const row=data.rows.find(r=>r.tile===choice);assert.ok(row);
  return row;
}
function readyCase(s,cut,waits){
  const line=forecast(s,cut),expected=simulate(unseen(s),new Set(waits));
  assert.equal(line.distance,0);assert.equal(line.outs,expected.outs);
  close(line.first,expected.first);close(line.second,expected.either);return line;
}
// A closed two-sided wait still self-draws in furiten. Public tiles, including
// the opening indicator and the proposed discard, never re-enter the unseen pool.
const closed=state('1m 2m 3m 2p 3p 4p 6p 7p 8p 2s 3s 6z 6z 7z',[],{
  visible:['1s','4s','4s'],rivers:[[],['1s'],['4s','4s'],[]],indicators:['3m'],furiten:true});
assert.equal(readyCase(closed,'7z',['1s','4s']).outs,5);
const exhausted={...closed,visible:[...closed.visible,'1s','1s','1s','4s','4s']};
assert.equal(readyCase(exhausted,'7z',['1s','4s']).outs,0);
const pairs=state('1m 1m 3m 3m 6m 6m 1p 1p 4p 4p 7s 7s 6z 7z');
assert.equal(readyCase(pairs,'7z',['6z']).outs,3);
const terminals=faces.filter(t=>t[0]==='1'||t[0]==='9'||t[1]==='z');
const orphans=state(terminals.concat('4p').join(' '));
assert.equal(readyCase(orphans,'4p',terminals).outs,39);
const sanma=state('1p 2p 3p 2p 3p 4p 6p 7p 8p 2s 3s 6z 6z 7z',[],{players:3,indicators:['1m'],kitaCounts:[0,1,0],visible:['4z']});
assert.equal(analyze(sanma,'7z').unseen,108-14-1-1);readyCase(sanma,'7z',['1s','4s']);
// 6s and 9s both complete the shape, but only 9s makes junchan.
const chanta=state('7s 8s 9m 9m 2z',[group('1m 2m 3m'),group('7p 8p 9p'),group('1s 2s 3s')],{indicators:['5s']});
assert.equal(readyCase(chanta,'2z',['9s']).outs,4);
const open=state('2p 4p 5z 5z 7z',[group('1m 2m 3m'),group('4p 5p 6p'),group('6s 7s 8s')],{indicators:['2p']});
assert.equal(readyCase(open,'7z',[]).outs,0,'dora alone supplies no yaku');

// Independent hand decomposer for the three-open-meld fixture. The remaining
// five concealed tiles must be a pair plus a triplet or a sequence.
function pairAndMeld(hand){
  if(hand.length!==5)return false;
  for(const head of new Set(hand)){
    if(hand.filter(t=>t===head).length<2)continue;
    const m=remove(remove(hand,head),head).sort();
    if(m[0]===m[2]||m[0][1]!=='z'&&m.every(t=>t[1]===m[0][1])&&+m[1][0]===+m[0][0]+1&&+m[2][0]===+m[1][0]+1)return true;
  }
  return false;
}
const oneAway=state('2m 3m 4p 6p 7z',[group('5z 5z 5z'),group('1p 2p 3p'),group('6s 7s 8s')]);
const shoe=unseen(oneAway),held=remove(oneAway.hand,'7z'),firstHits=new Set();
for(const draw of new Set(shoe)){
  const drawn=held.concat(draw);
  if(drawn.some(out=>faces.some(t=>pairAndMeld(remove(drawn,out).concat(t)))))firstHits.add(draw);
}
const two=forecast(oneAway,'7z'),expected=simulate(shoe,firstHits);
assert.equal(two.distance,1);assert.equal(two.outs,expected.outs);close(two.first,expected.first);close(two.second,expected.either);
const lines=new Map(two.branches.map(b=>[b.draw,b]));
assert.deepEqual(new Set(lines.keys()),firstHits);
for(const b of lines.values()){
  const drawn=held.concat(b.draw),remaining=remove(shoe,b.draw);
  const options=[...new Set(drawn)].map(cut=>remaining.filter(t=>pairAndMeld(remove(drawn,cut).concat(t))).length);
  assert.equal(b.outs,Math.max(...options),'choose the follow discard before observing the second draw');
}
let successes=0;
for(const [i,draw] of shoe.entries()){
  const b=lines.get(draw);if(!b)continue;
  const after=remove(held.concat(draw),b.follow);
  let wins=0;
  for(const [j,second] of shoe.entries())if(i!==j&&pairAndMeld(after.concat(second)))wins++;
  assert.equal(b.left,shoe.filter(t=>t===draw).length);assert.equal(b.outs,wins);successes+=wins;
}
close(two.both,successes/(shoe.length*(shoe.length-1)));
assert.ok(two.both>0&&two.both<two.first);
const budget=api.drawForecast(oneAway,api.ruleCandidates(oneAway),'7z','6p',{budgetMs:0});
assert.deepEqual(Array.from(budget.rows,r=>r.tile),['7z','6p']);
const quick=budget.rows[0];close(quick.first,two.first);close(quick.second,two.second);assert.equal(quick.both,null);
assert.deepEqual(new Set(quick.gains.map(g=>g.tile)),firstHits);
assert.ok(quick.gains.every(g=>g.left===shoe.filter(t=>t===g.tile).length));
const red=state('1m 2m 3m 2p 3p 4p 0p 5p 2s 3s 6z 6z 7s 8s');
const sameFace=analyze(red,'0p','5p');assert.equal(sameFace.rows.length,2);
assert.deepEqual(Array.from(sameFace.rows,r=>r.tile),['0p','5p']);
close(sameFace.rows[0].first,sameFace.rows[1].first);close(sameFace.rows[0].second,sameFace.rows[1].second);
for(const row of sameFace.rows)for(const b of row.branches)assert.ok(remove(red.hand,row.tile).includes(b.follow));
assert.equal(analyze(red,'0p','0p').rows.length,1);
assert.equal(analyze({...red,blocked:['5p']},'0p'),null);
assert.equal(analyze({...red,riichi:true,lastDraw:'7s'},'5p'),null);
assert.equal(analyze(red,'7z'),null);
assert.deepEqual(analyze({...oneAway,hiddenWall:['4p'],opponentHands:[['7z']]},'7z'),analyze(oneAway,'7z'));
for(const [s,cut] of [[closed,'7z'],[sanma,'7z']]){
  assert.equal(analyze({...s,wall:s.players-1},cut),null);
  const next=forecast({...s,wall:s.players},cut);assert.equal(next.second,null);
  const last=forecast({...s,wall:2*s.players-1},cut);assert.equal(last.second,null);assert.equal(last.both,null);
  assert.equal(typeof forecast({...s,wall:s.players*2},cut).second,'number');
}
assert.equal(analyze({...oneAway,eventRule:'wild',wild:true},'7z'),null);

// These cuts have identical immediate outs and cost. The ordinary worker may
// resolve the tie using two draws. A verified S42 or cloud choice is retained.
const tied=state('4s 7z 5m 1z 6s 6s 8p 9s',[group('5z 5z 5z'),group('1p 2p 3p')],{indicators:['7m'],scores:Array(4).fill(30000),wall:50,step:0});
const items=api.trainedPolicy(tied),original=api.decisionReply(tied,items,null,0,null,false);
assert.equal(original.advice.discard,'9s');
const guided=api.decisionReply(tied,items,null,0);assert.equal(guided.advice.discard,'1z');
assert.equal(guided.engine,'本机两摸推演');
const [best,other]=guided.guide.drawForecast.rows;
assert.deepEqual([best.tile,other.tile],['1z','9s']);assert.equal(best.distance,other.distance);
assert.equal(best.outs,64);assert.equal(other.outs,64);assert.ok(best.both-other.both>.04);
const pick=items.find(c=>c.tile===original.advice.discard);
for(const source of [undefined,'云端牌例']){
  const trusted=api.decisionReply(tied,items,{pick,reach:false},0,source);
  assert.equal(trusted.advice.discard,'9s');assert.equal(trusted.guide.drawForecast.rows[0].tile,'9s');
  assert.notEqual(trusted.engine,'本机两摸推演');
}
const menu=api.cloudMenu(tied,items,api.modelOptions(tied,items)),board=api.cloudBoard(tied,items,menu);
const {cleanBoard,modelInput}=require('../cloud/plan-service.cjs');
board.drawProjection={unseen:guided.guide.drawForecast.unseen,draws:2,rows:[best,other].map(r=>[
  'discard '+r.tile,r.distance,r.outs,Math.round(r.both*10000)])};
const packet=modelInput(cleanBoard(board));
for(const [id,d,outs,bp] of packet.drawProjection.rows){
  const r=[best,other].find(w=>packet.choices[id]==='discard '+w.tile);
  assert.ok(r);assert.deepEqual([d,outs,bp],[r.distance,r.outs,Math.round(r.both*10000)]);
}
assert.throws(()=>cleanBoard({...board,drawProjection:{...board.drawProjection,rows:[['discard 9s',3,64,10000]]}}),{code:'invalid_board'});
console.log('Verified ordered physical-copy probabilities, adaptive first-draw discards, live yaku, furiten, sanma, exhausted faces and the remaining draw horizon.');
