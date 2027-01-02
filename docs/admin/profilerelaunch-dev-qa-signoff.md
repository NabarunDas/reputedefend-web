# ProfileRelaunch DEV QA sign-off — 28 December 2026

This is the DEV close-out record against `develop` after the independently verified apply of `20261230120000_public_table_privilege_hardening_v1.sql` to canonical DEV. It is not a Production sign-off. It does not authorise hosted SQL, a replay, a Production apply, or Location Monitoring.

## Ledger

Canonical DEV is `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`). Independently recorded on 2 January 2027:

| Fact | Value |
| --- | --- |
| Applied head | `20270102160000` |
| Repository canonical migrations | 207 |
| Hosted ledger entries | 208 (207 applied canonical + 1 DEV-only `20261223232003`) |
| `pendingMigrations()` | empty |
| Flags on `20270102160000` | `appliedToDev: true`, `containsDataChange: false`, `safeToReplay: false` |
| Flags on `20270102140000` | `appliedToDev: true`, `containsDataChange: false`, `safeToReplay: false` |
| Flags on `20270102120000` | `appliedToDev: true`, `containsDataChange: false`, `safeToReplay: false` |

`20270102160000_customer_guard_subscription_authority_current_v1.sql` is applied once to canonical DEV. Connector-generated `20270102131412` was aligned to canonical `20270102160000` without SQL replay. Never replay it. Do not apply it to Production. Hosted ledger is 208 / 207 applied. Independent hosted verification recorded exact body equality for the seven Guard routines, empty `search_path`, public four SECURITY DEFINER and service_role execute only, private three invoker/no execute, all seven no PUBLIC/anon/authenticated execute, five read-only null-argument refusals, and unchanged receipt/operation/offer/consent/attempt fingerprints. No Stripe/provider calls, live authenticated replay, customer data modifications or Production access/write. Not hosted E2E. Independently recorded: 111/111 STABLE invalid-session probes across 37 customer_portal functions (54 NULL + 6 exact unauthorized, 0 other responses; together with 51 earlier distinct probes). This is a precise record, not Gate B sign-off.

`20270102140000_customer_payment_retry_authority_current_v1.sql` is applied once to canonical DEV. Connector-generated `20270102103934` was aligned to canonical `20270102140000` without SQL replay. Never replay it. Do not apply it to Production. That dated overlay checkpoint was hosted 207 (206 applied canonical + DEV-only overlay). Independent hosted verification recorded exact body equality for the five payment-retry routines, empty `search_path`, public service_role execute only, private invoker/no execute, invalid-input reads refused, and unchanged receipt/operation/attempt fingerprints. No Stripe/provider calls, live authenticated replay, customer data modifications or Production access/write. Not hosted E2E.

`20270102120000_customer_evidence_begin_receipt_current_v1.sql` is applied once to canonical DEV. Connector-generated `20270102010325` was aligned to canonical `20270102120000` without SQL replay. That dated overlay checkpoint was hosted 206 (205 applied canonical + DEV-only overlay). Never replay it. Do not apply it to Production. Independently evaluated 4/4 historical stale successful begin receipts refused by the current-authority helper; 0 success; 0 storage authority. Helper-level state-check verification, not live authenticated HTTP replay.

`20270101200000_monitoring_preserve_customer_identity_v1.sql` is applied once to canonical DEV. Connector-generated `20270102000741` was aligned to canonical `20270101200000` without SQL replay. That dated overlay checkpoint was hosted 205 (204 applied canonical + DEV-only overlay). Never replay it. Do not apply it to Production. It does not enable `MONITORING_PERSISTENCE_ENABLED`.

`20270101180000_sequence_function_privilege_hardening_v1.sql` is applied once to canonical DEV. Connector-generated `20270101174016` was aligned to canonical `20270101180000` without SQL replay. That dated overlay checkpoint was hosted 204 (203 applied canonical + DEV-only overlay). Never replay it. Do not apply it to Production.

Never replay `20261231230000`. Do not apply it to Production. Never replay `20261231120000`. Do not apply it to Production. Never replay `20261230120000`. Do not apply it to Production. Independently verified: all 149 application tables retain RLS; effective unnecessary privileges are zero for anon, authenticated and service_role; legitimate service_role DML is unchanged. Never replay `20261228140000`. Do not apply it to Production. Never replay `20261228120000`. Location Monitoring remains disabled.

1 January 2027: `20261231230000_telloya_customer_email_copy_draft_v1.sql` is applied once to canonical DEV. Connector-generated `20270101003535` was aligned to canonical `20261231230000` without SQL replay. All seven new catalogue templates were later approved in DEV via the admin settings UI; 13 earlier catalogue rows were unchanged. Older DRAFT rows remain DRAFT. Do not replay it. Do not apply it to Production.

31 December 2026: overlay `20261231120000_telloya_enquiry_review_historical_access_v1.sql` is applied once to canonical DEV. Do not replay it. Overlay `20261230120000_public_table_privilege_hardening_v1.sql` (Gate B G-B15) remains applied once. That dated G-B15 privilege-overlay checkpoint was hosted 201 (200 applied canonical + DEV-only overlay). Do not replay it. Production remains unchanged. Guard automation remains off. The Google Business Profile API remains inactive. Meadow `RV-26-KVCR8E` is preserved.

## Guided journey

Runnable rehearsal: `apps/admin/lib/case-journey/acceptance-walk.database.test.ts` on a disposable PGlite database that loads the repository migration chain. No hosted DEV or Production connection. No live Stripe charge, Google submission, or outbound customer email.

Result on 28 December 2026: **PASS** (1 test). The walk records intake through evidence, assessment, quote acceptance, test-mode settlement, pack publication, customer submission, `RESTORED`, and closure. Signed-in browser acceptance is **NOT TESTED**.

## Managed journey

Runnable remaining-journey rehearsal: `apps/admin/lib/case-journey/managed-acceptance-walk.database.test.ts` on a disposable PGlite database. CaseFlow stored-fact denials: `apps/admin/lib/dev-qa/managed-journey-rehearsal.test.ts`. Isolated remaining-journey notes and billing gates: `apps/admin/lib/dev-qa/remaining-journey.test.ts` and `remaining-journey-functional.test.ts`.

Result on 28 December 2026: **PASS** (Managed walk 4 tests; remaining-journey and CaseFlow suites 18 tests). The composed walk covers:

- outcome verification (`record_outcome` `RESTORED` / `NOT_RESTORED`)
- success-fee eligibility (`approve_success_fee` after a qualifying outcome; denied before an outcome and after `NOT_RESTORED`)
- simulated test-mode payment (`invoice.paid` with `livemode` omitted)
- closure (`close` after settlement; refused while the fee is unpaid)

No live Google submission. No collectible hosted payment. Google simulation stays `RV-26-QATEST` only. The expanded remaining-journey Managed Review fixture is `RV-26-MRVWQ2`; QATEST, Harbour QA Two and Meadow history stay preserved. Signed-in browser acceptance is **NOT TESTED**.

## Out of scope

Do not apply or replay migrations from this record. Do not deploy to Production. Do not enable Location Monitoring, Guard automation, or the Google Business Profile API. Final production sign-off remains withheld pending Step 22B and the existing external gates.
