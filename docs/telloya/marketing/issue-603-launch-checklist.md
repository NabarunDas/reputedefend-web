# Telloya marketing — Issue #603 launch checklist

**This is not a production change.** It records owner-only steps that source edits cannot complete.

## Code prepared in this PR

- Canonical hostname in metadata remains `https://telloya.com`.
- Robots, sitemap, `X-Robots-Tag` and `noindex` stay closed unless `VERCEL_ENV=production`, `TELLOYA_LAUNCHED=true`, **and** the published legal notices no longer contain draft or non-operating-deletion markers.
- Customer Login uses the Production portal only when `VERCEL_ENV=production`. Develop Preview always uses the DEV Customer Portal, including when `TELLOYA_LAUNCHED=true`. Non-approved previews omit the login link. Indexing remains a separate legal publication gate.
- Enquiry submission stays behind `TELLOYA_ENQUIRY_ENABLED` (default off). HTTP smoke asserts the prelaunch panel, not a live form.
- Analytics stays production-only and consent-gated. Measurement IDs are unchanged.
- Legal notices remain drafts. Automatic 90-day deletion is still described as not operating.
- `launchedLegalPublicationReady()` / `currentLegalNoticesPublicationReady()` fail while those drafts remain. A public-launch HTTP smoke with `TELLOYA_LAUNCHED=true` stays noindex until the notices themselves are approved. There is no opt-in smoke flag.

## Owner infrastructure (do not do from this PR)

1. Bind `telloya.com` and `www.telloya.com` on the Telloya Vercel project, with HTTPS and www → apex (or the reverse) once counsel agrees the hostname.
2. Confirm the production customer portal URL. Do not point public visitors at the DEV portal after launch.
3. Enable `TELLOYA_LAUNCHED=true` only on Vercel Production after legal, enquiry and search decisions.
4. Configure production enquiry credentials and run approved isolated delivery tests before `TELLOYA_ENQUIRY_ENABLED=true`.
5. Confirm GA4 measurement for production, Search Console, and the live sitemap once indexing is intended.
6. Do not change DNS, environment protection, or indexing from a marketing-copy PR.

## Rollback

Revert this marketing branch or the Telloya marketing deployment. No database migration is involved. Enquiry intake remains off unless the owner separately enables it.
