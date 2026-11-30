function buildCoachPanel(box,root) {
  const storageKey='riichi-coach-layout-v1';
  let prefs={alpha:0.65,compact:false};
  try{Object.assign(prefs,JSON.parse(localStorage.getItem(storageKey)||'{}'));}catch{}
  function save(){try{localStorage.setItem(storageKey,JSON.stringify(prefs));}catch{}}
  box.style.cssText='all:initial;position:fixed;right:12px;top:12px;z-index:2147483647;pointer-events:none;width:min(306px,calc(100vw - 16px));';
  root.innerHTML=`<style>
    :host{color-scheme:dark}section{box-sizing:border-box;color:#f0f5f4;background:rgb(15 28 35 / var(--alpha,.65));border:1px solid #bbd7d441;border-radius:9px;padding:12px 13px 10px;font:13px/1.45 system-ui,"Microsoft YaHei",sans-serif;text-shadow:0 1px 2px #162125;box-shadow:0 2px 10px #0002;max-height:calc(100vh - 16px);overflow:hidden}
    section{display:flex;flex-direction:column}strong{display:block;margin-right:55px;font-size:18px;font-weight:650}
    .cue{margin:3px 0 0;font-size:12px;color:#bcebdc}.cue[data-guard="true"]{color:#ffe0a0}
    .turn-clock{margin-top:2px;font-size:12px;color:#d6dfde;font-variant-numeric:tabular-nums}.turn-clock[data-urgent="true"]{color:#ffe0a0}
    small{display:block;font-size:12px;color:#e1ebe9;margin-top:3px}
    .tools{position:absolute;right:7px;top:8px;display:flex;gap:2px}
    button,input,select{pointer-events:auto}button{height:26px;min-width:26px;background:#16303888;color:white;border:1px solid #c3e1df55;border-radius:4px;line-height:20px;cursor:pointer}
    .rule-row{display:flex;align-items:center;gap:6px;margin-top:5px;font-size:12px;color:#d6dfde}.rule-row select{font:inherit;max-width:175px;color:#fff;background:#213b43;border:1px solid #c3e1df55;border-radius:4px}
    .grip{cursor:grab;touch-action:none}.grip:active{cursor:grabbing}
    h4{font-size:11px;letter-spacing:.06em;color:#a5ead4;margin:8px 0 2px}
    p{margin:1px 0} .more{margin-top:6px;border-top:1px solid #c3e1df3d;min-height:0;overflow-y:auto;scrollbar-width:thin} .more.scrollable{pointer-events:auto}
    .lesson{color:#fff6cf}.foes p+p{margin-top:3px}.review button{height:22px;font-size:11px;margin:6px 0 1px}
    .settings{margin-top:6px;display:flex;align-items:center;justify-content:space-between;gap:8px;color:#dee6e7;font-size:11px}
    input{width:68px;accent-color:#84cbb2;margin:0;vertical-align:middle}
    .home,.plan-settings{font-size:11px;height:22px}.compact .more,.compact .settings,.compact small{display:none}
    [hidden]{display:none!important}
  </style><section><strong></strong><div class="cue" hidden></div><div class="turn-clock" hidden></div><small></small><div class="tools">
    <button class="grip" title="拖动面板；方向键微调" aria-label="拖动面板">⠿</button>
    <button class="fold" aria-label="收起详情" title="收起或展开详情">−</button></div>
    <label class="rule-row">本场玩法 <select class="rule-select" aria-label="本场玩法"></select></label>
    <p class="event-note" hidden></p>
    <div class="more" hidden><h4>这一巡怎么打</h4><p class="lesson"></p><h4>主攻思路</h4><p class="main"></p>
    <h4 class="high-title">大牌机会</h4><p class="high"></p><h4>我的顺位</h4><p class="situation"></p>
    <h4>对手动向</h4><div class="foes"></div><div class="review" hidden><button class="show-review" aria-expanded="false">上巡回看</button>
    <p class="review-line" hidden></p></div></div>
    <div class="settings"><label>底色浓度 <input aria-label="底色浓度" type="range" min="25" max="95" step="5"></label>
    <button class="plan-settings">模型设置</button><button class="home">回到右侧</button></div></section>`;
  const q=sel=>root.querySelector(sel);
  const more=q('.more');
  function scrollable(){more.classList.toggle('scrollable',more.scrollHeight>more.clientHeight+1);}
  q('.show-review').onclick=()=>{
    prefs.review=!prefs.review;q('.review-line').hidden=!prefs.review;
    q('.show-review').setAttribute('aria-expanded',String(!!prefs.review));save();scrollable();
  };
  function place(left,top){
    const maxX=Math.max(0,innerWidth-box.offsetWidth),maxY=Math.max(0,innerHeight-box.offsetHeight);
    box.style.right='auto';box.style.left=Math.max(0,Math.min(left,maxX))+'px';box.style.top=Math.max(0,Math.min(top,maxY))+'px';
  }
  function restore(){
    if(Number.isFinite(prefs.x)&&Number.isFinite(prefs.y)){
      place(prefs.x*Math.max(0,innerWidth-box.offsetWidth),prefs.y*Math.max(0,innerHeight-box.offsetHeight));
    }else{box.style.left='auto';box.style.right='12px';box.style.top='12px';}
  }
  function remember(){
    const rect=box.getBoundingClientRect();
    prefs.x=rect.left/Math.max(1,innerWidth-box.offsetWidth);
    prefs.y=rect.top/Math.max(1,innerHeight-box.offsetHeight);save();
  }
  function fold(){
    q('section').classList.toggle('compact',!!prefs.compact);q('.fold').textContent=prefs.compact?'+':'−';
    q('.fold').setAttribute('aria-expanded',String(!prefs.compact));
    q('.fold').setAttribute('aria-label',prefs.compact?'展开详情':'收起详情');
  }
  const grip=q('.grip');let drag=null;
  grip.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    const r=box.getBoundingClientRect();drag=[e.clientX-r.left,e.clientY-r.top];grip.setPointerCapture(e.pointerId);e.preventDefault();
  });
  grip.addEventListener('pointermove',e=>{if(drag)place(e.clientX-drag[0],e.clientY-drag[1]);});
  grip.addEventListener('lostpointercapture',()=>{if(drag){drag=null;remember();}});
  grip.addEventListener('keydown',e=>{
    const delta={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}[e.key];
    if(!delta)return;e.preventDefault();const r=box.getBoundingClientRect();place(r.left+delta[0],r.top+delta[1]);remember();
  });
  q('.fold').onclick=()=>{prefs.compact=!prefs.compact;fold();save();restore();};
  q('.home').onclick=()=>{delete prefs.x;delete prefs.y;save();restore();};
  q('.plan-settings').onclick=()=>{
    if(window.chrome?.webview)window.chrome.webview.postMessage('riichi-coach:settings');
    else chrome.runtime.sendMessage({kind:'open-plan-settings'}).catch(()=>{});
  };
  const slider=q('input');slider.value=String(Math.round(100*(Number(prefs.alpha)||.65)));
  function opacity(){prefs.alpha=Number(slider.value)/100;box.style.setProperty('--alpha',String(prefs.alpha));}
  slider.oninput=opacity;slider.onchange=save;opacity();fold();
  addEventListener('resize',restore);
  new ResizeObserver(()=>{if(!drag)restore();scrollable();}).observe(box);
  requestAnimationFrame(restore);
  return data=>{
    more.hidden=!data;
    const eventNote=q('.event-note');
    eventNote.textContent=data?.eventLine||'';eventNote.hidden=!eventNote.textContent;
    if(!data)return;
    q('.lesson').textContent=data.lesson;q('.situation').textContent=data.situation;
    q('.main').textContent=data.main;q('.high').textContent=data.high;q('.high-title').hidden=!data.high;
    q('.review').hidden=!data.review;q('.review-line').hidden=!prefs.review;
    q('.show-review').setAttribute('aria-expanded',String(!!prefs.review));q('.review-line').textContent=data.review||'';
    q('.foes').replaceChildren(...data.opponents.map(text=>{const p=document.createElement('p');p.textContent=text;return p;}));
    scrollable();
  };
}
