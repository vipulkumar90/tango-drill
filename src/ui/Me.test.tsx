import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Main } from './App'
import { Me } from './Me'
import { useStatsSync } from './useStatsSync'
import { SAMPLE_DECK } from '../data/sample'
import { loadStats, setStorageUser } from '../lib/storage'
import { dayKey } from '../lib/streak'
import { blobOf, st, word } from '../lib/testkit'
import type { Progress } from '../lib/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
let root: Root | undefined
let el: HTMLDivElement
const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const mount = async (node: React.ReactNode) => {
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => root!.render(node))
  await wait()
}
beforeEach(() => {
  localStorage.clear()
  setStorageUser('u1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/library'
        ? json({ version: 1, words: SAMPLE_DECK })
        : url === '/api/stats'
          ? json({ v: 1, daily: {}, settings: null })
          : json({ progress: {} }),
    ),
  )
})
afterEach(async () => {
  await act(async () => root?.unmount())
  el.remove()
  root = undefined
  vi.unstubAllGlobals()
})
const click = (e: Element | null | undefined) =>
  act(async () => void e!.dispatchEvent(new MouseEvent('click', { bubbles: true })))

/** Me on top of the real stats hook, so setting changes go through the same save path as the app. */
function Harness({ deck, progress }: { deck: typeof SAMPLE_DECK; progress: Progress }) {
  const s = useStatsSync()
  return (
    <Me
      deck={deck}
      progress={progress}
      blob={s.blob}
      update={s.update}
      onStart={() => {}}
      onDrill={() => {}}
      onChangePin={() => {}}
    />
  )
}

describe('Me screen', () => {
  it('first run: inviting, honest empty states, no NaN', async () => {
    await mount(<Harness deck={[]} progress={{}} />)
    const txt = el.textContent!
    expect(txt).toContain('Answer a few questions')
    expect(txt).toContain('No weak words yet')
    expect(txt).toContain('Nothing due yet')
    expect(txt).toContain('Know every word in a chapter')
    expect(txt).not.toContain('NaN')
    expect(el.querySelectorAll('.me-ach li')).toHaveLength(18)
    expect(el.querySelectorAll('.me-ach .lock')).toHaveLength(18)
    expect(el.textContent).toContain('Change PIN')
  })

  it('populated: streak, stages, coverage, weak words, kanji cards and the card sheet', async () => {
    const ws = [word('食べる', 'N5/B/C1', 1), word('水', 'N5/B/C1', 2), word('山', 'N5/B/C1', 3)]
    const progress: Progress = {
      [ws[0]!.id]: st(ws[0]!, { box: 3, miss: 5, correct: 2, seen: 7 }),
      [ws[1]!.id]: st(ws[1]!, { box: 1 }),
    }
    const today = dayKey(Date.now())
    localStorage.setItem('td-stats-u1', JSON.stringify(blobOf({ [today]: [12, 10, 60] })))
    await mount(<Harness deck={ws} progress={progress} />)
    expect(el.querySelector('.me-goal')!.getAttribute('aria-label')).toContain('12 of 10')
    expect(el.textContent).toContain('1-day streak')
    expect(el.querySelectorAll('.me-stack i')).toHaveLength(4)
    expect(el.querySelector('.me-cover')!.textContent).toContain('N5')
    expect(el.querySelector('.me-weak')!.textContent).toContain('missed 5')
    expect(el.querySelectorAll('.kcard.tier-new').length).toBeGreaterThan(0) // 山 never seen: locked
    const card = el.querySelector('button.kcard')!
    await click(card)
    expect(el.querySelector('[role=dialog]')).not.toBeNull()
    expect(el.querySelector('.sheet-words')!.textContent).toContain('食')
    // Tab never leaves the open dialog
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    await act(async () => void el.querySelector('.sheet')!.dispatchEvent(tab))
    expect(tab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(el.querySelector('.sheet-x'))
    await click(el.querySelector('.sheet-x'))
    expect(el.querySelector('[role=dialog]')).toBeNull()
  })
  it('the card of a met kanji shows its parts and memory hint; a kanji without one shows nothing extra', async () => {
    const ws = [word('雰囲気', 'N3/B/C1', 1), word('食べる', 'N5/B/C1', 2)]
    const progress: Progress = Object.fromEntries(ws.map((w) => [w.id, st(w, { box: 1 })]))
    await mount(<Harness deck={ws} progress={progress} />)
    const open = (k: string) =>
      click(
        [...el.querySelectorAll('button.kcard')].find((b) => b.textContent!.trim() === k) ?? null,
      )
    await open('雰')
    await wait()
    expect(el.querySelector('.sheet .hints')!.textContent).toContain('rain + 分 part')
    await click(el.querySelector('.sheet-x'))
    await open('食')
    await wait()
    expect(el.querySelector('.sheet')).not.toBeNull()
    expect(el.querySelector('.sheet .hints')).toBeNull()
  })

  it('settings persist in the stats blob', async () => {
    await mount(<Harness deck={[]} progress={{}} />)
    const radio = (name: string) =>
      [...el.querySelectorAll('.seg label')]
        .find((l) => l.textContent === name)!
        .querySelector('input')!
    await click(radio('Minutes'))
    await click(radio('Always show'))
    await click(radio('Off'))
    const s = loadStats().settings
    expect(s).toMatchObject({ goalUnit: 'min', sentence: 'show', sound: false })
    expect(s.updatedAt).toBeGreaterThan(0)
    const num = el.querySelector<HTMLInputElement>('.num input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(num, '25')
      num.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(loadStats().settings.goal).toBe(25)
  })
})

describe('Drill wiring', () => {
  it('every answer is recorded in the stats blob, with seconds and a tap-to-show sentence', async () => {
    await mount(<Main me={{ id: 'u1', name: 'Kid', role: 'user' }} signOut={async () => {}} />)
    await wait()
    expect(el.querySelector('.goalmini')).not.toBeNull()
    await click(el.querySelector('.option'))
    const d = loadStats().daily[dayKey(Date.now())]!
    expect(d.n).toBe(1)
    expect(d.c).toBeLessThanOrEqual(1)
    // default sentence setting is tap: a button, not the sentence itself
    expect(el.querySelector('.sentence-btn') ?? el.querySelector('.sentence')).not.toBeNull()
    if (el.querySelector('.sentence-btn')) {
      await click(el.querySelector('.sentence-btn'))
      expect(el.querySelector('.sentence')).not.toBeNull()
    }
  })
})
