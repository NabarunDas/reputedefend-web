-- Telloya Managed Business Number setup-to-activation journey.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261225240000 to hosted DEV.
-- Do not apply 20261225240000 to Production.
-- Additive. Does not rewrite earlier files on disk. Does not send mail,
-- charge overage, change VoIPline, Retell, Stripe, or AWS. Does not
-- manufacture commercial_agent_test_evidence, notices, or summary reads.
-- Does not mark the service live.
-- Managed Business Number connection projection uses the current dedicated
-- DID and controlled routing evidence. Standard Twilio journeys keep
-- commercial_connection_projection_standard_v1, including customer
-- forwarding and a Retell conversation test. Summary visibility and notice
-- delivery must hold for every applicable location.

BEGIN;

ALTER FUNCTION admin_private.commercial_connection_projection_v1(uuid)
  RENAME TO commercial_connection_projection_standard_v1;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_projection_standard_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_connection_projection_standard_v1(uuid) IS
  'Standard Twilio/forwarding connection projection. Managed Business Number subscriptions do not use this function.';

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_location_test_summary_visible_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_sessions session
    JOIN admin_private.telloya_managed_routing_test_bindings session_binding
      ON session_binding.session_id = session.id
    JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, p_location) binding
      ON binding.verified
     AND session_binding.assigned_e164 IS NOT DISTINCT FROM binding.assigned_e164
     AND session_binding.destination_mobile_e164 IS NOT DISTINCT FROM binding.destination_mobile_e164
     AND session_binding.agent_ref IS NOT DISTINCT FROM binding.agent_ref
     AND session_binding.configuration_version IS NOT DISTINCT FROM binding.configuration_version
     AND session_binding.agent_version IS NOT DISTINCT FROM binding.published_version
    JOIN admin_private.commercial_telephone_test_summaries summary
      ON summary.session_id = session.id
    JOIN admin_private.commercial_telephone_test_summary_reads summary_read
      ON summary_read.summary_id = summary.id
     AND summary_read.customer_id = summary.customer_id
    WHERE session.subscription_id = p_subscription
      AND session.location_id = p_location
      AND summary.location_id = p_location
      AND summary.label = 'controlled_test'
      AND session.intent = 'DIRECT_REACHABILITY'
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_location_test_summary_visible_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_location_test_notice_delivered_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_notices notice
    JOIN admin_private.telloya_managed_routing_test_bindings session_binding
      ON session_binding.session_id = notice.session_id
    JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, p_location) binding
      ON binding.verified
     AND session_binding.assigned_e164 IS NOT DISTINCT FROM binding.assigned_e164
     AND session_binding.destination_mobile_e164 IS NOT DISTINCT FROM binding.destination_mobile_e164
     AND session_binding.agent_ref IS NOT DISTINCT FROM binding.agent_ref
     AND session_binding.configuration_version IS NOT DISTINCT FROM binding.configuration_version
     AND session_binding.agent_version IS NOT DISTINCT FROM binding.published_version
    JOIN admin_private.commercial_telephone_test_summaries summary
      ON summary.id = notice.summary_id
    JOIN public.communications communication
      ON communication.id = notice.communication_id
    WHERE notice.subscription_id = p_subscription
      AND notice.location_id = p_location
      AND summary.label = 'controlled_test'
      AND communication.template_key = 'TELLOYA_TEST_SUMMARY'
      AND communication.delivery_status = 'DELIVERED'
      AND communication.commercial_subscription_id = p_subscription
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_location_test_notice_delivered_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_connection_projection_managed_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  WITH rows AS (
    SELECT
      location.id AS location_id,
      coalesce(nullif(pg_catalog.btrim(location.location_name), ''), 'Selected location') AS location_name,
      coalesce(config.version, 0) AS configuration_version,
      config.agent_ref,
      nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,receptionistName}'), '') AS receptionist_name,
      setup.destination_mobile_e164 AS destination_mobile,
      setup.assigned_number_e164 AS assigned_e164,
      provision.provider_binding_ref,
      CASE
        WHEN decision.decision = 'accepted' THEN 'accepted'
        WHEN decision.decision = 'changes_requested' THEN 'changes_requested'
        ELSE 'awaiting'
      END AS acceptance_status,
      coalesce(setup.destination_verified, false) AS destination_verified,
      admin_private.telloya_managed_routing_evidence_complete_v1(
        sub.id, location.id, config.version
      ) AS evidence_complete,
      coalesce(binding.verified, false) AS binding_verified,
      sub.state AS subscription_state,
      sub.current_period_end,
      provision.state AS provision_state,
      provision.live_at
    FROM public.commercial_subscriptions sub
    JOIN admin_private.commercial_offer_managed_number managed
      ON managed.subscription_id = sub.id
    JOIN public.product_entitlements entitlement
      ON entitlement.commercial_subscription_id = sub.id
     AND entitlement.business_id = sub.business_id
     AND entitlement.component_code = 'TELLOYA'
     AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    JOIN public.locations location
      ON location.id = entitlement.location_id
     AND location.business_id = sub.business_id
    JOIN public.service_provisions provision
      ON provision.entitlement_id = entitlement.id
     AND provision.location_id = location.id
     AND provision.business_id = sub.business_id
    LEFT JOIN admin_private.telloya_managed_number_setup setup
      ON setup.subscription_id = sub.id
    LEFT JOIN LATERAL (
      SELECT recorded_config.version, recorded_config.agent_ref
      FROM admin_private.commercial_location_configurations recorded_config
      WHERE recorded_config.subscription_id = sub.id
        AND recorded_config.location_id = location.id
      ORDER BY recorded_config.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN LATERAL (
      SELECT review.answers
      FROM admin_private.commercial_setup_preference_reviews review
      WHERE review.subscription_id = sub.id
        AND review.status = 'confirmed'
      ORDER BY review.review_version DESC
      LIMIT 1
    ) naming ON true
    LEFT JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
      sub.id, location.id, config.version
    ) decision ON true
    LEFT JOIN LATERAL admin_private.telloya_managed_routing_current_binding_v1(
      sub.id, location.id
    ) binding ON true
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'verifiedCount', count(*) FILTER (
      WHERE destination_verified
        AND evidence_complete
        AND binding_verified
        AND acceptance_status = 'accepted'
        AND assigned_e164 IS NOT NULL
    ),
    'locationCount', count(*),
    'forwardingEvidence', 'unavailable',
    'dependency', CASE
      WHEN count(*) FILTER (
        WHERE destination_verified
          AND evidence_complete
          AND binding_verified
          AND acceptance_status = 'accepted'
          AND assigned_e164 IS NOT NULL
      ) = count(*) AND count(*) > 0
        THEN 'Managed routing is verified from the current dedicated business number and controlled routing evidence. Customer call forwarding and a separate Retell conversation-test number are not used.'
      ELSE 'Managed routing is not verified from the current dedicated business number and controlled routing evidence. Customer call forwarding and a separate Retell conversation-test number are not used.'
    END,
    'locations', coalesce(jsonb_agg(jsonb_build_object(
      'locationId', location_id,
      'locationName', location_name,
      'configurationVersion', configuration_version,
      'receptionistName', receptionist_name,
      'agentRef', agent_ref,
      'businessNumber', destination_mobile,
      'allocatedNumber', assigned_e164,
      'providerBinding', provider_binding_ref,
      'acceptanceStatus', acceptance_status,
      'forwardingStatus', 'not_recorded',
      'forwardingMode', NULL,
      'instructionText', NULL,
      'verificationStatus', CASE
        WHEN destination_verified
          AND evidence_complete
          AND binding_verified
          AND acceptance_status = 'accepted'
          AND assigned_e164 IS NOT NULL THEN 'forwarding_confirmed'
        ELSE 'pending'
      END,
      'guideAcknowledged', false,
      'verificationVersion', CASE
        WHEN destination_verified AND evidence_complete AND binding_verified THEN 1
        ELSE 0
      END,
      'failureReason', NULL,
      'routingVerified', evidence_complete AND binding_verified AND destination_verified,
      'callProcessing', CASE
        WHEN evidence_complete THEN 'completed'
        ELSE 'not_recorded'
      END,
      'releaseId', NULL,
      'releaseReady', (
        subscription_state = 'ACTIVE'
        AND current_period_end > pg_catalog.now()
        AND provision_state IN ('READY_FOR_PROVIDER_VERIFICATION', 'AWAITING_CONFIRMATION')
        AND live_at IS NULL
        AND assigned_e164 IS NOT NULL
        AND acceptance_status = 'accepted'
        AND destination_verified
        AND evidence_complete
        AND binding_verified
      ),
      'releaseBlockers', (
        SELECT coalesce(jsonb_agg(code), '[]'::jsonb)
        FROM (
          SELECT 'payment'::text AS code
          WHERE subscription_state IS DISTINCT FROM 'ACTIVE'
            OR current_period_end IS NULL
            OR current_period_end <= pg_catalog.now()
          UNION ALL
          SELECT 'provision'
          WHERE provision_state NOT IN ('READY_FOR_PROVIDER_VERIFICATION', 'AWAITING_CONFIRMATION')
            OR live_at IS NOT NULL
          UNION ALL
          SELECT 'allocation'
          WHERE assigned_e164 IS NULL
          UNION ALL
          SELECT 'acceptance'
          WHERE acceptance_status IS DISTINCT FROM 'accepted'
          UNION ALL
          SELECT 'owner_binding'
          WHERE assigned_e164 IS NOT NULL
            AND (binding_verified IS DISTINCT FROM true OR evidence_complete IS DISTINCT FROM true OR destination_verified IS DISTINCT FROM true)
        ) blocker
      ),
      'telephoneTest', NULL,
      'testSummary', (
        SELECT jsonb_build_object(
          'summary', summary.summary,
          'label', summary.label,
          'customerRead', EXISTS (
            SELECT 1
            FROM admin_private.commercial_telephone_test_summary_reads summary_read
            WHERE summary_read.summary_id = summary.id
              AND summary_read.customer_id = summary.customer_id
          )
        )
        FROM admin_private.commercial_telephone_test_summaries summary
        JOIN admin_private.commercial_telephone_test_sessions session
          ON session.id = summary.session_id
        JOIN admin_private.telloya_managed_routing_test_bindings session_binding
          ON session_binding.session_id = session.id
        JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, rows.location_id) binding
          ON binding.verified
         AND session_binding.assigned_e164 IS NOT DISTINCT FROM binding.assigned_e164
         AND session_binding.destination_mobile_e164 IS NOT DISTINCT FROM binding.destination_mobile_e164
         AND session_binding.agent_ref IS NOT DISTINCT FROM binding.agent_ref
         AND session_binding.configuration_version IS NOT DISTINCT FROM binding.configuration_version
         AND session_binding.agent_version IS NOT DISTINCT FROM binding.published_version
        WHERE summary.location_id = rows.location_id
          AND summary.label = 'controlled_test'
          AND session.subscription_id = p_subscription
          AND session.location_id = rows.location_id
          AND session.intent = 'DIRECT_REACHABILITY'
          AND session.allocated_e164 IS NOT DISTINCT FROM rows.assigned_e164
          AND session.configuration_version = rows.configuration_version
        ORDER BY summary.created_at DESC
        LIMIT 1
      ),
      'directTest', (
        SELECT jsonb_build_object(
          'id', session.id,
          'status', session.status,
          'expiresAt', session.expires_at,
          'approvedCaller', session.approved_caller_e164,
          'agentVersion', session.agent_version,
          'intent', session.intent
        )
        FROM admin_private.commercial_telephone_test_sessions session
        JOIN admin_private.telloya_managed_routing_test_bindings session_binding
          ON session_binding.session_id = session.id
        JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, rows.location_id) binding
          ON binding.verified
         AND session_binding.assigned_e164 IS NOT DISTINCT FROM binding.assigned_e164
         AND session_binding.destination_mobile_e164 IS NOT DISTINCT FROM binding.destination_mobile_e164
         AND session_binding.agent_ref IS NOT DISTINCT FROM binding.agent_ref
         AND session_binding.configuration_version IS NOT DISTINCT FROM binding.configuration_version
         AND session_binding.agent_version IS NOT DISTINCT FROM binding.published_version
        WHERE session.subscription_id = p_subscription
          AND session.location_id = rows.location_id
          AND session.intent = 'DIRECT_REACHABILITY'
          AND session.allocated_e164 IS NOT DISTINCT FROM rows.assigned_e164
          AND session.configuration_version = rows.configuration_version
        ORDER BY session.created_at DESC
        LIMIT 1
      )
    ) ORDER BY location_name), '[]'::jsonb)
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'verifiedCount', 0,
    'locationCount', 0,
    'forwardingEvidence', 'unavailable',
    'dependency', 'Managed routing is not verified from the current dedicated business number and controlled routing evidence. Customer call forwarding and a separate Retell conversation-test number are not used.',
    'locations', '[]'::jsonb
  ));
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_projection_managed_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_connection_projection_managed_v1(uuid) IS
  'Managed Business Number connection projection from the current dedicated DID and controlled routing evidence. Does not require customer call forwarding or a separate Retell conversation-test number. Does not mark the service live.';

CREATE OR REPLACE FUNCTION admin_private.commercial_connection_projection_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN admin_private.commercial_connection_projection_managed_v1(p_subscription);
  END IF;
  RETURN admin_private.commercial_connection_projection_standard_v1(p_subscription);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_connection_projection_v1(uuid) IS
  'Telephone connection projection. Managed Business Number subscriptions use current provider binding and controlled routing evidence. Standard Twilio journeys keep forwarding requirements.';

CREATE OR REPLACE FUNCTION admin_private.commercial_activation_readiness_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  rewritten jsonb := '[]'::jsonb;
  item jsonb;
  managed boolean;
  ready boolean;
  evidence boolean;
  verified boolean;
  summary_visible boolean;
  notification_delivered boolean;
BEGIN
  result := admin_private.commercial_activation_readiness_standard_v1(p_subscription);
  managed := EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number offer
    WHERE offer.subscription_id = p_subscription
  );
  IF NOT managed THEN
    RETURN result;
  END IF;
  ready := admin_private.telloya_managed_connection_ready_v1(p_subscription);
  evidence := admin_private.telloya_managed_routing_location_evidence_complete_v1(p_subscription);
  verified := evidence;
  summary_visible := EXISTS (
    SELECT 1
    FROM public.onboarding_requests req
    JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
    WHERE req.commercial_subscription_id = p_subscription
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.onboarding_requests req
    JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
    WHERE req.commercial_subscription_id = p_subscription
      AND NOT admin_private.telloya_managed_location_test_summary_visible_v1(p_subscription, map.location_id)
  );
  notification_delivered := EXISTS (
    SELECT 1
    FROM public.onboarding_requests req
    JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
    WHERE req.commercial_subscription_id = p_subscription
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.onboarding_requests req
    JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
    WHERE req.commercial_subscription_id = p_subscription
      AND NOT admin_private.telloya_managed_location_test_notice_delivered_v1(p_subscription, map.location_id)
  );
  FOR item IN SELECT jsonb_array_elements(coalesce(result -> 'requirements', '[]'::jsonb))
  LOOP
    IF item ->> 'id' = 'forwarding_verified' THEN
      item := jsonb_build_object(
        'id', 'managed_connection',
        'label', 'Managed routing verification',
        'status', CASE WHEN evidence THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN evidence THEN 'Genuine controlled routing tests on the dedicated Managed Business Number are recorded. Call forwarding is not used.'
          ELSE 'Managed Business Number routing tests are outstanding. A forwarding test or a separate Retell conversation-test number is not a substitute. Live answering stays off.'
        END
      );
    ELSIF item ->> 'id' = 'safe_instruction' THEN
      item := item || jsonb_build_object(
        'status', 'met',
        'explanation', 'Managed Business Number does not use customer call-forwarding instructions.'
      );
    ELSIF item ->> 'id' = 'business_number' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN ready THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN ready THEN 'The dedicated managed business number is assigned. Callers must dial that number.'
          ELSE 'The dedicated managed business number is not yet assigned and verified.'
        END
      );
    ELSIF item ->> 'id' = 'allocation' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN verified THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN verified THEN 'The dedicated VoIPline DID is bound to this customer, location, and published receptionist. A separate Retell conversation-test number is not required.'
          ELSE 'Verify the dedicated VoIPline DID against the published receptionist. Do not allocate a separate Retell conversation-test number.'
        END
      );
    ELSIF item ->> 'id' = 'internal_qa' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN evidence THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN evidence THEN 'Controlled routing tests recorded mobile acceptance, AI fallback, caller identity, and two-way audio on the dedicated DID.'
          ELSE 'Capture genuine controlled routing tests on the dedicated DID. Do not manufacture a Retell conversation-test pass.'
        END
      );
    ELSIF item ->> 'id' = 'routing' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN evidence THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN evidence THEN 'Calls to the dedicated Managed Business Number reached this customer and location during the controlled routing tests.'
          ELSE 'Customer and location routing is not verified on the dedicated DID.'
        END
      );
    ELSIF item ->> 'id' = 'call_processing' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN evidence THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN evidence THEN 'Completed controlled calls on the dedicated DID are recorded for this location.'
          ELSE 'Call processing stays outstanding until controlled routing tests complete on the dedicated DID.'
        END
      );
    ELSIF item ->> 'id' = 'call_summary' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN summary_visible THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN summary_visible THEN 'The customer opened the labelled controlled-test summary for every applicable location on this Managed Business Number.'
          ELSE 'Every applicable location needs a labelled controlled-test summary the customer can see. A stored routing-test facet is not proof.'
        END
      );
    ELSIF item ->> 'id' = 'usage' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN evidence THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN evidence THEN 'Controlled routing tests do not consume customer mobile-routing or AI minutes.'
          ELSE 'Controlled routing tests have not been reconciled on the dedicated DID.'
        END
      );
    ELSIF item ->> 'id' = 'notification' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN notification_delivered THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN notification_delivered THEN 'The controlled-test summary notice is recorded as delivered for every applicable location. Provider acceptance is not delivery.'
          ELSE 'Every applicable location needs a delivered controlled-test summary notice. Routing-test facets are not a substitute.'
        END
      );
    END IF;
    rewritten := rewritten || jsonb_build_array(item);
  END LOOP;
  RETURN result || jsonb_build_object('requirements', rewritten);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_activation_readiness_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.customer_portal_telloya_test_summary_v1(
  p_token_hash text,
  p_reference text DEFAULT NULL,
  p_location uuid DEFAULT NULL,
  p_record boolean DEFAULT true,
  p_summary uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  sess jsonb;
  customer uuid;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_reference IS NOT NULL AND p_reference !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN pg_catalog.jsonb_build_object('label', 'controlled_test', 'summaries', '[]'::jsonb);
  END IF;
  IF p_record IS TRUE AND p_summary IS NOT NULL THEN
    INSERT INTO admin_private.commercial_telephone_test_summary_reads (summary_id, customer_id)
    SELECT summary.id, customer
    FROM admin_private.commercial_telephone_test_summaries summary
    WHERE summary.id = p_summary
      AND summary.customer_id = customer
      AND summary.label = 'controlled_test'
      AND (p_location IS NULL OR summary.location_id = p_location)
      AND (
        p_reference IS NULL
        OR EXISTS (
          SELECT 1
          FROM admin_private.commercial_telephone_test_sessions session
          JOIN public.commercial_subscriptions sub
            ON sub.id = session.subscription_id
           AND sub.customer_id = summary.customer_id
           AND sub.business_id = summary.business_id
          WHERE session.id = summary.session_id
            AND session.location_id = summary.location_id
            AND sub.public_ref = p_reference
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads prior
        WHERE prior.summary_id = summary.id AND prior.customer_id = customer
      );
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'label', 'controlled_test',
    'viewedMeans', 'loaded',
    'summaries', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'summaryId', summary.id,
        'locationId', summary.location_id,
        'createdAt', summary.created_at,
        'summary', summary.summary,
        'label', summary.label,
        'viewed', EXISTS (
          SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads prior
          WHERE prior.summary_id = summary.id AND prior.customer_id = customer
        ),
        'callerName', lead.caller_name,
        'callbackNumber', lead.callback_number,
        'serviceRequested', lead.service_requested,
        'jobLocation', lead.job_location,
        'callbackWindow', lead.callback_window
      ) ORDER BY summary.created_at)
      FROM admin_private.commercial_telephone_test_summaries summary
      LEFT JOIN public.telloya_voice_leads lead
        ON lead.id = summary.lead_id
       AND lead.business_id = summary.business_id
       AND lead.location_id = summary.location_id
      WHERE summary.customer_id = customer
        AND summary.label = 'controlled_test'
        AND (p_location IS NULL OR summary.location_id = p_location)
        AND (
          p_reference IS NULL
          OR EXISTS (
            SELECT 1
            FROM admin_private.commercial_telephone_test_sessions session
            JOIN public.commercial_subscriptions sub
              ON sub.id = session.subscription_id
             AND sub.customer_id = summary.customer_id
             AND sub.business_id = summary.business_id
            WHERE session.id = summary.session_id
              AND session.location_id = summary.location_id
              AND sub.public_ref = p_reference
          )
        )
    ), '[]'::jsonb)
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.customer_portal_telloya_test_summary_v1(text, text, uuid, boolean, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_test_summary_v1(text, text, uuid, boolean, uuid)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_telloya_test_summary_v1(text, text, uuid, boolean, uuid) IS
  'Returns labelled controlled-test summaries for the signed-in customer, including Managed Business Number locations. A read is stored only for the summary id on screen, and only when that summary belongs to this customer. viewed means that page loaded that summary, not that the customer approved it. Another summary at the same location is not marked. Operational call history is not returned.';

COMMIT;
