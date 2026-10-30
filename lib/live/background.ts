import { getRequestExecutionContext } from 'vinext/shims/request-context';
import { bounded, RefreshLeases } from './lifecycle';
export { bounded } from './lifecycle';
const leases = new RefreshLeases();
/** Attach every background I/O chain to the request that created it. Never await another request's promise. */
export function scheduleRefresh(key: string, task: () => Promise<unknown>, ttlMs = 28_000): boolean {
  const lease = leases.acquire(key, ttlMs); if (lease === null) return false;
  const work = bounded(task, Math.min(ttlMs - 500, 27_000), 'BACKGROUND_REFRESH_TIMEOUT').catch(() => undefined).finally(() => leases.release(key, lease));
  const context = getRequestExecutionContext();
  if (context) context.waitUntil(work);
  // Node dev does not terminate work at the end of an HTTP response. Workers always use the request context above.
  else void work;
  return true;
}
