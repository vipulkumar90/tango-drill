import { englishDistractors, kanjiDistractors, readingDistractors } from './distractors'
import { isKana, madeUpKana } from './distractors/madeup'
import { LOOKALIKE } from './distractors/lookalike'
import { lev, shuffle } from './distractors/util'
import { isSameSense, lookalikeWords, neighbourMeanings, similarKanji, type Hit } from './similar'
import type { Face, Question, QuestionKind, Rng, Word } from './types'

// what the learner sees as the option's identity: two options with the same kanji (B, C) look like one word
const sigOf = (kind: QuestionKind) => (f: Face) =>
  kind === 'A' ? (f.meaning ?? '') : kind === 'D' ? (f.reading ?? '') : (f.kanji ?? '')
// real common words with their own readings: the last resort for tiny decks
const FILLER_WORDS: Hit[] = [
  { kanji: '学校', reading: 'がっこう' },
  { kanji: '会社', reading: 'かいしゃ' },
  { kanji: '電車', reading: 'でんしゃ' },
  { kanji: '天気', reading: 'てんき' },
  { kanji: '先生', reading: 'せんせい' },
  { kanji: '友達', reading: 'ともだち' },
]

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
    lookalikeWords(target, pool, rng, 30, skipReading, allowSyn)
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
      if (ks[i + 1] && ms[i + 1]) ds.push({ kanji: ks[i + 1], meaning: ms[i + 1] })
    }
  } else if (kind === 'C') {
    prompt = { meaning: w.meaning }
    correct = { kanji: w.kanji, ...(furigana && { reading: w.reading }) }
    const real2 = alike(others)
    if (isKana(w.kanji)) {
      // kana-only answer: real same-script words first, then made-up look-alikes of the answer to fill the list
      const script = /[ァ-ヶ]/.test(w.kanji)
      const real = [
        ...real2,
        ...others.filter(
          (o) =>
            isKana(o.kanji) && /[ァ-ヶ]/.test(o.kanji) === script && lev(o.kanji, w.kanji) <= 2,
        ),
      ]
      const fake = madeUpKana(w.kanji, 6, rng, (x) => isSameSense(x, w.meaning))
      ds = [...real, ...fake].map((x) => {
        const k = typeof x === 'string' ? x : x.kanji
        return furigana
          ? { kanji: k, reading: typeof x === 'string' ? x : x.reading }
          : { kanji: k }
      })
    } else if (real2.length >= 3 || furigana) {
      // every option is a real word with its own reading; deck words closest by look/reading fill a thin list
      const kc = [...w.kanji]
      const near = (o: Word) => {
        const shared = [...o.kanji].filter(
          (c) => kc.includes(c) || kc.some((k) => LOOKALIKE.get(k)?.includes(c)),
        ).length
        const rsim = 1 - lev(o.reading, w.reading) / Math.max(o.reading.length, w.reading.length, 1)
        return shared * 2 + (rsim > 0.4 ? rsim : 0) + rng() * 0.1
      }
      const deckHits: Hit[] = others
        .filter((o) => o.kanji !== w.kanji)
        .map((o) => [o, near(o)] as const)
        .sort((x, y) => y[1] - x[1])
        .map(([o]) => ({ kanji: o.kanji, reading: o.reading }))
      const hits = [...real2, ...deckHits, ...shuffle(FILLER_WORDS, rng)]
      ds = hits.map((x) => (furigana ? { kanji: x.kanji, reading: x.reading } : { kanji: x.kanji }))
    } else {
      ds = kj(others).map((kanji) => ({ kanji }))
    }
  } else {
    prompt = { kanji: w.kanji }
    correct = { reading: w.reading }
    ds = rd(others, true).map((reading) => ({ reading }))
  }

  const sig = sigOf(kind)
  const seen = new Set([sig(correct)])
  const picked: Face[] = []
  // kanji options: prefer wrong options that are related to the answer (share a kanji or hold a look-alike of one) and
  // keep them varied (no foreign kanji reused), so three options sharing one kanji (姿勢 vs 高熱 / 熱気 / 熱い) cannot
  // crowd out the answer's other look-alikes. Passes: related+varied, related, anything.
  const answerKanji = new Set([...(correct.kanji ?? '')].filter((c) => /[\u4e00-\u9fff々]/.test(c)))
  const foreign = (d: Face) =>
    [...(d.kanji ?? '')].filter((c) => /[\u4e00-\u9fff々]/.test(c) && !answerKanji.has(c))
  const related = (d: Face) =>
    [...(d.kanji ?? '')].some(
      (c) =>
        answerKanji.has(c) ||
        [...answerKanji].some((k) => LOOKALIKE.get(k)?.includes(c) || similarKanji(k).includes(c)),
    )
  const varied = kind === 'B' || kind === 'C'
  // ending shape: when the answer ends in okurigana (測る among 測定 / 計画 / 測量) it is the odd one out unless the
  // wrong options end in kana too. Fit 2 = same last character, 1 = also ends in kana, 0 = anything.
  // Only for kana-ending answers: a lone kana-ending *wrong* option only removes itself, it never marks the answer.
  const last = (f: Face) => [...(f.kanji ?? '')].at(-1) ?? ''
  const isKanaCh = (c: string) => /[\u3040-\u30ff]/.test(c)
  const fit = (d: Face) =>
    !varied || !isKanaCh(last(correct))
      ? 2
      : last(d) === last(correct)
        ? 2
        : isKanaCh(last(d))
          ? 1
          : 0
  const used = new Set<string>()
  for (const minFit of varied ? [2, 1, 0] : [0]) {
    for (const pass of varied ? [1, 2, 3] : [3]) {
      for (const d of ds) {
        if (picked.length >= 3 || seen.has(sig(d))) continue
        if (fit(d) < minFit) continue
        if (pass < 3 && !related(d)) continue
        if (pass === 1 && foreign(d).some((c) => used.has(c))) continue
        seen.add(sig(d))
        foreign(d).forEach((c) => used.add(c))
        picked.push(d)
      }
    }
  }
  const options = shuffle(
    [{ ...correct, correct: true }, ...picked.map((p) => ({ ...p, correct: false }))],
    rng,
  ).map((o, i) => ({ ...o, key: String(i) }))
  return { wordId: w.id, kind, furigana, prompt, options, sentence: w.sentence }
}
