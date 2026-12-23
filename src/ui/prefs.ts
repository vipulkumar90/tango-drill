import { useSyncExternalStore } from 'react'
import { loadPref, savePref } from '../lib/storage'

export type Lang = 'en' | 'ja'
export type Theme = 'light' | 'dark'
/** ink = Paper (light) and Glow (dark); plain = the normal look. */
export type Look = 'ink' | 'plain'

/** The phone's status bar follows the chosen style, not the system setting. */
function paintBar() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (bg)
    document
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((m) => m.setAttribute('content', bg))
}

function makeStore<T extends string>(
  name: 'theme' | 'lang' | 'look',
  read: (stored: string | null) => T,
  apply: (v: T) => void,
) {
  let value = read(loadPref(name))
  apply(value)
  const subs = new Set<() => void>()
  return {
    subscribe: (cb: () => void) => {
      subs.add(cb)
      return () => void subs.delete(cb)
    },
    get: () => value,
    set: (v: T) => {
      value = v
      savePref(name, v)
      apply(v)
      subs.forEach((f) => f())
    },
  }
}

const langStore = makeStore<Lang>(
  'lang',
  (s) => (s === 'ja' ? 'ja' : 'en'),
  (v) => void (document.documentElement.lang = v),
)
const themeStore = makeStore<Theme>(
  'theme',
  (s) =>
    s === 'light' || s === 'dark'
      ? s
      : matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light',
  (v) => {
    document.documentElement.dataset.theme = v
    paintBar()
  },
)

const lookStore = makeStore<Look>(
  'look',
  (s) => (s === 'plain' ? 'plain' : 'ink'),
  (v) => {
    document.documentElement.dataset.look = v
    paintBar()
  },
)

export const useLook = () =>
  [useSyncExternalStore(lookStore.subscribe, lookStore.get), lookStore.set] as const
export const useLang = () =>
  [useSyncExternalStore(langStore.subscribe, langStore.get), langStore.set] as const
export const useTheme = () =>
  [useSyncExternalStore(themeStore.subscribe, themeStore.get), themeStore.set] as const
