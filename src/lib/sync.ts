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
