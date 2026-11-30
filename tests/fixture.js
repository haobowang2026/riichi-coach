// Entirely synthetic opening hand. No account or live game is contacted.
(() => {
  const hand='2m 3m 4p 5p 6p 2s 3s 4s 6s 7s 8s 2p 2p 7z'.split(' ');
  const scores=[25000,25000,25000,25000],markers=['9s'];
  const round={key:'desktop-offline-fixture',players:4,seat:0,wind:0,dealer:0,honba:0};
  const emit=(tag,payload)=>document.dispatchEvent(new CustomEvent(tag,{detail:JSON.stringify(payload)}));
  const archive=payload=>emit('local-riichi-postgame-v1',payload);
  window.coachTest={
    offer(){
      const decision={kind:'rank',hand,scores,wall:69,turn:1,threats:[],reach:false,tile:null,calls:[],selfKans:[]};
      archive({rows:[{hand:round,record:{step:0,markers,move:{type:'start',hand,scores,sticks:0,indicators:markers},decision}}]});
      const state={...decision,players:4,seat:0,seatWind:0,wind:0,honba:0,sticks:0,step:0,roundNumber:1,
        indicators:markers,groups:[],melds:0,blocked:[],visible:[],rivers:[[],[],[],[]],openCounts:[0,0,0,0],
        tableMelds:[[],[],[],[]],lastDraw:'7z',allowReach:false};
      emit('local-riichi-hand-v1',{status:'rank',state,start:performance.now(),budget:25000,baseMs:5000,bankMs:20000});
    },
    finish(){
      archive({rows:[{hand:round,record:{step:1,markers,move:{type:'discard',seat:0,tile:'7z',drawn:true,reach:false}}},
        {hand:round,record:{step:2,markers,move:{type:'draw_end',scores,delta:[0,0,0,0]}},finish:{scores}}],
        settlement:{handKey:round.key,scores,order:[0,1,2,3]}});
    }
  };
})();
