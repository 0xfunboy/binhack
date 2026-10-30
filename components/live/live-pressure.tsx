'use client';
import {useEffect,useMemo,useState} from 'react';
import {ArrowUpRight,ChartNoAxesCombined,Search,SlidersHorizontal} from 'lucide-react';
import type {Lang} from '../../lib/i18n';
import type {LiveEvent,LiveToken} from '../../lib/live/types';
import {liveT} from '../../lib/live-copy';
import {eventTime,liveEventKind,liveNumber,liveUsd} from './format';

type PressureToken=LiveToken&{marketCapUsd?:number|null;volume24hUsd?:number|null};
type PricedSwap=NonNullable<LiveEvent['swap']>&{inputUsd?:number|null};
const STABLE_SYMBOLS=new Set(['USDT','USDC','DAI','USDS','RLUSD','USD1','TUSD','FDUSD','USDE','USDD','GHO','SUSD','FRAX','PYUSD','LUSD','BUSD','USDG','USDP','USDD','USDT0']);
export function LivePressurePanel({tokens,events,lang}:{tokens:PressureToken[];events:LiveEvent[];lang:Lang}) {
 const l=(key:string)=>liveT(lang,key);const [sort,setSort]=useState('volume');const [query,setQuery]=useState('');const [hideStable,setHideStable]=useState(true);const [window,setWindow]=useState('6');const [now,setNow]=useState<number|null>(null);
 useEffect(()=>{setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
 const ratio=(token:PressureToken,key:string):number|null=>{
  if(key==='remaining'){const initial=Number(token.reportedInitialAmount);return initial>0?Number(token.heldAmount)/initial:null;}
  if(key==='holdings')return token.heldUsd;
  const base=key==='volume'?token.volume24hUsd:token.marketCapUsd;
  return typeof token.heldUsd==='number'&&typeof base==='number'&&base>0?token.heldUsd/base:null;
 };
 const shown=useMemo(()=>tokens.filter(token=>(!hideStable||!STABLE_SYMBOLS.has(token.asset.toUpperCase()))&&(!query||`${token.asset} ${token.tokenAddress||''}`.toLowerCase().includes(query.toLowerCase()))).sort((a,b)=>(ratio(b,sort)??-1)-(ratio(a,sort)??-1)).slice(0,query?80:6),[tokens,query,hideStable,sort]);
 const totals=useMemo(()=>{
  const dated=events.filter(event=>event.timestamp&&Number.isFinite(Date.parse(event.timestamp))&&event.verification!=='rejected');const latest=dated.length?Math.max(...dated.map(event=>Date.parse(event.timestamp!))):null;const end=window==='all'?latest:now;const start=end===null?null:window==='all'?-Infinity:end-Number(window)*3600000;
  const verified=new Map<string,number>();const reported=new Map<string,number>();let unpriced=0;
  for(const event of dated){if(start===null||end===null||Date.parse(event.timestamp!)<start||Date.parse(event.timestamp!)>end)continue;const key=`${event.chain}:${event.txHash}`;
   if(event.verification==='verified'&&event.swap){const inputUsd=(event.swap as PricedSwap).inputUsd;if(typeof inputUsd==='number'&&Number.isFinite(inputUsd)&&inputUsd>=0)verified.set(key,inputUsd);else unpriced++;}
   else if(event.verification!=='verified'&&['sale','swap'].includes(liveEventKind(event))&&typeof event.usd==='number'&&Number.isFinite(event.usd)&&event.usd>=0)reported.set(key,Math.max(reported.get(key)||0,event.usd));
  }
  return {end,verified:verified.size?[...verified.values()].reduce((a,b)=>a+b,0):null,reported:reported.size?[...reported.values()].reduce((a,b)=>a+b,0):null,verifiedCount:verified.size,reportedCount:reported.size,unpriced};
 },[events,window,now]);
 return <section className="lv-panel lv-pressure"><header className="lv-panel-head"><h2><span className="lv-section-id">PX</span>{l('pressureTitle')}</h2><ChartNoAxesCombined size={14}/></header>
  <div className="lv-pressure-value-head"><span>{l('swapWindow')}</span><select aria-label={l('window')} value={window} onChange={event=>setWindow(event.target.value)}>{[['1','lastHour'],['6','lastSixHours'],['24','lastDay'],['all','allAvailable']].map(([value,key])=><option key={value} value={value}>{l(key)}</option>)}</select></div>
  <div className="lv-pressure-totals"><div><span>{l('verifiedSwapUsd')}</span><strong>{liveUsd(totals.verified,lang)}</strong><small>{totals.verifiedCount} {l('pricedTransactions')}</small></div><div><span>{l('reportedSaleUsd')}</span><strong>{liveUsd(totals.reported,lang)}</strong><small>{totals.reportedCount} {l('sourceTransactions')}</small></div></div>
  <p className="lv-pressure-window">{l('windowEnds')}: {eventTime(totals.end!==null?new Date(totals.end).toISOString():null,lang,true)} UTC · {l('transactionDedup')}</p>
  <div className="lv-pressure-controls"><div><Search size={12}/><input value={query} onChange={event=>{setQuery(event.target.value);if(event.target.value)setHideStable(false);}} placeholder={l('searchAllTokens')} aria-label={l('searchAllTokens')}/></div><select value={sort} aria-label={l('pressureSort')} onChange={event=>setSort(event.target.value)}>{[['volume','holdingsToVolume'],['marketCap','holdingsToCap'],['holdings','valuation'],['remaining','reportedRemaining']].map(([key,label])=><option value={key} key={key}>{l(label)}</option>)}</select></div>
  <label className="lv-pressure-filter"><input type="checkbox" checked={hideStable} onChange={event=>setHideStable(event.target.checked)}/>{l('hideStableSymbols')}</label>
  <div className="lv-pressure-scroll"><table><thead><tr><th>{l('asset')}</th><th>{l('holdingsToCap')}</th><th>{l('holdingsToVolume')}</th><th>{l('reportedRemaining')}</th></tr></thead><tbody>{shown.map(token=>{const cap=ratio(token,'marketCap'),volume=ratio(token,'volume'),remaining=ratio(token,'remaining');return <tr key={`${token.chain}:${token.tokenAddress||token.asset}`}><td><b>{token.asset}</b><small>{liveUsd(token.heldUsd,lang)}</small></td><td className={cap!==null&&cap>=.05?'lv-ratio-strong':''}>{cap===null?'···':`${liveNumber(cap*100,lang,2)}%`}</td><td className={volume!==null&&volume>=.25?'lv-ratio-strong':''}>{volume===null?'···':`${liveNumber(volume,lang,2)}×`}</td><td>{remaining===null?'···':`${liveNumber(remaining*100,lang,1)}%`}</td></tr>;})}</tbody></table></div>
  {!shown.length&&<div className="lv-empty lv-empty-small"><SlidersHorizontal size={20}/><strong>{l('emptyFeed')}</strong></div>}
  <p className="lv-footnote">{l('pressureNote')} {l('remainingNote')}</p><p className="lv-footnote lv-pressure-source-note">{l('swapValueNote')}</p>
 </section>;
}
