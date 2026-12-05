# ADMIN-TRANSFORMATION-01

One Admin application, three lines of business, shared customers, finance, inbox, work and administration.

This folder is the record of the redesign. The implementation is on the Admin app in `apps/admin`. Legacy routes still open. No migration was added or replayed.

## Documents

- [Audit and functionality matrix](./audit.md)
- [Information architecture](./information-architecture.md)
- [Design system](./design-system.md)
- [Legacy routes](./legacy-routes.md)
- [Gaps, blockers and phase 2](./gaps.md)

## What an operator can do

- See which workspace they are in from the sidebar and the breadcrumb.
- Open Telloya customer setup in two steps: choose Telloya in the workspace selector, then Customer setup.
- Search by name, business, case, verified email or invoice reference and open the workspace that owns the result.
- See a customer’s businesses, cases, Telloya setup, Guard and finance from the customer record.
- Read the next setup action for one customer, and record the existing Retell and telephone commands when those switches are on.
- Open call-processing and notification failures from Telloya call operations.
- Open Guided and Managed cases, including completed cases.
- Open Guard enquiries, onboarding, protected businesses, checks and alerts.
- Open payment exceptions from Finance.
- Open communication templates, privacy, security and integration readiness from Administration.

## What this phase does not do

It does not create a second workflow engine, a second customer record, or a control that enables Retell, Twilio, Stripe, live mail, forwarding or service activation.

Synthetic screens for review are under `/workspace/preview` outside production. They are labelled as fixtures and are not live records.
