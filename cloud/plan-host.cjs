// Native Messaging host. Only OpenAI's managed sign-in runtime handles this
// app's OAuth credentials. The browser receives safe status and game moves.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createChatGPT}=require('./vendor/siwc-local.cjs');
const {PlanService,problem}=require('./plan-service.cjs');
const folder=path.resolve(__dirname,'..','..','..','data','chatgpt-plan');
const helper=path.join(__dirname,'ChatGPTCoach.exe');
function protect(flag,input){
  return execFileSync(helper,[flag],{input,maxBuffer:4*1024*1024,windowsHide:true,stdio:['pipe','pipe','ignore']});
}
const client=createChatGPT({appName:'雀魂手牌教练',appId:'riichi-hand-coach',storageDir:folder,redirectPort:0,sendHostId:true,
  credentialEncryption:{id:'windows-dpapi-currentuser-v1',isAvailable:()=>process.platform==='win32'&&fs.existsSync(helper),
    encrypt:s=>protect('--protect',Buffer.from(s,'utf8')),decrypt:b=>protect('--unprotect',Buffer.from(b)).toString('utf8')}});
const service=new PlanService(client,folder);
const asCLI=process.argv.includes('--connect');
// Operator-run, one-off comparison. Browser messages cannot override the
// model selected in the user's settings.
const benchmarkModel=process.argv.includes('--compare-astra')?'gpt-6.2-astra':null;
const benchmarkTier=process.argv.includes('--compare-fast')?'fast':null;
async function runCLI(){
  const before=await service.status();
  if(before.enabled&&before.sharing){console.log('当前教练已获准使用 ChatGPT 套餐。');return;}
  console.log('请在 OpenAI 官方浏览器页面选择你的账号，确认是否允许雀魂手牌教练使用套餐。');
  const result=await service.signIn();
  console.log(result.sharing?'订阅授权成功。请打开教练设置查看可用模型。':'已返回；这个账号尚未授予套餐调用权限。');
}
let closed=false;
const windows=new Map();
function send(message){
  if(closed)return;
  const data=Buffer.from(JSON.stringify(message),'utf8'),header=Buffer.allocUnsafe(4);
  header.writeUInt32LE(data.length);process.stdout.write(Buffer.concat([header,data]));
}
async function handle(req){
  if(!Number.isSafeInteger(req.id))return;
  try{
    let data;
    if(req.kind==='plan-status')data=await service.status(req.detail===true,req.detail===true && req.verify===true);
    else if(req.kind==='bench-warm' && process.argv.includes('--bench-transport'))data={ready:await client.warmResponses({signal:AbortSignal.timeout(13000)})};
    else if(req.kind==='bench-catalog' && process.argv.includes('--bench-transport')){
      const rows=await client.listModels({signal:AbortSignal.timeout(10000)});
      data={tiers:rows.find(r=>r.slug==='gpt-6.2-sol')?.speedTiers||[]};
    }
    else if(req.kind==='plan-loaded'){
      if(!['game','upgrade','settings'].includes(req.surface)||!/^\d+\.\d+\.\d+$/.test(req.version)||!/^[a-p]{32}$/.test(req.extension))throw Error('invalid receipt');
      const state=await service.status();
      const record=JSON.stringify({version:req.version,extension:req.extension,surface:req.surface,at:new Date().toISOString(),
        enabled:state.enabled,sharing:state.sharing,model:state.model,transportReady:state.transportReady,networkVerified:state.networkVerified});
      await fs.promises.mkdir(folder,{recursive:true,mode:0o700});
      await fs.promises.writeFile(path.join(folder,'loaded-'+req.surface+'.json'),record,{mode:0o600});data={ok:true};
    }
    else if(req.kind==='plan-login')data=await service.signIn();
    else if(req.kind==='plan-configure')data=await service.configure(req);
    else if(req.kind==='plan-cancel'){client.cancelSignIn();data=await service.status();}
    else if(req.kind==='plan-release'){
      windows.get(req.ticket)?.abort();data={ok:true};
    }else if(req.kind==='plan-choice'||req.kind==='plan-ahead'){
      const ticket=typeof req.ticket==='string' && /^[a-f0-9-]{36}$/.test(req.ticket)?req.ticket:null;
      const controller=new AbortController();if(ticket)windows.set(ticket,controller);
      const tier=process.argv.includes('--bench-transport') && ['standard','fast','priority'].includes(req.trialTier)?req.trialTier:benchmarkTier;
      const ahead=req.kind==='plan-ahead';
      try{data=await service.choose(ahead?req.cases:req.board,req.expiresAt,benchmarkModel,controller.signal,tier,ahead);}
      finally{if(ticket && windows.get(ticket)===controller)windows.delete(ticket);}
    }
    else throw Object.assign(Error(),{code:'invalid_request'});
    send({id:req.id,data});
  }catch(e){send({id:req.id,error:problem(e)});}
}
async function runHost(){
  let buf=Buffer.alloc(0);
  const finish=()=>{closed=true;client.cancelSignIn();service.invalidate();};
  process.stdin.on('end',finish);process.stdout.on('error',()=>{finish();process.exit(0);});
  // Keep the local bridge available if Windows or the network is still
  // starting; later status checks perform the ordinary session validation.
  let initial=null;
  try{initial=await service.status();}catch{}
  send({ready:true,state:initial});
  process.stdin.on('data',chunk=>{
    buf=Buffer.concat([buf,chunk]);
    while(buf.length>=4){
      const size=buf.readUInt32LE();if(size<2||size>512*1024){finish();process.exit(1);}
      if(buf.length<4+size)break;
      const raw=buf.subarray(4,4+size);buf=buf.subarray(4+size);
      try{void handle(JSON.parse(raw));}catch{finish();process.exit(1);}
    }
  });
}
(asCLI?runCLI():runHost()).catch(e=>{if(asCLI)console.error(problem(e).message);process.exitCode=1;});
