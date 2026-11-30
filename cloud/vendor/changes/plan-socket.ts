/* Riichi Coach modification. Distributed under the Sign-In with ChatGPT DevKit Noncommercial License in ../LICENSE. See ../SOURCE.txt. */
// Bundled inside the authenticated local DevKit. A connection carries one
// independent, store=false turn at a time. Never replay an accepted turn.
import { createHash } from 'node:crypto';
import { ChatGPTError, isObject } from './errors.js';
import { responseError } from './models.js';
import type { ResponseInputMessage, StreamResponseOptions } from './types.js';

type Reply = { text: string; reportedModel?: string; reportedTier?: string; reportedEffort?: string;
  timing: { transport: 'socket'; firstEventMs: number; firstTextMs: number; completedMs: number } };
const identity=(key:string)=>createHash('sha256').update(key).digest('hex');
const endpoint='wss://api.openai.com/v1/responses';
// Node's built-in WebSocket accepts headers and uses the runtime's dispatcher.
const NodeSocket=globalThis.WebSocket as unknown as new(url:string,options:{headers:Record<string,string>})=>WebSocket;

export class PlanSocket {
  private socket: WebSocket|null=null;
  private owner='';
  private opening: Promise<boolean>|null=null;
  private retryAt=0;
  private busy=false;
  get ready(){return this.socket?.readyState===1;}

  close(){
    const old=this.socket;
    this.socket=null;this.owner='';this.opening=null;this.busy=false;this.retryAt=0;
    try{old?.close();}catch{}
  }

  warm(key:string,signal:AbortSignal):Promise<boolean>{
    if(signal.aborted)return Promise.resolve(false);
    const id=identity(key);
    if(this.owner!==id){this.close();this.owner=id;}
    if(this.socket?.readyState===1)return Promise.resolve(true);
    if(this.opening)return this.opening;
    if(Date.now()<this.retryAt)return Promise.resolve(false);
    let ws:WebSocket;
    try{ws=new NodeSocket(endpoint,{headers:{Authorization:'Bearer '+key}});}
    catch{this.retryAt=Date.now()+90000;return Promise.resolve(false);}
    this.socket=ws;
    const opening=new Promise<boolean>(resolve=>{
      let done=false;
      const finish=(ok:boolean)=>{
        if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',fail);
        ws.removeEventListener('open',opened);ws.removeEventListener('error',fail);ws.removeEventListener('close',fail);
        if(!ok && this.socket===ws){this.socket=null;this.retryAt=Date.now()+20000;try{ws.close();}catch{}}
        resolve(ok && this.socket===ws);
      };
      const opened=()=>finish(true),fail=()=>finish(false);
      const timer=setTimeout(fail,12000);
      signal.addEventListener('abort',fail,{once:true});
      ws.addEventListener('open',opened);ws.addEventListener('error',fail);ws.addEventListener('close',fail);
    });
    this.opening=opening;
    void opening.then(()=>{if(this.opening===opening)this.opening=null;});
    ws.addEventListener('close',()=>{
      if(this.socket===ws){this.socket=null;this.busy=false;this.retryAt=Date.now()+2000;}
    });
    return opening;
  }

  request(key:string,opts:StreamResponseOptions,input:ResponseInputMessage[],signal:AbortSignal):Promise<Reply>|null{
    if(signal.aborted)return Promise.reject(new ChatGPTError('cancelled','Turn expired.'));
    if(this.owner!==identity(key) || this.socket?.readyState!==1){
      void this.warm(key,signal);return null;
    }
    if(this.busy)return null;
    const ws=this.socket;this.busy=true;
    return new Promise<Reply>((resolve,reject)=>{
      const start=performance.now();let firstEventMs=-1,firstTextMs=-1,text='',finished=false;
      const cleanup=()=>{
        if(finished)return false;finished=true;
        signal.removeEventListener('abort',cancel);ws.removeEventListener('message',message);
        ws.removeEventListener('error',broken);ws.removeEventListener('close',broken);
        if(this.socket===ws)this.busy=false;
        return true;
      };
      const fail=(error:unknown,backoff=15000)=>{
        if(!cleanup())return;
        if(this.socket===ws){this.close();this.owner=identity(key);this.retryAt=Date.now()+backoff;}
        reject(error);
      };
      const cancel=()=>fail(new ChatGPTError('cancelled','Turn expired.'),0);
      const broken=()=>fail(new ChatGPTError('socket_interrupted','Response connection closed before completion.',true));
      const message=(event:MessageEvent)=>{
        let m;try{m=JSON.parse(event.data);}catch{broken();return;}
        if(!isObject(m))return;
        if(firstEventMs<0)firstEventMs=Math.round(performance.now()-start);
        if(m.type==='response.output_text.delta' && typeof m.delta==='string'){
          if(firstTextMs<0)firstTextMs=Math.round(performance.now()-start);
          text+=m.delta;if(text.length>16384){broken();return;}
          opts.onDelta?.(m.delta);
        }else if(m.type==='response.completed' && isObject(m.response)){
          if(m.response.status && m.response.status!=='completed'){broken();return;}
          if(!text && Array.isArray(m.response.output))for(const item of m.response.output){
            if(isObject(item) && item.type==='message' && Array.isArray(item.content))for(const part of item.content){
              if(isObject(part) && part.type==='output_text' && typeof part.text==='string')text+=part.text;
            }
          }
          if(!cleanup())return;
          resolve({text,reportedModel:typeof m.response.model==='string'?m.response.model:undefined,
            reportedEffort:isObject(m.response.reasoning)&&typeof m.response.reasoning.effort==='string'?m.response.reasoning.effort:undefined,
            reportedTier:typeof m.response.service_tier==='string'?m.response.service_tier:undefined,
            timing:{transport:'socket',firstEventMs,firstTextMs,completedMs:Math.round(performance.now()-start)}});
        }else if(m.type==='error' || m.type==='response.failed'){
          const err=responseError(m.type==='error'?m:m.response,opts.reasoningEffort,typeof m.status==='number'?m.status:undefined);
          fail(err);
        }else if(m.type==='response.incomplete'){
          fail(new ChatGPTError('response_incomplete','Response was incomplete.',true));
        }
      };
      signal.addEventListener('abort',cancel,{once:true});ws.addEventListener('message',message);
      ws.addEventListener('error',broken);ws.addEventListener('close',broken);
      try{
        ws.send(JSON.stringify({type:'response.create',model:opts.model,input,store:false,
          ...(opts.instructions?{instructions:opts.instructions}:{}),...(opts.reasoningEffort?{reasoning:{effort:opts.reasoningEffort}}:{}),
          ...(opts.serviceTier?{service_tier:opts.serviceTier}:{})}));
      }catch{broken();}
    });
  }
}
