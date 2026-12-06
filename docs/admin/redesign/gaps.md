# Gaps, blockers and phase 2

## Preserved on purpose

- Rota assignment and activation stay on the Guard coverage. They are audited coverage commands, not a global setting. The schedule and escalation stay in Settings, linked as Guard settings.
- Approve activation is not on the Telloya journey. The queue does not offer it.
- Retell agents and Twilio numbers are still recorded by an operator. Nothing in this phase creates an agent or buys a number.
- The enquiry queue is still one queue. ProfileRelaunch highlights it. Telloya and Guard do not have a separate enquiry store.
- Catalogue administration now has `/administration/catalogue`, so Administration can be the current section. `/commercial?tab=catalogue` remains the legacy catalogue URL and still highlights Finance, because that page also holds quotes and orders.
- Live shell badges for inbox and work-queue counts are not shown. A badge without a read would be an invented number. The work queue reads the existing dashboard when the page is opened.

## Security and infrastructure

No migration was added. No applied migration was replayed. No Vercel, Retell, Twilio, Stripe or production setting was changed.

Integration readiness only classifies switches the app already reads. It does not print values. Card payments are “Unknown health” because this page does not read payment credentials. Google health uses the existing scrubbed view. A thrown redirect is not turned into “unknown”.

The synthetic preview is refused in production by the page and is absent from the proxy allow-list when `NODE_ENV` is production.

## Owner decisions

1. Whether Guard enquiries should remain the monitoring-request list, or whether a future enquiry should be tagged to a line of business in the existing enquiry record.
2. Catalogue administration has `/administration/catalogue`. The legacy `/commercial?tab=catalogue` URL remains and still highlights Finance.
3. Whether the dashboard snapshot should distinguish a missing metric from a genuine zero. This phase does not change that SQL.
4. Whether Approve activation, live forwarding and inbound admission should ever be offered from customer setup. They stay closed here.

## Remaining limitations

- The Telloya pipeline pages through the existing enquiry cursor, 50 rows at a time, and opens at most 12 Telloya-channel enquiries on that page. A page count is not a sales total. Product is `source = telloya` plus `payload.product`. Missing product stays on Unclassified. A business name is never used.
- A demonstration or offer read that is closed or unavailable is not defaulted to “not booked” or “no quote”.
- The setup queue’s next action is still the exact English phrase the queue already stores. Those phrases are the stable command identifiers. Any other phrase follows the first incomplete checklist step and opens no form. No new action column was added.
- Forwarding stays before the controlled test, which is the existing backend order. Approve activation is still not offered. Nothing here places a call, provisions an agent, or turns forwarding on.
- Live, Suspended and Ended are provision states. The setup queue drops an active subscription, and the operations read has no provision state, so those three labels are not shown. An allocated number is not described as a live receptionist.
- Search uses the existing enquiry list for a query of at least two characters, and matches paid setup-queue rows and Guard subscriptions already loaded. It does not search active Telloya services that have left the setup queue. There is no new search category in the report index.
- The communications list stops at 50 rows. Inbox views filter that list; they do not send mail.
- Customer 360 uses customer id on Guard, payments, quotes and the setup queue, and verified business relationships for locations. It has no customer-scoped message or document read. Submitted business names are not treated as ownership.
- The business overview still uses the existing priority panels for Do next, blocked work, waiting work, operational exceptions, Guard checks, coming up and the management snapshot. Those panels are the priority resolver. The setup queue is read only when its flag is on.

## Phase 2

1. Teach the dashboard snapshot to mark an unreported metric, then show that state on the overview.
2. Add a stable setup-action identifier if the queue phrase list stops being enough. Do not add one only to rename the current phrases.
3. Add a line-of-business tag to enquiries only if the enquiry model gains one. Do not filter by guessing.
4. Show inbox and work-queue counts in the sidebar from the existing dashboard read, once that read is shared with the shell without a second scan per navigation.
5. Fold the remaining case-planning disclosures into the section that the next action already points at, still using the same commands.
6. Add a customer-scoped document and correspondence read if one is authorised. Do not match those records by name.
