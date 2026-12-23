import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { settle } from '../lib/me'
import { readAlone, recordAnswer } from '../lib/stats'
import { dayKey, goalNeed } from '../lib/streak'
import { playSound } from '../lib/sound'
import { loadDict } from '../lib/similar'
import * as api from '../lib/api'
import { clearSession, initUser } from '../lib/account'
import type { Progress, Word, WordState } from '../lib/types'
import { buildProgress, emptyQueue, newToday } from '../lib/session'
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
import { Drill } from './Drill'
import { Words } from './Words'
import { Me } from './Me'
import { RankLine, Reveal } from './Rank'
import { beastFor } from '../lib/rank'
import type { AchId } from '../lib/achievements'
import { Seal } from './Seal'
import { useStatsSync } from './useStatsSync'
import type { Key } from './i18n'
import { Library } from './Library'
import { Admin, AdminOnly, ShrinkConfirm } from './Admin'
import { Login } from './Login'
import { ChangePin } from './ChangePin'
import { useAccount } from './useAccount'
import { mayLogout, mergeDeck } from '../lib/sync'
import { ConfirmDialog } from './ConfirmDialog'
import { useProgressSync } from './useProgressSync'
import { useT } from './i18n'
import { useLang, useLook, useTheme } from './prefs'
import { Icon } from './icons'
import './account.css'

export type Screen = 'drill' | 'library' | 'words' | 'me' | 'deck' | 'admin'
/** Tabs offered per role. UI convenience only: the Worker enforces roles on every request. */
export const navFor = (role: api.Role): Screen[] =>
  role === 'admin'
    ? ['drill', 'library', 'words', 'me', 'deck', 'admin']
    : ['drill', 'library', 'words', 'me']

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
          // keep the per-user td-*-<id> data: this screen cannot flush (a must-change session gets 403 on every PUT)
          void signOut()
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

function LoadFailed() {
  const t = useT()
  return (
    <button className="btn" onClick={() => location.reload()}>
      {t('app.reload')}
    </button>
  )
}
// admins only, so learners never download it
const Deck = lazy(() =>
  import('./Deck').then(
    (m) => ({ default: m.Deck }),
    () => ({ default: LoadFailed as unknown as typeof import('./Deck').Deck }),
  ),
)

type Toast = { id: string; ach?: string; level?: number }
/** Goal stamp and achievement toasts: one live region, gone after a few seconds. */
function Toasts({ items, clear }: { items: Toast[]; clear: () => void }) {
  const t = useT()
  useEffect(() => {
    if (!items.length) return
    const id = window.setTimeout(clear, 3500)
    return () => window.clearTimeout(id)
  }, [items, clear])
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((x) => (
        <p className="toast" key={x.id} onClick={clear}>
          {x.level ? (
            <>
              <Icon name="tick" size={22} />
              {t('drill.levelUp', { n: x.level })}
            </>
          ) : x.ach ? (
            <>
              <Icon name="tick" size={22} />
              {t('drill.unlocked', { name: t(`ach.${x.ach}` as Key) })}
            </>
          ) : (
            <>
              <Seal className="land" />
              {t('drill.goalDone')}
            </>
          )}
        </p>
      ))}
    </div>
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
  const [look] = useLook()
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
  const [focus, setFocus] = useState<Word[] | null>(null) // weak-words drill, not saved as scope
  const stats = useStatsSync()
  // moves on with every answer and when the app is opened again on a later day
  const [now, setNow] = useState(() => Date.now())
  const today = dayKey(now)
  const settled = useMemo(
    () => settle(deck, progress, stats.blob, now),
    [deck, progress, stats.blob, now],
  )
  const [toasts, setToasts] = useState<Toast[]>([])
  // beasts earned by an answer; shown when the learner moves on, never over the feedback
  const [reveals, setReveals] = useState<{ ids: AchId[]; open: boolean }>({ ids: [], open: false })
  const clearToasts = useCallback(() => setToasts([]), [setToasts])
  const soundOn = stats.blob.settings.sound
  const { update: updateStats, blob: statsBlob } = stats
  // freezes, stamps and achievements settled by buildMe/settle are persisted once
  useEffect(() => {
    if (settled.blob !== statsBlob) updateStats((b) => (b === statsBlob ? settled.blob : b))
  }, [settled, statsBlob, updateStats])
  const doneToday = settled.streak.doneToday
  const newDone = newToday(progress, today)
  // an app left open overnight still shows yesterday (often "All caught up"): draw again when it comes back on a new day
  const dayRef = useRef(today)
  useEffect(() => {
    const vis = () => {
      const d = dayKey(Date.now())
      if (document.visibilityState !== 'visible' || d === dayRef.current) return
      dayRef.current = d
      setNow(Date.now())
      setEpoch((e) => e + 1)
    }
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])
  const alone = useMemo(() => readAlone(deck, progress), [deck, progress])
  /** Every answer: log it, settle against the new progress, toast what this sitting earned. */
  const onAnswer = (correct: boolean, lastMs: number, after: WordState) => {
    const next = recordAnswer(statsBlob, correct, Date.now(), lastMs)
    const s = settle(deck, { ...progress, [after.id]: after }, next, new Date())
    updateStats(() => s.blob)
    setNow(Date.now())
    dayRef.current = dayKey(Date.now())
    const earned = Object.keys(s.blob.ach).filter((k) => !(k in statsBlob.ach)) as AchId[]
    const beasts = earned.filter(beastFor)
    if (beasts.length) setReveals((r) => ({ ids: [...r.ids, ...beasts], open: false }))
    const fresh = earned.filter((k) => !beastFor(k))
    const goal = s.streak.doneToday && !doneToday
    const level = s.xp.level > settled.xp.level ? s.xp.level : 0
    if (fresh.length || goal || level) {
      setToasts((x) => [
        ...x,
        ...(goal ? [{ id: `goal-${today}` }] : []),
        ...(level ? [{ id: `l-${level}`, level }] : []),
        ...fresh.map((ach) => ({ id: `a-${ach}`, ach })),
      ])
      playSound(goal ? 'stamp' : level ? 'level' : 'unlock', soundOn)
    }
  }
  const goalInfo = (() => {
    const { goal, goalUnit } = statsBlob.settings
    const d = statsBlob.daily[today]
    return {
      spent: goalUnit === 'reviews' ? (d?.n ?? 0) : Math.floor((d?.s ?? 0) / 60),
      need: goalNeed(goal, settled.streak.comeback),
      done: doneToday,
      unit: goalUnit,
    }
  })()

  const nav = navFor(role)
  const shown: Screen = nav.includes(screen) ? screen : 'drill'

  const changeScope = (s: string[]) => {
    setScope(s)
    saveScope(s)
    saveQueue(emptyQueue()) // the unlock batches restart for the new range
    setFocus(null)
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
    } catch (e) {
      // offline: keep the cached library; a 502 means the data is invalid or too big, say so
      if (e instanceof api.ApiError && e.status === 502) setLibErr(t('acct.libBig'))
    }
  }, [applyLib, t])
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
  const commit = (next: Word[], onSaved?: () => void) => {
    if (role !== 'admin') return // the Worker rejects it anyway
    const p = buildProgress(next, progress, new Date().toISOString())
    const sc = scope.filter((e) => next.some((w) => inScope(w, [e])))
    saveLib({ version: 0, words: next }) // not acknowledged yet: version 0 makes the next fetch a full one
    saveProgress(p)
    setDeckRaw(next)
    setProgress(p)
    if (sc.length !== scope.length) changeScope(sc)
    else setEpoch((e) => e + 1)
    push(next, false, deck, onSaved)
  }
  /** Send the library; a 409 shrink_needs_confirm asks the admin to type a confirmation first. */
  const push = (next: Word[], confirmShrink: boolean, before: Word[], onSaved?: () => void) => {
    // serialised: a second quick edit must start from the version the first one produced
    queue.current = queue.current.then(() => pushNow(next, confirmShrink, before, onSaved))
  }
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pushNow = (next: Word[], confirmShrink: boolean, before: Word[], onSaved?: () => void) =>
    api
      .putLibraryConfirmed(version.current, next, confirmShrink)
      .then((r) => {
        version.current = r.version
        saveLib({ version: r.version, words: next })
        setLibErr('')
        onSaved?.()
      })
      .catch((e: unknown) => {
        if (api.isShrinkNeeded(e)) {
          const keep = new Set(next.map((w) => w.id))
          setShrink({ next, before, removed: before.filter((w) => !keep.has(w.id)).length })
          return
        }
        setLibErr(
          e instanceof api.ApiError && e.code === 'snapshot_unavailable_confirm'
            ? t('safety.noSnap')
            : t('acct.libErr'),
        )
        return api
          .library()
          .then(applyLib)
          .catch(() => {})
      })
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
  const drillDeck = focus ?? scopedDeck
  const drillProgress = useMemo(
    () => (focus ? buildProgress(focus, progress, new Date().toISOString()) : scopedProgress),
    [focus, progress, scopedProgress],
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
    const flushAll = async () => (await sync.flush()) && (await stats.flush())
    const ask = () => new Promise<boolean>((resolve) => setLossAsk(() => resolve))
    if (!(await mayLogout(flushAll, ask))) return
    await signOut()
    clearSession(me)
  }
  // server library empty or smaller than the old local deck
  const hasLocal = libLoaded && role === 'admin' && legacy.length > deck.length
  const [lossAsk, setLossAsk] = useState<((leave: boolean) => void) | null>(null)
  // append, never replace; the local copy goes only after the server confirmed the save
  const uploadLocal = () =>
    commit(mergeDeck(deck, legacy), () => {
      try {
        localStorage.removeItem('td-deck')
      } catch {
        /* ignore */
      }
    })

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
              <Icon name={s} />
              <span>{t(`nav.${s}`)}</span>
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
          {(sync.unsynced > 0 ||
            sync.state === 'failed' ||
            stats.unsynced ||
            stats.state === 'failed') && (
            <span
              className="unsynced"
              role="status"
              title={t('acct.unsynced')}
              aria-label={t('acct.unsynced')}
            />
          )}
          <button className="tool" aria-label={t('acct.logout')} onClick={() => void logout()}>
            <span className="tool-long">{t('acct.logout')}</span>
            <Icon name="logout" className="tool-ico" size={20} />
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
          {/* Paper is always light and Glow always dark: only Normal has both */}
          {look === 'plain' && (
            <button
              className="tool"
              aria-label={t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')}
              title={t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={20} />
            </button>
          )}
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
            {focus && (
              <p className="scope-note muted">
                {t('drill.focus', { n: focus.length })}{' '}
                <button
                  className="linklike"
                  onClick={() => {
                    setFocus(null)
                    setEpoch((e) => e + 1)
                  }}
                >
                  {t('drill.focusEnd')}
                </button>
              </p>
            )}
            {!focus && scope.length > 0 && (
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
                deck={drillDeck}
                progress={drillProgress}
                setProgress={updateProgress}
                onDeck={() => setScreen('deck')}
                onAnswer={onAnswer}
                newDone={newDone}
                alone={alone}
                goal={goalInfo}
                sentence={statsBlob.settings.sentence}
                sound={soundOn}
                ephemeral={!!focus}
                badge={<RankLine ach={settled.blob.ach} ctx={settled.ctx} />}
                onNext={() => setReveals((r) => (r.ids.length ? { ...r, open: true } : r))}
              />
            )}
          </>
        )}
        {shown === 'library' && (
          <Library
            deck={deck}
            progress={progress}
            scope={scope}
            onScope={changeScope}
            onChange={commit}
            onStart={() => setScreen('drill')}
            readOnly={role !== 'admin'}
            libBar={statsBlob.settings.libBar}
          />
        )}
        {shown === 'words' && <Words deck={deck} progress={progress} onReset={reset} />}
        {shown === 'me' && (
          <Me
            key={today}
            deck={deck}
            progress={progress}
            blob={statsBlob}
            update={updateStats}
            onStart={() => setScreen('drill')}
            onDrill={(ws) => {
              setFocus(ws)
              setEpoch((e) => e + 1)
              setScreen('drill')
            }}
            onChangePin={onChangePin}
          />
        )}
        {shown === 'deck' && (
          <AdminOnly role={role}>
            <Suspense>
              <Deck deck={deck} setDeck={setDeck} onDone={() => setScreen('drill')} />
            </Suspense>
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
      <Toasts items={toasts} clear={clearToasts} />
      {reveals.ids[0] && (reveals.open || shown !== 'drill') && (
        <Reveal
          key={reveals.ids[0]}
          ach={reveals.ids[0]}
          onClose={() => {
            setReveals((r) => ({ ...r, ids: r.ids.slice(1) }))
            // back to the question; the group, not an option, so a held Enter cannot answer it
            if (reveals.ids.length === 1)
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>('.options, .panel.empty .btn')?.focus(),
              )
          }}
        />
      )}
      {lossAsk && (
        <ConfirmDialog
          title={t('acct.lossTitle')}
          body={t('acct.lossWarn')}
          stay={t('acct.lossStay')}
          leave={t('acct.lossLeave')}
          onChoose={(leave) => {
            lossAsk(leave)
            setLossAsk(null)
          }}
        />
      )}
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
