import { CONFUSABLE_GROUPS } from './confusables'
import { shuffle, type Rng } from './util'

const SUFFIXES = ['ion', 'ing', 'ly', 'ment', 'ness', 'able', 'ity', 'er']
const FILLER = [
  'to run',
  'a river',
  'quiet',
  'happy',
  'a mountain',
  'to read',
  'heavy',
  'a teacher',
]

const norm = (s: string) =>
  s
    .replace(/\([^)]*\)|（[^）]*）/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
const core = (s: string) => norm(s).replace(/^(to|a|an|the) /, '')
const grams = (s: string) => {
  const t = new Set<string>()
  for (let i = 0; i + 3 <= s.length; i++) t.add(s.slice(i, i + 3))
  return t
}
const suffix = (s: string) => SUFFIXES.find((x) => s.endsWith(x))

function closeness(a: string, b: string): number {
  const ca = core(a)
  const cb = core(b)
  const ga = grams(ca)
  const gb = grams(cb)
  const inter = [...ga].filter((g) => gb.has(g)).length
  const jac = inter / Math.max(1, ga.size + gb.size - inter)
  let pre = 0
  while (pre < Math.min(ca.length, cb.length) && ca[pre] === cb[pre]) pre++
  const lenSim = 1 - Math.abs(ca.length - cb.length) / Math.max(ca.length, cb.length, 1)
  const sa = suffix(ca)
  return (
    3 * jac +
    (2 * pre) / Math.max(ca.length, cb.length, 1) +
    lenSim +
    (sa && sa === suffix(cb) ? 1 : 0) +
    (norm(a).split(' ')[0] === norm(b).split(' ')[0] ? 1 : 0)
  )
}

const headOf = (s: string) => norm(s).replace(/^(to|a|an|the) /, '')
const BY_HEAD = new Map<string, string[][]>()
for (const g of CONFUSABLE_GROUPS)
  for (const w of g) BY_HEAD.set(headOf(w), [...(BY_HEAD.get(headOf(w)) ?? []), g])

/** Same-group confusables of the answer, in the answer's form ("to " verbs, capitalisation). */
function confusablesOf(answer: string, rng: Rng): string[] {
  const a = norm(answer)
  const verb = a.startsWith('to ')
  const keys = [headOf(answer), ...a.split(/[;,/]/).map(headOf), headOf(answer).split(' ')[0]!]
  const groups = keys.flatMap((k) => BY_HEAD.get(k) ?? [])
  const cap = /^[A-Z]/.test(answer.trim())
  return shuffle(
    [...new Set(groups.flat())].filter((w) => w.startsWith('to ') === verb),
    rng,
  ).map((w) => (cap ? w[0]!.toUpperCase() + w.slice(1) : w))
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'not', 'its', 'one'])
// curated clusters: any two words in a cluster count as the same word
const SYN_GROUPS = [
  'mood atmosphere ambience ambiance climate setting aura',
  'convey transmit communicate tell inform report',
  'jump leap dive plunge',
  'plan schedule arrangement program',
  'fear dread terror fright',
  'happy glad pleased cheerful joyful',
  'big large huge great',
  'small little tiny',
  'quick fast rapid speedy',
  'buy purchase',
  'begin start commence',
  'finish end complete conclude',
  'house home residence dwelling',
  'job work occupation profession employment',
  'idea thought notion concept',
  'strange odd weird peculiar unusual',
  'difficult hard tough',
  'ill sick unwell',
  'look see watch view',
]
const CLUSTER = new Map<string, number>()
SYN_GROUPS.forEach((g, i) => g.split(' ').forEach((w) => CLUSTER.set(w, i)))
// shortcut: crude suffix stripping (-ing/-ed/-es/-s), no real stemmer; upgrade if odd forms slip through
const stem = (w: string) =>
  w.replace(/(?:ing|ed|es|s)$/, (m) => (w.length - m.length >= 3 ? '' : m))
const toks = (s: string) => {
  const t = new Set<string>()
  const n = core(s).replace(/^to /, '')
  for (const w of n.split(/[^a-z]+/))
    if (w.length >= 3 && !STOP.has(w)) {
      const st = stem(w)
      t.add(CLUSTER.has(w) ? `#${CLUSTER.get(w)}` : CLUSTER.has(st) ? `#${CLUSTER.get(st)}` : st)
    }
  t.add(n)
  return t
}
/** True when two English glosses share a content word, a stem or a curated synonym, so each could answer the other. */
export const glossOverlap = (a: string, b: string) => {
  const ta = toks(a)
  return [...toks(b)].some((w) => ta.has(w))
}
/** "chimera; chimera" -> "chimera". */
export const cleanGloss = (g: string) => {
  const seen = new Set<string>()
  return g
    .split(/;\s*/)
    .filter((p) => {
      const k = norm(p)
      return k && !seen.has(k) && seen.add(k)
    })
    .join('; ')
}
// verb / capitalised (proper noun) / plain: options of the answer's own form look like real alternatives
const form = (s: string) => (/^to /i.test(s.trim()) ? 'v' : /^[A-Z]/.test(s.trim()) ? 'c' : 'n')

export function englishDistractors(answer: string, pool: string[], n: number, rng: Rng): string[] {
  const seen = new Set([norm(answer)])
  // a candidate sharing a content word with the answer ('circumstances' vs 'convenience, circumstances') could also be right
  const overlaps = (p: string) => glossOverlap(answer, p)
  const res: string[] = []
  const take = (list: string[], sameForm = false) => {
    for (const p of list) {
      if (sameForm && form(p) !== form(answer)) continue
      if (res.length >= n) return
      const k = norm(p)
      if (k && !seen.has(k) && !overlaps(p)) {
        seen.add(k)
        res.push(p)
      }
    }
  }
  take(confusablesOf(answer, rng))
  const ranked = pool
    .map((p) => [p, closeness(answer, p) + rng() * 0.2] as const)
    .sort((x, y) => y[1] - x[1])
    .map((x) => x[0])
  take(ranked, true) // same form first (verb/noun), then anything
  take(ranked)
  take(shuffle(FILLER, rng))
  return res
}
