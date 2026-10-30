/** A request-local deadline. No promise or request-scoped I/O is retained in module state. */
export function bounded<T>(task: Promise<T> | (() => Promise<T>), milliseconds: number, code = 'OBSERVATION_TIMEOUT'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(code)), Math.max(1, milliseconds));
    Promise.resolve().then(() => typeof task === 'function' ? task() : task).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}
/** Only numeric lease metadata survives requests. A canceled owner can delay work only until its lease expires. */
export class RefreshLeases {
  private entries = new Map<string, { id: number; expires: number }>();
  private sequence = 0;
  constructor(private capacity = 8) {}
  acquire(key: string, ttlMs = 28_000, now = Date.now()): number | null {
    for (const [entry, lease] of this.entries) if (lease.expires <= now) this.entries.delete(entry);
    if ((this.entries.get(key)?.expires || 0) > now || this.entries.size >= this.capacity) return null;
    const id = ++this.sequence; this.entries.set(key, { id, expires: now + ttlMs });
    for (const [entry, lease] of this.entries) if (lease.expires <= now) this.entries.delete(entry);
    return id;
  }
  release(key: string, id: number) { if (this.entries.get(key)?.id === id) this.entries.delete(key); }
}
