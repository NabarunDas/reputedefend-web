# Work Package A — commercial offer acceptance (#536 / #537)

Part of the approved premium hybrid Customer Portal programme ([#537](https://github.com/NabarunDas/reputedefend-web/issues/537)).

## Scope

Complete the professional proposal, agreement review, optional additional-usage opt-in, and acceptance experience specified in [#536](https://github.com/NabarunDas/reputedefend-web/issues/536). Delivery PR: [#538](https://github.com/NabarunDas/reputedefend-web/pull/538).

## Design alignment with #537 charter

- Telloya product identity on the offer surface: approved Connected T lockup, forest/night/green/lime/ivory tokens from `apps/customer/app/globals.css` (`--ink`, `--night`, `--green`, `--lime`, `--paper`).
- Commercial surface stays trustworthy and operational: sticky order summary, expandable agreement reader, no cinematic film, no false payment or activation claims.
- Acceptance copy states that accepting records the offer only; secure payment and setup are separate steps.
- Payment CTAs appear only when the existing payment readiness flags/state allow them.
- Shared portal chrome is reused. On offer routes only, the Telloya bar keeps Switch product and omits duplicate Sign out / Recovery nav; setup progress and handover keep standard chrome until Work Package B owns them.
- Request-changes chrome appears only when the Telloya amendment flag permits it.
- Print / save expands (and print CSS unhides) the exact agreement body + cancellation even if the reader was collapsed.

## Route / state matrix (offer)

| Route | Audience | States covered |
| --- | --- | --- |
| `/portal/onboarding/offer/[selector]` | Authenticated portal customer | `ready`, `accepted`, `terms_pending`, `conditions_pending`, `withdrawn`, `expired`, `changed`/`superseded`, `unavailable` |
| `/portal/onboarding/offer/visual` | Development fixture only | `ready` (default), `accepted`, `blocked` via `?state=` |

## Local visual QA

```bash
npm run dev:customer
# open http://localhost:3002/portal/onboarding/offer/visual
# http://localhost:3002/portal/onboarding/offer/visual?state=accepted
# http://localhost:3002/portal/onboarding/offer/visual?state=blocked
```

Widths: 320, 390, 768, 1024, 1062, 1440; also 200% text on the spending-cap control.

## Explicit non-goals

- No schema, price, tax, consent, idempotency, or payment-provider changes.
- No hosted writes, migrations, or Production activation.
- No Work Package B shell rewrite on this branch.
