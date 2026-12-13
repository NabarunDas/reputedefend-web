-- Telloya operational MVP. Forward-only. Not applied to hosted DEV or Production.
-- Does not drop service_provisions_live_closed. Does not place a call, send mail,
-- buy a number, or mark a customer LIVE.
-- A guide acknowledgement is historical and is not forwarding evidence.
-- The answering number is released only when the current provider read records
-- an isolated test number. No hosted command invents that read.

ALTER TABLE admin_private.commercial_connection_test_readiness
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN expected_caller_e164 text,
  ADD COLUMN correlation_token text,
  ADD COLUMN opened_by uuid;

ALTER TABLE admin_private.commercial_connection_test_readiness
  ADD CONSTRAINT commercial_connection_test_readiness_caller_check
  CHECK (expected_caller_e164 IS NULL OR expected_caller_e164 ~ '^\+[1-9][0-9]{7,14}$');

ALTER TABLE admin_private.commercial_telephone_provider_configurations
  ADD COLUMN unexpected_calls_isolated boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN admin_private.commercial_telephone_provider_configurations.unexpected_calls_isolated IS
  'True only when the stored provider read says unexpected calls are confined to an isolated test number. A staff checkbox cannot set it.';

CREATE FUNCTION admin_private.commercial_telephone_provider_isolation_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
BEGIN
  NEW.unexpected_calls_isolated := coalesce(
    NEW.source = 'provider_api_read'
    AND NEW.provider_read ->> 'unexpected_calls' = 'isolated_test_number'
    AND NEW.provider_read ->> 'public_traffic' = 'false',
    false
  );
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.commercial_telephone_provider_isolation_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_telephone_provider_configurations_isolation
  BEFORE INSERT OR UPDATE OF provider_read, source
  ON admin_private.commercial_telephone_provider_configurations
  FOR EACH ROW EXECUTE FUNCTION admin_private.commercial_telephone_provider_isolation_v1();

CREATE FUNCTION admin_private.commercial_connection_withdraw_revokes_readiness_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.operation = 'withdraw_forwarding' THEN
    UPDATE admin_private.commercial_connection_test_readiness ready
    SET revoked_at = pg_catalog.now()
    WHERE ready.subscription_id = NEW.subscription_id
      AND ready.location_id = NEW.location_id
      AND ready.revoked_at IS NULL;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_withdraw_revokes_readiness_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_connection_events_withdraw_revokes_readiness
  AFTER INSERT ON admin_private.commercial_connection_events
  FOR EACH ROW EXECUTE FUNCTION admin_private.commercial_connection_withdraw_revokes_readiness_v1();

CREATE FUNCTION admin_private.commercial_connection_sync_readiness_v1(
  p_subscription uuid,
  p_location uuid,
  p_actor uuid
) RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  sub public.commercial_subscriptions;
  current_version integer;
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  provision public.service_provisions;
  isolated boolean := false;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL OR sub.state IS DISTINCT FROM 'ACTIVE' OR sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
    RETURN 'payment';
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = p_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = p_location
    AND provision_row.business_id = sub.business_id;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = p_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = p_location
    AND instr_row.configuration_version = current_version
    AND instr_row.status = 'SHARED'
  ORDER BY instr_row.version DESC
  LIMIT 1;
  IF current_version IS NULL
    OR provision.entitlement_id IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR allocation.e164 IS DISTINCT FROM instruction.e164
    OR instruction.customer_telephone IS NULL
    OR NOT admin_private.connection_preparation_contract_met_v1(
      sub.id, p_location, instruction.version, instruction.instruction_text, instruction.customer_telephone
    )
  THEN
    RETURN 'not_ready';
  END IF;
  IF coalesce((admin_private.commercial_telephone_admission_status_v1(allocation.e164) ->> 'verified')::boolean, false) IS DISTINCT FROM true THEN
    RETURN 'provider_admission_unverified';
  END IF;
  SELECT config.unexpected_calls_isolated INTO isolated
  FROM admin_private.commercial_telephone_provider_configurations config
  WHERE config.e164 = allocation.e164
    AND config.environment = 'dev'
    AND config.status = 'current'
    AND config.revoked_at IS NULL
  ORDER BY config.approved_at DESC
  LIMIT 1;
  IF isolated IS DISTINCT FROM true THEN
    RETURN 'route_isolation';
  END IF;
  INSERT INTO admin_private.commercial_connection_test_readiness (
    subscription_id, location_id, configuration_version, allocation_id, allocation_version,
    instruction_version, entitlement_id, expires_at, correlation_token, opened_by
  ) VALUES (
    sub.id, p_location, current_version, allocation.id, allocation.version,
    instruction.version, allocation.entitlement_id, pg_catalog.now() + interval '2 hours',
    encode(extensions.gen_random_bytes(16), 'hex'), p_actor
  )
  ON CONFLICT (subscription_id, location_id, configuration_version, allocation_version, instruction_version)
  DO UPDATE SET
    revoked_at = NULL,
    expires_at = EXCLUDED.expires_at,
    entitlement_id = EXCLUDED.entitlement_id,
    allocation_id = EXCLUDED.allocation_id,
    opened_by = EXCLUDED.opened_by
  WHERE admin_private.commercial_connection_test_readiness.revoked_at IS NOT NULL
    OR admin_private.commercial_connection_test_readiness.expires_at IS NULL
    OR admin_private.commercial_connection_test_readiness.expires_at <= pg_catalog.now();
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_sync_readiness_v1(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_connection_sync_readiness_v1(uuid, uuid, uuid) IS
  'Writes an expiring readiness row only after the catalogue contract, admission, and an isolated provider read all pass. It does not release a number by itself and it does not set LIVE.';


CREATE OR REPLACE FUNCTION public.admin_commercial_release_connection_test_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer,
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
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  existing admin_private.commercial_connection_test_releases;
  provision public.service_provisions;
  outcome jsonb;
  admission_reason text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 2000
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'operation', 'release_connection_test',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := jsonb_build_object('status', 'reauth_required', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF sub.state IS DISTINCT FROM 'ACTIVE' OR sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.configuration_version = current_version
    AND instr_row.status = 'SHARED'
  ORDER BY instr_row.version DESC
  LIMIT 1;
  IF current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.entitlement_id IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR allocation.e164 IS DISTINCT FROM instruction.e164
    OR instruction.customer_telephone IS NULL
    OR instruction.customer_telephone !~ '^\+[1-9][0-9]{7,14}$'
    OR NOT admin_private.connection_preparation_contract_met_v1(
      sub.id, chosen_location, instruction.version, instruction.instruction_text, instruction.customer_telephone
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        AND entitlement.component_code = 'TELLOYA'
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_receptionist_acceptances decision
      WHERE decision.subscription_id = sub.id
        AND decision.location_id = chosen_location
        AND decision.configuration_version = current_version
        AND decision.decision = 'accepted'
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_agent_test_evidence evidence
      WHERE evidence.subscription_id = sub.id
        AND evidence.location_id = chosen_location
        AND evidence.configuration_version = current_version
        AND evidence.outcome = 'VERIFIED_PASSED'
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_connection_preparations preparation
      WHERE preparation.subscription_id = sub.id
        AND preparation.location_id = chosen_location
        AND preparation.instruction_version = instruction.version
        AND preparation.business_e164 = instruction.customer_telephone
        AND preparation.provider = 'twilio'
        AND preparation.line_type IN ('landline', 'mobile', 'voip')
        AND preparation.revert_recorded
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.environment = allocation.environment
        AND owner_row.e164 = allocation.e164
        AND owner_row.agent_ref = allocation.agent_ref
        AND owner_row.subscription_id = sub.id
        AND owner_row.location_id = chosen_location
        AND owner_row.business_id = sub.business_id
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF coalesce((admin_private.commercial_telephone_admission_status_v1(allocation.e164) ->> 'verified')::boolean, false) IS DISTINCT FROM true THEN
    outcome := jsonb_build_object(
      'status', 'denied',
      'reason', 'provider_admission_unverified',
      'dependency', admin_private.commercial_telephone_admission_status_v1(allocation.e164) ->> 'dependency',
      'live', false,
      'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  admission_reason := admin_private.commercial_connection_sync_readiness_v1(sub.id, chosen_location, actor);
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_connection_test_readiness ready
    WHERE ready.subscription_id = sub.id
      AND ready.location_id = chosen_location
      AND ready.configuration_version = current_version
      AND ready.allocation_id = allocation.id
      AND ready.allocation_version = allocation.version
      AND ready.instruction_version = instruction.version
      AND ready.entitlement_id = allocation.entitlement_id
      AND ready.revoked_at IS NULL
      AND (ready.expires_at IS NULL OR ready.expires_at > pg_catalog.now())
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', coalesce(admission_reason, 'test_admission'), 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO existing
  FROM admin_private.commercial_connection_test_releases release
  WHERE release.subscription_id = sub.id
    AND release.location_id = chosen_location
    AND release.configuration_version = current_version
    AND release.allocation_version = allocation.version
    AND release.instruction_version = instruction.version;
  IF existing.id IS NOT NULL THEN
    outcome := jsonb_build_object(
      'status', 'ok', 'alreadyRecorded', true, 'releaseId', existing.id,
      'live', false, 'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_connection_test_releases (
    subscription_id, customer_id, business_id, location_id, configuration_version,
    allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
  ) VALUES (
    sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
    allocation.id, allocation.version, instruction.id, instruction.version, allocation.e164, actor, p_request
  ) RETURNING * INTO existing;
  outcome := jsonb_build_object(
    'status', 'ok', 'alreadyRecorded', false, 'releaseId', existing.id,
    'allocationVersion', allocation.version, 'instructionVersion', instruction.version,
    'live', false, 'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;


CREATE OR REPLACE FUNCTION public.admin_commercial_record_telephone_test_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer,
  p_payload jsonb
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
  sub public.commercial_subscriptions;
  session admin_private.commercial_telephone_test_sessions;
  operation text;
  call_ref text;
  forwarded text;
  lead_scope text;
  lead_location uuid;
  lead_business uuid;
  lead_finalised boolean;
  reason text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  operation := p_payload ->> 'operation';
  call_ref := nullif(pg_catalog.btrim(p_payload ->> 'providerCallRef'), '');
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'sessionId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR operation NOT IN ('passed', 'failed', 'revoke')
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF operation = 'passed' AND (call_ref IS NULL OR call_ref !~ '^[A-Za-z0-9_-]{1,128}$') THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'record_telephone_test',
    'action', operation,
    'subscription', p_subscription,
    'version', p_version,
    'session', p_payload ->> 'sessionId',
    'call', call_ref
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := jsonb_build_object('status', 'reauth_required', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO session
  FROM admin_private.commercial_telephone_test_sessions session_row
  WHERE session_row.id = (p_payload ->> 'sessionId')::uuid
    AND session_row.subscription_id = sub.id
  FOR UPDATE;
  IF session.id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'session_missing', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF session.status = 'open' AND session.expires_at <= pg_catalog.now() THEN
    UPDATE admin_private.commercial_telephone_test_sessions
    SET status = 'expired'
    WHERE id = session.id;
    outcome := jsonb_build_object('status', 'denied', 'reason', 'expired', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF session.status IS DISTINCT FROM 'open' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'session_closed', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'revoke' THEN
    UPDATE admin_private.commercial_telephone_test_sessions
    SET status = 'revoked', recorded_at = NULL
    WHERE id = session.id;
    outcome := jsonb_build_object('status', 'ok', 'sessionStatus', 'revoked', 'live', false, 'forwardingVerified', false);
  ELSIF operation = 'failed' THEN
    IF call_ref IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_call_refs ref
      WHERE ref.environment = session.environment
        AND ref.provider_call_id = call_ref
        AND ref.session_id = session.id
        AND ref.accepted
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'call_not_for_this_test', 'live', false, 'forwardingVerified', false);
    ELSE
      UPDATE admin_private.commercial_telephone_test_sessions
      SET status = 'recorded', recorded_outcome = 'failed', recorded_call_id = call_ref,
          failure_reason = 'operator_recorded_failure', recorded_at = pg_catalog.now()
      WHERE id = session.id;
      outcome := jsonb_build_object('status', 'ok', 'sessionStatus', 'recorded', 'outcome', 'failed', 'live', false, 'forwardingVerified', false);
    END IF;
  ELSE
    SELECT ref.forwarded_from INTO forwarded
    FROM admin_private.commercial_telephone_test_call_refs ref
    WHERE ref.environment = session.environment
      AND ref.provider_call_id = call_ref
      AND ref.session_id = session.id
      AND ref.accepted
      AND ref.forwarding_source = 'provider_call_field'
      AND ref.from_number = session.approved_caller_e164
      AND (ref.to_number IS NULL OR ref.to_number = session.allocated_e164);
    SELECT lead.call_scope, lead.location_id, lead.business_id, lead.finalised
    INTO lead_scope, lead_location, lead_business, lead_finalised
    FROM public.telloya_voice_leads lead
    WHERE lead.environment = session.environment
      AND lead.provider_call_ref = call_ref
      AND lead.provider_error IS DISTINCT FROM true
      AND coalesce(lead.duration_seconds, 0) > 0
      AND lead.disconnection_reason IS NOT NULL;
    IF lead_scope IS NULL THEN
      reason := 'call_not_recorded';
    ELSIF lead_scope IS DISTINCT FROM 'controlled_telephone_test'
      OR lead_location IS DISTINCT FROM session.location_id
      OR lead_business IS DISTINCT FROM session.business_id
    THEN
      reason := 'call_not_for_this_test';
    ELSIF forwarded IS NULL THEN
      reason := 'routing_only';
    ELSIF forwarded IS DISTINCT FROM session.business_e164 THEN
      reason := 'forwarding_evidence_unavailable';
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.environment = session.environment
        AND owner_row.e164 = session.allocated_e164
        AND owner_row.agent_ref = session.agent_ref
        AND owner_row.location_id = session.location_id
        AND owner_row.subscription_id = session.subscription_id
    ) OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_connection_test_releases release
      WHERE release.id = session.release_id
        AND release.instruction_version = session.instruction_version
        AND release.configuration_version = session.configuration_version
    ) OR sub.state IS DISTINCT FROM 'ACTIVE'
      OR sub.current_period_end IS NULL
      OR sub.current_period_end <= pg_catalog.now()
    THEN
      reason := 'session_stale';
    ELSIF session.intent IS DISTINCT FROM 'FORWARDED_CONNECTION' OR lead_finalised IS DISTINCT FROM true THEN
      reason := CASE WHEN session.intent IS DISTINCT FROM 'FORWARDED_CONNECTION' THEN 'routing_only' ELSE 'call_not_recorded' END;
    ELSE
      reason := NULL;
    END IF;
    IF reason IS NOT NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', reason, 'live', false, 'forwardingVerified', false);
    ELSE
      UPDATE admin_private.commercial_telephone_test_sessions
      SET status = 'recorded', recorded_outcome = 'passed', recorded_call_id = call_ref, recorded_at = pg_catalog.now()
      WHERE id = session.id;
      outcome := jsonb_build_object('status', 'ok', 'sessionStatus', 'recorded', 'outcome', 'passed', 'live', false, 'forwardingVerified', true);
    END IF;
  END IF;
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_record_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_record_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;


CREATE OR REPLACE FUNCTION admin_private.connection_call_evidence_v1(
  p_subscription uuid,
  p_location uuid,
  p_call text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  config_version integer;
  config_agent text;
  config_recorded_at timestamptz;
  allocated text;
  alloc_agent text;
  alloc_environment text;
  intended text;
  v_call text;
  lead public.telloya_voice_leads;
  receipt_ok boolean := false;
  binding_ok boolean := false;
  routed boolean := false;
  completed boolean := false;
  controlled boolean := false;
  telephone boolean := false;
  customer_read boolean := false;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  SELECT recorded.version, recorded.agent_ref, recorded.recorded_at
  INTO config_version, config_agent, config_recorded_at
  FROM admin_private.commercial_location_configurations recorded
  WHERE recorded.subscription_id = p_subscription
    AND recorded.location_id = p_location
  ORDER BY recorded.version DESC
  LIMIT 1;
  SELECT allocation.e164, allocation.agent_ref, allocation.environment
  INTO allocated, alloc_agent, alloc_environment
  FROM admin_private.commercial_location_allocations allocation
  WHERE allocation.subscription_id = p_subscription
    AND allocation.location_id = p_location
  ORDER BY allocation.version DESC
  LIMIT 1;

  IF p_call IS NULL THEN
    SELECT recorded.* INTO lead
    FROM public.telloya_voice_leads recorded
    WHERE sub.id IS NOT NULL
      AND config_recorded_at IS NOT NULL
      AND recorded.location_id = p_location
      AND recorded.business_id = sub.business_id
      AND recorded.environment = alloc_environment
      AND recorded.created_at >= config_recorded_at
      AND EXISTS (
        SELECT 1
        FROM public.telloya_voice_number_bindings binding
        WHERE binding.environment = recorded.environment
          AND binding.location_id = p_location
          AND binding.business_id = sub.business_id
          AND binding.active
          AND binding.inbound_to_number = allocated
          AND binding.agent_id = alloc_agent
      )
    ORDER BY recorded.created_at DESC
    LIMIT 1;
    IF lead.id IS NULL THEN
      SELECT voice_lead.* INTO lead
      FROM public.telloya_voice_leads voice_lead
      JOIN admin_private.commercial_telephone_test_call_refs ref
        ON ref.environment = voice_lead.environment
       AND ref.provider_call_id = voice_lead.provider_call_ref
       AND ref.accepted
      JOIN admin_private.commercial_telephone_test_sessions session
        ON session.id = ref.session_id
      JOIN admin_private.commercial_connection_test_releases release
        ON release.id = session.release_id
      JOIN admin_private.commercial_provider_number_owners owner_row
        ON owner_row.provider = 'telloya_voice'
       AND owner_row.e164 = release.e164
       AND owner_row.environment = session.environment
       AND owner_row.subscription_id = session.subscription_id
       AND owner_row.location_id = session.location_id
       AND owner_row.business_id = session.business_id
       AND owner_row.agent_ref = session.agent_ref
      WHERE voice_lead.business_id = sub.business_id
        AND voice_lead.location_id = p_location
        AND voice_lead.call_scope = 'controlled_telephone_test'
        AND voice_lead.incomplete = false
        AND voice_lead.environment = alloc_environment
        AND voice_lead.created_at >= config_recorded_at
        AND session.subscription_id = p_subscription
        AND session.location_id = p_location
        AND session.configuration_version = config_version
        AND session.agent_ref = alloc_agent
        AND release.subscription_id = p_subscription
        AND release.location_id = p_location
        AND release.configuration_version = config_version
        AND release.e164 = allocated
      ORDER BY voice_lead.created_at DESC
      LIMIT 1;
      IF lead.id IS NULL THEN
        SELECT voice_lead.* INTO lead
        FROM public.telloya_voice_leads voice_lead
        JOIN admin_private.commercial_telephone_test_call_refs ref
          ON ref.environment = voice_lead.environment
         AND ref.provider_call_id = voice_lead.provider_call_ref
         AND ref.accepted
        JOIN admin_private.commercial_telephone_test_sessions session
          ON session.id = ref.session_id
        JOIN admin_private.commercial_telephone_admissions admission
          ON admission.session_id = session.id
         AND admission.provider_call_id = ref.provider_call_id
        JOIN admin_private.commercial_provider_number_owners owner_row
          ON owner_row.provider = 'telloya_voice'
         AND owner_row.e164 = session.allocated_e164
         AND owner_row.environment = session.environment
         AND owner_row.subscription_id = session.subscription_id
         AND owner_row.location_id = session.location_id
         AND owner_row.business_id = session.business_id
         AND owner_row.agent_ref = session.agent_ref
        WHERE voice_lead.business_id = sub.business_id
          AND voice_lead.location_id = p_location
          AND voice_lead.call_scope = 'controlled_telephone_test'
          AND voice_lead.incomplete = false
          AND voice_lead.environment = alloc_environment
          AND voice_lead.created_at >= config_recorded_at
          AND session.intent = 'DIRECT_REACHABILITY'
          AND session.release_id IS NULL
          AND session.subscription_id = p_subscription
          AND session.location_id = p_location
          AND session.configuration_version = config_version
          AND session.agent_ref = alloc_agent
          AND session.allocated_e164 = allocated
        ORDER BY voice_lead.created_at DESC
        LIMIT 1;
      END IF;
      controlled := lead.id IS NOT NULL;
    END IF;
    IF lead.id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.telloya_voice_event_receipts receipt
        WHERE receipt.environment = lead.environment
          AND receipt.provider_call_ref = lead.provider_call_ref
          AND receipt.event_type = 'call_ended'
          AND receipt.processing_status = 'accepted'
      ) INTO receipt_ok;
      SELECT EXISTS (
        SELECT 1
        FROM admin_private.commercial_telephone_test_summaries summary
        JOIN admin_private.commercial_telephone_test_summary_reads summary_read
          ON summary_read.summary_id = summary.id
         AND summary_read.customer_id = sub.customer_id
        WHERE summary.lead_id = lead.id
          AND summary.label = 'controlled_test'
          AND summary.customer_id = sub.customer_id
          AND summary.location_id = p_location
      ) INTO customer_read;
    END IF;
    routed := lead.id IS NOT NULL;
    completed := routed
      AND lead.call_status = 'completed'
      AND lead.finalised
      AND receipt_ok
      AND (
        NOT controlled
        OR (
          coalesce(lead.duration_seconds, 0) > 0
          AND lead.provider_error IS DISTINCT FROM true
          AND lead.disconnection_reason IS NOT NULL
        )
      );
    RETURN jsonb_build_object(
      'recorded', routed,
      'routingMatches', routed,
      'completed', completed,
      'summaryStored', routed AND char_length(lead.summary) > 0,
      'customerSummaryVerified', customer_read,
      'forwardingProven', EXISTS (
        SELECT 1
        FROM admin_private.commercial_telephone_test_sessions proven_session
        JOIN admin_private.commercial_telephone_test_call_refs proven_ref
          ON proven_ref.session_id = proven_session.id
         AND proven_ref.environment = proven_session.environment
         AND proven_ref.provider_call_id = lead.provider_call_ref
         AND proven_ref.forwarding_source = 'provider_call_field'
         AND proven_ref.accepted
         AND proven_ref.forwarded_from = proven_session.business_e164
        WHERE proven_session.subscription_id = p_subscription
          AND proven_session.location_id = p_location
          AND proven_session.intent = 'FORWARDED_CONNECTION'
          AND proven_session.recorded_outcome = 'passed'
          AND proven_session.status = 'recorded'
      ),
      'correlated', false,
      'unrelated', false,
      'stale', false,
      'crossTenant', false,
      'dependency', admin_private.connection_forwarding_dependency_v1()
    );
  END IF;

  v_call := p_call;
  IF sub.id IS NULL OR config_version IS NULL OR v_call !~ '^[A-Za-z0-9_-]{1,128}$' THEN
    RETURN jsonb_build_object(
      'recorded', false, 'routingMatches', false, 'completed', false, 'summaryStored', false,
      'customerSummaryVerified', false, 'forwardingProven', false, 'correlated', false,
      'unrelated', true, 'stale', false, 'crossTenant', false,
      'dependency', admin_private.connection_forwarding_dependency_v1()
    );
  END IF;

  SELECT binding.provider_call_id INTO intended
  FROM admin_private.commercial_agent_test_bindings binding
  JOIN admin_private.commercial_agent_test_intents intent ON intent.id = binding.intent_id
  WHERE intent.subscription_id = p_subscription
    AND intent.location_id = p_location
    AND intent.customer_id = sub.customer_id
    AND intent.business_id = sub.business_id
    AND intent.configuration_version = config_version
    AND intent.agent_ref = config_agent
    AND intent.environment = alloc_environment
    AND binding.provider_call_id = v_call
  ORDER BY binding.bound_at DESC
  LIMIT 1;
  IF intended IS NULL THEN
    SELECT ref.provider_call_id INTO intended
    FROM admin_private.commercial_telephone_test_call_refs ref
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = ref.session_id
    JOIN admin_private.commercial_connection_test_releases release ON release.id = session.release_id
    JOIN admin_private.commercial_provider_number_owners owner_row
      ON owner_row.provider = 'telloya_voice'
     AND owner_row.e164 = release.e164
     AND owner_row.environment = session.environment
     AND owner_row.subscription_id = session.subscription_id
     AND owner_row.location_id = session.location_id
     AND owner_row.business_id = session.business_id
     AND owner_row.agent_ref = session.agent_ref
    WHERE ref.provider_call_id = v_call
      AND ref.accepted
      AND ref.environment = alloc_environment
      AND session.subscription_id = p_subscription
      AND session.location_id = p_location
      AND session.configuration_version = config_version
      AND session.agent_ref = alloc_agent
      AND release.subscription_id = p_subscription
      AND release.location_id = p_location
      AND release.configuration_version = config_version
      AND release.e164 = allocated
    LIMIT 1;
    telephone := intended IS NOT NULL;
  END IF;
  IF intended IS NULL THEN
    SELECT ref.provider_call_id INTO intended
    FROM admin_private.commercial_telephone_test_call_refs ref
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = ref.session_id
    JOIN admin_private.commercial_telephone_admissions admission
      ON admission.session_id = session.id
     AND admission.provider_call_id = ref.provider_call_id
    JOIN admin_private.commercial_provider_number_owners owner_row
      ON owner_row.provider = 'telloya_voice'
     AND owner_row.e164 = session.allocated_e164
     AND owner_row.environment = session.environment
     AND owner_row.subscription_id = session.subscription_id
     AND owner_row.location_id = session.location_id
     AND owner_row.business_id = session.business_id
     AND owner_row.agent_ref = session.agent_ref
    WHERE ref.provider_call_id = v_call
      AND ref.accepted
      AND ref.environment = alloc_environment
      AND session.intent = 'DIRECT_REACHABILITY'
      AND session.release_id IS NULL
      AND session.subscription_id = p_subscription
      AND session.location_id = p_location
      AND session.configuration_version = config_version
      AND session.agent_ref = alloc_agent
      AND session.allocated_e164 = allocated
    LIMIT 1;
    telephone := intended IS NOT NULL;
  END IF;
  IF intended IS NULL THEN
    RETURN jsonb_build_object(
      'recorded', false, 'routingMatches', false, 'completed', false, 'summaryStored', false,
      'customerSummaryVerified', false, 'forwardingProven', false, 'correlated', false,
      'unrelated', true, 'stale', false, 'crossTenant', false,
      'dependency', admin_private.connection_forwarding_dependency_v1()
    );
  END IF;

  SELECT * INTO lead
  FROM public.telloya_voice_leads recorded
  WHERE recorded.provider_call_ref = v_call
    AND recorded.environment = alloc_environment
  ORDER BY recorded.created_at DESC
  LIMIT 1;
  IF lead.id IS NULL THEN
    RETURN jsonb_build_object(
      'recorded', false, 'routingMatches', false, 'completed', false, 'summaryStored', false,
      'customerSummaryVerified', false, 'forwardingProven', false, 'correlated', true,
      'unrelated', false, 'stale', false, 'crossTenant', false,
      'dependency', admin_private.connection_forwarding_dependency_v1()
    );
  END IF;
  IF telephone AND lead.call_scope IS DISTINCT FROM 'controlled_telephone_test' THEN
    RETURN jsonb_build_object(
      'recorded', false, 'routingMatches', false, 'completed', false, 'summaryStored', false,
      'customerSummaryVerified', false, 'forwardingProven', false, 'correlated', false,
      'unrelated', true, 'stale', false, 'crossTenant', false,
      'dependency', admin_private.connection_forwarding_dependency_v1()
    );
  END IF;
  IF lead.business_id IS DISTINCT FROM sub.business_id THEN
    RETURN jsonb_build_object(
      'recorded', false, 'routingMatches', false, 'completed', false, 'summaryStored', false,
      'customerSummaryVerified', false, 'forwardingProven', false, 'correlated', true,
      'unrelated', false, 'stale', false, 'crossTenant', true,
      'dependency', admin_private.connection_forwarding_dependency_v1()
    );
  END IF;
  IF lead.created_at < config_recorded_at THEN
    RETURN jsonb_build_object(
      'recorded', false, 'routingMatches', false, 'completed', false, 'summaryStored', false,
      'customerSummaryVerified', false, 'forwardingProven', false, 'correlated', true,
      'unrelated', false, 'stale', true, 'crossTenant', false,
      'dependency', admin_private.connection_forwarding_dependency_v1()
    );
  END IF;

  IF telephone THEN
    SELECT EXISTS (
      SELECT 1
      FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.provider = 'telloya_voice'
        AND owner_row.e164 = allocated
        AND owner_row.environment = alloc_environment
        AND owner_row.subscription_id = p_subscription
        AND owner_row.location_id = p_location
        AND owner_row.business_id = sub.business_id
        AND owner_row.agent_ref = alloc_agent
    ) INTO binding_ok;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.telloya_voice_number_bindings binding
      WHERE binding.environment = alloc_environment
        AND binding.location_id = p_location
        AND binding.business_id = sub.business_id
        AND binding.active
        AND binding.inbound_to_number = allocated
        AND binding.agent_id = alloc_agent
    ) INTO binding_ok;
  END IF;
  SELECT EXISTS (
    SELECT 1
    FROM public.telloya_voice_event_receipts receipt
    WHERE receipt.environment = alloc_environment
      AND receipt.provider_call_ref = v_call
      AND receipt.event_type = 'call_ended'
      AND receipt.processing_status = 'accepted'
  ) INTO receipt_ok;
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_summaries summary
    JOIN admin_private.commercial_telephone_test_summary_reads summary_read
      ON summary_read.summary_id = summary.id
     AND summary_read.customer_id = sub.customer_id
    WHERE summary.lead_id = lead.id
      AND summary.label = 'controlled_test'
      AND summary.customer_id = sub.customer_id
      AND summary.location_id = p_location
  ) INTO customer_read;
  routed := lead.location_id = p_location AND binding_ok AND lead.environment = alloc_environment;
  completed := routed
    AND lead.call_status = 'completed'
    AND lead.finalised
    AND receipt_ok
    AND (
      NOT telephone
      OR (
        coalesce(lead.duration_seconds, 0) > 0
        AND lead.provider_error IS DISTINCT FROM true
        AND lead.disconnection_reason IS NOT NULL
      )
    );
  RETURN jsonb_build_object(
    'recorded', true,
    'routingMatches', routed,
    'completed', completed,
    'summaryStored', char_length(lead.summary) > 0,
    'customerSummaryVerified', customer_read,
    'forwardingProven', EXISTS (
      SELECT 1
      FROM admin_private.commercial_telephone_test_sessions proven_session
      JOIN admin_private.commercial_telephone_test_call_refs proven_ref
        ON proven_ref.session_id = proven_session.id
       AND proven_ref.environment = proven_session.environment
       AND proven_ref.provider_call_id = lead.provider_call_ref
       AND proven_ref.forwarding_source = 'provider_call_field'
       AND proven_ref.accepted
       AND proven_ref.forwarded_from = proven_session.business_e164
      WHERE proven_session.subscription_id = p_subscription
        AND proven_session.location_id = p_location
        AND proven_session.intent = 'FORWARDED_CONNECTION'
        AND proven_session.recorded_outcome = 'passed'
        AND proven_session.status = 'recorded'
    ),
    'correlated', true,
    'unrelated', false,
    'stale', false,
    'crossTenant', false,
    'dependency', admin_private.connection_forwarding_dependency_v1()
  );
END;
$$;


-- DEV direct admission and the narrow TELLOYA_TEST_SUMMARY claim.


CREATE OR REPLACE FUNCTION public.customer_portal_connection_v1(
  p_token_hash text,
  p_selector text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  sub_id uuid;
  locations jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_selector);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN jsonb_build_object('status', context ->> 'status');
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;
  sub_id := (context ->> 'subscriptionId')::uuid;
  SELECT coalesce(jsonb_agg(place.item ORDER BY place.location_name), '[]'::jsonb)
  INTO locations
  FROM (
    SELECT
      entitlement.location_id,
      config.location_name AS location_name,
      jsonb_build_object(
        'locationId', entitlement.location_id,
        'locationName', config.location_name,
        'configurationVersion', config.version,
        'releaseId', release.id,
        'allocationVersion', CASE WHEN release.id IS NULL THEN NULL ELSE allocation.version END,
        'instructionVersion', CASE WHEN release.id IS NULL THEN NULL ELSE instruction.version END,
        'guideShared', release.id IS NULL AND guide.evidence_basis IN ('guide', 'catalogue'),
        'guideAcknowledged', false,
        'stage', CASE
          WHEN acceptance.decision IS DISTINCT FROM 'accepted' THEN 'before_acceptance'
          WHEN release.id IS NULL AND guide.evidence_basis IN ('guide', 'catalogue') THEN 'ready'
          WHEN release.id IS NULL THEN 'waiting_for_telloya'
          WHEN verification.status = 'failed' THEN 'failed'
          WHEN verification.status = 'forwarding_confirmed' AND coalesce(customer_event.confirmed, false) THEN 'confirmed'
          ELSE 'ready'
        END,
        'e164', CASE WHEN release.id IS NULL THEN NULL ELSE release.e164 END,
        'forwardingLabel', CASE
          WHEN release.id IS NULL THEN NULL
          WHEN instruction.forwarding_mode = 'UNANSWERED' THEN 'Unanswered calls'
          WHEN instruction.forwarding_mode = 'BUSY' THEN 'Busy calls'
          WHEN instruction.forwarding_mode = 'UNREACHABLE' THEN 'Unreachable calls'
          WHEN instruction.forwarding_mode = 'UNANSWERED_BUSY_UNREACHABLE' THEN 'Unanswered, busy, or unreachable calls'
          ELSE NULL
        END,
        'carrierName', CASE
          WHEN instruction.carrier_known AND guide.evidence_basis IN ('guide', 'catalogue') THEN instruction.carrier_name
          WHEN release.id IS NOT NULL AND instruction.carrier_known THEN instruction.carrier_name
          ELSE NULL
        END,
        'serviceName', CASE WHEN guide.evidence_basis IN ('guide', 'catalogue') THEN guide.service_name ELSE NULL END,
        'checkStatus', coalesce((
          SELECT CASE
            WHEN session.recorded_outcome = 'passed' AND session.intent = 'FORWARDED_CONNECTION' THEN 'verified'
            WHEN session.recorded_outcome = 'failed' THEN 'failed'
            WHEN session.status = 'open' AND session.expires_at > pg_catalog.now() THEN 'pending'
            WHEN coalesce(customer_event.confirmed, false) THEN 'pending'
            ELSE 'not_started'
          END
          FROM admin_private.commercial_telephone_test_sessions session
          WHERE session.subscription_id = sub_id
            AND session.location_id = entitlement.location_id
            AND session.configuration_version = config.version
          ORDER BY session.created_at DESC
          LIMIT 1
        ), CASE WHEN coalesce(customer_event.confirmed, false) THEN 'pending' ELSE 'not_started' END),
        'existingNumberMasked', CASE
          WHEN release.id IS NOT NULL AND instruction.customer_telephone IS NOT NULL
            THEN 'ending ' || right(instruction.customer_telephone, 4)
          ELSE NULL
        END,
        'instructionsAvailable', false,
        'customerConfirmed', release.id IS NOT NULL AND coalesce(customer_event.confirmed, false),
        'withdrawn', coalesce(verification.status = 'withdrawn', false),
        'verified', false,
        'live', false
      ) AS item
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row ON provision_row.entitlement_id = entitlement.id
    JOIN public.commercial_subscriptions subscription ON subscription.id = sub_id
    JOIN LATERAL (
      SELECT cfg_row.version, cfg_row.location_name
      FROM admin_private.commercial_location_configurations cfg_row
      WHERE cfg_row.subscription_id = sub_id
        AND cfg_row.location_id = entitlement.location_id
        AND cfg_row.customer_id = customer
      ORDER BY cfg_row.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN admin_private.commercial_receptionist_acceptances acceptance
      ON acceptance.subscription_id = sub_id
     AND acceptance.location_id = entitlement.location_id
     AND acceptance.configuration_version = config.version
     AND acceptance.decision = 'accepted'
    LEFT JOIN LATERAL (
      SELECT alloc_row.id, alloc_row.version, alloc_row.e164, alloc_row.entitlement_id
      FROM admin_private.commercial_location_allocations alloc_row
      WHERE alloc_row.subscription_id = sub_id
        AND alloc_row.location_id = entitlement.location_id
        AND alloc_row.configuration_version = config.version
      ORDER BY alloc_row.version DESC
      LIMIT 1
    ) allocation ON true
    LEFT JOIN LATERAL (
      SELECT instr_row.id, instr_row.version, instr_row.e164, instr_row.forwarding_mode,
             instr_row.carrier_known, instr_row.carrier_name, instr_row.customer_telephone,
             instr_row.instruction_text
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub_id
        AND instr_row.location_id = entitlement.location_id
        AND instr_row.configuration_version = config.version
        AND instr_row.status = 'SHARED'
      ORDER BY instr_row.version DESC
      LIMIT 1
    ) instruction ON true
    LEFT JOIN LATERAL (
      SELECT release_row.id, release_row.e164
      FROM admin_private.commercial_connection_test_releases release_row
      WHERE release_row.subscription_id = sub_id
        AND release_row.location_id = entitlement.location_id
        AND release_row.configuration_version = config.version
        AND release_row.allocation_id = allocation.id
        AND release_row.allocation_version = allocation.version
        AND release_row.instruction_version = instruction.version
        AND release_row.e164 = allocation.e164
        AND release_row.e164 = instruction.e164
        AND allocation.entitlement_id = entitlement.id
        AND acceptance.decision = 'accepted'
        AND subscription.state = 'ACTIVE'
        AND subscription.current_period_end > pg_catalog.now()
        AND provision_row.live_at IS NULL
        AND provision_row.state IS DISTINCT FROM 'LIVE'
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_connection_test_readiness ready
          WHERE ready.subscription_id = sub_id
            AND ready.location_id = entitlement.location_id
            AND ready.configuration_version = config.version
            AND ready.allocation_id = allocation.id
            AND ready.allocation_version = allocation.version
            AND ready.instruction_version = instruction.version
            AND ready.entitlement_id = entitlement.id
            AND ready.revoked_at IS NULL
            AND (
              ready.expires_at IS NULL
              OR (
                ready.expires_at > pg_catalog.now()
                AND EXISTS (
                  SELECT 1
                  FROM admin_private.commercial_telephone_provider_configurations config_row
                  WHERE config_row.e164 = allocation.e164
                    AND config_row.status = 'current'
                    AND config_row.revoked_at IS NULL
                    AND config_row.unexpected_calls_isolated
                )
              )
            )
        )
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_agent_test_evidence evidence
          WHERE evidence.subscription_id = sub_id
            AND evidence.location_id = entitlement.location_id
            AND evidence.configuration_version = config.version
            AND evidence.outcome = 'VERIFIED_PASSED'
        )
      ORDER BY release_row.created_at DESC
      LIMIT 1
    ) release ON true
    LEFT JOIN admin_private.commercial_connection_verifications verification
      ON verification.subscription_id = sub_id
     AND verification.location_id = entitlement.location_id
     AND verification.configuration_version = config.version
    LEFT JOIN LATERAL (
      SELECT preparation.evidence_basis, preparation.service_name
      FROM admin_private.commercial_connection_preparations preparation
      WHERE preparation.subscription_id = sub_id
        AND preparation.location_id = entitlement.location_id
        AND preparation.instruction_version = instruction.version
      LIMIT 1
    ) guide ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'acknowledge_guide' AS acknowledged
      FROM admin_private.commercial_connection_events event
      WHERE event.subscription_id = sub_id
        AND event.location_id = entitlement.location_id
        AND event.actor_id = customer
        AND event.release_id IS NULL
        AND event.instruction_version = instruction.version
        AND event.operation IN ('acknowledge_guide', 'withdraw_guide')
      ORDER BY event.id DESC
      LIMIT 1
    ) guide_event ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'confirm_forwarding' AS confirmed
      FROM admin_private.commercial_connection_events event
      WHERE event.subscription_id = sub_id
        AND event.location_id = entitlement.location_id
        AND event.actor_id = customer
        AND event.release_id = release.id
        AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
      ORDER BY event.id DESC
      LIMIT 1
    ) customer_event ON true
    WHERE entitlement.commercial_subscription_id = sub_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      AND provision_row.live_at IS NULL
      AND provision_row.state IS DISTINCT FROM 'LIVE'
  ) place;
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'locations', locations,
    'live', false,
    'forwardingVerified', false,
    'activationPermitted', false
  );
END;
$$;



CREATE OR REPLACE FUNCTION public.customer_portal_save_connection_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  provision public.service_provisions;
  prior admin_private.customer_commercial_command_receipts;
  fingerprint text;
  telephone text;
  chosen_slug text;
  chosen_service text;
  carrier text;
  line_type text;
  activation_text text;
  restoration_text text;
  instruction_text text;
  evidence_basis text;
  next_version integer;
  admission_reason text;
  existing admin_private.commercial_connection_test_releases;
  outcome jsonb;
  released boolean := false;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_request IS NULL OR p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 2000
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR coalesce(p_payload ->> 'reference', '') !~ '^VC-[0-9]{2}-[A-Z0-9]{6}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false, 'released', false);
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_payload ->> 'reference');
  IF context ->> 'status' IS DISTINCT FROM 'ready' OR (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN pg_catalog.jsonb_build_object('status', 'forbidden', 'live', false, 'forwardingVerified', false, 'released', false);
  END IF;
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'save_connection',
    'customer', customer,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'telephone', p_payload ->> 'businessTelephone',
    'slug', p_payload ->> 'catalogueSlug',
    'service', p_payload ->> 'serviceName',
    'carrier', p_payload ->> 'carrierName'
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO prior FROM admin_private.customer_commercial_command_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'live', false, 'forwardingVerified', false, 'released', false);
    END IF;
    RETURN prior.response;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM customer THEN
    outcome := pg_catalog.jsonb_build_object('status', 'forbidden', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  telephone := nullif(pg_catalog.btrim(p_payload ->> 'businessTelephone'), '');
  IF telephone IS NULL OR telephone !~ '^\+[1-9][0-9]{7,14}$' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'invalid', 'field', 'businessTelephone', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
    AND config.customer_id = customer
  ORDER BY config.version DESC
  LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.configuration_version = current_version
  ORDER BY instr_row.version DESC
  LIMIT 1;
  IF provision.live_at IS NOT NULL OR provision.state = 'LIVE' OR allocation.id IS NULL OR instruction.id IS NULL
    OR telephone IS NOT DISTINCT FROM allocation.e164
    OR NOT EXISTS (
      SELECT 1 FROM public.product_entitlements entitlement
      WHERE entitlement.id = allocation.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.location_id = chosen_location
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_receptionist_acceptances decision
      WHERE decision.subscription_id = sub.id
        AND decision.location_id = chosen_location
        AND decision.configuration_version = current_version
        AND decision.decision = 'accepted'
    )
  THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  chosen_slug := nullif(pg_catalog.btrim(p_payload ->> 'catalogueSlug'), '');
  chosen_service := nullif(pg_catalog.btrim(p_payload ->> 'serviceName'), '');
  IF chosen_slug IS NOT NULL THEN
    SELECT evidence.line_type, evidence.carrier_name, evidence.service_name,
           replace(evidence.activation_template, '{number}', allocation.e164), evidence.restoration_text
      INTO line_type, carrier, chosen_service, activation_text, restoration_text
    FROM admin_private.connection_service_evidence_v1() evidence
    WHERE evidence.catalogue_slug = chosen_slug
      AND evidence.service_name = chosen_service;
    IF activation_text IS NULL THEN
      outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'assistance', 'live', false, 'forwardingVerified', false, 'released', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    evidence_basis := 'catalogue';
    instruction_text := activation_text || E'\n\n' || restoration_text
      || E'\n\nForward unanswered calls to ' || allocation.e164 || '.';
  ELSE
    carrier := nullif(pg_catalog.btrim(p_payload ->> 'carrierName'), '');
    IF carrier IS NULL OR char_length(carrier) > 80 OR lower(carrier) = 'other' THEN
      outcome := pg_catalog.jsonb_build_object('status', 'invalid', 'field', 'carrierName', 'live', false, 'forwardingVerified', false, 'released', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    line_type := 'voip';
    evidence_basis := 'guide';
    chosen_slug := NULL;
    chosen_service := NULL;
    restoration_text := 'Keep the original settings and restore them with your provider. This page does not include dial codes.';
    instruction_text := 'Follow the published ' || carrier
      || ' guide. Keep the original settings and restore them yourself. The answering number is not included until a safe connection test is available.';
  END IF;
  IF pg_catalog.strpos(CASE WHEN evidence_basis = 'guide' THEN instruction_text ELSE '' END, allocation.e164) > 0 THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT coalesce(max(instr_row.version), 0) + 1 INTO next_version
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id AND instr_row.location_id = chosen_location;
  INSERT INTO admin_private.commercial_forwarding_instructions(
    subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
    allocation_id, allocation_version, configuration_version, preference_version, version,
    e164, forwarding_mode, carrier_known, carrier_name, customer_telephone,
    instruction_text, instruction_revision, status, shared_at,
    verification_basis, attestation, recorded_by, request_id
  ) VALUES (
    instruction.subscription_id, instruction.customer_id, instruction.business_id, instruction.onboarding_request_id,
    instruction.location_id, allocation.entitlement_id, allocation.id, allocation.version,
    current_version, allocation.preference_version, next_version,
    allocation.e164, instruction.forwarding_mode, true, carrier, telephone,
    instruction_text, instruction.instruction_revision, 'SHARED', pg_catalog.now(),
    'OPERATOR_ATTESTED',
    'The customer recorded the business number and provider. This does not verify forwarding or by itself release the answering number.',
    customer, p_request
  );
  INSERT INTO admin_private.commercial_connection_preparations(
    subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
    evidence_basis, catalogue_slug, service_name, restoration_text
  ) VALUES (
    sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true,
    evidence_basis, chosen_slug, chosen_service, restoration_text
  );
  admission_reason := admin_private.commercial_connection_sync_readiness_v1(sub.id, chosen_location, customer);
  IF admission_reason IS NULL THEN
    SELECT * INTO existing
    FROM admin_private.commercial_connection_test_releases release
    WHERE release.subscription_id = sub.id
      AND release.location_id = chosen_location
      AND release.configuration_version = current_version
      AND release.allocation_version = allocation.version
      AND release.instruction_version = next_version;
    IF existing.id IS NULL THEN
      INSERT INTO admin_private.commercial_connection_test_releases (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
      )
      SELECT sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        allocation.id, allocation.version, instr_row.id, instr_row.version, allocation.e164, customer, p_request
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub.id
        AND instr_row.location_id = chosen_location
        AND instr_row.version = next_version;
    END IF;
    released := true;
    admission_reason := NULL;
  END IF;
  outcome := pg_catalog.jsonb_build_object(
    'status', 'ok',
    'released', released,
    'dependency', admission_reason,
    'instructionVersion', next_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.customer_portal_save_connection_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_save_connection_v1(text, uuid, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_save_connection_v1(text, uuid, jsonb) IS
  'Customer records the business number and provider. A supported service is stored from the server catalogue. The response never contains the answering number. Release happens only when readiness sync succeeds.';

CREATE TABLE admin_private.telloya_pilot_rehearsal_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment = 'dev'),
  subscription_id uuid NOT NULL,
  location_id uuid NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (subscription_id, location_id)
);

ALTER TABLE admin_private.telloya_pilot_rehearsal_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_pilot_rehearsal_grants
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.telloya_pilot_rehearsal_grants IS
  'Isolated rehearsal grant. No hosted command inserts it. A row does not drop service_provisions_live_closed and does not mark a provision LIVE.';

CREATE FUNCTION public.admin_telloya_activation_rehearsal_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_environment text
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
  sub public.commercial_subscriptions;
  granted boolean := false;
  proven boolean := false;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized', 'live', false, 'activationPermitted', false);
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_location IS NULL OR p_version IS NULL OR p_version < 1
    OR p_environment IS DISTINCT FROM 'dev'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false, 'activationPermitted', false);
  END IF;
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'activation_rehearsal',
    'subscription', p_subscription,
    'location', p_location,
    'version', p_version,
    'environment', p_environment
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'live', false, 'activationPermitted', false);
    END IF;
    RETURN receipt.response;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version OR sub.state IS DISTINCT FROM 'ACTIVE' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'service_provisions_live_closed') THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'closed',
      'reason', 'live_constraint_present',
      'live', false,
      'activationPermitted', false,
      'queued', false,
      'delivered', false
    );
    SELECT EXISTS (
      SELECT 1 FROM admin_private.telloya_pilot_rehearsal_grants grant_row
      WHERE grant_row.subscription_id = sub.id
        AND grant_row.location_id = p_location
        AND grant_row.environment = 'dev'
        AND grant_row.revoked_at IS NULL
    ) INTO granted;
    SELECT EXISTS (
      SELECT 1
      FROM admin_private.commercial_telephone_test_sessions session
      WHERE session.subscription_id = sub.id
        AND session.location_id = p_location
        AND session.intent = 'FORWARDED_CONNECTION'
        AND session.status = 'recorded'
        AND session.recorded_outcome = 'passed'
    ) INTO proven;
    IF granted AND proven THEN
      INSERT INTO admin_private.telloya_activation_controls (
        environment, subscription_id, location_id, business_id, state, live
      ) VALUES (
        'dev', sub.id, p_location, sub.business_id, 'closed', false
      )
      ON CONFLICT (subscription_id, location_id) DO UPDATE
        SET state = 'closed', live = false, updated_at = pg_catalog.now()
      WHERE admin_private.telloya_activation_controls.state IS DISTINCT FROM 'suspended';
      outcome := outcome || pg_catalog.jsonb_build_object('rehearsal', 'recorded', 'providerLive', false);
    ELSE
      outcome := outcome || pg_catalog.jsonb_build_object('rehearsal', 'denied');
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.service_provisions provision
      WHERE provision.location_id = p_location AND (provision.state = 'LIVE' OR provision.live_at IS NOT NULL)
    ) THEN
      outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'live_written', 'live', true, 'activationPermitted', false);
    END IF;
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'constraint_missing', 'live', false, 'activationPermitted', false);
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_telloya_activation_rehearsal_v1(text, uuid, uuid, uuid, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_activation_rehearsal_v1(text, uuid, uuid, uuid, integer, text)
  TO service_role;

COMMENT ON FUNCTION public.admin_telloya_activation_rehearsal_v1(text, uuid, uuid, uuid, integer, text) IS
  'Records a closed rehearsal when an isolated grant and a passed forwarded test exist. It never removes service_provisions_live_closed and never sets LIVE.';
