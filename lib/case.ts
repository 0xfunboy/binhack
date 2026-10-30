import evidenceData from './data/evidence.json';
import snapshotData from './data/reference-snapshot.json';
export const evidence=evidenceData;
export const snapshot=snapshotData;
export const BORROWER=evidence.aave.borrower;
export const DESTINATION=evidence.aave.routeAddresses.at(-1)!;
export type CaseEvent={id:string;timestamp:string;kind:string;asset:string;amount:number;rawAmount?:string;decimals?:number;from:string;to:string;hash:string;block?:number;verified:boolean;source:string;usd?:number;note?:string};
export const caseEvents:CaseEvent[]=[...evidence.aave.supplies,...evidence.aave.borrows,...evidence.aave.forwardRoute].map((x,i)=>({id:`case-${i}`,timestamp:x.timestamp,kind:x.kind==='forward'?'transfer':x.kind,asset:x.asset,amount:x.amount,rawAmount:x.amountRaw,decimals:x.decimals,from:x.from,to:x.to,hash:x.hash,block:x.block,verified:true,source:'Etherscan / Blockscout',note:'attribution' in x?String(x.attribution):undefined}));
export function normalizeFeedEvent(x:Record<string,unknown>,i:number):CaseEvent{
 const kinds:Record<string,string>={'Sell (DEX)':'swap','Deposit (Aave)':'supply','Bridge':'bridge','Sent out':'transfer','Moved to own wallet':'transfer','Moved to his own wallet':'transfer','Burned':'burn'};
 return {id:`feed-${x.hash}-${i}`,timestamp:String(x.ts||''),kind:kinds[String(x.kind)]||'transfer',asset:String(x.sym||''),amount:Number(x.amt)||0,from:String(x.wa||''),to:String(x.to||''),hash:String(x.hash||''),verified:false,source:'Reference tracker',usd:Number(x.usd)||undefined};
}
export const feedEvents:CaseEvent[]=snapshot.events.map((x,i)=>normalizeFeedEvent(x as unknown as Record<string,unknown>,i)).filter(x=>!caseEvents.some(v=>v.hash===x.hash));
export function short(a:string,n=6){return /^0x[0-9a-f]{40,64}$/i.test(a)?`${a.slice(0,n+2)}…${a.slice(-4)}`:a;}
export function explorer(a:string){return `https://etherscan.io/${a.length===66?'tx':'address'}/${a}`;}
export const localeCodes={en:'en-US',es:'es-ES',it:'it-IT',zh:'zh-CN'};
export function formatNum(n:number,lang:keyof typeof localeCodes='en',max=2){return new Intl.NumberFormat(localeCodes[lang],{maximumFractionDigits:max}).format(n);}
export function fmtUsd(n:number,lang:keyof typeof localeCodes='en'){const abs=Math.abs(n);const scale=abs>=1e9?1e9:abs>=1e6?1e6:abs>=1e3?1e3:1;const suffix=scale===1e9?'B':scale===1e6?'M':scale===1e3?'K':'';return '$'+formatNum(n/scale,lang,2)+suffix;}
