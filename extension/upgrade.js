(async()=>{
  const status=document.querySelector('#status'),next=document.querySelector('#next'),check=document.querySelector('#check'),apply=document.querySelector('#apply');
  const req=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
  async function hasOpenMatch(){
    if(!(await indexedDB.databases()).some(d=>d.name==='riichi-coach-games'))return false;
    const db=await req(indexedDB.open('riichi-coach-games'));
    try{
      if(!db.objectStoreNames.contains('games'))return false;
      const games=await req(db.transaction('games').objectStore('games').getAll());
      const latest=new Map();
      for(const game of games)if(Number.isInteger(game.tabId) && (!latest.has(game.tabId)||game.createdAt>latest.get(game.tabId).createdAt))latest.set(game.tabId,game);
      for(const g of latest.values()){
        if(g.final || Date.now()-g.createdAt>3*60*60*1000)continue;
        const tab=await chrome.tabs.get(g.tabId).catch(()=>null);
        if(tab && !tab.discarded)return true;
      }
      return false;
    }finally{db.close();}
  }
  check.onclick=()=>location.reload();
  try{
    const installed=chrome.runtime.getManifest().version;
    const packaged=await (await fetch(chrome.runtime.getURL('manifest.json'),{cache:'no-store'})).json();
    const target=packaged.version;
    if(installed!==target){
      if(!sessionStorage.getItem('coach-apply-now-'+target) && await hasOpenMatch()){
        status.textContent='已准备 '+target+'，等本场结算后更新。';
        next.textContent='保持本页打开即可。如果你已经在大厅，也可以立即更新。';
        apply.hidden=false;apply.onclick=()=>{sessionStorage.setItem('coach-apply-now-'+target,'1');location.reload();};
        setTimeout(()=>location.reload(),8000);return;
      }
      sessionStorage.removeItem('coach-apply-now-'+target);
      const previous=Number(sessionStorage.getItem('s42-reload-'+target)||0);
      if(Date.now()-previous<15000){
        status.textContent='Edge 仍加载 '+installed+'，本机文件为 '+target+'。';
        next.textContent='在扩展管理页核对是否出现新增权限提示。';check.hidden=false;return;
      }
      status.textContent='正在将 '+installed+' 更新到 '+target+'…';
      sessionStorage.setItem('s42-reload-'+target,String(Date.now()));
      const cache=await caches.open('coach-version-repair');
      // Cache Storage accepts HTTP(S) request keys. This entry is local and
      // never fetched over a network.
      await cache.put('https://riichi-coach.invalid/version-repair',new Response(JSON.stringify({target,time:Date.now()})));
      // Edge may close this tab. The new worker consumes the one-time marker.
      setTimeout(()=>location.reload(),1100);
      chrome.runtime.reload();
      return;
    }
    sessionStorage.removeItem('s42-reload-'+target);
    const result=await chrome.runtime.sendMessage({kind:'model-status'});
    status.textContent='Edge 已加载 '+installed+'。'+(result?.source||'正在连接模型')+'。';
    next.textContent='切到雀魂大厅后刷新一次，面板会显示当前版本。';
    check.hidden=false;
  }catch(error){
    status.textContent='版本检查未完成。';next.textContent=error?.message||'稍后点击重新检查。';check.hidden=false;
  }
})();
