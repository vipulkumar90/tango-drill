import { englishDistractors, kanjiDistractors, readingDistractors } from './distractors'
import { LOOKALIKE } from './distractors/lookalike'
import { lev, shuffle } from './distractors/util'
import { lookalikeWords, neighbourMeanings } from './similar'
import type { Face, Question, QuestionKind, Rng, Word } from './types'

const sig = (f: Face) => `${f.kanji ?? ''}|${f.reading ?? ''}|${f.meaning ?? ''}`

export function buildQuestion(
  w: Word,
  deck: Word[],
  kind: QuestionKind,
  furigana: boolean,
  rng: Rng,
): Question {
  const others = deck.filter((x) => x.id !== w.id)
  const N = 6
  let prompt: Face
  let correct: Face
  let ds: Face[]
  const target = { kanji: w.kanji, reading: w.reading, meaning: w.meaning }
  // real look-alike words (own readings); empty until the dictionary has loaded
  const alike = (pool: Word[], skipReading = false, allowSyn = false) =>
    lookalikeWords(target, pool, rng, 12, skipReading, allowSyn)
  const rd = (pool: Word[], allowSyn = false) =>
    readingDistractors(
      w.reading,
      [...pool.map((o) => o.reading), ...alike(pool, false, allowSyn).map((x) => x.reading)],
      N,
      rng,
    )
  const kj = (pool: Word[], allowSyn = false) => {
    const real = alike(pool, false, allowSyn).map((x) => x.kanji)
    return real.length >= 3
      ? real
      : [
          ...real,
          ...kanjiDistractors(
            w.kanji,
            pool.map((o) => o.kanji),
            N,
            rng,
          ),
        ]
  }
  // neighbour glosses (never syn-flagged) only top up a thin deck, so deck meanings keep priority
  const en = (pool: Word[]) =>
    englishDistractors(
      w.meaning,
      [...pool.map((o) => o.meaning), ...(pool.length < 6 ? neighbourMeanings(target) : [])],
      N,
      rng,
    )

  if (kind === 'A') {
    prompt = { kanji: w.kanji, ...(furigana && { reading: w.reading }) }
    correct = { meaning: w.meaning }
    ds = en(others).map((meaning) => ({ meaning }))
  } else if (kind === 'B') {
    prompt = { reading: w.reading }
    correct = { kanji: w.kanji, meaning: w.meaning }
    const pool = others.filter((o) => o.reading !== w.reading) // same-reading words would be valid answers
    const real = alike(pool, true, true).map((x) => x.kanji)
    const ks = real.length >= 3 ? real : kj(pool, true)
    const ms = en(pool)
    ds = []
    // round-robin so the wrong pairs differ from the answer in kanji only, meaning only, or both
    for (let i = 0; i < N; i++) {
      if (ks[i]) ds.push({ kanji: ks[i], meaning: w.meaning })
      if (ms[i]) ds.push({ kanji: w.kanji, meaning: ms[i] })
      if (ks[i + 1] && ms[i + 1]) ds.push({ kanji: ks[i + 1], meaning: ms[i + 1] })
    }
  } else if (kind === 'C') {
    prompt = { meaning: w.meaning }
    correct = { kanji: w.kanji, ...(furigana && { reading: w.reading }) }
    const real2 = alike(others)
    if (real2.length >= 3) {
      ds = real2.map((x) =>
        furigana ? { kanji: x.kanji, reading: x.reading } : { kanji: x.kanji },
      )
    } else if (furigana) {
      // real words first: other deck words, nearest by kanji look-alike or reading closeness
      const kc = [...w.kanji]
      const near = (o: Word) => {
        const shared = [...o.kanji].filter(
          (c) => kc.includes(c) || kc.some((k) => LOOKALIKE.get(k)?.includes(c)),
        ).length
        const rsim = 1 - lev(o.reading, w.reading) / Math.max(o.reading.length, w.reading.length, 1)
        return shared * 2 + (rsim > 0.4 ? rsim : 0)
      }
      const real = others
        .filter((o) => o.kanji !== w.kanji)
        .map((o) => [o, near(o) + rng() * 0.1] as const)
        .filter(([, sc]) => sc > 0.1)
        .sort((a, b) => b[1] - a[1])
        .map(([o]) => ({ kanji: o.kanji, reading: o.reading }))
      // then look-alike kanji with the correct reading (tests the kanji only)
      const alikeKj = kj([])
        .filter((k) => [...k].some((c) => kc.includes(c)))
        .map((kanji) => ({ kanji, reading: w.reading }))
      const rs = rd(others)
      const combo = kj(others).map((kanji, i) => ({
        kanji,
        ...(rs.length > 0 && { reading: rs[i % rs.length] }),
      }))
      ds = [...real, ...alikeKj, ...combo]
    } else {
      ds = kj(others).map((kanji) => ({ kanji }))
    }
  } else {
    prompt = { kanji: w.kanji }
    correct = { reading: w.reading }
    ds = rd(others, true).map((reading) => ({ reading }))
  }

  const seen = new Set([sig(correct)])
  const picked: Face[] = []
  for (const d of ds) {
    if (picked.length < 3 && !seen.has(sig(d))) {
      seen.add(sig(d))
      picked.push(d)
    }
  }
  const options = shuffle(
    [{ ...correct, correct: true }, ...picked.map((p) => ({ ...p, correct: false }))],
    rng,
  ).map((o, i) => ({ ...o, key: String(i) }))
  return { wordId: w.id, kind, furigana, prompt, options, sentence: w.sentence }
}
