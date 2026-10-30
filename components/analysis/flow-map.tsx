'use client';
import {useState,useEffect} from 'react';
import {Maximize2,ZoomIn,ZoomOut,Play,Pause,ArrowUpRight} from 'lucide-react';
import {evidence,formatNum,short} from '../../lib/case';
import {t,type Lang} from '../../lib/i18n';
export type FlowNode={id:string;address:string;x:number;y:number;label:string;sub:string;color:string;index:number};
export function FlowMap({lang,onSelect,expanded=false,crt=true}:{lang:Lang;onSelect:(n:FlowNode)=>void;expanded?:boolean;crt?:boolean}){
 const [zoom,setZoom]=useState(1); const [playing,setPlaying]=useState(false); const [focus,setFocus]=useState(true); const [selected,setSelected]=useState('borrower'); const [step,setStep]=useState(5);
 useEffect(()=>{if(!playing)return;const id=setInterval(()=>setStep(s=>{if(s>=5){setPlaying(false);return 5}return s+1}),1100);return()=>clearInterval(id)},[playing]);
 const p=evidence.aave; const coords=[[330,176],[520,84],[745,84],[915,176],[745,282],[520,282]];
 const nodes:FlowNode[]=[{id:'aave',address:p.pool,x:120,y:176,label:'AAVE V3',sub:'Ethereum Core',color:'#a58afa',index:-1},...p.routeAddresses.map((a,i)=>({id:i===0?'borrower':`hop${i}`,address:a,x:coords[i][0],y:coords[i][1],label:i===0?t(lang,'borrower'):i===5?t(lang,'destination'):t(lang,'hop')+' 0'+i,sub:short(a,5),color:i===5?'#e6b566':'#21d9d4',index:i}))];
 const path=(a:FlowNode,b:FlowNode)=>`M ${a.x} ${a.y} C ${a.x+(b.x-a.x)*.55} ${a.y}, ${b.x-(b.x-a.x)*.55} ${b.y}, ${b.x} ${b.y}`;
 return <div className={`flow-module ${expanded?'expanded':''}`}>
  <div className="flow-toolbar"><div className="segment"><button className={focus?'active':''} onClick={()=>setFocus(true)}>{t(lang,'focusBorrowed')}</button><button className={!focus?'active':''} onClick={()=>setFocus(false)}>{t(lang,'otherInflows')}</button></div><div className="icon-group"><button aria-label={t(lang,'zoomOut')} title={t(lang,'zoomOut')} onClick={()=>setZoom(Math.max(.7,zoom-.15))}><ZoomOut size={15}/></button><span>{Math.round(zoom*100)}%</span><button aria-label={t(lang,'zoomIn')} title={t(lang,'zoomIn')} onClick={()=>setZoom(Math.min(1.6,zoom+.15))}><ZoomIn size={15}/></button><button aria-label={t(lang,'resetView')} title={t(lang,'resetView')} onClick={()=>{setZoom(1);setStep(5)}}><Maximize2 size={14}/></button></div></div>
  <div className="flow-canvas"><div className="graph-caption"><span className="square-dot"/>{t(lang,'factualRoute')} <span>// {t(lang,'ethereumMainnet')}</span></div>
   <svg viewBox="0 0 1040 380" role="group" aria-label={t(lang,'flowTitle')} className={playing&&crt?'animate-flow':''}>
    <defs><pattern id="graphGrid" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M 26 0 L 0 0 0 26" fill="none" stroke="currentColor" strokeWidth=".35" opacity=".12"/></pattern><radialGradient id="nodeGlow"><stop offset="0%" stopColor="#13bdbc" stopOpacity=".1"/><stop offset="100%" stopColor="#13bdbc" stopOpacity="0"/></radialGradient><marker id="cyanArrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1 1L7 4L1 7" fill="none" stroke="#1baaa8"/></marker></defs>
    <rect width="1040" height="380" fill="url(#graphGrid)"/>
    <g transform={`translate(${520-520*zoom},${190-190*zoom}) scale(${zoom})`}>
     <circle cx="520" cy="180" r="220" fill="url(#nodeGlow)"/>
     <path d="M 142 156 C 195 100 265 100 309 156" className="flow-edge purple" markerEnd="url(#cyanArrow)"/><text x="220" y="112" className="edge-label purple-text" textAnchor="middle">19,762.41 WETH → ETH</text>
     <path d="M 311 195 C 260 250 192 250 141 195" className="flow-edge collateral-edge"/><text x="220" y="251" className="edge-label" textAnchor="middle">60M USDT</text>
     {p.forwardRoute.map((r,i)=>{const a=nodes[i+1],b=nodes[i+2]; const mx=(a.x+b.x)/2,my=(a.y+b.y)/2; const visible=i<step;return <g key={r.hash} opacity={visible?1:.12}><path d={path(a,b)} className="flow-edge"/><path d={path(a,b)} className="flow-signal"/><text x={mx} y={my+(i===0?-15:i===4?27:-15)} textAnchor="middle" className="edge-label">{formatNum(r.amount,lang,2)} ETH</text><text x={mx} y={my+(i===0?0:i===4?41:0)} textAnchor="middle" className="edge-time">{r.timestamp.slice(11,16)} UTC</text></g>})}
     {!focus&&<g className="additional-inflow"><path d="M 330 40 L330 142" className="flow-edge amber dashed"/><path d="M 520 360 L520 309" className="flow-edge amber dashed"/><text x="330" y="28" textAnchor="middle" className="edge-label amber-text">+3,552 ETH · {t(lang,'otherInflows')}</text><text x="520" y="373" textAnchor="middle" className="edge-label amber-text">+20,523.48 ETH · {t(lang,'otherInflows')}</text></g>}
     {nodes.map((n,i)=><g key={n.id} role="button" tabIndex={0} aria-label={`${n.label}: ${n.address}`} onClick={()=>{setSelected(n.id);onSelect(n)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(n.id);onSelect(n)}}} className={`graph-node ${selected===n.id?'selected':''}`} opacity={n.index>step?.2:1} style={{color:n.color}}>
      <circle cx={n.x} cy={n.y} r={selected===n.id?34:29} className="node-halo"/>
      <rect x={n.x-19} y={n.y-19} width="38" height="38" transform={`rotate(45 ${n.x} ${n.y})`} className="node-diamond"/>
      {i===0?<text x={n.x} y={n.y+5} textAnchor="middle" className="node-icon">A</text>:i===1?<><path d={`M${n.x} ${n.y-10}l-7 11 7 4 7-4zM${n.x-7} ${n.y+3}l7 8 7-8-7 4z`} fill="currentColor" opacity=".9"/></>:<text x={n.x} y={n.y+4} textAnchor="middle" className="node-icon">{n.index===5?'◎':`0${n.index}`}</text>}
      <text x={n.x} y={n.y-43} textAnchor="middle" className="node-label">{n.label}</text><text x={n.x} y={n.y+48} textAnchor="middle" className="node-address">{n.sub}</text>
     </g>)}
    </g>
   </svg><div className="graph-corner">[ ETH / MAINNET / 01 ]</div>
  </div>
  <div className="flow-bottom"><div className="graph-legend"><span><i className="legend-dot cyan"/>{t(lang,'transfer')}</span><span><i className="legend-dot violet"/>Aave</span><span><i className="legend-dot amber-bg"/>{t(lang,'consolidation')}</span></div><button className="replay-button" onClick={()=>{if(!playing)setStep(0);setPlaying(!playing)}}>{playing?<Pause size={12}/>:<Play size={12}/>} {t(lang,'replay')}</button></div>
  {expanded&&<div className="replay-control"><span>{t(lang,'timeline')}</span><input aria-label={t(lang,'timeline')} type="range" min="0" max="5" step="1" value={step} onChange={e=>setStep(Number(e.target.value))}/><code>{step}/5 {t(lang,'hop')}</code></div>}
  <div className="flow-note"><span className="amber-text">!</span>{t(lang,'comminglingNote')}</div>
 </div>
}
