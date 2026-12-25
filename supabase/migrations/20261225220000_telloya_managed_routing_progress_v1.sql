-- Telloya Managed Business Number provision progress.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261225220000 to hosted DEV.
-- Do not apply 20261225220000 to Production.
-- Additive. Does not rewrite 20261225200000 on disk. Does not send mail,
-- charge overage, change VoIPline, Retell, Stripe, or AWS. Does not
-- manufacture commercial_agent_test_evidence. Does not mark the service live
-- or bypass customer approval.
-- Managed Business Number AI configuration leaves the provision at
-- NUMBER_REQUIRED because there is no Twilio allocation. Controlled routing
-- evidence on the dedicated DID is the QA that may move that provision to
-- AWAITING_CONFIRMATION. Standard Twilio journeys stay on
-- commercial_agent_test_evidence and are not advanced by this file.
-- An authorised Admin reconcile repairs already-passed setups, including
-- Oakfield Garage, without a repeat live call or a manual SQL update.

BEGIN;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_advance_awaiting_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
DECLARE
  sub public.commercial_subscriptions;
  provision public.service_provisions;
  config_version integer;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN;
  END IF;
  PERFORM admin_private.telloya_managed_routing_lock_v1(p_subscription);
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = p_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  IF provision.entitlement_id IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_activation_controls hold
    WHERE hold.subscription_id = p_subscription
      AND hold.location_id = p_location
      AND hold.business_id = sub.business_id
      AND hold.state = 'suspended'
  ) THEN
    RETURN;
  END IF;
  IF provision.live_at IS NOT NULL OR provision.state = 'LIVE' THEN
    RETURN;
  END IF;
  IF provision.customer_confirmed_at IS NOT NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.id = provision.entitlement_id
      AND entitlement.commercial_subscription_id = p_subscription
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.location_id = p_location
      AND entitlement.business_id = sub.business_id
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
  ) THEN
    RETURN;
  END IF;
  SELECT config.version INTO config_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = p_location
    AND config.customer_id = sub.customer_id
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF config_version IS NULL
    OR NOT admin_private.telloya_managed_routing_evidence_complete_v1(
      p_subscription, p_location, config_version
    )
  THEN
    RETURN;
  END IF;
  IF provision.state IN (
    'NUMBER_REQUIRED',
    'FORWARDING_REQUIRED',
    'TEST_REQUIRED',
    'READY_FOR_PROVIDER_VERIFICATION'
  ) THEN
    UPDATE public.service_provisions provision_row
    SET state = 'AWAITING_CONFIRMATION',
        record_version = provision_row.record_version + 1,
        updated_at = pg_catalog.now()
    WHERE provision_row.entitlement_id = provision.entitlement_id
      AND provision_row.live_at IS NULL
      AND provision_row.customer_confirmed_at IS NULL
      AND provision_row.state IN (
        'NUMBER_REQUIRED',
        'FORWARDING_REQUIRED',
        'TEST_REQUIRED',
        'READY_FOR_PROVIDER_VERIFICATION'
      );
  ELSIF provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
    RETURN;
  END IF;
  UPDATE admin_private.telloya_managed_number_setup setup
  SET destination_verified = true
  WHERE setup.subscription_id = p_subscription
    AND setup.destination_verified IS DISTINCT FROM true
    AND setup.configuration_status = 'configured'
    AND setup.assigned_number_e164 IS NOT NULL
    AND setup.destination_mobile_e164 IS NOT NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_advance_awaiting_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_managed_routing_advance_awaiting_v1(uuid, uuid) IS
  'Moves a Managed Business Number provision to AWAITING_CONFIRMATION when the current provider binding, dedicated number, destination mobile, published agent, and all four controlled routing facets are valid. Locks the subscription, setup, and provision. Refuses suspended, ineligible, live, or already-confirmed services and does not set destination_verified unless the provision is eligible. NUMBER_REQUIRED is included because managed-number customers do not receive a Twilio allocation. Does not set LIVE or customer_confirmed_at. Standard Twilio journeys are not advanced.';

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_reconcile_progress_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
DECLARE
  sub public.commercial_subscriptions;
  provision public.service_provisions;
  config_version integer;
  prior_state text;
  advanced boolean := false;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'missing', 'live', false);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'not_managed_number',
      'live', false
    );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.locations loc
    WHERE loc.id = p_location AND loc.business_id = sub.business_id
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'location', 'live', false);
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_activation_controls hold
    WHERE hold.subscription_id = p_subscription
      AND hold.location_id = p_location
      AND hold.business_id = sub.business_id
      AND hold.state = 'suspended'
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'suspended', 'live', false);
  END IF;
  PERFORM admin_private.telloya_managed_routing_lock_v1(p_subscription);
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = p_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  IF provision.entitlement_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.id = provision.entitlement_id
      AND entitlement.commercial_subscription_id = p_subscription
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.location_id = p_location
      AND entitlement.business_id = sub.business_id
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'entitlement', 'live', false);
  END IF;
  IF provision.entitlement_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'entitlement', 'live', false);
  END IF;
  IF provision.live_at IS NOT NULL OR provision.state = 'LIVE' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'live',
      'provisionState', provision.state,
      'live', true
    );
  END IF;
  IF provision.customer_confirmed_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'already_confirmed',
      'provisionState', provision.state,
      'live', false
    );
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.id = provision.entitlement_id
      AND entitlement.commercial_subscription_id = p_subscription
      AND entitlement.business_id = sub.business_id
      AND entitlement.location_id = p_location
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'entitlement',
      'provisionState', provision.state,
      'live', false
    );
  END IF;
  SELECT config.version INTO config_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = p_location
    AND config.customer_id = sub.customer_id
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF config_version IS NULL
    OR NOT admin_private.telloya_managed_routing_evidence_complete_v1(
      p_subscription, p_location, config_version
    )
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', CASE
        WHEN EXISTS (
          SELECT 1
          FROM admin_private.telloya_managed_routing_current_binding_v1(p_subscription, p_location) binding
          WHERE binding.verified
        ) THEN 'incomplete_evidence'
        ELSE 'stale_binding'
      END,
      'provisionState', provision.state,
      'live', false
    );
  END IF;
  prior_state := provision.state;
  PERFORM admin_private.telloya_managed_routing_advance_awaiting_v1(p_subscription, p_location);
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.entitlement_id = provision.entitlement_id;
  advanced := prior_state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
    AND provision.state = 'AWAITING_CONFIRMATION';
  IF provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'setup',
      'provisionState', provision.state,
      'live', false
    );
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'status', 'ok',
    'reason', CASE WHEN advanced THEN 'advanced' ELSE 'already_awaiting' END,
    'provisionState', provision.state,
    'advanced', advanced,
    'live', false
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_reconcile_progress_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_managed_routing_reconcile_progress_v1(uuid, uuid) IS
  'Idempotent Managed Business Number repair: when the current binding and all required controlled routing evidence are valid, move NUMBER_REQUIRED (or an earlier setup state) to AWAITING_CONFIRMATION. Rejects Twilio journeys, stale bindings, incomplete evidence, suspended locations, confirmed or live services, and other customers. Does not set LIVE.';

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_reconcile_progress_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_expected_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  chosen_location uuid;
  outcome jsonb;
BEGIN
  actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF actor IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_expected_version IS NULL OR p_expected_version < 1
    OR p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false);
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := pg_catalog.md5(pg_catalog.jsonb_build_object(
    'operation', 'reconcile_managed_routing_progress',
    'subscription', p_subscription,
    'version', p_expected_version,
    'location', chosen_location
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (
    SELECT session.created_at
    FROM public.admin_sessions session
    WHERE session.token_hash = p_token
    LIMIT 1
  ) < pg_catalog.now() - interval '30 minutes' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'reauth_required', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(p_subscription);
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'missing', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'not_managed_number',
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup
  WHERE subscription_id = p_subscription;
  IF setup.subscription_id IS NULL OR setup.record_version IS DISTINCT FROM p_expected_version THEN
    outcome := pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  outcome := admin_private.telloya_managed_routing_reconcile_progress_v1(p_subscription, chosen_location);
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_reconcile_progress_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_reconcile_progress_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_reconcile_progress_v1(text, uuid, uuid, integer, jsonb) IS
  'Authorised Admin repair of a Managed Business Number provision that already has current provider binding, configuration, and controlled routing evidence but remains NUMBER_REQUIRED. Idempotent. Does not require a repeat live call or a manual SQL update. Does not mark the service live or bypass customer approval.';

CREATE OR REPLACE FUNCTION public.admin_commercial_receptionist_demonstration_v1(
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
  expected_demo integer;
  operation text;
  v_arranged_for timestamptz;
  note_text text;
  demo admin_private.commercial_receptionist_demonstrations;
  provision public.service_provisions;
  passed boolean;
  outcome jsonb;
  changed boolean := false;
  notice text := 'none';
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
  IF operation NOT IN ('arrange', 'complete', 'request_approval')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'demonstrationVersion') !~ '^[0-9]+$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  expected_demo := (p_payload ->> 'demonstrationVersion')::integer;
  IF p_payload ? 'staffNote' AND jsonb_typeof(p_payload -> 'staffNote') IS DISTINCT FROM 'string' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  note_text := nullif(pg_catalog.btrim(p_payload ->> 'staffNote'), '');
  IF note_text IS NOT NULL AND char_length(note_text) > 500 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF operation = 'arrange' AND p_payload ? 'arrangedFor' AND p_payload ->> 'arrangedFor' IS NOT NULL THEN
    IF (p_payload ->> 'arrangedFor') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?$' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    v_arranged_for := (p_payload ->> 'arrangedFor')::timestamptz;
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', operation,
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'demonstrationVersion', expected_demo,
    'arrangedFor', p_payload ->> 'arrangedFor',
    'staffNote', note_text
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
  PERFORM admin_private.telloya_managed_routing_lock_v1(sub.id);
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
  SELECT admin_private.current_receptionist_qa_passed_v1(
    sub.id, chosen_location, current_version
  ) INTO passed;
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version
  FOR UPDATE;
  IF current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF coalesce(demo.record_version, 0) IS DISTINCT FROM expected_demo THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'demonstrationVersion', coalesce(demo.record_version, 0));
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF provision.entitlement_id IS NULL
    OR NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.business_id = sub.business_id
        AND entitlement.location_id = chosen_location
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = sub.id
  ) AND EXISTS (
    SELECT 1
    FROM admin_private.telloya_activation_controls hold
    WHERE hold.subscription_id = sub.id
      AND hold.location_id = chosen_location
      AND hold.business_id = sub.business_id
      AND hold.state = 'suspended'
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'suspended', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = sub.id
  )
    AND operation = 'arrange'
    AND provision.live_at IS NULL
    AND provision.customer_confirmed_at IS NULL
    AND provision.state IN (
      'NUMBER_REQUIRED',
      'FORWARDING_REQUIRED',
      'TEST_REQUIRED',
      'READY_FOR_PROVIDER_VERIFICATION'
    )
  THEN
    outcome := admin_private.telloya_managed_routing_reconcile_progress_v1(sub.id, chosen_location);
    IF outcome ->> 'status' IS DISTINCT FROM 'ok' THEN
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    SELECT * INTO provision
    FROM public.service_provisions provision_row
    WHERE provision_row.location_id = chosen_location
      AND provision_row.business_id = sub.business_id
    FOR UPDATE;
  END IF;
  IF provision.entitlement_id IS NULL
    OR passed IS DISTINCT FROM true
    OR (
      provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
      AND NOT (
        operation = 'request_approval'
        AND provision.state = 'READY_FOR_PROVIDER_VERIFICATION'
        AND provision.live_at IS NULL
      )
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'arrange' THEN
    IF demo.id IS NULL THEN
      INSERT INTO admin_private.commercial_receptionist_demonstrations (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        status, arranged_for, staff_note
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        'arranged', v_arranged_for, note_text
      ) RETURNING * INTO demo;
      changed := true;
    ELSIF demo.status = 'arranged'
      AND (
        (p_payload ? 'arrangedFor' AND demo.arranged_for IS DISTINCT FROM v_arranged_for)
        OR (p_payload ? 'staffNote' AND demo.staff_note IS DISTINCT FROM note_text)
      )
    THEN
      UPDATE admin_private.commercial_receptionist_demonstrations recorded
      SET arranged_for = CASE WHEN p_payload ? 'arrangedFor' THEN v_arranged_for ELSE recorded.arranged_for END,
          staff_note = CASE WHEN p_payload ? 'staffNote' THEN note_text ELSE recorded.staff_note END,
          record_version = recorded.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE recorded.id = demo.id
      RETURNING * INTO demo;
      changed := true;
    ELSIF demo.status NOT IN ('arranged', 'completed', 'approval_requested') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
  ELSIF operation = 'complete' THEN
    IF demo.id IS NULL OR demo.status NOT IN ('arranged', 'completed', 'approval_requested') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF demo.status = 'arranged' THEN
      UPDATE admin_private.commercial_receptionist_demonstrations recorded
      SET status = 'completed',
          completed_at = pg_catalog.now(),
          staff_note = CASE WHEN p_payload ? 'staffNote' AND note_text IS NOT NULL THEN note_text ELSE recorded.staff_note END,
          record_version = recorded.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE recorded.id = demo.id
      RETURNING * INTO demo;
      changed := true;
    END IF;
  ELSE
    IF demo.id IS NULL OR demo.status NOT IN ('completed', 'approval_requested') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF demo.status = 'completed' THEN
      IF provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
        outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      UPDATE admin_private.commercial_receptionist_demonstrations recorded
      SET status = 'approval_requested',
          record_version = recorded.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE recorded.id = demo.id
      RETURNING * INTO demo;
      changed := true;
    END IF;
    notice := admin_private.queue_receptionist_review_notice_v1(demo.id, actor);
  END IF;
  IF changed THEN
    INSERT INTO admin_private.commercial_receptionist_review_events (
      subscription_id, location_id, actor_id, customer_id, request_id, operation, configuration_version
    ) VALUES (
      sub.id, chosen_location, actor, sub.customer_id, p_request,
      CASE operation
        WHEN 'arrange' THEN 'arrange_demonstration'
        WHEN 'complete' THEN 'complete_demonstration'
        ELSE 'request_approval'
      END,
      current_version
    );
  ELSIF notice = 'queued' THEN
    INSERT INTO admin_private.commercial_receptionist_review_events (
      subscription_id, location_id, actor_id, customer_id, request_id, operation, configuration_version
    ) VALUES (
      sub.id, chosen_location, actor, sub.customer_id, p_request,
      'queue_review_notice', current_version
    );
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', operation,
    'demonstrationStatus', demo.status,
    'demonstrationVersion', demo.record_version,
    'configurationVersion', current_version,
    'arrangedFor', demo.arranged_for,
    'completedAt', demo.completed_at,
    'notification', CASE
      WHEN operation IS DISTINCT FROM 'request_approval' THEN 'none'
      WHEN notice IN ('queued', 'already_queued') THEN 'queued'
      ELSE notice
    END,
    'testPassed', true,
    'customerAccepted', false,
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_receptionist_demonstration_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_receptionist_demonstration_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_receptionist_demonstration_v1(text, uuid, uuid, integer, jsonb) IS
  'Records an offline customer demonstration and asks the authorised customer to approve the current configuration in Setup Centre. Retrying request_approval after a current-cycle acceptance stays approval_requested and does not send another notice. A draft notice template is not dispatched. This does not place a call, buy a number, enable forwarding, or activate the receptionist. For Managed Business Number agreements, Arrange demonstration repairs a passed NUMBER_REQUIRED provision to AWAITING_CONFIRMATION only after configuration version, demonstration version, entitlement, suspension, and the permitted operation are valid. Complete and request_approval do not run that reconcile. A denied reconcile does not mutate the provision. It does not mark the service live.';

COMMIT;
