// Test-only: a tiny D1 shim over node:sqlite so tests run the real SQL and the real migration file.
// Not real D1 (no replication, no size limits, no batch-size limits).
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

class Stmt {
  constructor(
    readonly db: DatabaseSync,
    readonly sql: string,
    readonly params: unknown[] = [],
  ) {}
  bind(...p: unknown[]) {
    return new Stmt(this.db, this.sql, p)
  }
  async first<T = unknown>() {
    return (this.db.prepare(this.sql).get(...this.params) as T | undefined) ?? null
  }
  all<T = unknown>() {
    return this.exec<T>()
  }
  async run() {
    return this.exec()
  }
  exec<T = unknown>() {
    const st = this.db.prepare(this.sql)
    if (/^\s*(select|with)/i.test(this.sql)) {
      return { results: st.all(...this.params) as T[], success: true, meta: { changes: 0 } }
    }
    const r = st.run(...this.params)
    return { results: [] as T[], success: true, meta: { changes: Number(r.changes) } }
  }
}

export function makeDb() {
  const raw = new DatabaseSync(':memory:')
  for (const f of [
    '0001_init',
    '0002_must_change_pin',
    '0003_library_history',
    '0004_user_stats',
    '0005_audit_index',
    '0006_snapshot_parts',
  ])
    raw.exec(readFileSync(new URL(`../../migrations/${f}.sql`, import.meta.url), 'utf8'))
  const db = {
    prepare: (sql: string) => new Stmt(raw, sql),
    async batch(stmts: Stmt[]) {
      raw.exec('BEGIN')
      try {
        const out = stmts.map((s) => s.exec())
        raw.exec('COMMIT')
        return out
      } catch (e) {
        raw.exec('ROLLBACK')
        throw e
      }
    },
  }
  return { db: db as unknown as D1Database, raw }
}
