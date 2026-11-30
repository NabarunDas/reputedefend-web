# OPS-DEV-R3 — Clean DEV cutover (ChatGPT checklist)

Code remaps Preview/Development allowlists to clean DEV. ChatGPT applies hosted env and provider wiring. Cursor does not set secrets, mutate hosted databases, send mail, charge payments, or merge.

## Projects (do not mix)

| Lane | Supabase project ref | Role |
| --- | --- | --- |
| Clean DEV (active) | `zxrpyhqjlkkyjphctiam` | All four develop Previews after cutover |
| Rollback DEV | `rmzozuiamjcclvtgutgd` | Untouched emergency remap only |
| Production | `cxwwekdzkkjjbiyofrov` | Strict Production pin. Never use for DEV |

Code accepts clean DEV or rollback DEV on Preview/Development. Production accepts Production only.

## Vercel apps to remap (Preview / develop)

Apply on Preview for: `profilerelaunch-admin`, `profilerelaunch-customer`, `reputedefend-web` (marketing), `telloya-marketing`. Do not change Production env.

### Required Supabase (clean DEV keys only)

| Variable | Value guidance |
| --- | --- |
| `SUPABASE_URL` | `https://zxrpyhqjlkkyjphctiam.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Clean DEV anon / publishable key |
| `SUPABASE_SECRET_KEY` | Clean DEV service-role / secret key |

Do not pair rollback keys with the clean DEV URL.

### Admin Preview extras

| Variable | Value guidance |
| --- | --- |
| `ADMIN_AUTH_ENABLED` | `true` |
| `CUSTOMER_ORIGIN` | Matching customer develop Preview origin (same Vercel team) |
| `ADMIN_CLEAN_DEV_PREVIEW_AUTH` / `ADMIN_CLEAN_DEV_PREVIEW_BRANCH` | Optional legacy; safe to leave or remove. No longer required for Auth |

### Customer Preview extras

| Variable | Value guidance |
| --- | --- |
| `CUSTOMER_AUTH_ENABLED` | `true` when portal/actions should open |
| `CUSTOMER_PORTAL_ENABLED` | As already used for portal |

### Payments (Stripe test mode only)

Reuse existing DEV Stripe test configuration. Keep:

| Variable | Value guidance |
| --- | --- |
| `PAYMENTS_PROVIDER_MODE` | `stripe_test` |
| `STRIPE_SECRET_KEY` | `sk_test_…` / `rk_test_…` only |
| `STRIPE_WEBHOOK_SECRET` | Existing DEV `whsec_…` |
| `AWS_EVIDENCE_BUCKET` | `profilerelaunch-evidence-dev-01` |
| `STRIPE_LIVE_ACTIVATION` | Absent on Preview |

Point Stripe test webhooks at the Admin develop Preview / `dev-hooks.profilerelaunch.com` as already used. No live keys.

### Email (Resend / approved recipients only)

Reuse existing DEV Resend setup. Keep DEV allowlists and approved test recipients. Do not send outside the approved test set. Point Resend webhooks at the develop Admin Preview as today.

### Jobs / dispatch

Existing develop-lane workers (`DEV_PAYMENT_EVENT_WORKER_ENABLED`, `DEV_STRIPE_ONE_SHOT_ENABLED`, mail dispatch flags, OIDC central dispatch) stay as today once `SUPABASE_URL` is clean DEV. Clean DEV has no pg_cron — keep Vercel cron / Admin job routes for background work; add scheduler SQL on clean DEV only if a concrete job requires it after smoke.

### Supabase Auth URL (clean DEV project only)

1. Site URL → Admin develop Preview HTTPS origin (not Production).
2. Redirect URLs → same Admin Preview origin (+ customer Preview if Auth redirects there).
3. Do not change Auth URL settings on rollback DEV or Production.

Admin OTP user `admin@profilerelaunch.com` and identity bind are already present on clean DEV — do not re-invite.

## Smoke after remap (ChatGPT)

1. Admin develop Preview: OTP send/verify for Admin.
2. Marketing Get Help / enquiry persistence on develop Preview.
3. Customer develop Preview: login / portal open with test data.
4. One Stripe test-mode payment path if payments env is armed.
5. Confirm Production still points at `cxwwekdzkkjjbiyofrov` only.

## Emergency rollback

Remap Preview `SUPABASE_*` back to `https://rmzozuiamjcclvtgutgd.supabase.co` and matching rollback keys. No code redeploy required. Leave Production untouched.

## Out of scope for this PR

- No Production env or database changes
- No merge of #487 / #509 stacks
- No new restore UI or frameworks
- Telloya R9–13 product work resumes after this cutover is live
