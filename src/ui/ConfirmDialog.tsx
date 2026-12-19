import { useEffect, useRef } from 'react'
import './account.css'

/** Small modal: focus starts on the safe button, Tab stays inside, Escape = stay. Replaces native confirm(). */
export function ConfirmDialog({
  title,
  body,
  stay,
  leave,
  onChoose,
}: {
  title: string
  body: string
  stay: string
  leave: string
  onChoose: (leave: boolean) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const safe = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    safe.current?.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return onChoose(false)
    if (e.key !== 'Tab') return
    const f = [...box.current!.querySelectorAll<HTMLElement>('button')]
    const edge = e.shiftKey ? f[0] : f[f.length - 1]
    if (document.activeElement === edge || !box.current!.contains(document.activeElement)) {
      e.preventDefault()
      ;(e.shiftKey ? f[f.length - 1] : f[0])!.focus()
    }
  }
  return (
    <div className="modal-back" onKeyDown={key}>
      <div
        ref={box}
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cd-title"
        aria-describedby="cd-body"
      >
        <h2 id="cd-title">{title}</h2>
        <p id="cd-body">{body}</p>
        <div className="row">
          <button ref={safe} className="btn primary" onClick={() => onChoose(false)}>
            {stay}
          </button>
          <button className="btn danger" onClick={() => onChoose(true)}>
            {leave}
          </button>
        </div>
      </div>
    </div>
  )
}
