import { describe, expect, it } from 'vitest'
import { cleanSettings } from './stats'
import { DEFAULT_SETTINGS } from './stats-types'
import { parseStats } from '../worker/stats'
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
  it('worker accepts old and new settings, rejects bad ones', () => {
    const base = { goalUnit: 'min', goal: 5, sentence: 'show', sound: false, updatedAt: 1 }
    const blob = (settings: object) => ({
      v: 1,
      daily: {},
      settings,
      freezeUsed: [],
      stamps: {},
      ach: {},
    })
    expect(parseStats(blob(base), 10)).not.toBeNull()
    expect(
      parseStats(blob({ ...base, libBar: 'two', kanjiFreq: 'dots' }), 10)?.settings,
    ).toMatchObject({ libBar: 'two' })
    expect(parseStats(blob({ ...base, libBar: 'two', kanjiFreq: 'nope' }), 10)).toBeNull()
    expect(parseStats(blob({ ...base, libBar: 'two' }), 10)).toBeNull()
  })
  it('freqStep is log-stepped 0..5', () => {
    expect([0, 1, 2, 3, 12, 99].map(freqStep)).toEqual([0, 1, 1, 2, 4, FREQ_STEPS.length])
  })
})
