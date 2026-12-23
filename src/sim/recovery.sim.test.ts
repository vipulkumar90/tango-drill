import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** Runs public/theme-init.js in a fake page and returns what a failing file does to it. */
function page(store: Map<string, string>, onLine = true) {
  let onError: (e: unknown) => void = () => {}
  const waits: number[] = []
  let reloads = 0
  new Function(
    'localStorage',
    'document',
    'matchMedia',
    'addEventListener',
    'navigator',
    'sessionStorage',
    'setTimeout',
    'location',
    readFileSync('public/theme-init.js', 'utf8'),
  )(
    { getItem: () => null },
    { documentElement: { dataset: {} } },
    () => ({ matches: false }),
    (type: string, f: typeof onError, capture: boolean) => {
      if (type === 'error' && capture) onError = f
    },
    { onLine },
    {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
    (f: () => void, ms: number) => (waits.push(ms), f()),
    { reload: () => reloads++ },
  )
  return { fail: (t: object) => onError({ target: t }), waits, reloads: () => reloads }
}
const missing = { src: 'https://x/assets/index-abc.js' }

describe('a build file is missing right after a deploy', () => {
  it('reloads with growing pauses, about a minute in all, then gives up', () => {
    const store = new Map<string, string>()
    const waits = Array.from({ length: 6 }, () => {
      const p = page(store)
      p.fail(missing)
      return p.waits[0]
    })
    expect(waits).toEqual([3000, 10000, 20000, 30000, undefined, undefined])
  })
  it('ignores other files, normal errors and being offline', () => {
    const p = page(new Map())
    p.fail({ src: 'https://x/beasts/fox.webp' })
    p.fail({})
    expect(p.reloads()).toBe(0)
    const off = page(new Map(), false)
    off.fail(missing)
    expect(off.reloads()).toBe(0)
  })
})
