-- NOT a migration. Read-only. Do not apply it as a schema change.
-- Do not run it on Production. Run it in the DEV SQL editor before
-- supabase/dev-only/dev_payment_event_schedule.sql.
--
-- Every statement below is a SELECT. This file does not schedule a job,
-- write Vault, change an activation row, snapshot a hold, or call a
-- recovery function. Do not project credential values or a bearer value
-- in these queries.
--
-- Vault names, with no values:
--   dev_payment_event_url
--     https://profilerelaunch-admin-git-develop-<name>.vercel.app/api/internal/jobs/dev-payment-events
--   dev_payment_event_bearer
--     dedicated develop payment worker secret, not the mail bearer
--   dev_payment_event_bypass
--     dedicated Vercel automation-bypass credential, sent as
--     x-vercel-protection-bypass
--
-- Mail jobs must remain unchanged:
--   dev-mail-dispatch-recovery
--   dev-mail-pack-retry-recovery

-- Catalog. Safe when pg_cron or Vault is absent.
SELECT
  to_regprocedure('public.dev_payment_event_recovery_v1()') IS NOT NULL AS payment_recovery_installed,
  to_regprocedure('public.dev_payment_event_reschedule_v1()') IS NOT NULL AS payment_reschedule_installed,
  to_regprocedure('public.dev_payment_event_readiness_v1()') IS NOT NULL AS payment_readiness_installed,
  to_regclass('admin_private.dev_payment_event_activation') IS NOT NULL AS payment_activation_table_present,
  to_regclass('admin_private.dev_payment_legacy_hold') IS NOT NULL AS payment_hold_table_present,
  to_regclass('admin_private.dev_payment_confirmation_legacy_hold') IS NOT NULL AS payment_confirmation_hold_table_present,
  to_regclass('admin_private.dev_payment_event_schedule_config') IS NOT NULL AS payment_config_table_present,
  to_regprocedure('public.dev_mail_dispatch_recovery_v1()') IS NOT NULL AS mail_recovery_preserved,
  EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') AS pg_cron_installed,
  EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_net') AS pg_net_installed,
  (
    EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'http')
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace ns ON ns.oid = p.pronamespace
      WHERE ns.nspname = 'extensions' AND p.proname = 'http'
    )
  ) AS http_extension_installed,
  EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'vault') AS vault_installed;

-- Current payment activation. Read the current row. Do not change it.
SELECT id, active_from
FROM admin_private.dev_payment_event_activation
ORDER BY id;

-- Current cadence config. Read only.
SELECT id, cadence_seconds
FROM admin_private.dev_payment_event_schedule_config
ORDER BY id;

-- Held historical events. Identifiers only.
SELECT count(*)::integer AS held_pending_events
FROM admin_private.dev_payment_legacy_hold;

-- Unprocessed test-mode receipts that would be snapshotted.
SELECT count(*)::integer AS pending_settlement_receipts
FROM admin_private.stripe_event_receipts r
JOIN admin_private.job_outbox o
  ON o.payload->>'eventId' = r.provider_event_id
WHERE o.topic = 'PROCESS_STRIPE_EVENT'
  AND o.payload->>'livemode' = 'false'
  AND r.livemode IS FALSE
  AND r.processed IS FALSE
  AND admin_private.dev_stripe_event_family_v1(r.event_type) = 'settlement';

SELECT count(*)::integer AS pending_commercial_receipts
FROM admin_private.stripe_event_receipts r
JOIN admin_private.job_outbox o
  ON o.payload->>'eventId' = r.provider_event_id
WHERE o.topic = 'PROCESS_STRIPE_EVENT'
  AND o.payload->>'livemode' = 'false'
  AND r.livemode IS FALSE
  AND r.processed IS FALSE
  AND r.event_type IN (
    'invoice.paid',
    'invoice.payment_failed',
    'invoice.payment_action_required',
    'invoice.marked_uncollectible',
    'invoice.voided',
    'customer.subscription.updated',
    'customer.subscription.deleted'
  );

SELECT count(*)::integer AS held_queued_confirmations
FROM admin_private.dev_payment_confirmation_legacy_hold;

SELECT count(*)::integer AS pending_queued_confirmations
FROM public.communications c
WHERE c.template_key IN ('PAYMENT_CONFIRMATION', 'TELLOYA_PAYMENT_CONFIRMATION')
  AND c.lifecycle = 'QUEUED'
  AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
  AND c.delivery_status IS DISTINCT FROM 'DELIVERED';

-- Credential names only. Run when vault_installed is true.
-- Return the name column only.
SELECT required.name AS credential_name,
       EXISTS (
         SELECT 1 FROM vault.secrets existing
         WHERE existing.name = required.name
       ) AS named_in_vault
FROM (
  VALUES
    ('dev_payment_event_url'),
    ('dev_payment_event_bearer'),
    ('dev_payment_event_bypass')
) AS required(name)
ORDER BY required.name;

-- Confirm mail Vault names are separate and still present.
SELECT required.name AS mail_credential_name,
       EXISTS (
         SELECT 1 FROM vault.secrets existing
         WHERE existing.name = required.name
       ) AS named_in_vault
FROM (
  VALUES
    ('dev_mail_dispatch_url'),
    ('dev_mail_dispatch_bearer'),
    ('dev_mail_dispatch_bypass')
) AS required(name)
ORDER BY required.name;

-- Payment cron and mail cron, side by side. Run when pg_cron_installed
-- is true. This does not unschedule any job.
SELECT jobid,
       jobname,
       schedule,
       active,
       command = 'SELECT public.dev_payment_event_recovery_v1()' AS payment_recovery_command,
       command LIKE '%dev_mail_dispatch_recovery_v1%' AS mail_dispatch_command,
       command LIKE '%dev_mail_pack_retry_recovery_v1%' AS mail_pack_retry_command
FROM cron.job
WHERE jobname IN (
  'dev-payment-event-recovery',
  'dev-mail-dispatch-recovery',
  'dev-mail-pack-retry-recovery'
)
ORDER BY jobname, jobid;
