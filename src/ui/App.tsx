import { useState } from 'react'
import type { Progress, Word } from '../lib/types'
import type { Snapshot } from '../lib/backup'
import { buildProgress, emptyQueue } from '../lib/session'
import {
  loadDeck,
  loadProgress,
  resetProgress,
  saveDeck,
  saveProgress,
  saveQueue,
} from '../lib/storage'
import { Deck } from './Deck'
import { Drill } from './Drill'
import { Words } from './Words'
import { Sync } from './Sync'
import { useSync } from './useSync'
import { useT } from './i18n'
import { useLang, useTheme } from './prefs'

type Screen = 'drill' | 'words' | 'deck'
const NAV: Screen[] = ['drill', 'words', 'deck']

export function App() {
  const t = useT()
  const [lang, setLang] = useLang()
  const [theme, setTheme] = useTheme()
  const [deck, setDeckRaw] = useState<Word[]>(loadDeck)
  const [progress, setProgress] = useState<Progress>(() =>
    buildProgress(loadDeck(), loadProgress(), new Date().toISOString()),
  )
  const [screen, setScreen] = useState<Screen>(() => (loadDeck().length ? 'drill' : 'deck'))
  const [epoch, setEpoch] = useState(0) // remounts Drill after deck/progress changes

  const setDeck = (w: Word[]) => {
    const p = buildProgress(w, progress, new Date().toISOString())
    setDeckRaw(w)
    setProgress(p)
    saveProgress(p)
    setEpoch((e) => e + 1)
    setScreen('drill')
  }
  // merged data from sync or a restored backup: persist, and remount Drill only if something changed
  const applyMerged = (m: Snapshot) => {
    const p = buildProgress(m.deck, m.progress, new Date().toISOString())
    saveDeck(m.deck)
    saveProgress(p)
    setDeckRaw(m.deck)
    setProgress(p)
    setEpoch((e) => e + 1)
  }
  const snap = { deck, progress }
  const sync = useSync(snap, applyMerged)
  const reset = () => {
    resetProgress()
    saveQueue(emptyQueue())
    setProgress(buildProgress(deck, {}, new Date().toISOString()))
    setEpoch((e) => e + 1)
  }

  return (
    <div className="app">
      <header className="bar">
        <h1 className="brand">
          <span lang="ja" className="jp">
            単語
          </span>{' '}
          Drill
        </h1>
        <nav aria-label={t('nav.label')} className="tabs">
          {NAV.map((s) => (
            <button
              key={s}
              className="tab"
              aria-current={screen === s ? 'page' : undefined}
              onClick={() => setScreen(s)}
            >
              {t(`nav.${s}`)}
            </button>
          ))}
        </nav>
        <div className="tools">
          <button
            className="tool"
            lang={lang === 'en' ? 'ja' : 'en'}
            onClick={() => setLang(lang === 'en' ? 'ja' : 'en')}
          >
            {t('lang.switch')}
          </button>
          <button
            className="tool"
            aria-label={t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')}
            title={t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              {theme === 'dark' ? (
                <>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
                </>
              ) : (
                <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
              )}
            </svg>
          </button>
        </div>
      </header>
      <main className="main">
        {screen === 'drill' && (
          <Drill
            key={epoch}
            deck={deck}
            progress={progress}
            setProgress={setProgress}
            onDeck={() => setScreen('deck')}
          />
        )}
        {screen === 'words' && <Words deck={deck} progress={progress} onReset={reset} />}
        {screen === 'deck' && (
          <>
            <Deck deck={deck} setDeck={setDeck} onDone={() => setScreen('drill')} />
            <Sync sync={sync} snap={snap} onMerge={applyMerged} />
          </>
        )}
      </main>
    </div>
  )
}
