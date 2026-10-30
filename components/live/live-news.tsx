'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUpRight,Clock3,Newspaper,RefreshCw,Rss} from 'lucide-react';
import type {Lang} from '../../lib/i18n';
import {liveT} from '../../lib/live-copy';
import {getKnownNewsFeed} from '../../lib/known-baseline';
import {mergeNewsResults} from '../../lib/news/merge';
import type {NewsResult,NewsScope} from '../../lib/news/types';
import {readBrowserObservation,saveBrowserObservation} from './browser-cache';
import {eventTime,safeLiveUrl} from './format';

const validNews=(v:unknown):v is NewsResult=>!!v&&typeof v==='object'&&Array.isArray((v as NewsResult).items)&&Array.isArray((v as NewsResult).sources)&&['incident','all'].includes((v as NewsResult).scope);
export function LiveNews({lang,paused=false}:{lang:Lang;paused?:boolean}){
 const l=(key:string)=>liveT(lang,key);
 const [scope,setScope]=useState<NewsScope>('incident');
 const [news,setNews]=useState<NewsResult>(()=>getKnownNewsFeed('incident'));
 const current=useRef(news),sequence=useRef(0);
 const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 const load=useCallback(async(signal?:AbortSignal)=>{
  const request=++sequence.current;setBusy(true);
  try{
   const timeout=AbortSignal.timeout(12000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
   const response=await fetch(`/api/news?scope=${scope}`,{signal:combined,cache:'no-store'});
   if(!response.ok)throw new Error('NEWS_UNAVAILABLE');
   const data:unknown=await response.json();if(!validNews(data)||data.scope!==scope)throw new Error('INVALID_NEWS');
   if(sequence.current===request){const merged=mergeNewsResults(current.current.scope===scope?current.current:getKnownNewsFeed(scope),data);current.current=merged;setNews(merged);saveBrowserObservation(`news:${scope}`,merged);setFailed(false);}
  }catch(error){if(sequence.current===request&&!(error instanceof DOMException&&error.name==='AbortError'))setFailed(true);}
  finally{if(sequence.current===request)setBusy(false);}
 },[scope]);
 useEffect(()=>{
  const cached=readBrowserObservation(`news:${scope}`,validNews);
  const dated=cached&&cached.scope===scope?{...cached,mode:'degraded' as const,sources:cached.sources.map(source=>({...source,status:'cached' as const}))}:null;
  const baseline=mergeNewsResults(getKnownNewsFeed(scope),dated||getKnownNewsFeed(scope));
  current.current=baseline;setNews(baseline);
  const controller=new AbortController();void load(controller.signal);return()=>controller.abort();
 },[scope,load]);
 useEffect(()=>{if(paused)return;const controller=new AbortController();const timer=setInterval(()=>{if(!document.hidden)void load(controller.signal);},120000);return()=>{controller.abort();clearInterval(timer);};},[load,paused]);
 const retained=failed||news.sources.some(source=>source.status==='cached');
 return <section className="lv-panel lv-news">
  <header className="lv-panel-head"><h2><span className="lv-section-id">06</span>{l('newsDesk')}</h2><div className="lv-head-actions"><button disabled={busy} onClick={()=>void load()} aria-label={l('refreshNow')}><RefreshCw size={13} className={busy?'spin':''}/></button><a href={`/api/rss?scope=${scope}`} target="_blank" rel="noreferrer" aria-label={l('rssSubscribe')}><Rss size={14}/></a></div></header>
  <div className="lv-news-tabs"><div className="lv-segments"><button className={scope==='incident'?'is-active':''} onClick={()=>setScope('incident')}>{l('incidentNews')}</button><button className={scope==='all'?'is-active':''} onClick={()=>setScope('all')}>{l('allNews')}</button></div><span>{l(retained?'latestKnown':news.mode==='live'?'sourceUpdated':'partialCoverage')}</span></div>
  <div className="lv-headlines">{news.items.slice(0,7).map(item=><a href={safeLiveUrl(item.url)} key={item.id} target="_blank" rel="noreferrer" className="lv-headline"><div><span>{item.publisher}</span><span className="lv-news-language" title={l('sourceLanguage')}>{item.language.toUpperCase()}</span><time dateTime={item.publishedAt||undefined}>{eventTime(item.publishedAt,lang,true)} UTC</time></div><h3>{item.title}<ArrowUpRight size={13}/></h3></a>)}</div>
  {!news.items.length&&<div className="lv-empty lv-empty-small"><Newspaper size={25}/><strong>{l(failed?'newsUnavailable':busy?'loading':'noNews')}</strong><button className="lv-button" onClick={()=>void load()} disabled={busy}>{l('retry')}<RefreshCw size={12}/></button></div>}
  {retained&&<div className="lv-news-retained"><Clock3 size={11}/><span>{l('retainedData')}</span></div>}
  <footer className="lv-news-footer"><p>{l('headlineNote')}</p><a href={`/api/rss?scope=${scope}`} target="_blank" rel="noreferrer"><Rss size={12}/>{l('rssSubscribe')}<ArrowUpRight size={11}/></a></footer>
 </section>;
}
