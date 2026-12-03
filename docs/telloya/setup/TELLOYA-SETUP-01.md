# TELLOYA-SETUP-01 — Premium Guided Onboarding Centre and Architecture

## Implementation summary

This phase redesigns the customer post-payment Setup Centre into a premium, guided onboarding surface and documents the shared customer/Admin architecture for later questionnaire work.

**In scope delivered**

- Premium Setup Centre UI at `/portal/onboarding/setup`
- Payment summary from existing handover evidence plus `customer_portal_commercial_payment_confirmation_v1` / receipt when available
- Authoritative plan label from accepted-offer `conditions.tier` (or handover `plan` when present); never inferred from payment amount
- Evidence-based setup journey milestones (no invented consultation, preview, or telephone-connection completion)
- Questionnaire introduction with honest deferred primary CTA for in-progress subscriptions
- Functional “Contact the setup team” link to the existing ProfileRelaunch contact page (not portal messages; not a structured assistance request)
- Active subscriptions: no questionnaire intro; route to `/portal/telloya`; setup history preserved without fabricating consultation/approval
- Shared `QuestionnaireIntro` foundation for SETUP-02
- Recovery manifest reconciled to verified DEV ledger: **136 applied**, head **`20261202200000`**
- Architecture, field-mapping, state model, and SETUP-02 recommendation

**Out of scope (deferred)**

- Questionnaire draft persistence and submission
- Assistance / consultation booking workflow
- Customer preference confirmation from the portal
- Provider configuration, Retell, telephone allocation, activation
- Exposing `plan` on the customer handover RPC (optional later; offer read covers SETUP-01)

No hosted migration, Stripe payment, Production change, or environment variable change is part of this phase.

## Files changed (primary)

| Area | Path |
| --- | --- |
| Setup Centre UI | `apps/customer/app/portal/onboarding/setup/handover-view.tsx` |
| Page + confirmation / plan load | `apps/customer/app/portal/onboarding/setup/page.tsx` |
| Questionnaire foundation | `apps/customer/app/portal/onboarding/setup/questionnaire-intro.tsx` |
| Presentation model | `apps/customer/lib/portal/onboarding/setup-centre.ts` |
| Handover optional plan field | `apps/customer/lib/portal/onboarding/handover.ts` |
| Visual fixture | `apps/customer/app/portal/onboarding/setup/visual/page.tsx` |
| Styles | `apps/customer/app/globals.css` |
| Ledger | `apps/admin/lib/recovery/manifest.ts`, readiness docs/tests |
| Architecture | `docs/telloya/setup/*` |

## Existing framework reuse

| Capability | Reuse |
| --- | --- |
| `customer_portal_setup_handover_v1` / `commercial_setup_handover_v1` | Authoritative setup progress, locations, prefs/config/forwarding projections |
| Accepted commercial offer (`loadCommercialOffer` / `conditions.tier`) | Authoritative Telloya plan tier for the payment summary |
| Optional handover `plan` | Accepted when the customer projection includes Basic/Growth/Pro/Custom |
| `customer_portal_commercial_payment_confirmation_v1` | Amount, cadence, internal payment reference, receipt selector |
| `customer_portal_commercial_receipt_v1` | Receipt page |
| Admin begin setup / confirm preferences / confirm AI | Unchanged; Setup Centre does not bypass these gates |
| `commercial_preference_payload_ok_v1` | Target shape for SETUP-02 drafts → confirmation |
| Preference / configuration / setup event tables | Audit trail remains Admin-command driven until portal writes exist |
| ProfileRelaunch `/contact` | Functional setup-team contact until SETUP-03 assistance requests |
| Telloya emerald / Georgia / lime visual language | Login + payment confirmation patterns |
| `/portal/telloya` | Operational workspace for active subscriptions |

## Security and authorisation

- Setup Centre remains behind `CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED`, portal session, and ownership-scoped RPCs.
- Confirmation/receipt/offer loads are session-scoped; offer reference is correlation only.
- No questionnaire data is stored in browser storage.
- No weakening of payment, membership, versioning, or activation gates.
- Deferred CTAs are disabled rather than linking to non-existent write paths.
- Customer-facing copy does not claim save/resume, structured assistance requests, or appointment booking are available yet.

## Migration requirements

None for this phase. Manifest only: mark `20261202180000` and `20261202200000` as `appliedToDev: true` to match the verified clean DEV ledger (136 / head `20261202200000`). Do not rewrite migration SQL. Do not apply anything from Cursor.

## Known limitations

- Personalisation questions are introduced but not interactive yet.
- Setup-team contact opens the existing contact page; no booking or Admin task creation yet.
- Preview-and-approve has no customer evidence channel yet; milestone stays honest.
- Consultation completion requires forthcoming consultation evidence; preference confirmation alone does not complete it.
- When neither offer tier nor handover plan is available, the plan label is the honest generic product name (“Telloya” or “Complete”).

## Recommended scope for TELLOYA-SETUP-02

1. Draft questionnaire persistence (server-side) mapped to preference payload extensions.
2. Save / resume / partial answers / “I’m not sure”.
3. Assistance request + Admin work item without duplicates (or SETUP-03 if separately scoped).
4. Controlled extension of confirmation sources for portal attestation.
5. Customer-visible diff when Admin edits drafts before final confirmation.
6. Keep provider configuration and activation out of SETUP-02 unless separately approved.
