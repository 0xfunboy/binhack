import { POOL, SELECTORS, TOKENS, TOPICS } from './config';
import type { AaveEvent, RpcLog } from './types';

export function isAddress(value: unknown): value is string { return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value); }
export function isHash(value: unknown): value is string { return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value); }
export function addressTopic(address: string) { if (!isAddress(address)) throw new Error('INVALID_ADDRESS'); return `0x${address.slice(2).toLowerCase().padStart(64, '0')}`; }
export function topicAddress(value: string) { if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error('INVALID_ABI_ADDRESS'); return `0x${value.slice(-40).toLowerCase()}`; }
export function hex(n: number) { if (!Number.isSafeInteger(n) || n < 0) throw new Error('INVALID_BLOCK'); return `0x${n.toString(16)}`; }
export function words(value: string) { if (!/^0x(?:[0-9a-fA-F]{64})+$/.test(value)) throw new Error('INVALID_ABI_DATA'); return value.slice(2).match(/.{64}/g)!.map(w => `0x${w}`); }
export function decimal(raw: string | bigint, decimals = 18): string {
  const n = BigInt(raw); if (n < BigInt(0)) throw new Error('NEGATIVE_AMOUNT');
  const s = n.toString().padStart(decimals + 1, '0');
  if (!decimals) return s;
  const fraction = s.slice(-decimals).replace(/0+$/, '');
  return `${s.slice(0, -decimals)}${fraction ? `.${fraction}` : ''}`;
}
export function tokenFor(address: string) {
  return Object.entries(TOKENS).find(([, token]) => token.address === address.toLowerCase());
}
export function callData(selector: string, address: string) { return selector + addressTopic(address).slice(2); }
export function decodeAccount(raw: string) {
  const w = words(raw); if (w.length !== 6) throw new Error('INVALID_ACCOUNT_DATA');
  const debt = BigInt(w[1]);
  return {
    collateralUSD: Number(decimal(w[0], 8)), debtUSD: Number(decimal(w[1], 8)),
    availableBorrowsUSD: Number(decimal(w[2], 8)), liquidationThresholdPct: Number(BigInt(w[3])) / 100,
    ltvPct: Number(BigInt(w[4])) / 100, healthFactor: debt === BigInt(0) ? null : decimal(w[5], 18),
    raw: { collateralBase: BigInt(w[0]).toString(), debtBase: debt.toString(), healthFactor: BigInt(w[5]).toString(), baseCurrencyDecimals: 8 },
  };
}
export function decodeConfiguration(raw: string) {
  const n = BigInt(words(raw)[0]);
  const bit = (v: number) => Boolean((n >> BigInt(v)) & BigInt(1));
  return { active: bit(56), frozen: bit(57), paused: bit(60), borrowingEnabled: bit(58) };
}
export function decodeBool(raw: string) { const n = BigInt(words(raw)[0]); if (n !== BigInt(0) && n !== BigInt(1)) throw new Error('INVALID_BOOL'); return n === BigInt(1); }

export function decodeAaveLog(log: RpcLog, subject: string): AaveEvent | null {
  if (log.removed || log.address.toLowerCase() !== POOL || !isHash(log.transactionHash)) return null;
  const entries = Object.entries(TOPICS).filter(([key]) => ['Supply', 'Borrow', 'Withdraw', 'Repay', 'Liquidation'].includes(key));
  const found = entries.find(([, topic]) => topic === log.topics[0]?.toLowerCase());
  if (!found) return null;
  const kind = found[0] as AaveEvent['kind'];
  const w = words(log.data);
  const actorIndex = kind === 'Liquidation' ? 3 : 2;
  if (!log.topics[actorIndex] || topicAddress(log.topics[actorIndex]) !== subject.toLowerCase()) return null;
  const reserve = topicAddress(log.topics[kind === 'Liquidation' ? 2 : 1]);
  const token = tokenFor(reserve);
  // Unknown reserves are deliberately excluded: never assume token decimals.
  if (!token) return null;
  const rawAmount = BigInt(w[kind === 'Supply' || kind === 'Borrow' ? 1 : 0]).toString();
  let from = subject.toLowerCase(), to = POOL;
  if (kind === 'Borrow') { from = POOL; to = topicAddress(w[0]); }
  if (kind === 'Supply') from = topicAddress(w[0]);
  if (kind === 'Withdraw') { from = POOL; to = topicAddress(log.topics[3]); }
  if (kind === 'Repay') from = topicAddress(log.topics[3]);
  if (kind === 'Liquidation') from = topicAddress(w[2]);
  return { id: `${log.transactionHash}:${log.logIndex}`, kind, asset: token[0], amount: decimal(rawAmount, token[1].decimals), rawAmount, from, to,
    txHash: log.transactionHash, blockNumber: Number(BigInt(log.blockNumber)), blockHash: log.blockHash, logIndex: Number(BigInt(log.logIndex)), timestamp: null };
}
export const accountCall = (address: string) => callData(SELECTORS.account, address);
