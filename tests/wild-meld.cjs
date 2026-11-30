'use strict';
const assert=require('node:assert/strict');
const {desk,join,num,str,many,scores,totals}=require('./public-events.cjs');
const {menu}=require('./event-modes.cjs');
const tiles=s=>s.split(' ');
const operation=(seat,type,values=[])=>join(...(seat===null?[]:[num(1,seat)]),str(2,join(num(1,type),...many(2,values))),num(4,20000),num(5,5000));
function fixture(kind='chi',override={}){
  const chi=kind==='chi',type=chi?2:3;
  const def=chi?{hand:tiles('bd 2p 3p 4p 0p 5p 3m 4m 6s 7s 1z 5z 5z'),offer:'5p',used:tiles('3p 4p'),restrictions:['2p|bd','0p'],banned:tiles('2p 0p 5p')}:
    {hand:tiles('bd 5z 5z 5z 1m 2m 3m 2p 3p 0p 6s 7s 8s'),offer:'5z',used:tiles('5z 5z'),restrictions:['bd','5z'],banned:['5z']};
  const c={...def,...override},out=c.hand.slice(-3),incoming=tiles('1p 4s 8m'),afterSwap=c.hand.slice(0,-3).concat(incoming);
  const held=afterSwap.filter(t=>t!=='bd');for(const t of c.used){const i=held.indexOf(t);assert.ok(i>=0);held.splice(i,1);}
  const own=1,from=0;
  const moves=[
    ['ActionNewRound',join(...many(4,c.hand),...scores(6,totals),num(3,c.honba||0),num(13,69),str(14,'9s'),str(7,operation(own,12)))],
    ['ActionChangeTile',join(...many(1,incoming),...many(3,out))],
    ['ActionDiscardTile',join(num(1,from),str(2,c.offer),str(4,operation(own,type,[c.used.join('|')])) )],
    ['ActionChiPengGang',join(num(1,own),num(2,type-2),...many(3,[c.used[0],c.offer,c.used[1]]),...scores(4,[own,from,own]),
      str(6,operation(c.omitOwner?null:own,1,c.restrictions)))]
  ];
  return {moves,held,own,from,kind,offer:c.offer,used:c.used,banned:c.banned};
}
function apply(f){
  const send=desk();const seen=f.moves.map(([name,data])=>send(name,data));return {send,seen,after:seen.at(-1)};
}
function continueAfter(send,tile){
  let r=send('ActionDiscardTile',num(1,1),str(2,tile));
  assert.equal(r.journal.record.move.type,'discard');assert.equal(r.status,'等待自己的出牌回合');
  r=send('ActionDealTile',num(1,2),num(3,64));assert.equal(r.journal.record.move.tile,null);
  send('ActionDiscardTile',num(1,2),str(2,'9m'));
  r=send('ActionDealTile',num(1,1),str(2,'6p'),num(3,63),str(4,operation(1,1)));
  assert.equal(r.status,'rank');assert.ok(r.detail.state.wild);assert.equal(r.detail.state.hand.length,10);
  return r;
}
if(require.main===module){
  for(const f of [fixture(),fixture('pon',{omitOwner:true}),fixture('chi',{restrictions:['bd','5p|2p']}),
    fixture('chi',{hand:tiles('bd 3p 4p 0p 5p 7p 1m 3m 5m 6s 7s 8s 7z'),offer:'6p',used:tiles('4p 0p'),banned:tiles('3p 6p'),restrictions:['3p|6p|bd']})]){
    const {send,seen,after}=apply(f);
    assert.equal(seen[0].status,'exchange');assert.equal(seen[2].status,'call');assert.equal(after.status,'rank');
    const s=after.detail.state;assert.equal(s.wild,true);assert.equal(s.tableMode,'wild');
    assert.deepEqual([...s.hand].sort(),[...f.held].sort());assert.equal(s.hand.length+1,14-3*s.melds);
    assert.equal(s.groups.length,1);assert.equal(s.lastDraw,null);assert.ok(!s.blocked.includes('bd'));
    assert.equal(after.journal.record.move.type,f.kind);assert.equal(after.journal.record.decision.kind,'rank');
    const choices=menu({...s,eventRule:'wild'});const keys=[...choices.legal.keys()];
    assert.ok(keys.length>0);assert.ok(keys.every(k=>k.startsWith('discard ')&&s.hand.includes(k.slice(8))&&!f.banned.includes(k.slice(8))));
    assert.deepEqual(menu({...seen[2].detail.state,eventRule:'wild'}).board.eventPhase,'call');
    if(f.used.includes('0p')){assert.ok(s.hand.includes('5p'));assert.ok(!s.hand.includes('0p'));}
    assert.equal(continueAfter(send,keys[0].slice(8)).journal.record.decision.hand.length,10);
  }
  const unknown=apply(fixture('chi',{restrictions:['5p|unknown-public-restriction']}));
  assert.match(unknown.after.status,/本巡禁打牌待确认/);assert.equal(unknown.after.journal.record.move.type,'chi');assert.equal(unknown.after.journal.record.decision,undefined);
  assert.equal(continueAfter(unknown.send,'3m').status,'rank');
  const ordinary=fixture('chi',{hand:tiles('9p 2p 3p 4p 0p 5p 3m 4m 6s 7s 1z 5z 5z')});
  assert.throws(()=>apply(ordinary),/state/);
  const f=fixture(),send=desk();
  for(const [n,b] of f.moves.slice(0,3))send(n,b);
  const meld=(faces,owner)=>join(num(1,1),num(2,0),...many(3,faces),...scores(4,[1,0,1]),str(6,operation(owner,1,['bd','5p'])));
  assert.throws(()=>send('ActionChiPengGang',meld(['3p','5p','bd'],1)),/state/);
  assert.throws(()=>send('ActionChiPengGang',meld(['3p','5p','9z'],1)),/state/);
  assert.throws(()=>send('ActionChiPengGang',meld(['3p','5p','4p'],2)),/state/);
  assert.throws(()=>send('ActionChiPengGang',meld(['3p','5p','9s'],1)),/state/); // first real tile was found, second was not
  assert.equal(send(...f.moves[3]).journal.record.decision.hand.length,10);
  console.log('Verified wildcard chi and pon, mixed and standalone joker restrictions, blocked red/normal fives, matching physical melds, archived post-call decisions and continuity after subsequent steps.');
}
module.exports={fixture,operation};
