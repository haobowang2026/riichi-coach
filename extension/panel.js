(() => {
  'use strict';
  let version=0, timer=0, box, title, detail, cue, viewPort;
  let deadline=Infinity, syncNotice='',activeCloudTicket=null,cloudTimer=0,decisionKey=null;
  let parentObserver, paintGuide,onVisibleCloud=null,unrecorded=null,turnClock=null,clockLine,clockTimer=0;
  let linkTimer=0,linkBackoff=1500,lastLinkCheck=0,checkingLink=false,linkDue=true,checkAgain=false,pageOpen=true;
  let lastChoice=null, lastRound=null, reviewText='';
  let tableStatus='', latestTable=null,latestState=null,latestHandKey=null,ruleSelect;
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
    paintGuide=buildCoachPanel(box,root);
    title=root.querySelector('strong');
    detail=root.querySelector('small');
    cue=root.querySelector('.cue');
    clockLine=root.querySelector('.turn-clock');
    ruleSelect=root.querySelector('.rule-select');
    for(const [value,label] of Object.entries({'':'请选择活动','standard':'通常规则',...coachEvents.names,other:'其他活动（暂停建议）'})){
      const option=new Option(label,value);option.disabled=!value;ruleSelect.add(option);
    }
    ruleSelect.onchange=()=>{
      if(coachJournal.selectRule(ruleSelect.value) && latestTable && latestHandKey===(coachJournal.cursor(latestState)?.key||null))void showTable(latestTable);
      syncRuleUI();
    };
    syncRuleUI();
    attach();
  }
  function syncRuleUI(){
    if(!ruleSelect)return;
    ruleSelect.disabled=coachJournal.players()===3;
    ruleSelect.value=coachJournal.selection()||(coachJournal.needsRule()?'':'standard');
  }
  document.addEventListener('local-riichi-rule-ended-v1',()=>{latestTable=null;syncRuleUI();});
  const render=(main, sub='', summary='',guard=false)=>{
    mount();
    title.textContent=main; detail.textContent=[sub,syncNotice].filter(Boolean).join(' · ');
    cue.textContent=summary;cue.hidden=!summary;cue.dataset.guard=String(guard);
    delete cue.dataset.transport;delete cue.dataset.tier;
  };
  function release(ticket){
    if(ticket)chrome.runtime.sendMessage({kind:'cloud-release',ticket}).catch(()=>{});
  }
  function reset(main,note='') {
    decisionKey=null;
    clearTimeout(clockTimer);turnClock=null;
    if(clockLine){clockLine.hidden=true;clockLine.textContent='';}
    clearTimeout(cloudTimer);release(activeCloudTicket);activeCloudTicket=null;
    version++; clearTimeout(timer);deadline=Infinity;syncNotice=note;onVisibleCloud=null;unrecorded=null;
    render(main);paintGuide(null);lastChoice=null;
  }
  function stillCurrent(token){
    if(token!==version)return false;
    if(performance.now()<deadline)return true;
    reset('本巡提示已过期');
    return false;
  }
  function armDeadline(token){
    if(!stillCurrent(token))return false;
    if(Number.isFinite(deadline))timer=setTimeout(()=>armDeadline(token),Math.max(1,Math.ceil(deadline-performance.now())));
    return true;
  }
  function decisionWindow(m){
    const split=Number.isFinite(m.baseMs) && m.baseMs>0 && Number.isFinite(m.bankMs) && m.bankMs>=0 &&
      m.baseMs+m.bankMs===m.budget;
    const start=Number.isFinite(m.start)?m.start:performance.now(),baseEnd=split?start+m.baseMs:null,tableEnd=m.budget>0?start+m.budget:Infinity;
    const extra=split?(m.bankMs>=10000?2000:m.bankMs>5000?1000:-1000):0;
    const target=split?Math.min(start+7000,baseEnd+extra):start+5000;
    return {baseEnd,tableEnd,stop:Math.min(target,tableEnd-2350),short:tableEnd-2350<target || (split && extra<0 && target<start+7000)};
  }
  function refreshClock(){
    clearTimeout(clockTimer);
    if(!turnClock || document.hidden || !clockLine)return;
    const now=performance.now(),left=turnClock.baseEnd-now;
    const bank=left>0?turnClock.tableEnd-turnClock.baseEnd:Math.max(0,turnClock.tableEnd-now);
    const seconds=ms=>String(Math.ceil(Math.max(0,ms)/1000));
    let label=left>1000?'基础约 '+seconds(left)+' 秒 · 长考 '+seconds(bank)+' 秒':
      left>0?'基础快用完，现在可出牌':bank>0?'正在用长考 · 约余 '+seconds(bank)+' 秒':'操作时间已到';
    if(left<=0 && activeCloudTicket && turnClock.stop>now)label+=' · 云端最多再等 '+seconds(turnClock.stop-now)+' 秒';
    if(clockLine.textContent!==label)clockLine.textContent=label;
    clockLine.dataset.urgent=String(left<=1000);clockLine.hidden=false;
    if(bank>0 || left>0)clockTimer=setTimeout(refreshClock,200);
  }
  function tileName(t) {
    if(t[1]==='z') return ['东','南','西','北','白','发','中'][Number(t[0])-1];
    return (t[0]==='0'?'赤五':'一二三四五六七八九'[Number(t[0])-1])+
      ({m:'万',p:'筒',s:'索'}[t[1]]);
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
    if(document.hidden||!unrecorded || performance.now()>=deadline)return;
    const {cursor,display}=unrecorded;unrecorded=null;
    chrome.runtime.sendMessage({kind:'coach-visible',cursor,display:{...display,at:Date.now()}}).catch(()=>{});
  }
  function actionText(a){
    if(a.kita)return 'kita';
    if(a.pass||a.skipKan||a.skipKita)return 'pass';
    if(a.selfKan)return (a.selfKan.type===4?'ankan ':'kakan ')+a.selfKan.tile;
    if(a.type===5)return 'daiminkan '+a.used.join(' ');
    if(a.type===2||a.type===3)return (a.type===2?'chi ':'pon ')+a.used.join(' ')+' then '+a.discard;
    return a.discard?(a.reach?'riichi ':'discard ')+a.discard+(a.heldCopy?' held':''):null;
  }
  document.addEventListener('local-riichi-hand-v1',e=>{if(typeof e.detail==='string')void showTable(e.detail);});
  async function showTable(raw){
    let m;
    try {m=JSON.parse(raw);} catch {return;}
    if(!m || typeof m.status!=='string')return;
    if(!Number.isFinite(m.start)){m.start=performance.now();raw=JSON.stringify(m);}
    latestTable=raw;
    syncRuleUI();
    const selected=coachJournal.selection(),eventName=m.state?.players===4?coachEvents.names[selected]:'';
    if(m.state){delete m.state.eventRule;if(eventName)m.state.eventRule=selected;}
    tableStatus=m.status;
    const call=m.status==='call', win=m.status==='win', special=m.status==='kan'||m.status==='kita';
    const decision=(call||win||special||m.status==='rank')&&m.state;
    const history=decision?currentHandHistory(m.state):null,cursor=decision?coachJournal.cursor(m.state):null;
    latestState=m.state;latestHandKey=coachJournal.cursor(latestState)?.key||null;
    const key=decision?JSON.stringify([cursor?.key,selected,coachJournal.needsRule(),m.status,m.start,m.budget,m.baseMs,m.bankMs,m.tile,m.win,m.calls,m.selfKans,m.reach,m.state,history]):null;
    const note=m.resynced?(m.restoredClock?'重连已同步，时限以牌桌为准':'重连已同步'):'';
    // A repeated sync of the same observed offer keeps its original timer
    // and its already running inference. Changed facts always start afresh.
    if(m.resynced && key && key===decisionKey && stillCurrent(version)){
      if(!syncNotice){syncNotice=note;detail.textContent=[detail.textContent,note].filter(Boolean).join(' · ');}
      if(!document.hidden && onVisibleCloud)void onVisibleCloud();return;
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
    reset(call?offer:win?'建议'+m.win:special?specialText:m.status==='rank'?'计算中…':m.status,note);
    decisionKey=key;
    if(!m.state)paintGuide(null);
    else if(!call && !special && m.status!=='rank' && !coachJournal.needsRule() && selected!=='other'){
      const guideVersion=version;
      chrome.runtime.sendMessage({...m.state,kind:'guide',history:currentHandHistory(m.state),display:win?'win':''}).then(res=>{
        if(stillCurrent(guideVersion))showGuide(res?.guide);
      }).catch(()=>{if(version===guideVersion)paintGuide(null);});
    }
    if(!call && !win && !special && m.status!=='rank') return;
    const token=version;
    // Keep the original countdown across tab changes. Without a reported
    // clock, the next table event or disconnect invalidates the offer.
    const timing=decisionWindow(m);
    if(m.budget>0)deadline=timing.tableEnd-350;
    if(!armDeadline(token))return;
    if(timing.baseEnd!==null){turnClock=timing;refreshClock();}
    if(win){
      render('建议'+m.win,[m.tile?tileName(m.tile):'',offer,kanText].filter(Boolean).join(' · '),'牌桌可和');
      if(cursor){unrecorded={cursor,display:{source:'rules',phase:'direct',action:m.win==='荣和'?'ron':'tsumo',eventRule:selected,elapsedMs:0}};recordVisible();}
      return;
    }
    if(coachJournal.needsRule()){
      render('请选择本场玩法','开局亮了至少三张指示牌，请在下方选择牌桌的活动名称。');
      return;
    }
    if(selected==='other'){
      render('本场活动建议已暂停','当前支持宝牌双刃、宝牌狂热和咏唱之战。');return;
    }
    if(special)render(specialText,'正在比较牌桌选项');
    if(call) render(offer,'正在比较鸣牌和跳过');
    const extras=[specialText,m.reach?'可立直':''].filter(Boolean).join(' · ');
    if(extras && !call && !special)render('计算中…',extras);
    function paintChoice(result,hint=''){
      const a=result?.advice,cloud=!!result?.cloudReceipt;
      const elapsed=Math.round(performance.now()-(m.receivedAt??m.start));
      const indicator=cloud?[hint,result.engine,(elapsed/1000).toFixed(2)+' 秒'].filter(Boolean).join(' · '):hint;
      const badge=[indicator,result?.guide?.valueHint].filter(Boolean).join(' · ');
      if(!a){
        if(result?.note){render(result.note,extras,badge);return;}
        if(special){showGuide(result?.guide);render(specialText,'请看牌桌上的可选操作',badge);}
        else render(result?.note||(call?offer:'本巡没有可靠建议'),extras,badge);
        return;
      }
      showGuide(result.guide);
      if(result.review)lastChoice={round:m.state.roundNumber,step:m.state.step,source:result.engine,origin:a.origin,review:result.review,seen:!document.hidden};
      const source=cloud?'':result.engine+' · '+elapsed+' ms';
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
      if(a.furiten)details.push('舍牌振听');
      if(extras)details.push(extras);
      if(source)details.push(source);
      const cues=badge?[badge]:[];
      if(a.threatCount){
        const names=m.state.players===4?['自己','下家','对家','上家']:['自己','下家','上家'];
        const nameOf=i=>names[(i-m.state.seat+names.length)%names.length];
        const safe=(a.safeSeats||[]).map(nameOf).join('、'),unsafe=(a.riskSeats||[]).map(nameOf).join('、');
        cues.push(result.guide?.defenseTile?'若守可打'+tileName(result.guide.defenseTile):
          a.defense?'先守':a.distance===0?'保持听牌':unsafe?'注意放铳':'稳住牌形');
        if(safe)cues.push(safe+'现物');if(unsafe)cues.push(unsafe+'仍有风险');
        if(m.state.scores[m.state.seat]<=8000)cues.push('余 '+m.state.scores[m.state.seat]+' 点');
      }
      if(m.selfKans?.length && (cloud||result.engine==='本机 S42'))cues.push('本巡不杠');
      const action=a.reach?'建议立直 · 打 ':a.reach===false && m.reach?'建议默听 · 打 ':'建议打 ';
      const cut=a.origin==='drawn'?' · 摸切':a.heldCopy?' · 手切旧牌':a.origin==='held'?' · 手切':'';
      render(action+tileName(a.discard)+cut,details.join(' · '),cues.join(' · '),!!a.defense);
    }
    function displayChoice(result,hint,phase,reason=null){
      paintChoice(result,hint);
      const a=result?.advice,receipt=result?.cloudReceipt,action=a&&actionText(a);
      cue.dataset.transport=receipt?.transport||'';cue.dataset.tier=receipt?.tier||'';
      if(!cursor || !action)return;
      unrecorded={cursor,display:{phase,action,reason,eventRule:selected,
        source:receipt?'cloud':result.engine==='本机 S42'?'s42':eventName||['本机规则','本机打点策略'].includes(result.engine)||m.state.players!==4?'rules':'v1',
        requestedModel:receipt?.requested,reportedModel:receipt?.reported,reportedTier:receipt?.tier,transport:receipt?.transport,
        elapsedMs:Math.round(performance.now()-(m.receivedAt??m.start))}};
      recordVisible();
    }
    try{
      const cloudStop=timing.stop;
      const remaining=Math.max(0,cloudStop-performance.now()-60);
      const result=await chrome.runtime.sendMessage({...m.state,kind:special?m.status:m.state.kind,
        history,modelWaitMs:Math.min(200,Math.max(0,deadline-performance.now()-35)),
        planWaitMs:remaining,planExpiresAt:Date.now()+remaining,cloudForeground:!document.hidden});
      if(!stillCurrent(token)){release(result?.cloudTicket);return;}
      const waiting=result?.cloudTicket;
      const first=eventName?'活动规则，可立即打':result?.engine==='本机 S42'?'本机 S42，可立即打':result?.engine==='本机打点策略'?'本机打点，可立即打':m.state.players===3?'三麻规则，可立即打':'本机暂选，可立即打';
      const label=waiting?first+' · 等云端':result?.cloudNote?'本机 · '+result.cloudNote:'';
      displayChoice(result,label,result?.cloudReceipt?'cloud':waiting?'pending':result?.cloudNote?'fallback':'local',
        result?.cloudReceipt?.fromStep!=null?'meld_follow':null);
      if(waiting){
        activeCloudTicket=waiting;
        const expire=()=>{
          if(activeCloudTicket!==waiting || !stillCurrent(token))return;
          release(waiting);activeCloudTicket=null;onVisibleCloud=null;clearTimeout(cloudTimer);
          displayChoice(result,timing.short?'本机 · 已留出点击时间':'本机 · 云端等待已结束，可立即打',
            timing.short?'fallback':'timeout',timing.short?'short_clock':'timeout');
        };
        cloudTimer=setTimeout(expire,Math.max(0,cloudStop-performance.now()));
        onVisibleCloud=async()=>{
          if(!stillCurrent(token)||document.hidden)return;
          onVisibleCloud=null;
          try{
            const remote=await chrome.runtime.sendMessage({kind:'cloud-result',ticket:waiting});
            const deliver=()=>{
              if(!stillCurrent(token) || activeCloudTicket!==waiting)return;
              if(performance.now()>=cloudStop || remote?.cloudCode==='timeout'){expire();return;}
              if(document.hidden){onVisibleCloud=deliver;return;}
              clearTimeout(cloudTimer);activeCloudTicket=null;onVisibleCloud=null;
              if(remote?.advice)displayChoice(remote,result?.advice && actionText(remote.advice)!==actionText(result.advice)?'已改选':'','cloud');
              else displayChoice(result,'本机 · '+(remote?.cloudNote||'云端未连接'),'fallback',remote?.cloudCode||null);
            };
            deliver();
          }catch{if(stillCurrent(token) && activeCloudTicket===waiting){
            clearTimeout(cloudTimer);activeCloudTicket=null;displayChoice(result,'本机 · 云端未连接','fallback','connection');
          }}
        };
        void onVisibleCloud();
      }
    }catch{if(stillCurrent(token))render(call?offer:'计算服务未就绪',extras);}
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
