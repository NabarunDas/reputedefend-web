# OPS-DEV-R2 — Authenticated catalogue restore (operator runbook)

Code preparation only until ChatGPT authorises hosted execution. No Production changes. No rollback-DEV changes.

## What this restores

| Item | Expected result |
| --- | --- |
| Telloya agreement | `TELLOYA-REVIEW-2026-11-28-B`, body SHA-256 `9e6df517…`, cancel SHA-256 `b6216e17…`, content hash `3594efd8…` |
| Telloya plans/conditions | Basic £49/120m, Growth £79/300m, Pro £120/500m; LOCATION cap 1; no rollover; Guard £9.99; matching condition fingerprints |
| Shared ProfileRelaunch agreements | Six rows `APPROVED` + operative with pinned content hashes and solicitor/owner approval evidence |
| Shared prices / VAT | Five approved prices unchanged; seller `NOT_VAT_REGISTERED` |
| Journey / ops data | Zero customers/enquiries/cases/transactions; zero communications; zero jobs; zero pending outbox |
| Ledger gate | Exactly 130 migrations, head `20261128140000` |

## Exact operator sequence

1. Confirm clean DEV ledger `130` / head `20261128140000` and Admin OTP login already work.
2. Apply the install SQL with the fail-closed target GUC (clean DEV only):

```
psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -c "select set_config('ops.dev_r2_target_project_ref','zxrpyhqjlkkyjphctiam', false)" \
  -f scripts/ops/ops-dev-r2-restore-rpc.sql
```

   - Without that GUC the script raises and changes nothing.
   - The RPC independently pins body / cancellation / composite hashes and exact catalogue mappings.
   - Replay / already_restored re-validate the live catalogue; stale or inconsistent state fails closed (`stale_config`).
3. Isolated Preview env (example branch pin only):
   - `ADMIN_CLEAN_DEV_PREVIEW_AUTH=true`
   - `ADMIN_CLEAN_DEV_PREVIEW_BRANCH=<exact branch>`
   - `ADMIN_CLEAN_DEV_CATALOGUE_RESTORE=true` (absent by default; capability stays closed)
   - `SUPABASE_URL=https://zxrpyhqjlkkyjphctiam.supabase.co` (+ clean DEV keys)
   - communications send/inbound unset, no Stripe live, no Retell keys
4. Sign in as Admin on that Preview.
5. Open `/operations/clean-dev-catalogue-restore`, confirm the clean DEV project ref, and submit the one-time restore form (no browser console required).
6. Read-only verify hashes, counts, and zero journey/ops rows.
7. Repeat must return already_restored/replay only when the live catalogue still matches the exact approved configuration.
8. After successful restore, disable the capability:
   - Remove / unset `ADMIN_CLEAN_DEV_CATALOGUE_RESTORE` on the Preview environment.
   - Apply uninstall with the same target GUC:

```
psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -c "select set_config('ops.dev_r2_target_project_ref','zxrpyhqjlkkyjphctiam', false)" \
  -f scripts/ops/ops-dev-r2-restore-rpc-uninstall.sql
```

   - Keep restore receipts for audit; confirm the Admin page shows capability-disabled.

## Explicit non-goals

- Do not stamp solicitor confirmation sentences or copy old-DEV approval timestamps.
- Restoration attribution is distinct from original legal approval evidence.
- Do not enable Stripe/Resend/Retell.
- Do not remap Production or the default rollback-DEV Preview from this step alone.
- Do not change Vercel project settings to mask Admin build dependency problems.
