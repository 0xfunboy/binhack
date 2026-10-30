/** Address source: https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Ethereum.sol */
export const CHAIN_ID = 1;
export const POOL = '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2';
export const BORROWER = '0x8d53903625b8e839b9df4bd28b0efb1cd6b8639a';
export const INCIDENT_FROM_BLOCK = 26300930;
export const GATEWAY = '0xd01607c3c5ecaba394d8be377a08590149325722';
export const TOKENS = {
  WETH: { address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', decimals: 18, custodian: '0x4d5f47fa6a74757f35c14fd3a6ef8e3c9bc514e8' },
  USDT: { address: '0xdac17f958d2ee523a2206206994597c13d831ec7', decimals: 6, custodian: '0x23878914efe38d27c4d67ab83ed1b93a74d4086a' },
  USDC: { address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', decimals: 6, custodian: '' },
} as const;

/** Keccak-256 of canonical signatures from Aave IPool.sol and canonical WETH9. */
export const TOPICS = {
  Supply: '0x2b627736bca15cd5381dcf80b0bf11fd197d01a037c52b927a881a10fb73ba61',
  Withdraw: '0x3115d1449a7b732c986cba18244e897a450f61e1bb8d589cd2e69e6c8924f9f7',
  Borrow: '0xb3d084820fb1a9decffb176436bd02558d15fac9b0ddfed8c465bc7359d7dce0',
  Repay: '0xa534c8dbe71f871f9f3530e97a74601fea17b426cae02e1c5aee42c96c784051',
  Liquidation: '0xe413a321e8681d831f4dbccbca790d2952b56f977908e45be37335533e005286',
  Transfer: '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
  Withdrawal: '0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65',
} as const;
export const SELECTORS = { account: '0xbf92857c', configuration: '0xc44b11f7', blacklist: '0xe47d6060', balance: '0x70a08231' };
export const LIMITS = { blockWindow: 2000, logChunk: 500, maxEdges: 180, maxNodes: 18, timeout: 6500, requestBudget: 55, explorerPages: 2, pageSize: 100 };
/** Public endpoints documented by their operators; used only without a user-configured provider. */
export const PUBLIC_RPC = ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'] as const;
export const SOURCES = {
  addressBook: 'https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Ethereum.sol',
  abi: 'https://github.com/aave-dao/aave-v3-origin/blob/main/src/contracts/interfaces/IPool.sol',
  poolDocs: 'https://www.aave.com/docs/aave-v3/smart-contracts/pool',
  incident: 'https://governance.aave.com/t/binance-hot-wallet-exploit-aaves-response/25954',
};

export function providerConfig() {
  const env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {};
  const alchemy = env.ALCHEMY_API_KEY;
  return {
    rpcUrl: env.ETHEREUM_RPC_URL || (alchemy ? `https://eth-mainnet.g.alchemy.com/v2/${alchemy}` : PUBLIC_RPC[0]),
    alchemyUrl: alchemy ? `https://eth-mainnet.g.alchemy.com/v2/${alchemy}` : undefined,
    configured: Boolean(env.ETHEREUM_RPC_URL || alchemy),
  };
}
