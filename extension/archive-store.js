// The extension keeps a per-step journal. Only a match with a confirmed
// final settlement is exported. Replays and reconnects upsert the same steps.
(() => {
  const format='riichi-coach-game-v1';
  const folder='雀魂赛后复盘';
  let database=null, tail=Promise.resolve(),lastRetry=0;
  const enqueue=fn=>{const job=tail.then(fn);tail=job.catch(()=>{});return job;};
  const req=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
  function db(){
    if(!database){
      const open=indexedDB.open('riichi-coach-games',2);
      open.onupgradeneeded=event=>{
        const d=open.result;
        if(event.oldVersion===0){
          d.createObjectStore('sessions',{keyPath:'key'});
          const games=d.createObjectStore('games',{keyPath:'id'});games.createIndex('download','download');
          const rounds=d.createObjectStore('rounds',{keyPath:'key'});rounds.createIndex('game','game');
          const events=d.createObjectStore('events',{keyPath:['key','step']});events.createIndex('round','key');
        }
        const shown=d.createObjectStore('shown',{keyPath:['key','step']});shown.createIndex('round','key');
      };
      database=req(open).then(d=>{d.onversionchange=()=>{d.close();database=null;};return d;}).catch(e=>{database=null;throw e;});
    }
    return database;
  }
  async function transaction(names,mode,fn){
    const tx=(await db()).transaction(names,mode);
    const done=new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(tx.error||Error('archive aborted'));});
    const stores=Object.fromEntries(names.map(n=>[n,tx.objectStore(n)]));
    try{const result=await fn(stores);await done;return result;}
    catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
  }
  const hasSeat=(s,n)=>Number.isInteger(s) && s>=0 && s<n;
  const validScores=(a,n)=>Array.isArray(a) && a.length===n && a.every(x=>Number.isSafeInteger(x) && Math.abs(x)<=10000000);
  function setFinal(g,scores,order,official){
    if(!g || (!official && g.final?.official))return false;
    if(scores!==null && !validScores(scores,g.players))return false;
    if(order!==null && (!Array.isArray(order) || order.length!==g.players || new Set(order).size!==g.players || !order.every(x=>hasSeat(x,g.players))))return false;
    const final={scores,order,official};
    if(g.final && JSON.stringify(g.final)===JSON.stringify(final))return false;
    g.final=final;g.endedAt ||= Date.now();g.revision=(g.revision||0)+1;return true;
  }
  async function ingest(session,payload,tab){
    const ids=new Set();
    await transaction(['sessions','games','rounds','events'],'readwrite',async s=>{
      const remembered=await req(s.sessions.get(session));
      let current=remembered && await req(s.games.get(remembered.game));
      let hand=null,g=null;
      const rows=Array.isArray(payload.rows)?payload.rows:[];
      if(rows.length>768)throw Error('too many steps');
      for(const row of rows){
        const h=row.hand,r=row.record;
        if(!h||!r||typeof h.key!=='string'||h.key.length>1400||![3,4].includes(h.players) ||
           !Number.isInteger(r.step)||r.step<0||r.step>2048||!r.move?.type)throw Error('invalid game step');
        if(!hand || hand.key!==h.key){
          hand=await req(s.rounds.get(h.key));
          if(hand){
            g=await req(s.games.get(hand.game));
            if(!g.final && current?.id!==g.id){
              current=g;s.sessions.put({key:session,game:g.id});
            }
          }else{
            const first=h.wind===0 && h.dealer===0 && h.honba===0;
            if(!current || current.final || current.players!==h.players || first){
              current={id:crypto.randomUUID(),createdAt:Date.now(),players:h.players,seat:null,count:0,beganAtFirst:first,revision:0};
            }
            g=current;hand={key:h.key,game:g.id,index:g.count++,wind:h.wind,dealer:h.dealer,honba:h.honba};
            s.rounds.put(hand);s.sessions.put({key:session,game:g.id});
          }
        }
        if(g.final && !row.finish)continue;
        if(hasSeat(h.seat,g.players)){
          if(g.seat!==null && g.seat!==h.seat)throw Error('seat changed');
          g.seat=h.seat;
        }
        s.events.put({key:h.key,step:r.step,data:r});
        g.tabId=tab;
        if(row.finish && setFinal(g,row.finish.scores||null,null,false))ids.add(g.id);
        s.games.put(g);
      }
      const end=payload.settlement;
      if(end && typeof end.handKey==='string'){
        const rd=await req(s.rounds.get(end.handKey)),game=rd && await req(s.games.get(rd.game));
        if(game && setFinal(game,end.scores,end.order,true)){game.tabId=tab;s.games.put(game);ids.add(game.id);}
      }
    });
    return [...ids];
  }
  async function packet(id){
    return transaction(['games','rounds','events','shown'],'readonly',async s=>{
      const g=await req(s.games.get(id));
      if(!g?.final || g.saved===g.revision)return null;
      const rounds=(await req(s.rounds.index('game').getAll(id))).sort((a,b)=>a.index-b.index);
      const hands=[];
      for(const r of rounds){
        const events=(await req(s.events.index('round').getAll(r.key))).map(x=>x.data).sort((a,b)=>a.step-b.step);
        const byStep=new Map((await req(s.shown.index('round').getAll(r.key))).map(x=>[x.step,x]));
        for(const e of events){
          const entry=byStep.get(e.step);
          if(e.decision && entry)e.decision.display={first:entry.first,last:entry.last};
        }
        hands.push({wind:r.wind,dealer:r.dealer,honba:r.honba,events});
      }
      return {g,doc:{format,id:g.id,createdAt:g.createdAt,endedAt:g.endedAt,players:g.players,seat:g.seat,
        beganAtFirst:g.beganAtFirst,final:g.final,rounds:hands}};
    });
  }
  async function mark(id,fn){
    return transaction(['games'],'readwrite',async s=>{const g=await req(s.games.get(id));if(g){fn(g);s.games.put(g);}return g;});
  }
  async function reconcile(g,item){
    if(!item || item.state==='interrupted'){
      await mark(g.id,x=>{delete x.download;delete x.inFlight;});return false;
    }
    if(item.state==='complete'){
      const saved=await mark(g.id,x=>{x.saved=x.inFlight;delete x.download;delete x.inFlight;});
      if(saved && saved.saved===saved.revision && Number.isInteger(saved.tabId)){
        chrome.tabs.sendMessage(saved.tabId,{kind:'postgame-saved'}).catch(()=>{});
      }
      return saved?.saved===saved?.revision;
    }
    return true;
  }
  async function deliver(id){
    const item=await packet(id);if(!item)return;
    const {g,doc}=item;
    if(g.download!==undefined){
      const [old]=await chrome.downloads.search({id:g.download});
      if(await reconcile(g,old))return;
    }
    const json=JSON.stringify(doc);
    const download=await chrome.downloads.download({url:'data:application/json;charset=utf-8,'+encodeURIComponent(json),
      filename:folder+'/'+g.id+'.json',saveAs:false,conflictAction:'overwrite'});
    const saved=await mark(id,x=>{x.download=download;x.inFlight=g.revision;});
    const [now]=await chrome.downloads.search({id:download});
    if(now?.state==='complete')await reconcile(saved,now);
  }
  async function retry(){
    lastRetry=Date.now();
    const games=await transaction(['games'],'readonly',s=>req(s.games.getAll()));
    for(const g of games.filter(g=>g.final && g.saved!==g.revision))await deliver(g.id).catch(()=>{});
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(msg?.kind==='coach-visible'){
      const c=msg.cursor,v=msg.display;
      if(!sender.tab || !c || typeof c.key!=='string' || c.key.length>1400 || !Number.isInteger(c.step) || c.step<0 || c.step>2048 ||
         !v || !['cloud','s42','v1','rules'].includes(v.source) || !['pending','cloud','timeout','fallback','local','direct','reviewed'].includes(v.phase) ||
         typeof v.action!=='string' || !/^[a-z0-9 :>-]{1,64}$/.test(v.action) || !Number.isFinite(v.at))return;
      const model=x=>typeof x==='string' && /^[a-zA-Z0-9._:-]{1,100}$/.test(x)?x:null;
      const entry={source:v.source,phase:v.phase,action:v.action,at:v.at,elapsedMs:Math.max(0,Math.min(600000,Math.round(v.elapsedMs)||0)),
        requestedModel:model(v.requestedModel),reportedModel:model(v.reportedModel),reason:model(v.reason)};
      if(v.phase==='reviewed'){
        const review=v.cloudReview;
        if(v.source!=='s42'||v.reason!=='protect_lead'||!review||typeof review.action!=='string'||
           !/^(discard|riichi) (?:[0-9][mps]|[1-7]z)$/.test(review.action))return;
        entry.cloudReview={action:review.action,requestedModel:model(review.requested),reportedModel:model(review.reported),
          ms:Math.max(0,Math.min(600000,Math.round(review.ms)||0))};
      }
      const prior=v.prior;
      if(prior&&Number.isInteger(prior.step)&&prior.step>=0&&prior.step<c.step&&['draw','left','pon'].includes(prior.when)&&
         /^(?:[0-9][mps]|[1-7]z)$/.test(prior.tile)&&typeof prior.action==='string'&&/^[a-z0-9 ]{2,58}$/.test(prior.action)){
        entry.prior={step:prior.step,when:prior.when,tile:prior.tile,action:prior.action,model:model(prior.reported),effort:model(prior.effort),
          style:['balance','speed','value','defend'].includes(prior.style)?prior.style:null,covered:prior.covered===true};
        entry.aheadAgreed=v.aheadAgreed===true&&entry.source==='s42'&&!!entry.prior.model&&entry.prior.action===entry.action;
      }
      if(['standard','other'].includes(v.eventRule)||coachEvents.special(v.eventRule))entry.eventRule=v.eventRule;
      if(v.eventRule==='dragon'&&Number.isInteger(v.dragonSeat)&&v.dragonSeat>=0&&v.dragonSeat<4)entry.dragonSeat=v.dragonSeat;
      if(v.eventRule==='arcana'&&Number.isInteger(v.spellCode)&&coachEvents.cards(v.spellCode).every(n=>n>=1&&n<=5))entry.spellCode=v.spellCode;
      if(v.source==='cloud'){
        if(['socket','http'].includes(v.transport))entry.transport=v.transport;
        if(['default','standard','fast','priority','ultrafast','flex'].includes(v.reportedTier))entry.reportedTier=v.reportedTier;
        for(const k of ['requestedEffort','reportedEffort'])if(Object.hasOwn(coachReasoning.levels,v[k]))entry[k]=v[k];
      }
      enqueue(()=>transaction(['shown'],'readwrite',async s=>{
        const prev=await req(s.shown.get([c.key,c.step]));
        if(!prev || entry.at>=prev.last.at)s.shown.put({key:c.key,step:c.step,first:prev?.first||entry,last:entry});
      })).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
    }
    if(msg?.kind!=='match-archive')return;
    if(!sender.tab || !/^[a-f0-9-]{36}$/.test(msg.session) || !msg.payload)return;
    enqueue(async()=>{
      for(const id of await ingest(msg.session,msg.payload,sender.tab.id))await deliver(id);
      if(Date.now()-lastRetry>60000)await retry();
    }).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
  });
  chrome.downloads?.onChanged.addListener(change=>{
    if(!change.state || change.state.current==='in_progress')return;
    enqueue(async()=>{
      const g=await transaction(['games'],'readonly',s=>req(s.games.index('download').get(change.id)));
      if(!g)return;
      const [item]=await chrome.downloads.search({id:change.id});
      const complete=await reconcile(g,item);
      if(!complete && item?.state==='complete')await deliver(g.id);
    }).catch(()=>{});
  });
  chrome.runtime.onStartup?.addListener(()=>{enqueue(retry).catch(()=>{});});
})();
