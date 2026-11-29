# OPS-DEV-R2 — bootstrap `profilerelaunch-clean-dev`

Source-only. Cursor does not execute hosted migrations, set GitHub secrets, edit Vercel, or touch Production.

## Projects

| Role | Name | Ref |
| --- | --- | --- |
| New empty DEV | `profilerelaunch-clean-dev` | `zxrpyhqjlkkyjphctiam` |
| Rollback snapshot (do not change) | `profilerelaunch-dev` | `rmzozuiamjcclvtgutgd` |
| Forbidden | Production | `cxwwekdzkkjjbiyofrov` |

The new project starts with zero application tables, zero Auth users, and no migration ledger. Apply the **full 130** canonical files. Do not invent 127-row parity with old DEV. Do not use Dashboard `apply_migration` (it mints new timestamps).

## Official CLI (pinned `2.119.0`)

Never pass `--remote=rmzozuiamjcclvtgutgd` or the Production ref.

```
supabase db push --include-all --dry-run --project-ref=zxrpyhqjlkkyjphctiam --db-url "$CLEAN_DEV_SUPABASE_DB_URL" --yes
```

Remove `--dry-run` only after preflight. Credentials come from GitHub environment `ops-dev-r2-clean-dev`:

| Secret | Purpose |
| --- | --- |
| `CLEAN_DEV_SUPABASE_DB_URL` | Postgres URL that must contain `zxrpyhqjlkkyjphctiam` |
| `CLEAN_DEV_SUPABASE_ACCESS_TOKEN` | Supabase access token for CLI link/push |

GitHub UI: **Settings → Environments → `ops-dev-r2-clean-dev` → Add secret**. Required reviewers should gate the environment. Workflow: `.github/workflows/ops-dev-r2-clean-deploy.yml` (`workflow_dispatch` only). Inputs: `authorise_project_ref=zxrpyhqjlkkyjphctiam`, `apply_migrations=false` until ChatGPT is ready.

Local dry-run (no socket):

```
node scripts/ops-dev-r2-clean-deploy.mjs --target=clean-dev --project-ref=zxrpyhqjlkkyjphctiam
```

## Approved configuration (phase 2, after migrations)

Do **not** install `TELLOYA-OPS-DEV-R1-DISPOSABLE`.

Telloya agreement source of truth:

- `docs/ops/TELLOYA-REVIEW-2026-11-28-B.body.txt` — 9,986 UTF-8 bytes, SHA-256 `9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26` (issue #497 Section A)
- cancellation field — 888 characters, SHA-256 `b6216e17ec52c2e9a34a127c80d2172495ae5b17b1b7af7970678d198c3e2cf1`
- `version_ref` `TELLOYA-REVIEW-2026-11-28-B`
- composite `content_hash` `3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4`
- Owner approval of wording; not solicitor sign-off. New-environment `approved_by` is the bound Admin UUID.

Plans: Basic/Growth/Pro £49/£79/£120, 120/300/500 minutes, one LOCATION, Guard £9.99.

Shared ProfileRelaunch rows come from the 130-file chain (do not clone customer data):

- six `paid_service_agreement_catalogue` bodies/hashes already in SQL
- five `price_versions` (Guided Relaunch £99, Guided Review £59, Managed Relaunch £299, Managed Review £149, Guard £9.99)
- seller VAT `NOT_VAT_REGISTERED`

Those six catalogue rows start as `SOLICITOR_REVIEW`. Re-approve with the existing RPCs and **new-environment evidence**, not by copying old DEV approval timestamps:

1. `admin_confirm_paid_service_agreement_v1` for `PS-2026-10-14.2`
2. `admin_record_owner_paid_service_agreement_approval_v1` for the five 22 October versions

Evidence must be unique (20–500 chars) and must not equal the canned solicitor/owner statement.

## Admin authentication

1. In the **new** project Auth UI, create `admin@profilerelaunch.com`.
2. Complete a real confirmation (magic link / invite). Do not SQL-set `email_confirmed_at`. Do not copy password hashes from old DEV.
3. Sign in once. Confirm `auth.users.email_confirmed_at` is set by Auth.
4. Run `scripts/admin/bind-admin.sql` against clean DEV only.
5. Validate Admin OTP sign-in on a Preview that still points at rollback DEV **or** a throwaway Preview — then remap.

## Vercel Preview cutover / rollback

Preview only. Do not change Production.

Cutover (after migration + catalogue + Admin sign-in succeed):

1. Record current Preview `SUPABASE_URL` / `SUPABASE_SECRET_KEY` (they should still be `https://rmzozuiamjcclvtgutgd.supabase.co`).
2. Set Preview-only URL to `https://zxrpyhqjlkkyjphctiam.supabase.co` and the new project secret key.
3. Redeploy the draft PR Preview. Confirm zero customers/enquiries/cases and Admin sign-in.

Rollback:

1. Restore the recorded `rmzozuiamjcclvtgutgd` Preview URL and secret.
2. Redeploy. Old DEV data is unchanged.

Keep Stripe/Resend/Retell flags off. Do not remap Production.

## Missing operator work (not this PR)

- Create GitHub environment + secrets
- Dispatch the workflow
- Auth user + bind-admin
- Vercel Preview env edit
- Hosted postflight: 130 `schema_migrations` rows, Telloya `content_hash` `3594efd8…` (real pgcrypto, not PGlite stub)
