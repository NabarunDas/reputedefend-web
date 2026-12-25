# Cloudflare Turnstile (Telloya and ProfileRelaunch marketing)

Managed-mode bot protection for public enquiry and OTP-send surfaces. This document is the operator handoff. It does not create Cloudflare resources, change live Vercel variables, or authorise production enablement.

## What is protected

| Surface | App | Widget action | Server route |
| --- | --- | --- | --- |
| ProfileRelaunch homepage enquiry | marketing / ProfileRelaunch | `marketing_enquiry` | `POST /api/enquiry` with `source: "homepage"` |
| ProfileRelaunch contact form | marketing / ProfileRelaunch | `marketing_contact` | `POST /api/enquiry` with `source: "contact"` |
| ProfileRelaunch Get Help case intake | marketing / ProfileRelaunch | `marketing_case_intake` | `POST /api/enquiry` with `source: "get-help"` |
| Telloya enquiry | marketing / Telloya | `telloya_enquiry` | `POST /api/telloya/enquiry` |
| Personalised demonstration request | marketing / Telloya | `telloya_demo` | `POST /api/telloya/enquiry` with `requestIntent: "personalised-demo"` |
| Admin login OTP send and resend | admin | `admin_login` | `POST /auth/send` |
| Customer portal login OTP | customer | `customer_login` | `POST /api/portal/auth/start` |
| Customer portal OTP resend | customer | `customer_login_resend` | `POST /api/portal/auth/resend` |
| Invited customer login OTP | customer | `customer_invite` | `POST /api/portal/auth/invite/start` |
| Invited customer OTP resend | customer | `customer_invite_resend` | `POST /api/portal/auth/invite/resend` |

Ordinary page navigation, existing authenticated sessions, OTP verification, provider webhooks, background jobs, Stripe, Retell, Asterisk ingest, and signed action-link commands are not challenged.

## Widget configuration (Cloudflare dashboard)

Create **four** widgets, one per app, each in **Managed** mode:

- Appearance: interaction-only (the code sets `appearance: "interaction-only"` and `execution: "execute"`).
- Pre-clearance: off.
- Domains: exactly the hostnames that will be listed in `*_TURNSTILE_HOSTNAMES` for that app.
- Do not reuse a site key across Telloya, Admin, Customer, and ProfileRelaunch marketing.

The browser receives only the public site key from a server page. There is no `NEXT_PUBLIC_` Turnstile variable. Invitation tokens, emails, and other personal data are never passed as Turnstile `cdata` and are not written to Turnstile logs.

The widget registers the token waiter before `execute`, waits for the script if the first click happens during load, retries a bounded number of script failures, and does not reuse a previous token. Interactive challenges are not cut off at 15 seconds.

## Environment variables

Each app has four variables. The flag must be the exact string `true` to enable protection. Missing keys or hostnames while the flag is on **fail closed**.

| Variable | Classification | Notes |
| --- | --- | --- |
| `TELLOYA_TURNSTILE_ENABLED` | feature gate | Enquiry and demo submissions |
| `TELLOYA_TURNSTILE_SITE_KEY` | non-secret | Public widget key for Telloya |
| `TELLOYA_TURNSTILE_SECRET_KEY` | provider secret | Server-only Siteverify secret |
| `TELLOYA_TURNSTILE_HOSTNAMES` | non-secret | Comma-separated, for example `telloya.com,www.telloya.com` |
| `ADMIN_TURNSTILE_ENABLED` | feature gate | Admin OTP send |
| `ADMIN_TURNSTILE_SITE_KEY` | non-secret | Public widget key for Admin |
| `ADMIN_TURNSTILE_SECRET_KEY` | provider secret | Server-only |
| `ADMIN_TURNSTILE_HOSTNAMES` | non-secret | For example `admin.profilerelaunch.com` |
| `CUSTOMER_TURNSTILE_ENABLED` | feature gate | Portal and invited OTP send |
| `CUSTOMER_TURNSTILE_SITE_KEY` | non-secret | Public widget key for Customer |
| `CUSTOMER_TURNSTILE_SECRET_KEY` | provider secret | Server-only |
| `CUSTOMER_TURNSTILE_HOSTNAMES` | non-secret | For example `customer.profilerelaunch.com` |
| `MARKETING_TURNSTILE_ENABLED` | feature gate | ProfileRelaunch homepage, contact and Get Help forms |
| `MARKETING_TURNSTILE_SITE_KEY` | non-secret | Public widget key for ProfileRelaunch marketing |
| `MARKETING_TURNSTILE_SECRET_KEY` | provider secret | Server-only Siteverify secret |
| `MARKETING_TURNSTILE_HOSTNAMES` | non-secret | For example `profilerelaunch.com,www.profilerelaunch.com` |

Set these on the matching Vercel project. Do not copy secrets between projects. Do not commit values. Do not reuse `TELLOYA_TURNSTILE_*` credentials on the ProfileRelaunch marketing site.

### DEV

Use **DEV-only** widgets and credentials. Do not copy production secrets into Preview.

1. Create four Managed widgets whose domains match the DEV/Preview hostnames (Telloya, Admin, Customer, ProfileRelaunch marketing).
2. Set that environment's site key, secret, and hostnames first. Leave `*_TURNSTILE_ENABLED` unset.
3. Confirm login, enquiry, OTP verify, and sign-out still work with the flag off. Existing application rate limits stay in force.
4. Set `*_TURNSTILE_ENABLED=true` one app at a time.
5. Official Cloudflare dummy keys are refused outside `NODE_ENV=test`. Do not put them in Vercel.

### Production

Use **separate production** widgets and credentials. Do not reuse DEV site keys or secrets.

1. Production widgets must use live keys and public hostnames. Localhost and `0.0.0.0` are refused when `VERCEL_ENV=production`.
2. Every official dummy sitekey and secret is refused in production.
3. Missing or malformed configuration with the flag on returns 503 to the browser. There is no silent bypass.
4. Do not enable production until DEV has been reviewed independently.
5. Keep Turnstile disabled by default until those keys and hostnames are in place.

## Server verification

`lib/security/turnstile.ts` is server-only. It posts to `https://challenges.cloudflare.com/turnstile/v0/siteverify` with an 8 second timeout, then checks:

- `success === true`
- hostname is in the configured set
- `action` matches the expected widget action
- token length is 1–2048 characters
- `timeout-or-duplicate` is treated as expiry, not success

Existing enquiry rate limits, origin checks, OTP cooldowns, attempt limits, and customer isolation stay in force. Enquiry idempotency still keys on `submissionKey`; a refreshed CAPTCHA token does not create a second enquiry.

## Content Security Policy

Allowed origin is exactly `https://challenges.cloudflare.com` (no path, no `*.cloudflare.com`).

- Telloya: Stream player origin plus Turnstile on `script-src`, `connect-src`, and `frame-src`.
- Root marketing (ProfileRelaunch): Turnstile on `script-src`, `connect-src`, and `frame-src`.
- Admin and Customer: Turnstile on `script-src`, `connect-src`, and `frame-src`. Controlled-test documents still add only `https://api.retellai.com` to `connect-src`.

## Rollout

1. Configure keys and hostnames in DEV Vercel. Do not set the enabled flags yet.
2. Deploy this change.
3. Enable Telloya, then Admin, then Customer, then ProfileRelaunch marketing (`MARKETING_TURNSTILE_ENABLED`) on DEV.
4. Confirm enquiry/demo submit, admin send/resend, customer start/resend, invited start/resend, and that OTP verify and sign-out still work.
5. Production enablement is a separate owner decision after independent review.

## Rollback

Set the relevant `*_TURNSTILE_ENABLED` variable to anything other than `true` (or unset it) and redeploy if the process reads it at boot. Existing rate limits continue to apply. No schema change is required. Do not delete keys until the flag is off.

## Uncovered public OTP-sending endpoint

`POST /api/action/otp` (`apps/customer/lib/action/http.ts` `sendOtp`, RPC `customer_action_begin_otp_v1`) still sends an OTP for a signed action-link challenge. It is intentionally out of this scope: the visitor already redeemed a single-use action token, origin validation and action OTP limits remain, and Turnstile is not applied. Residual abuse is limited to whoever holds a valid pending action cookie. Treat a later hardening pass as a separate change if that surface should also be challenged.
