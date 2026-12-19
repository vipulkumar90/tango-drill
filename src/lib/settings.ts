import type { Settings, StatsBlob } from './stats-types'
import { cleanSettings } from './stats'

/** Pure settings update: validates, then stamps updatedAt so the newer device wins on merge. */
export const withSettings = (
  blob: StatsBlob,
  patch: Partial<Omit<Settings, 'updatedAt'>>,
  nowMs: number,
): StatsBlob => ({
  ...blob,
  settings: cleanSettings({ ...blob.settings, ...patch, updatedAt: nowMs }, blob.settings, nowMs),
})
