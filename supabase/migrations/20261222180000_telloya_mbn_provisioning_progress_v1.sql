BEGIN;
-- Forward migration: emit connection method on the Admin setup queue, replace
-- customer forwarding with managed-number routing preparation, and allow a
-- controlled receptionist test for Managed Business Number without SHARED
-- forwarding instructions. Failed, unauthorised, stale or replayed requests
-- must not change a provision. Does not invent routing evidence, mark a
-- location ready, rewrite payment records, dispatch mail, or activate a
-- receptionist. Source-only until applied.

CREATE FUNCTION admin_private.telloya_subscription_managed_number_v1(p_subscription uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_offer_managed_number offer
    WHERE offer.subscription_id = p_subscription
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_subscription_managed_number_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  cname text;
BEGIN
  SELECT con.conname INTO cname
  FROM pg_constraint con
  WHERE con.conrelid = 'admin_private.commercial_agent_test_evidence'::regclass
    AND con.contype = 'c'
    AND pg_get_constraintdef(con.oid) ~* 'instruction_version.+>=\s*1';
  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE admin_private.commercial_agent_test_evidence DROP CONSTRAINT %I', cname);
  END IF;
END $$;

ALTER TABLE admin_private.commercial_agent_test_evidence
  ALTER COLUMN instruction_id DROP NOT NULL,
  ALTER COLUMN instruction_version DROP NOT NULL;

ALTER TABLE admin_private.commercial_agent_test_evidence
  ADD COLUMN IF NOT EXISTS connection_method text NOT NULL DEFAULT 'existing_forwarding';

ALTER TABLE admin_private.commercial_agent_test_evidence
  DROP CONSTRAINT IF EXISTS commercial_agent_test_evidence_connection_method,
  DROP CONSTRAINT IF EXISTS commercial_agent_test_evidence_instruction_ref;

ALTER TABLE admin_private.commercial_agent_test_evidence
  ADD CONSTRAINT commercial_agent_test_evidence_connection_method
    CHECK (connection_method IN ('existing_forwarding', 'managed_business_number')),
  ADD CONSTRAINT commercial_agent_test_evidence_instruction_ref
    CHECK (
      (
        connection_method = 'existing_forwarding'
        AND instruction_id IS NOT NULL
        AND instruction_version IS NOT NULL
        AND instruction_version >= 1
      )
      OR (
        connection_method = 'managed_business_number'
        AND instruction_id IS NULL
        AND instruction_version IS NULL
      )
    );

COMMENT ON COLUMN admin_private.commercial_agent_test_evidence.connection_method IS
  'existing_forwarding rows keep a SHARED instruction id and version. managed_business_number rows store an explicit no-forwarding reference: both instruction columns stay null.';

CREATE OR REPLACE FUNCTION admin_private.commercial_agent_test_context_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_object_keys(p_payload) AS key
    WHERE key NOT IN (
      'customerId', 'businessId', 'onboardingRequestId', 'onboardingVersion', 'locationId',
      'preferenceVersion', 'provisionVersion', 'configurationVersion', 'allocationId',
      'allocationVersion', 'instructionId', 'instructionVersion', 'confirmedCharge'
    )
  ) THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  IF (p_payload -> 'confirmedCharge') IS DISTINCT FROM 'true'::jsonb
    OR (p_payload ->> 'customerId') IS NULL
    OR (p_payload ->> 'customerId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR (p_payload ->> 'businessId') IS NULL
    OR (p_payload ->> 'businessId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR (p_payload ->> 'onboardingRequestId') IS NULL
    OR (p_payload ->> 'onboardingRequestId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR (p_payload ->> 'locationId') IS NULL
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR (p_payload ->> 'allocationId') IS NULL
    OR (p_payload ->> 'allocationId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload -> 'onboardingVersion') IS DISTINCT FROM 'number'
    OR (p_payload ->> 'onboardingVersion') !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p_payload -> 'preferenceVersion') IS DISTINCT FROM 'number'
    OR (p_payload ->> 'preferenceVersion') !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p_payload -> 'provisionVersion') IS DISTINCT FROM 'number'
    OR (p_payload ->> 'provisionVersion') !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p_payload -> 'configurationVersion') IS DISTINCT FROM 'number'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p_payload -> 'allocationVersion') IS DISTINCT FROM 'number'
    OR (p_payload ->> 'allocationVersion') !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p_payload -> 'instructionVersion') IS DISTINCT FROM 'number'
    OR (
      (p_payload ->> 'instructionId') IS NULL
      AND (p_payload ->> 'instructionVersion') IS DISTINCT FROM '0'
    )
    OR (
      (p_payload ->> 'instructionId') IS NOT NULL
      AND (
        (p_payload ->> 'instructionId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        OR (p_payload ->> 'instructionVersion') !~ '^[1-9][0-9]*$'
      )
    )
  THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;


CREATE OR REPLACE FUNCTION admin_private.commercial_agent_test_payload_ok_v1(p_payload jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  evidence jsonb;
  qa jsonb;
  text_value text;
BEGIN
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR admin_private.commercial_json_keys_v1(p_payload) IS DISTINCT FROM ARRAY[
      'allocationId', 'allocationVersion', 'businessId', 'configurationVersion', 'customerId',
      'evidence', 'instructionId', 'instructionVersion', 'locationId', 'onboardingRequestId',
      'onboardingVersion', 'preferenceVersion', 'provisionVersion', 'qa'
    ]
  THEN
    RETURN false;
  END IF;
  evidence := p_payload -> 'evidence';
  qa := p_payload -> 'qa';
  IF jsonb_typeof(evidence) IS DISTINCT FROM 'object'
    OR admin_private.commercial_json_keys_v1(evidence) IS DISTINCT FROM ARRAY[
      'agentId', 'agentVersion', 'agentVersionQuality', 'availability', 'callId', 'callStatus', 'callType',
      'disconnectionReason', 'endedAt', 'environment', 'providerError', 'startedAt', 'testScope'
    ]
    OR jsonb_typeof(qa) IS DISTINCT FROM 'object'
    OR admin_private.commercial_json_keys_v1(qa) IS DISTINCT FROM ARRAY[
      'attestation', 'avoidsUnsupportedPromises', 'businessHours', 'callbackWindows', 'callerIdentity',
      'conclusion', 'enquiryDetails', 'escalation', 'greeting', 'languageVoice', 'staffConfirmed'
    ]
  THEN
    RETURN false;
  END IF;
  IF (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'allocationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'preferenceVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'provisionVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'allocationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'onboardingVersion') !~ '^[1-9][0-9]*$'
    OR (
      (p_payload ->> 'instructionId') IS NULL
      AND (p_payload ->> 'instructionVersion') IS DISTINCT FROM '0'
    )
    OR (
      (p_payload ->> 'instructionId') IS NOT NULL
      AND (
        (p_payload ->> 'instructionId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        OR (p_payload ->> 'instructionVersion') !~ '^[1-9][0-9]*$'
      )
    )
  THEN
    RETURN false;
  END IF;
  IF evidence ->> 'availability' NOT IN ('retrieved', 'not_found', 'unavailable', 'incomplete')
    OR evidence ->> 'environment' NOT IN ('dev', 'production')
    OR evidence ->> 'testScope' IS DISTINCT FROM 'AGENT_DIRECT'
    OR (evidence ->> 'callId') !~ '^[A-Za-z0-9_-]{8,128}$'
    OR jsonb_typeof(evidence -> 'providerError') IS DISTINCT FROM 'boolean'
  THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(evidence -> 'agentId') = 'null' THEN
    NULL;
  ELSIF (evidence ->> 'agentId') !~ '^[A-Za-z0-9_-]{8,128}$' THEN
    RETURN false;
  END IF;
  IF evidence ->> 'agentVersionQuality' = 'present' THEN
    IF jsonb_typeof(evidence -> 'agentVersion') = 'number' THEN
      IF (evidence #>> '{agentVersion}') !~ '^[0-9]{1,9}$' THEN
        RETURN false;
      END IF;
    ELSIF jsonb_typeof(evidence -> 'agentVersion') = 'string' THEN
      IF (evidence ->> 'agentVersion') !~ '^[A-Za-z0-9._-]{1,128}$' THEN
        RETURN false;
      END IF;
    ELSE
      RETURN false;
    END IF;
  ELSIF evidence ->> 'agentVersionQuality' IN ('missing', 'malformed') THEN
    IF jsonb_typeof(evidence -> 'agentVersion') IS DISTINCT FROM 'null' THEN
      RETURN false;
    END IF;
  ELSE
    RETURN false;
  END IF;
  IF jsonb_typeof(evidence -> 'callStatus') = 'null' THEN
    NULL;
  ELSIF evidence ->> 'callStatus' NOT IN ('ended', 'error', 'ongoing', 'registered', 'unknown') THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(evidence -> 'callType') = 'null' THEN
    NULL;
  ELSIF evidence ->> 'callType' NOT IN ('web_call', 'phone_call', 'unknown') THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(evidence -> 'disconnectionReason') = 'null' THEN
    NULL;
  ELSIF (evidence ->> 'disconnectionReason') !~ '^[a-z0-9_]{1,64}$' THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(evidence -> 'startedAt') = 'null' THEN
    NULL;
  ELSIF (evidence ->> 'startedAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(evidence -> 'endedAt') = 'null' THEN
    NULL;
  ELSIF (evidence ->> 'endedAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
    RETURN false;
  END IF;
  FOREACH text_value IN ARRAY ARRAY[
    'avoidsUnsupportedPromises', 'businessHours', 'callbackWindows', 'callerIdentity',
    'conclusion', 'enquiryDetails', 'escalation', 'greeting', 'languageVoice', 'staffConfirmed'
  ]
  LOOP
    IF jsonb_typeof(qa -> text_value) IS DISTINCT FROM 'boolean' THEN
      RETURN false;
    END IF;
  END LOOP;
  IF (qa ->> 'staffConfirmed') IS DISTINCT FROM 'true' THEN
    RETURN false;
  END IF;
  text_value := qa ->> 'attestation';
  IF text_value IS NULL OR btrim(text_value) IS DISTINCT FROM text_value OR char_length(text_value) NOT BETWEEN 20 AND 500 THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_commercial_agent_test_preflight_v1(
  p_token text,
  p_subscription uuid,
  p_version integer,
  p_customer uuid,
  p_business uuid,
  p_location uuid,
  p_environment text,
  p_onboarding uuid,
  p_onboarding_version integer,
  p_preference_version integer,
  p_configuration_version integer,
  p_allocation uuid,
  p_allocation_version integer,
  p_instruction uuid,
  p_instruction_version integer,
  p_provision_version integer
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s public.admin_sessions;
  sub public.commercial_subscriptions;
  req public.onboarding_requests;
  membership text;
  chosen_entitlement uuid;
  provision public.service_provisions;
  preference_version integer;
  configuration_version integer;
  configuration_environment text;
  allocation_version integer;
  instruction_version integer;
  managed boolean := false;
BEGIN
  managed := admin_private.telloya_subscription_managed_number_v1(p_subscription);
  IF p_token IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_customer IS NULL OR p_business IS NULL OR p_location IS NULL
    OR p_environment IS NULL OR p_environment NOT IN ('dev', 'production')
    OR p_onboarding IS NULL OR p_onboarding_version IS NULL OR p_onboarding_version < 1
    OR p_preference_version IS NULL OR p_preference_version < 1
    OR p_configuration_version IS NULL OR p_configuration_version < 1
    OR p_allocation IS NULL OR p_allocation_version IS NULL OR p_allocation_version < 1
    OR p_provision_version IS NULL OR p_provision_version < 1
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT managed AND (p_instruction IS NULL OR p_instruction_version IS NULL OR p_instruction_version < 1) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF managed AND (p_instruction IS NOT NULL OR coalesce(p_instruction_version, -1) IS DISTINCT FROM 0) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO s
  FROM public.admin_sessions session
  WHERE session.token_hash = p_token
    AND session.auth_user_id = public.admin_identity_id_v1()
    AND session.revoked_at IS NULL
    AND session.expires_at > pg_catalog.now()
    AND session.last_seen_at > pg_catalog.now() - interval '30 minutes';
  IF s.id IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF s.created_at < pg_catalog.now() - interval '30 minutes' THEN
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL OR sub.grant_kind IS DISTINCT FROM 'BILLABLE' OR sub.plan_family IS DISTINCT FROM 'VOICE' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'subscription');
  END IF;
  IF sub.customer_id IS DISTINCT FROM p_customer OR sub.business_id IS DISTINCT FROM p_business THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'customer');
  END IF;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  IF sub.state IN ('CANCELED', 'ENDED') OR sub.canceled_at IS NOT NULL OR sub.state IS DISTINCT FROM 'ACTIVE' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'inactive');
  END IF;
  IF sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'expired');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.commercial_payment_evidence evidence
    WHERE evidence.subscription_id = sub.id
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'payment');
  END IF;
  SELECT status INTO membership
  FROM public.business_memberships
  WHERE customer_id = sub.customer_id AND business_id = sub.business_id;
  IF membership IS DISTINCT FROM 'verified' THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', CASE WHEN membership = 'revoked' THEN 'revoked' ELSE 'membership' END
    );
  END IF;
  SELECT * INTO req
  FROM public.onboarding_requests request
  WHERE request.id = p_onboarding
    AND request.commercial_subscription_id = sub.id
    AND request.customer_id = sub.customer_id
    AND request.business_id = sub.business_id;
  IF req.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'customer');
  END IF;
  IF req.record_version IS DISTINCT FROM p_onboarding_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  IF req.state IS DISTINCT FROM 'PROVISIONING' OR NOT EXISTS (
    SELECT 1 FROM admin_private.onboarding_request_locations selected
    WHERE selected.onboarding_request_id = req.id
      AND selected.location_id = p_location
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'location');
  END IF;
  SELECT entitlement.id INTO chosen_entitlement
  FROM public.product_entitlements entitlement
  JOIN public.service_provisions provision_row
    ON provision_row.entitlement_id = entitlement.id
   AND provision_row.location_id = entitlement.location_id
   AND provision_row.business_id = entitlement.business_id
  WHERE entitlement.location_id = p_location
    AND entitlement.business_id = sub.business_id
    AND entitlement.commercial_subscription_id = sub.id
    AND entitlement.component_code = 'TELLOYA'
    AND entitlement.state IN ('PENDING', 'ELIGIBLE');
  IF chosen_entitlement IS NOT NULL THEN
    SELECT * INTO provision FROM public.service_provisions WHERE entitlement_id = chosen_entitlement;
  END IF;
  IF chosen_entitlement IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'setup');
  END IF;
  IF provision.provider_test_call_ref IS NOT NULL
    OR provision.agent_test_passed_at IS NOT NULL
    OR provision.customer_confirmed_at IS NOT NULL
    OR provision.live_at IS NOT NULL
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'setup');
  END IF;
  IF managed THEN
    IF provision.state NOT IN ('FORWARDING_REQUIRED', 'TEST_REQUIRED')
      OR provision.number_allocated_at IS NULL
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  ELSE
    IF provision.state IS DISTINCT FROM 'TEST_REQUIRED'
      OR provision.forwarding_instructed_at IS NULL
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;
  IF provision.record_version IS DISTINCT FROM p_provision_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  SELECT preference.version INTO preference_version
  FROM admin_private.commercial_location_preferences preference
  WHERE preference.subscription_id = sub.id
    AND preference.location_id = p_location
    AND preference.status = 'CONFIRMED'
    AND preference.version = (
      SELECT max(latest.version)
      FROM admin_private.commercial_location_preferences latest
      WHERE latest.subscription_id = preference.subscription_id
        AND latest.location_id = preference.location_id
    );
  IF preference_version IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'preferences');
  END IF;
  IF preference_version IS DISTINCT FROM p_preference_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  SELECT config.version, config.environment
  INTO configuration_version, configuration_environment
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = p_location
  ORDER BY config.version DESC
  LIMIT 1;
  IF configuration_version IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'configuration');
  END IF;
  IF configuration_version IS DISTINCT FROM p_configuration_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  IF configuration_environment IS DISTINCT FROM p_environment THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'environment');
  END IF;
  SELECT candidate.version INTO allocation_version
  FROM admin_private.commercial_location_allocations candidate
  WHERE candidate.id = p_allocation
    AND candidate.subscription_id = sub.id
    AND candidate.location_id = p_location
    AND candidate.business_id = sub.business_id
    AND provision.provider_binding_ref = 'alloc:' || candidate.id::text
    AND candidate.version = (
      SELECT max(latest.version)
      FROM admin_private.commercial_location_allocations latest
      WHERE latest.subscription_id = candidate.subscription_id
        AND latest.location_id = candidate.location_id
    );
  IF allocation_version IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'allocation');
  END IF;
  IF allocation_version IS DISTINCT FROM p_allocation_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  IF NOT managed THEN
    SELECT instruction.version INTO instruction_version
    FROM admin_private.commercial_forwarding_instructions instruction
    WHERE instruction.id = p_instruction
      AND instruction.subscription_id = sub.id
      AND instruction.location_id = p_location
      AND instruction.status = 'SHARED'
      AND instruction.allocation_id = p_allocation
      AND instruction.version = (
        SELECT max(latest.version)
        FROM admin_private.commercial_forwarding_instructions latest
        WHERE latest.subscription_id = instruction.subscription_id
          AND latest.location_id = instruction.location_id
      );
    IF instruction_version IS NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
    IF instruction_version IS DISTINCT FROM p_instruction_version THEN
      RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
    END IF;
  END IF;
  RETURN jsonb_build_object('status', 'eligible');
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_agent_test_preflight_v1(text, uuid, integer, uuid, uuid, uuid, text, uuid, integer, integer, integer, uuid, integer, uuid, integer, integer) IS
  'Read-only eligibility check before a provider call lookup. Managed Business Number is eligible from FORWARDING_REQUIRED or TEST_REQUIRED without SHARED customer forwarding. It does not place a call, bind a call id, or change a provision. The audited prepare and verify commands recheck every condition before they write.';

REVOKE ALL ON FUNCTION public.admin_commercial_agent_test_preflight_v1(text, uuid, integer, uuid, uuid, uuid, text, uuid, integer, integer, integer, uuid, integer, uuid, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_agent_test_preflight_v1(text, uuid, integer, uuid, uuid, uuid, text, uuid, integer, integer, integer, uuid, integer, uuid, integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_queue_v1(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  items jsonb;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(jsonb_agg(
    built.item || jsonb_build_object(
      'subscriptionId', built.subscription_id,
      'subscriptionVersion', built.subscription_version,
      'customerId', built.customer_id,
      'onboardingRequestId', built.request_id,
      'onboardingVersion', built.request_version,
      'setupStartedAt', built.started_at,
      'questionnaireStatus', built.questionnaire_status,
      'questionnaireUpdatedAt', built.questionnaire_updated_at,
      'questionnaireStep', built.questionnaire_step,
      'questionnaireRecordVersion', built.questionnaire_record_version,
      'assistanceStatus', built.assistance_status,
      'assistanceUpdatedAt', built.assistance_updated_at,
      'assistanceRecordVersion', built.assistance_record_version,
      'consultationStatus', built.consultation_status,
      'consultationArrangedAt', built.consultation_arranged_at,
      'consultationRecordVersion', built.consultation_record_version,
      'preferenceReviewStatus', built.preference_review_status,
      'preferenceReviewVersion', built.preference_review_version,
      'preferenceReviewRecordVersion', built.preference_review_record_version,
      'configurationReadinessStatus', built.configuration_readiness_status,
      'setupFilter', built.setup_filter,
      'nextAction', built.next_action,
      'nextActionId', admin_private.commercial_next_action_id_v1(built.next_action),
      'connectionProgress', admin_private.commercial_connection_projection_v1(built.subscription_id),
      'activationReadiness', admin_private.commercial_activation_readiness_v1(built.subscription_id),
      'reviewNotice', admin_private.receptionist_review_notice_status_v1(built.subscription_id),
      'connectionMethod', CASE
        WHEN EXISTS (
          SELECT 1
          FROM admin_private.commercial_offer_managed_number managed
          WHERE managed.subscription_id = built.subscription_id
        ) THEN 'managed_business_number'
        ELSE 'existing_forwarding'
      END,
      'managedNumberProgress', (
        SELECT jsonb_build_object(
          'destinationRecorded', setup.destination_mobile_e164 IS NOT NULL AND btrim(setup.destination_mobile_e164) <> '',
          'assignedRecorded', setup.assigned_number_e164 IS NOT NULL AND btrim(setup.assigned_number_e164) <> '',
          'configurationStatus', coalesce(setup.configuration_status, 'pending'),
          'testResult', coalesce(setup.test_result, 'pending')
        )
        FROM admin_private.telloya_managed_number_setup setup
        WHERE setup.subscription_id = built.subscription_id
      )
    )
    ORDER BY built.item ->> 'paymentConfirmedAt', built.item ->> 'reference'
  ), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      subscription.id AS subscription_id,
      subscription.record_version AS subscription_version,
      subscription.customer_id AS customer_id,
      request.id AS request_id,
      request.record_version AS request_version,
      (
        SELECT event.created_at
        FROM admin_private.commercial_setup_events event
        WHERE event.subscription_id = subscription.id
          AND event.operation = 'begin_setup'
        ORDER BY event.id
        LIMIT 1
      ) AS started_at,
      handover_row.item AS item,
      CASE
        WHEN draft.subscription_id IS NULL THEN 'none'
        WHEN draft.status = 'submitted' THEN 'submitted'
        ELSE 'draft'
      END AS questionnaire_status,
      draft.updated_at AS questionnaire_updated_at,
      draft.current_step AS questionnaire_step,
      draft.record_version AS questionnaire_record_version,
      CASE
        WHEN assistance.subscription_id IS NULL THEN 'none'
        ELSE assistance.status
      END AS assistance_status,
      assistance.updated_at AS assistance_updated_at,
      assistance.record_version AS assistance_record_version,
      CASE
        WHEN consultation.subscription_id IS NULL THEN 'none'
        ELSE consultation.status
      END AS consultation_status,
      consultation.arranged_at AS consultation_arranged_at,
      consultation.record_version AS consultation_record_version,
      CASE
        WHEN review.id IS NULL THEN 'none'
        ELSE review.status
      END AS preference_review_status,
      review.review_version AS preference_review_version,
      review.record_version AS preference_review_record_version,
      readiness.status AS configuration_readiness_status,
      CASE
        WHEN readiness.status = 'input_ready' THEN 'preparing_receptionist'
        WHEN review.status = 'confirmed' THEN 'preferences_confirmed'
        WHEN review.status = 'change_requested' THEN 'preferences_change_requested'
        WHEN review.status = 'ready_for_review' THEN 'preferences_ready_for_review'
        WHEN review.status = 'draft' OR consultation.status = 'completed' THEN 'preferences_preparing'
        WHEN consultation.status = 'arranged' THEN 'consultation_arranged'
        WHEN assistance.status = 'open' THEN 'assistance_requested'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required') THEN 'consultation_to_arrange'
        WHEN draft.status = 'submitted' THEN 'submitted_for_review'
        WHEN draft.status = 'draft' THEN 'questionnaire_in_progress'
        ELSE 'awaiting_questionnaire'
      END AS setup_filter,
      CASE
        WHEN staged_action.authoritative THEN NULL
        WHEN readiness.status = 'input_ready' THEN 'Configuration input ready — do not provision yet'
        WHEN review.status = 'confirmed' THEN 'Preferences confirmed — prepare receptionist input'
        WHEN review.status = 'change_requested' THEN 'Review requested preference changes'
        WHEN review.status = 'ready_for_review' THEN 'Waiting for customer preference confirmation'
        WHEN review.status = 'draft' THEN 'Finish final preferences for customer review'
        WHEN consultation.status = 'completed' THEN 'Prepare final preferences'
        WHEN consultation.status = 'arranged' THEN 'Complete setup consultation'
        WHEN assistance.status = 'open' THEN 'Review assistance request'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required')
          OR draft.status = 'submitted'
        THEN 'Arrange setup consultation'
        WHEN draft.status = 'draft' THEN 'Review questionnaire progress'
        ELSE NULL
      END AS next_action_override
    FROM public.commercial_subscriptions subscription
    LEFT JOIN public.onboarding_requests request
      ON request.commercial_subscription_id = subscription.id
     AND request.state NOT IN ('CLOSED', 'DECLINED')
    LEFT JOIN admin_private.commercial_setup_questionnaire_drafts draft
      ON draft.subscription_id = subscription.id
    LEFT JOIN admin_private.commercial_setup_assistance_requests assistance
      ON assistance.subscription_id = subscription.id
    LEFT JOIN admin_private.commercial_setup_consultations consultation
      ON consultation.subscription_id = subscription.id
    LEFT JOIN LATERAL (
      SELECT working.*
      FROM admin_private.commercial_setup_preference_reviews working
      WHERE working.subscription_id = subscription.id
        AND working.status IN ('draft', 'ready_for_review', 'change_requested', 'confirmed')
      ORDER BY CASE working.status
        WHEN 'change_requested' THEN 1
        WHEN 'ready_for_review' THEN 2
        WHEN 'draft' THEN 3
        WHEN 'confirmed' THEN 4
        ELSE 5
      END, working.review_version DESC
      LIMIT 1
    ) review ON true
    LEFT JOIN admin_private.commercial_setup_configuration_readiness readiness
      ON readiness.subscription_id = subscription.id
    LEFT JOIN LATERAL (
      SELECT admin_private.commercial_setup_handover_v1(subscription.id) AS item
    ) handover_row ON true
    LEFT JOIN LATERAL (
      SELECT (
        handover_row.item ->> 'nextAction' IN (
          'Arrange customer demonstration',
          'Complete customer demonstration',
          'Request customer receptionist approval',
          'Waiting for customer receptionist approval',
          'Review customer change request',
          'Telephone connection verification'
        )
        OR (
          handover_row.item ->> 'nextAction' = 'Verify AI receptionist test call'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(coalesce(handover_row.item -> 'demonstrationProgress' -> 'locations', '[]'::jsonb)) location
            WHERE coalesce((location ->> 'configurationVersion')::integer, 0) > 1
          )
        )
      ) AS authoritative
    ) staged_action ON true
    WHERE subscription.state = 'ACTIVE'
      AND subscription.grant_kind = 'BILLABLE'
  ) staged,
  LATERAL (
    SELECT
      staged.*,
      coalesce(staged.next_action_override, staged.item ->> 'nextAction') AS next_action
  ) built
  WHERE built.item IS NOT NULL
    AND built.item ->> 'financialStatus' = 'verified'
    AND built.item ->> 'operationalStatus' IS DISTINCT FROM 'active';
  RETURN jsonb_build_object('items', items);
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_queue_v1(text) IS
  'Read-only Admin queue of paid Telloya and Complete subscriptions that are not operationally active. Includes connectionMethod, managed-number routing progress, a stable nextActionId, telephone connection progress and activation readiness. Preference-readiness wording cannot replace a customer demonstration, acceptance, revision, or telephone verification action. It does not provision a service, confirm preferences, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_queue_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_queue_v1(text) TO service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_handover_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  managed boolean;
  checklist jsonb := '[]'::jsonb;
  item jsonb;
BEGIN
  result := admin_private.commercial_setup_handover_standard_v1(p_subscription);
  IF result IS NULL THEN
    RETURN NULL;
  END IF;
  managed := admin_private.telloya_subscription_managed_number_v1(p_subscription);
  IF NOT managed THEN
    RETURN result;
  END IF;
  IF coalesce(result ->> 'message', '') ~* 'forwarding' THEN
    result := result || jsonb_build_object(
      'message',
      'Telloya assigns and configures this business number. You do not need to set up call forwarding. The receptionist is not answering live calls.'
    );
  END IF;
  FOR item IN SELECT jsonb_array_elements(coalesce(result -> 'checklist', '[]'::jsonb))
  LOOP
    IF item ->> 'key' = 'number' THEN
      item := item || jsonb_build_object('label', 'Managed Business Number');
    END IF;
    checklist := checklist || jsonb_build_array(item);
  END LOOP;
  -- Keep Record provider and number allocation. Configuration save and
  -- incomplete-allocation postconditions require that exact phrase after a
  -- confirmed preference revision. Only the later customer-forwarding action
  -- is replaced.
  IF result ->> 'nextAction' = 'Record forwarding instructions' THEN
    result := result || jsonb_build_object(
      'nextAction',
      'Configure the Managed Business Number'
    );
  END IF;
  RETURN result || jsonb_build_object('checklist', checklist);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_handover_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_setup_handover_v1(uuid) IS
  'Setup handover for one paid Telloya or Complete subscription. Managed Business Number keeps Record provider and number allocation after a confirmed preference revision so configuration save can persist. Customer forwarding is replaced with managed-number routing. Number allocation is not activation.';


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
  managed boolean := false;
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
  managed := sub.id IS NOT NULL AND admin_private.telloya_subscription_managed_number_v1(sub.id);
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
    ELSIF NOT managed
      AND (
        provision.state IS DISTINCT FROM 'TEST_REQUIRED'
        OR provision.forwarding_instructed_at IS NULL
      )
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF managed
      AND (
        provision.state NOT IN ('FORWARDING_REQUIRED', 'TEST_REQUIRED')
        OR provision.number_allocated_at IS NULL
      )
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    IF managed THEN
      IF (p_payload ->> 'instructionId') IS NOT NULL
        OR (p_payload ->> 'instructionVersion') IS DISTINCT FROM '0'
      THEN
        outcome := jsonb_build_object('status', 'invalid');
      ELSIF provision.provider_test_outcome IS NOT NULL THEN
        outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      END IF;
    ELSE
      IF (p_payload ->> 'instructionId') IS NULL
        OR (p_payload ->> 'instructionVersion') !~ '^[1-9][0-9]*$'
      THEN
        outcome := jsonb_build_object('status', 'invalid');
      ELSE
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
      allocation_id, allocation_version, instruction_id, instruction_version, connection_method,
      provider_call_id, test_intent_id, test_binding_id, test_session_ref, test_scope, outcome, provider_status, call_status,
      started_at, ended_at, qa, verified_at, verifier_id, evidence_source,
      attestation, request_id, version
    ) VALUES (
      sub.id, sub.customer_id, sub.business_id, chosen_entitlement, chosen_location,
      cfg.id, cfg.version, cfg.environment, cfg.agent_ref,
      alloc.id, alloc.version,
      CASE WHEN managed THEN NULL ELSE shared_instruction.id END,
      CASE WHEN managed THEN NULL ELSE shared_instruction.version END,
      CASE WHEN managed THEN 'managed_business_number' ELSE 'existing_forwarding' END,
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
        AND (
          (managed AND state IN ('FORWARDING_REQUIRED', 'TEST_REQUIRED'))
          OR (NOT managed AND state = 'TEST_REQUIRED')
        )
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
          (NOT managed AND provision.state IS DISTINCT FROM 'TEST_REQUIRED')
          OR (managed AND provision.state NOT IN ('FORWARDING_REQUIRED', 'TEST_REQUIRED'))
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
  'Audited Admin record of a controlled direct agent conversation test for one selected location. Authorisation, payload, version, entitlement, payment, environment, idempotency and location checks complete before any write. Managed Business Number stores an explicit no-forwarding evidence reference and does not require SHARED customer forwarding. A pass still requires a pre-authorised test intent, a separate immutable binding, the current agent version, a finished call, and completed staff QA. It does not invent routing evidence, mark a location ready, verify telephone forwarding, or move a service to live.';

REVOKE ALL ON FUNCTION public.admin_commercial_verify_agent_test_call_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_verify_agent_test_call_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;


COMMIT;
