-- Source-only. Do not apply 20261208150000 to hosted DEV. Do not apply 20261208150000 to Production.
-- Do not replay 20261208120000. Clean DEV already has 146 migrations ending at 20261208120000.
-- A completed provider-ended conversation is restored for its first staff assessment.
-- Restoring it does not pass the conversation, notify a customer, or open another provider call.
-- A never-connected attempt is not the conversation selected for assessment.
-- An assessment recorded for an earlier configuration version does not cover a later published version.

CREATE OR REPLACE FUNCTION admin_private.commercial_agent_test_restorable_conversation_v1(
  p_subscription uuid,
  p_location uuid,
  p_configuration_version integer
) RETURNS TABLE (
  attempt_id uuid,
  request_id uuid,
  actor_id uuid,
  customer_id uuid,
  business_id uuid,
  environment text,
  provider_call_id text,
  completed_at timestamptz,
  configuration_version integer,
  session_ref text
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT attempt.id,
         attempt.initiation_request_id,
         intent.actor_id,
         intent.customer_id,
         intent.business_id,
         intent.environment,
         attempt.provider_call_id,
         attempt.completed_at,
         intent.configuration_version,
         intent.test_session_ref
  FROM admin_private.commercial_agent_test_attempts attempt
  JOIN admin_private.commercial_agent_test_intents intent
    ON intent.id = attempt.intent_id
  WHERE attempt.subscription_id = p_subscription
    AND attempt.location_id = p_location
    AND attempt.state = 'COMPLETED'
    AND attempt.completion_basis = 'provider_ended'
    AND intent.configuration_version = p_configuration_version
    AND attempt.provider_call_id IS NOT NULL
    AND attempt.completed_at IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.provider_call_id = attempt.provider_call_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = attempt.subscription_id
        AND recorded.location_id = attempt.location_id
        AND recorded.configuration_version = p_configuration_version
        AND recorded.created_at >= attempt.completed_at
    )
  ORDER BY attempt.completed_at DESC NULLS LAST, attempt.updated_at DESC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_agent_test_restorable_conversation_v1(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_agent_test_restorable_conversation_v1(uuid, uuid, integer) IS
  'Returns the latest completed provider-ended conversation for the current configuration when that call has no assessment and it is newer than the latest assessment for this configuration. An older failed, review, or pending assessment stays on record and does not hide this conversation. A never-connected attempt is excluded. This does not pass the conversation.';

CREATE OR REPLACE FUNCTION public.admin_commercial_prepare_agent_test_call_v1(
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
  intent admin_private.commercial_agent_test_intents;
  attempt admin_private.commercial_agent_test_attempts;
  cfg admin_private.commercial_location_configurations;
  preflight jsonb;
  stored_version integer;
  opened_at timestamptz;
  session_ref text;
  chosen_location uuid;
  actor_attempts bigint;
  location_attempts bigint;
  outcome jsonb;
  current_version integer;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_environment IS NULL OR p_environment NOT IN ('dev', 'production')
    OR (admin_private.commercial_agent_test_context_v1(p_payload) ->> 'ok') IS DISTINCT FROM 'true'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'initiate-agent-test-call:' || p_subscription::text || ':' || chosen_location::text, 0
  ));

  SELECT * INTO attempt
  FROM admin_private.commercial_agent_test_attempts recorded
  WHERE recorded.initiation_request_id = p_request;
  IF attempt.id IS NOT NULL THEN
    IF attempt.actor_id IS DISTINCT FROM actor
      OR attempt.subscription_id IS DISTINCT FROM p_subscription
      OR attempt.location_id IS DISTINCT FROM chosen_location
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    outcome := admin_private.commercial_agent_test_attempt_status_v1(attempt);
    IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
      RETURN jsonb_build_object('status', 'reauth_required');
    END IF;
    RETURN outcome;
  END IF;

  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_agent_test_attempts active
    WHERE active.subscription_id = p_subscription
      AND active.location_id = chosen_location
      AND active.state IN (
        'INTENT_RECORDED',
        'CREATION_IN_PROGRESS',
        'PROVIDER_CREATED',
        'BOUND',
        'REQUIRES_RECONCILIATION'
      )
  ) THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'active');
  END IF;

  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = chosen_location
  ORDER BY config.version DESC
  LIMIT 1;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_agent_test_restorable_conversation_v1(
      p_subscription,
      chosen_location,
      current_version
    )
  ) THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'awaiting_verification',
      'forwardingVerified', false,
      'testPassed', false
    );
  END IF;

  preflight := public.admin_commercial_agent_test_preflight_v1(
    p_token,
    p_subscription,
    p_version,
    (p_payload ->> 'customerId')::uuid,
    (p_payload ->> 'businessId')::uuid,
    chosen_location,
    p_environment,
    (p_payload ->> 'onboardingRequestId')::uuid,
    (p_payload ->> 'onboardingVersion')::integer,
    (p_payload ->> 'preferenceVersion')::integer,
    (p_payload ->> 'configurationVersion')::integer,
    (p_payload ->> 'allocationId')::uuid,
    (p_payload ->> 'allocationVersion')::integer,
    (p_payload ->> 'instructionId')::uuid,
    (p_payload ->> 'instructionVersion')::integer,
    (p_payload ->> 'provisionVersion')::integer
  );
  IF (preflight ->> 'status') IS DISTINCT FROM 'eligible' THEN
    RETURN preflight;
  END IF;

  SELECT count(*) INTO actor_attempts
  FROM admin_private.commercial_agent_test_attempts prior
  WHERE prior.actor_id = actor
    AND prior.created_at > pg_catalog.clock_timestamp() - interval '60 minutes';
  SELECT count(*) INTO location_attempts
  FROM admin_private.commercial_agent_test_attempts prior
  WHERE prior.subscription_id = p_subscription
    AND prior.location_id = chosen_location
    AND prior.created_at > pg_catalog.clock_timestamp() - interval '24 hours';
  IF actor_attempts >= 8 OR location_attempts >= 3 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'rate');
  END IF;

  SELECT * INTO cfg
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = chosen_location
  ORDER BY config.version DESC
  LIMIT 1;
  IF cfg.id IS NULL OR cfg.version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  IF cfg.environment IS DISTINCT FROM p_environment THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'environment');
  END IF;
  stored_version := admin_private.commercial_agent_test_revision_number_v1(cfg.provider_revision);
  IF stored_version IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'revision');
  END IF;

  opened_at := pg_catalog.clock_timestamp();
  session_ref := 'TS-' || pg_catalog.to_char(opened_at AT TIME ZONE 'UTC', 'YY')
    || '-' || pg_catalog.upper(pg_catalog.substring(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8));
  INSERT INTO admin_private.commercial_agent_test_intents(
    subscription_id, customer_id, business_id, entitlement_id, location_id, actor_id,
    configuration_id, configuration_version, agent_ref, provider_revision, environment,
    window_starts_at, window_ends_at, test_session_ref, created_at, initiation_request_id
  ) VALUES (
    p_subscription, cfg.customer_id, cfg.business_id, cfg.entitlement_id, chosen_location, actor,
    cfg.id, cfg.version, cfg.agent_ref, cfg.provider_revision, cfg.environment,
    opened_at, opened_at + interval '30 minutes', session_ref, opened_at, p_request
  ) RETURNING * INTO intent;
  INSERT INTO admin_private.commercial_agent_test_attempts(
    intent_id, initiation_request_id, subscription_id, location_id, actor_id, state, created_at, updated_at
  ) VALUES (
    intent.id, p_request, p_subscription, chosen_location, actor, 'INTENT_RECORDED', opened_at, opened_at
  ) RETURNING * INTO attempt;
  RETURN admin_private.commercial_agent_test_attempt_status_v1(attempt);
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_prepare_agent_test_call_v1(text, uuid, uuid, integer, text, jsonb) IS
  'Records one pre-authorised test intent before a provider call exists. A repeated key returns the durable attempt state and does not open another attempt. A completed conversation for the current configuration that still awaits its first assessment blocks another call. It does not accept a call id, place a telephone call, pass the conversation, or advance the service.';

REVOKE ALL ON FUNCTION public.admin_commercial_prepare_agent_test_call_v1(text, uuid, uuid, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_prepare_agent_test_call_v1(text, uuid, uuid, integer, text, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_read_agent_test_attempt_v1(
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
  checked jsonb;
  attempt admin_private.commercial_agent_test_attempts;
  intent admin_private.commercial_agent_test_intents;
  outcome jsonb;
  current_version integer;
  conversation record;
  recent_attempts integer;
  revision_required boolean;
  latest_basis text;
  chosen_location uuid;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;
  IF p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_environment IS NULL OR p_environment NOT IN ('dev', 'production')
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_object_keys(p_payload) AS key
    WHERE key NOT IN (
      'customerId', 'businessId', 'onboardingRequestId', 'onboardingVersion', 'locationId',
      'preferenceVersion', 'provisionVersion', 'configurationVersion', 'allocationId',
      'allocationVersion', 'instructionId', 'instructionVersion', 'confirmedCharge'
    )
  ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  checked := p_payload;
  IF NOT (checked ? 'confirmedCharge') THEN
    checked := checked || jsonb_build_object('confirmedCharge', true);
  END IF;
  IF (admin_private.commercial_agent_test_context_v1(checked) ->> 'ok') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (checked ->> 'locationId')::uuid;
  SELECT * INTO attempt
  FROM admin_private.commercial_agent_test_attempts recorded
  WHERE recorded.subscription_id = p_subscription
    AND recorded.location_id = chosen_location
    AND recorded.state IN (
      'INTENT_RECORDED',
      'CREATION_IN_PROGRESS',
      'PROVIDER_CREATED',
      'BOUND',
      'REQUIRES_RECONCILIATION'
    )
  FOR UPDATE;
  IF attempt.id IS NOT NULL THEN
    SELECT * INTO intent
    FROM admin_private.commercial_agent_test_intents recorded
    WHERE recorded.id = attempt.intent_id;
    IF intent.id IS NULL
      OR attempt.actor_id IS DISTINCT FROM actor
      OR intent.actor_id IS DISTINCT FROM actor
      OR intent.subscription_id IS DISTINCT FROM p_subscription
      OR intent.customer_id IS DISTINCT FROM (checked ->> 'customerId')::uuid
      OR intent.business_id IS DISTINCT FROM (checked ->> 'businessId')::uuid
      OR intent.location_id IS DISTINCT FROM chosen_location
      OR intent.environment IS DISTINCT FROM p_environment
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    outcome := jsonb_build_object(
      'status', 'found',
      'attemptState', attempt.state,
      'reason', attempt.reason,
      'sessionRef', intent.test_session_ref,
      'requestId', attempt.initiation_request_id,
      'businessId', intent.business_id,
      'locationId', attempt.location_id,
      'forwardingVerified', false,
      'testPassed', false
    );
    IF attempt.provider_call_id IS NOT NULL THEN
      outcome := outcome || jsonb_build_object('callId', attempt.provider_call_id);
    END IF;
    RETURN outcome;
  END IF;

  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = chosen_location
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT count(*) FILTER (WHERE prior.created_at > pg_catalog.now() - interval '24 hours')::int
  INTO recent_attempts
  FROM admin_private.commercial_agent_test_attempts prior
  WHERE prior.subscription_id = p_subscription
    AND prior.location_id = chosen_location;
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_agent_test_attempts prior
    JOIN admin_private.commercial_agent_test_intents recorded ON recorded.id = prior.intent_id
    WHERE prior.subscription_id = p_subscription
      AND prior.location_id = chosen_location
      AND prior.state = 'COMPLETED'
      AND prior.completion_basis = 'provider_ended'
      AND current_version IS NOT NULL
      AND recorded.configuration_version IS DISTINCT FROM current_version
  ) INTO revision_required;

  conversation := NULL;
  IF current_version IS NOT NULL
    AND (checked ->> 'configurationVersion')::integer = current_version
  THEN
    SELECT * INTO conversation
    FROM admin_private.commercial_agent_test_restorable_conversation_v1(
      p_subscription,
      chosen_location,
      current_version
    );
    IF NOT FOUND THEN
      conversation := NULL;
    END IF;
  END IF;

  IF conversation IS NOT NULL THEN
    IF conversation.customer_id IS DISTINCT FROM (checked ->> 'customerId')::uuid
      OR conversation.business_id IS DISTINCT FROM (checked ->> 'businessId')::uuid
      OR conversation.environment IS DISTINCT FROM p_environment
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN jsonb_build_object(
      'status', 'found',
      'attemptState', 'COMPLETED',
      'completionBasis', 'provider_ended',
      'sessionRef', conversation.session_ref,
      'requestId', conversation.request_id,
      'callId', conversation.provider_call_id,
      'businessId', conversation.business_id,
      'locationId', chosen_location,
      'completedAt', conversation.completed_at,
      'configurationVersion', conversation.configuration_version,
      'attemptCount', coalesce(recent_attempts, 0),
      'allowanceExhausted', coalesce(recent_attempts, 0) >= 3,
      'verificationStatus', 'awaiting_qa',
      'revisionRequired', coalesce(revision_required, false),
      'forwardingVerified', false,
      'testPassed', false
    );
  END IF;

  SELECT prior.completion_basis INTO latest_basis
  FROM admin_private.commercial_agent_test_attempts prior
  WHERE prior.subscription_id = p_subscription
    AND prior.location_id = chosen_location
    AND prior.state = 'COMPLETED'
  ORDER BY prior.completed_at DESC NULLS LAST, prior.updated_at DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'status', 'none',
    'forwardingVerified', false,
    'testPassed', false,
    'attemptCount', coalesce(recent_attempts, 0),
    'allowanceExhausted', coalesce(recent_attempts, 0) >= 3,
    'revisionRequired', coalesce(revision_required, false),
    'completionBasis', CASE WHEN latest_basis = 'provider_unconnected' THEN 'provider_unconnected' ELSE NULL END,
    'verificationStatus', CASE
      WHEN coalesce(revision_required, false) THEN 'revision'
      WHEN latest_basis = 'provider_unconnected' THEN 'unconnected'
      ELSE 'none'
    END
  );
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_read_agent_test_attempt_v1(text, uuid, uuid, integer, text, jsonb) IS
  'Reads the active controlled attempt, or the completed provider-ended conversation that still awaits its first assessment for the current configuration. A never-connected attempt is not selected. A typed call id is not accepted. This does not create a call, stop a call, pass the conversation, or complete an attempt.';

REVOKE ALL ON FUNCTION public.admin_commercial_read_agent_test_attempt_v1(text, uuid, uuid, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_read_agent_test_attempt_v1(text, uuid, uuid, integer, text, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_agent_test_projection_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  passed_note text := 'Your AI receptionist has passed its conversation test. We still need to confirm the final telephone connection before your service can go live.';
BEGIN
  WITH rows AS (
    SELECT location.id AS location_id,
           coalesce(nullif(btrim(location.location_name), ''), 'Selected location') AS location_name,
           config.version AS configuration_version,
           config.agent_ref,
           config.environment AS config_environment,
           pref.version AS preference_version,
           provision.record_version AS provision_version,
           alloc.id AS allocation_id,
           alloc.version AS allocation_version,
           alloc.e164,
           instruction.id AS instruction_id,
           instruction.version AS instruction_version,
           instruction.status AS instruction_status,
           evidence.version AS evidence_version,
           evidence.outcome AS evidence_outcome,
           evidence.provider_call_id,
           evidence.configuration_version AS evidence_configuration_version,
           conversation.provider_call_id AS conversation_call_id,
           conversation.completed_at,
           stats.attempt_count,
           stats.recent_count,
           revision.revision_required,
           CASE
             WHEN evidence.outcome = 'VERIFIED_PASSED'
               AND evidence.configuration_version = config.version
               AND provision.provider_test_outcome = 'PASSED'
               AND provision.provider_test_call_ref = evidence.provider_call_id
               AND provision.agent_test_passed_at IS NOT NULL
               AND provision.state IN (
                 'AWAITING_CONFIRMATION',
                 'READY_FOR_PROVIDER_VERIFICATION',
                 'LIVE',
                 'SUSPENDED',
                 'ENDED'
               )
               THEN 'passed'
             WHEN conversation.provider_call_id IS NOT NULL THEN 'awaiting_qa'
             WHEN evidence.configuration_version = config.version AND evidence.outcome = 'VERIFIED_FAILED' THEN 'failed'
             WHEN evidence.configuration_version = config.version AND evidence.outcome = 'REQUIRES_REVIEW' THEN 'review'
             WHEN evidence.configuration_version = config.version AND evidence.outcome = 'PENDING_VERIFICATION' THEN 'pending'
             ELSE 'needed'
           END AS status
    FROM public.commercial_subscriptions sub
    JOIN public.onboarding_requests request
      ON request.commercial_subscription_id = sub.id
     AND request.customer_id = sub.customer_id
     AND request.business_id = sub.business_id
    JOIN admin_private.onboarding_request_locations selected
      ON selected.onboarding_request_id = request.id
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = sub.business_id
    LEFT JOIN public.product_entitlements entitlement
      ON entitlement.location_id = location.id
     AND entitlement.business_id = sub.business_id
     AND entitlement.commercial_subscription_id = sub.id
     AND entitlement.component_code = 'TELLOYA'
     AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    LEFT JOIN public.service_provisions provision
      ON provision.entitlement_id = entitlement.id
     AND provision.location_id = location.id
     AND provision.business_id = sub.business_id
    LEFT JOIN LATERAL (
      SELECT preference.version
      FROM admin_private.commercial_location_preferences preference
      WHERE preference.subscription_id = sub.id
        AND preference.location_id = location.id
        AND preference.status = 'CONFIRMED'
      ORDER BY preference.version DESC
      LIMIT 1
    ) pref ON true
    LEFT JOIN LATERAL (
      SELECT config.version, config.agent_ref, config.environment
      FROM admin_private.commercial_location_configurations config
      WHERE config.subscription_id = sub.id
        AND config.location_id = location.id
      ORDER BY config.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN LATERAL (
      SELECT candidate.id, candidate.version, candidate.e164
      FROM admin_private.commercial_location_allocations candidate
      WHERE candidate.subscription_id = sub.id
        AND candidate.location_id = location.id
        AND provision.provider_binding_ref = 'alloc:' || candidate.id::text
      ORDER BY candidate.version DESC
      LIMIT 1
    ) alloc ON true
    LEFT JOIN LATERAL (
      SELECT instruction.id, instruction.version, instruction.status
      FROM admin_private.commercial_forwarding_instructions instruction
      WHERE instruction.subscription_id = sub.id
        AND instruction.location_id = location.id
      ORDER BY instruction.version DESC
      LIMIT 1
    ) instruction ON true
    LEFT JOIN LATERAL (
      SELECT recorded.version, recorded.outcome, recorded.provider_call_id, recorded.configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) evidence ON true
    LEFT JOIN LATERAL (
      SELECT restored.provider_call_id, restored.completed_at
      FROM admin_private.commercial_agent_test_restorable_conversation_v1(
        sub.id,
        location.id,
        config.version
      ) restored
    ) conversation ON true
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS attempt_count,
             count(*) FILTER (WHERE prior.created_at > pg_catalog.now() - interval '24 hours')::int AS recent_count
      FROM admin_private.commercial_agent_test_attempts prior
      WHERE prior.subscription_id = sub.id
        AND prior.location_id = location.id
    ) stats ON true
    LEFT JOIN LATERAL (
      SELECT EXISTS (
        SELECT 1
        FROM admin_private.commercial_agent_test_attempts prior
        JOIN admin_private.commercial_agent_test_intents recorded ON recorded.id = prior.intent_id
        WHERE prior.subscription_id = sub.id
          AND prior.location_id = location.id
          AND prior.state = 'COMPLETED'
          AND prior.completion_basis = 'provider_ended'
          AND config.version IS NOT NULL
          AND recorded.configuration_version IS DISTINCT FROM config.version
      ) AS revision_required
    ) revision ON true
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'passedCount', count(*) FILTER (WHERE status = 'passed'),
    'reviewCount', count(*) FILTER (WHERE status = 'review'),
    'failedCount', count(*) FILTER (WHERE status = 'failed'),
    'pendingCount', count(*) FILTER (WHERE status = 'pending'),
    'locationCount', count(*),
    'admin', jsonb_build_object(
      'passedCount', count(*) FILTER (WHERE status = 'passed'),
      'reviewCount', count(*) FILTER (WHERE status = 'review'),
      'failedCount', count(*) FILTER (WHERE status = 'failed'),
      'pendingCount', count(*) FILTER (WHERE status = 'pending'),
      'awaitingCount', count(*) FILTER (WHERE status = 'awaiting_qa'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', status,
        'configurationVersion', coalesce(configuration_version, 0),
        'preferenceVersion', coalesce(preference_version, 0),
        'provisionVersion', coalesce(provision_version, 0),
        'allocationId', allocation_id,
        'allocationVersion', coalesce(allocation_version, 0),
        'e164', e164,
        'agentRef', agent_ref,
        'environment', config_environment,
        'instructionId', CASE WHEN instruction_status = 'SHARED' THEN instruction_id ELSE NULL END,
        'instructionVersion', CASE WHEN instruction_status = 'SHARED' THEN instruction_version ELSE 0 END,
        'evidenceVersion', coalesce(evidence_version, 0),
        'latestOutcome', CASE
          WHEN evidence_configuration_version = configuration_version THEN evidence_outcome
          ELSE NULL
        END,
        'providerCallId', CASE
          WHEN status = 'awaiting_qa' THEN conversation_call_id
          WHEN evidence_configuration_version = configuration_version THEN provider_call_id
          ELSE NULL
        END,
        'completedAt', CASE WHEN status = 'awaiting_qa' THEN completed_at ELSE NULL END,
        'attemptCount', coalesce(recent_count, 0),
        'allowanceExhausted', coalesce(recent_count, 0) >= 3,
        'revisionRequired', coalesce(revision_required, false) AND status = 'needed',
        'verificationStatus', CASE
          WHEN status = 'awaiting_qa' THEN 'awaiting_qa'
          WHEN status = 'passed' THEN 'passed'
          WHEN status IN ('failed', 'review', 'pending') THEN 'recorded'
          WHEN coalesce(revision_required, false) AND status = 'needed' THEN 'revision'
          ELSE 'none'
        END
      ) ORDER BY location_name), '[]'::jsonb)
    ),
    'customer', jsonb_build_object(
      'state', CASE
        WHEN count(*) > 0 AND count(*) FILTER (WHERE status = 'passed') = count(*) THEN 'passed'
        WHEN count(*) FILTER (WHERE status = 'failed') > 0 THEN 'failed'
        WHEN count(*) FILTER (WHERE status = 'review') > 0 THEN 'review'
        WHEN count(*) FILTER (WHERE status = 'pending') > 0 THEN 'pending'
        ELSE 'needed'
      END,
      'passedCount', count(*) FILTER (WHERE status = 'passed'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', CASE WHEN status = 'awaiting_qa' THEN 'needed' ELSE status END,
        'note', CASE
          WHEN status = 'passed' THEN passed_note
          WHEN status = 'failed' THEN 'The conversation test did not pass. Telephone forwarding has not been checked, and the receptionist is not answering calls.'
          WHEN status = 'review' THEN 'The conversation test needs another check. Telephone forwarding has not been checked.'
          WHEN status = 'pending' THEN 'The conversation test is still being checked. Telephone forwarding has not been checked.'
          ELSE 'The conversation test has not been recorded. Telephone forwarding has not been checked.'
        END
      ) ORDER BY location_name), '[]'::jsonb)
    )
  )
  INTO result
  FROM rows;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_agent_test_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_agent_test_projection_v1(uuid) IS
  'Projects conversation-test evidence for the current configuration version. A passed test stays passed through later lifecycle states while that outcome still matches the current version. A newer completed conversation awaiting assessment is selected ahead of an older failed, review, or pending assessment, and that earlier outcome remains the latest recorded assessment. An earlier version does not cover a later published configuration. The verify command keeps its TEST_REQUIRED gate.';

CREATE OR REPLACE FUNCTION public.admin_commercial_verify_agent_test_call_v1(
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
  req public.onboarding_requests;
  acceptance public.commercial_offer_acceptances;
  membership text;
  preparation_id uuid;
  preparation_acceptance uuid;
  preparation_customer uuid;
  preparation_business uuid;
  preparation_amount integer;
  preparation_currency char(3);
  preparation_cadence text;
  evidence_count integer := 0;
  matching_count integer := 0;
  telloya_quantity integer;
  plan_limit integer;
  raw_locations integer;
  owned_locations integer;
  preference_projection jsonb;
  chosen_location uuid;
  location_name text;
  business_name text;
  chosen_entitlement uuid;
  provision public.service_provisions;
  pref admin_private.commercial_location_preferences;
  cfg admin_private.commercial_location_configurations;
  alloc admin_private.commercial_location_allocations;
  current_instruction integer := 0;
  shared_count integer := 0;
  new_version integer;
  instruction_id uuid;
  claimed integer := 0;
  sharing text;
  mode text;
  env text;
  instruction_text text;
  prior_allocated timestamptz;
  prior_binding text;
  prior_forwarding timestamptz;
  shared_instruction admin_private.commercial_forwarding_instructions;
  recorded_outcome text;
  provider_status text;
  evidence_source text;
  call_reference text;
  evidence_version integer;
  evidence_id uuid;
  started_at timestamptz;
  ended_at timestamptz;
  qa_passed boolean := false;
  prior_configured timestamptz;
  intent_id uuid;
  binding_id uuid;
  intent_ref text;
  stored_version integer;
  provider_version integer;
  controlled boolean := false;
  outcome jsonb := NULL;
  handover jsonb;
  forwarding_projection jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 16000
    OR jsonb_typeof(p_payload -> 'customerId') IS DISTINCT FROM 'string'
    OR (p_payload ->> 'customerId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload -> 'businessId') IS DISTINCT FROM 'string'
    OR (p_payload ->> 'businessId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload -> 'onboardingRequestId') IS DISTINCT FROM 'string'
    OR (p_payload ->> 'onboardingRequestId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload -> 'onboardingVersion') IS DISTINCT FROM 'number'
    OR NOT admin_private.commercial_agent_test_payload_ok_v1(p_payload)
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := md5(jsonb_build_object(
    'operation', 'verify_agent_test_call',
    'subscription', p_subscription,
    'version', p_version,
    'payload', p_payload
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.fingerprint = fingerprint THEN
      RETURN receipt.response;
    END IF;
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    'record-number-allocation:' || p_subscription::text || ':' || (p_payload ->> 'locationId'), 0
  ));
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'record-forwarding-instructions:' || p_subscription::text || ':' || (p_payload ->> 'locationId'), 0
  ));
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'verify-agent-test-call:' || p_subscription::text || ':' || (p_payload ->> 'locationId'), 0
  ));
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'verify-agent-test-call:call:' || coalesce(p_payload #>> '{evidence,callId}', ''), 0
  ));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.grant_kind IS DISTINCT FROM 'BILLABLE' OR sub.plan_family IS DISTINCT FROM 'VOICE' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'subscription');
  ELSIF sub.customer_id IS DISTINCT FROM (p_payload ->> 'customerId')::uuid
    OR sub.business_id IS DISTINCT FROM (p_payload ->> 'businessId')::uuid
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'customer');
  ELSIF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;

  IF outcome IS NULL THEN
    SELECT * INTO req
    FROM public.onboarding_requests
    WHERE id = (p_payload ->> 'onboardingRequestId')::uuid
    FOR UPDATE;
    IF req.id IS NULL
      OR req.commercial_subscription_id IS DISTINCT FROM sub.id
      OR req.customer_id IS DISTINCT FROM sub.customer_id
      OR req.business_id IS DISTINCT FROM sub.business_id
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'customer');
    ELSIF req.state IN ('CLOSED', 'DECLINED') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'closed');
    ELSIF req.state IS DISTINCT FROM 'PROVISIONING' THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF req.record_version IS DISTINCT FROM (p_payload ->> 'onboardingVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_setup_events event
      WHERE event.subscription_id = sub.id
        AND event.onboarding_request_id = req.id
        AND event.operation = 'begin_setup'
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT status INTO membership
    FROM public.business_memberships
    WHERE customer_id = sub.customer_id AND business_id = sub.business_id;
    IF membership IS DISTINCT FROM 'verified' THEN
      outcome := jsonb_build_object(
        'status', 'denied',
        'reason', CASE WHEN membership = 'revoked' THEN 'revoked' ELSE 'membership' END
      );
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT * INTO acceptance FROM public.commercial_offer_acceptances WHERE subscription_id = sub.id;
    IF acceptance.id IS NULL
      OR acceptance.customer_id IS DISTINCT FROM sub.customer_id
      OR acceptance.business_id IS DISTINCT FROM sub.business_id
      OR acceptance.plan_version_id IS DISTINCT FROM sub.plan_version_id
      OR acceptance.product_code NOT IN ('TELLOYA', 'COMPLETE')
      OR acceptance.currency <> 'GBP'
      OR acceptance.cadence <> 'MONTH'
      OR acceptance.amount_minor IS DISTINCT FROM sub.amount_minor
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'acceptance');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT id, acceptance_id, customer_id, business_id, amount_minor, currency, cadence
    INTO preparation_id, preparation_acceptance, preparation_customer, preparation_business,
         preparation_amount, preparation_currency, preparation_cadence
    FROM public.commercial_checkout_preparations
    WHERE subscription_id = sub.id;
    SELECT count(*)::integer,
           count(*) FILTER (
             WHERE amount_minor = acceptance.amount_minor
               AND currency = 'GBP'
               AND period_start = sub.current_period_start
               AND period_end = sub.current_period_end
           )::integer
    INTO evidence_count, matching_count
    FROM public.commercial_payment_evidence
    WHERE subscription_id = sub.id;
    IF sub.state IN ('CANCELED', 'ENDED') OR sub.canceled_at IS NOT NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'inactive');
    ELSIF sub.current_period_end IS NOT NULL AND sub.current_period_end <= pg_catalog.now() THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'expired');
    ELSIF sub.state IS DISTINCT FROM 'ACTIVE'
      OR sub.amount_minor IS DISTINCT FROM acceptance.amount_minor
      OR sub.currency IS DISTINCT FROM 'GBP'
      OR sub.current_period_start IS NULL
      OR sub.current_period_end IS NULL
      OR sub.current_period_end <= sub.current_period_start
      OR evidence_count IS DISTINCT FROM 1
      OR matching_count IS DISTINCT FROM 1
      OR preparation_id IS NULL
      OR preparation_acceptance IS DISTINCT FROM acceptance.id
      OR preparation_customer IS DISTINCT FROM sub.customer_id
      OR preparation_business IS DISTINCT FROM sub.business_id
      OR preparation_amount IS DISTINCT FROM acceptance.amount_minor
      OR preparation_currency IS DISTINCT FROM 'GBP'
      OR preparation_cadence IS DISTINCT FROM 'MONTH'
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'payment');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    PERFORM 1
    FROM public.commercial_subscription_items item
    WHERE item.subscription_id = sub.id
    ORDER BY item.component_code
    FOR UPDATE;
    SELECT item.quantity INTO telloya_quantity
    FROM public.commercial_subscription_items item
    WHERE item.subscription_id = sub.id AND item.component_code = 'TELLOYA';
    SELECT component.quantity_limit INTO plan_limit
    FROM public.plan_components component
    WHERE component.plan_version_id = sub.plan_version_id
      AND component.component_code = 'TELLOYA';
    SELECT count(*)::integer INTO raw_locations
    FROM admin_private.onboarding_request_locations selected
    WHERE selected.onboarding_request_id = req.id;
    SELECT count(*)::integer INTO owned_locations
    FROM admin_private.onboarding_request_locations selected
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = sub.business_id
    WHERE selected.onboarding_request_id = req.id;
    IF raw_locations IS DISTINCT FROM owned_locations THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'location');
    ELSIF telloya_quantity IS NULL
      OR plan_limit IS NULL
      OR owned_locations IS DISTINCT FROM telloya_quantity
      OR telloya_quantity IS DISTINCT FROM plan_limit
      OR owned_locations < 1
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'quantities');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    preference_projection := admin_private.commercial_preference_projection_v1(sub.id);
    IF coalesce((preference_projection ->> 'complete')::boolean, false) IS NOT TRUE THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'preferences');
    END IF;
  END IF;

  chosen_location := (p_payload ->> 'locationId')::uuid;
  env := p_payload #>> '{evidence,environment}';
  sharing := 'SHARED';
  mode := 'UNANSWERED';
  instruction_text := repeat('x', 200);

  IF outcome IS NULL THEN
    SELECT coalesce(nullif(btrim(location.location_name), ''), 'Selected location'),
           business.display_name
    INTO location_name, business_name
    FROM admin_private.onboarding_request_locations selected
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = sub.business_id
    JOIN public.businesses business ON business.id = location.business_id
    WHERE selected.onboarding_request_id = req.id
      AND selected.location_id = chosen_location;
    IF location_name IS NULL OR business_name IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'location');
    ELSE
      SELECT entitlement.id
      INTO chosen_entitlement
      FROM public.product_entitlements entitlement
      JOIN public.service_provisions provision_row
        ON provision_row.entitlement_id = entitlement.id
       AND provision_row.business_id = entitlement.business_id
       AND provision_row.location_id = entitlement.location_id
      WHERE entitlement.location_id = chosen_location
        AND entitlement.business_id = sub.business_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.source_kind = 'COMMERCIAL_SUBSCRIPTION'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      FOR UPDATE OF provision_row;
      IF chosen_entitlement IS NULL THEN
        outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      ELSE
        SELECT * INTO provision
        FROM public.service_provisions
        WHERE entitlement_id = chosen_entitlement
        FOR UPDATE;
      END IF;
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT * INTO pref
    FROM admin_private.commercial_location_preferences preference
    WHERE preference.subscription_id = sub.id
      AND preference.location_id = chosen_location
      AND preference.customer_id = sub.customer_id
      AND preference.business_id = sub.business_id
      AND preference.onboarding_request_id = req.id
      AND preference.entitlement_id = chosen_entitlement
      AND preference.status = 'CONFIRMED'
      AND preference.version = (
        SELECT max(latest.version)
        FROM admin_private.commercial_location_preferences latest
        WHERE latest.subscription_id = preference.subscription_id
          AND latest.location_id = preference.location_id
      )
    FOR UPDATE;
    IF pref.id IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'preferences');
    ELSIF pref.version IS DISTINCT FROM (p_payload ->> 'preferenceVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT * INTO cfg
    FROM admin_private.commercial_location_configurations config
    WHERE config.subscription_id = sub.id
      AND config.location_id = chosen_location
      AND config.customer_id = sub.customer_id
      AND config.business_id = sub.business_id
    ORDER BY config.version DESC
    LIMIT 1;
    IF cfg.id IS NULL
      OR cfg.preference_id IS DISTINCT FROM pref.id
      OR cfg.preference_version IS DISTINCT FROM pref.version
      OR cfg.entitlement_id IS DISTINCT FROM chosen_entitlement
      OR provision.agent_configured_at IS NULL
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'configuration');
    ELSIF cfg.version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF cfg.environment IS DISTINCT FROM env THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT * INTO alloc
    FROM admin_private.commercial_location_allocations candidate
    WHERE candidate.entitlement_id = chosen_entitlement
      AND candidate.location_id = chosen_location
      AND candidate.business_id = sub.business_id
      AND candidate.subscription_id = sub.id
      AND candidate.customer_id = sub.customer_id
      AND candidate.id = (
        CASE
          WHEN provision.provider_binding_ref ~ '^alloc:[0-9a-f-]{36}$'
          THEN pg_catalog.substr(provision.provider_binding_ref, 7)::uuid
          ELSE NULL
        END
      )
      AND candidate.version = (
        SELECT max(latest.version)
        FROM admin_private.commercial_location_allocations latest
        WHERE latest.subscription_id = candidate.subscription_id
          AND latest.location_id = candidate.location_id
      );
    IF alloc.id IS NULL
      OR alloc.id IS DISTINCT FROM (p_payload ->> 'allocationId')::uuid
      OR alloc.e164 IS NULL
      OR provision.number_allocated_at IS NULL
      OR provision.provider_binding_ref IS DISTINCT FROM ('alloc:' || alloc.id::text)
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'allocation');
    ELSIF alloc.version IS DISTINCT FROM (p_payload ->> 'allocationVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF alloc.environment IS DISTINCT FROM env THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
    ELSIF alloc.agent_ref IS DISTINCT FROM cfg.agent_ref THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'provider');
    ELSIF provision.record_version IS DISTINCT FROM (p_payload ->> 'provisionVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF provision.provider_test_call_ref IS NOT NULL
      OR provision.agent_test_passed_at IS NOT NULL
      OR provision.customer_confirmed_at IS NOT NULL
      OR provision.live_at IS NOT NULL
      OR provision.state IS NOT DISTINCT FROM 'LIVE'
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF provision.state IS DISTINCT FROM 'TEST_REQUIRED'
      OR provision.forwarding_instructed_at IS NULL
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT * INTO shared_instruction
    FROM admin_private.commercial_forwarding_instructions instruction
    WHERE instruction.subscription_id = sub.id
      AND instruction.location_id = chosen_location
      AND instruction.id = (p_payload ->> 'instructionId')::uuid
      AND instruction.status = 'SHARED'
      AND instruction.shared_at IS NOT NULL
      AND instruction.allocation_id = alloc.id
      AND instruction.allocation_version = alloc.version
      AND instruction.configuration_version = cfg.version
      AND instruction.preference_version = pref.version
      AND instruction.version = (
        SELECT max(candidate.version)
        FROM admin_private.commercial_forwarding_instructions candidate
        WHERE candidate.subscription_id = instruction.subscription_id
          AND candidate.location_id = instruction.location_id
      );
    IF shared_instruction.id IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF shared_instruction.version IS DISTINCT FROM (p_payload ->> 'instructionVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF provision.provider_test_outcome IS NOT NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    call_reference := p_payload #>> '{evidence,callId}';
    PERFORM 1
    FROM admin_private.commercial_agent_test_evidence recorded
    WHERE recorded.provider_call_id = call_reference
    FOR UPDATE;
    IF EXISTS (
      SELECT 1
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.provider_call_id = call_reference
        AND (
          recorded.location_id IS DISTINCT FROM chosen_location
          OR recorded.business_id IS DISTINCT FROM sub.business_id
          OR recorded.subscription_id IS DISTINCT FROM sub.id
          OR recorded.outcome IN ('VERIFIED_PASSED', 'VERIFIED_FAILED')
        )
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'call');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    IF p_payload #>> '{evidence,availability}' = 'unavailable' THEN
      recorded_outcome := 'REQUIRES_REVIEW';
      provider_status := 'unavailable';
      evidence_source := 'PROVIDER_UNAVAILABLE';
    ELSIF p_payload #>> '{evidence,availability}' = 'not_found' THEN
      recorded_outcome := 'REQUIRES_REVIEW';
      provider_status := 'not_found';
      evidence_source := 'PROVIDER_RETRIEVAL';
    ELSIF p_payload #>> '{evidence,availability}' = 'incomplete' THEN
      recorded_outcome := 'PENDING_VERIFICATION';
      provider_status := 'incomplete';
      evidence_source := 'PROVIDER_RETRIEVAL';
    ELSIF p_payload #>> '{evidence,availability}' IS DISTINCT FROM 'retrieved' THEN
      recorded_outcome := 'REQUIRES_REVIEW';
      provider_status := 'incomplete';
      evidence_source := 'PROVIDER_RETRIEVAL';
    ELSIF p_payload #>> '{evidence,environment}' IS DISTINCT FROM cfg.environment
      OR alloc.environment IS DISTINCT FROM cfg.environment
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
    ELSIF p_payload #>> '{evidence,callType}' IS DISTINCT FROM 'web_call'
      OR p_payload #>> '{evidence,testScope}' IS DISTINCT FROM 'AGENT_DIRECT'
    THEN
      recorded_outcome := 'REQUIRES_REVIEW';
      provider_status := 'retrieved';
      evidence_source := 'PROVIDER_RETRIEVAL';
    ELSIF p_payload #>> '{evidence,agentId}' IS DISTINCT FROM cfg.agent_ref THEN
      recorded_outcome := 'VERIFIED_FAILED';
      provider_status := 'retrieved';
      evidence_source := 'PROVIDER_RETRIEVAL';
    ELSIF p_payload #>> '{evidence,agentVersionQuality}' IS DISTINCT FROM 'present'
      OR jsonb_typeof(p_payload #> '{evidence,agentVersion}') NOT IN ('number', 'string')
    THEN
      recorded_outcome := 'REQUIRES_REVIEW';
      provider_status := 'retrieved';
      evidence_source := 'PROVIDER_RETRIEVAL';
    ELSE
      provider_status := 'retrieved';
      evidence_source := 'PROVIDER_RETRIEVAL';
      stored_version := admin_private.commercial_agent_test_revision_number_v1(cfg.provider_revision);
      IF jsonb_typeof(p_payload #> '{evidence,agentVersion}') IS DISTINCT FROM 'number'
        OR (p_payload #>> '{evidence,agentVersion}') !~ '^[0-9]{1,9}$'
        OR stored_version IS NULL
      THEN
        recorded_outcome := 'REQUIRES_REVIEW';
      ELSE
        provider_version := (p_payload #>> '{evidence,agentVersion}')::integer;
      END IF;
      IF recorded_outcome IS NOT NULL THEN
        NULL;
      ELSIF provider_version IS DISTINCT FROM stored_version THEN
        recorded_outcome := 'VERIFIED_FAILED';
      ELSIF (p_payload #>> '{evidence,providerError}') IS DISTINCT FROM 'false'
        OR p_payload #>> '{evidence,callStatus}' = 'error'
        OR coalesce(p_payload #>> '{evidence,disconnectionReason}', '') ~ '^error'
      THEN
        recorded_outcome := 'VERIFIED_FAILED';
      ELSE
        IF jsonb_typeof(p_payload #> '{evidence,startedAt}') = 'string' THEN
          started_at := (p_payload #>> '{evidence,startedAt}')::timestamptz;
        END IF;
        IF jsonb_typeof(p_payload #> '{evidence,endedAt}') = 'string' THEN
          ended_at := (p_payload #>> '{evidence,endedAt}')::timestamptz;
        END IF;
        SELECT intent.id, intent.test_session_ref, binding.id
        INTO intent_id, intent_ref, binding_id
        FROM admin_private.commercial_agent_test_bindings binding
        JOIN admin_private.commercial_agent_test_intents intent
          ON intent.id = binding.intent_id
        WHERE binding.provider_call_id = call_reference
          AND intent.subscription_id = sub.id
          AND intent.location_id = chosen_location
          AND intent.business_id = sub.business_id
          AND intent.customer_id = sub.customer_id
          AND intent.entitlement_id = chosen_entitlement
          AND intent.actor_id = actor
          AND intent.configuration_id = cfg.id
          AND intent.configuration_version = cfg.version
          AND intent.agent_ref = cfg.agent_ref
          AND intent.provider_revision = cfg.provider_revision
          AND intent.environment = cfg.environment
          AND intent.created_at >= intent.window_starts_at
          AND intent.created_at <= intent.window_ends_at
          AND binding.bound_at >= intent.created_at
          AND binding.bound_at >= intent.window_starts_at
          AND binding.bound_at <= intent.window_ends_at
          AND intent.created_at <= coalesce(started_at, pg_catalog.now())
          AND intent.window_starts_at <= coalesce(started_at, pg_catalog.now())
          AND intent.window_ends_at >= coalesce(started_at, pg_catalog.now())
          AND (
            started_at IS NULL
            OR (
              started_at >= binding.bound_at - interval '2 minutes'
              AND started_at <= binding.bound_at + interval '2 minutes'
            )
          )
        ORDER BY binding.bound_at DESC
        LIMIT 1
        FOR UPDATE OF binding, intent;
        controlled := intent_id IS NOT NULL AND binding_id IS NOT NULL;
        IF p_payload #>> '{evidence,callStatus}' IN ('registered', 'ongoing') THEN
          IF started_at IS NOT NULL AND (
            started_at < provision.agent_configured_at
            OR started_at > pg_catalog.now() + interval '2 minutes'
          ) THEN
            recorded_outcome := 'REQUIRES_REVIEW';
            ended_at := NULL;
          ELSIF NOT controlled THEN
            recorded_outcome := 'REQUIRES_REVIEW';
            ended_at := NULL;
          ELSE
            recorded_outcome := 'PENDING_VERIFICATION';
            ended_at := NULL;
          END IF;
        ELSIF p_payload #>> '{evidence,callStatus}' IS DISTINCT FROM 'ended'
          OR started_at IS NULL
          OR ended_at IS NULL
          OR started_at < provision.agent_configured_at
          OR ended_at <= started_at
          OR ended_at > pg_catalog.now() + interval '2 minutes'
        THEN
          recorded_outcome := 'REQUIRES_REVIEW';
        ELSIF NOT controlled THEN
          recorded_outcome := 'REQUIRES_REVIEW';
        ELSIF EXISTS (
          SELECT 1
          FROM admin_private.commercial_agent_test_attempts unconnected_attempt
          WHERE unconnected_attempt.provider_call_id = call_reference
            AND unconnected_attempt.state = 'COMPLETED'
            AND unconnected_attempt.completion_basis = 'provider_unconnected'
        ) THEN
          recorded_outcome := 'VERIFIED_FAILED';
        ELSE
          qa_passed := (p_payload #>> '{qa,greeting}') = 'true'
            AND (p_payload #>> '{qa,languageVoice}') = 'true'
            AND (p_payload #>> '{qa,callerIdentity}') = 'true'
            AND (p_payload #>> '{qa,enquiryDetails}') = 'true'
            AND (p_payload #>> '{qa,callbackWindows}') = 'true'
            AND (p_payload #>> '{qa,businessHours}') = 'true'
            AND (p_payload #>> '{qa,escalation}') = 'true'
            AND (p_payload #>> '{qa,avoidsUnsupportedPromises}') = 'true'
            AND (p_payload #>> '{qa,conclusion}') = 'true'
            AND (p_payload #>> '{qa,staffConfirmed}') = 'true';
          recorded_outcome := CASE WHEN qa_passed THEN 'VERIFIED_PASSED' ELSE 'VERIFIED_FAILED' END;
        END IF;
      END IF;
    END IF;
  END IF;

  IF outcome IS NULL AND recorded_outcome IS NOT NULL THEN
    prior_allocated := provision.number_allocated_at;
    prior_binding := provision.provider_binding_ref;
    prior_forwarding := provision.forwarding_instructed_at;
    prior_configured := provision.agent_configured_at;
    SELECT coalesce(max(recorded.version), 0) + 1 INTO evidence_version
    FROM admin_private.commercial_agent_test_evidence recorded
    WHERE recorded.subscription_id = sub.id
      AND recorded.location_id = chosen_location;
    INSERT INTO admin_private.commercial_agent_test_evidence(
      subscription_id, customer_id, business_id, entitlement_id, location_id,
      configuration_id, configuration_version, environment, agent_ref,
      allocation_id, allocation_version, instruction_id, instruction_version,
      provider_call_id, test_intent_id, test_binding_id, test_session_ref, test_scope, outcome, provider_status, call_status,
      started_at, ended_at, qa, verified_at, verifier_id, evidence_source,
      attestation, request_id, version
    ) VALUES (
      sub.id, sub.customer_id, sub.business_id, chosen_entitlement, chosen_location,
      cfg.id, cfg.version, cfg.environment, cfg.agent_ref,
      alloc.id, alloc.version, shared_instruction.id, shared_instruction.version,
      call_reference,
      CASE WHEN recorded_outcome = 'VERIFIED_PASSED' THEN intent_id ELSE NULL END,
      CASE WHEN recorded_outcome = 'VERIFIED_PASSED' THEN binding_id ELSE NULL END,
      CASE WHEN recorded_outcome = 'VERIFIED_PASSED' THEN intent_ref ELSE NULL END,
      'AGENT_DIRECT', recorded_outcome, provider_status,
      CASE WHEN jsonb_typeof(p_payload #> '{evidence,callStatus}') = 'null' THEN NULL ELSE p_payload #>> '{evidence,callStatus}' END,
      started_at, ended_at,
      jsonb_build_object(
        'greeting', (p_payload #>> '{qa,greeting}')::boolean,
        'languageVoice', (p_payload #>> '{qa,languageVoice}')::boolean,
        'callerIdentity', (p_payload #>> '{qa,callerIdentity}')::boolean,
        'enquiryDetails', (p_payload #>> '{qa,enquiryDetails}')::boolean,
        'callbackWindows', (p_payload #>> '{qa,callbackWindows}')::boolean,
        'businessHours', (p_payload #>> '{qa,businessHours}')::boolean,
        'escalation', (p_payload #>> '{qa,escalation}')::boolean,
        'avoidsUnsupportedPromises', (p_payload #>> '{qa,avoidsUnsupportedPromises}')::boolean,
        'conclusion', (p_payload #>> '{qa,conclusion}')::boolean,
        'staffConfirmed', true
      ),
      CASE WHEN recorded_outcome IN ('VERIFIED_PASSED', 'VERIFIED_FAILED') THEN pg_catalog.now() ELSE NULL END,
      actor, evidence_source, p_payload #>> '{qa,attestation}', p_request, evidence_version
    ) RETURNING id INTO evidence_id;
    IF recorded_outcome = 'VERIFIED_PASSED' THEN
      UPDATE public.service_provisions
      SET state = 'AWAITING_CONFIRMATION',
          provider_test_call_ref = call_reference,
          provider_test_outcome = 'PASSED',
          agent_test_passed_at = pg_catalog.now()
      WHERE entitlement_id = chosen_entitlement
        AND state = 'TEST_REQUIRED'
        AND forwarding_instructed_at IS NOT DISTINCT FROM prior_forwarding
        AND number_allocated_at IS NOT DISTINCT FROM prior_allocated
        AND provider_binding_ref IS NOT DISTINCT FROM prior_binding
        AND agent_configured_at IS NOT DISTINCT FROM prior_configured
        AND provider_test_call_ref IS NULL
        AND provider_test_outcome IS NULL
        AND agent_test_passed_at IS NULL
        AND customer_confirmed_at IS NULL
        AND live_at IS NULL;
      GET DIAGNOSTICS claimed = ROW_COUNT;
      IF claimed IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'agent test changed a later service field';
      END IF;
    END IF;
    SELECT * INTO provision FROM public.service_provisions WHERE entitlement_id = chosen_entitlement;
    IF provision.number_allocated_at IS DISTINCT FROM prior_allocated
      OR provision.provider_binding_ref IS DISTINCT FROM prior_binding
      OR provision.forwarding_instructed_at IS DISTINCT FROM prior_forwarding
      OR provision.agent_configured_at IS DISTINCT FROM prior_configured
      OR provision.customer_confirmed_at IS NOT NULL
      OR provision.live_at IS NOT NULL
      OR provision.state IS NOT DISTINCT FROM 'LIVE'
      OR (
        recorded_outcome = 'VERIFIED_PASSED'
        AND (
          provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
          OR provision.provider_test_outcome IS DISTINCT FROM 'PASSED'
          OR provision.provider_test_call_ref IS DISTINCT FROM call_reference
          OR provision.agent_test_passed_at IS NULL
        )
      )
      OR (
        recorded_outcome IS DISTINCT FROM 'VERIFIED_PASSED'
        AND (
          provision.state IS DISTINCT FROM 'TEST_REQUIRED'
          OR provision.provider_test_call_ref IS NOT NULL
          OR provision.provider_test_outcome IS NOT NULL
          OR provision.agent_test_passed_at IS NOT NULL
        )
      )
    THEN
      RAISE EXCEPTION 'agent test changed a later service field';
    END IF;
    INSERT INTO admin_private.commercial_agent_test_events(
      evidence_id, subscription_id, location_id, actor_id, request_id, operation, outcome, version
    ) VALUES (
      evidence_id, sub.id, chosen_location, actor, p_request, 'verify_agent_test_call', recorded_outcome, evidence_version
    );
    PERFORM admin_private.onboarding_event_v1(
      req.id, actor, p_request, 'verify_agent_test_call', req.state, req.state,
      'Agent conversation test recorded. A passed conversation does not verify telephone forwarding.',
      jsonb_build_object(
        'locationId', chosen_location,
        'evidenceOutcome', recorded_outcome,
        'evidenceVersion', evidence_version,
        'testScope', 'AGENT_DIRECT'
      )
    );
    EXECUTE 'SELECT admin_private.commercial_setup_handover_v1($1)'
      INTO handover
      USING sub.id;
    IF handover IS NULL THEN
      RAISE EXCEPTION 'agent test did not match the setup checklist';
    END IF;
    outcome := jsonb_build_object(
      'status', 'success',
      'evidenceOutcome', recorded_outcome,
      'evidenceVersion', evidence_version,
      'providerStatus', provider_status,
      'provisionState', provision.state,
      'testPassed', provision.agent_test_passed_at IS NOT NULL,
      'routingActive', false,
      'forwardingVerified', false,
      'locationId', chosen_location,
      'nextAction', handover ->> 'nextAction'
    );
  END IF;

  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;


COMMENT ON FUNCTION public.admin_commercial_verify_agent_test_call_v1(text, uuid, uuid, integer, jsonb) IS
  'Audited Admin record of a controlled direct agent conversation test for one selected location. A pass requires a pre-authorised test intent, a separate immutable binding to the provider call, the current agent version, a finished call with a valid duration, and completed staff QA. A never-connected attempt is not a pass. A provider lookup cannot prove the call was a controlled staff test. A typed call id is not bound here. A passed conversation may move TEST_REQUIRED to AWAITING_CONFIRMATION. It does not verify telephone forwarding, write a routing binding, place a call, or move a service to live.';

REVOKE ALL ON FUNCTION public.admin_commercial_verify_agent_test_call_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_verify_agent_test_call_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;
