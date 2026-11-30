(()=>{
  const $=id=>document.getElementById(id);
  const controls=['signin','model','enable','disconnect','local','refresh','ahead','turnEffort','aheadEffort','useBank'];
  const port=chrome.runtime.connect({name:'riichi-plan-settings'});
  let working=false,latest=null;
  const selected=()=>latest?.models?.find(m=>m.slug===$('model').value);
  const draft=()=>({turn:$('turnEffort').value,ahead:$('aheadEffort').value,useBank:$('useBank').checked});
  const seconds=ms=>String(Math.round(ms/10)/100);
  function setBusy(on){working=on;for(const id of controls)$(id).disabled=on;}
  function call(action,extra={}){return chrome.runtime.sendMessage({kind:'plan-settings',action,...extra});}
  function limits(changed=false){
    const row=selected(),p=draft(),turn=coachReasoning.entry(p.turn),ahead=coachReasoning.entry(p.ahead);
    const can=!!row&&latest?.sharing===true&&!working,tunable=coachReasoning.choices(row).length>0;
    $('model').disabled=!can;$('enable').disabled=!can;
    $('turnEffort').disabled=!can||!tunable;$('aheadEffort').disabled=!can||!tunable||!$('ahead').checked;
    $('ahead').disabled=!can;$('useBank').disabled=!can||!tunable;
    $('turnHint').textContent=tunable?'该档最多等 '+seconds(turn.turn)+' 秒':'按模型默认档位请求';
    $('aheadHint').textContent=$('ahead').checked?'对手回合最多算 '+seconds(ahead.ahead)+' 秒':'开启提前推演后生效';
    const timing=coachReasoning.window({start:0,budget:25000,baseMs:5000,bankMs:20000},p,0);
    const bank=Math.max(0,timing.stop-5000);
    $('clockExample').textContent='以 5 秒基础＋20 秒长考为例，自己回合最多等 '+seconds(timing.stop)+' 秒。'+
      (bank?'其中最多使用 '+seconds(bank)+' 秒长考。':'本例在基础时间内定牌。')+'实战会按牌桌余时缩短，留出点击时间。';
    const unavailable=coachReasoning.listed(row).filter(k=>!coachReasoning.choices(row).includes(k));
    $('catalogNote').hidden=!unavailable.length;
    $('catalogNote').textContent=unavailable.length?unavailable.map(k=>coachReasoning.entry(k).label+'（'+k+'）').join('、')+'在模型目录中列出，当前订阅推理接口暂不可用。':'';
    if(changed)$('saveState').textContent='更改待保存';
  }
  function loadModel(){
    const row=selected(),ids=coachReasoning.choices(row);
    const saved=latest?.reasoningByModel?.[row?.slug]||(row?.slug===latest?.model?latest.reasoning:null);
    const p=coachReasoning.preferences(row,saved),choices=ids.length?ids:['default'];
    for(const [id,field] of [['turnEffort','turn'],['aheadEffort','ahead']]){
      $(id).replaceChildren(...choices.map(k=>new Option(k==='default'?'模型默认':coachReasoning.entry(k).label+'（'+k+'）',k)));
      for(const k of coachReasoning.listed(row).filter(k=>!ids.includes(k))){
        const option=new Option(coachReasoning.entry(k).label+'（'+k+'，暂不可用）',k);option.disabled=true;$(id).add(option);
      }
      $(id).value=p[field];
    }
    $('useBank').checked=p.useBank;limits();
  }
  function receipt(label,r){
    if(!r)return '';
    const which=r.reportedModel?'服务回执 '+r.reportedModel:'请求 '+(r.requestedModel||'云端');
    return [label,which,coachReasoning.receipt(r.requestedEffort,r.reportedEffort),(r.ms/1000).toFixed(1)+' 秒',r.error?.message].filter(Boolean).join(' · ');
  }
  function paint(s){
    latest=s;
    const linked=s.status==='connected',cloud=s.enabled&&s.sharing;
    $('status').textContent=cloud?'当前使用 ChatGPT 订阅云端 · '+(s.error?'请查看连接状态':s.transportReady||s.networkVerified?'云端已连通':'授权已保存，正在连接'):
      s.enabled?'云端等待授权，当前使用本机建议':'当前使用本机教练';
    $('selectArea').hidden=!linked;$('ahead').checked=s.anticipate===true;
    $('signin').hidden=linked&&s.sharing;
    $('signin').querySelector('span').textContent=linked?'授权使用 ChatGPT 套餐':'使用 ChatGPT 登录';
    $('account').textContent=s.account?'已连接 '+s.account:'';
    const receipts=[receipt('最近实牌',s.lastReply),receipt('最近预案',s.lastAheadReply)].filter(Boolean);
    $('lastReply').hidden=!receipts.length;$('lastReply').textContent=receipts.join('\n');
    const models=s.models||[],model=models.find(m=>m.slug===s.model)||models.find(m=>m.slug==='gpt-6.2-sol')||models[0];
    $('model').replaceChildren(...models.map(m=>new Option(m.displayName||m.slug,m.slug)));
    if(model)$('model').value=model.slug;
    loadModel();$('saveState').textContent='';$('feedback').textContent=s.error?.message||s.reasoningNotice||'';
    if(cloud&&!s.welcome&&!$('welcome').open)$('welcome').showModal();
  }
  async function run(action,extra={}){
    if(working)return;
    setBusy(true);$('feedback').textContent='';
    if(action==='login'){$('status').textContent='请在 OpenAI 官方页面选择账号并授权…';$('cancel').hidden=false;}
    try{
      const s=await call(action,extra);setBusy(false);
      if(!s?.status){
        const fresh=action==='status'?null:await call('status');
        if(fresh?.status)paint(fresh);else if(latest)paint(latest);else $('status').textContent='本机模型连接尚未就绪';
        $('feedback').textContent=s?.error?.message||'本机连接尚未就绪，请检查连接。';return;
      }
      paint(s);
      if(action==='enable'){
        const p=s.reasoning,r=extra.reasoning;
        if(s.model===extra.model&&p&&p.turn===r.turn&&p.ahead===r.ahead&&p.useBank===r.useBank&&s.anticipate===extra.anticipate){
          $('saveState').textContent='已保存，下次判断生效';
        }else $('feedback').textContent='本机组件未确认新档位，请更新或刷新后核对。';
      }
    }catch{if(!latest)$('status').textContent='本机模型连接尚未就绪';$('feedback').textContent='当前扩展连接已失效，请刷新设置页。';}
    finally{working=false;$('refresh').disabled=false;$('cancel').hidden=true;}
  }
  $('model').onchange=()=>{loadModel();limits(true);};
  for(const id of ['turnEffort','aheadEffort','useBank','ahead'])$(id).onchange=()=>limits(true);
  $('signin').onclick=()=>run('login');$('cancel').onclick=()=>call('cancel').catch(()=>{});
  $('enable').onclick=()=>run('enable',{model:$('model').value,reasoning:draft(),anticipate:$('ahead').checked});
  $('local').onclick=()=>run('local');$('refresh').onclick=()=>run('verify');$('disconnect').onclick=()=>run('disconnect');
  $('dismiss').onclick=()=>{$('welcome').close();void run('welcome');};
  port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;});
  void run('status');
})();
