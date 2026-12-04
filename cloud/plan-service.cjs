'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const eventRules=require(fs.existsSync(path.join(__dirname,'../extension/event-rules.js'))?'../extension/event-rules.js':'../雀魂本地助手/event-rules.js');
const reasoning=require(fs.existsSync(path.join(__dirname,'../extension/reasoning.js'))?'../extension/reasoning.js':'../雀魂本地助手/reasoning.js');
const tile=/^(?:[0-9][mps]|[1-7]z)$/;
const choice=/^(?:pass|kita|(?:discard|riichi) (?:[0-9][mps]|[1-7]z)(?: held)?|(?:ankan|kakan) (?:[0-9][mps]|[1-7]z)|(?:chi|pon) (?:[0-9][mps]|[1-7]z) (?:[0-9][mps]|[1-7]z) then (?:[0-9][mps]|[1-7]z)|daiminkan (?:[0-9][mps]|[1-7]z) (?:[0-9][mps]|[1-7]z) (?:[0-9][mps]|[1-7]z))$/;
const quickInstruction='Riichi, optimize first place and deal-in risk. Pick a legal ID using the supplied facts; answer with one integer.';
function invalid(){throw Object.assign(Error('invalid board'),{code:'invalid_board'});}
function integer(x,lo,hi){if(!Number.isInteger(x)||x<lo||x>hi)invalid();return x;}
function list(x,max,fn){if(!Array.isArray(x)||x.length>max)invalid();return x.map(fn);}
function oneTile(t){if(typeof t!=='string'||!tile.test(t))invalid();return t;}
function cleanBoard(x){
  const players=integer(x.players??x.scores?.length,3,4),seat=v=>integer(v,0,players-1);
  const event=x.eventRule;
  if(event!=null && !eventRules.allowed(event,players))invalid();
  const perSeat=(rows,fn)=>{if(!Array.isArray(rows)||rows.length!==players)invalid();return rows.map(fn);};
  const tableTile=t=>{oneTile(t);if(players===3 && /^[02-8]m$/.test(t)||event==='blood'&&(t[1]==='z'||t[0]==='0'))invalid();return t;};
  const phase=x.eventPhase,ctx=x.eventContext||{};
  if(phase!=null && !(Object.hasOwn(eventRules.phases,phase)&&eventRules.phases[phase].includes(event)||['blood','wild'].includes(event)&&['rank','call','kan'].includes(phase)))invalid();
  const board={players,seat:seat(x.seat),seatWind:seat(x.seatWind),roundWind:integer(x.roundWind,0,3),handNo:integer(x.handNo,1,players),
    honba:integer(x.honba,0,100),sticks:integer(x.sticks,0,100),remaining:integer(x.remaining,0,71),
    scores:perSeat(x.scores,v=>integer(v,-1000000,1000000)),hand:list(x.hand,phase==='give'?17:14,tableTile),doraIndicators:list(x.doraIndicators,5,tableTile),
    rivers:perSeat(x.rivers,r=>list(r,40,tableTile)),melds:perSeat(x.melds,r=>list(r,4,g=>({tiles:list(g.tiles,4,tableTile),closed:g.closed===true}))),
    riichi:list(x.riichi,players-1,seat),passedAfterRiichi:perSeat(x.passedAfterRiichi,r=>list(r,34,tableTile)),
    furiten:x.furiten===true,offered:x.offered==null?null:tableTile(x.offered),fromSeat:x.fromSeat==null?null:seat(x.fromSeat),
    drawn:x.drawn==null?null:tableTile(x.drawn),
    efficiency:list(x.efficiency,14,r=>{
      const row=[tableTile(r[0]),integer(r[1],-1,13),integer(r[2],0,136),integer(r[3],0,136)];
      if(r.length>4)row.push(integer(r[4],event==='eclipse'?-5:0,['eclipse','arcana'].includes(event)?11:6),list(r[5],players-1,seat),r[6]===true);
      return row;
    }),
    choices:list(x.choices,200,a=>{if(typeof a!=='string'||a.length>60)invalid();return a;})};
  if(!board.hand.length||!board.choices.length||new Set(board.choices).size!==board.choices.length)invalid();
  if(event)board.eventRule=event;
  if(x.matchLength!=null){
    if(players!==3||!['east','south'].includes(x.matchLength))invalid();
    board.matchLength=x.matchLength;
  }
  if(event){
    const c={};
    if(event==='dragon')c.dragonSeat=seat(ctx.dragonSeat);
    if(eventRules.bloodEnd(event))c.outSeats=list(ctx.outSeats||[],3,seat);
    if(c.outSeats && (new Set(c.outSeats).size!==c.outSeats.length || c.outSeats.includes(board.seat)))invalid();
    if(event==='stars')c.starPool=list(ctx.starPool||[],3,tableTile);
    if(['mirror','opened','fate'].includes(event)&&ctx.openTiles)c.openTiles=perSeat(ctx.openTiles,a=>list(a,14,tableTile));
    if(event==='fate')c.fateCounts=perSeat(ctx.fateCounts,v=>integer(v,0,4));
    if(event==='blood'&&ctx.gaps)c.gaps=perSeat(ctx.gaps,g=>{if(!['m','p','s'].includes(g))invalid();return g;});
    if(event==='wild'){if(ctx.wild!==true)invalid();c.wild=true;}
    if(event==='burst'&&ctx.burstState)c.burstState=perSeat(ctx.burstState,v=>[integer(v[0],0,6),v[1]===true]);
    if(event==='arcana'){c.spellCode=integer(ctx.spellCode,10101,50505);if(!eventRules.cards(c.spellCode).every(n=>n>=1&&n<=5))invalid();}
    if(event==='vulture'&&ctx.returnGroups){
      c.returnGroups=list(ctx.returnGroups,3,g=>[seat(g[0]),integer(g[1],1,3)]);
      if(new Set(c.returnGroups.map(g=>g[0])).size!==c.returnGroups.length||c.returnGroups.some(g=>g[0]===board.seat)||
        c.returnGroups.reduce((n,g)=>n+g[1],0)>3)invalid();
    }
    if(event==='stake'&&ctx.reachBet!=null){if(![0,1000,5000,10000].includes(ctx.reachBet))invalid();c.reachBet=ctx.reachBet;}
    if(ctx.doubleReach===true)c.doubleReach=true;
    if(ctx.afterReachCuts!=null)c.afterReachCuts=integer(ctx.afterReachCuts,0,40);
    board.eventContext=c;
  }
  for(const a of board.choices){
    const words=a.split(' '),verb=words[0];
    if(phase && Object.hasOwn(eventRules.phases,phase)){
      const verbs={exchange:['exchange'],give:['give'],star:['take'],gap:['gap'],lock:['lock','pass'],unveil:['unveil','pass']};
      if(!verbs[phase].includes(verb))invalid();
    }
    if(choice.test(a)){if(event==='blood'&&['chi','riichi','kita'].includes(verb))invalid();continue;}
    if(['exchange','give'].includes(verb)){
      if(verb!==phase||words.length!==(verb==='exchange'?4:1+(board.eventContext?.returnGroups||[]).reduce((n,g)=>n+g[1],0)))invalid();
      const held=board.hand.slice();for(const t of words.slice(1)){tableTile(t);const i=held.indexOf(t);if(i<0)invalid();held.splice(i,1);}
      if(event==='blood'&&new Set(words.slice(1).map(t=>t[1])).size!==1)invalid();continue;
    }
    if(verb==='gap'&&phase==='gap'&&words.length===2&&['m','p','s'].includes(words[1]))continue;
    if(verb==='take'&&phase==='star'&&words.length===2&&board.eventContext.starPool.includes(words[1]))continue;
    if((verb==='unveil'||verb==='lock')&&phase===verb&&words.length===1&&board.scores[board.seat]>=(verb==='lock'?4000:2000))continue;
    if(words.length===3&&board.choices.includes(words.slice(0,2).join(' '))&&board.hand.includes(words[1])){
      if(event==='stake'&&verb==='riichi'&&['bet5000','bet10000'].includes(words[2])&&board.scores[board.seat]>=Number(words[2].slice(3)))continue;
      if(event==='night'&&words[2]==='hidden'&&['discard','riichi'].includes(verb)&&board.scores[board.seat]>=(verb==='riichi'?2000:1000))continue;
    }
    invalid();
  }
  if(phase){
    board.eventPhase=phase;board.eventMoves=list(x.eventMoves,200,r=>{
      if(!board.choices.includes(r[0]))invalid();
      const move=[r[0],integer(r[1],-1,13),integer(r[2],0,136),integer(r[3],0,1000000)];
      if(r.length>4){
        if(event!=='wild'||r.length!==6||!['river','table','dry','no-yaku','partial','live','open-unclear'].includes(r[4]))invalid();
        move.push(r[4],integer(r[5],0,move[2]));
      }
      return move;
    });
    if(new Set(board.eventMoves.map(r=>r[0])).size!==board.choices.length)invalid();
  }
  if(event==='chant'){
    const row=r=>{
      if(!Array.isArray(r)||r.length!==4)invalid();
      const [source,n,held,drawn]=r.map((v,i)=>integer(v,0,i===0?2:40));
      if(source===0 && (n||held||drawn) || source>0 && (!n||n>(source===1?held:drawn)))invalid();
      return [source,n,held,drawn];
    };
    board.chantRows=perSeat(x.chantRows,row);
    if(!Array.isArray(x.chantCutHan)||x.chantCutHan.length!==2)invalid();
    board.chantCutHan=x.chantCutHan.map(n=>integer(n,0,24));
    if(x.chantAfterClaim!=null && board.offered)board.chantAfterClaim=row(x.chantAfterClaim);
  }
  for(const a of board.choices.filter(a=>a.endsWith(' held'))){
    if(event!=='chant'||a.split(' ')[1]!==board.drawn||board.hand.filter(t=>t===board.drawn).length<2||!board.choices.includes(a.slice(0,-5)))invalid();
  }
  if(players===3){
    if(board.choices.some(a=>a.startsWith('chi ')||/[02-8]m/.test(a)))invalid();
    if(x.kitaCounts!=null){
      board.kitaCounts=perSeat(x.kitaCounts,v=>integer(v,0,4));
      if(board.kitaCounts.reduce((a,b)=>a+b,0)+board.hand.filter(t=>t==='4z').length>4)invalid();
    }
  }
  if(board.choices.includes('kita')){
    if(players!==3||!board.hand.includes('4z'))invalid();
    if(x.afterKita!=null)board.afterKita=[integer(x.afterKita[0],-1,13),integer(x.afterKita[1],0,108)];
  }
  const action=a=>{if(!board.choices.includes(a))invalid();return a;};
  if(x.pressure){
    board.pressure=list(x.pressure,players-1,i=>{
      seat(i);
      if(i===board.seat||board.melds[i].filter(g=>!g.closed).length<2)invalid();
      return i;
    });
  }
  if(x.riverRiskRows)board.riverRiskRows=list(x.riverRiskRows,14,r=>[action(r[0]),integer(r[1],0,150)]);
  if(x.finishes)board.finishes=list(x.finishes,100,r=>[action(r[0]),integer(r[1],0,544),integer(r[2],0,544),integer(r[3],0,544)]);
  if(x.southLookahead!=null){
    const f=x.southLookahead;
    if(eventRules.sanmaStyle(board)!=='value'||phase||board.offered||board.remaining<6)invalid();
    const denominator=integer(f.denominator,2,108*107),pool=(1+Math.sqrt(1+4*denominator))/2;
    if(!Number.isInteger(pool))invalid();
    const rows=list(f.rows,3,r=>{
      const label=action(r[0]),t=label.split(' ')[1];
      if(label!=='discard '+t||!board.hand.includes(t)||!board.efficiency.some(e=>e[0]===t&&e[1]===1))invalid();
      const wins=integer(r[2],0,denominator);
      return [label,integer(r[1],0,wins),wins,integer(r[3],0,wins*1000000)];
    });
    if(rows.length<2||rows.length!==new Set(rows.map(r=>r[0])).size)invalid();
    if(f.rankedRedFives!==undefined&&typeof f.rankedRedFives!=='boolean')invalid();
    board.southLookahead={denominator,rows,...(f.rankedRedFives?{rankedRedFives:true}:{})};
  }
  if(x.drawProjection!=null){
    const f=x.drawProjection,deck=players===3?108:136;
    if(phase||event&&!eventRules.ordinary(event))invalid();
    const unseen=integer(f.unseen,1,deck),draws=integer(f.draws,1,2);
    if(draws>unseen||draws*players>board.remaining)invalid();
    const rows=list(f.rows,2,r=>{
      const label=action(r[0]);
      if(!/^(discard|riichi) /.test(label)||!board.hand.includes(label.split(' ')[1]))invalid();
      const d=integer(r[1],0,13),outs=integer(r[2],0,unseen);
      const both=r[3]===null?null:integer(r[3],0,Math.round(10000*outs/unseen));
      if(both!==null&&(draws!==2||d===0))invalid();
      return [label,d,outs,both];
    });
    if(!rows.length||new Set(rows.map(r=>r[0])).size!==rows.length)invalid();
    board.drawProjection={unseen,draws,rows};
  }
  if(x.aheadAction!=null)board.aheadAction=action(x.aheadAction);
  if(x.aheadStyle!=null){
    if(!board.aheadAction||!aheadStyles.includes(x.aheadStyle))invalid();
    board.aheadStyle=x.aheadStyle;
  }
  if(x.s42Action!=null){
    if(players!==4||event||typeof x.s42Action!=='string'||!/^(discard|riichi) (?:[0-9][mps]|[1-7]z)$/.test(x.s42Action)||
       !board.hand.includes(x.s42Action.split(' ')[1]))invalid();
    board.s42Action=action(x.s42Action);
  }
  board.calls=list(x.calls||[],64,r=>{
    if(typeof r[3]!=='boolean')invalid();
    return [action(r[0]),integer(r[1],-1,13),integer(r[2],0,136),r[3],integer(r[4],0,8),integer(r[5],event==='eclipse'?-80:0,event==='eclipse'?180:100),r[6]===null?null:integer(r[6],0,r[2])];
  });
  board.waits=list(x.waits||[],100,r=>{
    const row=[action(r[0]),integer(r[1],0,136),integer(r[2],0,1000000),integer(r[3],r[2],1000000)];
    if(r.length>4)row.push(integer(r[4],row[2],row[3]),integer(r[5],0,row[1]));
    if(r.length>6){
      if(!eventRules.sanmaStyle(board)||r.length!==9)invalid();
      row.push(integer(r[6],0,108),integer(r[7],0,1000000),integer(r[8],r[7],1000000));
    }
    return row;
  });
  if(x.value){
    const v=x.value;
    const chase=eventRules.sanmaStyle(board)==='value';
    if(typeof v.id!=='string'||!(/^(?:(?:half|flush|straight)-[mps]|(?:mixed|honor)-[1-7]|pairs|triplets|tanyao)$/.test(v.id)||chase&&v.id==='orphans'))invalid();
    const rows=list(v.rows,14,r=>[action(r[0]),integer(r[1],chase?0:1,chase?4:3),integer(r[2],1,136),
      r[3]===null?null:integer(r[3],0,4),integer(r[4],0,136),integer(r[5],0,v.id==='orphans'?13:6),integer(r[6],-80,180)]);
    if(rows.length<2||new Set(rows.map(r=>r[0])).size!==rows.length||rows[0][0]!==action(v.favor)||rows[0][3]===null)invalid();
    board.value={id:v.id,favor:v.favor,rows};
    if(v.forecast){
      if(players!==4 || v.forecast.length!==2 || rows[0][1]!==1 || rows[1][1]!==1)invalid();
      board.value.forecast=list(v.forecast,2,(r,i)=>{
        if(r[0]!==rows[i][0])invalid();
        return [r[0],integer(r[1],0,rows[i][2]),integer(r[2],0,r[1]),integer(r[3],0,1000000)];
      });
    }
  }
  return board;
}
// Each row is a separate, hypothetical next draw or discard. Validate it
// through the ordinary board boundary and check that all rows share one hand.
const aheadStyles=['balance','speed','value','defend'];
function cleanAhead(rows){
  if(!Array.isArray(rows)||rows.length<1||rows.length>4)invalid();
  let anchor=null;
  const keys=new Set();
  return rows.map(row=>{
    if(!['draw','left','pon'].includes(row?.when))invalid();
    const face=oneTile(row.tile),b=cleanBoard(row.board),held=b.hand.slice();
    if(row.when==='draw'){
      if(b.drawn!==face||b.offered!==null||!held.includes(face))invalid();
      held.splice(held.indexOf(face),1);
    }else if(b.offered!==face||b.fromSeat===null||b.fromSeat===b.seat||!b.choices.includes('pass'))invalid();
    if(held.length!==13-3*b.melds[b.seat].length)invalid();
    const key=JSON.stringify([held.sort(),b.players,b.matchLength,b.seat,b.seatWind,b.roundWind,b.handNo,b.honba,b.sticks,b.scores,b.melds,b.riichi,b.doraIndicators,b.eventRule]);
    if(anchor!==null&&anchor!==key||keys.has(row.when+face))invalid();
    if(!Array.isArray(row.plans)||row.plans.length!==aheadStyles.length||row.plans.some(a=>!b.choices.includes(a)))invalid();
    anchor=key;keys.add(row.when+face);
    return {when:row.when,tile:face,board:b,plans:[...row.plans]};
  });
}
function aheadInput(rows){
  const first=rows[0],b=first.board,base=b.hand.slice(),rivers=b.rivers.map(r=>r.slice());
  if(first.when==='draw')base.splice(base.indexOf(first.tile),1);else rivers[b.fromSeat].pop();
  const current={...modelInput(b),hand:packTiles(base.sort()),rivers:rivers.map(packTiles)};
  const state={};
  for(const k of ['round','seat','wind','scores','hand','rivers','doraIndicators','melds','riichi','additionalGenbutsu','honba_sticks','eventRule','eventContext','players','matchLength','sanmaStrategy','extractedNorthBySeat','furiten']){
    if(current[k]!==undefined)state[k]=current[k];
  }
  state.remainingBeforeDraw=b.remaining+1;
  const cases=rows.map(r=>{
    const board=r.board,actions=[...new Set(r.plans)];
    const alternatives=actions.map(a=>{
      const wait=board.waits.find(w=>w[0]===a),call=board.calls.find(c=>c[0]===a);
      const line=board.efficiency.find(c=>/^(discard|riichi) /.test(a)&&c[0]===a.split(' ')[1]);
      return [a,line?.[1]??call?.[1]??null,line?.[2]??call?.[2]??null,...(wait?[{ronCopies:wait[1],meanRon:wait[4]}]:[]),
        ...(line&&board.riichi.length?[{genbutsuAgainst:line[5]}]:[]),...(call&&call[6]!=null?[{liveYakuTenpai:call[6]}]:[])];
    });
    return {if:r.when+' '+r.tile,alternatives,byStrategy:r.plans.map(m=>actions.indexOf(m)+1),...(board.value?{valueRoute:board.value.id}:{})};
  });
  return {state,cases};
}
// A bare strategy ID signs off on every concrete branch in this table.
// An override selects a different listed action for just that physical tile.
function cleanAheadTable(raw){
  if(Array.isArray(raw))return cleanAhead(raw); // Desktop versions through 1.9.3.
  const examples=cleanAhead(raw?.examples),first=examples[0],base=first.board,hand=base.hand.slice();
  if(first.when==='draw')hand.splice(hand.indexOf(first.tile),1);
  const seen=new Set();
  const rows=list(raw.table,111,r=>{
    if(!['draw','left','pon'].includes(r?.when)||r.when==='left'&&base.players!==4)invalid();
    const face=oneTile(r.tile),id=({draw:'D',left:'L',pon:'P'})[r.when]+face;
    if(seen.has(id)||base.players===3&&/^[02-8]m$/.test(face))invalid();
    seen.add(id);
    const held=r.when==='draw'?[...hand,face]:hand;
    const plans=list(r.plans,4,a=>{
      if(typeof a!=='string'||a.length>60||!choice.test(a))invalid();
      const [verb,...args]=a.split(' '),isDraw=r.when==='draw';
      if(isDraw){
        if(!['discard','riichi','ankan','kakan','kita'].includes(verb))invalid();
        if(verb==='kita'){if(base.players!==3||!held.includes('4z'))invalid();}
        else if(!held.some(t=>['ankan','kakan'].includes(verb)?t.replace('0','5')===args[0].replace('0','5'):t===args[0]))invalid();
      }else if(verb!=='pass'){
        if(!['chi','pon','daiminkan'].includes(verb)||verb==='chi'&&r.when!=='left')invalid();
        const available=held.slice(),used=verb==='daiminkan'?args:args.slice(0,2);
        for(const t of used){const i=available.indexOf(t);if(i<0)invalid();available.splice(i,1);}
        if(verb!=='daiminkan'&&!available.includes(args.at(-1)))invalid();
        const faces=[...used,face].map(t=>t.replace('0','5')).sort();
        if(verb==='chi'?(face[1]==='z'||faces.some((t,i)=>t[1]!==face[1]||+t[0]!==+faces[0][0]+i)):faces.some(t=>t!==faces[0]))invalid();
      }
      return a;
    });
    if(plans.length!==4)invalid();
    return {id,when:r.when,tile:face,plans};
  });
  if(!rows.length||!examples.every(e=>rows.some(r=>r.when===e.when&&r.tile===e.tile&&r.plans.every((m,i)=>m===e.plans[i]))))invalid();
  return {examples,rows};
}
function bindingInput(plan){
  const packet=aheadInput(plan.examples),groups=new Map();
  for(const row of plan.rows){
    const actions=row.plans.map(a=>row.when==='draw'&&a==='discard '+row.tile?'discard *':a);
    const key=JSON.stringify(actions),group=groups.get(key)||{on:[],moves:new Set(actions).size===1?[actions[0]]:actions};
    group.on.push(row.id);groups.set(key,group);
  }
  return {...packet,table:[...groups.values()]};
}
function bindingChoice(raw,plan){
  let reply;try{reply=JSON.parse(raw);}catch{throw failure('invalid_choice');}
  const [id,...edits]=Array.isArray(reply)?reply:[reply];
  if(!Number.isInteger(id)||id<1||id>4||edits.length>plan.rows.length)throw failure('invalid_choice');
  const slots=plan.rows.map(()=>id-1),used=new Set();
  for(const edit of edits){
    if(!Array.isArray(edit)||edit.length!==2)throw failure('invalid_choice');
    const [key,slot]=edit,i=plan.rows.findIndex(r=>r.id===key);
    if(i<0||used.has(key)||!Number.isInteger(slot)||slot<1||slot>4)throw failure('invalid_choice');
    used.add(key);slots[i]=slot-1;
  }
  return {bound:true,style:aheadStyles[id-1],slots,actions:plan.rows.map((r,i)=>r.plans[slots[i]])};
}
const errors={
  no_plan:'尚未授权这份 ChatGPT 套餐',local:'当前使用本机教练',busy:'正在处理上一巡',timeout:'云端超时',cancelled:'本巡已结束',
  subscription_sharing_usage_limit_exceeded:'已达到套餐或本应用的用量限制',subscription_sharing_user_not_eligible:'此账号或工作区暂不支持套餐调用',
  subscription_sharing_usage_unavailable:'暂时无法查询套餐用量',subscription_sharing_unsupported_capability:'此模型暂不支持这项请求',
  subscription_sharing_route_not_supported:'当前授权不能访问此推理路径',subscription_sharing_invalid_user:'请重新登录 ChatGPT',
  reauth_required:'请重新登录 ChatGPT',scope_not_granted:'需要授权使用套餐',access_denied:'你已取消本次授权',
  network_error:'暂时连不上 OpenAI',catalog_timeout:'账号模型目录连接超时',effort_unavailable:'这个模型未接受所选思考档位，请刷新目录并重新选择',model_unavailable:'所选模型当前不可用',invalid_choice:'云端没有返回可用动作',invalid_board:'桌况资料不完整',
  socket_interrupted:'云端连接中断',stream_interrupted:'云端回复中断',invalid_stream:'云端回复不完整',revocation_failed:'已断开本机连接，请在 ChatGPT 设置核对授权'};
function problem(e){
  const k=typeof e?.code==='string' && /^[a-z0-9_-]{1,74}$/i.test(e.code)?e.code:'request_failed';
  const stage=['session','catalog','inference','validation'].includes(e?.stage)?e.stage:null;
  return {code:k,message:errors[k]||'云端当前不可用（'+k+'）',...(stage?{stage}:{}),
    ...(Number.isInteger(e?.status)?{status:e.status}:{}),...(/^[a-zA-Z0-9_.]{1,50}$/.test(e?.param||'')?{param:e.param}:{})};
}
function failure(code){return Object.assign(Error(code),{code});}
// Compact consecutive suit runs in rivers without rearranging the chronology.
function packTiles(tiles){
  let out='',suit='';
  for(const t of tiles){if(t[1]!==suit){out+=suit;suit=t[1];}out+=t[0];}
  return out+suit;
}
function describeCall(row,wait){
  const [,distance,outs,closed,fixed,dora,live]=row;
  const facts=[closed?'closed':'open',distance===0?'tenpai':distance+' shanten'];
  if(distance>0)facts.push(outs+' improving copies');
  if(fixed)facts.push(fixed+' fixed yakuhai han');
  facts.push(dora+' dora');
  if(live!=null)facts.push(live+' improving copies reach live yaku-ron tenpai');
  if(wait)facts.push(wait[1]+' live ron copies at '+(wait[2]===wait[3]?wait[2]:wait[2]+'-'+wait[3])+' points');
  if(wait?.length>=6)facts.push(wait[5]+' of those reach mangan');
  if(wait?.length===9)facts.push(wait[6]+' live tsumo copies for '+wait[7]+'-'+wait[8]+' points from two payers');
  return facts.join(', ');
}
function describeDiscards(rows,moves){
  const byShanten={},cutsDora={},safeAgainst={},furiten=[];
  for(const [tile,distance,outs,,dora,safe,ownFuriten] of rows){
    for(const label of ['discard '+tile,'discard '+tile+' held']){
      const id=moves.get(label);
      if(!id)continue;
      (byShanten[distance]??=[]).push([id,outs]);
      if(dora)cutsDora[id]=dora;
      for(const seat of safe||[])(safeAgainst[seat]??=[]).push(id);
      if(ownFuriten)furiten.push(id);
    }
  }
  const nearest=Math.min(...Object.keys(byShanten).map(Number));
  if(!Number.isFinite(nearest))return {};
  for(const group of Object.values(byShanten))group.sort((a,b)=>b[1]-a[1]);
  const best=byShanten[nearest][0][1],ids=byShanten[nearest].filter(r=>r[1]===best).map(r=>r[0]);
  return {quickRead:'Nearest is '+nearest+' shanten; IDs '+ids.join('/')+' have the widest improvement at that distance ('+best+' unseen copies).',
    shapeByShanten:byShanten,...(Object.keys(cutsDora).length?{doraLost:cutsDora}:{}),
    ...(Object.keys(safeAgainst).length?{genbutsuByOpponent:safeAgainst}:{}),...(furiten.length?{furitenAfter:furiten}:{})};
}
function modelInput(board){
  const callFamilies=new Set(board.calls.map(r=>r[0].split(' then ')[0]));
  const measured=new Set([...board.calls,...board.waits,...(board.value?.rows||[])].map(r=>r[0]));
  const actions=[];
  for(const action of board.choices){
    // The current game button commits only the meld and its used tiles.
    // Keep every distinct meld/red choice, with its evaluated discard line.
    // The actual post-meld discard is decided afresh when the game offers it.
    const family=action.split(' then ')[0];
    if(family!==action && callFamilies.has(family) && !measured.has(action))continue;
    actions.push(action);
  }
  const passIndex=actions.indexOf('pass');
  if(board.offered && passIndex>0){actions.splice(passIndex,1);actions.unshift('pass');}
  const moves=new Map(actions.map((a,i)=>[a,i+1]));
  const choices=Object.fromEntries(actions.map((a,i)=>[i+1,a]));
  const mine=board.scores[board.seat],gap=Math.max(...board.scores)-mine;
  const hand=board.hand.slice().sort((a,b)=>a[1].localeCompare(b[1]) || (Number(a[0])||5)-(Number(b[0])||5));
  const packet={round:'ESWN'[board.roundWind]+board.handNo,seat:board.seat,wind:'ESWN'[board.seatWind],
    scores:board.scores,behindFirst:gap,left:board.remaining,hand:packTiles(hand),
    doraIndicators:packTiles(board.doraIndicators),rivers:board.rivers.map(packTiles),choices};
  if(board.s42Action){
    packet.s42Move=moves.get(board.s42Action);
    packet.marginOverBestOpponent=mine-Math.max(...board.scores.filter((_,i)=>i!==board.seat));
  }
  if(board.aheadAction)packet.earlierConditionalMove=moves.get(board.aheadAction);
  if(board.aheadStyle)packet.earlierStrategy=board.aheadStyle;
  if(board.eventRule)packet.eventRule=board.eventRule;
  if(board.eventRule&&Object.keys(board.eventContext||{}).length)packet.eventContext=board.eventContext;
  if(board.eventRule==='arcana')packet.spells=eventRules.cards(board.eventContext.spellCode).map((id,i)=>eventRules.spellHints[i][id-1]);
  if(board.eventRule==='comeback')packet.winMultipliersBySeat=board.scores.map(eventRules.multiple);
  if(board.eventRule==='fate'){
    const marked=board.eventContext.openTiles?.[board.seat]||[];
    packet.mandatoryMarkedCuts=[...new Set(marked)].filter(t=>board.hand.filter(v=>v===t).length===marked.filter(v=>v===t).length);
  }
  if(board.eventPhase){packet.phase=board.eventPhase;packet.eventMoves=board.eventMoves.map(([a,...data])=>[moves.get(a),...data]);}
  if(board.eventRule==='chant'){
    packet.chantRows=board.chantRows;packet.bonusAfterHandOrDrawCut=board.chantCutHan;
    if(board.chantAfterClaim)packet.offeringSeatRowIfCalled=board.chantAfterClaim;
  }
  if(board.players===3){
    packet.players=3;
    if(board.matchLength)packet.matchLength=board.matchLength;
    const style=eventRules.sanmaStyle(board);if(style)packet.sanmaStrategy=style;
    if(board.kitaCounts)packet.extractedNorthBySeat=board.kitaCounts;
    if(board.afterKita)packet.beforeReplacement={shanten:board.afterKita[0],unseenImprovingCopies:board.afterKita[1]};
  }
  if(board.honba||board.sticks)packet.honba_sticks=[board.honba,board.sticks];
  const melds=board.melds.flatMap((sets,seat)=>sets.map(g=>[seat,(g.closed?'closed ':'open ')+packTiles(g.tiles)]));
  if(melds.length)packet.melds=melds;
  if(board.riichi.length){packet.riichi=board.riichi;packet.additionalGenbutsu=board.riichi.map(i=>[i,packTiles(board.passedAfterRiichi[i])]);}
  if(board.furiten)packet.furiten=true;
  if(board.offered)packet.offer=[board.offered,board.fromSeat];
  if(board.drawn)packet.drawn=board.drawn;
  if(board.pressure)packet.openThreats=board.pressure;
  if(board.riverRiskRows)packet.riverRisk=board.riverRiskRows.map(([a,risk])=>[moves.get(a),risk]);
  if(board.finishes)packet.rankOutcomes=board.finishes.map(([a,...values])=>[moves.get(a),...values]);
  if(board.southLookahead){
    const f=board.southLookahead;
    if(f.rankedRedFives)packet.southRankedReds=true;
    packet.southTwoDraw=f.rows.map(([label,big,wins,points])=>[moves.get(label),
      Math.round(big*10000/f.denominator),Math.round(wins*10000/f.denominator),wins?Math.round(points/wins):0]);
  }
  if(board.value){
    const v=board.value,[kind,suit]=v.id.split('-');
    const route={half:'half flush',flush:'full flush',straight:'straight 123/456/789',mixed:'mixed triple sequence',pairs:'seven pairs',triplets:'all triplets',tanyao:'all simples',honor:'value honor set',orphans:'thirteen orphans'}[kind];
    packet.valueRoute={target:[route,suit].filter(Boolean).join(' '),favor:moves.get(v.favor),
      rows:v.rows.map(([a,...stats])=>[moves.get(a),...stats])};
    if(v.forecast)packet.valueRoute.nextDraw=v.forecast.map(([a,...stats])=>[moves.get(a),...stats]);
  }
  if(board.efficiency.length)Object.assign(packet,describeDiscards(board.efficiency,moves));
  if(board.riichi.length>=2 && packet.shapeByShanten?.[0] && packet.genbutsuByOpponent){
    packet.pushFold={dealer:(board.seat-board.seatWind+board.players)%board.players,honbaOnRon:300*board.honba,tableSticksPoints:1000*board.sticks};
  }
  const waitByAction=new Map(board.waits.map(row=>[row[0],row]));
  if(board.calls.length)packet.calls=Object.fromEntries(board.calls.map(row=>[moves.get(row[0]),describeCall(row,waitByAction.get(row[0]))]));
  const pass=board.calls.find(r=>r[0]==='pass'&&r[3]);
  if(pass){
    const dead=board.calls.filter(r=>!r[3]&&r[1]===1&&r[1]>=pass[1]&&r[6]===0);
    if(dead.length)packet.yakuCheck='Moves '+dead.map(r=>moves.get(r[0])).join(',')+' open the hand with zero direct draws to ordinary yaku-ron tenpai. Pass retains riichi at equal or better shanten.';
  }
  const extraWaits=board.waits.filter(w=>!board.calls.some(r=>r[0]===w[0]));
  if(extraWaits.length)packet.waits=extraWaits.map(([a,...values])=>[moves.get(a),...values]);
  const noRon=extraWaits.filter(r=>r[1]===0).map(r=>moves.get(r[0]));
  if(noRon.length)packet.ronCheck='IDs '+noRon.join('/')+' are tenpai with no live ordinary ron; compare tsumo or reshaping.';
  if(board.drawProjection){
    const f=board.drawProjection;
    packet.drawProjection={unseen:f.unseen,draws:f.draws,rows:f.rows.map(([label,...rest])=>[moves.get(label),...rest])};
  }
  return packet;
}
function southInstruction(style){
  if(style==='value')return 'Three-player South, from East 1 onward. Prefer high variance and attainable mangan, haneman or better. Accept narrower live outs or one extra shanten early for a concrete high-value route. A large deficit still calls for attack. Weigh open/closed yaku, visible dora, live waits and two-payer tsumo. Keep North when essential to a live thirteen-orphans or pairs route. Future riichi and ura are conditional. A valuable one-shanten or tenpai can push one threat.';
  if(style==='protect')return 'Three-player South. Our lead over second is at least 24000. Protect first with safe discards and reliable wins. Avoid speculative extra shanten or a risky riichi.';
  return '';
}
function instructionsFor(packet){
  const parts=[packet.offer && packet.calls?'Riichi call decision. Shanten, improvement and ron values are already computed. Compare the options for first-place chances and deal-in risk. Respond immediately with the chosen ID only.':quickInstruction];
  if(packet.openThreats||packet.riverRisk)parts.push('openThreats are dangerous open hands without confirmed riichi. riverRisk is [discard ID, relative danger] from current rivers, open value, suji and exhausted tiles. Lower is safer, not a probability. Prefer genbutsu when speed and value are similar.');
  if(packet.rankOutcomes)parts.push('Late match rankOutcomes: [move ID, first-place outcomes, improved-rank outcomes, all winning outcomes]. Counts weight unseen copies for each individual ron payer or tsumo, including honba, sticks and tie order. Compare attainable rank changes, not just speed. Dealer repeats and extensions can continue play.');
  if(packet.drawProjection)parts.push('drawProjection samples unseen physical tiles uniformly without replacement over uninterrupted own draws. Rows give move ID, shanten, first-draw effective copies (ordinary tsumo copies at tenpai), and chance in basis points of two successive advances (null if unmeasured). Use these to distinguish close alternatives alongside placement, yaku, payout and deal-in risk.');
  if(packet.s42Move)parts.push('s42Move is the verified four-player specialist choice. Weigh any switch against its safety, live waits and payout. With a large first-place lead, protect genbutsu against declared riichi unless the gain justifies exposure.');
  if(packet.earlierConditionalMove)parts.push('earlierConditionalMove was considered before this actual turn. Reassess all legal actions against the CURRENT public discards, waits, risk and scores.');
  if(eventRules.instructions[packet.eventRule])parts.push(eventRules.instructions[packet.eventRule]);
  if(packet.eventMoves)parts.push('Event moves are locally verified options [ID, shape distance, unseen advancing copies when measured, conditional win points when measured]. Zero for an unmeasured figure is not evidence of zero chances. Choose only a listed ID.');
  if(packet.eventRule==='wild'&&packet.eventMoves?.some(r=>r.length===6))parts.push('Wild moves may append wait status and live tsumo copies. river/table = furiten: no ron on ANY wait. no-yaku = no ordinary ron; partial = only some waits have yaku; dry = no unseen waits; open-unclear = no established open yaku route. Compare live ron copies in waits with tsumo copies and payouts, not raw shape outs. Prefer a live yaku wait or keep riichi available before opening. Retain a valuable wide tsumo or defensive line when justified.');
  if(packet.eventRule==='eclipse')parts.push('Dora Eclipse: 3 initial indicators, cap 5. Each ordinary successor dora +2, each tile identical to an indicator -1, red +1. Stack across indicators. doraLost is signed net value. Ura unknown (may help or hurt). Ordinary wins need yaku, at least 1 effective han; natural yakuman unaffected. Ron estimates already include visible modifiers.');
  if(packet.eventRule==='fever')parts.push('Dora Fever: three initial dora indicators, maximum five. Count each successor once per marker, red separately. Dora needs a yaku. Compare larger payouts for all players; unknown ura excluded from estimates.');
  if(packet.eventRule==='chant')parts.push('Chanting: each seat row is [last cut (0 none,1 held,2 drawn), run, longest held, longest drawn] in its remaining river. Each category adds 1/2/3/5/12 han at held 3/6/9/12/18 or drawn 3/5/7/9/12. A claimed discard leaves that river. bonusAfterHandOrDrawCut gives our two projected totals. Discarding the drawn face uses the drawn copy unless marked held. Same shape and safety, different bonus. Ron estimates include that choice. Balance bonus against speed, yaku and opponents.');
  if(packet.players===3)parts.push('Sanma: three seats, no chi or 2m-8m; 1m/9m indicate each other. Kita extracts North for a replacement draw and bonus dora, keeps the hand closed and does not provide a yaku. Standard ranked tsumo pays from two opponents. Use the offered menu.');
  if(packet.sanmaStrategy)parts.push(southInstruction(packet.sanmaStrategy)+' Final three fields in a waits row give live tsumo copies, minimum and maximum collected from both opponents.');
  if(packet.southTwoDraw)parts.push('southTwoDraw rows give discard ID, basis points for mangan-or-better tsumo on the second own draw, basis points for any ordinary tsumo on that draw, and mean two-payer points on a win. Assume uninterrupted draws without replacement, a first draw into tenpai, then a legal discard favoring high-value waits. '+
    (packet.southRankedReds?'These rows already price the remaining ranked red fives. ':'Future fives are priced as ordinary. ')+
    'Ura is excluded. Weigh scored paths alongside risk, longer routes and placement.');
  if(packet.shapeByShanten)parts.push('Use the computed tradeoffs: shapeByShanten groups [move ID, unseen outs] best first at each distance. Compare speed, hand value and defense without recounting the tiles.');
  if(packet.valueRoute)parts.push('valueRoute rows: ID, overall shanten, unseen improving copies, target shanten (null means outside search or blocked), target improving copies, yaku han if achieved, compatible visible bonus. '+
    (packet.sanmaStrategy==='value'?'Favor a credible larger payout even at the measured one-shanten cost early. ':'Prefer favor when safety and speed are close, especially behind first. ')+
    'Check bonus sacrificed, faster scoring options and defense. Route points are conditional.');
  if(packet.valueRoute?.nextDraw)parts.push('nextDraw: ID, next-draw copies reaching live ron tenpai, subset with any mangan ron wait, copy-weighted ordinary ron value on the best live payout line. Assumes ordinary draws, current indicators, and riichi if eligible.');
  if(packet.waits)parts.push('waits: ID, live ron copies, min and max ron before honba/sticks, then optional copy-weighted mean and number paying at least mangan. Weigh the live payout distribution and points needed for position.');
  if(packet.pushFold)parts.push('Multiple riichi: weigh live ron outs, payouts and the pot against a safer cut and its shanten cost. Genbutsu protects only against its listed opponent.');
  return parts.join(' ');
}

class PlanService{
  constructor(client,folder){
    this.transportScope=new AbortController();this.nextTransportCheck=0;
    this.client=client;this.folder=folder;this.file=path.join(folder,'coach-preferences.json');
    this.catalogFile=path.join(folder,'available-models.json');
    this.onlineCheck=null;
    try{this.catalog=JSON.parse(fs.readFileSync(this.catalogFile,'utf8'));}catch{this.catalog=null;}
    if(this.catalog?.schema!==2)this.catalog=null;
    this.rejectedLevels=new Map();
    this.catalogLoad=null;this.nextWarmAt=0;this.warmStarted=false;this.jobs=new Map();this.cache=new Map();this.block=null;this.lastReply=null;this.lastAheadReply=null;this.epoch=0;
  }
  prefs(){
    try{return JSON.parse(fs.readFileSync(this.file,'utf8'));}catch(e){if(e.code==='ENOENT')return {enabled:false,model:''};throw e;}
  }
  save(patch){
    const next={...this.prefs(),...patch};
    fs.mkdirSync(this.folder,{recursive:true,mode:0o700});const tmp=this.file+'.'+crypto.randomUUID()+'.tmp';
    try{fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600,flag:'wx'});fs.renameSync(tmp,this.file);}
    finally{fs.rmSync(tmp,{force:true});}
    return next;
  }
  invalidate(){
    this.transportScope.abort();this.transportScope=new AbortController();this.nextTransportCheck=0;
    this.onlineCheck=null;this.client.closeResponses?.();
    this.epoch++;this.block=null;this.lastReply=null;this.lastAheadReply=null;this.catalog=null;this.catalogLoad=null;this.nextWarmAt=0;this.warmStarted=false;this.cache.clear();
    for(const job of this.jobs.values())job.controller.abort();
    this.jobs.clear();
  }
  capability(row,profile){
    const unavailable=reasoning.listed(row).filter(k=>{
      const key=JSON.stringify([profile,row.slug,k]),until=this.rejectedLevels.get(key);
      if(until>Date.now())return true;
      if(until)this.rejectedLevels.delete(key);
      return false;
    });
    return unavailable.length?{...row,unavailableReasoningLevels:unavailable}:row;
  }
  async models(session,signal,fresh=false,preconnect=false){
    if(!session.sharing)return [];
    const cached=this.catalog,now=Date.now();
    if(!preconnect && cached?.id===session.profileId && Array.isArray(cached.rows) && cached.rows.length &&
       now>=cached.at && now-cached.at<(fresh?300000:86400000))return cached.rows;
    const id=session.profileId,epoch=this.epoch;
    if(this.catalogLoad?.id!==id){
      const load={id},catalogTimer=AbortSignal.timeout(20000);
      load.promise=this.client.listModels({signal:catalogTimer}).then(rows=>{
        if(epoch===this.epoch){
          this.catalog={schema:2,id,rows,at:Date.now()};
          this.onlineCheck={id,at:this.catalog.at};
          const tmp=this.catalogFile+'.'+crypto.randomUUID()+'.tmp';
          try{
            fs.mkdirSync(this.folder,{recursive:true,mode:0o700});
            fs.writeFileSync(tmp,JSON.stringify(this.catalog),{mode:0o600,flag:'wx'});fs.renameSync(tmp,this.catalogFile);
          }catch{/* The live catalog is still valid when the optional cache is unwritable. */}
          finally{fs.rmSync(tmp,{force:true});}
        }
        return rows;
      }).catch(e=>{
        const error=catalogTimer.aborted?failure('catalog_timeout'):e;error.stage='catalog';throw error;
      }).finally(()=>{if(this.catalogLoad===load)this.catalogLoad=null;});
      this.catalogLoad=load;
    }
    const shared=this.catalogLoad.promise;
    if(!signal)return shared;
    if(signal.aborted)throw failure('timeout');
    return new Promise((resolve,reject)=>{
      const abort=()=>reject(failure('timeout'));signal.addEventListener('abort',abort,{once:true});
      shared.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
    });
  }
  warmTransport(){
    if(!this.client.warmResponses)return;
    const signal=AbortSignal.any([this.transportScope.signal,AbortSignal.timeout(13000)]);
    void this.client.warmResponses({signal}).catch(()=>{});
  }
  async status(detail=false,verifyNetwork=false){
    const pref=this.prefs(),s=await this.client.getSession();
    const own=typeof s.profileId==='string'&&s.profileId.length>0&&pref.profile===s.profileId;
    const out={enabled:pref.enabled===true,sharing:s.sharing===true&&own,status:s.status,model:own?pref.model||'':'',anticipate:own&&pref.anticipate===true,welcome:!!pref.welcome,
      ...(this.block&&this.block.until>Date.now()?{error:this.block.error}:{}),...(s.error?{error:problem(s.error)}:{})};
    if(out.enabled && out.sharing && this.client.responsesReady && !this.client.responsesReady() && Date.now()>=this.nextTransportCheck){
      this.nextTransportCheck=Date.now()+10000;this.warmTransport();
    }
    if(detail){
      out.account=s.identity?.name||s.profileLabel||'';
      if(s.sharing){try{out.models=(await this.models(s,undefined,true,verifyNetwork)).map(m=>this.capability(m,s.profileId));}catch(e){out.error=problem(e);}}
      if(this.lastReply?.profile===s.profileId && this.lastReply){
        const {profile,...publicReceipt}=this.lastReply;out.lastReply=publicReceipt;
      }
      if(this.lastAheadReply?.profile===s.profileId&&this.lastAheadReply){
        const {profile,...publicReceipt}=this.lastAheadReply;out.lastAheadReply=publicReceipt;
      }
    }else if(out.enabled && out.sharing && (!this.warmStarted || !this.catalog || this.catalog.id!==s.profileId || Date.now()-this.catalog.at>=300000) && Date.now()>=this.nextWarmAt){
      // Fetch the account catalog in the lobby and between turns. A live
      // decision can join the same request instead of opening a second one.
      const cold=!this.warmStarted;this.warmStarted=true;this.nextWarmAt=Date.now()+30000;
      // The lobby can establish TLS without a paid inference. A game may
      // still use the disk catalog immediately if the network is slow.
      void this.models(s,undefined,true,cold).catch(()=>{});
    }
    out.transportReady=out.sharing && this.client.responsesReady?.()===true;
    out.networkVerified=out.sharing && !!this.onlineCheck && this.onlineCheck.id===s.profileId && Date.now()-this.onlineCheck.at<60000;
    if(own){
      const rows=out.models||(this.catalog&&this.catalog.id===s.profileId?this.catalog.rows:[])||[];
      const current=this.capability(rows.find(m=>m.slug===out.model)||(!out.model&&(rows.find(m=>m.slug==='gpt-6.2-sol')||rows[0]))||{slug:out.model},s.profileId);
      if(!out.model&&out.enabled&&current.slug)out.model=current.slug;
      const saved=pref.reasoningByModel?.[current.slug];
      out.reasoning=!rows.length&&saved?saved:reasoning.preferences(current,saved);
      if(detail&&saved&&rows.length&&!reasoning.valid(current,saved))out.reasoningNotice='已保存的档位与当前目录不符，请重新选择后保存。';
      if(detail)out.reasoningByModel=Object.fromEntries(rows.map(m=>[m.slug,reasoning.preferences(m,pref.reasoningByModel?.[m.slug])]));
    }
    return out;
  }
  async signIn(){
    const before=await this.client.getSession();
    const s=await this.client.signIn({reconsent:before.status==='connected' && !before.sharing});
    this.invalidate();
    if(s.sharing){
      const pref=this.prefs(),same=pref.profile===s.profileId;
      this.save({enabled:true,model:same?pref.model:'',anticipate:same&&pref.anticipate===true,reasoningByModel:same?pref.reasoningByModel||{}:{},profile:s.profileId});
    }
    return this.status(true);
  }
  async configure(cmd){
    if(cmd.action==='anticipate'){
      const s=await this.client.getSession(),pref=this.prefs();
      if(!s.sharing||s.profileId!==pref.profile)throw failure('no_plan');
      if(typeof cmd.enabled!=='boolean')throw failure('invalid_request');
      this.invalidate();this.save({anticipate:cmd.enabled});return this.status(true);
    }
    if(cmd.action==='local'){this.invalidate();this.save({enabled:false});return this.status(true);}
    if(cmd.action==='welcome'){this.save({welcome:true});return this.status(true);}
    if(cmd.action==='disconnect'){
      this.invalidate();this.save({enabled:false,model:'',anticipate:false,reasoningByModel:{}});await this.client.disconnect();return this.status();
    }
    if(cmd.action!=='enable')throw failure('invalid_request');
    const epoch=this.epoch,s=await this.client.getSession();if(!s.sharing)throw failure('no_plan');
    this.catalog=null;const models=await this.models(s);
    if(epoch!==this.epoch)throw failure('cancelled');
    const row=models.find(m=>m.slug===cmd.model);if(!row)throw failure('model_unavailable');
    const model=this.capability(row,s.profileId);
    if(cmd.reasoning!==undefined&&!reasoning.valid(model,cmd.reasoning))throw failure('effort_unavailable');
    if(cmd.anticipate!==undefined&&typeof cmd.anticipate!=='boolean')throw failure('invalid_request');
    const pref=this.prefs(),same=pref.profile===s.profileId,byModel={...(same?pref.reasoningByModel:{})};
    if(cmd.reasoning)byModel[model.slug]=reasoning.preferences(model,cmd.reasoning);
    this.invalidate();this.catalog={schema:2,id:s.profileId,rows:models,at:Date.now()};
    this.save({enabled:true,model:model.slug,profile:s.profileId,anticipate:cmd.anticipate??(same&&pref.anticipate===true),reasoningByModel:byModel});
    return this.status(true);
  }
  consume(job,signal){
    job.consumers++;
    return new Promise((resolve,reject)=>{
      let completed=false;
      const finish=(fn,value)=>{
        if(completed)return;completed=true;signal?.removeEventListener('abort',cancel);job.consumers--;fn(value);
      };
      const cancel=()=>{
        finish(reject,failure('cancelled'));
        if(!job.consumers && !job.settled){
          job.controller.abort('superseded');
          if(this.jobs.get(job.hash)===job)this.jobs.delete(job.hash);
        }
      };
      job.promise.then(v=>finish(resolve,v),e=>finish(reject,e));
      if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
    });
  }
  async choose(raw,expiresAt,trialModel=null,signal,trialTier=null,ahead=false){
    if(signal?.aborted)throw failure('cancelled');
    if(!Number.isFinite(expiresAt))throw failure('timeout');
    const began=Date.now(),epoch=this.epoch,pref=this.prefs();
    if(!pref.enabled||ahead&&!pref.anticipate)throw failure('local');
    const board=ahead?cleanAheadTable(raw):cleanBoard(raw);
    if(this.block && Date.now()<this.block.until)throw failure(this.block.error.code);
    const session=await this.client.getSession();if(!session.sharing||session.profileId!==pref.profile)throw failure('no_plan');
    if(signal?.aborted||epoch!==this.epoch)throw failure('cancelled');
    const wanted=trialModel||pref.model,phase=ahead?'ahead':'turn';
    const oldRow=this.catalog?.id===session.profileId?this.catalog.rows?.find(m=>m.slug===wanted):null;
    const saved=pref.reasoningByModel?.[wanted];
    const choice=saved?.[phase]??reasoning.preferences(oldRow||{slug:wanted})[phase];
    let stopAt=Math.min(expiresAt,began+reasoning.entry(choice)[phase]);
    const left=()=>stopAt-Date.now();
    if(!Number.isFinite(left()) || left()<150)throw failure('timeout');
    const tier=trialTier||'standard';
    const hash=crypto.createHash('sha256').update(JSON.stringify([session.profileId,wanted,tier,ahead,choice,board])).digest('hex');
    for(const [k,entry] of this.cache)if(Date.now()>entry.until)this.cache.delete(k);
    if(this.cache.has(hash)){const entry=this.cache.get(hash);if(entry.error)throw failure(entry.error.code);return entry.value;}
    if(this.jobs.has(hash))return this.consume(this.jobs.get(hash),signal);
    if(this.jobs.size>=2||ahead&&this.jobs.size)throw failure('busy');
    const controller=new AbortController(),start=performance.now();
    let timer=setTimeout(()=>controller.abort('expired'),Math.max(1,left()));
    const job={hash,controller,consumers:0,settled:false,promise:null};
    this.jobs.set(hash,job);
    job.promise=(async()=>{
      let stage='catalog',effort=null,requestedModel=wanted||null;
      try{
        const rows=await this.models(session,controller.signal);
        const model=wanted?rows.find(m=>m.slug===wanted):rows.find(m=>m.slug==='gpt-6.2-sol')||rows[0];
        if(!model)throw failure('model_unavailable');
        requestedModel=model.slug;
        if(controller.signal.aborted||epoch!==this.epoch||left()<150)throw failure('timeout');
        stage='inference';
        const selected=reasoning.preferences(this.capability(model,session.profileId),saved)[phase];
        if(saved&&saved[phase]!==selected)throw failure('effort_unavailable');
        effort=selected==='default'?null:selected;
        const cutoff=Math.min(expiresAt,began+reasoning.entry(selected)[phase]);
        if(cutoff<stopAt){
          stopAt=cutoff;clearTimeout(timer);if(left()<150)throw failure('timeout');
          timer=setTimeout(()=>controller.abort('expired'),left());
        }
        const binding=ahead&&!Array.isArray(board);
        const packet=ahead?(binding?bindingInput(board):aheadInput(board)):modelInput(board);
        let instruction=ahead?'Riichi. Choose ONE plan for our waiting hand to optimize first-place chances. 1 balanced local line, 2 prioritize speed with a yaku, 3 pursue hand value, 4 defend against current threats. Weigh points needed to catch first or protect a lead, live waits and risk. Conditional examples show possible draws or public offers. Each alternative lists move, shanten and unseen improvements. byStrategy gives its 1-based alternative index for each plan.':instructionsFor(packet);
        if(ahead&&packet.state?.sanmaStrategy)instruction+=' '+southInstruction(packet.state.sanmaStrategy);
        if(ahead)instruction+=binding?' Approve the concrete action for EVERY trigger in table. D=our draw, L=upstream discard with chi available, P=discard offering pon/kan. In moves the four slots follow strategy order, a single move applies to all, and * means the drawn tile. Return a single integer 1-4 to approve that column throughout. If a branch needs a different listed move, return [default,["D3s",slot],...] with only the exceptions. No commentary.':' Respond only with the strategy number.';
        const result=await this.client.streamResponse({model:model.slug,instructions:instruction,input:JSON.stringify(packet),signal:controller.signal,
          ...(['fast','priority'].includes(tier)?{serviceTier:tier}:{}),
          ...(effort?{reasoningEffort:effort}:{})});
        if(controller.signal.aborted || epoch!==this.epoch || left()<=0)throw failure('timeout');
        stage='validation';
        const raw=result.text.trim();
        if(ahead&&!binding&&!/^[1-4]$/.test(raw))throw failure('invalid_choice');
        const aheadResult=binding?bindingChoice(raw,board):ahead?{style:aheadStyles[Number(raw)-1],actions:board.map(r=>r.plans[Number(raw)-1])}:null;
        const action=ahead?null:/^[1-9]\d{0,2}$/.test(raw)?packet.choices[raw]:raw;
        if(!ahead&&!Object.values(packet.choices).includes(action))throw failure('invalid_choice');
        const reported=typeof result.reportedModel==='string' && /^[a-zA-Z0-9._:-]{1,100}$/.test(result.reportedModel)?result.reportedModel:null;
        const reportedTier=['default','standard','fast','priority','ultrafast','flex'].includes(result.reportedTier)?result.reportedTier:null;
        const reportedEffort=['none','minimal','low','medium','high','xhigh','max','ultra'].includes(result.reportedEffort)?result.reportedEffort:null;
        const value={...(ahead?aheadResult:{action}),model:reported||model.slug,requestedModel:model.slug,reportedModel:reported,requestedTier:tier,reportedTier,requestedEffort:effort,reportedEffort,
          ms:Math.round(performance.now()-start),...(result.timing?{timing:result.timing}:{})};
        this[ahead?'lastAheadReply':'lastReply']={profile:session.profileId,requestedModel,reportedModel:reported,reportedTier,requestedEffort:effort,reportedEffort,ms:value.ms,at:Date.now()};
        this.onlineCheck={id:session.profileId,at:Date.now()};
        this.cache.set(hash,{value,until:Date.now()+120000});return value;
      }catch(e){
        if(controller.signal.aborted)e=failure(controller.signal.reason==='expired' && epoch===this.epoch?'timeout':'cancelled');
        if(controller.signal.aborted && epoch===this.epoch && this.prefs().enabled)this.warmTransport();
        if(effort&&/^reasoning(?:\.effort)?$/.test(e.param||'')&&[400,422].includes(e.status))e=failure('effort_unavailable');
        e.stage=stage;
        const error=problem(e);
        if(epoch===this.epoch && error.code!=='cancelled'){
          if(effort&&error.code==='effort_unavailable')this.rejectedLevels.set(JSON.stringify([session.profileId,requestedModel,effort]),Date.now()+1800000);
          this[ahead?'lastAheadReply':'lastReply']={profile:session.profileId,requestedModel,requestedEffort:effort,reportedModel:null,ms:Math.round(performance.now()-start),at:Date.now(),error};
          this.cache.set(hash,{error,until:Date.now()+30000});
          const hard=['subscription_sharing_usage_limit_exceeded','subscription_sharing_user_not_eligible','subscription_sharing_unsupported_capability','subscription_sharing_route_not_supported','reauth_required','model_unavailable'].includes(error.code);
          const sharedBlock=['subscription_sharing_usage_limit_exceeded','subscription_sharing_user_not_eligible','reauth_required'].includes(error.code);
          if((!ahead||sharedBlock)&&(hard || ['network_error','subscription_sharing_usage_unavailable','stream_interrupted'].includes(error.code)))
            this.block={error,until:hard?Infinity:Date.now()+12000};
        }
        throw e;
      }finally{clearTimeout(timer);job.settled=true;if(this.jobs.get(hash)===job)this.jobs.delete(hash);}
    })();
    return this.consume(job,signal);
  }
}
module.exports={PlanService,problem,cleanBoard,modelInput};
