# OPS-DEV-R2 — Authenticated catalogue restore (operator runbook)

Code preparation only until ChatGPT authorises hosted execution. No Production changes. No rollback-DEV changes.

## What this restores

| Item | Expected result |
| --- | --- |
| Telloya agreement | `TELLOYA-REVIEW-2026-11-28-B`, body SHA-256 `9e6df517…`, cancel SHA-256 `b6216e17…`, content hash `3594efd8…` |
| Telloya plans/conditions | Basic £49/120m, Growth £79/300m, Pro £120/500m; LOCATION cap 1; Guard £9.99 |
| Shared ProfileRelaunch agreements | Six rows `APPROVED` + operative via existing approval RPCs with new-environment evidence |
| Shared prices / VAT | Five approved prices unchanged; seller `NOT_VAT_REGISTERED` |
| Journey data | Still zero customers/enquiries/cases/transactions |
| Ledger gate | Exactly 130 migrations, head `20261128140000` |

## Exact operator sequence

1. Confirm clean DEV ledger `130` / head `20261128140000` and Admin OTP login already work.
2. Apply `scripts/ops/ops-dev-r2-restore-rpc.sql` once to `zxrpyhqjlkkyjphctiam` only.
   - The RPC independently pins body / cancellation / composite hashes. Caller-supplied expected hashes are not accepted.
   - Anonymous and ordinary authenticated roles cannot execute the RPC (service_role + Admin session only).
3. Isolated Preview env (example branch pin only):
   - `ADMIN_CLEAN_DEV_PREVIEW_AUTH=true`
   - `ADMIN_CLEAN_DEV_PREVIEW_BRANCH=<exact branch>`
   - `ADMIN_CLEAN_DEV_CATALOGUE_RESTORE=true`
   - `SUPABASE_URL=https://zxrpyhqjlkkyjphctiam.supabase.co` (+ clean DEV keys)
   - communications send/inbound unset, no Stripe live, no Retell keys
4. Sign in as Admin on that Preview.
5. `POST /api/operations/clean-dev-catalogue-restore` with confirm payload and Idempotency-Key.
6. Read-only verify hashes, counts, and zero journey rows.
7. Repeat POST must return already_restored/replay without duplicating catalogue rows.
8. After successful restore, disable the capability:
   - Remove / unset `ADMIN_CLEAN_DEV_CATALOGUE_RESTORE` on the Preview environment.
   - Apply `scripts/ops/ops-dev-r2-restore-rpc-uninstall.sql` on clean DEV to drop the temporary RPC.
   - Keep restore receipts for audit; confirm the Admin route returns capability-disabled.

## Explicit non-goals

- Do not stamp solicitor confirmation sentences or copy old-DEV approval timestamps.
- Restoration attribution is distinct from original legal approval evidence.
- Do not enable Stripe/Resend/Retell.
- Do not remap Production or the default rollback-DEV Preview from this step alone.
- Do not change Vercel project settings to mask Admin build dependency problems.
