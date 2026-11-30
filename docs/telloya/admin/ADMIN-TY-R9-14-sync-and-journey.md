# ADMIN-TY-R9-14 — Sync #487 with clean DEV and finish demo-to-offer journey

## Cursor deliverable (this PR tip)

- Merged latest `develop` (including OPS-DEV-R3 #522 clean DEV pins) into `cursor/telloya-admin-e2e-preview-20261112`.
- Telloya enquiry page: Mark demo booked / Complete demo stay primary for `source=telloya`; legacy Product → Customer → Business → Locations wizard is Advanced-only before and after demo.
- Personalised offer workspace surfaces a single contact-verification next step (mark ready / send invitation via existing invitation path) when authority is pending contact proof.
- Source migrations remain 130 files ending at `20261128140000` — matches clean DEV hosted baseline. No new migration in this round. Do not replay applied Tip migrations.

## ChatGPT Preview prerequisites (no secrets in this doc)

On **Admin develop / this branch Preview only** (never Production):

| Variable / setting | Guidance |
| --- | --- |
| `SUPABASE_URL` / keys | Clean DEV `zxrpyhqjlkkyjphctiam` (OPS-DEV-R3 checklist) |
| `TELLOYA_ADMIN_JOURNEY_ENABLED` | Exact `true` so Mark demo booked / Complete demo write |
| Invitation / Resend | Existing DEV invitation dispatch + approved test recipients only |
| Stripe | Test mode only; Telloya Checkout still needs existing Telloya TEST authorisation when charging |
| Hosted enquiry | Do not alter Cursor-owned test enquiry `TY-26-Z8MUE7` from this code pass |

## Boundaries

Cursor: code/tests/CI only. ChatGPT: review, merge, deploy, hosted config, smoke. No Production writes.
