-- TELLOYA-VOICE-03: route signed inbound admission.
-- Forward-only. Do not edit 20261211160000 or earlier files.
--
-- The signed call_inbound webhook was still calling only
-- public.commercial_telephone_reserve_inbound_v1, which admits one open DEV
-- direct-test window and does not apply the completed-call allowance.
-- This file adds a named router. An open test window stays on that direct-test
-- function and cannot fall through into a customer minute. With no open window,
-- a customer call is admitted only when an explicit operational release row
-- exists, the provider configuration for that environment is current, and the
-- existing completed-call allowance accepts it. No release row is inserted.
-- Hosted activation, the live constraint, and forwarding verification stay closed.
-- An open test window stays on the direct-test reserve. A forwarded connection
-- window is not admitted there, and this file does not treat it as verified.
-- Customer-phone settlement requires the echoed admission reference on every
-- lifecycle event for that call. Another open test window on the same number
-- does not exempt it. Only an exact test binding, an exact test call ref, or
-- a web call that is not already a customer-phone call stays off that check.
-- A missing destination cannot turn a known phone call into a web call.
-- The release gates a new admission. It does not reopen an unbound customer
-- call after it is closed or revoked. The agent and the agent version approved
-- at admission are stored on the admission row. Later events match that
-- snapshot. A later configuration change does not rewrite it. A wrong agent
-- is rejected before the admission row is bound.


CREATE TABLE admin_private.commercial_operational_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  purpose text NOT NULL CHECK (purpose = 'customer_phone'),
  opened_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  revoked_at timestamptz,
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 240)
);

CREATE UNIQUE INDEX commercial_operational_releases_open_idx
  ON admin_private.commercial_operational_releases (environment, purpose)
  WHERE revoked_at IS NULL;

ALTER TABLE admin_private.commercial_operational_releases ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE admin_private.commercial_operational_releases
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.commercial_operational_releases IS
  'Empty until a later reviewed release. A row does not drop service_provisions_live_closed, verify forwarding, or send mail.';

CREATE FUNCTION admin_private.commercial_operational_release_open_v1(p_environment text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_operational_releases release
    WHERE release.environment = p_environment
      AND release.purpose = 'customer_phone'
      AND release.revoked_at IS NULL
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.commercial_operational_release_open_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_operational_release_open_v1(text) IS
  'True only when a later release has opened customer-phone admission for that environment. This migration inserts no row.';

-- Nullable on purpose. Rows created before this column have no pinned version.
-- They are not backfilled from the current configuration.
ALTER TABLE admin_private.commercial_usage_admissions
  ADD COLUMN agent_version integer;

ALTER TABLE admin_private.commercial_usage_admissions
  ADD CONSTRAINT commercial_usage_admissions_agent_version_range
  CHECK (agent_version IS NULL OR (agent_version >= 0 AND agent_version <= 999999999));

COMMENT ON COLUMN admin_private.commercial_usage_admissions.agent_version IS
  'Agent version approved when this admission was opened. Null on older rows. Settlement matches this snapshot and does not read a later configuration.';

CREATE FUNCTION public.commercial_operational_reserve_inbound_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  env text;
  to_number text;
  scope text;
  decided jsonb;
  config admin_private.commercial_telephone_provider_configurations%ROWTYPE;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  pinned integer;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;
  env := p_payload ->> 'environment';
  to_number := p_payload ->> 'toNumber';
  scope := p_payload ->> 'callScope';
  IF env NOT IN ('dev', 'production')
    OR to_number IS NULL
    OR to_number !~ '^\+[1-9][0-9]{7,14}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;

  -- An open test window owns this number. The direct-test reserve admits only
  -- DIRECT_REACHABILITY. A forwarded window stays denied here and does not
  -- continue into a customer minute.
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_sessions session_row
    WHERE session_row.environment = env
      AND session_row.allocated_e164 = to_number
      AND session_row.status = 'open'
      AND session_row.expires_at > pg_catalog.now()
  ) THEN
    RETURN public.commercial_telephone_reserve_inbound_v1(p_payload);
  END IF;

  IF scope IS DISTINCT FROM 'customer_phone' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'customer_scope_required', 'billable', false, 'controlledTest', false);
  END IF;
  IF NOT admin_private.commercial_operational_release_open_v1(env) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'operational_release_closed', 'billable', false, 'controlledTest', false);
  END IF;

  SELECT * INTO config
  FROM admin_private.commercial_telephone_provider_configurations
  WHERE e164 = to_number
    AND environment = env
    AND revoked_at IS NULL
    AND status = 'current'
  ORDER BY approved_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'billable', false, 'controlledTest', false);
  END IF;

  SELECT * INTO owner
  FROM admin_private.commercial_provider_number_owners
  WHERE provider = 'telloya_voice'
    AND e164 = to_number
    AND environment = env;
  IF NOT FOUND OR owner.agent_ref IS DISTINCT FROM config.agent_ref THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'controlledTest', false);
  END IF;

  decided := public.commercial_usage_reserve_inbound_v1(p_payload);
  decided := decided || pg_catalog.jsonb_build_object('controlledTest', false);
  IF decided ->> 'status' IN ('admitted', 'replay') AND coalesce(decided ->> 'billable', 'false') = 'true' THEN
    -- Pin the version that approved this call. A replay does not copy a later configuration.
    IF decided ->> 'status' = 'admitted' THEN
      UPDATE admin_private.commercial_usage_admissions AS admission
      SET agent_version = config.agent_version
      WHERE admission.admission_ref = decided ->> 'admissionRef'
        AND admission.environment = env
        AND admission.call_scope = 'customer_phone'
        AND admission.decision = 'admitted'
        AND admission.agent_version IS NULL;
    END IF;
    SELECT admission.agent_version INTO pinned
    FROM admin_private.commercial_usage_admissions AS admission
    WHERE admission.admission_ref = decided ->> 'admissionRef'
      AND admission.environment = env;
    IF pinned IS NOT NULL THEN
      decided := decided || pg_catalog.jsonb_build_object('agentVersion', pinned);
    END IF;
  END IF;
  RETURN decided;
END;
$fn$;

REVOKE ALL ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb) IS
  'Named PostgREST argument p_payload. An open test window uses the direct-only reserve. A forwarded connection test is not admitted and is not verified. Otherwise customer admission stays closed until a later operational release, a current provider configuration for that environment and number, and the completed-call allowance all agree. Production has no provider-configuration row. This function does not set LIVE, verify forwarding, or create a charge.';


CREATE OR REPLACE FUNCTION admin_private.commercial_usage_bind_inbound_admission_v1(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_environment text;
  v_call_ref text;
  v_number text;
  v_quoted text;
  v_event_agent text;
  v_now timestamptz;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_row admin_private.commercial_usage_admissions%ROWTYPE;
  v_reservation admin_private.commercial_usage_reservations%ROWTYPE;
  v_reservation_id uuid;
BEGIN
  IF p_event IS NULL OR pg_catalog.jsonb_typeof(p_event) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;
  BEGIN
    v_environment := p_event->>'environment';
    v_call_ref := NULLIF(p_event->>'providerCallRef', '');
    v_number := NULLIF(p_event->>'toNumber', '');
    v_quoted := NULLIF(p_event->>'admissionRef', '');
    v_event_agent := NULLIF(p_event->>'agentRef', '');
    IF NULLIF(p_event->>'now', '') IS NOT NULL THEN
      v_now := (p_event->>'now')::timestamptz;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN
      RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END;
  IF v_environment NOT IN ('dev', 'production')
    OR v_call_ref IS NULL
    OR v_call_ref !~ '^[A-Za-z0-9_-]{1,128}$'
    OR v_number IS NULL
    OR v_number !~ '^\+[1-9][0-9]{7,14}$'
    OR v_now IS NULL
    OR (v_quoted IS NOT NULL AND v_quoted !~ '^adm_[0-9a-f]{32}$')
    OR (v_event_agent IS NOT NULL AND v_event_agent !~ '^[A-Za-z0-9_-]{8,128}$')
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('commercial-usage:' || v_environment || ':' || v_call_ref)::bigint);

  IF v_quoted IS NOT NULL THEN
    SELECT * INTO v_row
    FROM admin_private.commercial_usage_admissions
    WHERE admission_ref = v_quoted AND environment = v_environment;
  ELSE
    SELECT * INTO v_row
    FROM admin_private.commercial_usage_admissions
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
  END IF;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unbound', 'reason', 'correlation_unverified', 'billable', false);
  END IF;
  PERFORM admin_private.commercial_usage_lock_period_v1(v_row.subscription_id, v_row.period_start);
  SELECT * INTO v_row
  FROM admin_private.commercial_usage_admissions
  WHERE id = v_row.id
  FOR UPDATE;

  -- Identity is checked before any reservation, expiry, or bind update.
  -- The version is the one stored on this admission, not the current configuration.
  IF v_event_agent IS NOT NULL AND v_event_agent IS DISTINCT FROM v_row.agent_ref THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'admissionRef', v_row.admission_ref
    );
  END IF;
  IF v_row.agent_version IS NULL THEN
    IF p_event ? 'agentVersion' AND pg_catalog.jsonb_typeof(p_event -> 'agentVersion') IS DISTINCT FROM 'null' THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'admissionRef', v_row.admission_ref
      );
    END IF;
  ELSIF NOT (p_event ? 'agentVersion')
    OR pg_catalog.jsonb_typeof(p_event -> 'agentVersion') IS DISTINCT FROM 'number'
    OR (p_event ->> 'agentVersion') !~ '^[0-9]+$'
    OR (p_event ->> 'agentVersion')::integer IS DISTINCT FROM v_row.agent_version
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'admissionRef', v_row.admission_ref
    );
  END IF;

  IF v_row.decision IS DISTINCT FROM 'admitted' OR v_row.to_number IS DISTINCT FROM v_number THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;
  IF v_row.provider_call_ref IS NOT NULL AND v_row.provider_call_ref IS DISTINCT FROM v_call_ref THEN
    RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;
  IF v_row.state = 'reserved'
    AND v_row.bound_at IS NULL
    AND v_row.expires_at <= pg_catalog.clock_timestamp()
  THEN
    IF v_row.provider_call_ref IS NOT NULL AND EXISTS (
      SELECT 1 FROM admin_private.commercial_usage_events AS event
      WHERE event.environment = v_row.environment AND event.provider_call_ref = v_row.provider_call_ref
    ) THEN
      UPDATE admin_private.commercial_usage_admissions
      SET state = 'bound', bound_at = pg_catalog.clock_timestamp()
      WHERE id = v_row.id AND state = 'reserved';
    ELSE
      IF v_row.reservation_id IS NOT NULL THEN
        UPDATE admin_private.commercial_usage_reservations
        SET state = 'released'
        WHERE id = v_row.reservation_id AND state = 'open';
      END IF;
      UPDATE admin_private.commercial_usage_admissions
      SET state = 'expired', released_at = pg_catalog.clock_timestamp()
      WHERE id = v_row.id AND state = 'reserved';
    END IF;
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'admission_expired', 'billable', false, 'admissionRef', v_row.admission_ref
    );
  END IF;
  IF v_row.state NOT IN ('reserved', 'bound') THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'admission_closed', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;

  SELECT * INTO v_owner
  FROM admin_private.commercial_provider_number_owners
  WHERE provider = 'telloya_voice' AND e164 = v_number AND environment = v_environment;
  IF NOT FOUND
    OR v_owner.subscription_id IS DISTINCT FROM v_row.subscription_id
    OR v_owner.business_id IS DISTINCT FROM v_row.business_id
    OR v_owner.location_id IS DISTINCT FROM v_row.location_id
    OR v_owner.customer_id IS DISTINCT FROM v_row.customer_id
    OR v_owner.agent_ref IS DISTINCT FROM v_row.agent_ref
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;

  IF v_row.state = 'bound' AND v_row.provider_call_ref = v_call_ref THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'replay',
      'decision', 'bound',
      'billable', true,
      'admissionRef', v_row.admission_ref,
      'agentRef', v_row.agent_ref,
      'providerCallRef', v_call_ref
    );
  END IF;

  v_reservation_id := v_row.reservation_id;
  IF v_reservation_id IS NULL THEN
    BEGIN
      INSERT INTO admin_private.commercial_usage_reservations(
        environment, provider_call_ref, subscription_id, location_id, business_id,
        period_start, period_end, reserved_seconds, state, plan_version_id,
        included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
        overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
      )
      SELECT
        v_row.environment, v_call_ref, v_row.subscription_id, v_row.location_id, v_row.business_id,
        v_row.period_start, v_row.period_end, 0, 'open', acceptance.plan_version_id,
        v_row.included_minutes_snapshot, false, v_row.overage_opt_in_snapshot,
        v_row.overage_rate_minor_snapshot, v_row.overage_cap_minor_snapshot, v_row.overage_consent_at
      FROM public.commercial_offer_acceptances AS acceptance
      WHERE acceptance.subscription_id = v_row.subscription_id
      RETURNING id INTO v_reservation_id;
    EXCEPTION
      WHEN unique_violation THEN
        SELECT * INTO v_reservation
        FROM admin_private.commercial_usage_reservations
        WHERE environment = v_environment AND provider_call_ref = v_call_ref;
        IF NOT FOUND
          OR v_reservation.subscription_id IS DISTINCT FROM v_row.subscription_id
          OR v_reservation.business_id IS DISTINCT FROM v_row.business_id
          OR v_reservation.location_id IS DISTINCT FROM v_row.location_id
          OR v_reservation.period_start IS DISTINCT FROM v_row.period_start
          OR v_reservation.period_end IS DISTINCT FROM v_row.period_end
        THEN
          RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'billable', false, 'admissionRef', v_row.admission_ref);
        END IF;
        v_reservation_id := v_reservation.id;
    END;
  END IF;
  IF v_reservation_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'acceptance_absent', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;

  UPDATE admin_private.commercial_usage_admissions
  SET provider_call_ref = v_call_ref,
      reservation_id = v_reservation_id,
      state = 'bound',
      bound_at = pg_catalog.clock_timestamp()
  WHERE id = v_row.id AND state = 'reserved';

  RETURN pg_catalog.jsonb_build_object(
    'status', 'bound',
    'billable', true,
    'admissionRef', v_row.admission_ref,
    'agentRef', v_row.agent_ref,
    'providerCallRef', v_call_ref,
    'reserveSeconds', 0
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_env text;
  v_call text;
  v_to text;
  v_from text;
  v_fwd text;
  v_source text;
  v_agent text;
  v_started timestamptz;
  v_session uuid;
  v_existing admin_private.commercial_telephone_test_call_refs;
  v_result jsonb;
  v_token text;
  v_bind jsonb;
  v_exact_test boolean := false;
  v_customer_call boolean := false;
BEGIN
  PERFORM pg_catalog.set_config('telloya.telephone_test_session', '', true);
  PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '', true);
  v_env := $1 ->> 'environment';
  v_call := $1 ->> 'callId';
  v_to := nullif($1 ->> 'toNumber', '');
  v_from := nullif($1 ->> 'fromNumber', '');
  v_agent := $1 ->> 'agentId';
  v_token := nullif($1 ->> 'admissionRef', '');
  v_source := $1 ->> 'forwardingSource';
  v_fwd := CASE WHEN v_source = 'provider_call_field' THEN nullif($1 ->> 'forwardedFrom', '') ELSE NULL END;
  IF v_source IS DISTINCT FROM 'provider_call_field' THEN
    v_source := NULL;
  END IF;
  IF nullif($1 ->> 'startedAt', '') IS NOT NULL THEN
    BEGIN
      v_started := ($1 ->> 'startedAt')::timestamptz;
    EXCEPTION WHEN others THEN
      v_started := NULL;
    END;
  END IF;
  IF v_env = 'dev'
    AND v_token ~ '^adm_[0-9a-f]{32}$'
    AND v_call ~ '^[A-Za-z0-9_-]{1,128}$'
    AND v_to ~ '^\+[1-9][0-9]{7,14}$'
    AND v_from ~ '^\+[1-9][0-9]{7,14}$'
    AND v_agent ~ '^[A-Za-z0-9_-]{8,128}$'
    AND v_started IS NOT NULL
  THEN
    BEGIN
      UPDATE admin_private.commercial_telephone_admissions admission
      SET provider_call_id = v_call,
          bound_at = pg_catalog.clock_timestamp()
      WHERE admission.admission_ref = v_token
        AND admission.environment = 'dev'
        AND admission.provider_call_id IS NULL
        AND admission.from_number = v_from
        AND admission.to_number = v_to
        AND admission.agent_ref = v_agent
        AND NOT EXISTS (
          SELECT 1 FROM admin_private.commercial_telephone_admissions other
          WHERE other.environment = 'dev'
            AND other.provider_call_id = v_call
            AND other.id IS DISTINCT FROM admission.id
        )
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_telephone_test_sessions session
          JOIN admin_private.commercial_provider_number_owners owner_row
            ON owner_row.provider = 'telloya_voice'
           AND owner_row.environment = 'dev'
           AND owner_row.e164 = session.allocated_e164
           AND owner_row.agent_ref = session.agent_ref
           AND owner_row.subscription_id = session.subscription_id
           AND owner_row.location_id = session.location_id
           AND owner_row.business_id = session.business_id
          JOIN public.commercial_subscriptions sub ON sub.id = session.subscription_id
          WHERE session.id = admission.session_id
            AND session.intent = 'DIRECT_REACHABILITY'
            AND session.environment = 'dev'
            AND session.status IS DISTINCT FROM 'revoked'
            AND session.allocated_e164 = v_to
            AND session.approved_caller_e164 = v_from
            AND session.agent_ref = v_agent
            AND v_started >= session.created_at
            AND v_started < session.expires_at
            AND sub.state IN ('ACTIVE', 'ACCEPTED')
            AND sub.current_period_end > pg_catalog.now()
        );
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END IF;
  IF v_env IN ('dev', 'production') AND v_call ~ '^[A-Za-z0-9_-]{1,128}$' THEN
    SELECT * INTO v_existing
    FROM admin_private.commercial_telephone_test_call_refs ref
    WHERE ref.environment = v_env AND ref.provider_call_id = v_call;
    IF v_existing.provider_call_id IS NOT NULL THEN
      IF (v_from IS NOT NULL AND v_existing.from_number IS NOT NULL AND v_from IS DISTINCT FROM v_existing.from_number)
        OR (v_fwd IS NOT NULL AND v_existing.forwarded_from IS NOT NULL AND v_fwd IS DISTINCT FROM v_existing.forwarded_from)
        OR (v_to IS NOT NULL AND v_existing.to_number IS NOT NULL AND v_to IS DISTINCT FROM v_existing.to_number)
      THEN
        RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
      END IF;
    ELSIF v_to ~ '^\+[1-9][0-9]{7,14}$' AND v_agent ~ '^[A-Za-z0-9_-]{8,128}$' THEN
      SELECT session.id INTO v_session
      FROM admin_private.commercial_telephone_admissions admission
      JOIN admin_private.commercial_telephone_test_sessions session
        ON session.id = admission.session_id
      JOIN public.commercial_subscriptions sub ON sub.id = session.subscription_id
      WHERE admission.environment = v_env
        AND admission.provider_call_id = v_call
        AND admission.to_number = v_to
        AND admission.from_number = v_from
        AND admission.agent_ref = v_agent
        AND session.intent = 'DIRECT_REACHABILITY'
        AND session.environment = 'dev'
        AND session.agent_ref = v_agent
        AND session.allocated_e164 = v_to
        AND session.approved_caller_e164 = v_from
        AND session.status IS DISTINCT FROM 'revoked'
        AND v_started IS NOT NULL
        AND v_started >= session.created_at
        AND v_started < session.expires_at
        AND sub.state IN ('ACTIVE', 'ACCEPTED')
        AND sub.current_period_end > pg_catalog.now()
      LIMIT 1;
      IF v_session IS NULL THEN
      SELECT session.id INTO v_session
      FROM admin_private.commercial_telephone_test_sessions session
      JOIN admin_private.commercial_connection_test_releases release ON release.id = session.release_id
      JOIN admin_private.commercial_provider_number_owners owner_row
        ON owner_row.environment = session.environment
       AND owner_row.e164 = session.allocated_e164
       AND owner_row.agent_ref = session.agent_ref
       AND owner_row.location_id = session.location_id
       AND owner_row.subscription_id = session.subscription_id
      JOIN public.commercial_subscriptions sub ON sub.id = session.subscription_id
      WHERE session.environment = v_env
        AND session.allocated_e164 = v_to
        AND session.agent_ref = v_agent
        AND session.approved_caller_e164 = v_from
        AND session.status = 'open'
        AND session.expires_at > pg_catalog.now()
        AND v_started IS NOT NULL
        AND v_started >= session.created_at
        AND v_started < session.expires_at
        AND release.configuration_version = session.configuration_version
        AND release.instruction_version = session.instruction_version
        AND release.e164 = session.allocated_e164
        AND sub.state IN ('ACTIVE', 'ACCEPTED')
        AND sub.current_period_end > pg_catalog.now()
        AND (v_token IS NULL OR v_token !~ '^adm_[0-9a-f]{32}$')
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_connection_verifications verification
          WHERE verification.subscription_id = session.subscription_id
            AND verification.location_id = session.location_id
            AND verification.configuration_version = session.configuration_version
            AND verification.status = 'forwarding_confirmed'
        )
      ORDER BY session.created_at DESC
      LIMIT 1;
      END IF;
      IF v_session IS NOT NULL THEN
        PERFORM pg_catalog.set_config('telloya.telephone_test_session', v_session::text, true);
      ELSIF EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
        WHERE session.environment = v_env
          AND session.allocated_e164 = v_to
          AND session.status = 'open'
          AND session.expires_at > pg_catalog.now()
      ) OR EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_admissions admission
        WHERE admission.environment = v_env
          AND admission.provider_call_id = v_call
      ) OR EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_provider_configurations config
        WHERE config.environment = 'dev'
          AND config.e164 = v_to
          AND config.revoked_at IS NULL
          AND config.status = 'current'
      ) OR (
        v_token ~ '^adm_[0-9a-f]{32}$'
        AND NOT EXISTS (
          SELECT 1 FROM admin_private.commercial_telephone_admissions admission
          WHERE admission.environment = v_env
            AND admission.provider_call_id = v_call
            AND admission.admission_ref = v_token
        )
      ) THEN
        PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '1', true);
      END IF;
    END IF;
  END IF;
  -- Classify this call from its own rows. Another open session on the number
  -- is not a binding for this call.
  IF v_env IN ('dev', 'production') AND v_call ~ '^[A-Za-z0-9_-]{1,128}$' THEN
    v_exact_test := v_existing.provider_call_id IS NOT NULL
      OR EXISTS (
        SELECT 1 FROM admin_private.commercial_agent_test_bindings binding
        WHERE binding.provider_call_id = v_call
      )
      OR EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_admissions admission
        WHERE admission.environment = v_env
          AND admission.provider_call_id = v_call
      );
    v_customer_call := EXISTS (
      SELECT 1 FROM admin_private.commercial_usage_admissions admission
      WHERE admission.environment = v_env
        AND admission.provider_call_ref = v_call
        AND admission.call_scope = 'customer_phone'
        AND admission.decision = 'admitted'
    ) OR EXISTS (
      SELECT 1 FROM public.telloya_voice_leads lead
      WHERE lead.environment = v_env
        AND lead.provider_call_ref = v_call
        AND lead.call_scope = 'customer_phone'
    );
  END IF;
  -- A known phone call cannot be reclassified by dropping its destination.
  IF v_customer_call AND NOT v_exact_test AND (
    v_to IS NULL OR v_to !~ '^\+[1-9][0-9]{7,14}$'
  ) THEN
    IF $1 ->> 'event' IN ('call_started', 'call_ended', 'call_analyzed', 'call_inbound')
      AND coalesce($1 ->> 'bodySha256', '') ~ '^[0-9a-f]{64}$'
    THEN
      PERFORM admin_private.telloya_operational_diagnostic_v1(
        v_env, $1 ->> 'event', v_call, $1 ->> 'bodySha256', 'admission_unbound'
      );
    END IF;
    RETURN pg_catalog.jsonb_build_object('outcome', 'unknown_binding');
  END IF;
  -- Release state gates a new reservation only. Settlement of this call still
  -- requires its own echoed admission, including when another test window is
  -- open and after the release is revoked. An exact test binding or test ref
  -- for this call stays on its own path. A loose match to some other session
  -- does not.
  IF NOT v_exact_test
    AND v_env IN ('dev', 'production')
    AND v_call ~ '^[A-Za-z0-9_-]{1,128}$'
    AND (
      v_customer_call
      OR (
        v_to ~ '^\+[1-9][0-9]{7,14}$'
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
          WHERE owner_row.provider = 'telloya_voice'
            AND owner_row.environment = v_env
            AND owner_row.e164 = v_to
        )
      )
    )
  THEN
    IF EXISTS (
      SELECT 1 FROM public.telloya_voice_event_receipts receipt
      WHERE receipt.environment = v_env
        AND receipt.provider_call_ref = v_call
        AND receipt.event_type = $1 ->> 'event'
        AND receipt.body_sha256 = $1 ->> 'bodySha256'
        AND receipt.processing_status = 'accepted'
    ) THEN
      PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '', true);
      PERFORM pg_catalog.set_config('telloya.telephone_test_session', '', true);
      v_session := NULL;
    ELSIF $1 ->> 'event' NOT IN ('call_started', 'call_ended', 'call_analyzed')
      OR coalesce($1 ->> 'bodySha256', '') !~ '^[0-9a-f]{64}$'
      OR v_agent !~ '^[A-Za-z0-9_-]{8,128}$'
      OR v_token IS NULL
      OR v_token !~ '^adm_[0-9a-f]{32}$'
      OR (
        $1 ? 'agentVersion'
        AND pg_catalog.jsonb_typeof($1 -> 'agentVersion') IS DISTINCT FROM 'null'
        AND pg_catalog.jsonb_typeof($1 -> 'agentVersion') IS DISTINCT FROM 'number'
      )
    THEN
      IF $1 ->> 'event' IN ('call_started', 'call_ended', 'call_analyzed', 'call_inbound')
        AND coalesce($1 ->> 'bodySha256', '') ~ '^[0-9a-f]{64}$'
      THEN
        PERFORM admin_private.telloya_operational_diagnostic_v1(
          v_env, $1 ->> 'event', v_call, $1 ->> 'bodySha256', 'admission_unbound'
        );
      END IF;
      RETURN pg_catalog.jsonb_build_object('outcome', 'unknown_binding');
    ELSE
      v_bind := public.commercial_usage_bind_inbound_admission_v1(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'environment', v_env,
        'providerCallRef', v_call,
        'toNumber', v_to,
        'admissionRef', v_token,
        'agentRef', v_agent,
        'agentVersion', CASE
          WHEN pg_catalog.jsonb_typeof($1 -> 'agentVersion') = 'number' THEN $1 -> 'agentVersion'
          ELSE NULL
        END,
        'now', coalesce(nullif($1 ->> 'createdAt', ''), pg_catalog.now()::text)
      )));
      IF coalesce(v_bind ->> 'status', '') IN ('bound', 'replay')
        AND v_bind ->> 'agentRef' = v_agent
      THEN
        PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '', true);
        PERFORM pg_catalog.set_config('telloya.telephone_test_session', '', true);
        v_session := NULL;
      ELSE
        IF coalesce($1 ->> 'bodySha256', '') ~ '^[0-9a-f]{64}$' THEN
          PERFORM admin_private.telloya_operational_diagnostic_v1(
            v_env, $1 ->> 'event', v_call, $1 ->> 'bodySha256', 'admission_unbound'
          );
        END IF;
        RETURN pg_catalog.jsonb_build_object('outcome', 'unknown_binding');
      END IF;
    END IF;
  END IF;
  v_result := admin_private.telloya_operational_ingest_event_v1($1);
  IF v_session IS NOT NULL AND v_result ->> 'outcome' = 'accepted' THEN
    INSERT INTO admin_private.commercial_telephone_test_call_refs (
      environment, provider_call_id, session_id, to_number, from_number, forwarded_from,
      started_at, forwarding_source, accepted
    ) VALUES (
      v_env, v_call, v_session, v_to, v_from, v_fwd, v_started, v_source, true
    );
    IF v_source = 'provider_call_field' AND v_fwd IS NOT NULL THEN
      INSERT INTO admin_private.commercial_telephone_provider_evidence (
        environment, provider_call_id, session_id, status, source
      ) VALUES (v_env, v_call, v_session, 'unverified', 'provider_call_field');
    END IF;
  END IF;
  IF v_result ->> 'outcome' = 'accepted'
    AND $1 ->> 'event' = 'call_analyzed'
    AND nullif($1 ->> 'summary', '') IS NOT NULL
  THEN
    INSERT INTO admin_private.commercial_telephone_test_summaries (
      session_id, lead_id, customer_id, business_id, location_id, summary, label
    )
    SELECT ref.session_id, lead.id, session.customer_id, session.business_id, session.location_id,
           left($1 ->> 'summary', 600), 'controlled_test'
    FROM admin_private.commercial_telephone_test_call_refs ref
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = ref.session_id
    JOIN public.telloya_voice_leads lead
      ON lead.environment = ref.environment
     AND lead.provider_call_ref = ref.provider_call_id
    WHERE ref.environment = v_env
      AND ref.provider_call_id = v_call
      AND ref.accepted
      AND lead.call_scope = 'controlled_telephone_test'
      AND lead.location_id = session.location_id
      AND lead.business_id = session.business_id
    ON CONFLICT (session_id) DO NOTHING;
  END IF;
  RETURN v_result;
END;
$fn$;




REVOKE ALL ON FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb) TO service_role;

COMMENT ON FUNCTION public.telloya_operational_ingest_event_v1(jsonb) IS
  'Same named p_event contract. An owned customer number is metered only when the echoed admission reference binds the admitted owner, number, agent, and pinned agent version before any lead, usage, or notification row. Another open test window does not exempt that call. A closed or revoked release does not restore unbound customer scope, and it does not stop a call that was already admitted. An exact direct or agent-test binding stays on its own path. A forwarded test is not marked verified. No mail is sent from this function.';

CREATE OR REPLACE FUNCTION public.admin_commercial_activation_preflight_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  readiness jsonb;
  outcome jsonb;
  requirements jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1 THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'activation_preflight',
    'subscription', p_subscription,
    'version', p_version
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  readiness := admin_private.commercial_activation_readiness_v1(p_subscription);
  requirements := coalesce(readiness -> 'requirements', '[]'::jsonb) || pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'id', 'operational_admission',
      'label', 'Operational call admission',
      'status', 'outstanding',
      'explanation', 'Completed-call allowance is installed. Customer admission stays closed until a later operational release. Forwarding is not verified. A forwarded connection test is not an operational admission. The live-activation constraint remains. A direct test does not count as a customer minute.'
    )
  );
  outcome := pg_catalog.jsonb_build_object(
    'status', 'closed',
    'reason', 'live_activation_closed',
    'activationPermitted', false,
    'providerOperation', 'none',
    'rollback', 'No provider operation is attempted, so there is nothing to roll back.',
    'requirements', requirements,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_activation_preflight_v1(text, uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_activation_preflight_v1(text, uuid, uuid, integer)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_activation_preflight_v1(text, uuid, uuid, integer) IS
  'Returns closed. The operational admission requirement stays outstanding. This command does not set LIVE, open the operational release, verify forwarding, or call a provider.';

NOTIFY pgrst, 'reload schema';
