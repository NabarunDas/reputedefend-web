# Telloya marketing — Issue #607 social launch checklist

**This is not a production change.** It records owner-only confirmations that source edits cannot complete. Instagram stays pending until those confirmations land as an explicit registry change.

## Code prepared in this PR

- Shared marketing footer includes a compact **Follow Telloya** group under the existing brand/tagline.
- Registry: YouTube, Facebook, LinkedIn and X are verified external links. Instagram is prepared as a non-navigating icon on `VERCEL_ENV=preview` or `development` only. It uses the same 44×44 tile styling as the other four; there is no visible Pending label. The accessible name may say the profile is unavailable.
- Production, unset and unknown environments omit pending Instagram (fail closed). `NODE_ENV` is not used.
- Organization JSON-LD `sameAs` lists verified profiles only. Unconfirmed Instagram and private demo URLs are omitted.
- No TikTok, no header social links, no floating widgets, no social pixels/SDKs/embeds.

## Signed-out reachability (17 December 2026)

Checked from this environment without signing into owner accounts or posting:

- YouTube `https://www.youtube.com/@TelloyaUK` — public channel (HTTP 200). Full demo remains Private and is not linked.
- Facebook `https://www.facebook.com/TelloyaUK` — public Page (HTTP 200). Advertising restriction review is still pending; this check does **not** show that the ads restriction blocks organic Page access.
- LinkedIn `https://www.linkedin.com/company/telloyauk/` — company page reachable (HTTP 200); some UI still presents a login wall.
- X `https://x.com/TelloyaUK` — HTTP 200 with a normal browser user-agent; automated fetches may see a bot wall.
- Instagram proposed `https://www.instagram.com/telloyauk/` — redirects to login (`/accounts/login/?next=...telloyauk`). Not claimed/verified. Not linked in the footer or `sameAs`.

## Owner launch items (do not do from this PR)

1. Confirm Instagram ownership and the canonical public URL. Only then change the registry entry from `pending` to `verified` and set `href`. Until that change, production must keep omitting Instagram.
2. Recheck Facebook signed-out Page access at launch. Complete or document the advertising restriction review. Do not claim the ads restriction blocks organic Page access unless that is separately verified.
3. Recheck YouTube, LinkedIn and X signed-out destinations. Do not publish the private YouTube demo from this work.
4. Do not add TikTok, personal profiles, placeholder third-party links, or social tracking.
5. Do not change DNS, `TELLOYA_LAUNCHED`, indexing, analytics, enquiry intake, or social-account visibility from this marketing PR.

## Rollback

Revert this marketing branch. No database migration, env change, or social-account change is involved.
