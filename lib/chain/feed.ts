import seed from './seed-feed.json';
import { isAddress, isHash } from './codec';

const SOURCE = 'https://binance-hack-watch.vercel.app/api/data';
const number = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
const text = (value: unknown, length = 120) => typeof value === 'string' ? value.replace(/[<>\u0000-\u001f]/g, '').slice(0, length) : '';
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

export function sanitizeFeed(raw: unknown) {
  const data = record(raw);
  const history = list(data.history).slice(0, 400).map(item => {
    const r = record(item); if (!isHash(r.hash) || !isAddress(r.wa) || !Number.isFinite(Date.parse(String(r.ts)))) return null;
    return { ts: String(r.ts), hash: r.hash, wa: r.wa.toLowerCase(), wallet: text(r.wallet), kind: text(r.kind), sym: text(r.sym, 16), amt: number(r.amt), usd: number(r.usd),
      to: text(r.to), pct_orig: number(r.pct_orig), pct_rem: number(r.pct_rem) };
  }).filter(Boolean);
  const stack = list(data.stack).slice(0, 100).map(item => {
    const r = record(item); if (typeof r.sym !== 'string' || !(isAddress(r.addr) || r.addr === 'eth')) return null;
    return { sym: text(r.sym, 16), addr: r.addr, dec: number(r.dec), stolen: number(r.stolen), held: number(r.held), price: number(r.price), usd: number(r.usd), held_usd: number(r.held_usd),
      pct: number(r.pct), mcap: number(r.mcap), vol24: number(r.vol24), pct_mcap: number(r.pct_mcap), days_vol: number(r.days_vol), stable: r.stable === true };
  }).filter(Boolean);
  const wallets = list(data.wallets).slice(0, 100).map(item => {
    const r = record(item); if (!isAddress(r.a)) return null;
    return { a: r.a.toLowerCase(), label: text(r.label), eth: number(r.eth), toks: list(r.toks).slice(0, 30).map(x => text(x, 100)) };
  }).filter(Boolean);
  if (!history.length && !stack.length) throw new Error('EMPTY_REFERENCE_FEED');
  return { history, stack, wallets, updated: text(data.updated), partial: number(data.partial) };
}

export async function referenceFeed() {
  const fetchedAt = new Date().toISOString();
  try {
    const response = await fetch(SOURCE, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6500) });
    if (!response.ok) throw new Error('UPSTREAM_UNAVAILABLE');
    const length = Number(response.headers.get('content-length') || 0);
    if (length > 3_000_000) throw new Error('UPSTREAM_TOO_LARGE');
    const body = await response.text(); if (body.length > 3_000_000) throw new Error('UPSTREAM_TOO_LARGE');
    const data = sanitizeFeed(JSON.parse(body));
    return { mode: 'reference-live', fetchedAt, source: SOURCE, provenance: 'third-party-classification', independentlyVerified: false,
      freshness: 'upstream timestamp has no full date or timezone; fetch time is not the observation time', data,
      warnings: ['REFERENCE_CLASSIFICATIONS_NOT_INDEPENDENTLY_VERIFIED', 'UPSTREAM_OBSERVATION_TIME_UNQUALIFIED'] };
  } catch {
    return { mode: 'snapshot', fetchedAt, observedAt: seed.observedAt, capturedAt: seed.capturedAt, source: SOURCE, provenance: 'third-party-classification', independentlyVerified: false,
      data: sanitizeFeed(seed.data), warnings: ['REFERENCE_FEED_UNAVAILABLE_SHOWING_SAVED_SNAPSHOT', 'REFERENCE_CLASSIFICATIONS_NOT_INDEPENDENTLY_VERIFIED'] };
  }
}
