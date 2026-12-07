-- TELLOYA-SETUP-07. Source-only. Do not apply 20261207180000 to hosted DEV.
-- Do not apply 20261207180000 to Production.
-- Clean DEV already has 144 migrations ending at 20261207120000.
-- That file was applied once. Do not replay it.
--
-- A recorded telephone allocation, a shared forwarding instruction, and a
-- passed conversation test stay complete while the service moves through
-- later provision states.
-- commercial_authoritative_allocation_id_v1 stays the gate for a new
-- allocation or the first forwarding command. It still requires
-- FORWARDING_REQUIRED and forwarding_instructed_at IS NULL.
-- The forwarding and test write commands are unchanged.
-- This file does not change those functions.

BEGIN;

-- The allocation named by the current provision binding, when that row is
-- still the latest allocation for the location. Later lifecycle states do
-- not retire it. A stale version, another location, or a broken reference
-- returns null. This is not permission to record another allocation.
CREATE FUNCTION admin_private.commercial_persistent_allocation_id_v1(p_entitlement uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT alloc.id
  FROM public.service_provisions provision
  JOIN public.product_entitlements entitlement
    ON entitlement.id = provision.entitlement_id
  JOIN public.commercial_subscriptions sub
    ON sub.id = entitlement.commercial_subscription_id
  JOIN admin_private.commercial_location_allocations alloc
    ON alloc.entitlement_id = provision.entitlement_id
   AND alloc.location_id = provision.location_id
   AND alloc.business_id = provision.business_id
   AND alloc.subscription_id = sub.id
   AND alloc.customer_id = sub.customer_id
   AND alloc.id = (
     CASE
       WHEN provision.provider_binding_ref ~ '^alloc:[0-9a-f-]{36}$'
       THEN pg_catalog.substr(provision.provider_binding_ref, 7)::uuid
       ELSE NULL
     END
   )
   AND alloc.version = (
     SELECT pg_catalog.max(latest.version)
     FROM admin_private.commercial_location_allocations latest
     WHERE latest.subscription_id = alloc.subscription_id
       AND latest.location_id = alloc.location_id
   )
  WHERE provision.entitlement_id = p_entitlement
    AND provision.number_allocated_at IS NOT NULL
    AND provision.state IN (
      'FORWARDING_REQUIRED',
      'TEST_REQUIRED',
      'AWAITING_CONFIRMATION',
      'READY_FOR_PROVIDER_VERIFICATION',
      'LIVE',
      'SUSPENDED',
      'ENDED'
    );
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_persistent_allocation_id_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_persistent_allocation_id_v1(uuid) IS
  'Returns the latest allocation named by the provision when the number is still recorded. Later forwarding, testing, and lifecycle states keep that allocation. A stale, mismatched, or unbound allocation returns null. Write commands keep commercial_authoritative_allocation_id_v1.';

CREATE OR REPLACE FUNCTION admin_private.commercial_allocation_projection_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  WITH rows AS (
    SELECT location.id AS location_id,
           coalesce(nullif(btrim(location.location_name), ''), 'Selected location') AS location_name,
           alloc.id AS allocation_id,
           alloc.version AS allocation_version,
           alloc.e164,
           alloc.allocation_ref,
           alloc.environment AS allocation_environment,
           alloc.agent_ref AS allocation_agent,
           alloc.verification_basis,
           alloc.attestation,
           alloc.recorded_at,
           config.id AS configuration_id,
           config.version AS configuration_version,
           config.agent_ref AS configuration_agent,
           config.environment AS configuration_environment,
           pref.version AS preference_version,
           provision.record_version AS provision_version,
           CASE
             WHEN alloc.id IS NULL THEN 'needed'
             WHEN pref.id IS NULL
               OR config.id IS NULL
               OR config.preference_version IS DISTINCT FROM pref.version
               OR alloc.configuration_id IS DISTINCT FROM config.id
               OR alloc.configuration_version IS DISTINCT FROM config.version
               OR alloc.agent_ref IS DISTINCT FROM config.agent_ref
               OR alloc.environment IS DISTINCT FROM config.environment
               OR provision.number_allocated_at IS NULL
               OR provision.provider_binding_ref IS NULL
               OR provision.provider_binding_ref IS DISTINCT FROM ('alloc:' || alloc.id::text)
               OR admin_private.commercial_persistent_allocation_id_v1(entitlement.id) IS DISTINCT FROM alloc.id
               OR provision.agent_configured_at IS NULL
               OR provision.state = 'PROFILE_REQUIRED'
               THEN 'review'
             ELSE 'recorded'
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
    LEFT JOIN admin_private.commercial_location_preferences pref
      ON pref.subscription_id = sub.id
     AND pref.location_id = location.id
     AND pref.customer_id = sub.customer_id
     AND pref.business_id = sub.business_id
     AND pref.status = 'CONFIRMED'
     AND pref.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_preferences latest
       WHERE latest.subscription_id = pref.subscription_id
         AND latest.location_id = pref.location_id
     )
    LEFT JOIN admin_private.commercial_location_configurations config
      ON config.subscription_id = sub.id
     AND config.location_id = location.id
     AND config.customer_id = sub.customer_id
     AND config.business_id = sub.business_id
     AND config.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_configurations latest
       WHERE latest.subscription_id = config.subscription_id
         AND latest.location_id = config.location_id
     )
    LEFT JOIN admin_private.commercial_location_allocations alloc
      ON alloc.subscription_id = sub.id
     AND alloc.location_id = location.id
     AND alloc.customer_id = sub.customer_id
     AND alloc.business_id = sub.business_id
     AND alloc.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_allocations latest
       WHERE latest.subscription_id = alloc.subscription_id
         AND latest.location_id = alloc.location_id
     )
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'recordedCount', count(*) FILTER (WHERE status = 'recorded'),
    'reviewCount', count(*) FILTER (WHERE status = 'review'),
    'locationCount', count(*),
    'complete', count(*) > 0 AND count(*) FILTER (WHERE status = 'recorded') = count(*),
    'admin', jsonb_build_object(
      'recordedCount', count(*) FILTER (WHERE status = 'recorded'),
      'reviewCount', count(*) FILTER (WHERE status = 'review'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', status,
        'allocationVersion', coalesce(allocation_version, 0),
        'configurationVersion', coalesce(configuration_version, 0),
        'preferenceVersion', coalesce(preference_version, 0),
        'provisionVersion', coalesce(provision_version, 0),
        'environment', CASE WHEN status = 'needed' THEN NULL ELSE coalesce(allocation_environment, configuration_environment) END,
        'agentRef', CASE WHEN status = 'needed' THEN NULL ELSE coalesce(allocation_agent, configuration_agent) END,
        'e164', CASE WHEN allocation_id IS NULL THEN NULL ELSE e164 END,
        'allocationRef', CASE WHEN allocation_id IS NULL THEN NULL ELSE allocation_ref END,
        'verificationBasis', CASE WHEN allocation_id IS NULL THEN NULL ELSE verification_basis END,
        'attestation', CASE WHEN allocation_id IS NULL THEN NULL ELSE attestation END,
        'recordedAt', CASE WHEN allocation_id IS NULL THEN NULL ELSE recorded_at END
      ) ORDER BY location_name, location_id), '[]'::jsonb)
    ),
    'customer', jsonb_build_object(
      'state', CASE
        WHEN count(*) > 0 AND count(*) FILTER (WHERE status = 'recorded') = count(*) THEN 'recorded'
        WHEN count(*) FILTER (WHERE status = 'review') > 0 THEN 'review'
        WHEN count(*) FILTER (WHERE status = 'recorded') > 0 THEN 'partial'
        ELSE 'needed'
      END,
      'recordedCount', count(*) FILTER (WHERE status = 'recorded'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', status,
        'note', CASE
          WHEN status = 'recorded'
            THEN 'Your receptionist number has been recorded. We''re preparing the forwarding instructions and final service checks.'
          WHEN status = 'review'
            THEN 'The recorded telephone number needs to be checked against the latest configuration. It is not active and forwarding is not ready.'
          ELSE 'A telephone number has not been recorded for this location. Forwarding is not ready and the receptionist cannot answer calls.'
        END
      ) ORDER BY location_name, location_id), '[]'::jsonb)
    )
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'recordedCount', 0,
    'reviewCount', 0,
    'locationCount', 0,
    'complete', false,
    'admin', jsonb_build_object('recordedCount', 0, 'reviewCount', 0, 'locationCount', 0, 'locations', '[]'::jsonb),
    'customer', jsonb_build_object('state', 'needed', 'recordedCount', 0, 'locationCount', 0, 'locations', '[]'::jsonb)
  ));
END;
$$;


REVOKE ALL ON FUNCTION admin_private.commercial_allocation_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_allocation_projection_v1(uuid) IS
  'Projects recorded telephone allocations. Completeness follows the persistent bound allocation, not eligibility to allocate or share forwarding again.';


CREATE OR REPLACE FUNCTION admin_private.commercial_forwarding_projection_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  notice text := 'Do not enable call forwarding yet. Your receptionist is still being prepared and tested. We will tell you when it is ready for the final connection.';
BEGIN
  WITH rows AS (
    SELECT location.id AS location_id,
           coalesce(nullif(btrim(location.location_name), ''), 'Selected location') AS location_name,
           alloc.id AS allocation_id,
           alloc.version AS allocation_version,
           alloc.e164 AS allocation_e164,
           config.version AS configuration_version,
           config.agent_ref,
           pref.version AS preference_version,
           provision.record_version AS provision_version,
           provision.provider_binding_ref,
           provision.state AS provision_state,
           provision.forwarding_instructed_at,
           instruction.id AS instruction_id,
           instruction.version AS instruction_version,
           instruction.allocation_id AS instruction_allocation_id,
           instruction.e164 AS instruction_e164,
           instruction.forwarding_mode,
           instruction.carrier_known,
           instruction.carrier_name,
           instruction.customer_telephone,
           instruction.instruction_text,
           instruction.instruction_revision,
           instruction.status AS instruction_status,
           instruction.shared_at,
           instruction.attestation,
           CASE
             WHEN instruction.id IS NULL THEN 'needed'
             WHEN alloc.id IS NULL
               OR instruction.allocation_id IS DISTINCT FROM alloc.id
               OR provision.provider_binding_ref IS DISTINCT FROM ('alloc:' || alloc.id::text)
               OR pref.id IS NULL
               OR config.id IS NULL
               OR instruction.preference_version IS DISTINCT FROM pref.version
               OR instruction.configuration_version IS DISTINCT FROM config.version
               OR (
                 instruction.status = 'SHARED'
                 AND (
                   provision.forwarding_instructed_at IS NULL
                   OR provision.state NOT IN (
                     'TEST_REQUIRED',
                     'AWAITING_CONFIRMATION',
                     'READY_FOR_PROVIDER_VERIFICATION',
                     'LIVE',
                     'SUSPENDED',
                     'ENDED'
                   )
                 )
               )
               OR (
                 instruction.status = 'DRAFT'
                 AND (
                   provision.forwarding_instructed_at IS NOT NULL
                   OR provision.state IS DISTINCT FROM 'FORWARDING_REQUIRED'
                 )
               )
               THEN 'review'
             WHEN instruction.status = 'SHARED' THEN 'shared'
             ELSE 'draft'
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
    LEFT JOIN admin_private.commercial_location_preferences pref
      ON pref.subscription_id = sub.id
     AND pref.location_id = location.id
     AND pref.customer_id = sub.customer_id
     AND pref.business_id = sub.business_id
     AND pref.status = 'CONFIRMED'
     AND pref.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_preferences latest
       WHERE latest.subscription_id = pref.subscription_id
         AND latest.location_id = pref.location_id
     )
    LEFT JOIN admin_private.commercial_location_configurations config
      ON config.subscription_id = sub.id
     AND config.location_id = location.id
     AND config.customer_id = sub.customer_id
     AND config.business_id = sub.business_id
     AND config.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_configurations latest
       WHERE latest.subscription_id = config.subscription_id
         AND latest.location_id = config.location_id
     )
    LEFT JOIN admin_private.commercial_location_allocations alloc
      ON alloc.subscription_id = sub.id
     AND alloc.location_id = location.id
     AND alloc.customer_id = sub.customer_id
     AND alloc.business_id = sub.business_id
     AND alloc.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_allocations latest
       WHERE latest.subscription_id = alloc.subscription_id
         AND latest.location_id = alloc.location_id
     )
    LEFT JOIN admin_private.commercial_forwarding_instructions instruction
      ON instruction.subscription_id = sub.id
     AND instruction.location_id = location.id
     AND instruction.customer_id = sub.customer_id
     AND instruction.business_id = sub.business_id
     AND instruction.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_forwarding_instructions latest
       WHERE latest.subscription_id = instruction.subscription_id
         AND latest.location_id = instruction.location_id
     )
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'sharedCount', count(*) FILTER (WHERE status = 'shared'),
    'reviewCount', count(*) FILTER (WHERE status = 'review'),
    'draftCount', count(*) FILTER (WHERE status = 'draft'),
    'locationCount', count(*),
    'complete', count(*) > 0 AND count(*) FILTER (WHERE status = 'shared') = count(*),
    'admin', jsonb_build_object(
      'sharedCount', count(*) FILTER (WHERE status = 'shared'),
      'reviewCount', count(*) FILTER (WHERE status = 'review'),
      'draftCount', count(*) FILTER (WHERE status = 'draft'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', status,
        'instructionVersion', coalesce(instruction_version, 0),
        'allocationId', allocation_id,
        'allocationVersion', coalesce(allocation_version, 0),
        'configurationVersion', coalesce(configuration_version, 0),
        'preferenceVersion', coalesce(preference_version, 0),
        'provisionVersion', coalesce(provision_version, 0),
        'agentRef', agent_ref,
        'e164', CASE WHEN allocation_id IS NULL THEN NULL ELSE allocation_e164 END,
        'forwardingMode', forwarding_mode,
        'carrierKnown', carrier_known,
        'carrierName', carrier_name,
        'customerTelephone', customer_telephone,
        'instructionText', instruction_text,
        'instructionRevision', instruction_revision,
        'attestation', attestation,
        'sharedAt', shared_at
      ) ORDER BY location_name, location_id), '[]'::jsonb)
    ),
    'customer', jsonb_build_object(
      'state', CASE
        WHEN count(*) > 0 AND count(*) FILTER (WHERE status = 'shared') = count(*) THEN 'shared'
        WHEN count(*) FILTER (WHERE status = 'review') > 0 THEN 'review'
        WHEN count(*) FILTER (WHERE status = 'shared') > 0 THEN 'partial'
        ELSE 'needed'
      END,
      'sharedCount', count(*) FILTER (WHERE status = 'shared'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', status,
        'e164', CASE WHEN status = 'shared' THEN instruction_e164 ELSE NULL END,
        'forwardingMode', CASE WHEN status = 'shared' THEN forwarding_mode ELSE NULL END,
        'forwardingLabel', CASE
          WHEN status IS DISTINCT FROM 'shared' THEN NULL
          WHEN forwarding_mode = 'UNANSWERED' THEN 'Unanswered calls'
          WHEN forwarding_mode = 'BUSY' THEN 'Busy calls'
          WHEN forwarding_mode = 'UNREACHABLE' THEN 'Unreachable calls'
          WHEN forwarding_mode = 'UNANSWERED_BUSY_UNREACHABLE' THEN 'Unanswered, busy, and unreachable calls'
          ELSE NULL
        END,
        'carrierKnown', CASE WHEN status = 'shared' THEN carrier_known ELSE NULL END,
        'carrierName', CASE WHEN status = 'shared' AND carrier_known THEN carrier_name ELSE NULL END,
        'instruction', CASE WHEN status = 'shared' THEN instruction_text ELSE NULL END,
        'instructionVersion', CASE WHEN status = 'shared' THEN instruction_version ELSE NULL END,
        'notice', CASE
          WHEN status = 'shared' THEN notice
          WHEN status = 'review' THEN 'Forwarding instructions for this location need to be checked again. Do not enable call forwarding.'
          ELSE 'Forwarding instructions are not available for this location yet. Do not enable call forwarding.'
        END
      ) ORDER BY location_name, location_id), '[]'::jsonb)
    )
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'sharedCount', 0, 'reviewCount', 0, 'draftCount', 0, 'locationCount', 0, 'complete', false,
    'admin', jsonb_build_object('sharedCount', 0, 'reviewCount', 0, 'draftCount', 0, 'locationCount', 0, 'locations', '[]'::jsonb),
    'customer', jsonb_build_object('state', 'needed', 'sharedCount', 0, 'locationCount', 0, 'locations', '[]'::jsonb)
  ));
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_forwarding_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_forwarding_projection_v1(uuid) IS
  'Projects forwarding instructions. A shared instruction stays shared through later lifecycle states while the recorded allocation still matches. Write commands keep their own state gates.';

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
           CASE
             WHEN evidence.outcome = 'VERIFIED_PASSED'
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
             WHEN evidence.outcome = 'VERIFIED_FAILED' THEN 'failed'
             WHEN evidence.outcome = 'REQUIRES_REVIEW' THEN 'review'
             WHEN evidence.outcome = 'PENDING_VERIFICATION' THEN 'pending'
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
      SELECT recorded.version, recorded.outcome, recorded.provider_call_id
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) evidence ON true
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
        'latestOutcome', evidence_outcome,
        'providerCallId', provider_call_id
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
        'status', status,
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
  'Projects conversation-test evidence. A passed test stays passed through later lifecycle states while the recorded outcome still matches. The verify command keeps its TEST_REQUIRED gate.';

COMMIT;
