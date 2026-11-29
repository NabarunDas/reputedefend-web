# OPS-DEV-R1 — reproducible clean DEV boot (source only)

This package prepares a disposable rebuild. It does not reset hosted DEV, create a paid Supabase branch, change Vercel, send email, call Stripe, or touch Production.

## Verified hosted facts (operator, 29 November 2026)

- DEV project: `profilerelaunch-dev` / `rmzozuiamjcclvtgutgd` / PostgreSQL 17 / `eu-west-2`
- Live `schema_migrations`: **127** rows, head `20261128140000`
- Hosted Telloya Service Agreement fingerprint: `TELLOYA-REVIEW-2026-11-28-B` / `3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4`
- Hosted catalogue: Basic/Growth/Pro £49/£79/£120, 120/300/500 minutes, Guard £9.99 per confirmed location, seller VAT `NOT_VAT_REGISTERED`, tax `NOT_APPLICABLE`
- Current hosted DEV remains the **rollback snapshot** until a new isolated environment passes checks

## Source inventory at this branch

Repository `supabase/migrations/` contains **130** SQL files. The recovery manifest marks all 130 `appliedToDev: true`. Live DEV omits three foundation files (issue #190):

- `20260915120000_core_data_foundation_v1.sql`
- `20260915193000_case_intake_transaction_v1.sql`
- `20260916000000_relaunch_guard_data_foundation_v1.sql`

A disposable PGlite rebuild applies all 130 files. Hosted reset must not invent extra ledger rows without ChatGPT reconciliation. `pendingMigrations()` is empty. No migration is `safeToReplay`.

`reconcileVerifiedLiveLedger()` compares source to the 127-row verified live set and reports those three files as `applied_not_in_remote`. That is the known ledger gap, not permission to rewrite hosted history.

## Repeatable catalogue package

Disposable installer (`apps/admin/lib/ops/dev-clean-catalogue.ts`):

- one labelled synthetic Telloya agreement `TELLOYA-OPS-DEV-R1-DISPOSABLE` (not `-B`, not the hosted hash)
- three APPROVED plans and conditions with the owner-approved minors
- LOCATION-scoped Telloya components only (quantity 1)
- seller VAT comes from migration `20261015140000` (`NOT_VAT_REGISTERED`)

The hosted `-B` body is **not** in this repository. Do not invent lawyer approval. Do not copy the disposable hash onto hosted DEV.

## Admin bootstrap

Hosted path: a pre-existing Auth user `admin@profilerelaunch.com` with a real `email_confirmed_at`, then `scripts/admin/bind-admin.sql`. No password copy. No fake confirmation.

Disposable tests may insert a synthetic `auth.users` row **inside PGlite only**.

## CLI

```
node scripts/ops-dev-clean-boot.mjs
node scripts/ops-dev-clean-boot.mjs --target=hosted-dev --project-ref=rmzozuiamjcclvtgutgd
```

Default is dry-run. `--apply` is refused unless `--target=disposable`, and even then the wrapper opens no database socket. Apply exists only in the PGlite test.

Closed: `supabase db reset --remote`, `DISABLE TRIGGER`, `session_replication_role=replica`, `DROP` protected history, hosted `TRUNCATE` of customer tables, Production ref `cxwwekdzkkjjbiyofrov`.

## Preferred cutover (ChatGPT / owner)

1. Keep `profilerelaunch-dev` unchanged as rollback.
2. Create a new isolated DEV branch or project only after cost approval.
3. Replay migrations from source, install the hosted-approved catalogue from operator-held `-B` bytes (not this disposable fixture), bind Admin via Auth.
4. Remap Preview only after validation. Never remap Production from this work.

## Missing prerequisites for hosted cutover

- Exact UTF-8 bytes of `TELLOYA-REVIEW-2026-11-28-B` (not in repo)
- Owner cost approval for a new Supabase branch/project
- Auth Admin confirmation that `admin@profilerelaunch.com` already exists and is verified
- ChatGPT backup/recovery check before any hosted change
