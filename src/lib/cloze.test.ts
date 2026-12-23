import { beforeAll, describe, expect, it } from 'vitest'
import { SAMPLE_DECK } from '../data/sample'
import { clozeOf } from './cloze'
import { loadDict } from './similar'

const c = (kanji: string, reading: string, sentence: string) =>
  clozeOf({ kanji, reading, sentence })
beforeAll(async () => void (await loadDict()))

describe('clozeOf', () => {
  it('cuts the sentence at the word, every time it appears', () => {
    expect(c('経験', 'けいけん', '海外で働いた経験がある。')).toEqual(['海外で働いた', 'がある。'])
    expect(c('結果', 'けっか', '結果は結果だ。')).toEqual(['', 'は', 'だ。'])
    expect(c('話', 'はなし', '先生の話を聞く。')).toEqual(['先生の', 'を聞く。'])
    expect(c('増える', 'ふえる', '人口が増える。')).toEqual(['人口が', '。'])
  })
  it.each([
    ['part of a compound', '経験', 'けいけん', '経験者を探す。'],
    ['part of a longer word', '出す', 'だす', '名前を思い出す。'],
    ['another word with the same kanji', '話', 'はなし', '母と話した。'],
    ['another form', '食べる', 'たべる', 'パンを食べました。'],
    ['reading printed next to it', '経験', 'けいけん', '経験（けいけん）がある。'],
    ['one of its kanji elsewhere', '時間', 'じかん', '時計を見て時間を知る。'],
    ['no sentence', '経験', 'けいけん', ''],
    ['kana only', 'すっかり', 'すっかり', 'すっかり忘れた。'],
  ])('no blank: %s', (_, kanji, reading, sentence) => {
    expect(c(kanji, reading, sentence)).toBeNull()
  })
  it('most sample sentences can hold a blank', () => {
    const kanji = SAMPLE_DECK.filter((w) => /[\u4e00-\u9fff]/.test(w.kanji))
    const no = kanji.filter((w) => !clozeOf(w))
    console.log(
      `blank ${kanji.length - no.length}/${kanji.length}; not: ${no.map((w) => w.kanji + ' ' + w.sentence).join(' | ')}`,
    )
    expect(no.length / kanji.length).toBeLessThan(0.4)
  })
})
