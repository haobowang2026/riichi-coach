// Milliseconds. These are application wait ceilings, independent of how
// long the provider actually takes. All surfaces use the same clock policy.
const coachReasoning=(()=>{
  const levels={
    none:   {label:'关闭',turn:1800,ahead:4500,bank:0},
    minimal:{label:'极低',turn:2500,ahead:6500,bank:0},
    low:    {label:'低',turn:3500,ahead:8000,bank:0},
    medium: {label:'中',turn:5000,ahead:11000,bank:1000},
    high:   {label:'高',turn:7000,ahead:14000,bank:2000},
    xhigh:  {label:'超高',turn:9000,ahead:20000,bank:4000},
    max:    {label:'最大',turn:12000,ahead:26000,bank:7000},
    ultra:  {label:'极致',turn:15000,ahead:35000,bank:10000}
  };
  const standard={label:'模型默认',turn:3500,ahead:14000,bank:0};
  const entry=id=>Object.hasOwn(levels,id)?levels[id]:standard;
  function listed(model){
    if(Array.isArray(model?.reasoningLevels))return Object.keys(levels).filter(k=>model.reasoningLevels.includes(k));
    // Before the first catalog refresh, preserve the two verified choices of
    // previous versions. A real catalog (including an empty list) wins.
    return ['gpt-6.2-sol','gpt-6.2-astra'].includes(model?.slug)?['low','high']:[];
  }
  // The pinned Responses schema and the subscription endpoint accept through
  // max. The account's general model catalog can also advertise ultra.
  function choices(model){return listed(model).filter(k=>k!=='ultra'&&!model?.unavailableReasoningLevels?.includes(k));}
  function preferences(model,saved){
    const ids=choices(model),fallback=ids.includes(model?.defaultReasoning)?model.defaultReasoning:ids[0]||'default';
    const pick=(field,usual)=>ids.includes(saved?.[field])?saved[field]:ids.includes(usual)?usual:fallback;
    return {turn:pick('turn','low'),ahead:pick('ahead','high'),useBank:saved?.useBank===true};
  }
  function valid(model,p){
    if(!p||typeof p.useBank!=='boolean')return false;
    const ids=choices(model);if(!ids.length)ids.push('default');
    return ids.includes(p.turn)&&ids.includes(p.ahead);
  }
  function cutoff(start,baseEnd,tableEnd,p){
    const level=entry(p?.turn),target=start+level.turn;
    const bank=baseEnd===null?0:Math.max(0,tableEnd-baseEnd);
    const baseLimit=baseEnd===null?start+3500:p?.useBank&&bank>0&&level.bank>0?
      baseEnd+Math.min(bank,level.bank):baseEnd-1200;
    return Math.min(target,baseLimit,tableEnd-2350);
  }
  function window(clock,p,now){
    const split=Number.isFinite(clock.baseMs)&&clock.baseMs>0&&Number.isFinite(clock.bankMs)&&clock.bankMs>=0&&
      clock.baseMs+clock.bankMs===clock.budget;
    const start=Number.isFinite(clock.start)?Math.min(clock.start,now):now;
    const baseEnd=split?start+clock.baseMs:null,tableEnd=Number.isFinite(clock.budget)&&clock.budget>0?start+clock.budget:Infinity;
    const stop=cutoff(start,baseEnd,tableEnd,p);
    return {start,baseEnd,tableEnd,stop,short:stop<start+entry(p?.turn).turn};
  }
  function receipt(requested,reported){
    if(reported&&Object.hasOwn(levels,reported)){
      if(requested&&requested!==reported&&Object.hasOwn(levels,requested))return '请求'+entry(requested).label+'档，回执'+entry(reported).label+'档';
      return reported==='none'?'关闭额外思考':entry(reported).label+'思考';
    }
    return requested&&Object.hasOwn(levels,requested)?'已请求'+entry(requested).label+'档':'';
  }
  return {levels,entry,listed,choices,preferences,valid,cutoff,window,receipt};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=coachReasoning;
