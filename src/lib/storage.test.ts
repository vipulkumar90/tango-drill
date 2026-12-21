import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  exportCsv,
  loadDeck,
  loadProgress,
  loadQueue,
  loadSession,
  saveSession,
  resetProgress,
  saveDeck,
  saveProgress,
  saveQueue,
} from './storage'
import { parseDeck } from './parse'
import { applyAnswer, buildProgress, newState } from './session'
import type { Word } from './types'

const w: Word = {
  id: '猫|ねこ',
  kanji: '猫',
  reading: 'ねこ',
  meaning: 'cat, kitty',
  sentence: '猫が"好き"',
}

beforeEach(() => localStorage.clear())

describe('storage', () => {
  it('round trips deck, progress, queue', () => {
    const p = buildProgress([w], {}, '2026-01-01T00:00:00.000Z')
    p[w.id]! = applyAnswer(
      newState(w, '2026-01-01T00:00:00.000Z'),
      true,
      '2026-01-01T00:00:00.000Z',
    )
    expect(saveDeck([w])).toBe(true)
    expect(saveProgress(p)).toBe(true)
    expect(saveQueue({ last: 'a', day: '2026-01-01', extra: 10 })).toBe(true)
    expect(loadDeck()).toEqual([w])
    expect(loadProgress()).toEqual(p)
    expect(loadQueue()).toEqual({ last: 'a', day: '2026-01-01', extra: 10 })
    // a queue saved by the old round-based drill starts fresh
    localStorage.setItem('td-queue', JSON.stringify({ order: ['a'], round: 2, unlocked: 10 }))
    expect(loadQueue()).toEqual({})
  })
  it('corrupt or wrong-shape data returns defaults', () => {
    for (const k of ['td-deck', 'td-progress', 'td-queue']) localStorage.setItem(k, '{nope')
    expect(loadDeck()).toEqual([])
    expect(loadProgress()).toEqual({})
    expect(loadQueue()).toEqual({})
    localStorage.setItem('td-deck', '[1,{"id":"x"}]')
    localStorage.setItem('td-progress', '{"x":{"id":"y"}}')
    expect(loadDeck()).toEqual([])
    expect(loadProgress()).toEqual({})
  })
  it('session cache carries mustChangePin only when true', () => {
    saveSession({ id: 'u', name: 'N', role: 'user' })
    expect(loadSession()).toEqual({ id: 'u', name: 'N', role: 'user' })
    saveSession({ id: 'u', name: 'N', role: 'user', mustChangePin: true })
    expect(loadSession()?.mustChangePin).toBe(true)
  })
  it('quota error returns false and does not throw', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(saveProgress({})).toBe(false)
    spy.mockRestore()
  })
  it('resetProgress clears progress and queue only', () => {
    saveDeck([w])
    saveProgress({})
    saveQueue({ last: 'a' })
    resetProgress()
    expect(localStorage.getItem('td-progress')).toBeNull()
    expect(localStorage.getItem('td-queue')).toBeNull()
    expect(loadDeck()).toHaveLength(1)
  })
  it('exportCsv quotes per RFC4180', () => {
    expect(exportCsv([w])).toBe(
      'kanji,hiragana,english,sentence,level,book,chapter,tags\r\n猫,ねこ,"cat, kitty","猫が""好き""",,,,',
    )
  })
  it('exportCsv writes path and tags, and import reads them back', () => {
    const x = { ...w, path: 'N3/Book 1/Unit 2/Chap 3', tags: ['n3', 'food'] }
    const out = parseDeck(exportCsv([x]))
    expect(out.errors).toEqual([])
    expect(out.words[0]).toMatchObject({ path: x.path, tags: x.tags })
  })
})

describe('sync marker', () => {
  it('is per user and cleared on logout and reset', async () => {
    const s = await import('./storage')
    s.setStorageUser('u1')
    s.saveSyncMark('2026-01-01')
    expect(s.loadSyncMark()).toBe('2026-01-01')
    s.setStorageUser('u2')
    expect(s.loadSyncMark()).toBe('')
    s.clearUserData('u1')
    s.setStorageUser('u1')
    expect(s.loadSyncMark()).toBe('')
    s.setStorageUser(null)
  })
})

describe('stats blob storage (P9)', () => {
  it('missing, damaged and server-default data load as a valid blob; round trip keeps data', async () => {
    const { loadStats, saveStats } = await import('./storage')
    const { blobOf } = await import('./testkit')
    localStorage.clear()
    expect(loadStats().daily).toEqual({})
    localStorage.setItem('td-stats', '{nope')
    expect(loadStats().v).toBe(1)
    localStorage.setItem('td-stats', JSON.stringify({ v: 1, daily: {}, settings: null }))
    expect(loadStats().settings.goal).toBe(10)
    const b = blobOf({ '2026-01-01': [3, 2, 9] })
    saveStats(b)
    expect(loadStats()).toEqual(b)
  })
  it('progress saved before P9 (no d / dl fields) still loads', async () => {
    const { loadProgress } = await import('./storage')
    const old = {
      id: 'a|b',
      furigana: false,
      streak: 3,
      box: 5,
      dueAt: 'x',
      seen: 9,
      correct: 8,
      miss: 1,
      lastAt: 'y',
    }
    localStorage.setItem('td-progress', JSON.stringify({ 'a|b': old }))
    expect(loadProgress()['a|b']).toEqual(old)
  })
})
