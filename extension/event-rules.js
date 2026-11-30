// Public table rules shared by the panel and its decision worker.
const coachEvents=(()=>{
  const names=Object.freeze({eclipse:'宝牌双刃',fever:'宝牌狂热',chant:'咏唱之战'});
  const special=id=>Object.hasOwn(names,id);
  const normal=t=>t.replace('0','5');
  function doraOf(t,players){
    const suit=t[1],n=+normal(t)[0];
    if(suit==='z')return (n<=4?n%4+1:(n-4)%3+5)+suit;
    if(players===3 && suit==='m')return (n===1?'9':'1')+suit;
    return (n%9+1)+suit;
  }
  function visibleValue(t,s){
    const face=normal(t),eclipse=s.eventRule==='eclipse';
    let value=Number(t[0]==='0');
    for(const marker of s.indicators){
      if(face===doraOf(marker,s.players))value+=eclipse?2:1;
      if(eclipse && face===normal(marker))value--;
    }
    return value;
  }
  function doraCounts(tiles,s){
    let dora=0,shadow=0,red=0;
    for(const t of tiles){
      const face=normal(t);red+=Number(t[0]==='0');
      for(const marker of s.indicators){
        dora+=Number(face===doraOf(marker,s.players));
        shadow+=Number(face===normal(marker));
      }
    }
    return {dora,shadow,red};
  }
  // Rows are [last cut: 0 none, 1 from hand, 2 drawn; run; best hand; best drawn].
  function advance(row,source){
    const run=row[0]===source?row[1]+1:1;
    return [source,run,source===1?Math.max(row[2],run):row[2],source===2?Math.max(row[3],run):row[3]];
  }
  function chants(history,players){
    if(!history?.events?.length || history.events[0].move?.type!=='start')return null;
    const rivers=Array.from({length:players},()=>[]);
    let last=null,lastStep=null;
    for(const {move:m,step} of history.events){
      if(!m || !Number.isInteger(step) || lastStep!==null && step!==lastStep+1)return null;
      lastStep=step;
      if(m.type==='discard'){
        if(!rivers[m.seat] || typeof m.drawn!=='boolean')return null;
        rivers[m.seat].push(m.drawn?2:1);last=m;
      }else if(['chi','pon','daiminkan'].includes(m.type)){
        const from=m.from?.findIndex(seat=>seat!==m.seat)??-1;
        if(!last||from<0||m.from[from]!==last.seat||m.tiles?.[from]!==last.tile)return null;
        rivers[last.seat].pop();last=null;
      }else last=null;
    }
    return rivers.map(tiles=>tiles.reduce(advance,[0,0,0,0]));
  }
  const handLevels=[3,6,9,12,18],drawLevels=[3,5,7,9,12],han=[0,1,2,3,5,12];
  const level=(n,levels)=>han[levels.filter(t=>n>=t).length];
  const chantHan=row=>level(row[2],handLevels)+level(row[3],drawLevels);
  function origins(s,tile){
    if(!tile || s.eventRule!=='chant' || !s.chants?.[s.seat])return [];
    if(s.kind!=='rank'||s.lastDraw!==tile)return ['held'];
    return !s.riichi && s.hand.filter(t=>t===tile).length>1?['drawn','held']:['drawn'];
  }
  function preferredOrigin(s,tile){
    const possible=origins(s,tile);
    if(possible.length<2)return possible[0];
    const row=s.chants[s.seat],held=advance(row,1),drawn=advance(row,2);
    const difference=chantHan(held)-chantHan(drawn);
    if(difference!==0)return difference>0?'held':'drawn';
    return row[0]===1?'held':'drawn';
  }
  function projected(s,tile,origin){
    const row=s.chants?.[s.seat];if(!row)return null;
    const cut=origin||preferredOrigin(s,tile);
    return cut?advance(row,cut==='drawn'?2:1):row;
  }
  return {names,special,doraOf,visibleValue,doraCounts,chants,advance,chantHan,origins,preferredOrigin,projected};
})();
