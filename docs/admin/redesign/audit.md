# Audit and functionality matrix

The audit was taken from the Admin app on `develop` at `5aa9cb4d` (TELLOYA-SETUP-05). The navigation that operators were using is `apps/admin/app/admin-nav-model.ts` as it stood then: Today, Intake, Cases, Guard, Finance (Commercial, Paid setup, Money), Reports, Operations and Settings.

That shape made a line of business look like a module. Telloya setup lived under Finance. Telloya call operations lived under Operations. Customers lived under Records. Communications and Conversations were separate. The case cockpit, the case journey and the evidence, commercial and communications pages were already the case, but they did not read as one place.

## What was kept

Authentication, staff checks, RLS-backed reads, case flow, commercial commands, Guard commands, payment commands, template approval, idempotency and optimistic versions. No migration was added. No provider was called from the new pages except where an existing command, behind its existing flag, already did.

## Matrix

| Existing capability | Where it was | Where it is now |
| --- | --- | --- |
| Today workbench | `/` | Still rendered under the business overview. Same loader, same headings for the work lists |
| Dashboard figures | Reports and the management snapshot | Four named figures on the overview, plus the snapshot |
| Enquiries | `/enquiries` | ProfileRelaunch enquiries. Telloya pipeline links here. There is still one enquiry queue |
| Cases, Guided and Managed | `/cases` | Active cases. Completed cases use the closed filter at `/recovery/completed` |
| Case cockpit, journey, evidence, commercial, communications | Case routes | Same routes, one section nav |
| Guard requests, onboarding, coverages, subscriptions | `/guard` | Same page, with section links. Checks and alerts stay on their routes |
| Guard refund, baseline, rota, activation | Coverage commands | Unchanged. Schedule settings remain under Administration → Guard settings |
| Commercial catalogue and quotes | `/commercial` | Quotes and orders in Finance. Catalogue linked from Administration |
| Paid setup queue | `/commercial/setup` | Telloya customer list and one-customer journey. Full table kept at `?view=queue` |
| Begin setup, preferences, AI configuration, number, forwarding, controlled test | Setup queue commands | Same components, shown for the current action only |
| Telloya operations | `/operations/telloya` | Telloya call operations and active services |
| Clients, businesses, locations, authority | `/records` | Customers. Client page links to cases, setup, Guard, finance and duplicates |
| Documents | `/documents` | Customers → Documents |
| Communications and conversations | Two modules | Inbox, which links to the same pages and filters |
| Tasks | `/tasks` | Work queue, plus the task filters |
| Money | `/money` | Finance overview. Anchors for orders and Guard subscriptions |
| Reports | `/reports` | Reports |
| Settings, templates, privacy, security, jobs, complaints, incidents, activity | Operations and Settings | Administration |
| Google integration panel | Settings | Settings, plus a read-only readiness table |
| Search | Header and `/search` | Same search, with a workspace hint |

## Duplication the redesign stopped repeating

- Paid setup rendered every command for every customer in one table. The journey shows the recorded next action.
- Communications and Conversations were two equal sidebar items for one inbox.
- Telloya was split across Finance and Operations.
- Guard checks and alerts were two peers of a long operations list. They are one destination, and both URLs still open.

## Terminology

Intake is Enquiries. Clients and businesses are Customers, without merging the client, business, location and membership records. Commercial and Money are Finance. Paid setup is Customer setup. Today is the business overview; the work lists under it keep their names so the existing workbench stays recognisable.

## Figures

Overview counts come from `loadTodayWork` and `buildTodayWorkModel`. A reported zero is shown as zero. The dashboard snapshot does not say that a metric was missing, so the page says so instead of inventing an “unknown” count. An unfinished case scan is called unavailable, not zero. A Telloya revenue total is not shown, because the overview has no such figure.
