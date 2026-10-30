import { bounded } from './lifecycle';
export interface Observation<T> { value: T; revision: number }
export class ObservationConflict extends Error { constructor() { super('OBSERVATION_REVISION_CONFLICT'); } }
const MAX_ENCODED = 1_800_000, MAX_DECODED = 8_000_000;
function key(namespace: string, name: string) { if (!/^[a-z0-9:_-]{1,60}$/i.test(namespace) || name.length < 1 || name.length > 500 || /[\u0000-\u001f]/.test(name)) throw new Error('OBSERVATION_KEY_INVALID'); return `${namespace}:${name}`; }
async function encode(value: unknown): Promise<string> {
  const json = JSON.stringify(value); if (new TextEncoder().encode(json).byteLength > MAX_DECODED) throw new Error('OBSERVATION_TOO_LARGE');
  if (json.length < 100_000) return json;
  const bytes = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
  return JSON.stringify({ encoding: 'gzip-base64', data: btoa(binary) });
}
async function decode(value: string): Promise<unknown> {
  if (value.length > MAX_ENCODED) throw new Error('OBSERVATION_TOO_LARGE'); const parsed = JSON.parse(value);
  if (parsed?.encoding !== 'gzip-base64') return parsed;
  if (typeof parsed.data !== 'string') throw new Error('OBSERVATION_INVALID');
  const bytes = Uint8Array.from(atob(parsed.data), c => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks: Uint8Array[] = []; let length = 0;
  try { while (true) { const value = await reader.read(); if (value.done) break; length += value.value.length; if (length > MAX_DECODED) throw new Error('OBSERVATION_TOO_LARGE'); chunks.push(value.value); } }
  finally { reader.releaseLock(); }
  const result = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(result));
}
export function createObservationStore(database: () => D1Database) {
  return {
    async read<T>(namespace: string, name: string, validate: (raw: unknown) => T): Promise<Observation<T> | null> {
      return bounded(async () => {
        const row = await database().prepare('SELECT payload_json,revision FROM last_good_observations WHERE id = ?').bind(key(namespace, name)).first<{ payload_json: string; revision: number }>();
        if (!row) return null;
        if (!Number.isSafeInteger(row.revision) || row.revision < 0 || typeof row.payload_json !== 'string') throw new Error('OBSERVATION_INVALID');
        return { value: validate(await decode(row.payload_json)), revision: row.revision };
      }, 1800, 'OBSERVATION_READ_TIMEOUT');
    },
    async write(namespace: string, name: string, value: unknown, expectedRevision: number | null): Promise<void> {
      return bounded(async () => {
        const id = key(namespace, name), encoded = await encode(value);
        if (new TextEncoder().encode(encoded).byteLength > MAX_ENCODED) throw new Error('OBSERVATION_TOO_LARGE');
        if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) throw new Error('OBSERVATION_REVISION_INVALID');
        const result = expectedRevision === null
          ? await database().prepare('INSERT INTO last_good_observations (id,payload_json,updated_at,revision) VALUES (?,?,?,0) ON CONFLICT(id) DO NOTHING').bind(id, encoded, Date.now()).run()
          : await database().prepare('UPDATE last_good_observations SET payload_json = ?, updated_at = ?, revision = revision + 1 WHERE id = ? AND revision = ?').bind(encoded, Date.now(), id, expectedRevision).run();
        if (result.meta.changes !== 1) throw new ObservationConflict();
      }, 2200, 'OBSERVATION_WRITE_TIMEOUT');
    },
  };
}
