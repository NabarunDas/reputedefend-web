-- NOT a migration. Do not copy this file into the migration directory.
-- Do not apply it from CI, from this pull request, from develop, or on
-- Production. pendingMigrations() must stay empty.
--
-- Source-only Batch 2 preparation. Same design as
-- supabase/dev-only/dev_payment_event_recovery_v1.sql:
--   pg_cron → recovery function → net.http_get GET wake
--   Vault credentials, never in cron.command
--   configurable cadence in a singleton config row
--   historical pending hold + active_from
--   emergency pause stops idle HTTP only
--   signed Stripe webhooks stay immediate
--
-- Production differences:
--   default cadence 300 seconds (*/5 * * * *)
--   livemode = true
--   Vault names production_payment_event_url / bearer / bypass
--   URL https://admin.profilerelaunch.com/api/internal/jobs/payment-events
--   cron job name payment-event-recovery
--
-- Do not reuse DEV or mail Vault names. Do not schedule this job from
-- this change. PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED stays false.
-- supabase/dev-only/production_payment_event_schedule.sql refuses to run.

BEGIN;

CREATE TABLE admin_private.production_payment_event_activation (
  id smallint PRIMARY KEY CHECK (id = 1),
  active_from timestamptz NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 8 AND 200)
);
ALTER TABLE admin_private.production_payment_event_activation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.production_payment_event_activation
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.production_payment_legacy_hold (
  provider_event_id text PRIMARY KEY,
  held_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 240)
);
ALTER TABLE admin_private.production_payment_legacy_hold ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.production_payment_legacy_hold
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.production_payment_event_emergency_pause (
  id integer PRIMARY KEY CHECK (id = 1),
  paused_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 240),
  actor_id uuid
);
ALTER TABLE admin_private.production_payment_event_emergency_pause ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.production_payment_event_emergency_pause
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.production_payment_event_http (
  id smallint PRIMARY KEY CHECK (id = 1),
  request_id bigint NOT NULL,
  requested_at timestamptz NOT NULL
);
ALTER TABLE admin_private.production_payment_event_http ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.production_payment_event_http
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.production_payment_event_schedule_config (
  id smallint PRIMARY KEY CHECK (id = 1),
  cadence_seconds integer NOT NULL
    CHECK (cadence_seconds >= 60 AND cadence_seconds <= 3600 AND cadence_seconds % 60 = 0),
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 8 AND 200)
);
ALTER TABLE admin_private.production_payment_event_schedule_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.production_payment_event_schedule_config
  FROM PUBLIC, anon, authenticated, service_role;

-- Explicit Production approval. This file never inserts a row. Absence
-- blocks public.production_payment_event_reschedule_v1() from installing
-- cron. A later reviewed change must insert this singleton after approval.
CREATE TABLE admin_private.production_payment_schedule_approval (
  id smallint PRIMARY KEY CHECK (id = 1),
  approved_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  approved_by text NOT NULL CHECK (length(btrim(approved_by)) BETWEEN 1 AND 120),
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 8 AND 200)
);
ALTER TABLE admin_private.production_payment_schedule_approval ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.production_payment_schedule_approval
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.production_payment_restrict_http_queue_v1()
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

REVOKE ALL ON FUNCTION admin_private.production_payment_restrict_http_queue_v1()
  FROM PUBLIC, anon, authenticated;
SELECT admin_private.production_payment_restrict_http_queue_v1();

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

CREATE FUNCTION admin_private.production_payment_event_wake_credentials_v1(
  p_url text, p_bearer text, p_bypass text
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p_url IS NULL
    OR p_url IS DISTINCT FROM 'https://admin.profilerelaunch.com/api/internal/jobs/payment-events'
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

REVOKE ALL ON FUNCTION admin_private.production_payment_event_wake_credentials_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.production_payment_event_wake_credentials_v1(text, text, text)
  TO service_role;

CREATE FUNCTION admin_private.production_payment_event_block_reason_v1(p_event_id text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_event_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_private.production_payment_legacy_hold hold
    WHERE hold.provider_event_id = p_event_id
  ) THEN
    RETURN 'legacy_hold';
  END IF;
  IF EXISTS (SELECT 1 FROM admin_private.production_payment_event_activation WHERE id = 1) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM admin_private.stripe_event_receipts r
      JOIN admin_private.production_payment_event_activation gate ON gate.id = 1
      WHERE r.provider_event_id = p_event_id
        AND r.created_at >= gate.active_from
        AND r.livemode IS TRUE
    ) THEN
      RETURN 'before_activation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.production_payment_event_block_reason_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.production_payment_event_recovery_v1()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $recovery$
DECLARE
  n integer := 0;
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
  IF EXISTS (SELECT 1 FROM admin_private.production_payment_event_emergency_pause WHERE id = 1) THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', 0, 'wake', 'paused');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.production_payment_event_activation
    WHERE id = 1 AND active_from <= now()
  ) THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', 0, 'wake', 'not_installed');
  END IF;

  SELECT count(*)::integer INTO n
  FROM admin_private.job_outbox o
  JOIN admin_private.stripe_event_receipts r
    ON r.provider_event_id = o.payload->>'eventId'
  WHERE o.topic = 'PROCESS_STRIPE_EVENT'
    AND o.payload->>'livemode' = 'true'
    AND r.livemode IS TRUE
    AND r.processed IS FALSE
    AND admin_private.production_payment_event_block_reason_v1(o.payload->>'eventId') IS NULL;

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
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_url USING 'production_payment_event_url';
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bearer USING 'production_payment_event_bearer';
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bypass USING 'production_payment_event_bypass';
  v_credentials := admin_private.production_payment_event_wake_credentials_v1(v_url, v_bearer, v_bypass);
  IF coalesce(v_credentials->>'ok', 'false') <> 'true' THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', n, 'wake', 'not_configured', 'reason', v_credentials->>'reason');
  END IF;
  SELECT h.request_id, h.requested_at INTO v_stored, v_requested
  FROM admin_private.production_payment_event_http h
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
      DELETE FROM admin_private.production_payment_event_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'missing', 'requestId', v_stored);
    END IF;
    IF coalesce(v_timed, false) THEN
      DELETE FROM admin_private.production_payment_event_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'timed_out', 'requestId', v_stored);
    END IF;
    IF v_error IS NOT NULL OR v_http IS NULL OR v_http >= 400 OR v_http IN (301, 302, 303, 307, 308) THEN
      DELETE FROM admin_private.production_payment_event_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'blocked', 'httpStatus', v_http, 'requestId', v_stored);
    END IF;
    DELETE FROM admin_private.production_payment_event_http WHERE id = 1;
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
  INSERT INTO admin_private.production_payment_event_http(id, request_id, requested_at)
  VALUES (1, v_request, now())
  ON CONFLICT (id) DO UPDATE
    SET request_id = EXCLUDED.request_id, requested_at = EXCLUDED.requested_at;
  RETURN jsonb_build_object('status', 'pending', 'eligible', n, 'wake', 'requested', 'requestId', v_request);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'failed');
END;
$recovery$;

CREATE FUNCTION public.production_payment_event_reschedule_v1()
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
  v_jobs integer := 0;
  v_cron_ready boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.production_payment_schedule_approval WHERE id = 1
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'unapproved');
  END IF;
  SELECT cadence_seconds INTO v_seconds
  FROM admin_private.production_payment_event_schedule_config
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
  EXECUTE 'SELECT coalesce(array_agg(jobid), ARRAY[]::bigint[]) FROM cron.job WHERE jobname = $1'
    INTO v_jobids USING 'payment-event-recovery';
  IF v_jobids IS NOT NULL THEN
    FOREACH v_jobid IN ARRAY v_jobids LOOP
      PERFORM cron.unschedule(v_jobid);
    END LOOP;
  END IF;
  PERFORM cron.schedule(
    'payment-event-recovery',
    v_cron,
    'SELECT public.production_payment_event_recovery_v1()'
  );
  EXECUTE 'SELECT count(*)::integer FROM cron.job WHERE jobname = $1'
    INTO v_jobs USING 'payment-event-recovery';
  EXECUTE 'SELECT count(*)::integer FROM cron.job WHERE jobname = $1'
    INTO v_mail_after USING 'dev-mail-dispatch-recovery';
  IF v_mail_after IS DISTINCT FROM v_mail_before THEN
    RETURN jsonb_build_object('status', 'blocked', 'reason', 'mail_schedule_changed');
  END IF;
  IF v_jobs IS DISTINCT FROM 1 THEN
    RETURN jsonb_build_object('status', 'blocked', 'reason', 'schedule_count', 'jobs', v_jobs);
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'cadenceSeconds', v_seconds,
    'cron', v_cron,
    'jobName', 'payment-event-recovery'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.production_payment_event_recovery_v1()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.production_payment_event_reschedule_v1()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.production_payment_event_recovery_v1() TO service_role;
GRANT EXECUTE ON FUNCTION public.production_payment_event_reschedule_v1() TO service_role;

COMMIT;
