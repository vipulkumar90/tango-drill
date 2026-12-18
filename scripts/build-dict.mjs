// Build src/data/dict.json from raw downloads (not committed).
// Usage: node scripts/build-dict.mjs <dir with jmdict-eng-common-*.json, kvg.xml> [out]
// Sources: JMdict (EDRDG, CC BY-SA 4.0) via scriptin/jmdict-simplified; KanjiVG (CC BY-SA 3.0).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const out = process.argv[3] ?? 'src/data/dict.json'
if (!dir) throw new Error('usage: node scripts/build-dict.mjs <raw dir> [out]')
const find = (rx) => {
  const f = readdirSync(dir, { recursive: true }).find((n) => rx.test(String(n)))
  if (!f) throw new Error('missing ' + rx)
  return join(dir, String(f))
}

const KANJI = /[\u4e00-\u9fff々]/
const KANA_OK = /^[\u3041-\u3096\u30a1-\u30fa\u30fcー]+$/
const OK = /^[\u4e00-\u9fff々\u3041-\u3096\u30a1-\u30fa\u30fc]+$/

// ---- words
const jm = JSON.parse(readFileSync(find(/jmdict-eng-common.*\.json$/), 'utf8'))
const seen = new Set()
const words = []
const cut = (s) => (s.length > 32 ? s.slice(0, 31) + '…' : s)
for (const e of jm.words) {
  const kana = e.kana.find((k) => k.common) ?? e.kana[0]
  if (!kana || !KANA_OK.test(kana.text)) continue
  const usuallyKana = (e.sense[0]?.misc ?? []).includes('uk')
  const kj = e.kanji.find((k) => k.common) ?? e.kanji[0]
  const surface = kj && !usuallyKana ? kj.text : kana.text
  if (!OK.test(surface)) continue
  const reading = kj
    ? (
        e.kana.find((k) => k.appliesToKanji.includes('*') || k.appliesToKanji.includes(kj.text)) ??
        kana
      ).text
    : kana.text
  const key = surface + '|' + reading
  if (seen.has(key)) continue
  seen.add(key)
  const gloss = e.sense
    .slice(0, 2)
    .map((s) => cut(s.gloss[0]?.text ?? ''))
    .filter(Boolean)
    .join('; ')
  words.push([surface, reading, gloss])
}

// ---- similar kanji from KanjiVG components
const used = new Set()
for (const [s] of words) for (const c of s) if (KANJI.test(c)) used.add(c)
const xml = readFileSync(find(/kvg\.xml$/), 'utf8')
const kanjiComps = new Map() // char -> {total, comps: Map<element, strokes>}
for (const m of xml.matchAll(/<kanji id="kvg:kanji_([0-9a-f]+)">([\s\S]*?)<\/kanji>/g)) {
  const ch = String.fromCodePoint(parseInt(m[1], 16))
  if (!used.has(ch)) continue
  // walk g / path tokens, counting strokes inside each element group
  const stack = []
  const comps = new Map()
  let total = 0
  for (const t of m[2].matchAll(/<g\b[^>]*?>|<\/g>|<path\b/g)) {
    const tok = t[0]
    if (tok === '</g>') {
      const g = stack.pop()
      if (g.el && stack.length >= 1 && g.n >= 2)
        comps.set(g.el, Math.max(comps.get(g.el) ?? 0, g.n))
    } else if (tok === '<path') {
      total++
      for (const g of stack) g.n++
    } else {
      stack.push({ el: /kvg:element="([^"]+)"/.exec(tok)?.[1], n: 0 })
    }
  }
  kanjiComps.set(ch, { total, comps })
}
const index = new Map() // component -> chars
for (const [ch, { comps }] of kanjiComps)
  for (const el of comps.keys()) index.set(el, [...(index.get(el) ?? []), ch])
const sim = {}
for (const [ch, { total, comps }] of kanjiComps) {
  const score = new Map()
  for (const [el, n] of comps) {
    const peers = index.get(el)
    if (peers.length > 60 || n < 3) continue // too common (e.g. radicals) or too small to look alike
    for (const p of peers) {
      if (p === ch) continue
      const pt = kanjiComps.get(p)
      const cover = n / Math.max(total, pt.total)
      if (cover < 0.5) continue
      const s = cover - Math.abs(total - pt.total) * 0.01
      if ((score.get(p) ?? 0) < s) score.set(p, s)
    }
  }
  const top = [...score].sort((a, b) => b[1] - a[1]).slice(0, 6)
  if (top.length) sim[ch] = top.map(([p]) => p).join('')
}

writeFileSync(out, JSON.stringify({ w: words, s: sim }))
console.log(
  `words ${words.length}, kanji used ${used.size}, with similar ${Object.keys(sim).length}`,
)
