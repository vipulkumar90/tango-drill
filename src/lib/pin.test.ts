import { describe, expect, it } from 'vitest'
import { pinChecks, pinOk } from './pin'

describe('pin hints', () => {
  it('accepts a passphrase with dashes', () =>
    expect(pinOk(pinChecks('maple-train-ocean', 'ABCDEFGHJK'))).toBe(true))
  it('flags short, digit-only, few distinct, bad chars and same-as-current', () => {
    expect(pinChecks('abc', 'x').length).toBe(false)
    expect(pinChecks('abcdefghi', 'x').length).toBe(false) // 9 < 10
    expect(pinChecks('straßenbahn', 'x').chars).toBe(false) // ß is never folded to SS
    expect(pinChecks('12345678', 'x').notShortDigits).toBe(false)
    expect(pinChecks('aaaaaaaabb', 'x').distinct).toBe(false)
    expect(pinChecks('abcdefgh1', 'x').noRun).toBe(false)
    expect(pinChecks('maple_train', 'x').chars).toBe(false)
    expect(pinChecks('maple train', 'MAPLE-TRAIN').differs).toBe(false)
  })
})
