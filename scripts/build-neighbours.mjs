// Build src/data/neighbours.bin (+ .meta.json): top-8 confusable neighbours per dict.json word.
// Usage: node scripts/build-neighbours.mjs <raw dir with jm/jmdict-eng-common-*.json and kd/kanjidic2-*.json> [out dir]
// Kanji similarity: scripts/data/kanji-E.json (KanjiVG + KRADFILE + kanjium + KANJIDIC2, all CC BY-SA). Nothing else.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const rawDir = process.argv[2]
const outDir = process.argv[3] ?? path.join(ROOT, 'src/data')
if (!rawDir) throw new Error('usage: node scripts/build-neighbours.mjs <raw dir> [out dir]')
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const find = (rx) => {
  const f = fs.readdirSync(rawDir, { recursive: true }).find((n) => rx.test(String(n)))
  if (!f) throw new Error('missing ' + rx)
  return path.join(rawDir, String(f))
}
const TOP = 8, QUOTA = Math.ceil(TOP / 3.5)

// ---------- scope: kanji with a JLPT level in KANJIDIC2 (N1 and below)
const kd = rd(find(/kanjidic2.*\.json$/))
const SCOPE = new Set(kd.characters.filter((c) => c.misc?.jlptLevel).map((c) => c.literal))
const kjTable = rd(path.join(HERE, 'data/kanji-E.json'))
const NB = new Map()
{
  let mx = 0
  for (const v of Object.values(kjTable)) for (const [, s] of v) mx = Math.max(mx, s)
  for (const [k, v] of Object.entries(kjTable)) NB.set(k, v.filter(([n]) => SCOPE.has(n)).map(([n, s]) => [n, 0.3 + 0.6 * (s / mx)]))
}
const neighbours = (k) => NB.get(k) ?? []

// ---------- words: replicate scripts/build-dict.mjs selection so order == dict.json
const dict = rd(path.join(ROOT, 'src/data/dict.json'))
const jm = rd(find(/jmdict-eng-common.*\.json$/))
const isK = (c) => /[\u4e00-\u9fff々]/.test(c)
const KANA_OK = /^[\u3041-\u3096\u30a1-\u30fa\u30fcー]+$/
const OK = /^[\u4e00-\u9fff々\u3041-\u3096\u30a1-\u30fa\u30fc]+$/
const STOP = new Set('the and for with one something someone that not used from into out his her its their oneself being have has take make state form thing person place time use get give become way part kind type object often usually also people other certain various some any which when where what etc'.split(' '))
const stem = (t) => t.replace(/(ing|ed|es|s|ly)$/, '')
const toks = (s) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((t) => !STOP.has(t)).map(stem)
const posClass = (p) => (p.startsWith('v') ? 'v' : p.startsWith('adj') ? 'a' : p.startsWith('adv') ? 'r' : p.startsWith('n') || p === 'pn' ? 'n' : p)
const E = []
{
  const seen = new Set()
  for (const e of jm.words) {
    const kana = e.kana.find((k) => k.common) ?? e.kana[0]
    if (!kana || !KANA_OK.test(kana.text)) continue
    const uk = (e.sense[0]?.misc ?? []).includes('uk')
    const kj = e.kanji.find((k) => k.common) ?? e.kanji[0]
    const s = kj && !uk ? kj.text : kana.text
    if (!OK.test(s)) continue
    const r = kj ? (e.kana.find((k) => k.appliesToKanji.includes('*') || k.appliesToKanji.includes(kj.text)) ?? kana).text : kana.text
    const key = s + '|' + r
    if (seen.has(key)) continue
    seen.add(key)
    E.push({ s, r, e })
  }
}
if (E.length !== dict.w.length) throw new Error(`word count ${E.length} != dict.json ${dict.w.length}: rebuild dict.json first`)
const W = E.map(({ s, r, e }, i) => {
  if (dict.w[i][0] !== s || dict.w[i][1] !== r) throw new Error('order mismatch at ' + i)
  const ss = e.sense.slice(0, 3)
  return {
    s, r, inScope: [...s].every((c) => !isK(c) || c === '々' || SCOPE.has(c)),
    all: new Set(ss.flatMap((x) => x.gloss.flatMap((y) => toks(y.text)))),
    prim: new Set(ss.flatMap((x) => toks(x.gloss[0]?.text ?? ''))),
    pos: new Set(ss.flatMap((x) => x.partOfSpeech.map(posClass))),
    rel: e.sense.flatMap((x) => [...x.related, ...x.antonym]).map((x) => x[0]),
  }
})
const N = W.length
const hira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
const vowelOf = (c) =>
  'ぁあかがさざただなはばぱまゃやらわ'.includes(c) ? 'あ' : 'ぃいきぎしじちぢにひびぴみり'.includes(c) ? 'い'
  : 'ぅうくぐすずつづぬふぶぷむゅゆる'.includes(c) ? 'う' : 'ぇえけげせぜてでねへべぺめれ'.includes(c) ? 'え'
  : 'ぉおこごそぞとどのほぼぽもょよろを'.includes(c) ? 'お' : ''
const norm = (r) => { // long vowels -> doubled vowel
  const o = []
  for (const c of hira(r)) {
    const p = o[o.length - 1]
    if (c === 'ー' && p) o.push(vowelOf(p) || 'ー')
    else if (c === 'う' && p && vowelOf(p) === 'お') o.push('お')
    else if (c === 'い' && p && vowelOf(p) === 'え') o.push('え')
    else o.push(c)
  }
  return o.join('')
}
const script = (s) => ([...s].some(isK) ? 'k' : /^[\u30a0-\u30ff]+$/.test(s) ? 'a' : 'h')
for (const w of W) { w.n = norm(w.r); w.sc = script(w.s); w.sk = [...w.s]; w.has = new Set(w.sk.filter(isK)) }
function lev(a, b, cap = 9) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let p = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const c = [i]
    for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    p = c
  }
  return p[b.length]
}
// ---------- indices (in-scope words only)
const push = (m, k, v) => { let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(v) }
const byK = new Map(), byRd = new Map(), byTok = new Map(), byText = new Map()
W.forEach((w, i) => {
  if (!w.inScope) return
  for (const k of w.has) push(byK, k, i)
  const n = [...w.n]
  push(byRd, 'f' + n.slice(0, 2).join(''), i); push(byRd, 'l' + n.slice(-2).join(''), i); push(byRd, 'e' + n[0] + n[n.length - 1] + n.length, i)
  for (const t of w.all) push(byTok, t, i)
  push(byText, w.s, i); push(byText, w.r, i)
})
const df = (t) => byTok.get(t)?.length ?? 0
const synOf = (a, b) => [...a.prim].some((t) => b.all.has(t) && df(t) < 400) || [...b.prim].some((t) => a.all.has(t) && df(t) < 400)
const relSet = W.map(() => new Set())
W.forEach((w, i) => { if (w.inScope) for (const t of w.rel) for (const j of byText.get(t) ?? []) if (j !== i) { relSet[i].add(j); relSet[j].add(i) } })
// ---------- scoring
function looks(a, b) {
  if (a.sc !== b.sc) return 0
  if (a.sc !== 'k') { const d = lev(a.s, b.s, 4); const m = Math.max(a.s.length, b.s.length); return d <= 2 && d / m <= 0.5 ? 1 - d / m - (a.s.length === b.s.length ? 0 : 0.05) : 0 }
  let s = 0, any = false
  const used = new Set()
  a.sk.forEach((c, i) => {
    if (!isK(c)) return
    let best = 0, bj = -1
    b.sk.forEach((d, j) => {
      if (used.has(j) || !isK(d)) return
      let v = 0
      if (c === d) v = i === j ? 1 : 0.75
      else { const n = neighbours(c).find((x) => x[0] === d); if (n) v = (i === j ? 0.75 : 0.5) * n[1] / 0.8 }
      if (v > best) { best = v; bj = j }
    })
    if (bj >= 0) { used.add(bj); s += best; any = true }
  })
  if (!any) return 0
  const m = Math.max(a.sk.length, b.sk.length)
  let v = s / m
  if (a.sk.length === b.sk.length) v += 0.1
  if (a.sk[a.sk.length - 1] === b.sk[b.sk.length - 1] && !isK(a.sk[a.sk.length - 1])) v += 0.08
  return Math.min(1, v)
}
function reads(a, b) {
  if (a.sc === 'k' && b.sc !== 'k') return 0
  if (a.sc !== 'k' && a.sc !== b.sc) return 0
  if (a.n === b.n) return 1
  const m = Math.max(a.n.length, b.n.length), d = lev(a.n, b.n, 3)
  if (d > 2 || d / m > 0.4) return 0
  return 0.9 - d * 0.18 - Math.abs(a.n.length - b.n.length) * 0.05
}
const idfw = (t) => Math.log(N / (1 + df(t)))
const samePos = (a, b) => [...a.pos].some((p) => b.pos.has(p))
function means(i, j) { // xref/antonym 0.8; gloss overlap only same POS and capped at 0.5 (weak)
  let v = relSet[i].has(j) ? 0.8 : 0
  const a = W[i], b = W[j]
  if (v === 0 && samePos(a, b)) {
    let sh = 0
    for (const t of a.all) if (b.all.has(t) && df(t) < 80) sh += idfw(t)
    if (sh >= 8) v = Math.min(0.5, sh / 18)
  }
  return v
}
// ---------- neighbours
const rows = []
W.forEach((a, i) => {
  if (!a.inScope) return rows.push([])
  const cand = new Set()
  for (const k of a.has) {
    for (const j of byK.get(k) ?? []) cand.add(j)
    for (const [n] of neighbours(k)) for (const j of byK.get(n) ?? []) cand.add(j)
  }
  const n = [...a.n]
  for (const key of ['f' + n.slice(0, 2).join(''), 'l' + n.slice(-2).join(''), 'e' + n[0] + n[n.length - 1] + n.length]) for (const j of byRd.get(key) ?? []) cand.add(j)
  for (const t of a.all) if (df(t) < 80) for (const j of byTok.get(t) ?? []) cand.add(j)
  for (const j of relSet[i]) cand.add(j)
  const list = []
  for (const j of cand) {
    const b = W[j]
    if (j === i || !b.inScope || b.sc !== a.sc) continue
    const L = looks(a, b), R = reads(a, b), M = means(i, j), sameSurf = a.s === b.s
    const mask = (L >= 0.4 ? 1 : 0) | (R >= 0.55 ? 2 : 0) | (M >= 0.35 ? 4 : 0) | (synOf(a, b) ? 8 : 0) | (a.r === b.r ? 16 : 0) | (sameSurf ? 32 : 0)
    if (!(mask & 7)) continue
    const mx = Math.max(L, R, M), der = !sameSurf && (a.s.includes(b.s) || b.s.includes(a.s)) ? 0.85 : 1
    list.push({ j, mask, sc: (mx + 0.25 * (L + R + M - mx) + (sameSurf ? 0.15 : 0)) * der })
  }
  list.sort((x, y) => y.sc - x.sc || x.j - y.j)
  const pick = [], has = new Set()
  for (const kind of [1, 2, 4]) for (const c of list.filter((c) => c.mask & kind).slice(0, QUOTA)) if (!has.has(c.j)) { has.add(c.j); pick.push(c) }
  for (const c of list) { if (pick.length >= TOP) break; if (!has.has(c.j)) { has.add(c.j); pick.push(c) } }
  pick.sort((x, y) => y.sc - x.sc || x.j - y.j)
  rows.push(pick.slice(0, TOP).map((c) => [c.j, c.mask]))
})
// ---------- encode
const size = 8 + rows.reduce((t, r) => t + 1 + r.length * 3, 0)
const bin = Buffer.alloc(size)
bin.write('TDN1', 0, 'ascii'); bin.writeUInt32LE(N, 4)
let o = 8
for (const r of rows) { bin[o++] = r.length; for (const [j, m] of r) { bin[o++] = j >> 8; bin[o++] = j & 255; bin[o++] = m } }
// ---------- self-check: decode the buffer and compare with rows; fail the build on any violation
{
  if (N > 65535) throw new Error('idx does not fit u16')
  let p = 8
  for (let i = 0; i < N; i++) {
    const c = bin[p++]
    if (c > TOP || c !== rows[i].length) throw new Error('bad count at ' + i)
    if (c && !W[i].inScope) throw new Error('out-of-scope word has neighbours: ' + i)
    for (let k = 0; k < c; k++, p += 3) {
      const j = (bin[p] << 8) | bin[p + 1], m = bin[p + 2]
      if (j >= N || j === i) throw new Error(`index out of range at word ${i}: ${j}`)
      if (!W[j].inScope || j !== rows[i][k][0] || m !== rows[i][k][1] || m > 63 || !(m & 7)) throw new Error(`bad entry at word ${i}`)
    }
  }
  if (p !== bin.length) throw new Error('trailing bytes')
}
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'neighbours.bin'), bin)
const cnt = rows.map((r) => r.length), scoped = W.filter((w) => w.inScope).length
const hist = {}; for (const c of cnt) hist[c] = (hist[c] ?? 0) + 1
const gzKB = +(zlib.gzipSync(bin, { level: 9 }).length / 1024).toFixed(1)
const meta = {
  formatVersion: 1, magic: 'TDN1', wordCount: N, inScopeWords: scoped, topPerWord: TOP,
  layout: 'header 4B "TDN1" + u32le wordCount; per word u8 count + count*(u16be idx, u8 bits); word order = dict.json w',
  bits: { looks: 1, reads: 2, means: 4, syn: 8, homophone: 16, sameSurfaceOtherReading: 32 },
  buildDate: new Date().toISOString().slice(0, 10), binBytes: bin.length, binGzKB: gzKB,
  sources: ['JMdict common 3.6.2 (EDRDG, CC BY-SA 4.0)', 'KANJIDIC2 3.6.2 (EDRDG, CC BY-SA 4.0)', 'scripts/data/kanji-E.json from KanjiVG (CC BY-SA 3.0), KRADFILE (EDRDG), kanjium (CC BY-SA 4.0), KANJIDIC2'],
}
fs.writeFileSync(path.join(outDir, 'neighbours.meta.json'), JSON.stringify(meta, null, 1) + '\n')
console.log({ words: N, inScope: scoped, binKB: +(bin.length / 1024).toFixed(1), gzKB, neighbourCountHistogram: hist, avg: +(cnt.reduce((a, b) => a + b, 0) / scoped).toFixed(2) })
// words JSON for the score harness / previews (not shipped): set NB_DEBUG=<path>
if (process.env.NB_DEBUG) fs.writeFileSync(process.env.NB_DEBUG, JSON.stringify({ w: dict.w, n: rows.map((r) => r.map(([j, m]) => j * 64 + m)) }))
