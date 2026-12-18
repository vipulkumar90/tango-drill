import { beforeEach, describe, expect, it } from 'vitest'
import { canOfferMigration, clearSession, initUser } from './account'
import { loadProgress, saveLib, saveProgress, saveQueue, setStorageUser } from './storage'
import { applyAnswer, newState } from './session'
import type { Me } from './api'

const admin: Me = { id: 'a1', name: 'Boss', role: 'admin' }
const user: Me = { id: 'u1', name: 'Kid', role: 'user' }
const w = { id: '猫|ねこ', kanji: '猫', reading: 'ねこ', meaning: 'cat', sentence: '' }
const prog = () => ({
  [w.id]: applyAnswer(newState(w, '2026-01-01T00:00:00.000Z'), true, '2026-01-02T00:00:00.000Z'),
})

beforeEach(() => {
  localStorage.clear()
  setStorageUser(null)
})

describe('per-user storage', () => {
  it('keeps progress under td-progress-<id>, separate per user', () => {
    initUser(user)
    saveProgress(prog())
    expect(localStorage.getItem('td-progress-u1')).not.toBeNull()
    initUser({ ...user, id: 'u2' })
    expect(loadProgress()).toEqual({})
  })
  it('logout clears that user caches and the library, leaves others', () => {
    initUser(user)
    saveProgress(prog())
    saveQueue({ order: ['x'], round: 1, unlocked: 1 })
    saveLib({ version: 1, words: [w] })
    localStorage.setItem('td-progress-u2', '{}')
    localStorage.setItem('td-session', '{}')
    localStorage.setItem('td-dest-book', 'B')
    clearSession(user)
    expect(localStorage.getItem('td-session')).toBeNull()
    expect(localStorage.getItem('td-dest-book')).toBeNull()
    expect(localStorage.getItem('td-progress-u1')).toBeNull()
    expect(localStorage.getItem('td-queue-u1')).toBeNull()
    expect(localStorage.getItem('td-lib')).toBeNull()
    expect(localStorage.getItem('td-progress-u2')).toBe('{}')
  })
  it('legacy progress migrates into the admin profile only', () => {
    saveProgress(prog()) // no user set: the bare pre-account key
    initUser(user)
    expect(loadProgress()).toEqual({})
    expect(localStorage.getItem('td-progress')).not.toBeNull()
    initUser(admin)
    expect(Object.keys(loadProgress())).toEqual([w.id])
    expect(localStorage.getItem('td-progress')).toBeNull()
  })
  it('offers the deck upload only to an admin with an empty server library', () => {
    expect(canOfferMigration('admin', 0, 5)).toBe(true)
    expect(canOfferMigration('admin', 3, 5)).toBe(false)
    expect(canOfferMigration('user', 0, 5)).toBe(false)
    expect(canOfferMigration('admin', 0, 0)).toBe(false)
  })
})
