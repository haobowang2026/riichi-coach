'use strict';
const assert=require('node:assert/strict');
const {state,api:a}=require('./event-modes.cjs');
const {cleanBoard,modelInput}=require('../cloud/plan-service.cjs');
const tiles=s=>s.split(' '),plain=x=>JSON.parse(JSON.stringify(x));
const groups=[tiles('5z 5z 5z'),tiles('2s 3s 4s')].map(tiles=>({tiles,closed:false}));
const s=state(undefined,{players:3,matchLength:'south',kind:'call',hand:tiles('6z 6z 2p 3p 4p 3p 5p'),
  scores:[35000,35000,35000],seat:1,seatWind:1,wind:0,groups,melds:2,tableMelds:[[],groups,[]],openCounts:[0,2,0],
  rivers:[['6z'],[],[]],visible:[...groups.flatMap(g=>g.tiles),'6z','4z'],indicators:['4p'],kitaCounts:[0,1,0],
  tile:'6z',lastDraw:null,calls:[{type:3,combinations:['6z|6z']}],allowReach:false,reachTiles:[],wall:42});
function board(s){
  const items=a.ruleCandidates(s),options=a.modelOptions(s,items),menu=a.cloudMenu(s,items,options);
  return {items,options,menu,b:cleanBoard(plain(a.cloudBoard(s,items,menu)))};
}
const {items,options,menu,b}=board(s),fast='pon 6z 6z then 2p',high='pon 6z 6z then 3p';
const old=b.waits.find(row=>row[0]===fast),extra=b.waits.find(row=>row[0]===high);
assert.deepEqual([old[1],old[5],extra[1],extra[5]],[6,0,6,3]);
const packet=modelInput(b);
assert.ok(Object.values(packet.choices).includes(fast)&&Object.values(packet.choices).includes(high));
assert.ok(!Object.values(modelInput(board({...s,matchLength:'east'}).b).choices).includes(high));
const verified=a.verifiedPick(s,items,menu.get(high),options);
assert.equal(verified.pick.follow,'3p');assert.equal(verified.pick.ready,null);
const result=a.decisionReply(s,items,verified,0,'Test cloud');
assert.equal(result.advice.discard,'3p');assert.match(result.guide.high,/8000/);

const closed=state(undefined,{...s,kind:'rank',hand:tiles('5s 4s 6s 4p 1s 5s 2p 4p'),calls:[],tile:null,
  groups:[groups[0],{tiles:tiles('3p 3p 3p'),closed:false}],visible:tiles('5z 5z 5z 3p 3p 3p 4z'),
  tableMelds:[[],[groups[0],{tiles:tiles('3p 3p 3p'),closed:false}],[]],rivers:[[],[],[]],indicators:['9s']});
const valid=board(closed).b;
const proof={denominator:8372,rows:[['discard 1s',0,134,213000],['discard 2p',18,138,315000]]};
const paid=modelInput(cleanBoard({...valid,southLookahead:proof}));
assert.equal(paid.southRankedReds,undefined);
assert.equal(modelInput(cleanBoard({...valid,southLookahead:{...proof,rankedRedFives:true}})).southRankedReds,true);
assert.throws(()=>cleanBoard({...valid,southLookahead:{...proof,rankedRedFives:'unknown'}}),{code:'invalid_board'});
assert.deepEqual(paid.southTwoDraw.map(([id,...v])=>[paid.choices[id],...v]),[
  ['discard 1s',0,160,1590],['discard 2p',22,165,2283]]);
for(const bad of [{...proof,denominator:8371},{...proof,rows:[proof.rows[0],proof.rows[0]]},
  {...proof,rows:[proof.rows[0],['discard 2p',140,138,315000]]}]){
  assert.throws(()=>cleanBoard({...valid,southLookahead:bad}),{code:'invalid_board'});
}
assert.throws(()=>cleanBoard({...valid,matchLength:'east',southLookahead:proof}),{code:'invalid_board'});
console.log('Verified scored pon continuations, their confirmed discards and native two-draw payout evidence.');
