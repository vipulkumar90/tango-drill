import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { loadDict } from '../lib/similar'
import * as api from '../lib/api'
import { clearSession, initUser } from '../lib/account'
import type { Progress, Word } from '../lib/types'
import { buildProgress, emptyQueue } from '../lib/session'
import {
  loadDeck,
  loadLib,
  loadProgress,
  loadScope,
  resetProgress,
  saveLib,
  saveProgress,
  saveQueue,
  saveScope,
} from '../lib/storage'
import { inScope } from '../lib/tree'
import { Deck } from './Deck'
import { Drill } from './Drill'
import { Words } from './Words'
import { Library } from './Library'
import { Admin, AdminOnly, ShrinkConfirm } from './Admin'
import { Login } from './Login'
import { ChangePin } from './ChangePin'
import { useAccount } from './useAccount'
import { mayLogout } from '../lib/sync'
import { useProgressSync } from './useProgressSync'
import { useT } from './i18n'
import { useLang, useTheme } from './prefs'
import './account.css'

// TODO i18n: move to a sync.* key (EN/JA)

export type Screen = 'drill' | 'library' | 'words' | 'deck' | 'admin'
/** Tabs offered per role. UI convenience only: the Worker enforces roles on every request. */
export const navFor = (role: api.Role): Screen[] =>
  role === 'admin' ? ['drill', 'library', 'words', 'deck', 'admin'] : ['drill', 'library', 'words']

// Library gets `readOnly` from another agent; typed optional here so this compiles before and after it lands
const LibraryView = Library as unknown as ComponentType<
  React.ComponentProps<typeof Library> & { readOnly?: boolean }
>

export function App() {
  const t = useT()
  const { session, signIn, signOut, changePin } = useAccount()
  const [changing, setChanging] = useState(false) // voluntary change-PIN screen
  if (session.state === 'loading')
    return (
      <p className="login muted" role="status">
        {t('acct.loading')}
      </p>
    )
  if (session.state === 'out') return <Login onSubmit={signIn} />
  const { me } = session
  // gate: while the PIN is admin-issued nothing else is reachable (the server enforces it too)
  if (me.mustChangePin || changing)
    return (
      <ChangePin
        forced={!!me.mustChangePin}
        onSubmit={async (c, n) => {
          await changePin(c, n)
          setChanging(false)
        }}
        onLogout={() => {
          setChanging(false)
          void signOut().then(() => clearSession(me))
        }}
        onCancel={me.mustChangePin ? undefined : () => setChanging(false)}
      />
    )
  return (
    <Main
      key={me.id}
      me={me}
      offline={session.offline}
      signOut={signOut}
      onChangePin={() => setChanging(true)}
    />
  )
}

export function Main({
  me,
  offline,
  signOut,
  initial,
  onChangePin,
}: {
  me: api.Me
  offline?: boolean
  signOut: () => Promise<void>
  initial?: Screen
  onChangePin?: () => void
}) {
  const t = useT()
  const role = me.role
  const [lang, setLang] = useLang()
  const [theme, setTheme] = useTheme()
  const [lib] = useState(() => {
    initUser(me) // points storage at this user before anything is read
    return loadLib()
  })
  const [deck, setDeckRaw] = useState<Word[]>(lib.words)
  const version = useRef(lib.version)
  const [libLoaded, setLibLoaded] = useState(false)
  const [libErr, setLibErr] = useState('')
  const [progress, setProgress] = useState<Progress>(() =>
    buildProgress(lib.words, loadProgress(), new Date().toISOString()),
  )
  const [screen, setScreen] = useState<Screen>(initial ?? 'drill')
  const [epoch, setEpoch] = useState(0) // remounts Drill after deck/progress changes
  const [legacy] = useState(() => (role === 'admin' ? loadDeck() : []))
  const [migrateNo, setMigrateNo] = useState(false)
  const [shrink, setShrink] = useState<{ next: Word[]; before: Word[]; removed: number } | null>(
    null,
  )

  // the look-alike dictionary loads lazily; Drill waits for it (or its failure) so no question is built without it
  const [dictReady, setDictReady] = useState(false)
  useEffect(() => {
    loadDict()
      .catch(() => {})
      .finally(() => setDictReady(true))
  }, [])
  const [scope, setScope] = useState<string[]>(loadScope)

  const nav = navFor(role)
  const shown: Screen = nav.includes(screen) ? screen : 'drill'

  const changeScope = (s: string[]) => {
    setScope(s)
    saveScope(s)
    saveQueue(emptyQueue()) // the unlock batches restart for the new range
    setEpoch((e) => e + 1)
  }
  // server library -> local state + offline cache; progress is rebuilt from storage so nothing saved is lost
  const applyLib = useCallback((c: api.Library) => {
    version.current = c.version
    saveLib(c)
    setDeckRaw(c.words)
    setProgress(buildProgress(c.words, loadProgress(), new Date().toISOString()))
    setEpoch((e) => e + 1)
  }, [])
  const fetchLib = useCallback(async () => {
    try {
      const c = await api.libraryIfChanged(version.current)
      setLibLoaded(true)
      if (c && c.version !== version.current) applyLib(c)
    } catch {
      /* offline: keep the cached library */
    }
  }, [applyLib])
  useEffect(() => {
    const first = window.setTimeout(() => void fetchLib(), 0)
    const vis = () => document.visibilityState === 'visible' && void fetchLib()
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearTimeout(first)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [fetchLib])

  /** Every library change goes through here (admin only): progress rebuilt, scope pruned, then pushed to the server. */
  const commit = (next: Word[]) => {
    if (role !== 'admin') return // the Worker rejects it anyway
    const p = buildProgress(next, progress, new Date().toISOString())
    const sc = scope.filter((e) => next.some((w) => inScope(w, [e])))
    saveLib({ version: version.current, words: next })
    saveProgress(p)
    setDeckRaw(next)
    setProgress(p)
    if (sc.length !== scope.length) changeScope(sc)
    else setEpoch((e) => e + 1)
    push(next, false, deck)
  }
  /** Send the library; a 409 shrink_needs_confirm asks the admin to type a confirmation first. */
  const push = (next: Word[], confirmShrink: boolean, before: Word[]) => {
    api
      .putLibraryConfirmed(version.current, next, confirmShrink)
      .then((r) => {
        version.current = r.version
        saveLib({ version: r.version, words: next })
        setLibErr('')
      })
      .catch((e: unknown) => {
        if (api.isShrinkNeeded(e)) {
          const keep = new Set(next.map((w) => w.id))
          setShrink({ next, before, removed: before.filter((w) => !keep.has(w.id)).length })
          return
        }
        setLibErr(t('acct.libErr'))
        void api
          .library()
          .then(applyLib)
          .catch(() => {})
      })
  }
  const setDeck = (w: Word[]) => {
    commit(w)
    setScreen('drill')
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
  const sync = useProgressSync(progress, (m) => {
    saveProgress(m)
    setProgress(m)
    setEpoch((e) => e + 1)
  })
  const reset = () => {
    resetProgress()
    saveQueue(emptyQueue())
    setProgress(buildProgress(deck, {}, new Date().toISOString()))
    setEpoch((e) => e + 1)
  }
  const logout = async () => {
    // never wipe an unsynced tail silently; Cancel (default) stays signed in
    if (!(await mayLogout(sync.flush, () => window.confirm(t('acct.lossWarn'))))) return
    await signOut()
    clearSession(me)
  }
  // server library empty or smaller than the old local deck
  const hasLocal = libLoaded && role === 'admin' && legacy.length > deck.length
  const uploadLocal = () => {
    commit(legacy)
    try {
      localStorage.removeItem('td-deck')
    } catch {
      /* ignore */
    }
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
          {nav.map((s) => (
            <button
              key={s}
              className="tab"
              aria-current={shown === s ? 'page' : undefined}
              onClick={() => setScreen(s)}
            >
              {t(`nav.${s}`)}
            </button>
          ))}
        </nav>
        <div className="tools">
          <span className="who">
            {offline && (
              <span className="badge offline" role="status">
                {t('acct.offline')}
              </span>
            )}
            <span className="who-name" title={me.name}>
              {me.name}
            </span>
            <span className={`badge ${role}`}>
              {t(role === 'admin' ? 'acct.role.admin' : 'acct.role.user')}
            </span>
          </span>
          {(sync.unsynced > 0 || sync.state === 'failed') && (
            <span className="unsynced" role="status" title={t('acct.unsynced')} aria-label={t('acct.unsynced')} />
          )}
          <button className="tool" aria-label={t('acct.logout')} onClick={() => void logout()}>
            <span className="tool-long">{t('acct.logout')}</span>
            <svg
              className="tool-ico"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9" />
            </svg>
          </button>
          <button
            className="tool"
            lang={lang === 'en' ? 'ja' : 'en'}
            aria-label={t('lang.switch')}
            onClick={() => setLang(lang === 'en' ? 'ja' : 'en')}
          >
            <span className="tool-long">{t('lang.switch')}</span>
            <span className="tool-short" aria-hidden="true">
              {lang === 'en' ? '日' : 'En'}
            </span>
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
        {libErr && (
          <p className="login-err" role="alert">
            {libErr}
          </p>
        )}
        {hasLocal && !migrateNo && (
          <section className="panel notice" aria-label={t('acct.migrateBtn')}>
            <p>{t('acct.migrate')}</p>
            <div className="row">
              <button className="btn primary" onClick={uploadLocal}>
                {t('acct.migrateBtn')}
              </button>
              <button className="btn" onClick={() => setMigrateNo(true)}>
                {t('acct.migrateNo')}
              </button>
            </div>
          </section>
        )}
        {hasLocal && migrateNo && (
          <p className="muted small">
            {t('acct.localDeck')}{' '}
            <button className="linklike" onClick={uploadLocal}>
              {t('acct.migrateBtn')}
            </button>
          </p>
        )}
        {shrink && (
          <ShrinkConfirm
            removed={shrink.removed}
            total={shrink.before.length}
            onYes={() => {
              push(shrink.next, true, shrink.before)
              setShrink(null)
            }}
            onCancel={() => {
              setShrink(null)
              void api
                .library()
                .then(applyLib)
                .catch(() => {}) // back to the server copy
            }}
          />
        )}
        {shown === 'drill' && (
          <>
            {scope.length > 0 && (
              <p className="scope-note muted">
                {t('drill.scope', { n: scopedDeck.length })}{' '}
                <button className="linklike" onClick={() => setScreen('library')}>
                  {t('drill.change')}
                </button>
              </p>
            )}
            {role !== 'admin' && deck.length === 0 && <p className="muted">{t('acct.emptyLib')}</p>}
            {dictReady && (role === 'admin' || deck.length > 0) && (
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
        {shown === 'library' && (
          <LibraryView
            deck={deck}
            progress={progress}
            scope={scope}
            onScope={changeScope}
            onChange={commit}
            onStart={() => setScreen('drill')}
            readOnly={role !== 'admin'}
          />
        )}
        {shown === 'words' && (
          <Words
            deck={deck}
            progress={progress}
            onReset={reset}
            onChangePin={role === 'admin' ? undefined : onChangePin}
          />
        )}
        {shown === 'deck' && (
          <AdminOnly role={role}>
            <Deck deck={deck} setDeck={setDeck} onDone={() => setScreen('drill')} />
          </AdminOnly>
        )}
        {shown === 'admin' && (
          <Admin
            role={role}
            meId={me.id}
            deck={deck}
            onChange={commit}
            onChangePin={onChangePin}
            getVersion={() => version.current}
            onRestored={() => void fetchLib()}
          />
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
