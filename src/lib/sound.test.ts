import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { playSound } from './sound'

const play = vi.fn(() => Promise.resolve())
const made: { src: string; volume: number }[] = []
beforeEach(() => {
  play.mockClear()
  made.length = 0
  vi.stubGlobal(
    'Audio',
    class {
      volume = 1
      currentTime = 0
      play = play
      constructor(public src: string) {
        made.push(this)
      }
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

it('does nothing when disabled', () => {
  playSound('stamp', false)
  expect(made).toHaveLength(0)
  expect(play).not.toHaveBeenCalled()
})

it('plays quietly, lazily, and reuses the element', () => {
  playSound('level', true)
  playSound('level', true)
  expect(made).toHaveLength(1)
  expect(made[0]?.volume).toBe(0.3)
  expect(made[0]?.src).toContain('sounds/level.mp3')
  expect(play).toHaveBeenCalledTimes(2)
})

it('never throws when audio is unavailable or rejects', () => {
  play.mockImplementationOnce(() => Promise.reject(new Error('blocked')))
  expect(() => playSound('correct', true)).not.toThrow()
  vi.stubGlobal('Audio', undefined)
  expect(() => playSound('wrong', true)).not.toThrow()
})
