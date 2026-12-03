// Separate native pipes keep a slow cloud call from blocking local S42.
function coachNativePipe(host,onLost){
  let port=null,ready=false,retryAt=0,sequence=0,profile=null;
  const pending=new Map(),waiters=new Set();
  function notify(value){for(const done of [...waiters])done(value);waiters.clear();}
  function idle(){ready=false;profile=null;notify(false);for(const done of [...pending.values()])done(null);}
  function start(){
    if(port || Date.now()<retryAt || !chrome.runtime.connectNative)return;
    try{
      const current=chrome.runtime.connectNative(host);port=current;
      current.onMessage.addListener(m=>{
        if(current!==port)return;
        if(m?.ready===true){ready=true;profile=m.state||null;notify(true);return;}
        pending.get(m?.id)?.(m);
      });
      current.onDisconnect.addListener(()=>{
        void chrome.runtime.lastError;if(current!==port)return;
        const wasReady=ready;port=null;retryAt=Date.now()+(wasReady?1500:12000);idle();
        onLost?.();
      });
    }catch{port=null;retryAt=Date.now()+12000;idle();}
  }
  function warm(ms=3500){
    start();if(ready || !port)return Promise.resolve(ready);
    return new Promise(resolve=>{
      const done=v=>{clearTimeout(timer);waiters.delete(done);resolve(v);};
      const timer=setTimeout(()=>done(false),ms);waiters.add(done);
    });
  }
  function rpc(request,budget){
    start();if(!ready || !port || budget<15)return Promise.resolve(null);
    const id=++sequence;
    return new Promise(resolve=>{
      const done=value=>{clearTimeout(timer);pending.delete(id);resolve(value);};
      const timer=setTimeout(()=>done(null),budget);pending.set(id,done);
      try{port.postMessage({...request,id});}catch{done(null);}
    });
  }
  function close(){
    const old=port;port=null;retryAt=0;idle();old?.disconnect();
  }
  return {warm,rpc,close,get state(){return profile;},set state(s){profile=s;}};
}
const s42Pipe=coachNativePipe('org.riichicoach.desktop.s42');
const s42Native={warm:()=>s42Pipe.warm(7000),ask:(req,ms)=>s42Pipe.rpc(req,ms).then(m=>m?.choice||null)};
const modelTiles=[...tileTypes,'0m','0p','0s'];
const mjTile=t=>('ESWNPFC'.includes(t) && t.length===1?('ESWNPFC'.indexOf(t)+1)+'z':t.endsWith('r')?'0'+t[1]:t);
function modelOptions(s,items){
  if(eventTurns.custom(s))return items.map(c=>({key:c.key,event:true}));
  const options=[];
  for(const c of items){
    let code;
    if(c.type===1)code=modelTiles.indexOf(c.tile);
    else if(c.type===0)code=45;
    else if(c.type===2)code=38+c.used.filter(t=>+normal(t)[0]<Number(normal(s.tile)[0])).length;
    else if(c.type===3)code=41;
    else if(c.type===5)code=42;
    if(Number.isInteger(code) && code>=0)options.push({code,key:c.key,used:c.used});
    if(c.type===1 && s.allowReach && !c.metrics.open && c.metrics.distance===0 &&
       (!s.reachTiles?.length || s.reachTiles.includes(c.tile))){
      options.push({code:37,key:c.key,tileCode:code});
    }
  }
  if(s.kind==='rank'||s.kind==='kan'||s.kind==='kita')for(const offer of s.selfKans||[]){
    const tiles=new Set(offer.combinations.flatMap(c=>c.split('|')).filter(t=>modelTiles.includes(t)).map(normal));
    for(const t of tiles)options.push({code:42,key:'kan:'+offer.type+':'+t,tileCode:modelTiles.indexOf(t),type:offer.type});
  }
  if(s.kind==='kan')options.push({code:45,key:'skip-kan'});
  if(canExtractNorth(s)){
    options.push({key:'kita',kita:true});
    if(s.kind==='kita')options.push({code:45,key:'skip-kita'});
  }
  return options;
}
function verifiedPick(s,items,result,options){
  if(!result || !options.some(o=>o.key===result.key))return null;
  if(eventTurns.custom(s)){const eventPick=items.find(c=>c.key===result.key);return eventPick?{eventPick}:null;}
  const kan=options.find(o=>o.key===result.key && o.type);
  if(kan)return {selfKan:{type:kan.type,tile:modelTiles[kan.tileCode]}};
  if(result.key==='skip-kan')return {skipKan:true};
  if(result.key==='kita' && canExtractNorth(s))return {kita:true};
  if(result.key==='skip-kita')return {skipKita:true};
  let pick=items.find(c=>c.key===result.key);
  if(!pick)return null;
  if(result.origin){
    if(pick.type!==1 || !coachEvents.origins(s,pick.tile).includes(result.origin))return null;
    pick={...pick,origin:result.origin,ready:null};
  }
  if(result.reach && !options.some(o=>o.code===37 && o.key===pick.key))return null;
  if(pick.type===2||pick.type===3){
    const forbidden=kuikae(s.tile,pick.used,pick.type);
    const follow=(result.follow||[]).map(mjTile).find(t=>pick.hand.includes(t)&&!forbidden.includes(normal(t)));
    if(!follow)return null;
    if(follow!==pick.follow){
      pick={...pick,follow,ready:null,plans:null};
      pick.metrics=evaluate(afterMove(pick),pick.groups,s,knownCounts(s),follow);
    }
  }
  if(result.bet && (s.eventRule!=='stake'||!result.reach||!coachEvents.bets(s).includes(result.bet)))return null;
  if(result.hide && (s.eventRule!=='night'||pick.type!==1||s.scores[s.seat]<(result.reach?2000:1000)))return null;
  return {pick,reach:!!result.reach,bet:result.bet,hide:!!result.hide};
}
function passedAfterRiichi(history,players){
  const active=new Set(),safe=Array.from({length:players},()=>new Set());
  const rows=history.events;
  for(let i=0;i<rows.length;i++){
    const m=rows[i].move;
    if(m.type==='hidden_discard'&&m.reach){active.add(m.seat);continue;}
    // A discard at the tail can still be claimed. Only count resolved tiles.
    if(m.type!=='discard' || i===rows.length-1)continue;
    for(const seat of active)safe[seat].add(normal(m.tile));
    if(m.reach)active.add(m.seat);
  }
  return safe.map(set=>[...set]);
}
