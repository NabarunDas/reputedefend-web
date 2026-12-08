-- Source-only. Do not apply 20261208120000 to hosted DEV. Do not apply 20261208120000 to Production.
-- Do not replay 20261207180000. Clean DEV already has 145 migrations ending at 20261207180000.
-- A controlled web call that the provider records as never connected can be closed.
-- Closure requires that provider status and disconnection reason together.
-- A missing record, an unknown status, or elapsed time does not close the attempt.
-- Closing the attempt does not pass the conversation, notify a customer, or open another provider call.
-- The stored 600 seconds remain the browser audio safeguard. The provider ceiling stays five minutes.

COMMENT ON COLUMN admin_private.commercial_agent_test_attempts.max_duration_seconds IS
  'Browser audio safeguard, fixed at 600 seconds. The provider hard stop is a separate five-minute ceiling, checked before a dev web call is created. Reaching 600 seconds does not complete the attempt and does not pass the test.';

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
  JOIN pg_catalog.pg_namespace nsp ON nsp.oid = rel.relnamespace
  WHERE nsp.nspname = 'admin_private'
    AND rel.relname = 'commercial_agent_test_attempts'
    AND con.contype = 'c'
    AND pg_catalog.pg_get_constraintdef(con.oid) LIKE '%provider_cancelled%'
    AND pg_catalog.pg_get_constraintdef(con.oid) NOT LIKE '%provider_unconnected%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE admin_private.commercial_agent_test_attempts DROP CONSTRAINT %I', constraint_name);
  END IF;
END;
$$;

ALTER TABLE admin_private.commercial_agent_test_attempts
  ADD CONSTRAINT commercial_agent_test_attempts_completion_basis_check
  CHECK (completion_basis IS NULL OR completion_basis IN ('provider_ended', 'provider_cancelled', 'provider_unconnected'));

CREATE OR REPLACE FUNCTION public.admin_commercial_settle_agent_test_call_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer,
  p_environment text,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  actor uuid;
  attempt admin_private.commercial_agent_test_attempts;
  intent admin_private.commercial_agent_test_intents;
  stored admin_private.commercial_agent_test_attempts;
  settlement text;
  basis text;
  stored_reason text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_environment IS NULL OR p_environment NOT IN ('dev', 'production')
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_object_keys(p_payload) AS key
    WHERE key NOT IN ('outcome', 'providerCallId', 'callType', 'callStatus', 'locationId', 'disconnectionReason')
  ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  settlement := p_payload ->> 'outcome';
  IF settlement IS NULL OR settlement NOT IN ('ended', 'cancelled', 'uncertain', 'ongoing', 'telephone', 'release', 'unconnected')
    OR (p_payload ->> 'providerCallId') IS NULL
    OR (p_payload ->> 'providerCallId') !~ '^[A-Za-z0-9_-]{8,128}$'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR (
      p_payload ? 'disconnectionReason'
      AND (p_payload ->> 'disconnectionReason') !~ '^[a-z0-9_]{1,64}$'
    )
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO attempt
  FROM admin_private.commercial_agent_test_attempts recorded
  WHERE recorded.initiation_request_id = p_request
  FOR UPDATE;
  IF attempt.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'attempt');
  END IF;
  SELECT * INTO intent
  FROM admin_private.commercial_agent_test_intents recorded
  WHERE recorded.id = attempt.intent_id;
  IF intent.id IS NULL
    OR attempt.actor_id IS DISTINCT FROM actor
    OR intent.subscription_id IS DISTINCT FROM p_subscription
    OR attempt.location_id IS DISTINCT FROM (p_payload ->> 'locationId')::uuid
    OR intent.environment IS DISTINCT FROM p_environment
  THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  IF attempt.provider_call_id IS DISTINCT FROM (p_payload ->> 'providerCallId') THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'call');
  END IF;
  IF attempt.state = 'COMPLETED' THEN
    RETURN jsonb_build_object('status', 'completed', 'attemptState', 'COMPLETED', 'callId', attempt.provider_call_id, 'completionBasis', attempt.completion_basis, 'forwardingVerified', false, 'testPassed', false);
  END IF;
  IF attempt.state NOT IN ('BOUND', 'PROVIDER_CREATED', 'REQUIRES_RECONCILIATION') THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'attempt', 'attemptState', attempt.state);
  END IF;
  IF settlement = 'release' THEN
    UPDATE admin_private.commercial_agent_test_attempts recorded
    SET provider_stop_claimed_at = NULL,
        updated_at = pg_catalog.clock_timestamp()
    WHERE recorded.id = attempt.id
      AND recorded.state IN ('BOUND', 'PROVIDER_CREATED', 'REQUIRES_RECONCILIATION')
    RETURNING * INTO stored;
    IF stored.id IS NULL THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN jsonb_build_object('status', 'released', 'attemptState', stored.state, 'callId', stored.provider_call_id, 'forwardingVerified', false, 'testPassed', false);
  END IF;
  IF (p_payload ->> 'callType') = 'phone_call' OR settlement = 'telephone' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'route', 'attemptState', attempt.state, 'forwardingVerified', false, 'testPassed', false);
  END IF;
  IF settlement = 'ongoing' THEN
    RETURN jsonb_build_object('status', 'ongoing', 'attemptState', attempt.state, 'callId', attempt.provider_call_id, 'forwardingVerified', false, 'testPassed', false);
  END IF;
  IF settlement = 'uncertain' THEN
    UPDATE admin_private.commercial_agent_test_attempts recorded
    SET state = 'REQUIRES_RECONCILIATION',
        reason = 'cancellation_uncertain',
        updated_at = pg_catalog.clock_timestamp()
    WHERE recorded.id = attempt.id
      AND recorded.state IN ('BOUND', 'PROVIDER_CREATED', 'REQUIRES_RECONCILIATION')
    RETURNING * INTO stored;
    IF stored.id IS NULL THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN jsonb_build_object('status', 'reconciliation', 'attemptState', 'REQUIRES_RECONCILIATION', 'callId', stored.provider_call_id, 'forwardingVerified', false, 'testPassed', false);
  END IF;
  basis := NULL;
  stored_reason := NULL;
  IF settlement = 'ended' AND (p_payload ->> 'callType') = 'web_call' AND (p_payload ->> 'callStatus') = 'ended' THEN
    basis := 'provider_ended';
    stored_reason := basis;
  END IF;
  IF settlement = 'cancelled' AND (p_payload ->> 'callType') = 'web_call' THEN
    basis := 'provider_cancelled';
    stored_reason := basis;
  END IF;
  IF settlement = 'unconnected' AND (p_payload ->> 'callType') = 'web_call' AND (
    (
      (p_payload ->> 'callStatus') = 'error'
      AND (p_payload ->> 'disconnectionReason') IN ('error_user_not_joined', 'registered_call_timeout')
    )
    OR (
      (p_payload ->> 'callStatus') = 'not_connected'
      AND (p_payload ->> 'disconnectionReason') IN (
        'dial_busy', 'dial_failed', 'dial_no_answer', 'invalid_destination',
        'telephony_provider_permission_denied', 'telephony_provider_unavailable',
        'sip_routing_error', 'marked_as_spam', 'network_blocked', 'user_declined'
      )
    )
  ) THEN
    basis := 'provider_unconnected';
    stored_reason := p_payload ->> 'disconnectionReason';
  END IF;
  IF basis IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'open', 'attemptState', attempt.state, 'forwardingVerified', false, 'testPassed', false);
  END IF;
  UPDATE admin_private.commercial_agent_test_attempts recorded
  SET state = 'COMPLETED',
      reason = stored_reason,
      completion_basis = basis,
      completed_at = pg_catalog.clock_timestamp(),
      updated_at = pg_catalog.clock_timestamp()
  WHERE recorded.id = attempt.id
    AND recorded.state IN ('BOUND', 'PROVIDER_CREATED', 'REQUIRES_RECONCILIATION')
  RETURNING * INTO stored;
  IF stored.id IS NULL THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  RETURN jsonb_build_object(
    'status', 'completed',
    'attemptState', 'COMPLETED',
    'callId', stored.provider_call_id,
    'completionBasis', stored.completion_basis,
    'forwardingVerified', false,
    'testPassed', false
  );
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_settle_agent_test_call_v1(text, uuid, uuid, integer, text, jsonb) IS
  'Completes a controlled attempt from provider evidence that the matching web call ended, was cancelled, or never connected. An unconnected completion is not a passed test. A missing or ambiguous provider response does not complete the attempt. Elapsed time is not evidence. No customer notification is sent.';

REVOKE ALL ON FUNCTION public.admin_commercial_settle_agent_test_call_v1(text, uuid, uuid, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_settle_agent_test_call_v1(text, uuid, uuid, integer, text, jsonb)
  TO service_role;
