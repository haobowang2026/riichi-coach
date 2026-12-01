// Public table rules shared by the panel and its decision worker.
const coachEvents=(()=>{
  const names=Object.freeze({eclipse:'宝牌双刃',fever:'宝牌狂热',chant:'咏唱之战',asura:'修罗之战',
    stars:'占星之战',dragon:'龙之目玉',stake:'背水之战',comeback:'下克上',blood:'赤羽之战',wild:'万象修罗',
    opened:'配牌明牌',mirror:'明镜之战',night:'暗夜之战',fate:'天命之战',arcana:'幻境传说',burst:'魂之一击',
    vulture:'强夺之战',ancient:'乱斗之间（古役场）',trial:'试炼之道',league:'龙争虎斗',summer:'一姬当千'});
  const special=id=>Object.hasOwn(names,id);
  const ordinary=id=>['trial','league','summer'].includes(id);
  const southLead=24000;
  function sanmaStyle(s){
    if(s.players!==3||s.matchLength!=='south'||s.eventRule&&!ordinary(s.eventRule))return null;
    const margin=s.scores[s.seat]-Math.max(...s.scores.filter((_,i)=>i!==s.seat));
    return margin>=southLead?'protect':'value';
  }
  const allowed=(id,n)=>special(id)&&(n===4||n===3&&['league','summer'].includes(id));
  const bloodEnd=id=>['asura','blood','wild'].includes(id);
  const phases={exchange:['asura','blood','wild'],star:['stars'],gap:['blood'],unveil:['night'],lock:['night'],give:['vulture']};
  const spells=[['风纪','永夜','没收','炒作','赠品'],['里世界','三倍速','金闪闪','超断幺','胜负手'],['夸大其词','过度准备','厄运沙漏','暗中交易','爱的代价']];
  const spellHints=[['庄家默听只能自摸','庄家连庄本场数加五','流局时庄家收供托','庄家碰杠会加开指示牌','庄家荣和每枚宝牌额外收1000点'],
    ['立直后赤宝照计，表宝失效，里宝翻倍','立直后三巡内仍可一发，鸣牌打断','指示牌本身也算宝牌','断幺九按三番','立直与一发各两番，两立直四番'],
    ['流局罚符和流局满贯翻倍','立直需支付2000点','立直成功后每舍一张，和牌减300点','吃碰明杠向供牌者付500点','鸣取他家宝牌付2000点供托']];
  function cards(code){return [code%100,Math.floor(code/100)%100,Math.floor(code/10000)%100];}
  const spell=(s,row,id)=>s.eventRule==='arcana'&&cards(s.spellCode||0)[row]===id;
  const cost=s=>spell(s,2,2)?2000:1000;
  const markedLoss=(s,t)=>Number(!!t && (s.openTiles?.[s.seat]||[]).filter(x=>x===t).length>0 &&
    s.hand.filter(x=>x===t).length===(s.openTiles?.[s.seat]||[]).filter(x=>x===t).length);
  const instructions=Object.freeze({
    asura:'Exchange any three real tiles. Winners retire immediately. Only active seats pay future tsumo. No dealer repeats or honba.',
    blood:'Sichuan Bloodshed: exchange three in one suit, choose a missing suit and clear it. No honors, chi, riichi, dora or furiten. Winners retire. Use Sichuan shapes and payouts only.',
    wild:'One fixed joker substitutes for any ordinary tile including a fifth copy; it cannot be discarded, exchanged or used in melds. Three winners may retire in sequence; only active players pay.',
    stars:'Select one of the face-up draw candidates. The others stay visible. Choices use the actual pool, with public copies counted only once; do not assume future draws.',
    dragon:'Only transfers involving the CURRENT marked seat double. For tsumo only its own share doubles unless the winner is marked. Three initial dora indicators. Exclude sticks and honba from doubling; the mark can change.',
    stake:'Riichi deposits 1000/5000/10000 buy 1/3/5 han; double riichi adds one more. Deposits are at risk if others win. Compare the actual legal tiers and payout caps.',
    comeback:'The WINNER balance at payment determines x1 at 30000+, x2 at 20000+, x3 at 10000+, x4 below 10000. A new riichi deposit can change tier. Sticks, honba and draw penalties are separate.',
    opened:'Initial hands are public, later draws private. Exposed holdings reduce live copies. Unknown concealed tiles stay unknown.',
    mirror:'Three copies of each face are transparent, one is opaque. No red fives; closest ron wins. Use only the face-up holdings and preserve useful opaque information on calls.',
    night:'Hide a discard by staking 1000, attempt to unveil for 2000, lock it for 4000. These go to the pot. A finally hidden discard cannot be called or ron and does not cause furiten. Never infer a concealed face.',
    fate:'Four public destiny tiles initially per player. Each still held or personally melded adds one to the win multiplier; discarding one loses its multiplier. Sticks, honba and draw penalties are separate.',
    arcana:'The three public cards modify dealer rules, hand value and payments. Follow the supplied card effects and compare fees against speed. Hidden ura is unknown.',
    burst:'Riichi is 2 han, double riichi 3. Up to six consecutive draws on successful riichi, ippatsu during the effect. A call cuts it short. Overloaded deal-in adds 2 han to a legal ron, not to someone else’s tsumo.',
    vulture:'After a win, the next hand starts with public offered tiles: ron payers offer three; after tsumo each payer offers one. Only the recipient knows their private returns. Choose returns from the acting hand, never infer other returns.',
    ancient:'Local yaku are enabled in this room; score legal shape yaku and local yakuman. Situational yaku depend on the actual win event.',
    trial:'Standard four-player scoring with challenge-ticket objectives. No ticket condition has been supplied; use placement as the default goal.',
    league:'Standard table scoring. The promotion/qualification goal is placement; favor preserving a qualifying placing when the table is close.',
    summer:'Ordinary table scoring. The event reward system is outside the hand; use visible points and placement for the decision.'
  });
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
      if(spell(s,1,3)&&face===normal(marker))value++;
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
  function multiple(points){return points>=30000?1:points>=20000?2:points>=10000?3:4;}
  const bets=s=>[1000,5000,10000].filter(n=>n<=s.scores[s.seat]);
  const betBonus=n=>n===10000?4:n===5000?2:0;
  function payments(s,ron,tsumo,deposit=0,discard=null){
    const base=ron?.defen||0,sum=tsumo?.defen||0;
    if(s.players===3){
      const actual=(tsumo?.fenpei||[]).slice(0,3).reduce((n,v)=>n+Math.max(0,-v),0);
      return {ron:base,tsumo:actual};
    }
    if(s.eventRule==='comeback'){
      const factor=multiple(s.scores[s.seat]-deposit);
      return {ron:base*factor,tsumo:sum*factor};
    }
    if(s.eventRule==='fate'){
      const factor=1+Math.max(0,(s.fateCounts?.[s.seat]||0)-markedLoss(s,discard));
      return {ron:base*factor,tsumo:sum*factor};
    }
    if(s.eventRule!=='dragon' && !bloodEnd(s.eventRule))return {ron:base,tsumo:sum};
    const bySeat=Array(4).fill(0),active=[];
    let selfDraw=0;
    for(let seat=0;seat<4;seat++){
      if(seat===s.seat || bloodEnd(s.eventRule)&&s.outSeats?.includes(seat))continue;
      const factor=s.eventRule==='dragon' && (s.dragonSeat===s.seat||s.dragonSeat===seat)?2:1;
      bySeat[seat]=base*factor;active.push(bySeat[seat]);
      const wind=(s.seatWind+seat-s.seat+4)%4;
      selfDraw+=Math.max(0,-(tsumo?.fenpei?.[wind]||0))*factor;
    }
    return {ron:active.length?Math.min(...active):0,ronMax:active.length?Math.max(...active):0,
      ronBySeat:bySeat,tsumo:selfDraw};
  }
  function situation(s){
    if(s.eventRule==='comeback')return '当前和牌 ×'+multiple(s.scores[s.seat])+
      (s.allowReach&&!s.riichi?'，立直付棒后 ×'+multiple(s.scores[s.seat]-1000):'')+' · 本场和供托另计';
    if(s.eventRule==='dragon' && Number.isInteger(s.dragonSeat))return ['自己','下家','对家','上家'][(s.dragonSeat-s.seat+4)%4]+'持龙标 · 涉及该家的和牌收付按当前标记翻倍';
    if(bloodEnd(s.eventRule))return '仍在场 '+(4-(s.outSeats?.length||0))+' 家 · '+({asura:'自摸只向尚未和牌的对手收点',blood:'缺一门，六番封顶',wild:'百搭只用于成牌'}[s.eventRule]);
    if(s.eventRule==='stars')return s.starPool?.length?'公开候选区 '+s.starPool.map(guideTile).join('、'):'下次选摸时比较公开候选牌';
    if(s.eventRule==='stake')return s.riichi && s.reachBet?'本局已投入 '+s.reachBet+' 点立直棒':
      '立直投入 1000／5000／10000 点，对应 1／3／5 番';
    if(s.eventRule==='fate')return '自己还保有 '+(s.fateCounts?.[s.seat]??'待同步')+' 张命运牌，副露中自己的命运牌仍有效';
    if(s.eventRule==='arcana')return cards(s.spellCode||0).map((id,i)=>spells[i][id-1]||'待亮卡').join(' · ');
    if(['opened','mirror'].includes(s.eventRule))return '已计入其他三家手里仍公开的 '+(s.openTiles||[]).reduce((n,a,i)=>n+(i===s.seat?0:a.length),0)+' 张牌';
    if(s.eventRule==='night')return '暗牌 1000 · 开牌 2000 · 锁定 4000 · 盖住的牌不触发振听';
    if(s.eventRule==='burst')return '立直 2 番，两立直 3 番 · '+(s.burstState?.[s.seat]?.[1]?'自己已过载，放铳多付两番':'立直成功后最多连续摸六次');
    if(s.eventRule==='vulture')return '上一局和牌者可在本局配牌阶段选牌返还';
    if(s.eventRule==='ancient')return '古役生效 · 按可见牌型估算，偶发役以和牌时的桌况为准';
    if(ordinary(s.eventRule))return ({trial:'课题券目标随活动期变化，牌桌沿用通常四麻计分',league:'按本期晋级条件兼顾顺位，牌桌沿用通常计分',summer:'活动积分另行结算，牌桌按通常和牌点数比较'}[s.eventRule]);
    return '';
  }
  function scoreParams(s,extra={}){
    const p=scoring.hule_param({zhuangfeng:s.wind,menfeng:s.seatWind,...extra});
    if(s.players===3){p.sanma=true;p.kitaBonus=(s.kitaCounts?.[s.seat]||0)*(1+visibleValue('4z',s));}
    if(bloodEnd(s.eventRule))p.rule={...p.rule,'役満パオあり':false};
    if(s.eventRule==='ancient')p.localYaku={open:s.groups?.filter(g=>!g.closed).length||0,...s.localWin};
    if(spell(s,1,4))p.tripleSimples=true;
    return p;
  }
  return {names,special,sanmaStyle,southLead,doraOf,visibleValue,doraCounts,chants,advance,chantHan,origins,preferredOrigin,projected,
    multiple,bets,betBonus,payments,situation,ordinary,allowed,bloodEnd,phases,spells,spellHints,cards,spell,cost,markedLoss,instructions,scoreParams};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=coachEvents;
