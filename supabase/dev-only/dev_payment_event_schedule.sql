-- NOT a migration. Do not copy this file into the migration directory.
-- Do not apply it from CI, from this pull request, or on Production.
--
-- Run only on canonical DEV after:
--   1. supabase/dev-only/dev_payment_event_recovery_v1.sql
--   2. supabase/dev-only/dev_payment_event_preflight.sql
--   3. Vault secrets named (values never in this file):
--        dev_payment_event_url
--        dev_payment_event_bearer
--        dev_payment_event_bypass
--
-- This file:
--   - snapshots currently pending test-mode Stripe events (settlement,
--     commercial invoice, and subscription) into
--     admin_private.dev_payment_legacy_hold
--   - snapshots queued payment confirmations into
--     admin_private.dev_payment_confirmation_legacy_hold
--   - inserts the singleton activation row
--   - inserts the DEV default cadence of 1800 seconds
--   - schedules cron job dev-payment-event-recovery from that cadence
--
-- Do not apply this file until the GitHub scheduler on the default
-- branch (main) is disabled. Changing develop alone does not stop it.
--
-- This file does not:
--   - contain Vault values, bearer tokens, or a bypass
--   - schedule, unschedule, or replace mail jobs
--   - insert, update, or delete admin_private.dev_mail_dispatch_activation
--   - set DEV_PAYMENT_EVENT_WORKER_ENABLED
--   - apply anything to Production
--
-- Running it again unschedules existing dev-payment-event-recovery rows
-- and creates one schedule. It does not leave a second copy. Held event
-- ids are kept (ON CONFLICT DO NOTHING).
--
-- After this file succeeds, set DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED=true
-- on the develop Admin Preview only. Match DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS
-- to 1800 unless a reviewed reschedule has changed the config row.

DO $setup$
DECLARE
  v_dispatch_before integer;
  v_dispatch_after integer;
  v_pack_before integer;
  v_pack_after integer;
  v_activation_before text;
  v_activation_after text;
  v_payment_jobs integer;
  v_result jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: pg_cron is not installed';
  END IF;
  IF NOT (
    EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'http')
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace ns ON ns.oid = p.pronamespace
      WHERE ns.nspname = 'extensions' AND p.proname = 'http'
    )
  ) THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: http extension is not installed';
  END IF;
  IF to_regprocedure('public.dev_payment_event_recovery_v1()') IS NULL THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: public.dev_payment_event_recovery_v1() is not installed';
  END IF;
  IF to_regprocedure('public.dev_payment_event_reschedule_v1()') IS NULL THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: public.dev_payment_event_reschedule_v1() is not installed';
  END IF;
  IF to_regclass('admin_private.dev_mail_dispatch_activation') IS NULL THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: mail activation table is missing';
  END IF;

  SELECT count(*)::integer INTO v_dispatch_before
  FROM cron.job
  WHERE jobname = 'dev-mail-dispatch-recovery';

  SELECT count(*)::integer INTO v_pack_before
  FROM cron.job
  WHERE jobname = 'dev-mail-pack-retry-recovery';

  SELECT coalesce(string_agg(id::text || ':' || active_from::text, ',' ORDER BY id), '')
  INTO v_activation_before
  FROM admin_private.dev_mail_dispatch_activation;

  INSERT INTO admin_private.dev_payment_legacy_hold (provider_event_id, reason)
  SELECT r.provider_event_id,
         'Held at DEV payment idle-scheduler install. Pending before automatic recovery.'
  FROM admin_private.stripe_event_receipts r
  JOIN admin_private.job_outbox o
    ON o.payload->>'eventId' = r.provider_event_id
  WHERE o.topic = 'PROCESS_STRIPE_EVENT'
    AND o.payload->>'livemode' = 'false'
    AND r.livemode IS FALSE
    AND r.processed IS FALSE
    AND (
      admin_private.dev_stripe_event_family_v1(r.event_type) = 'settlement'
      OR r.event_type IN (
        'invoice.paid',
        'invoice.payment_failed',
        'invoice.payment_action_required',
        'invoice.marked_uncollectible',
        'invoice.voided',
        'customer.subscription.updated',
        'customer.subscription.deleted'
      )
    )
  ON CONFLICT (provider_event_id) DO NOTHING;

  INSERT INTO admin_private.dev_payment_confirmation_legacy_hold (communication_id, reason)
  SELECT c.id,
         'Held at DEV payment idle-scheduler install. Queued payment confirmation.'
  FROM public.communications c
  WHERE c.template_key IN ('PAYMENT_CONFIRMATION', 'TELLOYA_PAYMENT_CONFIRMATION')
    AND c.lifecycle = 'QUEUED'
    AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
    AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
  ON CONFLICT (communication_id) DO NOTHING;

  INSERT INTO admin_private.dev_payment_event_schedule_config (id, cadence_seconds, note)
  VALUES (
    1,
    1800,
    'DEV default idle cadence is 1800 seconds (30 minutes).'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO admin_private.dev_payment_event_activation (id, active_from, note)
  VALUES (
    1,
    now(),
    'DEV payment idle recovery activated after pending-event hold snapshot.'
  )
  ON CONFLICT (id) DO NOTHING;

  SELECT public.dev_payment_event_reschedule_v1() INTO v_result;
  IF coalesce(v_result->>'status', '') IS DISTINCT FROM 'success' THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: reschedule failed %', v_result;
  END IF;
  IF coalesce(v_result->>'cron', '') IS DISTINCT FROM '*/30 * * * *' THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: expected */30 schedule, got %', v_result->>'cron';
  END IF;

  SELECT count(*)::integer INTO v_payment_jobs
  FROM cron.job
  WHERE jobname = 'dev-payment-event-recovery';
  IF v_payment_jobs IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: expected one payment schedule, found %', v_payment_jobs;
  END IF;

  SELECT count(*)::integer INTO v_dispatch_after
  FROM cron.job
  WHERE jobname = 'dev-mail-dispatch-recovery';
  IF v_dispatch_after IS DISTINCT FROM v_dispatch_before THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: general dispatch schedule changed';
  END IF;

  SELECT count(*)::integer INTO v_pack_after
  FROM cron.job
  WHERE jobname = 'dev-mail-pack-retry-recovery';
  IF v_pack_after IS DISTINCT FROM v_pack_before THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: pack retry schedule changed';
  END IF;

  SELECT coalesce(string_agg(id::text || ':' || active_from::text, ',' ORDER BY id), '')
  INTO v_activation_after
  FROM admin_private.dev_mail_dispatch_activation;
  IF v_activation_after IS DISTINCT FROM v_activation_before THEN
    RAISE EXCEPTION 'dev_payment_event_schedule: general dispatch activation changed';
  END IF;
END
$setup$;
