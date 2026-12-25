# Issued offer display and revision workflow (ChatGPT checklist)

Current verified state (25 December 2026): `20261221120000` is applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`). `pendingMigrations()` is empty. See `docs/admin/telloya-canonical-dev-ledger.md`. Do not replay this file. Do not apply it to Production. The historical PR instruction below is provenance from before that apply.

Cursor delivered code, tests, CI, and screenshots only. Do **not** replay the migration on hosted DEV or Production from this document. Do **not** enable feature flags from this document.

## Migration

Applied on canonical DEV; do not replay:

- File: `supabase/migrations/20261221120000_telloya_issued_offer_revision_v1.sql`
- `containsDataChange`: false (functions and grants only)
- `appliedToDev`: true
- Do **not** replay on DEV or apply to Production from this change

Historical PR instruction: after owner-approved apply, set manifest `appliedToDev: true`, clear this filename from `pendingMigrations()`, and advance readiness/cutover strings to the new DEV ledger head. That reconciliation is complete.

## Behaviour delivered in this PR

1. After an offer is issued, Admin shows a read-only summary of the issued subscription (plan, AI minutes, telephone connection, Managed Business Number charge and routing allowance, Guard, total, agreement version, email delivery). The locked draft calculator, draft estimates, and save-draft instructions are not shown.
2. Customer **Request changes** and Admin replacement-offer actions are one workflow. `telloya_offer_revision_v1` now defaults Managed Business Number from the open offer (`p_managed` omitted preserves it), prices plan + Guard + Managed Business Number, and binds the replacement to the selected approved plan’s current agreement. A retired issued plan version maps to its unique current equivalent (Growth to current Growth). There is no silent Basic fallback. If there is no equivalent, Admin requires an explicit selection and the retired plan ID is not submitted.
3. The original offer and its agreement stay in history. It is superseded only when the replacement amount is verified and the replacement is successfully issued, in the same transaction.
4. Unchanged commercial selections are refused (`unchanged`). Explicit authorised changes (plan, Guard locations, Managed Business Number on or off) preview in Admin before issue.
5. After a replacement is issued, Approve & Send uses the authorised offer-mail command against the newly issued subscription. It does not re-prepare from the locked original draft. Issued-offer email preview is independent of unsaved draft state.

## DEV configuration (required for ChatGPT smoke; do not set from this PR)

These names are unchanged. This PR does not turn them on.

- `TELLOYA_ADMIN_JOURNEY_ENABLED=true` on Admin preview (not Production). Required for Admin demonstration writes, revision commands, issued-offer preview, and the authorised offer-mail command.
- `TELLOYA_ADMIN_JOURNEY_ENABLED=true` on the Customer preview deployment as well (not Production). Customer **Request changes** reads this flag on Customer, not Admin. Setting it on Admin alone does not open the customer amendment command.
- `TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED=true` on Admin preview if new drafts must be able to select Managed Business Number. Issued MBN offers still display and revise from the issued row even when this flag is off.
- `CUSTOMER_ORIGIN` trusted Customer Portal origin
- `COMMUNICATIONS_LINK_SECRET` + `COMMUNICATIONS_LINK_KEY_VERSION`
- Telloya offer mail control enabled + test recipient allowlisted for the smoke mailbox
- Approved `TELLOYA_OFFER` composer-contract template via existing Admin Settings `approve_template_draft`

## Operator smoke (ChatGPT, after a later approved apply)

Willowbrook commercial scenario: Growth £79 + Managed Business Number £9.99 = £88.99, 300 AI receptionist minutes, 1,000 mobile routing minutes, no Guard.

1. Issue that offer. Confirm Admin shows the issued summary (not a locked draft estimate).
2. Customer Request changes. Admin replacement form defaults to the issued selections and shows a live monthly total before issue.
3. Issue a replacement that keeps Managed Business Number and changes Guard or plan. Confirm the original offer stays in history with its original agreement, the replacement is bound to the current approved agreement, Approve & Send queues email for the new subscription (not the locked draft), replacement email composition includes Managed Business Number, and customer discovery/acceptance apply only to the new offer ref.
4. Repeat for existing-number, Guard only, both add-ons, unchanged selections (no replacement), and explicit Managed Business Number removal.

Mail, Stripe, Retell, and live answering stay closed unless those controls are already enabled by a separate approved step.
