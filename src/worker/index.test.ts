import { describe, expect, it } from 'vitest'
import worker, { type Env } from './index'

const H = 'a'.repeat(64)
const snap = {
  deck: [{ id: 'a|b', kanji: 'a', reading: 'あ', meaning: 'c', sentence: '' }],
  progress: {},
}
function kv() {
  const m = new Map<string, string>()
  const ttl: number[] = []
  const env = {
    TD_SYNC: {
      get: async (k: string) => m.get(k) ?? null,
      put: async (k: string, v: string, o?: { expirationTtl?: number }) => {
        m.set(k, v)
        ttl.push(o?.expirationTtl ?? 0)
      },
    },
  } as unknown as Env
  return { env, ttl }
}
const call = (env: Env, path: string, method = 'GET', body?: string) =>
  worker.fetch(new Request('http://x' + path, { method, body }), env)

describe('worker /api/sync', () => {
  it('put then get roundtrip, no-store, ttl set', async () => {
    const { env, ttl } = kv()
    expect((await call(env, '/api/sync/' + H)).status).toBe(404)
    expect((await call(env, '/api/sync/' + H, 'PUT', JSON.stringify(snap))).status).toBe(200)
    const r = await call(env, '/api/sync/' + H)
    expect(r.headers.get('cache-control')).toBe('no-store')
    const b = (await r.json()) as { deck: unknown[]; updatedAt: string }
    expect(b.deck).toHaveLength(1)
    expect(b.updatedAt).toBeTruthy()
    expect(ttl[0]).toBeGreaterThan(86_400 * 300)
  })
  it('rejects bad hash, method, size, body', async () => {
    const { env } = kv()
    expect((await call(env, '/api/sync/nothex')).status).toBe(400)
    expect((await call(env, '/api/sync/' + H, 'DELETE')).status).toBe(405)
    expect((await call(env, '/api/sync/' + H, 'PUT', 'x'.repeat(1_000_001))).status).toBe(413)
    expect((await call(env, '/api/sync/' + H, 'PUT', 'not json')).status).toBe(400)
    expect(
      (await call(env, '/api/sync/' + H, 'PUT', JSON.stringify({ ...snap, evil: 1 }))).status,
    ).toBe(400)
    const bad = { deck: [{ ...snap.deck[0], kanji: 5 }], progress: {} }
    expect((await call(env, '/api/sync/' + H, 'PUT', JSON.stringify(bad))).status).toBe(400)
    expect((await call(env, '/other')).status).toBe(404)
  })
})
