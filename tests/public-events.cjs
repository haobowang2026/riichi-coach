'use strict';
// Exercise the existing observation adapter entirely in memory. No socket,
// account, unrevealed wall or opponent's concealed hand is used.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const file=path.join(__dirname,'../extension/feed.js');
const code=fs.readFileSync(file,'utf8').replace('  function sameEntry(a,b){',
  '  globalThis.readPublicEvent=(name,step,data)=>applyEntry({name,step,data},0);\n  function sameEntry(a,b){');
const join=(...xs)=>Buffer.concat(xs),v=n=>{const bytes=[];do{const part=n%128;n=Math.floor(n/128);bytes.push(part+(n?128:0));}while(n);return Buffer.from(bytes);};
const num=(tag,n)=>join(v(tag*8),v(n)),str=(tag,x)=>{const b=Buffer.from(x);return join(v(tag*8+2),v(b.length),b);};
const many=(tag,x)=>x.map(t=>str(tag,t)),scores=(tag,ns)=>ns.map(n=>num(tag,n));
const op=(seat,type)=>join(num(1,seat),str(2,num(1,type)),num(4,20000),num(5,5000));
const hand='2m 3m 4p 5p 6p 2s 3s 4s 6s 7s 8s 2p 2p'.split(' ');
const totals=[25000,25000,25000,25000],plain=x=>JSON.parse(JSON.stringify(x));
function desk(){
  const ctx=vm.createContext({window:{WebSocket:class{}},TextDecoder,Uint8Array,performance,structuredClone});
  vm.runInContext(code,ctx,{filename:file});let step=0;
  const send=(name,...parts)=>{const result=ctx.readPublicEvent(name,step,join(...parts));step++;return plain(result);};
  return send;
}
function start(send,tiles=hand,markers=['9s'],extra=[]){
  return send('ActionNewRound',...many(4,tiles),...scores(6,totals),...many(14,markers),num(13,69),...extra);
}
module.exports={desk,join,num,str,many,scores,totals};
if(require.main===module){
{
  const s=desk(),empty=[0,1,2,3].map(i=>str(15,join(num(1,i),str(2,'1m'),num(3,0))));
  const r=start(s,hand,['9s'],empty);assert.equal(r.journal.record.shownGame,undefined);
}
{
  const s=desk();start(s);
  let r=s('ActionFillAwaitingTiles',...many(1,['1m','0p','8s']),num(2,65),str(3,op(1,16)));
  assert.equal(r.status,'star');assert.equal(r.journal.record.tableMode,'stars');
  r=s('ActionDealTile',num(1,1),str(2,'1m'),str(4,op(1,1)));assert.equal(r.detail.state.hand.at(-1),'1m');
  s('ActionDiscardTile',num(1,1),str(2,'8s'));s('ActionFillAwaitingTiles',...many(1,['0p','8s','2z']),num(2,64));
  r=s('ActionDealTile',num(1,2),num(11,0));assert.ok(r.detail.state.visible.includes('0p'));assert.equal(r.journal.record.move.tile,null);
  r=s('ActionDiscardTile',num(1,2),str(2,'0p'),num(5,1));assert.equal(r.detail.state.visible.filter(t=>t==='0p').length,1);
}
{
  const s=desk();let r=start(s,hand,['9s'],[str(7,op(1,12))]);assert.equal(r.status,'exchange');
  r=s('ActionChangeTile',...many(1,['7z','5z','4z']),...many(3,['2m','3m','4p']));
  assert.ok(r.detail.state.hand.includes('7z'));assert.equal(r.detail.state.hand.length,13);assert.ok(r.detail.state.visible.includes('2m'));
  r=s('ActionHuleXueZhanMid',str(1,join(num(1,0),str(3,'private-opponent-placeholder'))),...scores(5,[27000,25000,23000,25000]));
  assert.deepEqual(r.detail.state.outSeats,[0]);assert.equal(r.journal.record.move.type,'partial_win');
  assert.ok(!JSON.stringify(r.journal).includes('private-opponent'));
  r=s('ActionDealTile',num(1,1),str(2,'6z'),str(4,op(1,1)));assert.equal(r.status,'rank');
  r=s('ActionHuleXueZhanMid',str(1,num(1,1)),...scores(5,[27000,26000,22000,25000]));
  assert.match(r.status,/本小局已和/);
  r=s('ActionHuleXueZhanEnd',str(1,num(1,2)),...scores(4,totals),str(6,join(...scores(1,totals))));
  assert.equal(r.status,'本局结束');assert.deepEqual(r.journal.finish.scores,totals);
}
{
  const s=desk();const r=start(s,['bd',...hand.slice(1)],['9s'],[str(7,op(1,12))]);
  assert.equal(r.status,'exchange');assert.equal(r.detail.state.tableMode,'wild');assert.ok(r.detail.state.wild);assert.ok(!r.detail.state.hand.includes('bd'));
}
{
  const s=desk(),h=hand.map(t=>t==='2m'?'1m':t);
  start(s,h,[],[str(7,op(1,12))]);
  let r=s('ActionChangeTile',...many(1,['1p','2p','3p']),...many(3,['2s','3s','4s']),str(8,op(1,13)));
  assert.equal(r.status,'gap');assert.equal(r.journal.record.tableMode,'blood');
  r=s('ActionSelectGap',...scores(1,[2,1,0,2]));assert.deepEqual(r.detail.state.gaps,['s','m','p','s']);
  r=s('ActionGangResult',str(1,join(...scores(3,[23000,27000,25000,25000]))));assert.equal(r.detail.state.scores[1],27000);
}
{
  const s=desk();let r=start(s,hand,['4m','4p','4s'],[str(16,num(3,5))]);assert.equal(r.detail.state.dragonSeat,0);
  r=s('ActionDiscardTile',num(1,0),str(2,'3z'),str(11,num(1,3)));assert.equal(r.detail.state.dragonSeat,3);
  const other=desk();r=start(other,hand,['9s'],[str(26,join(...scores(1,[2,2,2,2])))]);assert.equal(r.journal.record.tableMode,'comeback');
}
{
  const s=desk(),pub=(seat,tiles)=>str(15,join(num(1,seat),...many(2,tiles),...scores(3,tiles.map(()=>1))));
  start(s,hand,['9s'],[pub(0,['1z']),pub(1,['2m'])]);
  let r=s('ActionDiscardTile',num(1,0),str(2,'1z'),num(10,1),str(4,op(1,3)));
  assert.deepEqual(r.detail.state.openTiles[0],[]);assert.equal(r.detail.state.visible.filter(t=>t==='1z').length,1);
  r=s('ActionDealTile',num(1,2),str(2,'0s'),num(9,1));assert.equal(r.detail.state.openTiles[2][0],'0s');assert.equal(r.journal.record.move.tile,null);
}
{
  const s=desk();start(s,hand);
  let r=s('ActionRevealTile',num(1,0),str(9,'private-hidden-face'),str(7,op(1,15)),...scores(5,[24000,25000,25000,25000]));
  assert.equal(r.status,'unveil');assert.ok(!JSON.stringify(r.journal).includes('private-hidden-face'));assert.ok(!r.detail.state.rivers[0].length);
  s('ActionUnveilTile',num(1,1),...scores(2,[24000,23000,25000,25000]));
  r=s('ActionLockTile',num(1,0),num(9,1),str(4,'never-publish'));
  assert.ok(!r.detail.state.rivers[0].length);assert.ok(!JSON.stringify(r.journal).includes('never-publish'));
  s('ActionRevealTile',num(1,3));r=s('ActionLockTile',num(1,3),str(4,'3z'),str(5,op(1,3)));assert.deepEqual(r.detail.state.rivers[3],['3z']);
}
{
  const s=desk();start(s,hand,['9s'],[str(7,op(1,12)),num(18,1)]);
  let r=s('ActionNewCard',num(1,400));r=s('ActionNewCard',num(1,20000));assert.equal(r.detail.state.spellCode,20401);
  r=s('ActionDiscardTile',num(1,0),str(2,'1z'),str(26,join(num(1,2),num(3,1))));assert.equal(r.detail.state.burstState[2][1],true);
}
{
  const s=desk();start(s,[...hand,'7z'],['9s'],[str(7,op(0,1))]);
  s('ActionDiscardTile',num(1,0),str(2,'7z'),num(3,1),num(27,2));
  const r=s('ActionDealTile',num(1,1),str(5,join(num(1,0),num(2,20000),num(3,5))));
  assert.equal(r.detail.state.tableMode,'stake');assert.equal(r.detail.state.reachBet,5000);assert.equal(r.detail.state.sticks,5);
}
{
  const s=desk();start(s,[...hand,'7z']);
  const take=(from,t)=>str(1,join(num(1,0),num(2,from),num(3,1),str(4,t)));
  let r=s('ActionTake',take(1,'1z'),take(2,'2z'),take(3,'3z'),str(4,op(0,20)));
  assert.equal(r.status,'give');assert.equal(r.detail.state.hand.length,17);assert.deepEqual(r.detail.state.returnGroups,[[1,1],[2,1],[3,1]]);
  const group=t=>str(2,join(num(1,1),str(2,t)));
  r=s('ActionSubmit',str(1,join(num(1,0),group('1z'),group('2z'),group('3z'))));
  assert.equal(r.detail.state.hand.length,14);assert.equal(r.journal.record.move.type,'return');
}
console.log('Verified public-event decoding, hidden-face exclusion, own exchanges/returns, star pool copy conservation, gap mapping, winners, moving markers, buffs and stakes.');
}
