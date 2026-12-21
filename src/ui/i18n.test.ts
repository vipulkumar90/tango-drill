import { describe, expect, it } from 'vitest'
import { en, ja, translate } from './i18n'

describe('i18n', () => {
  it('every EN key has a JA translation with the same placeholders', () => {
    const ph = (s: string) =>
      (s.replace(/\{(\w+)\|[^}]*\}/g, '{$1}').match(/\{\w+\}/g) ?? [])
        .filter((x, i, a) => a.indexOf(x) === i)
        .sort()
        .join()
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(ja[k], k).toBeTruthy()
      expect(ph(ja[k]), k).toBe(ph(en[k]))
    }
    expect(Object.keys(ja).length).toBe(Object.keys(en).length)
  })
  it('picks the singular form when n is 1', () => {
    expect(translate('en', 'deck.summary', { ok: 1, bad: 1 })).toBe('1 word ready, 1 row rejected')
    expect(translate('en', 'deck.summary', { ok: 2, bad: 0 })).toBe(
      '2 words ready, 0 rows rejected',
    )
    expect(translate('en', 'lib.scopeSome', { n: 1, c: 1 })).toBe(
      'Drilling 1 word from 1 ticked item.',
    )
    expect(translate('ja', 'deck.summary', { ok: 1, bad: 1 })).toBe('1語を読み込み、1行を除外')
  })
  it('plural helper covers verbs and nouns (EN only)', () => {
    expect(translate('en', 'insight.due', { n: 1 })).toMatch(/^1 word is due\./)
    expect(translate('en', 'insight.due', { n: 3 })).toMatch(/^3 words are due\./)
    expect(translate('en', 'insight.leech', { n: 1 })).toMatch(/^1 word keeps slipping/)
    expect(translate('en', 'insight.tomorrow', { n: 1 })).toMatch(/1 review due/)
  })
  it('fills placeholders', () => {
    expect(translate('en', 'drill.counts', { n: 3, l: 1, d: 2 })).toBe('New 3 · Learning 1 · Due 2')
  })
})
