# Work Package C — integrated UX hardening (#537)

Depends on Work Package A ([#538](https://github.com/NabarunDas/reputedefend-web/pull/538)) and Work Package B ([#539](https://github.com/NabarunDas/reputedefend-web/pull/539)). This package integrates both on `develop`, resolves shared-shell conflicts, hardens cross-surface consistency, and records the final local visual audit.

## Goal

One coherent Customer Portal: cinematic arrival/milestones, clean operational chrome, trustworthy commercial surfaces. No invented live Calls/Enquiries/Usage data. No hosted writes, migrations, or Production changes.

## Integration decisions

| Conflict | Resolution |
| --- | --- |
| `portal-chrome` Telloya bar | WP-B Telloya-wide compact bar (Switch + header Account; no duplicate Sign out / Recovery nav) for offer, setup progress, and setup |
| Visual fixtures | All five: products, offer, onboarding, setup, login — proxy + route inventory + `NODE_ENV.readBy` |
| `globals.css` | Offer block retained; cinematic My Products / onboarding / auth-stage retained; duplicate `.products-hero` redeclaration consolidated |

## Route / state audit (fixture-backed locally)

| Surface | Fixture / route | States exercised | Verified locally |
| --- | --- | --- | --- |
| Login | `/login/visual` | email, code, ended | Yes (WP-B pack) |
| My Products | `/portal/products/visual` | prospect, multi, empty | Yes |
| Offer | `/portal/onboarding/offer/visual` | ready, accepted, blocked | Yes (WP-A pack + integrated) |
| Setup progress | `/portal/onboarding/visual` | action, waiting, empty | Yes |
| Service setup | `/portal/onboarding/setup/visual` | paid, empty | Yes |
| Recovery / cases / docs / messages / payments / Guard / account | authenticated pages + shared primitives | empty / unavailable banners | Code + unit tests; authenticated browser owned by ChatGPT/DEV |

## Implemented vs deferred

### Implemented (supported design scope)

- Shared tokens/primitives and product chrome
- Premium offer acceptance (WP-A)
- Cinematic My Products + discovery art
- Telloya onboarding/setup milestones
- Neutral auth-stage login
- Recovery/Guard/account/billing/messages/documents shared UX polish
- Integrated A+B shell, fixtures, and CSS consolidation

### Deferred (gap backlog — needs durable reads/contracts)

- Live Telloya **Calls / Enquiries / Usage** command centre: delivered in [#545](../customer-portal/work-package-telloya-workspace-545.md) as flag-gated routes + source-only RPCs; hosted apply/activation and authenticated DEV smoke remain ChatGPT / owner
- Authenticated DEV lifecycle smoke (enquiry → offer → payment → setup → workspace): ChatGPT / owner under existing controls
- Production rollout and provider cutovers: out of programme

## Before / after (programme)

| Area | Before | After |
| --- | --- | --- |
| Offer | Functional commercial form | Premium Telloya proposal with sticky summary, expandable printable agreement, honest payment states |
| My Products | Solid emerald hero / abstract discovery | Cinematic console crop + Guard photography + Recovery mark panel |
| Telloya lifecycle | Sparse progress/setup copy | Cinematic milestones + shared ProgressTimeline |
| Chrome | Recovery-centric / duplicated Sign out on Telloya | Product-aware shells; Telloya compact bar; parent Account menu |
| Login | Plain auth card | Auth-stage brand + card, fixture for email/code |

## Local QA commands

```bash
npm run dev:customer
# http://localhost:3002/login/visual
# http://localhost:3002/portal/products/visual
# http://localhost:3002/portal/onboarding/offer/visual
# http://localhost:3002/portal/onboarding/visual
# http://localhost:3002/portal/onboarding/setup/visual

npm run test:customer -- app/portal app/login components/portal-ui lib/brand-assets proxy.test lib/commercial/offer-agreement lib/portal/route-inventory
npm run test --workspace=@profilerelaunch/admin -- lib/release/environment.test.ts
```

Widths: 320, 390, 768, 1024, 1062, 1440; 200% text; `prefers-reduced-motion`.

## Design rationale (short)

Cinematic photography is reserved for hub arrival and verified-payment / progress milestones. Operational lists and forms stay ivory/paper with shared status and timeline primitives so three products feel like one platform without implying live provider state that the portal cannot authorize.

## Integrated review follow-up (agreement / PDF)

After the 1 December 2026 integrated review on #540:

- Structural fixture: `lib/commercial/telloya-approved-agreement-fixture.ts` (`TELLOYA-REVIEW-2026-11-28-B` patterns; cancellation embedded in body)
- `agreementBlocks` supports `###` and bold-only headings; preserves single-newline clauses and original numbering
- Offer PDF uses `offerAgreementSource` (no duplicated cancellation when already in body) and identifies title/versionRef in the branded header
- Order summary: unique heading ids, `totalMinor` + cadence as primary total, short cancellation link (not full legal dump)
- Product identity derived from `offer.product` (Complete is not labelled Telloya-only)
- Coverage: fixture-backed visual + Poppler PDF regression locally; authenticated DEV offer read remains ChatGPT/owner
