# Backups

What exists today
- Admin -> Safety: library history (last 30 versions, Restore) and "Download full backup" (users without PIN hashes, library, progress, stats, audit).
- `npm run backup`: raw D1 export to `backups/` (git-ignored, contains hashed PINs; keep private). Needs `npx wrangler login`.
- Cloudflare D1 Time Travel: restore to any minute in the last 7 days on the Free plan (`npx wrangler d1 time-travel restore tango-drill --timestamp <ISO>`).

Not enabled yet (needs the owner)
1. Off-site weekly copy via GitHub Actions: create a PRIVATE repo, add secrets `CLOUDFLARE_API_TOKEN` (D1 Read scope only) and `CLOUDFLARE_ACCOUNT_ID`, then add `.github/workflows/backup.yml`:

```yaml
name: d1-backup
on:
  schedule: [{ cron: '17 18 * * 0' }]
  workflow_dispatch:
permissions: { contents: write }
jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npx wrangler@4 d1 export tango-drill --remote --output "tango-drill-$(date +%F).sql"
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
      - run: |
          git config user.name backup-bot && git config user.email backup-bot@users.noreply.github.com
          git add . && git commit -m "backup $(date +%F)" && git push
```
2. Nightly R2 copy: enable R2 in the Cloudflare dashboard, then add an R2 binding and a cron trigger to the Worker.

Restore: `npx wrangler d1 execute tango-drill --remote --file backups/<file>.sql` into a NEW database first, check it, then point `wrangler.jsonc` at it.
