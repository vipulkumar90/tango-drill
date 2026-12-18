import type { Me } from './api'
import {
  clearLegacyProgress,
  clearUserData,
  loadProgress,
  saveProgress,
  setStorageUser,
} from './storage'

/** Point storage at this user. Admin only: pre-account progress (bare td-progress) moves into their profile once. */
export function initUser(me: Me): void {
  setStorageUser(null)
  const legacy = me.role === 'admin' ? loadProgress() : {}
  setStorageUser(me.id)
  if (me.role !== 'admin') return
  if (Object.keys(legacy).length && !Object.keys(loadProgress()).length) saveProgress(legacy)
  clearLegacyProgress()
}

/** Logout: drop this user's local progress/queue/scope and the cached library, then un-namespace storage. */
export function clearSession(me: Me): void {
  clearUserData(me.id)
  setStorageUser(null)
}

/** One-time offer: the admin's pre-account deck can seed an empty shared library. */
export function canOfferMigration(
  role: Me['role'],
  serverWords: number,
  legacyWords: number,
): boolean {
  return role === 'admin' && serverWords === 0 && legacyWords > 0
}
