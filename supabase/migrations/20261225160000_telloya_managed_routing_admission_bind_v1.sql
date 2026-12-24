-- Telloya Managed Business Number admission binding and call-identity
-- metering. Source-only. appliedToDev stays false until a human applies
-- this file.
-- Do not apply 20261225160000 to hosted DEV.
-- Do not apply 20261225160000 to Production.
-- Additive. CREATE OR REPLACE of open_test/admit/ingest. Does not rewrite
-- 20261225140000 on disk. Does not send mail, charge overage, change
-- VoIPline, Retell, or Stripe. Controlled tests bind the verified customer
-- agent and published version. Call classification is stored against the
-- immutable call identity at admit, not against whichever test window is
-- later open. Customer allowance requires a matching authorised admission
-- or reservation.

BEGIN;

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_test_bindings (
  session_id uuid PRIMARY KEY REFERENCES admin_private.commercial_telephone_test_sessions(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  assigned_e164 text NOT NULL CHECK (assigned_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  destination_mobile_e164 text NOT NULL CHECK (destination_mobile_e164 ~ '^\+447[0-9]{9}$'),
  agent_ref text NOT NULL CHECK (agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  agent_version integer NOT NULL CHECK (agent_version >= 0),
  setup_record_version integer NOT NULL CHECK (setup_record_version >= 1),
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.telloya_managed_routing_test_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_test_bindings
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_call_admissions (
  call_id text PRIMARY KEY CHECK (char_length(call_id) BETWEEN 8 AND 128),
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE RESTRICT,
  number_e164 text NOT NULL CHECK (number_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  classification text NOT NULL CHECK (classification IN ('controlled', 'operational')),
  session_id uuid REFERENCES admin_private.commercial_telephone_test_sessions(id) ON DELETE RESTRICT,
  authorised boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS telloya_managed_routing_call_admissions_number_idx
  ON admin_private.telloya_managed_routing_call_admissions (subscription_id, number_e164, created_at);

ALTER TABLE admin_private.telloya_managed_routing_call_admissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_call_admissions
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_persist_call_v1(
  p_call_id text,
  p_subscription uuid,
  p_number_e164 text,
  p_classification text,
  p_session_id uuid
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
BEGIN
  IF p_call_id IS NULL OR p_subscription IS NULL OR p_number_e164 IS NULL
    OR p_classification NOT IN ('controlled', 'operational')
  THEN
    RETURN;
  END IF;
  INSERT INTO admin_private.telloya_managed_routing_call_admissions (
    call_id, subscription_id, number_e164, classification, session_id, authorised
  ) VALUES (
    p_call_id, p_subscription, p_number_e164, p_classification, p_session_id, true
  )
  ON CONFLICT (call_id) DO NOTHING;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_persist_call_v1(text, uuid, text, text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_call_classification_v1(
  p_subscription uuid,
  p_number_e164 text,
  p_call_id text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  class text;
BEGIN
  IF p_call_id IS NULL OR p_subscription IS NULL OR p_number_e164 IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT admission.classification INTO class
  FROM admin_private.telloya_managed_routing_call_admissions admission
  WHERE admission.call_id = p_call_id
    AND admission.subscription_id = p_subscription
    AND admission.number_e164 = p_number_e164;
  RETURN class;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_call_classification_v1(uuid, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_allowance_authorised_v1(
  p_subscription uuid,
  p_number_e164 text,
  p_call_id text
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  class text;
BEGIN
  class := admin_private.telloya_managed_routing_call_classification_v1(
    p_subscription, p_number_e164, p_call_id
  );
  IF class IS NOT DISTINCT FROM 'controlled' THEN
    RETURN false;
  END IF;
  IF class IS NOT DISTINCT FROM 'operational' THEN
    RETURN true;
  END IF;
  IF p_call_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM admin_private.telloya_managed_routing_reservations reservation
    WHERE reservation.subscription_id = p_subscription
      AND reservation.number_e164 = p_number_e164
      AND reservation.call_id = p_call_id
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_allowance_authorised_v1(uuid, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_admit_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  env text;
  purpose text;
  number_e164 text;
  call_id text;
  from_number text;
  withheld boolean;
  reserve_minutes integer;
  subscription uuid;
  setup admin_private.telloya_managed_number_setup;
  session_row admin_private.commercial_telephone_test_sessions;
  binding admin_private.telloya_managed_routing_test_bindings;
  admission jsonb;
  loc_version integer;
  loc_agent text;
  caller jsonb;
  routed jsonb;
  closed jsonb;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'action', 'unavailable', 'admitAi', false, 'reason', 'invalid');
  END IF;
  env := p_payload ->> 'environment';
  purpose := coalesce(p_payload ->> 'purpose', 'operational');
  number_e164 := admin_private.telloya_uk_e164_v1(p_payload ->> 'numberE164');
  call_id := p_payload ->> 'callId';
  withheld := coalesce((p_payload ->> 'withheld')::boolean, false);
  from_number := CASE
    WHEN withheld THEN NULL
    ELSE admin_private.telloya_uk_e164_v1(p_payload ->> 'fromNumber')
  END;
  reserve_minutes := coalesce((p_payload ->> 'reserveMinutes')::integer, 1);
  IF env NOT IN ('dev', 'production')
    OR purpose NOT IN ('operational', 'controlled_setup')
    OR number_e164 IS NULL
    OR call_id IS NULL
    OR char_length(call_id) < 8
    OR char_length(call_id) > 128
    OR reserve_minutes < 1
    OR reserve_minutes > 180
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'action', 'unavailable', 'admitAi', false, 'reason', 'invalid');
  END IF;

  subscription := admin_private.telloya_managed_assigned_subscription_v1(number_e164);
  IF subscription IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'action', 'unavailable',
      'admitAi', false,
      'reason', 'not_managed_number'
    );
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(subscription);

  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup recorded
  WHERE recorded.subscription_id = subscription;

  IF setup.assigned_number_e164 IS DISTINCT FROM number_e164 THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'action', 'unavailable',
      'admitAi', false,
      'reason', 'not_managed_number',
      'subscriptionId', subscription
    );
  END IF;

  closed := pg_catalog.jsonb_build_object(
    'status', 'ready',
    'action', 'unavailable',
    'decision', 'unavailable',
    'admitAi', false,
    'consumeRoutingAllowance', false,
    'disconnectConnectedCall', false,
    'subscriptionId', subscription,
    'destinationMobileE164', setup.destination_mobile_e164
  );

  IF withheld OR from_number IS NULL THEN
    RETURN closed || pg_catalog.jsonb_build_object('reason', 'unauthorised_caller');
  END IF;

  IF env = 'dev' AND NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
    RETURN closed || pg_catalog.jsonb_build_object('reason', 'wrong_environment');
  END IF;

  UPDATE admin_private.commercial_telephone_test_sessions session
  SET status = 'expired'
  WHERE session.subscription_id = subscription
    AND session.status = 'open'
    AND session.expires_at <= pg_catalog.now();

  PERFORM 1
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = subscription
    AND session.allocated_e164 = number_e164
    AND session.intent = 'DIRECT_REACHABILITY'
  ORDER BY session.id
  FOR UPDATE;

  SELECT * INTO session_row
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.environment = 'dev'
    AND session.status = 'open'
    AND session.expires_at > pg_catalog.now()
    AND session.intent = 'DIRECT_REACHABILITY'
    AND session.subscription_id = subscription
    AND session.allocated_e164 = number_e164
  ORDER BY session.created_at DESC, session.id DESC
  LIMIT 1;

  IF session_row.id IS NOT NULL THEN
    SELECT * INTO binding
    FROM admin_private.telloya_managed_routing_test_bindings recorded
    WHERE recorded.session_id = session_row.id;
    IF binding.session_id IS NOT NULL THEN
      IF setup.assigned_number_e164 IS DISTINCT FROM binding.assigned_e164
        OR setup.destination_mobile_e164 IS DISTINCT FROM binding.destination_mobile_e164
        OR setup.record_version IS DISTINCT FROM binding.setup_record_version
      THEN
        UPDATE admin_private.commercial_telephone_test_sessions session
        SET status = 'expired'
        WHERE session.id = session_row.id AND session.status = 'open';
        RETURN closed || pg_catalog.jsonb_build_object('reason', 'configuration_changed', 'controlledTest', true);
      END IF;
      admission := admin_private.commercial_telephone_admission_status_v1(number_e164);
      IF coalesce((admission ->> 'verified')::boolean, false) IS DISTINCT FROM true
        OR (admission ->> 'agentRef') IS DISTINCT FROM session_row.agent_ref
        OR (admission ->> 'agentVersion') IS DISTINCT FROM session_row.agent_version::text
      THEN
        UPDATE admin_private.commercial_telephone_test_sessions session
        SET status = 'expired'
        WHERE session.id = session_row.id AND session.status = 'open';
        RETURN closed || pg_catalog.jsonb_build_object('reason', 'configuration_changed', 'controlledTest', true);
      END IF;
      SELECT config.version, config.agent_ref INTO loc_version, loc_agent
      FROM admin_private.commercial_location_configurations config
      WHERE config.subscription_id = subscription
        AND config.location_id = session_row.location_id
      ORDER BY config.version DESC
      LIMIT 1;
      IF loc_version IS NOT NULL AND (
        loc_version > session_row.configuration_version
        OR loc_agent IS DISTINCT FROM session_row.agent_ref
      ) THEN
        UPDATE admin_private.commercial_telephone_test_sessions session
        SET status = 'expired'
        WHERE session.id = session_row.id AND session.status = 'open';
        RETURN closed || pg_catalog.jsonb_build_object('reason', 'configuration_changed', 'controlledTest', true);
      END IF;
    END IF;
    IF session_row.approved_caller_e164 IS DISTINCT FROM from_number THEN
      RETURN closed || pg_catalog.jsonb_build_object('reason', 'unauthorised_caller', 'controlledTest', true);
    END IF;
    IF setup.destination_mobile_e164 IS NULL OR setup.destination_mobile_e164 !~ '^\+447[0-9]{9}$' THEN
      RETURN closed || pg_catalog.jsonb_build_object('reason', 'destination_missing', 'controlledTest', true);
    END IF;
    PERFORM admin_private.telloya_managed_routing_persist_call_v1(
      call_id, subscription, number_e164, 'controlled', session_row.id
    );
    RETURN pg_catalog.jsonb_build_object(
      'status', 'ready',
      'action', 'ring_mobile',
      'decision', 'ring_mobile',
      'reason', 'controlled_setup',
      'subscriptionId', subscription,
      'destinationMobileE164', setup.destination_mobile_e164,
      'admitAi', false,
      'consumeRoutingAllowance', false,
      'disconnectConnectedCall', false,
      'controlledTest', true,
      'billable', false,
      'usedMinutes', 0,
      'reservedMinutes', 0,
      'includedMinutes', 1000
    );
  END IF;

  IF purpose = 'controlled_setup' THEN
    IF env IS DISTINCT FROM 'dev' THEN
      RETURN closed || pg_catalog.jsonb_build_object('reason', 'controlled_setup_dev_only');
    END IF;
    RETURN closed || pg_catalog.jsonb_build_object('reason', 'unauthorised_caller');
  END IF;

  caller := admin_private.telloya_managed_routing_operational_caller_v1(env, number_e164, from_number, subscription);
  IF caller IS NULL OR caller ->> 'status' IS DISTINCT FROM 'admitted' THEN
    RETURN closed || pg_catalog.jsonb_build_object('reason', coalesce(caller ->> 'reason', 'denied'));
  END IF;

  routed := public.telloya_managed_routing_decision_v1(number_e164, call_id, reserve_minutes);
  IF routed ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN closed || pg_catalog.jsonb_build_object(
      'reason', coalesce(routed ->> 'reason', 'unavailable'),
      'status', coalesce(routed ->> 'status', 'denied')
    );
  END IF;
  IF routed ->> 'decision' = 'ring_mobile' AND routed ->> 'destinationMobileE164' ~ '^\+447[0-9]{9}$' THEN
    PERFORM admin_private.telloya_managed_routing_persist_call_v1(
      call_id, subscription, number_e164, 'operational', NULL
    );
    RETURN routed || pg_catalog.jsonb_build_object(
      'action', 'ring_mobile',
      'admitAi', false,
      'consumeRoutingAllowance', (routed ->> 'reason') IS DISTINCT FROM 'connected_call_continues',
      'controlledTest', false,
      'billable', true
    );
  END IF;
  IF routed ->> 'reason' IN ('routing_exhausted_ai_available', 'routing_exhausted_follow_ai_policy') THEN
    PERFORM admin_private.telloya_managed_routing_persist_call_v1(
      call_id, subscription, number_e164, 'operational', NULL
    );
    RETURN routed || pg_catalog.jsonb_build_object(
      'action', 'ai_receptionist',
      'admitAi', true,
      'consumeRoutingAllowance', false,
      'destinationMobileE164', NULL,
      'controlledTest', false,
      'billable', false
    );
  END IF;
  RETURN closed || pg_catalog.jsonb_build_object(
    'reason', coalesce(routed ->> 'reason', 'unavailable'),
    'admitAi', false
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_admit_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_admit_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_admit_v1(jsonb) IS
  'Admits a Managed Business Number inbound before any mobile or AI dial. Open DIRECT_REACHABILITY sessions are auto-detected, bound to the verified agent, and never consume routing or AI allowance. Call classification is stored against the call identity. Exhausted mobile allowance may flag AI; the AI minute reservation runs only on admit-ai.';

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_ingest_v1(
  p_event_id text,
  p_subscription uuid,
  p_number_e164 text,
  p_billable_seconds integer,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_call_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  minutes integer;
  existing admin_private.telloya_managed_routing_usage;
  inserted_event text;
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  reservation admin_private.telloya_managed_routing_reservations;
  period_start timestamptz;
  period_end timestamptz;
  used integer;
  number_e164 text;
BEGIN
  number_e164 := admin_private.telloya_uk_e164_v1(p_number_e164);
  IF p_event_id IS NULL OR char_length(p_event_id) < 8 OR char_length(p_event_id) > 128
    OR p_subscription IS NULL
    OR number_e164 IS NULL
    OR p_billable_seconds IS NULL OR p_billable_seconds < 0 OR p_billable_seconds > 86400
    OR p_started_at IS NULL OR p_ended_at IS NULL OR p_ended_at < p_started_at
    OR (p_call_id IS NOT NULL AND (char_length(p_call_id) < 8 OR char_length(p_call_id) > 128))
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(p_subscription);
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing_subscription');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;

  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup
  WHERE subscription_id = p_subscription;
  IF setup.assigned_number_e164 IS DISTINCT FROM number_e164 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'number_mismatch');
  END IF;

  PERFORM 1
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = p_subscription
    AND session.allocated_e164 = number_e164
  ORDER BY session.id
  FOR UPDATE;

  PERFORM admin_private.telloya_managed_release_expired_reservations_v1(p_subscription);

  minutes := ceil(p_billable_seconds::numeric / 60.0)::integer;
  IF minutes > 0 AND NOT admin_private.telloya_managed_routing_allowance_authorised_v1(
    p_subscription, number_e164, p_call_id
  ) THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'admission_required',
      'minutes', 0,
      'overageCharged', false
    );
  END IF;

  SELECT * INTO existing FROM admin_private.telloya_managed_routing_usage usage WHERE usage.event_id = p_event_id;
  IF existing.event_id IS NOT NULL THEN
    IF existing.subscription_id IS DISTINCT FROM p_subscription
      OR existing.number_e164 IS DISTINCT FROM number_e164
      OR existing.billable_seconds IS DISTINCT FROM p_billable_seconds
      OR existing.call_id IS DISTINCT FROM p_call_id
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN jsonb_build_object('status', 'success', 'duplicate', true, 'minutes', existing.billable_minutes, 'overageCharged', false);
  END IF;

  IF p_call_id IS NOT NULL THEN
    SELECT * INTO reservation
    FROM admin_private.telloya_managed_routing_reservations
    WHERE subscription_id = p_subscription
      AND call_id = p_call_id
      AND state = 'open'
    FOR UPDATE;
    IF reservation.id IS NULL THEN
      SELECT * INTO reservation
      FROM admin_private.telloya_managed_routing_reservations
      WHERE subscription_id = p_subscription
        AND call_id = p_call_id
      ORDER BY created_at DESC, id DESC
      LIMIT 1
      FOR UPDATE;
    END IF;
  END IF;

  IF reservation.id IS NOT NULL THEN
    IF reservation.number_e164 IS DISTINCT FROM number_e164 THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'number_mismatch');
    END IF;
    period_start := reservation.billing_period_start;
    period_end := reservation.billing_period_end;
  ELSE
    IF sub.current_period_start IS NULL OR sub.current_period_end IS NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'period_closed');
    END IF;
    period_start := sub.current_period_start;
    period_end := sub.current_period_end;
  END IF;

  INSERT INTO admin_private.telloya_managed_routing_usage (
    event_id, subscription_id, number_e164, call_id, billing_period_start, billing_period_end,
    billable_seconds, billable_minutes, started_at, ended_at
  ) VALUES (
    p_event_id, p_subscription, number_e164, p_call_id, period_start, period_end,
    p_billable_seconds, minutes, p_started_at, p_ended_at
  )
  ON CONFLICT (event_id) DO NOTHING
  RETURNING telloya_managed_routing_usage.event_id INTO inserted_event;
  IF inserted_event IS NULL THEN
    SELECT * INTO existing FROM admin_private.telloya_managed_routing_usage usage WHERE usage.event_id = p_event_id;
    IF existing.event_id IS NOT NULL THEN
      IF existing.subscription_id IS DISTINCT FROM p_subscription
        OR existing.number_e164 IS DISTINCT FROM number_e164
        OR existing.billable_seconds IS DISTINCT FROM p_billable_seconds
        OR existing.call_id IS DISTINCT FROM p_call_id
      THEN
        RETURN jsonb_build_object('status', 'conflict');
      END IF;
      RETURN jsonb_build_object('status', 'success', 'duplicate', true, 'minutes', existing.billable_minutes, 'overageCharged', false);
    END IF;
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF reservation.id IS NOT NULL AND reservation.state = 'open' THEN
    UPDATE admin_private.telloya_managed_routing_reservations
    SET state = 'consumed',
        released_at = pg_catalog.now(),
        settled_event_id = p_event_id
    WHERE id = reservation.id
      AND state = 'open';
  END IF;

  used := admin_private.telloya_managed_routing_used_minutes_v1(p_subscription, period_start, period_end);
  IF used >= 800 THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes
    ) VALUES (p_subscription, period_start, 'warn_80', used)
    ON CONFLICT DO NOTHING;
  END IF;
  IF used >= 1000 THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes
    ) VALUES (p_subscription, period_start, 'exhausted_100', used)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'duplicate', false,
    'minutes', minutes,
    'usedMinutes', used,
    'overageCharged', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_ingest_event_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  chosen_event text;
  subscription uuid;
  number_e164 text;
  call_id text;
  allowance integer;
  carrier integer;
  outcome text;
  controlled boolean;
  started timestamptz;
  ended timestamptz;
  existing admin_private.telloya_managed_routing_leg_events;
  inserted_event text;
  usage_row jsonb;
  purpose text;
  class text;
  authorised boolean;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  chosen_event := p_payload ->> 'eventId';
  subscription := NULLIF(p_payload ->> 'subscriptionId', '')::uuid;
  number_e164 := admin_private.telloya_uk_e164_v1(p_payload ->> 'numberE164');
  call_id := NULLIF(p_payload ->> 'callId', '');
  allowance := coalesce((p_payload ->> 'billableSeconds')::integer, (p_payload ->> 'allowanceSeconds')::integer);
  carrier := coalesce((p_payload ->> 'carrierBillableSeconds')::integer, allowance, 0);
  outcome := coalesce(NULLIF(p_payload ->> 'outcome', ''), 'hangup');
  started := (p_payload ->> 'startedAt')::timestamptz;
  ended := (p_payload ->> 'endedAt')::timestamptz;
  IF chosen_event IS NULL OR char_length(chosen_event) < 8 OR char_length(chosen_event) > 128
    OR subscription IS NULL
    OR number_e164 IS NULL
    OR allowance IS NULL OR allowance < 0 OR allowance > 86400
    OR carrier < 0 OR carrier > 86400
    OR char_length(outcome) < 1 OR char_length(outcome) > 64
    OR started IS NULL OR ended IS NULL OR ended < started
    OR (call_id IS NOT NULL AND (char_length(call_id) < 8 OR char_length(call_id) > 128))
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(subscription);

  PERFORM 1
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = subscription
    AND session.allocated_e164 = number_e164
  ORDER BY session.id
  FOR UPDATE;

  class := admin_private.telloya_managed_routing_call_classification_v1(
    subscription, number_e164, call_id
  );
  authorised := admin_private.telloya_managed_routing_allowance_authorised_v1(
    subscription, number_e164, call_id
  );
  IF class IS NOT DISTINCT FROM 'controlled' THEN
    controlled := true;
  ELSIF class IS NOT DISTINCT FROM 'operational' THEN
    controlled := false;
  ELSE
    controlled := false;
  END IF;
  IF controlled THEN
    allowance := 0;
  ELSIF allowance > 0 AND NOT authorised THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'admission_required',
      'minutes', 0,
      'carrierSeconds', carrier,
      'controlledTest', false,
      'overageCharged', false
    );
  END IF;
  purpose := CASE WHEN controlled THEN 'controlled_setup' ELSE 'operational' END;

  SELECT * INTO existing
  FROM admin_private.telloya_managed_routing_leg_events
  WHERE telloya_managed_routing_leg_events.event_id = chosen_event;
  IF existing.event_id IS NULL THEN
    INSERT INTO admin_private.telloya_managed_routing_leg_events (
      event_id, subscription_id, number_e164, call_id, purpose, outcome,
      allowance_seconds, carrier_seconds, billable, started_at, ended_at
    ) VALUES (
      chosen_event, subscription, number_e164, call_id, purpose, outcome,
      allowance, carrier, purpose = 'operational' AND allowance > 0, started, ended
    )
    ON CONFLICT (event_id) DO NOTHING
    RETURNING telloya_managed_routing_leg_events.event_id INTO inserted_event;
    IF inserted_event IS NULL THEN
      SELECT * INTO existing
      FROM admin_private.telloya_managed_routing_leg_events
      WHERE telloya_managed_routing_leg_events.event_id = chosen_event;
    END IF;
  END IF;
  IF existing.event_id IS NOT NULL THEN
    IF existing.subscription_id IS DISTINCT FROM subscription
      OR existing.number_e164 IS DISTINCT FROM number_e164
      OR existing.call_id IS DISTINCT FROM call_id
      OR existing.purpose IS DISTINCT FROM purpose
      OR existing.allowance_seconds IS DISTINCT FROM allowance
      OR existing.carrier_seconds IS DISTINCT FROM carrier
    THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    IF purpose = 'operational' AND authorised THEN
      usage_row := public.telloya_managed_routing_ingest_v1(
        chosen_event, subscription, number_e164, allowance, started, ended, call_id
      );
    END IF;
    RETURN coalesce(usage_row, pg_catalog.jsonb_build_object('status', 'success'))
      || pg_catalog.jsonb_build_object(
        'duplicate', true,
        'carrierSeconds', existing.carrier_seconds,
        'controlledTest', purpose = 'controlled_setup',
        'overageCharged', false
      );
  END IF;

  IF purpose = 'controlled_setup' OR NOT authorised THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'success',
      'duplicate', false,
      'minutes', 0,
      'carrierSeconds', carrier,
      'controlledTest', purpose = 'controlled_setup',
      'overageCharged', false
    );
  END IF;

  usage_row := public.telloya_managed_routing_ingest_v1(
    chosen_event, subscription, number_e164, allowance, started, ended, call_id
  );
  RETURN coalesce(usage_row, pg_catalog.jsonb_build_object('status', 'invalid'))
    || pg_catalog.jsonb_build_object(
      'carrierSeconds', carrier,
      'controlledTest', false,
      'overageCharged', false
    );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_ingest_event_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_ingest_event_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_ingest_event_v1(jsonb) IS
  'Idempotent mobile-leg ingest. Classification is the call-identity admission, not the currently open test window. Customer allowance requires a matching authorised admission or reservation. Carrier seconds are stored separately. overageCharged is always false.';

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_open_test_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_expected_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  chosen_location uuid;
  caller text;
  session_id uuid;
  config_version integer;
  loc_agent text;
  alloc_agent text;
  agent text;
  agent_version integer;
  allocated text;
  destination text;
  admission jsonb;
  outcome jsonb;
BEGIN
  actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF actor IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_expected_version IS NULL OR p_expected_version < 1
    OR p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  caller := admin_private.telloya_uk_e164_v1(p_payload ->> 'approvedCaller');
  IF caller IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false);
  END IF;
  fingerprint := pg_catalog.md5(pg_catalog.jsonb_build_object(
    'operation', 'open_managed_routing_test',
    'subscription', p_subscription,
    'version', p_expected_version,
    'location', chosen_location,
    'caller', caller
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (
    SELECT session.created_at
    FROM public.admin_sessions session
    WHERE session.token_hash = p_token
    LIMIT 1
  ) < pg_catalog.now() - interval '30 minutes' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'reauth_required', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(p_subscription);
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'missing', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'not_managed_number', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.locations loc
    WHERE loc.id = chosen_location AND loc.business_id = sub.business_id
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'location', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup
  WHERE subscription_id = p_subscription;
  IF setup.subscription_id IS NULL OR setup.record_version IS DISTINCT FROM p_expected_version THEN
    outcome := pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  allocated := setup.assigned_number_e164;
  destination := setup.destination_mobile_e164;
  IF setup.configuration_status IS DISTINCT FROM 'configured'
    OR allocated IS NULL
    OR destination IS NULL
    OR destination !~ '^\+447[0-9]{9}$'
  THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'not_configured', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF caller IS NOT DISTINCT FROM allocated THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'caller_is_assigned', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'wrong_environment', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  admission := admin_private.commercial_telephone_admission_status_v1(allocated);
  IF coalesce((admission ->> 'verified')::boolean, false) IS DISTINCT FROM true
    OR coalesce(admission ->> 'agentRef', '') !~ '^[A-Za-z0-9_-]{8,128}$'
  THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  agent := admission ->> 'agentRef';
  agent_version := coalesce((admission ->> 'agentVersion')::integer, -1);
  IF agent_version < 0 THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner_row
    WHERE owner_row.provider = 'telloya_voice'
      AND owner_row.environment = 'dev'
      AND owner_row.e164 = allocated
      AND owner_row.subscription_id = sub.id
      AND owner_row.location_id = chosen_location
      AND owner_row.business_id = sub.business_id
      AND owner_row.agent_ref = agent
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'owner_binding', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT config.version, config.agent_ref INTO config_version, loc_agent
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF loc_agent IS NOT NULL AND loc_agent IS DISTINCT FROM agent THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  config_version := coalesce(config_version, 1);

  SELECT alloc_row.agent_ref INTO alloc_agent
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = config_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  IF alloc_agent IS NOT NULL AND alloc_agent IS DISTINCT FROM agent THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  UPDATE admin_private.commercial_telephone_test_sessions session
  SET status = 'expired'
  WHERE session.subscription_id = sub.id
    AND session.location_id = chosen_location
    AND session.status = 'open'
    AND session.expires_at <= pg_catalog.now();

  PERFORM 1
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = sub.id
    AND session.location_id = chosen_location
  ORDER BY session.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
    WHERE session.subscription_id = sub.id
      AND session.location_id = chosen_location
      AND session.status = 'open'
      AND session.expires_at > pg_catalog.now()
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'session_open', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  INSERT INTO admin_private.commercial_telephone_test_sessions(
    subscription_id, customer_id, business_id, location_id, release_id,
    configuration_version, instruction_version, business_e164, allocated_e164, agent_ref, agent_version,
    approved_caller_e164, intent, environment, status, expires_at, opened_by, request_id
  ) VALUES (
    sub.id, sub.customer_id, sub.business_id, chosen_location, NULL,
    config_version, NULL, NULL, allocated, agent, agent_version,
    caller, 'DIRECT_REACHABILITY', 'dev', 'open', pg_catalog.now() + interval '30 minutes', actor, p_request
  )
  ON CONFLICT (subscription_id, location_id) WHERE status = 'open' DO NOTHING
  RETURNING id INTO session_id;
  IF session_id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'session_open', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  INSERT INTO admin_private.telloya_managed_routing_test_bindings (
    session_id, subscription_id, location_id, assigned_e164, destination_mobile_e164,
    agent_ref, agent_version, setup_record_version, configuration_version
  ) VALUES (
    session_id, sub.id, chosen_location, allocated, destination,
    agent, agent_version, setup.record_version, config_version
  );

  outcome := pg_catalog.jsonb_build_object(
    'status', 'ok',
    'live', false,
    'destinationVerified', false,
    'testResult', setup.test_result,
    'sessionId', session_id,
    'allocatedE164', allocated,
    'destinationMobileE164', destination,
    'approvedCallerE164', caller,
    'agentRef', agent,
    'agentVersion', agent_version,
    'expiresAt', pg_catalog.now() + interval '30 minutes',
    'controlledTest', true
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_open_test_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_open_test_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_open_test_v1(text, uuid, uuid, integer, jsonb) IS
  'Opens a 30-minute DIRECT_REACHABILITY window bound to the verified customer agent, published version, location, assigned DID and destination mobile. Does not require destination_verified, operational release, or live answering. Does not send mail. A later configuration change invalidates the window.';

COMMIT;
