// Entirely synthetic opening hand. No account or live game is contacted.
(() => {
  const hand='2m 3m 4p 5p 6p 2s 3s 4s 6s 7s 8s 2p 2p 7z'.split(' ');
  const scores=[25000,25000,25000,25000],markers=['9s'];
  const round={key:'desktop-offline-fixture',players:4,seat:0,wind:0,dealer:0,honba:0};
  const emit=(tag,payload)=>document.dispatchEvent(new CustomEvent(tag,{detail:JSON.stringify(payload)}));
  const archive=payload=>emit('local-riichi-postgame-v1',payload);
  window.coachTest={
    offer(baseMs=5000,bankMs=20000){
      const decision={kind:'rank',hand,scores,wall:69,turn:1,threats:[],reach:false,tile:null,calls:[],selfKans:[]};
      archive({rows:[{hand:round,record:{step:0,markers,move:{type:'start',hand,scores,sticks:0,indicators:markers},decision}}]});
      const state={...decision,players:4,seat:0,seatWind:0,wind:0,honba:0,sticks:0,step:0,roundNumber:1,
        indicators:markers,groups:[],melds:0,blocked:[],visible:[],rivers:[[],[],[],[]],openCounts:[0,0,0,0],
        tableMelds:[[],[],[],[]],lastDraw:'7z',allowReach:false};
      emit('local-riichi-hand-v1',{status:'rank',state,start:performance.now(),budget:baseMs+bankMs,baseMs,bankMs});
    },
    checkLayout(){
      const host=[...document.querySelectorAll('div')].find(n=>n.shadowRoot?.querySelector('.grip')),root=host.shadowRoot,q=s=>root.querySelector(s);
      const x=host.getBoundingClientRect().x;
      q('.grip').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
      const moved=host.getBoundingClientRect().x<x;
      q('#tab-table').click();const table=!q('#pane-table').hidden;q('#tab-strategy').click();
      q('.tune').click();q('.home').click();q('.tune').click();
      document.body.dataset.layoutCheck=moved&&table&&!q('.tile').hidden&&q('.grip').getBoundingClientRect().width>160?'ok':'failed';
    },
    async activities(){
      const root=[...document.querySelectorAll('div')].find(n=>n.shadowRoot?.querySelector('.rule-select')).shadowRoot;
      const select=root.querySelector('.rule-select'),done=[];
      const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
      const samples={
        asura:{kind:'exchange',outSeats:[]},blood:{kind:'gap',indicators:[],hand:hand.map(t=>t==='7z'?'1m':t)},
        wild:{kind:'exchange',wild:true,hand:hand.slice(1),outSeats:[]},stars:{kind:'star',hand:hand.slice(0,-1),starPool:['1m','0p','1z']},
        vulture:{kind:'give',hand:[...hand,'1z','2z','3z'],returnGroups:[[1,3]]},
        opened:{openTiles:[[],['1z'],[],[]]},mirror:{openTiles:[[],['3z'],[],[]]},night:{kind:'unveil',hand:hand.slice(0,-1)},
        fate:{openTiles:[['2m'],['1z'],[],[]],fateCounts:[1,1,0,0]},
        eclipse:{indicators:['4p','5p','4p']},fever:{indicators:['4p','5p','4p']},dragon:{indicators:['4p','5p','4p'],dragonSeat:1},
        comeback:{},stake:{},chant:{},burst:{burstState:[[0,false],[0,false],[0,false],[0,false]]},arcana:{spellCode:20401},ancient:{}
      };
      try{
        for(const [id,extra] of Object.entries(samples)){
          const info={...round,key:'desktop-room-'+id},state={players:4,seat:0,seatWind:0,wind:0,honba:0,sticks:0,step:0,
            roundNumber:done.length+20,kind:'rank',hand:[...hand],indicators:['9s'],groups:[],melds:0,blocked:[],visible:[],
            rivers:[[],[],[],[]],openCounts:[0,0,0,0],tableMelds:[[],[],[],[]],calls:[],selfKans:[],threats:[],scores,wall:58,lastDraw:null,...extra};
          archive({rows:[{hand:info,record:{step:0,markers:state.indicators,move:{type:'start',hand:hand.slice(),scores,sticks:0,indicators:state.indicators}}}]});
          emit('local-riichi-hand-v1',{status:'等待自己的出牌回合'});select.value=id;select.dispatchEvent(new Event('change'));
          emit('local-riichi-hand-v1',{status:state.kind,state,start:performance.now(),budget:25000,baseMs:5000,bankMs:20000});
          let matched=false;
          for(let i=0;i<100;i++){const panel=root.querySelector('small').textContent;
            if(panel.includes('活动规则 · '+select.selectedOptions[0].textContent)&&root.querySelector('strong').textContent.startsWith('建议')){matched=true;break;}
            await pause(35);
          }
          if(!matched)throw Error(id+' '+root.querySelector('strong').textContent+' '+root.querySelector('small').textContent);
          done.push(id);
        }
        document.body.dataset.activities='18/18';
      }catch(error){document.body.dataset.activities='失败 '+error.message;}
    },
    finish(){
      archive({rows:[{hand:round,record:{step:1,markers,move:{type:'discard',seat:0,tile:'7z',drawn:true,reach:false}}},
        {hand:round,record:{step:2,markers,move:{type:'draw_end',scores,delta:[0,0,0,0]}},finish:{scores}}],
        settlement:{handKey:round.key,scores,order:[0,1,2,3]}});
    }
  };
})();
