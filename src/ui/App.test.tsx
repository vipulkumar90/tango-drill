import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App, Main, navFor } from './App'
import { AdminOnly } from './Admin'
import { Login } from './Login'
import { ConfirmDialog } from './ConfirmDialog'
import { ApiError } from '../lib/api'
import { SAMPLE_DECK } from '../data/sample'
import { st } from '../lib/testkit'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })
/** Routes by path; `me` null = signed out. */
function server(
  me: { id: string; name: string; role: string } | null,
  words = SAMPLE_DECK,
  progress = {},
) {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      if (url === '/api/me') return me ? json(200, me) : json(401)
      if (url === '/api/auth/login') return json(200, { id: 'u1', name: 'Kid', role: 'user' })
      if (url === '/api/auth/logout') return json(204)
      if (url === '/api/library') return json(200, { version: 1, words })
      if (url === '/api/progress') return json(200, { progress })
      if (url === '/api/stats') return json(200, { v: 1, daily: {}, settings: null })
      return json(404)
    }),
  )
  return calls
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
let root: Root | undefined
let el: HTMLDivElement
const mount = async (node: React.ReactNode) => {
  el = document.createElement('div')
  root = createRoot(el)
  await act(async () => root!.render(node))
  await settle()
}
beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
})
const tabs = () => [...el.querySelectorAll('.tab')].map((b) => b.textContent)

describe('auth UI', () => {
  it('shows the login screen when /api/me is 401, with no secret in storage after a failed try', async () => {
    server(null)
    await mount(<App />)
    expect(el.querySelector('input[name=pin]')).not.toBeNull()
    expect(el.querySelector('.tab')).toBeNull()
  })

  it('login: wrong PIN gives a generic message, lockout gives minutes, PIN is never stored', async () => {
    const submit = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(401))
      .mockRejectedValueOnce(new ApiError(429, 600))
    await mount(<Login onSubmit={submit} />)
    const input = el.querySelector('input')!
    const form = el.querySelector('form')!
    const type = async (v: string) => {
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        set.call(input, v)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(
        async () =>
          void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
      )
    }
    await type('ABCDE-FGHJK')
    expect(submit).toHaveBeenCalledWith('ABCDE-FGHJK')
    expect(el.querySelector('[role=alert]')!.textContent).toBe('That PIN is not right.')
    expect(input.value).toBe('')
    await type('ZZZZZ-ZZZZZ')
    expect(el.querySelector('[role=alert]')!.textContent).toContain('10 minutes')
    expect(JSON.stringify({ ...localStorage })).not.toContain('ZZZZZ')
  })

  it('a user sees no Deck or Admin tab; forcing the screen state shows nothing of them', async () => {
    expect(navFor('user')).toEqual(['drill', 'library', 'words', 'me'])
    server({ id: 'u1', name: 'Kid', role: 'user' })
    await mount(
      <Main me={{ id: 'u1', name: 'Kid', role: 'user' }} signOut={async () => {}} initial="deck" />,
    )
    expect(tabs().join()).not.toMatch(/Deck|Admin/)
    expect(el.textContent).not.toContain('Build your deck')
    await act(async () => root!.unmount())
    await mount(
      <Main
        me={{ id: 'u1', name: 'Kid', role: 'user' }}
        signOut={async () => {}}
        initial="admin"
      />,
    )
    expect(el.textContent).not.toContain('Create user')
  })

  it('AdminOnly renders nothing for a user', async () => {
    await mount(
      <AdminOnly role="user">
        <p>secret</p>
      </AdminOnly>,
    )
    expect(el.textContent).toBe('')
  })

  it('an admin gets Deck and Admin tabs plus name and role badge; a signed-in user sees a question', async () => {
    server({ id: 'a1', name: 'Boss', role: 'admin' })
    await mount(<App />)
    expect(tabs()).toEqual(['Drill', 'Library', 'Words', 'Me', 'Deck', 'Admin'])
    expect(el.querySelector('.who')!.textContent).toContain('Boss')
    await act(async () => root!.unmount())
    server({ id: 'u1', name: 'Kid', role: 'user' })
    await mount(<App />)
    for (let i = 0; i < 100 && !el.querySelector('[role=radio]'); i++)
      await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(el.querySelectorAll('[role=radio]').length).toBe(4)
    expect(tabs().length).toBe(4)
  }, 20000)

  it('logout calls the server, returns to login and clears the user caches', async () => {
    const calls = server({ id: 'u1', name: 'Kid', role: 'user' })
    await mount(<App />)
    expect(localStorage.getItem('td-lib')).not.toBeNull()
    const out = [...el.querySelectorAll('.tool')].find((b) => b.textContent === 'Log out')!
    await act(async () => out.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await settle()
    expect(calls).toContain('POST /api/auth/logout')
    expect(el.querySelector('input[name=pin]')).not.toBeNull()
    expect(localStorage.getItem('td-lib')).toBeNull()
    expect(localStorage.getItem('td-progress-u1')).toBeNull()
  })

  it('logout also removes td-session', async () => {
    server({ id: 'u1', name: 'Kid', role: 'user' })
    await mount(<App />)
    expect(JSON.parse(localStorage.getItem('td-session')!)).toEqual({
      id: 'u1',
      name: 'Kid',
      role: 'user',
    })
    const out = [...el.querySelectorAll('.tool')].find((b) => b.textContent === 'Log out')!
    await act(async () => out.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await settle()
    expect(localStorage.getItem('td-session')).toBeNull()
  })

  it('network error with a cached session starts offline from the cached library; 401 goes to login and drops the cache', async () => {
    localStorage.setItem('td-session', JSON.stringify({ id: 'u1', name: 'Kid', role: 'user' }))
    localStorage.setItem('td-lib', JSON.stringify({ version: 3, words: SAMPLE_DECK }))
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      }),
    )
    await mount(<App />)
    expect(el.querySelector('.badge.offline')?.textContent).toBe('Offline')
    expect(tabs().length).toBe(4)
    expect(el.querySelector('input[name=pin]')).toBeNull()
    await act(async () => root!.unmount())

    server(null) // /api/me answers 401
    await mount(<App />)
    expect(el.querySelector('input[name=pin]')).not.toBeNull()
    expect(localStorage.getItem('td-session')).toBeNull()
  })

  it('no cache and a network error shows login; back online the app leaves offline mode', async () => {
    localStorage.setItem('td-session', JSON.stringify({ id: 'u1', name: 'Kid', role: 'user' }))
    let up = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (!up) throw new TypeError('offline')
        if (url === '/api/me') return json(200, { id: 'u1', name: 'Kid', role: 'user' })
        if (url === '/api/library') return json(200, { version: 1, words: SAMPLE_DECK })
        return json(200, { progress: {} })
      }),
    )
    await mount(<App />)
    expect(el.querySelector('.badge.offline')).not.toBeNull()
    up = true
    await act(async () => void window.dispatchEvent(new Event('online')))
    await settle()
    expect(el.querySelector('.badge.offline')).toBeNull()
    expect(tabs().length).toBe(4)
  })
})

describe('P9 review fixes', () => {
  const admin = { id: 'a1', name: 'Boss', role: 'admin' }
  it('upload my local deck appends to the server library and keeps the local copy until the server confirms', async () => {
    const serverWords = SAMPLE_DECK.slice(0, 3)
    const local = [SAMPLE_DECK[5]!, SAMPLE_DECK[6]!, SAMPLE_DECK[7]!, SAMPLE_DECK[8]!]
    localStorage.setItem('td-deck', JSON.stringify(local))
    let putBody: { words: { id: string }[] } | null = null
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/me') return json(200, admin)
        if (url.startsWith('/api/library')) return json(200, { version: 1, words: serverWords })
        if (url === '/api/admin/library') {
          putBody = JSON.parse(init!.body as string)
          return json(500)
        }
        if (url === '/api/stats') return json(200, { v: 1, daily: {}, settings: null })
        return json(200, { progress: {} })
      }),
    )
    await mount(<App />)
    const btn = () => el.querySelector<HTMLButtonElement>('.notice .btn.primary')!
    await act(async () => btn().click())
    await settle()
    expect(putBody!.words.map((w) => w.id).sort()).toEqual(
      [...serverWords, ...local].map((w) => w.id).sort(), // appended, nothing of the server copy dropped
    )
    expect(localStorage.getItem('td-deck')).not.toBeNull() // PUT failed: local copy kept
  })

  it('logout dialog: safe button focused, Escape stays, Log out anyway leaves', async () => {
    const choose = vi.fn()
    await mount(<ConfirmDialog title="T" body="B" stay="Stay" leave="Leave" onChoose={choose} />)
    const [stay, leave] = [...el.querySelectorAll('button')]
    document.body.append(el) // focus needs a connected node
    await act(async () => stay!.focus())
    expect(document.activeElement).toBe(stay)
    await act(
      async () =>
        void el
          .querySelector('.modal-back')!
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    )
    expect(choose).toHaveBeenLastCalledWith(false)
    await act(async () => leave!.click())
    expect(choose).toHaveBeenLastCalledWith(true)
    el.remove()
  })
})

describe('style: Paper, Glow or Normal', () => {
  it('three choices; only Normal has the light/dark button', async () => {
    server({ id: 'u1', name: 'Kid', role: 'user' })
    await mount(<App />)
    const press = (text: string) =>
      act(async () => {
        const b = [...el.querySelectorAll<HTMLElement>('button, label')].find(
          (x) => x.textContent === text,
        )!
        b.click()
      })
    const html = document.documentElement.dataset
    const toggle = () => el.querySelector('[aria-label*="dark" i], [aria-label*="light" i]')
    await press('Me')
    await press('Glow')
    expect([html.look, html.theme, toggle()]).toEqual(['ink', 'dark', null])
    await press('Paper')
    expect([html.look, html.theme, toggle()]).toEqual(['ink', 'light', null])
    await press('Normal')
    expect([html.look, html.theme]).toEqual(['plain', 'light'])
    expect(toggle()).not.toBeNull()
    await press('Paper')
  })
})

describe('ink beasts', () => {
  const w = SAMPLE_DECK.find((x) => x.kanji === '雰囲気')!
  const past = new Date(Date.now() - 864e5 * 2).toISOString()
  const later = new Date(Date.now() + 864e5 * 90).toISOString()
  /** Everything rests except one word that is one right answer away from being read without help. */
  const almost = (miss: number) => ({
    ...Object.fromEntries(
      SAMPLE_DECK.map((x) => [
        x.id,
        st(x, { box: 2, seen: 9, ivl: 3, dueAt: later, lastAt: past }),
      ]),
    ),
    [w.id]: st(w, { box: 2, seen: 9, ivl: 3, streak: 2, miss, dueAt: past, lastAt: past }),
  })
  const answerRight = async () => {
    const o = [...el.querySelectorAll<HTMLElement>('.option')].find((x) =>
      [w.kanji, w.reading, w.meaning].some((s) =>
        x.querySelector('.face')!.textContent!.includes(s),
      ),
    )!
    await act(async () => o.click())
    await settle()
  }
  const reveal = () => el.querySelector('.reveal')

  it('beating a boss word brings the snake, after the learner moves on and only once', async () => {
    server({ id: 'u1', name: 'Kid', role: 'user' }, SAMPLE_DECK, almost(5))
    await mount(<App />)
    document.body.append(el)
    await answerRight()
    expect(el.querySelector('.win')).not.toBeNull() // the word's own moment first
    expect(reveal()).toBeNull()
    await act(async () => el.querySelector<HTMLElement>('.win-next')!.click())
    await settle()
    expect(reveal()!.textContent).toContain('Snake')
    expect(document.activeElement?.textContent).toBe('Continue')
    await act(async () => reveal()!.querySelector('button')!.click())
    expect(reveal()).toBeNull()
    await act(async () => void (await new Promise((r) => requestAnimationFrame(r))))
    expect(document.activeElement).toBe(el.querySelector('.options, .panel.empty .btn'))
    expect(document.activeElement).not.toBeNull()
    // caught up: the end-of-sitting panel names the rank and the closest beast
    expect(el.querySelector('.rank-line')!.textContent).toContain('Rank E')
    expect(el.querySelector('.rank-line')!.textContent).toContain('Closest to joining you')
    el.remove()
  })

  it('an ordinary word brings nothing', async () => {
    server({ id: 'u1', name: 'Kid', role: 'user' }, SAMPLE_DECK, almost(4))
    await mount(<App />)
    await answerRight()
    await act(async () => el.querySelector<HTMLElement>('.win-next')!.click())
    await settle()
    expect(reveal()).toBeNull()
  })

  it('things earned long ago join quietly; the chosen beast is remembered', async () => {
    server({ id: 'u1', name: 'Kid', role: 'user' }, SAMPLE_DECK, {
      [w.id]: st(w, { box: 2, seen: 9, miss: 7, furigana: false, streak: 3 }),
    })
    await mount(<App />)
    await act(async () =>
      [...el.querySelectorAll<HTMLElement>('.tab')]
        .find((b) => b.textContent!.includes('Me'))!
        .click(),
    )
    await settle()
    expect(reveal()).toBeNull()
    expect(el.querySelectorAll('button.beast')).toHaveLength(1)
    expect(el.querySelectorAll('.beast.locked')).toHaveLength(11)
    expect(el.querySelector('.beasts')!.textContent).not.toContain('Dragon') // a surprise
    await act(async () => el.querySelector<HTMLElement>('button.beast')!.click())
    expect(JSON.parse(localStorage.getItem('td-wear-u1')!)).toEqual({ beast: 'snake' })
  })
})

describe('left open overnight', () => {
  afterEach(() => vi.useRealTimers())
  it('"All caught up" gives way to questions when the app is opened again the next day', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 20) })
    const tomorrow = new Date(2026, 11, 25, 4).toISOString()
    server(
      { id: 'u1', name: 'Kid', role: 'user' },
      SAMPLE_DECK,
      Object.fromEntries(
        SAMPLE_DECK.map((x) => [x.id, st(x, { box: 1, seen: 3, ivl: 1, dueAt: tomorrow })]),
      ),
    )
    await mount(<App />)
    const back = async () => {
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
      await settle()
    }
    expect(el.textContent).toContain('All caught up')
    await back()
    expect(el.textContent).toContain('All caught up')
    vi.setSystemTime(new Date(2026, 11, 25, 8))
    await back()
    expect(el.querySelectorAll('.option')).toHaveLength(4)
  })
})

it('the status bar colour follows the chosen style', async () => {
  const css = document.createElement('style')
  css.textContent = ':root{--bg:#f6f7f6}[data-theme="dark"]{--bg:#070b10}'
  const meta = document.createElement('meta')
  meta.name = 'theme-color'
  document.head.append(css, meta)
  server({ id: 'u1', name: 'Kid', role: 'user' })
  await mount(<App />)
  const press = (text: string) =>
    act(async () =>
      [...el.querySelectorAll<HTMLElement>('button, label')]
        .find((x) => x.textContent === text)!
        .click(),
    )
  await press('Me')
  await press('Glow')
  expect(meta.content).toBe('#070b10')
  await press('Paper')
  expect(meta.content).toBe('#f6f7f6')
  // and when the app opens with a saved style, before anything is pressed
  localStorage.setItem('td-theme', 'dark')
  vi.resetModules()
  await import('./prefs')
  expect(meta.content).toBe('#070b10')
  css.remove()
  meta.remove()
})
