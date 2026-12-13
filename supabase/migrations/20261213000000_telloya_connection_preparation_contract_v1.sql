-- Evidence-based connection preparation.
-- Replaces phrase matching on forwarding instructions with a preparation contract.
-- Catalogue rows are the published services whose restoration is concrete.
-- A provider name, a restricted plan, or the words "turn forwarding off" are not the contract.
-- This file does not release a number, set LIVE, or send mail.
-- Not applied to the hosted database. Do not apply it until the owner approves.

ALTER TABLE admin_private.commercial_connection_preparations
  ADD COLUMN evidence_basis text,
  ADD COLUMN catalogue_slug text,
  ADD COLUMN service_name text,
  ADD COLUMN restoration_text text;

ALTER TABLE admin_private.commercial_connection_preparations
  ADD CONSTRAINT commercial_connection_preparations_evidence_check
  CHECK (
    evidence_basis IS NULL
    OR (
      evidence_basis = 'catalogue'
      AND catalogue_slug IS NOT NULL
      AND service_name IS NOT NULL
      AND restoration_text IS NOT NULL
      AND char_length(restoration_text) BETWEEN 1 AND 1000
    )
    OR (
      evidence_basis = 'assisted'
      AND catalogue_slug IS NULL
      AND service_name IS NULL
      AND restoration_text IS NOT NULL
      AND char_length(btrim(restoration_text)) BETWEEN 1 AND 2000
    )
    OR (
      evidence_basis = 'guide'
      AND restoration_text IS NOT NULL
      AND char_length(btrim(restoration_text)) BETWEEN 1 AND 1000
    )
  );

CREATE FUNCTION admin_private.connection_service_evidence_v1()
RETURNS TABLE (
  catalogue_slug text,
  service_name text,
  line_type text,
  activation_template text,
  restoration_text text,
  reviewed_on text,
  carrier_name text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $evidence$
  SELECT *
  FROM (VALUES
    ($ev$3cx$ev$, $ev$3CX service$ev$, $ev$voip$ev$, $ev$Follow the published 3CX guide for 3CX service. In the 3CX Web Client, open Settings and Call Forwarding. Select the relevant status and find the unanswered-call rule. Use the assigned answering number {number}.$ev$, $ev$Restore the original rule for the same extension and status. Ask your administrator to check that the business number still routes correctly.$ev$, $ev$2026-12-12$ev$, $ev$3CX$ev$),
    ($ev$eight-x-eight$ev$, $ev$8x8 service$ev$, $ev$voip$ev$, $ev$Follow the published 8x8 guide for 8x8 service. In 8x8 Work for Desktop, open Settings, then Account settings. In the browser, find the call forwarding rules and select the unanswered-call rule. Use the assigned answering number {number}.$ev$, $ev$Return to Account settings and restore the original unanswered-call rule and destination.$ev$, $ev$2026-12-12$ev$, $ev$8x8$ev$),
    ($ev$bt-business$ev$, $ev$Traditional business phone line$ev$, $ev$landline$ev$, $ev$Follow the published BT Business guide for Traditional business phone line. For an eligible traditional line, use the missed-call code in this guide. The published unanswered-call code is *61*{number}#. Use the assigned answering number {number}.$ev$, $ev$For traditional lines, dial #61# to remove the unanswered rule, then restore its previous destination.$ev$, $ev$2026-12-12$ev$, $ev$BT Business$ev$),
    ($ev$gamma$ev$, $ev$Gamma service$ev$, $ev$voip$ev$, $ev$Follow the published Gamma guide for Gamma service. In the Horizon portal, open Call Setup and Incoming Call Handling. Find the option for calls you do not answer after a specified number of rings. Use the assigned answering number {number}.$ev$, $ev$Restore the original no-answer destination and ring count in Horizon and save.$ev$, $ev$2026-12-12$ev$, $ev$Gamma$ev$)
  ) AS evidence(catalogue_slug, service_name, line_type, activation_template, restoration_text, reviewed_on, carrier_name);
$evidence$;

REVOKE ALL ON FUNCTION admin_private.connection_service_evidence_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.connection_preparation_contract_met_v1(
  p_subscription uuid,
  p_location uuid,
  p_instruction_version integer,
  p_instruction_text text,
  p_business_e164 text
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $contract$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_connection_preparations preparation
    WHERE preparation.subscription_id = p_subscription
      AND preparation.location_id = p_location
      AND preparation.instruction_version = p_instruction_version
      AND preparation.business_e164 = p_business_e164
      AND preparation.revert_recorded
      AND preparation.provider = 'twilio'
      AND preparation.line_type IN ('landline', 'mobile', 'voip')
      AND coalesce(p_instruction_text, '') !~* 'do not enable'
      AND preparation.evidence_basis = 'catalogue'
      AND preparation.evidence_basis IS DISTINCT FROM 'assisted'
      AND preparation.evidence_basis IS DISTINCT FROM 'guide'
      AND EXISTS (
        SELECT 1
        FROM admin_private.commercial_forwarding_instructions instruction
        JOIN admin_private.connection_service_evidence_v1() evidence
          ON evidence.catalogue_slug = preparation.catalogue_slug
         AND evidence.service_name = preparation.service_name
         AND evidence.line_type = preparation.line_type
         AND evidence.restoration_text = preparation.restoration_text
         AND evidence.carrier_name = instruction.carrier_name
        WHERE instruction.subscription_id = preparation.subscription_id
          AND instruction.location_id = preparation.location_id
          AND instruction.version = preparation.instruction_version
          AND instruction.e164 ~ '^\+[1-9][0-9]{7,14}$'
          AND instruction.e164 IS DISTINCT FROM p_business_e164
          AND p_instruction_text = pg_catalog.replace(evidence.activation_template, '{number}', instruction.e164)
            || E'\n\n' || evidence.restoration_text
            || E'\n\nForward unanswered calls to ' || instruction.e164 || '.'
          AND preparation.restoration_text IS DISTINCT FROM p_instruction_text
      )
  );
$contract$;

REVOKE ALL ON FUNCTION admin_private.connection_preparation_contract_met_v1(uuid, uuid, integer, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE admin_private.commercial_connection_events
  DROP CONSTRAINT commercial_connection_events_operation_check;

ALTER TABLE admin_private.commercial_connection_events
  ADD CONSTRAINT commercial_connection_events_operation_check
    CHECK (operation IN (
      'confirm_forwarding', 'withdraw_forwarding', 'record_failed_connection', 'activation_closed',
      'acknowledge_guide', 'withdraw_guide'
    ));

-- A forwarded connection test is not admitted on the hosted database.
-- This table is written only by a disposable test. No hosted command inserts a row.
CREATE TABLE admin_private.commercial_connection_test_readiness (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  allocation_id uuid NOT NULL,
  allocation_version integer NOT NULL CHECK (allocation_version >= 1),
  instruction_version integer NOT NULL CHECK (instruction_version >= 1),
  entitlement_id uuid NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_connection_test_readiness_scope_key
    UNIQUE (subscription_id, location_id, configuration_version, allocation_version, instruction_version)
);

ALTER TABLE admin_private.commercial_connection_test_readiness ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_connection_test_readiness
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.commercial_connection_test_readiness IS
  'Disposable scope for a controlled connection-test release. Hosted commands do not write it, so number release stays closed while a forwarded test is not available.';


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
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'test_admission', 'live', false, 'forwardingVerified', false);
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

CREATE OR REPLACE FUNCTION admin_private.commercial_connection_projection_v1(p_subscription uuid)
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
      , sub.state AS subscription_state,
      sub.current_period_end,
      provision.state AS provision_state,
      provision.live_at,
      allocation.id AS allocation_id,
      shared_instruction.id AS shared_instruction_id,
      allocation.e164 AS allocation_e164,
      shared_instruction.e164 AS shared_e164,
      shared_instruction.customer_telephone AS shared_telephone,
      shared_instruction.instruction_text AS shared_text,
      shared_instruction.version AS shared_instruction_version,
      test_evidence.outcome AS test_outcome,
      test_evidence.configuration_version AS test_version,
      current_release.id AS release_id,
      coalesce(guide_ack.acknowledged, false) AS guide_acknowledged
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
    LEFT JOIN LATERAL (
      SELECT alloc_row.id, alloc_row.version, alloc_row.e164
      FROM admin_private.commercial_location_allocations alloc_row
      WHERE alloc_row.subscription_id = sub.id
        AND alloc_row.location_id = location.id
        AND alloc_row.configuration_version = config.version
      ORDER BY alloc_row.version DESC
      LIMIT 1
    ) allocation ON true
    LEFT JOIN LATERAL (
      SELECT instr_row.id, instr_row.version, instr_row.e164,
             instr_row.customer_telephone, instr_row.instruction_text, instr_row.version AS instruction_version
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub.id
        AND instr_row.location_id = location.id
        AND instr_row.configuration_version = config.version
        AND instr_row.status = 'SHARED'
      ORDER BY instr_row.version DESC
      LIMIT 1
    ) shared_instruction ON true
    LEFT JOIN LATERAL (
      SELECT recorded.outcome, recorded.configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) test_evidence ON true
    LEFT JOIN LATERAL (
      SELECT release.id
      FROM admin_private.commercial_connection_test_releases release
      WHERE release.subscription_id = sub.id
        AND release.location_id = location.id
        AND release.configuration_version = config.version
        AND allocation.id IS NOT NULL
        AND shared_instruction.id IS NOT NULL
        AND release.allocation_id = allocation.id
        AND release.allocation_version = allocation.version
        AND release.instruction_version = shared_instruction.version
        AND release.e164 = allocation.e164
        AND decision.decision = 'accepted'
        AND sub.state = 'ACTIVE'
        AND sub.current_period_end > pg_catalog.now()
        AND provision.live_at IS NULL
        AND provision.state IS DISTINCT FROM 'LIVE'
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_connection_test_readiness ready
          WHERE ready.subscription_id = sub.id
            AND ready.location_id = location.id
            AND ready.configuration_version = config.version
            AND ready.allocation_id = allocation.id
            AND ready.allocation_version = allocation.version
            AND ready.instruction_version = shared_instruction.version
            AND ready.entitlement_id = entitlement.id
            AND ready.revoked_at IS NULL
        )
      LIMIT 1
    ) current_release ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'acknowledge_guide' AS acknowledged
      FROM admin_private.commercial_connection_events event
      WHERE event.subscription_id = sub.id
        AND event.location_id = location.id
        AND event.release_id IS NULL
        AND event.instruction_version = shared_instruction.version
        AND event.operation IN ('acknowledge_guide', 'withdraw_guide')
      ORDER BY event.id DESC
      LIMIT 1
    ) guide_ack ON true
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
      'guideAcknowledged', guide_acknowledged,
      'verificationVersion', verification_version,
      'failureReason', failure_reason,
      'routingVerified', coalesce((evidence ->> 'routingMatches')::boolean, false),
      'callProcessing', CASE
        WHEN coalesce((evidence ->> 'completed')::boolean, false) THEN 'completed'
        WHEN coalesce((evidence ->> 'routingMatches')::boolean, false) THEN 'recorded'
        ELSE 'not_recorded'
      END,
      'releaseId', release_id,
      'releaseReady', (
        subscription_state = 'ACTIVE'
        AND current_period_end > pg_catalog.now()
        AND provision_state = 'READY_FOR_PROVIDER_VERIFICATION'
        AND live_at IS NULL
        AND allocation_id IS NOT NULL
        AND shared_instruction_id IS NOT NULL
        AND allocation_e164 = shared_e164
        AND acceptance_status = 'accepted'
        AND test_outcome = 'VERIFIED_PASSED'
        AND test_version = configuration_version
        AND shared_telephone ~ '^\+[1-9][0-9]{7,14}$'
        AND admin_private.connection_preparation_contract_met_v1(
          p_subscription, location_id, shared_instruction_version, shared_text, shared_telephone
        )
        AND coalesce((admin_private.commercial_telephone_admission_status_v1(allocation_e164) ->> 'verified')::boolean, false)
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_connection_preparations preparation
          WHERE preparation.subscription_id = p_subscription
            AND preparation.location_id = location_id
            AND preparation.instruction_version = shared_instruction_version
            AND preparation.business_e164 = shared_telephone
            AND preparation.revert_recorded
        )
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
          WHERE owner_row.e164 = allocation_e164
            AND owner_row.subscription_id = p_subscription
            AND owner_row.location_id = location_id
        )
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
          WHERE provision_state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
            OR live_at IS NOT NULL
          UNION ALL
          SELECT 'allocation'
          WHERE allocation_id IS NULL
          UNION ALL
          SELECT 'instruction'
          WHERE shared_instruction_id IS NULL
          UNION ALL
          SELECT 'mismatch'
          WHERE allocation_id IS NOT NULL
            AND shared_instruction_id IS NOT NULL
            AND allocation_e164 IS DISTINCT FROM shared_e164
          UNION ALL
          SELECT 'acceptance'
          WHERE acceptance_status IS DISTINCT FROM 'accepted'
          UNION ALL
          SELECT 'internal_test'
          WHERE test_outcome IS DISTINCT FROM 'VERIFIED_PASSED'
            OR test_version IS DISTINCT FROM configuration_version
          UNION ALL
          SELECT 'business_number'
          WHERE shared_instruction_id IS NOT NULL
            AND (shared_telephone IS NULL OR shared_telephone !~ '^\+[1-9][0-9]{7,14}$')
          UNION ALL
          SELECT 'unsafe_instruction'
          WHERE shared_instruction_id IS NOT NULL
            AND coalesce(shared_text, '') ~* 'do not enable'
          UNION ALL
          SELECT 'revert_plan'
          WHERE shared_instruction_id IS NOT NULL
            AND NOT admin_private.connection_preparation_contract_met_v1(
              p_subscription, location_id, shared_instruction_version, shared_text, shared_telephone
            )
          UNION ALL
          SELECT 'provider_line'
          WHERE shared_instruction_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM admin_private.commercial_connection_preparations preparation
              WHERE preparation.subscription_id = p_subscription
                AND preparation.location_id = location_id
                AND preparation.instruction_version = shared_instruction_version
                AND preparation.provider = 'twilio'
                AND preparation.line_type IN ('landline', 'mobile', 'voip')
                AND preparation.revert_recorded
                AND preparation.business_e164 = shared_telephone
            )
          UNION ALL
          SELECT 'owner_binding'
          WHERE allocation_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
              WHERE owner_row.e164 = allocation_e164
                AND owner_row.subscription_id = p_subscription
                AND owner_row.location_id = location_id
            )
          UNION ALL
          SELECT 'provider_admission'
          WHERE coalesce((admin_private.commercial_telephone_admission_status_v1(allocation_e164) ->> 'verified')::boolean, false) IS DISTINCT FROM true
        ) blocker
      ),
      'telephoneTest', (
        SELECT jsonb_build_object(
          'id', session.id,
          'status', session.status,
          'expiresAt', session.expires_at,
          'outcome', session.recorded_outcome,
          'approvedCaller', session.approved_caller_e164
        )
        FROM admin_private.commercial_telephone_test_sessions session
        WHERE session.subscription_id = p_subscription
          AND session.location_id = location_id
          AND release_id IS NOT NULL
          AND session.release_id = release_id
          AND session.configuration_version = configuration_version
          AND session.instruction_version = shared_instruction_version
        ORDER BY session.created_at DESC
        LIMIT 1
      ),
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
        WHERE summary.location_id = rows.location_id
          AND summary.label = 'controlled_test'
          AND session.configuration_version = rows.configuration_version
          AND (
            (
              rows.release_id IS NOT NULL
              AND session.release_id = rows.release_id
              AND session.intent = 'FORWARDED_CONNECTION'
            )
            OR (
              session.intent = 'DIRECT_REACHABILITY'
              AND session.release_id IS NULL
              AND session.allocated_e164 = rows.allocation_e164
            )
          )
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
        WHERE session.subscription_id = p_subscription
          AND session.location_id = rows.location_id
          AND session.intent = 'DIRECT_REACHABILITY'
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
    'dependency', admin_private.connection_forwarding_dependency_v1(),
    'locations', '[]'::jsonb
  ));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_commercial_record_connection_preparation_v1(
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
  chosen_location uuid;
  current_version integer;
  instruction admin_private.commercial_forwarding_instructions;
  allocation admin_private.commercial_location_allocations;
  provision public.service_provisions;
  next_version integer;
  telephone text;
  instruction_text text;
  attestation text;
  line_type text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  telephone := nullif(pg_catalog.btrim(p_payload ->> 'customerTelephone'), '');
  instruction_text := p_payload ->> 'instructionText';
  attestation := pg_catalog.btrim(p_payload ->> 'attestation');
  line_type := p_payload ->> 'lineType';
  IF telephone IS NULL OR telephone !~ '^\+[1-9][0-9]{7,14}$'
    OR instruction_text IS NULL
    OR char_length(instruction_text) < 1
    OR char_length(instruction_text) > 2000
    OR instruction_text ~* 'do not enable'
    OR attestation IS NULL
    OR char_length(attestation) < 20
    OR char_length(attestation) > 500
    OR p_payload ->> 'provider' IS DISTINCT FROM 'twilio'
    OR line_type NOT IN ('landline', 'mobile', 'voip')
    OR coalesce((p_payload ->> 'revertRecorded')::boolean, false) IS DISTINCT FROM true
  THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'record_connection_preparation',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'telephone', telephone,
    'text', md5(instruction_text),
    'provider', 'twilio',
    'lineType', line_type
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
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id AND config.location_id = chosen_location
  ORDER BY config.version DESC LIMIT 1;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC LIMIT 1;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.status = 'SHARED'
  ORDER BY instr_row.version DESC LIMIT 1;
  IF current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR provision.live_at IS NOT NULL
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR allocation.e164 IS DISTINCT FROM instruction.e164
    OR pg_catalog.strpos(instruction_text, allocation.e164) = 0
    OR telephone IS NOT DISTINCT FROM allocation.e164
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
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
    instruction.location_id, instruction.entitlement_id, instruction.allocation_id, instruction.allocation_version,
    instruction.configuration_version, instruction.preference_version, next_version,
    instruction.e164, instruction.forwarding_mode, instruction.carrier_known, instruction.carrier_name, telephone,
    instruction_text, instruction.instruction_revision, 'SHARED', pg_catalog.now(),
    'OPERATOR_ATTESTED', attestation, actor, p_request
  );
  INSERT INTO admin_private.commercial_connection_preparations(
    subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
    evidence_basis, restoration_text
  ) VALUES (
    sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true,
    'assisted', instruction_text
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'instructionVersion', next_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

CREATE OR REPLACE FUNCTION admin_private.commercial_activation_readiness_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  handover jsonb;
  connection jsonb;
  notification text;
  processing_met boolean;
  routing_met boolean;
  binding_recorded boolean;
  forwarding_met boolean;
  business_met boolean;
  instruction_met boolean;
  summary_met boolean;
  delivery_met boolean;
  usage_met boolean;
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
  forwarding_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE coalesce(location #>> '{telephoneTest,outcome}', '') IS DISTINCT FROM 'passed'
    );
  business_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE coalesce(location -> 'releaseBlockers', '[]'::jsonb) ? 'business_number'
         OR nullif(location ->> 'businessNumber', '') IS NULL
    );
  instruction_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE coalesce(location -> 'releaseBlockers', '[]'::jsonb) ? 'unsafe_instruction'
         OR coalesce(location -> 'releaseBlockers', '[]'::jsonb) ? 'revert_plan'
         OR coalesce(location -> 'releaseBlockers', '[]'::jsonb) ? 'instruction'
         OR coalesce(location -> 'releaseBlockers', '[]'::jsonb) ? 'provider_line'
    );
  summary_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE NOT EXISTS (
        SELECT 1
        FROM admin_private.commercial_telephone_test_summaries summary
        JOIN admin_private.commercial_telephone_test_summary_reads summary_read
          ON summary_read.summary_id = summary.id
         AND summary_read.customer_id = summary.customer_id
        JOIN admin_private.commercial_telephone_test_sessions session
          ON session.id = summary.session_id
        WHERE summary.location_id = (location ->> 'locationId')::uuid
          AND summary.label = 'controlled_test'
          AND session.configuration_version = (location ->> 'configurationVersion')::integer
          AND (
            (
              (location ->> 'releaseId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
              AND session.release_id = (location ->> 'releaseId')::uuid
              AND session.intent = 'FORWARDED_CONNECTION'
            )
            OR (
              session.intent = 'DIRECT_REACHABILITY'
              AND session.release_id IS NULL
              AND session.allocated_e164 = location ->> 'allocatedNumber'
            )
          )
      )
    );
  delivery_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE NOT EXISTS (
        SELECT 1
        FROM admin_private.commercial_telephone_test_notices notice
        JOIN admin_private.commercial_telephone_test_summaries summary
          ON summary.id = notice.summary_id
        JOIN admin_private.commercial_telephone_test_sessions session
          ON session.id = notice.session_id
        JOIN public.communications communication
          ON communication.id = notice.communication_id
        WHERE notice.subscription_id = p_subscription
          AND notice.location_id = (location ->> 'locationId')::uuid
          AND summary.location_id = notice.location_id
          AND summary.label = 'controlled_test'
          AND session.configuration_version = (location ->> 'configurationVersion')::integer
          AND communication.commercial_subscription_id = p_subscription
          AND communication.template_key = 'TELLOYA_TEST_SUMMARY'
          AND communication.delivery_status = 'DELIVERED'
          AND (
            (
              (location ->> 'releaseId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
              AND session.release_id = (location ->> 'releaseId')::uuid
              AND session.intent = 'FORWARDED_CONNECTION'
            )
            OR (
              session.intent = 'DIRECT_REACHABILITY'
              AND session.release_id IS NULL
              AND session.allocated_e164 = location ->> 'allocatedNumber'
            )
          )
      )
    );
  usage_met := coalesce((connection ->> 'locationCount')::integer, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(connection -> 'locations', '[]'::jsonb)) location
      WHERE NOT EXISTS (
        SELECT 1
        FROM admin_private.commercial_telephone_test_call_refs ref
        JOIN admin_private.commercial_telephone_test_sessions session ON session.id = ref.session_id
        WHERE session.subscription_id = p_subscription
          AND session.location_id = (location ->> 'locationId')::uuid
          AND session.configuration_version = (location ->> 'configurationVersion')::integer
          AND ref.accepted
          AND ref.environment = session.environment
          AND (
            (
              (location ->> 'releaseId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
              AND session.release_id = (location ->> 'releaseId')::uuid
              AND session.intent = 'FORWARDED_CONNECTION'
            )
            OR (
              session.intent = 'DIRECT_REACHABILITY'
              AND session.release_id IS NULL
              AND session.allocated_e164 = location ->> 'allocatedNumber'
            )
          )
          AND NOT EXISTS (
            SELECT 1
            FROM admin_private.commercial_usage_events usage
            WHERE usage.environment = ref.environment
              AND usage.provider_call_ref = ref.provider_call_id
              AND usage.call_scope = 'customer_phone'
          )
      )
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
      jsonb_build_object('id', 'business_number', 'label', 'Customer business number', 'status', CASE WHEN business_met THEN 'met' ELSE 'outstanding' END, 'explanation', 'The customer keeps this number. Record it before the answering number is released.'),
      jsonb_build_object('id', 'safe_instruction', 'label', 'Safe forwarding and revert instruction', 'status', CASE WHEN instruction_met THEN 'met' ELSE 'outstanding' END, 'explanation', 'The shared instruction needs a preparation contract for this service: catalogue guidance with its published restoration, or an assisted restoration the operator recorded. A stock phrase is not that contract, and an instruction that says not to enable forwarding is not ready.'),
      jsonb_build_object('id', 'internal_qa', 'label', 'Current internal test', 'status', CASE WHEN coalesce((handover -> 'testProgress' ->> 'passedCount')::integer, 0) > 0 AND (handover -> 'testProgress' ->> 'passedCount') = (handover -> 'testProgress' ->> 'locationCount') THEN 'met' ELSE 'outstanding' END, 'explanation', 'The published configuration needs its own passed internal test.'),
      jsonb_build_object('id', 'acceptance', 'label', 'Customer acceptance', 'status', CASE WHEN coalesce((handover -> 'demonstrationProgress' ->> 'readyForTelephoneVerification')::boolean, false) THEN 'met' ELSE 'outstanding' END, 'explanation', 'Acceptance applies only to the current published configuration.'),
      jsonb_build_object('id', 'forwarding_verified', 'label', 'Verified telephone forwarding', 'status', CASE WHEN forwarding_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN forwarding_met THEN 'A correlated call to the business number was forwarded to the answering number. That is not live activation.' ELSE connection ->> 'dependency' END),
      jsonb_build_object('id', 'routing', 'label', 'Customer and location routing', 'status', CASE WHEN routing_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN routing_met THEN 'Every selected location has a current call that matches its customer, location, allocated number, and receptionist.' WHEN binding_recorded THEN 'A provider binding is recorded. That record is not verification that calls reach this customer and location.' ELSE 'No provider binding is recorded, and customer and location routing is not verified.' END),
      jsonb_build_object('id', 'call_processing', 'label', 'Verified call processing', 'status', CASE WHEN processing_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN processing_met THEN 'Every selected location has a current completed call routed to that customer and location.' ELSE 'Call processing stays outstanding until every selected location has a current completed call routed to that customer and location. A call recorded for the business as a whole is not enough.' END),
      jsonb_build_object('id', 'call_summary', 'label', 'Customer-visible test summary', 'status', CASE WHEN summary_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN summary_met THEN 'The customer opened the labelled controlled-test summary for every location.' ELSE 'A stored summary is not proof the customer can see it. The labelled test summary stays separate from ordinary call history.' END),
      jsonb_build_object('id', 'usage', 'label', 'Usage reconciliation', 'status', CASE WHEN usage_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE WHEN usage_met THEN 'Each accepted controlled test has non-customer usage and no customer invoice line.' ELSE 'No accepted controlled test has been reconciled, or a test call was recorded as customer usage.' END),
      jsonb_build_object('id', 'notification', 'label', 'Notification delivery', 'status', CASE WHEN delivery_met THEN 'met' ELSE 'outstanding' END, 'explanation', CASE
        WHEN delivery_met THEN 'The controlled-test summary notice for this subscription is recorded as delivered. Provider acceptance is not delivery.'
        WHEN notification = 'pending' THEN 'A call notification is waiting. Provider acceptance is not delivery, and no email is sent from this setup step.'
        WHEN notification = 'failed' THEN 'A call notification failed. Delivered is not recorded, and no email is sent from this setup step.'
        WHEN notification = 'skipped' THEN 'A call notification was skipped. Delivered is not recorded, and no email is sent from this setup step.'
        ELSE 'No call notification is recorded as delivered. No email is sent from this setup step.'
      END),
      jsonb_build_object('id', 'controls', 'label', 'Privacy and operational controls', 'status', 'outstanding', 'explanation', 'The live-activation constraint stops the receptionist answering live calls. It is not evidence that privacy or operational controls are ready.')
    )
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.customer_portal_forwarding_confirmation_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  fingerprint text;
  prior admin_private.customer_commercial_command_receipts;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  provision public.service_provisions;
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  release admin_private.commercial_connection_test_releases;
  verification_row admin_private.commercial_connection_verifications;
  operation text;
  latest text;
  outcome jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  operation := p_payload ->> 'operation';
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
    OR operation NOT IN ('confirm', 'withdraw')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (
      (p_payload -> 'guideConfirmation') IS DISTINCT FROM 'true'::jsonb
      AND (p_payload ->> 'releaseId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    )
    OR (
      (p_payload -> 'guideConfirmation') = 'true'::jsonb
      AND p_payload ? 'releaseId'
      AND jsonb_typeof(p_payload -> 'releaseId') IS DISTINCT FROM 'null'
    )
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'operation', operation,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'releaseId', CASE WHEN p_payload -> 'guideConfirmation' = 'true'::jsonb THEN NULL ELSE p_payload ->> 'releaseId' END,
    'guideConfirmation', p_payload -> 'guideConfirmation' = 'true'::jsonb
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO prior FROM admin_private.customer_commercial_command_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_payload ->> 'reference');
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    outcome := jsonb_build_object('status', coalesce(context ->> 'status', 'unavailable'), 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    outcome := jsonb_build_object('status', 'forbidden', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('connection:' || (context ->> 'subscriptionId'), 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.state IS DISTINCT FROM 'ACTIVE'
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT cfg_row.version INTO current_version
  FROM admin_private.commercial_location_configurations cfg_row
  WHERE cfg_row.subscription_id = sub.id
    AND cfg_row.location_id = chosen_location
    AND cfg_row.customer_id = customer
    AND cfg_row.business_id = sub.business_id
  ORDER BY cfg_row.version DESC
  LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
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
  IF p_payload -> 'guideConfirmation' = 'true'::jsonb THEN
    IF EXISTS (
      SELECT 1
      FROM admin_private.commercial_connection_verifications verification
      WHERE verification.subscription_id = sub.id
        AND verification.location_id = chosen_location
        AND verification.configuration_version = current_version
        AND verification.status = 'forwarding_confirmed'
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'forwarding_recorded', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF provision.live_at IS NOT NULL
      OR provision.state = 'LIVE'
      OR instruction.id IS NULL
      OR allocation.id IS NULL
      OR pg_catalog.strpos(instruction.instruction_text, allocation.e164) > 0
      OR NOT EXISTS (
        SELECT 1
        FROM admin_private.commercial_connection_preparations preparation
        WHERE preparation.subscription_id = sub.id
          AND preparation.location_id = chosen_location
          AND preparation.instruction_version = instruction.version
          AND preparation.evidence_basis = 'guide'
          AND preparation.business_e164 = instruction.customer_telephone
      )
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'not_released', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF operation = 'confirm' AND (
      jsonb_typeof(p_payload -> 'originalSettingsKept') IS DISTINCT FROM 'boolean'
      OR p_payload -> 'originalSettingsKept' IS DISTINCT FROM 'true'::jsonb
      OR jsonb_typeof(p_payload -> 'restorationKnown') IS DISTINCT FROM 'boolean'
      OR p_payload -> 'restorationKnown' IS DISTINCT FROM 'true'::jsonb
    ) THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'confirmation', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    SELECT event.operation INTO latest
    FROM admin_private.commercial_connection_events event
    WHERE event.subscription_id = sub.id
      AND event.location_id = chosen_location
      AND event.release_id IS NULL
      AND event.instruction_version = instruction.version
      AND event.operation IN ('acknowledge_guide', 'withdraw_guide')
    ORDER BY event.id DESC
    LIMIT 1;
    IF operation = 'confirm' AND latest = 'acknowledge_guide' THEN
      outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', 'guide_acknowledged', 'forwardingVerified', false, 'live', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF operation = 'withdraw' AND latest IS DISTINCT FROM 'acknowledge_guide' THEN
      outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', 'guide_withdrawn', 'forwardingVerified', false, 'live', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    INSERT INTO admin_private.commercial_connection_events (
      subscription_id, location_id, actor_id, request_id, operation, configuration_version,
      instruction_version, allocation_version, release_id
    ) VALUES (
      sub.id, chosen_location, customer, p_request,
      CASE WHEN operation = 'confirm' THEN 'acknowledge_guide' ELSE 'withdraw_guide' END,
      current_version, instruction.version, allocation.version, NULL
    );
    outcome := jsonb_build_object(
      'status', 'ok',
      'alreadyRecorded', false,
      'verificationStatus', CASE WHEN operation = 'confirm' THEN 'guide_acknowledged' ELSE 'guide_withdrawn' END,
      'forwardingVerified', false,
      'live', false
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO release
  FROM admin_private.commercial_connection_test_releases release_row
  WHERE release_row.id = (p_payload ->> 'releaseId')::uuid
    AND release_row.subscription_id = sub.id
    AND release_row.location_id = chosen_location
    AND release_row.configuration_version = current_version
    AND release_row.allocation_id = allocation.id
    AND release_row.allocation_version = allocation.version
    AND release_row.instruction_id = instruction.id
    AND release_row.instruction_version = instruction.version
    AND release_row.e164 = allocation.e164
    AND release_row.e164 = instruction.e164;
  IF provision.entitlement_id IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.state = 'LIVE'
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR release.id IS NULL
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
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'not_released', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'confirm' AND (
    jsonb_typeof(p_payload -> 'originalSettingsKept') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'originalSettingsKept' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_payload -> 'restorationKnown') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'restorationKnown' IS DISTINCT FROM 'true'::jsonb
  ) THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'confirmation', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT event.operation INTO latest
  FROM admin_private.commercial_connection_events event
  WHERE event.subscription_id = sub.id
    AND event.location_id = chosen_location
    AND event.release_id = release.id
    AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
  ORDER BY event.id DESC
  LIMIT 1;
  SELECT * INTO verification_row
  FROM admin_private.commercial_connection_verifications verification
  WHERE verification.subscription_id = sub.id
    AND verification.location_id = chosen_location
    AND verification.configuration_version = current_version
  FOR UPDATE;
  IF operation = 'confirm' AND latest = 'confirm_forwarding' AND verification_row.status = 'forwarding_confirmed' THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', 'forwarding_confirmed', 'forwardingVerified', false, 'live', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'withdraw' AND (latest IS DISTINCT FROM 'confirm_forwarding' OR verification_row.status IS DISTINCT FROM 'forwarding_confirmed') THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', coalesce(verification_row.status, 'pending'), 'forwardingVerified', false, 'live', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF verification_row.id IS NULL THEN
    INSERT INTO admin_private.commercial_connection_verifications (
      subscription_id, customer_id, business_id, location_id, configuration_version, status, forwarding_confirmed_at
    ) VALUES (
      sub.id, customer, sub.business_id, chosen_location, current_version,
      CASE WHEN operation = 'confirm' THEN 'forwarding_confirmed' ELSE 'withdrawn' END,
      pg_catalog.now()
    ) RETURNING * INTO verification_row;
  ELSE
    UPDATE admin_private.commercial_connection_verifications verification
    SET status = CASE WHEN operation = 'confirm' THEN 'forwarding_confirmed' ELSE 'withdrawn' END,
        forwarding_confirmed_at = CASE
          WHEN operation = 'confirm' THEN pg_catalog.now()
          ELSE verification.forwarding_confirmed_at
        END,
        failure_reason = NULL,
        provider_call_ref = NULL,
        record_version = verification.record_version + 1,
        updated_at = pg_catalog.now()
    WHERE verification.id = verification_row.id
    RETURNING * INTO verification_row;
  END IF;
  INSERT INTO admin_private.commercial_connection_events (
    subscription_id, location_id, actor_id, request_id, operation, configuration_version,
    instruction_version, allocation_version, release_id
  ) VALUES (
    sub.id, chosen_location, customer, p_request,
    CASE WHEN operation = 'confirm' THEN 'confirm_forwarding' ELSE 'withdraw_forwarding' END,
    current_version, instruction.version, allocation.version, release.id
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'alreadyRecorded', false,
    'verificationStatus', verification_row.status,
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_commercial_save_connection_preparation_v1(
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
  chosen_location uuid;
  current_version integer;
  instruction admin_private.commercial_forwarding_instructions;
  allocation admin_private.commercial_location_allocations;
  provision public.service_provisions;
  next_version integer;
  mode text;
  location_text text;
  config_text text;
  expected_version integer;
  stored_version integer;
  carrier text;
  telephone text;
  line_type text;
  activation_text text;
  restoration_text text;
  instruction_text text;
  attestation text;
  evidence_basis text;
  chosen_slug text;
  chosen_service text;
  declared_line text;
  evidence_carrier text;
  released jsonb;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized', 'live', false, 'forwardingVerified', false);
  END IF;
  actor := (s ->> 'userId')::uuid;
  mode := CASE WHEN jsonb_typeof(p_payload -> 'mode') = 'string' THEN p_payload ->> 'mode' ELSE NULL END;
  location_text := CASE WHEN jsonb_typeof(p_payload -> 'locationId') = 'string' THEN p_payload ->> 'locationId' ELSE NULL END;
  config_text := CASE
    WHEN jsonb_typeof(p_payload -> 'configurationVersion') IN ('number', 'string') THEN p_payload ->> 'configurationVersion'
    ELSE NULL
  END;
  IF p_payload -> 'draftVersion' IS NULL OR jsonb_typeof(p_payload -> 'draftVersion') = 'null' THEN
    expected_version := NULL;
  ELSIF jsonb_typeof(p_payload -> 'draftVersion') = 'number'
    AND (p_payload ->> 'draftVersion') ~ '^[1-9][0-9]{0,8}$'
    AND (p_payload ->> 'draftVersion')::numeric <= 2147483647
  THEN
    expected_version := (p_payload ->> 'draftVersion')::integer;
  ELSE
    expected_version := NULL;
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
    OR (
      mode IS DISTINCT FROM 'draft'
      AND mode IS DISTINCT FROM 'record'
      AND mode IS DISTINCT FROM 'share'
    )
    OR location_text IS NULL
    OR location_text !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR config_text IS NULL
    OR config_text !~ '^[1-9][0-9]{0,8}$'
    OR (
      mode IN ('draft', 'record', 'share')
      AND p_payload -> 'draftVersion' IS NOT NULL
      AND jsonb_typeof(p_payload -> 'draftVersion') IS DISTINCT FROM 'null'
      AND expected_version IS NULL
    )
  THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  IF config_text::numeric > 2147483647 THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  chosen_location := location_text::uuid;
  carrier := nullif(pg_catalog.btrim(p_payload ->> 'carrierName'), '');
  telephone := nullif(pg_catalog.btrim(p_payload ->> 'customerTelephone'), '');
  line_type := nullif(pg_catalog.btrim(p_payload ->> 'lineType'), '');
  activation_text := nullif(pg_catalog.btrim(p_payload ->> 'activationText'), '');
  restoration_text := nullif(pg_catalog.btrim(p_payload ->> 'restorationText'), '');
  IF carrier IS NOT NULL AND (
    char_length(carrier) < 2
    OR char_length(carrier) > 80
    OR lower(carrier) = 'twilio'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'carrierName', 'live', false, 'forwardingVerified', false);
  END IF;
  IF telephone IS NOT NULL AND telephone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'customerTelephone', 'live', false, 'forwardingVerified', false);
  END IF;
  IF line_type IS NOT NULL AND line_type NOT IN ('landline', 'mobile', 'voip') THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'lineType', 'live', false, 'forwardingVerified', false);
  END IF;
  IF activation_text IS NOT NULL AND char_length(activation_text) > 1000 THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'activationText', 'live', false, 'forwardingVerified', false);
  END IF;
  IF restoration_text IS NOT NULL AND char_length(restoration_text) > 1000 THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'restorationText', 'live', false, 'forwardingVerified', false);
  END IF;
  IF mode = 'share' AND (
    carrier IS NULL
    OR telephone IS NULL
    OR line_type IS NULL
    OR line_type NOT IN ('landline', 'mobile', 'voip')
    OR coalesce(activation_text, '') ~* 'do not enable'
    OR coalesce(restoration_text, '') ~* 'do not enable'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  IF mode = 'record' AND (
    carrier IS NULL
    OR telephone IS NULL
    OR line_type IS NULL
    OR activation_text IS NULL
    OR restoration_text IS NULL
    OR activation_text ~* 'do not enable'
    OR restoration_text ~* 'do not enable'
    OR p_payload ->> 'provider' IS DISTINCT FROM 'twilio'
    OR p_payload ->> 'planStanding' IS DISTINCT FROM 'confirmed'
    OR jsonb_typeof(p_payload -> 'providerConfirmed') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'providerConfirmed' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_payload -> 'restorationConfirmed') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'restorationConfirmed' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_payload -> 'revertRecorded') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'revertRecorded' IS DISTINCT FROM 'true'::jsonb
  ) THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  fingerprint := pg_catalog.md5(jsonb_build_object(
    'operation', 'save_connection_preparation',
    'mode', mode,
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'carrier', carrier,
    'telephone', telephone,
    'lineType', line_type,
    'activation', activation_text,
    'restoration', restoration_text,
    'draftVersion', expected_version,
    'providerConfirmed', CASE WHEN mode = 'record' THEN p_payload -> 'providerConfirmed' ELSE NULL END,
    'restorationConfirmed', CASE WHEN mode = 'record' THEN p_payload -> 'restorationConfirmed' ELSE NULL END,
    'planStanding', CASE WHEN mode = 'record' THEN p_payload ->> 'planStanding' ELSE NULL END,
    'evidenceBasis', CASE WHEN mode = 'record' THEN p_payload ->> 'evidenceBasis' ELSE NULL END,
    'catalogueSlug', CASE WHEN mode = 'record' THEN p_payload ->> 'catalogueSlug' ELSE NULL END,
    'serviceName', CASE WHEN mode = 'record' THEN p_payload ->> 'serviceName' ELSE NULL END,
    'send', CASE WHEN p_payload ->> 'send' = 'true' THEN true ELSE false END
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict', 'live', false, 'forwardingVerified', false);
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
  IF p_payload ->> 'send' = 'true' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'operation', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    JOIN public.locations location
      ON location.id = entitlement.location_id
     AND location.business_id = sub.business_id
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
      AND location.id = chosen_location
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id AND config.location_id = chosen_location
  ORDER BY config.version DESC LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC LIMIT 1;
  IF telephone IS NOT NULL AND allocation.id IS NOT NULL AND telephone IS NOT DISTINCT FROM allocation.e164 THEN
    outcome := jsonb_build_object('status', 'invalid', 'field', 'customerTelephone', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF mode = 'draft' THEN
    SELECT saved.draft_version INTO stored_version
    FROM admin_private.commercial_connection_preparation_drafts saved
    WHERE saved.subscription_id = sub.id
      AND saved.location_id = chosen_location
      AND saved.configuration_version = current_version
    FOR UPDATE;
    IF stored_version IS DISTINCT FROM expected_version THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'draft', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    INSERT INTO admin_private.commercial_connection_preparation_drafts(
      subscription_id, location_id, configuration_version, carrier_name, business_e164,
      line_type, activation_text, restoration_text, draft_version, updated_by
    ) VALUES (
      sub.id, chosen_location, current_version, carrier, telephone, line_type, activation_text, restoration_text,
      coalesce(stored_version, 0) + 1, actor
    )
    ON CONFLICT (subscription_id, location_id, configuration_version) DO UPDATE SET
      carrier_name = EXCLUDED.carrier_name,
      business_e164 = EXCLUDED.business_e164,
      line_type = EXCLUDED.line_type,
      activation_text = EXCLUDED.activation_text,
      restoration_text = EXCLUDED.restoration_text,
      draft_version = EXCLUDED.draft_version,
      updated_at = pg_catalog.now(),
      updated_by = EXCLUDED.updated_by;
    outcome := jsonb_build_object(
      'status', 'ok',
      'mode', 'draft',
      'found', true,
      'draftVersion', coalesce(stored_version, 0) + 1,
      'live', false,
      'forwardingVerified', false,
      'draft', jsonb_build_object(
        'carrierName', carrier,
        'businessNumber', telephone,
        'lineType', line_type,
        'activationText', activation_text,
        'restorationText', restoration_text
      )
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.status = 'SHARED'
    AND instr_row.configuration_version = current_version
    AND instr_row.allocation_id = allocation.id
    AND instr_row.allocation_version = allocation.version
    AND instr_row.entitlement_id = allocation.entitlement_id
  ORDER BY instr_row.version DESC LIMIT 1;
  IF provision.entitlement_id IS NULL
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR provision.live_at IS NOT NULL
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR instruction.configuration_version IS DISTINCT FROM current_version
    OR instruction.allocation_id IS DISTINCT FROM allocation.id
    OR instruction.allocation_version IS DISTINCT FROM allocation.version
    OR allocation.e164 IS DISTINCT FROM instruction.e164
    OR NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = allocation.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.business_id = sub.business_id
        AND entitlement.location_id = chosen_location
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    )
    OR NOT EXISTS (
      SELECT 1
      FROM admin_private.commercial_receptionist_acceptances decision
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
  SELECT saved.draft_version INTO stored_version
  FROM admin_private.commercial_connection_preparation_drafts saved
  WHERE saved.subscription_id = sub.id
    AND saved.location_id = chosen_location
    AND saved.configuration_version = current_version
  FOR UPDATE;
  IF stored_version IS DISTINCT FROM expected_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'draft', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF mode = 'share' THEN
    chosen_service := nullif(pg_catalog.btrim(p_payload ->> 'serviceName'), '');
    chosen_slug := nullif(pg_catalog.btrim(p_payload ->> 'catalogueSlug'), '');
    IF chosen_slug IS NOT NULL AND chosen_slug !~ '^[a-z0-9-]{1,40}$' THEN
      chosen_slug := NULL;
    END IF;
    IF chosen_service IS NOT NULL AND char_length(chosen_service) > 80 THEN
      outcome := jsonb_build_object('status', 'invalid', 'field', 'serviceName', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    instruction_text := 'Follow the published ' || carrier
      || CASE WHEN chosen_service IS NULL THEN '' ELSE ' ' || chosen_service END
      || ' guide. Keep the original settings and restore them yourself. Do not change call forwarding until Telloya confirms the connection is ready.';
    restoration_text := 'Keep the original settings and restore them yourself.';
    IF pg_catalog.strpos(instruction_text, allocation.e164) > 0
      OR instruction_text ~* 'forward unanswered calls'
      OR instruction_text ~* 'do not enable'
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    attestation := 'The connection guide was shared in the customer portal. The answering number was not included. This does not verify forwarding or release the number.';
    evidence_basis := 'guide';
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
      'OPERATOR_ATTESTED', attestation, actor, p_request
    );
    INSERT INTO admin_private.commercial_connection_preparations(
      subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
      evidence_basis, catalogue_slug, service_name, restoration_text
    ) VALUES (
      sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true,
      'guide', chosen_slug, chosen_service, restoration_text
    );
    DELETE FROM admin_private.commercial_connection_preparation_drafts
    WHERE subscription_id = sub.id
      AND location_id = chosen_location
      AND configuration_version = current_version;
    outcome := jsonb_build_object(
      'status', 'ok', 'mode', 'share', 'instructionVersion', next_version,
      'released', false, 'live', false, 'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF mode = 'record' AND p_payload ->> 'evidenceBasis' = 'catalogue' THEN
    IF p_payload -> 'accountAttested' IS DISTINCT FROM 'true'::jsonb THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'attestation', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    evidence_basis := 'catalogue';
    chosen_slug := nullif(pg_catalog.btrim(p_payload ->> 'catalogueSlug'), '');
    chosen_service := nullif(pg_catalog.btrim(p_payload ->> 'serviceName'), '');
    declared_line := line_type;
    SELECT evidence.line_type, replace(evidence.activation_template, '{number}', allocation.e164), evidence.restoration_text, evidence.carrier_name
      INTO line_type, activation_text, restoration_text, evidence_carrier
    FROM admin_private.connection_service_evidence_v1() evidence
    WHERE evidence.catalogue_slug = chosen_slug
      AND evidence.service_name = chosen_service;
    IF allocation.id IS NULL OR activation_text IS NULL OR restoration_text IS NULL OR line_type IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'assistance', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF declared_line IS DISTINCT FROM line_type THEN
      outcome := jsonb_build_object('status', 'invalid', 'field', 'lineType', 'reason', 'mismatch', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF carrier IS DISTINCT FROM evidence_carrier THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'carrier', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    attestation := 'The operator attested the current ' || carrier || ' ' || chosen_service
      || ' service. This does not verify forwarding or release the number.';
  ELSIF mode = 'record' AND coalesce(p_payload ->> 'evidenceBasis', 'assisted') = 'assisted' THEN
    evidence_basis := 'assisted';
    chosen_slug := NULL;
    chosen_service := NULL;
    attestation := 'The operator recorded assisted connection notes for ' || carrier
      || '. This does not verify forwarding or release the number.';
  ELSE
    outcome := jsonb_build_object('status', 'denied', 'reason', 'operation', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  instruction_text := activation_text || E'\n\n' || restoration_text
    || E'\n\nForward unanswered calls to ' || allocation.e164 || '.';
  IF char_length(instruction_text) > 2000
  THEN
    outcome := jsonb_build_object(
      'status', CASE WHEN char_length(instruction_text) > 2000 THEN 'invalid' ELSE 'denied' END,
      'reason', CASE WHEN char_length(instruction_text) > 2000 THEN 'length' ELSE 'setup' END,
      'field', CASE WHEN char_length(instruction_text) > 2000 THEN 'activationText' ELSE NULL END,
      'live', false,
      'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF char_length(attestation) > 500 THEN
    outcome := jsonb_build_object('status', 'invalid', 'field', 'carrierName', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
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
    'OPERATOR_ATTESTED', attestation, actor, p_request
  );
  INSERT INTO admin_private.commercial_connection_preparations(
    subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
    evidence_basis, catalogue_slug, service_name, restoration_text
  ) VALUES (
    sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true,
    evidence_basis, chosen_slug, chosen_service, restoration_text
  );
  DELETE FROM admin_private.commercial_connection_preparation_drafts
  WHERE subscription_id = sub.id
    AND location_id = chosen_location
    AND configuration_version = current_version;
  outcome := jsonb_build_object(
    'status', 'ok',
    'mode', 'record',
    'instructionVersion', next_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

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
        'guideShared', release.id IS NULL AND guide.evidence_basis = 'guide',
        'guideAcknowledged', release.id IS NULL AND guide.evidence_basis = 'guide' AND coalesce(guide_event.acknowledged, false),
        'stage', CASE
          WHEN acceptance.decision IS DISTINCT FROM 'accepted' THEN 'before_acceptance'
          WHEN release.id IS NULL AND guide.evidence_basis = 'guide' AND coalesce(guide_event.acknowledged, false) THEN 'guide_acknowledged'
          WHEN release.id IS NULL AND guide.evidence_basis = 'guide' THEN 'ready'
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
          WHEN release.id IS NULL AND guide.evidence_basis = 'guide' AND instruction.carrier_known THEN instruction.carrier_name
          WHEN release.id IS NOT NULL AND instruction.carrier_known THEN instruction.carrier_name
          ELSE NULL
        END,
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
      SELECT preparation.evidence_basis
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


COMMENT ON FUNCTION public.customer_portal_connection_v1(text, text) IS
  'Signed-in customer view of telephone connection. A shared guide is visible without the answering number. The number is returned only for a current controlled-test release. Confirmation is not verification, and this read never reports the service as live.';

