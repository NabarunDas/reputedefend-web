-- TELLOYA-VOICE-01: name the public operational RPC arguments PostgREST matches.
-- Forward-only. Do not edit 20261205010000 or 20261209160000.
--
-- public.telloya_operational_ingest_event_v1 was created with one unnamed jsonb
-- argument. public.telloya_operational_diagnostic_v1 was created with five unnamed
-- text arguments. supabase-js sends a JSON object whose keys are the argument
-- names. PostgREST looks those names up and does not bind them to unnamed
-- arguments, so the webhook's p_event and diagnostic names never entered the
-- functions. The private functions already use those names. This replaces only
-- the public signatures. The ingest body is unchanged and still reads $1, which
-- remains the first argument after the name is added. PostgreSQL 16 accepts
-- CREATE OR REPLACE when only the argument names change and the argument
-- types, result type, owner, and body stay the same. Grants are restated.
--
-- Audited and already named, so unchanged:
-- commercial_telephone_admission_decision_v1(p_e164 text)
-- commercial_telephone_reserve_inbound_v1(p_payload jsonb)
-- telloya_enquiry_mail_context_v1(p_lead uuid)
-- telloya_enquiry_queue_mail_v1(p_lead uuid, p_origin text, p_subject text, p_text text, p_html text)
-- telloya_enquiry_list_pending_mail_v1()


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


CREATE OR REPLACE FUNCTION public.telloya_operational_diagnostic_v1(
  p_environment text,
  p_event_type text,
  p_call_ref text,
  p_hash text,
  p_reason text
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT admin_private.telloya_operational_diagnostic_v1($1, $2, $3, $4, $5);
$fn$;

REVOKE ALL ON FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_operational_ingest_event_v1(p_event jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.telloya_operational_diagnostic_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_operational_diagnostic_v1(text, text, text, text, text) TO service_role;

ALTER TABLE admin_private.telloya_operational_event_diagnostics
  DROP CONSTRAINT telloya_operational_event_diagnostics_event_type_check;
ALTER TABLE admin_private.telloya_operational_event_diagnostics
  ADD CONSTRAINT telloya_operational_event_diagnostics_event_type_check
  CHECK (event_type IN (
    'call_started', 'call_ended', 'call_analyzed', 'call_inbound', 'unsupported', 'unparsed'
  ));

NOTIFY pgrst, 'reload schema';
