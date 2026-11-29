# OPS-DEV-R2 — Clean DEV Admin Auth Preview (operator instructions)

Code-only preparation for GitHub issue #518. This document does **not** authorise any hosted change. Do not set Vercel variables, change Supabase Auth URL settings, send invitation or OTP emails, or mutate databases until ChatGPT and the owner approve a separate execution step.

## Projects (do not mix)

| Lane | Supabase project ref | Role |
| --- | --- | --- |
| Production | `cxwwekdzkkjjbiyofrov` | Strict pin. Never point Preview Auth here. |
| Rollback DEV | `rmzozuiamjcclvtgutgd` | Default Preview / Development allowlist when clean-DEV opt-in is off. Keep current Preview on this project until a reviewed cutover. |
| Clean DEV | `zxrpyhqjlkkyjphctiam` | New rebuild. Admin Auth only on an explicitly authorised Preview deployment. |

## What the code gate does

`apps/admin/lib/auth/config.ts` opens clean DEV **only** when every condition holds:

1. `VERCEL_ENV=preview` (Production and Vercel Development never open clean DEV through this gate).
2. `ADMIN_CLEAN_DEV_PREVIEW_AUTH=true` (exact string).
3. `ADMIN_CLEAN_DEV_PREVIEW_BRANCH` equals `VERCEL_GIT_COMMIT_REF` exactly (no wildcards).
4. `SUPABASE_URL` hostname is exactly `zxrpyhqjlkkyjphctiam.supabase.co`.

If the opt-in is active, rollback DEV and Production hosts are rejected on that Preview. If the opt-in is off or incomplete, Preview keeps the rollback DEV allowlist only.

Production remains pinned to `cxwwekdzkkjjbiyofrov` regardless of the opt-in variables.

## Isolated test Preview — variables to prepare (do not apply yet)

Create a **new** Preview deployment for a dedicated test branch (example name only: `ops/clean-dev-admin-auth-preview`). Do **not** rewrite the existing develop Preview that still targets rollback DEV.

Preview (Admin) environment variables for that isolated deployment only:

| Variable | Value guidance |
| --- | --- |
| `ADMIN_AUTH_ENABLED` | `true` |
| `ADMIN_CLEAN_DEV_PREVIEW_AUTH` | `true` |
| `ADMIN_CLEAN_DEV_PREVIEW_BRANCH` | Exact git branch name of the isolated Preview (must match `VERCEL_GIT_COMMIT_REF`) |
| `SUPABASE_URL` | `https://zxrpyhqjlkkyjphctiam.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Clean DEV anon / publishable key only |
| `SUPABASE_SECRET_KEY` | Clean DEV service-role / secret key only |

Leave external capabilities disabled on this Preview (communications send, payments live mode, voice, inbound webhooks). Do not copy Production secrets. Do not reuse rollback-DEV keys with the clean-DEV URL.

## Supabase Auth URL Configuration (clean DEV project only)

The clean DEV project currently has Site URL resolving to `localhost:3000`, which broke the invitation deep link. Admin day-to-day sign-in uses a **custom eight-digit email OTP** (`POST /auth/send`, `POST /auth/verify`), not the invitation magic link. Still configure Auth URLs before any new invitation or recovery email:

1. In Supabase → Authentication → URL Configuration for project `zxrpyhqjlkkyjphctiam` only.
2. Set **Site URL** to the HTTPS origin of the isolated clean-DEV Admin Preview (the Vercel branch URL once it exists), never Production (`https://admin.profilerelaunch.com`) and never a rollback-DEV Preview origin without reviewed isolation.
3. Add the same Preview origin under **Redirect URLs**.
4. Do not change Auth URL settings on rollback DEV or Production.

## OTP email prerequisite (report, do not bypass)

Admin OTP delivery goes through Supabase Auth email for `admin@profilerelaunch.com` with `shouldCreateUser: false`. The Auth user and `public.admin_identity` bind on clean DEV are already completed — do not re-invite or re-bind.

Before a live OTP test, confirm the clean DEV project has an approved email delivery path (Supabase Auth SMTP / provider) that may send to the Admin address. Do not bypass OTP verification in code. Do not send real emails from this preparation PR.

## Suggested sequence after ChatGPT review (separate approvals)

1. Merge this Auth-gate PR when approved.
2. Operator creates the isolated Preview branch deployment and sets only the variables above.
3. Operator sets clean DEV Auth Site URL / Redirect URLs to that Preview HTTPS origin.
4. Verify eight-digit OTP send → verify → Admin session on that Preview only.
5. Separately approve catalogue restore onto clean DEV (out of scope here).
6. Later approve any wider Preview cutover; keep rollback DEV configuration until then.

## Explicit non-goals for this PR

- No Vercel Production or existing Preview variable changes from this preparation.
- No Supabase Auth URL mutations from this preparation.
- No database writes, catalogue restore, or Auth user changes.
- No real email sends from CI or from this agent.
- No automatic merge.
