import type { Metadata } from 'next';
import './globals.css';
import './live.css';
import './explorer.css';
export const metadata: Metadata={
 title:'funboy onchain analysis | Binance incident intelligence',
 description:'Live incident monitoring by funboy: fund flows on Ethereum, Bitcoin, Tron, Solana and XRP Ledger; swaps, holdings, public chain evidence, RSS news and interactive investigation in four languages.',
 metadataBase:new URL('https://binhack.funboy.eu.cc'),
 openGraph:{title:'funboy onchain analysis',description:'A live desk across five networks: fund movements, swaps, news and verifiable evidence. An independent investigation by @funb0tnft.',images:[{url:'/images/binhack-preview.jpg',width:1024,height:536}]},
 twitter:{creator:'@funb0tnft',card:'summary_large_image',title:'funboy onchain analysis',description:'Follow the money. Verify the story.',images:['/images/binhack-preview.jpg']},
 alternates:{types:{'application/rss+xml':'/api/rss'}},
 icons:{icon:'/favicon.svg'},robots:{index:true,follow:true}
};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>){return <html lang="en"><body>{children}</body></html>;}
