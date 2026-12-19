import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from './App'
import { Admin } from './Admin'
import { ChangePin } from './ChangePin'
import * as api from '../lib/api'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
let root: Root | undefined
let el: HTMLDivElement
const mount = async (node: React.ReactNode) => {
  el = document.createElement('div')
  root = createRoot(el)
  await act(async () => root!.render(node))
  await settle()
}
const type = async (name: string, v: string) =>
  act(async () => {
    const i = el.querySelector(`input[name=${name}]`) as HTMLInputElement
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v)
    i.dispatchEvent(new Event('input', { bubbles: true }))
  })
const submit = () =>
  act(
    async () =>
      void el
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  )
const btn = (label: string) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === label)!
const click = (b: Element) =>
  act(async () => b.dispatchEvent(new MouseEvent('click', { bubbles: true })))
const alertText = () => el.querySelector('[role=alert]')!.textContent

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  api.setUnauthorizedHandler(() => {})
  api.setMustChangeHandler(() => {})
})

describe('forced PIN change', () => {
  it('gate: mustChangePin shows only the change screen; success enters the app with no re-login; nothing stored or logged', async () => {
    const log = vi.spyOn(console, 'log')
    let must = true
    const calls: string[] = []
    let sent = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(url)
        if (url === '/api/me')
          return json(200, { id: 'u1', name: 'Kid', role: 'user', mustChangePin: must })
        if (url === '/api/auth/change-pin') {
          sent = String(init!.body)
          must = false
          return json(204)
        }
        if (url === '/api/library') return json(200, { version: 1, words: [] })
        if (url === '/api/progress') return json(200, { progress: {} })
        return json(404)
      }),
    )
    await mount(<App />)
    expect(el.querySelector('.tab')).toBeNull()
    expect(el.textContent).toContain('This PIN was given to you')
    expect(calls).not.toContain('/api/library')
    expect(btn('Log out')).toBeTruthy()
    // show/hide toggle
    const inp = () => el.querySelector('input[name=newPin]') as HTMLInputElement
    expect(inp().type).toBe('password')
    await click(el.querySelector('.check input')!)
    expect(inp().type).toBe('text')
    await type('currentPin', 'ABCDEFGHJK')
    await type('newPin', 'maple-train-ocean')
    await type('repeatPin', 'maple-train-oceam')
    await submit()
    expect(alertText()).toBe('The two new PINs do not match.')
    await type('repeatPin', 'maple-train-ocean')
    await submit()
    await settle()
    expect(JSON.parse(sent)).toEqual({ currentPin: 'ABCDEFGHJK', newPin: 'maple-train-ocean' })
    expect(el.querySelector('.tab')).not.toBeNull()
    expect(el.querySelector('input[name=pin]')).toBeNull()
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/ABCDEFGHJK|maple/i)
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/ABCDEFGHJK|maple/i)
  })

  it('maps server errors to messages and keeps the form', async () => {
    const codes: [number, string | undefined, string][] = [
      [400, 'weak_pin', 'not allowed'],
      [409, 'conflict', 'try again'],
      [400, 'bad_pin_format', 'letters and digits'],
      [400, 'pin_unavailable', 'cannot be used'],
      [401, undefined, 'current PIN is wrong'],
    ]
    for (const [status, error] of codes) {
      expect(api.pinErrorKey(new api.ApiError(status, undefined, error))).toBeTruthy()
    }
    let i = 0
    const onSubmit = vi.fn(async () => {
      const [s, e] = codes[i++]!
      throw new api.ApiError(s, undefined, e)
    })
    await mount(<ChangePin forced onSubmit={onSubmit} onLogout={() => {}} />)
    for (const [, , text] of codes) {
      await type('currentPin', 'ABCDEFGHJK')
      await type('newPin', 'maple-train-ocean')
      await type('repeatPin', 'maple-train-ocean')
      await submit()
      expect(alertText().toLowerCase()).toContain(text.toLowerCase())
    }
  })

  it('shows the server hint (EN); clears the error on any field change', async () => {
    const hint = 'Use at least 5 different characters.'
    const onSubmit = vi.fn(async () => {
      throw new api.ApiError(400, undefined, 'weak_pin', hint)
    })
    await mount(<ChangePin forced onSubmit={onSubmit} onLogout={() => {}} />)
    await type('currentPin', 'ABCDEFGHJK')
    await type('newPin', 'maple-train-ocean')
    await type('repeatPin', 'maple-train-ocean')
    await submit()
    expect(alertText()).toContain(hint)
    await type('repeatPin', 'maple-train-oceanx')
    expect(alertText()).toBe('')
  })
  it('api keeps the 400 hint on the typed error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(400, { error: 'weak_pin', hint: 'Avoid runs like 12345678.' })),
    )
    await expect(api.changePin('a', 'b')).rejects.toMatchObject({
      code: 'weak_pin',
      hint: 'Avoid runs like 12345678.',
    })
  })

  it('403 must_change_pin from any call routes to the change screen, not login', async () => {
    api.setMustChangeHandler(vi.fn())
    const h = vi.fn()
    api.setMustChangeHandler(h)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(403, { error: 'must_change_pin' })),
    )
    await expect(api.library()).rejects.toMatchObject({ status: 403, code: 'must_change_pin' })
    expect(h).toHaveBeenCalled()
  })

  it('wrong current PIN (401 on change-pin) does not log out by itself', async () => {
    const u = vi.fn()
    api.setUnauthorizedHandler(u)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/me' ? json(200, { id: 'u1', name: 'K', role: 'user' }) : json(401),
      ),
    )
    await expect(api.changePin('a', 'b')).rejects.toMatchObject({ status: 401 })
    expect(u).not.toHaveBeenCalled()
  })

  it('voluntary: Change PIN button opens the form with Cancel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/me'
          ? json(200, { id: 'u1', name: 'Kid', role: 'user', mustChangePin: false })
          : url === '/api/library'
            ? json(200, { version: 1, words: [] })
            : json(200, { progress: {} }),
      ),
    )
    await mount(<App />)
    expect([...el.querySelectorAll('.tool')].some((b) => b.textContent === 'Change PIN')).toBe(
      false,
    )
    await click([...el.querySelectorAll('.tab')].find((b) => b.textContent === 'Words')!)
    await click(btn('Change PIN'))
    expect(el.querySelector('input[name=currentPin]')).not.toBeNull()
    await click(btn('Cancel'))
    expect(el.querySelector('.tab')).not.toBeNull()
  })
})

const el0 = () =>
  document.getElementById('beside') ??
  Object.assign(document.createElement('div'), { id: 'beside' })

describe('admin PIN modal and own row', () => {
  const users = [
    { id: 'a1', name: 'Boss', role: 'admin', createdAt: '', lastLoginAt: null, disabled: 0 },
    { id: 'u2', name: 'Kid', role: 'user', createdAt: '', lastLoginAt: null, disabled: 0 },
  ]
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/admin/users'
          ? json(200, users)
          : url.startsWith('/api/admin/audit') || url.startsWith('/api/admin/library')
            ? json(200, [])
            : json(200, { id: 'n1', pin: 'ABCDEFGHJK' }),
      ),
    )
  })
  it('own row has no Reset PIN; others do', async () => {
    await mount(<Admin role="admin" meId="a1" deck={[]} onChange={() => {}} />)
    const rows = [...el.querySelectorAll('tbody tr')].filter((r) =>
      r.textContent!.match(/Boss|Kid/),
    )
    expect(rows[0]!.textContent).not.toContain('Reset PIN')
    expect(rows[1]!.textContent).toContain('Reset PIN')
  })
  it('hides Disable on the only active admin, keeps it for others', async () => {
    await mount(<Admin role="admin" meId="a1" deck={[]} onChange={() => {}} />)
    const rows = [...el.querySelectorAll('tbody tr')].filter((r) =>
      r.textContent!.match(/Boss|Kid/),
    )
    expect(rows[0]!.textContent).not.toContain('Disable')
    expect(rows[1]!.textContent).toContain('Disable')
  })
  it('modal: focus on Copy, Tab/Shift+Tab cycle, page inert, Copied state, focus restored', async () => {
    document.body.append(el0())
    await mount(<Admin role="admin" meId="a1" deck={[]} onChange={() => {}} />)
    document.body.append(el)
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('x')) },
    })
    await click(btn('Reset PIN'))
    await click(el.querySelector('.btn.danger')!)
    await settle()
    const [copy, saved] = [btn('Copy PIN'), btn('I saved it')]
    expect(document.activeElement).toBe(copy)
    const tab = (shiftKey: boolean) =>
      act(
        async () =>
          void copy.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }),
          ),
      )
    saved.focus()
    await act(
      async () =>
        void saved.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })),
    )
    expect(document.activeElement).toBe(copy)
    await tab(true)
    expect(document.activeElement).toBe(saved)
    expect(el0().hasAttribute('inert')).toBe(true)
    await click(copy)
    expect(el.querySelector('[role=status]')!.textContent).toContain('Could not copy')
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
    await click(copy)
    expect(copy.textContent).toBe('Copied.')
    await click(saved)
    expect(el0().hasAttribute('inert')).toBe(false)
    el0().remove()
    el.remove()
  })
  it('the PIN modal closes only via "I saved it"', async () => {
    await mount(<Admin role="admin" meId="a1" deck={[]} onChange={() => {}} />)
    await click(btn('Reset PIN'))
    await click(el.querySelector('.btn.danger')!)
    await settle()
    const modal = () => el.querySelector('[role=dialog]')
    expect(modal()!.textContent).toContain(
      'Temporary PIN: the user must choose their own at first login.',
    )
    await act(async () => {
      modal()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      el.querySelector('.modal-back')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(modal()).not.toBeNull()
    await click(btn('I saved it'))
    expect(modal()).toBeNull()
  })
})
