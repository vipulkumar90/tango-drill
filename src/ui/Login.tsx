import { useRef, useState } from 'react'
import { ApiError, errorKey } from '../lib/api'
import { useT } from './i18n'
import { Seal } from './Seal'
import { Icon } from './icons'
import { useTheme } from './prefs'
import './account.css'

/** The PIN lives only in this component's state: never written to storage or logged. */
export function Login({ onSubmit }: { onSubmit: (pin: string) => Promise<void> }) {
  const t = useT()
  const [theme, setTheme] = useTheme()
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const p = pin.replace(/\s/g, '')
    if (!p || busy) return
    setBusy(true)
    setErr('')
    try {
      await onSubmit(p)
    } catch (x) {
      if (x instanceof ApiError && (x.status === 401 || x.status === 400)) setErr(t('acct.badPin'))
      else {
        const k = errorKey(x)
        setErr(t(k.key, { n: k.n }))
      }
      setPin('')
      setBusy(false)
      input.current?.focus()
    }
  }

  return (
    <main className="login">
      <button
        type="button"
        className="tool login-theme"
        aria-label={t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')}
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={20} />
      </button>
      <Seal className="login-seal" />
      <h1 className="brand">
        <span lang="ja" className="jp">
          単語
        </span>{' '}
        Drill
      </h1>
      <form className="panel" onSubmit={(e) => void submit(e)} aria-labelledby="login-title">
        <h2 id="login-title">{t('acct.title')}</h2>
        <p className="muted">{t('acct.lead')}</p>
        <label className="field">
          <span>{t('acct.pin')}</span>
          <input
            ref={input}
            className="pin-input"
            name="pin"
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            maxLength={80}
            autoFocus
            value={pin}
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? 'login-err' : undefined}
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        <p id="login-err" className="login-err" role="alert">
          {err}
        </p>
        <button className="btn primary" type="submit" disabled={busy || !pin.trim()}>
          {busy ? t('acct.signingIn') : t('acct.signin')}
        </button>
      </form>
    </main>
  )
}
