-- Telloya Managed Business Number VoIPline/Asterisk provider verification.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261225180000 to hosted DEV.
-- Do not apply 20261225180000 to Production.
-- Additive. Does not rewrite 20261225160000 on disk. Does not send mail,
-- charge overage, change VoIPline, Retell, Stripe, or AWS. Does not invent
-- a Retell phone-number API read. The dedicated Managed Business Number is
-- the customer-facing DID. A separate Retell conversation-test number is
-- not required. Admission checks stay fail-closed.

BEGIN;

ALTER TABLE admin_private.commercial_telephone_provider_configurations
  DROP CONSTRAINT IF EXISTS commercial_telephone_provider_configurations_source_check;

ALTER TABLE admin_private.commercial_telephone_provider_configurations
  ADD CONSTRAINT commercial_telephone_provider_configurations_source_check
  CHECK (source IN ('provider_api_read', 'asterisk_voipline_attested'));

COMMENT ON CONSTRAINT commercial_telephone_provider_configurations_source_check
  ON admin_private.commercial_telephone_provider_configurations IS
  'provider_api_read is a Retell phone-number API read for call-forwarding numbers. asterisk_voipline_attested is an audited VoIPline/Asterisk binding for a Managed Business Number DID. Do not store a fabricated Retell phone-number API body under either source.';

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_provider_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  assigned_e164 text NOT NULL CHECK (assigned_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  destination_mobile_e164 text NOT NULL CHECK (destination_mobile_e164 ~ '^\+447[0-9]{9}$'),
  agent_ref text NOT NULL CHECK (agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  agent_version integer NOT NULL CHECK (agent_version >= 1),
  inbound_context text NOT NULL CHECK (inbound_context = 'voipline-inbound-test'),
  canonical_extension text NOT NULL CHECK (canonical_extension ~ '^[0-9]{10,15}$'),
  voipline_endpoint text NOT NULL CHECK (voipline_endpoint = 'voipline-outbound'),
  retell_endpoint text NOT NULL CHECK (retell_endpoint = 'retell-rd'),
  inbound_webhook_url text NOT NULL CHECK (inbound_webhook_url ~ '^https://[^[:space:]"<>]+/api/webhooks/retell$'),
  attestation text NOT NULL CHECK (char_length(btrim(attestation)) BETWEEN 20 AND 500),
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.telloya_managed_routing_provider_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_provider_verifications
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telloya_managed_routing_provider_verifications_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_private.telloya_managed_routing_provider_verifications
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_commercial_append_only_v1();

COMMENT ON TABLE admin_private.telloya_managed_routing_provider_verifications IS
  'Audited VoIPline/Asterisk provider verification for a Managed Business Number DID. Not a Retell phone-number API result. Does not set LIVE.';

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
    ELSE
      'This Managed Business Number is not ready for a routing test. Live answering stays off.'
  END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_prerequisite_message_v1(text, text)
  FROM PUBLIC, anon, authenticated, service_role;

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
  admission jsonb;
  missing jsonb := '[]'::jsonb;
  did text;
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
  SELECT config.agent_ref INTO loc_agent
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
  IF did IS NOT NULL AND (
    coalesce((admission ->> 'verified')::boolean, false) IS DISTINCT FROM true
    OR coalesce(admission ->> 'agentRef', '') !~ '^[A-Za-z0-9_-]{8,128}$'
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
  SELECT config.agent_ref INTO loc_agent
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF loc_agent IS NULL THEN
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
    agent_ref, agent_version, inbound_context, canonical_extension, voipline_endpoint,
    retell_endpoint, inbound_webhook_url, attestation, recorded_by
  ) VALUES (
    p_request, sub.id, chosen_location, allocated, destination,
    agent, agent_version, context, canonical, voipline,
    retell, webhook, attestation, actor
  );

  admission := admin_private.commercial_telephone_admission_status_v1(allocated);
  outcome := pg_catalog.jsonb_build_object(
    'status', 'ok',
    'e164', allocated,
    'agentRef', agent,
    'agentVersion', agent_version,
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
  'Audited VoIPline/Asterisk verification of a Managed Business Number DID. Binds customer, location, recorded receptionist, and published version. Does not fabricate a Retell phone-number API read, allocate a conversation-test number, or set LIVE.';

CREATE OR REPLACE FUNCTION public.telloya_managed_number_setup_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid;
  setup admin_private.telloya_managed_number_setup;
  session_row admin_private.commercial_telephone_test_sessions;
  loc uuid;
  admission jsonb;
  missing jsonb;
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
    'missingPrerequisites', missing
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_number_setup_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_number_setup_v1(text, uuid)
  TO service_role;

COMMIT;
