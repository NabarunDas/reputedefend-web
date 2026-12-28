-- NOT a migration. Do not copy this file into the migration directory.
-- Do not apply it from CI, from this pull request, or on Production.
-- pendingMigrations() must stay empty. This file is a source-only DEV
-- procedure. A reviewer applies it to canonical DEV only after reading
-- apps/admin/docs/dev-payment-scheduler-install.md.
--
-- Idle payment recovery follows the DEV mail architecture: pg_cron calls
-- public.dev_payment_event_recovery_v1(), which wakes the develop Admin
-- preview with net.http_get. Vault holds the URL, bearer, and bypass.
-- The cron command is only SELECT public.dev_payment_event_recovery_v1()
-- and never contains a secret.
--
-- Unlike mail, an empty eligible set still HTTP-wakes the worker so the
-- idle heartbeat stays fresh. Signed Stripe webhooks keep draining
-- settlement events immediately and do not wait for this job.
--
-- Do not reuse mail Vault names (dev_mail_dispatch_url / bearer / bypass).
-- Dedicated payment names:
--   dev_payment_event_url
--   dev_payment_event_bearer
--   dev_payment_event_bypass
-- This file does not write Vault, schedule cron, insert activation, or
-- snapshot historical pending events. Those steps are
-- supabase/dev-only/dev_payment_event_schedule.sql.
-- This file does not alter mail tables, mail functions, or mail cron jobs.

BEGIN;

CREATE TABLE admin_private.dev_payment_event_activation (
  id smallint PRIMARY KEY CHECK (id = 1),
  active_from timestamptz NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 8 AND 200)
);
ALTER TABLE admin_private.dev_payment_event_activation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_payment_event_activation
  FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE admin_private.dev_payment_event_activation IS
  'Singleton gate for automatic DEV payment idle recovery. Absence means the idle schedule is not installed. Signed webhook processing does not require this row.';

CREATE TABLE admin_private.dev_payment_legacy_hold (
  provider_event_id text PRIMARY KEY,
  held_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 240)
);
ALTER TABLE admin_private.dev_payment_legacy_hold ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_payment_legacy_hold
  FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE admin_private.dev_payment_legacy_hold IS
  'Pending test-mode Stripe events captured at idle-scheduler install, including settlement, commercial invoice, and subscription events. Automatic recovery and later webhook retries must not replay them.';

CREATE TABLE admin_private.dev_payment_confirmation_legacy_hold (
  communication_id uuid PRIMARY KEY,
  held_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 240)
);
ALTER TABLE admin_private.dev_payment_confirmation_legacy_hold ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_payment_confirmation_legacy_hold
  FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE admin_private.dev_payment_confirmation_legacy_hold IS
  'Queued PAYMENT_CONFIRMATION and TELLOYA_PAYMENT_CONFIRMATION communications captured at idle-scheduler install. Automatic recovery must not send them.';

CREATE TABLE admin_private.dev_payment_event_emergency_pause (
  id integer PRIMARY KEY CHECK (id = 1),
  paused_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 240),
  actor_id uuid
);
ALTER TABLE admin_private.dev_payment_event_emergency_pause ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_payment_event_emergency_pause
  FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE admin_private.dev_payment_event_emergency_pause IS
  'Optional emergency pause of the idle HTTP wake. Presence stops pg_cron from calling the Admin preview. It does not block signed webhook processing.';

CREATE TABLE admin_private.dev_payment_event_http (
  id smallint PRIMARY KEY CHECK (id = 1),
  request_id bigint NOT NULL,
  requested_at timestamptz NOT NULL
);
ALTER TABLE admin_private.dev_payment_event_http ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_payment_event_http
  FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE admin_private.dev_payment_event_http IS
  'Last pg_net request id for the DEV payment idle wake. A queued GET is not settlement. Responses are read from net._http_response.id only.';

CREATE TABLE admin_private.dev_payment_event_schedule_config (
  id smallint PRIMARY KEY CHECK (id = 1),
  cadence_seconds integer NOT NULL
    CHECK (cadence_seconds >= 60 AND cadence_seconds <= 3600 AND cadence_seconds % 60 = 0),
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 8 AND 200)
);
ALTER TABLE admin_private.dev_payment_event_schedule_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_payment_event_schedule_config
  FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE admin_private.dev_payment_event_schedule_config IS
  'Actual pg_cron cadence for DEV payment idle recovery. Changing this row and calling public.dev_payment_event_reschedule_v1() updates the job. The Admin Preview heartbeat env must match.';

CREATE OR REPLACE FUNCTION admin_private.payment_cron_expression_v1(p_seconds integer)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p_seconds IS NULL
    OR p_seconds < 60
    OR p_seconds > 3600
    OR p_seconds % 60 <> 0
  THEN
    RETURN NULL;
  END IF;
  IF p_seconds = 3600 THEN
    RETURN '0 * * * *';
  END IF;
  RETURN '*/' || (p_seconds / 60)::text || ' * * * *';
END;
$$;

REVOKE ALL ON FUNCTION admin_private.payment_cron_expression_v1(integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION admin_private.payment_cron_expression_v1(integer)
  TO service_role;

CREATE FUNCTION admin_private.dev_payment_event_wake_credentials_v1(
  p_url text, p_bearer text, p_bypass text
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p_url IS NULL
    OR p_url !~ '^https://profilerelaunch-admin-git-develop-[a-z0-9-]+\.vercel\.app/api/internal/jobs/dev-payment-events$'
  THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_url');
  END IF;
  IF p_bearer IS NULL OR length(p_bearer) < 32 OR p_bearer ~ '[[:space:]]' OR position(p_bearer IN p_url) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_bearer');
  END IF;
  IF p_bypass IS NULL OR length(p_bypass) < 32 OR p_bypass ~ '[[:space:]]' OR position(p_bypass IN p_url) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_bypass');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.dev_payment_event_wake_credentials_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.dev_payment_event_wake_credentials_v1(text, text, text)
  TO service_role;

-- pg_net queue and response tables are internal. PUBLIC, anon, and
-- authenticated must not read or write them. SECURITY DEFINER recovery
-- (payment and mail) still runs as the owner and keeps required access.
CREATE FUNCTION admin_private.dev_payment_restrict_http_queue_v1()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF to_regclass('net.http_request_queue') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON TABLE net.http_request_queue FROM PUBLIC';
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
      EXECUTE 'REVOKE ALL ON TABLE net.http_request_queue FROM anon';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE 'REVOKE ALL ON TABLE net.http_request_queue FROM authenticated';
    END IF;
  END IF;
  IF to_regclass('net._http_response') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON TABLE net._http_response FROM PUBLIC';
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
      EXECUTE 'REVOKE ALL ON TABLE net._http_response FROM anon';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE 'REVOKE ALL ON TABLE net._http_response FROM authenticated';
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'httpRequestQueue', to_regclass('net.http_request_queue') IS NOT NULL,
    'httpResponse', to_regclass('net._http_response') IS NOT NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.dev_payment_restrict_http_queue_v1()
  FROM PUBLIC, anon, authenticated;
SELECT admin_private.dev_payment_restrict_http_queue_v1();

-- Pause does not block claim: signed webhooks must still drain. Hold and
-- active_from block both idle candidates and later webhook retries.
CREATE FUNCTION admin_private.dev_payment_event_block_reason_v1(p_event_id text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_event_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_private.dev_payment_legacy_hold hold
    WHERE hold.provider_event_id = p_event_id
  ) THEN
    RETURN 'legacy_hold';
  END IF;
  IF EXISTS (SELECT 1 FROM admin_private.dev_payment_event_activation WHERE id = 1) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM admin_private.stripe_event_receipts r
      JOIN admin_private.dev_payment_event_activation gate ON gate.id = 1
      WHERE r.provider_event_id = p_event_id
        AND r.created_at >= gate.active_from
    ) THEN
      RETURN 'before_activation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.dev_payment_event_block_reason_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.dev_payment_confirmation_block_reason_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_communication IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_private.dev_payment_confirmation_legacy_hold hold
    WHERE hold.communication_id = p_communication
  ) THEN
    RETURN 'legacy_hold';
  END IF;
  IF EXISTS (SELECT 1 FROM admin_private.dev_payment_event_activation WHERE id = 1) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.communications c
      JOIN admin_private.dev_payment_event_activation gate ON gate.id = 1
      WHERE c.id = p_communication
        AND c.created_at >= gate.active_from
    ) THEN
      RETURN 'before_activation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.dev_payment_confirmation_block_reason_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.dev_payment_event_candidates_v1(p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path=''
AS $$
DECLARE batch integer; events jsonb;
BEGIN
  batch := least(greatest(coalesce(p_limit, 20), 1), 20);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'eventId', picked.event_id,
    'eventType', picked.event_type,
    'objectId', picked.object_id,
    'availableAt', picked.available_at
  ) ORDER BY picked.payment_first, picked.available_at, picked.event_id), '[]'::jsonb)
  INTO events
  FROM (
    SELECT
      o.payload->>'eventId' AS event_id,
      o.payload->>'eventType' AS event_type,
      o.payload->>'objectId' AS object_id,
      o.available_at,
      CASE WHEN o.payload->>'eventType' LIKE 'payment_intent.%' THEN 0 ELSE 1 END AS payment_first
    FROM admin_private.job_outbox o
    JOIN admin_private.stripe_event_receipts r
      ON r.provider_event_id = o.payload->>'eventId'
    WHERE o.topic = 'PROCESS_STRIPE_EVENT'
      AND o.payload->>'livemode' = 'false'
      AND r.livemode IS FALSE
      AND r.event_type = o.payload->>'eventType'
      AND nullif(o.payload->>'objectId', '') IS NOT NULL
      AND r.provider_object_id = o.payload->>'objectId'
      AND o.available_at <= now()
      AND admin_private.dev_stripe_event_family_v1(o.payload->>'eventType') = 'settlement'
      AND o.payload->>'eventType' NOT LIKE 'invoice.%'
      AND o.payload->>'eventType' NOT LIKE 'setup_intent.%'
      AND admin_private.dev_payment_event_block_reason_v1(o.payload->>'eventId') IS NULL
      AND (
        r.processed IS FALSE
        OR EXISTS (
          SELECT 1 FROM admin_private.jobs finished
          WHERE finished.outbox_id = o.id
            AND (
              (finished.status = 'RUNNING' AND (finished.lease_expires_at IS NULL OR finished.lease_expires_at < now()))
              OR (finished.status IN ('PENDING', 'RETRY') AND finished.scheduled_at <= now())
            )
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM admin_private.jobs j
        WHERE j.outbox_id = o.id
          AND (
            j.status = 'SUCCEEDED'
            OR j.status = 'DEAD_LETTER'
            OR (j.status = 'RUNNING' AND j.lease_expires_at IS NOT NULL AND j.lease_expires_at >= now())
            OR (j.status IN ('PENDING', 'RETRY') AND j.scheduled_at > now())
          )
      )
    ORDER BY payment_first, o.available_at, o.id
    LIMIT batch
  ) picked;
  RETURN jsonb_build_object('status', 'success', 'events', events);
END;
$$;

CREATE OR REPLACE FUNCTION public.dev_payment_event_queue_v1()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path=''
AS $$
DECLARE n integer; oldest timestamptz;
BEGIN
  SELECT count(*)::int, min(o.available_at)
  INTO n, oldest
  FROM admin_private.job_outbox o
  JOIN admin_private.stripe_event_receipts r
    ON r.provider_event_id = o.payload->>'eventId'
  WHERE o.topic = 'PROCESS_STRIPE_EVENT'
    AND o.payload->>'livemode' = 'false'
    AND r.livemode IS FALSE
    AND r.processed IS FALSE
    AND r.event_type = o.payload->>'eventType'
    AND nullif(o.payload->>'objectId', '') IS NOT NULL
    AND r.provider_object_id = o.payload->>'objectId'
    AND admin_private.dev_stripe_event_family_v1(o.payload->>'eventType') = 'settlement'
    AND o.payload->>'eventType' NOT LIKE 'invoice.%'
    AND o.payload->>'eventType' NOT LIKE 'setup_intent.%'
    AND admin_private.dev_payment_event_block_reason_v1(o.payload->>'eventId') IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM admin_private.jobs j
      WHERE j.outbox_id = o.id AND j.status = 'SUCCEEDED'
    );
  RETURN jsonb_build_object('status', 'success', 'unprocessed', n, 'oldestAvailableAt', oldest);
END;
$$;

CREATE OR REPLACE FUNCTION public.dev_payment_event_claim_v1(
  p_event_id text,
  p_settlement_clear boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $$
DECLARE
  v_key text;
  outbox admin_private.job_outbox;
  rec admin_private.stripe_event_receipts;
  row admin_private.jobs;
  family text;
  object_id text;
  event_type text;
  token uuid;
  attempt_no integer;
  v_block text;
BEGIN
  IF p_event_id IS NULL OR p_event_id !~ '^evt_[A-Za-z0-9_]{4,160}$'
    OR length('process-stripe-event:' || p_event_id) > 200
  THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'invalid'); END IF;

  v_block := admin_private.dev_payment_event_block_reason_v1(p_event_id);
  IF v_block IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', v_block, 'eventId', p_event_id);
  END IF;

  v_key := 'process-stripe-event:' || p_event_id;
  SELECT * INTO outbox
  FROM admin_private.job_outbox
  WHERE event_key = v_key
  FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM admin_private.job_outbox WHERE event_key = v_key) THEN
      RETURN jsonb_build_object('status', 'conflict', 'reason', 'locked', 'eventId', p_event_id);
    END IF;
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing', 'eventId', p_event_id);
  END IF;

  IF outbox.topic IS DISTINCT FROM 'PROCESS_STRIPE_EVENT'
    OR outbox.payload->>'eventId' IS DISTINCT FROM p_event_id
    OR outbox.payload->>'livemode' IS DISTINCT FROM 'false'
    OR coalesce(outbox.payload->>'eventType', '') = ''
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_stripe_test', 'eventId', p_event_id);
  END IF;

  event_type := outbox.payload->>'eventType';
  object_id := nullif(outbox.payload->>'objectId', '');
  SELECT * INTO rec
  FROM admin_private.stripe_event_receipts
  WHERE provider_event_id = p_event_id
  FOR UPDATE;
  IF rec.provider_event_id IS NULL OR rec.livemode IS DISTINCT FROM false
    OR rec.event_type IS DISTINCT FROM event_type
    OR object_id IS NULL OR rec.provider_object_id IS DISTINCT FROM object_id
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'receipt', 'eventId', p_event_id);
  END IF;
  IF rec.processed IS TRUE AND outbox.promoted_at IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'eventId', p_event_id);
  END IF;

  family := admin_private.dev_stripe_event_family_v1(event_type);
  IF event_type LIKE 'invoice.%' OR event_type LIKE 'setup_intent.%' OR family = 'guard' OR (
    event_type LIKE 'invoice.%' AND EXISTS (
      SELECT 1 FROM public.guard_subscription_invoices g WHERE g.stripe_invoice_id = object_id
    )
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'guard_event', 'eventId', p_event_id, 'eventType', event_type);
  END IF;
  IF family IS DISTINCT FROM 'settlement' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'unsupported', 'eventId', p_event_id, 'eventType', event_type);
  END IF;

  IF outbox.promoted_at IS NULL AND outbox.available_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'eventId', p_event_id);
  END IF;
  IF event_type LIKE 'checkout.session.%' AND coalesce(p_settlement_clear, false) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object(
      'status', 'preflight_required',
      'eventId', p_event_id,
      'eventType', event_type,
      'objectId', object_id
    );
  END IF;

  IF outbox.promoted_at IS NULL THEN
    INSERT INTO admin_private.jobs(outbox_id, job_type, idempotency_key, payload, status, scheduled_at)
    VALUES (outbox.id, 'PROCESS_STRIPE_EVENT', outbox.event_key, outbox.payload, 'PENDING', outbox.available_at)
    ON CONFLICT (outbox_id) DO NOTHING;
    UPDATE admin_private.job_outbox
      SET promoted_at = now(), last_error = NULL
      WHERE id = outbox.id AND promoted_at IS NULL;
  END IF;

  SELECT * INTO row FROM admin_private.jobs WHERE outbox_id = outbox.id FOR UPDATE;
  IF row.id IS NULL OR row.job_type IS DISTINCT FROM 'PROCESS_STRIPE_EVENT'
    OR row.idempotency_key IS DISTINCT FROM v_key
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_stripe_test', 'eventId', p_event_id);
  END IF;
  IF row.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'eventId', p_event_id, 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'DEAD_LETTER' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'eventId', p_event_id, 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'RUNNING' AND row.lease_expires_at IS NOT NULL AND row.lease_expires_at >= now() THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased', 'eventId', p_event_id, 'jobId', row.id);
  END IF;
  IF row.status IN ('PENDING', 'RETRY') AND row.scheduled_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'eventId', p_event_id, 'jobId', row.id);
  END IF;

  IF row.status = 'RUNNING' THEN
    IF row.attempts >= row.max_attempts THEN
      PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'DEAD_LETTER', 'Maximum attempts exhausted after worker lease expiry');
      UPDATE admin_private.jobs
        SET status = 'DEAD_LETTER',
            dead_lettered_at = now(),
            lease_expires_at = NULL,
            lease_owner = NULL,
            lease_token = NULL,
            last_error = 'Maximum attempts exhausted after worker lease expiry',
            updated_at = now(),
            record_version = row.record_version + 1
        WHERE id = row.id AND status = 'RUNNING';
      RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'eventId', p_event_id, 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
    END IF;
    PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'LEASE_EXPIRED', 'Lease expired before completion');
  ELSIF row.attempts >= row.max_attempts THEN
    UPDATE admin_private.jobs
      SET status = 'DEAD_LETTER',
          dead_lettered_at = now(),
          lease_expires_at = NULL,
          lease_owner = NULL,
          lease_token = NULL,
          last_error = 'Maximum attempts exhausted after worker lease expiry',
          updated_at = now(),
          record_version = row.record_version + 1
      WHERE id = row.id AND status IN ('PENDING', 'RETRY');
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'eventId', p_event_id, 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
  END IF;

  token := gen_random_uuid();
  SELECT coalesce(max(a.attempt_number), 0) + 1 INTO attempt_no
  FROM admin_private.job_attempts a
  WHERE a.job_id = row.id;
  UPDATE admin_private.jobs
    SET status = 'RUNNING',
        claimed_at = now(),
        lease_expires_at = now() + make_interval(secs => 120),
        lease_owner = 'dev-payment-events',
        lease_token = token,
        attempts = row.attempts + 1,
        updated_at = now(),
        record_version = row.record_version + 1
    WHERE id = row.id AND attempts < max_attempts
    RETURNING * INTO row;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased', 'eventId', p_event_id);
  END IF;
  INSERT INTO admin_private.job_attempts(job_id, attempt_number, lease_owner, lease_token, deployment_id)
  VALUES (row.id, attempt_no, 'dev-payment-events', token, NULL);

  RETURN jsonb_build_object(
    'status', 'success',
    'eventId', p_event_id,
    'eventType', event_type,
    'objectId', object_id,
    'jobId', row.id,
    'jobType', row.job_type,
    'idempotencyKey', row.idempotency_key,
    'payload', row.payload,
    'leaseToken', token,
    'attempts', row.attempts,
    'maxAttempts', row.max_attempts
  );
END;
$$;

CREATE FUNCTION public.dev_payment_event_recovery_v1()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $recovery$
DECLARE
  n integer;
  v_url text;
  v_bearer text;
  v_bypass text;
  v_http integer;
  v_timed boolean;
  v_error text;
  v_found boolean;
  v_stored bigint;
  v_request bigint;
  v_requested timestamptz;
  v_credentials jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM admin_private.dev_payment_event_emergency_pause WHERE id = 1) THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', 0, 'wake', 'paused');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM admin_private.dev_payment_event_activation WHERE id = 1 AND active_from <= now()) THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', 0, 'wake', 'not_installed');
  END IF;

  SELECT (public.dev_payment_event_queue_v1()->>'unprocessed')::integer INTO n;
  n := coalesce(n, 0);

  IF NOT (
      EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_net')
      OR EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace ns ON ns.oid = p.pronamespace
        WHERE ns.nspname = 'net' AND p.proname = 'http_get'
      )
    )
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'vault')
  THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', n, 'wake', 'not_configured');
  END IF;
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_url USING 'dev_payment_event_url';
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bearer USING 'dev_payment_event_bearer';
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bypass USING 'dev_payment_event_bypass';
  v_credentials := admin_private.dev_payment_event_wake_credentials_v1(v_url, v_bearer, v_bypass);
  IF coalesce(v_credentials->>'ok', 'false') <> 'true' THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', n, 'wake', 'not_configured', 'reason', v_credentials->>'reason');
  END IF;
  SELECT h.request_id, h.requested_at INTO v_stored, v_requested
  FROM admin_private.dev_payment_event_http h
  WHERE h.id = 1;
  IF v_stored IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'net' AND c.relname = '_http_response'
  ) THEN
    v_found := false;
    EXECUTE 'SELECT status_code, timed_out, error_msg, true FROM net._http_response WHERE id = $1'
      INTO v_http, v_timed, v_error, v_found USING v_stored;
    IF v_found IS NOT TRUE THEN
      IF v_requested > now() - interval '2 minutes' THEN
        RETURN jsonb_build_object('status', 'pending', 'eligible', n, 'wake', 'in_flight', 'requestId', v_stored);
      END IF;
      DELETE FROM admin_private.dev_payment_event_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'missing', 'requestId', v_stored);
    END IF;
    IF coalesce(v_timed, false) THEN
      DELETE FROM admin_private.dev_payment_event_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'timed_out', 'requestId', v_stored);
    END IF;
    IF v_error IS NOT NULL OR v_http IS NULL OR v_http >= 400 OR v_http IN (301, 302, 303, 307, 308) THEN
      DELETE FROM admin_private.dev_payment_event_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'blocked', 'httpStatus', v_http, 'requestId', v_stored);
    END IF;
    DELETE FROM admin_private.dev_payment_event_http WHERE id = 1;
  END IF;
  BEGIN
    EXECUTE 'SELECT net.http_get(url := $1, headers := $2, timeout_milliseconds := $3)'
      INTO v_request
      USING v_url,
        jsonb_build_object(
          'Authorization', 'Bearer ' || v_bearer,
          'Content-Type', 'application/json',
          'x-vercel-protection-bypass', v_bypass
        ),
        5000;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'failed');
  END;
  IF v_request IS NULL THEN
    RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'failed');
  END IF;
  INSERT INTO admin_private.dev_payment_event_http(id, request_id, requested_at)
  VALUES (1, v_request, now())
  ON CONFLICT (id) DO UPDATE
    SET request_id = EXCLUDED.request_id, requested_at = EXCLUDED.requested_at;
  RETURN jsonb_build_object('status', 'pending', 'eligible', n, 'wake', 'requested', 'requestId', v_request);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'failed');
END;
$recovery$;

CREATE FUNCTION public.dev_payment_event_readiness_v1()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_paused boolean := false;
  v_activation boolean := false;
  v_schedule boolean := false;
  v_cron_active boolean := false;
  v_supported boolean := false;
  v_worker boolean := false;
  v_heartbeat text := 'missing';
  v_credentials boolean := false;
  v_url text;
  v_bearer text;
  v_bypass text;
  v_seconds integer;
  v_cron text;
BEGIN
  SELECT EXISTS (SELECT 1 FROM admin_private.dev_payment_event_emergency_pause WHERE id = 1)
    INTO v_paused;
  SELECT EXISTS (
    SELECT 1 FROM admin_private.dev_payment_event_activation
    WHERE id = 1 AND active_from <= now()
  ) INTO v_activation;
  SELECT cadence_seconds INTO v_seconds
  FROM admin_private.dev_payment_event_schedule_config
  WHERE id = 1;
  v_cron := admin_private.payment_cron_expression_v1(v_seconds);
  v_supported := v_cron IS NOT NULL;
  IF (
    EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron')
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'cron' AND c.relname = 'job'
    )
  ) THEN
    EXECUTE
      'SELECT EXISTS (
         SELECT 1 FROM cron.job
         WHERE jobname = $1
           AND active IS TRUE
       )'
      INTO v_cron_active
      USING 'dev-payment-event-recovery';
    IF v_supported THEN
      EXECUTE
        'SELECT EXISTS (
           SELECT 1 FROM cron.job
           WHERE jobname = $1
             AND schedule = $2
             AND command LIKE $3
             AND active IS TRUE
         )'
        INTO v_schedule
        USING 'dev-payment-event-recovery', v_cron, '%dev_payment_event_recovery_v1%';
    END IF;
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM admin_private.job_worker_heartbeats hb
    WHERE hb.worker_name = 'dev-payment-events'
      AND hb.environment = 'preview'
      AND hb.last_success_at IS NOT NULL
      AND hb.last_success_at >= now() - make_interval(secs => hb.late_after_seconds)
  ) INTO v_worker;
  IF v_worker THEN
    v_heartbeat := 'fresh';
  ELSIF EXISTS (
    SELECT 1 FROM admin_private.job_worker_heartbeats hb
    WHERE hb.worker_name = 'dev-payment-events'
      AND hb.environment = 'preview'
      AND hb.last_success_at IS NOT NULL
  ) THEN
    v_heartbeat := 'stale';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'vault') THEN
    EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_url USING 'dev_payment_event_url';
    EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bearer USING 'dev_payment_event_bearer';
    EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bypass USING 'dev_payment_event_bypass';
    v_credentials := coalesce(
      admin_private.dev_payment_event_wake_credentials_v1(v_url, v_bearer, v_bypass)->>'ok',
      'false'
    ) = 'true';
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'automatic', (NOT v_paused) AND v_activation AND v_supported AND v_schedule AND v_cron_active AND v_worker AND v_credentials,
    'activation', v_activation,
    'paused', v_paused,
    'schedule', v_schedule,
    'cronActive', v_cron_active,
    'supportedCadence', v_supported,
    'heartbeat', v_heartbeat,
    'workerHealthy', v_worker,
    'credentials', v_credentials,
    'cadenceSeconds', v_seconds,
    'cron', v_cron
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'status', 'unavailable',
    'automatic', false,
    'activation', false,
    'paused', true,
    'schedule', false,
    'cronActive', false,
    'supportedCadence', false,
    'heartbeat', 'missing',
    'workerHealthy', false,
    'credentials', false
  );
END;
$$;

CREATE FUNCTION public.dev_payment_event_reschedule_v1()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_seconds integer;
  v_cron text;
  v_jobid bigint;
  v_jobids bigint[] := ARRAY[]::bigint[];
  v_mail_before integer := 0;
  v_mail_after integer := 0;
  v_pack_before integer := 0;
  v_pack_after integer := 0;
  v_jobs integer := 0;
  v_cron_ready boolean := false;
BEGIN
  SELECT cadence_seconds INTO v_seconds
  FROM admin_private.dev_payment_event_schedule_config
  WHERE id = 1;
  v_cron := admin_private.payment_cron_expression_v1(v_seconds);
  IF v_cron IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'invalid_cadence');
  END IF;
  v_cron_ready :=
    EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron')
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace ns ON ns.oid = p.pronamespace
      WHERE ns.nspname = 'cron' AND p.proname = 'schedule'
    );
  IF NOT v_cron_ready THEN
    RETURN jsonb_build_object(
      'status', 'blocked',
      'reason', 'not_configured',
      'cadenceSeconds', v_seconds,
      'cron', v_cron
    );
  END IF;
  EXECUTE 'SELECT count(*)::integer FROM cron.job WHERE jobname = $1'
    INTO v_mail_before USING 'dev-mail-dispatch-recovery';
  EXECUTE 'SELECT count(*)::integer FROM cron.job WHERE jobname = $1'
    INTO v_pack_before USING 'dev-mail-pack-retry-recovery';
  EXECUTE 'SELECT coalesce(array_agg(jobid), ARRAY[]::bigint[]) FROM cron.job WHERE jobname = $1'
    INTO v_jobids USING 'dev-payment-event-recovery';
  IF v_jobids IS NOT NULL THEN
    FOREACH v_jobid IN ARRAY v_jobids LOOP
      PERFORM cron.unschedule(v_jobid);
    END LOOP;
  END IF;
  PERFORM cron.schedule(
    'dev-payment-event-recovery',
    v_cron,
    'SELECT public.dev_payment_event_recovery_v1()'
  );
  EXECUTE 'SELECT count(*)::integer FROM cron.job WHERE jobname = $1'
    INTO v_jobs USING 'dev-payment-event-recovery';
  EXECUTE 'SELECT count(*)::integer FROM cron.job WHERE jobname = $1'
    INTO v_mail_after USING 'dev-mail-dispatch-recovery';
  EXECUTE 'SELECT count(*)::integer FROM cron.job WHERE jobname = $1'
    INTO v_pack_after USING 'dev-mail-pack-retry-recovery';
  IF v_mail_after IS DISTINCT FROM v_mail_before
    OR v_pack_after IS DISTINCT FROM v_pack_before
  THEN
    RETURN jsonb_build_object('status', 'blocked', 'reason', 'mail_schedule_changed');
  END IF;
  IF v_jobs IS DISTINCT FROM 1 THEN
    RETURN jsonb_build_object('status', 'blocked', 'reason', 'schedule_count', 'jobs', v_jobs);
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'cadenceSeconds', v_seconds,
    'cron', v_cron,
    'jobName', 'dev-payment-event-recovery'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.commercial_payment_invoice_candidates_v1(p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE batch integer; events jsonb;
BEGIN
  batch := least(greatest(coalesce(p_limit, 20), 1), 20);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'eventId', picked.event_id,
    'eventType', picked.event_type,
    'objectId', picked.object_id
  ) ORDER BY picked.available_at, picked.event_id), '[]'::jsonb)
  INTO events
  FROM (
    SELECT
      o.payload->>'eventId' AS event_id,
      o.payload->>'eventType' AS event_type,
      o.payload->>'objectId' AS object_id,
      o.available_at
    FROM admin_private.job_outbox o
    JOIN admin_private.stripe_event_receipts r
      ON r.provider_event_id = o.payload->>'eventId'
    WHERE o.topic = 'PROCESS_STRIPE_EVENT'
      AND o.payload->>'livemode' = 'false'
      AND r.livemode IS FALSE
      AND r.event_type = o.payload->>'eventType'
      AND r.event_type IN (
        'invoice.paid',
        'invoice.payment_failed',
        'invoice.payment_action_required',
        'invoice.marked_uncollectible',
        'invoice.voided',
        'customer.subscription.updated',
        'customer.subscription.deleted'
      )
      AND nullif(o.payload->>'objectId', '') IS NOT NULL
      AND r.provider_object_id = o.payload->>'objectId'
      AND o.available_at <= now()
      AND r.processed IS FALSE
      AND admin_private.dev_payment_event_block_reason_v1(o.payload->>'eventId') IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.guard_subscription_invoices guard_invoice
        WHERE guard_invoice.stripe_invoice_id = o.payload->>'objectId'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.guard_subscriptions guard_row
        WHERE guard_row.stripe_subscription_id = o.payload->>'objectId'
      )
      AND NOT EXISTS (
        SELECT 1 FROM admin_private.jobs j
        WHERE j.outbox_id = o.id AND j.status = 'SUCCEEDED'
      )
    ORDER BY o.available_at, o.id
    LIMIT batch
  ) picked;
  RETURN jsonb_build_object('status', 'success', 'events', events);
END;
$$;

CREATE OR REPLACE FUNCTION public.commercial_payment_invoice_claim_v1(
  p_event_id text,
  p_price_id text,
  p_stripe_customer_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key text;
  outbox admin_private.job_outbox;
  rec admin_private.stripe_event_receipts;
  row admin_private.jobs;
  event_type text;
  object_id text;
  token uuid;
  attempt_no integer;
  matches integer;
  v_block text;
BEGIN
  IF p_event_id IS NULL OR p_event_id !~ '^evt_[A-Za-z0-9_]{4,160}$'
    OR length('process-stripe-event:' || p_event_id) > 200
    OR p_price_id IS NULL OR p_price_id !~ '^price_[A-Za-z0-9]+$'
    OR p_stripe_customer_id IS NULL OR p_stripe_customer_id !~ '^cus_[A-Za-z0-9]+$'
  THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'invalid', 'retryable', false); END IF;

  v_block := admin_private.dev_payment_event_block_reason_v1(p_event_id);
  IF v_block IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', v_block, 'eventId', p_event_id, 'retryable', false);
  END IF;

  v_key := 'process-stripe-event:' || p_event_id;
  SELECT * INTO outbox FROM admin_private.job_outbox WHERE event_key = v_key FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM admin_private.job_outbox WHERE event_key = v_key) THEN
      RETURN jsonb_build_object('status', 'conflict', 'reason', 'locked', 'eventId', p_event_id, 'retryable', true);
    END IF;
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing', 'eventId', p_event_id, 'retryable', false);
  END IF;
  IF outbox.topic IS DISTINCT FROM 'PROCESS_STRIPE_EVENT'
    OR outbox.payload->>'eventId' IS DISTINCT FROM p_event_id
    OR outbox.payload->>'livemode' IS DISTINCT FROM 'false'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_stripe_test', 'eventId', p_event_id, 'retryable', false);
  END IF;
  event_type := outbox.payload->>'eventType';
  object_id := nullif(outbox.payload->>'objectId', '');
  SELECT * INTO rec FROM admin_private.stripe_event_receipts WHERE provider_event_id = p_event_id FOR UPDATE;
  IF rec.provider_event_id IS NULL OR rec.livemode IS DISTINCT FROM false
    OR rec.event_type IS DISTINCT FROM event_type
    OR object_id IS NULL OR rec.provider_object_id IS DISTINCT FROM object_id
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'receipt', 'eventId', p_event_id, 'retryable', false);
  END IF;
  IF event_type NOT IN (
    'invoice.paid',
    'invoice.payment_failed',
    'invoice.payment_action_required',
    'invoice.marked_uncollectible',
    'customer.subscription.updated',
    'customer.subscription.deleted'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'unsupported', 'eventId', p_event_id, 'eventType', event_type, 'retryable', false);
  END IF;
  IF event_type IN ('customer.subscription.updated', 'customer.subscription.deleted') THEN
    IF EXISTS (
      SELECT 1 FROM public.guard_subscriptions guard_row
      WHERE guard_row.stripe_subscription_id = object_id
    ) THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'guard_event', 'eventId', p_event_id, 'retryable', false);
    END IF;
  ELSIF EXISTS (
    SELECT 1 FROM public.guard_subscription_invoices guard_invoice
    WHERE guard_invoice.stripe_invoice_id = object_id
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'guard_event', 'eventId', p_event_id, 'retryable', false);
  END IF;
  SELECT count(*)::int INTO matches
  FROM public.commercial_checkout_preparations preparation
  JOIN public.stripe_customer_maps map
    ON map.customer_id = preparation.customer_id
   AND map.livemode = false
   AND map.stripe_customer_id = p_stripe_customer_id
  WHERE preparation.stripe_price_id = p_price_id
    AND preparation.livemode = false
    AND preparation.checkout_session_id IS NOT NULL;
  IF matches = 0 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'preparation', 'eventId', p_event_id, 'retryable', false);
  END IF;
  IF matches > 1 THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'ambiguous_price', 'eventId', p_event_id, 'retryable', false);
  END IF;
  IF rec.processed IS TRUE AND outbox.promoted_at IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'eventId', p_event_id, 'retryable', false);
  END IF;
  IF outbox.promoted_at IS NULL AND outbox.available_at > pg_catalog.now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'eventId', p_event_id, 'retryable', true);
  END IF;
  IF outbox.promoted_at IS NULL THEN
    INSERT INTO admin_private.jobs(outbox_id, job_type, idempotency_key, payload, status, scheduled_at)
    VALUES (outbox.id, 'PROCESS_STRIPE_EVENT', outbox.event_key, outbox.payload, 'PENDING', outbox.available_at)
    ON CONFLICT (outbox_id) DO NOTHING;
    UPDATE admin_private.job_outbox SET promoted_at = pg_catalog.now(), last_error = NULL
    WHERE id = outbox.id AND promoted_at IS NULL;
  END IF;
  SELECT * INTO row FROM admin_private.jobs WHERE outbox_id = outbox.id FOR UPDATE;
  IF row.id IS NULL OR row.job_type IS DISTINCT FROM 'PROCESS_STRIPE_EVENT' OR row.idempotency_key IS DISTINCT FROM v_key THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_stripe_test', 'eventId', p_event_id, 'retryable', false);
  END IF;
  IF row.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'eventId', p_event_id, 'jobId', row.id, 'retryable', false);
  END IF;
  IF row.status = 'DEAD_LETTER' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'eventId', p_event_id, 'jobId', row.id, 'retryable', false);
  END IF;
  IF row.status = 'RUNNING' AND row.lease_expires_at IS NOT NULL AND row.lease_expires_at >= pg_catalog.now() THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased', 'eventId', p_event_id, 'jobId', row.id, 'retryable', true);
  END IF;
  IF row.status IN ('PENDING', 'RETRY') AND row.scheduled_at > pg_catalog.now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'eventId', p_event_id, 'jobId', row.id, 'retryable', true);
  END IF;
  IF row.status = 'RUNNING' THEN
    IF row.attempts >= row.max_attempts THEN
      PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'DEAD_LETTER', 'Maximum attempts exhausted after worker lease expiry');
      UPDATE admin_private.jobs
        SET status = 'DEAD_LETTER', dead_lettered_at = pg_catalog.now(), lease_expires_at = NULL,
            lease_owner = NULL, lease_token = NULL, last_error = 'Maximum attempts exhausted after worker lease expiry',
            updated_at = pg_catalog.now(), record_version = row.record_version + 1
        WHERE id = row.id AND status = 'RUNNING';
      RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'eventId', p_event_id, 'jobId', row.id, 'retryable', false);
    END IF;
    PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'LEASE_EXPIRED', 'Lease expired before completion');
  ELSIF row.attempts >= row.max_attempts THEN
    UPDATE admin_private.jobs
      SET status = 'DEAD_LETTER', dead_lettered_at = pg_catalog.now(), lease_expires_at = NULL,
          lease_owner = NULL, lease_token = NULL, last_error = 'Maximum attempts exhausted after worker lease expiry',
          updated_at = pg_catalog.now(), record_version = row.record_version + 1
      WHERE id = row.id AND status IN ('PENDING', 'RETRY');
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'eventId', p_event_id, 'jobId', row.id, 'retryable', false);
  END IF;
  token := pg_catalog.gen_random_uuid();
  SELECT coalesce(max(attempt.attempt_number), 0) + 1 INTO attempt_no
  FROM admin_private.job_attempts attempt WHERE attempt.job_id = row.id;
  UPDATE admin_private.jobs
    SET status = 'RUNNING', claimed_at = pg_catalog.now(),
        lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => 120),
        lease_owner = 'dev-payment-events', lease_token = token, attempts = row.attempts + 1,
        updated_at = pg_catalog.now(), record_version = row.record_version + 1
    WHERE id = row.id AND attempts < max_attempts
    RETURNING * INTO row;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased', 'eventId', p_event_id, 'retryable', true);
  END IF;
  INSERT INTO admin_private.job_attempts(job_id, attempt_number, lease_owner, lease_token, deployment_id)
  VALUES (row.id, attempt_no, 'dev-payment-events', token, NULL);
  RETURN jsonb_build_object(
    'status', 'success', 'eventId', p_event_id, 'eventType', event_type, 'objectId', object_id,
    'jobId', row.id, 'jobType', row.job_type, 'idempotencyKey', row.idempotency_key,
    'leaseToken', token, 'attempts', row.attempts, 'maxAttempts', row.max_attempts, 'retryable', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.dev_payment_confirmation_claim_v1(p_customer_origin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  comm public.communications;
  expected text;
  text_upload text;
  html_upload text;
  text_urls integer;
  html_urls integer;
  outbox admin_private.job_outbox;
  row admin_private.jobs;
  token uuid;
  attempt_no integer;
  v_key text;
BEGIN
  IF p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
  END IF;

  SELECT c.* INTO comm
  FROM public.guided_payment_confirmations link
  JOIN public.communications c ON c.id = link.communication_id
  JOIN public.payment_receipts receipt ON receipt.id = link.receipt_id
  WHERE c.template_key = 'PAYMENT_CONFIRMATION'
    AND c.lifecycle = 'QUEUED'
    AND c.content_locked IS TRUE
    AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
    AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
    AND c.delivery_status IS DISTINCT FROM 'TRANSIENT_BOUNCE'
    AND c.delivery_status IS DISTINCT FROM 'UNDETERMINED_BOUNCE'
    AND c.delivery_status IS DISTINCT FROM 'ACCEPTANCE_UNKNOWN'
    AND c.first_provider_attempt_at IS NULL
    AND admin_private.dev_payment_confirmation_block_reason_v1(c.id) IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM admin_private.job_outbox queued
      JOIN admin_private.jobs job ON job.outbox_id = queued.id
      WHERE queued.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
        AND (
          job.status IN ('SUCCEEDED', 'DEAD_LETTER')
          OR (
            job.status = 'RUNNING'
            AND job.lease_expires_at IS NOT NULL
            AND job.lease_expires_at >= now()
          )
        )
    )
  ORDER BY c.created_at
  LIMIT 1
  FOR UPDATE OF c SKIP LOCKED;

  IF comm.id IS NULL THEN
    RETURN jsonb_build_object('status', 'empty');
  END IF;

  expected := 'payments';
  text_upload := substring(comm.body_text from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
  html_upload := substring(coalesce(comm.body_html, '') from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
  text_urls := admin_private.fulfilment_page_count_v1(comm.body_text, expected);
  html_urls := admin_private.fulfilment_page_count_v1(comm.body_html, expected);
  IF comm.body_html IS NULL
    OR text_urls IS DISTINCT FROM 1
    OR html_urls IS DISTINCT FROM 1
    OR text_upload IS DISTINCT FROM html_upload
    OR text_upload IS NULL
    OR position(p_customer_origin || '/portal/cases/' IN text_upload) IS DISTINCT FROM 1
    OR right(text_upload, length(expected)) IS DISTINCT FROM expected
    OR position('#t=' in comm.body_text) > 0
    OR position('#t=' in comm.body_html) > 0
    OR position('/action/' in comm.body_text) > 0
    OR position('/action/' in comm.body_html) > 0
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
  END IF;

  v_key := 'send-email:' || comm.id::text || ':v' || comm.content_version::text;
  IF length(v_key) > 200 THEN RETURN jsonb_build_object('status', 'invalid'); END IF;

  SELECT * INTO outbox FROM admin_private.job_outbox WHERE event_key = v_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF outbox.topic IS DISTINCT FROM 'SEND_EMAIL'
    OR outbox.aggregate_id IS DISTINCT FROM comm.id
    OR outbox.payload->>'communicationId' IS DISTINCT FROM comm.id::text
    OR outbox.payload->>'contentVersion' IS DISTINCT FROM comm.content_version::text
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  IF outbox.promoted_at IS NULL AND outbox.available_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
  END IF;

  IF outbox.promoted_at IS NULL THEN
    INSERT INTO admin_private.jobs(outbox_id, job_type, idempotency_key, payload, status, scheduled_at)
    VALUES (outbox.id, 'SEND_EMAIL', outbox.event_key, outbox.payload, 'PENDING', outbox.available_at)
    ON CONFLICT (outbox_id) DO NOTHING;
    UPDATE admin_private.job_outbox
      SET promoted_at = now(), last_error = NULL
      WHERE id = outbox.id AND promoted_at IS NULL;
  END IF;

  SELECT * INTO row FROM admin_private.jobs WHERE outbox_id = outbox.id FOR UPDATE;
  IF row.id IS NULL OR row.job_type IS DISTINCT FROM 'SEND_EMAIL' OR row.idempotency_key IS DISTINCT FROM v_key THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  IF row.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'DEAD_LETTER' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'RUNNING' AND row.lease_expires_at IS NOT NULL AND row.lease_expires_at >= now() THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased', 'jobId', row.id);
  END IF;
  IF comm.delivery_status IN ('PROVIDER_ACCEPTED', 'DELIVERED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE') THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF comm.delivery_status = 'ACCEPTANCE_UNKNOWN' OR comm.first_provider_attempt_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'acceptance_unknown', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status IN ('PENDING', 'RETRY') AND row.scheduled_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'jobId', row.id);
  END IF;

  IF row.status = 'RUNNING' THEN
    IF row.attempts >= row.max_attempts THEN
      PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'DEAD_LETTER', 'Maximum attempts exhausted after worker lease expiry');
      UPDATE admin_private.jobs
        SET status = 'DEAD_LETTER', dead_lettered_at = now(), lease_expires_at = NULL,
            lease_owner = NULL, lease_token = NULL,
            last_error = 'Maximum attempts exhausted after worker lease expiry',
            updated_at = now(), record_version = row.record_version + 1
        WHERE id = row.id AND status = 'RUNNING';
      RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
    END IF;
    PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'LEASE_EXPIRED', 'Lease expired before completion');
  ELSIF row.attempts >= row.max_attempts THEN
    UPDATE admin_private.jobs
      SET status = 'DEAD_LETTER', dead_lettered_at = now(), lease_expires_at = NULL,
          lease_owner = NULL, lease_token = NULL,
          last_error = 'Maximum attempts exhausted after worker lease expiry',
          updated_at = now(), record_version = row.record_version + 1
      WHERE id = row.id AND status IN ('PENDING', 'RETRY');
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
  END IF;

  token := extensions.gen_random_uuid();
  SELECT coalesce(max(a.attempt_number), 0) + 1 INTO attempt_no
  FROM admin_private.job_attempts a WHERE a.job_id = row.id;
  UPDATE admin_private.jobs
    SET status = 'RUNNING', claimed_at = now(),
        lease_expires_at = now() + make_interval(secs => 120),
        lease_owner = 'dev-payment-events', lease_token = token,
        attempts = row.attempts + 1, updated_at = now(),
        record_version = row.record_version + 1
    WHERE id = row.id AND attempts < max_attempts
    RETURNING * INTO row;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased');
  END IF;
  INSERT INTO admin_private.job_attempts(job_id, attempt_number, lease_owner, lease_token, deployment_id)
  VALUES (row.id, attempt_no, 'dev-payment-events', token, NULL);

  RETURN jsonb_build_object(
    'status', 'success',
    'replay', false,
    'jobId', row.id,
    'jobType', row.job_type,
    'idempotencyKey', row.idempotency_key,
    'payload', row.payload,
    'leaseToken', token,
    'attemptNumber', row.attempts,
    'attempts', row.attempts,
    'maxAttempts', row.max_attempts
  );
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_payment_confirmation_mail_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  comm public.communications;
BEGIN
  SELECT * INTO comm FROM public.communications WHERE id = p_communication;
  IF comm.id IS NULL OR comm.template_key IS DISTINCT FROM 'TELLOYA_PAYMENT_CONFIRMATION' THEN
    RETURN 'not_queued';
  END IF;
  IF admin_private.dev_payment_confirmation_block_reason_v1(p_communication) IS NOT NULL THEN
    RETURN admin_private.dev_payment_confirmation_block_reason_v1(p_communication);
  END IF;
  IF comm.case_id IS NOT NULL OR comm.commercial_subscription_id IS NULL THEN
    RETURN 'recipient_mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.communication_templates template
    WHERE template.template_key = 'TELLOYA_PAYMENT_CONFIRMATION'
      AND template.status = 'APPROVED'
      AND template.version = comm.template_version
  ) THEN
    RETURN 'template';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.commercial_subscriptions sub
    JOIN public.customers cu ON cu.id = sub.customer_id
    WHERE sub.id = comm.commercial_subscription_id
      AND sub.customer_id = comm.customer_id
      AND sub.business_id = comm.business_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(cu.email)
  ) THEN
    RETURN 'recipient_mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_payment_confirmations confirmation
    WHERE confirmation.communication_id = comm.id
  ) THEN
    RETURN 'not_queued';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.dev_payment_event_candidates_v1(integer)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.dev_payment_event_queue_v1()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.dev_payment_event_claim_v1(text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.dev_payment_event_recovery_v1()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dev_payment_event_readiness_v1()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dev_payment_event_reschedule_v1()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_payment_event_candidates_v1(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.dev_payment_event_queue_v1() TO service_role;
GRANT EXECUTE ON FUNCTION public.dev_payment_event_claim_v1(text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.dev_payment_event_recovery_v1() TO service_role;
GRANT EXECUTE ON FUNCTION public.dev_payment_event_readiness_v1() TO service_role;
GRANT EXECUTE ON FUNCTION public.dev_payment_event_reschedule_v1() TO service_role;

COMMIT;
