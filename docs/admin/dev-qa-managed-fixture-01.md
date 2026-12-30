# DEV QA Managed fixture setup — RV-26-QATEST

This procedure is for a reviewed, isolated dual-product fixture on canonical hosted DEV. It does **not** create hosted records. Do not run this SQL, seed, or Admin command against hosted DEV without separate owner approval.

Preserve Meadow `RV-26-KVCR8E` / `QT-26-CJURDT` / `SO-26-EQ28YP`. Do not reset, replace, duplicate, or modify those records.

Canonical hosted DEV (`profilerelaunch-clean-dev`, project `zxrpyhqjlkkyjphctiam`) has independently been verified at ledger head `20261228140000` (200 entries: 199 canonical + 1 DEV-only). Source overlay `20261230120000_public_table_privilege_hardening_v1.sql` is pending in the repository and is not applied to hosted DEV. Never replay `20261228140000`. Never replay `20261228120000`. Never replay `20261227160000`. Do not replay applied migrations.

## Designated identity

| Field | `RV-26-QATEST` | `RV-26-ZEPMNB` |
| --- | --- | --- |
| Case ID | `d2d6260d-b248-4052-9a86-1cd4265692b5` | `f00028ee-1c71-4075-9ac3-d2a30153a48b` |
| Customer ID | `a55c4d62-505d-4bdf-a8aa-97642f98741f` | `a55c4d62-505d-4bdf-a8aa-97642f98741f` |
| Business ID | `f1e03d2f-6c04-42ef-9cc4-2f190350bd10` | `b5db9042-3cad-4ced-b64f-299d50477169` |
| Location ID | `86e8a387-ae46-4aee-b967-fe94248c5fda` | `c2bcee98-67b7-4f32-af44-e1e7bd1e0024` |
| Business name | North Harbour Clinic | Harbour QA Two — DEV Fictional |
| Location name | High Street | null (do not rename the record) |
| Track | MANAGED | MANAGED |
| Telloya case | `VC-26-QATEST` | — |

Recipient: server-only environment variable `DEV_QA_OPERATIONAL_RECIPIENT_EMAIL`, configured at deploy time. The repository must not contain a placeholder or personal mailbox. Issuance and dispatch fail closed when the variable is missing. Production refuses isolated templates.

A syntactically valid UUID that is not one of these hosted IDs is not enough. Do not rename or modify database records to satisfy the gate. Google simulation stays `RV-26-QATEST` only. The expanded Managed Review remaining-journey fixture is `RV-26-MRVWQ2` and is designated in `docs/admin/dev-qa-managed-review-fixture-02.md`. Do not reuse QATEST, Harbour QA Two, or Meadow for that rehearsal.

The Recovery case, Telloya case, customer, business and location must all be dedicated to this fixture. Do not reuse Meadow identities or share the Meadow location.

Labelled DEV isolated operational templates are allowed only when the server-loaded case, customer, business and location IDs match this designated identity and the verified recipient matches `DEV_QA_OPERATIONAL_RECIPIENT_EMAIL`. A verified non-Meadow mailbox is not enough. Dispatch validates the persisted communication's linked customer action and agreement version; browser-supplied email subject or body is not authority. The Admin UI receives a boolean only and must not be given the unmasked recipient.

## Required records (once approved)

1. One fictional customer with a verified email matching the deployed `DEV_QA_OPERATIONAL_RECIPIENT_EMAIL` and a verified business membership.
2. One fictional business named **North Harbour Clinic**, ID `f1e03d2f-6c04-42ef-9cc4-2f190350bd10`.
3. One dedicated location named **High Street**, ID `86e8a387-ae46-4aee-b967-fe94248c5fda`, not shared with Meadow or any live case.
4. One ProfileRelaunch Recovery/Review case `RV-26-QATEST` (`d2d6260d-b248-4052-9a86-1cd4265692b5`), track MANAGED, linked to that customer, business and location.
5. One Telloya case or offer workspace with public reference `VC-26-QATEST` for the same customer and business, so dual-product presentation can be rehearsed without touching Meadow.
6. Harbour QA Two case `RV-26-ZEPMNB` (`f00028ee-1c71-4075-9ac3-d2a30153a48b`) with business **Harbour QA Two — DEV Fictional** (`b5db9042-3cad-4ced-b64f-299d50477169`) and location ID `c2bcee98-67b7-4f32-af44-e1e7bd1e0024` whose name is null. Do not rename that location.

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

The isolated remaining-journey Admin harness is no longer open on `RV-26-QATEST`. That preserves QATEST Google-simulation and dual-product history. Remaining-journey notes and the expanded Managed Review rehearsal use `RV-26-MRVWQ2`.

Hosted fixture provisioning for `RV-26-QATEST` / `VC-26-QATEST` is not created by this change. Additive migrations `20261226220000_authorization_request_draft_v1.sql` and `20261226230000_pack_draft_activation_gate_v1.sql` are recorded as applied to hosted canonical DEV. Do not replay them. Do not apply them to Production. Do not seed, reset, or modify Meadow.
