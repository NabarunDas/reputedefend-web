-- NOT a migration. Do not copy this file into the migration directory.
-- Do not apply it from CI, from this pull request, from develop, or on
-- Production.
--
-- Batch 2 installation procedure for the Production payment idle schedule.
-- Same design as supabase/dev-only/dev_payment_event_schedule.sql, with a
-- 300-second default cadence. This file refuses to run until a later
-- reviewed change flips the Production latch.
--
-- Vault names (never in this file):
--   production_payment_event_url
--     https://admin.profilerelaunch.com/api/internal/jobs/payment-events
--   production_payment_event_bearer
--   production_payment_event_bypass
--
-- Do not reuse DEV or mail credentials. Do not set
-- PAYMENT_EVENT_WORKER_ENABLED or PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED
-- from this change. PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED stays false.
-- public.production_payment_event_reschedule_v1() also refuses until
-- admin_private.production_payment_schedule_approval has an explicit row.
-- This file never inserts that row.

DO $refuse$
BEGIN
  RAISE EXCEPTION 'production_payment_event_schedule: not activated in this change';
END
$refuse$;
