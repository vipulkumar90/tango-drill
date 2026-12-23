import { useEffect, useMemo, useState } from 'react'
import type { Progress, Word } from '../lib/types'
import type { Settings } from '../lib/stats-types'
import { summary } from '../lib/session'
import {
  allTags,
  arrow,
  buildDest,
  buildTree,
  cleanTags,
  type DestError,
  type DestInput,
  pathDepth,
  SEP,
  deleteNode,
  INBOX,
  inScope,
  pathOf,
  moveTooDeep,
  movePath,
  setTags,
  topScope,
  within,
  type Node,
} from '../lib/tree'
import { DestPicker } from './DestPicker'
import { useT, type TFn } from './i18n'
import './library.css'

interface Props {
  deck: Word[]
  progress: Progress
  scope: string[]
  onScope: (s: string[]) => void
  onChange: (next: Word[]) => void
  onStart: () => void
  /** Normal users: tick and drill only; no create, rename, move, delete or tag editing. */
  readOnly?: boolean
  libBar?: Settings['libBar']
}

const stamp = () => new Date().toISOString()

function EditPanel({
  n,
  deck,
  onChange,
}: {
  n: Node
  deck: Word[]
  onChange: (w: Word[]) => void
}) {
  const t = useT()
  const isLevel = n.path !== INBOX && pathDepth(n.path) === 1 // fixed list: not movable
  const depth = n.path === INBOX ? 3 : pathDepth(n.path) === 2 ? 2 : 3
  const [dest, setDest] = useState<DestInput>(() => {
    const p = n.path === INBOX ? [] : n.path.split(SEP)
    return { level: p[0] ?? '', book: p[1] ?? '', newBook: '', chapter: p[2] ?? '' }
  })
  const [err, setErr] = useState<DestError | null>(null)
  const target = buildDest(deck, dest, depth as 2 | 3)
  const [tags, setTagStr] = useState(() =>
    cleanTags(
      deck.filter((w) => within(w.path || INBOX, n.path)).flatMap((w) => w.tags ?? []),
    ).join(', '),
  )
  const [sure, setSure] = useState(false)
  const [done, setDone] = useState(false)
  const [deep, setDeep] = useState(false)
  const ok = () => setDone(true)
  // the delete confirmation expires so a stray later tap cannot wipe words
  useEffect(() => {
    if (!sure) return
    const id = setTimeout(() => setSure(false), 3000)
    return () => clearTimeout(id)
  }, [sure])
  return (
    <div className="lib-edit-body">
      {!isLevel && (
        <>
          <DestPicker
            deck={deck}
            value={dest}
            depth={depth as 2 | 3}
            error={err}
            onChange={(v) => {
              setDest(v)
              setErr(null)
              setDeep(false)
              setDone(false)
            }}
          />
          <p className="muted small">{t('lib.moveHint')}</p>
          <button
            className="btn"
            disabled={'path' in target && target.path === n.path}
            onClick={() => {
              if ('error' in target) return setErr(target.error)
              if (moveTooDeep(deck, n.path, target.path)) return setDeep(true)
              onChange(movePath(deck, n.path, target.path, stamp()))
              ok()
            }}
          >
            {'path' in target ? t('dest.moveTo', { path: arrow(target.path) }) : t('lib.move')}
          </button>
        </>
      )}
      <label className="field">
        <span>{t('lib.tagsLabel')}</span>
        <input className="lib-input" value={tags} onChange={(e) => setTagStr(e.target.value)} />
      </label>
      <button
        className="btn"
        onClick={() => {
          onChange(setTags(deck, n.path, cleanTags(tags), stamp()))
          ok()
        }}
      >
        {t('lib.saveTags')}
      </button>
      <button
        className={sure ? 'btn danger' : 'btn'}
        onBlur={() => setSure(false)}
        onClick={() => (sure ? onChange(deleteNode(deck, n.path)) : setSure(true))}
      >
        {sure ? t('lib.confirmDelete', { n: n.total }) : t('lib.delete', { n: n.total })}
      </button>
      <p role="status" className="muted small">
        {deep ? t('lib.tooDeep') : done ? t('lib.done') : ''}
      </p>
    </div>
  )
}

/** Share of a node's words that are started and that have furigana off. */
function ProgressBar(p: {
  deck: Word[]
  progress: Progress
  path: string
  style: Settings['libBar']
  t: TFn
}) {
  const ws = p.deck.filter((w) => within(pathOf(w), p.path))
  const s = summary(ws, p.progress)
  const pc = (n: number) => (ws.length ? Math.round((100 * n) / ws.length) : 0)
  const off = pc(s.furiganaOff)
  const started = pc(s.learning + s.furiganaOff)
  const label = p.t('lib.barLabel', { s: started, p: off })
  return p.style === 'two' ? (
    <span className="lib-bar lib-bar2" role="img" aria-label={label} title={label}>
      <span>
        <i className="started" style={{ width: started + '%' }} />
      </span>
      <span>
        <i style={{ width: off + '%' }} />
      </span>
    </span>
  ) : (
    <span className="lib-bar" role="img" aria-label={label} title={label}>
      <i style={{ width: off + '%' }} />
      <i className="started" style={{ width: Math.max(0, started - off) + '%' }} />
    </span>
  )
}

function NodeRow(props: {
  n: Node
  deck: Word[]
  progress: Progress
  scope: string[]
  toggle?: (k: string) => void
  onChange: (w: Word[]) => void
  readOnly?: boolean
  bar?: Settings['libBar']
  t: TFn
}) {
  const { n, deck, progress, scope, toggle, onChange, readOnly, bar = 'stacked', t } = props
  const [opened, setOpened] = useState(false) // the panel is built on first opening and then kept, with its drafts
  const covered =
    !!toggle && scope.some((s) => !s.startsWith('#') && s !== n.path && within(n.path, s))
  return (
    <li>
      <div className="lib-row">
        {toggle ? (
          <label className="lib-pick">
            <input
              type="checkbox"
              checked={covered || scope.includes(n.path)}
              disabled={covered}
              onChange={() => toggle(n.path)}
            />
            <span className="lib-name">{n.path === INBOX ? t('lib.inbox') : n.name}</span>
          </label>
        ) : (
          <span className="lib-pick lib-static">{n.path === INBOX ? t('lib.inbox') : n.name}</span>
        )}
        <span className="muted small">{t('lib.words', { n: n.total })}</span>
        <ProgressBar deck={deck} progress={progress} path={n.path} style={bar} t={t} />
        {!readOnly && n.total > 0 && (
          <details className="lib-edit">
            <summary onClick={() => setOpened(true)}>{t('lib.edit')}</summary>
            {opened && <EditPanel n={n} deck={deck} onChange={onChange} />}
          </details>
        )}
      </div>
      {n.children.length > 0 && (
        <ul className="lib-tree">
          {n.children.map((c) => (
            <NodeRow key={c.path} {...props} n={c} />
          ))}
        </ul>
      )}
    </li>
  )
}

/** The Level > Book > Chapter tree. Without `toggle` it is a plain overview (no ticking). */
export function DeckTree(p: {
  deck: Word[]
  progress: Progress
  scope?: string[]
  toggle?: (k: string) => void
  onChange: (w: Word[]) => void
  readOnly?: boolean
  levels?: boolean
  bar?: Settings['libBar']
}) {
  const t = useT()
  const tree = useMemo(() => buildTree(p.deck, p.levels), [p.deck, p.levels])
  return (
    <ul className="lib-tree lib-root">
      {tree.map((n) => (
        <NodeRow
          key={n.path}
          n={n}
          deck={p.deck}
          progress={p.progress}
          scope={p.scope ?? []}
          toggle={p.toggle}
          onChange={p.onChange}
          readOnly={p.readOnly}
          bar={p.bar}
          t={t}
        />
      ))}
    </ul>
  )
}

export function Library({
  deck,
  progress,
  scope,
  onScope,
  onChange,
  onStart,
  readOnly,
  libBar,
}: Props) {
  const t = useT()
  const tags = useMemo(() => allTags(deck), [deck])
  const ticked = useMemo(() => topScope(scope).length, [scope])
  const count = useMemo(() => deck.filter((w) => inScope(w, scope)).length, [deck, scope])
  const toggle = (k: string) =>
    onScope(scope.includes(k) ? scope.filter((x) => x !== k) : [...scope, k])

  if (!deck.length)
    return (
      <section className="panel empty">
        <p>{t('lib.empty')}</p>
      </section>
    )
  return (
    <section className="panel library" aria-labelledby="lib-title">
      <h2 id="lib-title">{t('lib.title')}</h2>
      <p className="lead">{t('lib.lead')}</p>
      {tags.length > 0 && (
        <div className="lib-tags" role="group" aria-label={t('lib.tags')}>
          {tags.map((g) => (
            <button
              key={g}
              className="lib-chip"
              aria-pressed={scope.includes('#' + g)}
              onClick={() => toggle('#' + g)}
            >
              #{g}
            </button>
          ))}
        </div>
      )}
      <p className="lib-key muted small">
        <i className="started" /> {t('lib.keyStarted')} <i /> {t('lib.keyOff')}
      </p>
      <DeckTree
        deck={deck}
        progress={progress}
        scope={scope}
        toggle={toggle}
        onChange={onChange}
        readOnly={readOnly}
        bar={libBar}
        levels
      />
      <p role="status" className="verdict">
        {scope.length
          ? t('lib.scopeSome', { n: count, c: ticked })
          : t('lib.scopeAll', { n: deck.length })}
      </p>
      <div className="row">
        <button className="btn primary" onClick={onStart} disabled={!count}>
          {t('lib.start')}
        </button>
        {scope.length > 0 && (
          <button className="btn" onClick={() => onScope([])}>
            {t('lib.clear')}
          </button>
        )}
      </div>
    </section>
  )
}
