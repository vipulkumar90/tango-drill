import { describe, expect, it } from 'vitest'
import { parseStats } from './stats'

describe('view settings (worker)', () => {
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
})
