import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(`${process.env.LIVE_TEST_BUILD}/${name}.js`));
const { mergeLiveSnapshots, mergeWalletSnapshots, asRetainedLiveSnapshot } = await load('live/merge');
const { RefreshLeases, bounded } = await load('live/lifecycle');
const { createObservationStore } = await load('live/observation-storage');
const { validateLiveSnapshot } = await load('live/snapshot-validation');
const { api } = await load('chain/http');
const a = '0x'+'1'.repeat(40), b = '0x'+'2'.repeat(40), hash = '0x'+'a'.repeat(64);
const before = '2026-10-30T07:00:00.000Z', after = '2026-10-30T07:01:00.000Z';
const provider = (id, state = 'ok') => ({id,state,checkedAt:after,latencyMs:10,error:state==='ok'?null:'UNAVAILABLE',covers:['test']});
const holding = (amount, observedAt = before) => ({asset:'ETH',tokenAddress:null,amount,rawAmount:String(BigInt(amount)*10n**18n),decimals:18,usd:Number(amount)*2000,priceUsd:2000,priceOrigin:'reported-price',verification:'verified',observedAt});
const wallet = h => ({address:a,chain:'ethereum',label:'A',attribution:'case-evidence',holdings:h,totalUsd:2000,verification:'verified',observedAt:h[0]?.observedAt||null,explorerUrl:`https://etherscan.io/address/${a}`});
const event = (id, n) => ({id,chain:'ethereum',txHash:hash,blockNumber:n,blockHash:null,timestamp:before,logIndex:1,from:a,to:b,wallet:a,asset:'ETH',tokenAddress:null,decimals:18,amount:'1',rawAmount:'1000000000000000000',usd:null,classification:'transfer',sourceClassification:null,verification:'verified',evidence:['fixture'],source:'fixture',explorerUrl:`https://etherscan.io/tx/${hash}`,confirmations:1,warnings:[]});
function snapshot() {return {version:1,id:'before',mode:'live',fetchedAt:before,observedAt:before,refreshMs:15000,block:{number:100,hash,timestamp:before,finality:'latest'},providers:[provider('reference-feed'),provider('ethereum-rpc')],wallets:[wallet([holding('10')])],tokens:[{asset:'ETH',tokenAddress:null,decimals:18,chain:'ethereum',heldAmount:'10',heldUsd:20000,priceUsd:2000,reportedInitialAmount:'20',reportedInitialUsd:40000,verification:'source-reported',identity:'canonical',priceOrigin:'reported-price',observedAt:before}],events:[event('old',99)],rejectedEvents:[],stats:{trackedWallets:1,trackedTokens:1,reportedHeldUsd:20000,reportedInitialUsd:40000,verifiedEvents:1,reportedEvents:0,rejectedEvents:0,latestEventAt:before,verifiedWalletBalances:1},activity:[],secondary:{bitcoin:null,hyperliquid:null},warnings:[],cursor:{fromBlock:71,toBlock:100,nextFromBlock:101,complete:true,overlapBlocks:12,historyTruncated:false}};}
test('failed providers retain prior holdings, token coverage, history and original observation times', () => {
 const old=snapshot(), next={...snapshot(),id:'failed',fetchedAt:after,observedAt:null,block:null,mode:'degraded',providers:[provider('reference-feed','unavailable'),provider('ethereum-rpc','unavailable')],wallets:[wallet([])],tokens:[],events:[]};
 const result=mergeLiveSnapshots(old,next); assert.equal(result.wallets[0].holdings[0].amount,'10');assert.equal(result.wallets[0].holdings[0].observedAt,before);assert.equal(result.wallets[0].holdings[0].freshness.state,'retained');assert.equal(result.tokens.length,1);assert.equal(result.events.length,1);assert.equal(result.block.number,100);assert.equal(result.activity.reduce((n,b)=>n+b.verifiedTransfers,0),1);
});
test('a successfully refreshed exact zero replaces a previously nonzero balance and USD', () => {
 const old=snapshot(), next={...snapshot(),id:'zero',fetchedAt:after,observedAt:after,wallets:[wallet([holding('0',after)])],tokens:[{...snapshot().tokens[0],heldAmount:'0',heldUsd:0}]};
 const result=mergeLiveSnapshots(old,next); assert.equal(result.wallets[0].holdings[0].amount,'0');assert.equal(result.wallets[0].holdings[0].usd,0);assert.equal(result.tokens[0].heldAmount,'0');assert.equal(result.stats.reportedHeldUsd,0);
});
test('a saved baseline is never promoted to fresh merely because its amount was verified historically', () => {
 const old=snapshot(), next={...snapshot(),mode:'snapshot',freshness:{state:'baseline',checkedAt:after,observedAt:before,reason:'KNOWN_BASELINE_NOT_CURRENT'}};
 const result=mergeLiveSnapshots(old,next);assert.equal(result.wallets[0].holdings[0].freshness.state,'retained');assert.notEqual(result.freshness.state,'fresh');
});
test('older incoming reference data cannot undo a newer zero or change its checkpoint time', () => {
 const old={...snapshot(),id:'newer',fetchedAt:after,observedAt:after,wallets:[wallet([holding('0',after)])],tokens:[{...snapshot().tokens[0],heldAmount:'0',heldUsd:0}]};
 const result=mergeLiveSnapshots(old,snapshot());assert.equal(result.wallets[0].holdings[0].amount,'0');assert.equal(result.tokens[0].heldAmount,'0');assert.equal(result.fetchedAt,after);assert.equal(result.observedAt,after);
});
test('reorg invalidation and canonical empty ranges remove orphaned proof without deleting older history', () => {
 const old=snapshot();old.events=[event('safe',50),event('orphan',99)];
 const next={...snapshot(),fetchedAt:after,events:[],reconciliation:{ethereumRanges:[],invalidatedFromBlock:90}};
 const result=mergeLiveSnapshots(old,next);assert.deepEqual(result.events.map(e=>e.id),['safe']);assert.equal(result.wallets[0].holdings[0].verification,'unverified');
 const canonical={...next,reconciliation:{ethereumRanges:[{fromBlock:90,toBlock:101,tokenLogs:true,nativeTraces:true}],invalidatedFromBlock:null}};
 assert.deepEqual(mergeLiveSnapshots(old,canonical).events.map(e=>e.id),['safe']);
});
test('retained price has separate stale provenance while newly verified balance can be fresh', () => {
 const next={...snapshot(),fetchedAt:after,wallets:[wallet([{...holding('5',after),priceUsd:null,priceOrigin:null,usd:null}])]};
 const result=mergeLiveSnapshots(snapshot(),next);const h=result.wallets[0].holdings[0];assert.equal(h.amount,'5');assert.equal(h.usd,10000);assert.equal(h.priceFreshness.state,'retained');assert.equal(h.freshness.state,'fresh');
});
test('non-EVM address and mint casing stays distinct during merges', () => {
 const old=snapshot();old.wallets=[{...wallet([]),chain:'solana',address:'AbCd'}];
 const next={...snapshot(),fetchedAt:after,wallets:[{...wallet([]),chain:'solana',address:'abcd'}]};
 assert.equal(mergeLiveSnapshots(old,next).wallets.length,2);
});
test('an abandoned refresh lease expires and an old completion cannot release its successor', () => {
 const leases=new RefreshLeases();const a=leases.acquire('live',100,0);assert.equal(leases.acquire('live',100,50),null);const b=leases.acquire('live',100,101);assert.notEqual(b,null);leases.release('live',a);assert.equal(leases.acquire('live',100,110),null);leases.release('live',b);assert.notEqual(leases.acquire('live',100,110),null);
});
test('bounded request-local work times out rather than creating an immortal pending promise', async () => { await assert.rejects(bounded(new Promise(()=>{}),10,'fixture_timeout'),/fixture_timeout/); });
test('a second HTTP request never waits on an unresolved promise owned by the first request', async () => {
 let finish;const first=api(new Request('https://example.com/api/live'),()=>new Promise(resolve=>{finish=resolve}),0);
 await Promise.resolve();const second=await bounded(api(new Request('https://example.com/api/live'),async()=>({id:'second'}),0),100);
 assert.equal((await second.json()).id,'second');finish({id:'first'});await first;
});
test('whole-snapshot D1 storage is lossless, revision-protected and survives a new store instance', async () => {
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(await readFile(new URL('../drizzle/0002_good_wrecking_crew.sql',import.meta.url),'utf8'));
 const db = { prepare(sql) { return { bind(...values) { return { async first() { return sqlite.prepare(sql).get(...values) || null; }, async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; } }; } }; } };
 try {const a=createObservationStore(()=>db),b=createObservationStore(()=>db);assert.equal(await a.read('live','test',validateLiveSnapshot),null);
 const value=snapshot();value.events=Array.from({length:1000},(_,i)=>event(`large-${i}`,i));await a.write('live','test',value,null);
 const row=await b.read('live','test',validateLiveSnapshot);assert.deepEqual(row.value,value);assert.equal(row.revision,0);assert.equal(JSON.parse(sqlite.prepare('SELECT payload_json FROM last_good_observations').get().payload_json).encoding,'gzip-base64');
 await a.write('live','test',{...value,id:'fresh'},0);await assert.rejects(b.write('live','test',{...value,id:'late'},0),/OBSERVATION_REVISION_CONFLICT/);assert.equal((await b.read('live','test',validateLiveSnapshot)).value.id,'fresh');
 }finally{sqlite.close()}
});


test('actual recorded complete baseline passes durable schema and preserves every accepted and rejected row', async () => {
 const {getKnownLiveSnapshot,getKnownWalletSnapshot}=await load('known-baseline');
 const baseline=getKnownLiveSnapshot();const safe=validateLiveSnapshot(baseline);
 assert.equal(safe.events.length,baseline.events.length);assert.ok(safe.events.length>1300);assert.equal(safe.tokens.length,65);assert.ok(safe.wallets.length>=32);assert.ok(safe.rejectedEvents.length>=3);
 assert.ok(safe.wallets.every(w=>w.holdings.every(h=>h.freshness.state==='baseline')));
 const collector=getKnownWalletSnapshot('ethereum','0x5227f603c1ee34ce3c06efe6477003bdfccb2f8c');
 assert.ok(collector.wallet.holdings.length>20);assert.equal(collector.mode,'snapshot');
 const failed={...snapshot(),fetchedAt:after,mode:'degraded',block:null,observedAt:null,providers:[provider('reference-feed','unavailable')],wallets:[],tokens:[],events:[]};
 const merged=mergeLiveSnapshots(baseline,failed);assert.equal(merged.tokens.length,65);assert.equal(merged.wallets.length,baseline.wallets.length);assert.ok(merged.events.length>=1300);assert.equal(merged.rejectedEvents.length,baseline.rejectedEvents.length);
});


test('a newer saved verified zero and token total supersede baseline without becoming fresh', () => {
 const baseline=asRetainedLiveSnapshot(snapshot(),'KNOWN_BASELINE_NOT_CURRENT');baseline.freshness.state='baseline';baseline.wallets[0].holdings[0].freshness.state='baseline';
 const newer={...snapshot(),id:'saved-newer',fetchedAt:after,observedAt:after,wallets:[wallet([holding('0',after)])],tokens:[{...snapshot().tokens[0],heldAmount:'0',heldUsd:0}]};
 const saved=asRetainedLiveSnapshot(newer,'BROWSER_LAST_GOOD_SNAPSHOT');
 const result=mergeLiveSnapshots(baseline,saved);assert.equal(result.wallets[0].holdings[0].amount,'0');assert.equal(result.wallets[0].holdings[0].usd,0);assert.equal(result.tokens[0].heldAmount,'0');assert.equal(result.wallets[0].holdings[0].freshness.state,'retained');assert.equal(result.tokens[0].freshness.state,'retained');assert.equal(result.wallets[0].freshness.state,'retained');assert.equal(result.freshness.state,'retained');
});
test('newer cached Bitcoin balances and Hyperliquid quotes replace baseline and stay dated', () => {
 const old=snapshot(), btcWallet={...wallet([{...holding('10'),asset:'BTC',decimals:8}]),chain:'bitcoin',address:'bc1fixture'};
 old.secondary.bitcoin={mode:'snapshot',root:'bc1fixture',victim:null,reportedInitialBtc:20,reportedHeldBtc:10,priceUsd:60000,wallets:[btcWallet],events:[],observedAt:before,fetchedAt:before,verification:'source-reported',warnings:[],source:'fixture'};
 old.secondary.hyperliquid={mode:'reported',observedAt:before,assets:[{asset:'ETH',markPrice:'2000',funding:null,openInterest:null}],wallets:[],verification:'source-reported',warnings:[],source:'fixture'};
 const newer=structuredClone(old);newer.fetchedAt=after;newer.observedAt=after;newer.mode='snapshot';newer.freshness={state:'retained',checkedAt:after,observedAt:after,reason:'BROWSER_LAST_GOOD_SNAPSHOT'};newer.providers=newer.providers.map(p=>({...p,state:'cached'}));
 newer.secondary.bitcoin={...newer.secondary.bitcoin,mode:'degraded',reportedHeldBtc:0,priceUsd:65000,observedAt:after,fetchedAt:after,wallets:[{...btcWallet,observedAt:after,holdings:[{...holding('0',after),asset:'BTC',decimals:8,freshness:{state:'fresh',checkedAt:after,observedAt:after,reason:null}}]}]};
 newer.secondary.hyperliquid={...newer.secondary.hyperliquid,mode:'live',assets:[{asset:'ETH',markPrice:'2500',funding:null,openInterest:null}]};
 const result=mergeLiveSnapshots(old,newer);assert.equal(result.secondary.bitcoin.reportedHeldBtc,0);assert.equal(result.secondary.bitcoin.priceUsd,65000);assert.equal(result.secondary.bitcoin.wallets[0].holdings[0].amount,'0');assert.equal(result.secondary.bitcoin.wallets[0].holdings[0].freshness.state,'retained');assert.equal(result.secondary.bitcoin.mode,'snapshot');assert.equal(result.secondary.hyperliquid.assets[0].markPrice,'2500');assert.equal(result.secondary.hyperliquid.mode,'reported');
});
test('a wallet containing only saved baseline holdings cannot be labeled fresh', () => {
 const baseline=asRetainedLiveSnapshot(snapshot());baseline.freshness.state='baseline';baseline.wallets[0].freshness.state='baseline';baseline.wallets[0].holdings[0].freshness.state='baseline';
 const result=mergeLiveSnapshots(snapshot(),baseline);assert.notEqual(result.wallets[0].freshness.state,'fresh');assert.notEqual(result.wallets[0].holdings[0].freshness.state,'fresh');
});
