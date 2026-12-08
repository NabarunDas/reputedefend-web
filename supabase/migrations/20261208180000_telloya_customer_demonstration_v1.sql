-- Source-only. Do not apply 20261208180000 to hosted DEV or Production.
-- Do not replay 20261208150000. Clean DEV already has 147 migrations ending at 20261208150000.
-- Customer demonstration and final receptionist acceptance follow a verified internal test.
-- Acceptance is tied to the published configuration version. It does not activate the receptionist,
-- place a provider call, buy a number, or enable forwarding.
-- A review notice is queued only after SETUP_RECEPTIONIST_REVIEW is approved and the
-- recipient is on the existing DEV mail allowlist. This file does not approve that
-- template, does not enable dispatch, and does not call the mail provider.

CREATE TABLE admin_private.commercial_receptionist_demonstrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  status text NOT NULL CHECK (status IN ('arranged', 'completed', 'approval_requested')),
  arranged_for timestamptz,
  completed_at timestamptz,
  staff_note text CHECK (staff_note IS NULL OR char_length(staff_note) BETWEEN 1 AND 500),
  notification_communication_id uuid,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_receptionist_demonstrations_version_key
    UNIQUE (subscription_id, location_id, configuration_version)
);

CREATE TABLE admin_private.commercial_receptionist_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  decision text NOT NULL CHECK (decision IN ('accepted', 'changes_requested')),
  comment text CHECK (comment IS NULL OR char_length(comment) BETWEEN 1 AND 2000),
  request_id uuid NOT NULL UNIQUE,
  decided_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_receptionist_acceptances_version_key
    UNIQUE (subscription_id, location_id, configuration_version),
  CONSTRAINT commercial_receptionist_acceptances_changes_comment CHECK (
    decision IS DISTINCT FROM 'changes_requested' OR char_length(comment) >= 12
  )
);

CREATE TABLE admin_private.commercial_receptionist_review_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subscription_id uuid NOT NULL,
  location_id uuid NOT NULL,
  actor_id uuid,
  customer_id uuid,
  request_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN (
    'arrange_demonstration', 'complete_demonstration', 'request_approval', 'queue_review_notice',
    'accept_receptionist', 'request_changes', 'revise_configuration'
  )),
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.commercial_receptionist_demonstrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_receptionist_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_receptionist_review_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_receptionist_demonstrations FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_receptionist_acceptances FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_receptionist_review_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE admin_private.commercial_receptionist_review_events_id_seq FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_receptionist_acceptances_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.commercial_receptionist_acceptances
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

CREATE TRIGGER commercial_receptionist_review_events_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.commercial_receptionist_review_events
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

ALTER TABLE admin_private.commercial_configuration_events
  DROP CONSTRAINT commercial_configuration_events_operation_check;
ALTER TABLE admin_private.commercial_configuration_events
  ADD CONSTRAINT commercial_configuration_events_operation_check CHECK (operation IN (
    'confirm_ai_configuration', 'preferences_superseded', 'revise_published_configuration'
  ));

CREATE FUNCTION admin_private.commercial_receptionist_review_projection_v1(p_subscription uuid)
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

REVOKE ALL ON FUNCTION admin_private.commercial_receptionist_review_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_receptionist_review_projection_v1(uuid) IS
  'Projects customer demonstration and receptionist acceptance for the current published configuration. Internal QA is not customer acceptance. This does not activate a service.';

CREATE FUNCTION public.admin_commercial_receptionist_demonstration_v1(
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
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_agent_test_evidence evidence
    WHERE evidence.subscription_id = sub.id
      AND evidence.location_id = chosen_location
      AND evidence.configuration_version = current_version
      AND evidence.outcome = 'VERIFIED_PASSED'
  ) INTO passed;
  IF provision.entitlement_id IS NULL
    OR current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
    OR passed IS DISTINCT FROM true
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
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version
  FOR UPDATE;
  IF coalesce(demo.record_version, 0) IS DISTINCT FROM expected_demo THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'demonstrationVersion', coalesce(demo.record_version, 0));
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
  'Records an offline customer demonstration and asks the authorised customer to approve the current configuration in Setup Centre. A draft notice template is not dispatched. This does not place a call, buy a number, enable forwarding, or activate the receptionist.';

CREATE FUNCTION public.customer_portal_receptionist_review_v1(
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
    'internalQa', location ->> 'internalQa',
    'demonstrationStatus', location ->> 'demonstrationStatus',
    'arrangedFor', location -> 'arrangedFor',
    'acceptanceStatus', location ->> 'acceptanceStatus',
    'acceptanceComment', location ->> 'acceptanceComment'
  ) ORDER BY location ->> 'locationName'), '[]'::jsonb)
  INTO locations
  FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location
  WHERE location ->> 'internalQa' = 'passed';
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'product', context ->> 'product',
    'locations', locations,
    'live', false,
    'forwardingVerified', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_receptionist_review_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_receptionist_review_v1(text, text)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_receptionist_review_v1(text, text) IS
  'Signed-in customer view of a receptionist that has passed internal testing. It does not expose staff notes, provider call identifiers, or a public test link, and it does not say the receptionist is answering live calls.';

CREATE FUNCTION public.customer_portal_receptionist_decision_v1(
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
  decision text;
  comment text;
  demo admin_private.commercial_receptionist_demonstrations;
  existing admin_private.commercial_receptionist_acceptances;
  provision public.service_provisions;
  ready_count integer;
  location_count integer;
  outcome jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  decision := p_payload ->> 'decision';
  comment := nullif(pg_catalog.btrim(p_payload ->> 'comment'), '');
  IF decision NOT IN ('accepted', 'changes_requested')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (decision = 'changes_requested' AND (comment IS NULL OR char_length(comment) < 12 OR char_length(comment) > 2000))
    OR (decision = 'accepted' AND comment IS NOT NULL AND char_length(comment) > 2000)
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'decision', decision,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'comment', comment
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
    outcome := jsonb_build_object('status', coalesce(context ->> 'status', 'unavailable'));
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    outcome := jsonb_build_object('status', 'forbidden');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receptionist-review:' || (context ->> 'subscriptionId'), 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.state IS DISTINCT FROM 'ACTIVE'
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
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
    AND config.customer_id = customer
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF provision.entitlement_id IS NULL
    OR current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
    OR NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        AND entitlement.component_code = 'TELLOYA'
    )
    OR NOT EXISTS (
      SELECT 1
      FROM admin_private.commercial_agent_test_evidence evidence
      WHERE evidence.subscription_id = sub.id
        AND evidence.location_id = chosen_location
        AND evidence.configuration_version = current_version
        AND evidence.outcome = 'VERIFIED_PASSED'
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version;
  IF demo.status IS DISTINCT FROM 'approval_requested' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO existing
  FROM admin_private.commercial_receptionist_acceptances recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version;
  IF existing.id IS NOT NULL THEN
    IF existing.decision IS DISTINCT FROM decision THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSE
      outcome := jsonb_build_object('status', 'ok', 'decision', existing.decision, 'alreadyRecorded', true, 'live', false);
    END IF;
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_receptionist_acceptances (
    subscription_id, customer_id, business_id, location_id, configuration_version, decision, comment, request_id
  ) VALUES (
    sub.id, customer, sub.business_id, chosen_location, current_version, decision, comment, p_request
  );
  INSERT INTO admin_private.commercial_receptionist_review_events (
    subscription_id, location_id, customer_id, request_id, operation, configuration_version
  ) VALUES (
    sub.id, chosen_location, customer, p_request,
    CASE WHEN decision = 'accepted' THEN 'accept_receptionist' ELSE 'request_changes' END,
    current_version
  );
  IF decision = 'accepted' THEN
    UPDATE public.service_provisions provision_row
    SET customer_confirmed_at = pg_catalog.now()
    WHERE provision_row.entitlement_id = provision.entitlement_id
      AND provision_row.state = 'AWAITING_CONFIRMATION'
      AND provision_row.customer_confirmed_at IS NULL
      AND provision_row.live_at IS NULL;
    SELECT count(*)::integer,
           count(*) FILTER (
             WHERE acceptance.decision = 'accepted'
               AND evidence.outcome = 'VERIFIED_PASSED'
               AND evidence.configuration_version = config.version
               AND provision_row.customer_confirmed_at IS NOT NULL
               AND provision_row.state = 'AWAITING_CONFIRMATION'
               AND provision_row.live_at IS NULL
           )::integer
    INTO location_count, ready_count
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row ON provision_row.entitlement_id = entitlement.id
    JOIN LATERAL (
      SELECT recorded.version
      FROM admin_private.commercial_location_configurations recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = entitlement.location_id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN admin_private.commercial_receptionist_acceptances acceptance
      ON acceptance.subscription_id = sub.id
     AND acceptance.location_id = entitlement.location_id
     AND acceptance.configuration_version = config.version
    LEFT JOIN LATERAL (
      SELECT recorded.outcome, recorded.configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = entitlement.location_id
        AND recorded.configuration_version = config.version
        AND recorded.outcome = 'VERIFIED_PASSED'
      ORDER BY recorded.version DESC
      LIMIT 1
    ) evidence ON true
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE');
    IF location_count > 0 AND ready_count = location_count THEN
      UPDATE public.service_provisions provision_row
      SET state = 'READY_FOR_PROVIDER_VERIFICATION'
      WHERE provision_row.entitlement_id IN (
        SELECT entitlement.id
        FROM public.product_entitlements entitlement
        WHERE entitlement.commercial_subscription_id = sub.id
          AND entitlement.component_code = 'TELLOYA'
          AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      )
        AND provision_row.state = 'AWAITING_CONFIRMATION'
        AND provision_row.customer_confirmed_at IS NOT NULL
        AND provision_row.live_at IS NULL;
    END IF;
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'decision', decision,
    'configurationVersion', current_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_receptionist_decision_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_receptionist_decision_v1(text, uuid, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_receptionist_decision_v1(text, uuid, jsonb) IS
  'Records the authorised customer decision for one location and the current published configuration. Acceptance of every applicable location may move AWAITING_CONFIRMATION to READY_FOR_PROVIDER_VERIFICATION. It does not set LIVE, enable forwarding, or place a call. Preference confirmation is a different record.';

CREATE FUNCTION public.admin_commercial_revise_published_configuration_v1(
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
  current_config admin_private.commercial_location_configurations;
  provision public.service_provisions;
  acceptance admin_private.commercial_receptionist_acceptances;
  agent text;
  revision text;
  published_attestation text;
  new_version integer;
  new_fingerprint text;
  attempts_before integer;
  allocated_before timestamptz;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'provisionVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'agentRef') !~ '^[A-Za-z0-9_-]{8,128}$'
    OR char_length(coalesce(p_payload ->> 'revision', '')) NOT BETWEEN 4 AND 128
    OR char_length(pg_catalog.btrim(coalesce(p_payload ->> 'attestation', ''))) NOT BETWEEN 20 AND 500
    OR (p_payload ->> 'staffConfirmed') IS DISTINCT FROM 'true'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  agent := p_payload ->> 'agentRef';
  revision := p_payload ->> 'revision';
  published_attestation := pg_catalog.btrim(p_payload ->> 'attestation');
  fingerprint := md5(jsonb_build_object(
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'provisionVersion', (p_payload ->> 'provisionVersion')::integer,
    'agent', agent,
    'revision', revision,
    'attestation', published_attestation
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
  PERFORM pg_advisory_xact_lock(hashtextextended('telloya-voice-agent:' || agent, 0));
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
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO current_config
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.customer_id = sub.customer_id
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1
  FOR UPDATE;
  SELECT * INTO acceptance
  FROM admin_private.commercial_receptionist_acceptances recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_config.version
    AND recorded.decision = 'changes_requested';
  SELECT count(*)::integer INTO attempts_before
  FROM admin_private.commercial_agent_test_attempts attempt
  WHERE attempt.subscription_id = sub.id
    AND attempt.location_id = chosen_location;
  allocated_before := provision.number_allocated_at;
  IF provision.entitlement_id IS NULL
    OR current_config.id IS NULL
    OR acceptance.id IS NULL
    OR current_config.version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.record_version IS DISTINCT FROM (p_payload ->> 'provisionVersion')::integer
    OR provision.state NOT IN ('AWAITING_CONFIRMATION', 'TEST_REQUIRED')
    OR provision.number_allocated_at IS NULL
    OR provision.forwarding_instructed_at IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.provider_binding_ref IS NULL
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_agent_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.agent_ref = agent
      AND (
        owner.customer_id IS DISTINCT FROM sub.customer_id
        OR owner.business_id IS DISTINCT FROM sub.business_id
        OR owner.location_id IS DISTINCT FROM chosen_location
        OR owner.subscription_id IS DISTINCT FROM sub.id
        OR owner.environment IS DISTINCT FROM current_config.environment
      )
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'provider');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  new_version := current_config.version + 1;
  new_fingerprint := md5(concat_ws('|',
    current_config.preference_id::text, current_config.preference_version::text,
    current_config.environment, agent, revision, current_config.chosen_voice, current_config.chosen_language,
    new_version::text
  ));
  INSERT INTO admin_private.commercial_location_configurations (
    subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
    preference_id, preference_version, version, business_name, location_name, timezone,
    opening_hours, exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions,
    callback_windows, urgent_rules, direct_contact_rules, special_instructions, voice_presentation,
    accent, spoken_language, additional_languages, pronunciation_notes, provider, environment,
    agent_ref, provider_revision, configuration_fingerprint, chosen_voice, chosen_language,
    verification_basis, attestation, recorded_by, request_id
  )
  SELECT subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         preference_id, preference_version, new_version, business_name, location_name, timezone,
         opening_hours, exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions,
         callback_windows, urgent_rules, direct_contact_rules, special_instructions, voice_presentation,
         accent, spoken_language, additional_languages, pronunciation_notes, provider, environment,
         agent, revision, new_fingerprint, chosen_voice, chosen_language,
         'OPERATOR_ATTESTED', published_attestation, actor, p_request
  FROM admin_private.commercial_location_configurations config
  WHERE config.id = current_config.id;
  INSERT INTO admin_private.commercial_provider_agent_owners (
    provider, agent_ref, environment, customer_id, business_id, location_id, subscription_id
  ) VALUES (
    'telloya_voice', agent, current_config.environment, sub.customer_id, sub.business_id, chosen_location, sub.id
  )
  ON CONFLICT (provider, agent_ref) DO UPDATE
  SET environment = admin_private.commercial_provider_agent_owners.environment
  WHERE admin_private.commercial_provider_agent_owners.customer_id = EXCLUDED.customer_id
    AND admin_private.commercial_provider_agent_owners.business_id = EXCLUDED.business_id
    AND admin_private.commercial_provider_agent_owners.location_id = EXCLUDED.location_id
    AND admin_private.commercial_provider_agent_owners.subscription_id = EXCLUDED.subscription_id
    AND admin_private.commercial_provider_agent_owners.environment = EXCLUDED.environment;
  UPDATE public.service_provisions provision_row
  SET state = 'TEST_REQUIRED',
      provider_test_call_ref = NULL,
      provider_test_outcome = NULL,
      agent_test_passed_at = NULL,
      customer_confirmed_at = NULL
  WHERE provision_row.entitlement_id = provision.entitlement_id
    AND provision_row.number_allocated_at IS NOT DISTINCT FROM allocated_before
    AND provision_row.forwarding_instructed_at IS NOT NULL
    AND provision_row.provider_binding_ref IS NOT NULL
    AND provision_row.live_at IS NULL
    AND provision_row.state IN ('AWAITING_CONFIRMATION', 'TEST_REQUIRED');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'published configuration revision changed a protected service field';
  END IF;
  INSERT INTO admin_private.commercial_configuration_events (
    configuration_id, subscription_id, location_id, actor_id, request_id, operation, version
  )
  SELECT config.id, sub.id, chosen_location, actor, p_request, 'revise_published_configuration', new_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.version = new_version;
  INSERT INTO admin_private.commercial_receptionist_review_events (
    subscription_id, location_id, actor_id, customer_id, request_id, operation, configuration_version
  ) VALUES (
    sub.id, chosen_location, actor, sub.customer_id, p_request, 'revise_configuration', new_version
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'configurationVersion', new_version,
    'attemptCount', attempts_before,
    'numberPreserved', true,
    'testPassed', false,
    'customerAccepted', false,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_revise_published_configuration_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_revise_published_configuration_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_revise_published_configuration_v1(text, uuid, uuid, integer, jsonb) IS
  'Appends a published configuration version after a customer change request and number allocation. The recorded telephone allocation stays. Earlier QA and acceptance no longer apply to the new version. Attempt history is kept. Retell is not called, and the service is not activated.';

ALTER TABLE public.communications DROP CONSTRAINT communications_template_check;
ALTER TABLE public.communications ADD CONSTRAINT communications_template_check CHECK (
  (lifecycle IS NULL AND template_key IS NULL AND template_version IS NULL)
  OR (lifecycle IS NOT NULL AND template_key IN (
    'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
    'GUIDED_PAYMENT_REQUEST', 'PAYMENT_CONFIRMATION', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION',
    'MANAGED_PROGRESS', 'MANAGED_RESULT', 'MANAGED_INVOICE', 'MANAGED_COMPLETION',
    'CUSTOMER_PORTAL_INVITATION', 'TELLOYA_OFFER',
    'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 'SETUP_CONSULTATION_ARRANGED',
    'SETUP_CONSULTATION_RESCHEDULED', 'SETUP_CONSULTATION_CANCELLED',
    'SETUP_PREFERENCES_READY', 'SETUP_PREFERENCES_CONFIRMED',
    'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW'
  ) AND template_version >= 1)
);

ALTER TABLE admin_private.communication_templates DROP CONSTRAINT communication_templates_key_check;
ALTER TABLE admin_private.communication_templates ADD CONSTRAINT communication_templates_key_check
  CHECK (template_key IN (
    'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
    'GUIDED_PAYMENT_REQUEST', 'PAYMENT_CONFIRMATION', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION',
    'MANAGED_PROGRESS', 'MANAGED_RESULT', 'MANAGED_INVOICE', 'MANAGED_COMPLETION',
    'CUSTOMER_PORTAL_INVITATION', 'TELLOYA_OFFER',
    'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 'SETUP_CONSULTATION_ARRANGED',
    'SETUP_CONSULTATION_RESCHEDULED', 'SETUP_CONSULTATION_CANCELLED',
    'SETUP_PREFERENCES_READY', 'SETUP_PREFERENCES_CONFIRMED',
    'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW'
  ));

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES (
  'SETUP_RECEPTIONIST_REVIEW', 1, 'Receptionist ready for review',
  'Your Telloya receptionist is ready for your review',
  E'Hello,\n\nYour receptionist has passed its internal conversation test and is ready for you to review in Setup Centre. You can say you are happy with it, or ask for changes.\n\nThis is not a live telephone service. The receptionist is not answering your business calls yet.\n\nTelloya',
  'DRAFT',
  'Catalogue row for receptionist review. Approval uses the settings command. This migration does not approve the template, add a mail allowlist row, enable dispatch, or call the provider. Until an operator approves SETUP_RECEPTIONIST_REVIEW, the customer sees the review in Setup Centre and no email is queued.'
);

-- A subscription-scoped review notice uses the same parent shape as a Telloya offer.
ALTER TABLE public.communications DROP CONSTRAINT communications_invitation_case_check;
ALTER TABLE public.communications ADD CONSTRAINT communications_invitation_case_check CHECK (
  (
    template_key IS DISTINCT FROM 'CUSTOMER_PORTAL_INVITATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_OFFER'
    AND template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED'
    AND template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    AND case_id IS NOT NULL
    AND invitation_request_id IS NULL
    AND invitation_generation IS NULL
    AND commercial_subscription_id IS NULL
  )
  OR (
    template_key = 'CUSTOMER_PORTAL_INVITATION'
    AND case_id IS NULL
    AND customer_id IS NOT NULL
    AND invitation_request_id IS NOT NULL
    AND invitation_generation BETWEEN 1 AND 3
    AND link_key_version >= 1
    AND commercial_subscription_id IS NULL
  )
  OR (
    template_key IN ('TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW')
    AND case_id IS NULL
    AND customer_id IS NOT NULL
    AND business_id IS NOT NULL
    AND commercial_subscription_id IS NOT NULL
    AND invitation_request_id IS NULL
    AND invitation_generation IS NULL
    AND link_key_version >= 1
  )
);

ALTER TABLE public.communications DROP CONSTRAINT communications_exactly_one_parent;
ALTER TABLE public.communications ADD CONSTRAINT communications_exactly_one_parent CHECK (
  (
    template_key IS DISTINCT FROM 'CUSTOMER_PORTAL_INVITATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_OFFER'
    AND template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED'
    AND template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 1
  )
  OR (
    template_key = 'CUSTOMER_PORTAL_INVITATION'
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND invitation_request_id IS NOT NULL
  )
  OR (
    template_key IN ('TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW')
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND commercial_subscription_id IS NOT NULL
  )
);

CREATE FUNCTION admin_private.queue_receptionist_review_notice_v1(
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
  INSERT INTO public.communications(
    case_id, customer_id, business_id, commercial_subscription_id,
    channel, communication_type, direction, recipient, subject, body_text, body_html,
    status, lifecycle, delivery_status, template_key, template_version,
    author_id, reviewer_id, reviewed_at, queued_at, sender_address, reply_to_address,
    content_version, record_version, content_locked, link_key_version
  ) VALUES (
    NULL, demo.customer_id, demo.business_id, demo.subscription_id,
    'EMAIL', 'SETUP_RECEPTIONIST_REVIEW', 'OUTBOUND', recipient,
    template_subject, template_body, '<p>' || replace(template_body, E'\n', '<br>') || '</p>',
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
    queued.id, 'QUEUED', 'Receptionist review notice queued. Queued is not delivered, and this template is not on the automatic dispatch list.'
  );
  UPDATE admin_private.commercial_receptionist_demonstrations recorded
  SET notification_communication_id = queued.id,
      updated_at = pg_catalog.now()
  WHERE recorded.id = demo.id;
  RETURN 'queued';
END;
$$;

REVOKE ALL ON FUNCTION admin_private.queue_receptionist_review_notice_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.queue_receptionist_review_notice_v1(uuid, uuid) IS
  'Queues SETUP_RECEPTIONIST_REVIEW only when that template is approved and the customer is on the existing DEV mail allowlist. It does not approve the template, enable dev mail dispatch, or call the provider. While approval is outstanding the customer is notified in Setup Centre only.';

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_handover_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  acceptance public.commercial_offer_acceptances;
  preparation_id uuid;
  preparation_acceptance uuid;
  preparation_customer uuid;
  preparation_business uuid;
  preparation_amount integer;
  preparation_currency char(3);
  preparation_cadence text;
  membership text;
  business_name text;
  customer_name text;
  evidence_count integer := 0;
  matching_count integer := 0;
  confirmed_at timestamptz;
  telloya_locations jsonb := '[]'::jsonb;
  guard_locations jsonb := '[]'::jsonb;
  provision_count integer := 0;
  provision_states text[] := ARRAY[]::text[];
  agent_ready boolean := false;
  number_ready boolean := false;
  test_ready boolean := false;
  confirmation_ready boolean := false;
  locations_covered boolean := false;
  live_ready boolean := false;
  verified boolean := false;
  financial text;
  operational text;
  preferences_complete boolean;
  confirmed_locations integer := 0;
  required_locations integer := 0;
  remaining_names text := '';
  preference_progress jsonb := '{"confirmedCount":0,"locationCount":0,"locations":[]}'::jsonb;
  service_preferences jsonb := '{"state":"needed","confirmedCount":0,"locationCount":0,"locations":[]}'::jsonb;
  projection jsonb;
  config_projection jsonb;
  configuration_progress jsonb := '{"recordedCount":0,"reviewCount":0,"locationCount":0,"locations":[]}'::jsonb;
  service_configuration jsonb := '{"state":"needed","recordedCount":0,"locationCount":0,"locations":[]}'::jsonb;
  allocation_projection jsonb;
  allocation_complete boolean := false;
  allocation_progress jsonb := '{"recordedCount":0,"locationCount":0,"locations":[]}'::jsonb;
  service_allocation jsonb := '{"state":"needed","recordedCount":0,"locationCount":0,"locations":[]}'::jsonb;
  forwarding_projection jsonb;
  forwarding_progress jsonb := '{"sharedCount":0,"reviewCount":0,"locationCount":0,"locations":[]}'::jsonb;
  service_forwarding jsonb := '{"state":"needed","sharedCount":0,"locationCount":0,"locations":[]}'::jsonb;
  test_projection jsonb;
  test_progress jsonb := '{"passedCount":0,"reviewCount":0,"failedCount":0,"pendingCount":0,"locationCount":0,"locations":[]}'::jsonb;
  service_test jsonb := '{"state":"needed","passedCount":0,"locationCount":0,"locations":[]}'::jsonb;
  guard_assignment text;
  display text;
  message text;
  next_action text;
  demonstration_projection jsonb := '{"acceptedCount":0,"changesCount":0,"awaitingCount":0,"locationCount":0,"readyForTelephoneVerification":false,"locations":[]}'::jsonb;
  demonstration_action text;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL OR sub.grant_kind <> 'BILLABLE' OR sub.plan_family <> 'VOICE' THEN
    RETURN NULL;
  END IF;
  IF sub.state IN ('DRAFT', 'OFFERED', 'CANCELED', 'ENDED') THEN
    RETURN NULL;
  END IF;

  SELECT * INTO acceptance FROM public.commercial_offer_acceptances WHERE subscription_id = sub.id;
  IF acceptance.id IS NULL
    OR acceptance.customer_id IS DISTINCT FROM sub.customer_id
    OR acceptance.business_id IS DISTINCT FROM sub.business_id
    OR acceptance.plan_version_id IS DISTINCT FROM sub.plan_version_id
    OR acceptance.product_code NOT IN ('TELLOYA', 'COMPLETE')
    OR acceptance.currency <> 'GBP'
    OR acceptance.cadence <> 'MONTH'
  THEN
    RETURN NULL;
  END IF;

  SELECT status INTO membership
  FROM public.business_memberships
  WHERE customer_id = sub.customer_id AND business_id = sub.business_id;
  IF membership IS DISTINCT FROM 'verified' THEN
    RETURN NULL;
  END IF;

  SELECT display_name INTO business_name FROM public.businesses WHERE id = sub.business_id;
  SELECT full_name INTO customer_name FROM public.customers WHERE id = sub.customer_id;

  SELECT id, acceptance_id, customer_id, business_id, amount_minor, currency, cadence
  INTO preparation_id, preparation_acceptance, preparation_customer, preparation_business,
       preparation_amount, preparation_currency, preparation_cadence
  FROM public.commercial_checkout_preparations
  WHERE subscription_id = sub.id;

  -- One evidence row must be the subscription's recorded period. A stale,
  -- renewal, or otherwise unrelated row is not proof of that period.
  SELECT count(*)::integer,
         count(*) FILTER (
           WHERE amount_minor = acceptance.amount_minor
             AND currency = 'GBP'
             AND sub.current_period_start IS NOT NULL
             AND sub.current_period_end IS NOT NULL
             AND period_start = sub.current_period_start
             AND period_end = sub.current_period_end
         )::integer,
         min(created_at) FILTER (
           WHERE amount_minor = acceptance.amount_minor
             AND currency = 'GBP'
             AND sub.current_period_start IS NOT NULL
             AND sub.current_period_end IS NOT NULL
             AND period_start = sub.current_period_start
             AND period_end = sub.current_period_end
         )
  INTO evidence_count, matching_count, confirmed_at
  FROM public.commercial_payment_evidence
  WHERE subscription_id = sub.id;

  verified := sub.state = 'ACTIVE'
    AND sub.amount_minor = acceptance.amount_minor
    AND sub.currency = 'GBP'
    AND sub.current_period_start IS NOT NULL
    AND sub.current_period_end IS NOT NULL
    AND sub.current_period_end > sub.current_period_start
    AND evidence_count = 1
    AND matching_count = 1
    AND preparation_id IS NOT NULL
    AND preparation_acceptance = acceptance.id
    AND preparation_customer = sub.customer_id
    AND preparation_business = sub.business_id
    AND preparation_amount = acceptance.amount_minor
    AND preparation_currency = 'GBP'
    AND preparation_cadence = 'MONTH';
  IF sub.state = 'PAYMENT_PENDING' THEN
    financial := 'awaiting_payment';
  ELSIF verified THEN
    financial := 'verified';
  ELSE
    financial := 'unverified';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'locationId', chosen.id,
    'locationName', COALESCE(NULLIF(pg_catalog.btrim(chosen.location_name), ''), 'Selected location')
  ) ORDER BY chosen.id), '[]'::jsonb)
  INTO telloya_locations
  FROM (
    SELECT DISTINCT location.id, location.location_name
    FROM public.onboarding_requests request
    JOIN admin_private.onboarding_request_locations selected
      ON selected.onboarding_request_id = request.id
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = sub.business_id
    WHERE request.commercial_subscription_id = sub.id
      AND request.customer_id = sub.customer_id
      AND request.business_id = sub.business_id
  ) chosen;

  -- Selected onboarding locations are not Guard assignments. Name a Guard
  -- location only from an open bundle allocation for this subscription.
  IF acceptance.guard_quantity > 0 THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'locationId', location.id,
      'locationName', COALESCE(NULLIF(pg_catalog.btrim(location.location_name), ''), 'Selected location')
    ) ORDER BY location.id), '[]'::jsonb)
    INTO guard_locations
    FROM public.bundle_guard_allocations allocation
    JOIN public.locations location
      ON location.id = allocation.location_id
     AND location.business_id = allocation.business_id
    WHERE allocation.subscription_id = sub.id
      AND allocation.customer_id = sub.customer_id
      AND allocation.business_id = sub.business_id
      AND allocation.component_code = 'GUARD'
      AND allocation.state IN ('RESERVED', 'PREVIEW');
  END IF;
  guard_assignment := CASE
    WHEN acceptance.guard_quantity = 0 THEN 'not_applicable'
    WHEN jsonb_array_length(guard_locations) = 0 THEN 'pending_confirmation'
    ELSE 'recorded'
  END;

  SELECT count(*)::integer,
         COALESCE(array_agg(provision.state), ARRAY[]::text[]),
         COALESCE(bool_and(
           provision.business_id = entitlement.business_id
           AND provision.location_id = entitlement.location_id
           AND entitlement.business_id = sub.business_id
           AND entitlement.commercial_subscription_id = sub.id
           AND provision.agent_configured_at IS NOT NULL
         ), false),
         COALESCE(bool_and(
           provision.business_id = entitlement.business_id
           AND provision.location_id = entitlement.location_id
           AND entitlement.business_id = sub.business_id
           AND entitlement.commercial_subscription_id = sub.id
           AND provision.provider_binding_ref IS NOT NULL
           AND pg_catalog.btrim(provision.provider_binding_ref) <> ''
           AND provision.number_allocated_at IS NOT NULL
           AND provision.forwarding_instructed_at IS NOT NULL
         ), false),
         COALESCE(bool_and(
           provision.business_id = entitlement.business_id
           AND provision.location_id = entitlement.location_id
           AND entitlement.business_id = sub.business_id
           AND entitlement.commercial_subscription_id = sub.id
           AND provision.provider_test_call_ref IS NOT NULL
           AND pg_catalog.btrim(provision.provider_test_call_ref) <> ''
           AND provision.provider_test_outcome = 'PASSED'
           AND provision.agent_test_passed_at IS NOT NULL
         ), false),
         COALESCE(bool_and(
           provision.business_id = entitlement.business_id
           AND provision.location_id = entitlement.location_id
           AND entitlement.business_id = sub.business_id
           AND entitlement.commercial_subscription_id = sub.id
           AND provision.customer_confirmed_at IS NOT NULL
         ), false),
         COALESCE(bool_and(provision.state IS NOT DISTINCT FROM 'LIVE' AND provision.live_at IS NOT NULL), false)
  INTO provision_count, provision_states, agent_ready, number_ready, test_ready, confirmation_ready, live_ready
  FROM public.product_entitlements entitlement
  JOIN public.service_provisions provision ON provision.entitlement_id = entitlement.id
  WHERE entitlement.commercial_subscription_id = sub.id
    AND entitlement.business_id = sub.business_id
    AND entitlement.component_code = 'TELLOYA'
    AND entitlement.state IN ('PENDING', 'ELIGIBLE');

  IF provision_count = 0 OR provision_states <@ ARRAY['NOT_STARTED']::text[] THEN
    operational := 'not_started';
  ELSIF provision_states <@ ARRAY['LIVE']::text[] AND live_ready THEN
    operational := 'active';
  ELSIF provision_states <@ ARRAY['READY_FOR_PROVIDER_VERIFICATION']::text[] THEN
    operational := 'awaiting_verification';
  ELSE
    operational := 'setup_started';
  END IF;

  SELECT provision_count > 0 AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(telloya_locations) AS selected(location)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      JOIN public.service_provisions provision ON provision.entitlement_id = entitlement.id
      WHERE entitlement.commercial_subscription_id = sub.id
        AND entitlement.business_id = sub.business_id
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        AND entitlement.location_id = (selected.location ->> 'locationId')::uuid
        AND provision.business_id = entitlement.business_id
        AND provision.location_id = entitlement.location_id
    )
  ) INTO locations_covered;

  -- Authoritative confirmed preference rows complete this step. A DRAFT row,
  -- a selected location, payment, or PROFILE_REQUIRED does not.
  -- A READY provision state does not fill any missing check below.
  preferences_complete := false;
  projection := admin_private.commercial_preference_projection_v1(sub.id);
  confirmed_locations := coalesce((projection ->> 'confirmedCount')::integer, 0);
  required_locations := coalesce((projection ->> 'locationCount')::integer, 0);
  remaining_names := coalesce(projection ->> 'remainingNames', '');
  preference_progress := coalesce(projection -> 'progress', preference_progress);
  service_preferences := coalesce(projection -> 'customer', service_preferences);
  IF financial = 'verified'
    AND operational IN ('setup_started', 'awaiting_verification')
    AND required_locations > 0
    AND confirmed_locations = required_locations
  THEN
    preferences_complete := true;
  END IF;
  config_projection := admin_private.commercial_configuration_projection_v1(sub.id);
  configuration_progress := coalesce(config_projection -> 'admin', configuration_progress);
  service_configuration := coalesce(config_projection -> 'customer', service_configuration);
  agent_ready := coalesce((config_projection ->> 'complete')::boolean, false);
  allocation_projection := admin_private.commercial_allocation_projection_v1(sub.id);
  allocation_complete := coalesce((allocation_projection ->> 'complete')::boolean, false);
  allocation_progress := coalesce(allocation_projection -> 'admin', allocation_progress);
  service_allocation := coalesce(allocation_projection -> 'customer', service_allocation);
  forwarding_projection := admin_private.commercial_forwarding_projection_v1(sub.id);
  forwarding_progress := coalesce(forwarding_projection -> 'admin', forwarding_progress);
  service_forwarding := coalesce(forwarding_projection -> 'customer', service_forwarding);
  test_projection := admin_private.commercial_agent_test_projection_v1(sub.id);
  test_progress := coalesce(test_projection -> 'admin', test_progress);
  service_test := coalesce(test_projection -> 'customer', service_test);

  demonstration_projection := coalesce(
    admin_private.commercial_receptionist_review_projection_v1(sub.id),
    demonstration_projection
  );
  demonstration_action := CASE
    WHEN coalesce((demonstration_projection ->> 'changesCount')::integer, 0) > 0 THEN 'Review customer change request'
    WHEN EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(demonstration_projection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'internalQa' = 'passed'
        AND location ->> 'acceptanceStatus' = 'awaiting'
        AND location ->> 'demonstrationStatus' = 'not_arranged'
    ) THEN 'Arrange customer demonstration'
    WHEN EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(demonstration_projection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'internalQa' = 'passed'
        AND location ->> 'acceptanceStatus' = 'awaiting'
        AND location ->> 'demonstrationStatus' = 'arranged'
    ) THEN 'Complete customer demonstration'
    WHEN EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(demonstration_projection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'internalQa' = 'passed'
        AND location ->> 'acceptanceStatus' = 'awaiting'
        AND location ->> 'demonstrationStatus' = 'completed'
    ) THEN 'Request customer receptionist approval'
    ELSE 'Waiting for customer receptionist approval'
  END;

  IF financial = 'verified' AND operational = 'not_started' THEN
    display := 'Payment received — setup pending';
    message := 'Your subscription payment has been confirmed. We''re preparing your service and will guide you through the remaining setup steps.';
    next_action := 'Begin setup';
  ELSIF financial = 'verified' AND operational IN ('setup_started', 'awaiting_verification') THEN
    display := CASE
      WHEN operational = 'awaiting_verification' THEN 'Awaiting final verification'
      ELSE 'Setup in progress'
    END;
    message := NULL;
    next_action := CASE
      WHEN NOT preferences_complete THEN 'Confirm business preferences'
      WHEN NOT locations_covered THEN 'Begin setup'
      WHEN NOT agent_ready THEN 'Confirm AI configuration'
      WHEN NOT number_ready AND NOT allocation_complete THEN 'Record provider and number allocation'
      WHEN NOT number_ready THEN 'Record forwarding instructions'
      WHEN NOT test_ready THEN 'Verify AI receptionist test call'
      WHEN NOT confirmation_ready THEN demonstration_action
      WHEN operational = 'awaiting_verification' THEN 'Telephone connection verification'
      ELSE 'Confirm business preferences'
    END;
    IF NOT preferences_complete AND remaining_names <> '' THEN
      message := 'Business preferences are still needed for ' || remaining_names || '.';
    END IF;
    IF preferences_complete AND NOT agent_ready AND coalesce(config_projection ->> 'reviewNames', '') <> '' THEN
      message := 'The AI configuration needs review for ' || (config_projection ->> 'reviewNames') || '.';
    ELSIF preferences_complete AND NOT agent_ready AND coalesce(config_projection ->> 'neededNames', '') <> '' THEN
      message := 'AI configuration is still needed for ' || (config_projection ->> 'neededNames') || '.';
    ELSIF preferences_complete AND agent_ready AND NOT allocation_complete AND NOT number_ready THEN
      message := 'Your AI receptionist configuration has been recorded. We''re completing the telephone setup and service checks.';
    ELSIF preferences_complete AND agent_ready AND NOT number_ready THEN
      message := 'Your receptionist number has been recorded. We''re preparing the forwarding instructions and final service checks.';
    ELSIF preferences_complete AND agent_ready AND number_ready AND NOT test_ready THEN
      message := 'Instructions ready — service testing pending. Do not enable call forwarding yet. Your receptionist is still being prepared and tested. We will tell you when it is ready for the final connection.';
    ELSIF preferences_complete AND agent_ready AND number_ready AND test_ready AND NOT confirmation_ready THEN
      message := 'Your AI receptionist has passed its internal test and is ready for your review. It is not answering live calls.';
    ELSIF preferences_complete AND agent_ready AND number_ready AND test_ready AND confirmation_ready THEN
      message := 'Your approval is recorded. The telephone connection still needs to be checked before the receptionist can answer calls.';
    END IF;
  ELSIF financial = 'verified' AND operational = 'active' THEN
    display := 'Service active';
    message := NULL;
    next_action := NULL;
  ELSE
    display := 'Payment pending';
    message := NULL;
    next_action := NULL;
    confirmed_at := NULL;
  END IF;

  RETURN jsonb_build_object(
    'reference', sub.public_ref,
    'customerName', customer_name,
    'businessId', sub.business_id,
    'businessName', business_name,
    'product', CASE acceptance.product_code WHEN 'COMPLETE' THEN 'Complete' ELSE 'Telloya' END,
    'plan', acceptance.plan_tier,
    'monthlyPriceMinor', acceptance.amount_minor,
    'currency', 'GBP',
    'locations', telloya_locations,
    'guardLocationCount', acceptance.guard_quantity,
    'guard', jsonb_build_object(
      'included', acceptance.guard_quantity > 0,
      'status', CASE WHEN acceptance.guard_quantity > 0 THEN 'pending_setup' ELSE 'not_subscribed' END,
      'quantity', acceptance.guard_quantity,
      'monitoringActive', false,
      'assignment', guard_assignment,
      'locations', guard_locations
    ),
    'financialStatus', financial,
    'paymentScope', CASE WHEN financial = 'verified' THEN 'initial_settlement' ELSE NULL END,
    'periodStart', CASE WHEN financial = 'verified' THEN sub.current_period_start ELSE NULL END,
    'periodEnd', CASE WHEN financial = 'verified' THEN sub.current_period_end ELSE NULL END,
    'operationalStatus', operational,
    'customerDisplay', display,
    'message', message,
    'paymentConfirmedAt', CASE WHEN financial = 'verified' THEN confirmed_at ELSE NULL END,
    'nextAction', next_action,
    'preferenceProgress', preference_progress,
    'servicePreferences', service_preferences,
    'configurationProgress', configuration_progress,
    'serviceConfiguration', service_configuration,
    'allocationProgress', allocation_progress,
    'serviceAllocation', service_allocation,
    'forwardingProgress', forwarding_progress,
    'serviceForwarding', service_forwarding,
    'testProgress', test_progress,
    'serviceTest', service_test,
    'demonstrationProgress', demonstration_projection,
    'checklist', jsonb_build_array(
      jsonb_build_object('key', 'payment', 'label', 'Payment confirmed', 'state', CASE WHEN financial = 'verified' THEN 'complete' ELSE 'planned' END),
      jsonb_build_object('key', 'preferences', 'label', 'Business and service preferences', 'state', CASE WHEN preferences_complete THEN 'complete' ELSE 'planned' END),
      jsonb_build_object('key', 'agent', 'label', 'AI receptionist configuration', 'state', CASE WHEN agent_ready THEN 'complete' ELSE 'planned' END),
      jsonb_build_object('key', 'number', 'label', 'Telephone number and forwarding', 'state', CASE WHEN number_ready THEN 'complete' ELSE 'planned' END),
      jsonb_build_object('key', 'test', 'label', 'AI receptionist test call', 'state', CASE WHEN test_ready THEN 'complete' ELSE 'planned' END),
      jsonb_build_object('key', 'activation', 'label', 'Service activation', 'state', CASE WHEN live_ready THEN 'complete' ELSE 'planned' END)
    )
  );
END;
$$;





REVOKE ALL ON FUNCTION admin_private.commercial_setup_handover_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_setup_handover_v1(uuid) IS
  'Setup handover for one paid Telloya or Complete subscription. After a verified internal test, the next action is the customer demonstration and approval for the current configuration. Telephone connection verification and activation stay closed. This does not place a call or move a service to live.';

CREATE OR REPLACE FUNCTION public.customer_portal_setup_handover_v1(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  subscriptions jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  SELECT COALESCE(jsonb_agg(
    (built.item
      - 'customerName' - 'businessId' - 'monthlyPriceMinor' - 'currency' - 'guardLocationCount'
      - 'nextAction' - 'preferenceProgress' - 'configurationProgress' - 'allocationProgress'
      - 'forwardingProgress' - 'testProgress' - 'demonstrationProgress')
    ORDER BY built.item ->> 'reference'
  ), '[]'::jsonb)
  INTO subscriptions
  FROM (
    SELECT admin_private.commercial_setup_handover_v1(subscription.id) AS item
    FROM public.commercial_subscriptions subscription
    WHERE subscription.customer_id = customer
      AND subscription.grant_kind = 'BILLABLE'
      AND subscription.state IN ('ACCEPTED', 'PAYMENT_PENDING', 'ACTIVE')
  ) built
  WHERE built.item IS NOT NULL;
  RETURN jsonb_build_object('subscriptions', subscriptions);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_setup_handover_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_handover_v1(text) TO service_role;

COMMENT ON FUNCTION public.customer_portal_setup_handover_v1(text) IS
  'Read-only setup handover for the signed-in customer. Includes authoritative plan tier from the accepted commercial offer when present. A telephone number appears only after forwarding instructions are SHARED for that location. Shared instructions say not to enable forwarding yet. Provider agent references, staff notes, demonstration internals, and internal allocation evidence stay off this response.';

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
      'nextAction', built.next_action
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
  'Read-only Admin queue of paid Telloya and Complete subscriptions that are not operationally active. Preference-readiness wording cannot replace a customer demonstration, acceptance, revision, or telephone verification action. It does not provision a service, confirm preferences, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_queue_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_queue_v1(text) TO service_role;
