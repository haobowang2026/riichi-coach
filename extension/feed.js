(() => {
  'use strict';
  const decoder = new TextDecoder();
  const keys = [132,94,78,66,57,162,31,96,28];
  const channel = 'local-riichi-hand-v1';
  const archiveChannel='local-riichi-postgame-v1';
  const archive=data=>document.dispatchEvent(new CustomEvent(archiveChannel,{detail:JSON.stringify(data)}));
  const tilePattern = /^(?:[0-9][mps]|[1-7]z)$/;
  let activeSocket = null;
  let round = null;
  let roundNumber = 0;
  let lastAction=null, suspended=null, endedKey=null,matchSeat=null,previousOpening=null,restoreSeat=null;
  const retired=new WeakSet();
  const tell = (status, detail={}) => document.dispatchEvent(
    new CustomEvent(channel, {detail:JSON.stringify({status, ...detail})}));
  function stop(message,publish=tell) { round=null;publish(message); }
  function suspend(message) {
    if(round && lastAction?.step===round.step)suspended={round,last:lastAction,socket:activeSocket};
    else if(round)suspended=null;
    lastAction=null;stop(message);
  }
  function requireValue(condition) { if (!condition) throw Error('state'); }

  function varint(bytes, cursor) {
    let value = 0;
    let low = 0;
    for (let i=0; i<10 && cursor.i<bytes.length; i++) {
      const byte = bytes[cursor.i++];
      if(i<5) low |= (byte & 127) << (7*i);
      value += (byte & 127) * 2 ** (7*i);
      if (byte < 128) return Number.isSafeInteger(value) ? value : low >>> 0;
    }
    throw Error('varint');
  }
  function fields(bytes) {
    requireValue(bytes instanceof Uint8Array);
    const result = new Map(), c = {i:0};
    while (c.i < bytes.length) {
      const tag = varint(bytes,c), number = Math.floor(tag/8), wire = tag%8;
      requireValue(number>0);
      let value;
      if (wire===0) value=varint(bytes,c);
      else {
        const size = wire===2 ? varint(bytes,c) : wire===5 ? 4 : wire===1 ? 8 : -1;
        requireValue(size>=0 && size<=bytes.length-c.i);
        value=bytes.subarray(c.i,c.i+size);
        c.i+=size;
      }
      if (!result.has(number)) result.set(number,[]);
      result.get(number).push(value);
    }
    return result;
  }
  const first = (f,n) => f.get(n)?.[0];
  const strings = (f,n) => (f.get(n)||[]).map(b=>decoder.decode(b));
  const str = (f,n) => strings(f,n)[0];
  function numbers(f,n) {
    const list=[];
    for(const entry of f.get(n)||[]) {
      if(typeof entry==='number') list.push(entry);
      else {
        const c={i:0};
        while(c.i<entry.length) list.push(varint(entry,c));
      }
    }
    return list;
  }
  function tiles(f,n) {
    const out=strings(f,n);
    requireValue(out.every(t=>tilePattern.test(t)));
    return out;
  }
  function remove(t) {
    const i=round.hand.indexOf(t);
    requireValue(i>=0);
    round.hand.splice(i,1);
  }
  function roundKey(f){
    return JSON.stringify([first(f,1)||0,first(f,2)||0,first(f,3)||0,numbers(f,6),strings(f,4),str(f,19)||str(f,12)||'']);
  }
  function removeKnown(list,t){
    if(!list)return;
    const at=list.indexOf(t);if(at>=0)list.splice(at,1);
  }
  function operationSeat(name,f,o,wild){
    const owner=first(o,1);
    if(owner!==undefined)return owner;
    // Only the caller can receive a discard-only menu immediately after chi/pon.
    if(wild&&name==='ActionChiPengGang'&&[0,1].includes(first(f,2)??0)){
      const opts=o.get(2)||[];
      if(opts.length===1&&first(fields(opts[0]),1)===1)return first(f,1)??0;
    }
    return 0;
  }
  function action(name, step, f, start, publish) {
    if(name==='ActionNewRound') {
      const dealt=strings(f,4),wild=dealt.includes('bd'),hand=dealt.filter(t=>t!=='bd'),players=numbers(f,6).length;
      requireValue([3,4].includes(players) && [13,14].includes(dealt.length) && hand.length+Number(wild)===dealt.length && hand.every(t=>tilePattern.test(t)));
      const handKey=roundKey(f),dealer=first(f,2)||0,wind=first(f,1)||0,honba=first(f,3)||0;
      if(previousOpening!==handKey&&!wind&&!dealer&&!honba || matchSeat?.players!==players)matchSeat=null;
      previousOpening=handKey;
      round={hand, wild,players, step, key:handKey,number:++roundNumber, melds:0, visible:[], seat:dealt.length===14?dealer:restoreSeat??matchSeat?.seat??null, riichi:false,
        indicators:tiles(f,14), dealer:first(f,2)||0, wind:first(f,1)||0, honba:first(f,3)||0, sticks:first(f,8)||0,
        scores:numbers(f,6).map(v=>v|0), wall:first(f,13)??(players===3?54:69),
        rivers:Array.from({length:players},()=>[]), threats:[], groups:[],
        openCounts:Array(players).fill(0),tableMelds:Array.from({length:players},()=>[]),kitaCounts:Array(players).fill(0),
        outSeats:[],starPool:[],starHeld:Array.from({length:players},()=>[]),exchangeOutside:[],
        openTiles:Array.from({length:players},()=>[]),openMeld:Array(players).fill(0),burstState:Array.from({length:players},()=>[0,false]),secretOwn:[],pendingDark:null,transfers:[],
        reachBets:Array(players).fill(0),beforeReach:Array(players).fill(null),doubleSeats:[],afterKanSeat:null,drawCounts:Array(players).fill(0),
        lastDraw:dealt.length===14 && tilePattern.test(dealt[13])?dealt[13]:null};
      if(!round.indicators.length) round.indicators=tiles(f,5);
      if(players===4 && f.has(26)){
        const coefficients=numbers(fields(first(f,26)),1);
        if(coefficients.length===4&&coefficients.every(n=>n>=1&&n<=4))round.mode='comeback';
      }
      if(wild)round.mode='wild';
      if(round.seat!==null)matchSeat={players,seat:round.seat};
      for(const msg of f.get(15)||[]){
        const open=fields(msg),who=first(open,1)??0,faces=tiles(open,2),counts=numbers(open,3);
        requireValue(who<players);
        round.openTiles[who]=faces.flatMap((t,i)=>Array(counts.length===faces.length?Math.min(4,counts[i]):1).fill(t));
        requireValue(round.openTiles[who].length<=14);
      }
      round.shown=round.openTiles.some(h=>h.length>0);
    } else {
      if(!round) return;
      if(step===round.step) return;
      requireValue(step===round.step+1);
      round.step=step;
    }
    const seat=first(f,1)||0;
    const fieldCard=name==='ActionNewRound'?first(f,18):name==='ActionNewCard'?first(f,1):0;
    if(fieldCard){round.mode='arcana';const old=round.spellCode||0;
      round.spellCode=[1,100,10000].reduce((n,k)=>n+(Math.floor(fieldCard/k)%100||Math.floor(old/k)%100)*k,0);}
    const burstField={ActionDealTile:12,ActionDiscardTile:26,ActionChiPengGang:14}[name];
    if(burstField&&f.has(burstField)){
      const info=fields(first(f,burstField)),who=first(info,1)??0;requireValue(who<4);
      round.burstState[who]=[Math.min(6,first(info,2)||0),!!first(info,3)];round.mode='burst';
    }
    const dragonField={ActionNewRound:16,ActionDealTile:10,ActionDiscardTile:11,ActionChiPengGang:10,ActionAnGangAddGang:9}[name];
    if(round.players===4 && dragonField && f.has(dragonField)){
      const mark=first(fields(first(f,dragonField)),1)??0;
      requireValue(Number.isInteger(mark)&&mark>=0&&mark<4);round.mode='dragon';round.dragonSeat=mark;
    }
    const operationField={ActionNewRound:7,ActionDealTile:4,ActionDiscardTile:4,ActionFillAwaitingTiles:3,ActionChangeTile:8,
      ActionChiPengGang:6,ActionAnGangAddGang:4,ActionBaBei:4,ActionSelectGap:4,ActionRevealTile:7,
      ActionUnveilTile:4,ActionLockTile:5,ActionTake:4}[name];
    const midWin=name==='ActionHuleXueZhanMid';
    const gangResult=name==='ActionGangResult'||name==='ActionGangResultEnd';
    if(!operationField && !midWin && !gangResult && name!=='ActionNewCard' && name!=='ActionSubmit') {
      stop(['ActionHule','ActionHuleXueZhanEnd','ActionNoTile','ActionLiuJu'].includes(name) ?
        '本局结束' : '暂不支持此事件，等待游戏同步',publish);
      return;
    }
    const op=operationField&&first(f,operationField);
    let choices=[], blocked=[], calls=[], selfKans=[], reachTiles=[],exchangeOffer=false,discardMenuKnown=true;
    const clock={start,budget:0};
    function ownSeat(s) {
      requireValue(s>=0 && s<round.players && (round.seat===null || round.seat===s));
      round.seat=s;matchSeat={players:round.players,seat:s};
    }
    if(op) {
      const o=fields(op);
      ownSeat(operationSeat(name,f,o,round.wild));
      const baseMs=first(o,5)||0,bankMs=first(o,4)||0;
      clock.budget=baseMs+bankMs;
      if(baseMs>0)Object.assign(clock,{baseMs,bankMs});
      for(const entry of o.get(2)||[]) {
        const choice=fields(entry), type=first(choice,1);
        choices.push(type);
        if(name==='ActionNewRound' && (type===12 || tiles(choice,3).length===3))exchangeOffer=true;
        if(type===7) reachTiles=strings(choice,2).flatMap(c=>c.split('|')).filter(t=>tilePattern.test(t));
        if([2,3,5].includes(type) && (type!==2 || round.players===4))calls.push({type, combinations:strings(choice,2)});
        if(type===4 || type===6) selfKans.push({type, combinations:strings(choice,2)});
        if(type===1) {
          for(const value of strings(choice,2)) {
            for(const tile of value.split('|')){
              // The fixed joker is already excluded from round.hand. The
              // post-meld discard restriction may name it alongside kuikae.
              if(round.wild&&tile==='bd')continue;
              if(tilePattern.test(tile)){blocked.push(tile);continue;}
              requireValue(round.wild);
              // Preserve the confirmed public meld and the following steps
              // even when this particular discard menu cannot be verified.
              discardMenuKnown=false;
            }
          }
        }
      }
    }
    if(exchangeOffer)round.exchangeGame=true;
    if(name==='ActionSelectGap'){
      const gaps=numbers(f,1);requireValue(gaps.length===4&&gaps.every(x=>x>=0&&x<3));
      round.gaps=gaps.map(i=>'pms'[i]);round.mode='blood';
    }else if(gangResult){
      round.mode='blood';
      const raw=first(f,1);
      if(raw){const g=fields(raw),balances=numbers(g,3);if(balances.length===4)round.scores=balances.map(v=>v|0);
        if(g.has(4)){stop('本局结束',publish);return;}}
    }else if(name==='ActionTake'){
      round.mode='vulture';round.transfers=[];
      for(const msg of f.get(1)||[]){
        const x=fields(msg),to=first(x,1)??0,from=first(x,2)??0,n=first(x,3)??0,faces=tiles(x,4);
        requireValue(to<4&&from<4&&to!==from&&n<=3&&(faces.length===n||!faces.length&&from!==round.seat&&to!==round.seat));
        round.transfers.push({to,from,n,faces});
        if(from===round.seat)faces.forEach(remove);
        if(to===round.seat)round.hand.push(...faces);
      }
    }else if(name==='ActionSubmit'){
      round.mode='vulture';
      for(const msg of f.get(1)||[]){
        const x=fields(msg),to=first(x,1)??0,targets=round.transfers.filter(t=>t.to===to);
        const returned=x.get(2)||[];
        for(let i=0;i<returned.length;i++){
          const group=fields(returned[i]);
          const from=returned.length===4?i:targets[i]?.from;
          // Returned faces are private: only consume our own incoming/outgoing tiles.
          if(to!==round.seat&&from!==round.seat)continue;
          const faces=tiles(group,2);requireValue(faces.length===(first(group,1)||0));
          if(to===round.seat)faces.forEach(remove);
          if(from===round.seat)round.hand.push(...faces);
        }
      }
      round.transfers=[];round.lastDraw=null;
    }else if(name==='ActionRevealTile'||name==='ActionUnveilTile'||name==='ActionLockTile'){
      round.mode='night';
      const reveal=name==='ActionRevealTile',lock=name==='ActionLockTile',scores=numbers(f,reveal?5:2);
      if(scores.length===4)round.scores=scores.map(v=>v|0);
      if(f.has(reveal?6:3))round.sticks=first(f,reveal?6:3);
      if(reveal){
        round.pendingDark={seat,reach:!!(first(f,2)||first(f,3))};
        if(seat===round.seat){const own=tiles(f,9)[0];requireValue(own);remove(own);round.secretOwn.push(own);round.lastDraw=null;}
        if(round.pendingDark.reach){if(seat===round.seat)round.riichi=true;else if(!round.threats.includes(seat))round.threats.push(seat);}
      }
      if(lock){
        const opened=(first(f,9)??0)===0;
        if(opened){const t=tiles(f,4)[0];requireValue(t);
          if(seat===round.seat)removeKnown(round.secretOwn,t);
          round.visible.push(t);round.rivers[seat].push(t);}
        round.pendingDark=null;
      }
    }else if(name==='ActionChangeTile'){
      const outgoing=tiles(f,3),incoming=tiles(f,1);requireValue(outgoing.length===3 && incoming.length===3);
      outgoing.forEach(remove);round.hand.push(...incoming);round.exchangeOutside=outgoing;
      round.lastDraw=null;round.exchangeGame=true;
      if(f.has(5))round.indicators=tiles(f,5);
      if(op&&choices.length&&choices.every(t=>t>11))round.mode='blood';
    }else if(midWin){
      const scores=numbers(f,5);
      requireValue(scores.length===4);round.scores=scores.map(v=>v|0);
      for(const raw of f.get(1)||[]){
        const won=first(fields(raw),1)??0;requireValue(won>=0&&won<4);
        if(!round.outSeats.includes(won))round.outSeats.push(won);
      }
      round.threats=round.threats.filter(i=>!round.outSeats.includes(i));round.sticks=0;
    }else if(name==='ActionFillAwaitingTiles'){
      const table=tiles(f,1);requireValue(table.length>=1&&table.length<=3);
      round.mode='stars';round.starPool=table;
      if(f.has(2))round.wall=first(f,2);
    }else if(name==='ActionDealTile') {
      requireValue(seat<round.players);round.drawCounts[seat]++;
      if(f.has(3)) round.wall=first(f,3);
      const draw=tiles(f,2)[0];
      if(round.mode==='stars' && round.starPool.length){
        const index=first(f,11)??0,slot=round.starPool[index];
        const picked=draw||slot;
        requireValue(picked && round.starPool.includes(picked) && seat<round.players);
        removeKnown(round.starPool,picked);
        if(seat===round.seat){round.hand.push(picked);round.lastDraw=picked;}
        else round.starHeld[seat].push(picked);
      }else if(draw&&round.shown&&round.seat!==seat&&first(f,9)>0){
        round.openTiles[seat].push(draw);
      }else if(draw){ownSeat(seat);round.hand.push(draw);round.lastDraw=draw;if(round.shown&&first(f,9)>0)round.openTiles[seat].push(draw);}
      else requireValue(seat!==round.seat);
    } else if(name==='ActionDiscardTile') {
      const t=tiles(f,2)[0]; requireValue(t);
      if(seat===round.seat) {remove(t);round.lastDraw=null;}
      else {removeKnown(round.starHeld[seat],t);removeKnown(round.exchangeOutside,t);}
      if(round.shown && first(f,10)>0)removeKnown(round.openTiles[seat],t);
      round.visible.push(t);
      requireValue(seat<round.players);
      round.rivers[seat].push(t);
      if(first(f,3)||first(f,9)) {
        round.beforeReach[seat]=round.scores[seat];
        if(first(f,9))round.doubleSeats.push(seat);
        if(first(f,27)>0)round.mode='stake';
        if(seat===round.seat) round.riichi=true;
        else if(!round.threats.includes(seat)) round.threats.push(seat);
      }
    } else if(name==='ActionChiPengGang') {
      const called=tiles(f,3), from=numbers(f,4);
      requireValue([3,4].includes(called.length) && from.length===called.length);
      for(let i=0;i<called.length;i++) if(from[i]===seat) {
        if(seat===round.seat) remove(called[i]);
        else {removeKnown(round.starHeld[seat],called[i]);removeKnown(round.exchangeOutside,called[i]);}
        round.visible.push(called[i]);
        if(round.shown && (numbers(f,9)[i]>0 || round.mode==='opened')){
          if(round.openTiles[seat].includes(called[i]))round.openMeld[seat]++;
          removeKnown(round.openTiles[seat],called[i]);
        }
      }
      round.openCounts[seat]++;
      round.afterKanSeat=called.length===4?seat:null;
      round.tableMelds[seat].push({tiles:called.slice(),closed:false});
      if(seat===round.seat) {
        round.lastDraw=null;
        round.melds++;
        round.groups.push({tiles:called, closed:false});
      }
    } else if(name==='ActionAnGangAddGang') {
      const t=tiles(f,3)[0], type=first(f,2);
      requireValue(t && [2,3].includes(type));
      round.afterKanSeat=seat;
      if(type===3)round.tableMelds[seat].push({tiles:Array(4).fill(t),closed:true});
      else {
        const p=round.tableMelds[seat].find(g=>g.tiles.length===3 && g.tiles.every(x=>x.replace('0','5')===t.replace('0','5')));
        if(p)p.tiles.push(t);
      }
      if(type===3 && seat===round.seat) {
        const base=t.replace('0','5');
        const group=round.hand.filter(x=>x.replace('0','5')===base);
        requireValue(group.length===4);
        group.forEach(remove);
        round.melds++;
        round.groups.push({tiles:group,closed:true});
      } else if(type===2 && seat===round.seat) {
        remove(t);
        const group=round.groups.find(g=>g.tiles.length===3 &&
          g.tiles.every(x=>x.replace('0','5')===t.replace('0','5')));
        requireValue(group);
        group.tiles.push(t);
      }
      round.visible.push(...Array(type===3 ? 4 : 1).fill(t));
      if(round.shown)for(const face of round.openTiles[seat].slice()){
        if(face.replace('0','5')!==t.replace('0','5'))continue;
        removeKnown(round.openTiles[seat],face);round.openMeld[seat]++;if(type!==3)break;
      }
      if(seat!==round.seat)for(let i=0;i<(type===3?4:1);i++){
        removeKnown(round.starHeld[seat],t);removeKnown(round.exchangeOutside,t);
      }
    } else if(name==='ActionBaBei') {
      requireValue(round.players===3 && seat<round.players && round.kitaCounts.reduce((a,b)=>a+b,0)<4);
      if(seat===round.seat){remove('4z');round.lastDraw=null;}
      round.kitaCounts[seat]++;
      round.visible.push('4z');
    }
    const doraField={ActionDealTile:6,ActionDiscardTile:8,ActionAnGangAddGang:6,ActionBaBei:6}[name];
    if(doraField && f.has(doraField)) round.indicators=tiles(f,doraField);
    if(name==='ActionDealTile' || name==='ActionChiPengGang'||name==='ActionFillAwaitingTiles'||midWin){
      const accepted=first(f,midWin?9:name==='ActionFillAwaitingTiles'?4:5);
      if(accepted){
        const info=fields(accepted), declarer=first(info,1)||0;
        if(!first(info,4) && declarer<round.players){
          const balance=(first(info,2)||0)|0, paid=round.beforeReach[declarer]-balance;
          if(round.beforeReach[declarer]!=null && [1000,5000,10000].includes(paid)){
            round.reachBets[declarer]=paid;if(paid>1000)round.mode='stake';
          }
          if(!midWin)round.scores[declarer]=balance;
          if(info.has(3))round.sticks=first(info,3);
        }
      }
    }
    if(name==='ActionDiscardTile' || name==='ActionChiPengGang'){
      const isDiscard=name==='ActionDiscardTile', scores=numbers(f,isDiscard?13:11);
      if(scores.length===round.players)round.scores=scores.map(v=>v|0);
      if(f.has(isDiscard?14:12))round.sticks=first(f,isDiscard?14:12);
    }
    const furitenField={ActionDiscardTile:6,ActionChiPengGang:7,ActionDealTile:7,ActionLockTile:6,ActionRevealTile:10}[name];
    if(furitenField)round.furiten=!!first(f,furitenField);
    const canKita=round.players===3 && choices.includes(11) && round.hand.includes('4z');
    const state={hand:round.hand,melds:round.melds,groups:round.groups,visible:round.visible.concat(round.starHeld.flat(),round.exchangeOutside,round.secretOwn,
      round.openTiles.flatMap((h,i)=>i===round.seat?[]:h)),
      indicators:round.indicators,players:round.players,blocked,seat:round.seat,
      seatWind:(round.seat-round.dealer+round.players)%round.players,wind:round.wind,
      scores:round.scores,rivers:round.rivers,threats:round.threats,riichi:round.riichi,
      allowReach:choices.includes(7),reachTiles,selfKans,furiten:!!round.furiten,honba:round.honba,sticks:round.sticks,
      openCounts:round.openCounts,tableMelds:round.tableMelds,wall:round.wall,lastDraw:round.lastDraw,
      ...(round.players===3?{canKita,kitaCounts:round.kitaCounts}:{}),
      ...(round.mode?{tableMode:round.mode}:{}),...(Number.isInteger(round.dragonSeat)?{dragonSeat:round.dragonSeat}:{}),
      ...(round.mode==='stars'?{starPool:round.starPool.slice()}:{}),
      ...(round.shown?{openTiles:round.openTiles.map(h=>h.slice()),fateCounts:round.openTiles.map((h,i)=>h.length+round.openMeld[i])}:{}),
      ...(round.spellCode?{spellCode:round.spellCode}:{}),...(round.wild?{wild:true}:{}),
      ...(round.gaps?{gaps:round.gaps}:{}),...(round.mode==='burst'?{burstState:round.burstState.map(x=>x.slice())}:{}),
      ...(round.transfers.length?{returnGroups:round.transfers.filter(x=>x.to===round.seat).map(x=>[x.from,x.n])}:{}),
      ...(round.exchangeGame||round.outSeats.length?{outSeats:round.outSeats.slice(),exchangeGame:true}:{}),
      ...(round.mode==='stake'||round.riichi?{reachBet:round.reachBets[round.seat]||0,doubleReach:round.doubleSeats.includes(round.seat)}:{}),
      roundNumber:round.number,step,played:name==='ActionDiscardTile' && seat===round.seat?tiles(f,2)[0]:null};
    const tile=name==='ActionDiscardTile'?tiles(f,2)[0]:name==='ActionLockTile' && (first(f,9)??0)===0?tiles(f,4)[0]:name==='ActionBaBei'?'4z':null;
    if(choices.includes(8)||choices.includes(9)) {
      const ron=choices.includes(9);
      state.winFacts={payer:ron?seat:null,riichiDiscard:name==='ActionDiscardTile'&&!!(first(f,3)||first(f,9)),
        afterKanDiscard:name==='ActionDiscardTile'&&round.afterKanSeat===seat,
        beforeFirstDraw:ron&&state.seatWind!==0&&!round.drawCounts[state.seat]&&!round.tableMelds.some(g=>g.length),
        heaven:!ron&&state.seatWind===0&&name==='ActionNewRound',
        earth:!ron&&state.seatWind!==0&&round.drawCounts[state.seat]===1&&!state.rivers[state.seat].length&&!round.outSeats.length&&!round.tableMelds.some(g=>g.length),
        last:round.wall===0,kanDraw:!ron&&round.afterKanSeat===state.seat,robKan:ron&&name==='ActionAnGangAddGang'};
      if(name==='ActionDiscardTile')round.afterKanSeat=null;
      publish('win',{...clock,win:ron?'荣和':'自摸',tile:tile||(ron&&name==='ActionAnGangAddGang'?tiles(f,3)[0]:null),calls,selfKans,state}); return;
    }
    if(name==='ActionDiscardTile')round.afterKanSeat=null;
    if(round.outSeats.includes(round.seat)){publish('本小局已和，等待其他玩家',{state});return;}
    if(exchangeOffer){publish('exchange',{...clock,state:{...state,kind:'exchange'}});return;}
    if(name==='ActionFillAwaitingTiles'&&op&&choices.length){publish('star',{...clock,state:{...state,kind:'star'}});return;}
    const stage=name==='ActionChangeTile'&&op&&choices.length&&choices.every(t=>t>11)?'gap':
      name==='ActionTake'&&state.returnGroups?.length?'give':
      name==='ActionRevealTile'&&seat!==round.seat?'unveil':
      name==='ActionUnveilTile'&&round.pendingDark?.seat===round.seat?'lock':'';
    if(stage && op && choices.length){publish(stage,{...clock,state:{...state,kind:stage}});return;}
    if(tile && calls.length) {
      publish('call',{...clock,tile,calls,state:{...state,kind:'call',tile,calls}});
      return;
    }
    if((canKita || selfKans.length) && (round.riichi || !choices.includes(1))) {
      publish(canKita?'kita':'kan',{...clock,selfKans,state});return;
    }
    if(!choices.includes(1)||round.riichi) {
      publish(round.riichi?'已立直':'等待自己的出牌回合',{state}); return;
    }
    requireValue(round.hand.length+Number(round.wild)===14-3*round.melds);
    if(!discardMenuKnown){publish('本巡禁打牌待确认，请按牌桌选牌',{state});return;}
    publish('rank',{...clock,selfKans,reach:choices.includes(7),state:{...state,kind:'rank'}});
  }
  // Export an already completed four-player game opened in the official replay viewer.
  let replayLink=null, replayObjectUrl=null;
  function offerFinishedReplay(bytes) {
    try {
      const envelope=fields(bytes.subarray(3));
      const body=fields(first(envelope,2));
      const head=fields(first(body,3));
      const id=str(head,1);
      if(!/^[0-9a-f]{6}[-_][0-9a-f]{8}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{12}$/i.test(id) &&
         !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return;
      const result=fields(first(head,12)), players=(result.get(1)||[]).map(b=>fields(b));
      if(players.length!==4 || !(first(head,3)>0))return;
      const seats=(head.get(11)||[]).map(b=>fields(b)).map(p=>({seat:first(p,2)||0,name:str(p,3)||''}));
      const data=first(body,4),url=str(body,5)||'';
      if(!data?.length && !url)return;
      let encoded='';
      if(data?.length){
        if(!String(str(fields(data),1)).endsWith('.GameDetailRecords'))return;
        for(let i=0;i<data.length;i+=8192) encoded+=String.fromCharCode(...data.subarray(i,i+8192));
      }
      const record={format:'s42-majsoul-finished-v1',id,start:first(head,2),end:first(head,3),seats,
        scores:players.map(p=>({seat:first(p,1)||0,score:(first(p,2)||0)|0})),data:encoded?btoa(encoded):'',url:encoded?'':url};
      if(replayObjectUrl)URL.revokeObjectURL(replayObjectUrl);
      replayObjectUrl=URL.createObjectURL(new Blob([JSON.stringify(record)],{type:'application/json'}));
      if(!replayLink){
        replayLink=document.createElement('a');
        replayLink.textContent='导出这场四人牌谱';
        replayLink.style.cssText='position:fixed;bottom:12px;left:12px;z-index:2147483647;background:#153732;color:white;font:15px system-ui;padding:8px 12px;border-radius:5px';
        document.documentElement.append(replayLink);
      }
      replayLink.href=replayObjectUrl;replayLink.download='S42-'+id+'.json';
    } catch { /* Other responses have different schemas and are ignored. */ }
  }
  function selectSocket(socket){
    if(activeSocket && activeSocket!==socket)retired.add(activeSocket);
    if(suspended?.socket && suspended.socket!==socket)retired.add(suspended.socket);
    activeSocket=socket;
  }
  // Keep only the player's own tiles, public moves, choices, and score changes.
  function journalEntry(entry,f,r,output){
    if(!r)return null;
    const seat=first(f,1)||0,kind=entry.name;
    const signed=n=>numbers(f,n).map(x=>x|0);
    let move,finalScores=null,finished=false;
    if(kind==='ActionNewRound'){
      move={type:'start',hand:r.hand.slice(),scores:r.scores.slice(),sticks:r.sticks,indicators:r.indicators.slice()};
    }else if(kind==='ActionDealTile')move={type:'draw',seat,tile:seat===r.seat?tiles(f,2)[0]||r.lastDraw:null};
    else if(kind==='ActionDiscardTile')move={type:'discard',seat,tile:tiles(f,2)[0],drawn:!!first(f,5),reach:!!(first(f,3)||first(f,9))};
    else if(kind==='ActionChiPengGang')move={type:['chi','pon','daiminkan'][first(f,2)||0],seat,tiles:tiles(f,3),from:numbers(f,4)};
    else if(kind==='ActionAnGangAddGang'){
      const type=first(f,2)===3?'ankan':'kakan',tile=tiles(f,3)[0];
      const group=r.tableMelds[seat].find(g=>g.tiles.length===4 && g.tiles[0].replace('0','5')===tile.replace('0','5'));
      move={type,seat,tile,tiles:(seat===r.seat?r.groups.find(g=>g.tiles.length===4 && g.tiles[0].replace('0','5')===tile.replace('0','5')):group)?.tiles.slice()||[]};
    }else if(kind==='ActionBaBei')move={type:'kita',seat};
    else if(kind==='ActionFillAwaitingTiles')move={type:'pool',tiles:r.starPool.slice()};
    else if(kind==='ActionChangeTile')move={type:'exchange',incoming:tiles(f,1),outgoing:tiles(f,3)};
    else if(kind==='ActionSelectGap')move={type:'gap',suits:r.gaps};
    else if(kind==='ActionNewCard')move={type:'spell',code:r.spellCode};
    else if(kind==='ActionTake'||kind==='ActionSubmit')move={type:kind==='ActionTake'?'take':'return',ownHand:r.hand.slice()};
    else if(kind==='ActionRevealTile'||kind==='ActionUnveilTile'||kind==='ActionLockTile'){
      const open=kind==='ActionLockTile'&&(first(f,9)??0)===0;
      move={type:open?'discard':kind==='ActionRevealTile'?'hidden_discard':kind==='ActionUnveilTile'?'unveil':'lock',seat};
      if(open)Object.assign(move,{tile:tiles(f,4)[0],drawn:false,reach:false});
      if(kind==='ActionRevealTile')move.reach=!!(first(f,2)||first(f,3));
    }else if(kind==='ActionHuleXueZhanMid'||kind==='ActionHuleXueZhanEnd'){
      move={type:kind.endsWith('Mid')?'partial_win':'win',scores:signed(kind.endsWith('Mid')?5:4),delta:signed(3),
        winners:(f.get(1)||[]).map(x=>{const h=fields(x);return {seat:first(h,1)??0,tsumo:!!first(h,6)}})};
      if(kind.endsWith('End')&&f.has(6)){finalScores=numbers(fields(first(f,6)),1).map(n=>n|0);finished=finalScores.length===r.players;}
    }else if(kind==='ActionGangResult'||kind==='ActionGangResultEnd'){
      const g=fields(first(f,1));move={type:'kan_score',scores:numbers(g,3).map(n=>n|0)};
      if(g.has(4)){finalScores=numbers(fields(first(g,4)),1).map(n=>n|0);finished=finalScores.length===r.players;}
    }
    else if(kind==='ActionHule'){
      move={type:'win',scores:signed(5),delta:signed(3),winners:(f.get(1)||[]).map(raw=>{
        const h=fields(raw);return {seat:first(h,4)||0,tsumo:!!first(h,5),han:first(h,11)||0,fu:first(h,13)||0};
      })};
    }else if(kind==='ActionLiuJu' || kind==='ActionNoTile'){
      move={type:'draw_end',delta:Array(r.players).fill(0)};
      if(kind==='ActionNoTile')for(const raw of f.get(3)||[]){
        const scores=fields(raw),delta=numbers(scores,3),old=numbers(scores,2);
        if(delta.length===r.players)delta.forEach((n,i)=>{move.delta[i]+=n|0;});
        if(old.length===r.players)move.old=old.map(n=>n|0);
      }
      if(move.old)move.scores=move.old.map((v,i)=>v+move.delta[i]);
    }else return null;
    if(kind==='ActionHule' || kind==='ActionLiuJu'){
      const end=first(f,kind==='ActionHule'?6:2);
      if(end instanceof Uint8Array){
        finalScores=numbers(fields(end),1).map(n=>n|0);
        finished=finalScores.length===r.players;
      }
    }else if(kind==='ActionNoTile' && first(f,4)){finished=true;finalScores=move.scores;}
    const record={step:entry.step,move,markers:r.indicators.slice()};
    if(r.mode)record.tableMode=r.mode;
    if(r.exchangeGame)record.exchangeGame=true;
    if(r.shown)record.shownGame=true;
    const detail=output.detail;
    if(['rank','call','win','kan','kita','exchange','star','gap','give','unveil','lock'].includes(output.status) && detail.state){
      const s=detail.state;
      record.decision={kind:output.status,hand:s.hand.slice(),scores:s.scores.slice(),wall:s.wall,
        threats:s.threats.slice(),turn:(s.rivers[s.seat]?.length||0)+1,reach:!!(detail.reach||s.allowReach),
        tile:detail.tile||null,calls:detail.calls||[],selfKans:detail.selfKans||[],win:detail.win||null};
      if(Number.isFinite(detail.baseMs))record.decision.clock={baseMs:detail.baseMs,bankMs:detail.bankMs};
      Object.assign(record.decision,{riichi:s.riichi,furiten:s.furiten,reachTiles:s.reachTiles.slice()});
      if(s.players===3)Object.assign(record.decision,{canKita:s.canKita,kitaCounts:s.kitaCounts.slice()});
      if(r.mode||r.exchangeGame||r.shown){
        // Replays retain exactly the facts the acting seat could use, including
        // public offers, never the private face of another seat's hidden discard.
        for(const key of ['tableMode','starPool','dragonSeat','outSeats','openTiles','fateCounts','gaps','burstState','spellCode','returnGroups','wild','reachBet','doubleReach','lastDraw','visible','rivers','tableMelds','blocked','sticks'])
          if(s[key]!==undefined)record.decision[key]=structuredClone(s[key]);
      }
    }
    const hand={key:r.key,wind:r.wind,dealer:r.dealer,honba:r.honba,players:r.players,seat:r.seat};
    return {hand,record,finish:finished?{scores:finalScores?.length===r.players?finalScores:null,order:null}:null};
  }
  function applyEntry(entry,start){
    let output=null;
    const prior=round,priorSeat=matchSeat,f=fields(entry.data);
    // A failed meld must leave the previous verified step available to a
    // reconnect, including when a later consumed tile cannot be reconciled.
    const stage=prior?.wild&&entry.name==='ActionChiPengGang';
    if(stage)round=structuredClone(prior);
    try{action(entry.name,entry.step,f,start,(status,detail={})=>{output={...entry,status,detail};});}
    catch(error){if(stage){round=prior;matchSeat=priorSeat;}throw error;}
    if(output)try{output.journal=journalEntry(entry,f,round||prior,output);}catch{}
    return output;
  }
  function sameEntry(a,b){
    return a.step===b.step && a.name===b.name && a.data.length===b.data.length && a.data.every((x,i)=>x===b.data[i]);
  }
  function sameSnapshot(snapshot,r){
    if(!snapshot || !r)return false;
    const players=snapshot.get(9)||[], hand=strings(snapshot,6).filter(t=>t!=='bd');
    return players.length===r.players && (first(snapshot,1)||0)===r.wind &&
      (first(snapshot,2)||0)===r.dealer && (first(snapshot,3)||0)===r.honba &&
      first(snapshot,5)===r.wall && hand.slice().sort().join()===r.hand.slice().sort().join() &&
      tiles(snapshot,7).join()===r.indicators.join() && players.every((p,i)=>{
        const publicSeat=fields(p);
        return ((first(publicSeat,1)||0)|0)===r.scores[i] && strings(publicSeat,4).join()===r.rivers[i].join();
      });
  }
  // Recognize the game's own incoming current-round history. Ordinary lobby
  // replies and completed replay downloads have different field types here.
  function readRestore(bytes){
    try{
      const outer=fields(bytes.subarray(3)),method=str(outer,1);
      const named=['.lq.FastTest.syncGame','.lq.FastTest.enterGame','.lq.ResSyncGame','.lq.ResEnterGame'].includes(method);
      if(method && !named)return null;
      const msg=fields(first(outer,2)),next=first(msg,3),ended=first(msg,2);
      if((msg.has(1) && first(fields(first(msg,1)),1)) || (ended!==undefined && ended!==0 && ended!==1))return null;
      if(named && ended===1)return {ended:true,entries:[]};
      if(!Number.isInteger(next) || !(first(msg,4) instanceof Uint8Array))return null;
      const restore=fields(first(msg,4)),records=restore.get(2)||[];
      const snapshot=restore.has(1)?fields(first(restore,1)):null;
      if(records.length>768 || (!records.length && !([3,4].includes(snapshot?.get(9)?.length) && snapshot.has(6))))return null;
      const entries=records.map(raw=>{
        const entry=fields(raw),name=str(entry,2),step=first(entry,1)??0,data=first(entry,3)??new Uint8Array();
        requireValue(/^Action[A-Z][a-zA-Z0-9]{0,60}$/.test(name) && Number.isInteger(step) && data instanceof Uint8Array);
        return {name,step,data};
      });
      return {entries,snapshot,ended:!!ended,next,passed:first(restore,3)||0};
    }catch{return null;}
  }
  function restoreRound(socket,sync,received){
    const prior=round && lastAction?{round,last:lastAction,socket:activeSocket}:suspended;
    if(sync.ended){
      if(prior)endedKey=prior.round.key;
      selectSocket(socket);suspended=lastAction=null;stop('本局结束');return;
    }
    let startIndex,output=null,verifyTail=false;
    const recovered=[];
    const previousRound=round,previousSeat=matchSeat,previousKey=previousOpening;
    try{
      let entries=sync.entries;
      if(!entries.length){
        requireValue(prior && sync.next===prior.last.step+1 && sameSnapshot(sync.snapshot,prior.round));
        entries=[prior.last];
      }
      const tail=entries.at(-1),opening=entries.findLastIndex(e=>e.name==='ActionNewRound');
      requireValue(tail && tail.step+1===sync.next);
      let key;
      if(opening>=0){
        const firstRound=fields(entries[opening].data),wild=strings(firstRound,4).includes('bd');
        key=roundKey(firstRound);
        if(key===endedKey || (prior?.round.key===key && tail.step<prior.last.step))return;
        // Operation menus in our own restore are addressed to the acting client.
        // Recover that seat before replaying any private return/exchange for it.
        for(const e of entries.slice(opening)){
          const opNum={ActionNewRound:7,ActionDealTile:4,ActionDiscardTile:4,ActionChangeTile:8,ActionSelectGap:4,ActionTake:4,ActionFillAwaitingTiles:3,ActionChiPengGang:6,ActionAnGangAddGang:4}[e.name];
          if(!opNum)continue;
          const data=fields(e.data),owned=first(data,opNum);
          if(owned){restoreSeat=operationSeat(e.name,data,fields(owned),wild);break;}
        }
        startIndex=opening;round=null;
      }else{
        // A partial history on a new connection needs an overlapping action
        // or a matching board snapshot. Step numbers repeat across games.
        requireValue(prior);
        if(tail.step<prior.last.step)return;
        const overlap=entries.findIndex(e=>e.step===prior.last.step);
        if(overlap>=0){
          requireValue(sameEntry(entries[overlap],prior.last));
          startIndex=overlap+1;
        }else{
          requireValue(entries[0].step===prior.last.step+1);
          if(socket!==prior.socket && !sameSnapshot(sync.snapshot,prior.round)){
            requireValue(sync.snapshot);verifyTail=true;
          }
          startIndex=0;
        }
        key=prior.round.key;round=structuredClone(prior.round);output=prior.last;
      }
      for(let i=startIndex;i<entries.length;i++){
        if(i!==opening)requireValue(round && entries[i].step===round.step+1);
        output=applyEntry(entries[i],received);
        requireValue(output && (round || i===entries.length-1));
        if(output.journal)recovered.push(output.journal);
      }
      requireValue(output && output.step===tail.step);
      if(verifyTail)requireValue(sameSnapshot(sync.snapshot,round));
      if(prior?.round.key===key && round)round.number=prior.round.number;
      if(round)round.restoredThrough=tail.step;
      const detail={...output.detail,resynced:true,receivedAt:received};
      if(detail.state)detail.state={...detail.state,roundNumber:round.number,played:null};
      if(Number.isFinite(detail.start)){
        // A repeat sync must never restart a locally observed window.
        const identical=prior?.round.key===key && prior.last.step===tail.step;
        const previousStart=identical?prior.last.detail.start:undefined;
        detail.start=Number.isFinite(previousStart)?previousStart:received;
        if(!Number.isFinite(previousStart) && sync.passed && detail.budget>0){
          // A restored offer has no local opening timestamp. Taking the
          // larger duration that fits the window avoids extending a known clock.
          const elapsed=sync.passed*1000<=detail.budget?sync.passed*1000:sync.passed;
          detail.start=received-elapsed;
          detail.restoredClock=true;
        }
      }
      selectSocket(socket);suspended=null;
      if(output.status==='本局结束')endedKey=key;
      lastAction=round?{...output,detail}:null;
      if(recovered.length)archive({rows:recovered});
      tell(output.status,detail);
    }catch{
      round=previousRound;matchSeat=previousSeat;previousOpening=previousKey;
      if(socket===activeSocket || !activeSocket)suspend('同步记录暂不完整，等待游戏同步');
    }finally{restoreSeat=null;}
  }
  function receive(socket, bytes, start) {
    if(retired.has(socket))return;
    if(bytes[0]===3 && bytes.length>=6 && bytes.length<=4194304){
      const sync=readRestore(bytes);
      if(sync)restoreRound(socket,sync,start);
      else offerFinishedReplay(bytes);
      return;
    }
    if(bytes.length<3 || bytes.length>1048576 || bytes[0]!==1) return;
    const outer=fields(bytes.subarray(1));
    const method=str(outer,1);
    if(method==='.lq.NotifyMatchGameStart'||method==='.lq.NotifyRoomGameStart'||method==='.lq.NotifyContestGameStart'){
      // Only the public queue number is needed. Other room-start metadata stays in the game.
      let mode=null;
      if(method==='.lq.NotifyMatchGameStart'){
        try{mode=first(fields(first(outer,2)),4);}catch{return;}
      }
      const format=[18,20,22,24,26].includes(mode)?'ranked-south':mode===32?'south':[17,19,21,23,25,31].includes(mode)?'east':'';
      document.dispatchEvent(new CustomEvent('local-riichi-match-format-v1',{detail:format}));return;
    }
    if(method==='.lq.NotifyGameEndResult' && socket===activeSocket){
      const handKey=round?.key||endedKey||suspended?.round.key;
      if(!handKey)return;
      const result=fields(first(fields(first(outer,2)),1));
      const players=(result.get(1)||[]).map(raw=>{const p=fields(raw);return {seat:first(p,1)||0,points:(first(p,3)||0)|0};});
      const n=players.length;
      if(![3,4].includes(n) || new Set(players.map(p=>p.seat)).size!==n || players.some(p=>p.seat<0 || p.seat>=n))return;
      const scores=Array(n);for(const p of players)scores[p.seat]=p.points;
      matchSeat=null;previousOpening=null;archive({settlement:{handKey,scores,order:players.map(p=>p.seat)}});return;
    }
    if(method!=='.lq.ActionPrototype') return;
    const wrapper=fields(first(outer,2)), name=str(wrapper,2);
    if(name==='ActionNewRound') selectSocket(socket);
    if(socket!==activeSocket) return;
    const data=first(wrapper,3)||new Uint8Array();
    const clear=Uint8Array.from(data,(b,i)=>b ^ (((data.length ^ 23)+i*5+keys[i%9]) & 255));
    const step=first(wrapper,1)||0;
    if(round && name!=='ActionNewRound' && step<=round.step)return;
    if(round && name==='ActionNewRound' && (step===round.step || step<=round.restoredThrough) &&
       round.key===roundKey(fields(clear)))return;
    if(name==='ActionNewRound'){suspended=null;endedKey=null;}
    const key=round?.key;
    const result=applyEntry({name,step,data:clear},start);
    if(!result)return;
    if(result.status==='本局结束')endedKey=key;
    lastAction=round?result:null;
    if(result.journal)archive({rows:[result.journal]});
    tell(result.status,result.detail);
  }
  function observe(socket) {
    let queue=Promise.resolve(), closed=false;
    socket.addEventListener('message',e=>{
      const start=performance.now();
      queue=queue.then(async()=>{
        if(closed) return;
        let data=e.data;
        if(data instanceof Blob) data=await data.arrayBuffer();
        if(!closed && data instanceof ArrayBuffer) receive(socket,new Uint8Array(data),start);
      }).catch(()=>{ if(socket===activeSocket) suspend('手牌不同步，等待游戏同步'); });
    });
    socket.addEventListener('close',()=>{
      closed=true;
      if(socket===activeSocket){
        if(round || suspended)suspend('连接已断开，等待游戏重连');
        activeSocket=null;
      }
    });
    return socket;
  }
  window.WebSocket=new Proxy(window.WebSocket,{
    construct(target,args,newTarget) { return observe(Reflect.construct(target,args,newTarget)); }
  });
})();
