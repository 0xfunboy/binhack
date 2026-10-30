export interface BlockRef { number: number; hash: string | null; timestamp: string | null; finality: 'finalized' | 'confirmations-12' | 'explorer-unverified' }
export interface RpcLog { address: string; topics: string[]; data: string; blockNumber: string; blockHash: string; transactionHash: string; transactionIndex?: string; logIndex: string; removed?: boolean }
export interface RpcBlock { number: string; hash: string; timestamp: string }
export interface EvidenceEdge {
  id: string; from: string; to: string; asset: string; amount: string; rawAmount: string;
  txHash: string; blockNumber: number; blockHash?: string | null; transactionIndex?: number;
  logIndex?: number; timestamp: string | null;
  kind: 'token-transfer' | 'unwrap' | 'native-transfer';
  evidence: 'rpc-log' | 'trace-filter' | 'alchemy-transfer' | 'blockscout-transaction' | 'blockscout-internal';
  attribution: 'observed-transfer';
}
export interface AaveEvent { id: string; kind: 'Supply' | 'Borrow' | 'Repay' | 'Withdraw' | 'Liquidation'; asset: string; amount: string; rawAmount: string; from: string; to: string; txHash: string; blockNumber: number; blockHash: string; logIndex: number; timestamp: string | null }
export interface TraceNode { id: string; address: string; depth: number; kind: 'wallet' | 'contract' | 'unknown'; label?: string }
export interface Coverage { fromBlock: number; toBlock: number; complete: boolean; nextFromBlock: number | null; requestedToBlock: number; windowComplete?: boolean; retryFromBlock?: number | null; internalETH?: 'available' | 'unavailable' | 'partial'; maxDepth?: number; provider?: string }
