import { describe, expect, it } from 'vitest'
import { cleanSettings } from './stats'
import { DEFAULT_SETTINGS } from './stats-types'
import { FREQ_STEPS, freqStep } from './cards'

describe('view settings', () => {
  it('old settings get defaults, bad values fall back', () => {
    const old = { goalUnit: 'min', goal: 5, sentence: 'show', sound: false, updatedAt: 1 }
    expect(cleanSettings(old, DEFAULT_SETTINGS, 10)).toMatchObject({
      libBar: 'stacked',
      kanjiFreq: 'count',
    })
    expect(
      cleanSettings({ ...old, libBar: 'x', kanjiFreq: 'ring' }, DEFAULT_SETTINGS, 10),
    ).toMatchObject({
      libBar: 'stacked',
      kanjiFreq: 'ring',
    })
  })
  it('freqStep is log-stepped 0..5', () => {
    expect([0, 1, 2, 3, 12, 99].map(freqStep)).toEqual([0, 1, 1, 2, 4, FREQ_STEPS.length])
  })
})
