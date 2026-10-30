'use client';
import {ArrowUpRight,Clock3,Database,Shield} from 'lucide-react';
import {t,type Lang} from '../../lib/i18n';
import {liveT} from '../../lib/live-copy';
import {researchCopy} from '../../lib/research-copy';
import {evidence,explorer,snapshot as historicalTokens} from '../../lib/case';
import type {LiveToken} from '../../lib/live/types';
import {FlowMap} from '../analysis/flow-map';
import {ExposureChart} from '../analysis/charts';
import {AavePanel,type AaveState} from '../analysis/aave-panel';

/** Restore the original visual investigation alongside the incident-wide feed. */
export function KnownOverview({lang,tokens,aave,loading,onRefresh,onExplore,onAave,onResearch,crt=true}:{lang:Lang;tokens:LiveToken[];aave:AaveState;loading:boolean;onRefresh:()=>void;onExplore:(address?:string)=>void;onAave:()=>void;onResearch:()=>void;crt?:boolean}){
 const tr=(key:string)=>t(lang,key),l=(key:string)=>liveT(lang,key),rc=researchCopy[lang];
 const exposures=tokens.length?tokens.map(token=>({sym:token.asset,held_usd:token.heldUsd??undefined,held:Number(token.heldAmount),stolen:Number(token.reportedInitialAmount||0),price:token.priceUsd||0})):historicalTokens.tokens;
 return <section className="lv-known-overview" aria-label={l('knownOverview')}>
  <div className="lv-known-heading"><span><Database size={13}/>{l('knownOverview')}</span><small>{l('knownOverviewNote')}</small></div>
  <div className="overview-grid">
   <section className="panel flow-panel"><header className="panel-heading"><div><span className="section-code">MAP</span><h2>{tr('flowTitle')}</h2></div><button className="text-button" onClick={()=>onExplore()}>{l('exploreNetwork')}<ArrowUpRight size={12}/></button></header><FlowMap lang={lang} crt={crt} onSelect={node=>onExplore(node.address)}/></section>
   <section className="panel"><header className="panel-heading"><div><span className="section-code">AAVE</span><h2>{tr('aaveMonitor')}</h2></div><span className="panel-tag violet-text"><Shield size={10}/> AAVE V3</span></header><AavePanel compact lang={lang} state={aave} loading={loading} onRefresh={onRefresh} onExpand={onAave}/></section>
  </div>
  <div className="lv-known-secondary">
   <section className="panel"><header className="panel-heading"><div><span className="section-code">ASSETS</span><h2>{tr('tokenExposure')}</h2></div><span className="panel-tag">{l('latestKnown')}</span></header><ExposureChart tokens={exposures} lang={lang}/><p className="panel-footnote">{l('holdingsNote')}</p></section>
   <section className="panel"><header className="panel-heading"><div><span className="section-code">CASE</span><h2>{tr('timeline')}</h2></div><button className="text-button" onClick={onResearch}>{tr('readBrief')}<ArrowUpRight size={12}/></button></header><div className="compact-timeline">{[0,2,5,6].map(index=><a key={index} href={evidence.timeline[index].hash?explorer(evidence.timeline[index].hash!):evidence.sources[2].url} target="_blank" rel="noreferrer"><time>{evidence.timeline[index].timestamp.slice(11,16)}</time><i/><span>{rc.timeline[index].title}</span><ArrowUpRight size={12}/></a>)}</div><p className="panel-footnote"><Clock3 size={10}/> {tr('historicalSnapshot')} · UTC</p></section>
  </div>
 </section>;
}
