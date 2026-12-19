// Build src/data/kanji-cards.json: meanings + readings + old JLPT level (4=N5 .. 1=N1) for JLPT-tagged kanji.
// Usage: node scripts/build-kanji-cards.mjs <raw dir with kd/kanjidic2-*.json> [out]
// Source: KANJIDIC2 (EDRDG, CC BY-SA 4.0), the same file build-neighbours.mjs reads. Lazy-loaded chunk, never in the main bundle.
import fs from 'node:fs'
import path from 'node:path'
const dir = process.argv[2]
const out = process.argv[3] ?? 'src/data/kanji-cards.json'
if (!dir) throw new Error('usage: node scripts/build-kanji-cards.mjs <raw dir> [out]')
const f = fs.readdirSync(dir, { recursive: true }).find((n) => /kanjidic2.*\.json$/.test(String(n)))
const kd = JSON.parse(fs.readFileSync(path.join(dir, String(f)), 'utf8'))
const o = {}
for (const c of kd.characters) {
  const j = c.misc?.jlptLevel
  if (!j) continue
  const g = c.readingMeaning?.groups ?? []
  const rd = (t) =>
    g
      .flatMap((x) => x.readings)
      .filter((r) => r.type === t)
      .map((r) => r.value)
  const mean = g
    .flatMap((x) => x.meanings)
    .filter((m) => m.lang === 'en')
    .map((m) => m.value)
    .slice(0, 3)
  o[c.literal] = [
    mean.join('; '),
    rd('ja_on').slice(0, 3).join(' '),
    rd('ja_kun').slice(0, 3).join(' '),
    j,
  ]
}
fs.writeFileSync(out, JSON.stringify(o))
console.log(Object.keys(o).length, 'kanji ->', out)
