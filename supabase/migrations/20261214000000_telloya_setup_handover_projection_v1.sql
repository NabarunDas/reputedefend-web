-- Customer setup handover must not treat a guide-only share as a released answering number.
-- The customer projection now follows the same current-release checks as
-- public.customer_portal_connection_v1. A guide, a waiting instruction, and a
-- legacy guide acknowledgement do not disclose the allocated number.
-- A review or draft location stays waiting even when an earlier share or release
-- still exists. Confirmation applies only to the current authorised release.
-- This does not set LIVE, does not verify forwarding, and does not change billing.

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
           (
             instruction.instruction_text ~ '^Follow the published [[:alnum:]][[:alnum:] ]{0,120}guide\. Keep the original settings and restore them yourself\. '
             AND instruction.instruction_text !~ '[+][1-9][0-9]{7,14}'
           ) AS guide_text,
           (
             coalesce(instruction.instruction_text, '') ~ '[+][1-9][0-9]{7,14}'
             AND replace(coalesce(instruction.instruction_text, ''), instruction.e164, '') ~ '[+][1-9][0-9]{7,14}'
           ) AS hidden_number,
           (current_release.release_id IS NOT NULL) AS number_released,
           coalesce(confirmation.confirmed, false) AS forwarding_confirmed,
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
    LEFT JOIN LATERAL (
      SELECT release_row.id AS release_id
      FROM admin_private.commercial_connection_test_releases release_row
      WHERE release_row.subscription_id = sub.id
        AND release_row.location_id = location.id
        AND release_row.configuration_version = config.version
        AND release_row.allocation_id = alloc.id
        AND release_row.allocation_version = alloc.version
        AND release_row.instruction_id = instruction.id
        AND release_row.instruction_version = instruction.version
        AND release_row.e164 = alloc.e164
        AND release_row.e164 = instruction.e164
        AND alloc.entitlement_id = entitlement.id
        AND sub.state = 'ACTIVE'
        AND sub.current_period_end > pg_catalog.now()
        AND provision.live_at IS NULL
        AND provision.state IS DISTINCT FROM 'LIVE'
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_receptionist_acceptances acceptance
          WHERE acceptance.subscription_id = sub.id
            AND acceptance.location_id = location.id
            AND acceptance.configuration_version = config.version
            AND acceptance.decision = 'accepted'
        )
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_connection_test_readiness ready
          WHERE ready.subscription_id = sub.id
            AND ready.location_id = location.id
            AND ready.configuration_version = config.version
            AND ready.allocation_id = alloc.id
            AND ready.allocation_version = alloc.version
            AND ready.instruction_version = instruction.version
            AND ready.entitlement_id = entitlement.id
            AND ready.revoked_at IS NULL
            AND ready.expires_at > pg_catalog.now()
            AND EXISTS (
              SELECT 1
              FROM admin_private.commercial_telephone_provider_configurations config_row
              WHERE config_row.e164 = alloc.e164
                AND config_row.status = 'current'
                AND config_row.revoked_at IS NULL
                AND config_row.unexpected_calls_isolated
            )
            AND EXISTS (
              SELECT 1
              FROM admin_private.telloya_controlled_test_lines line
              WHERE line.subscription_id = sub.id
                AND line.location_id = location.id
                AND line.e164 = instruction.customer_telephone
                AND line.e164 IS DISTINCT FROM alloc.e164
                AND line.revoked_at IS NULL
            )
        )
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_agent_test_evidence evidence
          WHERE evidence.subscription_id = sub.id
            AND evidence.location_id = location.id
            AND evidence.configuration_version = config.version
            AND evidence.outcome = 'VERIFIED_PASSED'
        )
      ORDER BY release_row.created_at DESC
      LIMIT 1
    ) current_release ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'confirm_forwarding' AS confirmed
      FROM admin_private.commercial_connection_events event
      WHERE current_release.release_id IS NOT NULL
        AND event.subscription_id = sub.id
        AND event.location_id = location.id
        AND event.release_id = current_release.release_id
        AND event.configuration_version = config.version
        AND event.instruction_version = instruction.version
        AND event.allocation_version = alloc.version
        AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
      ORDER BY event.id DESC
      LIMIT 1
    ) confirmation ON true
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
        'e164', CASE WHEN status = 'shared' AND number_released THEN instruction_e164 ELSE NULL END,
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
        'instruction', CASE
          WHEN status IS DISTINCT FROM 'shared' THEN NULL
          WHEN number_released AND NOT hidden_number THEN instruction_text
          WHEN guide_text THEN instruction_text
          ELSE NULL
        END,
        'instructionVersion', CASE WHEN status = 'shared' THEN instruction_version ELSE NULL END,
        'notice', CASE
          WHEN status = 'shared' THEN notice
          WHEN status = 'review' THEN 'Forwarding instructions for this location need to be checked again. Do not enable call forwarding.'
          ELSE 'Forwarding instructions are not available for this location yet. Do not enable call forwarding.'
        END,
        'connectionEvidence', CASE
          WHEN status IN ('review', 'draft') THEN 'waiting'
          WHEN status IS DISTINCT FROM 'shared' THEN 'none'
          WHEN number_released AND forwarding_confirmed THEN 'confirmed'
          WHEN number_released THEN 'released'
          WHEN guide_text THEN 'guide'
          ELSE 'waiting'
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
  'Projects forwarding instructions. The customer projection includes an answering number only when the current controlled-test release checks pass. Review and draft locations stay waiting. A published guide is shown only from the current instruction and only when that text contains no telephone number. Confirmation belongs to that same current release, configuration, instruction and allocation. The admin projection is unchanged.';

