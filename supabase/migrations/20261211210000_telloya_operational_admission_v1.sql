-- TELLOYA-VOICE-03: route signed inbound admission.
-- Forward-only. Do not edit 20261211160000 or earlier files.
--
-- The signed call_inbound webhook was still calling only
-- public.commercial_telephone_reserve_inbound_v1, which admits one open DEV
-- direct-test window and does not apply the completed-call allowance.
-- This file adds a named router. An open test window stays on that direct-test
-- function and cannot fall through into a customer minute. With no open window,
-- a customer call is admitted only when an explicit operational release row
-- exists, the provider configuration for that environment is current, and the
-- existing completed-call allowance accepts it. No release row is inserted.
-- Hosted activation, the live constraint, and forwarding verification stay closed.
-- While the release is closed, operational ingest keeps its current behaviour.
-- While the release is open, a customer event is metered only after the echoed
-- admission reference binds the same owner, number, and agent.


CREATE TABLE admin_private.commercial_operational_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  purpose text NOT NULL CHECK (purpose = 'customer_phone'),
  opened_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  revoked_at timestamptz,
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 240)
);

CREATE UNIQUE INDEX commercial_operational_releases_open_idx
  ON admin_private.commercial_operational_releases (environment, purpose)
  WHERE revoked_at IS NULL;

ALTER TABLE admin_private.commercial_operational_releases ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE admin_private.commercial_operational_releases
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.commercial_operational_releases IS
  'Empty until a later reviewed release. A row does not drop service_provisions_live_closed, verify forwarding, or send mail.';

CREATE FUNCTION admin_private.commercial_operational_release_open_v1(p_environment text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_operational_releases release
    WHERE release.environment = p_environment
      AND release.purpose = 'customer_phone'
      AND release.revoked_at IS NULL
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.commercial_operational_release_open_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_operational_release_open_v1(text) IS
  'True only when a later release has opened customer-phone admission for that environment. This migration inserts no row.';

CREATE FUNCTION public.commercial_operational_reserve_inbound_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  env text;
  to_number text;
  scope text;
  decided jsonb;
  config admin_private.commercial_telephone_provider_configurations%ROWTYPE;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;
  env := p_payload ->> 'environment';
  to_number := p_payload ->> 'toNumber';
  scope := p_payload ->> 'callScope';
  IF env NOT IN ('dev', 'production')
    OR to_number IS NULL
    OR to_number !~ '^\+[1-9][0-9]{7,14}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;

  -- An open test window owns this number. A failed direct or forwarded test
  -- does not continue into customer admission.
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_sessions session_row
    WHERE session_row.environment = env
      AND session_row.allocated_e164 = to_number
      AND session_row.status = 'open'
      AND session_row.expires_at > pg_catalog.now()
  ) THEN
    RETURN public.commercial_telephone_reserve_inbound_v1(p_payload);
  END IF;

  IF scope IS DISTINCT FROM 'customer_phone' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'customer_scope_required', 'billable', false, 'controlledTest', false);
  END IF;
  IF NOT admin_private.commercial_operational_release_open_v1(env) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'operational_release_closed', 'billable', false, 'controlledTest', false);
  END IF;

  SELECT * INTO config
  FROM admin_private.commercial_telephone_provider_configurations
  WHERE e164 = to_number
    AND environment = env
    AND revoked_at IS NULL
    AND status = 'current'
  ORDER BY approved_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'billable', false, 'controlledTest', false);
  END IF;

  SELECT * INTO owner
  FROM admin_private.commercial_provider_number_owners
  WHERE provider = 'telloya_voice'
    AND e164 = to_number
    AND environment = env;
  IF NOT FOUND OR owner.agent_ref IS DISTINCT FROM config.agent_ref THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'controlledTest', false);
  END IF;

  decided := public.commercial_usage_reserve_inbound_v1(p_payload);
  decided := decided || pg_catalog.jsonb_build_object('controlledTest', false);
  IF decided ->> 'status' IN ('admitted', 'replay') AND coalesce(decided ->> 'billable', 'false') = 'true' THEN
    decided := decided || pg_catalog.jsonb_build_object('agentVersion', config.agent_version);
  END IF;
  RETURN decided;
END;
$fn$;

REVOKE ALL ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb) IS
  'Named PostgREST argument p_payload. An open test window uses the direct-test reserve and does not count a customer minute. Otherwise customer admission stays closed until a later operational release, a current provider configuration, and the completed-call allowance all agree. This function does not set LIVE, verify forwarding, or create a charge.';


CREATE OR REPLACE FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb)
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
  v_bind jsonb;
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
  IF admin_private.commercial_operational_release_open_v1(v_env)
    AND v_session IS NULL
    AND v_call ~ '^[A-Za-z0-9_-]{1,128}$'
    AND v_to ~ '^\+[1-9][0-9]{7,14}$'
    AND v_agent ~ '^[A-Za-z0-9_-]{8,128}$'
  THEN
    IF v_token ~ '^adm_[0-9a-f]{32}$' THEN
      v_bind := public.commercial_usage_bind_inbound_admission_v1(pg_catalog.jsonb_build_object(
        'environment', v_env,
        'providerCallRef', v_call,
        'toNumber', v_to,
        'admissionRef', v_token,
        'now', coalesce(nullif($1 ->> 'createdAt', ''), pg_catalog.now()::text)
      ));
      IF coalesce(v_bind ->> 'status', '') IN ('bound', 'replay')
        AND v_bind ->> 'agentRef' = v_agent
      THEN
        PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '', true);
      ELSE
        PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '1', true);
      END IF;
    ELSE
      PERFORM pg_catalog.set_config('telloya.telephone_test_quarantine', '1', true);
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




REVOKE ALL ON FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb) TO service_role;

COMMENT ON FUNCTION public.telloya_operational_ingest_event_v1(jsonb) IS
  'Same named p_event contract. While the operational release is closed, correlation is unchanged. While it is open, a customer event is metered only when the echoed admission reference binds the admitted owner, number, and agent. A direct test still does not count a customer minute. No mail is sent from this function.';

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
  requirements jsonb;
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
  requirements := coalesce(readiness -> 'requirements', '[]'::jsonb) || pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'id', 'operational_admission',
      'label', 'Operational call admission',
      'status', 'outstanding',
      'explanation', 'Completed-call allowance is installed. Customer admission stays closed until a later operational release. Forwarding is not verified, and the live-activation constraint remains. A direct test does not count as a customer minute.'
    )
  );
  outcome := pg_catalog.jsonb_build_object(
    'status', 'closed',
    'reason', 'live_activation_closed',
    'activationPermitted', false,
    'providerOperation', 'none',
    'rollback', 'No provider operation is attempted, so there is nothing to roll back.',
    'requirements', requirements,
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
  'Returns closed. The operational admission requirement stays outstanding. This command does not set LIVE, open the operational release, verify forwarding, or call a provider.';

NOTIFY pgrst, 'reload schema';
