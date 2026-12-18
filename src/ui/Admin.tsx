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
  'user.disable',
  'user.enable',
  'library.write',
  'progress.write',
  'authz.denied',
]
const PAGE = 50

function PinModal({ name, pin, onClose }: { name: string; pin: string; onClose: () => void }) {
  const t = useT()
  const [note, setNote] = useState('')
  const copyBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => copyBtn.current?.focus(), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pin)
      setNote(t('admin.copied'))
    } catch {
      setNote(t('admin.copyFailed'))
    }
  }
  return (
    <div className="modal-back">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pin-title"
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <h2 id="pin-title">{t('admin.pinTitle', { name })}</h2>
        <p className="pin-show" translate="no">
          {pin}
        </p>
        <p className="sync-warn">{t('admin.pinWarn')}</p>
        <div className="row">
          <button ref={copyBtn} className="btn primary" onClick={() => void copy()}>
            {t('admin.copy')}
          </button>
          <button className="btn" onClick={onClose}>
            {t('admin.done')}
          </button>
        </div>
        <p className="muted small" role="status">
          {note}
        </p>
      </div>
    </div>
  )
}

function Users() {
  const t = useT()
  const [list, setList] = useState<api.AdminUser[]>([])
  const [name, setName] = useState('')
  const [role, setRole] = useState<api.Role>('user')
  const [err, setErr] = useState('')
  const [shown, setShown] = useState<{ name: string; pin: string } | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)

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
        <table className="grid">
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
                  {confirm === u.id ? (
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
                  )}
                  <button
                    className="btn"
                    onClick={() => void act(() => api.setDisabled(u.id, !u.disabled))}
                  >
                    {t(u.disabled ? 'admin.enable' : 'admin.disable')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="row" onSubmit={create}>
        <label className="field inline">
          <span>{t('admin.newName')}</span>
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field inline">
          <span>{t('admin.role')}</span>
          <select value={role} onChange={(e) => setRole(e.target.value as api.Role)}>
            <option value="user">{t('acct.role.user')}</option>
            <option value="admin">{t('acct.role.admin')}</option>
          </select>
        </label>
        <button className="btn primary" type="submit" disabled={!name.trim()}>
          {t('admin.create')}
        </button>
      </form>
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
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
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

export function Admin({
  role,
  deck,
  onChange,
}: {
  role: api.Role
  deck: Word[]
  onChange: (w: Word[]) => void
}) {
  return (
    <AdminOnly role={role}>
      <Users />
      <Audit />
      <Backup deck={deck} onChange={onChange} />
    </AdminOnly>
  )
}
