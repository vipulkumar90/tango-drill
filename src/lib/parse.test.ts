import { describe, expect, it } from 'vitest'
import { parseDeck, toCsv } from './parse'

const row = ['雰囲気', 'ふんいき', 'atmosphere', '良い雰囲気だ。']

describe('parseDeck', () => {
  it('tsv', () => {
    const r = parseDeck(row.join('\t') + '\n食べる\tたべる\tto eat\t')
    expect(r.errors).toEqual([])
    expect(r.words).toHaveLength(2)
    expect(r.words[0]).toEqual({
      id: '雰囲気|ふんいき',
      kanji: '雰囲気',
      reading: 'ふんいき',
      meaning: 'atmosphere',
      sentence: '良い雰囲気だ。',
    })
    expect(r.words[1]!.sentence).toBe('')
  })
  it('csv with quoted commas, quotes and BOM', () => {
    const r = parseDeck('\uFEFF"雰囲気","ふんいき","mood, ""vibe""","a, b"\r\n')
    expect(r.words[0]!.meaning).toBe('mood, "vibe"')
    expect(r.words[0]!.sentence).toBe('a, b')
  })
  it('pipe', () => {
    expect(parseDeck('食べる | たべる | to eat | 食べます').words[0]!.reading).toBe('たべる')
  })
  it('markdown table, header and separator stripped', () => {
    const r = parseDeck(
      '| Kanji | Hiragana | English | Sentence |\n|---|---|---|---|\n| 食べる | たべる | to eat | x |\n| 飲む | のむ | to drink | y |',
    )
    expect(r.errors).toEqual([])
    expect(r.words.map((w) => w.kanji)).toEqual(['食べる', '飲む'])
  })
  it('header row, code fences, numbering', () => {
    const r = parseDeck(
      '```csv\nkanji,hiragana,english,sentence\n1. 食べる,たべる,to eat,x\n2) 飲む,のむ,to drink,y\n```',
    )
    expect(r.errors).toEqual([])
    expect(r.words.map((w) => w.kanji)).toEqual(['食べる', '飲む'])
  })
  it('errors carry line, raw, reason', () => {
    const r = parseDeck('a,b\n,ふ,x\n猫,ねこ,\n犬,dog,dog\n犬,いぬ,dog')
    expect(r.errors.map((e) => e.line)).toEqual([1, 2, 3, 4])
    expect(r.errors[0]!.raw).toBe('a,b')
    expect(r.errors.every((e) => e.reason)).toBe(true)
    expect(r.words).toHaveLength(1)
  })
  it('katakana reading becomes hiragana; kana-only kanji kept', () => {
    const r = parseDeck('食べる,タベル,to eat\nありがとう,ありがとう,thanks')
    expect(r.words[0]!.reading).toBe('たべる')
    expect(r.words[1]!.id).toBe('ありがとう|ありがとう')
  })
  it('dupes skipped silently', () => {
    const r = parseDeck('猫,ねこ,cat\n猫,ねこ,kitty')
    expect(r.words).toHaveLength(1)
    expect(r.words[0]!.meaning).toBe('cat')
    expect(r.errors).toEqual([])
  })
  it('csv export round-trips', () => {
    const w = parseDeck('雰囲気,ふんいき,"mood, ""x""","s"').words
    expect(parseDeck(toCsv(w)).words).toEqual(w)
  })
})

describe('parseDeck mixed delimiters', () => {
  it('accepts a later line that uses a different delimiter than the first', () => {
    const r = parseDeck('猫\tねこ\tcat\t\n犬|いぬ|dog|\n鳥,とり,bird')
    expect(r.errors).toEqual([])
    expect(r.words.map((x) => x.kanji)).toEqual(['猫', '犬', '鳥'])
  })
  it('still rejects a line that has no usable delimiter, with a stable reason code', () => {
    const r = parseDeck('猫\tねこ\tcat\nbroken line')
    expect(r.errors[0]!.reason).toBe('fewer than 3 columns')
  })
})

describe('first row and delimiter', () => {
  const words = (text: string) => parseDeck(text).words.map((w) => [w.kanji, w.reading, w.meaning])
  it.each([
    ['読書\tどくしょ\treading', ['読書', 'どくしょ', 'reading']],
    ['意味\tいみ\tmeaning', ['意味', 'いみ', 'meaning']],
    ['漢字,かんじ,kanji', ['漢字', 'かんじ', 'kanji']],
    ['単語,たんご,word', ['単語', 'たんご', 'word']],
    ['本,ほん,book', ['本', 'ほん', 'book']],
    ['読み\tよみ\treading', ['読み', 'よみ', 'reading']],
  ])('keeps a first word whose text looks like a header: %s', (text, word) => {
    expect(words(text)).toEqual([word])
  })
  it.each([
    'kanji\thiragana\tenglish\tsentence',
    '漢字\tひらがな\t意味\t例文',
    '単語\t読み方\t意味',
    '漢字\tふりがな\t意味',
    '漢字\tかな\t意味',
    '漢字\tヨミガナ\t意味',
    'Kanji (word)\tHiragana reading\tEnglish meaning',
  ])('still skips a header: %s', (head) => {
    expect(words(head + '\n猫\tねこ\tcat')).toEqual([['猫', 'ねこ', 'cat']])
  })
  it('a pipe or tab inside a sentence does not change the delimiter; exports survive the round trip', () => {
    expect(words('猫,ねこ,cat,あ|い|う')).toEqual([['猫', 'ねこ', 'cat']])
    const w = { id: '猫|ねこ', kanji: '猫', reading: 'ねこ', meaning: 'cat', sentence: 'あ|い|う' }
    expect(parseDeck(toCsv([w])).words).toEqual([w])
    expect(words('猫|ねこ|cat, kitty, feline')).toEqual([['猫', 'ねこ', 'cat, kitty, feline']])
  })
})
