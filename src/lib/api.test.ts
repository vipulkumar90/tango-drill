import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'

const res = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers })
const mock = (f: () => Response | Promise<Response>) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => f()),
  )
afterEach(() => {
  vi.unstubAllGlobals()
  api.setUnauthorizedHandler(() => {})
})

describe('api client', () => {
  it('sends same-origin credentials and a JSON body, never the PIN anywhere else', async () => {
    mock(() => res(200, { id: 'u1', name: 'A', role: 'user' }))
    await api.login('ABCDE-FGHJK')
    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect(url).toBe('/api/auth/login')
    expect(init.credentials).toBe('same-origin')
    expect(init.body).toBe(JSON.stringify({ pin: 'ABCDE-FGHJK' }))
  })
  it('401 on login is a wrong PIN, not a session drop; 401 elsewhere calls the handler', async () => {
    const h = vi.fn()
    api.setUnauthorizedHandler(h)
    mock(() => res(401))
    await expect(api.login('x')).rejects.toMatchObject({ status: 401 })
    expect(h).not.toHaveBeenCalled()
    await expect(api.progress()).rejects.toMatchObject({ status: 401 })
    expect(h).toHaveBeenCalledOnce()
  })
  it('429 carries Retry-After and maps to minutes', async () => {
    mock(() => res(429, {}, { 'retry-after': '600' }))
    const e = await api.login('x').catch((x) => x)
    expect(e).toBeInstanceOf(api.ApiError)
    expect(e.retryAfter).toBe(600)
    expect(api.errorKey(e)).toEqual({ key: 'acct.locked', n: 10 })
  })
  it('network failure and server errors map to messages', async () => {
    mock(() => Promise.reject(new TypeError('offline')))
    const e = await api.me().catch((x) => x)
    expect(e.status).toBe(0)
    expect(api.errorKey(e).key).toBe('acct.network')
    expect(api.errorKey(new api.ApiError(500))).toEqual({ key: 'acct.server', n: 500 })
  })
  it('rejects a malformed library and accepts a valid one', async () => {
    mock(() =>
      res(200, {
        version: 3,
        words: [{ id: 'a', kanji: '<b>', reading: 'あ', meaning: 'x', sentence: '' }],
      }),
    )
    await expect(api.library()).rejects.toMatchObject({ status: 502 })
    const w = { id: '猫|ねこ', kanji: '猫', reading: 'ねこ', meaning: 'cat', sentence: '' }
    mock(() => res(200, { version: 3, words: [w] }))
    expect(await api.library()).toEqual({ version: 3, words: [w] })
  })
  it('logout 204 resolves', async () => {
    mock(() => res(204))
    await expect(api.logout()).resolves.toBeUndefined()
  })
  it('a request that never answers aborts after the timeout and reports status 0', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_u: string, init: RequestInit) =>
            new Promise((_, rej) =>
              init.signal!.addEventListener('abort', () =>
                rej(new DOMException('x', 'AbortError')),
              ),
            ),
        ),
      )
      const p = api.me().catch((e) => e)
      await vi.advanceTimersByTimeAsync(api.TIMEOUT_MS)
      expect(await p).toMatchObject({ status: 0 })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('library ?have=', () => {
  it('unchanged answer returns null after one tiny request; changed returns the library; no have = plain path', async () => {
    mock(() => res(200, { version: 3, unchanged: true }))
    expect(await api.libraryIfChanged(3)).toBeNull()
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe(
      '/api/library?have=3',
    )
    mock(() => res(200, { version: 4, words: [] }))
    expect(await api.libraryIfChanged(3)).toEqual({ version: 4, words: [] })
    await api.libraryIfChanged(0)
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[1]![0]).toBe('/api/library')
  })
})
