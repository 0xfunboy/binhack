import { addressTopic, decimal, hex, isAddress } from '../chain/codec';
import { ChainError, type RpcTransport } from '../chain/rpc';

// Official deployment: https://github.com/mds1/multicall3/blob/main/deployments.json
export const MULTICALL3 = '0xca11bde05977b3631167028862be2a173976ca11';
export interface ReadCall { target: string; data: string }
const word = (n: number | bigint) => BigInt(n).toString(16).padStart(64, '0');
export function encodeAggregate3(calls: ReadCall[]): string {
  if (calls.length > 160) throw new ChainError('MULTICALL_LIMIT');
  let offset = calls.length * 32;
  const offsets: string[] = [], bodies: string[] = [];
  for (const call of calls) {
    if (!isAddress(call.target) || !/^0x(?:[a-fA-F0-9]{2})*$/.test(call.data)) throw new ChainError('INVALID_MULTICALL');
    const bytes = call.data.slice(2);
    const body = addressTopic(call.target).slice(2) + word(1) + word(96) + word(bytes.length / 2) + bytes.padEnd(Math.ceil(bytes.length / 64) * 64, '0');
    offsets.push(word(offset)); bodies.push(body); offset += body.length / 2;
  }
  return '0x82ad56cb' + word(32) + word(calls.length) + offsets.join('') + bodies.join('');
}
export function decodeAggregate3(value: string, expected: number): (string | null)[] {
  if (!/^0x(?:[a-fA-F0-9]{64})+$/.test(value) || value.length > 500_000) throw new ChainError('INVALID_MULTICALL_RESULT');
  const body = value.slice(2);
  const at = (byte: number) => { if (!Number.isSafeInteger(byte) || byte < 0 || byte * 2 + 64 > body.length) throw new ChainError('INVALID_MULTICALL_OFFSET'); return body.slice(byte * 2, byte * 2 + 64); };
  const numberAt = (byte: number) => { const n = Number(BigInt('0x' + at(byte))); if (!Number.isSafeInteger(n) || n < 0) throw new ChainError('INVALID_MULTICALL_OFFSET'); return n; };
  const start = numberAt(0), length = numberAt(start);
  if (length !== expected || length > 160) throw new ChainError('INVALID_MULTICALL_LENGTH');
  return Array.from({ length }, (_, index) => {
    const tuple = start + 32 + numberAt(start + 32 + index * 32);
    const success = numberAt(tuple); if (success !== 0 && success !== 1) throw new ChainError('INVALID_MULTICALL_SUCCESS');
    const bytesStart = tuple + numberAt(tuple + 32), bytesLength = numberAt(bytesStart);
    if (bytesLength > 4096 || (bytesStart + 32 + bytesLength) * 2 > body.length) throw new ChainError('INVALID_MULTICALL_BYTES');
    return success ? '0x' + body.slice((bytesStart + 32) * 2, (bytesStart + 32 + bytesLength) * 2) : null;
  });
}
export function nativeBalanceCall(address: string): ReadCall { return { target: MULTICALL3, data: '0x4d2301cc' + addressTopic(address).slice(2) }; }
export function tokenBalanceCall(address: string, token: string): ReadCall { return { target: token, data: '0x70a08231' + addressTopic(address).slice(2) }; }
export async function multicall(rpc: RpcTransport, calls: ReadCall[], blockNumber: number) {
  return decodeAggregate3(await rpc<string>('eth_call', [{ to: MULTICALL3, data: encodeAggregate3(calls) }, hex(blockNumber)]), calls.length);
}
export function balanceResult(raw: string | null, decimals: number) { if (!raw || !/^0x[0-9a-fA-F]{64}$/.test(raw)) return null; return { rawAmount: BigInt(raw).toString(), amount: decimal(raw, decimals) }; }
