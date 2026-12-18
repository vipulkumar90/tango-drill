import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../lib/backup'
import { parseBackupText, MAX_BYTES } from '../lib/backup'
import {
  generateCode,
  hashCode,
  latestOnly,
  mergeSnapshot,
  normalizeCode,
  slotExists,
} from '../lib/sync'
import { useT } from './i18n'
import type { SyncApi } from './useSync'
import './sync.css'

interface Props {
  sync: SyncApi
  snap: Snapshot
  onMerge: (merged: Snapshot) => void
}

export function Sync({ sync, snap, onMerge }: Props) {
  const t = useT()
  const [entry, setEntry] = useState('')
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [err, setErr] = useState('')
  const joinBtn = useRef<HTMLButtonElement>(null)
  const errRef = useRef<HTMLParagraphElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const latest = useRef(latestOnly())
  const { code, state, lastAt } = sync
  useEffect(() => {
    if (err) errRef.current?.focus()
  }, [err])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code ?? '')
      setNote(t('sync.copied'))
    } catch {
      setNote(t('sync.copyFailed'))
    }
  }
  const join = async () => {
    const n = normalizeCode(entry)
    setNote('')
    setConfirm(null)
    if (!n) return setErr(t('sync.badCode'))
    setErr('')
    const current = latest.current.start()
    setChecking(true)
    try {
      const exists = await slotExists(await hashCode(n))
      if (!current()) return // the code was edited or a newer check started
      if (exists) return sync.enable(entry) ? undefined : setErr(t('sync.badCode'))
      setConfirm(entry)
    } catch {
      if (current()) setErr(t('sync.checkFailed'))
    } finally {
      if (current()) setChecking(false)
    }
  }
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ ...snap, updatedAt: new Date().toISOString() })], {
        type: 'application/json',
      }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = `tango-drill-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const restore = async (f: File | undefined) => {
    if (!f) return
    const s = f.size > MAX_BYTES ? null : parseBackupText(await f.text())
    if (!s) return setNote(t('sync.badFile'))
    onMerge(mergeSnapshot(snap, s))
    setNote(t('sync.restored', { n: s.deck.length }))
  }
  const status =
    state === 'offline'
      ? t('sync.offline')
      : state === 'syncing'
        ? t('sync.syncing')
        : lastAt
          ? t('sync.last', { time: lastAt.toLocaleTimeString() })
          : ''

  return (
    <section className="panel sync" aria-labelledby="sync-title">
      <h2 id="sync-title">{t('sync.title')}</h2>
      {code ? (
        <>
          <p className="muted small">{t('sync.on')}</p>
          <p className="sync-code" translate="no">
            {code}
          </p>
          <p className="sync-warn">{t('sync.warn')}</p>
          <div className="row">
            <button className="btn" onClick={() => void copy()}>
              {t('sync.copy')}
            </button>
            <button className="btn" onClick={sync.disable}>
              {t('sync.off')}
            </button>
          </div>
          <p className="muted small" role="status">
            {status}
          </p>
        </>
      ) : (
        <>
          <p className="muted small">{t('sync.lead')}</p>
          <div className="row">
            <button className="btn" onClick={() => sync.enable(generateCode())}>
              {t('sync.create')}
            </button>
          </div>
          <label className="field">
            <span>{t('sync.enter')}</span>
            <input
              className="sync-input"
              value={entry}
              onChange={(e) => {
                setEntry(e.target.value)
                latest.current.cancel()
                setChecking(false)
                setConfirm(null)
                setErr('')
              }}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="ABCD-EFGH-…"
            />
          </label>
          <div className="row">
            <button
              ref={joinBtn}
              className="btn"
              onClick={() => void join()}
              disabled={!entry.trim() || checking}
            >
              {t('sync.join')}
            </button>
          </div>
          {err && (
            <p role="alert" tabIndex={-1} ref={errRef} className="sync-warn">
              {err}
            </p>
          )}
          {confirm && (
            <div className="row" role="alert">
              <p className="sync-warn">{t('sync.notFound', { code: confirm })}</p>
              <button
                className="btn"
                autoFocus
                onClick={() => {
                  setConfirm(null)
                  joinBtn.current?.focus()
                }}
              >
                {t('sync.cancel')}
              </button>
              <button
                className="btn"
                onClick={() => {
                  setConfirm(null)
                  if (!sync.enable(confirm)) setErr(t('sync.badCode'))
                }}
              >
                {t('sync.createSlot')}
              </button>
            </div>
          )}
        </>
      )}
      <h3>{t('sync.backup')}</h3>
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
