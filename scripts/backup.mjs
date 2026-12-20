// Full D1 export to backups/tango-drill-<date>.sql (git-ignored). Needs `wrangler login`.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

mkdirSync('backups', { recursive: true })
const out = `backups/tango-drill-${new Date().toISOString().slice(0, 10)}.sql`
execFileSync('npx', ['wrangler', 'd1', 'export', 'tango-drill', '--remote', '--output', out], { stdio: 'inherit', shell: true })
console.log(`saved ${out} (contains hashed PINs: keep it private)`)
