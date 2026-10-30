import { fetchJson, MonitorError } from './common';

export interface PublicRpcEndpoint { id: string; url: string; source?: string }
export interface RpcFailure { provider: string; source: string; code: string }
export interface RpcRead<T> { value: T; provider: string; source: string; failures: RpcFailure[] }

/** Fixed/operator endpoints only. Only numeric pacing metadata survives between requests. */
export function createPublicRpcPool(endpoints: readonly PublicRpcEndpoint[], intervalMs = 350) {
  const states = new Map(endpoints.map(endpoint => [endpoint.id, {
    nextStart: 0, blockedUntil: 0, lastError: 'PROVIDER_COOLDOWN',
  }]));
  async function atEndpoint<T>(endpoint: PublicRpcEndpoint, body: unknown, validate: (raw: unknown) => T, deadline: number): Promise<T> {
    const state = states.get(endpoint.id)!;
    {
      if (Date.now() >= deadline) throw new MonitorError('PROVIDER_TIME_BUDGET_EXCEEDED');
      if (state.blockedUntil > Date.now()) throw new MonitorError(`COOLDOWN_${state.lastError}`, 503, state.blockedUntil - Date.now());
      const wait = Math.max(0, state.nextStart - Date.now());
      if (wait >= deadline - Date.now()) throw new MonitorError('PROVIDER_TIME_BUDGET_EXCEEDED');
      // Reserve a timestamp synchronously; never await a promise created by a different request.
      state.nextStart = Date.now() + wait + intervalMs;
      if (wait) await new Promise(resolve => setTimeout(resolve, wait));
      if (state.blockedUntil > Date.now()) throw new MonitorError(`COOLDOWN_${state.lastError}`, 503, state.blockedUntil - Date.now());
      try {
        const value = validate(await fetchJson(endpoint.url, body, Math.min(deadline, Date.now() + 4500)));
        state.lastError = ''; return value;
      } catch (error) {
        const known = error instanceof MonitorError ? error : new MonitorError('RPC_RESPONSE_INVALID');
        // Do not repeatedly hit a rate-limited or unhealthy shared public endpoint.
        if (known.code === 'PROVIDER_RATE_LIMITED' || /^(?:PROVIDER_HTTP_[45]\d\d|PROVIDER_TIMEOUT|PROVIDER_UNAVAILABLE|SOLANA_RPC_ERROR_-32005)$/.test(known.code)) {
          state.blockedUntil = Date.now() + Math.max(known.code === 'PROVIDER_RATE_LIMITED' ? 60_000 : 30_000, known.retryAfterMs || 0);
          state.lastError = known.code;
        }
        throw known;
      }
    }
  }
  return {
    async read<T>(body: unknown, validate: (raw: unknown) => T, deadline: number): Promise<RpcRead<T>> {
      const failures: RpcFailure[] = [];
      for (const endpoint of endpoints) {
        if (Date.now() >= deadline) break;
        try { return { value: await atEndpoint(endpoint, body, validate, deadline), provider: endpoint.id, source: endpoint.source || endpoint.url, failures }; }
        catch (error) { failures.push({ provider: endpoint.id, source: endpoint.source || endpoint.url, code: error instanceof MonitorError ? error.code : 'RPC_RESPONSE_INVALID' }); }
      }
      const reason = failures.map(failure => `${failure.provider}:${failure.code}`).join('|');
      throw new MonitorError(reason ? `PUBLIC_RPC_UNAVAILABLE[${reason}]` : 'PROVIDER_TIME_BUDGET_EXCEEDED');
    },
  };
}

export function rpcFailureWarnings(chain: 'SOLANA' | 'XRPL', failures: RpcFailure[]): string[] {
  return failures.map(failure => `${chain}_RPC_FALLBACK:${failure.provider}:${failure.code}`);
}

/** Only short protocol error identifiers or numeric codes are exposed, never upstream prose. */
export function rpcErrorCode(prefix: 'SOLANA' | 'XRPL', error: unknown): string {
  if (typeof error === 'number' && Number.isSafeInteger(error)) return `${prefix}_RPC_ERROR_${error}`;
  if (typeof error === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error)) return `${prefix}_RPC_ERROR_${error.toUpperCase()}`;
  return `${prefix}_RPC_RESPONSE_UNAVAILABLE`;
}
