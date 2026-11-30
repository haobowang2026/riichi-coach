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
  let lastAction=null, suspended=null, endedKey=null;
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
    return JSON.stringify([first(f,1)||0,first(f,2)||0,first(f,3)||0,numbers(f,6),tiles(f,4),str(f,19)||str(f,12)||'']);
  }
  function action(name, step, f, start, publish) {
    if(name==='ActionNewRound') {
      const hand=tiles(f,4), players=numbers(f,6).length;
      requireValue([3,4].includes(players) && [13,14].includes(hand.length));
      round={hand, players, step, key:roundKey(f),number:++roundNumber, melds:0, visible:[], seat:hand.length===14?(first(f,2)||0):null, riichi:false,
        indicators:tiles(f,14), dealer:first(f,2)||0, wind:first(f,1)||0, honba:first(f,3)||0, sticks:first(f,8)||0,
        scores:numbers(f,6).map(v=>v|0), wall:first(f,13)??(players===3?54:69),
        rivers:Array.from({length:players},()=>[]), threats:[], groups:[],
        openCounts:Array(players).fill(0),tableMelds:Array.from({length:players},()=>[]),kitaCounts:Array(players).fill(0),
        lastDraw:hand.length===14?hand[13]:null};
      if(!round.indicators.length) round.indicators=tiles(f,5);
    } else {
      if(!round) return;
      if(step===round.step) return;
      requireValue(step===round.step+1);
      round.step=step;
    }
    const seat=first(f,1)||0;
    const operationField={ActionNewRound:7,ActionDealTile:4,ActionDiscardTile:4,
      ActionChiPengGang:6,ActionAnGangAddGang:4,ActionBaBei:4}[name];
    if(!operationField) {
      stop(['ActionHule','ActionNoTile','ActionLiuJu'].includes(name) ?
        '本局结束' : '暂不支持此事件，等待游戏同步',publish);
      return;
    }
    const op=first(f,operationField);
    let choices=[], blocked=[], calls=[], selfKans=[], reachTiles=[];
    const clock={start,budget:0};
    function ownSeat(s) {
      requireValue(s>=0 && s<round.players && (round.seat===null || round.seat===s));
      round.seat=s;
    }
    if(op) {
      const o=fields(op);
      ownSeat(first(o,1)||0);
      const baseMs=first(o,5)||0,bankMs=first(o,4)||0;
      clock.budget=baseMs+bankMs;
      if(baseMs>0)Object.assign(clock,{baseMs,bankMs});
      for(const entry of o.get(2)||[]) {
        const choice=fields(entry), type=first(choice,1);
        choices.push(type);
        if(type===7) reachTiles=strings(choice,2).flatMap(c=>c.split('|')).filter(t=>tilePattern.test(t));
        if([2,3,5].includes(type) && (type!==2 || round.players===4))calls.push({type, combinations:strings(choice,2)});
        if(type===4 || type===6) selfKans.push({type, combinations:strings(choice,2)});
        if(type===1) {
          for(const value of strings(choice,2)) {
            const parts=value.split('|');
            requireValue(parts.every(t=>tilePattern.test(t)));
            blocked.push(...parts);
          }
        }
      }
    }
    if(name==='ActionDealTile') {
      if(f.has(3)) round.wall=first(f,3);
      const draw=tiles(f,2)[0];
      if(draw) { ownSeat(seat); round.hand.push(draw); round.lastDraw=draw; }
      else requireValue(seat!==round.seat);
    } else if(name==='ActionDiscardTile') {
      const t=tiles(f,2)[0]; requireValue(t);
      if(seat===round.seat) {remove(t);round.lastDraw=null;}
      round.visible.push(t);
      requireValue(seat<round.players);
      round.rivers[seat].push(t);
      if(first(f,3)||first(f,9)) {
        if(seat===round.seat) round.riichi=true;
        else if(!round.threats.includes(seat)) round.threats.push(seat);
      }
    } else if(name==='ActionChiPengGang') {
      const called=tiles(f,3), from=numbers(f,4);
      requireValue([3,4].includes(called.length) && from.length===called.length);
      for(let i=0;i<called.length;i++) if(from[i]===seat) {
        if(seat===round.seat) remove(called[i]);
        round.visible.push(called[i]);
      }
      round.openCounts[seat]++;
      round.tableMelds[seat].push({tiles:called.slice(),closed:false});
      if(seat===round.seat) {
        round.lastDraw=null;
        round.melds++;
        round.groups.push({tiles:called, closed:false});
      }
    } else if(name==='ActionAnGangAddGang') {
      const t=tiles(f,3)[0], type=first(f,2);
      requireValue(t && [2,3].includes(type));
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
    } else if(name==='ActionBaBei') {
      requireValue(round.players===3 && seat<round.players && round.kitaCounts.reduce((a,b)=>a+b,0)<4);
      if(seat===round.seat){remove('4z');round.lastDraw=null;}
      round.kitaCounts[seat]++;
      round.visible.push('4z');
    }
    const doraField={ActionDealTile:6,ActionDiscardTile:8,ActionAnGangAddGang:6,ActionBaBei:6}[name];
    if(doraField && f.has(doraField)) round.indicators=tiles(f,doraField);
    if(name==='ActionDealTile' || name==='ActionChiPengGang'){
      const accepted=first(f,5);
      if(accepted){
        const info=fields(accepted), declarer=first(info,1)||0;
        if(!first(info,4) && declarer<round.players){
          round.scores[declarer]=(first(info,2)||0)|0;
          if(info.has(3))round.sticks=first(info,3);
        }
      }
    }
    if(name==='ActionDiscardTile' || name==='ActionChiPengGang'){
      const isDiscard=name==='ActionDiscardTile', scores=numbers(f,isDiscard?13:11);
      if(scores.length===round.players)round.scores=scores.map(v=>v|0);
      if(f.has(isDiscard?14:12))round.sticks=first(f,isDiscard?14:12);
    }
    const furitenField={ActionDiscardTile:6,ActionChiPengGang:7,ActionDealTile:7}[name];
    if(furitenField)round.furiten=!!first(f,furitenField);
    const canKita=round.players===3 && choices.includes(11) && round.hand.includes('4z');
    const state={hand:round.hand,melds:round.melds,groups:round.groups,visible:round.visible,
      indicators:round.indicators,players:round.players,blocked,seat:round.seat,
      seatWind:(round.seat-round.dealer+round.players)%round.players,wind:round.wind,
      scores:round.scores,rivers:round.rivers,threats:round.threats,riichi:round.riichi,
      allowReach:choices.includes(7),reachTiles,selfKans,furiten:!!round.furiten,honba:round.honba,sticks:round.sticks,
      openCounts:round.openCounts,tableMelds:round.tableMelds,wall:round.wall,lastDraw:round.lastDraw,
      ...(round.players===3?{canKita,kitaCounts:round.kitaCounts}:{}),
      roundNumber:round.number,step,played:name==='ActionDiscardTile' && seat===round.seat?tiles(f,2)[0]:null};
    const tile=name==='ActionDiscardTile'?tiles(f,2)[0]:name==='ActionBaBei'?'4z':null;
    if(choices.includes(8)||choices.includes(9)) {
      publish('win',{...clock,win:choices.includes(9)?'荣和':'自摸',tile,calls,selfKans,state}); return;
    }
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
    requireValue(round.hand.length===14-3*round.melds);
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
    }else if(kind==='ActionDealTile')move={type:'draw',seat,tile:tiles(f,2)[0]||null};
    else if(kind==='ActionDiscardTile')move={type:'discard',seat,tile:tiles(f,2)[0],drawn:!!first(f,5),reach:!!(first(f,3)||first(f,9))};
    else if(kind==='ActionChiPengGang')move={type:['chi','pon','daiminkan'][first(f,2)||0],seat,tiles:tiles(f,3),from:numbers(f,4)};
    else if(kind==='ActionAnGangAddGang'){
      const type=first(f,2)===3?'ankan':'kakan',tile=tiles(f,3)[0];
      const group=r.tableMelds[seat].find(g=>g.tiles.length===4 && g.tiles[0].replace('0','5')===tile.replace('0','5'));
      move={type,seat,tile,tiles:(seat===r.seat?r.groups.find(g=>g.tiles.length===4 && g.tiles[0].replace('0','5')===tile.replace('0','5')):group)?.tiles.slice()||[]};
    }else if(kind==='ActionBaBei')move={type:'kita',seat};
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
    const detail=output.detail;
    if(['rank','call','win','kan','kita'].includes(output.status) && detail.state){
      const s=detail.state;
      record.decision={kind:output.status,hand:s.hand.slice(),scores:s.scores.slice(),wall:s.wall,
        threats:s.threats.slice(),turn:(s.rivers[s.seat]?.length||0)+1,reach:!!(detail.reach||s.allowReach),
        tile:detail.tile||null,calls:detail.calls||[],selfKans:detail.selfKans||[],win:detail.win||null};
      if(Number.isFinite(detail.baseMs))record.decision.clock={baseMs:detail.baseMs,bankMs:detail.bankMs};
      if(s.players===3)Object.assign(record.decision,{canKita:s.canKita,kitaCounts:s.kitaCounts.slice(),
        riichi:s.riichi,furiten:s.furiten,reachTiles:s.reachTiles.slice()});
    }
    const hand={key:r.key,wind:r.wind,dealer:r.dealer,honba:r.honba,players:r.players,seat:r.seat};
    return {hand,record,finish:finished?{scores:finalScores?.length===r.players?finalScores:null,order:null}:null};
  }
  function applyEntry(entry,start){
    let output=null;
    const prior=round,f=fields(entry.data);
    action(entry.name,entry.step,f,start,(status,detail={})=>{output={...entry,status,detail};});
    if(output)try{output.journal=journalEntry(entry,f,round||prior,output);}catch{}
    return output;
  }
  function sameEntry(a,b){
    return a.step===b.step && a.name===b.name && a.data.length===b.data.length && a.data.every((x,i)=>x===b.data[i]);
  }
  function sameSnapshot(snapshot,r){
    if(!snapshot || !r)return false;
    const players=snapshot.get(9)||[], hand=tiles(snapshot,6);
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
    const previousRound=round;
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
        key=roundKey(fields(entries[opening].data));
        if(key===endedKey || (prior?.round.key===key && tail.step<prior.last.step))return;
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
      round=previousRound;
      if(socket===activeSocket || !activeSocket)suspend('同步记录暂不完整，等待游戏同步');
    }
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
    if(method==='.lq.NotifyGameEndResult' && socket===activeSocket){
      const handKey=round?.key||endedKey||suspended?.round.key;
      if(!handKey)return;
      const result=fields(first(fields(first(outer,2)),1));
      const players=(result.get(1)||[]).map(raw=>{const p=fields(raw);return {seat:first(p,1)||0,points:(first(p,3)||0)|0};});
      const n=players.length;
      if(![3,4].includes(n) || new Set(players.map(p=>p.seat)).size!==n || players.some(p=>p.seat<0 || p.seat>=n))return;
      const scores=Array(n);for(const p of players)scores[p.seat]=p.points;
      archive({settlement:{handKey,scores,order:players.map(p=>p.seat)}});return;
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
