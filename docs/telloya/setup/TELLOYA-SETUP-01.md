# TELLOYA-SETUP-01 — Premium Guided Onboarding Centre and Architecture

## Implementation summary

This phase redesigns the customer post-payment Setup Centre into a premium, guided onboarding surface and documents the shared customer/Admin architecture for later questionnaire work.

**In scope delivered**

- Premium Setup Centre UI at `/portal/onboarding/setup`
- Payment summary from existing handover evidence plus `customer_portal_commercial_payment_confirmation_v1` / receipt when available
- Evidence-based setup journey milestones (no invented completion percentages)
- Questionnaire introduction with honest deferred primary CTA and functional “Help me set up” (`/portal/messages`)
- Shared `QuestionnaireIntro` foundation for SETUP-02
- Recovery manifest reconciled to verified DEV ledger: **136 applied**, head **`20261202200000`**
- Architecture, field-mapping, state model, and SETUP-02 recommendation

**Out of scope (deferred)**

- Questionnaire draft persistence and submission
- Assistance / consultation booking workflow
- Customer preference confirmation from the portal
- Provider configuration, Retell, telephone allocation, activation

No hosted migration, Stripe payment, Production change, or environment variable change is part of this phase.

## Files changed (primary)

| Area | Path |
| --- | --- |
| Setup Centre UI | `apps/customer/app/portal/onboarding/setup/handover-view.tsx` |
| Page + confirmation load | `apps/customer/app/portal/onboarding/setup/page.tsx` |
| Questionnaire foundation | `apps/customer/app/portal/onboarding/setup/questionnaire-intro.tsx` |
| Presentation model | `apps/customer/lib/portal/onboarding/setup-centre.ts` |
| Visual fixture | `apps/customer/app/portal/onboarding/setup/visual/page.tsx` |
| Styles | `apps/customer/app/globals.css` |
| Ledger | `apps/admin/lib/recovery/manifest.ts`, readiness docs/tests |
| Architecture | `docs/telloya/setup/*` |

## Existing framework reuse

| Capability | Reuse |
| --- | --- |
| `customer_portal_setup_handover_v1` / `commercial_setup_handover_v1` | Authoritative setup progress, locations, prefs/config/forwarding projections |
| `customer_portal_commercial_payment_confirmation_v1` | Amount, cadence, internal payment reference, receipt selector |
| `customer_portal_commercial_receipt_v1` | Receipt page |
| Admin begin setup / confirm preferences / confirm AI | Unchanged; Setup Centre does not bypass these gates |
| `commercial_preference_payload_ok_v1` | Target shape for SETUP-02 drafts → confirmation |
| Preference / configuration / setup event tables | Audit trail remains Admin-command driven until portal writes exist |
| Portal messages | Assisted onboarding entry point |
| Telloya emerald / Georgia / lime visual language | Login + payment confirmation patterns |

## Security and authorisation

- Setup Centre remains behind `CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED`, portal session, and ownership-scoped RPCs.
- Confirmation/receipt loads are session-scoped; offer reference is correlation only.
- No questionnaire data is stored in `localStorage`.
- No weakening of payment, membership, versioning, or activation gates.
- Deferred CTAs are disabled rather than linking to non-existent write paths.

## Migration requirements

None for this phase. Manifest only: mark `20261202180000` and `20261202200000` as `appliedToDev: true` to match the verified clean DEV ledger (136 / head `20261202200000`). Do not rewrite migration SQL. Do not apply anything from Cursor.

## Known limitations

- Personalisation questions are introduced but not interactive yet.
- Consultation request is guided toward Help / messages; no booking or Admin task creation yet.
- Preview-and-approve has no customer evidence channel yet; milestone stays honest.
- Plan label “Telloya Basic” is inferred from £49 monthly confirmation evidence when present.

## Recommended scope for TELLOYA-SETUP-02

1. Draft questionnaire persistence (server-side) mapped to preference payload extensions.
2. Save / resume / partial answers / “I’m not sure”.
3. Assistance request + Admin work item without duplicates.
4. Controlled extension of confirmation sources for portal attestation.
5. Customer-visible diff when Admin edits drafts before final confirmation.
6. Keep provider configuration and activation out of SETUP-02 unless separately approved.
