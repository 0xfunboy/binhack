import { PUBLIC_RPC, providerConfig } from '../chain/config';
import { createRpc } from '../chain/rpc';

/** PublicNode's free tier refuses trace/archive methods. dRPC documents the free reads used here. */
export function createLiveRpc(options: { deadline?: number } = {}) {
  // A configured operator endpoint always takes precedence; credentials remain server-side.
  return providerConfig().configured ? createRpc(undefined, options) : createRpc(PUBLIC_RPC[1], options);
}
