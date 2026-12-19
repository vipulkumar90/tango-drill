// (2) TIME ZONE / CLOCK: day key, 04:00 rollover, streak under many zones, DST, leap day, year end, clock jumps.
import { afterAll, describe, expect, it } from 'vitest'
import { mergeStats, normalizeStats, recordAnswer } from '../lib/stats'
import { emptyBlob, type StatsBlob } from '../lib/stats-types'
import { addDays, dayKey, streakInfo } from '../lib/streak'
import { setTZ } from './harness'

const ZONES = [
  'Asia/Tokyo',
  'America/New_York',
  'Europe/London',
  'UTC',
  'Pacific/Kiritimati', // UTC+14
  'Pacific/Pago_Pago', // UTC-11
  'Australia/Lord_Howe', // 30 minute DST
  'America/Sao_Paulo',
  'Asia/Kolkata', // +5:30
]
const RANGES: [string, string][] = [
  ['2026-03-01', '2026-04-20'], // US/EU/Lord Howe spring-forward + fall-back (southern)
  ['2026-10-01', '2027-01-20'], // fall back, year end
  ['2027-12-20', '2028-03-25'], // year end, leap day 2028-02-29, US spring forward
]
const origTZ = process.env.TZ
afterAll(() => setTZ(origTZ ?? 'UTC'))

/** Wall-clock answers per local calendar day D: 21:00 D, 00:30 D+1, 03:59 D+1 (all belong to D), 04:00 D+1 (belongs to D+1). */
function wallClockBlob(from: string, to: string) {
  let b: StatsBlob = emptyBlob()
  const expect_: Record<string, number> = {}
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const [y, m, d] = k.split('-').map(Number) as [number, number, number]
    const nxt = addDays(k, 1)
    const [y2, m2, d2] = nxt.split('-').map(Number) as [number, number, number]
    const stamps: [Date, string][] = [
      [new Date(y, m - 1, d, 21, 0), k],
      [new Date(y2, m2 - 1, d2, 0, 30), k],
      [new Date(y2, m2 - 1, d2, 3, 59), k],
      [new Date(y2, m2 - 1, d2, 4, 0), nxt],
    ]
    for (const [t, key] of stamps) {
      b = recordAnswer(b, true, t)
      expect_[key] = (expect_[key] ?? 0) + 1
    }
  }
  return { b, expected: expect_ }
}

describe('time zones, DST, rollover', () => {
  const results: string[] = []
  for (const tz of ZONES)
    for (const [from, to] of RANGES)
      it(`${tz} ${from}..${to}: day keys exact, streak = consecutive days`, () => {
        setTZ(tz)
        expect(new Date(2026, 5, 1, 12).getTimezoneOffset()).toBe(
          new Date(new Date(2026, 5, 1, 12).toISOString()).getTimezoneOffset(),
        )
        const { b, expected } = wallClockBlob(from, to)
        // skip the first day's leading edge: keys must match except the boundary day (to+1 holds only the 04:00 stamp)
        for (const [k, n] of Object.entries(expected)) {
          if (k < from || k > addDays(to, 1)) continue
          expect(b.daily[k]?.n, `${tz} ${k}`).toBe(n)
        }
        expect(Object.keys(b.daily).sort()).toEqual(Object.keys(expected).sort())
        const goal10: StatsBlob = { ...b, settings: { ...b.settings, goal: 3 } } // 3 reviews met every day
        const info = streakInfo(goal10, addDays(to, 1))
        const days = Object.keys(expected).length
        // `to+1` has only 1 answer from the 04:00 stamp -> not met; streak alive from `to`
        expect(info.streak).toBe(days - 1)
        expect(info.freezes).toBeLessThanOrEqual(2)
        expect(info.spent).toEqual([])
        results.push(`${tz} ${from}: streak=${info.streak}`)
      })
  it('04:00 rollover boundary is the same in every zone', () => {
    for (const tz of ZONES) {
      setTZ(tz)
      expect(dayKey(new Date(2026, 6, 10, 3, 59, 59, 999))).toBe('2026-07-09')
      expect(dayKey(new Date(2026, 6, 10, 4, 0, 0, 0))).toBe('2026-07-10')
      expect(dayKey(new Date(2026, 0, 1, 0, 0))).toBe('2025-12-31') // year end
      expect(dayKey(new Date(2028, 2, 1, 1, 0))).toBe('2028-02-29') // leap day
      expect(dayKey(new Date(2027, 2, 1, 1, 0))).toBe('2027-02-28')
    }
  })
  it('DST days never produce a skipped or doubled key (NY 2026-03-08 and 2026-11-01)', () => {
    setTZ('America/New_York')
    for (const [start, end] of [
      ['2026-03-06', '2026-03-11'],
      ['2026-10-30', '2026-11-04'],
    ] as const) {
      const seen: string[] = []
      for (
        let t = new Date(start + 'T05:00:00Z').getTime();
        t < Date.parse(end + 'T05:00:00Z');
        t += 3600_000
      )
        seen.push(dayKey(t))
      const uniq = [...new Set(seen)]
      expect(uniq.length).toBeGreaterThanOrEqual(5) // consecutive keys, no gaps
      for (let i = 1; i < uniq.length; i++) expect(addDays(uniq[i - 1]!, 1)).toBe(uniq[i])
    }
  })
  it('same wall-clock answers -> identical streak output in every zone', () => {
    const outs = new Set<string>()
    for (const tz of ZONES) {
      setTZ(tz)
      const { b } = wallClockBlob('2027-12-20', '2028-03-10')
      const i = streakInfo({ ...b, settings: { ...b.settings, goal: 3 } }, '2028-03-11')
      outs.add(JSON.stringify([i.streak, i.best, i.freezes, i.done.length]))
    }
    expect(outs.size).toBe(1)
  })
  it('Pacific/Apia skipped 2011-12-30: report whether the streak walk survives a calendar day that never existed', () => {
    setTZ('Pacific/Apia')
    let b = emptyBlob()
    b.settings.goal = 1
    for (const [y, m, d] of [
      [2011, 12, 28],
      [2011, 12, 29],
      [2011, 12, 31],
      [2012, 1, 1],
    ] as const)
      b = recordAnswer(b, true, new Date(y, m - 1, d, 12))
    const i = streakInfo(b, '2012-01-01')
    console.log(
      `[clock] Apia skipped day: streak=${i.streak} (4 real consecutive days), freezes=${i.freezes}, spent=${i.spent}`,
    )
    expect(i.streak).toBeGreaterThan(0)
  })
})

describe('device clock jumps', () => {
  it('backwards jump: no throw, late answers land on earlier day keys, streak does not exceed real days', () => {
    setTZ('Asia/Tokyo')
    let b = emptyBlob()
    b.settings.goal = 1
    for (let d = 1; d <= 10; d++) b = recordAnswer(b, true, new Date(2026, 4, d, 21))
    b = recordAnswer(b, true, new Date(2026, 4, 5, 21)) // clock set back 5 days
    b = recordAnswer(b, true, new Date(2026, 4, 11, 21)) // restored
    const i = streakInfo(b, '2026-05-11')
    expect(i.streak).toBe(11)
    expect(b.daily['2026-05-05']!.n).toBe(2)
  })
  it('backwards jump can fill a missed day (known trusted-client limitation, documented)', () => {
    setTZ('Asia/Tokyo')
    let b = emptyBlob()
    b.settings.goal = 1
    for (const d of [1, 2, 4, 5]) b = recordAnswer(b, true, new Date(2026, 4, d, 21))
    expect(streakInfo(b, '2026-05-05').streak).toBe(2) // day 3 missed, 0 freezes: broke
    b = recordAnswer(b, true, new Date(2026, 4, 3, 21)) // user sets clock back to day 3
    expect(streakInfo(b, '2026-05-05').streak).toBe(5)
  })
  it('forward jump of a year: future keys ignored by streak; far-future clock stays fast', () => {
    setTZ('Asia/Tokyo')
    let b = emptyBlob()
    b.settings.goal = 1
    for (let d = 1; d <= 5; d++) b = recordAnswer(b, true, new Date(2026, 4, d, 21))
    b = recordAnswer(b, true, new Date(2027, 4, 5, 21))
    expect(streakInfo(b, '2026-05-06').streak).toBe(5)
    const t = performance.now()
    streakInfo(b, '5000-01-01') // clock far in the future: walk is O(days) with a Date per day
    const ms = performance.now() - t
    console.log(`[clock] streakInfo with today=5000-01-01 took ${ms.toFixed(0)} ms`)
    expect(ms).toBeLessThan(3000)
  })
  it('BUG-9 fixed: a future-dated key is dropped by normalizeStats (and stays dropped through merge)', () => {
    setTZ('Asia/Tokyo')
    let b = emptyBlob()
    b = recordAnswer(b, true, new Date(2030, 0, 1, 12)) // clock was set years ahead once
    const n = mergeStats(normalizeStats(JSON.parse(JSON.stringify(b))), emptyBlob())
    expect(Object.keys(n.daily)).toEqual([])
  })
  it('midnight-spanning session: answers around 04:00 split correctly and seconds are capped at 30 per gap', () => {
    setTZ('Asia/Tokyo')
    let b = emptyBlob()
    let last = new Date(2026, 4, 5, 3, 59, 30).getTime()
    for (let i = 0; i < 4; i++) {
      const t = new Date(2026, 4, 5, 3, 59, 30 + i * 20).getTime()
      b = recordAnswer(b, true, t, last)
      last = t
    }
    expect(b.daily['2026-05-04']!.n + b.daily['2026-05-05']!.n).toBe(4)
    for (const d of Object.values(b.daily)) expect(d.s).toBeLessThanOrEqual(80)
    // an answer after a 3 hour gap adds at most 30 s
    b = recordAnswer(b, true, new Date(2026, 4, 5, 12).getTime(), last)
    expect(b.daily['2026-05-05']!.s).toBeLessThanOrEqual(30 + 80)
  })
})
