'use client';
import {useEffect,useSyncExternalStore} from 'react';
import type {LiveSnapshot,LiveEvent} from '../../lib/live/types';
import {getKnownLiveSnapshot} from '../../lib/known-baseline';
import {mergeLiveSnapshots,asRetainedLiveSnapshot} from '../../lib/live/merge';

export type LiveConnection='connecting'|'streaming'|'polling'|'paused'|'offline';
export type LiveFeedState={snapshot:LiveSnapshot|null;connection:LiveConnection;pause:boolean;refreshing:boolean;lastMessageAt:string|null;lastHeartbeatAt:string|null;newEventIds:string[];error:string|null};
// Identical on the server and first client render: the investigation never
// depends on network availability for its first populated frame.
const INITIAL:LiveFeedState={snapshot:getKnownLiveSnapshot(),connection:'connecting',pause:false,refreshing:false,lastMessageAt:null,lastHeartbeatAt:null,newEventIds:[],error:null};
let state:LiveFeedState=INITIAL;
const STORAGE_KEY='funboy-live-last-good-v3';
const listeners=new Set<()=>void>();
let stream:EventSource|null=null;
let polling:ReturnType<typeof setInterval>|null=null;
let watchdog:ReturnType<typeof setInterval>|null=null;
let reconnect:ReturnType<typeof setTimeout>|null=null;
let flashTimer:ReturnType<typeof setTimeout>|null=null;
let stopTimer:ReturnType<typeof setTimeout>|null=null;
let pending:Promise<void>|null=null;
let controller:AbortController|null=null;
let started=false,restored=false,generation=0;
const seen=new Set<string>((INITIAL.snapshot?.events||[]).map(eventKey));

function emit(patch:Partial<LiveFeedState>){state={...state,...patch};for(const listener of listeners)listener();}
function eventKey(event:LiveEvent):string{
 if(typeof event.logIndex==='number')return [event.chain,event.txHash,'log',event.logIndex].join(':');
 if(event.verification==='verified'&&event.id.includes(':native:'))return `${event.chain}:${event.id}`;
 return [event.chain,event.txHash,event.from,event.to,event.tokenAddress||event.asset,event.rawAmount??event.amount,event.sourceClassification||event.classification].join(':');
}
function validSnapshot(raw:unknown):raw is LiveSnapshot{
 const v=raw as LiveSnapshot;
 return !!v&&v.version===1&&typeof v.fetchedAt==='string'&&Number.isFinite(Date.parse(v.fetchedAt))&&Array.isArray(v.events)&&v.events.length<=5000&&Array.isArray(v.wallets)&&Array.isArray(v.tokens)&&Array.isArray(v.providers)&&!!v.stats&&!!v.secondary&&!!v.cursor;
}
function restoreBrowserSnapshot(){
 if(restored)return;restored=true;
 try{
  const text=localStorage.getItem(STORAGE_KEY);if(!text||text.length>3500000)return;
  const saved:unknown=JSON.parse(text);if(!validSnapshot(saved))return;
  const dated=asRetainedLiveSnapshot(saved,'BROWSER_LAST_GOOD_SNAPSHOT');
  const snapshot=mergeLiveSnapshots(getKnownLiveSnapshot(),dated);
  for(const event of snapshot.events)seen.add(eventKey(event));emit({snapshot});
 }catch{/* Bundled evidence remains available if browser storage is disabled. */}
}
function persistSnapshot(snapshot:LiveSnapshot){try{const text=JSON.stringify(snapshot);if(text.length<=3500000)localStorage.setItem(STORAGE_KEY,text);}catch{/* Browser quota errors do not interrupt the monitor. */}}
function accept(raw:unknown,connection:LiveConnection){
 if(!validSnapshot(raw))throw new Error('INVALID_LIVE_RESPONSE');
 const data=mergeLiveSnapshots(state.snapshot||getKnownLiveSnapshot(),raw);
 const byId=new Map<string,LiveEvent>();for(const event of data.events)if(event&&typeof event.txHash==='string'&&event.verification!=='rejected')byId.set(eventKey(event),event);
 const events=[...byId.values()].sort((a,b)=>Date.parse(b.timestamp||'')-Date.parse(a.timestamp||''));
 const fresh=events.filter(e=>!seen.has(eventKey(e))).map(e=>e.id);for(const event of events)seen.add(eventKey(event));
 if(seen.size>10000){seen.clear();for(const event of events)seen.add(eventKey(event));}
 if(flashTimer)clearTimeout(flashTimer);const snapshot={...data,events};
 emit({snapshot,connection:state.pause?'paused':connection,lastMessageAt:new Date().toISOString(),error:null,newEventIds:fresh});persistSnapshot(snapshot);
 if(fresh.length)flashTimer=setTimeout(()=>emit({newEventIds:[]}),8000);
}
function clearPolling(){if(polling)clearInterval(polling);polling=null;}
function beginPolling(){if(polling||state.pause||!started)return;polling=setInterval(()=>{if(!document.hidden)void refreshLiveFeed();},15000);}
function scheduleReconnect(){if(reconnect||state.pause||!started)return;reconnect=setTimeout(()=>{reconnect=null;connectStream();},7000);}
function connectStream(){
 if(stream||state.pause||!started)return;if(typeof EventSource==='undefined'){beginPolling();return;}
 const current=generation,source=new EventSource('/api/stream');stream=source;
 source.addEventListener('snapshot',event=>{if(current!==generation||state.pause)return;try{accept(JSON.parse((event as MessageEvent).data),'streaming');clearPolling();}catch{emit({error:'INVALID_STREAM_SNAPSHOT'});beginPolling();}});
 source.addEventListener('heartbeat',()=>{if(current===generation&&!state.pause)emit({lastHeartbeatAt:new Date().toISOString()});});
 source.onerror=()=>{if(current!==generation||state.pause)return;source.close();if(stream===source)stream=null;emit({connection:'polling'});beginPolling();scheduleReconnect();};
}
async function fetchSnapshot(manual=false){
 const local=new AbortController();controller=local;const current=generation,timeout=setTimeout(()=>local.abort(),12000);emit({refreshing:true});
 try{const response=await fetch('/api/live',{signal:local.signal,cache:'no-store'});if(!response.ok)throw new Error(`LIVE_HTTP_${response.status}`);const data=await response.json();if(current===generation&&(manual||!state.pause))accept(data,state.connection==='streaming'?'streaming':'polling');}
 catch(error){if(current===generation&&(manual||!state.pause))emit({connection:state.pause?'paused':state.connection==='streaming'?'streaming':'offline',error:error instanceof Error?error.message:'LIVE_UNAVAILABLE'});}
 finally{clearTimeout(timeout);if(controller===local)controller=null;emit({refreshing:false});}
}
export function refreshLiveFeed(manual=false):Promise<void>{if(pending)return pending;pending=fetchSnapshot(manual).finally(()=>{pending=null;});return pending;}
export function setLivePaused(pause:boolean){
 if(state.pause===pause)return;generation++;if(stream)stream.close();stream=null;clearPolling();if(reconnect)clearTimeout(reconnect);reconnect=null;controller?.abort();emit({pause,connection:pause?'paused':'connecting'});
 if(!pause&&started){connectStream();beginPolling();void refreshLiveFeed();}
}
function start(){
 if(started)return;started=true;restoreBrowserSnapshot();if(state.pause){emit({connection:'paused'});return;}
 // An unavailable initial HTTP read must not delay the streaming connection.
 connectStream();beginPolling();void refreshLiveFeed();
 watchdog=setInterval(()=>{if(!started||state.pause||document.hidden)return;if(!state.lastMessageAt||Date.now()-Date.parse(state.lastMessageAt)>35000){beginPolling();void refreshLiveFeed();}},10000);
}
function stop(){started=false;generation++;if(stream)stream.close();stream=null;controller?.abort();clearPolling();if(reconnect)clearTimeout(reconnect);reconnect=null;if(watchdog)clearInterval(watchdog);watchdog=null;}
function subscribe(listener:()=>void){listeners.add(listener);if(stopTimer)clearTimeout(stopTimer);stopTimer=null;start();return()=>{listeners.delete(listener);if(!listeners.size)stopTimer=setTimeout(stop,10000);};}
const getSnapshot=()=>state;
const getServerSnapshot=()=>INITIAL;
export function useLiveFeed(){
 const value=useSyncExternalStore(subscribe,getSnapshot,getServerSnapshot);
 useEffect(()=>{const visible=()=>{if(!document.hidden&&!state.pause&&started&&(!state.lastMessageAt||Date.now()-Date.parse(state.lastMessageAt)>30000))void refreshLiveFeed();};document.addEventListener('visibilitychange',visible);return()=>document.removeEventListener('visibilitychange',visible);},[]);
 return {...value,setPause:setLivePaused,refresh:()=>refreshLiveFeed(true)};
}
