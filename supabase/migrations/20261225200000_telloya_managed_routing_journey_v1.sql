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
-- Live answering stays off until a named DEV grant and activation command.

BEGIN;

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
    UNIQUE (subscription_id, location_id, configuration_version, facet)
);

ALTER TABLE admin_private.telloya_managed_routing_test_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_test_evidence
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telloya_managed_routing_test_evidence_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.telloya_managed_routing_test_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

COMMENT ON TABLE admin_private.telloya_managed_routing_test_evidence IS
  'Genuine controlled routing-test facets for a Managed Business Number DID. Captured from admit/ingest. Not commercial_agent_test_evidence and not an automatic test_result=passed write.';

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
      'The published agent version does not match the recorded receptionist configuration version. Re-verify the dedicated DID against the current published version.'
    WHEN 'verification_stale' THEN
      'The bound receptionist configuration changed after provider verification. Re-verify the dedicated DID before opening a routing test. Live answering stays off.'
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

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_current_binding_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS TABLE (
  assigned_e164 text,
  agent_ref text,
  configuration_version integer,
  published_version integer,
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
  assigned_e164 := setup.assigned_number_e164;
  agent_ref := loc_agent;
  configuration_version := loc_version;
  published_version := published;
  verified := coalesce((admission ->> 'verified')::boolean, false)
    AND loc_agent IS NOT NULL
    AND loc_version IS NOT NULL
    AND published IS NOT NULL
    AND published >= 1
    AND loc_agent IS NOT DISTINCT FROM (admission ->> 'agentRef')
    AND published IS NOT DISTINCT FROM loc_version
    AND EXISTS (
      SELECT 1
      FROM admin_private.commercial_telephone_provider_configurations config
      WHERE config.e164 = setup.assigned_number_e164
        AND config.environment = 'dev'
        AND config.revoked_at IS NULL
        AND config.status = 'current'
        AND config.source = 'asterisk_voipline_attested'
        AND config.agent_ref = loc_agent
        AND config.agent_version = loc_version
    );
  stale := coalesce((admission ->> 'verified')::boolean, false)
    AND loc_version IS NOT NULL
    AND published IS NOT NULL
    AND (
      loc_agent IS DISTINCT FROM (admission ->> 'agentRef')
      OR published IS DISTINCT FROM loc_version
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
      AND (
        SELECT count(DISTINCT evidence.facet)
        FROM admin_private.telloya_managed_routing_test_evidence evidence
        WHERE evidence.subscription_id = p_subscription
          AND evidence.location_id = p_location
          AND evidence.configuration_version = p_configuration_version
          AND evidence.agent_ref = binding.agent_ref
          AND evidence.agent_version = binding.published_version
          AND evidence.assigned_e164 = binding.assigned_e164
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
  WHERE provision.location_id = p_location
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
    OR binding.verified IS DISTINCT FROM true
    OR binding.configuration_version IS NULL
    OR binding.agent_ref IS NULL
    OR binding.published_version IS NULL
  THEN
    RETURN;
  END IF;
  INSERT INTO admin_private.telloya_managed_routing_test_evidence (
    subscription_id, location_id, configuration_version, assigned_e164,
    agent_ref, agent_version, facet, call_id, event_id, outcome, duration_seconds
  ) VALUES (
    p_subscription, p_location, binding.configuration_version, binding.assigned_e164,
    binding.agent_ref, binding.published_version, p_facet, p_call_id, p_event_id, p_outcome, p_duration
  )
  ON CONFLICT (subscription_id, location_id, configuration_version, facet) DO NOTHING;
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
  PERFORM admin_private.telloya_managed_routing_record_facet_v1(
    NEW.subscription_id, loc, 'caller_identity', NEW.call_id, NULL, 'admitted', NULL
  );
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
  IF NEW.outcome IN ('ai', 'no_answer') AND duration > 0 THEN
    PERFORM admin_private.telloya_managed_routing_record_facet_v1(
      NEW.subscription_id, loc, 'ai_fallback', NEW.call_id, NEW.event_id, NEW.outcome, duration
    );
  END IF;
  IF NEW.outcome IN ('accepted', 'ai')
    AND duration >= 5
    AND coalesce(NEW.carrier_seconds, 0) > 0
  THEN
    PERFORM admin_private.telloya_managed_routing_record_facet_v1(
      NEW.subscription_id, loc, 'two_way_audio', NEW.call_id, NEW.event_id, NEW.outcome, duration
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
    AND published IS NOT NULL
    AND published IS DISTINCT FROM loc_version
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
        'status', CASE WHEN evidence THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN evidence THEN 'The controlled routing-test facets are the customer-visible test summary for this Managed Business Number.'
          ELSE 'The labelled controlled-test summary stays outstanding until the four routing-test facets are captured.'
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
        'status', CASE WHEN evidence THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN evidence THEN 'Controlled routing-test capture is recorded for this Managed Business Number. Operational enquiry mail still uses the existing develop dispatch path.'
          ELSE 'No controlled routing-test capture is recorded. Do not treat a Retell conversation-test notice as a substitute.'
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
  IF agent_version IS DISTINCT FROM loc_version THEN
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
  'Audited VoIPline/Asterisk verification of a Managed Business Number DID. The published agent version must match the current receptionist configuration version. Re-verification is required after that configuration changes. Does not fabricate a Retell phone-number API read or set LIVE.';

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
    'capturedAt', evidence.captured_at
  ) ORDER BY evidence.facet), '[]'::jsonb)
  INTO facets
  FROM admin_private.telloya_managed_routing_test_evidence evidence
  WHERE evidence.subscription_id = p_subscription
    AND evidence.location_id = loc
    AND evidence.configuration_version = config_version;
  RETURN jsonb_build_object(
    'status', 'ready',
    'locationId', loc,
    'configurationVersion', config_version,
    'complete', admin_private.telloya_managed_routing_evidence_complete_v1(p_subscription, loc, config_version),
    'facets', facets,
    'live', false
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_evidence_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_evidence_v1(text, uuid)
  TO service_role;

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

COMMIT;
