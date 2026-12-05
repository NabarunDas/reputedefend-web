# Gaps, blockers and phase 2

## Preserved on purpose

- Rota assignment and activation stay on the Guard coverage. They are audited coverage commands, not a global setting. The schedule and escalation stay in Settings, linked as Guard settings.
- Approve activation is not on the Telloya journey. The queue does not offer it.
- Retell agents and Twilio numbers are still recorded by an operator. Nothing in this phase creates an agent or buys a number.
- The enquiry queue is still one queue. ProfileRelaunch highlights it. Telloya and Guard do not have a separate enquiry store.
- Catalogue and quotes share `/commercial`. The sidebar can highlight only one of them. Quotes and orders win. Administration links to `?tab=catalogue`.
- Live shell badges for inbox and work-queue counts are not shown. A badge without a read would be an invented number. The work queue reads the existing dashboard when the page is opened.

## Security and infrastructure

No migration was added. No applied migration was replayed. No Vercel, Retell, Twilio, Stripe or production setting was changed.

Integration readiness only classifies switches the app already reads. It does not print values. Card payments are “Unknown health” because this page does not read payment credentials. Google health uses the existing scrubbed view. A thrown redirect is not turned into “unknown”.

The synthetic preview is refused in production by the page and is absent from the proxy allow-list when `NODE_ENV` is production.

## Owner decisions

1. Whether Guard enquiries should remain the monitoring-request list, or whether a future enquiry should be tagged to a line of business in the existing enquiry record.
2. Whether catalogue administration should have its own route, so Finance and Administration can each be current.
3. Whether the dashboard snapshot should distinguish a missing metric from a genuine zero. This phase does not change that SQL.
4. Whether Approve activation, live forwarding and inbound admission should ever be offered from customer setup. They stay closed here.

## Phase 2

1. Teach the dashboard snapshot to mark an unreported metric, then show that state on the overview.
2. Split catalogue administration onto its own route without a second price record.
3. Add a line-of-business tag to enquiries only if the enquiry model gains one. Do not filter by guessing.
4. Show inbox and work-queue counts in the sidebar from the existing dashboard read, once that read is shared with the shell without a second scan per navigation.
5. Fold the remaining case-planning disclosures into the section that the next action already points at, still using the same commands.
6. Give Guard onboarding and protected businesses their own reads of the same `loadGuard` payload if the Guard page is still too long in operation.
