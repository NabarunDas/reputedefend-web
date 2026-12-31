# Workstream B — usage, call history and SMS (audit only)

Issue #697. This is a design recommendation, not an implementation plan to ship
in this PR. Marketing Features and Pricing still label usage visibility and
call history as **Planned**. Do not promote them as live until the customer
journey is proven end-to-end on DEV with a real subscription.

Pilot economics stay a separate owner decision. Use the existing approved cost
model (`£0.25`/minute opt-in extra minutes with a customer-defined cap; Managed
Business Number routing minutes as already published). Do not invent new rates.

## Current state

| Capability | Customer portal | Admin | Marketing | Verdict |
| --- | --- | --- | --- | --- |
| Included / used / remaining AI minutes for the current period | Shipped in code: `/portal/telloya/usage` via `customer_portal_telloya_usage_v1`. Seconds metering (`20261226010000`) with minute fallback. Period labels, overage opt-in, rate and cap are shown. | Tenant-scoped RPC coverage in Admin database tests. No separate public Admin usage product. | Comparison row “Usage visibility” = Planned on all standard plans. | **Partially implemented.** Workspace UI and RPCs exist; marketing must stay Planned until authenticated DEV proof. |
| Optional extra minutes (consent + cap) | Displayed from accepted offer fields. The usage page does not charge. Copy states a review of minutes is not a charge. | Offer acceptance already records opt-in and cap. | Extra-minute policy is published; dashboard visibility is not. | **Shipped/tested in source** for display. Charging remains the existing commercial path, not this page. |
| Enquiry history | Shipped in code: `/portal/telloya/enquiries` and detail, newest-first, follow-up status, captured answers. Dashboard shows recent enquiries. | Operational E2E runbook expects newest-first enquiries after a customer-phone call. | Bundled into the Planned “Customer call history” roadmap item. | **Partially implemented.** Prefer this as the first live customer surface once DEV E2E is signed. |
| Call history | Shipped in code: `/portal/telloya/calls` from `commercial_usage_events` (`customer_phone`). Status completed / incomplete / failed. Duration when recorded. Recordings and transcripts are excluded by design. | Same event ledger. Controlled setup tests must not add minutes (runbook). | Features “Customer call history” = Planned. | **Partially implemented.** Reuse the existing call records; do not add audio in the first customer release. |
| Call / message delivery status | Call outcome only (completed / incomplete / failed / unavailable). No SMS. Enquiry email is a separate communications pipeline (queued → provider accepted → delivered). | Outgoing mail already has delivery status. Questionnaire copy: “Enquiry summaries arrive by email. WhatsApp and SMS are not used.” | SMS notifications = Under consideration. | **Email delivery exists.** SMS is **not implemented**. |

Flag `CUSTOMER_TELLOYA_WORKSPACE_ENABLED` still defaults off. Hosted enablement
and authenticated DEV browser proof remain outstanding from work package #545.

## Gaps that still block a marketing “live” claim

1. Authenticated customer proof on canonical DEV: included, used, remaining,
   period boundaries, extra-minute consent and cap, after a real (non-test)
   inbound call.
2. Enquiry list matching the emailed summary, newest first, with follow-up
   status the customer can update.
3. Call history for the same period, without recordings, tenant-scoped, with
   empty / pending / suspended states as already coded.
4. Marketing relabel only after that proof. Until then Features/Pricing stay
   Planned. This PR does not change those labels.

## Prioritized implementation proposal (later PRs)

1. **Usage visibility (first).** Reuse `customer_portal_telloya_usage_v1` and
   the usage page. Close the DEV E2E checklist in
   `docs/admin/telloya-operational-e2e-runbook.md` step 6. Then, in a separate
   marketing PR, change Features/Pricing from Planned to a demonstrated label
   that matches what the portal actually shows (period, included/used/remaining,
   opt-in extra minutes and cap). Do not add new allowances.
2. **Enquiry history (with usage).** Reuse `customer_portal_telloya_enquiries_v1`
   and the existing review form. Prove the email notification matches the
   portal capture. Keep summaries as the customer follow-up list; do not add
   CRM export in the first release.
3. **Call history (after 1 and 2).** Reuse `customer_portal_telloya_calls_v1`.
   Keep recordings out. Surface status and duration only. Treat empty and
   suspended copy as already written.
4. **SMS notifications (separate proposal).** Do not attach SMS to 1–3.
   Required before any SMS work: explicit customer consent, a delivery
   reliability design that reuses the existing communications status model
   (not a new side channel), and a cost assessment against the approved
   minute/routing model. Current product copy already says SMS is unused.
   WhatsApp is also unused.

## Out of scope here

- Production, live providers, real calls, DNS, indexing, public demo numbers.
- Free trials, new plans, price locks, or allowance changes.
- Promoting portal usage or call history as live on the marketing site.
- Guessing SMS or overage unit economics.
