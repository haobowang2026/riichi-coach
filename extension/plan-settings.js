(()=>{
  const $=id=>document.getElementById(id);
  const controls=['signin','model','enable','disconnect','local','refresh','ahead'];
  const port=chrome.runtime.connect({name:'riichi-plan-settings'});
  let working=false;
  function setBusy(on){
    working=on;for(const id of controls)$(id).disabled=on;
  }
  async function call(action,extra={}){
    return await chrome.runtime.sendMessage({kind:'plan-settings',action,...extra});
  }
  function paint(s){
    const linked=s.status==='connected',cloud=s.enabled&&s.sharing;
    $('status').textContent=cloud?'当前使用 ChatGPT 订阅云端 · '+(s.error?'请查看连接状态':s.transportReady||s.networkVerified?'云端已连通':'授权已保存，正在连接'):
      s.enabled?'云端等待授权，当前使用本机建议':'当前使用本机教练';
    $('selectArea').hidden=!linked;
    $('aheadArea').hidden=$('aheadHelp').hidden=!cloud;
    $('ahead').checked=s.anticipate===true;
    $('signin').hidden=linked&&s.sharing;
    $('signin').querySelector('span').textContent=linked?'授权使用 ChatGPT 套餐':'使用 ChatGPT 登录';
    $('account').textContent=s.account?'已连接 '+s.account:'';
    const receipt=s.lastReply;$('lastReply').hidden=!receipt;
    if(receipt){
      const which=receipt.reportedModel?'服务回执 '+receipt.reportedModel:'请求 '+(receipt.requestedModel||'云端');
      $('lastReply').textContent=['最近一次',which,(receipt.ms/1000).toFixed(1)+' 秒',receipt.error?.message].filter(Boolean).join(' · ');
    }
    const models=s.models||[];
    const selected=models.find(m=>m.slug===s.model)||models.find(m=>m.slug==='gpt-6.2-sol')||models[0];
    $('model').replaceChildren(...models.map(m=>new Option(m.displayName||m.slug,m.slug)));
    if(selected)$('model').value=selected.slug;
    $('model').disabled=!s.sharing||!models.length;$('enable').disabled=$('model').disabled;
    $('feedback').textContent=s.error?.message||'';
    if(cloud && !s.welcome && !$('welcome').open)$('welcome').showModal();
  }
  async function run(action,extra={}){
    if(working)return;setBusy(true);$('feedback').textContent='';
    if(action==='login'){$('status').textContent='请在 OpenAI 官方页面选择账号并授权…';$('cancel').hidden=false;}
    try{
      const data=await call(action,extra);setBusy(false);
      if(!data?.status){
        if(action!=='status'){const latest=await call('status');if(latest?.status)paint(latest);}
        $('feedback').textContent=data?.error?.message||'本机连接尚未就绪，请检查连接。';return;
      }
      paint(data);
    }catch{$('feedback').textContent='当前扩展连接已失效，请刷新设置页。';}
    finally{working=false;$('refresh').disabled=false;$('cancel').hidden=true;}
  }
  $('signin').onclick=()=>run('login');$('cancel').onclick=()=>call('cancel').catch(()=>{});
  $('enable').onclick=()=>run('enable',{model:$('model').value});$('local').onclick=()=>run('local');
  $('refresh').onclick=()=>run('verify');$('disconnect').onclick=()=>run('disconnect');
  $('ahead').onchange=()=>run('anticipate',{enabled:$('ahead').checked});
  $('dismiss').onclick=()=>{$('welcome').close();void run('welcome');};
  port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;});
  void run('status');
})();
