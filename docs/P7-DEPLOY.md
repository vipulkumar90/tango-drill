# P7 deploy (lead runs these, in order)

Run from `D:\Project\Claude\tango-drill`. Never paste the secrets into a file or chat.

1. Create the database and note the `database_id` it prints:
   `npx wrangler d1 create tango-drill`
2. Put that id into `wrangler.jsonc` (`d1_databases[0].database_id`, replacing `REPLACE_ME`).
3. Apply the schema to the real database:
   `npx wrangler d1 migrations apply tango-drill --remote`
4. Set the secrets (values come from openssl, are piped in, and are never echoed):
   `openssl rand -hex 32 | npx wrangler secret put PIN_PEPPER`
   `openssl rand -hex 24 | npx wrangler secret put ADMIN_BOOTSTRAP_TOKEN`
   Keep a private copy of ADMIN_BOOTSTRAP_TOKEN only until step 6. Changing PIN_PEPPER later invalidates every PIN.
5. Build and deploy: `npm run deploy`
6. Create the first admin ONCE (needs the Origin header; wrong token or an existing admin both answer 404):
   `curl -sS -X POST https://<your-worker-host>/api/auth/bootstrap -H "Origin: https://<your-worker-host>" -H "Content-Type: application/json" -d '{"token":"<ADMIN_BOOTSTRAP_TOKEN>","name":"Cosmic"}'`
   The reply `{"pin":"ABCDE-FGHJK"}` is shown once; store it. Then delete the bootstrap secret:
   `npx wrangler secret delete ADMIN_BOOTSTRAP_TOKEN`
7. Log in in the browser with that PIN, open Admin, create the other users' PINs.
8. The legacy `/api/sync` route and the `TD_SYNC` KV binding are removed from the Worker (`/api/sync/*` now 404s). The old KV namespace can be deleted in the Cloudflare dashboard (Workers & Pages > KV) once Cosmic's old data is no longer needed.

## P8 upgrade (migration 0002: choose your own PIN)
Order matters: apply the migration BEFORE deploying the new Worker (the new code reads `must_change_pin`).
1. `npx wrangler d1 migrations apply tango-drill --remote` (applies `0002_must_change_pin.sql`; column defaults to 0, so existing users are not forced).
2. `npm run deploy`
3. One-off, force the existing admin to choose their own PIN at next login:
   `npx wrangler d1 execute tango-drill --remote --command "UPDATE users SET must_change_pin=1 WHERE role='admin'"`
New users, reset PINs and a freshly bootstrapped admin get `must_change_pin=1` automatically.

Local check without cloud: `npm test` (uses an in-memory SQLite shim and the real migration file).

## Login lockout and recovery
- Limits (15 min window): 5 failed logins per client, 300 failed logins site-wide. A client is the full IPv4 address, or the /64 prefix for IPv6.
- Locked requests answer 429 and write nothing (no audit row, no attempt row). Failed logins also prune `login_attempts` rows older than 1 day.
- If the admin is ever locked out, clear the counters (no redeploy needed):
  `npx wrangler d1 execute tango-drill --remote --command "DELETE FROM login_attempts"`
- The site-wide cap (300 failures / 15 min) can be reached by an attacker with many IPv6 /64s or a proxy pool, locking everyone out repeatably. Mitigate it at the edge (required before public use):

### Cloudflare rate-limiting rule on /api/auth/*
1. Cloudflare dashboard > the zone (or Workers route) > Security > WAF > Rate limiting rules > Create rule.
2. Name `tango-auth`. If incoming requests match: URI Path starts with `/api/auth/`.
3. Characteristics: IP. Rate: 10 requests per 1 minute. Action: Block, duration 10 minutes.
4. Deploy. Check: 11 quick `POST /api/auth/login` from one IP should return Cloudflare's 429 page before the Worker.

Recovery if everyone is locked out (no redeploy):
`npx wrangler d1 execute tango-drill --remote --command "DELETE FROM login_attempts"`
