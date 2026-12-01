# Work Package B — Customer Portal transformation (#537)

Part of the approved premium hybrid Customer Portal programme.

## Goal

Shared design system, neutral authentication, My Products hub, Telloya lifecycle (progress + setup), Recovery/Guard workspaces, and shared account/billing/messages/documents surfaces — one coherent platform, no invented live operational data.

## Design principles applied

- Parent ProfileRelaunch identity on login, My Products, account, shared billing/documents
- Product brand dominates authorized Telloya / Recovery / Guard workspaces with compact parent endorsement
- Cinematic identity at arrival and meaningful milestones; clean operational chrome for repeated tasks
- Tokens: forest `#10261F`, night `#001A15`, green `#0A6E3C`, lime `#C5E8B4`, ivory `#F7F8F3`
- No fake calls/metrics, no disabled links disguised as live navigation, no OTP/auth rule changes

## Shared primitives

| Primitive | Location |
| --- | --- |
| Tokens / spacing | `apps/customer/app/globals.css` `:root` |
| `PageHeading`, `StatusPill`, `StateBanner`, `StatePanel`, `ProgressTimeline`, `SupportLinks`, `PortalSection` | `apps/customer/components/portal-ui.tsx` |
| Product chrome | `apps/customer/app/portal/portal-chrome.tsx`, `portal-shell.ts` |
| Account menu | `apps/customer/components/portal-account-menu.tsx` |

## Route / state matrix (fixture-backed)

| Route | Fixture | States |
| --- | --- | --- |
| `/login/visual` | Login | `email` (default), `code`, `ended` |
| `/portal/products/visual` | My Products | `prospect`, `multi`, `empty` |
| `/portal/onboarding/visual` | Setup progress | `action`, `waiting`, `empty` |
| `/portal/onboarding/setup/visual` | Service setup | `paid`, `empty` |

Offer acceptance remains Work Package A ([#536](https://github.com/NabarunDas/reputedefend-web/issues/536) / PR #538). Do not redesign `offer/*` here.

## Deferred / gap backlog

- Live Telloya Calls / Enquiries / Usage command centre: no dedicated authorized routes/loaders in current inventory — design tokens/primitives prepared; expose only when durable reads exist
- Authenticated browser journeys against DEV data: owned by ChatGPT/host integration, not this PR
- Final cross-surface visual hardening: Work Package C after A/B merge

## Brand assets (public allowlist)

Cinematic / discovery art is served from `apps/customer/public/brand/` and must remain listed in `apps/customer/lib/access.ts` `PUBLIC_BRAND_ASSETS` (and mirrored in `proxy.test.ts` / `brand-assets.test.ts`):

- `telloya-cinematic-console.webp` (+ `-mobile`)
- `telloya-cinematic-approved.webp`
- `relaunch-guard-hero.webp`

## Local QA

```bash
npm run dev:customer
# http://localhost:3002/login/visual
# http://localhost:3002/portal/products/visual
# http://localhost:3002/portal/onboarding/visual
# http://localhost:3002/portal/onboarding/setup/visual
```

Widths: 320, 390, 768, 1024, 1062, 1440; 200% text; reduced motion.

Portal-related unit suites: `npm run test:customer -- app/portal app/login components/portal-ui lib/brand-assets proxy.test`
