# OPS-DEV-R2 — bootstrap `profilerelaunch-clean-dev`

Source-only. Cursor does not execute hosted migrations, set GitHub secrets, edit Vercel, or touch Production. Do not paste secrets into chat or into git.

## Projects

| Role | Name | Ref |
| --- | --- | --- |
| New empty DEV | `profilerelaunch-clean-dev` | `zxrpyhqjlkkyjphctiam` |
| Rollback snapshot (do not change) | `profilerelaunch-dev` | `rmzozuiamjcclvtgutgd` |
| Forbidden | Production | `cxwwekdzkkjjbiyofrov` |

Apply the **full 130** canonical files. Do not invent 127-row parity. Do not use Dashboard `apply_migration`.

## Official CLI (pinned `2.119.0`)

Canonical flags come from `npx supabase@2.119.0 db push --help` (CI runs this). That help lists `--db-url`, `--linked`, `--skip-vault`, and may also list `--project-ref`. OPS-DEV-R2 uses **validated `--db-url` + `--skip-vault` only**. Do not mix `--project-ref` or `--linked` with `--db-url`.

```
supabase db push --include-all --skip-vault --dry-run --db-url "$CLEAN_DEV_SUPABASE_DB_URL" --yes
```

`--db-url` must parse as:

- host `db.zxrpyhqjlkkyjphctiam.supabase.co` port `5432`, user `postgres` (or `postgres.zxrpyhqjlkkyjphctiam`), database `postgres`, `sslmode=require` or `verify-full`
- or pooler `aws-1-eu-west-2.pooler.supabase.com` port `5432`/`6543`, user **exactly** `postgres.zxrpyhqjlkkyjphctiam` (exact host equality only; `aws-0-…` and other pooler regions are refused)

A project ref in the password or query string is not accepted as the target.

## GitHub dispatch vs default branch

See `docs/ops/OPS-DEV-R2-dispatcher-landing.md`. Default branch is `main`. Do **not** merge #487/#507/#509 to expose a button. Land only `.github/workflows/ops-dev-r2-dispatch.yml` in a tiny PR against `main`; it checkouts the operator `source_sha` from #509.

Until then: local operator commands, or `gh workflow run ops-dev-r2-clean-deploy.yml --ref cursor/ops-dev-r2-clean-deploy-414e`.

Always pass `source_sha` = the 40-character #509 commit with 130 Telloya migrations. Never pass `main`/`develop` HEAD as the migration source.

### GitHub environment (operator UI, no values in chat)

1. Repo **Settings → Environments → New environment** named `ops-dev-r2-clean-dev`.
2. Enable **Required reviewers** (owner/ChatGPT).
3. **Add secret** `CLEAN_DEV_SUPABASE_DB_URL` (Postgres URI). Optional: `CLEAN_DEV_SUPABASE_ACCESS_TOKEN` (not used by `--db-url --skip-vault`).
4. **Add environment variable** `APPROVED_SOURCE_SHA` = the reviewed 40-char tip SHA before any `phase=apply` dispatch.
5. Do not store secret values in issues, PR comments, or Cursor chat.

## Migration phases (workflow does not restore catalogue)

| Phase | Who | What |
| --- | --- | --- |
| `dry-run` | GitHub workflow or local CLI | URL parse via validator **exit status**, empty preflight (0 public tables, **migration ledger table absent**, 0 Auth users), pinned CLI `--version`, **mandatory** `db push --dry-run` |
| `apply` | Separate dispatch after reviewing dry-run logs | Same preflight, dry-run again, `source_sha` must equal environment `APPROVED_SOURCE_SHA`, then `db push` without `--dry-run`, then ledger postflight **130 / `20261128140000`** |
| `verify-ledger` | Read-only | Ledger table present + 130 versions / head |

`apply` requires `phase=apply`, `apply_migrations=true`, `confirm_dry_run_reviewed=true`, and `APPROVED_SOURCE_SHA`.

Preflight SQL uses `pg_catalog` only for the migration ledger. It must **not** `SELECT` from `supabase_migrations.schema_migrations` while the table is absent (PostgreSQL 42P01).

Hosted entrypoint: `scripts/ops-dev-r2-hosted.sh` (also invoked by both workflows).

## Local dry-run (no socket)

```
node scripts/ops-dev-r2-clean-deploy.mjs --target=clean-dev --project-ref=zxrpyhqjlkkyjphctiam
printf '%s' "$CLEAN_DEV_SUPABASE_DB_URL" | node scripts/ops-dev-r2-url.mjs --stdin
```

## Approved configuration restore (authenticated Admin procedure)

The migration workflow **does not** restore Telloya or shared agreements. After a clean 130-row ledger those rows are absent or still `SOLICITOR_REVIEW` until this operator phase. Do **not** invent solicitor approval. Do **not** impersonate an Admin session.

Plan printer (no socket; still refuses `--apply`):

```
node scripts/ops-dev-r2-restore-catalogue.mjs --authorise=zxrpyhqjlkkyjphctiam
```

### Preconditions (all required)

1. Hosted ledger is exactly 130 / `20261128140000`.
2. Real Auth user `admin@profilerelaunch.com` on the **new** project with Auth-set `email_confirmed_at` (no SQL forgery, no copied password hashes).
3. `scripts/admin/bind-admin.sql` against clean DEV only.
4. Admin OTP sign-in validated on an isolated clean-DEV Preview (`ADMIN_CLEAN_DEV_PREVIEW_AUTH=true`, branch pin, `SUPABASE_URL=https://zxrpyhqjlkkyjphctiam.supabase.co`).
5. Communications send/inbound, Stripe live, and Retell keys remain unset/disabled on that Preview.
6. Source package fingerprints match:
   - body 9,986 UTF-8 bytes / SHA-256 `9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26`
   - cancellation 888 chars / SHA-256 `b6216e17ec52c2e9a34a127c80d2172495ae5b17b1b7af7970678d198c3e2cf1`
   - `version_ref` `TELLOYA-REVIEW-2026-11-28-B`
   - composite `content_hash` `3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4`

### Operator restore steps (after Auth bind) — do not run until ChatGPT authorises

1. On clean DEV only, apply the operator SQL once (not part of the locked 130 migration inventory):

```
psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f scripts/ops/ops-dev-r2-restore-rpc.sql
```

2. On the isolated clean-DEV Admin Preview only, set `ADMIN_CLEAN_DEV_CATALOGUE_RESTORE=true` (keep Stripe/Resend/Retell off).
3. Sign in as the bound Admin with the real 8-digit OTP session cookie.
4. `POST /api/operations/clean-dev-catalogue-restore` with:
   - same-origin browser `Origin`
   - `Idempotency-Key` UUID
   - JSON `{ "confirm": true, "targetProjectRef": "zxrpyhqjlkkyjphctiam" }`
5. The command calls `admin_ops_dev_r2_restore_approved_catalogue_v1` with the hashed Admin session. That function:
   - independently pins body / cancellation / composite hashes (caller-supplied expected hashes are not trusted)
   - validates ledger `130` / head `20261128140000` and the empty operational-data baseline
   - installs `TELLOYA-REVIEW-2026-11-28-B` + Basic/Growth/Pro plans/conditions (owner `approved_by` only)
   - re-approves the six shared agreements via existing RPCs with **new-environment evidence** (distinct from original solicitor approval)
   - fails closed on concurrency, partial state, disposable fixtures, and hash mismatches
6. Verify read-only: catalogue APPROVED, hashes above, 3 plans, 6 operative shared agreements, 5 prices, seller VAT `NOT_VAT_REGISTERED`, zero customers/enquiries/cases/quotes/subscriptions, **no** `TELLOYA-OPS-DEV-R1-DISPOSABLE`.
7. After success: unset `ADMIN_CLEAN_DEV_CATALOGUE_RESTORE` and apply `scripts/ops/ops-dev-r2-restore-rpc-uninstall.sql`.

Library: `apps/admin/lib/ops/approved-catalogue-package.ts` (runtime-safe) + `dev-clean-approved-config.ts` (PGlite-proven). Hosted mutate remains ChatGPT/operator-owned; Cursor does not execute it.

## Admin authentication

1. In the **new** project Auth UI, create `admin@profilerelaunch.com`.
2. Complete a real confirmation. Do not SQL-set `email_confirmed_at`. Do not copy password hashes.
3. Sign in once. Confirm Auth set `email_confirmed_at`.
4. Run `scripts/admin/bind-admin.sql` against clean DEV only.
5. Validate Admin OTP **before** any Vercel remap.

## Vercel Preview cutover / rollback

Preview only. Do not change Production. Keep Stripe/Resend/Retell flags off.

Cutover after migration + catalogue + Admin sign-in:

1. Record current Preview `SUPABASE_URL` / `SUPABASE_SECRET_KEY` (`https://rmzozuiamjcclvtgutgd.supabase.co`).
2. Set Preview-only URL to `https://zxrpyhqjlkkyjphctiam.supabase.co` and the new secret key.
3. Redeploy. Confirm zero customers/enquiries/cases and Admin sign-in.

Rollback: restore the recorded `rmzozuiamjcclvtgutgd` Preview variables and redeploy. Old DEV data is unchanged.

## Missing operator work (not this PR)

- Create GitHub environment + secrets + required reviewers
- Tiny dispatcher PR to `main` (file only)
- Dispatch dry-run, review logs, dispatch apply
- Auth user + bind-admin + hosted catalogue restore
- Hosted catalogue verify (real pgcrypto `3594efd8…`)
- Vercel Preview env edit
