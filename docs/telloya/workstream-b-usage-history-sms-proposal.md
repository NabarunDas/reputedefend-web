# Workstream B — usage, call history and SMS

Issue #697. Source-only marketing follow-up after signed-in canonical DEV
acceptance (31 Dec, ABC Plumbing VC-26-W6WUPJ). This is not Gate C sign-off
and not a Production claim.

Pilot economics stay a separate owner decision. Use the existing approved cost
model (`£0.25`/minute opt-in extra minutes with a customer-defined cap; Managed
Business Number routing minutes as already published). Do not invent new rates.
Do not interpret the published retail overage rate as actual provider unit cost.

## Current state

| Capability | Customer portal | Admin | Marketing | Verdict |
| --- | --- | --- | --- | --- |
| Included / used / remaining AI minutes for the current period | Shipped in code: `/portal/telloya/usage` via `customer_portal_telloya_usage_v1`. Seconds metering (`20261226010000`) with minute fallback. Period labels, overage opt-in, rate and cap are shown. Signed-in DEV: Basic period 2 Dec–2 Jan, 120m included, 3m01s used, 116m59s remaining. Additional minutes not authorised. | Tenant-scoped RPC coverage in Admin database tests. No separate public Admin usage product. RPCs are service_role-only. | Comparison row “Usage visibility” = After release on all standard plans. Features: current billing-period included/used/remaining. | **Proven in signed-in DEV** for historical display on ABC Plumbing. Not live on current Production. |
| Optional extra minutes (consent + cap) | Displayed from accepted offer fields. The usage page does not charge. Copy states a review of minutes is not a charge. | Offer acceptance already records opt-in and cap. | Extra-minute policy is published; dashboard opt-in/cap variant was not newly executed in the 31 Dec browser pass. | **Shipped/tested in source** for display. The opt-in/cap browser variant remains outstanding. Charging remains the existing commercial path. |
| Enquiry history | Shipped in code: `/portal/telloya/enquiries` and detail, newest-first, follow-up status, captured answers. Signed-in DEV: 2 enquiries newest first; detail shows captured request/callback preference, summary, answers and review/resolved controls. Read-only DB: 2/2 delivered communications match stored email body fields where present. Follow-up mutation was not newly executed. | Operational E2E runbook expects newest-first enquiries after a customer-phone call. | Features: captured enquiry history. Pricing: “Enquiry history” = After release. | **Proven in signed-in DEV** for historical display and delivery reconciliation. Follow-up writes are not newly proven. Not live on current Production. |
| Call history | Shipped in code: `/portal/telloya/calls` from `commercial_usage_events` (`customer_phone`). Status completed / incomplete / failed. Duration when recorded. Recordings and transcripts are excluded by design. Signed-in DEV: 2 completed calls (93s + 88s), newest first, location-scoped. Historical data remained visible while receptionist service was SUSPENDED. | Same event ledger. Controlled setup tests must not add minutes (runbook). | Features: completed call history without recordings. Pricing: “Call history” = After release. | **Proven in signed-in DEV** for historical display. Active calling was not newly executed. Not live on current Production. |
| Call / message delivery status | Call outcome only (completed / incomplete / failed / unavailable). No SMS. Enquiry email is a separate communications pipeline (queued → provider accepted → delivered). | Outgoing mail already has delivery status. Questionnaire copy: “Enquiry summaries arrive by email. WhatsApp and SMS are not used.” | SMS notifications = Under consideration. | **Email delivery exists.** SMS is **not implemented**. |

Flag `CUSTOMER_TELLOYA_WORKSPACE_ENABLED` still defaults off. Availability on a
live customer account remains conditional on an enabled verified customer portal
and release approval.

## What the 31 Dec signed-in DEV pass proved

- ABC Plumbing browser: `/portal/products` → `/portal/telloya` → `/usage`,
  `/calls`, `/enquiries` and one enquiry detail.
- Historical usage, completed call history and captured enquiry history
  displayed correctly while the subscription was ACTIVE and the receptionist
  service was SUSPENDED.
- Read-only DB reconciliation: 2 unique delivered communications for 2
  finalised customer_phone leads; field match where present. Oakfield 1/1
  analogous delivery match (DB only).
- No follow-up write, new call, provider change, payment or email sent.

## Outstanding before a Production “live” claim

1. Follow-up mutation (review/resolve) in a signed-in browser.
2. Other-tenant negative browser check.
3. Active calling (not historical-only).
4. Additional-minute opt-in and cap variant in the browser.
5. Release approval and an enabled verified customer portal on the live
   environment. Do not describe these views as live on current Production.

## Marketing wording in this follow-up

Features and Pricing now describe the three proven views factually for launch:

- current billing-period included / used / remaining
- completed call history without recordings
- captured enquiry history

They stay labelled **After release**. They must not use “available now”,
“is live”, or a Production-live claim. SMS stays planned / not implemented.
No new prices, allowances or provider work.

## Prioritized remaining work (later PRs)

1. Close the outstanding DEV browser gaps above. Then, only after release
   approval, change After release to a live label that matches what the portal
   actually shows. Do not add new allowances.
2. Keep recordings out of call history.
3. **SMS notifications (separate proposal).** Do not attach SMS to usage or
   history. Required before any SMS work: explicit customer consent, a delivery
   reliability design that reuses the existing communications status model
   (not a new side channel), and a cost assessment against the approved
   minute/routing model. Current product copy already says SMS is unused.
   WhatsApp is also unused.

## Out of scope here

- Production, live providers, real calls, DNS, indexing, public demo numbers.
- Free trials, new plans, price locks, or allowance changes.
- Promoting portal usage or call history as live on current Production.
- Guessing SMS or overage unit economics.
- Database migrations.
