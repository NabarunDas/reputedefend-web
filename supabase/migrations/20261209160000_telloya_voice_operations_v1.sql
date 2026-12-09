-- TELLOYA-VOICE-01. Source only. Do not apply to hosted DEV or Production.
-- Does not drop service_provisions_live_closed. Does not place a call, send mail,
-- buy a number, or charge a customer. A passed telephone test still leaves LIVE closed.
-- 20261209140000 stays unchanged and must not be replayed.

BEGIN;

-- Tables first. Inactive voice bindings only. Live activation stays closed.

CREATE TABLE admin_private.commercial_telephone_test_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  release_id uuid,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  instruction_version integer CHECK (instruction_version IS NULL OR instruction_version >= 1),
  business_e164 text CHECK (business_e164 IS NULL OR business_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  allocated_e164 text NOT NULL CHECK (allocated_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  agent_ref text NOT NULL CHECK (agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  agent_version integer CHECK (agent_version IS NULL OR agent_version >= 0),
  approved_caller_e164 text NOT NULL CHECK (approved_caller_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  intent text NOT NULL DEFAULT 'FORWARDED_CONNECTION' CHECK (intent IN ('DIRECT_REACHABILITY', 'FORWARDED_CONNECTION')),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  status text NOT NULL CHECK (status IN ('open', 'expired', 'revoked', 'recorded')),
  expires_at timestamptz NOT NULL,
  opened_by uuid,
  request_id uuid NOT NULL UNIQUE,
  recorded_outcome text CHECK (recorded_outcome IS NULL OR recorded_outcome IN ('passed', 'failed', 'routing_only')),
  recorded_call_id text CHECK (recorded_call_id IS NULL OR recorded_call_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  failure_reason text,
  recorded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_telephone_test_sessions_distinct_numbers CHECK (
    business_e164 IS DISTINCT FROM allocated_e164
    AND approved_caller_e164 IS DISTINCT FROM allocated_e164
    AND approved_caller_e164 IS DISTINCT FROM business_e164
  ),
  CONSTRAINT commercial_telephone_test_sessions_recorded_shape CHECK (
    (status <> 'recorded' AND recorded_outcome IS NULL AND recorded_at IS NULL)
    OR (status = 'recorded' AND recorded_outcome IS NOT NULL AND recorded_at IS NOT NULL)
  ),
  CONSTRAINT commercial_telephone_test_sessions_intent_shape CHECK (
    (
      intent = 'FORWARDED_CONNECTION'
      AND release_id IS NOT NULL
      AND business_e164 IS NOT NULL
      AND instruction_version IS NOT NULL
    )
    OR (
      intent = 'DIRECT_REACHABILITY'
      AND release_id IS NULL
      AND business_e164 IS NULL
      AND instruction_version IS NULL
      AND environment = 'dev'
      AND agent_version IS NOT NULL
    )
  )
);

CREATE UNIQUE INDEX commercial_telephone_test_sessions_one_open_idx
  ON admin_private.commercial_telephone_test_sessions (subscription_id, location_id)
  WHERE status = 'open';

CREATE TABLE admin_private.commercial_telephone_test_call_refs (
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  provider_call_id text NOT NULL CHECK (provider_call_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  session_id uuid NOT NULL REFERENCES admin_private.commercial_telephone_test_sessions (id) ON DELETE RESTRICT,
  to_number text,
  from_number text,
  forwarded_from text,
  started_at timestamptz,
  forwarding_source text CHECK (forwarding_source IS NULL OR forwarding_source = 'provider_call_field'),
  accepted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (environment, provider_call_id)
);

CREATE TABLE admin_private.commercial_connection_preparations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  location_id uuid NOT NULL,
  instruction_version integer NOT NULL CHECK (instruction_version >= 1),
  provider text NOT NULL CHECK (provider = 'twilio'),
  line_type text NOT NULL CHECK (line_type IN ('landline', 'mobile', 'voip')),
  business_e164 text NOT NULL CHECK (business_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  revert_recorded boolean NOT NULL CHECK (revert_recorded),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (subscription_id, location_id, instruction_version)
);

CREATE TABLE admin_private.commercial_telephone_provider_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  provider_call_id text NOT NULL,
  session_id uuid NOT NULL REFERENCES admin_private.commercial_telephone_test_sessions (id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status = 'unverified'),
  source text NOT NULL CHECK (source = 'provider_call_field'),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (environment, provider_call_id, session_id)
);

CREATE TABLE admin_private.commercial_telephone_test_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL UNIQUE REFERENCES admin_private.commercial_telephone_test_sessions (id) ON DELETE RESTRICT,
  lead_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 600),
  label text NOT NULL CHECK (label = 'controlled_test'),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE TABLE admin_private.commercial_telephone_test_summary_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  summary_id uuid NOT NULL REFERENCES admin_private.commercial_telephone_test_summaries (id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE TABLE admin_private.commercial_telephone_provider_configurations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment = 'dev'),
  e164 text NOT NULL CHECK (e164 ~ '^\+[1-9][0-9]{7,14}$'),
  agent_ref text NOT NULL CHECK (agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  agent_version integer NOT NULL CHECK (agent_version >= 0),
  no_default_inbound_agent boolean NOT NULL CHECK (no_default_inbound_agent),
  backup_routing_disabled boolean NOT NULL CHECK (backup_routing_disabled),
  inbound_webhook_configured boolean NOT NULL CHECK (inbound_webhook_configured),
  outbound_agent_absent boolean NOT NULL CHECK (outbound_agent_absent),
  telephony text NOT NULL CHECK (telephony = 'custom'),
  trunk_name text NOT NULL CHECK (char_length(trunk_name) BETWEEN 1 AND 80),
  diversion_is_trunk_did boolean NOT NULL CHECK (diversion_is_trunk_did),
  webhook_url text NOT NULL CHECK (webhook_url ~ '^https://[^[:space:]"<>]+/api/webhooks/retell$'),
  provider_read jsonb NOT NULL,
  source text NOT NULL CHECK (source = 'provider_api_read'),
  status text NOT NULL CHECK (status IN ('current', 'revoked')),
  approved_by uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  revoked_at timestamptz,
  request_id uuid NOT NULL UNIQUE
);

CREATE UNIQUE INDEX commercial_telephone_provider_configurations_current_idx
  ON admin_private.commercial_telephone_provider_configurations (e164)
  WHERE revoked_at IS NULL;

CREATE TABLE admin_private.commercial_telephone_admissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admission_ref text NOT NULL UNIQUE CHECK (admission_ref ~ '^adm_[0-9a-f]{32}$'),
  session_id uuid NOT NULL UNIQUE REFERENCES admin_private.commercial_telephone_test_sessions (id) ON DELETE RESTRICT,
  environment text NOT NULL CHECK (environment = 'dev'),
  provider_call_id text CHECK (provider_call_id IS NULL OR provider_call_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  inbound_event_ms bigint NOT NULL CHECK (inbound_event_ms > 0),
  inbound_fingerprint text NOT NULL CHECK (inbound_fingerprint ~ '^[0-9a-f]{32}$'),
  from_number text NOT NULL CHECK (from_number ~ '^\+[1-9][0-9]{7,14}$'),
  to_number text NOT NULL CHECK (to_number ~ '^\+[1-9][0-9]{7,14}$'),
  agent_ref text NOT NULL CHECK (agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  agent_version integer NOT NULL CHECK (agent_version >= 0),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  bound_at timestamptz,
  CONSTRAINT commercial_telephone_admissions_bound_shape CHECK (
    (provider_call_id IS NULL AND bound_at IS NULL)
    OR (provider_call_id IS NOT NULL AND bound_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX commercial_telephone_admissions_call_idx
  ON admin_private.commercial_telephone_admissions (environment, provider_call_id)
  WHERE provider_call_id IS NOT NULL;

CREATE UNIQUE INDEX commercial_telephone_admissions_attempt_idx
  ON admin_private.commercial_telephone_admissions (environment, inbound_event_ms, inbound_fingerprint);

CREATE TABLE admin_private.commercial_telephone_test_notices (
  summary_id uuid PRIMARY KEY REFERENCES admin_private.commercial_telephone_test_summaries (id) ON DELETE RESTRICT,
  communication_id uuid NOT NULL UNIQUE,
  session_id uuid NOT NULL REFERENCES admin_private.commercial_telephone_test_sessions (id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.commercial_telephone_test_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_telephone_test_call_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_connection_preparations ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_telephone_provider_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_telephone_test_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_telephone_test_summary_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_telephone_provider_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_telephone_admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_telephone_test_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_telephone_test_sessions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_telephone_test_call_refs FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_connection_preparations FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_telephone_provider_evidence FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_telephone_test_summaries FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_telephone_test_summary_reads FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_telephone_provider_configurations FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_telephone_admissions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_telephone_test_notices FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.commercial_telephone_admission_status_v1()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT pg_catalog.jsonb_build_object(
    'verified', false,
    'reason', 'provider_admission_unverified',
    'dependency', 'Retell call_inbound stays reject:true while the provider configuration is UNVERIFIED. The reserve path returns launch_blocked. A default inbound agent has not been verified, and a signed payload is not a carrier forwarding record. This file does not approve an inbound response, reserve a customer minute, or tell the customer to turn forwarding on.'
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.commercial_telephone_admission_status_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.commercial_telephone_admission_status_v1(p_e164 text)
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

COMMENT ON FUNCTION admin_private.commercial_telephone_admission_status_v1(text) IS
  'Verified only for one DEV number with a current provider-api read: no default inbound agent, no outbound agent, backup routing disabled, and the inbound webhook set. Any other number stays unverified.';

COMMENT ON TABLE admin_private.commercial_telephone_test_sessions IS
  'A short staff-opened window for one location. It does not place a call, buy a number, or set LIVE. A direct call to the answering number is not a pass.';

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
    OR coalesce(instruction.instruction_text, '') ~* 'do not enable'
    OR coalesce(instruction.instruction_text, '') !~* 'turn forwarding off|disable forwarding|revert forwarding'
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

REVOKE ALL ON FUNCTION public.admin_commercial_release_connection_test_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_release_connection_test_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_release_connection_test_v1(text, uuid, uuid, integer, jsonb) IS
  'Records that one location may be shown its answering number for a controlled connection test. Requires payment, entitlement, acceptance, a passed internal test, a recorded business number, and a shared instruction that includes a revert step and does not say to leave forwarding off. It does not place a call or set LIVE.';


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
      current_release.id AS release_id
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
        AND release.allocation_version = allocation.version
        AND release.instruction_version = shared_instruction.version
        AND release.e164 = allocation.e164
      LIMIT 1
    ) current_release ON true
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
        AND shared_text !~* 'do not enable'
        AND shared_text ~* 'turn forwarding off|disable forwarding|revert forwarding'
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
            AND coalesce(shared_text, '') !~* 'turn forwarding off|disable forwarding|revert forwarding'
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
    OR char_length(instruction_text) < 160
    OR char_length(instruction_text) > 2000
    OR instruction_text ~* 'do not enable'
    OR instruction_text !~* 'turn forwarding off|disable forwarding|revert forwarding'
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
    subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded
  ) VALUES (
    sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true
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

REVOKE ALL ON FUNCTION public.admin_commercial_record_connection_preparation_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_record_connection_preparation_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_record_connection_preparation_v1(text, uuid, uuid, integer, jsonb) IS
  'Records the customer business number and a revert instruction as a new shared version. A newer version no longer matches an older release. It does not place a call or set LIVE.';

CREATE OR REPLACE FUNCTION public.admin_commercial_open_telephone_test_v1(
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
  caller text;
  session_id uuid;
  release admin_private.commercial_connection_test_releases;
  instruction admin_private.commercial_forwarding_instructions;
  agent text;
  lane text;
  intent text;
  allocated text;
  admission jsonb;
  config_version integer;
  direct_agent_version integer;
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
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  caller := nullif(pg_catalog.btrim(p_payload ->> 'approvedCaller'), '');
  IF caller IS NULL OR caller !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  intent := coalesce(nullif(pg_catalog.btrim(p_payload ->> 'intent'), ''), 'forwarded');
  IF intent NOT IN ('direct', 'forwarded') THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'open_telephone_test',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'caller', caller,
    'intent', intent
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
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.status = 'SHARED'
  ORDER BY instr_row.version DESC LIMIT 1;
  SELECT * INTO release
  FROM admin_private.commercial_connection_test_releases release_row
  WHERE release_row.subscription_id = sub.id
    AND release_row.location_id = chosen_location
    AND instruction.id IS NOT NULL
    AND release_row.instruction_version = instruction.version
    AND release_row.e164 = instruction.e164
  LIMIT 1;
  UPDATE admin_private.commercial_telephone_test_sessions session
  SET status = 'expired'
  WHERE session.subscription_id = sub.id
    AND session.location_id = chosen_location
    AND session.status = 'open'
    AND session.expires_at <= pg_catalog.now();
  IF intent = 'direct' THEN
    IF coalesce(p_payload ->> 'authorizeDirectTest', '') IS DISTINCT FROM 'true' THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'authorization_required', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    SELECT config.version INTO config_version
    FROM admin_private.commercial_location_configurations config
    WHERE config.subscription_id = sub.id
      AND config.location_id = chosen_location
      AND config.business_id = sub.business_id
    ORDER BY config.version DESC
    LIMIT 1;
    SELECT alloc_row.agent_ref, alloc_row.environment, alloc_row.e164
      INTO agent, lane, allocated
    FROM admin_private.commercial_location_allocations alloc_row
    WHERE alloc_row.subscription_id = sub.id
      AND alloc_row.location_id = chosen_location
      AND alloc_row.configuration_version = config_version
    ORDER BY alloc_row.version DESC
    LIMIT 1;
    admission := admin_private.commercial_telephone_admission_status_v1(allocated);
    direct_agent_version := CASE
      WHEN admission ->> 'agentVersion' ~ '^[0-9]+$' THEN (admission ->> 'agentVersion')::integer
      ELSE NULL
    END;
    IF sub.state IS DISTINCT FROM 'ACTIVE' OR sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF lane IS DISTINCT FROM 'dev' OR agent IS NULL OR allocated IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF caller IS NOT DISTINCT FROM allocated THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_receptionist_acceptances decision
      WHERE decision.subscription_id = sub.id
        AND decision.location_id = chosen_location
        AND decision.configuration_version = config_version
        AND decision.decision = 'accepted'
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'acceptance', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_agent_test_evidence evidence
      WHERE evidence.subscription_id = sub.id
        AND evidence.location_id = chosen_location
        AND evidence.configuration_version = config_version
        AND evidence.outcome = 'VERIFIED_PASSED'
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'internal_test', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.provider = 'telloya_voice'
        AND owner_row.environment = 'dev'
        AND owner_row.e164 = allocated
        AND owner_row.agent_ref = agent
        AND owner_row.subscription_id = sub.id
        AND owner_row.location_id = chosen_location
        AND owner_row.business_id = sub.business_id
        AND owner_row.customer_id = sub.customer_id
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'owner_binding', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF coalesce((admission ->> 'verified')::boolean, false) IS DISTINCT FROM true
      OR admission ->> 'agentRef' IS DISTINCT FROM agent
      OR direct_agent_version IS NULL
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
      WHERE session.subscription_id = sub.id
        AND session.location_id = chosen_location
        AND session.status = 'open'
        AND session.expires_at > pg_catalog.now()
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'session_open', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSE
      INSERT INTO admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref, agent_version,
        approved_caller_e164, intent, environment, status, expires_at, opened_by, request_id
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, NULL,
        config_version, NULL, NULL, allocated, agent, direct_agent_version,
        caller, 'DIRECT_REACHABILITY', 'dev', 'open', pg_catalog.now() + interval '30 minutes', actor, p_request
      ) RETURNING id INTO session_id;
      outcome := jsonb_build_object(
        'status', 'ok',
        'sessionId', session_id,
        'intent', 'DIRECT_REACHABILITY',
        'expiresInMinutes', 30,
        'live', false,
        'forwardingVerified', false,
        'callPlaced', false
      );
    END IF;
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT alloc_row.agent_ref, alloc_row.environment INTO agent, lane
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE release.id IS NOT NULL AND alloc_row.id = release.allocation_id;
  IF release.id IS NULL
    OR agent IS NULL
    OR agent !~ '^[A-Za-z0-9_-]{8,128}$'
    OR lane IS NULL
    OR instruction.customer_telephone IS NULL
    OR instruction.customer_telephone !~ '^\+[1-9][0-9]{7,14}$'
    OR caller IS NOT DISTINCT FROM instruction.customer_telephone
    OR caller IS NOT DISTINCT FROM instruction.e164
    OR EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
      WHERE session.subscription_id = sub.id
        AND session.location_id = chosen_location
        AND session.status = 'open'
        AND session.expires_at > pg_catalog.now()
    )
  THEN
    outcome := jsonb_build_object(
      'status', 'denied',
      'reason', CASE WHEN EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
        WHERE session.subscription_id = sub.id
          AND session.location_id = chosen_location
          AND session.status = 'open'
      ) THEN 'session_open' ELSE 'not_ready' END,
      'live', false,
      'forwardingVerified', false
    );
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
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_connection_events event
    WHERE event.subscription_id = sub.id
      AND event.location_id = chosen_location
      AND event.release_id = release.id
      AND event.operation = 'confirm_forwarding'
      AND event.id = (
        SELECT latest.id FROM admin_private.commercial_connection_events latest
        WHERE latest.subscription_id = sub.id
          AND latest.location_id = chosen_location
          AND latest.release_id = release.id
          AND latest.operation IN ('confirm_forwarding', 'withdraw_forwarding')
        ORDER BY latest.id DESC
        LIMIT 1
      )
  ) OR NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_connection_verifications verification
    WHERE verification.subscription_id = sub.id
      AND verification.location_id = chosen_location
      AND verification.configuration_version = release.configuration_version
      AND verification.status = 'forwarding_confirmed'
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'confirmation_withdrawn', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF coalesce((admin_private.commercial_telephone_admission_status_v1(instruction.e164) ->> 'verified')::boolean, false) IS DISTINCT FROM true THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_telephone_test_sessions(
    subscription_id, customer_id, business_id, location_id, release_id,
    configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
    approved_caller_e164, intent, environment, status, expires_at, opened_by, request_id
  ) VALUES (
    sub.id, sub.customer_id, sub.business_id, chosen_location, release.id,
    release.configuration_version, instruction.version, instruction.customer_telephone, instruction.e164,
    agent,
    caller, 'FORWARDED_CONNECTION', lane, 'open', pg_catalog.now() + interval '30 minutes', actor, p_request
  ) RETURNING id INTO session_id;
  outcome := jsonb_build_object(
    'status', 'ok',
    'sessionId', session_id,
    'expiresInMinutes', 30,
    'live', false,
    'forwardingVerified', false,
    'callPlaced', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_open_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_open_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_record_telephone_test_v1(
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
  session admin_private.commercial_telephone_test_sessions;
  operation text;
  call_ref text;
  forwarded text;
  lead_scope text;
  lead_location uuid;
  lead_business uuid;
  lead_finalised boolean;
  reason text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  operation := p_payload ->> 'operation';
  call_ref := nullif(pg_catalog.btrim(p_payload ->> 'providerCallRef'), '');
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'sessionId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR operation NOT IN ('passed', 'failed', 'revoke')
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF operation = 'passed' AND (call_ref IS NULL OR call_ref !~ '^[A-Za-z0-9_-]{1,128}$') THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'record_telephone_test',
    'action', operation,
    'subscription', p_subscription,
    'version', p_version,
    'session', p_payload ->> 'sessionId',
    'call', call_ref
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
  SELECT * INTO session
  FROM admin_private.commercial_telephone_test_sessions session_row
  WHERE session_row.id = (p_payload ->> 'sessionId')::uuid
    AND session_row.subscription_id = sub.id
  FOR UPDATE;
  IF session.id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'session_missing', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF session.status = 'open' AND session.expires_at <= pg_catalog.now() THEN
    UPDATE admin_private.commercial_telephone_test_sessions
    SET status = 'expired'
    WHERE id = session.id;
    outcome := jsonb_build_object('status', 'denied', 'reason', 'expired', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF session.status IS DISTINCT FROM 'open' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'session_closed', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'revoke' THEN
    UPDATE admin_private.commercial_telephone_test_sessions
    SET status = 'revoked', recorded_at = NULL
    WHERE id = session.id;
    outcome := jsonb_build_object('status', 'ok', 'sessionStatus', 'revoked', 'live', false, 'forwardingVerified', false);
  ELSIF operation = 'failed' THEN
    IF call_ref IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_call_refs ref
      WHERE ref.environment = session.environment
        AND ref.provider_call_id = call_ref
        AND ref.session_id = session.id
        AND ref.accepted
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'call_not_for_this_test', 'live', false, 'forwardingVerified', false);
    ELSE
      UPDATE admin_private.commercial_telephone_test_sessions
      SET status = 'recorded', recorded_outcome = 'failed', recorded_call_id = call_ref,
          failure_reason = 'operator_recorded_failure', recorded_at = pg_catalog.now()
      WHERE id = session.id;
      outcome := jsonb_build_object('status', 'ok', 'sessionStatus', 'recorded', 'outcome', 'failed', 'live', false, 'forwardingVerified', false);
    END IF;
  ELSE
    SELECT ref.forwarded_from INTO forwarded
    FROM admin_private.commercial_telephone_test_call_refs ref
    WHERE ref.environment = session.environment
      AND ref.provider_call_id = call_ref
      AND ref.session_id = session.id
      AND ref.accepted
      AND ref.from_number = session.approved_caller_e164;
    SELECT lead.call_scope, lead.location_id, lead.business_id, lead.finalised
    INTO lead_scope, lead_location, lead_business, lead_finalised
    FROM public.telloya_voice_leads lead
    WHERE lead.environment = session.environment
      AND lead.provider_call_ref = call_ref
      AND lead.provider_error IS DISTINCT FROM true
      AND coalesce(lead.duration_seconds, 0) > 0
      AND lead.disconnection_reason IS NOT NULL;
    IF lead_scope IS NULL THEN
      reason := 'call_not_recorded';
    ELSIF lead_scope IS DISTINCT FROM 'controlled_telephone_test'
      OR lead_location IS DISTINCT FROM session.location_id
      OR lead_business IS DISTINCT FROM session.business_id
    THEN
      reason := 'call_not_for_this_test';
    ELSIF forwarded IS NULL THEN
      reason := 'routing_only';
    ELSIF forwarded IS DISTINCT FROM session.business_e164 THEN
      reason := 'forwarding_evidence_unavailable';
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.environment = session.environment
        AND owner_row.e164 = session.allocated_e164
        AND owner_row.agent_ref = session.agent_ref
        AND owner_row.location_id = session.location_id
        AND owner_row.subscription_id = session.subscription_id
    ) OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_connection_test_releases release
      WHERE release.id = session.release_id
        AND release.instruction_version = session.instruction_version
        AND release.configuration_version = session.configuration_version
    ) OR sub.state IS DISTINCT FROM 'ACTIVE'
      OR sub.current_period_end IS NULL
      OR sub.current_period_end <= pg_catalog.now()
    THEN
      reason := 'session_stale';
    ELSE
      reason := 'provider_forwarding_unverified';
    END IF;
    IF reason IS NOT NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', reason, 'live', false, 'forwardingVerified', false);
    ELSE
      UPDATE admin_private.commercial_telephone_test_sessions
      SET status = 'recorded', recorded_outcome = 'passed', recorded_call_id = call_ref, recorded_at = pg_catalog.now()
      WHERE id = session.id;
      outcome := jsonb_build_object('status', 'ok', 'sessionStatus', 'recorded', 'outcome', 'passed', 'live', false, 'forwardingVerified', true);
    END IF;
  END IF;
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_record_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_record_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_record_telephone_test_v1(text, uuid, uuid, integer, jsonb) IS
  'Records a controlled telephone test. Passed requires a correlated controlled_telephone_test lead whose forwarded-from number is the recorded business number. A destination-only call stays routing_only. Live activation stays closed.';

CREATE OR REPLACE FUNCTION public.admin_commercial_reconcile_voice_binding_v1(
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
  owner admin_private.commercial_provider_number_owners;
  binding_id uuid;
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
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'operation', 'reconcile_voice_binding',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO owner
  FROM admin_private.commercial_provider_number_owners owner_row
  WHERE owner_row.provider = 'telloya_voice'
    AND owner_row.subscription_id = sub.id
    AND owner_row.location_id = chosen_location
    AND owner_row.business_id = sub.business_id
    AND owner_row.customer_id = sub.customer_id;
  IF owner.e164 IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'owner_missing', 'live', false, 'active', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT binding.id INTO binding_id
  FROM public.telloya_voice_number_bindings binding
  WHERE binding.environment = owner.environment
    AND binding.inbound_to_number = owner.e164
    AND binding.agent_id = owner.agent_ref
    AND binding.business_id = owner.business_id
    AND binding.location_id = owner.location_id
    AND binding.active = false
  LIMIT 1;
  IF binding_id IS NULL THEN
    INSERT INTO public.telloya_voice_number_bindings(
      environment, inbound_to_number, agent_id, business_id, location_id, active
    ) VALUES (
      owner.environment, owner.e164, owner.agent_ref, owner.business_id, owner.location_id, false
    ) RETURNING id INTO binding_id;
  END IF;
  outcome := jsonb_build_object('status', 'ok', 'bindingId', binding_id, 'active', false, 'live', false);
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_reconcile_voice_binding_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_reconcile_voice_binding_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_reconcile_voice_binding_v1(text, uuid, uuid, integer, jsonb) IS
  'Registers an inactive voice binding from the existing commercial number owner. It does not set active, buy a number, or set LIVE. Operational tenant resolution stays on commercial_provider_number_owners.';

CREATE OR REPLACE FUNCTION admin_private.telloya_operational_resolved_scope_v1(
  p_environment text,
  p_call_ref text,
  p_to_number text,
  p_agent_id text,
  p_location_id uuid,
  p_subscription_id uuid,
  p_customer_id uuid,
  p_existing_scope text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  v_test_session text;
BEGIN
  IF p_to_number IS NULL OR btrim(p_to_number) = '' THEN
    RETURN 'admin_web_qa';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_agent_test_bindings binding
    WHERE binding.provider_call_id = p_call_ref
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM admin_private.commercial_agent_test_bindings binding
      JOIN admin_private.commercial_agent_test_intents intent
        ON intent.id = binding.intent_id
      WHERE binding.provider_call_id = p_call_ref
        AND intent.environment = p_environment
        AND intent.agent_ref = p_agent_id
        AND intent.location_id = p_location_id
        AND intent.subscription_id = p_subscription_id
        AND intent.customer_id = p_customer_id
    ) THEN
      RETURN 'controlled_telephone_test';
    END IF;
    RETURN 'mismatch';
  END IF;
  IF p_existing_scope IN ('controlled_telephone_test', 'admin_web_qa', 'customer_phone') THEN
    RETURN p_existing_scope;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_call_refs ref
    WHERE ref.environment = p_environment
      AND ref.provider_call_id = p_call_ref
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM admin_private.commercial_telephone_test_call_refs ref
      JOIN admin_private.commercial_telephone_test_sessions session
        ON session.id = ref.session_id
      WHERE ref.environment = p_environment
        AND ref.provider_call_id = p_call_ref
        AND session.environment = p_environment
        AND session.agent_ref = p_agent_id
        AND session.location_id = p_location_id
        AND session.subscription_id = p_subscription_id
    ) THEN
      RETURN 'controlled_telephone_test';
    END IF;
    RETURN 'mismatch';
  END IF;
  IF pg_catalog.current_setting('telloya.telephone_test_quarantine', true) = '1' THEN
    RETURN 'mismatch';
  END IF;
  v_test_session := nullif(pg_catalog.current_setting('telloya.telephone_test_session', true), '');
  IF v_test_session ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
    IF EXISTS (
      SELECT 1
      FROM admin_private.commercial_telephone_test_sessions session
      WHERE session.id = v_test_session::uuid
        AND session.environment = p_environment
        AND session.agent_ref = p_agent_id
        AND session.location_id = p_location_id
        AND session.subscription_id = p_subscription_id
        AND session.status = 'open'
        AND session.expires_at > pg_catalog.now()
    ) THEN
      RETURN 'controlled_telephone_test';
    END IF;
  END IF;
  RETURN 'customer_phone';
END;
$fn$;

COMMENT ON FUNCTION admin_private.telloya_operational_resolved_scope_v1(text, text, text, text, uuid, uuid, uuid, text) IS
  'Resolves call_scope from a web call, an agent-test binding, a persisted scope, or a call correlated to an open telephone-test session. An unbound call stays customer_phone.';

REVOKE ALL ON FUNCTION admin_private.telloya_operational_resolved_scope_v1(text, text, text, text, uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_operational_ingest_event_v1(jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_env text;
  v_call text;
  v_to text;
  v_from text;
  v_fwd text;
  v_source text;
  v_agent text;
  v_started timestamptz;
  v_session uuid;
  v_existing admin_private.commercial_telephone_test_call_refs;
  v_result jsonb;
  v_token text;
BEGIN
  PERFORM pg_catalog.set_config('telloya.telephone_test_session', '', true);
  PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '', true);
  v_env := $1 ->> 'environment';
  v_call := $1 ->> 'callId';
  v_to := nullif($1 ->> 'toNumber', '');
  v_from := nullif($1 ->> 'fromNumber', '');
  v_agent := $1 ->> 'agentId';
  v_token := nullif($1 ->> 'admissionRef', '');
  v_source := $1 ->> 'forwardingSource';
  v_fwd := CASE WHEN v_source = 'provider_call_field' THEN nullif($1 ->> 'forwardedFrom', '') ELSE NULL END;
  IF v_source IS DISTINCT FROM 'provider_call_field' THEN
    v_source := NULL;
  END IF;
  IF nullif($1 ->> 'startedAt', '') IS NOT NULL THEN
    BEGIN
      v_started := ($1 ->> 'startedAt')::timestamptz;
    EXCEPTION WHEN others THEN
      v_started := NULL;
    END;
  END IF;
  IF v_env = 'dev'
    AND v_token ~ '^adm_[0-9a-f]{32}$'
    AND v_call ~ '^[A-Za-z0-9_-]{1,128}$'
    AND v_to ~ '^\+[1-9][0-9]{7,14}$'
    AND v_from ~ '^\+[1-9][0-9]{7,14}$'
    AND v_agent ~ '^[A-Za-z0-9_-]{8,128}$'
    AND v_started IS NOT NULL
  THEN
    BEGIN
      UPDATE admin_private.commercial_telephone_admissions admission
      SET provider_call_id = v_call,
          bound_at = pg_catalog.clock_timestamp()
      WHERE admission.admission_ref = v_token
        AND admission.environment = 'dev'
        AND admission.provider_call_id IS NULL
        AND admission.from_number = v_from
        AND admission.to_number = v_to
        AND admission.agent_ref = v_agent
        AND NOT EXISTS (
          SELECT 1 FROM admin_private.commercial_telephone_admissions other
          WHERE other.environment = 'dev'
            AND other.provider_call_id = v_call
            AND other.id IS DISTINCT FROM admission.id
        )
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_telephone_test_sessions session
          JOIN admin_private.commercial_provider_number_owners owner_row
            ON owner_row.provider = 'telloya_voice'
           AND owner_row.environment = 'dev'
           AND owner_row.e164 = session.allocated_e164
           AND owner_row.agent_ref = session.agent_ref
           AND owner_row.subscription_id = session.subscription_id
           AND owner_row.location_id = session.location_id
           AND owner_row.business_id = session.business_id
          JOIN public.commercial_subscriptions sub ON sub.id = session.subscription_id
          WHERE session.id = admission.session_id
            AND session.intent = 'DIRECT_REACHABILITY'
            AND session.environment = 'dev'
            AND session.status IS DISTINCT FROM 'revoked'
            AND session.allocated_e164 = v_to
            AND session.approved_caller_e164 = v_from
            AND session.agent_ref = v_agent
            AND v_started >= session.created_at
            AND v_started < session.expires_at
            AND sub.state IN ('ACTIVE', 'ACCEPTED')
            AND sub.current_period_end > pg_catalog.now()
        );
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END IF;
  IF v_env IN ('dev', 'production') AND v_call ~ '^[A-Za-z0-9_-]{1,128}$' THEN
    SELECT * INTO v_existing
    FROM admin_private.commercial_telephone_test_call_refs ref
    WHERE ref.environment = v_env AND ref.provider_call_id = v_call;
    IF v_existing.provider_call_id IS NOT NULL THEN
      IF (v_from IS NOT NULL AND v_existing.from_number IS NOT NULL AND v_from IS DISTINCT FROM v_existing.from_number)
        OR (v_fwd IS NOT NULL AND v_existing.forwarded_from IS NOT NULL AND v_fwd IS DISTINCT FROM v_existing.forwarded_from)
        OR (v_to IS NOT NULL AND v_existing.to_number IS NOT NULL AND v_to IS DISTINCT FROM v_existing.to_number)
      THEN
        RETURN pg_catalog.jsonb_build_object('outcome', 'conflict');
      END IF;
    ELSIF v_to ~ '^\+[1-9][0-9]{7,14}$' AND v_agent ~ '^[A-Za-z0-9_-]{8,128}$' THEN
      SELECT session.id INTO v_session
      FROM admin_private.commercial_telephone_admissions admission
      JOIN admin_private.commercial_telephone_test_sessions session
        ON session.id = admission.session_id
      JOIN public.commercial_subscriptions sub ON sub.id = session.subscription_id
      WHERE admission.environment = v_env
        AND admission.provider_call_id = v_call
        AND admission.to_number = v_to
        AND admission.from_number = v_from
        AND admission.agent_ref = v_agent
        AND session.intent = 'DIRECT_REACHABILITY'
        AND session.environment = 'dev'
        AND session.agent_ref = v_agent
        AND session.allocated_e164 = v_to
        AND session.approved_caller_e164 = v_from
        AND session.status IS DISTINCT FROM 'revoked'
        AND v_started IS NOT NULL
        AND v_started >= session.created_at
        AND v_started < session.expires_at
        AND sub.state IN ('ACTIVE', 'ACCEPTED')
        AND sub.current_period_end > pg_catalog.now()
      LIMIT 1;
      IF v_session IS NULL THEN
      SELECT session.id INTO v_session
      FROM admin_private.commercial_telephone_test_sessions session
      JOIN admin_private.commercial_connection_test_releases release ON release.id = session.release_id
      JOIN admin_private.commercial_provider_number_owners owner_row
        ON owner_row.environment = session.environment
       AND owner_row.e164 = session.allocated_e164
       AND owner_row.agent_ref = session.agent_ref
       AND owner_row.location_id = session.location_id
       AND owner_row.subscription_id = session.subscription_id
      JOIN public.commercial_subscriptions sub ON sub.id = session.subscription_id
      WHERE session.environment = v_env
        AND session.allocated_e164 = v_to
        AND session.agent_ref = v_agent
        AND session.approved_caller_e164 = v_from
        AND session.status = 'open'
        AND session.expires_at > pg_catalog.now()
        AND v_started IS NOT NULL
        AND v_started >= session.created_at
        AND v_started < session.expires_at
        AND release.configuration_version = session.configuration_version
        AND release.instruction_version = session.instruction_version
        AND release.e164 = session.allocated_e164
        AND sub.state IN ('ACTIVE', 'ACCEPTED')
        AND sub.current_period_end > pg_catalog.now()
        AND (v_token IS NULL OR v_token !~ '^adm_[0-9a-f]{32}$')
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_connection_verifications verification
          WHERE verification.subscription_id = session.subscription_id
            AND verification.location_id = session.location_id
            AND verification.configuration_version = session.configuration_version
            AND verification.status = 'forwarding_confirmed'
        )
      ORDER BY session.created_at DESC
      LIMIT 1;
      END IF;
      IF v_session IS NOT NULL THEN
        PERFORM pg_catalog.set_config('telloya.telephone_test_session', v_session::text, true);
      ELSIF EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
        WHERE session.environment = v_env
          AND session.allocated_e164 = v_to
          AND session.status = 'open'
          AND session.expires_at > pg_catalog.now()
      ) OR EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_admissions admission
        WHERE admission.environment = v_env
          AND admission.provider_call_id = v_call
      ) OR EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_provider_configurations config
        WHERE config.environment = 'dev'
          AND config.e164 = v_to
          AND config.revoked_at IS NULL
          AND config.status = 'current'
      ) OR (
        v_token ~ '^adm_[0-9a-f]{32}$'
        AND NOT EXISTS (
          SELECT 1 FROM admin_private.commercial_telephone_admissions admission
          WHERE admission.environment = v_env
            AND admission.provider_call_id = v_call
            AND admission.admission_ref = v_token
        )
      ) THEN
        PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '1', true);
      END IF;
    END IF;
  END IF;
  v_result := admin_private.telloya_operational_ingest_event_v1($1);
  IF v_session IS NOT NULL AND v_result ->> 'outcome' = 'accepted' THEN
    INSERT INTO admin_private.commercial_telephone_test_call_refs (
      environment, provider_call_id, session_id, to_number, from_number, forwarded_from,
      started_at, forwarding_source, accepted
    ) VALUES (
      v_env, v_call, v_session, v_to, v_from, v_fwd, v_started, v_source, true
    );
    IF v_source = 'provider_call_field' AND v_fwd IS NOT NULL THEN
      INSERT INTO admin_private.commercial_telephone_provider_evidence (
        environment, provider_call_id, session_id, status, source
      ) VALUES (v_env, v_call, v_session, 'unverified', 'provider_call_field');
    END IF;
  END IF;
  IF v_result ->> 'outcome' = 'accepted'
    AND $1 ->> 'event' = 'call_analyzed'
    AND nullif($1 ->> 'summary', '') IS NOT NULL
  THEN
    INSERT INTO admin_private.commercial_telephone_test_summaries (
      session_id, lead_id, customer_id, business_id, location_id, summary, label
    )
    SELECT ref.session_id, lead.id, session.customer_id, session.business_id, session.location_id,
           left($1 ->> 'summary', 600), 'controlled_test'
    FROM admin_private.commercial_telephone_test_call_refs ref
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = ref.session_id
    JOIN public.telloya_voice_leads lead
      ON lead.environment = ref.environment
     AND lead.provider_call_ref = ref.provider_call_id
    WHERE ref.environment = v_env
      AND ref.provider_call_id = v_call
      AND ref.accepted
      AND lead.call_scope = 'controlled_telephone_test'
      AND lead.location_id = session.location_id
      AND lead.business_id = session.business_id
    ON CONFLICT (session_id) DO NOTHING;
  END IF;
  RETURN v_result;
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_operational_ingest_event_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_operational_ingest_event_v1(jsonb) TO service_role;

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
      jsonb_build_object('id', 'safe_instruction', 'label', 'Safe forwarding and revert instruction', 'status', CASE WHEN instruction_met THEN 'met' ELSE 'outstanding' END, 'explanation', 'The shared instruction has to include how to turn forwarding off. An instruction that says not to enable forwarding is not ready.'),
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

REVOKE ALL ON FUNCTION admin_private.commercial_activation_readiness_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_activation_readiness_v1(uuid) IS
  'Activation stays closed. Requirements name the missing evidence. Passing this checklist does not set LIVE. Dropping service_provisions_live_closed would be a later migration and is not part of this file.';

CREATE OR REPLACE FUNCTION public.customer_portal_telloya_test_summary_v1(p_token_hash text)
RETURNS jsonb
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
  INSERT INTO admin_private.commercial_telephone_test_summary_reads (summary_id, customer_id)
  SELECT summary.id, customer
  FROM admin_private.commercial_telephone_test_summaries summary
  WHERE summary.customer_id = customer
    AND summary.label = 'controlled_test'
    AND NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads prior
      WHERE prior.summary_id = summary.id AND prior.customer_id = customer
    );
  RETURN pg_catalog.jsonb_build_object(
    'label', 'controlled_test',
    'summaries', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'summaryId', summary.id,
        'locationId', summary.location_id,
        'summary', summary.summary,
        'label', summary.label
      ))
      FROM admin_private.commercial_telephone_test_summaries summary
      WHERE summary.customer_id = customer AND summary.label = 'controlled_test'
    ), '[]'::jsonb)
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.customer_portal_telloya_test_summary_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_test_summary_v1(text) TO service_role;

COMMENT ON FUNCTION public.customer_portal_telloya_test_summary_v1(text) IS
  'Returns labelled controlled-test summaries for the signed-in customer and records that read. It does not return operational leads, another customer''s rows, or a billing line.';

CREATE OR REPLACE FUNCTION public.admin_commercial_activation_preflight_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer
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
  readiness jsonb;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1 THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'activation_preflight',
    'subscription', p_subscription,
    'version', p_version
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  readiness := admin_private.commercial_activation_readiness_v1(p_subscription);
  outcome := pg_catalog.jsonb_build_object(
    'status', 'closed',
    'reason', 'live_activation_closed',
    'activationPermitted', false,
    'providerOperation', 'none',
    'rollback', 'No provider operation is attempted, so there is nothing to roll back.',
    'requirements', readiness -> 'requirements',
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_activation_preflight_v1(text, uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_activation_preflight_v1(text, uuid, uuid, integer)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_activation_preflight_v1(text, uuid, uuid, integer) IS
  'Reads the current readiness checklist and returns closed. It does not set LIVE, call a provider, or change the customer''s telephone settings. A future migration would have to drop service_provisions_live_closed before any execution path could exist.';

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
    'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
    'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION'
  ));

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES
  ('TELLOYA_TEST_SUMMARY', 1, 'Controlled test summary',
   'Your Telloya connection test summary',
   E'Hello,\n\nThis is the labelled summary of a controlled telephone test. It is not a live call and it is not a bill.\n\nTelloya',
   'DRAFT', 'Source-only draft. This migration does not approve the template or send mail.'),
  ('TELLOYA_CONNECTION_READY', 1, 'Connection ready',
   'Your Telloya connection is ready to review',
   E'Hello,\n\nTelloya has a connection update for you to review. This message does not turn forwarding on.\n\nTelloya',
   'DRAFT', 'Source-only draft. This migration does not approve the template or send mail.'),
  ('TELLOYA_ACTIVATION_CONFIRMATION', 1, 'Activation confirmation',
   'Telloya activation',
   E'Hello,\n\nThis draft is not sent. Live answering stays off.\n\nTelloya',
   'DRAFT', 'Source-only draft. Live activation stays closed, and this migration does not send mail.');

-- A controlled-test notice uses the same subscription parent as an enquiry mail.
-- The templates stay DRAFT. Nothing in this migration inserts a communication.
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
    'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
    'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION'
  ) AND template_version >= 1)
);

ALTER TABLE public.communications DROP CONSTRAINT communications_invitation_case_check;
ALTER TABLE public.communications ADD CONSTRAINT communications_invitation_case_check CHECK (
  (
    template_key IS DISTINCT FROM 'CUSTOMER_PORTAL_INVITATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_OFFER'
    AND template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED'
    AND template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    AND template_key IS DISTINCT FROM 'TELLOYA_TEST_SUMMARY'
    AND template_key IS DISTINCT FROM 'TELLOYA_CONNECTION_READY'
    AND template_key IS DISTINCT FROM 'TELLOYA_ACTIVATION_CONFIRMATION'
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
    template_key IN (
      'TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
      'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION'
    )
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
    AND template_key IS DISTINCT FROM 'TELLOYA_TEST_SUMMARY'
    AND template_key IS DISTINCT FROM 'TELLOYA_CONNECTION_READY'
    AND template_key IS DISTINCT FROM 'TELLOYA_ACTIVATION_CONFIRMATION'
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 1
  )
  OR (
    template_key = 'CUSTOMER_PORTAL_INVITATION'
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND invitation_request_id IS NOT NULL
  )
  OR (
    template_key IN (
      'TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
      'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION'
    )
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND commercial_subscription_id IS NOT NULL
  )
);

CREATE FUNCTION public.admin_commercial_prepare_test_notice_v1(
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
  recipient text;
  existing public.communications;
  queued public.communications;
  event_key text;
  outcome jsonb;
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
  WHERE template.template_key = 'TELLOYA_TEST_SUMMARY' AND template.version = 1;
  IF template_status IS DISTINCT FROM 'APPROVED' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'skipped_draft_template',
      'queued', false,
      'delivered', false,
      'live', false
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
  SELECT admin_private.normalize_email_v1(customer.email) INTO recipient
  FROM public.customers customer
  WHERE customer.id = summary_row.customer_id;
  IF recipient IS NULL OR NOT EXISTS (
    SELECT 1
    FROM admin_private.telloya_enquiry_notification_test_recipients allowed
    WHERE allowed.environment = 'dev'
      AND allowed.enabled IS TRUE
      AND allowed.email_normalized = recipient
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'recipient_not_allowlisted',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  SELECT sub.public_ref INTO public_ref
  FROM public.commercial_subscriptions sub
  WHERE sub.id = p_subscription;
  record_link := customer_origin || '/portal/onboarding/setup/' || public_ref || '/connection';
  body_html := '<p>' || admin_private.escape_html_v1(summary_row.summary) || '</p><p><a href="'
    || admin_private.escape_html_v1(record_link) || '">Open the controlled test record</a></p>';
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'prepare_test_notice',
    'subscription', p_subscription,
    'summary', summary_row.id,
    'location', chosen_location,
    'origin', customer_origin,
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
    template_subject, summary_row.summary || pg_catalog.chr(10) || record_link, body_html,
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
    'queued', true,
    'delivered', false,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_prepare_test_notice_v1(text, uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_prepare_test_notice_v1(text, uuid, uuid, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_prepare_test_notice_v1(text, uuid, uuid, jsonb) IS
  'While TELLOYA_TEST_SUMMARY is DRAFT, returns skipped and inserts nothing. After a later approval it queues one notice for the named summary, location, and DEV origin. The body is escaped and links to that customer record. It does not approve the template or call a mail provider.';

-- Step 8 and 9 read the accepted controlled-test lead. An active number binding
-- is still required for an ordinary call. Forwarding stays unproven.
CREATE OR REPLACE FUNCTION admin_private.connection_call_evidence_v1(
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
  controlled boolean := false;
  telephone boolean := false;
  customer_read boolean := false;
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
    IF lead.id IS NULL THEN
      SELECT voice_lead.* INTO lead
      FROM public.telloya_voice_leads voice_lead
      JOIN admin_private.commercial_telephone_test_call_refs ref
        ON ref.environment = voice_lead.environment
       AND ref.provider_call_id = voice_lead.provider_call_ref
       AND ref.accepted
      JOIN admin_private.commercial_telephone_test_sessions session
        ON session.id = ref.session_id
      JOIN admin_private.commercial_connection_test_releases release
        ON release.id = session.release_id
      JOIN admin_private.commercial_provider_number_owners owner_row
        ON owner_row.provider = 'telloya_voice'
       AND owner_row.e164 = release.e164
       AND owner_row.environment = session.environment
       AND owner_row.subscription_id = session.subscription_id
       AND owner_row.location_id = session.location_id
       AND owner_row.business_id = session.business_id
       AND owner_row.agent_ref = session.agent_ref
      WHERE voice_lead.business_id = sub.business_id
        AND voice_lead.location_id = p_location
        AND voice_lead.call_scope = 'controlled_telephone_test'
        AND voice_lead.incomplete = false
        AND voice_lead.environment = alloc_environment
        AND voice_lead.created_at >= config_recorded_at
        AND session.subscription_id = p_subscription
        AND session.location_id = p_location
        AND session.configuration_version = config_version
        AND session.agent_ref = alloc_agent
        AND release.subscription_id = p_subscription
        AND release.location_id = p_location
        AND release.configuration_version = config_version
        AND release.e164 = allocated
      ORDER BY voice_lead.created_at DESC
      LIMIT 1;
      IF lead.id IS NULL THEN
        SELECT voice_lead.* INTO lead
        FROM public.telloya_voice_leads voice_lead
        JOIN admin_private.commercial_telephone_test_call_refs ref
          ON ref.environment = voice_lead.environment
         AND ref.provider_call_id = voice_lead.provider_call_ref
         AND ref.accepted
        JOIN admin_private.commercial_telephone_test_sessions session
          ON session.id = ref.session_id
        JOIN admin_private.commercial_telephone_admissions admission
          ON admission.session_id = session.id
         AND admission.provider_call_id = ref.provider_call_id
        JOIN admin_private.commercial_provider_number_owners owner_row
          ON owner_row.provider = 'telloya_voice'
         AND owner_row.e164 = session.allocated_e164
         AND owner_row.environment = session.environment
         AND owner_row.subscription_id = session.subscription_id
         AND owner_row.location_id = session.location_id
         AND owner_row.business_id = session.business_id
         AND owner_row.agent_ref = session.agent_ref
        WHERE voice_lead.business_id = sub.business_id
          AND voice_lead.location_id = p_location
          AND voice_lead.call_scope = 'controlled_telephone_test'
          AND voice_lead.incomplete = false
          AND voice_lead.environment = alloc_environment
          AND voice_lead.created_at >= config_recorded_at
          AND session.intent = 'DIRECT_REACHABILITY'
          AND session.release_id IS NULL
          AND session.subscription_id = p_subscription
          AND session.location_id = p_location
          AND session.configuration_version = config_version
          AND session.agent_ref = alloc_agent
          AND session.allocated_e164 = allocated
        ORDER BY voice_lead.created_at DESC
        LIMIT 1;
      END IF;
      controlled := lead.id IS NOT NULL;
    END IF;
    IF lead.id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.telloya_voice_event_receipts receipt
        WHERE receipt.environment = lead.environment
          AND receipt.provider_call_ref = lead.provider_call_ref
          AND receipt.event_type = 'call_ended'
          AND receipt.processing_status = 'accepted'
      ) INTO receipt_ok;
      SELECT EXISTS (
        SELECT 1
        FROM admin_private.commercial_telephone_test_summaries summary
        JOIN admin_private.commercial_telephone_test_summary_reads summary_read
          ON summary_read.summary_id = summary.id
         AND summary_read.customer_id = sub.customer_id
        WHERE summary.lead_id = lead.id
          AND summary.label = 'controlled_test'
          AND summary.customer_id = sub.customer_id
          AND summary.location_id = p_location
      ) INTO customer_read;
    END IF;
    routed := lead.id IS NOT NULL;
    completed := routed
      AND lead.call_status = 'completed'
      AND lead.finalised
      AND receipt_ok
      AND (
        NOT controlled
        OR (
          coalesce(lead.duration_seconds, 0) > 0
          AND lead.provider_error IS DISTINCT FROM true
          AND lead.disconnection_reason IS NOT NULL
        )
      );
    RETURN jsonb_build_object(
      'recorded', routed,
      'routingMatches', routed,
      'completed', completed,
      'summaryStored', routed AND char_length(lead.summary) > 0,
      'customerSummaryVerified', customer_read,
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
    SELECT ref.provider_call_id INTO intended
    FROM admin_private.commercial_telephone_test_call_refs ref
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = ref.session_id
    JOIN admin_private.commercial_connection_test_releases release ON release.id = session.release_id
    JOIN admin_private.commercial_provider_number_owners owner_row
      ON owner_row.provider = 'telloya_voice'
     AND owner_row.e164 = release.e164
     AND owner_row.environment = session.environment
     AND owner_row.subscription_id = session.subscription_id
     AND owner_row.location_id = session.location_id
     AND owner_row.business_id = session.business_id
     AND owner_row.agent_ref = session.agent_ref
    WHERE ref.provider_call_id = v_call
      AND ref.accepted
      AND ref.environment = alloc_environment
      AND session.subscription_id = p_subscription
      AND session.location_id = p_location
      AND session.configuration_version = config_version
      AND session.agent_ref = alloc_agent
      AND release.subscription_id = p_subscription
      AND release.location_id = p_location
      AND release.configuration_version = config_version
      AND release.e164 = allocated
    LIMIT 1;
    telephone := intended IS NOT NULL;
  END IF;
  IF intended IS NULL THEN
    SELECT ref.provider_call_id INTO intended
    FROM admin_private.commercial_telephone_test_call_refs ref
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = ref.session_id
    JOIN admin_private.commercial_telephone_admissions admission
      ON admission.session_id = session.id
     AND admission.provider_call_id = ref.provider_call_id
    JOIN admin_private.commercial_provider_number_owners owner_row
      ON owner_row.provider = 'telloya_voice'
     AND owner_row.e164 = session.allocated_e164
     AND owner_row.environment = session.environment
     AND owner_row.subscription_id = session.subscription_id
     AND owner_row.location_id = session.location_id
     AND owner_row.business_id = session.business_id
     AND owner_row.agent_ref = session.agent_ref
    WHERE ref.provider_call_id = v_call
      AND ref.accepted
      AND ref.environment = alloc_environment
      AND session.intent = 'DIRECT_REACHABILITY'
      AND session.release_id IS NULL
      AND session.subscription_id = p_subscription
      AND session.location_id = p_location
      AND session.configuration_version = config_version
      AND session.agent_ref = alloc_agent
      AND session.allocated_e164 = allocated
    LIMIT 1;
    telephone := intended IS NOT NULL;
  END IF;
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
  IF telephone AND lead.call_scope IS DISTINCT FROM 'controlled_telephone_test' THEN
    RETURN jsonb_build_object(
      'recorded', false, 'routingMatches', false, 'completed', false, 'summaryStored', false,
      'customerSummaryVerified', false, 'forwardingProven', false, 'correlated', false,
      'unrelated', true, 'stale', false, 'crossTenant', false,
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

  IF telephone THEN
    SELECT EXISTS (
      SELECT 1
      FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.provider = 'telloya_voice'
        AND owner_row.e164 = allocated
        AND owner_row.environment = alloc_environment
        AND owner_row.subscription_id = p_subscription
        AND owner_row.location_id = p_location
        AND owner_row.business_id = sub.business_id
        AND owner_row.agent_ref = alloc_agent
    ) INTO binding_ok;
  ELSE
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
  END IF;
  SELECT EXISTS (
    SELECT 1
    FROM public.telloya_voice_event_receipts receipt
    WHERE receipt.environment = alloc_environment
      AND receipt.provider_call_ref = v_call
      AND receipt.event_type = 'call_ended'
      AND receipt.processing_status = 'accepted'
  ) INTO receipt_ok;
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_summaries summary
    JOIN admin_private.commercial_telephone_test_summary_reads summary_read
      ON summary_read.summary_id = summary.id
     AND summary_read.customer_id = sub.customer_id
    WHERE summary.lead_id = lead.id
      AND summary.label = 'controlled_test'
      AND summary.customer_id = sub.customer_id
      AND summary.location_id = p_location
  ) INTO customer_read;
  routed := lead.location_id = p_location AND binding_ok AND lead.environment = alloc_environment;
  completed := routed
    AND lead.call_status = 'completed'
    AND lead.finalised
    AND receipt_ok
    AND (
      NOT telephone
      OR (
        coalesce(lead.duration_seconds, 0) > 0
        AND lead.provider_error IS DISTINCT FROM true
        AND lead.disconnection_reason IS NOT NULL
      )
    );
  RETURN jsonb_build_object(
    'recorded', true,
    'routingMatches', routed,
    'completed', completed,
    'summaryStored', char_length(lead.summary) > 0,
    'customerSummaryVerified', customer_read,
    'forwardingProven', false,
    'correlated', true,
    'unrelated', false,
    'stale', false,
    'crossTenant', false,
    'dependency', admin_private.connection_forwarding_dependency_v1()
  );
END;
$$;


-- DEV direct admission and the narrow TELLOYA_TEST_SUMMARY claim.

CREATE FUNCTION public.admin_commercial_record_provider_configuration_v1(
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
  config_version integer;
  allocated text;
  agent text;
  lane text;
  read jsonb;
  agent_version integer;
  webhook text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR pg_catalog.jsonb_typeof(p_payload -> 'providerRead') IS DISTINCT FROM 'object'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false);
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  read := p_payload -> 'providerRead';
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'record_provider_configuration',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'read', read
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'reauth_required', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version THEN
    outcome := pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO config_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT alloc_row.e164, alloc_row.agent_ref, alloc_row.environment
    INTO allocated, agent, lane
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = config_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  webhook := read ->> 'inbound_webhook_url';
  agent_version := CASE
    WHEN pg_catalog.jsonb_typeof(read -> 'version') = 'number' AND (read ->> 'version') ~ '^[0-9]+$'
      THEN (read ->> 'version')::integer
    ELSE NULL
  END;
  IF coalesce(p_payload ->> 'approveProviderConfiguration', '') IS DISTINCT FROM 'true'
    OR coalesce(p_payload ->> 'backupRoutingDisabled', '') IS DISTINCT FROM 'true'
    OR coalesce(p_payload ->> 'diversionIsTrunkDid', '') IS DISTINCT FROM 'true'
    OR nullif(pg_catalog.btrim(p_payload ->> 'trunkName'), '') IS NULL
    OR char_length(pg_catalog.btrim(p_payload ->> 'trunkName')) > 80
    OR lane IS DISTINCT FROM 'dev'
    OR allocated IS NULL
    OR agent IS NULL
    OR read ->> 'phone_number' IS DISTINCT FROM allocated
    OR read ->> 'phone_number_type' IS DISTINCT FROM 'custom'
    OR read ->> 'agent_id' IS DISTINCT FROM agent
    OR agent_version IS NULL
    OR (p_payload ->> 'agentVersion') IS DISTINCT FROM agent_version::text
    OR pg_catalog.jsonb_typeof(read -> 'inbound_agent_id') IS DISTINCT FROM 'null'
    OR pg_catalog.jsonb_typeof(read -> 'outbound_agent_id') IS DISTINCT FROM 'null'
    OR webhook IS NULL
    OR webhook !~ '^https://[^[:space:]"<>]+/api/webhooks/retell$'
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.provider = 'telloya_voice'
        AND owner_row.environment = 'dev'
        AND owner_row.e164 = allocated
        AND owner_row.agent_ref = agent
        AND owner_row.subscription_id = sub.id
        AND owner_row.location_id = chosen_location
        AND owner_row.business_id = sub.business_id
    )
  THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', CASE
        WHEN pg_catalog.jsonb_typeof(read -> 'inbound_agent_id') IS DISTINCT FROM 'null' THEN 'default_inbound_agent'
        WHEN pg_catalog.jsonb_typeof(read -> 'outbound_agent_id') IS DISTINCT FROM 'null' THEN 'outbound_agent'
        ELSE 'provider_configuration_unverified'
      END,
      'live', false,
      'callPlaced', false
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
    true, true, 'custom', pg_catalog.btrim(p_payload ->> 'trunkName'), true,
    webhook, read, 'provider_api_read', 'current', actor, p_request
  );
  outcome := pg_catalog.jsonb_build_object(
    'status', 'ok',
    'e164', allocated,
    'agentRef', agent,
    'agentVersion', agent_version,
    'live', false,
    'callPlaced', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_record_provider_configuration_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_record_provider_configuration_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_record_provider_configuration_v1(text, uuid, uuid, integer, jsonb) IS
  'Records a DEV provider-api read after an explicit operator approval. A default inbound agent, an outbound agent, or a missing webhook is refused. It does not call a provider or place a call. Diversion on the trunk is the Twilio DID, not the customer business number.';

CREATE FUNCTION public.commercial_telephone_admission_decision_v1(p_e164 text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT admin_private.commercial_telephone_admission_status_v1(p_e164);
$fn$;

REVOKE ALL ON FUNCTION public.commercial_telephone_admission_decision_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_telephone_admission_decision_v1(text)
  TO service_role;

COMMENT ON FUNCTION public.commercial_telephone_admission_decision_v1(text) IS
  'Read-only admission decision for one number. It does not trust a caller, a tenant id, or a signed webhook by itself.';

CREATE FUNCTION public.commercial_telephone_reserve_inbound_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  env text;
  to_number text;
  from_number text;
  event_text text;
  event_ms bigint;
  fingerprint text;
  session admin_private.commercial_telephone_test_sessions;
  existing admin_private.commercial_telephone_admissions;
  admission_ref text;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;
  env := p_payload ->> 'environment';
  to_number := p_payload ->> 'toNumber';
  from_number := p_payload ->> 'approvedCallerE164';
  event_text := p_payload ->> 'eventTimestamp';
  IF env IS DISTINCT FROM 'dev'
    OR to_number !~ '^\+[1-9][0-9]{7,14}$'
    OR from_number !~ '^\+[1-9][0-9]{7,14}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'wrong_lane', 'billable', false, 'controlledTest', false);
  END IF;
  IF event_text IS NULL OR event_text !~ '^[1-9][0-9]{0,14}$' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'missing_event_timestamp', 'billable', false, 'controlledTest', false);
  END IF;
  event_ms := event_text::bigint;
  fingerprint := md5('call_inbound:' || event_text || ':' || from_number || ':' || to_number);
  IF coalesce((admin_private.commercial_telephone_admission_status_v1(to_number) ->> 'verified')::boolean, false) IS DISTINCT FROM true THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'billable', false, 'controlledTest', false);
  END IF;
  SELECT * INTO existing
  FROM admin_private.commercial_telephone_admissions admission
  WHERE admission.environment = 'dev'
    AND admission.inbound_event_ms = event_ms
    AND admission.inbound_fingerprint = fingerprint;
  IF existing.id IS NOT NULL THEN
    SELECT * INTO session FROM admin_private.commercial_telephone_test_sessions WHERE id = existing.session_id;
    IF session.id IS NOT NULL
      AND session.intent = 'DIRECT_REACHABILITY'
      AND session.status IS DISTINCT FROM 'revoked'
      AND session.approved_caller_e164 = from_number
      AND session.allocated_e164 = to_number
      AND session.agent_ref = existing.agent_ref
      AND existing.from_number = from_number
      AND existing.to_number = to_number
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'replay',
        'decision', 'admitted',
        'reason', 'already_reserved',
        'billable', false,
        'controlledTest', true,
        'admissionRef', existing.admission_ref,
        'agentRef', existing.agent_ref,
        'agentVersion', existing.agent_version
      );
    END IF;
    RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'attempt_already_bound', 'billable', false, 'controlledTest', false);
  END IF;
  SELECT session_row.* INTO session
  FROM admin_private.commercial_telephone_test_sessions session_row
  JOIN admin_private.commercial_provider_number_owners owner_row
    ON owner_row.provider = 'telloya_voice'
   AND owner_row.environment = 'dev'
   AND owner_row.e164 = session_row.allocated_e164
   AND owner_row.agent_ref = session_row.agent_ref
   AND owner_row.subscription_id = session_row.subscription_id
   AND owner_row.location_id = session_row.location_id
   AND owner_row.business_id = session_row.business_id
  JOIN public.commercial_subscriptions sub ON sub.id = session_row.subscription_id
  WHERE session_row.intent = 'DIRECT_REACHABILITY'
    AND session_row.environment = 'dev'
    AND session_row.allocated_e164 = to_number
    AND session_row.approved_caller_e164 = from_number
    AND session_row.status = 'open'
    AND session_row.expires_at > pg_catalog.now()
    AND session_row.agent_ref = admin_private.commercial_telephone_admission_status_v1(to_number) ->> 'agentRef'
    AND session_row.agent_version::text = admin_private.commercial_telephone_admission_status_v1(to_number) ->> 'agentVersion'
    AND sub.state IN ('ACTIVE', 'ACCEPTED')
    AND sub.current_period_end > pg_catalog.now()
  ORDER BY session_row.created_at DESC
  LIMIT 1
  FOR UPDATE OF session_row;
  IF session.id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_sessions session_row
      WHERE session_row.environment = 'dev'
        AND session_row.allocated_e164 = to_number
        AND session_row.status = 'open'
        AND session_row.expires_at > pg_catalog.now()
    ) THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'unexpected_caller', 'billable', false, 'controlledTest', false);
    END IF;
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'no_open_test', 'billable', false, 'controlledTest', false);
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_telephone_admissions admission
    WHERE admission.session_id = session.id
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'window_already_bound', 'billable', false, 'controlledTest', false);
  END IF;
  admission_ref := 'adm_' || md5(session.id::text || ':' || event_text || ':' || fingerprint);
  BEGIN
    INSERT INTO admin_private.commercial_telephone_admissions(
      admission_ref, session_id, environment, provider_call_id, inbound_event_ms, inbound_fingerprint,
      from_number, to_number, agent_ref, agent_version
    ) VALUES (
      admission_ref, session.id, 'dev', NULL, event_ms, fingerprint,
      from_number, to_number, session.agent_ref, session.agent_version
    );
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO existing
    FROM admin_private.commercial_telephone_admissions admission
    WHERE admission.environment = 'dev'
      AND admission.inbound_event_ms = event_ms
      AND admission.inbound_fingerprint = fingerprint;
    IF existing.id IS NOT NULL AND existing.from_number = from_number AND existing.to_number = to_number THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'replay',
        'decision', 'admitted',
        'reason', 'already_reserved',
        'billable', false,
        'controlledTest', true,
        'admissionRef', existing.admission_ref,
        'agentRef', existing.agent_ref,
        'agentVersion', existing.agent_version
      );
    END IF;
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'window_already_bound', 'billable', false, 'controlledTest', false);
  END;
  RETURN pg_catalog.jsonb_build_object(
    'status', 'admitted',
    'decision', 'admitted',
    'reason', 'direct_test',
    'billable', false,
    'controlledTest', true,
    'admissionRef', admission_ref,
    'agentRef', session.agent_ref,
    'agentVersion', session.agent_version
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.commercial_telephone_reserve_inbound_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_telephone_reserve_inbound_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.commercial_telephone_reserve_inbound_v1(jsonb) IS
  'Admits one open DEV direct-test window from the signed inbound attempt. call_inbound has no call id here: the admission reference is server-generated and provider_call_id stays null until a later signed event echoes metadata.admission_id. Retries of the same event_timestamp, caller, and destination return the same reference. A second attempt in the window is refused. providerCallRef is ignored. The caller number is an allowlist, not an identity. Asserted tenant ids are ignored. This is not a customer minute reservation and it does not check or consume the normal-service allowance. Normal service, before launch, allows a new call only when completed usage is strictly below the included allowance plus authorised extra, permits the whole call, and records the completed duration once. That production decision is not activated by this function.';

CREATE FUNCTION admin_private.telloya_test_summary_mail_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  comm public.communications;
BEGIN
  SELECT * INTO comm FROM public.communications WHERE id = p_communication;
  IF comm.id IS NULL OR comm.template_key IS DISTINCT FROM 'TELLOYA_TEST_SUMMARY' OR comm.case_id IS NOT NULL THEN
    RETURN 'not_send_email';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.communication_templates template
    WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
      AND template.version = comm.template_version
      AND template.status = 'APPROVED'
  ) THEN
    RETURN 'template_not_approved';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_notices notice
    JOIN admin_private.commercial_telephone_test_summaries summary ON summary.id = notice.summary_id
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = notice.session_id
    JOIN public.commercial_subscriptions sub ON sub.id = notice.subscription_id
    JOIN public.customers customer ON customer.id = notice.customer_id
    WHERE notice.communication_id = comm.id
      AND notice.subscription_id = comm.commercial_subscription_id
      AND notice.customer_id = comm.customer_id
      AND summary.customer_id = comm.customer_id
      AND summary.business_id = comm.business_id
      AND summary.location_id = notice.location_id
      AND summary.label = 'controlled_test'
      AND session.id = notice.session_id
      AND session.subscription_id = comm.commercial_subscription_id
      AND session.customer_id = comm.customer_id
      AND session.business_id = comm.business_id
      AND sub.customer_id = comm.customer_id
      AND sub.business_id = comm.business_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(customer.email)
      AND EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads summary_read
        WHERE summary_read.summary_id = summary.id AND summary_read.customer_id = summary.customer_id
      )
      AND EXISTS (
        SELECT 1 FROM admin_private.telloya_enquiry_notification_test_recipients allowed
        WHERE allowed.environment = 'dev'
          AND allowed.enabled IS TRUE
          AND allowed.email_normalized = admin_private.normalize_email_v1(comm.recipient)
      )
  ) THEN
    RETURN 'summary_not_linked';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_test_summary_mail_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_test_summary_mail_ready_v1(uuid) IS
  'TELLOYA_TEST_SUMMARY may be claimed only when the template is approved, the recipient is an enabled DEV test address, and the communication is linked to the current read summary. This is not a general template bypass.';

CREATE OR REPLACE FUNCTION admin_private.dev_mail_link_reason_v1(
  p_template text, p_text text, p_html text, p_origin text, p_case_ref text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  body text := coalesce(p_text, '') || ' ' || coalesce(p_html, '');
  url text;
  action_id text;
  text_action text;
  html_action text;
  text_actions integer;
  html_actions integer;
  ref text;
  needs_portal boolean;
  offer_text text;
  offer_html text;
  offer_count_text integer;
  offer_count_html integer;
  invite_count_text integer;
  invite_count_html integer;
  invite_text text;
  invite_html text;
BEGIN
  IF position('#t=' in coalesce(p_text, '')) > 0 OR position('#t=' in coalesce(p_html, '')) > 0 THEN
    RETURN 'origin';
  END IF;
  FOR url IN
    SELECT m[1] FROM regexp_matches(body, 'https?://[^[:space:]<>"]+', 'g') AS m
  LOOP
    IF position('?' in url) > 0 OR position('#' in url) > 0 OR left(url, 8) IS DISTINCT FROM 'https://' THEN
      RETURN 'origin';
    END IF;
    -- Exact branding only. Not a path, subdomain, token, or action link.
    IF url IN (
      'https://profilerelaunch.com',
      'https://profilerelaunch.com/',
      'https://www.profilerelaunch.com',
      'https://www.profilerelaunch.com/',
      'https://profilerelaunch.com/brand/profile-relaunch-logo.png',
      'https://telloya.com',
      'https://telloya.com/',
      'https://www.telloya.com',
      'https://www.telloya.com/',
      'https://telloya.com/brand/telloya-connected-t-lockup-email.png'
    ) THEN
      CONTINUE;
    END IF;
    IF p_origin IS NULL THEN
      IF url !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app(/|$)' THEN
        RETURN 'foreign_link';
      END IF;
    ELSIF NOT (url = p_origin OR left(url, length(p_origin) + 1) = p_origin || '/') THEN
      RETURN 'foreign_link';
    END IF;
    IF position('/portal/cases/' IN url) > 0 THEN
      IF p_case_ref IS NULL
        OR (
          position('/portal/cases/' || p_case_ref || '/' IN url) = 0
          AND right(url, length('/portal/cases/' || p_case_ref)) IS DISTINCT FROM '/portal/cases/' || p_case_ref
        )
      THEN
        RETURN 'origin';
      END IF;
    END IF;
    IF position('/action/' IN url) > 0 THEN
      IF p_template IN (
        'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT',
        'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION'
      ) THEN
        RETURN 'origin';
      END IF;
      IF p_origin IS NULL THEN
        IF url !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RETURN 'origin';
        END IF;
      ELSE
        IF left(url, length(p_origin) + 8) IS DISTINCT FROM p_origin || '/action/' THEN
          RETURN 'origin';
        END IF;
        action_id := substring(url FROM length(p_origin) + 9);
        IF action_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RETURN 'origin';
        END IF;
      END IF;
    END IF;
  END LOOP;
  IF p_template IN ('CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT') THEN
    IF position('/action/' in body) > 0 THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;
  IF p_template = 'TELLOYA_OFFER' THEN
    IF p_case_ref IS NULL OR p_case_ref !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
      RETURN 'origin';
    END IF;
    IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
      RETURN 'origin';
    END IF;
    -- Invite-placeholder TELLOYA_OFFER bodies do not embed the VC- public_ref; the offer-URL
    -- branch still requires the href to end with p_case_ref. Do not require VC- in invite bodies.
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    SELECT count(*) INTO offer_count_text
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}', 'g');
    SELECT count(*) INTO offer_count_html
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}', 'g');
    invite_count_text := (length(coalesce(p_text, '')) - length(replace(coalesce(p_text, ''), '/login/invite/ready', ''))) / length('/login/invite/ready');
    invite_count_html := (length(coalesce(p_html, '')) - length(replace(coalesce(p_html, ''), '/login/invite/ready', ''))) / length('/login/invite/ready');
    offer_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}');
    offer_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}');
    invite_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/login/invite/ready');
    invite_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/login/invite/ready');
    IF invite_count_text = 1 AND invite_count_html = 1 AND offer_count_text = 0 AND offer_count_html = 0 THEN
      IF invite_text IS DISTINCT FROM invite_html OR invite_text IS NULL THEN
        RETURN 'origin';
      END IF;
      IF p_origin IS NOT NULL AND left(invite_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
        RETURN 'origin';
      END IF;
      IF p_origin IS NULL AND invite_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/login/invite/ready$' THEN
        RETURN 'origin';
      END IF;
      RETURN NULL;
    END IF;
    IF offer_count_text IS DISTINCT FROM 1
      OR offer_count_html IS DISTINCT FROM 1
      OR offer_text IS DISTINCT FROM offer_html
      OR offer_text IS NULL
      OR right(offer_text, length(p_case_ref)) IS DISTINCT FROM p_case_ref
      OR invite_count_text IS DISTINCT FROM 0
      OR invite_count_html IS DISTINCT FROM 0
    THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND left(offer_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND offer_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;

  IF p_template = 'TELLOYA_ENQUIRY_CAPTURED' THEN
    IF p_case_ref IS NULL OR p_case_ref !~ '^te-[0-9a-f]{64}$' THEN
      RETURN 'origin';
    END IF;
    IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    SELECT count(*) INTO offer_count_text
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}', 'g');
    SELECT count(*) INTO offer_count_html
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}', 'g');
    offer_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}');
    offer_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}');
    IF offer_count_text IS DISTINCT FROM 1
      OR offer_count_html IS DISTINCT FROM 1
      OR offer_text IS DISTINCT FROM offer_html
      OR offer_text IS NULL
      OR right(offer_text, length(p_case_ref)) IS DISTINCT FROM p_case_ref
    THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND left(offer_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND offer_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/portal/telloya/enquiries/te-[0-9a-f]{64}$' THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;

  IF p_template = 'TELLOYA_TEST_SUMMARY' THEN
    IF p_case_ref IS NULL OR p_case_ref !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
      RETURN 'origin';
    END IF;
    IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
      RETURN 'origin';
    END IF;
    IF position(p_case_ref IN coalesce(p_text, '')) = 0 OR position(p_case_ref IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    SELECT count(*) INTO offer_count_text
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection', 'g');
    SELECT count(*) INTO offer_count_html
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection', 'g');
    offer_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection');
    offer_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection');
    IF offer_count_text IS DISTINCT FROM 1
      OR offer_count_html IS DISTINCT FROM 1
      OR offer_text IS DISTINCT FROM offer_html
      OR offer_text IS NULL
      OR position('/' || p_case_ref || '/connection' IN offer_text) = 0
    THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND left(offer_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND offer_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection$' THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;

  needs_portal := p_template IN (
    'EVIDENCE_REQUEST', 'QUOTE_OFFER', 'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION'
  );
  IF NOT needs_portal THEN
    RETURN 'origin';
  END IF;
  IF p_case_ref IS NOT NULL THEN
    IF position(p_case_ref IN coalesce(p_text, '')) = 0 OR position(p_case_ref IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    FOR ref IN
      SELECT m[1] FROM regexp_matches(body, '((?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})', 'g') AS m
    LOOP
      IF ref IS DISTINCT FROM p_case_ref THEN
        RETURN 'origin';
      END IF;
    END LOOP;
  END IF;
  IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_text, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_text, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_html, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  IF p_template IN ('EVIDENCE_REQUEST', 'QUOTE_OFFER') THEN
    SELECT count(*) INTO text_actions
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g');
    SELECT count(*) INTO html_actions
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g');
    text_action := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
    html_action := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
    IF text_actions IS DISTINCT FROM 1 OR html_actions IS DISTINCT FROM 1 OR text_action IS DISTINCT FROM html_action THEN
      RETURN 'origin';
    END IF;
  END IF;
  IF p_template = 'GUIDED_PACK_READY'
    AND (
      admin_private.fulfilment_page_count_v1(p_text, 'documents') IS DISTINCT FROM 1
      OR admin_private.fulfilment_page_count_v1(p_html, 'documents') IS DISTINCT FROM 1
    )
  THEN
    RETURN 'origin';
  END IF;
  IF p_template = 'GUIDED_COMPLETION'
    AND (
      position('/portal/cases/' IN coalesce(p_text, '')) = 0
      OR position('/documents' IN coalesce(p_text, '')) = 0
      OR position('/portal/cases/' IN coalesce(p_html, '')) = 0
      OR position('/documents' IN coalesce(p_html, '')) = 0
    )
  THEN
    RETURN 'origin';
  END IF;
  IF p_template = 'GUIDED_PAYMENT_REQUEST'
    AND (
      position('/portal/cases/' IN coalesce(p_text, '')) = 0
      OR position('/payments' IN coalesce(p_text, '')) = 0
      OR position('/portal/cases/' IN coalesce(p_html, '')) = 0
      OR position('/payments' IN coalesce(p_html, '')) = 0
      OR position('/action/' IN body) > 0
    )
  THEN
    RETURN 'origin';
  END IF;
  RETURN NULL;
END;
$fn$;



CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_candidates_v1(p_limit integer, p_customer_origin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer;
  listed jsonb;
BEGIN
  IF p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin', 'communications', '[]'::jsonb);
  END IF;
  v_limit := least(greatest(coalesce(p_limit, 20), 1), 20);
  SELECT coalesce(jsonb_agg(jsonb_build_object('communicationId', picked.id) ORDER BY picked.queued_at NULLS LAST, picked.created_at, picked.id), '[]'::jsonb)
  INTO listed
  FROM (
    SELECT * FROM (
      SELECT c.id, coalesce(c.queued_at, c.created_at) AS queued_at, c.created_at
      FROM public.communications c
      JOIN admin_private.job_outbox o
        ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
       AND o.topic = 'SEND_EMAIL'
       AND o.aggregate_id = c.id
      JOIN public.cases cs ON cs.id = c.case_id
      JOIN public.customers cu ON cu.id = cs.customer_id
      JOIN admin_private.dev_mail_dispatch_activation gate
        ON coalesce(c.queued_at, c.created_at) >= gate.active_from
      WHERE c.lifecycle = 'QUEUED'
        AND c.content_locked IS TRUE
        AND c.template_key IN (
          'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
          'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION'
        )
        AND admin_private.normalize_email_v1(c.recipient) = admin_private.normalize_email_v1(cu.email)
        AND NOT EXISTS (
          SELECT 1 FROM admin_private.email_suppressions s
          WHERE s.address_normalized = admin_private.normalize_email_v1(c.recipient)
        )
        AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
        AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
        AND c.delivery_status IS DISTINCT FROM 'TRANSIENT_BOUNCE'
        AND c.delivery_status IS DISTINCT FROM 'UNDETERMINED_BOUNCE'
        AND c.delivery_status IS DISTINCT FROM 'BOUNCED'
        AND c.delivery_status IS DISTINCT FROM 'COMPLAINED'
        AND c.delivery_status IS DISTINCT FROM 'SUPPRESSED'
        AND c.delivery_status IS DISTINCT FROM 'FAILED'
        AND c.delivery_status IS DISTINCT FROM 'ACCEPTANCE_UNKNOWN'
        AND (
          c.first_provider_attempt_at IS NULL
          OR admin_private.dev_mail_retry_due_v1(o.id)
        )
        AND admin_private.dev_mail_link_reason_v1(c.template_key, c.body_text, c.body_html, p_customer_origin, cs.public_ref) IS NULL
      UNION ALL
      SELECT c.id, coalesce(c.queued_at, c.created_at) AS queued_at, c.created_at
      FROM public.communications c
      JOIN admin_private.job_outbox o
        ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
       AND o.topic = 'SEND_EMAIL'
       AND o.aggregate_id = c.id
      JOIN public.commercial_subscriptions sub
        ON sub.id = c.commercial_subscription_id
      JOIN admin_private.dev_mail_dispatch_activation gate
        ON coalesce(c.queued_at, c.created_at) >= gate.active_from
      WHERE c.lifecycle = 'QUEUED'
        AND c.content_locked IS TRUE
        AND c.template_key = 'TELLOYA_OFFER'
        AND admin_private.telloya_offer_mail_provider_ready_v1(c.id) IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM admin_private.email_suppressions s
          WHERE s.address_normalized = admin_private.normalize_email_v1(c.recipient)
        )
        AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
        AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
        AND c.delivery_status IS DISTINCT FROM 'TRANSIENT_BOUNCE'
        AND c.delivery_status IS DISTINCT FROM 'UNDETERMINED_BOUNCE'
        AND c.delivery_status IS DISTINCT FROM 'BOUNCED'
        AND c.delivery_status IS DISTINCT FROM 'COMPLAINED'
        AND c.delivery_status IS DISTINCT FROM 'SUPPRESSED'
        AND c.delivery_status IS DISTINCT FROM 'FAILED'
        AND c.delivery_status IS DISTINCT FROM 'ACCEPTANCE_UNKNOWN'
        AND (
          c.first_provider_attempt_at IS NULL
          OR admin_private.dev_mail_retry_due_v1(o.id)
        )
        AND admin_private.dev_mail_link_reason_v1(
              c.template_key, c.body_text, c.body_html, p_customer_origin, sub.public_ref
            ) IS NULL
      UNION ALL
      SELECT c.id, coalesce(c.queued_at, c.created_at) AS queued_at, c.created_at
      FROM public.communications c
      JOIN admin_private.job_outbox o
        ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
       AND o.topic = 'SEND_EMAIL'
       AND o.aggregate_id = c.id
      JOIN public.commercial_subscriptions sub
        ON sub.id = c.commercial_subscription_id
      JOIN admin_private.dev_mail_dispatch_activation gate
        ON coalesce(c.queued_at, c.created_at) >= gate.active_from
      WHERE c.lifecycle = 'QUEUED'
        AND c.content_locked IS TRUE
        AND c.template_key = 'TELLOYA_TEST_SUMMARY'
        AND admin_private.telloya_test_summary_mail_ready_v1(c.id) IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM admin_private.email_suppressions s
          WHERE s.address_normalized = admin_private.normalize_email_v1(c.recipient)
        )
        AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
        AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
        AND c.delivery_status IS DISTINCT FROM 'TRANSIENT_BOUNCE'
        AND c.delivery_status IS DISTINCT FROM 'UNDETERMINED_BOUNCE'
        AND c.delivery_status IS DISTINCT FROM 'BOUNCED'
        AND c.delivery_status IS DISTINCT FROM 'COMPLAINED'
        AND c.delivery_status IS DISTINCT FROM 'SUPPRESSED'
        AND c.delivery_status IS DISTINCT FROM 'FAILED'
        AND c.delivery_status IS DISTINCT FROM 'ACCEPTANCE_UNKNOWN'
        AND (
          c.first_provider_attempt_at IS NULL
          OR admin_private.dev_mail_retry_due_v1(o.id)
        )
        AND admin_private.dev_mail_link_reason_v1(
              c.template_key, c.body_text, c.body_html, p_customer_origin, sub.public_ref
            ) IS NULL

    ) eligible
    ORDER BY eligible.queued_at NULLS LAST, eligible.created_at, eligible.id
    LIMIT v_limit
  ) picked;
  RETURN jsonb_build_object('status', 'success', 'communications', listed);
END;
$$;


CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_claim_v1(p_communication uuid, p_customer_origin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  comm public.communications;
  expected text;
  text_upload text;
  html_upload text;
  text_urls integer;
  html_urls integer;
  outbox admin_private.job_outbox;
  row admin_private.jobs;
  token uuid;
  attempt_no integer;
  v_key text;
  v_link text;
  v_case_ref text;
  v_ready text;
BEGIN
  IF p_communication IS NULL
    OR p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
  END IF;

  SELECT * INTO comm
  FROM public.communications
  WHERE id = p_communication
  FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.communications WHERE id = p_communication) THEN
      RETURN jsonb_build_object('status', 'conflict', 'reason', 'locked');
    END IF;
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF comm.lifecycle IS DISTINCT FROM 'QUEUED' OR comm.content_locked IS NOT TRUE THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF comm.template_key = 'PAYMENT_CONFIRMATION' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'payment_worker_owned');
  END IF;
  IF comm.template_key IS NULL OR comm.template_key NOT IN (
    'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
    'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION', 'TELLOYA_OFFER',
    'TELLOYA_TEST_SUMMARY'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  IF comm.template_key = 'TELLOYA_OFFER' THEN
    IF comm.case_id IS NOT NULL
      OR comm.commercial_subscription_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.commercial_subscriptions sub
        JOIN public.customers cu ON cu.id = sub.customer_id
        WHERE sub.id = comm.commercial_subscription_id
          AND sub.customer_id = comm.customer_id
          AND sub.business_id = comm.business_id
          AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(cu.email)
      )
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient_mismatch');
    END IF;
    v_ready := admin_private.telloya_offer_mail_provider_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF comm.template_key = 'TELLOYA_TEST_SUMMARY' THEN
    v_ready := admin_private.telloya_test_summary_mail_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.cases cs
    JOIN public.customers cu ON cu.id = cs.customer_id
    WHERE cs.id = comm.case_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(cu.email)
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient_mismatch');
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.email_suppressions s
    WHERE s.address_normalized = admin_private.normalize_email_v1(comm.recipient)
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'suppressed');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.dev_mail_dispatch_activation gate
    WHERE coalesce(comm.queued_at, comm.created_at) >= gate.active_from
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'before_activation');
  END IF;
  IF comm.delivery_status IN (
    'PROVIDER_ACCEPTED', 'DELIVERED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE',
    'BOUNCED', 'COMPLAINED', 'SUPPRESSED', 'FAILED'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed');
  END IF;
  v_key := 'send-email:' || comm.id::text || ':v' || comm.content_version::text;
  IF comm.delivery_status = 'ACCEPTANCE_UNKNOWN' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'acceptance_unknown');
  END IF;
  -- A recorded attempt is safe to repeat only when the job itself is a due RETRY.
  -- A live lease stays a conflict. An expired lease without that RETRY stays unsent.
  IF comm.first_provider_attempt_at IS NOT NULL AND EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    JOIN admin_private.job_outbox ob ON ob.id = j.outbox_id
    WHERE ob.event_key = v_key
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RUNNING'
      AND j.lease_expires_at IS NOT NULL
      AND j.lease_expires_at >= now()
  ) THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    JOIN admin_private.job_outbox ob ON ob.id = j.outbox_id
    WHERE ob.event_key = v_key
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'DEAD_LETTER'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter');
  END IF;
  IF comm.first_provider_attempt_at IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    JOIN admin_private.job_outbox ob ON ob.id = j.outbox_id
    WHERE ob.event_key = v_key
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RETRY'
      AND j.scheduled_at <= now()
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'acceptance_unknown');
  END IF;

  IF length(v_key) > 200 THEN RETURN jsonb_build_object('status', 'invalid'); END IF;

  IF comm.template_key IN ('TELLOYA_OFFER', 'TELLOYA_TEST_SUMMARY') THEN
    SELECT sub.public_ref INTO v_case_ref
    FROM public.commercial_subscriptions sub
    WHERE sub.id = comm.commercial_subscription_id;
  ELSE
    SELECT cs.public_ref INTO v_case_ref FROM public.cases cs WHERE cs.id = comm.case_id;
  END IF;
  v_link := admin_private.dev_mail_link_reason_v1(comm.template_key, comm.body_text, comm.body_html, p_customer_origin, v_case_ref);
  IF v_link IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', v_link);
  END IF;
  IF comm.template_key = 'GUIDED_PACK_READY' THEN
    expected := 'documents';
    text_upload := substring(comm.body_text from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
    html_upload := substring(coalesce(comm.body_html, '') from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
    text_urls := admin_private.fulfilment_page_count_v1(comm.body_text, expected);
    html_urls := admin_private.fulfilment_page_count_v1(comm.body_html, expected);
    IF comm.body_html IS NULL
      OR text_urls IS DISTINCT FROM 1
      OR html_urls IS DISTINCT FROM 1
      OR text_upload IS DISTINCT FROM html_upload
      OR text_upload IS NULL
      OR position(p_customer_origin || '/portal/cases/' IN text_upload) IS DISTINCT FROM 1
      OR right(text_upload, length(expected)) IS DISTINCT FROM expected
      OR position('/action/' in comm.body_text) > 0
      OR position('/action/' in comm.body_html) > 0
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
    END IF;
  END IF;

  SELECT * INTO outbox FROM admin_private.job_outbox WHERE event_key = v_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF outbox.topic IS DISTINCT FROM 'SEND_EMAIL'
    OR outbox.aggregate_id IS DISTINCT FROM comm.id
    OR outbox.payload->>'communicationId' IS DISTINCT FROM comm.id::text
    OR outbox.payload->>'contentVersion' IS DISTINCT FROM comm.content_version::text
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  IF outbox.promoted_at IS NULL AND outbox.available_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
  END IF;

  IF outbox.promoted_at IS NULL THEN
    INSERT INTO admin_private.jobs(outbox_id, job_type, idempotency_key, payload, status, scheduled_at)
    VALUES (outbox.id, 'SEND_EMAIL', outbox.event_key, outbox.payload, 'PENDING', outbox.available_at)
    ON CONFLICT (outbox_id) DO NOTHING;
    UPDATE admin_private.job_outbox
      SET promoted_at = now(), last_error = NULL
      WHERE id = outbox.id AND promoted_at IS NULL;
  END IF;

  SELECT * INTO row FROM admin_private.jobs WHERE outbox_id = outbox.id FOR UPDATE;
  IF row.id IS NULL OR row.job_type IS DISTINCT FROM 'SEND_EMAIL' OR row.idempotency_key IS DISTINCT FROM v_key THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  IF row.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'DEAD_LETTER' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'RUNNING' AND row.lease_expires_at IS NOT NULL AND row.lease_expires_at >= now() THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased', 'jobId', row.id);
  END IF;
  IF row.status IN ('PENDING', 'RETRY') AND row.scheduled_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'jobId', row.id);
  END IF;

  IF row.status = 'RUNNING' THEN
    IF row.attempts >= row.max_attempts THEN
      PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'DEAD_LETTER', 'Maximum attempts exhausted after worker lease expiry');
      UPDATE admin_private.jobs
        SET status = 'DEAD_LETTER', dead_lettered_at = now(), lease_expires_at = NULL,
            lease_owner = NULL, lease_token = NULL,
            last_error = 'Maximum attempts exhausted after worker lease expiry',
            updated_at = now(), record_version = row.record_version + 1
        WHERE id = row.id AND status = 'RUNNING';
      RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
    END IF;
    PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'LEASE_EXPIRED', 'Lease expired before completion');
  ELSIF row.attempts >= row.max_attempts THEN
    UPDATE admin_private.jobs
      SET status = 'DEAD_LETTER', dead_lettered_at = now(), lease_expires_at = NULL,
          lease_owner = NULL, lease_token = NULL,
          last_error = 'Maximum attempts exhausted after worker lease expiry',
          updated_at = now(), record_version = row.record_version + 1
      WHERE id = row.id AND status IN ('PENDING', 'RETRY');
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
  END IF;

  token := extensions.gen_random_uuid();
  SELECT coalesce(max(a.attempt_number), 0) + 1 INTO attempt_no
  FROM admin_private.job_attempts a WHERE a.job_id = row.id;
  UPDATE admin_private.jobs
    SET status = 'RUNNING', claimed_at = now(),
        lease_expires_at = now() + make_interval(secs => 120),
        lease_owner = 'dev-mail-dispatch', lease_token = token,
        attempts = row.attempts + 1, updated_at = now(),
        record_version = row.record_version + 1
    WHERE id = row.id AND attempts < max_attempts
    RETURNING * INTO row;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased');
  END IF;
  INSERT INTO admin_private.job_attempts(job_id, attempt_number, lease_owner, lease_token, deployment_id)
  VALUES (row.id, attempt_no, 'dev-mail-dispatch', token, NULL);

  RETURN jsonb_build_object(
    'status', 'success',
    'replay', false,
    'jobId', row.id,
    'jobType', row.job_type,
    'idempotencyKey', row.idempotency_key,
    'payload', row.payload,
    'leaseToken', token,
    'attemptNumber', row.attempts,
    'attempts', row.attempts,
    'maxAttempts', row.max_attempts
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.communication_begin_provider_attempt_v1(
  p_communication uuid, p_content_version integer, p_idempotency_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  row public.communications;
  started timestamptz;
  permitted boolean;
  v_ready text;
BEGIN
  IF p_communication IS NULL OR p_content_version IS NULL OR p_content_version < 1 THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO row FROM public.communications WHERE id = p_communication FOR UPDATE;
  IF row.id IS NULL OR row.lifecycle <> 'QUEUED' OR row.content_locked IS NOT TRUE
    OR row.content_version <> p_content_version
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_idempotency_key IS NULL
    OR p_idempotency_key <> ('send-email:' || row.id::text || ':v' || row.content_version::text)
  THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  IF row.delivery_status IN ('DELIVERED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED', 'FAILED')
    OR EXISTS (
      SELECT 1 FROM admin_private.email_suppressions s
      WHERE s.address_normalized = admin_private.normalize_email_v1(row.recipient)
    )
  THEN RETURN jsonb_build_object('status', 'denied'); END IF;
  IF row.template_key = 'TELLOYA_OFFER' THEN
    v_ready := admin_private.telloya_offer_mail_provider_ready_v1(row.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  END IF;
  IF row.template_key = 'TELLOYA_TEST_SUMMARY' THEN
    v_ready := admin_private.telloya_test_summary_mail_ready_v1(row.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  END IF;
  IF row.delivery_status IN ('PROVIDER_ACCEPTED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE') THEN
    RETURN jsonb_build_object(
      'status', 'success',
      'firstProviderAttemptAt', row.first_provider_attempt_at,
      'providerCallPermitted', false
    );
  END IF;
  UPDATE public.communications
    SET first_provider_attempt_at = coalesce(first_provider_attempt_at, now()),
        updated_at = now()
    WHERE id = row.id
    RETURNING first_provider_attempt_at INTO started;
  permitted := started IS NOT NULL AND started > now() - interval '23 hours';
  RETURN jsonb_build_object(
    'status', 'success',
    'firstProviderAttemptAt', started,
    'providerCallPermitted', permitted
  );
END; $$;



COMMIT;
