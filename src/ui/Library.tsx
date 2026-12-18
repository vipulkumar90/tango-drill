import { useEffect, useMemo, useState } from 'react'
import type { Progress, Word } from '../lib/types'
import {
  allTags,
  buildTree,
  cleanTags,
  deleteNode,
  INBOX,
  inScope,
  mastery,
  moveTooDeep,
  movePath,
  normPath,
  setTags,
  topScope,
  within,
  type Node,
} from '../lib/tree'
import { useT, type TFn } from './i18n'
import './library.css'

interface Props {
  deck: Word[]
  progress: Progress
  scope: string[]
  onScope: (s: string[]) => void
  onChange: (next: Word[]) => void
  onStart: () => void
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
  const [to, setTo] = useState(n.path)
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
      <label className="field">
        <span>{t('lib.moveLabel')}</span>
        <input
          className="lib-input"
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            setDeep(false)
          }}
        />
      </label>
      <p className="muted small">{t('lib.moveHint')}</p>
      <button
        className="btn"
        disabled={!normPath(to) || normPath(to) === n.path}
        onClick={() => {
          const dest = normPath(to)
          if (moveTooDeep(deck, n.path, dest)) return setDeep(true)
          onChange(movePath(deck, n.path, dest, stamp()))
          ok()
        }}
      >
        {t('lib.move')}
      </button>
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

function NodeRow(props: {
  n: Node
  deck: Word[]
  progress: Progress
  scope: string[]
  toggle: (k: string) => void
  onChange: (w: Word[]) => void
  t: TFn
}) {
  const { n, deck, progress, scope, toggle, onChange, t } = props
  const covered = scope.some((s) => !s.startsWith('#') && s !== n.path && within(n.path, s))
  const pct = Math.round(mastery(deck, progress, n.path) * 100)
  return (
    <li>
      <div className="lib-row">
        <label className="lib-pick">
          <input
            type="checkbox"
            checked={covered || scope.includes(n.path)}
            disabled={covered}
            onChange={() => toggle(n.path)}
          />
          <span className="lib-name">{n.path === INBOX ? t('lib.inbox') : n.name}</span>
        </label>
        <span className="muted small">{t('lib.words', { n: n.total })}</span>
        <span
          className="lib-bar"
          role="img"
          aria-label={t('lib.furiOff', { p: pct })}
          title={t('lib.furiOff', { p: pct })}
        >
          <i style={{ width: pct + '%' }} />
        </span>
        <details className="lib-edit">
          <summary>{t('lib.edit')}</summary>
          <EditPanel n={n} deck={deck} onChange={onChange} />
        </details>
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

export function Library({ deck, progress, scope, onScope, onChange, onStart }: Props) {
  const t = useT()
  const tree = useMemo(() => buildTree(deck), [deck])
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
      <ul className="lib-tree lib-root">
        {tree.map((n) => (
          <NodeRow
            key={n.path}
            n={n}
            deck={deck}
            progress={progress}
            scope={scope}
            toggle={toggle}
            onChange={onChange}
            t={t}
          />
        ))}
      </ul>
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
