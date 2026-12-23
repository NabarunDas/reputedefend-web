-- Audited DEV test-number release. Source-only. Do not apply 20261222210000 to hosted DEV.
-- Do not apply 20261222210000 to Production.
-- appliedToDev stays false until a human applies this file.
--
-- One Admin command releases a DEV telephone number so another DEV test
-- customer can receive it through the existing audited allocation command.
-- It does not buy, delete, or purchase a number at the provider. It does not set
-- LIVE, send mail, change payments, or remove historical allocations, call
-- evidence, customer approvals, or audit rows.
--
-- Current ownership is deleted only after the occupancy history is written.
-- Cross-environment uniqueness stays: a number that was occupied in DEV
-- cannot later be recorded as production, including a production binding
-- written before DEV reassignment. A live or actively routed service cannot
-- be released. Release, allocation, and the binding guard take the agent
-- lock then the number lock. Idempotent replays match the requesting
-- administrator.

BEGIN;

ALTER TABLE public.telloya_voice_number_bindings
  ADD COLUMN IF NOT EXISTS released_at timestamptz;

ALTER TABLE public.telloya_voice_number_bindings
  DROP CONSTRAINT IF EXISTS telloya_voice_bindings_released_inactive;

ALTER TABLE public.telloya_voice_number_bindings
  ADD CONSTRAINT telloya_voice_bindings_released_inactive CHECK (
    released_at IS NULL OR active = false
  );

CREATE TABLE admin_private.commercial_provider_number_occupancies (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  provider text NOT NULL CHECK (provider = 'telloya_voice'),
  e164 text NOT NULL CHECK (e164 ~ '^\+[1-9][0-9]{7,14}$'),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  agent_ref text NOT NULL CHECK (agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  allocation_id uuid NOT NULL REFERENCES admin_private.commercial_location_allocations (id) ON DELETE RESTRICT,
  occupied_from timestamptz NOT NULL,
  released_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  released_by uuid,
  release_request_id uuid NOT NULL,
  release_reason text NOT NULL CHECK (char_length(btrim(release_reason)) BETWEEN 20 AND 500)
);

CREATE UNIQUE INDEX commercial_provider_number_occupancies_request_idx
  ON admin_private.commercial_provider_number_occupancies (release_request_id);

COMMENT ON TABLE admin_private.commercial_provider_number_occupancies IS
  'Historical DEV and Production number occupancy after an audited release. Current ownership stays in commercial_provider_number_owners. A later allocation in a different environment is refused.';

ALTER TABLE admin_private.commercial_provider_number_occupancies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_provider_number_occupancies FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_provider_number_occupancies_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.commercial_provider_number_occupancies
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

CREATE FUNCTION admin_private.commercial_number_owner_occupancy_guard_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_occupancies occupancy
    WHERE occupancy.provider = NEW.provider
      AND occupancy.e164 = NEW.e164
      AND occupancy.environment IS DISTINCT FROM NEW.environment
  ) THEN
    RAISE EXCEPTION 'provider number owner conflict';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_number_owner_occupancy_guard_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_provider_number_owners_occupancy_guard
  BEFORE INSERT OR UPDATE ON admin_private.commercial_provider_number_owners
  FOR EACH ROW EXECUTE FUNCTION admin_private.commercial_number_owner_occupancy_guard_v1();

CREATE FUNCTION admin_private.commercial_number_occupancy_environment_guard_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_occupancies occupancy
    WHERE occupancy.provider = NEW.provider
      AND occupancy.e164 = NEW.e164
      AND occupancy.id IS DISTINCT FROM NEW.id
      AND occupancy.environment IS DISTINCT FROM NEW.environment
  ) OR EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    WHERE owner.provider = NEW.provider
      AND owner.e164 = NEW.e164
      AND owner.environment IS DISTINCT FROM NEW.environment
  ) THEN
    RAISE EXCEPTION 'provider number occupancy conflict';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_number_occupancy_environment_guard_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_provider_number_occupancies_environment_guard
  BEFORE INSERT OR UPDATE ON admin_private.commercial_provider_number_occupancies
  FOR EACH ROW EXECUTE FUNCTION admin_private.commercial_number_occupancy_environment_guard_v1();

CREATE TABLE admin_private.commercial_test_number_releases (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  entitlement_id uuid NOT NULL,
  allocation_id uuid NOT NULL REFERENCES admin_private.commercial_location_allocations (id) ON DELETE RESTRICT,
  occupancy_id uuid NOT NULL REFERENCES admin_private.commercial_provider_number_occupancies (id) ON DELETE RESTRICT,
  e164 text NOT NULL CHECK (e164 ~ '^\+[1-9][0-9]{7,14}$'),
  environment text NOT NULL CHECK (environment = 'dev'),
  agent_ref text NOT NULL,
  provision_state_before text NOT NULL,
  provision_state_after text NOT NULL CHECK (provision_state_after = 'NUMBER_REQUIRED'),
  provider_binding_ref_before text,
  actor_id uuid,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 20 AND 500),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

COMMENT ON TABLE admin_private.commercial_test_number_releases IS
  'Audited DEV test-number releases. Historical allocations and evidence stay. The command does not call the provider.';

ALTER TABLE admin_private.commercial_test_number_releases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_test_number_releases FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_test_number_releases_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.commercial_test_number_releases
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

ALTER TABLE admin_private.onboarding_request_events
  DROP CONSTRAINT onboarding_request_events_operation_check;
ALTER TABLE admin_private.onboarding_request_events
  ADD CONSTRAINT onboarding_request_events_operation_check CHECK (operation IN (
    'classify', 'review', 'match_customer', 'match_business', 'select_locations',
    'mark_ready', 'decline', 'prepare_offer',
    'issue_invitation', 'resend_invitation', 'revoke_invitation',
    'begin_setup', 'confirm_preferences', 'confirm_ai_configuration',
    'record_number_allocation', 'record_forwarding_instructions', 'verify_agent_test_call',
    'revise_offer', 'note_amendment', 'release_test_number'
  ));

CREATE FUNCTION admin_private.commercial_release_test_number_payload_ok_v1(p_payload jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  text_value text;
BEGIN
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR admin_private.commercial_json_keys_v1(p_payload) IS DISTINCT FROM ARRAY[
      'allocationVersion', 'confirmRelease', 'e164', 'environment', 'locationId',
      'provisionVersion', 'reason', 'staffConfirmed'
    ]
  THEN
    RETURN false;
  END IF;
  IF (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'allocationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'provisionVersion') !~ '^[1-9][0-9]*$'
    OR p_payload ->> 'environment' IS DISTINCT FROM 'dev'
  THEN
    RETURN false;
  END IF;
  text_value := p_payload ->> 'e164';
  IF text_value !~ '^\+[1-9][0-9]{7,14}$' THEN RETURN false; END IF;
  text_value := p_payload ->> 'reason';
  IF text_value IS NULL OR btrim(text_value) IS DISTINCT FROM text_value OR char_length(text_value) NOT BETWEEN 20 AND 500 THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(p_payload -> 'staffConfirmed') IS DISTINCT FROM 'boolean'
    OR (p_payload ->> 'staffConfirmed') IS DISTINCT FROM 'true'
    OR jsonb_typeof(p_payload -> 'confirmRelease') IS DISTINCT FROM 'boolean'
    OR (p_payload ->> 'confirmRelease') IS DISTINCT FROM 'true'
  THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_release_test_number_payload_ok_v1(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_commercial_release_test_number_v1(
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
  chosen_location uuid;
  chosen_number text;
  chosen_entitlement uuid;
  provision public.service_provisions;
  alloc admin_private.commercial_location_allocations;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  held_agent text;
  occupancy_id uuid;
  release_id uuid;
  claimed integer := 0;
  prior_state text;
  prior_binding text;
  outcome jsonb := NULL;
  allocation_projection jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 4000
    OR NOT admin_private.commercial_release_test_number_payload_ok_v1(p_payload)
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := md5(jsonb_build_object(
    'operation', 'release_test_number',
    'subscription', p_subscription,
    'version', p_version,
    'payload', p_payload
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
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;

  chosen_location := (p_payload ->> 'locationId')::uuid;
  chosen_number := p_payload ->> 'e164';
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'release-test-number:' || p_subscription::text || ':' || chosen_location::text, 0
  ));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.grant_kind IS DISTINCT FROM 'BILLABLE' OR sub.plan_family IS DISTINCT FROM 'VOICE' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'subscription');
  ELSIF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;

  IF outcome IS NULL THEN
    SELECT * INTO req
    FROM public.onboarding_requests
    WHERE commercial_subscription_id = sub.id
      AND customer_id = sub.customer_id
      AND business_id = sub.business_id
      AND state NOT IN ('CLOSED', 'DECLINED')
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
    IF req.id IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'customer');
    ELSIF req.state IS DISTINCT FROM 'PROVISIONING' THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    SELECT entitlement.id
    INTO chosen_entitlement
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row
      ON provision_row.entitlement_id = entitlement.id
     AND provision_row.business_id = entitlement.business_id
     AND provision_row.location_id = entitlement.location_id
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND provision_row.location_id = chosen_location
      AND entitlement.component_code = 'TELLOYA'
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

  IF outcome IS NULL THEN
    SELECT current_owner.agent_ref
    INTO held_agent
    FROM admin_private.commercial_provider_number_owners current_owner
    WHERE current_owner.provider = 'telloya_voice'
      AND current_owner.e164 = chosen_number;
    -- Lock the agent then the telephone number, matching allocation and the
    -- binding guard. The number lock does not depend on the customer, business,
    -- location, or environment. It is held until this transaction ends.
    IF held_agent IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('telloya-voice-agent:' || held_agent, 0));
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('telloya-voice-number:' || chosen_number, 0));
    SELECT * INTO owner
    FROM admin_private.commercial_provider_number_owners
    WHERE provider = 'telloya_voice'
      AND e164 = chosen_number
    FOR UPDATE;
    SELECT * INTO alloc
    FROM admin_private.commercial_location_allocations
    WHERE subscription_id = sub.id
      AND location_id = chosen_location
      AND version = (
        SELECT max(latest.version)
        FROM admin_private.commercial_location_allocations latest
        WHERE latest.subscription_id = sub.id
          AND latest.location_id = chosen_location
      )
    FOR UPDATE;
    IF owner.e164 IS NULL
      OR owner.subscription_id IS DISTINCT FROM sub.id
      OR owner.customer_id IS DISTINCT FROM sub.customer_id
      OR owner.business_id IS DISTINCT FROM sub.business_id
      OR owner.location_id IS DISTINCT FROM chosen_location
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'number');
    ELSIF owner.environment IS DISTINCT FROM 'dev'
      OR alloc.environment IS DISTINCT FROM 'dev'
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
    ELSIF alloc.id IS NULL
      OR alloc.e164 IS DISTINCT FROM chosen_number
      OR alloc.version IS DISTINCT FROM (p_payload ->> 'allocationVersion')::integer
      OR provision.provider_binding_ref IS DISTINCT FROM ('alloc:' || alloc.id::text)
      OR provision.number_allocated_at IS NULL
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF provision.record_version IS DISTINCT FROM (p_payload ->> 'provisionVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF provision.state IS NOT DISTINCT FROM 'LIVE'
      OR provision.live_at IS NOT NULL
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'live');
    ELSIF provision.state IN ('SUSPENDED', 'ENDED') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF EXISTS (
      SELECT 1
      FROM public.telloya_voice_number_bindings binding
      WHERE binding.inbound_to_number = chosen_number
        AND binding.released_at IS NULL
        AND binding.active
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'routing');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    INSERT INTO admin_private.commercial_provider_number_occupancies (
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref,
      allocation_id, occupied_from, released_at, released_by, release_request_id, release_reason
    ) VALUES (
      owner.provider, owner.e164, owner.environment, owner.customer_id, owner.business_id, owner.location_id,
      owner.subscription_id, owner.agent_ref, alloc.id, alloc.recorded_at, pg_catalog.now(), actor, p_request,
      p_payload ->> 'reason'
    ) RETURNING id INTO occupancy_id;
    DELETE FROM admin_private.commercial_provider_number_owners
    WHERE provider = 'telloya_voice'
      AND e164 = chosen_number
      AND subscription_id = sub.id
      AND location_id = chosen_location;
    GET DIAGNOSTICS claimed = ROW_COUNT;
    IF claimed IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'test number owner release conflict';
    END IF;
    UPDATE public.telloya_voice_number_bindings
    SET released_at = pg_catalog.now(),
        active = false
    WHERE inbound_to_number = chosen_number
      AND released_at IS NULL
      AND business_id = sub.business_id
      AND location_id = chosen_location;
    prior_state := provision.state;
    prior_binding := provision.provider_binding_ref;
    UPDATE public.service_provisions
    SET state = 'NUMBER_REQUIRED',
        number_allocated_at = NULL,
        provider_binding_ref = NULL,
        forwarding_instructed_at = NULL,
        provider_test_call_ref = NULL,
        provider_test_outcome = NULL,
        agent_test_passed_at = NULL,
        customer_confirmed_at = NULL,
        record_version = record_version + 1,
        updated_at = pg_catalog.now()
    WHERE entitlement_id = chosen_entitlement
      AND location_id = chosen_location
      AND state IS DISTINCT FROM 'LIVE'
      AND live_at IS NULL
      AND number_allocated_at IS NOT NULL
      AND provider_binding_ref IS NOT DISTINCT FROM prior_binding;
    GET DIAGNOSTICS claimed = ROW_COUNT;
    IF claimed IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'test number release changed a later service field';
    END IF;
    SELECT * INTO provision FROM public.service_provisions WHERE entitlement_id = chosen_entitlement;
    IF provision.state IS DISTINCT FROM 'NUMBER_REQUIRED'
      OR provision.number_allocated_at IS NOT NULL
      OR provision.provider_binding_ref IS NOT NULL
      OR provision.live_at IS NOT NULL
      OR EXISTS (
        SELECT 1 FROM admin_private.commercial_provider_number_owners
        WHERE provider = 'telloya_voice' AND e164 = chosen_number
      )
    THEN
      RAISE EXCEPTION 'test number release changed a later service field';
    END IF;
    INSERT INTO admin_private.commercial_test_number_releases (
      request_id, subscription_id, customer_id, business_id, location_id, entitlement_id,
      allocation_id, occupancy_id, e164, environment, agent_ref,
      provision_state_before, provision_state_after, provider_binding_ref_before,
      actor_id, reason
    ) VALUES (
      p_request, sub.id, sub.customer_id, sub.business_id, chosen_location, chosen_entitlement,
      alloc.id, occupancy_id, chosen_number, 'dev', owner.agent_ref,
      prior_state, provision.state, prior_binding, actor, p_payload ->> 'reason'
    ) RETURNING id INTO release_id;
    PERFORM admin_private.onboarding_event_v1(
      req.id, actor, p_request, 'release_test_number', req.state, req.state,
      'DEV test telephone number released. Historical allocation and evidence stay. The number is not deleted at the provider.',
      jsonb_build_object(
        'locationId', chosen_location,
        'allocationId', alloc.id,
        'allocationVersion', alloc.version,
        'e164', chosen_number,
        'environment', 'dev',
        'releaseId', release_id
      )
    );
    allocation_projection := admin_private.commercial_allocation_projection_v1(sub.id);
    IF coalesce((allocation_projection ->> 'complete')::boolean, false) THEN
      RAISE EXCEPTION 'test number release left the allocation projection complete';
    END IF;
    outcome := jsonb_build_object(
      'status', 'success',
      'locationId', chosen_location,
      'e164', chosen_number,
      'environment', 'dev',
      'allocationVersion', alloc.version,
      'provisionVersion', provision.record_version,
      'provisionState', provision.state,
      'releaseId', release_id,
      'routingActive', false
    );
  END IF;

  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_release_test_number_v1(text, uuid, uuid, integer, jsonb) IS
  'Audited Admin release of a DEV test telephone number. Requires recent authentication, an explicit confirmation, and a reason. Refuses LIVE services, active routing, and non-DEV allocations. Writes occupancy history, clears the current owner and provision binding, and leaves historical allocations, call evidence, approvals, payments, and audit rows. Does not buy or delete a number at the provider.';

REVOKE ALL ON FUNCTION public.admin_commercial_release_test_number_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_release_test_number_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

-- Existing allocation postconditions stay. Occupancy history blocks a later
-- environment change. Released bindings no longer reserve the number.

CREATE OR REPLACE FUNCTION public.admin_commercial_record_number_allocation_v1(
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
  env text;
  agent text;
  revision text;
  chosen_number text;
  allocation_evidence text;
  current_allocation integer := 0;
  new_version integer;
  allocation_id uuid;
  claimed integer := 0;
  prior_binding text;
  prior_allocated timestamptz;
  outcome jsonb := NULL;
  handover jsonb;
  allocation_projection jsonb;
  config_projection jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 12000
    OR jsonb_typeof(p_payload -> 'customerId') IS DISTINCT FROM 'string'
    OR (p_payload ->> 'customerId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload -> 'businessId') IS DISTINCT FROM 'string'
    OR (p_payload ->> 'businessId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload -> 'onboardingRequestId') IS DISTINCT FROM 'string'
    OR (p_payload ->> 'onboardingRequestId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload -> 'onboardingVersion') IS DISTINCT FROM 'number'
    OR NOT admin_private.commercial_allocation_payload_ok_v1(p_payload)
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := md5(jsonb_build_object(
    'operation', 'record_number_allocation',
    'subscription', p_subscription,
    'version', p_version,
    'payload', p_payload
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
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    'record-number-allocation:' || p_subscription::text || ':' || (p_payload ->> 'locationId'), 0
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
  env := p_payload #>> '{provider,environment}';
  agent := p_payload #>> '{provider,agentRef}';
  revision := p_payload #>> '{provider,revision}';
  chosen_number := p_payload #>> '{provider,e164}';
  allocation_evidence := p_payload #>> '{provider,allocationRef}';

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
    PERFORM 1
    FROM admin_private.commercial_location_configurations config
    WHERE config.subscription_id = sub.id
      AND config.location_id = chosen_location
    FOR UPDATE;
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
      OR provision.state = 'PROFILE_REQUIRED'
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'configuration');
    ELSIF cfg.version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF cfg.provider IS DISTINCT FROM 'telloya_voice'
      OR cfg.agent_ref IS DISTINCT FROM agent
      OR cfg.provider_revision IS DISTINCT FROM revision
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'provider');
    ELSIF cfg.environment IS DISTINCT FROM env THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    IF provision.state IS NOT DISTINCT FROM 'LIVE' THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'live');
    ELSIF provision.forwarding_instructed_at IS NOT NULL
      OR provision.provider_test_call_ref IS NOT NULL
      OR provision.agent_test_passed_at IS NOT NULL
      OR provision.customer_confirmed_at IS NOT NULL
      OR provision.live_at IS NOT NULL
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF provision.record_version IS DISTINCT FROM (p_payload ->> 'provisionVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    END IF;
  END IF;

  -- Lock the agent and the telephone number before any ownership read.
  -- The number lock does not depend on the customer, business, location, or
  -- environment. It is held until this transaction ends.
  IF outcome IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('telloya-voice-agent:' || agent, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('telloya-voice-number:' || chosen_number, 0));
  END IF;

  IF outcome IS NULL AND (
    EXISTS (
      SELECT 1
      FROM admin_private.commercial_provider_agent_owners owner
      WHERE owner.provider = 'telloya_voice'
        AND owner.agent_ref = agent
        AND (
          owner.customer_id IS DISTINCT FROM sub.customer_id
          OR owner.business_id IS DISTINCT FROM sub.business_id
          OR owner.location_id IS DISTINCT FROM chosen_location
          OR owner.subscription_id IS DISTINCT FROM sub.id
          OR owner.environment IS DISTINCT FROM env
        )
    )
  ) THEN
    outcome := jsonb_build_object(
      'status', 'denied',
      'reason', CASE
        WHEN EXISTS (
          SELECT 1 FROM admin_private.commercial_provider_agent_owners owner
          WHERE owner.provider = 'telloya_voice'
            AND owner.agent_ref = agent
            AND owner.environment IS DISTINCT FROM env
        ) THEN 'environment'
        ELSE 'provider'
      END
    );
  END IF;

  IF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM public.telloya_voice_number_bindings binding
    WHERE binding.inbound_to_number = chosen_number
      AND binding.released_at IS NULL
      AND binding.environment IS DISTINCT FROM env
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM public.telloya_voice_number_bindings binding
    WHERE binding.inbound_to_number = chosen_number
      AND binding.released_at IS NULL
      AND (
        binding.business_id IS DISTINCT FROM sub.business_id
        OR binding.location_id IS DISTINCT FROM chosen_location
      )
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'number');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM public.telloya_voice_number_bindings binding
    WHERE binding.inbound_to_number = chosen_number
      AND binding.released_at IS NULL
      AND binding.environment = env
      AND binding.agent_id IS DISTINCT FROM agent
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'provider');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM public.telloya_voice_number_bindings binding
    WHERE binding.inbound_to_number = chosen_number
      AND binding.released_at IS NULL
      AND binding.active
  ) THEN
    -- An active routing row is not a pending commercial allocation.
    outcome := jsonb_build_object('status', 'denied', 'reason', 'number');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM public.telloya_voice_number_bindings binding
    WHERE binding.agent_id = agent
      AND binding.released_at IS NULL
      AND binding.active
      AND binding.environment IS DISTINCT FROM env
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM public.telloya_voice_number_bindings binding
    WHERE binding.agent_id = agent
      AND binding.released_at IS NULL
      AND binding.active
  ) THEN
    -- The commercial agent lock is already held. A binding write for this
    -- agent takes that same lock, so an active row on another number cannot
    -- commit underneath this read.
    outcome := jsonb_build_object('status', 'denied', 'reason', 'routing');
  END IF;

  IF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_occupancies occupancy
    WHERE occupancy.provider = 'telloya_voice'
      AND occupancy.e164 = chosen_number
      AND occupancy.environment IS DISTINCT FROM env
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.e164 = chosen_number
      AND owner.environment IS DISTINCT FROM env
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'environment');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.e164 = chosen_number
      AND (
        owner.customer_id IS DISTINCT FROM sub.customer_id
        OR owner.business_id IS DISTINCT FROM sub.business_id
        OR owner.location_id IS DISTINCT FROM chosen_location
        OR owner.subscription_id IS DISTINCT FROM sub.id
      )
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'number');
  ELSIF outcome IS NULL AND EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.e164 = chosen_number
      AND owner.agent_ref IS DISTINCT FROM agent
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'provider');
  END IF;

  IF outcome IS NULL THEN
    PERFORM 1
    FROM admin_private.commercial_location_allocations alloc
    WHERE alloc.subscription_id = sub.id
      AND alloc.location_id = chosen_location
    FOR UPDATE;
    SELECT coalesce(max(alloc.version), 0) INTO current_allocation
    FROM admin_private.commercial_location_allocations alloc
    WHERE alloc.subscription_id = sub.id
      AND alloc.location_id = chosen_location;
    IF current_allocation IS DISTINCT FROM (p_payload ->> 'allocationVersion')::integer THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSIF provision.state = 'NUMBER_REQUIRED'
      AND provision.number_allocated_at IS NULL
      AND provision.provider_binding_ref IS NULL
    THEN
      NULL;
    ELSIF current_allocation > 0 AND (
      provision.state IS DISTINCT FROM 'FORWARDING_REQUIRED'
      OR provision.number_allocated_at IS NULL
      OR provision.provider_binding_ref IS NULL
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    ELSIF current_allocation = 0 THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;

  IF outcome IS NULL THEN
    new_version := current_allocation + 1;
    prior_binding := provision.provider_binding_ref;
    prior_allocated := provision.number_allocated_at;
    INSERT INTO admin_private.commercial_location_allocations(
      subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
      configuration_id, configuration_version, preference_version, version,
      provider, environment, agent_ref, provider_revision, e164, allocation_ref,
      verification_basis, attestation, recorded_by, request_id
    ) VALUES (
      sub.id, sub.customer_id, sub.business_id, req.id, chosen_location, chosen_entitlement,
      cfg.id, cfg.version, pref.version, new_version,
      'telloya_voice', env, agent, revision, chosen_number, allocation_evidence,
      'OPERATOR_ATTESTED', p_payload #>> '{provider,attestation}', actor, p_request
    ) RETURNING id INTO allocation_id;
    INSERT INTO admin_private.commercial_provider_number_owners (
      provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
    ) VALUES (
      'telloya_voice', chosen_number, env, sub.customer_id, sub.business_id, chosen_location, sub.id, agent
    )
    ON CONFLICT (provider, e164) DO UPDATE
    SET environment = admin_private.commercial_provider_number_owners.environment,
        agent_ref = admin_private.commercial_provider_number_owners.agent_ref
    WHERE admin_private.commercial_provider_number_owners.customer_id = EXCLUDED.customer_id
      AND admin_private.commercial_provider_number_owners.business_id = EXCLUDED.business_id
      AND admin_private.commercial_provider_number_owners.location_id = EXCLUDED.location_id
      AND admin_private.commercial_provider_number_owners.subscription_id = EXCLUDED.subscription_id
      AND admin_private.commercial_provider_number_owners.environment = EXCLUDED.environment
      AND admin_private.commercial_provider_number_owners.agent_ref = EXCLUDED.agent_ref;
    GET DIAGNOSTICS claimed = ROW_COUNT;
    IF claimed IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'provider number owner conflict';
    END IF;
    IF provision.state = 'NUMBER_REQUIRED' THEN
      UPDATE public.service_provisions
      SET state = 'FORWARDING_REQUIRED',
          number_allocated_at = pg_catalog.now(),
          provider_binding_ref = 'alloc:' || allocation_id::text
      WHERE entitlement_id = chosen_entitlement
        AND state = 'NUMBER_REQUIRED'
        AND number_allocated_at IS NULL
        AND provider_binding_ref IS NULL
        AND forwarding_instructed_at IS NULL
        AND provider_test_call_ref IS NULL
        AND agent_test_passed_at IS NULL
        AND customer_confirmed_at IS NULL
        AND live_at IS NULL
        AND agent_configured_at IS NOT NULL;
      GET DIAGNOSTICS claimed = ROW_COUNT;
      IF claimed IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'number allocation changed a later service field';
      END IF;
    ELSE
      -- A correction keeps the original allocation time and moves the
      -- authoritative reference to this new allocation row. The previous
      -- number remains reserved. Forwarding evidence blocks this update.
      UPDATE public.service_provisions
      SET provider_binding_ref = 'alloc:' || allocation_id::text
      WHERE entitlement_id = chosen_entitlement
        AND state = 'FORWARDING_REQUIRED'
        AND number_allocated_at IS NOT NULL
        AND number_allocated_at IS NOT DISTINCT FROM prior_allocated
        AND provider_binding_ref IS NOT DISTINCT FROM prior_binding
        AND forwarding_instructed_at IS NULL
        AND provider_test_call_ref IS NULL
        AND agent_test_passed_at IS NULL
        AND customer_confirmed_at IS NULL
        AND live_at IS NULL
        AND agent_configured_at IS NOT NULL;
      GET DIAGNOSTICS claimed = ROW_COUNT;
      IF claimed IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'number allocation changed a later service field';
      END IF;
    END IF;
    SELECT * INTO provision FROM public.service_provisions WHERE entitlement_id = chosen_entitlement;
    IF provision.state IS DISTINCT FROM 'FORWARDING_REQUIRED'
      OR provision.state IS NOT DISTINCT FROM 'LIVE'
      OR provision.number_allocated_at IS NULL
      OR provision.provider_binding_ref IS NULL
      OR provision.provider_binding_ref !~ '^alloc:[0-9a-f-]{36}$'
      OR provision.forwarding_instructed_at IS NOT NULL
      OR provision.provider_test_call_ref IS NOT NULL
      OR provision.agent_test_passed_at IS NOT NULL
      OR provision.customer_confirmed_at IS NOT NULL
      OR provision.live_at IS NOT NULL
      OR provision.agent_configured_at IS NULL
      OR (
        prior_allocated IS NOT NULL
        AND (
          provision.provider_binding_ref IS DISTINCT FROM ('alloc:' || allocation_id::text)
          OR provision.number_allocated_at IS DISTINCT FROM prior_allocated
        )
      )
      OR (
        prior_allocated IS NULL
        AND provision.provider_binding_ref IS DISTINCT FROM ('alloc:' || allocation_id::text)
      )
    THEN
      RAISE EXCEPTION 'number allocation changed a later service field';
    END IF;
    INSERT INTO admin_private.commercial_allocation_events(
      allocation_id, subscription_id, location_id, actor_id, request_id, operation, version
    ) VALUES (
      allocation_id, sub.id, chosen_location, actor, p_request, 'record_number_allocation', new_version
    );
    PERFORM admin_private.onboarding_event_v1(
      req.id, actor, p_request, 'record_number_allocation', req.state, req.state,
      'Operator-attested telephone allocation recorded. Forwarding and testing are still required.',
      jsonb_build_object(
        'locationId', chosen_location,
        'allocationVersion', new_version,
        'configurationVersion', cfg.version,
        'preferenceVersion', pref.version,
        'environment', env,
        'verificationBasis', 'OPERATOR_ATTESTED'
      )
    );
    allocation_projection := admin_private.commercial_allocation_projection_v1(sub.id);
    config_projection := admin_private.commercial_configuration_projection_v1(sub.id);
    -- A static call of the replaced handover function is not reliable here.
    -- Dynamic SQL resolves the same private function after it is replaced.
    EXECUTE 'SELECT admin_private.commercial_setup_handover_v1($1)'
      INTO handover
      USING sub.id;
    IF handover IS NULL
      OR handover ->> 'operationalStatus' IS DISTINCT FROM 'setup_started'
      OR handover ->> 'customerDisplay' IS DISTINCT FROM 'Setup in progress'
      OR handover ->> 'financialStatus' IS DISTINCT FROM 'verified'
      OR handover -> 'checklist' -> 3 ->> 'state' IS DISTINCT FROM 'planned'
      OR handover -> 'checklist' -> 4 ->> 'state' IS DISTINCT FROM 'planned'
      OR handover -> 'checklist' -> 5 ->> 'state' IS DISTINCT FROM 'planned'
      OR handover -> 'checklist' -> 3 ->> 'label' IS DISTINCT FROM 'Telephone number and forwarding'
      OR (
        coalesce((config_projection ->> 'complete')::boolean, false)
        AND coalesce((allocation_projection ->> 'complete')::boolean, false)
        AND handover ->> 'nextAction' IS DISTINCT FROM 'Record forwarding instructions'
      )
      OR (
        coalesce((config_projection ->> 'complete')::boolean, false)
        AND NOT coalesce((allocation_projection ->> 'complete')::boolean, false)
        AND handover ->> 'nextAction' IS DISTINCT FROM 'Record provider and number allocation'
      )
      OR (
        NOT coalesce((config_projection ->> 'complete')::boolean, false)
        AND handover ->> 'nextAction' IS DISTINCT FROM 'Confirm AI configuration'
      )
    THEN
      RAISE EXCEPTION 'number allocation did not match the setup checklist';
    END IF;
    outcome := jsonb_build_object(
      'status', 'success',
      'reference', handover -> 'reference',
      'locationId', chosen_location,
      'locationName', location_name,
      'allocationVersion', new_version,
      'configurationVersion', cfg.version,
      'preferenceVersion', pref.version,
      'provisionVersion', provision.record_version,
      'environment', env,
      'e164', chosen_number,
      'verificationBasis', 'OPERATOR_ATTESTED',
      'allocationComplete', coalesce((allocation_projection ->> 'complete')::boolean, false),
      'recordedCount', (allocation_projection ->> 'recordedCount')::integer,
      'locationCount', (allocation_projection ->> 'locationCount')::integer,
      'operationalStatus', handover ->> 'operationalStatus',
      'nextAction', handover ->> 'nextAction',
      'provisionState', provision.state,
      'routingActive', false
    );
  END IF;

  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_record_number_allocation_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_record_number_allocation_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_voice_binding_guard_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.released_at IS NOT NULL AND NEW.active THEN
    PERFORM admin_private.telloya_voice_reject_v1();
  END IF;
  IF NEW.active THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('telloya-agent:' || NEW.environment || ':' || NEW.agent_id)::bigint);
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('telloya-voice-agent:' || NEW.agent_id, 0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('telloya-voice-number:' || NEW.inbound_to_number, 0));

  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_occupancies occupancy
    WHERE occupancy.provider = 'telloya_voice'
      AND occupancy.e164 = NEW.inbound_to_number
      AND occupancy.environment IS DISTINCT FROM NEW.environment
  ) THEN
    PERFORM admin_private.telloya_voice_reject_v1();
  END IF;

  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.e164 = NEW.inbound_to_number
      AND (
        owner.environment IS DISTINCT FROM NEW.environment
        OR owner.business_id IS DISTINCT FROM NEW.business_id
        OR owner.location_id IS DISTINCT FROM NEW.location_id
        OR owner.agent_ref IS DISTINCT FROM NEW.agent_id
        OR NEW.active
      )
  ) THEN
    PERFORM admin_private.telloya_voice_reject_v1();
  END IF;

  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_agent_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.agent_ref = NEW.agent_id
      AND (
        owner.environment IS DISTINCT FROM NEW.environment
        OR owner.business_id IS DISTINCT FROM NEW.business_id
        OR owner.location_id IS DISTINCT FROM NEW.location_id
        OR NEW.active
      )
  ) THEN
    PERFORM admin_private.telloya_voice_reject_v1();
  END IF;

  IF NEW.active THEN
    IF EXISTS (
      SELECT 1 FROM public.telloya_voice_number_bindings
      WHERE environment = NEW.environment
        AND active
        AND released_at IS NULL
        AND agent_id = NEW.agent_id
        AND location_id IS DISTINCT FROM NEW.location_id
    ) THEN
      PERFORM admin_private.telloya_voice_reject_v1();
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_voice_binding_guard_v1() FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_voice_binding_guard_v1() IS
  'Rejects a voice binding whose agent, environment, business, or location disagrees with a commercial number reservation. Rejects a binding whose environment disagrees with occupancy history, including a production bind of a DEV-released number. Rejects active = true for a reserved number, a released binding, and every commercially owned agent. Released historical bindings do not keep the number reserved. Locks the agent then the number.';

COMMIT;
