-- Telloya Managed Business Number onboarding and activation journey.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261225200000 to hosted DEV.
-- Do not apply 20261225200000 to Production.
-- Additive. Does not rewrite 20261225180000 on disk. Does not send mail,
-- charge overage, change VoIPline, Retell, Stripe, or AWS. Does not
-- manufacture commercial_agent_test_evidence or set test_result=passed.
-- Controlled routing tests on the dedicated DID are the Managed Business
-- Number QA evidence. A separate Retell conversation-test number is not
-- required. Twilio/Retell journeys stay on commercial_agent_test_evidence.
-- Local receptionist configuration version and published Retell version are
-- separate. AI fallback requires a successful Retell connection, not no_answer.
-- The installed hangup AGI sets started = ended - max(allowance, carrier, 0),
-- so a genuinely unanswered mobile leg has zero duration even when Retell later
-- answers. That duration is not proof of two-way audio, caller identity, or a
-- successful Retell connection. Admin confirms AI answered on the unanswered
-- fallback call, and confirms identity and two-way audio on the accepted mobile
-- conversation. Incorrect call/facet pairs are rejected. Customer-visible
-- call_summary and notification require the current verified configuration,
-- not a historical test. The current Asterisk hangup AGI enqueues the mobile
-- B-leg only and does not set retellConnected. A later AWS package can enqueue
-- outcome=ai with retellConnected=true after Dial(TELLOYA_RETELL_DIAL) answers;
-- until then Admin observation of that same unanswered controlled call is the
-- hosted Retell-connection evidence.
-- Live answering stays off until a named DEV grant and activation.

BEGIN;

ALTER TABLE admin_private.telloya_managed_routing_leg_events
  ADD COLUMN IF NOT EXISTS retell_connected boolean NOT NULL DEFAULT false;

ALTER TABLE admin_private.telloya_managed_number_setup
  DROP CONSTRAINT IF EXISTS telloya_managed_number_setup_verified_shape;
ALTER TABLE admin_private.telloya_managed_number_setup
  ADD CONSTRAINT telloya_managed_number_setup_verified_shape CHECK (
    destination_verified = false
    OR (
      configuration_status = 'configured'
      AND assigned_number_e164 IS NOT NULL
      AND destination_mobile_e164 IS NOT NULL
    )
  );

ALTER TABLE admin_private.telloya_managed_routing_provider_verifications
  ADD COLUMN IF NOT EXISTS configuration_version integer CHECK (configuration_version IS NULL OR configuration_version >= 1);

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_test_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  assigned_e164 text NOT NULL CHECK (assigned_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  destination_mobile_e164 text NOT NULL CHECK (destination_mobile_e164 ~ '^\+447[0-9]{9}$'),
  agent_ref text NOT NULL CHECK (agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  agent_version integer NOT NULL CHECK (agent_version >= 1),
  facet text NOT NULL CHECK (facet IN (
    'mobile_acceptance', 'ai_fallback', 'caller_identity', 'two_way_audio'
  )),
  call_id text NOT NULL CHECK (char_length(call_id) BETWEEN 8 AND 128),
  event_id text CHECK (event_id IS NULL OR char_length(event_id) BETWEEN 8 AND 128),
  outcome text CHECK (outcome IS NULL OR char_length(outcome) BETWEEN 1 AND 64),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  captured_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT telloya_managed_routing_test_evidence_facet_key
    UNIQUE (
      subscription_id, location_id, configuration_version, agent_version,
      assigned_e164, destination_mobile_e164, facet
    )
);

ALTER TABLE admin_private.telloya_managed_routing_test_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_test_evidence
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telloya_managed_routing_test_evidence_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.telloya_managed_routing_test_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

COMMENT ON TABLE admin_private.telloya_managed_routing_test_evidence IS
  'Genuine controlled routing-test facets for a Managed Business Number DID. Bound to subscription, location, DID, destination mobile, local configuration version, and published Retell version. Mobile acceptance and AI fallback come from ingest. Caller identity and two-way audio require audited Admin observation of the actual calls. Not commercial_agent_test_evidence and not an automatic test_result=passed write.';

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_observation_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  agent_version integer NOT NULL CHECK (agent_version >= 1),
  assigned_e164 text NOT NULL CHECK (assigned_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  destination_mobile_e164 text NOT NULL CHECK (destination_mobile_e164 ~ '^\+447[0-9]{9}$'),
  facet text NOT NULL CHECK (facet IN ('ai_fallback', 'caller_identity', 'two_way_audio')),
  call_id text NOT NULL CHECK (char_length(call_id) BETWEEN 8 AND 128),
  event_id text CHECK (event_id IS NULL OR char_length(event_id) BETWEEN 8 AND 128),
  observed_caller_e164 text CHECK (observed_caller_e164 IS NULL OR observed_caller_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  audio_observation text CHECK (audio_observation IS NULL OR audio_observation IN ('two_way', 'one_way', 'missing')),
  retell_observation text CHECK (retell_observation IS NULL OR retell_observation IN ('answered', 'failed')),
  attestation text NOT NULL CHECK (char_length(btrim(attestation)) BETWEEN 20 AND 500),
  recorded_by uuid NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.telloya_managed_routing_observation_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_observation_confirmations
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telloya_managed_routing_observation_confirmations_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.telloya_managed_routing_observation_confirmations
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

COMMENT ON TABLE admin_private.telloya_managed_routing_observation_confirmations IS
  'Audited Admin confirmations of observed controlled routing tests. Linked to the corresponding admit/ingest records. Duration, carrier seconds, and inbound admission are not themselves proof of two-way audio or caller-identity passthrough.';

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_prerequisite_message_v1(p_code text, p_did text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE p_code
    WHEN 'not_managed_number' THEN
      'This subscription is not a Managed Business Number agreement.'
    WHEN 'not_configured' THEN
      'Save a configured assigned Managed Business Number and destination mobile before verifying the provider or opening a routing test. Live answering stays off.'
    WHEN 'receptionist_unrecorded' THEN
      'Record the receptionist configuration for this location, including the Retell agent reference, before verifying the VoIPline/Asterisk provider.'
    WHEN 'provider_admission_unverified' THEN
      'Provider admission is not verified for '
      || coalesce(nullif(p_did, ''), 'this dedicated Managed Business Number')
      || '. Record VoIPline/Asterisk verification against that DID. Do not allocate a separate Retell conversation-test number for this customer.'
    WHEN 'owner_binding' THEN
      'This dedicated number is not bound to this customer, location, business, and recorded receptionist. Complete Managed Business Number provider verification.'
    WHEN 'agent_unverified' THEN
      'The recorded receptionist agent or published version is missing. Record the receptionist configuration, then verify the published version against this DID.'
    WHEN 'did_mismatch' THEN
      'The attested DID does not match the configured Managed Business Number.'
    WHEN 'agent_mismatch' THEN
      'The attested agent does not match the recorded receptionist for this location.'
    WHEN 'version_required' THEN
      'Enter the published Retell agent version for this receptionist. Version 0 is not a published configuration.'
    WHEN 'version_mismatch' THEN
      'The attested published Retell version does not match the recorded receptionist published version. Local configuration version is a separate value. Re-verify against the current published Retell version.'
    WHEN 'verification_stale' THEN
      'The bound DID, destination mobile, agent, local configuration, or published Retell version changed after verification. Capture fresh controlled routing tests. Live answering stays off.'
    WHEN 'asterisk_context' THEN
      'Inbound context must be voipline-inbound-test, matching the working Asterisk host.'
    WHEN 'canonical_extension' THEN
      'Canonical extension must be the national digits of the configured DID, without a leading plus.'
    WHEN 'voipline_endpoint' THEN
      'Outbound endpoint must be voipline-outbound.'
    WHEN 'retell_endpoint' THEN
      'Retell SIP endpoint must be retell-rd.'
    WHEN 'owner_conflict' THEN
      'Another customer already owns this telephone number. Do not overwrite that binding.'
    WHEN 'routing_tests_outstanding' THEN
      'Capture genuine controlled routing tests on this dedicated number: mobile acceptance, AI fallback, caller identity, and two-way audio. Do not record a Retell conversation-test pass instead.'
    ELSE
      'This Managed Business Number is not ready for a routing test. Live answering stays off.'
  END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_prerequisite_message_v1(text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_recorded_published_retell_version_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT CASE
    WHEN config.provider_revision ~ '^rev-0*[1-9][0-9]*$'
    THEN substring(config.provider_revision from 'rev-0*([1-9][0-9]*)$')::integer
    ELSE NULL
  END
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = p_location
  ORDER BY config.version DESC
  LIMIT 1;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_recorded_published_retell_version_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_current_binding_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS TABLE (
  assigned_e164 text,
  destination_mobile_e164 text,
  agent_ref text,
  configuration_version integer,
  published_version integer,
  recorded_published_version integer,
  verified boolean,
  stale boolean
)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  loc_agent text;
  loc_version integer;
  admission jsonb;
  published integer;
  recorded integer;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = p_subscription;
  SELECT config.agent_ref, config.version INTO loc_agent, loc_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = p_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  admission := admin_private.commercial_telephone_admission_status_v1(setup.assigned_number_e164);
  published := CASE
    WHEN (admission ->> 'agentVersion') ~ '^[0-9]+$' THEN (admission ->> 'agentVersion')::integer
    ELSE NULL
  END;
  recorded := admin_private.telloya_recorded_published_retell_version_v1(p_subscription, p_location);
  assigned_e164 := setup.assigned_number_e164;
  destination_mobile_e164 := setup.destination_mobile_e164;
  agent_ref := loc_agent;
  configuration_version := loc_version;
  published_version := published;
  recorded_published_version := recorded;
  verified := coalesce((admission ->> 'verified')::boolean, false)
    AND loc_agent IS NOT NULL
    AND loc_version IS NOT NULL
    AND published IS NOT NULL
    AND published >= 1
    AND loc_agent IS NOT DISTINCT FROM (admission ->> 'agentRef')
    AND (recorded IS NULL OR published IS NOT DISTINCT FROM recorded)
    AND EXISTS (
      SELECT 1
      FROM admin_private.commercial_telephone_provider_configurations config
      WHERE config.e164 = setup.assigned_number_e164
        AND config.environment = 'dev'
        AND config.revoked_at IS NULL
        AND config.status = 'current'
        AND config.source = 'asterisk_voipline_attested'
        AND config.agent_ref = loc_agent
        AND config.agent_version = published
    )
    AND EXISTS (
      SELECT 1
      FROM admin_private.telloya_managed_routing_provider_verifications verification
      WHERE verification.subscription_id = p_subscription
        AND verification.location_id = p_location
        AND verification.assigned_e164 = setup.assigned_number_e164
        AND verification.destination_mobile_e164 = setup.destination_mobile_e164
        AND verification.agent_ref = loc_agent
        AND verification.agent_version = published
        AND verification.configuration_version = loc_version
    );
  stale := coalesce((admission ->> 'verified')::boolean, false)
    AND loc_version IS NOT NULL
    AND (
      loc_agent IS DISTINCT FROM (admission ->> 'agentRef')
      OR published IS DISTINCT FROM recorded
      OR NOT EXISTS (
        SELECT 1
        FROM admin_private.telloya_managed_routing_provider_verifications verification
        WHERE verification.subscription_id = p_subscription
          AND verification.location_id = p_location
          AND verification.assigned_e164 = setup.assigned_number_e164
          AND verification.destination_mobile_e164 = setup.destination_mobile_e164
          AND verification.agent_ref = loc_agent
          AND verification.agent_version = coalesce(published, recorded)
          AND verification.configuration_version = loc_version
      )
    );
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_current_binding_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_evidence_complete_v1(
  p_subscription uuid,
  p_location uuid,
  p_configuration_version integer
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_offer_managed_number managed
    JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, p_location) binding
      ON true
    WHERE managed.subscription_id = p_subscription
      AND p_configuration_version IS NOT NULL
      AND binding.verified
      AND binding.configuration_version IS NOT DISTINCT FROM p_configuration_version
      AND binding.published_version IS NOT NULL
      AND binding.destination_mobile_e164 IS NOT NULL
      AND (
        SELECT count(DISTINCT evidence.facet)
        FROM admin_private.telloya_managed_routing_test_evidence evidence
        WHERE evidence.subscription_id = p_subscription
          AND evidence.location_id = p_location
          AND evidence.configuration_version = p_configuration_version
          AND evidence.agent_ref = binding.agent_ref
          AND evidence.agent_version = binding.published_version
          AND evidence.assigned_e164 = binding.assigned_e164
          AND evidence.destination_mobile_e164 = binding.destination_mobile_e164
          AND evidence.facet IN ('mobile_acceptance', 'ai_fallback', 'caller_identity', 'two_way_audio')
      ) = 4
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_evidence_complete_v1(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_location_evidence_complete_v1(
  p_subscription uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) AND EXISTS (
    SELECT 1
    FROM public.onboarding_requests req
    JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
    WHERE req.commercial_subscription_id = p_subscription
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.onboarding_requests req
    JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
    LEFT JOIN LATERAL (
      SELECT config.version
      FROM admin_private.commercial_location_configurations config
      WHERE config.subscription_id = p_subscription
        AND config.location_id = map.location_id
      ORDER BY config.version DESC
      LIMIT 1
    ) current_config ON true
    WHERE req.commercial_subscription_id = p_subscription
      AND (
        current_config.version IS NULL
        OR NOT admin_private.telloya_managed_routing_evidence_complete_v1(
          p_subscription, map.location_id, current_config.version
        )
      )
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_location_evidence_complete_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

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
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.service_provisions provision
  SET state = 'AWAITING_CONFIRMATION',
      record_version = provision.record_version + 1,
      updated_at = pg_catalog.now()
  FROM public.product_entitlements entitlement
  WHERE provision.entitlement_id = entitlement.id
    AND entitlement.commercial_subscription_id = p_subscription
    AND entitlement.component_code = 'TELLOYA'
    AND provision.location_id = p_location
    AND provision.business_id = sub.business_id
    AND provision.live_at IS NULL
    AND provision.customer_confirmed_at IS NULL
    AND provision.state IN ('FORWARDING_REQUIRED', 'TEST_REQUIRED', 'READY_FOR_PROVIDER_VERIFICATION');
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

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_record_facet_v1(
  p_subscription uuid,
  p_location uuid,
  p_facet text,
  p_call_id text,
  p_event_id text,
  p_outcome text,
  p_duration integer
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
DECLARE
  binding record;
  session_binding admin_private.telloya_managed_routing_test_bindings;
BEGIN
  IF p_subscription IS NULL OR p_location IS NULL
    OR p_facet NOT IN ('mobile_acceptance', 'ai_fallback', 'caller_identity', 'two_way_audio')
    OR p_call_id IS NULL
  THEN
    RETURN;
  END IF;
  SELECT * INTO binding
  FROM admin_private.telloya_managed_routing_current_binding_v1(p_subscription, p_location);
  IF binding.assigned_e164 IS NULL
    OR binding.destination_mobile_e164 IS NULL
    OR binding.verified IS DISTINCT FROM true
    OR binding.configuration_version IS NULL
    OR binding.agent_ref IS NULL
    OR binding.published_version IS NULL
  THEN
    RETURN;
  END IF;
  SELECT test_binding.* INTO session_binding
  FROM admin_private.telloya_managed_routing_call_admissions admission
  JOIN admin_private.telloya_managed_routing_test_bindings test_binding
    ON test_binding.session_id = admission.session_id
  WHERE admission.call_id = p_call_id
    AND admission.subscription_id = p_subscription
    AND admission.classification = 'controlled';
  IF session_binding.session_id IS NULL
    OR session_binding.location_id IS DISTINCT FROM p_location
    OR session_binding.assigned_e164 IS DISTINCT FROM binding.assigned_e164
    OR session_binding.destination_mobile_e164 IS DISTINCT FROM binding.destination_mobile_e164
    OR session_binding.agent_ref IS DISTINCT FROM binding.agent_ref
    OR session_binding.configuration_version IS DISTINCT FROM binding.configuration_version
    OR session_binding.agent_version IS DISTINCT FROM binding.published_version
  THEN
    RETURN;
  END IF;
  INSERT INTO admin_private.telloya_managed_routing_test_evidence (
    subscription_id, location_id, configuration_version, assigned_e164, destination_mobile_e164,
    agent_ref, agent_version, facet, call_id, event_id, outcome, duration_seconds
  ) VALUES (
    p_subscription, p_location, binding.configuration_version, binding.assigned_e164, binding.destination_mobile_e164,
    binding.agent_ref, binding.published_version, p_facet, p_call_id, p_event_id, p_outcome, p_duration
  )
  ON CONFLICT (
    subscription_id, location_id, configuration_version, agent_version,
    assigned_e164, destination_mobile_e164, facet
  ) DO NOTHING;
  IF admin_private.telloya_managed_routing_evidence_complete_v1(
    p_subscription, p_location, binding.configuration_version
  ) THEN
    PERFORM admin_private.telloya_managed_routing_advance_awaiting_v1(p_subscription, p_location);
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_record_facet_v1(uuid, uuid, text, text, text, text, integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_capture_admission_v1()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
DECLARE
  loc uuid;
BEGIN
  IF NEW.classification IS DISTINCT FROM 'controlled' THEN
    RETURN NEW;
  END IF;
  SELECT session.location_id INTO loc
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.id = NEW.session_id;
  IF loc IS NULL THEN
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_capture_admission_v1()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS telloya_managed_routing_capture_admission
  ON admin_private.telloya_managed_routing_call_admissions;
CREATE TRIGGER telloya_managed_routing_capture_admission
  AFTER INSERT ON admin_private.telloya_managed_routing_call_admissions
  FOR EACH ROW EXECUTE FUNCTION admin_private.telloya_managed_routing_capture_admission_v1();

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_capture_ingest_v1()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
DECLARE
  loc uuid;
  duration integer;
BEGIN
  IF NEW.purpose IS DISTINCT FROM 'controlled_setup' THEN
    RETURN NEW;
  END IF;
  SELECT session.location_id INTO loc
  FROM admin_private.telloya_managed_routing_call_admissions admission
  JOIN admin_private.commercial_telephone_test_sessions session ON session.id = admission.session_id
  WHERE admission.call_id = NEW.call_id
    AND admission.subscription_id = NEW.subscription_id
    AND admission.classification = 'controlled'
  LIMIT 1;
  IF loc IS NULL THEN
    RETURN NEW;
  END IF;
  duration := greatest(0, floor(extract(epoch FROM (NEW.ended_at - NEW.started_at)))::integer);
  IF NEW.outcome = 'accepted' AND duration > 0 THEN
    PERFORM admin_private.telloya_managed_routing_record_facet_v1(
      NEW.subscription_id, loc, 'mobile_acceptance', NEW.call_id, NEW.event_id, NEW.outcome, duration
    );
  END IF;
  IF NEW.outcome = 'ai'
    AND NEW.retell_connected IS TRUE
    AND duration > 0
  THEN
    PERFORM admin_private.telloya_managed_routing_record_facet_v1(
      NEW.subscription_id, loc, 'ai_fallback', NEW.call_id, NEW.event_id, NEW.outcome, duration
    );
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_capture_ingest_v1()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS telloya_managed_routing_capture_ingest
  ON admin_private.telloya_managed_routing_leg_events;
CREATE TRIGGER telloya_managed_routing_capture_ingest
  AFTER INSERT ON admin_private.telloya_managed_routing_leg_events
  FOR EACH ROW EXECUTE FUNCTION admin_private.telloya_managed_routing_capture_ingest_v1();

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_missing_prerequisites_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  loc_agent text;
  loc_version integer;
  admission jsonb;
  missing jsonb := '[]'::jsonb;
  did text;
  published integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_array(jsonb_build_object(
      'code', 'not_managed_number',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('not_managed_number', NULL)
    ));
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = p_subscription;
  did := setup.assigned_number_e164;
  IF setup.subscription_id IS NULL
    OR setup.configuration_status IS DISTINCT FROM 'configured'
    OR did IS NULL
    OR setup.destination_mobile_e164 IS NULL
  THEN
    missing := missing || jsonb_build_array(jsonb_build_object(
      'code', 'not_configured',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('not_configured', did)
    ));
  END IF;
  SELECT config.agent_ref, config.version INTO loc_agent, loc_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = p_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF loc_agent IS NULL THEN
    missing := missing || jsonb_build_array(jsonb_build_object(
      'code', 'receptionist_unrecorded',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('receptionist_unrecorded', did)
    ));
  END IF;
  admission := admin_private.commercial_telephone_admission_status_v1(did);
  published := CASE
    WHEN (admission ->> 'agentVersion') ~ '^[0-9]+$' THEN (admission ->> 'agentVersion')::integer
    ELSE NULL
  END;
  IF did IS NOT NULL AND (
    coalesce((admission ->> 'verified')::boolean, false) IS DISTINCT FROM true
    OR coalesce(admission ->> 'agentRef', '') !~ '^[A-Za-z0-9_-]{8,128}$'
    OR published IS NULL
    OR published < 1
  ) THEN
    missing := missing || jsonb_build_array(jsonb_build_object(
      'code', 'provider_admission_unverified',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('provider_admission_unverified', did)
    ));
  ELSIF did IS NOT NULL AND loc_agent IS NOT NULL
    AND loc_agent IS DISTINCT FROM (admission ->> 'agentRef')
  THEN
    missing := missing || jsonb_build_array(jsonb_build_object(
      'code', 'agent_mismatch',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('agent_mismatch', did)
    ));
  ELSIF did IS NOT NULL AND loc_version IS NOT NULL
    AND (
      published IS DISTINCT FROM admin_private.telloya_recorded_published_retell_version_v1(p_subscription, p_location)
      OR NOT EXISTS (
        SELECT 1
        FROM admin_private.telloya_managed_number_setup setup_row
        JOIN admin_private.telloya_managed_routing_provider_verifications verification
          ON verification.subscription_id = setup_row.subscription_id
        WHERE setup_row.subscription_id = p_subscription
          AND verification.location_id = p_location
          AND verification.assigned_e164 = setup_row.assigned_number_e164
          AND verification.destination_mobile_e164 = setup_row.destination_mobile_e164
          AND verification.agent_ref = loc_agent
          AND verification.agent_version = published
          AND verification.configuration_version = loc_version
      )
    )
  THEN
    missing := missing || jsonb_build_array(jsonb_build_object(
      'code', 'verification_stale',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('verification_stale', did)
    ));
  END IF;
  IF did IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner_row
    WHERE owner_row.provider = 'telloya_voice'
      AND owner_row.environment = 'dev'
      AND owner_row.e164 = did
      AND owner_row.subscription_id = p_subscription
      AND owner_row.location_id = p_location
      AND owner_row.business_id = sub.business_id
      AND owner_row.agent_ref = coalesce(loc_agent, owner_row.agent_ref)
  ) THEN
    missing := missing || jsonb_build_array(jsonb_build_object(
      'code', 'owner_binding',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('owner_binding', did)
    ));
  END IF;
  RETURN missing;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_missing_prerequisites_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_telephone_admission_status_v1(p_e164 text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  row admin_private.commercial_telephone_provider_configurations;
BEGIN
  IF p_e164 IS NULL OR p_e164 !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN pg_catalog.jsonb_build_object('verified', false, 'reason', 'provider_admission_unverified');
  END IF;
  SELECT * INTO row
  FROM admin_private.commercial_telephone_provider_configurations config
  WHERE config.e164 = p_e164
    AND config.environment = 'dev'
    AND config.revoked_at IS NULL
    AND config.status = 'current'
  ORDER BY config.approved_at DESC
  LIMIT 1;
  IF row.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'verified', false,
      'reason', 'provider_admission_unverified',
      'dependency', 'No current DEV provider-configuration read is recorded for this number. A signed webhook is not enough, and a default inbound agent stays unverified.'
    );
  END IF;
  IF row.source = 'asterisk_voipline_attested' AND coalesce(row.agent_version, 0) < 1 THEN
    RETURN pg_catalog.jsonb_build_object(
      'verified', false,
      'reason', 'version_required',
      'agentRef', row.agent_ref,
      'agentVersion', row.agent_version,
      'environment', 'dev'
    );
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'verified', true,
    'reason', 'ready',
    'agentRef', row.agent_ref,
    'agentVersion', row.agent_version,
    'environment', 'dev'
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.commercial_telephone_admission_status_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.current_receptionist_qa_passed_v1(
  p_subscription uuid,
  p_location uuid,
  p_configuration_version integer
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = p_subscription
    ) THEN admin_private.telloya_managed_routing_evidence_complete_v1(
      p_subscription, p_location, p_configuration_version
    )
    ELSE coalesce((
      SELECT recorded.outcome = 'VERIFIED_PASSED'
        AND recorded.configuration_version = p_configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = p_subscription
        AND recorded.location_id = p_location
      ORDER BY recorded.version DESC
      LIMIT 1
    ), false)
  END
$$;

REVOKE ALL ON FUNCTION admin_private.current_receptionist_qa_passed_v1(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.current_receptionist_qa_passed_v1(uuid, uuid, integer) IS
  'Managed Business Number: true when genuine controlled routing-test facets exist for the current published version. Standard Twilio: true when the latest commercial_agent_test_evidence is VERIFIED_PASSED for that version. This is not live activation.';

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_connection_ready_v1(p_subscription uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_offer_managed_number managed
    JOIN admin_private.telloya_managed_number_setup setup
      ON setup.subscription_id = managed.subscription_id
    WHERE managed.subscription_id = p_subscription
      AND setup.configuration_status = 'configured'
      AND setup.assigned_number_e164 IS NOT NULL
      AND setup.destination_mobile_e164 IS NOT NULL
      AND setup.assigned_number_e164 IS DISTINCT FROM setup.destination_mobile_e164
      AND setup.destination_mobile_e164 ~ '^\+447[0-9]{9}$'
      AND (
        (setup.destination_verified AND setup.test_result = 'passed')
        OR admin_private.telloya_managed_routing_location_evidence_complete_v1(p_subscription)
      )
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_connection_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_activation_blocked_v1(p_subscription uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) AND NOT admin_private.telloya_managed_routing_location_evidence_complete_v1(p_subscription);
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_activation_blocked_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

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
    JOIN admin_private.commercial_telephone_test_sessions session
      ON session.subscription_id = p_subscription
     AND session.location_id = map.location_id
    JOIN admin_private.telloya_managed_routing_test_bindings session_binding
      ON session_binding.session_id = session.id
    JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, map.location_id) binding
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
    WHERE req.commercial_subscription_id = p_subscription
      AND summary.label = 'controlled_test'
      AND session.intent = 'DIRECT_REACHABILITY'
  );
  notification_delivered := EXISTS (
    SELECT 1
    FROM public.onboarding_requests req
    JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
    JOIN admin_private.commercial_telephone_test_notices notice
      ON notice.subscription_id = p_subscription
     AND notice.location_id = map.location_id
    JOIN admin_private.telloya_managed_routing_test_bindings session_binding
      ON session_binding.session_id = notice.session_id
    JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, map.location_id) binding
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
    WHERE req.commercial_subscription_id = p_subscription
      AND summary.label = 'controlled_test'
      AND communication.template_key = 'TELLOYA_TEST_SUMMARY'
      AND communication.delivery_status = 'DELIVERED'
      AND communication.commercial_subscription_id = p_subscription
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
          WHEN summary_visible THEN 'The customer opened the labelled controlled-test summary for this Managed Business Number.'
          ELSE 'A stored routing-test facet is not proof the customer can see the labelled test summary.'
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
          WHEN notification_delivered THEN 'The controlled-test summary notice for this subscription is recorded as delivered. Provider acceptance is not delivery.'
          ELSE 'No controlled-test summary notice is recorded as delivered. Routing-test facets are not a substitute.'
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

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_verify_provider_v1(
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
  loc_agent text;
  loc_version integer;
  recorded_published integer;
  agent text;
  agent_version integer;
  allocated text;
  destination text;
  canonical text;
  context text;
  voipline text;
  retell text;
  webhook text;
  attestation text;
  claimed integer;
  admission jsonb;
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
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  agent := p_payload ->> 'agentRef';
  agent_version := CASE
    WHEN (p_payload ->> 'agentVersion') ~ '^[0-9]+$' THEN (p_payload ->> 'agentVersion')::integer
    ELSE NULL
  END;
  context := p_payload ->> 'inboundContext';
  canonical := p_payload ->> 'canonicalExtension';
  voipline := p_payload ->> 'voiplineEndpoint';
  retell := p_payload ->> 'retellEndpoint';
  webhook := p_payload ->> 'inboundWebhookUrl';
  attestation := pg_catalog.btrim(coalesce(p_payload ->> 'attestation', ''));
  fingerprint := pg_catalog.md5(pg_catalog.jsonb_build_object(
    'operation', 'verify_managed_routing_provider',
    'subscription', p_subscription,
    'version', p_expected_version,
    'location', chosen_location,
    'payload', p_payload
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
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('not_managed_number', NULL),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.locations loc
    WHERE loc.id = chosen_location AND loc.business_id = sub.business_id
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'location', 'live', false);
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
  allocated := setup.assigned_number_e164;
  destination := setup.destination_mobile_e164;
  IF setup.configuration_status IS DISTINCT FROM 'configured'
    OR allocated IS NULL
    OR destination IS NULL
    OR destination !~ '^\+447[0-9]{9}$'
  THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'not_configured',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('not_configured', allocated),
      'missingPrerequisites', admin_private.telloya_managed_routing_missing_prerequisites_v1(p_subscription, chosen_location),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'wrong_environment', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF coalesce(p_payload ->> 'approveProviderVerification', '') IS DISTINCT FROM 'true' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'approval_required', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.agent_ref, config.version INTO loc_agent, loc_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF loc_agent IS NULL OR loc_version IS NULL THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'receptionist_unrecorded',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('receptionist_unrecorded', allocated),
      'missingPrerequisites', admin_private.telloya_managed_routing_missing_prerequisites_v1(p_subscription, chosen_location),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF agent IS NULL OR agent !~ '^[A-Za-z0-9_-]{8,128}$' OR agent IS DISTINCT FROM loc_agent THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'agent_mismatch',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('agent_mismatch', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF agent_version IS NULL OR agent_version < 1 THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'version_required',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('version_required', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  recorded_published := admin_private.telloya_recorded_published_retell_version_v1(sub.id, chosen_location);
  IF recorded_published IS NOT NULL AND agent_version IS DISTINCT FROM recorded_published THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'version_mismatch',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('version_mismatch', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF coalesce(p_payload ->> 'assignedE164', '') IS DISTINCT FROM allocated THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'did_mismatch',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('did_mismatch', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF context IS DISTINCT FROM 'voipline-inbound-test' THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'asterisk_context',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('asterisk_context', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF canonical IS DISTINCT FROM pg_catalog.substr(allocated, 2) THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'canonical_extension',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('canonical_extension', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF voipline IS DISTINCT FROM 'voipline-outbound' THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'voipline_endpoint',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('voipline_endpoint', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF retell IS DISTINCT FROM 'retell-rd' THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'retell_endpoint',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('retell_endpoint', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF webhook IS NULL OR webhook !~ '^https://[^[:space:]"<>]+/api/webhooks/retell$'
    OR char_length(attestation) < 20 OR char_length(attestation) > 500
  THEN
    outcome := pg_catalog.jsonb_build_object('status', 'invalid', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner_row
    WHERE owner_row.provider = 'telloya_voice'
      AND owner_row.e164 = allocated
      AND (
        owner_row.customer_id IS DISTINCT FROM sub.customer_id
        OR owner_row.business_id IS DISTINCT FROM sub.business_id
        OR owner_row.location_id IS DISTINCT FROM chosen_location
        OR owner_row.subscription_id IS DISTINCT FROM sub.id
        OR owner_row.environment IS DISTINCT FROM 'dev'
      )
  ) THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'owner_conflict',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('owner_conflict', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  INSERT INTO admin_private.commercial_provider_number_owners (
    provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
  ) VALUES (
    'telloya_voice', allocated, 'dev', sub.customer_id, sub.business_id, chosen_location, sub.id, agent
  )
  ON CONFLICT (provider, e164) DO UPDATE
  SET agent_ref = EXCLUDED.agent_ref
  WHERE admin_private.commercial_provider_number_owners.customer_id = EXCLUDED.customer_id
    AND admin_private.commercial_provider_number_owners.business_id = EXCLUDED.business_id
    AND admin_private.commercial_provider_number_owners.location_id = EXCLUDED.location_id
    AND admin_private.commercial_provider_number_owners.subscription_id = EXCLUDED.subscription_id
    AND admin_private.commercial_provider_number_owners.environment = EXCLUDED.environment;
  GET DIAGNOSTICS claimed = ROW_COUNT;
  IF claimed IS DISTINCT FROM 1 THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'owner_conflict',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('owner_conflict', allocated),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  UPDATE admin_private.commercial_telephone_provider_configurations config
  SET status = 'revoked', revoked_at = pg_catalog.now()
  WHERE config.e164 = allocated AND config.revoked_at IS NULL;

  INSERT INTO admin_private.commercial_telephone_provider_configurations(
    environment, e164, agent_ref, agent_version, no_default_inbound_agent, backup_routing_disabled,
    inbound_webhook_configured, outbound_agent_absent, telephony, trunk_name, diversion_is_trunk_did,
    webhook_url, provider_read, source, status, approved_by, request_id
  ) VALUES (
    'dev', allocated, agent, agent_version, true, true,
    true, true, 'custom', 'voipline-inbound-test', true,
    webhook,
    pg_catalog.jsonb_build_object(
      'architecture', 'asterisk_voipline',
      'inboundContext', context,
      'canonicalExtension', canonical,
      'voiplineEndpoint', voipline,
      'retellEndpoint', retell,
      'agentRef', agent,
      'agentVersion', agent_version,
      'configurationVersion', loc_version,
      'assignedE164', allocated,
      'destinationMobileE164', destination
    ),
    'asterisk_voipline_attested',
    'current',
    actor,
    p_request
  );

  INSERT INTO admin_private.telloya_managed_routing_provider_verifications(
    request_id, subscription_id, location_id, assigned_e164, destination_mobile_e164,
    agent_ref, agent_version, configuration_version, inbound_context, canonical_extension, voipline_endpoint,
    retell_endpoint, inbound_webhook_url, attestation, recorded_by
  ) VALUES (
    p_request, sub.id, chosen_location, allocated, destination,
    agent, agent_version, loc_version, context, canonical, voipline,
    retell, webhook, attestation, actor
  );

  admission := admin_private.commercial_telephone_admission_status_v1(allocated);
  outcome := pg_catalog.jsonb_build_object(
    'status', 'ok',
    'e164', allocated,
    'agentRef', agent,
    'agentVersion', agent_version,
    'configurationVersion', loc_version,
    'source', 'asterisk_voipline_attested',
    'verified', coalesce((admission ->> 'verified')::boolean, false),
    'live', false,
    'callPlaced', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_verify_provider_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_verify_provider_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_verify_provider_v1(text, uuid, uuid, integer, jsonb) IS
  'Audited VoIPline/Asterisk verification of a Managed Business Number DID. The attested published Retell version must match the recorded receptionist published version. Local configuration version is a separate value. Re-verification is required after DID, destination, agent, configuration, or published version changes. Does not fabricate a Retell phone-number API read or set LIVE.';

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_evidence_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  actor uuid;
  loc uuid;
  config_version integer;
  facets jsonb;
BEGIN
  actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;
  SELECT map.location_id INTO loc
  FROM public.onboarding_requests req
  JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
  WHERE req.commercial_subscription_id = p_subscription
  ORDER BY map.location_id
  LIMIT 1;
  SELECT config.version INTO config_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = loc
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'facet', evidence.facet,
    'callId', evidence.call_id,
    'eventId', evidence.event_id,
    'outcome', evidence.outcome,
    'durationSeconds', evidence.duration_seconds,
    'capturedAt', evidence.captured_at,
    'assignedE164', evidence.assigned_e164,
    'destinationMobileE164', evidence.destination_mobile_e164,
    'agentVersion', evidence.agent_version
  ) ORDER BY evidence.facet), '[]'::jsonb)
  INTO facets
  FROM admin_private.telloya_managed_routing_test_evidence evidence
  JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, loc) binding ON true
  WHERE evidence.subscription_id = p_subscription
    AND evidence.location_id = loc
    AND evidence.configuration_version = config_version
    AND evidence.assigned_e164 = binding.assigned_e164
    AND evidence.destination_mobile_e164 = binding.destination_mobile_e164
    AND evidence.agent_ref = binding.agent_ref
    AND evidence.agent_version = binding.published_version;
  RETURN jsonb_build_object(
    'status', 'ready',
    'locationId', loc,
    'configurationVersion', config_version,
    'publishedRetellVersion', (
      SELECT binding.published_version
      FROM admin_private.telloya_managed_routing_current_binding_v1(p_subscription, loc) binding
    ),
    'complete', admin_private.telloya_managed_routing_evidence_complete_v1(p_subscription, loc, config_version),
    'facets', facets,
    'calls', admin_private.telloya_managed_routing_observed_calls_v1(p_subscription, loc),
    'live', false
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_evidence_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_evidence_v1(text, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_observed_calls_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  listed jsonb;
BEGIN
  IF p_subscription IS NULL OR p_location IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;
  SELECT coalesce(
    jsonb_agg(row_payload ORDER BY (row_payload ->> 'startedAt'), (row_payload ->> 'callId')),
    '[]'::jsonb
  )
  INTO listed
  FROM (
    SELECT jsonb_build_object(
      'callId', grouped.call_id,
      'eventId', grouped.event_id,
      'outcome', grouped.outcome,
      'durationSeconds', grouped.duration_seconds,
      'retellConnected', grouped.retell_connected,
      'startedAt', grouped.started_at,
      'endedAt', grouped.ended_at,
      'recordedFacets', coalesce((
        SELECT jsonb_agg(evidence.facet ORDER BY evidence.facet)
        FROM admin_private.telloya_managed_routing_test_evidence evidence
        WHERE evidence.subscription_id = p_subscription
          AND evidence.location_id = p_location
          AND evidence.call_id = grouped.call_id
          AND evidence.configuration_version = grouped.configuration_version
          AND evidence.agent_version = grouped.agent_version
          AND evidence.assigned_e164 = grouped.assigned_e164
          AND evidence.destination_mobile_e164 = grouped.destination_mobile_e164
      ), '[]'::jsonb),
      'eligibleFacets', (
        SELECT coalesce(jsonb_agg(facet ORDER BY facet), '[]'::jsonb)
        FROM (
          SELECT 'ai_fallback'::text AS facet
          WHERE grouped.fallback_leg
          UNION ALL
          SELECT 'caller_identity'
          WHERE grouped.accepted_conversation
          UNION ALL
          SELECT 'two_way_audio'
          WHERE grouped.accepted_conversation
        ) facets
      )
    ) AS row_payload
    FROM (
      SELECT
        admission.call_id,
        (array_agg(leg.event_id ORDER BY
          CASE WHEN leg.outcome IN (
            'no_answer', 'rejected', 'missing_dtmf', 'invalid_dtmf', 'voicemail_or_unaccepted'
          ) THEN 0 ELSE 1 END,
          leg.started_at ASC,
          leg.event_id ASC
        ))[1] AS event_id,
        (array_agg(leg.outcome ORDER BY
          CASE WHEN leg.outcome IN (
            'no_answer', 'rejected', 'missing_dtmf', 'invalid_dtmf', 'voicemail_or_unaccepted'
          ) THEN 0 ELSE 1 END,
          leg.started_at ASC,
          leg.event_id ASC
        ))[1] AS outcome,
        bool_or(leg.retell_connected) AS retell_connected,
        min(leg.started_at) AS started_at,
        max(leg.ended_at) AS ended_at,
        (array_agg(
          greatest(0, floor(extract(epoch FROM (leg.ended_at - leg.started_at))))::integer
          ORDER BY
            CASE WHEN leg.outcome IN (
              'no_answer', 'rejected', 'missing_dtmf', 'invalid_dtmf', 'voicemail_or_unaccepted'
            ) THEN 0 ELSE 1 END,
            leg.started_at ASC,
            leg.event_id ASC
        ))[1] AS duration_seconds,
        bool_or(leg.outcome IN (
          'no_answer', 'rejected', 'missing_dtmf', 'invalid_dtmf', 'voicemail_or_unaccepted', 'ai'
        )) AS fallback_leg,
        bool_or(
          leg.outcome = 'accepted'
          AND greatest(0, floor(extract(epoch FROM (leg.ended_at - leg.started_at))))::integer >= 1
        ) AS accepted_conversation,
        binding.configuration_version,
        binding.published_version AS agent_version,
        binding.assigned_e164,
        binding.destination_mobile_e164
      FROM admin_private.telloya_managed_routing_call_admissions admission
      JOIN admin_private.telloya_managed_routing_leg_events leg
        ON leg.call_id = admission.call_id
       AND leg.subscription_id = admission.subscription_id
      JOIN admin_private.telloya_managed_routing_test_bindings session_binding
        ON session_binding.session_id = admission.session_id
      JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, p_location) binding ON true
      WHERE admission.subscription_id = p_subscription
        AND admission.classification = 'controlled'
        AND leg.purpose = 'controlled_setup'
        AND session_binding.location_id = p_location
        AND session_binding.assigned_e164 IS NOT DISTINCT FROM binding.assigned_e164
        AND session_binding.destination_mobile_e164 IS NOT DISTINCT FROM binding.destination_mobile_e164
        AND session_binding.agent_ref IS NOT DISTINCT FROM binding.agent_ref
        AND session_binding.configuration_version IS NOT DISTINCT FROM binding.configuration_version
        AND session_binding.agent_version IS NOT DISTINCT FROM binding.published_version
      GROUP BY
        admission.call_id,
        binding.configuration_version,
        binding.published_version,
        binding.assigned_e164,
        binding.destination_mobile_e164
    ) grouped
  ) listed_rows;
  RETURN listed;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_observed_calls_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_ingest_v1(
  p_event_id text,
  p_subscription uuid,
  p_number_e164 text,
  p_billable_seconds integer,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_call_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  minutes integer;
  existing admin_private.telloya_managed_routing_usage;
  inserted_event text;
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  reservation admin_private.telloya_managed_routing_reservations;
  period_start timestamptz;
  period_end timestamptz;
  used integer;
  number_e164 text;
  leg_outcome text;
BEGIN
  number_e164 := admin_private.telloya_uk_e164_v1(p_number_e164);
  IF p_event_id IS NULL OR char_length(p_event_id) < 8 OR char_length(p_event_id) > 128
    OR p_subscription IS NULL
    OR number_e164 IS NULL
    OR p_billable_seconds IS NULL OR p_billable_seconds < 0 OR p_billable_seconds > 86400
    OR p_started_at IS NULL OR p_ended_at IS NULL OR p_ended_at < p_started_at
    OR (p_call_id IS NOT NULL AND (char_length(p_call_id) < 8 OR char_length(p_call_id) > 128))
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(p_subscription);
  SELECT leg.outcome INTO leg_outcome
  FROM admin_private.telloya_managed_routing_leg_events leg
  WHERE leg.event_id = p_event_id;
  IF leg_outcome = 'ai' THEN
    RETURN jsonb_build_object(
      'status', 'success',
      'duplicate', false,
      'minutes', 0,
      'usedMinutes', 0,
      'overageCharged', false
    );
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing_subscription');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;

  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup
  WHERE subscription_id = p_subscription;
  IF setup.assigned_number_e164 IS DISTINCT FROM number_e164 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'number_mismatch');
  END IF;

  PERFORM 1
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = p_subscription
    AND session.allocated_e164 = number_e164
  ORDER BY session.id
  FOR UPDATE;

  PERFORM admin_private.telloya_managed_release_expired_reservations_v1(p_subscription);

  minutes := ceil(p_billable_seconds::numeric / 60.0)::integer;
  IF minutes > 0 AND NOT admin_private.telloya_managed_routing_allowance_authorised_v1(
    p_subscription, number_e164, p_call_id
  ) THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'admission_required',
      'minutes', 0,
      'overageCharged', false
    );
  END IF;

  SELECT * INTO existing FROM admin_private.telloya_managed_routing_usage usage WHERE usage.event_id = p_event_id;
  IF existing.event_id IS NOT NULL THEN
    IF existing.subscription_id IS DISTINCT FROM p_subscription
      OR existing.number_e164 IS DISTINCT FROM number_e164
      OR existing.billable_seconds IS DISTINCT FROM p_billable_seconds
      OR existing.call_id IS DISTINCT FROM p_call_id
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN jsonb_build_object('status', 'success', 'duplicate', true, 'minutes', existing.billable_minutes, 'overageCharged', false);
  END IF;

  IF p_call_id IS NOT NULL THEN
    SELECT * INTO reservation
    FROM admin_private.telloya_managed_routing_reservations
    WHERE subscription_id = p_subscription
      AND call_id = p_call_id
      AND state = 'open'
    FOR UPDATE;
    IF reservation.id IS NULL THEN
      SELECT * INTO reservation
      FROM admin_private.telloya_managed_routing_reservations
      WHERE subscription_id = p_subscription
        AND call_id = p_call_id
      ORDER BY created_at DESC, id DESC
      LIMIT 1
      FOR UPDATE;
    END IF;
  END IF;

  IF reservation.id IS NOT NULL THEN
    IF reservation.number_e164 IS DISTINCT FROM number_e164 THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'number_mismatch');
    END IF;
    period_start := reservation.billing_period_start;
    period_end := reservation.billing_period_end;
  ELSE
    IF sub.current_period_start IS NULL OR sub.current_period_end IS NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'period_closed');
    END IF;
    period_start := sub.current_period_start;
    period_end := sub.current_period_end;
  END IF;

  INSERT INTO admin_private.telloya_managed_routing_usage (
    event_id, subscription_id, number_e164, call_id, billing_period_start, billing_period_end,
    billable_seconds, billable_minutes, started_at, ended_at
  ) VALUES (
    p_event_id, p_subscription, number_e164, p_call_id, period_start, period_end,
    p_billable_seconds, minutes, p_started_at, p_ended_at
  )
  ON CONFLICT (event_id) DO NOTHING
  RETURNING telloya_managed_routing_usage.event_id INTO inserted_event;
  IF inserted_event IS NULL THEN
    SELECT * INTO existing FROM admin_private.telloya_managed_routing_usage usage WHERE usage.event_id = p_event_id;
    IF existing.event_id IS NOT NULL THEN
      IF existing.subscription_id IS DISTINCT FROM p_subscription
        OR existing.number_e164 IS DISTINCT FROM number_e164
        OR existing.billable_seconds IS DISTINCT FROM p_billable_seconds
        OR existing.call_id IS DISTINCT FROM p_call_id
      THEN
        RETURN jsonb_build_object('status', 'conflict');
      END IF;
      RETURN jsonb_build_object('status', 'success', 'duplicate', true, 'minutes', existing.billable_minutes, 'overageCharged', false);
    END IF;
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF reservation.id IS NOT NULL AND reservation.state = 'open' THEN
    UPDATE admin_private.telloya_managed_routing_reservations
    SET state = 'consumed',
        released_at = pg_catalog.now(),
        settled_event_id = p_event_id
    WHERE id = reservation.id
      AND state = 'open';
  END IF;

  used := admin_private.telloya_managed_routing_used_minutes_v1(p_subscription, period_start, period_end);
  IF used >= 800 THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes
    ) VALUES (p_subscription, period_start, 'warn_80', used)
    ON CONFLICT DO NOTHING;
  END IF;
  IF used >= 1000 THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes
    ) VALUES (p_subscription, period_start, 'exhausted_100', used)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'duplicate', false,
    'minutes', minutes,
    'usedMinutes', used,
    'overageCharged', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text) IS
  'Operational mobile-leg ingest. AI-fallback outcomes do not write customer routing minutes. Controlled DIRECT_REACHABILITY evidence never reaches this function with billable seconds.';

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_ingest_event_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  chosen_event text;
  subscription uuid;
  number_e164 text;
  call_id text;
  allowance integer;
  carrier integer;
  outcome text;
  retell_connected boolean;
  controlled boolean;
  started timestamptz;
  ended timestamptz;
  existing admin_private.telloya_managed_routing_leg_events;
  inserted_event text;
  usage_row jsonb;
  purpose text;
  class text;
  authorised boolean;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  chosen_event := p_payload ->> 'eventId';
  subscription := NULLIF(p_payload ->> 'subscriptionId', '')::uuid;
  number_e164 := admin_private.telloya_uk_e164_v1(p_payload ->> 'numberE164');
  call_id := NULLIF(p_payload ->> 'callId', '');
  allowance := coalesce((p_payload ->> 'billableSeconds')::integer, (p_payload ->> 'allowanceSeconds')::integer);
  carrier := coalesce((p_payload ->> 'carrierBillableSeconds')::integer, allowance, 0);
  outcome := coalesce(NULLIF(p_payload ->> 'outcome', ''), 'hangup');
  retell_connected := coalesce((p_payload ->> 'retellConnected')::boolean, false);
  started := (p_payload ->> 'startedAt')::timestamptz;
  ended := (p_payload ->> 'endedAt')::timestamptz;
  IF chosen_event IS NULL OR char_length(chosen_event) < 8 OR char_length(chosen_event) > 128
    OR subscription IS NULL
    OR number_e164 IS NULL
    OR allowance IS NULL OR allowance < 0 OR allowance > 86400
    OR carrier < 0 OR carrier > 86400
    OR char_length(outcome) < 1 OR char_length(outcome) > 64
    OR started IS NULL OR ended IS NULL OR ended < started
    OR (call_id IS NOT NULL AND (char_length(call_id) < 8 OR char_length(call_id) > 128))
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(subscription);

  PERFORM 1
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = subscription
    AND session.allocated_e164 = number_e164
  ORDER BY session.id
  FOR UPDATE;

  class := admin_private.telloya_managed_routing_call_classification_v1(
    subscription, number_e164, call_id
  );
  authorised := admin_private.telloya_managed_routing_allowance_authorised_v1(
    subscription, number_e164, call_id
  );
  IF class IS NOT DISTINCT FROM 'controlled' THEN
    controlled := true;
  ELSIF class IS NOT DISTINCT FROM 'operational' THEN
    controlled := false;
  ELSE
    controlled := false;
  END IF;
  IF controlled THEN
    allowance := 0;
  ELSIF allowance > 0 AND NOT authorised THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'admission_required',
      'minutes', 0,
      'carrierSeconds', carrier,
      'controlledTest', false,
      'overageCharged', false
    );
  END IF;
  purpose := CASE WHEN controlled THEN 'controlled_setup' ELSE 'operational' END;

  SELECT * INTO existing
  FROM admin_private.telloya_managed_routing_leg_events
  WHERE telloya_managed_routing_leg_events.event_id = chosen_event;
  IF existing.event_id IS NULL THEN
    INSERT INTO admin_private.telloya_managed_routing_leg_events (
      event_id, subscription_id, number_e164, call_id, purpose, outcome,
      allowance_seconds, carrier_seconds, billable, started_at, ended_at, retell_connected
    ) VALUES (
      chosen_event, subscription, number_e164, call_id, purpose, outcome,
      allowance, carrier, purpose = 'operational' AND allowance > 0, started, ended, retell_connected
    )
    ON CONFLICT (event_id) DO NOTHING
    RETURNING telloya_managed_routing_leg_events.event_id INTO inserted_event;
    IF inserted_event IS NULL THEN
      SELECT * INTO existing
      FROM admin_private.telloya_managed_routing_leg_events
      WHERE telloya_managed_routing_leg_events.event_id = chosen_event;
    END IF;
  END IF;
  IF existing.event_id IS NOT NULL THEN
    IF existing.subscription_id IS DISTINCT FROM subscription
      OR existing.number_e164 IS DISTINCT FROM number_e164
      OR existing.call_id IS DISTINCT FROM call_id
      OR existing.purpose IS DISTINCT FROM purpose
      OR existing.allowance_seconds IS DISTINCT FROM allowance
      OR existing.carrier_seconds IS DISTINCT FROM carrier
      OR existing.retell_connected IS DISTINCT FROM retell_connected
    THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    IF purpose = 'operational' AND authorised THEN
      usage_row := public.telloya_managed_routing_ingest_v1(
        chosen_event, subscription, number_e164, allowance, started, ended, call_id
      );
    END IF;
    RETURN coalesce(usage_row, pg_catalog.jsonb_build_object('status', 'success'))
      || pg_catalog.jsonb_build_object(
        'duplicate', true,
        'carrierSeconds', existing.carrier_seconds,
        'controlledTest', purpose = 'controlled_setup',
        'retellConnected', existing.retell_connected,
        'overageCharged', false
      );
  END IF;

  IF purpose = 'controlled_setup' OR NOT authorised THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'success',
      'duplicate', false,
      'minutes', 0,
      'carrierSeconds', carrier,
      'controlledTest', purpose = 'controlled_setup',
      'retellConnected', retell_connected,
      'overageCharged', false
    );
  END IF;

  usage_row := public.telloya_managed_routing_ingest_v1(
    chosen_event, subscription, number_e164, allowance, started, ended, call_id
  );
  RETURN coalesce(usage_row, pg_catalog.jsonb_build_object('status', 'invalid'))
    || pg_catalog.jsonb_build_object(
      'carrierSeconds', carrier,
      'controlledTest', false,
      'retellConnected', retell_connected,
      'overageCharged', false
    );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_ingest_event_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_ingest_event_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_ingest_event_v1(jsonb) IS
  'Idempotent mobile-leg ingest. retellConnected is stored, never inferred from no_answer, duration, or carrier seconds. Classification is the call-identity admission. Customer allowance requires a matching authorised admission or reservation. overageCharged is always false.';

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_confirm_observation_v1(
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
  chosen_call text;
  facet text;
  observed_caller text;
  audio_observation text;
  retell_observation text;
  attestation text;
  binding record;
  session_row admin_private.commercial_telephone_test_sessions;
  session_binding admin_private.telloya_managed_routing_test_bindings;
  admission admin_private.telloya_managed_routing_call_admissions;
  leg admin_private.telloya_managed_routing_leg_events;
  duration integer;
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
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  chosen_call := NULLIF(p_payload ->> 'callId', '');
  facet := p_payload ->> 'facet';
  observed_caller := admin_private.telloya_uk_e164_v1(p_payload ->> 'observedCaller');
  audio_observation := NULLIF(p_payload ->> 'audioObservation', '');
  retell_observation := NULLIF(p_payload ->> 'retellObservation', '');
  attestation := pg_catalog.btrim(coalesce(p_payload ->> 'attestation', ''));
  IF chosen_call IS NULL OR char_length(chosen_call) < 8 OR char_length(chosen_call) > 128
    OR facet NOT IN ('ai_fallback', 'caller_identity', 'two_way_audio')
    OR char_length(attestation) < 20 OR char_length(attestation) > 500
    OR (audio_observation IS NOT NULL AND audio_observation NOT IN ('two_way', 'one_way', 'missing'))
    OR (retell_observation IS NOT NULL AND retell_observation NOT IN ('answered', 'failed'))
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false);
  END IF;
  fingerprint := pg_catalog.md5(pg_catalog.jsonb_build_object(
    'operation', 'confirm_managed_routing_observation',
    'subscription', p_subscription,
    'version', p_expected_version,
    'location', chosen_location,
    'payload', p_payload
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
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('not_managed_number', NULL),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.locations loc
    WHERE loc.id = chosen_location AND loc.business_id = sub.business_id
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'location', 'live', false);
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

  SELECT * INTO binding
  FROM admin_private.telloya_managed_routing_current_binding_v1(p_subscription, chosen_location);
  IF binding.verified IS DISTINCT FROM true THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'provider_admission_unverified',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('provider_admission_unverified', binding.assigned_e164),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT * INTO admission
  FROM admin_private.telloya_managed_routing_call_admissions stored
  WHERE stored.call_id = chosen_call
    AND stored.subscription_id = p_subscription
    AND stored.classification = 'controlled';
  IF admission.call_id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'observation_unlinked',
      'message', 'Link the observation to a completed controlled call on this dedicated DID.',
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO session_row
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.id = admission.session_id;
  SELECT * INTO session_binding
  FROM admin_private.telloya_managed_routing_test_bindings stored
  WHERE stored.session_id = admission.session_id;
  IF session_binding.session_id IS NULL
    OR session_binding.location_id IS DISTINCT FROM chosen_location
    OR session_binding.assigned_e164 IS DISTINCT FROM binding.assigned_e164
    OR session_binding.destination_mobile_e164 IS DISTINCT FROM binding.destination_mobile_e164
    OR session_binding.agent_ref IS DISTINCT FROM binding.agent_ref
    OR session_binding.configuration_version IS DISTINCT FROM binding.configuration_version
    OR session_binding.agent_version IS DISTINCT FROM binding.published_version
  THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'verification_stale',
      'message', admin_private.telloya_managed_routing_prerequisite_message_v1('verification_stale', binding.assigned_e164),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT * INTO leg
  FROM admin_private.telloya_managed_routing_leg_events stored
  WHERE stored.call_id = chosen_call
    AND stored.subscription_id = p_subscription
    AND stored.purpose = 'controlled_setup'
  ORDER BY stored.started_at DESC, stored.event_id DESC
  LIMIT 1;
  IF leg.event_id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', 'observation_unlinked',
      'message', 'Link the observation to a completed controlled call on this dedicated DID.',
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF facet = 'caller_identity' THEN
    SELECT * INTO leg
    FROM admin_private.telloya_managed_routing_leg_events stored
    WHERE stored.call_id = chosen_call
      AND stored.subscription_id = p_subscription
      AND stored.purpose = 'controlled_setup'
      AND stored.outcome = 'accepted'
      AND greatest(0, floor(extract(epoch FROM (stored.ended_at - stored.started_at)))::integer) >= 1
    ORDER BY stored.started_at DESC, stored.event_id DESC
    LIMIT 1;
    duration := CASE
      WHEN leg.event_id IS NULL THEN 0
      ELSE greatest(0, floor(extract(epoch FROM (leg.ended_at - leg.started_at)))::integer)
    END;
    IF observed_caller IS NULL
      OR session_row.approved_caller_e164 IS DISTINCT FROM observed_caller
    THEN
      outcome := pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', 'identity_mismatch',
        'message', 'The observed caller identity does not match the authorised caller for this controlled test.',
        'live', false
      );
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF leg.event_id IS NULL THEN
      outcome := pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', 'facet_call_mismatch',
        'message', 'Caller identity must be confirmed on the accepted mobile conversation, not on an unanswered fallback call.',
        'live', false
      );
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
  ELSIF facet = 'two_way_audio' THEN
    SELECT * INTO leg
    FROM admin_private.telloya_managed_routing_leg_events stored
    WHERE stored.call_id = chosen_call
      AND stored.subscription_id = p_subscription
      AND stored.purpose = 'controlled_setup'
      AND stored.outcome = 'accepted'
      AND greatest(0, floor(extract(epoch FROM (stored.ended_at - stored.started_at)))::integer) >= 1
    ORDER BY stored.started_at DESC, stored.event_id DESC
    LIMIT 1;
    duration := CASE
      WHEN leg.event_id IS NULL THEN 0
      ELSE greatest(0, floor(extract(epoch FROM (leg.ended_at - leg.started_at)))::integer)
    END;
    IF audio_observation IS DISTINCT FROM 'two_way' OR duration < 1 THEN
      outcome := pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', CASE WHEN audio_observation IS DISTINCT FROM 'two_way' THEN 'audio_not_two_way' ELSE 'facet_call_mismatch' END,
        'message', CASE
          WHEN audio_observation IS DISTINCT FROM 'two_way' THEN
            'Two-way audio is not confirmed from the observed controlled call. Duration and carrier seconds are not proof.'
          ELSE
            'Two-way audio must be confirmed on the accepted mobile conversation, not on an unanswered fallback call. Mobile-leg duration is not proof.'
        END,
        'live', false
      );
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
  ELSIF facet = 'ai_fallback' THEN
    SELECT * INTO leg
    FROM admin_private.telloya_managed_routing_leg_events stored
    WHERE stored.call_id = chosen_call
      AND stored.subscription_id = p_subscription
      AND stored.purpose = 'controlled_setup'
      AND stored.outcome IN (
        'no_answer', 'rejected', 'missing_dtmf', 'invalid_dtmf', 'voicemail_or_unaccepted', 'ai'
      )
    ORDER BY stored.started_at DESC, stored.event_id DESC
    LIMIT 1;
    duration := CASE
      WHEN leg.event_id IS NULL THEN 0
      ELSE greatest(0, floor(extract(epoch FROM (leg.ended_at - leg.started_at)))::integer)
    END;
    IF retell_observation IS DISTINCT FROM 'answered' THEN
      outcome := pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', 'retell_not_answered',
        'message', 'A successful Retell connection was not observed on this controlled call. no_answer, an attempted fallback, and mobile-leg duration are not proof Retell answered.',
        'live', false
      );
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF leg.event_id IS NULL THEN
      outcome := pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', 'facet_call_mismatch',
        'message', 'AI fallback must be confirmed on the unanswered mobile call that fell back to Retell, not on an accepted mobile conversation. Mobile-leg duration is not proof Retell answered.',
        'live', false
      );
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
  END IF;

  INSERT INTO admin_private.telloya_managed_routing_observation_confirmations (
    request_id, subscription_id, location_id, configuration_version, agent_version,
    assigned_e164, destination_mobile_e164, facet, call_id, event_id,
    observed_caller_e164, audio_observation, retell_observation, attestation, recorded_by
  ) VALUES (
    p_request, p_subscription, chosen_location, binding.configuration_version, binding.published_version,
    binding.assigned_e164, binding.destination_mobile_e164, facet, chosen_call, leg.event_id,
    observed_caller, audio_observation, retell_observation, attestation, actor
  );
  PERFORM admin_private.telloya_managed_routing_record_facet_v1(
    p_subscription, chosen_location, facet, chosen_call, leg.event_id,
    CASE
      WHEN facet = 'ai_fallback' THEN 'ai'
      WHEN facet = 'two_way_audio' THEN 'observed_two_way'
      ELSE 'observed_identity'
    END,
    duration
  );
  outcome := pg_catalog.jsonb_build_object(
    'status', 'ok',
    'facet', facet,
    'callId', chosen_call,
    'complete', admin_private.telloya_managed_routing_evidence_complete_v1(
      p_subscription, chosen_location, binding.configuration_version
    ),
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_confirm_observation_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_confirm_observation_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_confirm_observation_v1(text, uuid, uuid, integer, jsonb) IS
  'Audited Admin confirmation of an observed controlled routing test. Linked to the corresponding admit and ingest records. Rejects stale bindings and incorrect call/facet pairs. An unanswered Asterisk mobile leg may have zero duration; that duration is not proof of two-way audio, caller identity, or a successful Retell connection. AI fallback is confirmed on the unanswered fallback call, not on an accepted mobile conversation.';

CREATE OR REPLACE FUNCTION public.telloya_managed_number_setup_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  actor uuid;
  setup admin_private.telloya_managed_number_setup;
  session_row admin_private.commercial_telephone_test_sessions;
  loc uuid;
  admission jsonb;
  missing jsonb;
  config_version integer;
  facets jsonb;
  calls jsonb;
BEGIN
  actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = p_subscription;
  SELECT * INTO session_row
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = p_subscription
    AND session.intent = 'DIRECT_REACHABILITY'
    AND session.environment = 'dev'
    AND session.status = 'open'
    AND session.expires_at > pg_catalog.now()
  ORDER BY session.created_at DESC
  LIMIT 1;
  SELECT map.location_id INTO loc
  FROM public.onboarding_requests req
  JOIN admin_private.onboarding_request_locations map ON map.onboarding_request_id = req.id
  WHERE req.commercial_subscription_id = p_subscription
  ORDER BY map.location_id
  LIMIT 1;
  missing := CASE
    WHEN loc IS NULL THEN '[]'::jsonb
    ELSE admin_private.telloya_managed_routing_missing_prerequisites_v1(p_subscription, loc)
  END;
  SELECT config.version INTO config_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = loc
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'facet', evidence.facet,
    'callId', evidence.call_id,
    'eventId', evidence.event_id,
    'outcome', evidence.outcome,
    'durationSeconds', evidence.duration_seconds,
    'capturedAt', evidence.captured_at
  ) ORDER BY evidence.facet), '[]'::jsonb)
  INTO facets
  FROM admin_private.telloya_managed_routing_test_evidence evidence
  JOIN admin_private.telloya_managed_routing_current_binding_v1(p_subscription, loc) binding ON true
  WHERE evidence.subscription_id = p_subscription
    AND evidence.location_id = loc
    AND evidence.configuration_version = config_version
    AND evidence.assigned_e164 = binding.assigned_e164
    AND evidence.destination_mobile_e164 = binding.destination_mobile_e164
    AND evidence.agent_ref = binding.agent_ref
    AND evidence.agent_version = binding.published_version;
  calls := admin_private.telloya_managed_routing_observed_calls_v1(p_subscription, loc);
  admission := admin_private.commercial_telephone_admission_status_v1(setup.assigned_number_e164);
  IF setup.subscription_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'ready',
      'recordVersion', 0,
      'preferredDiallingArea', '',
      'destinationMobileE164', NULL,
      'assignedNumberE164', NULL,
      'providerAllocationRef', '',
      'configurationStatus', 'pending',
      'testResult', 'pending',
      'destinationVerified', false,
      'routingTestStatus', NULL,
      'routingTestExpiresAt', NULL,
      'routingTestCallerE164', NULL,
      'providerVerified', false,
      'providerSource', NULL,
      'agentRef', NULL,
      'agentVersion', NULL,
      'locationId', loc,
      'routingEvidenceComplete', false,
      'routingFacets', coalesce(facets, '[]'::jsonb),
      'routingCalls', coalesce(calls, '[]'::jsonb),
      'missingPrerequisites', missing
    );
  END IF;
  RETURN jsonb_build_object(
    'status', 'ready',
    'recordVersion', setup.record_version,
    'preferredDiallingArea', setup.preferred_dialling_area,
    'destinationMobileE164', setup.destination_mobile_e164,
    'assignedNumberE164', setup.assigned_number_e164,
    'providerAllocationRef', setup.provider_allocation_ref,
    'configurationStatus', setup.configuration_status,
    'testResult', setup.test_result,
    'destinationVerified', setup.destination_verified,
    'routingTestStatus', session_row.status,
    'routingTestExpiresAt', session_row.expires_at,
    'routingTestCallerE164', session_row.approved_caller_e164,
    'providerVerified', coalesce((admission ->> 'verified')::boolean, false),
    'providerSource', (
      SELECT config.source
      FROM admin_private.commercial_telephone_provider_configurations config
      WHERE config.e164 = setup.assigned_number_e164
        AND config.revoked_at IS NULL
        AND config.status = 'current'
      ORDER BY config.approved_at DESC
      LIMIT 1
    ),
    'agentRef', admission ->> 'agentRef',
    'agentVersion', (admission ->> 'agentVersion')::integer,
    'locationId', loc,
    'routingEvidenceComplete', admin_private.telloya_managed_routing_evidence_complete_v1(
      p_subscription, loc, config_version
    ),
    'routingFacets', coalesce(facets, '[]'::jsonb),
    'routingCalls', coalesce(calls, '[]'::jsonb),
    'missingPrerequisites', missing
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_number_setup_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_number_setup_v1(text, uuid)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_number_setup_v1(text, uuid) IS
  'Admin Managed Business Number setup read. Returns completed controlled routing-test calls and recorded facets so operators confirm observations against listed calls. Does not require a call-id form field, SQL, a separate Retell number, or live answering.';

COMMIT;
