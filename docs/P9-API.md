# P9.0 contract: data safety (lean)

Source plan: plans/architecture.md sections C1-C4, C8 (read them; this file wins on conflicts). Goal rule: keep it small. Cosmic is on the Cloudflare Free plan (100k rows written/day, 5M rows read/day, 10 ms CPU per request, 7-day Time Travel).

## Worker (owner: worker agent; src/worker/**, migrations/0003_library_history.sql)
- GET `/api/library?have=<version>` (any logged-in role, not must-change): if `have` equals the stored version answer `{version, unchanged:true}` after reading only the meta row; else the full `{version, words}` as today.
- PUT `/api/admin/library` {baseVersion, words, confirmShrink?:boolean}:
  - Write only changed rows (diff against current rows by id: insert new, update changed, delete missing) in one atomic batch, so a save of an unchanged 5,000-word library writes ~0 rows. Use `INSERT ... ON CONFLICT(id) DO UPDATE` and `DELETE ... WHERE id NOT IN (SELECT value FROM json_each(?))` style single statements where possible (D1 limit: 100 bound params per statement, so bind one JSON text and use json_each).
  - Shrink guard: if words removed > max(20, 10% of current) and `confirmShrink` is not true answer 409 `{error:'shrink_needs_confirm', removed, total}` without writing. Empty `words` on a non-empty library always needs it.
  - Before every successful write that changes anything, store a snapshot of the PREVIOUS library in `library_snapshots(version PK, at, actor_id, actor_name, word_count, note, json TEXT)`; keep the newest 30; plus one per day for 90 days; prune on write. If a snapshot would exceed ~1.5 MB (D1 2 MB row limit) store it chunked or store a compact form (array-of-arrays, no keys); never fail the save because of snapshot size: fall back to a note 'snapshot skipped: too large' and audit it.
  - New version = old + 1. Response `{version, changed:{added,updated,removed}}`.
- GET `/api/admin/library/history` (admin) -> [{version, at, actorName, wordCount, note}] newest first, max 60.
- POST `/api/admin/library/restore` {version, baseVersion} (admin): replaces the library with that snapshot as a NEW version (itself snapshotted first, guard bypassed but audited `library.restore` with counts).
- GET `/api/admin/export` (admin): one JSON document `{exportedAt, schema:2, users:[{id,name,role,createdAt,lastLoginAt,disabled}] (NO pin_hash/token hashes), library:{version,words}, progress:[{userId,wordId,state,updatedAt}], audit:[last 1000]}`; `content-disposition: attachment`. Audit `admin.export`.
- GET `/api/progress` unchanged. PUT `/api/progress`: accepts only entries whose word exists (as today) and now also skips entries with `lastAt === ''`/never answered (drop silently, count in `dropped`). Body cap stays 512 KB but clients will send deltas.
- `progress.write` audit: at most one row per user per UTC day.
- Keep every existing security property: need() gate, must_change gate, Origin check, size caps, role checks, audit without PIN text. Add tests: diff write writes few rows (count via the shim), unchanged save = no row writes, shrink guard, snapshot created and pruned, restore round trip, export contains no hashes, role matrix rows for the 3 new admin routes, `?have=` unchanged path reads only meta.

## Client (owner: client agent; src/lib/storage.ts, account.ts, api.ts (append only), src/ui/useProgressSync.ts, useAccount.ts)
- Progress sync sends only entries with `lastAt !== ''` that changed since the last confirmed push (keep a per-user `td-sync-<id>` marker with last pushed lastAt); on 413 never loop: surface 'sync failed' state.
- Logout safety: if there are unsynced changes, try a flush; if it fails show a confirm "Unsynced progress will be lost on this device: log out anyway?" (default Cancel). Logout never deletes `td-progress-<id>` unless the flush succeeded or the user confirmed.
- Show a small unsynced indicator (dot + title) in the header when changes are pending or the last push failed.
- Library refresh uses `?have=` so an app switch costs one tiny request when nothing changed.
- 'Reset progress' (Words) bumps nothing server-side yet: keep behaviour but make sure the next sync does not resurrect old server rows: implement by pushing a reset marker per contract of plans/architecture.md D5 ONLY if it is small; otherwise leave a TODO note in test-report.md.

## Admin UI (owner: admin-ui agent; src/ui/Admin.tsx, AccountPanel/ChangePin placement, account.css, i18n small insertions)
- Move 'Change PIN' out of the header: place it at the bottom of the Admin screen ("Your account" section); normal users (no Admin tab) get it at the bottom of the Words screen until a Me tab exists. Header keeps: name, Log out, language, theme.
- The "upload my local deck" banner: keep but make 'Not now' collapse it into a small persistent line ("Your old local deck is still in this browser: Upload") instead of vanishing, while the server library is empty or smaller than the local deck.
- Library history panel: list from /api/admin/library/history with Restore (typed confirm), 'Download full backup' button (calls /api/admin/export), shrink-confirm dialog when the PUT answers shrink_needs_confirm (shows removed/total, requires typing the number or 'DELETE'), error toasts. Keep it plain and small: one 'Safety' section in Admin.
- Create-user form: add a hint "Create a second admin as a sealed backup (store its PIN in a password manager)".
- The Deck screen "replace" mode must never be the default when the server library is non-empty.

## Shared rules
- No new dependencies. Storage keys `td-` prefixed. Respect docs/P7-API.md addenda. Do not deploy, do not touch the cloud, do not commit. Append your section to test-report.md (append only, re-read right before writing).
