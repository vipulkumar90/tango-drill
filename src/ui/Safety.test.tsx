import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Admin, ShrinkConfirm } from './Admin'
import { Deck } from './Deck'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })
let root: Root | undefined
let el: HTMLDivElement
const mount = async (node: React.ReactNode) => {
  el = document.createElement('div')
  root = createRoot(el)
  await act(async () => root!.render(node))
  await act(async () => void (await new Promise((r) => setTimeout(r, 30))))
}
const btn = (label: string) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === label)!
const click = (b: Element) =>
  act(async () => b.dispatchEvent(new MouseEvent('click', { bubbles: true })))
const typeIn = (v: string) =>
  act(async () => {
    const i = el.querySelector('.modal input') as HTMLInputElement
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v)
    i.dispatchEvent(new Event('input', { bubbles: true }))
  })

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
})

describe('Safety section', () => {
  it('lists history; Restore needs the typed word, then posts version and baseVersion', async () => {
    const calls: [string, string | undefined][] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push([url, init?.body as string | undefined])
        if (url === '/api/admin/library/history')
          return json(200, [
            {
              version: 7,
              at: '2026-12-01T00:00:00Z',
              actorName: 'Boss',
              wordCount: 120,
              note: null,
            },
          ])
        if (url === '/api/admin/library/restore') return json(200, { version: 9 })
        return json(200, [])
      }),
    )
    const done = vi.fn()
    await mount(
      <Admin
        role="admin"
        meId="a"
        deck={[]}
        onChange={() => {}}
        getVersion={() => 8}
        onRestored={done}
      />,
    )
    expect(el.textContent).toContain('120 words')
    await click(btn('Restore'))
    const go = [...el.querySelectorAll('.modal button')].find((b) => b.textContent === 'Restore')!
    expect((go as HTMLButtonElement).disabled).toBe(true)
    await typeIn('restore')
    expect((go as HTMLButtonElement).disabled).toBe(false)
    await click(go)
    expect(calls.find((c) => c[0].endsWith('/restore'))![1]).toBe(
      JSON.stringify({ version: 7, baseVersion: 8 }),
    )
    expect(done).toHaveBeenCalled()
  })

  it('Change PIN sits at the bottom of Admin', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(200, [])),
    )
    const f = vi.fn()
    await mount(<Admin role="admin" meId="a" deck={[]} onChange={() => {}} onChangePin={f} />)
    await click(btn('Change PIN'))
    expect(f).toHaveBeenCalled()
  })
})

describe('ShrinkConfirm', () => {
  it('accepts the number or DELETE', async () => {
    const yes = vi.fn()
    await mount(<ShrinkConfirm removed={42} total={100} onYes={yes} onCancel={() => {}} />)
    const go = btn('Remove them') as HTMLButtonElement
    expect(el.textContent).toContain('42 of 100')
    expect(go.disabled).toBe(true)
    await typeIn('42')
    expect(go.disabled).toBe(false)
    await typeIn('x')
    await typeIn('DELETE')
    await click(go)
    expect(yes).toHaveBeenCalled()
  })
})

describe('Deck replace mode', () => {
  it('defaults to append once the library is non-empty, even if it loads after mount', async () => {
    const w = { id: 'a', kanji: '本', reading: 'ほん', meaning: 'book', sentence: '' }
    const view = (deck: (typeof w)[]) => <Deck deck={deck} setDeck={() => {}} onDone={() => {}} />
    await mount(view([]))
    await act(async () => root!.render(view([w])))
    await click(btn('Load sample deck'))
    const radios = [...el.querySelectorAll<HTMLInputElement>('input[name=mode]')]
    expect(radios.map((r) => r.checked)).toEqual([false, true])
  })
})
