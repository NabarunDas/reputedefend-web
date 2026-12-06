# Clean DEV environment for this branch

Branch: `cursor/admin-transformation-01-756e`.

This redesign does not add a migration and does not turn a provider on. A screen that says Unavailable is the correct result when the read is disabled or missing. Do not set a flag only to make a preview look populated.

## How to view it

- Run the Admin app with `next dev`. `NODE_ENV` is then `development`, and `/workspace/preview` renders. A production server returns not found for that path.
- Leave `VERCEL_ENV` unset on a local machine, or `preview` / `development` on a Vercel Preview deployment. `production` hides the DEV badge and selects the production evidence lane.
- Authenticated pages need the existing DEV database and a staff session. They are not filled with sample rows by this branch.
- Synthetic review screens, labelled on the page, are:
  - `/workspace/preview`
  - `/workspace/preview/telloya`
  - `/workspace/preview/telloya/pipeline`
  - `/workspace/preview/telloya/setup`
  - `/workspace/preview/recovery`
  - `/workspace/preview/recovery/case`
  - `/workspace/preview/guard`
  - `/workspace/preview/customers`
  - `/workspace/preview/finance`
  - `/workspace/preview/inbox`
  - `/workspace/preview/administration`

## Leave unset

These switches are read as on only when the value is exactly `true`. Leave them unset on a clean review of this branch:

- `ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED`
- `ADMIN_COMMERCIAL_BEGIN_SETUP_ENABLED`
- `ADMIN_COMMERCIAL_CONFIRM_PREFERENCES_ENABLED`
- `ADMIN_COMMERCIAL_CONFIRM_AI_CONFIGURATION_ENABLED`
- `ADMIN_COMMERCIAL_RECORD_NUMBER_ALLOCATION_ENABLED`
- `ADMIN_COMMERCIAL_RECORD_FORWARDING_INSTRUCTIONS_ENABLED`
- `ADMIN_COMMERCIAL_INITIATE_AGENT_TEST_CALL_ENABLED`
- `ADMIN_COMMERCIAL_VERIFY_AGENT_TEST_CALL_ENABLED`
- `TELLOYA_VOICE_WEBHOOK_ENABLED`
- `TELLOYA_INBOUND_ADMISSION_ENABLED`
- `TELLOYA_USAGE_EVENTS_ENABLED`
- `TELLOYA_ADMIN_JOURNEY_ENABLED`

Do not add Retell, Twilio, Stripe, or mail credentials for this review. Integration readiness stays a classification of switches. It does not print secret values.

The Telloya overview shows Live services as Unavailable until an operations record carries activation. Allocated numbers are not shown as live.
