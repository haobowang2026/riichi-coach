'use strict';
const assert=require('node:assert/strict');
const {state,menu,api}=require('./event-modes.cjs');
const {cleanBoard}=require('../cloud/plan-service.cjs');
const tiles=s=>s?s.split(' '):[];
function wild(hand,sets=[],river=[],extra={}){
  const groups=sets.map(line=>({tiles:tiles(line),closed:false}));
  return state('wild',{wild:true,hand:tiles(hand),groups,melds:groups.length,openCounts:[0,groups.length,0,0],
    tableMelds:[[],groups,[],[]],rivers:[[],river,[],[]],visible:[...groups.flatMap(g=>g.tiles),...river],
    allowReach:false,indicators:[],outSeats:[],lastDraw:null,...extra});
}
const mixed=['1m 2m 3m','4p 5p 6p','6s 7s 8s'];
const valueHonor=['5z 5z 5z',...mixed.slice(1)];
const item=(m,key)=>{const c=m.items.find(r=>r.key===key);assert.ok(c,key);return c;};
const copy=x=>JSON.parse(JSON.stringify(x));

// A no-yaku structural wait can put every other wait in furiten even when
// all four copies are visible. A red five hits the ordinary five as well.
const base=wild('5z 5z 6m 9p',mixed);
const partial=item(menu(base),'discard 9p').ready;
assert.deepEqual(copy(partial.wins.filter(w=>w.ron).map(w=>w.tile)),['6m','5z']);
assert.equal(partial.status,'partial');assert.equal(partial.ronOuts,5);
const river=wild('5z 5z 6m 9p',mixed,['0m']);
river.visible.push('5m','5m','5m');
const blocked=menu(river),after=item(blocked,'discard 9p');
assert.equal(after.ready.status,'river');assert.deepEqual(copy(after.ready.hits),['5m']);
assert.equal(after.ready.ronOuts,0);assert.equal(after.ready.tsumoOuts,5);
assert.ok(!after.ready.wins.some(w=>w.tile==='5m'));
assert.equal(blocked.items[0].key,'discard 6m');assert.ok(blocked.items[0].ready.ronOuts>0);
assert.match(after.note,/舍牌振听（五万）/);
const actionId=Object.keys(blocked.packet.choices).find(id=>blocked.packet.choices[id]===after.key);
assert.deepEqual(blocked.packet.eventMoves.find(r=>r[0]===+actionId).slice(4),['river',5]);
assert.equal(blocked.packet.waits.find(r=>r[0]===+actionId)[1],0);
const corrupted=copy(blocked.board);
corrupted.eventMoves.find(r=>r[0]===after.key)[4]='guess';
assert.throws(()=>cleanBoard(corrupted),{code:'invalid_board'});

// The proposed discard itself counts. A huge structural wait can be tsumo-only.
const wide=menu(wild('2m 3m 4m 9p',valueHonor));
const all=item(wide,'discard 9p').ready;
assert.ok(all.hits.includes('9p'));assert.equal(all.ronOuts,0);assert.ok(all.tsumoOuts>100);
const better=menu(wild('2m 3m 5m 9p',valueHonor,['1m']));
assert.equal(better.items[0].key,'discard 2m');assert.ok(better.items[0].ready.ronOuts>0);
assert.ok(item(better,'discard 9p').ready.hits.includes('1m'));

// Bonus tiles cannot supply the missing yaku. Menzen tsumo and a genuinely
// offered riichi are separate scoring plans for the same physical discard.
const noYaku=item(menu(wild('2m 4m 8p 6z',mixed,[],{indicators:['1m','1m']})),'discard 6z');
assert.equal(noYaku.ready.status,'no-yaku');assert.ok(noYaku.outs>0);
assert.equal(noYaku.ready.ronOuts+noYaku.ready.tsumoOuts,0);assert.match(noYaku.note,/无役/);
const closed=wild('1m 1m 1m 4p 5p 6p 6s 7s 8s 3z 3z 7p 1z',[],[],{allowReach:true,reachTiles:['1z']});
const closedMenu=menu(closed),dama=item(closedMenu,'discard 1z').ready,reach=item(closedMenu,'riichi 1z').ready;
assert.equal(dama.ronOuts,0);assert.ok(dama.tsumoOuts>0);assert.equal(reach.ronOuts,dama.tsumoOuts);
assert.equal(closedMenu.items[0].key,'riichi 1z');assert.ok(!closedMenu.legal.has('riichi 4p'));
const locked=menu({...closed,riichi:true,allowReach:false,furiten:true,lastDraw:'1z'});
assert.deepEqual([...locked.legal.keys()],['discard 1z']);assert.equal(locked.items[0].ready.status,'table');
assert.equal(locked.items[0].ready.ronOuts,0);
assert.equal(item(menu({...base,furiten:true}),'discard 9p').ready.ronOuts,5);
assert.equal(item(menu({...base,kind:'call',furiten:true,tile:'1z',calls:[] }),'pass').ready.status,'table');

// Passing retains menzen. Late in the hand, a player may still take a
// structurally ready hand for settlement; its zero ordinary wins stay visible.
function offer(hand,tile,type,used){
  return wild(hand,[],[],{kind:'call',tile,visible:[tile],calls:[{type,combinations:[used]}]});
}
const west=offer('1m 1m 1m 4p 5p 6p 6s 7s 8s 3z 3z 7p','3z',3,'3z|3z');
assert.deepEqual([...menu(west).legal.keys()],['pass']);
const late=menu({...west,wall:10});const pon=late.items.find(c=>c.key.startsWith('pon '));
assert.ok(pon);assert.equal(pon.ready.ronOuts+pon.ready.tsumoOuts,0);
const white=offer('1m 1m 1m 4p 5p 6p 6s 7s 8s 5z 5z 7p','5z',3,'5z|5z');
assert.ok(menu(white).items.some(c=>c.key.startsWith('pon ')&&c.ready.tsumoOuts>0));
const chi=offer('1m 2m 4p 5p 6p 6s 7s 8s 3z 3z 7p 1z','3m',2,'1m|2m');
assert.ok(menu(chi).items[0].key.startsWith('chi '));assert.ok(menu(chi).items[0].ready.ronOuts>0);

// Independently enumerate every real draw and all 34 joker assignments with
// the scoring library's actual hand decomposer (not the shanten shortcut).
const faces=Array.from({length:34},(_,i)=>(i%9+1)+'mpsz'[Math.floor(i/9)]);
for(const [s,out] of [[base,'9p'],[closed,'1z'],[wild('1m 1m 1m 1m 2p 3p 4p 2s 3s 4s 7p 8p 2z'),'2z']]){
  const hand=s.hand.slice();hand.splice(hand.indexOf(out),1);
  const sh=api.pointShape(hand,s.groups);sh._coachJoker=true;
  const counts=api.knownCounts(s),expected=new Set();
  for(const draw of faces.filter(t=>(counts[t]||0)<4))for(const joker of faces){
    sh._bingpai[joker[1]][+joker[0]]++;
    const win=api.scoring.hule_mianzi(sh,draw[1]+draw[0]+'+').length>0;
    sh._bingpai[joker[1]][+joker[0]]--;
    if(win){expected.add(draw);break;}
  }
  assert.deepEqual(new Set(item(menu(s),'discard '+out).ready.wins.map(w=>w.tile)),expected);
}
const ordinary=state('asura',{furiten:true,outSeats:[]}),cut='7z',hand=ordinary.hand.filter(t=>t!==cut);
const current=api.readyValue(hand,[],ordinary,api.knownCounts(ordinary));
assert.equal(current.furiten,true);assert.equal(current.ronOuts,0);
assert.ok(api.readyValue(hand,[],ordinary,api.knownCounts(ordinary),cut).ronOuts>0);
console.log('Verified joker waits, exhausted and red self-discards, yaku-less calls, menzen tsumo, legal riichi, locked turns and cloud evidence.');
