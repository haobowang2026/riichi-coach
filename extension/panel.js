(() => {
  'use strict';
  let version=0, box, title, detail, cue, viewPort,card,tileFace;
  let syncNotice='',activeCloudTicket=null,cloudTimer=0,decisionKey=null;
  let parentObserver, paintGuide,onVisibleCloud=null,unrecorded=null,turnClock=null,clockLine,clockTimer=0;
  let linkTimer=0,linkBackoff=1500,lastLinkCheck=0,checkingLink=false,linkDue=true,checkAgain=false,pageOpen=true;
  let lastChoice=null, lastRound=null, reviewText='',aheadId=null;
  let lastOffer=null,rearmCloud=null;
  let compareDraws=null;
  let currentReasoning=coachReasoning.preferences({slug:'gpt-6.2-astra'});
  let tableStatus='', latestTable=null,latestState=null,latestHandKey=null,ruleSelect,ruleInputs,manualRule=null;
  const recent=[];
  function attach() {
    const parent=document.fullscreenElement||document.documentElement;
    if(!box || !parent || box.parentNode===parent) return;
    parentObserver?.disconnect();
    parent.append(box);
    parentObserver ||= new MutationObserver(attach);
    parentObserver.observe(parent,{childList:true});
  }
  function mount() {
    if (box) {attach();return;}
    box=document.createElement('div');
    const root=box.attachShadow({mode:'open'});
    paintGuide=buildCoachPanel(box,root,tileName,tile=>compareDraws?.(tile));
    card=root.querySelector('section');tileFace=root.querySelector('.tile');
    title=root.querySelector('strong');
    detail=root.querySelector('small');
    cue=root.querySelector('.cue');
    clockLine=root.querySelector('.turn-clock');
    ruleSelect=root.querySelector('.rule-select');
    const blank=new Option('请选择活动','');blank.disabled=true;ruleSelect.add(blank);ruleSelect.add(new Option('通常规则','standard'));
    for(const [label,key] of [['三人南 · 追大牌','sanma-south'],['三人东 · 通常','sanma-east']])ruleSelect.add(new Option(label,key));
    for(const [label,ids] of [
      ['换牌与选摸',['asura','blood','wild','stars','vulture']],
      ['明牌与暗牌',['opened','mirror','night','fate']],
      ['宝牌与打点',['eclipse','fever','dragon','comeback','stake']],
      ['其他特殊规则',['chant','burst','arcana','ancient']],
      ['历史活动 · 通常计分',['trial','league','summer']]]){
      const group=document.createElement('optgroup');group.label=label;
      ids.forEach(id=>group.append(new Option(coachEvents.names[id],id)));ruleSelect.append(group);
    }
    ruleSelect.add(new Option('其他活动（暂停建议）','other'));
    ruleInputs=document.createElement('div');ruleInputs.className='rule-row';ruleInputs.hidden=true;
    ruleSelect.closest('label').after(ruleInputs);
    ruleSelect.onchange=()=>{
      if(coachJournal.selectRule(ruleSelect.value) && latestTable && latestHandKey===(coachJournal.cursor(latestState)?.key||null))void showTable(latestTable);
      syncRuleUI();
    };
    syncRuleUI();
    attach();
  }
  function syncRuleUI(){
    if(!ruleSelect)return;
    const players=coachJournal.players();
    for(const op of ruleSelect.options){
      op.hidden=op.value.startsWith('sanma-')&&players!==3;
      op.disabled=!op.value||op.hidden||!!players&&coachEvents.special(op.value)&&!coachEvents.allowed(op.value,players);
    }
    const rule=coachJournal.selection();ruleSelect.value=rule||(coachJournal.needsRule()?'':'standard');
    const s=latestState;
    const need=s&&Number.isInteger(s.seat)&&(rule==='dragon'&&!Number.isInteger(s.dragonSeat)||
      rule==='arcana'&&!coachEvents.cards(s.spellCode||0).every(n=>n>=1&&n<=5));
    ruleInputs.hidden=!need;if(!need){ruleInputs.replaceChildren();delete ruleInputs.dataset.key;return;}
    const key=JSON.stringify([rule,latestHandKey,s.roundNumber,rule==='dragon'?s.step:0]);
    if(ruleInputs.dataset.key===key)return;
    ruleInputs.dataset.key=key;ruleInputs.replaceChildren();manualRule={key,values:[]};
    const lists=rule==='dragon'?[['自己','下家','对家','上家']]:coachEvents.spells;
    lists.forEach((names,i)=>{
      const input=document.createElement('select'),label=rule==='dragon'?'本巡龙标':['庄家卡','机会卡','命运卡'][i];
      input.setAttribute('aria-label',label);input.add(new Option(label,''));
      names.forEach((n,k)=>input.add(new Option(n,String(k+1))));ruleInputs.append(input);
      input.onchange=()=>{
        if(manualRule?.key!==key)return;
        manualRule.values=Array.from(ruleInputs.querySelectorAll('select'),el=>Number(el.value));
        if(latestTable)void showTable(latestTable);
      };
    });
  }
  document.addEventListener('local-riichi-rule-ended-v1',()=>{latestTable=null;latestState=null;manualRule=null;syncRuleUI();});
  const render=(main, sub='', summary='',guard=false)=>{
    mount();
    title.textContent=main;detail.classList.remove('branches');detail.textContent=[sub,syncNotice].filter(Boolean).join(' · ');
    tileFace.hidden=true;
    card.dataset.view=main.startsWith('建议')?'decision':main==='等待自己的出牌回合'?'waiting':'neutral';
    card.classList.toggle('needs-rule',!ruleInputs.hidden||coachJournal.needsRule()||main.includes('核对本场玩法'));
    cue.textContent=summary;cue.hidden=!summary;cue.dataset.guard=String(guard);
    delete cue.dataset.transport;delete cue.dataset.tier;delete cue.dataset.s42Reason;delete cue.dataset.ahead;delete cue.dataset.state;
  };
  function release(ticket){
    if(ticket)chrome.runtime.sendMessage({kind:'cloud-release',ticket}).catch(()=>{});
  }
  function reset(main,note='') {
    compareDraws=null;
    decisionKey=null;aheadId=null;
    clearTimeout(clockTimer);turnClock=null;
    if(clockLine){clockLine.hidden=true;clockLine.textContent='';}
    clearTimeout(cloudTimer);release(activeCloudTicket);activeCloudTicket=null;rearmCloud=null;
    version++;syncNotice=note;onVisibleCloud=null;unrecorded=null;
    render(main);paintGuide(null);lastChoice=null;
  }
  // Local clock estimates bound computation. Only a new table state ends
  // the current display, including during bank time or a delayed table update.
  function stillCurrent(token){return token===version;}
  function decisionWindow(m,policy=currentReasoning){
    return coachReasoning.window(m,policy,performance.now());
  }
  function refreshClock(){
    clearTimeout(clockTimer);
    if(!turnClock || document.hidden || !clockLine)return;
    const now=performance.now();
    if(activeCloudTicket&&cue.dataset.state==='waiting'){
      const left=Math.max(0,Math.ceil((turnClock.stop-now)/100)/10);
      cue.textContent='最多再等 '+left.toFixed(1)+' 秒，到点自动定牌';
    }
    if(turnClock.baseEnd===null){
      if(activeCloudTicket)clockTimer=setTimeout(refreshClock,150);
      else if(Number.isFinite(turnClock.tableEnd)){
        if(now>=turnClock.tableEnd){clockLine.textContent='计时估算已到，以牌桌操作为准';clockLine.hidden=false;}
        else clockTimer=setTimeout(refreshClock,Math.max(1,turnClock.tableEnd-now));
      }
      return;
    }
    const left=turnClock.baseEnd-now;
    const bank=left>0?turnClock.tableEnd-turnClock.baseEnd:Math.max(0,turnClock.tableEnd-now);
    const seconds=ms=>String(Math.ceil(Math.max(0,ms)/1000));
    let label=left>1000?'基础约 '+seconds(left)+' 秒 · 长考 '+seconds(bank)+' 秒':
      left>0?'基础快用完，现在可出牌':bank>0?'正在用长考 · 约余 '+seconds(bank)+' 秒':'计时估算已到，以牌桌操作为准';
    if(clockLine.textContent!==label)clockLine.textContent=label;
    const fraction=left>0?left/Math.max(1,turnClock.baseEnd-turnClock.start):bank/Math.max(1,turnClock.tableEnd-turnClock.baseEnd);
    clockLine.style.setProperty('--clock-fraction',String(Math.max(0,Math.min(1,fraction))));
    clockLine.dataset.urgent=String(left<=1000);clockLine.hidden=false;
    if(bank>0 || left>0)clockTimer=setTimeout(refreshClock,200);
  }
  function tileName(t) {
    if(t[1]==='z') return ['东','南','西','北','白','发','中'][Number(t[0])-1];
    return (t[0]==='0'?'赤五':'一二三四五六七八九'[Number(t[0])-1])+
      ({m:'万',p:'筒',s:'条'}[t[1]]);
  }
  function showTile(t){
    if(typeof t!=='string'||!/^(?:[0-9][mps]|[1-7]z)$/.test(t))return;
    const digit=t[0]==='0'?5:Number(t[0]),suit=t[1];
    tileFace.dataset.face=t;tileFace.dataset.suit=suit;tileFace.dataset.red=String(t[0]==='0');
    tileFace.querySelector('.figure').textContent=suit==='z'?'東南西北白發中'[digit-1]:'一二三四五六七八九'[digit-1];
    tileFace.querySelector('.suit').textContent=({m:'萬',p:'筒',s:'条'})[suit]||'';
    tileFace.hidden=false;
  }
  function describeAhead(action){
    if(!action)return '';
    const [verb,t,...rest]=action.split(' ');
    if(verb==='pass')return '跳过';
    if(verb==='kita')return '拔北，等补摸';
    if(verb==='ankan'||verb==='kakan')return (verb==='ankan'?'暗杠':'加杠')+tileName(t);
    if(verb==='discard'||verb==='riichi')return (verb==='riichi'?'立直打':'打')+tileName(t);
    if(verb==='daiminkan')return '明杠，等补摸';
    const at=rest.indexOf('then');
    return (verb==='pon'?'碰':'吃')+(at>=0?'，再打'+tileName(rest[at+1]):'');
  }
  function displayAhead(p){
    if(!p||p.id!==aheadId||tableStatus!=='等待自己的出牌回合'||p.round!==latestHandKey)return;
    const styles={balance:'攻守均衡',speed:'优先速度',value:'优先打点',defend:'优先防守'};
    const effort=coachReasoning.receipt(p.requestedEffort,p.effort);
    const source=p.model?'云端预案 · '+p.model+(effort?' '+effort:'')+' · '+styles[p.style]+'（已确认 '+p.cloudCount+' 种）':p.note||(p.pending?'云端正在推演':'');
    render('等待自己的出牌回合','',[p.count?'本机已推演 '+p.count+' 种情况':'正在推演下一巡',source].filter(Boolean).join(' · '));
    if(p.examples.length){
      detail.classList.add('branches');
      const rows=p.examples.map(b=>{
        const row=document.createElement('span'),condition=document.createElement('span'),arrow=document.createElement('i'),answer=document.createElement('b');
        row.className='branch';row.title=b.cloud?'云端预案':'本机推演';
        condition.textContent=(b.when==='draw'?'若摸':b.when==='left'?'若上家打':'若他家打')+tileName(b.tile);
        arrow.textContent='→';arrow.setAttribute('aria-hidden','true');
        answer.textContent=b.complete?'按牌桌确认自摸':describeAhead(b.action);row.append(condition,arrow,answer);return row;
      });
      detail.replaceChildren(...rows);
      if(syncNotice){const note=document.createElement('span');note.textContent=syncNotice;detail.append(note);}
    }
    cue.dataset.ahead='waiting';
  }
  function compareLast(state){
    if(state?.roundNumber!==lastRound){lastRound=state?.roundNumber;reviewText='';}
    if(!state?.played || document.hidden || !lastChoice?.seen || lastChoice.round!==state.roundNumber || state.step!==lastChoice.step+1)return;
    const {recommended,choices,lowest,enemies}=lastChoice.review;
    const actual=choices[state.played], suggested=choices[recommended];
    if(!actual || !suggested)return;
    recent.push(actual.d===lowest);
    if(recent.length>20)recent.shift();
    let line='上巡你打'+tileName(state.played);
    if(state.played===recommended){
      const move=lastChoice.origin && currentHandHistory(state)?.events.at(-1)?.move;
      if(move?.type==='discard' && move.seat===state.seat && move.tile===state.played &&
         typeof move.drawn==='boolean' && move.drawn!==(lastChoice.origin==='drawn')){
        line+='，牌面相同。这巡你'+(move.drawn?'摸切了刚摸的牌，原建议是手切旧牌':'手切了旧牌，原建议是摸切')+'，咏唱连段会随之改变';
      }else line+='，和'+(lastChoice.source||'当时')+'的建议一致';
    }
    else {
      line+='，'+(lastChoice.source||'当时')+'建议打'+tileName(recommended)+'。';
      if(enemies && actual.risk!==suggested.risk)line+=actual.risk>suggested.risk?'你这张对更多威胁方尚未确认安全':'你这张对更多威胁方是现物';
      else if(actual.d!==suggested.d)line+=actual.d>suggested.d?'你的切法多'+(actual.d-suggested.d)+'向听':'你的切法少'+(suggested.d-actual.d)+'向听';
      else if(actual.outs!==suggested.outs)line+='同向听，你的切法'+(actual.outs>suggested.outs?'多':'少')+Math.abs(actual.outs-suggested.outs)+'枚未见进张';
      else if(actual.cost!==suggested.cost)line+='两种切法进张相同，你'+(actual.cost>suggested.cost?'切掉':'多留')+'了宝牌价值';
      else line+='两种切法的向听和未见进张相同';
    }
    reviewText=line+'。最近'+recent.length+'次可比较的弃牌，有'+recent.filter(Boolean).length+'次打后保持最低向听。';
  }
  function showGuide(guide){paintGuide(guide?{...guide,review:reviewText}:null);}
  function recordVisible(){
    if(document.hidden||!unrecorded)return;
    const {cursor,display}=unrecorded;unrecorded=null;
    chrome.runtime.sendMessage({kind:'coach-visible',cursor,display:{...display,at:Date.now()}}).catch(()=>{});
  }
  function actionText(a){
    if(a.eventAction)return a.eventAction;
    if(a.kita)return 'kita';
    if(a.pass||a.skipKan||a.skipKita)return 'pass';
    if(a.selfKan)return (a.selfKan.type===4?'ankan ':'kakan ')+a.selfKan.tile;
    if(a.type===5)return 'daiminkan '+a.used.join(' ');
    if(a.type===2||a.type===3)return (a.type===2?'chi ':'pon ')+a.used.join(' ')+' then '+a.discard;
    return a.discard?(a.reach?'riichi ':'discard ')+a.discard+(a.heldCopy?' held':'')+(a.bet>1000?' bet'+a.bet:'')+(a.hide?' hidden':''):null;
  }
  document.addEventListener('local-riichi-hand-v1',e=>{if(typeof e.detail==='string')void showTable(e.detail);});
  async function showTable(raw){
    let m;
    try {m=JSON.parse(raw);} catch {return;}
    if(!m || typeof m.status!=='string')return;
    if(!Number.isFinite(m.start)){m.start=performance.now();raw=JSON.stringify(m);}
    latestTable=raw;
    const selected=coachJournal.selection(),eventName=coachEvents.allowed(selected,m.state?.players)?coachEvents.names[selected]:'';
    latestState=m.state;latestHandKey=coachJournal.cursor(latestState)?.key||null;syncRuleUI();
    if(m.state){
      // Keep latestState as the original public observation. Official data
      // immediately supersedes a manually confirmed, scoped display value.
      m.state={...m.state};delete m.state.eventRule;if(eventName)m.state.eventRule=selected;
      if(m.state.players===3&&coachJournal.matchLength())m.state.matchLength=coachJournal.matchLength();
      if(m.state.matchLength==='south'&&coachJournal.rankedRedFives())m.state.rankedRedFives=true;
      const vals=manualRule?.values;
      if(!ruleInputs?.hidden && vals?.length&&vals.every(n=>n>0)){
        if(selected==='dragon'&&vals.length===1)m.state.dragonSeat=(m.state.seat+vals[0]-1)%4;
        if(selected==='arcana'&&vals.length===3)m.state.spellCode=vals[0]+100*vals[1]+10000*vals[2];
      }
    }
    tableStatus=m.status;
    const call=m.status==='call', win=m.status==='win', special=m.status==='kan'||m.status==='kita';
    const phase=Object.hasOwn(coachEvents.phases,m.status);
    const decision=(call||win||special||phase||m.status==='rank')&&m.state;
    const history=decision?currentHandHistory(m.state):null,cursor=decision?coachJournal.cursor(m.state):null;
    const facts=decision?{...m.state,hand:[...(m.state.hand||[])].sort(),played:undefined,roundNumber:cursor?undefined:m.state.roundNumber}:null;
    const key=decision?JSON.stringify([cursor?.key,selected,coachJournal.needsRule(),m.status,m.tile,m.win,m.calls,m.selfKans,m.reach,facts,history]):null;
    const note=m.resynced?(m.restoredClock?'重连已同步，时限以牌桌为准':'重连已同步'):'';
    // A repeated sync of the same observed offer keeps its original timer
    // and its already running inference. Changed facts always start afresh.
    if(key&&lastOffer?.key===key){
      const t=decisionWindow(m,lastOffer.reasoning),old=lastOffer.timing;
      old.stop=Math.min(old.stop,t.stop);old.tableEnd=Math.min(old.tableEnd,t.tableEnd);old.short||=t.short;
      if(t.baseEnd!==null)old.baseEnd=Math.min(old.baseEnd??Infinity,t.baseEnd);
      if(key===decisionKey&&stillCurrent(version)){
        if(note&&!syncNotice){syncNotice=note;detail.textContent=[detail.textContent,note].filter(Boolean).join(' · ');}
        refreshClock();rearmCloud?.();if(!document.hidden&&onVisibleCloud)void onVisibleCloud();return;
      }
    }else if(key){
      lastOffer={key,handKey:cursor?.key,step:m.state.step,timing:decisionWindow(m),reasoning:currentReasoning,received:m.receivedAt??m.start,final:null};
    }else if(m.status==='本局结束'||m.state&&(m.state.played||lastOffer?.handKey!==latestHandKey||m.state.step>lastOffer?.step)){
      lastOffer=null;
    }
    const callName={2:'吃',3:'碰',5:'明杠'};
    const choices=[...new Set((m.calls||[]).map(c=>callName[c.type]))];
    const kanText=(m.selfKans||[]).map(k=>{
      const kinds=[...new Set(k.combinations.flatMap(c=>c.split('|')).filter(t=>/^[0-9][mpsz]$/.test(t)).map(tileName))];
      return (k.type===4?'可暗杠':'可加杠')+kinds.join('／');
    }).join(' · ');
    const specialText=[m.state?.canKita?'可拔北':'',kanText].filter(Boolean).join(' · ');
    const offer=choices.length?'可'+choices.join('／')+(m.tile?' '+tileName(m.tile):''):'';
    compareLast(m.state);
    reset(call?offer:win?'建议'+m.win:special?specialText:phase||m.status==='rank'?'计算中…':m.status,note);
    decisionKey=key;
    if(!m.state)paintGuide(null);
    else if(!call && !special && !phase && m.status!=='rank' && !coachJournal.needsRule() && selected!=='other'){
      const guideVersion=version;
      const ponder=m.status==='等待自己的出牌回合'&&!!latestHandKey;
      chrome.runtime.sendMessage({...m.state,kind:'guide',history:currentHandHistory(m.state),display:win?'win':'',win:m.win,tile:m.tile||m.state.tile,
        ponder,aheadRound:latestHandKey}).then(res=>{
        if(stillCurrent(guideVersion)){showGuide(res?.guide);aheadId=res?.preview?.id||null;displayAhead(res?.preview);}
      }).catch(()=>{if(version===guideVersion)paintGuide(null);});
    }
    if(!m.state||win||special||phase||(!decision&&m.status!=='等待自己的出牌回合')||coachJournal.needsRule()||selected==='other')
      chrome.runtime.sendMessage({kind:'ahead-stop'}).catch(()=>{});
    if(!decision)return;
    const token=version;
    // Keep the original countdown across tab changes. Without a reported
    // clock, the next table event or disconnect invalidates the offer.
    const memo=lastOffer,timing=memo.timing;
    turnClock=timing;refreshClock();
    if(!memo.final&&!memo.won&&performance.now()>=timing.tableEnd){render('等待牌桌确认','本巡时限估算已到，等待牌桌同步当前操作');return;}
    if(win){
      memo.won=true;
      render('建议'+m.win,[m.tile?tileName(m.tile):'',offer,kanText].filter(Boolean).join(' · '),'已定牌 · 牌桌可和');
      cue.dataset.state='final';
      showTile(m.tile||m.state.lastDraw);
      if(cursor){unrecorded={cursor,display:{source:'rules',phase:'direct',action:m.win==='荣和'?'ron':'tsumo',eventRule:selected,elapsedMs:0}};recordVisible();}
      return;
    }
    if(coachJournal.needsRule()){
      render('请选择本场玩法',coachJournal.hint());
      return;
    }
    if(selected==='other'){
      render('本场活动建议已暂停','可以从「本场玩法」选择牌桌显示的活动。');return;
    }
    if(m.state.tableMode&&selected&&m.state.tableMode!==selected&&coachEvents.special(m.state.tableMode)){
      render('请核对本场玩法','牌桌已公开「'+coachEvents.names[m.state.tableMode]+'」的状态，请按桌面选择。');return;
    }
    if(phase&&!coachEvents.phases[m.status].includes(selected)){render('请选择本场玩法','当前操作需要匹配牌桌的活动规则。');return;}
    if(special)render(specialText,'正在比较牌桌选项');
    if(call) render(offer,'正在比较鸣牌和跳过');
    const extras=[specialText,m.reach?'可立直':''].filter(Boolean).join(' · ');
    if(extras && !call && !special)render('计算中…',extras);
    function paintChoice(result,hint='',elapsed=0){
      const a=result?.advice,cloud=!!result?.cloudReceipt;
      const finalLabel=result?.s42Reason==='protect_lead'?'本机 S42 · 保首位':
        result?.s42Reason==='clear_discard'?'本机 S42 · 牌效一致':'';
      const ahead=cloud&&result.cloudReceipt.aheadStep!=null;
      const indicator=a?['已定牌',hint,finalLabel||result?.engine,cloud?coachReasoning.receipt(result.cloudReceipt.requestedEffort,result.cloudReceipt.effort):'',
        result?.cloudReview?'已比较云端建议':'',cloud?(ahead?'本巡显示 '+elapsed+' ms':(elapsed/1000).toFixed(2)+' 秒'):''].filter(Boolean).join(' · '):hint;
      const defending=result?.s42Reason==='protect_lead';
      const badge=indicator;
      if(!a){
        if(result?.note){render(result.note,extras,badge);return;}
        if(special){showGuide(result?.guide);render(specialText,'请看牌桌上的可选操作',badge);}
        else render(result?.note||(call?offer:'本巡没有可靠建议'),extras,badge);
        return;
      }
      const guide=result.guide;
      if(guide?.drawForecast){
        compareDraws=async alternative=>{
          if(!stillCurrent(token)||performance.now()>=timing.tableEnd)return null;
          const res=await chrome.runtime.sendMessage({kind:'draw-comparison',position:{...m.state,kind:'rank'},
            tile:a.discard,alternative,reach:!!a.reach,history});
          return stillCurrent(token)&&performance.now()<timing.tableEnd?res?.forecast:null;
        };
      }
      showGuide(defending&&guide&&a.distance>0?{...guide,
        main:'先守住领先，打后'+a.distance+'向听',
        high:'下一巡先找立直家的现物。能安全进张时，再比较听牌张数和打点。'}:guide?.valueHint?{...guide,high:[guide.high,guide.valueHint].filter(Boolean).join('。')}:guide);
      if(result.review)lastChoice={round:m.state.roundNumber,step:m.state.step,source:result.engine,origin:a.origin,review:result.review,seen:!document.hidden};
      const source=cloud?'':result.cloudReview?result.engine+' · 复核后 '+(elapsed/1000).toFixed(2)+' 秒':result.engine+' · '+elapsed+' ms';
      if(a.eventAction){render(a.title,[a.note,source].filter(Boolean).join(' · '),badge);return;}
      if(a.kita){render('建议拔北',source,[badge,'补摸后再选弃牌'].filter(Boolean).join(' · '));return;}
      if(a.skipKita){render(m.selfKans?.length?'建议跳过拔北和杠':'建议跳过拔北',[specialText,source].filter(Boolean).join(' · '),badge);return;}
      if(a.selfKan){render('建议'+(a.selfKan.type===4?'暗杠 ':'加杠 ')+tileName(a.selfKan.tile),source,[badge,'先杠，再看岭上牌'].filter(Boolean).join(' · '));return;}
      if(a.skipKan){render('建议跳过杠',[kanText,source].filter(Boolean).join(' · '),badge);return;}
      if(call){
        if(a.pass){render('建议跳过',[offer,a.reason,source].filter(Boolean).join(' · '),badge);return;}
        const followed=a.type===5?'杠后先摸岭上牌':'随后打'+tileName(a.discard);
        render('建议'+callName[a.type]+' '+tileName(m.tile),
          [offer,'用'+a.used.map(tileName).join('、'),followed,a.route,source].filter(Boolean).join(' · '),badge);
        return;
      }
      const details=[a.distance===0?'听牌':a.distance+' 向听','有效进张 '+a.outs+' 张未见'];
      if(a.distance===0 && a.open)details.push('有役进张 '+a.yakuOuts+' 张');
      if(a.furiten)details.push(a.selfDiscard?'舍牌振听':'当前振听');
      if(extras)details.push(extras);
      if(source)details.push(source);
      const cues=badge?[badge]:[];
      if(a.threatCount){
        const names=m.state.players===4?['自己','下家','对家','上家']:['自己','下家','上家'];
        const nameOf=i=>names[(i-m.state.seat+names.length)%names.length];
        const safe=(a.safeSeats||[]).map(nameOf).join('、'),unsafe=(a.riskSeats||[]).map(nameOf).join('、');
        cues.push(a.defense?'先守':a.distance===0?'保持听牌':unsafe?'注意放铳':'稳住牌形');
        if(safe)cues.push(safe+'现物');if(unsafe)cues.push(unsafe+'仍有风险');
        if(m.state.scores[m.state.seat]<=8000)cues.push('余 '+m.state.scores[m.state.seat]+' 点');
      }
      if(m.selfKans?.length && (cloud||result.engine==='本机 S42'))cues.push('本巡不杠');
      const action=a.reach?'建议'+(a.bet>1000?a.bet+'点':'')+'立直 · '+(a.hide?'暗打 ':'打 '):a.hide?'建议暗打 ':a.reach===false && m.reach?'建议默听 · 打 ':'建议打 ';
      const cut=a.origin==='drawn'?' · 摸切':a.heldCopy?' · 手切旧牌':a.origin==='held'?' · 手切':'';
      render(action+tileName(a.discard)+cut,details.join(' · '),cues.join(' · '),!!a.defense);
    }
    let committed=false;
    function displayChoice(result,hint,phase,reason=null){
      if(committed||!stillCurrent(token))return;
      if(result.rechecked){hint='按最新桌况调整';phase='local';reason='table_review';}
      const elapsed=memo.final?.elapsed??Math.max(0,Math.round(performance.now()-memo.received));
      paintChoice(result,hint,elapsed);
      const a=result?.advice,receipt=result?.cloudReceipt,action=a&&actionText(a);
      if(!action)return;
      committed=true;memo.final={result,hint,phase,reason,elapsed};cue.dataset.state='final';
      if(a&&!a.pass&&!a.skipKita&&!a.skipKan&&!a.eventAction)showTile(a.kita?'4z':a.selfKan?.tile||(call?m.tile:a.discard));
      if(a.eventAction&&/^(?:discard|riichi) (?:[0-9][mps]|[1-7]z)$/.test(action))showTile(action.split(' ')[1]);
      else if(a.eventAction&&call&&/^(?:chi|pon|daiminkan) /.test(action))showTile(m.tile);
      cue.dataset.transport=receipt?.transport||'';cue.dataset.tier=receipt?.tier||'';
      if(result?.s42Reason)cue.dataset.s42Reason=result.s42Reason;
      if(result?.prior)cue.dataset.ahead=receipt?.aheadStep!=null?'cloud-plan':'checked';
      if(!cursor || !action)return;
      unrecorded={cursor,display:{phase,action,reason:result?.s42Reason||reason,eventRule:selected,
        ...(result?.cloudReview?{cloudReview:result.cloudReview}:{}),
        ...(result?.prior?{prior:result.prior,aheadAgreed:!!result.aheadAgreed}:{}),
        ...(selected==='dragon'?{dragonSeat:m.state.dragonSeat}:{}),...(selected==='arcana'?{spellCode:m.state.spellCode}:{}),
        source:receipt?'cloud':result.engine==='本机 S42'?'s42':result.rechecked||eventName&&!coachEvents.ordinary(selected)||['本机规则','本机打点策略'].includes(result.engine)||m.state.players!==4?'rules':'v1',
        requestedModel:receipt?.requested,reportedModel:receipt?.reported,reportedTier:receipt?.tier,transport:receipt?.transport,
        requestedEffort:receipt?.requestedEffort,reportedEffort:receipt?.effort,
        elapsedMs:elapsed}};
      recordVisible();
    }
    try{
      if(memo.final){const f=memo.final;displayChoice(f.result,f.hint,f.phase,f.reason);return;}
      const remaining=Math.max(0,timing.stop-performance.now()-60);
      const total=Number.isFinite(timing.tableEnd)?Math.max(0,Math.round(timing.tableEnd-timing.start)):0;
      const base=timing.baseEnd===null?null:Math.max(0,Math.round(timing.baseEnd-timing.start));
      const offerClock={start:Date.now()-(performance.now()-timing.start),budget:total,
        ...(base!==null&&base<=total?{baseMs:base,bankMs:total-base}:{})};
      const result=await chrome.runtime.sendMessage({...m.state,kind:special?m.status:m.state.kind,
        history,aheadRound:latestHandKey,modelWaitMs:Math.min(200,Math.max(0,timing.tableEnd-performance.now()-350)),
        offerClock,planWaitMs:remaining,planExpiresAt:Date.now()+remaining,cloudForeground:!document.hidden});
      if(!stillCurrent(token)){release(result?.cloudTicket);return;}
      const waiting=result?.cloudTicket;
      if(!waiting){
        const receipt=result?.cloudReceipt,follow=receipt?.fromStep!=null,planned=receipt?.aheadStep!=null;
        const label=follow?'按鸣牌时的选择':planned?'按云端预案打':result?.cloudNote||'';
        displayChoice(result,label,receipt?'cloud':result?.cloudNote?'fallback':'local',follow?'meld_follow':planned?'ahead_plan':null);
        return;
      }
      if(result.reasoning&&Number.isFinite(result.decisionBy)){
        memo.reasoning=result.reasoning;
        timing.stop=Math.min(coachReasoning.cutoff(timing.start,timing.baseEnd,timing.tableEnd,memo.reasoning),
          performance.now()+(result.decisionBy-Date.now()));
        timing.short=timing.stop<timing.start+coachReasoning.entry(memo.reasoning.turn).turn-5;
      }
      activeCloudTicket=waiting;
      render('等云端定牌',result.awaitingPlan?'正在等回合前预案返回':'正在按实牌判断','');paintGuide(null);
      cue.hidden=false;cue.dataset.state='waiting';turnClock=timing;refreshClock();
      const close=()=>{clearTimeout(cloudTimer);activeCloudTicket=null;onVisibleCloud=null;rearmCloud=null;};
      const expire=()=>{
        if(activeCloudTicket!==waiting || !stillCurrent(token))return;
        release(waiting);close();
        displayChoice(result,timing.short?'已留出点击时间':'云端未及时返回',
          timing.short?'fallback':'timeout',timing.short?'short_clock':'timeout');
      };
      rearmCloud=()=>{clearTimeout(cloudTimer);cloudTimer=setTimeout(expire,Math.max(0,timing.stop-performance.now()));};
      if(performance.now()>=timing.stop){expire();return;}rearmCloud();
      onVisibleCloud=async()=>{
        if(!stillCurrent(token)||document.hidden&&!result.awaitingPlan)return;
        onVisibleCloud=null;
        try{
          const remote=await chrome.runtime.sendMessage({kind:'cloud-result',ticket:waiting,foreground:!document.hidden});
          if(!stillCurrent(token) || activeCloudTicket!==waiting)return;
          if(performance.now()>=timing.stop || remote?.cloudCode==='timeout'){expire();return;}
          close();
          if(remote?.cloudReview)displayChoice(remote,'','reviewed');
          else if(remote?.advice)displayChoice(remote,remote.cloudReceipt?.aheadStep!=null?'按云端预案打':'按云端实牌判断','cloud',remote.cloudReceipt?.aheadStep!=null?'ahead_plan':null);
          else displayChoice(result,remote?.cloudNote||'云端未连接','fallback',remote?.cloudCode||null);
        }catch{if(stillCurrent(token) && activeCloudTicket===waiting){
          close();displayChoice(result,'云端未连接','fallback','connection');
        }}
      };
      void onVisibleCloud();
    }catch{if(!committed&&stillCurrent(token))render(call?offer:'计算服务未就绪',extras);}
  }
  function onReturn(){
    if(document.hidden)return;
    pageOpen=true;
    if(!viewPort || linkDue || Date.now()-lastLinkCheck>15000)scheduleLinkCheck(0);
    if(!box)return;
    attach();
    refreshClock();
    if(onVisibleCloud)void onVisibleCloud();
    recordVisible();
    if(stillCurrent(version) && lastChoice)lastChoice.seen=true;
  }
  document.addEventListener('visibilitychange',onReturn);
  addEventListener('focus',onReturn);
  addEventListener('pageshow',onReturn);
  addEventListener('pagehide',e=>{
    pageOpen=false;linkDue=true;clearTimeout(linkTimer);
    if(box && !e.persisted)reset('等待连接');
  });
  addEventListener('online',()=>{linkBackoff=1500;scheduleLinkCheck(0);});
  addEventListener('offline',()=>{
    if(window===top && !tableStatus)render('正在等待网络','网络恢复后自动重连订阅');
  });
  document.addEventListener('fullscreenchange',attach);
  chrome.runtime.onMessage.addListener(msg=>{
    if(msg?.kind==='postgame-saved' && tableStatus==='本局结束')render('全场复盘已保存','已放入雀魂赛后复盘文件夹');
  });
  function scheduleLinkCheck(ms){
    if(window!==top || !pageOpen || !chrome.runtime?.id)return;
    linkDue=true;clearTimeout(linkTimer);
    linkTimer=setTimeout(()=>{if(!document.hidden)void startup(true);},ms);
  }
  function connectView(){
    if(viewPort)return;
    const port=chrome.runtime.connect({name:'riichi-coach-view'});viewPort=port;
    port.onMessage.addListener(m=>{
      if(port===viewPort&&m?.kind==='ahead-ready'){displayAhead(m.preview);return;}
      if(port===viewPort && (m?.kind==='coach-engine-changed' || m?.kind==='coach-link-lost')){
        checkAgain=checkingLink;linkBackoff=1500;scheduleLinkCheck(100);
      }
    });
    port.onDisconnect.addListener(()=>{
      void chrome.runtime.lastError;
      if(port!==viewPort)return;
      viewPort=null;
      if(!chrome.runtime?.id){
        if(pageOpen && !tableStatus)render('本页教练连接已结束','请在雀魂大厅刷新页面');
        return;
      }
      checkAgain=checkingLink;linkBackoff=1500;scheduleLinkCheck(1500);
    });
  }
  async function startup(refresh=false){
    if(!pageOpen || !chrome.runtime?.id || checkingLink)return;
    checkingLink=true;linkDue=false;lastLinkCheck=Date.now();clearTimeout(linkTimer);
    if(!box)render('手牌助手加载中','正在连接决策引擎');
    const initial=version;
    let retry=false;
    try{
      connectView();
      const s=await chrome.runtime.sendMessage({kind:'model-status',refresh:refresh===true});
      if(s?.reasoning)currentReasoning=s.reasoning;
      retry=!s?.model || s.retry===true;
      if(pageOpen && version===initial && !tableStatus){
        if(s?.model)render(s.model+(s.waiting?'':'就绪'),[s.source,'等待下一局发牌'].filter(Boolean).join(' · '));
        else render('模型服务连接中','将自动重试');
      }
    }catch{
      retry=true;
      if(pageOpen && version===initial && !tableStatus)render('模型服务连接中','将自动重试');
    }finally{
      checkingLink=false;
      if(checkAgain){checkAgain=false;scheduleLinkCheck(200);}
      else if(retry){scheduleLinkCheck(linkBackoff);linkBackoff=Math.min(30000,linkBackoff*2);}
      else linkBackoff=1500;
    }
  }
  if(window===top){
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startup,{once:true});
    else startup();
  }
})();
