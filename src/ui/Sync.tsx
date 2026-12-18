import { useState } from 'react'
import type { Snapshot } from '../lib/backup'
import { parseBackupText, MAX_BYTES } from '../lib/backup'
import { generateCode, mergeSnapshot } from '../lib/sync'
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
  const { code, state, lastAt } = sync

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code ?? '')
      setNote(t('sync.copied'))
    } catch {
      setNote(t('sync.copyFailed'))
    }
  }
  const join = () => setNote(sync.enable(entry) ? '' : t('sync.badCode'))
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
              onChange={(e) => setEntry(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="ABCD-EFGH-…"
            />
          </label>
          <div className="row">
            <button className="btn" onClick={join} disabled={!entry.trim()}>
              {t('sync.join')}
            </button>
          </div>
        </>
      )}
      <h3>{t('sync.backup')}</h3>
      <div className="row">
        <button className="btn" onClick={download}>
          {t('sync.download')}
        </button>
        <label className="btn sync-file">
          {t('sync.restore')}
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void restore(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
      </div>
      <p className="muted small" role="status">
        {note}
      </p>
    </section>
  )
}
