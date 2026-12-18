// Minimal typing for the Node built-in used only by the test D1 shim.
declare module 'node:sqlite' {
  export class StatementSync {
    all(...p: unknown[]): Record<string, unknown>[]
    get(...p: unknown[]): Record<string, unknown> | undefined
    run(...p: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  }
  export class DatabaseSync {
    constructor(path: string)
    exec(sql: string): void
    prepare(sql: string): StatementSync
  }
}
