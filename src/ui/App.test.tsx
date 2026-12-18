import { describe, expect, it } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { App } from './App'
import { SAMPLE_DECK } from '../data/sample'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia

describe('App smoke', () => {
  it('shows the deck screen when empty, and a question when a deck exists', async () => {
    localStorage.clear()
    const el = document.createElement('div')
    const root = createRoot(el)
    await act(async () => root.render(<App />))
    expect(el.textContent).toContain('Build your deck')
    await act(async () => root.unmount())

    localStorage.setItem('td-deck', JSON.stringify(SAMPLE_DECK))
    const el2 = document.createElement('div')
    const root2 = createRoot(el2)
    await act(async () => root2.render(<App />))
    // Drill waits for the lazy look-alike dictionary: poll, letting React flush between tries
    for (let i = 0; i < 100 && !el2.querySelector('[role=radio]'); i++)
      await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(el2.querySelectorAll('[role=radio]').length).toBe(4)
    await act(async () => root2.unmount())
  }, 20000)
})
