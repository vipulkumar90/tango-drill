import { describe, expect, it } from 'vitest'
import { en, ja, translate } from './i18n'

describe('i18n', () => {
  it('every EN key has a JA translation with the same placeholders', () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join()
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(ja[k], k).toBeTruthy()
      expect(ph(ja[k]), k).toBe(ph(en[k]))
    }
    expect(Object.keys(ja).length).toBe(Object.keys(en).length)
  })
  it('fills placeholders', () => {
    expect(translate('en', 'drill.round', { n: 3 })).toBe('Round 3')
  })
})
