const coachJournal=(() => {
  const key='riichi-coach-tab-v1';
  let round=null,cursor=null;
  const steps=new Map();
  const ruleKey='riichi-coach-match-rule-v1';
  const formatKey='riichi-coach-next-format-v1';
  const formatOf=rule=>rule==='sanma-south'?'south':rule==='sanma-east'?'east':null;
  function validRule(rule,players){
    return ['standard','other'].includes(rule)||!!formatOf(rule)&&(!players||players===3)||
      (players?coachEvents.allowed(rule,players):coachEvents.special(rule));
  }
  let chosen=null,lastHand=null,openingMarkers=null,needsVariant=false;
  let nextFormat=null;
  try{
    const v=JSON.parse(sessionStorage.getItem(ruleKey));
    if(v && validRule(v.rule) && (v.hand===null||typeof v.hand==='string'))chosen=v;
    nextFormat=JSON.parse(sessionStorage.getItem(formatKey));
  }catch{}
  document.addEventListener('local-riichi-match-format-v1',e=>{
    if(!['','east','south','ranked-south'].includes(e.detail))return;
    const rankedRedFives=e.detail==='ranked-south';
    nextFormat={format:rankedRedFives?'south':e.detail,rankedRedFives,at:Date.now()};
    try{sessionStorage.setItem(formatKey,JSON.stringify(nextFormat));}catch{}
  });
  function saveChoice(){try{if(chosen)sessionStorage.setItem(ruleKey,JSON.stringify(chosen));else sessionStorage.removeItem(ruleKey);}catch{}}
  function selectRule(rule){
    if(!validRule(rule,lastHand?.players))return false;
    if(chosen?.rule===rule)return true;
    chosen={rule,hand:lastHand?.key||null};saveChoice();return true;
  }
  function bindHand(h,r){
    if(!h || !r?.move)return;
    if(h.key!==lastHand?.key){
      if(chosen?.hand && chosen.hand!==h.key &&
         (!lastHand || h.wind===0 && h.dealer===0 && h.honba===0 || h.players!==lastHand.players))chosen=null;
      if(chosen&&!validRule(chosen.rule,h.players))chosen=null;
      if(nextFormat){
        const age=Date.now()-nextFormat.at;
        if(age>=0&&age<300000){
          if(chosen?.hand&&chosen.hand!==h.key)chosen=null;
          if(h.players===3&&['east','south'].includes(nextFormat.format))chosen={rule:'sanma-'+nextFormat.format,hand:h.key,detected:true,
            rankedRedFives:nextFormat.format==='south'&&nextFormat.rankedRedFives===true};
        }
        nextFormat=null;
        try{sessionStorage.removeItem(formatKey);}catch{}
      }
      lastHand=h;openingMarkers=null;needsVariant=false;
      if(chosen)chosen.hand=h.key;
      saveChoice();
    }
    if(r.move.type==='start'){
      openingMarkers=(r.markers||r.move.indicators||[]).length;
      if(openingMarkers===1 && ['eclipse','fever'].includes(chosen?.rule)){chosen=null;saveChoice();}
    }
    if(!chosen && coachEvents.allowed(r.tableMode,h.players)){
      chosen={rule:r.tableMode,hand:h.key,detected:true};saveChoice();
    }else if(chosen?.detected && coachEvents.allowed(r.tableMode,h.players)&&r.tableMode!==chosen.rule){
      chosen={rule:r.tableMode,hand:h.key,detected:true};saveChoice();
    }
    if(r.exchangeGame||r.shownGame)needsVariant=true;
  }
  function finishHand(key){
    if(!key||key!==lastHand?.key)return;
    lastHand=null;chosen=null;openingMarkers=null;needsVariant=false;saveChoice();
    document.dispatchEvent(new Event('local-riichi-rule-ended-v1'));
  }
  let session=crypto.randomUUID();
  try{
    const previous=sessionStorage.getItem(key);
    if(previous && /^[a-f0-9-]{36}$/.test(previous))session=previous;
    else sessionStorage.setItem(key,session);
  }catch{}
  document.addEventListener('local-riichi-postgame-v1',event=>{
    if(typeof event.detail!=='string' || event.detail.length>3000000)return;
    let payload;
    try{payload=JSON.parse(event.detail);}catch{return;}
    for(const row of payload.rows||[]){
      bindHand(row.hand,row.record);
      if(row.record?.decision && chosen){
        const format=formatOf(chosen.rule);
        if(format){
          row.record.decision.matchLength=format;
          if(format==='south'&&chosen.rankedRedFives===true)row.record.decision.rankedRedFives=true;
        }else row.record.decision.eventRule=chosen.rule;
      }
      cursor=row.hand && row.record?{key:row.hand.key,step:row.record.step,seat:row.hand.seat,players:row.hand.players,session}:null;
      if(![3,4].includes(row.hand?.players) || !row.record?.move){round=null;steps.clear();continue;}
      if(row.hand.key!==round?.key){steps.clear();}
      round=row.hand;
      const r=row.record;
      steps.set(r.step,{step:r.step,move:r.move,markers:r.markers});
      if(steps.size>256 || ['win','draw_end'].includes(r.move.type)){round=null;steps.clear();}
      if(row.finish)finishHand(row.hand.key);
    }
    if(payload.settlement)finishHand(payload.settlement.handKey);
    chrome.runtime.sendMessage({kind:'match-archive',session,payload}).catch(()=>{});
  });
  function history(s){
    if(!round || !s || s.players!==round.players || s.seat!==round.seat || !steps.has(s.step) || !Number.isInteger(s.seat))return null;
    const events=[...steps.values()].sort((a,b)=>a.step-b.step);
    if(events[0]?.move.type!=='start' || events.at(-1).step!==s.step || events.some((e,i)=>i && e.step!==events[i-1].step+1))return null;
    return {wind:round.wind,dealer:round.dealer,honba:round.honba,events};
  }
  return {history,selectRule,selection:()=>chosen?.rule||'',matchLength:()=>formatOf(chosen?.rule),players:()=>lastHand?.players,
    rankedRedFives:()=>chosen?.rule==='sanma-south'&&chosen.detected===true&&chosen.rankedRedFives===true,
    needsRule:()=>lastHand?.players===4 && (openingMarkers>=3||needsVariant) && !chosen,
    hint:()=>needsVariant?'牌桌启用了特殊配牌或换牌，请选择本场玩法。':'开局亮了至少三张指示牌，请选择本场玩法。',
    cursor:s=>s && cursor?.step===s.step && cursor.seat===s.seat && cursor.players===s.players?cursor:null};
})();
const currentHandHistory=coachJournal.history;
