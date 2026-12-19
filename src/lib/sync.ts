import type { Progress, Word } from './types'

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

/** Answered entries changed since the last confirmed push (lastAt after the marker) and not already identical on the server. */
export function pendingEntries(local: Progress, marker: string, remote: Progress = {}): Progress {
  const out: Progress = {}
  for (const [id, s] of Object.entries(local)) {
    if (s.lastAt !== '' && s.lastAt > marker && JSON.stringify(remote[id]) !== JSON.stringify(s))
      out[id] = s
  }
  return out
}
/** Oldest-first slices so the marker can advance chunk by chunk and stay under the server body cap. */
export function chunkByLastAt(p: Progress, size = 2000): Progress[] {
  const ids = Object.keys(p).sort((a, b) => (p[a]!.lastAt < p[b]!.lastAt ? -1 : 1))
  const out: Progress[] = []
  for (let i = 0; i < ids.length; i += size)
    out.push(Object.fromEntries(ids.slice(i, i + size).map((id) => [id, p[id]!])))
  return out
}
/** Logout gate: leave only if the flush was confirmed by the server or the user accepts losing the tail. */
export async function mayLogout(
  flush: () => Promise<boolean>,
  confirmLoss: () => boolean | Promise<boolean>,
) {
  return (await flush()) || (await confirmLoss())
}
