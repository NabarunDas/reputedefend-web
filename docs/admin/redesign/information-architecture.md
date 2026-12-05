# Information architecture

One signed-in Admin application. The workspace selector and the sidebar describe the business. They do not describe the database.

## Workspaces

| Workspace | Home | What it contains |
| --- | --- | --- |
| Business overview | `/` | Dashboard figures, the three lines of business, and the existing workbench |
| ProfileRelaunch | `/recovery` | Enquiries, active cases, completed cases, the case cockpit |
| Relaunch Guard | `/guard` | Enquiries, onboarding, protected businesses, checks and alerts |
| Telloya | `/telloya` | Sales pipeline, customer setup, active services, call operations |

The sidebar shows the selected line of business and keeps shared services on every workspace. The other lines of business are reached from the workspace selector, so the menu does not nest all three businesses at once.

Shared services:

| Service | Home |
| --- | --- |
| Customers | `/records/client` |
| Inbox | `/inbox` |
| Work queue | `/work` |
| Finance | `/finance` |
| Reports | `/reports` |
| Administration | `/administration` |

## Telloya setup order

The seven stages follow the commands that already exist, not a new status:

1. Payment verification, including Begin setup.
2. Customer business preferences, including the questionnaire, consultation and preference confirmation. The customer demonstration is this consultation.
3. Manual receptionist configuration.
4. Telephone number registration.
5. Forwarding instructions. Sharing them does not turn forwarding on.
6. Controlled internal testing.
7. Activation readiness. Approve activation is not offered. A passed test does not activate the receptionist.

The customer list is `/telloya/setup`. One customer is `/telloya/setup/[reference]`. The previous full command table remains at `/commercial/setup?view=queue`.

## Case sections

A case keeps one record and one case-flow model. The section nav points at the pages that already exist:

| Section | Route |
| --- | --- |
| Overview | `/cases/[id]` |
| Journey | `/cases/[id]/journey` when that preview is enabled |
| Evidence and documents | `/cases/[id]/evidence` |
| Payments and agreements | `/cases/[id]/commercial` |
| Messages | `/cases/[id]/communications` |
| History | `/cases/[id]#history` |

Guided and Managed stay on the case. The queue filters `GUIDED` and `MANAGED` are unchanged.

## Finance and administration

Finance is quotes, orders, obligations, subscriptions, receipts, failed payments, success fees, refund review and reconciliation.

Catalogue editing, future price versions and service-term approval stay on `/commercial?tab=catalogue`, linked from Administration. The commercial route is still one page, so opening the catalogue highlights Quotes and orders. That is recorded in [gaps](./gaps.md).

## Search

Search still uses `loadSearch`. It does not gain a broader query. Each result names the workspace its existing href belongs to.
