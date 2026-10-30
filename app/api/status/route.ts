import { providerConfig } from '@/lib/chain/config';
import { api } from '@/lib/chain/http';
import { createRpc, errorCode, pinnedBlock } from '@/lib/chain/rpc';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  return api(request, async () => {
    const config = providerConfig();
    try {
      const block = await pinnedBlock(createRpc());
      return { mode: 'live', chainId: 1, block, asOf: new Date().toISOString(), configuredProvider: config.configured,
        capabilities: { aaveReads: true, erc20Logs: true, nativeETH: 'probe-on-request', crossChain: false }, readOnly: true };
    } catch (error) {
      return { mode: 'degraded', chainId: 1, block: null, asOf: new Date().toISOString(), configuredProvider: config.configured,
        capabilities: { aaveReads: false, erc20Logs: false, nativeETH: 'explorer-fallback', crossChain: false }, readOnly: true, warnings: [errorCode(error)] };
    }
  });
}
