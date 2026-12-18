import { MAX_BYTES, parseSnapshot } from '../lib/backup'

export interface Env {
  TD_SYNC: KVNamespace
}
const TTL = 400 * 86_400 // refreshed on every write
const HASH = /^[0-9a-f]{64}$/

const reply = (status: number, body: unknown = { error: status }, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
  })

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const m = new URL(req.url).pathname.match(/^\/api\/sync\/([^/]*)$/)
    if (!m) return reply(404)
    if (req.method !== 'GET' && req.method !== 'PUT')
      return reply(405, undefined, { allow: 'GET, PUT' })
    const hash = m[1]!
    if (!HASH.test(hash)) return reply(400)
    const key = 's:' + hash

    if (req.method === 'GET') {
      const v = await env.TD_SYNC.get(key)
      return v
        ? new Response(v, {
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          })
        : reply(404)
    }
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return reply(413)
    const text = await req.text()
    if (new TextEncoder().encode(text).length > MAX_BYTES) return reply(413)
    let snap
    try {
      snap = parseSnapshot(JSON.parse(text))
    } catch {
      snap = null
    }
    if (!snap) return reply(400)
    const updatedAt = new Date().toISOString()
    await env.TD_SYNC.put(key, JSON.stringify({ ...snap, updatedAt }), { expirationTtl: TTL })
    return reply(200, { updatedAt })
  },
}
