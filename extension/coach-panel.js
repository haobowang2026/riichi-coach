function buildCoachPanel(box,root,tileName,compareDraws) {
  const storageKey='riichi-coach-layout-v1';
  const prefs={alpha:.70,compact:false,tab:'strategy'};
  try{Object.assign(prefs,JSON.parse(localStorage.getItem(storageKey)||'{}'));}catch{}
  const q=selector=>root.querySelector(selector);
  const save=()=>{try{localStorage.setItem(storageKey,JSON.stringify(prefs));}catch{}};
  box.style.cssText='all:initial;position:fixed;right:12px;top:12px;width:min(304px,calc(100vw - 12px));z-index:2147483647;pointer-events:none;';
  root.innerHTML=`<style>
    :host{color-scheme:dark}
    *,*::before,*::after{box-sizing:border-box}
    section{--ink:#f4f4e8;--soft:#cfdbd0;--muted:#b8c8bb;--accent:#b4edcf;--line:rgb(191 220 194/.23);
      display:flex;flex-direction:column;max-height:calc(100vh - 12px);max-height:calc(100dvh - 12px);overflow:hidden;
      border:1px solid var(--line);border-radius:14px;background:rgb(18 34 32/var(--alpha,.72));color:var(--ink);
      font:13px/1.5 "Inter","Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;box-shadow:0 5px 18px #101c1a38}
    [hidden]{display:none!important}
    button,select,input{font:inherit;color:inherit;pointer-events:auto}
    button{background:none;border:0;cursor:pointer;padding:0}
    button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #b9f2d1;outline-offset:-2px}
    button:hover{background:rgb(193 227 201/.12)}
    .bar{display:flex;align-items:center;gap:3px;padding:3px 5px 3px 7px;border-bottom:1px solid var(--line);flex:none}
    .grip,.decision{touch-action:none;user-select:none;cursor:grab;pointer-events:auto}
    .grip{display:flex;align-items:center;gap:8px;align-self:stretch;min-height:36px;min-width:0;flex:1;border-radius:7px;padding:0 7px;
      color:var(--soft);font-size:12px;font-weight:650;letter-spacing:.08em;text-align:left}
    .knurl{width:10px;height:14px;flex:none;background:radial-gradient(circle,#a4bbae 1.2px,transparent 1.45px) 0 0 / 5px 5px}
    .dragging .grip,.dragging .decision{cursor:grabbing}
    .icon{display:grid;place-items:center;width:32px;height:32px;border-radius:7px;color:var(--soft)}
    .fold i{width:9px;height:9px;border:solid currentColor;border-width:0 1.6px 1.6px 0;transform:translateY(2px) rotate(225deg)}
    .compact .fold i{transform:translateY(-2px) rotate(45deg)}
    .tune i{width:15px;height:12px;position:relative;background:linear-gradient(currentColor,currentColor) left 2px/100% 1.4px no-repeat,
      linear-gradient(currentColor,currentColor) left 9px/100% 1.4px no-repeat}
    .tune i::before,.tune i::after{content:"";position:absolute;top:0;left:4px;width:3px;height:6px;border-radius:1px;background:currentColor}
    .tune i::after{top:7px;left:10px}.tune[aria-expanded="true"]{color:var(--accent);background:rgb(149 207 173/.15)}
    .decision{flex:none;padding:12px 15px 10px;background:linear-gradient(110deg,rgb(164 213 176/.08),transparent 85%)}
    .headline{display:flex;align-items:center;gap:11px}
    strong{display:block;min-width:0;font-size:clamp(18px,2.3vw,23px);line-height:1.24;font-weight:680;letter-spacing:.015em;overflow-wrap:anywhere}
    section[data-view="waiting"] strong,section[data-view="neutral"] strong{font-size:17px;line-height:1.38}
    .tile{position:relative;display:inline-flex;flex:none;flex-direction:column;align-items:center;justify-content:center;width:38px;height:48px;border-radius:5px;
      background:#f4f0dc;color:#394b3f;box-shadow:inset 0 -3px #9fb6a3,0 1px 3px #0003;font-family:"Microsoft YaHei","PingFang SC",sans-serif}
    .tile .figure{font-size:23px;font-weight:700;line-height:1.1}.tile .suit{font-size:10px;font-weight:700;line-height:1.2}
    .tile[data-suit="m"] .suit,.tile[data-face="7z"]{color:#994138}.tile[data-suit="p"]{color:#315c82}.tile[data-suit="s"],.tile[data-face="6z"]{color:#277151}
    .tile[data-suit="z"] .figure{font-size:25px}.tile[data-red="true"]{color:#a83428}
    .tile[data-red="true"]::after{content:"赤";position:absolute;right:2px;top:1px;font:700 8px/1.2 sans-serif;color:#a83428}
    small{display:block;margin-top:5px;color:var(--soft);font-size:12px;line-height:1.45;overflow-wrap:anywhere}
    small:empty{display:none}.branches{display:grid;gap:3px;margin-top:7px}
    .branch{display:grid;grid-template-columns:auto 12px minmax(0,1fr);gap:6px;align-items:baseline}
    .branch i{font-style:normal;color:var(--muted)}.branch b{font-weight:560;color:var(--ink)}.branch span{color:var(--soft)}
    .cue{display:flex;gap:6px;align-items:baseline;margin-top:6px;color:var(--accent);font-size:11.5px;line-height:1.4;overflow-wrap:anywhere}
    .cue::before{content:"";display:inline-block;flex:none;width:6px;height:6px;border-radius:50%;background:currentColor;transform:translateY(-1px)}
    .cue[data-guard="true"]{color:#ffd397}
    .cue[data-state="waiting"]{color:#ffdaa2}
    .turn-clock{--clock-fraction:1;position:relative;margin-top:8px;padding-bottom:5px;color:var(--soft);font-size:11.5px;font-variant-numeric:tabular-nums}
    .turn-clock::before,.turn-clock::after{content:"";position:absolute;left:0;bottom:0;width:100%;height:2px;border-radius:4px;background:var(--line)}
    .turn-clock::after{background:#9dcdb1;transform:scaleX(var(--clock-fraction));transform-origin:left}
    .turn-clock[data-urgent="true"]{color:#ffda9d}.turn-clock[data-urgent="true"]::after{background:#ffcf83}
    .more{display:flex;min-height:0;flex-direction:column;border-top:1px solid var(--line)}
    .tabs{display:flex;gap:3px;margin:7px 12px 2px;width:fit-content;flex:none;padding:2px;border-radius:7px;background:rgb(5 17 17/.26)}
    .tabs button{padding:3px 12px;border-radius:5px;font-size:11.5px;color:var(--muted)}
    .tabs button[aria-selected="true"]{color:var(--ink);background:#b5d6bd24}
    .scroll{min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#8eaaa381 transparent;overscroll-behavior:contain}
    .more.scrollable .scroll{pointer-events:auto}
    .page{padding:3px 15px 9px}.block+.block{margin-top:7px}
    h4{margin:0 0 1px;color:var(--muted);line-height:1.45;font-family:inherit;font-size:10.5px;font-weight:550;letter-spacing:.05em}
    p{margin:0}.lesson,.main,.high,.situation,.foes{font-size:12.5px}.lesson{color:#f3e9c9}.high{color:#d7e9ce}
    .foes p+p{margin-top:4px}.review{margin-top:7px}.show-review{font-size:11.5px;color:var(--accent);border-bottom:1px dotted var(--line)}
    .draw-rows{display:grid;gap:6px;margin:6px 0}.draw-row{padding:5px 8px;border-left:2px solid var(--line);background:rgb(8 23 22/.26);border-radius:3px}
    .draw-row:first-child{border-color:var(--accent)}.draw-row b{font-weight:650}.draw-row p{font-variant-numeric:tabular-nums;color:var(--soft);font-size:12px}
    .draw-detail{font-size:11.5px}.draw-detail summary{cursor:pointer;color:var(--accent);pointer-events:auto}
    .draw-detail p{margin:3px 0}.draw-note{margin-top:5px;color:var(--muted);font-size:11px}
    .south-paths table{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
    .south-paths th,.south-paths td{text-align:right;padding:2px 0}
    .south-paths th{font-weight:500;color:var(--muted)}.south-paths th:first-child,.south-paths td:first-child{text-align:left}
    .south-paths tr[data-chosen="true"]{color:var(--accent);font-weight:650}
    .foot,.settings{flex:none;border-top:1px solid var(--line);padding:6px 13px}
    .rule-row{display:flex;align-items:center;flex-wrap:wrap;gap:7px;color:var(--muted);font-size:11.5px}
    .rule-row+.rule-row:not([hidden]){margin-top:4px}.rule-row select{max-width:174px;min-height:23px;border:0;border-radius:5px;background:#213933;color:var(--soft);padding:0 3px}
    .event-note{font-size:11.5px;color:var(--accent);margin-top:3px}
    .settings{display:grid;gap:6px;background:#0a1c182d}.settings label{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--soft)}
    .settings input{width:96px;accent-color:#a7dfb9}.settings .actions{display:flex;gap:8px}
    .settings button{border:1px solid var(--line);border-radius:5px;min-height:26px;padding:2px 8px;font-size:11.5px;color:var(--soft)}
    .compact .more,.compact .foot,.compact small{display:none}.compact .decision{padding:8px 13px}.compact .tile{width:30px;height:38px}
    .compact .tile .figure{font-size:19px}.compact strong{font-size:19px}.compact .cue{margin-top:4px}
    .compact.needs-rule .foot{display:block}
    @media(max-height:370px){.decision{padding-block:6px}.bar{padding-block:1px}.grip{min-height:27px}.foot{padding-block:3px}}
    @media(forced-colors:active){section,.tile{border:1px solid CanvasText}.tabs button[aria-selected="true"]{outline:1px solid Highlight}}
  </style><section data-view="neutral" role="region" aria-label="雀魂教练">
    <header class="bar"><button type="button" class="grip" aria-label="拖动面板，方向键微调" title="拖动面板，方向键微调，Shift 加速"><i class="knurl" aria-hidden="true"></i><span>雀魂教练</span></button>
      <button class="icon tune" type="button" aria-label="面板设置" aria-controls="appearance" aria-expanded="false" title="面板设置"><i aria-hidden="true"></i></button>
      <button class="icon fold" type="button" aria-label="收起详情" title="收起或展开详情"><i aria-hidden="true"></i></button></header>
    <div class="decision"><div class="headline"><span class="tile" aria-hidden="true" hidden><span class="figure"></span><span class="suit"></span></span><strong role="status" aria-live="polite"></strong></div>
      <small></small><div class="cue" hidden></div><div class="turn-clock" hidden></div></div>
    <div class="more" hidden><div role="tablist" aria-label="提示详情" class="tabs">
      <button type="button" role="tab" id="tab-strategy" aria-controls="pane-strategy" data-tab="strategy">牌路</button>
      <button type="button" role="tab" id="tab-table" aria-controls="pane-table" data-tab="table">桌况</button>
      <button type="button" role="tab" id="tab-draws" aria-controls="pane-draws" data-tab="draws" hidden>推演</button></div>
      <div class="scroll"><div class="page" role="tabpanel" id="pane-strategy" aria-labelledby="tab-strategy">
        <div class="block"><h4>这一巡怎么打</h4><p class="lesson"></p></div><div class="block"><h4>主攻思路</h4><p class="main"></p></div>
        <div class="block high-block"><h4 class="high-title">大牌机会</h4><p class="high"></p></div>
        <div class="block south-paths" hidden><h4>第一摸听牌，第二摸自摸</h4>
          <table aria-label="三人南两摸打点比较"><thead><tr><th>弃牌</th><th>满贯及以上</th><th>全部自摸</th></tr></thead><tbody></tbody></table>
          <p class="draw-note"></p></div></div>
      <div class="page" role="tabpanel" id="pane-table" aria-labelledby="tab-table" hidden>
        <div class="block"><h4>我的顺位</h4><p class="situation"></p></div><div class="block"><h4>对手动向</h4><div class="foes"></div></div></div>
      <div class="page" role="tabpanel" id="pane-draws" aria-labelledby="tab-draws" hidden>
        <label class="rule-row draw-compare">比较弃牌 <select aria-label="比较弃牌"></select></label>
        <div class="draw-rows"></div><details class="draw-detail"><summary>有效牌与后续切法</summary><div></div></details>
        <p class="draw-note"></p><p class="draw-status" role="status"></p></div>
      <div class="page review" hidden><button type="button" class="show-review" aria-expanded="false">上巡回看</button><p class="review-line" hidden></p></div></div></div>
    <div class="foot"><label class="rule-row">本场玩法 <select class="rule-select" aria-label="本场玩法"></select></label><p class="event-note" hidden></p></div>
    <div class="settings" id="appearance" hidden><label>底色浓度 <input aria-label="底色浓度" type="range" min="25" max="95" step="5"></label>
    <div class="actions"><button class="plan-settings" type="button">模型设置</button><button class="home" type="button">回到右侧</button></div></div>
  </section>`;
  const section=q('section'),more=q('.more'),scroll=q('.scroll'),grip=q('.grip'),appearance=q('.settings');
  const clamp=(v,max)=>Math.max(0,Math.min(v,Math.max(0,max)));
  let drag=null,frame=0;
  function size(){return {w:box.offsetWidth,h:box.offsetHeight};}
  function put(x,y,dimensions=size()){
    const left=clamp(x,innerWidth-dimensions.w),top=clamp(y,innerHeight-dimensions.h);
    box.style.right='auto';box.style.left=left+'px';box.style.top=top+'px';
    return {left,top};
  }
  function remember(left,top){
    prefs.position={left,top,vw:innerWidth,vh:innerHeight};
    const d=size();
    prefs.x=left/Math.max(1,innerWidth-d.w);prefs.y=top/Math.max(1,innerHeight-d.h);
    save();
  }
  function restore(){
    if(drag||!box.isConnected)return;
    const p=prefs.position;
    if(p&&[p.left,p.top,p.vw,p.vh].every(Number.isFinite)&&p.vw>0&&p.vh>0){
      put(p.left*innerWidth/p.vw,p.top*innerHeight/p.vh);
    }else if(Number.isFinite(prefs.x)&&Number.isFinite(prefs.y)){
      const d=size(),pos=put(prefs.x*Math.max(0,innerWidth-d.w),prefs.y*Math.max(0,innerHeight-d.h),d);
      remember(pos.left,pos.top);
    }else{box.style.left='auto';box.style.right='12px';box.style.top='12px';}
  }
  function home(){
    delete prefs.position;delete prefs.x;delete prefs.y;save();restore();
  }
  function scrollable(){more.classList.toggle('scrollable',scroll.scrollHeight>scroll.clientHeight+1);}
  function paintDrag(){
    frame=0;if(!drag)return;
    const left=clamp(drag.x-drag.dx,innerWidth-drag.w),top=clamp(drag.y-drag.dy,innerHeight-drag.h);
    box.style.transform='translate3d('+(left-drag.left)+'px,'+(top-drag.top)+'px,0)';
  }
  function finish(e,cancel=false){
    if(!drag||(e&&e.pointerId!==undefined&&e.pointerId!==drag.id))return;
    const d=drag;drag=null;cancelAnimationFrame(frame);frame=0;
    const x=e?.type==='pointerup'?e.clientX:d.x,y=e?.type==='pointerup'?e.clientY:d.y;
    const pos=put(cancel?d.left:x-d.dx,cancel?d.top:y-d.dy);
    box.style.removeProperty('transform');box.style.removeProperty('will-change');section.classList.remove('dragging');
    if(d.target.hasPointerCapture?.(d.id))d.target.releasePointerCapture(d.id);
    if(!cancel&&(Math.abs(x-d.startX)+Math.abs(y-d.startY)>1))remember(pos.left,pos.top);
    else restore();
  }
  function start(e){
    if(drag||e.button!==0||e.isPrimary===false)return;
    const r=box.getBoundingClientRect(),target=e.currentTarget;
    try{target.setPointerCapture(e.pointerId);}catch{}
    if(target===grip)grip.focus({preventScroll:true});
    drag={target,id:e.pointerId,left:r.left,top:r.top,w:r.width,h:r.height,dx:e.clientX-r.left,dy:e.clientY-r.top,
      startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY};
    put(r.left,r.top,{w:r.width,h:r.height});box.style.willChange='transform';section.classList.add('dragging');
    e.preventDefault();e.stopPropagation();
  }
  for(const handle of [grip,q('.decision')]){
    handle.addEventListener('pointerdown',start);
    handle.addEventListener('click',e=>e.stopPropagation());
  }
  // Keep the active gesture even when moving rapidly across the game canvas
  // changes the pointer's hit target before Edge commits pointer capture.
  addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(e.pointerType==='mouse'&&!e.buttons){finish(e);return;}
    drag.x=e.clientX;drag.y=e.clientY;if(!frame)frame=requestAnimationFrame(paintDrag);
    e.stopPropagation();
  },true);
  for(const type of ['pointerup','pointercancel']){
    addEventListener(type,e=>{if(drag?.id===e.pointerId){e.stopPropagation();finish(e);}},true);
  }
  grip.addEventListener('keydown',e=>{
    const step=e.shiftKey?16:4,deltas={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
    if(!deltas[e.key]||drag)return;e.preventDefault();e.stopPropagation();
    const r=box.getBoundingClientRect(),[x,y]=deltas[e.key],p=put(r.left+x,r.top+y);remember(p.left,p.top);
  });
  addEventListener('keydown',e=>{if(drag&&e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(null,true);}},true);
  addEventListener('blur',()=>finish(null));
  addEventListener('pagehide',()=>finish(null));
  function fold(){
    section.classList.toggle('compact',!!prefs.compact);
    q('.fold').setAttribute('aria-expanded',String(!prefs.compact));
    q('.fold').setAttribute('aria-label',prefs.compact?'展开详情':'收起详情');
  }
  q('.fold').onclick=()=>{prefs.compact=!prefs.compact;fold();save();restore();};
  q('.tune').onclick=()=>{appearance.hidden=!appearance.hidden;q('.tune').setAttribute('aria-expanded',String(!appearance.hidden));restore();};
  q('.home').onclick=home;
  const tabs=[...root.querySelectorAll('[role=tab]')];
  const drawTab=q('#tab-draws'),comparison=q('.draw-compare select'),drawStatus=q('.draw-status');
  let initialForecast=null,shownForecast=null,requestId=0;
  const pct=p=>(p*100).toFixed(1)+'%';
  function displayForecast(f){
    shownForecast=f;
    const rows=[],details=[];
    const line=(parent,tag,text)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);};
    for(const [i,r] of f.rows.entries()){
      const row=document.createElement('div');row.className='draw-row';
      const goal=r.distance===0?'普通自摸':'进张';
      line(row,'b',(i?'比较':'建议')+'打'+tileName(r.tile)+' · '+(r.distance?r.distance+'向听':'听牌'));
      line(row,'p','下一摸'+goal+' '+pct(r.first)+(r.second==null?'':' · 两摸内'+goal+' '+pct(r.second)));
      if(r.both!=null)line(row,'p',(r.distance===1?'先听牌再自摸 ':'两摸连续推进 ')+pct(r.both));
      const costs=[r.bonusLost?'打出'+r.bonusLost+'番宝牌':'',...(r.safety||[]).map(x=>x.opponent+'立直'+(x.safe?'现物':'未确认安全'))].filter(Boolean);
      if(costs.length)line(row,'p',costs.join(' · '));
      rows.push(row);
      const info=document.createElement('div');
      line(info,'p','打'+tileName(r.tile)+'后，'+(r.gains?.length?r.gains.map(g=>tileName(g.tile)+'×'+g.left).join('、'):'当前没有有效活张')+'。');
      for(const b of r.branches||[]){
        line(info,'p','摸'+tileName(b.draw)+' → 打'+tileName(b.follow)+'，下摸'+(r.distance===1?'可自摸':'可再进张')+'的牌未见'+b.outs+'枚。');
      }
      details.push(info);
    }
    q('.draw-rows').replaceChildren(...rows);q('.draw-detail div').replaceChildren(...details);
    q('.draw-note').textContent='从'+f.unseen+'枚未见牌中等可能抽取，假设期间无人鸣牌或和牌，未进张时摸切。自摸按常规役计算。'+
      (f.draws===1?'余牌只够再摸一次。':'')+(f.draws===2&&f.rows.some(r=>r.distance>0&&r.both==null)?'连续推进的部分分支尚未算完。':'');
  }
  async function compare(tile){
    const seq=++requestId;drawStatus.textContent='正在比较…';
    try{
      const f=await compareDraws(tile);
      if(seq!==requestId)return;
      if(!f||f.rows[1]?.tile!==tile)throw Error();
      displayForecast(f);drawStatus.textContent='';
    }catch{
      if(seq!==requestId)return;
      comparison.value=shownForecast?.rows[1]?.tile||'';drawStatus.textContent='当前操作已变化或比较未完成。';
    }
  }
  comparison.onchange=()=>compare(comparison.value);
  function pane(name,persist=false){
    if(persist)prefs.tab=name;
    const visible=tabs.filter(t=>!t.hidden),selected=visible.find(t=>t.dataset.tab===name)||visible[0];
    for(const tab of tabs){
      const active=tab===selected;
      tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;
      q('#'+tab.getAttribute('aria-controls')).hidden=!active;
    }
    scroll.scrollTop=0;scrollable();if(persist)save();
  }
  for(const tab of tabs){
    tab.onclick=()=>pane(tab.dataset.tab,true);
    tab.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();const visible=tabs.filter(t=>!t.hidden),i=visible.indexOf(tab);
      const next=e.key==='Home'?visible[0]:e.key==='End'?visible.at(-1):visible[(i+(e.key==='ArrowRight'?1:-1)+visible.length)%visible.length];
      pane(next.dataset.tab,true);next.focus();
    };
  }
  q('.show-review').onclick=()=>{
    prefs.review=!prefs.review;q('.review-line').hidden=!prefs.review;
    q('.show-review').setAttribute('aria-expanded',String(!!prefs.review));save();scrollable();
  };
  q('.plan-settings').onclick=()=>{
    if(window.chrome?.webview)window.chrome.webview.postMessage('riichi-coach:settings');
    else chrome.runtime.sendMessage({kind:'open-plan-settings'}).catch(()=>{});
  };
  const slider=q('input[type=range]');slider.value=String(Math.round(100*(Number(prefs.alpha)||.70)));
  function opacity(){prefs.alpha=Number(slider.value)/100;box.style.setProperty('--alpha',String(prefs.alpha));}
  slider.oninput=opacity;slider.onchange=save;opacity();fold();pane(prefs.tab);
  addEventListener('resize',restore);
  new ResizeObserver(()=>{
    if(drag){const d=size();drag.w=d.w;drag.h=d.h;if(!frame)frame=requestAnimationFrame(paintDrag);}
    else restore();
    scrollable();
  }).observe(box);
  requestAnimationFrame(restore);
  return data=>{
    const f=data?.drawForecast||null;
    if(f!==initialForecast){
      initialForecast=f;shownForecast=null;requestId++;drawStatus.textContent='';drawTab.hidden=!f;q('.draw-detail').open=false;
      if(f){
        const otherTiles=f.choices.filter(t=>t!==f.rows[0].tile);
        comparison.replaceChildren(...otherTiles.map(t=>new Option(tileName(t),t)));
        q('.draw-compare').hidden=!otherTiles.length;
        comparison.value=f.rows[1]?.tile||'';displayForecast(f);
      }
      pane(prefs.tab);
    }
    more.hidden=!data;
    const note=q('.event-note');note.textContent=data?.eventLine||'';note.hidden=!note.textContent;
    if(!data)return;
    q('.lesson').textContent=data.lesson;q('.situation').textContent=data.situation;
    q('.main').textContent=data.main;q('.high').textContent=data.high;q('.high-block').hidden=!data.high;
    const south=data.southLookahead,paths=q('.south-paths');
    paths.hidden=!south?.rows?.length;
    if(!paths.hidden){
      paths.querySelector('.draw-note').textContent='按未见牌等可能抽取，假设途中无人鸣牌或和牌。'+
        (south.rankedRedFives?'已按剩余张数分别计算赤五筒和赤五条。':'未来的五筒和五条按普通五估算。')+'可立直时计入立直，里宝未计。';
      const percent=n=>(100*n/south.denominator).toFixed(2)+'%';
      paths.querySelector('tbody').replaceChildren(...south.rows.map(r=>{
        const tr=document.createElement('tr'),chosen=r.tile===south.selected;tr.dataset.chosen=String(chosen);
        for(const value of [(chosen?'建议打':'打')+tileName(r.tile),percent(r.bigPaths),percent(r.winPaths)]){
          const td=document.createElement('td');td.textContent=value;tr.append(td);
        }
        return tr;
      }));
    }
    q('.review').hidden=!data.review;q('.review-line').hidden=!prefs.review;
    q('.show-review').setAttribute('aria-expanded',String(!!prefs.review));q('.review-line').textContent=data.review||'';
    q('.foes').replaceChildren(...data.opponents.map(text=>{const p=document.createElement('p');p.textContent=text;return p;}));
    scrollable();
  };
}
