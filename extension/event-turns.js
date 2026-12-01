// Event-only player decisions. The inputs are the acting hand and public offers.
const eventTurns=(()=>{
  const phase=s=>!!coachEvents.phases[s.kind];
  const custom=s=>phase(s)||(['blood','wild'].includes(s.eventRule)&&['rank','call','kan'].includes(s.kind));
  const suits={m:'万',p:'筒',s:'条'};
  const without=(xs,tiles)=>{const h=xs.slice();for(const t of tiles){const i=h.indexOf(t);if(i<0)return null;h.splice(i,1);}return h;};
  function choicesOf(hand,n,sameSuit=false){
    const sorted=hand.slice().sort(),out=[];
    function next(i,used){
      if(used.length===n){out.push(used);return;}
      for(let j=i;j<=sorted.length-(n-used.length);j++){
        if(j>i&&sorted[j]===sorted[j-1] || sameSuit&&used.length&&sorted[j][1]!==used[0][1])continue;
        next(j+1,[...used,sorted[j]]);
      }
    }
    next(0,[]);return out;
  }
  function retention(hand,s){
    const cnt={};for(const t of hand)cnt[normal(t)]=(cnt[normal(t)]||0)+1;
    let value=0;
    for(const t of hand){
      const face=normal(t),n=+face[0],suit=t[1];
      value+=(cnt[face]>=2?2:0)+(priorityHonor(t,s)&&cnt[face]>=2?1:0)+2*tileCost(t,s);
      if(suit!=='z')value+=Number(!!cnt[(n-1)+suit])+Number(!!cnt[(n+1)+suit])+.4*(Number(!!cnt[(n-2)+suit])+Number(!!cnt[(n+2)+suit]));
    }
    return value;
  }
  function wildForms(hand,groups){
    const shape=shapeFor(hand,groups);let best=9;const forms=[];
    for(const t of tileTypes){
      const cnt=shape._bingpai[t[1]],n=+t[0];cnt[n]++;
      const d=xiangting(shape);cnt[n]--;
      if(d<best){best=d;forms.length=0;}
      if(d===best)forms.push(t);
    }
    return {best,forms};
  }
  function bloodDistance(hand,groups,gap){
    if(groups.some(g=>g.tiles.some(t=>t[1]===gap)))return 9;
    const kept=hand.filter(t=>t[1]!==gap),sh=shapeFor(kept,groups);
    const counts={};for(const t of kept)counts[t]=(counts[t]||0)+1;
    const pairs=groups.length?9:6-Object.values(counts).reduce((n,v)=>n+Math.floor(v/2),0);
    return Math.min(xiangting_yiban(sh),pairs);
  }
  function bloodWin(hand,groups,t,gap,context={}){
    const all=[...hand,t,...groups.flatMap(g=>g.tiles)].map(normal);
    if(all.some(x=>x[1]===gap||x[1]==='z') || new Set(all.map(x=>x[1])).size>2)return null;
    const tiles={};for(const x of all)tiles[x]=(tiles[x]||0)+1;
    const counts=Object.values(tiles);
    const pure=new Set(all.map(x=>x[1])).size===1,roots=counts.filter(n=>n===4).length;
    const quads=groups.filter(g=>g.tiles.length===4).length;
    const pair=!groups.length&&all.length===14&&counts.every(n=>n%2===0);
    const hands=scoring.hule_mianzi(pointShape(hand,groups),coreTile(t)+'+').filter(m=>m.length===5);
    if(!hands.length&&!pair)return null;
    const allPons=hands.some(form=>form.slice(1).every(m=>/^[mps](\d)\1\1/.test(m)));
    const terminal=hands.some(form=>form.every(m=>/[19]/.test(m)));
    let best=1,label='底和',usedRoots=0;
    const use=(han,name,used=0)=>{if(han-used>best-usedRoots || han-used===best-usedRoots&&han>best){best=han;label=name;usedRoots=used;}};
    if(allPons)use(2,'对对和');
    if(pure)use(3,'清一色');
    if(terminal)use(pure?5:3,pure?'清幺九':'带幺九');
    if(pure&&allPons)use(4,'清对');
    if(allPons&&all.every(x=>'258'.includes(x[0])))use(4,'将对');
    if(groups.length===4)use(pure?5:3,pure?'清金钩钓':'金钩钓');
    if(pair)use((pure?5:3)+Number(roots>0),(pure?'清':'')+(roots?'龙七对':'七对子'),Number(roots>0));
    if(quads===4||context.firstWin)use(6,context.firstWin?'天地和':pure?'清十八罗汉':'十八罗汉');
    const han=Math.min(6,best+Math.max(0,roots-usedRoots)+Number(!!context.last)+Number(!!context.kan));
    return {han,points:1000*2**(han-1),name:label};
  }
  function metrics(s,hand,groups,discard,known,values=false){
    const wild=s.eventRule==='wild',gap=s.gaps?.[s.seat];
    const valid=wild?tileTypes:tileTypes.filter(t=>t[1]!=='z'&&t[1]!==gap);
    const wf=wild?wildForms(hand,groups):null,dist=wild?wf.best:bloodDistance(hand,groups,gap);
    if(wild&&dist===0){
      const ready=wildReady(s,hand,groups,discard,known,wf.forms);
      return {d:0,outs:ready.outs,high:0,ready,forms:wf.forms};
    }
    let outs=0,high=0,low=Infinity,winName='';
    const unfilled=!wild&&hand.some(t=>t[1]===gap);
    const shape=wild?shapeFor(hand,groups):null;
    for(const t of valid){
      const left=4-(known[t]||0);if(left<=0)continue;
      let improves=false;
      if(wild){
        shape._bingpai[t[1]][+t[0]]++;
        for(const j of wf.forms){shape._bingpai[j[1]][+j[0]]++;const d=xiangting(shape);shape._bingpai[j[1]][+j[0]]--;if(d<dist){improves=true;break;}}
        shape._bingpai[t[1]][+t[0]]--;
      }else improves=bloodDistance(hand.concat(t),groups,gap)<dist;
      if(!improves)continue;outs+=left;
      if(values && !wild && dist===0&&!unfilled){const w=bloodWin(hand,groups,t,gap);if(w){if(w.points>=high)winName=w.name;high=Math.max(high,w.points);low=Math.min(low,w.points);}}
    }
    return {d:dist,outs,high,low:Number.isFinite(low)?low:0,winName};
  }
  function wildReady(s,hand,groups,out,known,forms,declare=false){
    const shape=pointShape(hand,groups);shape._coachJoker=true;
    const params=coachEvents.scoreParams({...s,groups},{baopai:s.indicators.map(coreTile),lizhi:Number(!!s.riichi||declare)});
    const river=new Set(s.rivers[s.seat].map(normal)),hits=[],wins=[];
    if(out)river.add(normal(out));
    const held={};
    for(const face of hand.concat(groups.flatMap(g=>g.tiles)).map(normal))held[face]=(held[face]||0)+1;
    // If (draw, joker) completes the hand, adding either one alone is tenpai.
    // The joker may be a virtual fifth copy. The physical draw may not.
    for(const t of forms){
      if(held[t]===4)continue;
      const left=4-(known[t]||0);
      let winShape=false,ron=0,tsumo=0;
      for(const j of forms){
        const ns=shape._bingpai[j[1]],n=+j[0];ns[n]++;
        const js=shape._bingpai[t[1]],k=+t[0];js[k]++;const complete=xiangting(shape)<0;js[k]--;
        if(complete){
          winShape=true;
          if(left>0){
            const rv=scoring.hule(shape,coreTile(t)+'+',params),tv=scoring.hule(shape.clone().zimo(coreTile(t)),null,params);
            const p=coachEvents.payments(s,rv,tv);
            ron=Math.max(ron,p.ron);tsumo=Math.max(tsumo,p.tsumo);
          }
        }
        ns[n]--;
      }
      if(winShape&&river.has(t))hits.push(t);
      if(winShape&&left>0)wins.push({tile:t,left,ron,tsumo});
    }
    // A free discard after our draw or call establishes a new wait. A pass
    // preserves the current table flag, as does an already locked riichi hand.
    const tableFuriten=tableFuritenAfter(s,out);
    if(hits.length||tableFuriten)for(const w of wins)w.ron=0;
    let outs=0,ronOuts=0,tsumoOuts=0,mass=0,bigOuts=0;
    for(const w of wins){
      outs+=w.left;
      if(w.ron){ronOuts+=w.left;mass+=w.left*w.ron;}
      if(w.tsumo)tsumoOuts+=w.left;
      if(w.ron>=(s.seatWind===0?12000:8000))bigOuts+=w.left;
    }
    const points=wins.map(w=>w.ron).filter(Boolean);
    const status=!outs?'dry':hits.length?'river':tableFuriten?'table':!ronOuts?'no-yaku':ronOuts<outs?'partial':'live';
    return {wins,hits,status,outs,ronOuts,tsumoOuts,low:points.length?Math.min(...points):0,
      high:points.length?Math.max(...points):0,mean:Math.round(mass/(ronOuts||1)),bigOuts};
  }
  function wildcardWaits(s,hand,groups,out){
    const form=wildForms(hand,groups);
    return form.best===0?wildReady(s,hand,groups,out,knownCounts(s),form.forms).wins:[];
  }
  function wildWaitText(r){
    const tiles=xs=>xs.slice(0,4).map(guideTile).join('、')+(xs.length>4?'等':'');
    if(r.status==='dry')return '听牌，和张已全部可见。';
    if(r.status==='river'||r.status==='table'){
      const why=r.status==='river'?'舍牌振听（'+tiles(r.hits)+'）':'当前振听';
      return why+'，整组不能荣和。'+(r.tsumoOuts?'可自摸的牌还有'+r.tsumoOuts+'枚未见。':'现有活张自摸也无役。');
    }
    if(!r.ronOuts)return r.tsumoOuts?'普通荣和无役，只能自摸，有'+r.tsumoOuts+'枚未见。':'听牌但无役，现有活张普通荣和、自摸都和不了。';
    return (r.status==='partial'?'只有':'可荣和')+tiles(r.wins.filter(w=>w.ron).map(w=>w.tile))+
      (r.status==='partial'?'有役':'')+'，共'+r.ronOuts+'枚未见。';
  }
  function wildLineValue(r){
    if(r.ronOuts)return 14+Math.min(24,r.ronOuts)+Math.min(5,r.mean/3000)+Math.min(20,r.tsumoOuts)*.15;
    return r.tsumoOuts?-12+Math.min(30,r.tsumoOuts)*.45:-122;
  }
  function openRoute(hand,groups,s,known){
    const route=preservedYaku(hand,groups,s);
    if(route)return route;
    const pair=hand.find(t=>priorityHonor(t,s)&&hand.filter(x=>x===t).length>=2);
    if(pair)return guideTile(pair)+'作役牌';
    const seq=sequenceRoute(hand,groups,s,known);
    return seq&&seq.missing.length<=1?seq.name:'';
  }
  function row(action,title,note,d=0,outs=0,score=0,priority=0){return {key:action,event:true,title,note,d,outs,score,priority};}
  function order(rows){return rows.sort((a,b)=>b.priority-a.priority||a.d-b.d||b.outs-a.outs||b.score-a.score||a.key.localeCompare(b.key));}
  function exchange(s){
    const giving=s.kind==='give',n=giving?s.returnGroups?.reduce((v,g)=>v+g[1],0):3;
    if(!n||n>3)return [];
    const rows=choicesOf(s.hand,n,s.eventRule==='blood').map(parts=>{
      const h=without(s.hand,parts),d=s.eventRule==='wild'?wildForms(h,s.groups).best:xiangting(shapeFor(h,s.groups));
      const kept=retention(h,s);
      let pack=parts,note='按换入前能保住的牌形、对子和宝牌排序，换入后重新判断。';
      if(giving){
        const remaining=parts.slice(),allocation=new Map();
        for(const [who,n] of s.returnGroups.slice().sort((a,b)=>s.scores[b[0]]-s.scores[a[0]])){
          const importance=t=>tileCost(t,s)*5+Number(priorityHonor(t,{...s,seatWind:(s.seatWind+who-s.seat+4)%4}))*2+
            (t[1]==='z'?0:4-Math.abs(5-Number(normal(t)[0])));
          remaining.sort((a,b)=>importance(a)-importance(b));allocation.set(who,remaining.splice(0,n));
        }
        pack=s.returnGroups.flatMap(([who])=>allocation.get(who));
        note=s.returnGroups.map(([who])=>'给'+['自己','下家','对家','上家'][(who-s.seat+4)%4]+' '+allocation.get(who).map(guideTile).join('、')).join('，')+'。';
      }
      return row((giving?'give ':'exchange ')+pack.join(' '),(giving?'建议返还 ':'建议换出 ')+pack.map(guideTile).join('、'),note,d,0,0,-d*25+kept);
    });
    return order(rows).slice(0,6);
  }
  function starChoices(s){
    if(!s.starPool?.length)return [];
    return order([...new Set(s.starPool)].map(t=>{
      const drawn={...s,kind:'rank',hand:[...s.hand,t],lastDraw:t,starPool:without(s.starPool,[t]),blocked:[],allowReach:false};
      const sh=pointShape(s.hand,s.groups);
      const p=scoring.hule(sh.clone().zimo(coreTile(t)),null,coachEvents.scoreParams(s,{baopai:s.indicators.map(coreTile),lizhi:Number(!!s.riichi)}));
      if(p?.defen)return row('take '+t,'建议选 '+guideTile(t),'这张能成有役自摸，选入后看牌桌和牌按钮。',-1,0,p.defen,100);
      const best=s.riichi?evaluate(s.hand,s.groups,s,knownCounts(drawn),t):rankDiscards(drawn);
      return row('take '+t,'建议选 '+guideTile(t),(s.riichi?'已立直，摸入后按牌桌处理。':'选入后可打'+guideTile(best.discard)+'。')+
        '打后'+guideProgress(best.distance)+'，'+best.outs+'枚未见进张。',best.distance,best.outs,0,-best.distance*100+best.outs*.4+(best.defense?2:0));
    }));
  }
  function gapChoices(s){
    return order(Object.keys(suits).map(g=>{
      const kept=s.hand.filter(t=>t[1]!==g),d=bloodDistance(kept,s.groups,g);
      return row('gap '+g,'建议定缺 '+suits[g],'手里有'+(s.hand.length-kept.length)+'张'+suits[g]+'，清完后可沿另外两门做牌。',d,0,0,-d*25+retention(kept,s));
    }));
  }
  function nightChoice(s){
    const open=s.kind==='unveil',cost=open?2000:4000,rows=[row('pass','建议跳过',open?'暗牌牌面未知，跳过可保留2000点。':'不锁定，保留4000点并让牌桌公开结算。')];
    if(s.scores[s.seat]>=cost){
      const attack=s.hand.length===13-3*s.groups.length&&xiangting(shapeFor(s.hand,s.groups))===0;
      const pay=open?attack&&s.sticks>=5&&s.wall<16:s.threats.length>0&&s.scores[s.seat]>cost+4000;
      rows.push(row(open?'unveil':'lock',open?'建议开牌':'建议锁定',open?'支付2000点争取开牌，原玩家仍可锁定。':'支付4000点使这张牌保持盖住。',0,0,0,pay?1:-1));
    }
    return order(rows);
  }
  function specialHand(s){
    const blood=s.eventRule==='blood',g=s.gaps?.[s.seat],known=knownCounts(s);
    if(blood && !s.gaps?.[s.seat] || !blood&&!s.wild)return [];
    const rows=[];
    const ranks=(hand,groups,blocked=[],allowReach=false)=>{
      const must=blood&&hand.some(t=>t[1]===g);
      const forbidden=new Set(blocked.map(normal));
      const choices=[];
      for(const t of new Set(hand)){
        if(forbidden.has(normal(t))||must&&t[1]!==g)continue;
        if(!blood&&s.riichi&&s.lastDraw&&t!==s.lastDraw)continue;
        const keep=without(hand,[t]),m=metrics(s,keep,groups,t,known,true);
        const risk=blood?0:danger(t,s,threats(s));
        const rest=-risk*(m.d>=2?35:4)+retention(keep,s)*.03;
        const route=!blood&&m.d>0&&groups.some(g=>!g.closed)?openRoute(keep,groups,s,known):'';
        const unclear=!blood&&m.d>0&&groups.some(g=>!g.closed)&&!route;
        const info=m.ready?wildWaitText(m.ready):guideProgress(m.d)+'，'+m.outs+'枚未见进张。'+(m.high?
          m.winName+'等普通荣和 '+m.low+'～'+m.high+' 点，自摸每位在场对手另加1000点。':route?'可走'+route+'。':unclear?'副露后还缺明确的役。':'');
        const value=m.ready?wildLineValue(m.ready):-m.d*100+m.outs*.4-(unclear?12:0);
        const cut=row('discard '+t,'建议打 '+guideTile(t),info,m.d,m.outs,m.ready?.high||m.high,rest+value);
        if(m.ready)cut.ready=m.ready;
        if(unclear)cut.openUnclear=true;
        choices.push(cut);
        if(allowReach&&m.ready&&!s.riichi&&groups.every(g=>g.closed)&&s.scores[s.seat]>=coachEvents.cost(s)&&
          (!s.reachTiles?.length||s.reachTiles.includes(t))){
          const reach=wildReady(s,keep,groups,t,known,m.forms,true);
          const lock=reach.status==='river'||reach.status==='table'||s.threats.length||s.wall<=12?-3:.2;
          choices.push({...cut,key:'riichi '+t,title:'建议立直 · 打 '+guideTile(t),ready:reach,note:wildWaitText(reach),
            score:reach.high,priority:rest+wildLineValue(reach)+lock});
        }
      }
      return order(choices);
    };
    if(s.kind==='rank'){
      rows.push(...ranks(s.hand,s.groups,s.blocked||[],!blood&&s.allowReach));
    }else if(s.kind==='call'){
      const pass=metrics(s,s.hand,s.groups,null,known,true),closed=s.groups.every(g=>g.closed);
      const skip=row('pass','建议跳过',pass.ready?wildWaitText(pass.ready):'保留当前手牌。',pass.d,pass.outs,
        pass.ready?.high||pass.high,(pass.ready?wildLineValue(pass.ready):-pass.d*100+pass.outs*.4)+.4);
      if(pass.ready)skip.ready=pass.ready;
      rows.push(skip);
      for(const op of s.calls||[])if((!blood||op.type!==2)&&(!blood||s.tile[1]!==g)){
        for(const used of usableCombinations(op,s)){
          const hand=without(s.hand,used);if(!hand)continue;
          const groups=[...s.groups,{tiles:[...used,s.tile],closed:false}];
          if(op.type===5){
            const m=metrics(s,hand,groups,null,known),unclear=!blood&&closed&&!openRoute(hand,groups,s,known)&&!m.ready?.ronOuts&&!m.ready?.tsumoOuts;
            const kan=row('daiminkan '+used.join(' '),'建议明杠 '+guideTile(s.tile),blood?'明杠向供牌家收2000点，补摸后再选弃牌。':'先补摸，再按百搭牌重新判断。',
              m.d,m.outs,0,(m.ready?wildLineValue(m.ready):-m.d*100+m.outs*.4)-(unclear?105:0));
            if(unclear)kan.openUnclear=true;
            rows.push(kan);
          }
          else{
            const r=ranks(hand,groups,blood?[]:kuikae(s.tile,used,op.type))[0];
            if(r){
              const follow=r.key.split(' ')[1];
              rows.push({...r,key:(op.type===2?'chi ':'pon ')+used.join(' ')+' then '+follow,
                ...(s.eventRule==='wild'?{meld:{type:op.type,used,hand,groups,follow}}:{}),
                priority:r.priority-(closed&&r.openUnclear?105:0),
                title:'建议'+(op.type===2?'吃 ':'碰 ')+guideTile(s.tile),note:'用'+used.map(guideTile).join('、')+'，随后'+r.title.replace('建议','')+'。'+r.note});
            }
          }
        }
      }
      if(!blood&&closed&&rows.length>1&&rows.slice(1).every(r=>r.openUnclear||r.ready&&!r.ready.ronOuts&&!r.ready.tsumoOuts)){
        skip.note='保留门清和立直机会。'+(rows.slice(1).every(r=>r.ready?.status==='no-yaku')?'吃碰后听牌也无役。':'鸣牌后暂时没有明确的和牌路线。')+(pass.ready?wildWaitText(pass.ready):'');
      }
      if(!blood&&closed&&s.wall>16&&!threats(s).length){
        // Keep pass when opening neither advances the hand nor gives it a
        // credible yaku, or when every live winning tile would pay zero.
        return order(rows.filter(r=>r===skip||!(
          r.openUnclear&&r.d>=pass.d || r.ready&&!r.ready.ronOuts&&!r.ready.tsumoOuts&&pass.d<=1
        )));
      }
    }else{
      const base=ranks(s.hand,s.groups,s.blocked||[])[0];
      const pass=row('pass','建议跳过杠','保留当前牌形。'+(base?.ready?wildWaitText(base.ready):''),base?.d||0,base?.outs||0,base?.score||0,base?.priority||0);
      if(base?.ready)pass.ready=base.ready;
      rows.push(pass);
    }
    if(s.kind!=='call')for(const offer of s.selfKans||[])for(const t of new Set(offer.combinations.flatMap(a=>a.split('|')).filter(t=>tileTypes.includes(normal(t))).map(normal))){
      const used=s.hand.filter(x=>normal(x)===t);
      if((offer.type===4&&used.length!==4)||(offer.type===6&&used.length!==1)||blood&&t[1]===g)continue;
      const groups=s.groups.map(g=>({...g,tiles:g.tiles.slice()}));
      if(offer.type===4)groups.push({tiles:used,closed:true});
      else{const p=groups.find(g=>g.tiles.length===3&&g.tiles.every(v=>normal(v)===t));if(!p)continue;p.tiles.push(used[0]);}
      const m=metrics(s,without(s.hand,used),groups,null,known);
      rows.push(row((offer.type===4?'ankan ':'kakan ')+t,(offer.type===4?'建议暗杠 ':'建议加杠 ')+guideTile(t),
        blood?'按杠种收点。流局未听时要退还杠收。':'百搭不参与杠，补摸后重新分析。',m.d,m.outs,0,
        (m.ready?wildLineValue(m.ready):-100*m.d+.4*m.outs)+(blood&&s.wall>12?2:0)));
    }
    return order(rows);
  }
  function options(s){
    if(!s.eventRule || phase(s)&&!coachEvents.phases[s.kind].includes(s.eventRule))return [];
    if(s.kind==='exchange'||s.kind==='give')return exchange(s);
    if(s.kind==='star')return starChoices(s);
    if(s.kind==='gap')return gapChoices(s);
    if(s.kind==='unveil'||s.kind==='lock')return nightChoice(s);
    return specialHand(s);
  }
  function actualWin(s){
    const tsumo=s.win==='自摸',t=tsumo?s.lastDraw||s.hand.at(-1):s.tile;
    const hand=tsumo&&t?without(s.hand,[t]):s.hand;
    if(!t||!hand||!s.winFacts)return null;
    const f=s.winFacts,groups=s.groups;
    if(s.eventRule==='blood'){
      const w=bloodWin(hand,groups,t,s.gaps?.[s.seat],{last:f.last,kan:f.kanDraw||f.afterKanDiscard||f.robKan,firstWin:f.heaven||f.earth});
      return w?{points:tsumo?(w.points+1000)*(3-(s.outSeats?.length||0)):w.points,names:w.name+' '+w.han+'番'}:null;
    }
    const params=coachEvents.scoreParams({...s,localWin:f},{baopai:s.riichi&&coachEvents.spell(s,1,1)?[]:s.indicators.map(coreTile),
      lizhi:s.riichi?s.doubleReach?2:1:0,haidi:f.last&&!f.kanDraw&&!f.robKan?(tsumo?1:2):0,
      lingshang:!!f.kanDraw,qianggang:!!f.robKan,tianhu:f.heaven?1:f.earth?2:0,
      yifa:s.eventRule==='burst'?s.riichi&&s.burstState?.[s.seat]&&!s.burstState[s.seat][1]:!!s.publicIppatsu});
    const all=hand.concat(groups.flatMap(g=>g.tiles),t),b=coachEvents.doraCounts(all,s);
    params.coachEventHan=(s.eventRule==='eclipse'?b.dora-b.shadow:0)+(s.eventRule==='chant'&&s.chants?coachEvents.chantHan(s.chants[s.seat]):0)+
      (s.eventRule==='stake'&&s.riichi?coachEvents.betBonus(s.reachBet):0)+(s.eventRule==='burst'?(Number(!!s.riichi)+(!tsumo&&s.burstState?.[f.payer]?.[1]?2:0)):0)+
      (coachEvents.spell(s,1,5)?params.hupai.lizhi+Number(params.hupai.yifa):0)+(coachEvents.spell(s,1,3)?b.shadow:0);
    const sh=pointShape(hand,groups),score=j=>{
      if(j)sh._bingpai[j[1]][+j[0]]++;
      const rv=tsumo?scoring.hule(sh.clone().zimo(coreTile(t)),null,params):scoring.hule(sh,coreTile(t)+'+',params);
      if(j)sh._bingpai[j[1]][+j[0]]--;
      if(!rv?.defen)return null;
      const p=coachEvents.payments(s,tsumo?null:rv,tsumo?rv:null);
      let points=tsumo?p.tsumo:p.ronBySeat?.[f.payer]??p.ron;
      if(!tsumo&&s.seatWind===0&&coachEvents.spell(s,0,5))points+=1000*(b.red+(s.riichi&&coachEvents.spell(s,1,1)?0:b.dora)+(coachEvents.spell(s,1,3)?b.shadow:0));
      if(s.riichi&&coachEvents.spell(s,2,3))points=Math.max(0,points-300*(s.afterReachCuts||0));
      return {points,names:rv.hupai?.map(y=>y.name).join('、')||''};
    };
    if(s.eventRule!=='wild')return score(null);
    sh._coachJoker=true;
    return tileTypes.map(score).filter(Boolean).sort((a,b)=>b.points-a.points)[0]||null;
  }
  function reply(s,r,engine){
    if(!r)return {note:'等待牌桌同步活动所需的信息',engine};
    let high='';
    if(r.ready){
      const ron=pointRange(r.ready.wins,'ron'),tsumo=pointRange(r.ready.wins,'tsumo');
      high=[ron?'普通荣和 '+ron:'',tsumo?'自摸实收 '+tsumo:''].filter(Boolean).join('，');
    }
    return {engine,advice:{eventAction:r.key,title:r.title,note:r.note},guide:{situation:'持点 '+s.scores[s.seat]+' · 余牌 '+s.wall,
      lesson:r.note,main:r.title,high,eventLine:coachEvents.situation(s),opponents:opponentGuide(s)}};
  }
  return {phase,custom,options,reply,bloodWin,wildForms,wildcardWaits,actualWin};
})();
