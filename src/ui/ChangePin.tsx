import { useRef, useState } from 'react'
import { ApiError, errorKey, pinErrorKey } from '../lib/api'
import { pinChecks, pinOk } from '../lib/pin'
import { useT, type Key } from './i18n'
import { useLang } from './prefs'
import './account.css'

const HINTS: [keyof ReturnType<typeof pinChecks>, Key][] = [
  ['length', 'pin.h.length'],
  ['chars', 'pin.h.chars'],
  ['distinct', 'pin.h.distinct'],
  ['notShortDigits', 'pin.h.digits'],
  ['noRun', 'pin.h.run'],
  ['differs', 'pin.h.differs'],
]

// Server hints (src/worker/pin-policy.ts) by prefix -> existing JA hint strings; unknown hints show as-is.
const HINT_KEYS: [string, Key][] = [
  ['Use ', 'pin.h.length'],
  ['Digits only', 'pin.h.digits'],
  ['Avoid runs', 'pin.h.run'],
  ['That is too easy', 'pin.h.easy'],
  ['Pick a PIN different', 'pin.h.differs'],
]

/**
 * Full-page form. Forced (admin-issued PIN) or voluntary (onCancel given).
 * PINs live only in this component's state: never stored or logged. Hints mirror the server policy; the server decides.
 */
export function ChangePin({
  forced,
  onSubmit,
  onLogout,
  onCancel,
}: {
  forced: boolean
  onSubmit: (currentPin: string, newPin: string) => Promise<void>
  onLogout: () => void
  onCancel?: () => void
}) {
  const t = useT()
  const [lang] = useLang()
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const curRef = useRef<HTMLInputElement>(null)
  const checks = pinChecks(next, cur)
  const ready = !!cur.trim() && pinOk(checks) && !busy

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ready) return
    if (next !== again) return setErr(t('pin.mismatch'))
    setBusy(true)
    setErr('')
    try {
      await onSubmit(cur.replace(/\s/g, ''), next)
    } catch (x) {
      const k = pinErrorKey(x)
      if (k) {
        const h = x instanceof ApiError && k === 'pin.weak' ? x.hint : undefined
        // 'Use at least 5 different' shares the 'Use ' prefix: check it first
        const hk = h?.startsWith('Use at least 5')
          ? 'pin.h.distinct'
          : HINT_KEYS.find(([p]) => h?.startsWith(p))?.[1]
        setErr(t(k) + (h ? ' ' + (lang === 'ja' && hk ? t(hk) : h) : ''))
      } else {
        const m = errorKey(x)
        setErr(t(m.key, { n: m.n }))
      }
      if (x instanceof ApiError && x.status === 401) {
        setCur('')
        curRef.current?.focus()
      }
      setBusy(false)
    }
  }
  const field = (
    id: string,
    label: Key,
    value: string,
    set0: (v: string) => void,
    ref?: React.Ref<HTMLInputElement>,
    auto?: boolean,
  ) => {
    const set = (v: string) => {
      setErr('')
      set0(v)
    }
    return (
      <label className="field">
        <span>{t(label)}</span>
        <input
          ref={ref}
          className="pin-input"
          name={id}
          type={show ? 'text' : 'password'}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          maxLength={80}
          autoFocus={auto}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      </label>
    )
  }
  return (
    <main className="login">
      <h1 className="brand">
        <span lang="ja" className="jp">
          単語
        </span>{' '}
        Drill
      </h1>
      <form className="panel" onSubmit={(e) => void submit(e)} aria-labelledby="cp-title">
        <h2 id="cp-title">{t('pin.title')}</h2>
        <p className="muted">{t(forced ? 'pin.forcedLead' : 'pin.voluntaryLead')}</p>
        {field('currentPin', 'pin.current', cur, setCur, curRef, true)}
        {field('newPin', 'pin.new', next, setNext)}
        {field('repeatPin', 'pin.repeat', again, setAgain)}
        <label className="check">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          <span>{t(show ? 'pin.hide' : 'pin.show')}</span>
        </label>
        <p className="small">{t('pin.hints')}</p>
        <ul className="pin-hints small">
          {HINTS.map(([k, key]) => (
            <li key={k} className={next && !checks[k] ? 'bad' : next ? 'good' : ''}>
              {t(key)}
            </li>
          ))}
          <li>{t('pin.h.easy')}</li>
        </ul>
        <p className="login-err" role="alert">
          {err}
        </p>
        <div className="row">
          <button className="btn primary" type="submit" disabled={!ready}>
            {busy ? t('pin.saving') : t('pin.save')}
          </button>
          {onCancel && (
            <button className="btn" type="button" onClick={onCancel}>
              {t('pin.cancel')}
            </button>
          )}
          <button className="btn" type="button" onClick={onLogout}>
            {t('acct.logout')}
          </button>
        </div>
      </form>
    </main>
  )
}
