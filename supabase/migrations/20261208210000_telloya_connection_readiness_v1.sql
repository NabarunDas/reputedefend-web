-- Source-only. Do not apply 20261208210000 to hosted DEV or Production.
-- Do not replay 20261208180000. Clean DEV already has 148 migrations ending at 20261208180000.
-- Telephone connection verification and activation readiness follow customer acceptance.
-- Customer forwarding confirmation is not technical verification.
-- Provider records do not prove a call to the customer's own number was forwarded
-- to the allocated answering number, so a passed verification cannot be recorded.
-- A recorded provider binding is not verified customer or location routing.
-- Call processing is met only when every applicable location has its own current,
-- correctly routed completed call. A stored summary is not customer-visible proof.
-- Privacy and operational readiness stay outstanding. The live-activation
-- constraint is a safety gate, not that proof.
-- A failed connection can cite only the controlled test call for the current
-- configuration. An unrelated, historical, or cross-tenant call is not attached.
-- Live activation stays closed by service_provisions_live_closed. This file does
-- not set LIVE, place a call, buy a number, change a customer's telephone settings,
-- approve SETUP_RECEPTIONIST_REVIEW, or send email.

CREATE TABLE admin_private.commercial_connection_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  status text NOT NULL CHECK (status IN ('pending', 'forwarding_confirmed', 'failed')),
  forwarding_confirmed_at timestamptz,
  failure_reason text CHECK (failure_reason IS NULL OR failure_reason IN ('incorrect_routing', 'call_not_completed')),
  provider_call_ref text CHECK (provider_call_ref IS NULL OR provider_call_ref ~ '^[A-Za-z0-9_-]{1,128}$'),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_connection_verifications_version_key
    UNIQUE (subscription_id, location_id, configuration_version),
  CONSTRAINT commercial_connection_verifications_shape CHECK (
    (status = 'pending' AND forwarding_confirmed_at IS NULL AND failure_reason IS NULL AND provider_call_ref IS NULL)
    OR (status = 'forwarding_confirmed' AND forwarding_confirmed_at IS NOT NULL AND failure_reason IS NULL AND provider_call_ref IS NULL)
    OR (status = 'failed' AND failure_reason IS NOT NULL AND provider_call_ref IS NOT NULL)
  )
);

CREATE TABLE admin_private.commercial_connection_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subscription_id uuid NOT NULL,
  location_id uuid,
  actor_id uuid,
  request_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN (
    'confirm_forwarding', 'record_failed_connection', 'activation_closed'
  )),
  CONSTRAINT commercial_connection_events_location CHECK (
    (operation = 'activation_closed' AND location_id IS NULL)
    OR (operation <> 'activation_closed' AND location_id IS NOT NULL)
  ),
  configuration_version integer CHECK (configuration_version IS NULL OR configuration_version >= 1),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.commercial_connection_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_connection_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_connection_verifications FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_connection_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE admin_private.commercial_connection_events_id_seq FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_connection_events_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.commercial_connection_events
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

COMMENT ON TABLE admin_private.commercial_connection_verifications IS
  'Per-location telephone connection record for the current published configuration. forwarding_confirmed means the customer says forwarding is configured. It is not a passed technical verification, and this table cannot store a passed outcome.';

CREATE FUNCTION admin_private.connection_forwarding_dependency_v1()
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'Provider call records can show a completed call on the allocated answering number. They do not record that the call was placed to the customer''s own business number and forwarded there. Verification stays pending until that forwarding evidence exists. This does not place a chargeable call or change the customer''s telephone settings.'
$$;

REVOKE ALL ON FUNCTION admin_private.connection_forwarding_dependency_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.connection_call_evidence_v1(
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

  -- Readiness looks at this location only. A call for the business, another
  -- location, or a configuration that has since been replaced does not count.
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
    IF lead.id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.telloya_voice_event_receipts receipt
        WHERE receipt.environment = lead.environment
          AND receipt.provider_call_ref = lead.provider_call_ref
          AND receipt.event_type = 'call_ended'
          AND receipt.processing_status = 'accepted'
      ) INTO receipt_ok;
    END IF;
    routed := lead.id IS NOT NULL;
    completed := routed AND lead.call_status = 'completed' AND lead.finalised AND receipt_ok;
    RETURN jsonb_build_object(
      'recorded', routed,
      'routingMatches', routed,
      'completed', completed,
      'summaryStored', routed AND char_length(lead.summary) > 0,
      'customerSummaryVerified', false,
      'forwardingProven', false,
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

  -- A typed call id is evidence only when it is the call bound to the current
  -- configuration's controlled test for this customer and location.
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
  SELECT EXISTS (
    SELECT 1
    FROM public.telloya_voice_event_receipts receipt
    WHERE receipt.environment = alloc_environment
      AND receipt.provider_call_ref = v_call
      AND receipt.event_type = 'call_ended'
      AND receipt.processing_status = 'accepted'
  ) INTO receipt_ok;
  routed := lead.location_id = p_location AND binding_ok AND lead.environment = alloc_environment;
  completed := routed AND lead.call_status = 'completed' AND lead.finalised AND receipt_ok;
  RETURN jsonb_build_object(
    'recorded', true,
    'routingMatches', routed,
    'completed', completed,
    'summaryStored', char_length(lead.summary) > 0,
    'customerSummaryVerified', false,
    'forwardingProven', false,
    'correlated', true,
    'unrelated', false,
    'stale', false,
    'crossTenant', false,
    'dependency', admin_private.connection_forwarding_dependency_v1()
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.connection_call_evidence_v1(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_receptionist_review_projection_v1(p_subscription uuid)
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
      config.version AS configuration_version,
      config.agent_ref,
      nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,receptionistName}'), '') AS receptionist_name,
      CASE
        WHEN evidence.outcome = 'VERIFIED_PASSED' AND evidence.configuration_version = config.version THEN 'passed'
        ELSE 'needed'
      END AS internal_qa,
      coalesce(demo.status, 'not_arranged') AS demonstration_status,
      demo.arranged_for,
      demo.completed_at,
      demo.staff_note,
      coalesce(demo.record_version, 0) AS demonstration_version,
      CASE
        WHEN decision.decision = 'accepted' THEN 'accepted'
        WHEN decision.decision = 'changes_requested' THEN 'changes_requested'
        ELSE 'awaiting'
      END AS acceptance_status,
      decision.comment AS acceptance_comment,
      provision.record_version AS provision_version,
      provision.state AS provision_state,
      provision.customer_confirmed_at
    FROM public.commercial_subscriptions sub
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
    LEFT JOIN LATERAL (
      SELECT recorded.version, recorded.agent_ref
      FROM admin_private.commercial_location_configurations recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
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
    LEFT JOIN LATERAL (
      SELECT recorded.outcome, recorded.configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) evidence ON true
    LEFT JOIN admin_private.commercial_receptionist_demonstrations demo
      ON demo.subscription_id = sub.id
     AND demo.location_id = location.id
     AND demo.configuration_version = config.version
    LEFT JOIN admin_private.commercial_receptionist_acceptances decision
      ON decision.subscription_id = sub.id
     AND decision.location_id = location.id
     AND decision.configuration_version = config.version
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'acceptedCount', count(*) FILTER (WHERE acceptance_status = 'accepted' AND internal_qa = 'passed'),
    'changesCount', count(*) FILTER (WHERE acceptance_status = 'changes_requested'),
    'awaitingCount', count(*) FILTER (WHERE acceptance_status = 'awaiting' AND internal_qa = 'passed'),
    'locationCount', count(*),
    'readyForTelephoneVerification',
      count(*) > 0
      AND count(*) FILTER (
        WHERE acceptance_status = 'accepted'
          AND internal_qa = 'passed'
          AND customer_confirmed_at IS NOT NULL
          AND provision_state = 'READY_FOR_PROVIDER_VERIFICATION'
      ) = count(*),
    'locations', coalesce(jsonb_agg(jsonb_build_object(
      'locationId', location_id,
      'locationName', location_name,
      'configurationVersion', coalesce(configuration_version, 0),
      'agentRef', agent_ref,
      'receptionistName', receptionist_name,
      'internalQa', internal_qa,
      'demonstrationStatus', demonstration_status,
      'arrangedFor', arranged_for,
      'completedAt', completed_at,
      'staffNote', staff_note,
      'demonstrationVersion', demonstration_version,
      'acceptanceStatus', acceptance_status,
      'acceptanceComment', acceptance_comment,
      'provisionVersion', provision_version,
      'provisionState', provision_state
    ) ORDER BY location_name), '[]'::jsonb)
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'acceptedCount', 0,
    'changesCount', 0,
    'awaitingCount', 0,
    'locationCount', 0,
    'readyForTelephoneVerification', false,
    'locations', '[]'::jsonb
  ));
END;
$$;

CREATE FUNCTION admin_private.commercial_connection_projection_v1(p_subscription uuid)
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
      instruction.customer_telephone,
      instruction.e164 AS allocated_number,
      instruction.forwarding_mode,
      instruction.instruction_text,
      CASE
        WHEN instruction.status = 'SHARED' THEN 'shared'
        WHEN instruction.status = 'DRAFT' THEN 'draft'
        ELSE 'not_recorded'
      END AS forwarding_status,
      provision.provider_binding_ref,
      CASE
        WHEN decision.decision = 'accepted' THEN 'accepted'
        WHEN decision.decision = 'changes_requested' THEN 'changes_requested'
        ELSE 'awaiting'
      END AS acceptance_status,
      coalesce(recorded.status, 'pending') AS verification_status,
      coalesce(recorded.record_version, 0) AS verification_version,
      recorded.failure_reason,
      admin_private.connection_call_evidence_v1(sub.id, location.id, NULL) AS evidence
    FROM public.commercial_subscriptions sub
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
    LEFT JOIN LATERAL (
      SELECT recorded_instruction.customer_telephone, recorded_instruction.e164, recorded_instruction.forwarding_mode,
             recorded_instruction.instruction_text, recorded_instruction.status
      FROM admin_private.commercial_forwarding_instructions recorded_instruction
      WHERE recorded_instruction.subscription_id = sub.id
        AND recorded_instruction.location_id = location.id
      ORDER BY recorded_instruction.version DESC
      LIMIT 1
    ) instruction ON true
    LEFT JOIN admin_private.commercial_receptionist_acceptances decision
      ON decision.subscription_id = sub.id
     AND decision.location_id = location.id
     AND decision.configuration_version = config.version
    LEFT JOIN admin_private.commercial_connection_verifications recorded
      ON recorded.subscription_id = sub.id
     AND recorded.location_id = location.id
     AND recorded.configuration_version = config.version
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'verifiedCount', 0,
    'locationCount', count(*),
    'forwardingEvidence', 'unavailable',
    'dependency', admin_private.connection_forwarding_dependency_v1(),
    'locations', coalesce(jsonb_agg(jsonb_build_object(
      'locationId', location_id,
      'locationName', location_name,
      'configurationVersion', configuration_version,
      'receptionistName', receptionist_name,
      'agentRef', agent_ref,
      'businessNumber', customer_telephone,
      'allocatedNumber', allocated_number,
      'providerBinding', provider_binding_ref,
      'acceptanceStatus', acceptance_status,
      'forwardingStatus', forwarding_status,
      'forwardingMode', forwarding_mode,
      'instructionText', instruction_text,
      'verificationStatus', verification_status,
      'verificationVersion', verification_version,
      'failureReason', failure_reason,
      'routingVerified', coalesce((evidence ->> 'routingMatches')::boolean, false),
      'callProcessing', CASE
        WHEN coalesce((evidence ->> 'completed')::boolean, false) THEN 'completed'
        WHEN coalesce((evidence ->> 'routingMatches')::boolean, false) THEN 'recorded'
        ELSE 'not_recorded'
      END
    ) ORDER BY location_name), '[]'::jsonb)
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'verifiedCount', 0,
    'locationCount', 0,
    'forwardingEvidence', 'unavailable',
    'dependency', admin_private.connection_forwarding_dependency_v1(),
    'locations', '[]'::jsonb
  ));
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.commercial_activation_readiness_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  handover jsonb;
  connection jsonb;
  notification text;
  processing_met boolean;
  routing_met boolean;
  binding_recorded boolean;
BEGIN
  handover := admin_private.commercial_setup_handover_v1(p_subscription);
  connection := admin_private.commercial_connection_projection_v1(p_subscription);
  SELECT CASE
    WHEN bool_or(outbox.delivery_status = 'pending') THEN 'pending'
    WHEN bool_or(outbox.delivery_status = 'failed') THEN 'failed'
    WHEN bool_or(outbox.delivery_status = 'skipped') THEN 'skipped'
    ELSE 'not_recorded'
  END
  INTO notification
  FROM public.telloya_voice_notification_outbox outbox
  JOIN public.telloya_voice_leads lead ON lead.id = outbox.lead_id
  JOIN public.commercial_subscriptions sub ON sub.id = p_subscription
  WHERE lead.business_id = sub.business_id;
  processing_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'callProcessing' IS DISTINCT FROM 'completed'
    );
  routing_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE coalesce((location ->> 'routingVerified')::boolean, false) IS DISTINCT FROM true
    );
  binding_recorded := EXISTS (
    SELECT 1
    FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
    WHERE coalesce(location ->> 'providerBinding', '') <> ''
  );
  RETURN jsonb_build_object(
    'activationPermitted', false,
    'blocker', 'live_activation_closed',
    'requirements', jsonb_build_array(
      jsonb_build_object('id', 'payment', 'label', 'Valid payment', 'status', CASE WHEN handover ->> 'financialStatus' = 'verified' THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN handover ->> 'financialStatus' = 'verified' THEN 'The current settlement is verified.' ELSE 'Payment for this subscription is not verified.' END),
      jsonb_build_object('id', 'entitlement', 'label', 'Telloya entitlement', 'status', CASE WHEN coalesce((connection ->> 'locationCount')::integer, 0) > 0 THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN coalesce((connection ->> 'locationCount')::integer, 0) > 0 THEN 'An open Telloya entitlement is recorded.' ELSE 'No open Telloya entitlement is recorded.' END),
      jsonb_build_object('id', 'preferences', 'label', 'Customer business preferences', 'status', CASE WHEN coalesce((handover -> 'preferenceProgress' ->> 'locationCount')::integer, 0) > 0 AND (handover -> 'preferenceProgress' ->> 'confirmedCount') = (handover -> 'preferenceProgress' ->> 'locationCount') THEN 'met' ELSE 'outstanding' END, 'explanation', 'Preferences must be confirmed for every selected location.'),
      jsonb_build_object('id', 'configuration', 'label', 'Published receptionist configuration', 'status', CASE WHEN coalesce((handover -> 'configurationProgress' ->> 'recordedCount')::integer, 0) > 0 AND (handover -> 'configurationProgress' ->> 'recordedCount') = (handover -> 'configurationProgress' ->> 'locationCount') THEN 'met' ELSE 'outstanding' END, 'explanation', 'A published configuration is required for every location.'),
      jsonb_build_object('id', 'allocation', 'label', 'Telephone allocation', 'status', CASE WHEN coalesce((handover -> 'allocationProgress' ->> 'recordedCount')::integer, 0) > 0 AND (handover -> 'allocationProgress' ->> 'recordedCount') = (handover -> 'allocationProgress' ->> 'locationCount') THEN 'met' ELSE 'outstanding' END, 'explanation', 'The allocated answering number stays the number already recorded.'),
      jsonb_build_object('id', 'internal_qa', 'label', 'Current internal test', 'status', CASE WHEN coalesce((handover -> 'testProgress' ->> 'passedCount')::integer, 0) > 0 AND (handover -> 'testProgress' ->> 'passedCount') = (handover -> 'testProgress' ->> 'locationCount') THEN 'met' ELSE 'outstanding' END, 'explanation', 'The published configuration needs its own passed internal test.'),
      jsonb_build_object('id', 'acceptance', 'label', 'Customer acceptance', 'status', CASE WHEN coalesce((handover -> 'demonstrationProgress' ->> 'readyForTelephoneVerification')::boolean, false) THEN 'met' ELSE 'outstanding' END, 'explanation', 'Acceptance applies only to the current published configuration.'),
      jsonb_build_object('id', 'forwarding_verified', 'label', 'Verified telephone forwarding', 'status', 'outstanding', 'explanation', connection ->> 'dependency'),
      jsonb_build_object('id', 'routing', 'label', 'Customer and location routing', 'status', CASE WHEN routing_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN routing_met THEN 'Every selected location has a current call that matches its customer, location, allocated number, and receptionist.' WHEN binding_recorded THEN 'A provider binding is recorded. That record is not verification that calls reach this customer and location.' ELSE 'No provider binding is recorded, and customer and location routing is not verified.' END),
      jsonb_build_object('id', 'call_processing', 'label', 'Verified call processing', 'status', CASE WHEN processing_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN processing_met THEN 'Every selected location has a current completed call routed to that customer and location.' ELSE 'Call processing stays outstanding until every selected location has a current completed call routed to that customer and location. A call recorded for the business as a whole is not enough.' END),
      jsonb_build_object('id', 'call_summary', 'label', 'Customer-visible call summary', 'status', 'outstanding', 'explanation', 'A summary stored on a call is not proof the customer can see it.'),
      jsonb_build_object('id', 'notification', 'label', 'Notification delivery', 'status', 'outstanding', 'explanation', CASE
        WHEN notification = 'pending' THEN 'A call notification is waiting. Delivered is not recorded, and no email is sent from this setup step.'
        WHEN notification = 'failed' THEN 'A call notification failed. Delivered is not recorded, and no email is sent from this setup step.'
        WHEN notification = 'skipped' THEN 'A call notification was skipped. Delivered is not recorded, and no email is sent from this setup step.'
        ELSE 'No call notification is recorded as delivered. No email is sent from this setup step.'
      END),
      jsonb_build_object('id', 'controls', 'label', 'Privacy and operational controls', 'status', 'outstanding', 'explanation', 'The live-activation constraint stops the receptionist answering live calls. It is not evidence that privacy or operational controls are ready.')
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_activation_readiness_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.receptionist_review_notice_status_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  communication public.communications;
  template_ready boolean;
  recipient text;
  allowed boolean;
  status text;
  portal_path text;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none', 'portalPath', null, 'duplicatePrevented', false);
  END IF;
  portal_path := CASE
    WHEN sub.public_ref ~ '^VC-[0-9]{2}-[A-Z0-9]{6}$'
      THEN '/portal/onboarding/setup/' || sub.public_ref || '/receptionist'
    ELSE NULL
  END;
  SELECT mail.* INTO communication
  FROM admin_private.commercial_receptionist_demonstrations demo
  JOIN public.communications mail ON mail.id = demo.notification_communication_id
  WHERE demo.subscription_id = sub.id
  ORDER BY mail.created_at DESC
  LIMIT 1;
  IF communication.id IS NOT NULL THEN
    status := CASE
      WHEN communication.delivery_status = 'DELIVERED' THEN 'delivered'
      WHEN communication.delivery_status IN ('FAILED', 'BOUNCED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE', 'COMPLAINED', 'SUPPRESSED') THEN 'failed'
      WHEN communication.delivery_status IN ('PROVIDER_ACCEPTED', 'ACCEPTANCE_UNKNOWN') THEN 'sent'
      WHEN communication.lifecycle = 'CANCELLED' THEN 'failed'
      ELSE 'queued'
    END;
    RETURN jsonb_build_object(
      'status', status,
      'portalPath', portal_path,
      'duplicatePrevented', status IN ('queued', 'sent', 'delivered')
    );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_receptionist_demonstrations demo
    WHERE demo.subscription_id = sub.id AND demo.status = 'approval_requested'
  ) THEN
    RETURN jsonb_build_object('status', 'none', 'portalPath', portal_path, 'duplicatePrevented', false);
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM admin_private.communication_templates template
    WHERE template.template_key = 'SETUP_RECEPTIONIST_REVIEW' AND template.status = 'APPROVED'
  ) INTO template_ready;
  IF NOT template_ready THEN
    RETURN jsonb_build_object('status', 'template_approval_required', 'portalPath', portal_path, 'duplicatePrevented', false);
  END IF;
  SELECT admin_private.normalize_email_v1(email) INTO recipient FROM public.customers WHERE id = sub.customer_id;
  allowed := recipient IS NOT NULL
    AND admin_private.contact_verified_v1(sub.customer_id, 'email')
    AND admin_private.telloya_offer_mail_test_recipient_permitted_v1(sub.customer_id, recipient);
  RETURN jsonb_build_object(
    'status', CASE WHEN allowed THEN 'not_queued' ELSE 'recipient_not_allowed' END,
    'portalPath', portal_path,
    'duplicatePrevented', false
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.receptionist_review_notice_status_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.queue_receptionist_review_notice_v1(
  p_demonstration uuid,
  p_actor uuid
) RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  demo admin_private.commercial_receptionist_demonstrations;
  template_version integer;
  template_subject text;
  template_body text;
  recipient text;
  queued public.communications;
  portal_path text;
  body_text text;
BEGIN
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations
  WHERE id = p_demonstration;
  IF demo.id IS NULL THEN
    RETURN 'template_approval_required';
  END IF;
  IF demo.notification_communication_id IS NOT NULL THEN
    RETURN 'already_queued';
  END IF;
  SELECT version, subject_template, body_text_template
  INTO template_version, template_subject, template_body
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_RECEPTIONIST_REVIEW'
    AND status = 'APPROVED'
  ORDER BY version DESC
  LIMIT 1;
  IF template_version IS NULL THEN
    RETURN 'template_approval_required';
  END IF;
  SELECT admin_private.normalize_email_v1(email) INTO recipient
  FROM public.customers
  WHERE id = demo.customer_id;
  IF recipient IS NULL
    OR admin_private.contact_verified_v1(demo.customer_id, 'email') IS DISTINCT FROM true
    OR admin_private.telloya_offer_mail_test_recipient_permitted_v1(demo.customer_id, recipient) IS DISTINCT FROM true
  THEN
    RETURN 'recipient_not_allowed';
  END IF;
  SELECT CASE
    WHEN subscription.public_ref ~ '^VC-[0-9]{2}-[A-Z0-9]{6}$'
      THEN E'\n\nReview your receptionist in Setup Centre: /portal/onboarding/setup/' || subscription.public_ref || '/receptionist'
    ELSE ''
  END
  INTO portal_path
  FROM public.commercial_subscriptions subscription
  WHERE subscription.id = demo.subscription_id;
  body_text := template_body || coalesce(portal_path, '');
  INSERT INTO public.communications(
    case_id, customer_id, business_id, commercial_subscription_id,
    channel, communication_type, direction, recipient, subject, body_text, body_html,
    status, lifecycle, delivery_status, template_key, template_version,
    author_id, reviewer_id, reviewed_at, queued_at, sender_address, reply_to_address,
    content_version, record_version, content_locked, link_key_version
  ) VALUES (
    NULL, demo.customer_id, demo.business_id, demo.subscription_id,
    'EMAIL', 'SETUP_RECEPTIONIST_REVIEW', 'OUTBOUND', recipient,
    template_subject, body_text, '<p>' || replace(body_text, E'\n', '<br>') || '</p>',
    'PENDING', 'QUEUED', 'NONE', 'SETUP_RECEPTIONIST_REVIEW', template_version,
    p_actor, p_actor, pg_catalog.now(), pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
    1, 1, true, 1
  ) RETURNING * INTO queued;
  PERFORM admin_private.enqueue_outbox_v1(
    'send-email:' || queued.id::text || ':v' || queued.content_version::text,
    'SEND_EMAIL', 'communication', queued.id,
    jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
  );
  PERFORM admin_private.append_delivery_event_v1(
    queued.id, 'QUEUED', 'Receptionist review notice queued. Queued is not sent or delivered, and this template is not on the automatic dispatch list.'
  );
  UPDATE admin_private.commercial_receptionist_demonstrations recorded
  SET notification_communication_id = queued.id,
      updated_at = pg_catalog.now()
  WHERE recorded.id = demo.id;
  RETURN 'queued';
END;
$$;

COMMENT ON FUNCTION admin_private.queue_receptionist_review_notice_v1(uuid, uuid) IS
  'Queues SETUP_RECEPTIONIST_REVIEW only when that template is approved and the customer is on the existing DEV mail allowlist. The body includes the Setup Centre path. It does not approve the template, enable dispatch, or call the provider. A second call while a notice is already linked does not queue another message.';

CREATE FUNCTION admin_private.commercial_next_action_id_v1(p_action text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_action
    WHEN 'Begin setup' THEN 'begin_setup'
    WHEN 'Confirm business preferences' THEN 'confirm_location_preferences'
    WHEN 'Review requested preference changes' THEN 'review_preference_changes'
    WHEN 'Waiting for customer preference confirmation' THEN 'await_customer_confirmation'
    WHEN 'Finish final preferences for customer review' THEN 'prepare_preferences'
    WHEN 'Prepare final preferences' THEN 'prepare_preferences'
    WHEN 'Preferences confirmed — prepare receptionist input' THEN 'confirm_location_preferences'
    WHEN 'Configuration input ready — do not provision yet' THEN 'record_receptionist'
    WHEN 'Review questionnaire progress' THEN 'review_questionnaire'
    WHEN 'Arrange setup consultation' THEN 'arrange_consultation'
    WHEN 'Complete setup consultation' THEN 'complete_consultation'
    WHEN 'Review assistance request' THEN 'review_assistance'
    WHEN 'Confirm AI configuration' THEN 'record_receptionist'
    WHEN 'Record provider and number allocation' THEN 'register_number'
    WHEN 'Record forwarding instructions' THEN 'record_forwarding'
    WHEN 'Start controlled receptionist test' THEN 'start_controlled_test'
    WHEN 'Verify AI receptionist test call' THEN 'verify_controlled_test'
    WHEN 'Arrange customer demonstration' THEN 'arrange_demonstration'
    WHEN 'Complete customer demonstration' THEN 'complete_demonstration'
    WHEN 'Request customer receptionist approval' THEN 'request_receptionist_approval'
    WHEN 'Waiting for customer receptionist approval' THEN 'await_receptionist_approval'
    WHEN 'Review customer change request' THEN 'review_receptionist_changes'
    WHEN 'Telephone connection verification' THEN 'telephone_connection'
    WHEN 'Activation readiness' THEN 'activation_readiness'
    ELSE 'unsupported'
  END
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_next_action_id_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_commercial_connection_verification_v1(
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
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  expected_version integer;
  operation text;
  outcome_name text;
  call_ref text;
  recorded admin_private.commercial_connection_verifications;
  provision public.service_provisions;
  evidence jsonb;
  outcome jsonb;
  changed boolean := false;
  failure text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  operation := p_payload ->> 'operation';
  IF operation NOT IN ('confirm_forwarding', 'record_outcome')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'verificationVersion') !~ '^[0-9]+$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  expected_version := (p_payload ->> 'verificationVersion')::integer;
  outcome_name := p_payload ->> 'outcome';
  call_ref := nullif(pg_catalog.btrim(p_payload ->> 'providerCallRef'), '');
  IF operation = 'record_outcome' AND (
    outcome_name NOT IN ('passed', 'failed')
    OR call_ref IS NULL
    OR call_ref !~ '^[A-Za-z0-9_-]{1,128}$'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF operation = 'confirm_forwarding' AND (p_payload ? 'outcome' OR p_payload ? 'providerCallRef') THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', operation,
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'verificationVersion', expected_version,
    'outcome', outcome_name,
    'providerCallRef', call_ref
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
  PERFORM pg_advisory_xact_lock(hashtextextended('connection-verification:' || p_subscription::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context || jsonb_build_object('live', false, 'forwardingVerified', false));
    RETURN context || jsonb_build_object('live', false, 'forwardingVerified', false);
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.customer_id = sub.customer_id
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF provision.entitlement_id IS NULL
    OR current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR NOT EXISTS (
      SELECT 1 FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.business_id = sub.business_id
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
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO recorded
  FROM admin_private.commercial_connection_verifications verification
  WHERE verification.subscription_id = sub.id
    AND verification.location_id = chosen_location
    AND verification.configuration_version = current_version
  FOR UPDATE;
  IF coalesce(recorded.record_version, 0) IS DISTINCT FROM expected_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'verificationVersion', coalesce(recorded.record_version, 0), 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'confirm_forwarding' THEN
    IF recorded.id IS NULL THEN
      INSERT INTO admin_private.commercial_connection_verifications (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        status, forwarding_confirmed_at
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        'forwarding_confirmed', pg_catalog.now()
      ) RETURNING * INTO recorded;
      changed := true;
    ELSIF recorded.status = 'pending' OR recorded.status = 'failed' THEN
      UPDATE admin_private.commercial_connection_verifications verification
      SET status = 'forwarding_confirmed',
          forwarding_confirmed_at = pg_catalog.now(),
          failure_reason = NULL,
          provider_call_ref = NULL,
          record_version = verification.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE verification.id = recorded.id
      RETURNING * INTO recorded;
      changed := true;
    END IF;
  ELSE
    evidence := admin_private.connection_call_evidence_v1(sub.id, chosen_location, call_ref);
    IF outcome_name = 'passed'
      OR coalesce((evidence ->> 'unrelated')::boolean, false)
      OR coalesce((evidence ->> 'stale')::boolean, false)
      OR coalesce((evidence ->> 'crossTenant')::boolean, false)
      OR coalesce((evidence ->> 'recorded')::boolean, false) IS DISTINCT FROM true
      OR (
        coalesce((evidence ->> 'routingMatches')::boolean, false)
        AND coalesce((evidence ->> 'completed')::boolean, false)
      )
    THEN
      outcome := jsonb_build_object(
        'status', 'denied',
        'reason', CASE
          WHEN coalesce((evidence ->> 'unrelated')::boolean, false)
            OR coalesce((evidence ->> 'stale')::boolean, false)
            OR coalesce((evidence ->> 'crossTenant')::boolean, false)
            THEN 'call_not_for_this_test'
          WHEN coalesce((evidence ->> 'recorded')::boolean, false) IS DISTINCT FROM true
            THEN 'call_not_recorded'
          ELSE 'forwarding_evidence_unavailable'
        END,
        'dependency', evidence ->> 'dependency',
        'live', false,
        'forwardingVerified', false
      );
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    failure := CASE
      WHEN coalesce((evidence ->> 'routingMatches')::boolean, false) IS DISTINCT FROM true THEN 'incorrect_routing'
      ELSE 'call_not_completed'
    END;
    IF recorded.id IS NOT NULL
      AND recorded.status = 'failed'
      AND recorded.failure_reason = failure
      AND recorded.provider_call_ref = call_ref
    THEN
      changed := false;
    ELSIF recorded.id IS NULL THEN
      INSERT INTO admin_private.commercial_connection_verifications (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        status, failure_reason, provider_call_ref
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        'failed', failure, call_ref
      ) RETURNING * INTO recorded;
      changed := true;
    ELSE
      UPDATE admin_private.commercial_connection_verifications verification
      SET status = 'failed',
          failure_reason = failure,
          provider_call_ref = call_ref,
          record_version = verification.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE verification.id = recorded.id
      RETURNING * INTO recorded;
      changed := true;
    END IF;
  END IF;
  IF changed THEN
    INSERT INTO admin_private.commercial_connection_events (
      subscription_id, location_id, actor_id, request_id, operation, configuration_version
    ) VALUES (
      sub.id, chosen_location, actor, p_request,
      CASE WHEN operation = 'confirm_forwarding' THEN 'confirm_forwarding' ELSE 'record_failed_connection' END,
      current_version
    );
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', operation,
    'verificationStatus', coalesce(recorded.status, 'pending'),
    'verificationVersion', coalesce(recorded.record_version, 0),
    'failureReason', recorded.failure_reason,
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_connection_verification_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_connection_verification_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_connection_verification_v1(text, uuid, uuid, integer, jsonb) IS
  'Records that the customer says forwarding is configured, or records a failed connection against the controlled test call for the current configuration. An unrelated, historical, or cross-tenant call is not attached. A passed outcome is refused because provider records do not prove forwarding from the customer business number. This does not place a call, change telephone settings, or activate the receptionist.';

CREATE FUNCTION public.admin_commercial_activation_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer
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
  context jsonb;
  sub public.commercial_subscriptions;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized', 'live', false);
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1 THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false);
  END IF;
  fingerprint := md5(jsonb_build_object('operation', 'activate', 'subscription', p_subscription, 'version', p_version)::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict', 'live', false);
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := jsonb_build_object('status', 'reauth_required', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('activation:' || p_subscription::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    outcome := context || jsonb_build_object('live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  outcome := jsonb_build_object('status', 'closed', 'reason', 'live_activation_closed', 'live', false);
  INSERT INTO admin_private.commercial_connection_events (
    subscription_id, location_id, actor_id, request_id, operation, configuration_version
  ) VALUES (
    sub.id, NULL, actor, p_request, 'activation_closed', NULL
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_activation_v1(text, uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_activation_v1(text, uuid, uuid, integer)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_activation_v1(text, uuid, uuid, integer) IS
  'Activation command shell. It checks the session, payment context, idempotency and subscription version, then always stays closed. It never sets a provision to LIVE.';

CREATE FUNCTION public.admin_commercial_retry_review_notice_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer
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
  context jsonb;
  sub public.commercial_subscriptions;
  demo admin_private.commercial_receptionist_demonstrations;
  communication public.communications;
  notice text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object('operation', 'retry_review_notice', 'subscription', p_subscription, 'version', p_version)::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := jsonb_build_object('status', 'reauth_required');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receptionist-review:' || p_subscription::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context);
    RETURN context;
  END IF;
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.notification_communication_id IS NOT NULL
  ORDER BY recorded.updated_at DESC
  LIMIT 1
  FOR UPDATE;
  IF demo.id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'notification', 'not_queued');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO communication FROM public.communications WHERE id = demo.notification_communication_id;
  IF communication.id IS NULL
    OR (
      communication.delivery_status NOT IN ('FAILED', 'BOUNCED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE', 'COMPLAINED', 'SUPPRESSED')
      AND communication.lifecycle IS DISTINCT FROM 'CANCELLED'
    )
  THEN
    outcome := jsonb_build_object('status', 'ok', 'notification', 'already_recorded', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  UPDATE admin_private.commercial_receptionist_demonstrations recorded
  SET notification_communication_id = NULL,
      updated_at = pg_catalog.now()
  WHERE recorded.id = demo.id
    AND recorded.notification_communication_id = communication.id;
  notice := admin_private.queue_receptionist_review_notice_v1(demo.id, actor);
  IF notice IS DISTINCT FROM 'queued' THEN
    UPDATE admin_private.commercial_receptionist_demonstrations recorded
    SET notification_communication_id = communication.id,
        updated_at = pg_catalog.now()
    WHERE recorded.id = demo.id
      AND recorded.notification_communication_id IS NULL;
  END IF;
  outcome := jsonb_build_object(
    'status', CASE WHEN notice = 'queued' THEN 'ok' ELSE 'denied' END,
    'notification', notice,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_retry_review_notice_v1(text, uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_retry_review_notice_v1(text, uuid, uuid, integer)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_retry_review_notice_v1(text, uuid, uuid, integer) IS
  'Retries a receptionist review notice only after the earlier notice failed. The previous communication stays linked until the replacement is queued. It does not approve the template, enable dispatch, or call the provider.';

CREATE OR REPLACE FUNCTION public.customer_portal_receptionist_review_v1(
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
  projection jsonb;
  locations jsonb;
  customer_stage text;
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
  projection := admin_private.commercial_receptionist_review_projection_v1((context ->> 'subscriptionId')::uuid);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'locationId', location ->> 'locationId',
    'locationName', location ->> 'locationName',
    'configurationVersion', location -> 'configurationVersion',
    'receptionistName', location ->> 'receptionistName',
    'internalQa', location ->> 'internalQa',
    'demonstrationStatus', location ->> 'demonstrationStatus',
    'arrangedFor', location -> 'arrangedFor',
    'acceptanceStatus', location ->> 'acceptanceStatus',
    'acceptanceComment', location ->> 'acceptanceComment'
  ) ORDER BY location ->> 'locationName'), '[]'::jsonb)
  INTO locations
  FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location
  WHERE location ->> 'internalQa' = 'passed';
  customer_stage := CASE
    WHEN coalesce((projection ->> 'changesCount')::integer, 0) > 0 THEN 'changes'
    WHEN EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'internalQa' = 'passed'
        AND location ->> 'acceptanceStatus' = 'awaiting'
        AND location ->> 'demonstrationStatus' = 'approval_requested'
    ) THEN 'approval'
    WHEN coalesce((projection ->> 'readyForTelephoneVerification')::boolean, false) THEN 'connection'
    ELSE 'preparation'
  END;
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'product', context ->> 'product',
    'locations', locations,
    'customerStage', customer_stage,
    'live', false,
    'forwardingVerified', false
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_receptionist_review_v1(text, text) IS
  'Signed-in customer view of a receptionist that has passed internal testing. It names the receptionist when that name was recorded, and it says whether approval, changes, or connection checking comes next. It does not expose staff notes, provider identifiers, or say the receptionist is answering live calls.';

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
      'reviewNotice', admin_private.receptionist_review_notice_status_v1(built.subscription_id)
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
  'Read-only Admin queue of paid Telloya and Complete subscriptions that are not operationally active. Includes a stable nextActionId, telephone connection progress and activation readiness. Preference-readiness wording cannot replace a customer demonstration, acceptance, revision, or telephone verification action. It does not provision a service, confirm preferences, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_queue_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_queue_v1(text) TO service_role;

