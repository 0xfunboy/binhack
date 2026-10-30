import { TOKENS } from '../chain/config';
import { isAddress } from '../chain/codec';
import type { LiveToken } from './types';
import officialTokens from './canonical-tokens.json';

export interface TokenIdentity { address: string; symbol: string; decimals: number; canonical: boolean; source: string }
/** Registry entries are keyed by Ethereum contract, never by an event's symbol. */
export const CANONICAL: Record<string, TokenIdentity> = Object.fromEntries([
  ...officialTokens.map(token => [token.address.toLowerCase(), { address: token.address.toLowerCase(), symbol: token.symbol, decimals: token.decimals, canonical: true, source: 'https://github.com/Uniswap/default-token-list/blob/main/src/tokens/mainnet.json' }]),
  ...Object.entries(TOKENS).map(([symbol, token]) => [token.address, { address: token.address, symbol, decimals: token.decimals, canonical: true, source: 'https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Ethereum.sol' }]),
  ...[
    { address: '0x163f8c2467924be0ae7b5347228cabf260318753', symbol: 'WLD', source: 'https://whitepaper.world.org/designing-for-scale/2025-08-04' },
    { address: '0x4c9edd5852cd905f086c759e8383e09bff1e68b3', symbol: 'USDe', source: 'https://docs.ethena.fi/api-documentation/overview' },
    { address: '0xa2e3356610840701bdf5611a53974510ae27e2e1', symbol: 'WBETH', source: 'https://www.binance.bh/en-BH/support/faq/detail/e252366155174ba6887f6b32e3798273' },
    { address: '0xc5f0f7b66764f6ec8c8dff7ba683102295e16409', symbol: 'FDUSD', source: 'https://www.firstdigitallabs.com/fdusd' },
  ].map(token => [token.address, { ...token, decimals: 18, canonical: true }]),
]);
export function tokenRegistry(tokens: LiveToken[]): Map<string, TokenIdentity> {
  const result = new Map<string, TokenIdentity>();
  for (const token of tokens) if (token.tokenAddress && isAddress(token.tokenAddress) && token.decimals !== null && Number.isInteger(token.decimals) && token.decimals >= 0 && token.decimals <= 36) {
    result.set(token.tokenAddress.toLowerCase(), { address: token.tokenAddress.toLowerCase(), symbol: token.asset, decimals: token.decimals, canonical: false, source: 'reference-feed' });
  }
  for (const token of Object.values(CANONICAL)) result.set(token.address, token);
  return result;
}
