export type SoundName = 'correct' | 'wrong' | 'stamp' | 'level' | 'unlock'

const cache = new Map<SoundName, HTMLAudioElement>()

/** Play a short UI sound (Kenney CC0 via soundcn). Lazy-loaded on first use; never throws. */
export function playSound(name: SoundName, enabled: boolean): void {
  if (!enabled) return
  try {
    let a = cache.get(name)
    if (!a) {
      a = new Audio(`${import.meta.env.BASE_URL}sounds/${name}.mp3`)
      a.volume = 0.3
      cache.set(name, a)
    }
    a.currentTime = 0
    void a.play()?.catch(() => {})
  } catch {
    /* sound is optional */
  }
}
