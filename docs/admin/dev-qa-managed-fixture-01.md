# DEV QA Managed fixture setup — RV-26-QATEST

This procedure is for a reviewed, isolated dual-product fixture on canonical hosted DEV. It does **not** create hosted records. Do not run this SQL, seed, or Admin command against hosted DEV without separate owner approval.

Preserve Meadow `RV-26-KVCR8E` / `QT-26-CJURDT` / `SO-26-EQ28YP`. Do not reset, replace, duplicate, or modify those records.

Canonical hosted DEV (`profilerelaunch-clean-dev`, project `zxrpyhqjlkkyjphctiam`) has independently been verified at ledger head `20261226200000` (193 entries). Do not replay applied migrations.

## Designated identity

| Field | Value |
| --- | --- |
| Recovery case | `RV-26-QATEST` |
| Telloya case | `VC-26-QATEST` |
| Business | North Harbour Clinic |
| Location | High Street (dedicated location, not Meadow's) |
| Track | MANAGED on the Recovery case |
| Customer | Isolated dual-product test customer, not Meadow |

The Recovery case, Telloya case, customer, business and location must all be dedicated to this fixture. Do not reuse Meadow identities or share the Meadow location.

## Required records (once approved)

1. One fictional customer with a verified email and a verified business membership.
2. One fictional business named **North Harbour Clinic**.
3. One dedicated location named **High Street**, not shared with Meadow or any live case.
4. One ProfileRelaunch Recovery/Review case with public reference `RV-26-QATEST`, track MANAGED, linked to that customer, business and location.
5. One Telloya case or offer workspace with public reference `VC-26-QATEST` for the same customer and business, so dual-product presentation can be rehearsed without touching Meadow.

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

Do not use hosted Google or live payment for the remaining journey. Use:

- the disposable PGlite walk in `apps/admin/lib/case-journey/managed-acceptance-walk.database.test.ts`
- the CaseFlow rehearsal in `apps/admin/lib/dev-qa/managed-journey-rehearsal.test.ts`

Those cover preparation, submission tracking, outcome verification, conditional success-fee eligibility and closure without real Google or payment activity.
