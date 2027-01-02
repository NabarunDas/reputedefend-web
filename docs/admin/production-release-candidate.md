# Production release candidate (29 December 2026)

Source-only, pinned package. Machine-readable copy:
`apps/admin/lib/recovery/production-candidate.ts`.

This document does **not** authorise hosted SQL, environment-variable
changes, service activation, a Production apply, or a merge to `main`.
It was prepared against develop `cf6353d3a54b714b2e33de456fe4452b1a068632`
using the Batch 2B reconciliation in
`docs/admin/production-migration-reconciliation.md`. Batch 2B remains a
classification record: `PRODUCTION_PREFLIGHT.authorisedToApply` and
`mayApplyProductionMigrations` stay false.

The only executor that will run this SQL is `rehearseProductionCandidate()`,
which constructs an in-memory PGlite database internally. Callers cannot
supply a project ref or a `MigrationExecutor`. Production
(`cxwwekdzkkjjbiyofrov`), canonical DEV (`zxrpyhqjlkkyjphctiam`), legacy
DEV (`rmzozuiamjcclvtgutgd`) and the inactive restore project
(`mguynvowyhupycznwbyd`) are refused. Do not treat that restore project as
an approved Step 22B target.

## Pins

| Fact | Value |
| --- | --- |
| Develop SHA | `cf6353d3a54b714b2e33de456fe4452b1a068632` |
| Candidate digest | `a520dbc98206dda186ada8bbd2d8cfb2c1d87fa4821c3ceaa715edca3f9ff1d2` |
| Production project | ProfileRelaunch-prod `cxwwekdzkkjjbiyofrov` |
| Verified Production ledger | 42 rows; latest overlay `20261017114946` `get_help_legacy_country_match_prod_v1`; previous canonical `20261014170000` |
| Overlay SQL in the repository | No. Preserve it. Do not replay it. Do not copy it into `supabase/migrations`. |
| Overlay rehearsal fixture | `docs/customer/proposed-intake-country-key-v1.sql` SHA-256 `49fb697ed300fcbb9360e29cd4e2eb93013f1db5e393cb368055a7ada44c69a5`. Hosted byte identity is **not** verified. |
| DEV-only infrastructure `20261223232003` | Excluded |
| Apply steps | 155 (6 overlay-blocked restatements + 2 SQL restatements + 147 original SQL) |
| Withheld | 2 (`20261031120000` DEV pack retry dispatcher; `20261231230000` unreviewed DML) |
| Excluded (including overlay-adjacent DEV files and infrastructure) | 10 |
| Expected resulting ledger if ever applied | 197 rows, ending at `20270102160000` `customer_guard_subscription_authority_current_v1` |
| Authorised to apply on hosted Production | No |
| Disposable rehearsal | Internally constructed in-memory PGlite: 41-row canonical prefix, overlay fixture, country-match probe, 155 apply steps, country-match probe again. Not Step 22B. |

The digest hashes
`reservedVersion:sourceVersion:action:sourceSha256:renderedSqlSha256` for
every apply step. Changing the ordered files, restatement versions,
actions, source checksums or transformed SQL bytes changes it. Restated
`20261113120000` rendered SHA-256
`ee2afd50287556cf3ca3f490db4d6ebe19b4cec0250753347c19af81426b585d`.
Restated `20261223180000` rendered SHA-256
`dbf62ad980447c0958ea0b3b1471af58a51505fd91d2e509bf2f1704f5616bec`.

## Overlay and restatements

Preserve `20261017114946`. Then restate overlay-blocked required files under
reserved versions after it. The four commercial restatements are the Batch
2B pins. Two recovered business-schema files also sit before the overlay,
so they are restated as `20261017120400` and `20261017120500`.

| Source | SHA-256 | Reserved Production version |
| --- | --- | --- |
| `20261014234000_paid_service_acceptance_v1.sql` | `ed84be1e49691de8bb9ef5b09a74f020ce0005ef2db11aac0aa56c240cb0f357` | `20261017120000` `paid_service_acceptance_prod_v1` |
| `20261015013000_paid_service_acceptance_gate_v1.sql` | `07574cbafe371bfedeb1a3ab0f7a21f16773a0a52febc8d97ca8cfc31ac36b19` | `20261017120100` `paid_service_acceptance_gate_prod_v1` |
| `20261015140000_commercial_eligibility_gate_v1.sql` | `a14121f741b2c1dbd5f0e980a401c3f33419fcd77f269f4e8b6eb2c60d2e95d1` | `20261017120200` `commercial_eligibility_gate_prod_v1` |
| `20261015153000_payment_lane_isolation_v1.sql` | `9bbd0fd9eee9cc3502a85cad3bdcd948023a621a09010108d15ad057bdc3e6d1` | `20261017120300` `payment_lane_isolation_prod_v1` |
| `20261016175917_admin_journey_02_dev_intake_review_screening_v1.sql` | `147c2475b5ed2b596191b5c7d8c9b124995dc056da9b5a528639c70a943c7382` | `20261017120400` `admin_journey_02_intake_review_screening_prod_v1` |
| `20261017111446_admin_journey_03b_evidence_draft_wording_dev_v1.sql` | `a35e909f07ad535b5a5a46fe9278d85f99883ca51a3ed89df798f0d734c6b444` | `20261017120500` `admin_journey_03b_evidence_draft_wording_prod_v1` |

Required DML kept in those restatements: the SOLICITOR_REVIEW catalogue
insert in `20261014234000` and the not-VAT-registered seller fact in
`20261015140000`. Those are configuration, not DEV test rows.

`20261019163645` still applies as original SQL after the restatements. It
creates `public.case_assessments`, which `20261024233701` and
`20261030130000` need.

## SQL review

Reviewed against the Batch 2B hazard list and a disposable apply:

| Decision | Versions | Reason |
| --- | --- | --- |
| Preserve overlay | `20261017114946` | Production country-match. Not in the repository. |
| Exclude DEV country-match | `20261017113702` | Would conflict with the overlay. |
| Exclude DEV-only workers | `20261015230000`, `20261021132018`, `20261023221042`, `20261026180000`, `20261026190000`, `20261029000000`, `20261029010000`, `20261222210000` | Stripe one-shot, DEV mail/payment claims, DEV test-number release. |
| Exclude DEV infrastructure ledger | `20261223232003` | `pg_cron` / `pg_net` provenance. Not a repository file. |
| Restate after overlay | six files above | Original timestamps sit before `20261017114946`. |
| Apply checksum-pinned catalogue DML | Explicit `PRODUCTION_CANDIDATE_REVIEWED_DML` allowlist | Unknown `manual_review` stays withheld. Each allowlisted file is pinned by version and SHA-256. Catalogue or configuration only; no customer or DEV test rows. |
| Restate `20261113120000` | `20261113120000` | Non-destructive: `CREATE TABLE IF NOT EXISTS` for empty RLS-protected offer-mail allowlist tables. `DROP TABLE IF EXISTS` removed. Later offer-mail functions declare those table types. Zero addresses are seeded. An empty PGlite baseline is not evidence of hosted table absence. |
| Restate receptionist reapproval | `20261223180000` | Omits `admin_private.commercial_test_number_releases` DDL and DML. Cycle SQL treats that relation as empty. Connection-test release tables stay. |
| Apply intake replacement after overlay fixture | `20261227160000` | Already compares `public._intake_country_key`. Applied only after the overlay structural fixture. |
| Withhold DEV pack dispatcher | `20261031120000` | Calls excluded `20261029010000` helpers. Production outgoing mail is `READY_DISABLED` and is not a launch object. |

Country-match semantics stay with the overlay. The disposable rehearsal
applies the published structural fixture, then asserts `_intake_country_key`
before and after the candidate. It does not apply the DEV country-match
file. Hosted overlay byte identity remains unverified, so live-apply
completeness stays blocked.

## Disposable rehearsal

`rehearseProductionCandidate()` constructs `new PGlite()` with no
`dataDir`, rebuilds the Production canonical prefix through
`20261014170000`, applies the overlay structural fixture, then executes
the 155 apply steps with checksum checks. It does not accept a
`MigrationExecutor` or `projectRef`. The suite
`apps/admin/lib/recovery/production-candidate.database.test.ts` asserts:

- country-match (`UK` / `united kingdom` / `GB` → `gb`) before and after
- restated catalogue objects exist (`paid_service_agreement_catalogue`,
  `seller_vat_position`, `case_assessments`)
- `pg_cron`, `pg_net` and `commercial_test_number_releases` are absent
- `_intake_country_key` is present and used by `create_case_intake_v1`
- every public table has RLS enabled
- `public.customers` and `public.cases` stay empty on the synthetic baseline

That is not a hosted restore, not a Production apply, and not Step 22B.

## Expected resulting ledger (if ever applied)

The first 42 rows stay the independently verified Production transcription,
including the overlay. The next six are the reserved overlay-blocked
restatements. The remainder follow the original source versions from
`20261017145801` through `20270102160000`, including the restated
offer-mail allowlist and receptionist files and the overlay-preserving
intake replacement, omitting withheld and excluded files.

| Position | Version | Name |
| --- | --- | --- |
| 41 | `20261014170000` | `evidence_content_sha256_v1` |
| 42 | `20261017114946` | `get_help_legacy_country_match_prod_v1` |
| 43 | `20261017120000` | `paid_service_acceptance_prod_v1` |
| 44 | `20261017120100` | `paid_service_acceptance_gate_prod_v1` |
| 45 | `20261017120200` | `commercial_eligibility_gate_prod_v1` |
| 46 | `20261017120300` | `payment_lane_isolation_prod_v1` |
| 47 | `20261017120400` | `admin_journey_02_intake_review_screening_prod_v1` |
| 48 | `20261017120500` | `admin_journey_03b_evidence_draft_wording_prod_v1` |
| 190 | `20261228140000` | `customer_portal_evidence_message_status_v1` |
| 191 | `20261230120000` | `public_table_privilege_hardening_v1` |
| 192 | `20261231120000` | `telloya_enquiry_review_historical_access_v1` |
| 193 | `20270101180000` | `sequence_function_privilege_hardening_v1` |
| 194 | `20270101200000` | `monitoring_preserve_customer_identity_v1` |
| 195 | `20270102120000` | `customer_evidence_begin_receipt_current_v1` |
| 196 | `20270102140000` | `customer_payment_retry_authority_current_v1` |
| 197 | `20270102160000` | `customer_guard_subscription_authority_current_v1` |

A future hosted apply must take a new Production backup that itself records
the 42-row overlay ledger before any of these statements run. See
`docs/admin/step-22b-recovery-rehearsal.md`. AWS `ApprovedMigrationHead` is
still `20261014170000` and omits the overlay.

## Unresolved findings

1. Nothing here is authorised to apply on hosted Production or either DEV
   project.
2. Hosted overlay byte identity is not independently verified against
   `docs/customer/proposed-intake-country-key-v1.sql`. That blocks
   live-apply completeness. Do not guess overlay SQL. Do not copy it into
   `supabase/migrations`. Do not replay `20261017114946` on Production.
3. `20261031120000` remains the DEV outgoing-mail pack retry dispatcher.
   It depends on excluded `20261029010000`. Production outgoing mail is
   `READY_DISABLED` and is not a launch object. Do not restatement-apply
   the DEV dispatcher onto Production to unblock it.
4. `20261113120000` still leaves DEV-named offer-mail test allowlist
   tables in the Production-shaped schema because later functions declare
   those types. The restatement no longer drops tables. A later split of
   test allowlist from production offer mail is optional cleanup, not a
   rehearsal blocker.
5. Hosted restore remains disabled. Inactive restore project
   `mguynvowyhupycznwbyd` is not an approved Step 22B target. Do not
   re-enable it by matching its ref. Actual Production overlay identity
   and non-empty data validation on a separately approved protected
   rehearsal target remain release blockers.
6. AWS `ApprovedMigrationHead` still records `20261014170000` (template
   default remains `20261004223358`). Operator change plan: after a
   current overlay backup, set the parameter to
   `20261017114946_get_help_legacy_country_match_prod_v1`. This package
   does not deploy that change.
7. Gates A, B and C stay `ACTION_REQUIRED`. Step 22B isolated logical restore
   and archive-bound ACL review are recorded on issue #672; evidence-byte
   recovery, full-service RTO and cleanup stay outstanding. Do not restore
   again from this candidate.

## Ordered apply path

The following 152 steps are the candidate. Checksums below are SHA-256 of
the source file. Restated steps also pin `renderedSqlSha256` of the exact
SQL the rehearsal applies. Checksums are SHA-256 of the
source file bytes.

| Reserved ledger version | Source version | Action | SHA-256 |
| --- | --- | --- | --- |
| `20261017120000` | `20261014234000` | `restate_after_overlay` | `ed84be1e49691de8bb9ef5b09a74f020ce0005ef2db11aac0aa56c240cb0f357` |
| `20261017120100` | `20261015013000` | `restate_after_overlay` | `07574cbafe371bfedeb1a3ab0f7a21f16773a0a52febc8d97ca8cfc31ac36b19` |
| `20261017120200` | `20261015140000` | `restate_after_overlay` | `a14121f741b2c1dbd5f0e980a401c3f33419fcd77f269f4e8b6eb2c60d2e95d1` |
| `20261017120300` | `20261015153000` | `restate_after_overlay` | `9bbd0fd9eee9cc3502a85cad3bdcd948023a621a09010108d15ad057bdc3e6d1` |
| `20261017120400` | `20261016175917` | `restate_after_overlay` | `147c2475b5ed2b596191b5c7d8c9b124995dc056da9b5a528639c70a943c7382` |
| `20261017120500` | `20261017111446` | `restate_after_overlay` | `a35e909f07ad535b5a5a46fe9278d85f99883ca51a3ed89df798f0d734c6b444` |
| `20261017145801` | `20261017145801` | `apply_original_sql` | `27fd47e35aa3ffd514b1db495eda57c9459bf0ece5b7ed403f4599698cf8bb5d` |
| `20261017210826` | `20261017210826` | `apply_original_sql` | `0ad8b518b98836de804978c53f5beba90a8b12a9481787723ee8b9dd02b216a5` |
| `20261017215625` | `20261017215625` | `apply_original_sql` | `498937cfdf285e21d510269640eedf4e0851e15449c41b81e7816d0310e5f689` |
| `20261019163645` | `20261019163645` | `apply_original_sql` | `59cf85ef08606b940c2387a84b6bb8ba0a823769f605096b7bb7b055c7618c7c` |
| `20261019183000` | `20261019183000` | `apply_original_sql` | `48facd5b8cb11b8f071ef1a3608cf368a10e792d977e6c4487525603c8e3c2d5` |
| `20261019235000` | `20261019235000` | `apply_original_sql` | `30d68b68f2079230b27cfc18849023e29d749110da4bdb0bcfb0b4208b1b8f8d` |
| `20261020120000` | `20261020120000` | `apply_original_sql` | `95610913c0e5fc48fab94e03f3145bfa9bfa37bbb4908369a91b8ae876e73943` |
| `20261020150000` | `20261020150000` | `apply_original_sql` | `e1c00bc165aaf48185af7562720e2fcfcceb6bb3930e5aa3a4d7dc18a93a7655` |
| `20261020210000` | `20261020210000` | `apply_original_sql` | `5448ff14f0bd65953ae0cdb7f7d89179d43f234b7369dcc439d44c7fc70bd8b0` |
| `20261021155147` | `20261021155147` | `apply_original_sql` | `59b3a4aad059be2c488f51c0f9276f602993f70b0f8c36c9d387ed5f0573dbf9` |
| `20261021214813` | `20261021214813` | `apply_original_sql` | `6f3f3d6131ac3cfe15e4e71e19ef0b301477737c812ec33f350752d9b04dde29` |
| `20261022124813` | `20261022124813` | `apply_original_sql` | `2e0679284f69ab7680030fce3aa791216f9900b604ab1329d67de72c55efff0d` |
| `20261022172455` | `20261022172455` | `apply_original_sql` | `f0c1672a7093f58774ccb126003e503838c156fc1663a190ba3645082b81dc75` |
| `20261023000158` | `20261023000158` | `apply_original_sql` | `f3922082a408cefaf15f36b0767752e39a841ed76364b5aef468e87855d75e35` |
| `20261023091735` | `20261023091735` | `apply_original_sql` | `9a2eecee85743d99580ae5672ae60a8c5773c50578fc3f1d1110caeda9c83abd` |
| `20261023103232` | `20261023103232` | `apply_original_sql` | `7481020d45ebe694bd05f323e2d15996e099e3bf4688f75b77bc61c14be0e9e2` |
| `20261023144943` | `20261023144943` | `apply_original_sql` | `33d3c6c4a0993d5e0c4ee5eba2ecb660f2f38d051689c660c0280c7916db4ab6` |
| `20261023221028` | `20261023221028` | `apply_original_sql` | `47462d1907e25cc833e7a26526aa7b4abddfd4efc8dc0c422f8d27b6c4eca987` |
| `20261024085235` | `20261024085235` | `apply_original_sql` | `4416d08c46ffcd5e987d035534a65693f35071545ee2b901600db872afcf471a` |
| `20261024190832` | `20261024190832` | `apply_original_sql` | `468e2df4d48428946fdaff2e988dbbfd2129274f1832203fe7d0a10944d13d3c` |
| `20261024233701` | `20261024233701` | `apply_original_sql` | `9a3e66b3c5637ce5cad4f9baa5e2f560c59d0edd70dee2bdf930fcf824f88a3a` |
| `20261025020000` | `20261025020000` | `apply_original_sql` | `ceb2c5f2ae314ab38f1129eddaf2aa215f67dbf9e6dad31092c072ff3dc4c7cf` |
| `20261025140000` | `20261025140000` | `apply_original_sql` | `5ae66b18b506830fa81ffd3d400f10d44266335566878324c92061e5e8982b6e` |
| `20261025160000` | `20261025160000` | `apply_original_sql` | `63222b1b00277acaa9558e85940743add7a12ea7688fa6eaa824388833253371` |
| `20261025163000` | `20261025163000` | `apply_original_sql` | `bec6bfcb2ca60b24ac8ee8ba5797932964abce0980985afa785e7739971da71c` |
| `20261026140000` | `20261026140000` | `apply_original_sql` | `7a8aba9b678d3286c85466b3142532f25ffd1df0c72c68a67cbbf22e7441c8b4` |
| `20261026170000` | `20261026170000` | `apply_original_sql` | `3d2da97cef381672d3c0c6196a12774a87a82e6181848f25d331442ba0c485ac` |
| `20261027120000` | `20261027120000` | `apply_original_sql` | `bb3ff59154e28d73208529557f67cdce144a4cf1b017257198c8be4301ab52e0` |
| `20261028120000` | `20261028120000` | `apply_original_sql` | `01f1e7c1a91d5414177da91a8f109e5dd24062ad1d2a863a5b5395b58b01baa4` |
| `20261028160000` | `20261028160000` | `apply_original_sql` | `ce08c89bb8a5388bf75c1edb2c33979eca396ea5d92665cf0f799ef9d858ef83` |
| `20261028200000` | `20261028200000` | `apply_original_sql` | `75052ce67d660f5836b59b8cb1f98cd76b39076ea68fa87ec5cdcaf522b56368` |
| `20261028223000` | `20261028223000` | `apply_original_sql` | `d78e22b62753beb07a1013370b885abbe0e51cd940dfdc4c223888b492789d2c` |
| `20261030120000` | `20261030120000` | `apply_original_sql` | `51deace7ee96f20e1d50c49cf5a20320bf21c481394de22595b1df33a27c3aa9` |
| `20261030130000` | `20261030130000` | `apply_original_sql` | `52a683ec10ee90607bd2c27a5c6c954704ace404a2c9610071a26788530327cd` |
| `20261030200000` | `20261030200000` | `apply_original_sql` | `32195da0c20f665e87cfeaa9f5e2b9600341f2c02502c140c403cf9ec2d40ca5` |
| `20261031140000` | `20261031140000` | `apply_original_sql` | `3f22f59c86b5bed9b67f96165910fc19c981bd9151a789533d34f1540e390d9c` |
| `20261031150000` | `20261031150000` | `apply_original_sql` | `a500bb693b914745ff746904552253bf67e8bd635f3b2798f482650d1eb6c2b1` |
| `20261031160000` | `20261031160000` | `apply_original_sql` | `bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f` |
| `20261101170000` | `20261101170000` | `apply_original_sql` | `5e293cf4091c12096e7cba65e59e450e660d529d739ec8cdfc83a03bf2b2e7fb` |
| `20261101180000` | `20261101180000` | `apply_original_sql` | `8f242ef5bdf65d01833e7b06fb1b7110d1aaaf12e341fa90eb70ed820192e494` |
| `20261101190000` | `20261101190000` | `apply_original_sql` | `807ab187aa5044a9d4cf0e9c64b1bf1ea0b669f57ffb763e73eb40ad273ead67` |
| `20261101200000` | `20261101200000` | `apply_original_sql` | `2f55788a3b73e817c357c02716308fcdca974401dec948b0611e5baf27dd2148` |
| `20261102110000` | `20261102110000` | `apply_original_sql` | `2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f` |
| `20261102200000` | `20261102200000` | `apply_original_sql` | `e633cd23c1115a8c2c61f5e368b0def9b1f3d4fd4bf5a8c6bcdb5827aa873ee1` |
| `20261103120000` | `20261103120000` | `apply_original_sql` | `52d52ca3a03354a457025344cbd865d7216c893e232c95bf7552d6b03fb3d4fd` |
| `20261103140000` | `20261103140000` | `apply_original_sql` | `8f9fbda50319486185648de6ebdeae0b433cba53215e1ba5be48460e2a268a76` |
| `20261103200518` | `20261103200518` | `apply_original_sql` | `d2b402acd545a05b251cffb61c0a0a4b8028cb220ead5525ff122cbf97cfb0ab` |
| `20261103213000` | `20261103213000` | `apply_original_sql` | `8f4103468abc024f249d671fabea0e8587cb60093de3d7f5665f5c8f5bd90f8d` |
| `20261103230000` | `20261103230000` | `apply_original_sql` | `9a761103c01d8bb50c1656fe81a35ccab349f862304c6a8044a6a327dac57d9a` |
| `20261104190000` | `20261104190000` | `apply_original_sql` | `950af7786e449b1158b531d67f7a858ae9c59aad6a2496e227752bd3779961c1` |
| `20261104220000` | `20261104220000` | `apply_original_sql` | `dbbc03ed138c1f2115d44e7c13923570bf1cbf6205e401bec85aef6df00552c3` |
| `20261105120000` | `20261105120000` | `apply_original_sql` | `e1b7a9a5053b7002a2f0cc77cff1a76b4552b4da8eb25685258f32e89537b4e3` |
| `20261105130000` | `20261105130000` | `apply_original_sql` | `2bce1b9f7e9c1f02de6a83c32b6d9d522851860fbb3076f3315a138897baf078` |
| `20261105144256` | `20261105144256` | `apply_original_sql` | `894ae6c17786f5226ad797ad00617fb512ba3a6afd09bdd3092197e547a0f688` |
| `20261105172055` | `20261105172055` | `apply_original_sql` | `f034c3e1eaf902db517e73778a5b3efa6a1f1d0af319aa207b6c4424b0c64521` |
| `20261105180000` | `20261105180000` | `apply_original_sql` | `5ffe1f6495be87f9db3b83751a04af35e2899770a21c7241de49afa24bf48f67` |
| `20261105190000` | `20261105190000` | `apply_original_sql` | `32e57743c4e036875d7dcd948cd472a5b92b7871d211e63e0078541e0cc1eb67` |
| `20261105200000` | `20261105200000` | `apply_original_sql` | `4b6ab6b1f383c3bfbc0b2b3a7b2ba907c37eed836294edca86661d7fe70a1dbe` |
| `20261106003939` | `20261106003939` | `apply_original_sql` | `64cd1aceb6aa66cd8ab1bac56758b189103a0b7b9bbb813a709a0f3d3981abda` |
| `20261106120000` | `20261106120000` | `apply_original_sql` | `9a4f932488bae7604a39747e65553af6211cac5ef23b7d30d71cea5929d8bce2` |
| `20261106140000` | `20261106140000` | `apply_original_sql` | `9583dcb7440f314a742050b810757e6bfd1c23601a8811009e40ca4c1e12f35e` |
| `20261106200000` | `20261106200000` | `apply_original_sql` | `d75217fdd291683e63de228a7c3d3d010ac02bfba37db5d228ad40fce5466f6a` |
| `20261107110000` | `20261107110000` | `apply_original_sql` | `ee9064abaa5186ca7d0df8d3fb4ca1892aef07b0433c25018f92a8fbdd551d53` |
| `20261107120000` | `20261107120000` | `apply_original_sql` | `27bda0c89f203aeeae06fab6bcb7f3c00aa9b2dd26b0ba3d8ac10514e163e71e` |
| `20261110170000` | `20261110170000` | `apply_original_sql` | `ce1671689e0fc5e4662fa2b01017e699bddc1cae22e77d83a7f19980c2b0196a` |
| `20261111130000` | `20261111130000` | `apply_original_sql` | `c5f00cc9c26db51a2a77950a99cc97cefce8f30ae6dc4fd3d7eb849ce1207be5` |
| `20261112120000` | `20261112120000` | `apply_original_sql` | `d8d83ec0766b42a4c69953bb374227fc2aa4c5cd610c16c435da8d7cdd1eb8a1` |
| `20261112180000` | `20261112180000` | `apply_original_sql` | `7fbd26ade4d1250ae4a8ea934e3e9bf7a0dc8171b971f62af1cfc118756acfcb` |
| `20261112210000` | `20261112210000` | `apply_original_sql` | `e152df8d7204214965aec5c5fe64a2f37b8a63135005479bfcb219f737415f55` |
| `20261112223000` | `20261112223000` | `apply_original_sql` | `f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea` |
| `20261113120000` | `20261113120000` | `apply_restated_sql` | `107b3b7ec515626780ec3d4e8d90ed04b69f5628d67e966e667595b15838adc5` |
| `20261128120000` | `20261128120000` | `apply_original_sql` | `837bd2baa08fd17dc8ffe97f72e6d0d3d9c03f079752d97839a0a5ed37b982e4` |
| `20261128130000` | `20261128130000` | `apply_original_sql` | `1c502e8537cc69fd7d29780aaa48fdd264e9dee34c9209f22ae866cb52397c29` |
| `20261128140000` | `20261128140000` | `apply_original_sql` | `73036e714ca302e0051e9f665661b81bc12b5bdbc764d822a7af2164bfd4ec96` |
| `20261130140000` | `20261130140000` | `apply_original_sql` | `b9bccfdd5c2f02fc814f2ce90de49c9da001e117a64db2f54ef8abea2d0d6664` |
| `20261130150000` | `20261130150000` | `apply_original_sql` | `f0248fee7bfd6d394a6191d7a1332ec279520ce183e392dccef9f780fefe1590` |
| `20261201120000` | `20261201120000` | `apply_original_sql` | `d2f0346178ae488c0123d1667a777a745b3bdd156da5d17ac9137b4020fa7f94` |
| `20261201220000` | `20261201220000` | `apply_original_sql` | `20c4cab24c737e7a651d17d85cdbea362e0b0feb65fdd2bd661b8edd7a6b1cd0` |
| `20261202180000` | `20261202180000` | `apply_original_sql` | `8a22ab595b219044ce8ed740787a466c7f08330d510d62c316137791b0aa44b7` |
| `20261202200000` | `20261202200000` | `apply_original_sql` | `7f1c9739a2a33845107126623fab7c5c09bbe49e290f50cfdf9e3b76861a59b6` |
| `20261203010000` | `20261203010000` | `apply_original_sql` | `d498ecd77ea7b240a2fb786f92426bb9a27148b23c4cf432f43d1db2e8e1969d` |
| `20261203120000` | `20261203120000` | `apply_original_sql` | `b969d1e9c79b1393d5591ca3c7f08729d7c9b540d219ee1625bc21182d50b595` |
| `20261203180000` | `20261203180000` | `apply_original_sql` | `061207f5d527603651360cfe3944f1d9cebff5fc0289a6a7e65fbd1039c2534b` |
| `20261203200000` | `20261203200000` | `apply_original_sql` | `335e76a26b0cf3836584deb1a35b354b3778bc53a29413ddc4d5b6688f5b36ad` |
| `20261204200000` | `20261204200000` | `apply_original_sql` | `9e24175fb6e217fb0388f224eac90042ba52ebfcbf497e6526de0cd34cbd3a31` |
| `20261205010000` | `20261205010000` | `apply_original_sql` | `fb92ef19f1137f2d8688697504c0f047be6369e77a2b7924998463368b487d93` |
| `20261207010000` | `20261207010000` | `apply_original_sql` | `796a7d2256247e85a1d04101b58cd9cc20073903a5f44b46edbc53deaf747845` |
| `20261207120000` | `20261207120000` | `apply_original_sql` | `eaf4dd38a3b31544f1b6bd74f818ecc0327b036a6307a4d9a3a902bf434ea47e` |
| `20261207180000` | `20261207180000` | `apply_original_sql` | `62a639ae81501c9500b132e2bff6f0c7c7b2170c767aa9c8d562375c9e9e5580` |
| `20261208120000` | `20261208120000` | `apply_original_sql` | `b7300a603479c65fbd53db831d144f74788f201c59910d49316abf89e75ab569` |
| `20261208150000` | `20261208150000` | `apply_original_sql` | `0c068c36ab696ac3e98b72813db910b2d96462bb137a9514f761f954c87417c6` |
| `20261208180000` | `20261208180000` | `apply_original_sql` | `5a77f327725ad51dc37a36e97b6b0bd5aed8dd11ed7137c4a3d787c8f747f31c` |
| `20261208210000` | `20261208210000` | `apply_original_sql` | `06ecfaed9027ebca951ed5c6cf014f256d7297175d21851f587c7d565bb2f021` |
| `20261209140000` | `20261209140000` | `apply_original_sql` | `b8c74ee7082a4d640152c8665c48994c3d05b1833be90214e249d08496f3f7cf` |
| `20261209160000` | `20261209160000` | `apply_original_sql` | `4786d57935f174a3664d765667bea389fb09240db2e34b929efe6bb78998c130` |
| `20261210120000` | `20261210120000` | `apply_original_sql` | `2f45869a8516b7e8316f2a07c603ebd316fb91e6e4051b6bfb8b2d54241722f4` |
| `20261210140000` | `20261210140000` | `apply_original_sql` | `912e6ec75bfa93c42e5a9af5d1454193cfbc73266e86b42ad0093a4c96ee9347` |
| `20261211160000` | `20261211160000` | `apply_original_sql` | `cd3cc37454b1bd5d05c109371a151bdd2f0ec3bb5184aa27931a1f4c0486f822` |
| `20261211210000` | `20261211210000` | `apply_original_sql` | `0c8d6c58890777854b330a0fa53d755571b58db2c08a09e086e26ad30ba5a8a4` |
| `20261212150000` | `20261212150000` | `apply_original_sql` | `20bf7afa36443ac846d6d21bd7244f05f3003df19fbe41593ad842e1c5344bb2` |
| `20261212230000` | `20261212230000` | `apply_original_sql` | `2ec3eb9a789989d762220cc438290c725fa274a8fc19e09bb6aca73b3e6d92eb` |
| `20261213000000` | `20261213000000` | `apply_original_sql` | `42c6635613107baedfb810819bec2317cec0a0d19109e9fd310dc863d941bd96` |
| `20261213210000` | `20261213210000` | `apply_original_sql` | `244f01cc9f5e074b238b7633fe3c058c91789cb7bb9aa7500adfccf7cad6600d` |
| `20261214000000` | `20261214000000` | `apply_original_sql` | `8a20a1016e3b506501ca8e2ba967da2136549f459940e5785f1f8aafdc9c2e20` |
| `20261214120000` | `20261214120000` | `apply_original_sql` | `ca4c810f4210611f8a69488893d2209b93f635993ad9f33964c7aaab23b029cd` |
| `20261218230000` | `20261218230000` | `apply_original_sql` | `dcf6df681b7a1b67cf9b98a5aa502a98514d6f54a203722fe172048a945f2c1b` |
| `20261219180000` | `20261219180000` | `apply_original_sql` | `421191879b834a073cd80a7f64fe5feed686b397f7ab0117fe56bb8704429b07` |
| `20261220120000` | `20261220120000` | `apply_original_sql` | `c345c0dd5b0054124569f0ea846ee457459642360e4a0ef7dac20b40d914ba8f` |
| `20261220180000` | `20261220180000` | `apply_original_sql` | `1fe6d08a2676e6c694942aa2e3fbbba1418e81f054b1608dc27704113c73a06f` |
| `20261220190000` | `20261220190000` | `apply_original_sql` | `f087a3914d422a7c25dad873daaa0c7bb2b4a882c251a6126f396d967583ad6b` |
| `20261220200000` | `20261220200000` | `apply_original_sql` | `1a056b203f99bf447a7307acfa64255020abacfb8540099d7f18b86a0f859332` |
| `20261220210000` | `20261220210000` | `apply_original_sql` | `f7030da636abcd53e9681f5abbd571a09586226c2e42ce38bfb082e55cf28c69` |
| `20261221120000` | `20261221120000` | `apply_original_sql` | `5f5f9a60f5b694ac19041b27fdd65e6b24ff7fc797d1ef657a89ee081fc351c8` |
| `20261221140000` | `20261221140000` | `apply_original_sql` | `217e17f154da024c68459970f1f5f8ecbad6c15f95d21721b6de2b09a9e89a7c` |
| `20261221180000` | `20261221180000` | `apply_original_sql` | `23448f694d30744fdf51b22606c00452a17f6936967fce0b02e0de75d52e701c` |
| `20261222120000` | `20261222120000` | `apply_original_sql` | `0e63dc7c2d2733e80ff68f9ba1fc74c3206d814cde1e0806f11875a60a64536f` |
| `20261222180000` | `20261222180000` | `apply_original_sql` | `83c052268863d1511cc8a4d643d352060ee66da96852789e365c7dbbdb3286d3` |
| `20261223120000` | `20261223120000` | `apply_original_sql` | `45b2d75697a735c4f24572326d038d5f98305a43fc3a15b6688b7468fd21f5a5` |
| `20261223140000` | `20261223140000` | `apply_original_sql` | `49fd89f69bdf061febb753948dc9ebed94d34f041ffc5fcd8c356964359efb4b` |
| `20261223180000` | `20261223180000` | `apply_restated_sql` | `c5fd93861d65315812f4f0ca3ef4acf1af2e635a04f8b2095ee0fb4fbb7b35e8` |
| `20261223200000` | `20261223200000` | `apply_original_sql` | `3af68bc1bcf0ac5cdd87f8c35e67b610efc08c9b470080348fd7ac94364c67bd` |
| `20261223210000` | `20261223210000` | `apply_original_sql` | `d4a2b568084eda15d064efceb3f9931ccac668c7075b739b428b67076ef28ffa` |
| `20261224120000` | `20261224120000` | `apply_original_sql` | `4fd303fbb4126985cfb2f3702f80b684dff452e406ffcb9c180dc6cd93505f23` |
| `20261224180000` | `20261224180000` | `apply_original_sql` | `2b78e37c9f745476030a81fefd38ea5bbcde5e7d01652613de93829970d04acb` |
| `20261224200000` | `20261224200000` | `apply_original_sql` | `087748c0307af19ad42a23fb174b330fdcf762ab736c94f505ba738523293d20` |
| `20261225120000` | `20261225120000` | `apply_original_sql` | `26462d47afe9afcbf74c2baca93968f2ff087125fe5080bb45a799bec133c43a` |
| `20261225140000` | `20261225140000` | `apply_original_sql` | `34f186123c56d50f25704e44d6527c3cf1e7d6ef44efc7081ad4a1d3f8ebc2b4` |
| `20261225160000` | `20261225160000` | `apply_original_sql` | `b18b2269cb58f3599e303654ef09c29a0588397e81d81fca8bfadaa162d60582` |
| `20261225180000` | `20261225180000` | `apply_original_sql` | `4e00225f1f2bcc4a29c79d8aeb437a2bc5517a89e2e59ae0e003cc637de6b57c` |
| `20261225200000` | `20261225200000` | `apply_original_sql` | `12570f6bd2eac732a4d04a990bc76cd7cdff4b0853017071e22a05464e925ce7` |
| `20261225220000` | `20261225220000` | `apply_original_sql` | `645a7e5dad99a4eccae49a7e9f823129ae8a80c1a9a895ffc1f947ce3eaeb2b9` |
| `20261225240000` | `20261225240000` | `apply_original_sql` | `549ae6821c38418d411ed5510626bfb20f16dd8b5c839c1652c2ecd1d6a18570` |
| `20261226010000` | `20261226010000` | `apply_original_sql` | `8e9e70a2b45ca7e14ec7153df6d886413fefaec435ba703cfaf70bf4c3832517` |
| `20261226180000` | `20261226180000` | `apply_original_sql` | `5b8bcdf768c74b439d8f11169189fba97152f682dff740eb7b308b769cbc8836` |
| `20261226200000` | `20261226200000` | `apply_original_sql` | `e34249843c25fb5a5e7cea08f254a4a9e16c2d1866e8dd67ee6e6e7560281530` |
| `20261226220000` | `20261226220000` | `apply_original_sql` | `d7953a2ccc64e245d8b554886567a733fb10c7dbc1d3bad291a214450dc93852` |
| `20261226230000` | `20261226230000` | `apply_original_sql` | `0200073049f6a4353ab1617182c1a0ec707c979f4721398c2bd0b1fdf3e94a20` |
| `20261227120000` | `20261227120000` | `apply_original_sql` | `7d8169168a349e86e921869dd8dab2b5bbe8d19b812d680a622bede1fe68f093` |
| `20261227140000` | `20261227140000` | `apply_original_sql` | `31b15d655df88ffb90059f583d80f65958e68e28522a69a081589eb5847f5a32` |
| `20261227160000` | `20261227160000` | `apply_original_sql` | `bfe0be058a594f1269004125271a2f60470051007145c38de98dee3d2390ee8e` |
| `20261228120000` | `20261228120000` | `apply_original_sql` | `b9c5fa7beea24d6f03b8522ab678b002acd111aca15bd69a3ff242a506f7c837` |
| `20261228140000` | `20261228140000` | `apply_original_sql` | `45d78eac36caec17132a2692d352b9cd73ce2dd47e7251f986c9e69b7518dad8` |
| `20261230120000` | `20261230120000` | `apply_original_sql` | `7b74bd0b262c47cfd2bfda4fdbd2c6b658a37a89aa7bf5fd8f826ac7e1d6b244` |
| `20261231120000` | `20261231120000` | `apply_original_sql` | `e7a057d1e7625b3a51f463180efec472b575265a62303938430919441076a9cc` |
| `20270101180000` | `20270101180000` | `apply_original_sql` | `0c4259ec7b4405661a4ac9b52c7e5fd1f542f7fe4d066663a7ae4f18a8ba976f` |
| `20270101200000` | `20270101200000` | `apply_original_sql` | `9526d72c9e8483ecfbc2d695588943b7b8e602a470fa7c9270d5b73e50e617e8` |
| `20270102120000` | `20270102120000` | `apply_original_sql` | `2327b75d0802f3f588dd2c8c8144c93e4ed4a1710ed1d5e57788eab32c820d33` |
| `20270102140000` | `20270102140000` | `apply_original_sql` | `0450b6a16750f9fb72491aae1c2d7a3162838633f0023bba9e71c3f78f496fdc` |
| `20270102160000` | `20270102160000` | `apply_original_sql` | `e7c1ef251a7ba6fc9334eef648c30df0cd43d9c19e837e66530e1ff75fa1a6cc` |
