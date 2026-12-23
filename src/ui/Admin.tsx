import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import * as api from '../lib/api'
import { MAX_BYTES, parseBackupText } from '../lib/backup'
import { mergeDeck } from '../lib/sync'
import type { Word } from '../lib/types'
import { useT } from './i18n'
import './account.css'

/** UI gate only. The Worker re-checks the role on every admin route; never rely on this for security. */
export function AdminOnly({ role, children }: { role: api.Role; children: ReactNode }) {
  return role === 'admin' ? <>{children}</> : null
}

const ACTIONS = [
  'login.ok',
  'login.fail',
  'login.locked',
  'logout',
  'bootstrap',
  'user.create',
  'user.reset_pin',
  'user.change_pin',
  'user.disable',
  'user.enable',
  'library.write',
  'library.restore',
  'library.shrink_blocked',
  'stats.write',
  'admin.export',
  'progress.write',
  'authz.denied',
]
const PAGE = 50

/** Shown-once PIN. Closes only after Copy or "I saved it": Escape and the backdrop do nothing, so a PIN cannot be lost by accident. */
function PinModal({ name, pin, onClose }: { name: string; pin: string; onClose: () => void }) {
  const t = useT()
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const copyBtn = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    copyBtn.current?.focus()
    // inert every sibling on the path from the modal up to <body>: the page behind cannot be focused or clicked
    const behind: Element[] = []
    for (let n = box.current?.parentElement; n && n !== document.body; n = n.parentElement)
      for (const sib of n.parentElement?.children ?? []) if (sib !== n) behind.push(sib)
    behind.forEach((n) => n.setAttribute('inert', ''))
    return () => {
      behind.forEach((n) => n.removeAttribute('inert'))
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab') return
    const f = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
    const first = f[0]!
    const last = f[f.length - 1]!
    const a = document.activeElement
    const out = !box.current!.contains(a)
    const wrap = e.shiftKey ? (a === first || out ? last : null) : a === last || out ? first : null
    if (wrap) {
      e.preventDefault()
      wrap.focus()
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pin)
      setNote(t('admin.copied'))
      setCopied(true)
    } catch {
      setCopied(false)
      setNote(t('admin.copyFailed'))
    }
  }
  return (
    <div className="modal-back" onKeyDown={trap}>
      <div ref={box} className="modal" role="dialog" aria-modal="true" aria-labelledby="pin-title">
        <h2 id="pin-title">{t('admin.pinTitle', { name })}</h2>
        <p className="pin-show" translate="no">
          {pin}
        </p>
        <p className="sync-warn">{t('admin.pinTemp')}</p>
        <p className="small">{t('admin.pinWarn')}</p>
        <div className="row">
          <button ref={copyBtn} className="btn primary" onClick={() => void copy()}>
            {copied ? t('admin.copied') : t('admin.copy')}
          </button>
          <button className="btn" onClick={onClose}>
            {t('admin.saved')}
          </button>
        </div>
        <p className="muted small" role="status">
          {note || (copied ? '' : t('admin.mustSave'))}
        </p>
      </div>
    </div>
  )
}

function Users({ meId }: { meId: string }) {
  const t = useT()
  const [list, setList] = useState<api.AdminUser[]>([])
  const [name, setName] = useState('')
  const [role, setRole] = useState<api.Role>('user')
  const [err, setErr] = useState('')
  const [shown, setShown] = useState<{ name: string; pin: string } | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)

  // the server refuses to disable the last active admin; hide the button too
  const activeAdmins = list.filter((u) => u.role === 'admin' && !u.disabled).length
  const load = useCallback(() => {
    api
      .users()
      .then(setList)
      .catch(() => setErr(t('admin.failed')))
  }, [t])
  useEffect(load, [load])

  const act = async (f: () => Promise<void>) => {
    setErr('')
    try {
      await f()
      load()
    } catch {
      setErr(t('admin.failed'))
    }
  }
  const create = (e: React.FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    void act(async () => {
      const r = await api.createUser(n, role)
      setShown({ name: n, pin: r.pin })
      setName('')
    })
  }
  return (
    <section className="panel" aria-labelledby="users-title">
      <h2 id="users-title">{t('admin.users')}</h2>
      <div className="table-wrap">
        <table className="grid cards">
          <thead>
            <tr>
              <th>{t('admin.name')}</th>
              <th>{t('admin.role')}</th>
              <th>{t('admin.lastLogin')}</th>
              <th>{t('admin.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{t(u.role === 'admin' ? 'acct.role.admin' : 'acct.role.user')}</td>
                <td>
                  {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : t('admin.never')}
                </td>
                <td>{t(u.disabled ? 'admin.disabled' : 'admin.active')}</td>
                <td className="cell-actions">
                  {u.id !== meId &&
                    (confirm === u.id ? (
                      <>
                        <span className="small">{t('admin.confirmReset', { name: u.name })}</span>
                        <button
                          className="btn danger"
                          onClick={() =>
                            void act(async () => {
                              const r = await api.resetPin(u.id)
                              setConfirm(null)
                              setShown({ name: u.name, pin: r.pin })
                            })
                          }
                        >
                          {t('admin.reset')}
                        </button>
                      </>
                    ) : (
                      <button className="btn" onClick={() => setConfirm(u.id)}>
                        {t('admin.reset')}
                      </button>
                    ))}
                  {!(u.role === 'admin' && !u.disabled && activeAdmins === 1) && (
                    <button
                      className="btn"
                      onClick={() => void act(() => api.setDisabled(u.id, !u.disabled))}
                    >
                      {t(u.disabled ? 'admin.enable' : 'admin.disable')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="row" onSubmit={create}>
        <label className="field inline">
          <span>{t('admin.newName')}</span>
          <input
            className="lib-input"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field inline">
          <span>{t('admin.role')}</span>
          <select
            className="lib-input"
            value={role}
            onChange={(e) => setRole(e.target.value as api.Role)}
          >
            <option value="user">{t('acct.role.user')}</option>
            <option value="admin">{t('acct.role.admin')}</option>
          </select>
        </label>
        <button className="btn primary" type="submit" disabled={!name.trim()}>
          {t('admin.create')}
        </button>
      </form>
      <p className="muted small">{t('admin.sealedHint')}</p>
      <p className="login-err" role="alert">
        {err}
      </p>
      {shown && <PinModal {...shown} onClose={() => setShown(null)} />}
    </section>
  )
}

function Audit() {
  const t = useT()
  const [rows, setRows] = useState<api.AuditRow[]>([])
  const [more, setMore] = useState(true)
  const [filter, setFilter] = useState('')
  const [err, setErr] = useState('')
  const load = useCallback(
    (before?: number) =>
      api
        .audit(PAGE, before)
        .then((r) => {
          setRows((cur) => (before ? [...cur, ...r] : r))
          setMore(r.length === PAGE)
        })
        .catch(() => setErr(t('admin.failed'))),
    [t],
  )
  useEffect(() => void load(), [load])
  // shortcut: filter applies to loaded rows only (contract has no server-side action filter)
  const shown = filter ? rows.filter((r) => r.action === filter) : rows
  return (
    <section className="panel" aria-labelledby="audit-title">
      <h2 id="audit-title">{t('admin.audit')}</h2>
      <label className="field inline">
        <span>{t('admin.filter')}</span>
        <select className="lib-input" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">{t('admin.all')}</option>
          {ACTIONS.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </label>
      <div className="table-wrap">
        <table className="grid">
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.at).toLocaleString()}</td>
                <td>{r.actorName ?? '-'}</td>
                <td translate="no">{r.action}</td>
                <td>{r.target ?? ''}</td>
                <td>{r.ok ? '' : '!'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length && <p className="muted">{t('admin.empty')}</p>}
      {more && rows.length > 0 && (
        <button className="btn" onClick={() => void load(rows[rows.length - 1]!.id)}>
          {t('admin.more')}
        </button>
      )}
      <p className="login-err" role="alert">
        {err}
      </p>
    </section>
  )
}

function Backup({ deck, onChange }: { deck: Word[]; onChange: (w: Word[]) => void }) {
  const t = useT()
  const [note, setNote] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ deck, progress: {} })], { type: 'application/json' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = `tango-drill-library-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const restore = async (f: File | undefined) => {
    if (!f) return
    const s = f.size > MAX_BYTES ? null : parseBackupText(await f.text())
    if (!s) return setNote(t('sync.badFile'))
    onChange(mergeDeck(deck, s.deck))
    setNote(t('sync.restored', { n: s.deck.length }))
  }
  return (
    <section className="panel" aria-labelledby="backup-title">
      <h2 id="backup-title">{t('sync.backup')}</h2>
      <div className="row">
        <button className="btn" onClick={download}>
          {t('sync.download')}
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          {t('sync.restore')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            void restore(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      <p className="muted small" role="status">
        {note}
      </p>
    </section>
  )
}

/** Typed confirm: the button stays disabled until `word` (case-insensitive) is typed. Escape cancels. */
function TypedConfirm({
  title,
  body,
  word,
  alt,
  yes,
  onYes,
  onCancel,
}: {
  title: string
  body: string
  word: string
  alt?: string
  yes: string
  onYes: () => void
  onCancel: () => void
}) {
  const t = useT()
  const [v, setV] = useState('')
  const x = v.trim().toLowerCase()
  const ok = x === word.toLowerCase() || (!!alt && x === alt.toLowerCase())
  return (
    <div className="modal-back" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="tc-title">
        <h2 id="tc-title">{title}</h2>
        <p>{body}</p>
        <label className="field">
          <span>{alt ? t('safety.typeAlt', { word, alt }) : t('safety.type', { word })}</span>
          <input autoFocus value={v} autoComplete="off" onChange={(e) => setV(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn danger" disabled={!ok} onClick={onYes}>
            {yes}
          </button>
          <button className="btn" onClick={onCancel}>
            {t('words.cancel')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Shown when the Worker answers 409 shrink_needs_confirm: type the number removed (or DELETE) to go on. */
export function ShrinkConfirm({
  removed,
  total,
  onYes,
  onCancel,
}: {
  removed: number
  total: number
  onYes: () => void
  onCancel: () => void
}) {
  const t = useT()
  return (
    <TypedConfirm
      title={t('safety.shrinkTitle')}
      body={t('safety.shrinkBody', { removed, total })}
      word={String(removed)}
      alt="DELETE"
      yes={t('safety.shrinkYes')}
      onYes={onYes}
      onCancel={onCancel}
    />
  )
}

function Safety({ getVersion, onRestored }: { getVersion: () => number; onRestored: () => void }) {
  const t = useT()
  const [rows, setRows] = useState<api.HistoryRow[]>([])
  const [pick, setPick] = useState<number | null>(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const load = useCallback(() => {
    api
      .libraryHistory()
      .then(setRows)
      .catch(() => setErr(t('admin.failed')))
  }, [t])
  useEffect(load, [load])
  const backup = async () => {
    setErr('')
    try {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(await api.exportAll())], { type: 'application/json' }),
      )
      const a = document.createElement('a')
      a.href = url
      a.download = `tango-drill-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(a) // detached anchors are ignored by some Safari/Firefox builds
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch {
      setErr(t('admin.failed'))
    }
  }
  const restore = async (version: number) => {
    setPick(null)
    setErr('')
    try {
      await api.restoreLibrary(version, getVersion())
      setNote(t('safety.restored', { n: version }))
      onRestored()
      load()
    } catch (e) {
      setErr(
        e instanceof api.ApiError && e.code === 'snapshot_unavailable_confirm'
          ? t('safety.noSnap')
          : t('admin.failed'),
      )
    }
  }
  return (
    <section className="panel" aria-labelledby="safety-title">
      <h2 id="safety-title">{t('safety.title')}</h2>
      <p className="muted small">{t('safety.lead')}</p>
      <button className="btn" onClick={() => void backup()}>
        {t('safety.download')}
      </button>
      <div className="table-wrap">
        <table className="grid">
          <tbody>
            {rows.map((r) => (
              <tr key={r.version}>
                <td>{new Date(r.at).toLocaleString()}</td>
                <td>{r.actorName ?? '-'}</td>
                <td>{t('safety.words', { n: r.wordCount })}</td>
                <td>{r.note ?? ''}</td>
                <td className="cell-actions">
                  <button className="btn" onClick={() => setPick(r.version)}>
                    {t('safety.restore')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="muted">{t('admin.empty')}</p>}
      <p className="muted small" role="status">
        {note}
      </p>
      <p className="login-err" role="alert">
        {err}
      </p>
      {pick !== null && (
        <TypedConfirm
          title={t('safety.restoreTitle')}
          body={t('safety.restoreBody')}
          word="RESTORE"
          yes={t('safety.restore')}
          onYes={() => void restore(pick)}
          onCancel={() => setPick(null)}
        />
      )}
    </section>
  )
}

export function Admin({
  role,
  meId,
  deck,
  onChange,
  onChangePin,
  getVersion = () => 0,
  onRestored = () => {},
}: {
  role: api.Role
  meId: string
  deck: Word[]
  onChange: (w: Word[]) => void
  onChangePin?: () => void
  getVersion?: () => number
  onRestored?: () => void
}) {
  const t = useT()
  return (
    <AdminOnly role={role}>
      <Users meId={meId} />
      <Safety getVersion={getVersion} onRestored={onRestored} />
      <Audit />
      <Backup deck={deck} onChange={onChange} />
      {onChangePin && (
        <section className="panel" aria-labelledby="acct-title">
          <h2 id="acct-title">{t('acct.yours')}</h2>
          <button className="btn" onClick={onChangePin}>
            {t('pin.change')}
          </button>
        </section>
      )}
    </AdminOnly>
  )
}
