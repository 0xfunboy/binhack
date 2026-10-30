import { env } from 'cloudflare:workers';
import { createD1LiveStore } from './storage';
/** Every refresh owns its revision and I/O lifecycle. */
export function createPersistentLiveStore() { return createD1LiveStore(() => { if (!env.DB) throw new Error('D1_BINDING_UNAVAILABLE'); return env.DB; }); }
