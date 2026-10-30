import { env } from 'cloudflare:workers';
import { createObservationStore } from './observation-storage';
export type { Observation } from './observation-storage';
export { ObservationConflict } from './observation-storage';
// This holds only a database accessor; no promises, revisions, or request-scoped I/O are shared.
const store = createObservationStore(() => { if (!env.DB) throw new Error('D1_BINDING_UNAVAILABLE'); return env.DB; });
export const readObservation = store.read;
export const writeObservation = store.write;
