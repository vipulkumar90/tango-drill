import type { Progress, Word } from './types'
import { MAX_BYTES, parseSnapshot, type Snapshot } from './backup'

export const SYNC_KEY = 'td-sync'
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const CODE_LEN = 28 // 28 base32 chars = 140 bits (spec said 6 groups = 120 bits, so 7 groups)

type Fetch = typeof fetch

/** Random code from crypto bytes; 256 % 32 == 0 so no modulo bias. */
export function generateCode(
  bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(CODE_LEN)),
): string {
  return formatCode(Array.from(bytes.slice(0, CODE_LEN), (b) => ALPHABET[b % 32]).join(''))
}
export const formatCode = (c: string) => c.match(/.{1,4}/g)?.join('-') ?? ''
/** Accepts any case, spaces, dashes. Returns the 28 raw chars, or null if not a valid code. */
export function normalizeCode(input: string): string | null {
  const c = input.toUpperCase().replace(/[\s-]/g, '')
  return c.length === CODE_LEN && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null
}
/** Hex SHA-256: the only thing sent to the server (it is the bearer secret). */
export async function hashCode(code: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tango-drill:' + code))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Later lastAt wins; tie -> higher seen. */
export function mergeProgress(local: Progress, remote: Progress): Progress {
  const out: Progress = { ...local }
  for (const [id, r] of Object.entries(remote)) {
    const l = out[id]
    if (!l) out[id] = r
    else if (r.lastAt > l.lastAt || (r.lastAt === l.lastAt && r.seen > l.seen)) out[id] = r
  }
  return out
}
type Gone = Record<string, string>
/** Union by id; the newer mtime wins (tie: local). A word deleted after its last edit is dropped. */
export function mergeDeck(local: Word[], remote: Word[], gone: Gone = {}): Word[] {
  const out = new Map(local.map((w) => [w.id, w]))
  for (const r of remote) {
    const l = out.get(r.id)
    if (!l || (r.mtime ?? '') > (l.mtime ?? '')) out.set(r.id, r)
  }
  return [...out.values()].filter((w) => !((gone[w.id] ?? '') > (w.mtime ?? '')))
}
export function mergeGone(a: Gone = {}, b: Gone = {}): Gone {
  const out: Gone = { ...a }
  for (const [id, t] of Object.entries(b)) if (t > (out[id] ?? '')) out[id] = t
  return out
}
export function mergeSnapshot(l: Snapshot, r: Snapshot): Snapshot {
  const gone = mergeGone(l.gone, r.gone)
  const deck = mergeDeck(l.deck, r.deck, gone)
  // forget tombstones that a newer re-add has outlived
  const live = new Map(deck.map((w) => [w.id, w.mtime ?? '']))
  for (const id of Object.keys(gone)) if ((live.get(id) ?? '') >= gone[id]!) delete gone[id]
  return {
    deck,
    progress: mergeProgress(l.progress, r.progress),
    ...(Object.keys(gone).length > 0 && { gone }),
  }
}
export const sameSnapshot = (a: Snapshot, b: Snapshot) =>
  a.deck.length === b.deck.length &&
  Object.keys(a.progress).length === Object.keys(b.progress).length &&
  JSON.stringify(a) === JSON.stringify(b)

/** Request counter: `start()` returns an `isCurrent()` check that turns false after any later start() or cancel(). */
export function latestOnly() {
  let n = 0
  return {
    start: () => {
      const id = ++n
      return () => id === n
    },
    cancel: () => {
      n++
    },
  }
}

const url = (hash: string) => `/api/sync/${hash}`

/** null = nothing stored yet (404). Throws on network or server error. */
export async function pull(hash: string, f: Fetch = fetch): Promise<Snapshot | null> {
  const r = await f(url(hash), { cache: 'no-store' })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`sync pull ${r.status}`)
  const s = parseSnapshot(await r.json())
  if (!s) throw new Error('sync pull: bad data')
  return s
}
/** True if a slot with this hash already holds data. Throws on network or server error. */
export const slotExists = async (hash: string, f: Fetch = fetch) => (await pull(hash, f)) !== null
export async function push(hash: string, s: Snapshot, f: Fetch = fetch): Promise<void> {
  const body = JSON.stringify(s)
  if (body.length > MAX_BYTES) throw new Error('deck too large to sync')
  const r = await f(url(hash), {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body,
  })
  if (!r.ok) throw new Error(`sync push ${r.status}`)
}

/** pull -> merge with the freshest local data -> apply locally (sync, before any await) -> push if the cloud differs. */
export async function syncNow(
  hash: string,
  getLocal: () => Snapshot,
  apply: (merged: Snapshot) => void,
  f: Fetch = fetch,
): Promise<void> {
  const remote = await pull(hash, f)
  const local = getLocal()
  const merged = remote ? mergeSnapshot(local, remote) : local
  if (!sameSnapshot(merged, local)) apply(merged)
  if (!remote || !sameSnapshot(merged, remote)) await push(hash, merged, f)
}
