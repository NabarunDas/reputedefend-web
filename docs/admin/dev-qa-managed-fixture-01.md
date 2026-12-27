# DEV QA Managed fixture setup — RV-26-QATEST

This procedure is for a reviewed, isolated dual-product fixture on canonical hosted DEV. It does **not** create hosted records. Do not run this SQL, seed, or Admin command against hosted DEV without separate owner approval.

Preserve Meadow `RV-26-KVCR8E` / `QT-26-CJURDT` / `SO-26-EQ28YP`. Do not reset, replace, duplicate, or modify those records.

Canonical hosted DEV (`profilerelaunch-clean-dev`, project `zxrpyhqjlkkyjphctiam`) has independently been verified at ledger head `20261227140000` (197 entries: 196 canonical + 1 DEV-only). Only `20261227160000` is pending. Never replay `20261227140000`. Do not replay applied migrations.

## Designated identity

| Field | Value |
| --- | --- |
| Recovery case | `RV-26-QATEST` |
| Telloya case | `VC-26-QATEST` |
| Business | North Harbour Clinic |
| Location | High Street (dedicated location, not Meadow's) |
| Track | MANAGED on the Recovery case |
| Customer | Isolated dual-product test customer, not Meadow |
| Controlled QA recipient | `harbour@example.com` |

A second designated fictional QA fixture, `RV-26-ZEPMNB` (Harbour QA Two / Harbour QA Two, same controlled recipient, MANAGED), may receive labelled DEV isolated operational templates. Google simulation stays `RV-26-QATEST` only.

The Recovery case, Telloya case, customer, business and location must all be dedicated to this fixture. Do not reuse Meadow identities or share the Meadow location.

Labelled DEV isolated operational templates are allowed only when the server-loaded case, customer, business, location and exact controlled QA recipient match this designated identity. A verified non-Meadow mailbox is not enough. The Admin UI receives a boolean only and must not be given the unmasked recipient.

## Required records (once approved)

1. One fictional customer with verified email `harbour@example.com` and a verified business membership.
2. One fictional business named **North Harbour Clinic**.
3. One dedicated location named **High Street**, not shared with Meadow or any live case.
4. One ProfileRelaunch Recovery/Review case with public reference `RV-26-QATEST`, track MANAGED, linked to that customer, business and location.
5. One Telloya case or offer workspace with public reference `VC-26-QATEST` for the same customer and business, so dual-product presentation can be rehearsed without touching Meadow.
6. Optionally, Harbour QA Two case `RV-26-ZEPMNB` with its own business and location named **Harbour QA Two**, same controlled recipient, not Meadow.

Do not activate real services, submit to Google, collect a payment, or issue a live Manager verification on this fixture.

## Simulation control

Simulated Google Manager access is case-scoped rehearsal only. It:

- resolves the target from `admin_case_authorization_v1` by `caseId`
- refuses a client `caseRef` that does not match the loaded public reference
- refuses Meadow and every non-designated case before any mutation
- does not call `admin_manager_access_command_v1`
- does not write `location_manager_access` `VERIFIED` or `MANAGER_ACCESS_VERIFIED`
- cannot authorise another case at the same location

Hosted Next.js Preview (`VERCEL_ENV=preview`, including `NODE_ENV=production`) is allowed only against the canonical DEV project. Production, unknown environments and non-designated cases fail closed.

## Remaining Managed journey rehearsal

Do not use hosted Google or live payment for the remaining journey. The in-memory simulation Map is only a process-local guard against genuine `VERIFIED` Google writes. It is not evidence that the hosted Managed workflow can be rehearsed.

Runnable remaining-journey rehearsal uses the actual workflow commands on a disposable PGlite database:

```bash
npx vitest run apps/admin/lib/case-journey/managed-acceptance-walk.database.test.ts
```

That walk covers preparation, submission recording, outcome verification, success-fee eligibility, simulated test-mode payment, closure, two verification checks at least 48 hours apart, review reappearance, duplicate invoices, and unsuccessful payments. It does not weaken production authorisation or financial controls.

The CaseFlow suite in `apps/admin/lib/dev-qa/managed-journey-rehearsal.test.ts` checks stored-fact denials only. It is not a hosted end-to-end substitute.

Hosted fixture provisioning for `RV-26-QATEST` / `VC-26-QATEST` is not created by this change. Additive migrations `20261226220000_authorization_request_draft_v1.sql` and `20261226230000_pack_draft_activation_gate_v1.sql` are recorded as applied to hosted canonical DEV. Do not replay them. Do not apply them to Production. Do not seed, reset, or modify Meadow.
