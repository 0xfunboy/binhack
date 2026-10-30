import { getKnownWalletSnapshot } from '../known-baseline';
import { scheduleRefresh } from '../live/background';
import { readObservation, writeObservation } from '../live/observations';
import type { WalletSnapshot } from '../live/types';
import { getMultichainWallet, getStoredMultichainOverview, getStoredMultichainWallet, markMultichainStorageWarning, MULTICHAIN_SEEDS, multichainNeedsRefresh, restoreMultichainWallet, validateMultichainRequest } from './service';
import type { AdditionalChain, MultiChainOverview } from './types';
import { validateWalletObservation } from './validation';

let seeded = false;
function seed() {
  if (seeded) return;
  for (const entry of MULTICHAIN_SEEDS) {
    const value = getKnownWalletSnapshot(entry.chain, entry.address);
    if (value) restoreMultichainWallet(value);
  }
  seeded = true;
}

type Loaded = { revision: number | null; canWrite: boolean; warnings: string[] };
async function load(chain: AdditionalChain, address: string): Promise<Loaded> {
  try {
    const stored = await readObservation('multichain-wallet', `${chain}:${address}`, value => validateWalletObservation(value, chain, address));
    if (stored) restoreMultichainWallet(stored.value);
    return { revision: stored?.revision ?? null, canWrite: true, warnings: [] };
  } catch {
    // An unknown revision is not permission to overwrite another request's observation.
    return { revision: null, canWrite: false, warnings: ['DURABLE_MULTICHAIN_READ_UNAVAILABLE_BASELINE_OR_MEMORY_PRESERVED'] };
  }
}

function refresh(chain: AdditionalChain, address: string, cursor: string | null, loaded: Loaded) {
  if (!multichainNeedsRefresh(chain, address, cursor)) return;
  scheduleRefresh(`multichain:${chain}:${address}:${cursor || ''}`, async () => {
    await getMultichainWallet(chain, address, cursor, true);
    const value = getStoredMultichainWallet(chain, address);
    if (!loaded.canWrite || !value.wallet.holdings.length && !value.events.length) return;
    try {
      await writeObservation('multichain-wallet', `${chain}:${address}`, value, loaded.revision);
    } catch {
      // Memory remains usable. A CAS conflict reloads on the next request; no blind retry.
      markMultichainStorageWarning(chain, address, 'DURABLE_MULTICHAIN_WRITE_UNAVAILABLE_OR_CONFLICT');
    }
  });
}

/** Serve retained data first; every refresh belongs to this request's waitUntil context. */
export async function getRetainedMultichainOverview(): Promise<MultiChainOverview> {
  seed();
  const loaded = await Promise.all(MULTICHAIN_SEEDS.map(entry => load(entry.chain, entry.address)));
  const value = getStoredMultichainOverview();
  value.warnings = [...new Set([...value.warnings, ...loaded.flatMap(entry => entry.warnings)])];
  MULTICHAIN_SEEDS.forEach((entry, index) => refresh(entry.chain, entry.address, null, loaded[index]));
  return value;
}

export async function getRetainedMultichainWallet(chain: AdditionalChain, address: string, cursor: string | null): Promise<WalletSnapshot> {
  await validateMultichainRequest(chain, address, cursor);
  seed();
  const known = getKnownWalletSnapshot(chain, address);
  if (known) restoreMultichainWallet(known);
  const loaded = await load(chain, address);
  const value = getStoredMultichainWallet(chain, address, cursor);
  value.warnings = [...new Set([...value.warnings, ...loaded.warnings])];
  refresh(chain, address, cursor, loaded);
  return value;
}
