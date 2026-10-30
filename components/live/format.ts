import type {Lang} from '../../lib/i18n';
import type {LiveEvent} from '../../lib/live/types';
export const liveLocale:Record<Lang,string>={en:'en-US',es:'es-ES',it:'it-IT',zh:'zh-CN'};
export function liveNumber(value:number|string|null|undefined,lang:Lang,maximumFractionDigits=2):string {
  if(value===null||value===undefined||value==='')return '···';
  const number=Number(value);if(!Number.isFinite(number))return String(value);
  return new Intl.NumberFormat(liveLocale[lang],{maximumFractionDigits}).format(number);
}
export function liveUsd(value:number|null|undefined,lang:Lang,compact=true):string {
  if(value===null||value===undefined||!Number.isFinite(value))return '···';
  return new Intl.NumberFormat(liveLocale[lang],{style:'currency',currency:'USD',notation:compact?'compact':'standard',maximumFractionDigits:2}).format(value);
}
export function shortLive(value:string|null|undefined,length=5):string {if(!value)return '···';return value.length>length*2+5?`${value.slice(0,length+2)}…${value.slice(-length)}`:value;}
export function safeLiveUrl(value:string|null|undefined):string|undefined {if(!value)return;try{const url=new URL(value);if(url.protocol==='https:')return url.href;}catch{}return;}
export function eventTime(value:string|null|undefined,lang:Lang,full=false):string {if(!value)return '···';const date=new Date(value);if(!Number.isFinite(date.getTime()))return '···';return new Intl.DateTimeFormat(liveLocale[lang],{timeZone:'UTC',...(full?{month:'short' as const,day:'2-digit' as const}:{}),hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(date);}
export function liveEventKind(event:LiveEvent):string {
  if(event.swap)return 'swap';
  if(event.classification==='swap'||event.classification==='bridge')return event.classification;
  if(event.classification==='exchange-deposit')return 'exchangeDeposit';
  // Receipt verification can establish a transfer without establishing a swap.
  // Preserve that distinction when the feed's original label says 'Sell'.
  if(event.verification==='verified'&&event.classification==='transfer')return 'transfer';
  const source=(event.sourceClassification||'').toLowerCase();
  if(source.includes('sell'))return 'sale';
  if(source.includes('aave')||source.includes('supply'))return source.includes('borrow')?'borrow':'supply';
  if(source.includes('borrow'))return 'borrow';
  if(source.includes('unwrap'))return 'unwrap';
  if(source.includes('burn'))return 'burn';
  if(source.includes('repay'))return 'repay';
  if(source.includes('liquidat'))return 'liquidation';
  return event.classification==='transfer'?'transfer':'unknownEvent';
}

export function liveSourceName(value:string):string {try{if(value.startsWith("https://"))return new URL(value).hostname;}catch{}return value;}
export function liveChainCode(chain:string):string {return ({ethereum:'ETH',bitcoin:'BTC',hyperliquid:'HL',tron:'TRON',solana:'SOL',xrp:'XRP'} as Record<string,string>)[chain]||chain.toUpperCase();}
export function isVerifiedNative(event:LiveEvent):boolean {const symbol=({ethereum:'ETH',bitcoin:'BTC',tron:'TRX',solana:'SOL',xrp:'XRP'} as Record<string,string>)[event.chain];return event.verification==='verified'&&event.tokenAddress===null&&event.asset===symbol;}
export function liveTokenExplorer(chain:string,address:string|null):string|undefined {if(!address)return;const value=encodeURIComponent(address);if(chain==='ethereum')return `https://etherscan.io/token/${value}`;if(chain==='tron')return `https://tronscan.org/#/token20/${value}`;if(chain==='solana')return `https://solscan.io/token/${value}`;return;}
