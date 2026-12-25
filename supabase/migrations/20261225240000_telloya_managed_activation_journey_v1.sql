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
-- forwarding and a Retell conversation test. Portal and Admin notice
-- preview share the current managed-routing test summary. Stale summaries
-- after a DID, destination, receptionist agent, published version, or
-- configuration change are not shown or queued. Summary visibility and
-- notice delivery must hold for every applicable entitled location.

BEGIN;

ALTER FUNCTION admin_private.commercial_connection_projection_v1(uuid)
  RENAME TO commercial_connection_projection_standard_v1;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_projection_standard_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_connection_projection_standard_v1(uuid) IS
  'Standard Twilio/forwarding connection projection. Managed Business Number subscriptions do not use this function.';

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_current_test_summary_id_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT summary.id
  FROM admin_private.commercial_telephone_test_summaries summary
  JOIN admin_private.commercial_telephone_test_sessions session
    ON session.id = summary.session_id
  JOIN admin_private.telloya_managed_routing_test_bindings session_binding
    ON session_binding.session_id = session.id
  JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, p_location) binding
    ON binding.verified
   AND session_binding.assigned_e164 IS NOT DISTINCT FROM binding.assigned_e164
   AND session_binding.destination_mobile_e164 IS NOT DISTINCT FROM binding.destination_mobile_e164
   AND session_binding.agent_ref IS NOT DISTINCT FROM binding.agent_ref
   AND session_binding.configuration_version IS NOT DISTINCT FROM binding.configuration_version
   AND session_binding.agent_version IS NOT DISTINCT FROM binding.published_version
  WHERE session.subscription_id = p_subscription
    AND session.location_id = p_location
    AND summary.location_id = p_location
    AND summary.label = 'controlled_test'
    AND session.intent = 'DIRECT_REACHABILITY'
    AND session.allocated_e164 IS NOT DISTINCT FROM binding.assigned_e164
    AND session.configuration_version = binding.configuration_version
  ORDER BY summary.created_at DESC
  LIMIT 1;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_current_test_summary_id_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_managed_current_test_summary_id_v1(uuid, uuid) IS
  'Current labelled controlled-test summary for a Managed Business Number location. Matches the current dedicated DID, destination, receptionist agent, published version, and configuration. Historical summaries after those values change are not current.';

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
    FROM admin_private.commercial_telephone_test_summaries summary
    JOIN admin_private.commercial_telephone_test_summary_reads summary_read
      ON summary_read.summary_id = summary.id
     AND summary_read.customer_id = summary.customer_id
    WHERE summary.id = admin_private.telloya_managed_current_test_summary_id_v1(p_subscription, p_location)
      AND summary.location_id = p_location
      AND summary.label = 'controlled_test'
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
    JOIN admin_private.commercial_telephone_test_summaries summary
      ON summary.id = notice.summary_id
    JOIN public.communications communication
      ON communication.id = notice.communication_id
    WHERE notice.subscription_id = p_subscription
      AND notice.location_id = p_location
      AND notice.summary_id = admin_private.telloya_managed_current_test_summary_id_v1(p_subscription, p_location)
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
        WHERE summary.id = admin_private.telloya_managed_current_test_summary_id_v1(p_subscription, rows.location_id)
          AND summary.location_id = rows.location_id
          AND summary.label = 'controlled_test'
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
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = p_subscription
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = p_subscription
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      AND NOT admin_private.telloya_managed_location_test_summary_visible_v1(p_subscription, entitlement.location_id)
  );
  notification_delivered := EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = p_subscription
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = p_subscription
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      AND NOT admin_private.telloya_managed_location_test_notice_delivered_v1(p_subscription, entitlement.location_id)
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
      AND (
        NOT EXISTS (
          SELECT 1
          FROM admin_private.commercial_telephone_test_sessions session
          JOIN admin_private.commercial_offer_managed_number managed
            ON managed.subscription_id = session.subscription_id
          WHERE session.id = summary.session_id
        )
        OR EXISTS (
          SELECT 1
          FROM admin_private.commercial_telephone_test_sessions session
          WHERE session.id = summary.session_id
            AND summary.id = admin_private.telloya_managed_current_test_summary_id_v1(
              session.subscription_id, summary.location_id
            )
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
        AND (
          NOT EXISTS (
            SELECT 1
            FROM admin_private.commercial_telephone_test_sessions session
            JOIN admin_private.commercial_offer_managed_number managed
              ON managed.subscription_id = session.subscription_id
            WHERE session.id = summary.session_id
          )
          OR EXISTS (
            SELECT 1
            FROM admin_private.commercial_telephone_test_sessions session
            WHERE session.id = summary.session_id
              AND summary.id = admin_private.telloya_managed_current_test_summary_id_v1(
                session.subscription_id, summary.location_id
              )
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
  'Returns labelled controlled-test summaries for the signed-in customer. Managed Business Number locations receive only the current dedicated-DID summary that Admin notice preview uses. A read is stored only for the summary id on screen, and only when that summary belongs to this customer and is current. viewed means that page loaded that summary, not that the customer approved it. Another summary at the same location is not marked. Operational call history is not returned.';

CREATE OR REPLACE FUNCTION public.admin_commercial_prepare_test_notice_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_payload jsonb DEFAULT NULL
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
  template_status text;
  template_version integer;
  template_subject text;
  summary_row admin_private.commercial_telephone_test_summaries;
  chosen_location uuid;
  chosen_summary uuid;
  customer_origin text;
  public_ref text;
  record_link text;
  body_html text;
  body_text text;
  recipient text;
  existing public.communications;
  queued public.communications;
  event_key text;
  outcome jsonb;
  session_intent text;
  lead_status text;
  lead_finalised boolean;
  lead_duration integer;
  lead_error boolean;
  rendered_html text;
  rendered_text text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  SELECT template.status, template.version, template.subject_template
    INTO template_status, template_version, template_subject
  FROM admin_private.communication_templates template
  WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
    AND template.status = 'APPROVED'
  ORDER BY template.version DESC
  LIMIT 1;
  IF template_status IS DISTINCT FROM 'APPROVED' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'skipped_draft_template',
      'queued', false,
      'delivered', false,
      'live', false,
      'templateVersion', (
        SELECT max(template.version)
        FROM admin_private.communication_templates template
        WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
      )
    );
  END IF;
  IF coalesce(p_payload ->> 'authorizeTestDelivery', '') IS DISTINCT FROM 'true' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'authorization_required',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'reauth_required', 'queued', false, 'delivered', false, 'live', false);
  END IF;
  IF (p_payload ->> 'summaryId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR coalesce(p_payload ->> 'customerOrigin', '') !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'queued', false, 'delivered', false, 'live', false);
  END IF;
  chosen_summary := (p_payload ->> 'summaryId')::uuid;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  customer_origin := p_payload ->> 'customerOrigin';
  SELECT summary.* INTO summary_row
  FROM admin_private.commercial_telephone_test_summaries summary
  JOIN admin_private.commercial_telephone_test_summary_reads summary_read
    ON summary_read.summary_id = summary.id
   AND summary_read.customer_id = summary.customer_id
  JOIN admin_private.commercial_telephone_test_sessions session
    ON session.id = summary.session_id
  JOIN public.commercial_subscriptions sub
    ON sub.id = session.subscription_id
   AND sub.customer_id = summary.customer_id
   AND sub.business_id = summary.business_id
  WHERE summary.id = chosen_summary
    AND summary.location_id = chosen_location
    AND session.subscription_id = p_subscription
    AND session.location_id = chosen_location
    AND session.customer_id = summary.customer_id
    AND session.business_id = summary.business_id
    AND summary.label = 'controlled_test'
    AND sub.public_ref ~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$'
  LIMIT 1;
  IF summary_row.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'summary_not_read',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) AND admin_private.telloya_managed_current_test_summary_id_v1(p_subscription, chosen_location)
       IS DISTINCT FROM chosen_summary
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'stale_summary',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  SELECT admin_private.normalize_email_v1(customer.email) INTO recipient
  FROM public.customers customer
  WHERE customer.id = summary_row.customer_id;
  IF recipient IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.customer_contact_verifications verification
    WHERE verification.customer_id = summary_row.customer_id
      AND verification.channel = 'email'
      AND admin_private.normalize_email_v1(verification.verified_value) = recipient
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'recipient_unverified',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  SELECT sub.public_ref INTO public_ref
  FROM public.commercial_subscriptions sub
  WHERE sub.id = p_subscription;
  record_link := customer_origin || '/portal/onboarding/setup/' || public_ref || '/connection';
  IF template_version = 1 THEN
    body_html := '<p>' || admin_private.escape_html_v1(summary_row.summary) || '</p><p><a href="'
      || admin_private.escape_html_v1(record_link) || '">Open the controlled test record</a></p>';
    body_text := summary_row.summary || pg_catalog.chr(10) || record_link;
  ELSE
    SELECT session.intent, lead.call_status, lead.finalised, lead.duration_seconds, lead.provider_error
      INTO session_intent, lead_status, lead_finalised, lead_duration, lead_error
    FROM admin_private.commercial_telephone_test_sessions session
    JOIN public.telloya_voice_leads lead
      ON lead.id = summary_row.lead_id
     AND lead.business_id = summary_row.business_id
     AND lead.location_id = summary_row.location_id
    WHERE session.id = summary_row.session_id;
    IF session_intent IS DISTINCT FROM 'DIRECT_REACHABILITY'
      OR lead_status IS DISTINCT FROM 'completed'
      OR lead_finalised IS DISTINCT FROM true
      OR coalesce(lead_duration, 0) <= 0
      OR lead_error IS DISTINCT FROM false
      OR template_subject IS DISTINCT FROM 'Your Telloya receptionist test was successful'
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'not_successful_direct_test',
        'queued', false, 'delivered', false, 'live', false
      );
    END IF;
    rendered_html := p_payload ->> 'renderedHtml';
    rendered_text := p_payload ->> 'renderedText';
    IF rendered_html IS NULL
      OR rendered_text IS NULL
      OR NOT admin_private.telloya_test_notice_html_ok_v1(rendered_html, rendered_text, record_link, summary_row.summary)
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'render_rejected',
        'queued', false, 'delivered', false, 'live', false
      );
    END IF;
    body_html := rendered_html;
    body_text := rendered_text;
  END IF;
  IF coalesce(p_payload ->> 'contentFingerprint', '') !~ '^[0-9a-f]{64}$'
    OR coalesce(p_payload ->> 'templateVersion', '') !~ '^[0-9]+$'
    OR (p_payload ->> 'templateVersion')::integer IS DISTINCT FROM template_version
    OR admin_private.telloya_test_notice_fingerprint_v1(
      template_version, summary_row.id, chosen_location, p_subscription, recipient, body_html, body_text
    ) IS DISTINCT FROM (p_payload ->> 'contentFingerprint')
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'preview_stale',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'prepare_test_notice',
    'subscription', p_subscription,
    'summary', summary_row.id,
    'location', chosen_location,
    'origin', customer_origin,
    'templateVersion', template_version,
    'contentFingerprint', p_payload ->> 'contentFingerprint',
    'authorizeTestDelivery', true
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  SELECT communication.* INTO existing
  FROM public.communications communication
  JOIN admin_private.commercial_telephone_test_notices notice
    ON notice.communication_id = communication.id
  WHERE notice.summary_id = summary_row.id
    AND notice.location_id = chosen_location
    AND notice.subscription_id = p_subscription
    AND notice.customer_id = summary_row.customer_id
    AND communication.template_key = 'TELLOYA_TEST_SUMMARY'
  LIMIT 1;
  IF existing.id IS NOT NULL THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'replay',
      'communicationId', existing.id,
      'deliveryStatus', existing.delivery_status,
      'queued', true,
      'delivered', existing.delivery_status = 'DELIVERED',
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO public.communications(
    case_id, customer_id, business_id, commercial_subscription_id,
    channel, communication_type, direction, recipient, subject, body_text, body_html,
    status, lifecycle, delivery_status, template_key, template_version,
    author_id, queued_at, sender_address, reply_to_address,
    content_version, record_version, content_locked, link_key_version
  ) VALUES (
    NULL, summary_row.customer_id, summary_row.business_id, p_subscription,
    'EMAIL', 'TELLOYA_TEST_SUMMARY', 'OUTBOUND', recipient,
    template_subject, body_text, body_html,
    'PENDING', 'QUEUED', 'NONE', 'TELLOYA_TEST_SUMMARY', template_version,
    NULL, pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
    1, 1, true, 1
  ) RETURNING * INTO queued;
  INSERT INTO admin_private.commercial_telephone_test_notices(
    summary_id, communication_id, session_id, location_id, subscription_id, customer_id
  ) VALUES (
    summary_row.id, queued.id, summary_row.session_id, chosen_location, p_subscription, summary_row.customer_id
  );
  event_key := 'send-email:' || queued.id::text || ':v' || queued.content_version::text;
  PERFORM admin_private.enqueue_outbox_v1(
    event_key, 'SEND_EMAIL', 'communication', queued.id,
    pg_catalog.jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
  );
  PERFORM admin_private.append_delivery_event_v1(
    queued.id, 'QUEUED', 'Controlled test summary queued. Queued is not delivered and this template is not claimed for sending.'
  );
  outcome := pg_catalog.jsonb_build_object(
    'status', 'queued',
    'communicationId', queued.id,
    'deliveryStatus', 'NONE',
    'templateVersion', template_version,
    'queued', true,
    'delivered', false,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.admin_commercial_preview_test_notice_v1(
  p_token text,
  p_subscription uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  summary_row admin_private.commercial_telephone_test_summaries;
  chosen_location uuid;
  chosen_summary uuid;
  customer_origin text;
  public_ref text;
  record_link text;
  recipient text;
  customer_name text;
  receptionist_name text;
  template_status text;
  template_version integer;
  template_subject text;
  session_intent text;
  caller_name text;
  callback_number text;
  service_requested text;
  job_location text;
  callback_window text;
  lead_status text;
  lead_finalised boolean;
  lead_duration integer;
  lead_error boolean;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR coalesce(p_payload ->> 'customerOrigin', '') !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
    OR (
      nullif(p_payload ->> 'summaryId', '') IS NOT NULL
      AND (p_payload ->> 'summaryId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    )
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'queued', false, 'delivered', false);
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    chosen_summary := admin_private.telloya_managed_current_test_summary_id_v1(p_subscription, chosen_location);
    IF nullif(p_payload ->> 'summaryId', '') IS NOT NULL
      AND (p_payload ->> 'summaryId')::uuid IS DISTINCT FROM chosen_summary
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'stale_summary',
        'queued', false, 'delivered', false
      );
    END IF;
  ELSIF nullif(p_payload ->> 'summaryId', '') IS NULL THEN
    SELECT summary.id INTO chosen_summary
    FROM admin_private.commercial_telephone_test_summaries summary
    JOIN admin_private.commercial_telephone_test_sessions session
      ON session.id = summary.session_id
    WHERE session.subscription_id = p_subscription
      AND summary.location_id = chosen_location
      AND summary.label = 'controlled_test'
    ORDER BY summary.created_at DESC
    LIMIT 1;
  ELSE
    chosen_summary := (p_payload ->> 'summaryId')::uuid;
  END IF;
  customer_origin := p_payload ->> 'customerOrigin';
  SELECT summary.* INTO summary_row
  FROM admin_private.commercial_telephone_test_summaries summary
  JOIN admin_private.commercial_telephone_test_sessions session
    ON session.id = summary.session_id
  JOIN public.commercial_subscriptions sub
    ON sub.id = session.subscription_id
   AND sub.customer_id = summary.customer_id
   AND sub.business_id = summary.business_id
  WHERE summary.id = chosen_summary
    AND summary.location_id = chosen_location
    AND session.subscription_id = p_subscription
    AND summary.label = 'controlled_test'
  LIMIT 1;
  IF summary_row.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'summary_missing', 'queued', false, 'delivered', false);
  END IF;
  SELECT customer.full_name, admin_private.normalize_email_v1(customer.email)
    INTO customer_name, recipient
  FROM public.customers customer
  WHERE customer.id = summary_row.customer_id;
  SELECT coalesce(
    nullif(pg_catalog.btrim(review.answers #>> '{receptionist,receptionistName}'), ''),
    business.display_name
  )
    INTO receptionist_name
  FROM public.businesses business
  LEFT JOIN admin_private.commercial_setup_preference_reviews review
    ON review.subscription_id = p_subscription
   AND review.status = 'confirmed'
  WHERE business.id = summary_row.business_id
  ORDER BY review.review_version DESC NULLS LAST
  LIMIT 1;
  SELECT session.intent, voice.caller_name, voice.callback_number, voice.service_requested,
         voice.job_location, voice.callback_window, voice.call_status, voice.finalised,
         voice.duration_seconds, voice.provider_error
    INTO session_intent, caller_name, callback_number, service_requested,
         job_location, callback_window, lead_status, lead_finalised,
         lead_duration, lead_error
  FROM admin_private.commercial_telephone_test_sessions session
  JOIN public.telloya_voice_leads voice
    ON voice.id = summary_row.lead_id
   AND voice.business_id = summary_row.business_id
   AND voice.location_id = summary_row.location_id
  WHERE session.id = summary_row.session_id;
  SELECT template.status, template.version, template.subject_template
    INTO template_status, template_version, template_subject
  FROM admin_private.communication_templates template
  WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
    AND (
      template.status = 'APPROVED'
      OR NOT EXISTS (
        SELECT 1 FROM admin_private.communication_templates approved
        WHERE approved.template_key = 'TELLOYA_TEST_SUMMARY'
          AND approved.status = 'APPROVED'
      )
    )
  ORDER BY template.version DESC
  LIMIT 1;
  SELECT sub.public_ref INTO public_ref
  FROM public.commercial_subscriptions sub
  WHERE sub.id = p_subscription;
  record_link := customer_origin || '/portal/onboarding/setup/' || public_ref || '/connection';
  RETURN pg_catalog.jsonb_build_object(
    'status', 'ready',
    'summaryId', summary_row.id,
    'queued', false,
    'delivered', false,
    'live', false,
    'templateStatus', template_status,
    'templateVersion', template_version,
    'newerDraftVersion', (
      SELECT max(draft.version)
      FROM admin_private.communication_templates draft
      WHERE draft.template_key = 'TELLOYA_TEST_SUMMARY'
        AND draft.status = 'DRAFT'
        AND draft.version > template_version
    ),
    'subject', template_subject,
    'recipient', recipient,
    'customerName', customer_name,
    'receptionistName', receptionist_name,
    'summary', summary_row.summary,
    'callerName', caller_name,
    'callbackNumber', callback_number,
    'serviceRequested', service_requested,
    'jobLocation', job_location,
    'callbackWindow', callback_window,
    'link', record_link,
    'locationId', summary_row.location_id,
    'subscriptionId', p_subscription,
    'recipientAllowlisted', recipient IS NOT NULL AND EXISTS (
      SELECT 1
      FROM public.customer_contact_verifications verification
      WHERE verification.customer_id = summary_row.customer_id
        AND verification.channel = 'email'
        AND admin_private.normalize_email_v1(verification.verified_value) = recipient
    ),
    'dispatchReady', NOT EXISTS (
      SELECT 1 FROM admin_private.dev_mail_emergency_pause pause WHERE pause.id = 1
    ),
    'successfulDirect', session_intent = 'DIRECT_REACHABILITY'
      AND lead_status = 'completed'
      AND lead_finalised
      AND coalesce(lead_duration, 0) > 0
      AND lead_error IS FALSE,
    'customerRead', EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads summary_read
      WHERE summary_read.summary_id = summary_row.id
        AND summary_read.customer_id = summary_row.customer_id
    ),
    'noticeStatus', (
      SELECT communication.delivery_status
      FROM admin_private.commercial_telephone_test_notices notice
      JOIN public.communications communication ON communication.id = notice.communication_id
      WHERE notice.summary_id = summary_row.id
      LIMIT 1
    )
  );
END;
$fn$;

COMMIT;
