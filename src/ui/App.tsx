import { useEffect, useMemo, useState } from 'react'
import { loadDict } from '../lib/similar'
import type { Progress, Word } from '../lib/types'
import type { Snapshot } from '../lib/backup'
import { buildProgress, emptyQueue } from '../lib/session'
import {
  loadDeck,
  loadGone,
  loadProgress,
  loadScope,
  resetProgress,
  saveDeck,
  saveGone,
  saveProgress,
  saveQueue,
  saveScope,
} from '../lib/storage'
import { inScope } from '../lib/tree'
import { Deck } from './Deck'
import { Drill } from './Drill'
import { Words } from './Words'
import { Library } from './Library'
import { Sync } from './Sync'
import { useSync } from './useSync'
import { useT } from './i18n'
import { useLang, useTheme } from './prefs'

type Screen = 'drill' | 'library' | 'words' | 'deck'
const NAV: Screen[] = ['drill', 'library', 'words', 'deck']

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

  // the look-alike dictionary loads lazily; Drill waits for it (or its failure) so no question is built without it
  const [dictReady, setDictReady] = useState(false)
  useEffect(() => {
    loadDict()
      .catch(() => {})
      .finally(() => setDictReady(true))
  }, [])
  const [gone, setGone] = useState<Record<string, string>>(loadGone)
  const [scope, setScope] = useState<string[]>(loadScope)

  /** Every deck change goes through here: tombstones for removed words, progress rebuilt, scope pruned. */
  const commit = (next: Word[]) => {
    const now = new Date().toISOString()
    const ids = new Set(next.map((w) => w.id))
    const g = { ...gone }
    for (const w of deck) if (!ids.has(w.id)) g[w.id] = now
    for (const id of ids) delete g[id]
    const p = buildProgress(next, progress, now)
    const sc = scope.filter((e) => next.some((w) => inScope(w, [e])))
    saveDeck(next)
    saveGone(g)
    saveProgress(p)
    setGone(g)
    setDeckRaw(next)
    setProgress(p)
    if (sc.length !== scope.length) changeScope(sc)
    else setEpoch((e) => e + 1)
  }
  const setDeck = (w: Word[]) => {
    commit(w)
    setScreen('drill')
  }
  const changeScope = (s: string[]) => {
    setScope(s)
    saveScope(s)
    saveQueue(emptyQueue()) // the unlock batches restart for the new range
    setEpoch((e) => e + 1)
  }
  // Drill reports only the words in its range; merge into the full progress and persist here
  const updateProgress = (part: Progress) => {
    const full = { ...progress, ...part }
    setProgress(full)
    saveProgress(full)
  }
  const scopedDeck = useMemo(() => deck.filter((w) => inScope(w, scope)), [deck, scope])
  const scopedProgress = useMemo(
    () => buildProgress(scopedDeck, progress, new Date().toISOString()),
    [scopedDeck, progress],
  )
  // merged data from sync or a restored backup: persist, and remount Drill only if something changed
  const applyMerged = (m: Snapshot) => {
    const p = buildProgress(m.deck, m.progress, new Date().toISOString())
    saveDeck(m.deck)
    saveProgress(p)
    saveGone(m.gone ?? {})
    setGone(m.gone ?? {})
    setDeckRaw(m.deck)
    setProgress(p)
    setEpoch((e) => e + 1)
  }
  const snap = { deck, progress, ...(Object.keys(gone).length > 0 && { gone }) }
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
          <>
            {scope.length > 0 && (
              <p className="scope-note muted">
                {t('drill.scope', { n: scopedDeck.length })}{' '}
                <button className="linklike" onClick={() => setScreen('library')}>
                  {t('drill.change')}
                </button>
              </p>
            )}
            {dictReady && (
              <Drill
                key={epoch}
                deck={scopedDeck}
                progress={scopedProgress}
                setProgress={updateProgress}
                onDeck={() => setScreen('deck')}
              />
            )}
          </>
        )}
        {screen === 'library' && (
          <Library
            deck={deck}
            progress={progress}
            scope={scope}
            onScope={changeScope}
            onChange={commit}
            onStart={() => setScreen('drill')}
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
      <footer className="credits muted small">
        <a href="https://www.edrdg.org/jmdict/j_jmdict.html" rel="noopener">
          JMdict
        </a>
        {' · '}
        <a href="https://kanjivg.tagaini.net/" rel="noopener">
          KanjiVG
        </a>
        {' · '}
        <a href="https://github.com/mifunetoshiro/kanjium" rel="noopener">
          kanjium
        </a>
        {' · '}
        {t('credit.line')}
      </footer>
    </div>
  )
}
