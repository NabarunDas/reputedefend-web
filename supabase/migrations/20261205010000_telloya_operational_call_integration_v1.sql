BEGIN;
-- TELLOYA-SETUP-05 — operational call integration after manual Retell/Twilio
-- configuration. Source-only. Do not apply this file to hosted DEV or
-- Production without independent owner verification. Do not edit or replay
-- applied migrations. This file does not create Retell agents, purchase
-- Twilio numbers, enable forwarding, open admission, or create Stripe charges.
-- Local tests may queue and mock-dispatch TELLOYA_ENQUIRY_CAPTURED. The
-- catalogue row stays DRAFT. Hosted dispatch stays closed until separate approval.

-- ---------------------------------------------------------------------------
-- 1. Lead projection extras (reuse telloya_voice_leads)
-- ---------------------------------------------------------------------------

ALTER TABLE public.telloya_voice_leads
  ADD COLUMN enquiry_kind text
    CHECK (enquiry_kind IS NULL OR enquiry_kind IN (
      'actionable_enquiry', 'information', 'incomplete', 'failed', 'unknown'
    )),
  ADD COLUMN follow_up_requested boolean,
  ADD COLUMN capture_complete boolean,
  ADD COLUMN captured_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN analysis_pending boolean NOT NULL DEFAULT false,
  ADD COLUMN call_scope text NOT NULL DEFAULT 'customer_phone'
    CHECK (call_scope IN ('customer_phone', 'admin_web_qa', 'controlled_telephone_test'));

-- captured_answers CHECK is added after the validator function exists.

-- ---------------------------------------------------------------------------
-- 2. Operational diagnostics (no caller content)
-- ---------------------------------------------------------------------------

CREATE TABLE admin_private.telloya_operational_event_diagnostics (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  event_type text NOT NULL CHECK (event_type IN (
    'call_started', 'call_ended', 'call_analyzed', 'call_inbound'
  )),
  provider_call_ref text NOT NULL CHECK (provider_call_ref ~ '^[A-Za-z0-9_-]{1,128}$'),
  body_sha256 text NOT NULL CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
  reason text NOT NULL CHECK (reason ~ '^[a-z0-9_]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT telloya_operational_event_diagnostics_once
    UNIQUE (environment, event_type, provider_call_ref, body_sha256)
);

CREATE INDEX telloya_operational_event_diagnostics_env_idx
  ON admin_private.telloya_operational_event_diagnostics (environment, created_at DESC);

ALTER TABLE admin_private.telloya_operational_event_diagnostics ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_operational_event_diagnostics FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_operational_event_diagnostics
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.telloya_enquiry_notification_intents (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  lead_id uuid NOT NULL UNIQUE REFERENCES public.telloya_voice_leads (id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions (id),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  recipient_email_hash text CHECK (recipient_email_hash IS NULL OR recipient_email_hash ~ '^[0-9a-f]{64}$'),
  communication_id uuid REFERENCES public.communications (id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN (
    'pending', 'queued', 'skipped_unverified', 'skipped_draft_template',
    'skipped_not_actionable', 'skipped_test', 'accepted', 'delivered', 'failed'
  )),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.telloya_enquiry_notification_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_enquiry_notification_intents FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_enquiry_notification_intents
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_operational_diagnostic_v1(
  p_environment text,
  p_event_type text,
  p_call_ref text,
  p_hash text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO admin_private.telloya_operational_event_diagnostics(
    environment, event_type, provider_call_ref, body_sha256, reason
  ) VALUES (
    p_environment, p_event_type, p_call_ref, p_hash, p_reason
  )
  ON CONFLICT (environment, event_type, provider_call_ref, body_sha256) DO NOTHING
  RETURNING id INTO v_id;
  RETURN pg_catalog.jsonb_build_object(
    'outcome', CASE WHEN v_id IS NULL THEN 'duplicate' ELSE 'recorded' END,
    'reason', p_reason
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_operational_diagnostic_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. SETUP-04 confirmation source for commercial preferences
-- ---------------------------------------------------------------------------

ALTER TABLE admin_private.commercial_location_preferences
  DROP CONSTRAINT commercial_location_preferences_confirmation_check;

ALTER TABLE admin_private.commercial_location_preferences
  ADD CONSTRAINT commercial_location_preferences_confirmation_check CHECK (
    (
      status = 'DRAFT'
      AND confirmation_source IS NULL
      AND communication_id IS NULL
      AND message_id IS NULL
      AND attestation IS NULL
      AND customer_confirmed_at IS NULL
    )
    OR (
      status = 'CONFIRMED'
      AND customer_confirmed_at IS NOT NULL
      AND attestation IS NOT NULL
      AND char_length(attestation) BETWEEN 20 AND 500
      AND (
        (
          confirmation_source = 'recorded_email'
          AND communication_id IS NOT NULL
          AND message_id IS NULL
        )
        OR (
          confirmation_source = 'recorded_message'
          AND message_id IS NOT NULL
          AND communication_id IS NULL
        )
        OR (
          confirmation_source = 'telephone'
          AND communication_id IS NULL
          AND message_id IS NULL
        )
        OR (
          confirmation_source = 'setup_preference_review'
          AND communication_id IS NULL
          AND message_id IS NULL
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Operational ingest from commercial number owners
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.telloya_operational_captured_answers_ok_v1(p_answers jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
DECLARE
  v_key text;
  v_value text;
  v_count integer := 0;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) IS DISTINCT FROM 'object' THEN
    RETURN false;
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(p_answers)
  LOOP
    v_count := v_count + 1;
    IF v_count > 8 OR v_key !~ '^[a-z][a-z0-9_]{0,47}$' THEN
      RETURN false;
    END IF;
    IF jsonb_typeof(p_answers -> v_key) IS DISTINCT FROM 'string' THEN
      RETURN false;
    END IF;
    v_value := p_answers ->> v_key;
    IF char_length(v_value) < 1 OR char_length(v_value) > 280 THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_operational_captured_answers_ok_v1(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.telloya_approved_extraction_fields (
  location_id uuid NOT NULL REFERENCES public.locations (id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions (id) ON DELETE CASCADE,
  field_key text NOT NULL CHECK (field_key ~ '^[a-z][a-z0-9_]{0,47}$'),
  field_label text NOT NULL CHECK (char_length(field_label) BETWEEN 3 AND 80),
  PRIMARY KEY (location_id, field_key)
);

ALTER TABLE admin_private.telloya_approved_extraction_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_approved_extraction_fields FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_approved_extraction_fields
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.telloya_enquiry_notification_test_recipients (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  environment text NOT NULL CHECK (environment = 'dev'),
  email_normalized text NOT NULL CHECK (email_normalized ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  enabled boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT telloya_enquiry_notification_test_recipients_email_unique UNIQUE (email_normalized)
);

ALTER TABLE admin_private.telloya_enquiry_notification_test_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_enquiry_notification_test_recipients FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_enquiry_notification_test_recipients
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_enquiry_detail_slug_v1(p_label text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
DECLARE
  v_slug text;
BEGIN
  IF p_label IS NULL THEN
    RETURN NULL;
  END IF;
  v_slug := lower(btrim(p_label));
  v_slug := regexp_replace(v_slug, '[^a-z0-9]+', '_', 'g');
  v_slug := regexp_replace(v_slug, '^_+|_+$', '', 'g');
  v_slug := left(v_slug, 48);
  IF v_slug !~ '^[a-z][a-z0-9_]{0,47}$' THEN
    RETURN NULL;
  END IF;
  RETURN v_slug;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_enquiry_detail_slug_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_extraction_label_is_standard_v1(p_label text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT lower(btrim(p_label)) IN (
    'caller name',
    'telephone number',
    'callback number',
    'reason for calling',
    'preferred callback time',
    'job location',
    'summary'
  );
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_extraction_label_is_standard_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_sync_extraction_fields_v1(
  p_location uuid,
  p_subscription uuid,
  p_labels jsonb
)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_label text;
  v_key text;
BEGIN
  DELETE FROM admin_private.telloya_approved_extraction_fields
  WHERE location_id = p_location AND subscription_id = p_subscription;
  IF p_labels IS NULL OR jsonb_typeof(p_labels) IS DISTINCT FROM 'array' THEN
    RETURN;
  END IF;
  FOR v_label IN SELECT jsonb_array_elements_text(p_labels)
  LOOP
    IF admin_private.telloya_extraction_label_is_standard_v1(v_label) THEN
      CONTINUE;
    END IF;
    v_key := admin_private.telloya_enquiry_detail_slug_v1(v_label);
    IF v_key IS NULL THEN
      CONTINUE;
    END IF;
    INSERT INTO admin_private.telloya_approved_extraction_fields (
      location_id, subscription_id, field_key, field_label
    ) VALUES (
      p_location, p_subscription, v_key, v_label
    )
    ON CONFLICT (location_id, field_key) DO UPDATE
      SET field_label = EXCLUDED.field_label, subscription_id = EXCLUDED.subscription_id;
  END LOOP;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_sync_extraction_fields_v1(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_filter_captured_answers_v1(
  p_location uuid,
  p_subscription uuid,
  p_answers jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  v_key text;
  v_out jsonb := '{}'::jsonb;
  v_count integer := 0;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) IS DISTINCT FROM 'object' THEN
    RETURN '{}'::jsonb;
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(p_answers)
  LOOP
    IF EXISTS (
      SELECT 1
      FROM admin_private.telloya_approved_extraction_fields field
      WHERE field.location_id = p_location
        AND field.subscription_id = p_subscription
        AND field.field_key = v_key
    ) AND jsonb_typeof(p_answers -> v_key) = 'string'
      AND char_length(p_answers ->> v_key) BETWEEN 1 AND 280
    THEN
      v_out := v_out || jsonb_build_object(v_key, p_answers ->> v_key);
      v_count := v_count + 1;
      IF v_count >= 8 THEN
        EXIT;
      END IF;
    END IF;
  END LOOP;
  RETURN v_out;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_filter_captured_answers_v1(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_operational_resolved_scope_v1(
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
BEGIN
  -- Web QA has no destination number. Caller-supplied callScope is ignored.
  IF p_to_number IS NULL OR btrim(p_to_number) = '' THEN
    RETURN 'admin_web_qa';
  END IF;
  -- Authoritative telephone-test identity is the append-only binding for this
  -- provider call id. The intent must match the number owner's environment,
  -- customer, subscription, location and agent. An open test window alone
  -- does not classify an unbound call.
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
  -- Persist the first durable classification for this provider call id.
  -- Later events, including after the test window expires, keep it.
  IF p_existing_scope IN ('controlled_telephone_test', 'admin_web_qa', 'customer_phone') THEN
    RETURN p_existing_scope;
  END IF;
  RETURN 'customer_phone';
END;
$fn$;

COMMENT ON FUNCTION admin_private.telloya_operational_resolved_scope_v1(text, text, text, text, uuid, uuid, uuid, text) IS
  'Resolves call_scope from the destination number, a matching commercial_agent_test_bindings row, or the already-persisted lead classification. Open test windows do not classify unbound calls.';

REVOKE ALL ON FUNCTION admin_private.telloya_operational_resolved_scope_v1(text, text, text, text, uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_lead_pii_locked_v1(p_lead public.telloya_voice_leads)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT p_lead.summary IS NOT DISTINCT FROM 'redacted'
    OR p_lead.created_at < pg_catalog.now() - interval '90 days';
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_lead_pii_locked_v1(public.telloya_voice_leads)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_operational_reconcile_missing_analysis_v1()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_marked integer := 0;
BEGIN
  INSERT INTO admin_private.telloya_operational_event_diagnostics (
    environment, event_type, provider_call_ref, body_sha256, reason
  )
  SELECT pending.environment, pending.event_type, pending.provider_call_ref, pending.body_sha256, pending.reason
  FROM (
    SELECT
      lead.environment,
      'call_analyzed'::text AS event_type,
      lead.provider_call_ref,
      repeat('0', 64) AS body_sha256,
      'missing_analysis'::text AS reason
    FROM public.telloya_voice_leads lead
    WHERE lead.analysis_pending
      AND lead.finalised = false
      AND lead.summary = 'Awaiting analysis.'
      AND lead.updated_at < pg_catalog.now() - interval '15 minutes'
      AND lead.call_scope = 'customer_phone'
    ORDER BY lead.updated_at
    LIMIT 50
  ) AS pending
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_marked = ROW_COUNT;
  IF v_marked = 0 THEN
    SELECT count(*)::integer INTO v_marked
    FROM admin_private.telloya_operational_event_diagnostics d
    JOIN public.telloya_voice_leads lead
      ON lead.environment = d.environment
     AND lead.provider_call_ref = d.provider_call_ref
    WHERE d.reason = 'missing_analysis'
      AND lead.analysis_pending
      AND lead.finalised = false
      AND lead.summary = 'Awaiting analysis.'
      AND lead.call_scope = 'customer_phone';
  END IF;
  RETURN jsonb_build_object('status', 'ready', 'marked', v_marked);
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_operational_reconcile_missing_analysis_v1()
  FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.telloya_voice_leads
  DROP CONSTRAINT IF EXISTS telloya_voice_leads_captured_answers_object;
ALTER TABLE public.telloya_voice_leads
  ADD CONSTRAINT telloya_voice_leads_captured_answers_object CHECK (
    admin_private.telloya_operational_captured_answers_ok_v1(captured_answers)
  );

CREATE FUNCTION admin_private.telloya_operational_ingest_event_v1(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_environment text;
  v_event text;
  v_call_id text;
  v_hash text;
  v_to_number text;
  v_agent_id text;
  v_scope text;
  v_reason text;
  v_duration integer;
  v_provider_error boolean;
  v_caller_name text;
  v_callback text;
  v_service text;
  v_place text;
  v_window text;
  v_summary text;
  v_incomplete boolean;
  v_status text;
  v_finalised boolean;
  v_finalised_by text;
  v_kind text;
  v_follow boolean;
  v_complete boolean;
  v_answers jsonb;
  v_pending boolean;
  v_created timestamptz;
  v_ended timestamptz;
  v_quality text;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_owner_count integer;
  v_receipt public.telloya_voice_event_receipts;
  v_lead public.telloya_voice_leads;
  v_usage jsonb;
  v_notify text;
  v_key text;
  v_intent admin_private.telloya_enquiry_notification_intents%ROWTYPE;
  v_template_status text;
  v_email text;
  v_email_hash text;
BEGIN
  IF p_event IS NULL OR jsonb_typeof(p_event) <> 'object' OR octet_length(p_event::text) > 16000 THEN
    RETURN jsonb_build_object('outcome', 'rejected');
  END IF;

  v_environment := p_event ->> 'environment';
  v_event := p_event ->> 'event';
  v_call_id := p_event ->> 'callId';
  v_hash := p_event ->> 'bodySha256';
  v_to_number := NULLIF(p_event ->> 'toNumber', '');
  v_agent_id := p_event ->> 'agentId';
  IF v_environment NOT IN ('dev', 'production')
    OR v_event NOT IN ('call_started', 'call_ended', 'call_analyzed')
    OR v_call_id IS NULL
    OR v_call_id !~ '^[A-Za-z0-9_-]{1,128}$'
    OR v_hash IS NULL
    OR v_hash !~ '^[0-9a-f]{64}$'
    OR v_agent_id IS NULL
    OR v_agent_id !~ '^[A-Za-z0-9_-]{8,128}$'
    OR (v_to_number IS NOT NULL AND v_to_number !~ '^\+[1-9][0-9]{7,14}$')
  THEN
    RETURN jsonb_build_object('outcome', 'rejected');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('telloya-ops:' || v_environment || ':' || v_call_id)::bigint);

  SELECT * INTO v_receipt
  FROM public.telloya_voice_event_receipts
  WHERE environment = v_environment AND event_type = v_event AND provider_call_ref = v_call_id
  FOR UPDATE;
  IF v_receipt.id IS NOT NULL AND v_receipt.body_sha256 = v_hash THEN
    SELECT * INTO v_lead
    FROM public.telloya_voice_leads
    WHERE environment = v_environment AND provider_call_ref = v_call_id;
    SELECT * INTO v_intent
    FROM admin_private.telloya_enquiry_notification_intents
    WHERE lead_id = v_lead.id;
    PERFORM admin_private.telloya_operational_reconcile_missing_analysis_v1();
    RETURN jsonb_build_object(
      'outcome', 'duplicate',
      'leadId', v_lead.id,
      'communicationId', v_intent.communication_id,
      'notificationStatus', v_intent.status,
      'callScope', v_lead.call_scope
    );
  END IF;
  IF v_receipt.id IS NOT NULL THEN
    UPDATE public.telloya_voice_event_receipts
      SET conflict_hashes = conflict_hashes || ARRAY[v_hash]::text[],
          processing_status = 'conflict',
          updated_at = now()
      WHERE id = v_receipt.id
        AND NOT (v_hash = ANY(conflict_hashes));
    PERFORM admin_private.telloya_operational_diagnostic_v1(
      v_environment, v_event, v_call_id, v_hash, 'conflict_hash'
    );
    RETURN jsonb_build_object('outcome', 'conflict');
  END IF;

  IF v_to_number IS NULL THEN
    SELECT count(*)::integer INTO v_owner_count
    FROM admin_private.commercial_provider_number_owners
    WHERE environment = v_environment AND agent_ref = v_agent_id;
    IF v_owner_count = 1 THEN
      SELECT * INTO v_owner
      FROM admin_private.commercial_provider_number_owners
      WHERE environment = v_environment AND agent_ref = v_agent_id;
    END IF;
  ELSE
    SELECT count(*)::integer INTO v_owner_count
    FROM admin_private.commercial_provider_number_owners
    WHERE environment = v_environment
      AND e164 = v_to_number
      AND agent_ref = v_agent_id;
    IF v_owner_count = 1 THEN
      SELECT * INTO v_owner
      FROM admin_private.commercial_provider_number_owners
      WHERE environment = v_environment
        AND e164 = v_to_number
        AND agent_ref = v_agent_id;
    END IF;
  END IF;

  IF v_owner_count IS DISTINCT FROM 1 THEN
    INSERT INTO public.telloya_voice_event_receipts (
      environment, provider_call_ref, event_type, body_sha256, processing_status
    ) VALUES (
      v_environment, v_call_id, v_event, v_hash, 'ignored_tenant'
    );
    PERFORM admin_private.telloya_operational_diagnostic_v1(
      v_environment, v_event, v_call_id, v_hash, 'unknown_binding'
    );
    RETURN jsonb_build_object('outcome', 'unknown_binding');
  END IF;

  SELECT * INTO v_lead
  FROM public.telloya_voice_leads
  WHERE environment = v_environment AND provider_call_ref = v_call_id
  FOR UPDATE;
  IF v_lead.id IS NOT NULL AND (
    v_lead.business_id IS DISTINCT FROM v_owner.business_id
    OR v_lead.location_id IS DISTINCT FROM v_owner.location_id
  ) THEN
    INSERT INTO public.telloya_voice_event_receipts (
      environment, provider_call_ref, event_type, body_sha256, processing_status
    ) VALUES (
      v_environment, v_call_id, v_event, v_hash, 'ignored_tenant'
    );
    PERFORM admin_private.telloya_operational_diagnostic_v1(
      v_environment, v_event, v_call_id, v_hash, 'binding_mismatch'
    );
    RETURN jsonb_build_object('outcome', 'unknown_binding');
  END IF;

  v_scope := admin_private.telloya_operational_resolved_scope_v1(
    v_environment,
    v_call_id,
    v_to_number,
    v_agent_id,
    v_owner.location_id,
    v_owner.subscription_id,
    v_owner.customer_id,
    v_lead.call_scope
  );
  IF v_scope IS DISTINCT FROM 'admin_web_qa'
     AND v_scope IS DISTINCT FROM 'controlled_telephone_test'
     AND v_scope IS DISTINCT FROM 'customer_phone'
  THEN
    INSERT INTO public.telloya_voice_event_receipts (
      environment, provider_call_ref, event_type, body_sha256, processing_status
    ) VALUES (
      v_environment, v_call_id, v_event, v_hash, 'ignored_tenant'
    );
    PERFORM admin_private.telloya_operational_diagnostic_v1(
      v_environment, v_event, v_call_id, v_hash, 'binding_mismatch'
    );
    RETURN jsonb_build_object('outcome', 'unknown_binding');
  END IF;

  v_created := COALESCE((p_event ->> 'createdAt')::timestamptz, now());
  v_pending := COALESCE((p_event ->> 'analysisPending')::boolean, v_event IS DISTINCT FROM 'call_analyzed');
  v_summary := COALESCE(NULLIF(p_event ->> 'summary', ''), CASE
    WHEN v_event = 'call_started' THEN 'Call in progress.'
    WHEN v_event = 'call_ended' THEN 'Awaiting analysis.'
    ELSE 'No caller details were collected.'
  END);
  IF char_length(v_summary) > 600 THEN
    v_summary := left(v_summary, 600);
  END IF;

  IF v_event = 'call_started' THEN
    IF v_lead.id IS NULL THEN
      INSERT INTO public.telloya_voice_leads (
        environment, business_id, location_id, provider_call_ref,
        summary, incomplete, call_status, finalised, finalised_by,
        provider_error, created_at, analysis_pending, call_scope
      ) VALUES (
        v_environment, v_owner.business_id, v_owner.location_id, v_call_id,
        v_summary, true, 'incomplete', false, NULL,
        false, v_created, true, v_scope
      )
      RETURNING * INTO v_lead;
    END IF;
  ELSE
    v_reason := NULLIF(p_event ->> 'disconnectionReason', '');
    IF v_reason IS NOT NULL AND v_reason !~ '^[a-z0-9_]{1,64}$' THEN
      RETURN jsonb_build_object('outcome', 'rejected');
    END IF;
    IF p_event ? 'durationSeconds' AND jsonb_typeof(p_event -> 'durationSeconds') IS DISTINCT FROM 'null' THEN
      IF (p_event ->> 'durationSeconds') !~ '^[0-9]+$' THEN
        RETURN jsonb_build_object('outcome', 'rejected');
      END IF;
      v_duration := (p_event ->> 'durationSeconds')::integer;
    END IF;
    v_provider_error := COALESCE((p_event ->> 'providerError')::boolean, false);
    v_caller_name := NULLIF(p_event ->> 'callerName', '');
    v_callback := NULLIF(p_event ->> 'callbackNumber', '');
    v_service := NULLIF(p_event ->> 'serviceRequested', '');
    v_place := NULLIF(p_event ->> 'jobLocation', '');
    v_window := NULLIF(p_event ->> 'callbackWindow', '');
    v_incomplete := COALESCE((p_event ->> 'incomplete')::boolean, true);
    v_status := COALESCE(NULLIF(p_event ->> 'callStatus', ''), 'incomplete');
    v_finalised := COALESCE((p_event ->> 'finalised')::boolean, v_event = 'call_analyzed');
    v_finalised_by := NULLIF(p_event ->> 'finalisedBy', '');
    v_kind := NULLIF(p_event ->> 'enquiryKind', '');
    IF p_event ? 'followUpRequested' AND jsonb_typeof(p_event -> 'followUpRequested') IS DISTINCT FROM 'null' THEN
      v_follow := (p_event ->> 'followUpRequested')::boolean;
    END IF;
    IF p_event ? 'captureComplete' AND jsonb_typeof(p_event -> 'captureComplete') IS DISTINCT FROM 'null' THEN
      v_complete := (p_event ->> 'captureComplete')::boolean;
    END IF;
    v_answers := admin_private.telloya_filter_captured_answers_v1(
      v_owner.location_id,
      v_owner.subscription_id,
      COALESCE(p_event -> 'capturedAnswers', '{}'::jsonb)
    );
    IF v_callback IS NOT NULL AND v_callback !~ '^\+[1-9][0-9]{7,14}$' THEN
      v_callback := NULL;
    END IF;
    IF v_lead.id IS NOT NULL AND admin_private.telloya_lead_pii_locked_v1(v_lead) THEN
      v_caller_name := NULL;
      v_callback := NULL;
      v_service := NULL;
      v_place := NULL;
      v_window := NULL;
      v_answers := '{}'::jsonb;
      v_kind := NULL;
      v_follow := NULL;
      v_complete := NULL;
      v_summary := v_lead.summary;
    END IF;
    IF v_lead.id IS NULL AND v_created < pg_catalog.now() - interval '90 days' THEN
      v_caller_name := NULL;
      v_callback := NULL;
      v_service := NULL;
      v_place := NULL;
      v_window := NULL;
      v_answers := '{}'::jsonb;
      v_summary := 'redacted';
    END IF;
    IF v_status NOT IN ('completed', 'incomplete', 'failed', 'rejected')
      OR (v_kind IS NOT NULL AND v_kind NOT IN (
        'actionable_enquiry', 'information', 'incomplete', 'failed', 'unknown'
      ))
      OR NOT admin_private.telloya_operational_captured_answers_ok_v1(v_answers)
      OR (v_finalised AND v_finalised_by IS DISTINCT FROM 'analysis' AND v_finalised_by IS DISTINCT FROM 'fallback')
      OR (NOT v_finalised AND v_finalised_by IS NOT NULL)
    THEN
      RETURN jsonb_build_object('outcome', 'rejected');
    END IF;
    IF v_lead.id IS NULL THEN
      INSERT INTO public.telloya_voice_leads (
        environment, business_id, location_id, provider_call_ref,
        callback_number, caller_name, service_requested, job_location, callback_window,
        summary, incomplete, call_status, finalised, finalised_by,
        duration_seconds, disconnection_reason, provider_error, created_at,
        enquiry_kind, follow_up_requested, capture_complete, captured_answers,
        analysis_pending, call_scope
      ) VALUES (
        v_environment, v_owner.business_id, v_owner.location_id, v_call_id,
        v_callback, v_caller_name, v_service, v_place, v_window,
        v_summary, v_incomplete, v_status, v_finalised, v_finalised_by,
        v_duration, v_reason, v_provider_error, v_created,
        v_kind, v_follow, v_complete, v_answers,
        v_pending, v_scope
      )
      RETURNING * INTO v_lead;
    ELSIF v_lead.finalised AND v_event = 'call_ended' THEN
      UPDATE public.telloya_voice_leads
        SET duration_seconds = COALESCE(duration_seconds, v_duration),
            disconnection_reason = COALESCE(disconnection_reason, v_reason),
            provider_error = provider_error OR v_provider_error,
            updated_at = now()
        WHERE id = v_lead.id
        RETURNING * INTO v_lead;
    ELSIF admin_private.telloya_lead_pii_locked_v1(v_lead) THEN
      UPDATE public.telloya_voice_leads
        SET duration_seconds = COALESCE(duration_seconds, v_duration),
            disconnection_reason = COALESCE(disconnection_reason, v_reason),
            provider_error = provider_error OR v_provider_error,
            analysis_pending = CASE WHEN v_event = 'call_analyzed' THEN false ELSE analysis_pending END,
            finalised = CASE WHEN v_event = 'call_analyzed' THEN true ELSE finalised END,
            finalised_by = CASE WHEN v_event = 'call_analyzed' THEN 'analysis' ELSE finalised_by END,
            updated_at = now()
        WHERE id = v_lead.id
        RETURNING * INTO v_lead;
    ELSE
      UPDATE public.telloya_voice_leads
        SET callback_number = COALESCE(v_callback, callback_number),
            caller_name = COALESCE(v_caller_name, caller_name),
            service_requested = COALESCE(v_service, service_requested),
            job_location = COALESCE(v_place, job_location),
            callback_window = COALESCE(v_window, callback_window),
            summary = v_summary,
            incomplete = v_incomplete,
            call_status = v_status,
            finalised = v_finalised,
            finalised_by = v_finalised_by,
            duration_seconds = COALESCE(duration_seconds, v_duration),
            disconnection_reason = COALESCE(disconnection_reason, v_reason),
            provider_error = provider_error OR v_provider_error,
            enquiry_kind = COALESCE(v_kind, enquiry_kind),
            follow_up_requested = COALESCE(v_follow, follow_up_requested),
            capture_complete = COALESCE(v_complete, capture_complete),
            captured_answers = CASE WHEN v_answers = '{}'::jsonb THEN captured_answers ELSE v_answers END,
            analysis_pending = v_pending,
            call_scope = v_scope,
            updated_at = now()
        WHERE id = v_lead.id
        RETURNING * INTO v_lead;
    END IF;
  END IF;

  v_quality := CASE
    WHEN v_event <> 'call_ended' THEN 'missing'
    WHEN v_duration IS NULL THEN 'missing'
    ELSE 'confirmed'
  END;
  IF p_event ? 'endedAt' AND NULLIF(p_event ->> 'endedAt', '') IS NOT NULL THEN
    v_ended := (p_event ->> 'endedAt')::timestamptz;
  END IF;

  -- Do not send includedMinutes/overage* keys. A present JSON null is still
  -- `?`-true and commercial_usage_load_acceptance_v1 treats it as a mismatch.
  v_usage := admin_private.commercial_usage_apply_event_v1(jsonb_build_object(
    'environment', v_environment,
    'eventType', v_event,
    'providerCallRef', v_call_id,
    'callScope', CASE WHEN v_scope = 'customer_phone' THEN 'customer_phone' ELSE 'admin_web_qa' END,
    'subscriptionId', CASE WHEN v_scope = 'customer_phone' THEN v_owner.subscription_id END,
    'businessId', CASE WHEN v_scope = 'customer_phone' THEN v_owner.business_id END,
    'locationId', CASE WHEN v_scope = 'customer_phone' THEN v_owner.location_id END,
    'endedAt', v_ended,
    'durationSeconds', CASE WHEN v_event = 'call_ended' THEN v_duration END,
    'durationQuality', v_quality,
    'bodySha256', v_hash
  ));
  IF COALESCE(v_usage ->> 'status', '') NOT IN ('accepted', 'replay') THEN
    PERFORM admin_private.telloya_operational_diagnostic_v1(
      v_environment, v_event, v_call_id, v_hash, 'usage_' || COALESCE(v_usage ->> 'status', 'rejected')
    );
  END IF;

  IF v_event = 'call_analyzed' THEN
    IF v_scope = 'admin_web_qa' THEN
      v_notify := 'skipped_test';
    ELSIF v_scope = 'controlled_telephone_test' THEN
      v_notify := CASE WHEN v_environment = 'dev' THEN 'pending' ELSE 'skipped_test' END;
    ELSIF v_scope = 'customer_phone' THEN
      v_notify := CASE
        WHEN v_lead.enquiry_kind IS DISTINCT FROM 'actionable_enquiry' THEN 'skipped_not_actionable'
        ELSE 'pending'
      END;
    ELSE
      v_notify := 'skipped_not_actionable';
    END IF;

    INSERT INTO admin_private.telloya_enquiry_notification_intents (
      lead_id, subscription_id, environment, status
    ) VALUES (
      v_lead.id, v_owner.subscription_id, v_environment, COALESCE(v_notify, 'skipped_not_actionable')
    )
    ON CONFLICT (lead_id) DO NOTHING;
    SELECT * INTO v_intent
    FROM admin_private.telloya_enquiry_notification_intents
    WHERE lead_id = v_lead.id;

    v_key := 'lead_' || v_lead.environment || '_' || v_lead.location_id::text || '_' || v_lead.provider_call_ref || '-business';
    INSERT INTO public.telloya_voice_notification_outbox (lead_id, idempotency_key, delivery_status)
    VALUES (
      v_lead.id,
      v_key,
      CASE WHEN v_notify LIKE 'skipped_%' THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (lead_id) DO NOTHING;

    IF v_intent.status = 'pending' THEN
      SELECT status INTO v_template_status
      FROM admin_private.communication_templates
      WHERE template_key = 'TELLOYA_ENQUIRY_CAPTURED' AND version = 1;
      IF v_scope = 'controlled_telephone_test' THEN
        SELECT email_normalized INTO v_email
        FROM admin_private.telloya_enquiry_notification_test_recipients
        WHERE environment = 'dev' AND enabled IS TRUE
        ORDER BY email_normalized
        LIMIT 1;
      ELSE
        SELECT answers #>> '{notifications,primaryRecipientEmail}' INTO v_email
        FROM admin_private.commercial_setup_preference_reviews
        WHERE subscription_id = v_owner.subscription_id AND status = 'confirmed';
        IF v_email IS NOT NULL AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_setup_preference_reviews review
          WHERE review.subscription_id = v_owner.subscription_id
            AND review.status = 'confirmed'
            AND jsonb_typeof(review.answers #> '{notifications,deliveryMethods}') = 'array'
            AND NOT EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(review.answers #> '{notifications,deliveryMethods}') method
              WHERE method = 'email'
            )
        ) THEN
          v_email := NULL;
          UPDATE admin_private.telloya_enquiry_notification_intents
            SET status = 'skipped_not_actionable',
                updated_at = pg_catalog.now()
            WHERE id = v_intent.id
            RETURNING * INTO v_intent;
        END IF;
      END IF;
      IF v_email IS NOT NULL THEN
        v_email := admin_private.normalize_email_v1(v_email);
        v_email_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');
      END IF;
      IF v_intent.status = 'pending' AND v_template_status IS DISTINCT FROM 'APPROVED' THEN
        UPDATE admin_private.telloya_enquiry_notification_intents
          SET status = 'skipped_draft_template',
              recipient_email_hash = v_email_hash,
              updated_at = pg_catalog.now()
          WHERE id = v_intent.id
          RETURNING * INTO v_intent;
      ELSIF v_intent.status = 'pending' AND v_scope = 'controlled_telephone_test' THEN
        IF v_email IS NULL THEN
          UPDATE admin_private.telloya_enquiry_notification_intents
            SET status = 'skipped_unverified',
                updated_at = pg_catalog.now()
            WHERE id = v_intent.id
            RETURNING * INTO v_intent;
        ELSE
          UPDATE admin_private.telloya_enquiry_notification_intents
            SET recipient_email_hash = v_email_hash,
                updated_at = pg_catalog.now()
            WHERE id = v_intent.id
            RETURNING * INTO v_intent;
        END IF;
      ELSIF v_intent.status = 'pending' THEN
        IF v_email IS NULL OR NOT EXISTS (
          SELECT 1 FROM public.customer_contact_verifications ver
          WHERE ver.customer_id = v_owner.customer_id
            AND ver.channel = 'email'
            AND admin_private.normalize_email_v1(ver.verified_value) = v_email
        ) OR (
          v_environment = 'dev'
          AND admin_private.telloya_offer_mail_test_recipient_permitted_v1(v_owner.customer_id, v_email)
            IS DISTINCT FROM true
        ) THEN
          UPDATE admin_private.telloya_enquiry_notification_intents
            SET status = 'skipped_unverified',
                recipient_email_hash = v_email_hash,
                updated_at = pg_catalog.now()
            WHERE id = v_intent.id
            RETURNING * INTO v_intent;
        ELSE
          UPDATE admin_private.telloya_enquiry_notification_intents
            SET recipient_email_hash = v_email_hash,
                updated_at = pg_catalog.now()
            WHERE id = v_intent.id
            RETURNING * INTO v_intent;
        END IF;
      END IF;
    END IF;
  END IF;

  PERFORM admin_private.telloya_operational_reconcile_missing_analysis_v1();

  -- Bounded delayed-analysis mark: ended calls still pending after 15 minutes.
  INSERT INTO public.telloya_voice_event_receipts (
    environment, provider_call_ref, event_type, body_sha256, processing_status
  ) VALUES (
    v_environment, v_call_id, v_event, v_hash, 'accepted'
  );

  RETURN jsonb_build_object(
    'outcome', 'accepted',
    'leadId', v_lead.id,
    'usageStatus', v_usage ->> 'status',
    'communicationId', v_intent.communication_id,
    'notificationStatus', COALESCE(v_intent.status, 'none'),
    'callScope', v_scope,
    'analysisPending', v_lead.analysis_pending
  );
EXCEPTION
  WHEN unique_violation THEN
    PERFORM admin_private.telloya_operational_reconcile_missing_analysis_v1();
    SELECT * INTO v_lead
    FROM public.telloya_voice_leads
    WHERE environment = v_environment AND provider_call_ref = v_call_id;
    SELECT * INTO v_intent
    FROM admin_private.telloya_enquiry_notification_intents
    WHERE lead_id = v_lead.id;
    RETURN jsonb_build_object(
      'outcome', 'duplicate',
      'leadId', v_lead.id,
      'communicationId', v_intent.communication_id,
      'notificationStatus', v_intent.status,
      'callScope', v_lead.call_scope
    );
  WHEN invalid_datetime_format OR invalid_text_representation OR numeric_value_out_of_range THEN
    RETURN jsonb_build_object('outcome', 'rejected');
END;
$fn$;

CREATE FUNCTION public.telloya_operational_ingest_event_v1(jsonb)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT admin_private.telloya_operational_ingest_event_v1($1);
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_operational_ingest_event_v1(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.telloya_operational_ingest_event_v1(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telloya_operational_ingest_event_v1(jsonb) TO service_role;

CREATE FUNCTION public.telloya_operational_diagnostic_v1(text, text, text, text, text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT admin_private.telloya_operational_diagnostic_v1($1, $2, $3, $4, $5);
$fn$;
REVOKE ALL ON FUNCTION public.telloya_operational_diagnostic_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telloya_operational_diagnostic_v1(text, text, text, text, text)
  TO service_role;


CREATE UNIQUE INDEX telloya_enquiry_notification_intents_communication_uidx
  ON admin_private.telloya_enquiry_notification_intents (communication_id)
  WHERE communication_id IS NOT NULL;

CREATE FUNCTION public.telloya_operational_reconcile_missing_analysis_v1()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT admin_private.telloya_operational_reconcile_missing_analysis_v1();
$fn$;
REVOKE ALL ON FUNCTION public.telloya_operational_reconcile_missing_analysis_v1()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telloya_operational_reconcile_missing_analysis_v1()
  TO service_role;

CREATE FUNCTION admin_private.telloya_enquiry_list_pending_mail_v1()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  v_leads jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'leadId', pending.lead_id,
    'environment', pending.environment
  ) ORDER BY pending.updated_at, pending.lead_id), '[]'::jsonb)
    INTO v_leads
  FROM (
    SELECT intent.lead_id, intent.environment, intent.updated_at
    FROM admin_private.telloya_enquiry_notification_intents intent
    WHERE intent.status = 'pending'
      AND intent.communication_id IS NULL
    ORDER BY intent.updated_at ASC, intent.lead_id ASC
    LIMIT 20
  ) pending;
  RETURN jsonb_build_object('status', 'ready', 'leads', v_leads);
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_enquiry_list_pending_mail_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.telloya_enquiry_list_pending_mail_v1()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT admin_private.telloya_enquiry_list_pending_mail_v1();
$fn$;
REVOKE ALL ON FUNCTION public.telloya_enquiry_list_pending_mail_v1()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telloya_enquiry_list_pending_mail_v1()
  TO service_role;

CREATE FUNCTION admin_private.telloya_enquiry_mail_provider_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  v_comm public.communications;
  v_intent admin_private.telloya_enquiry_notification_intents%ROWTYPE;
  v_lead public.telloya_voice_leads;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_email text;
  v_template_status text;
BEGIN
  IF p_communication IS NULL THEN
    RETURN 'invalid';
  END IF;
  SELECT * INTO v_comm FROM public.communications WHERE id = p_communication;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_comm.template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED' THEN
    RETURN 'not_send_email';
  END IF;
  IF v_comm.case_id IS NOT NULL OR v_comm.commercial_subscription_id IS NULL THEN
    RETURN 'structure';
  END IF;
  SELECT * INTO v_intent
  FROM admin_private.telloya_enquiry_notification_intents
  WHERE communication_id = v_comm.id;
  IF NOT FOUND OR v_intent.subscription_id IS DISTINCT FROM v_comm.commercial_subscription_id THEN
    RETURN 'recipient_mismatch';
  END IF;
  SELECT * INTO v_lead FROM public.telloya_voice_leads WHERE id = v_intent.lead_id;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO v_owner
  FROM admin_private.commercial_provider_number_owners
  WHERE subscription_id = v_intent.subscription_id
    AND location_id = v_lead.location_id
    AND environment = v_lead.environment
  LIMIT 1;
  IF NOT FOUND
     OR v_owner.customer_id IS DISTINCT FROM v_comm.customer_id
     OR v_owner.business_id IS DISTINCT FROM v_comm.business_id
  THEN
    RETURN 'recipient_mismatch';
  END IF;
  SELECT status INTO v_template_status
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_ENQUIRY_CAPTURED'
    AND version = v_comm.template_version;
  IF v_template_status IS DISTINCT FROM 'APPROVED' THEN
    RETURN 'template';
  END IF;
  v_email := admin_private.normalize_email_v1(v_comm.recipient);
  IF v_lead.call_scope = 'controlled_telephone_test' THEN
    IF v_lead.environment IS DISTINCT FROM 'dev'
      OR NOT EXISTS (
        SELECT 1
        FROM admin_private.telloya_enquiry_notification_test_recipients allowed
        WHERE allowed.enabled IS TRUE
          AND allowed.email_normalized = v_email
      )
    THEN
      RETURN 'test_recipient_not_allowed';
    END IF;
    RETURN NULL;
  END IF;
  IF v_lead.call_scope IS DISTINCT FROM 'customer_phone' THEN
    RETURN 'skipped_test';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_contact_verifications ver
    WHERE ver.customer_id = v_owner.customer_id
      AND ver.channel = 'email'
      AND admin_private.normalize_email_v1(ver.verified_value) = v_email
  ) THEN
    RETURN 'recipient_unverified';
  END IF;
  IF v_lead.environment = 'dev'
    AND admin_private.telloya_offer_mail_test_recipient_permitted_v1(v_owner.customer_id, v_email)
      IS DISTINCT FROM true
  THEN
    RETURN 'test_recipient_not_allowed';
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION admin_private.telloya_enquiry_mail_provider_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.telloya_enquiry_mail_context_v1(p_lead uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_lead public.telloya_voice_leads;
  v_intent admin_private.telloya_enquiry_notification_intents%ROWTYPE;
  v_business text;
  v_location text;
  v_selector text;
  v_answers jsonb;
BEGIN
  IF p_lead IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_lead FROM public.telloya_voice_leads WHERE id = p_lead;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  SELECT * INTO v_intent
  FROM admin_private.telloya_enquiry_notification_intents
  WHERE lead_id = v_lead.id;
  IF NOT FOUND OR v_intent.status IS DISTINCT FROM 'pending' THEN
    RETURN jsonb_build_object(
      'status', COALESCE(v_intent.status, 'missing'),
      'communicationId', v_intent.communication_id
    );
  END IF;
  SELECT bus.display_name, COALESCE(NULLIF(loc.location_name, ''), 'Location')
    INTO v_business, v_location
  FROM public.businesses bus
  JOIN public.locations loc ON loc.business_id = bus.id
  WHERE loc.id = v_lead.location_id AND bus.id = v_lead.business_id;
  v_selector := admin_private.customer_portal_telloya_enquiry_selector_v1(v_lead.id);
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'key', ans.key,
    'label', COALESCE(field.field_label, ans.key),
    'value', ans.value
  ) ORDER BY ans.key), '[]'::jsonb)
    INTO v_answers
  FROM jsonb_each_text(COALESCE(v_lead.captured_answers, '{}'::jsonb)) AS ans(key, value)
  LEFT JOIN admin_private.telloya_approved_extraction_fields field
    ON field.location_id = v_lead.location_id
   AND field.field_key = ans.key;
  RETURN jsonb_build_object(
    'status', 'ready',
    'leadId', v_lead.id,
    'businessName', v_business,
    'locationName', v_location,
    'callTimeLabel', to_char(timezone('Europe/London', v_lead.created_at), 'FMDay FMDD FMMonth YYYY, HH24:MI'),
    'callerName', v_lead.caller_name,
    'callbackNumber', v_lead.callback_number,
    'serviceRequested', v_lead.service_requested,
    'jobLocation', v_lead.job_location,
    'callbackWindow', v_lead.callback_window,
    'summary', v_lead.summary,
    'followUpRequested', v_lead.follow_up_requested,
    'incomplete', v_lead.incomplete,
    'enquirySelector', v_selector,
    'additionalAnswers', v_answers
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.telloya_enquiry_mail_context_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telloya_enquiry_mail_context_v1(uuid) TO service_role;

CREATE FUNCTION public.telloya_enquiry_queue_mail_v1(
  p_lead uuid,
  p_origin text,
  p_subject text,
  p_text text,
  p_html text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_lead public.telloya_voice_leads;
  v_intent admin_private.telloya_enquiry_notification_intents%ROWTYPE;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_email text;
  v_selector text;
  v_href text;
  v_template_version integer;
  v_comm public.communications;
  v_reason text;
BEGIN
  IF p_lead IS NULL
    OR p_origin IS NULL
    OR p_origin !~ '^https://[a-z0-9.-]+$'
    OR (
      p_origin !~ '^https://([a-z0-9-]+\.)*(profilerelaunch\.com|telloya\.com)$'
      AND p_origin <> 'https://localhost'
      AND p_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
    )
    OR p_subject IS NULL OR char_length(p_subject) NOT BETWEEN 8 AND 180
    OR p_text IS NULL OR char_length(p_text) NOT BETWEEN 40 AND 20000
    OR p_html IS NULL OR char_length(p_html) NOT BETWEEN 40 AND 80000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_lead FROM public.telloya_voice_leads WHERE id = p_lead FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  SELECT * INTO v_intent
  FROM admin_private.telloya_enquiry_notification_intents
  WHERE lead_id = v_lead.id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  IF v_intent.communication_id IS NOT NULL THEN
    SELECT * INTO v_comm FROM public.communications WHERE id = v_intent.communication_id;
    RETURN jsonb_build_object(
      'status', 'replay',
      'communicationId', v_intent.communication_id,
      'deliveryStatus', v_comm.delivery_status,
      'notificationStatus', v_intent.status
    );
  END IF;
  IF v_intent.status IS DISTINCT FROM 'pending' THEN
    RETURN jsonb_build_object('status', v_intent.status);
  END IF;
  SELECT * INTO v_owner
  FROM admin_private.commercial_provider_number_owners
  WHERE subscription_id = v_intent.subscription_id
    AND location_id = v_lead.location_id
    AND environment = v_lead.environment
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'unknown_binding');
  END IF;
  SELECT version INTO v_template_version
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_ENQUIRY_CAPTURED' AND status = 'APPROVED'
  ORDER BY version DESC
  LIMIT 1;
  IF v_template_version IS NULL THEN
    UPDATE admin_private.telloya_enquiry_notification_intents
      SET status = 'skipped_draft_template', updated_at = pg_catalog.now()
      WHERE id = v_intent.id;
    RETURN jsonb_build_object('status', 'skipped_draft_template');
  END IF;
  IF v_lead.call_scope = 'controlled_telephone_test' THEN
    SELECT email_normalized INTO v_email
    FROM admin_private.telloya_enquiry_notification_test_recipients
    WHERE environment = 'dev' AND enabled IS TRUE
    ORDER BY email_normalized
    LIMIT 1;
  ELSE
    SELECT admin_private.normalize_email_v1(answers #>> '{notifications,primaryRecipientEmail}')
      INTO v_email
    FROM admin_private.commercial_setup_preference_reviews
    WHERE subscription_id = v_owner.subscription_id AND status = 'confirmed';
  END IF;
  IF v_email IS NULL THEN
    UPDATE admin_private.telloya_enquiry_notification_intents
      SET status = 'skipped_unverified', updated_at = pg_catalog.now()
      WHERE id = v_intent.id;
    RETURN jsonb_build_object('status', 'skipped_unverified');
  END IF;
  v_selector := admin_private.customer_portal_telloya_enquiry_selector_v1(v_lead.id);
  v_href := p_origin || '/portal/telloya/enquiries/' || v_selector;
  IF position(v_href IN p_text) = 0 OR position(v_href IN p_html) = 0 THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'href');
  END IF;
  v_reason := admin_private.dev_mail_link_reason_v1(
    'TELLOYA_ENQUIRY_CAPTURED', p_text, p_html, p_origin, v_selector
  );
  IF v_reason IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', v_reason);
  END IF;
  BEGIN
    INSERT INTO public.communications(
      case_id, customer_id, business_id, commercial_subscription_id,
      channel, communication_type, direction, recipient, subject, body_text, body_html,
      status, lifecycle, delivery_status, template_key, template_version,
      author_id, queued_at, sender_address, reply_to_address,
      content_version, record_version, content_locked, link_key_version
    ) VALUES (
      NULL, v_owner.customer_id, v_owner.business_id, v_owner.subscription_id,
      'EMAIL', 'TELLOYA_ENQUIRY_CAPTURED', 'OUTBOUND', v_email,
      p_subject, p_text, p_html,
      'PENDING', 'QUEUED', 'NONE', 'TELLOYA_ENQUIRY_CAPTURED', v_template_version,
      NULL, pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
      1, 1, true, 1
    ) RETURNING * INTO v_comm;
    PERFORM admin_private.enqueue_outbox_v1(
      'send-email:' || v_comm.id::text || ':v' || v_comm.content_version::text,
      'SEND_EMAIL', 'communication', v_comm.id,
      jsonb_build_object('communicationId', v_comm.id, 'contentVersion', v_comm.content_version)
    );
    PERFORM admin_private.append_delivery_event_v1(
      v_comm.id, 'QUEUED', 'Telloya enquiry email queued for the provider. Queued is not delivered.'
    );
    UPDATE admin_private.telloya_enquiry_notification_intents
      SET status = 'queued',
          communication_id = v_comm.id,
          recipient_email_hash = encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex'),
          updated_at = pg_catalog.now()
      WHERE id = v_intent.id;
    RETURN jsonb_build_object(
      'status', 'queued',
      'communicationId', v_comm.id,
      'deliveryStatus', v_comm.delivery_status
    );
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_intent
    FROM admin_private.telloya_enquiry_notification_intents
    WHERE lead_id = v_lead.id;
    RETURN jsonb_build_object(
      'status', 'replay',
      'communicationId', v_intent.communication_id,
      'notificationStatus', v_intent.status
    );
  END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.telloya_enquiry_queue_mail_v1(uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telloya_enquiry_queue_mail_v1(uuid, text, text, text, text)
  TO service_role;

CREATE FUNCTION admin_private.telloya_enquiry_sync_intent_delivery_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED' THEN
    RETURN NEW;
  END IF;
  UPDATE admin_private.telloya_enquiry_notification_intents
    SET status = CASE
      WHEN NEW.delivery_status = 'DELIVERED' THEN 'delivered'
      WHEN NEW.delivery_status = 'PROVIDER_ACCEPTED' THEN 'accepted'
      WHEN NEW.delivery_status IN ('FAILED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED') THEN 'failed'
      ELSE status
    END,
    updated_at = pg_catalog.now()
  WHERE communication_id = NEW.id
    AND status IN ('queued', 'accepted', 'failed');
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER telloya_enquiry_sync_intent_delivery
  AFTER UPDATE OF delivery_status ON public.communications
  FOR EACH ROW
  EXECUTE FUNCTION admin_private.telloya_enquiry_sync_intent_delivery_v1();

CREATE OR REPLACE FUNCTION admin_private.dev_mail_lease_queued_send_v1(
  p_communication uuid,
  p_customer_origin text,
  p_recent boolean
) RETURNS jsonb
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
  ELSIF comm.template_key = 'TELLOYA_ENQUIRY_CAPTURED' THEN
    v_ready := admin_private.telloya_enquiry_mail_provider_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.cases cs
    JOIN public.customers cu ON cu.id = cs.customer_id
    WHERE cs.id = comm.case_id
      AND comm.customer_id = cs.customer_id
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
  IF length(v_key) > 200 THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  IF comm.template_key = 'TELLOYA_OFFER' THEN
    SELECT sub.public_ref INTO v_case_ref
    FROM public.commercial_subscriptions sub
    WHERE sub.id = comm.commercial_subscription_id;
  ELSIF comm.template_key = 'TELLOYA_ENQUIRY_CAPTURED' THEN
    SELECT admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id)
      INTO v_case_ref
    FROM admin_private.telloya_enquiry_notification_intents intent
    JOIN public.telloya_voice_leads lead ON lead.id = intent.lead_id
    WHERE intent.communication_id = comm.id;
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
  IF p_recent
    AND comm.first_provider_attempt_at IS NULL
    AND coalesce(comm.queued_at, comm.created_at) < now() - interval '2 hours'
    AND NOT EXISTS (
      SELECT 1
      FROM admin_private.jobs j
      WHERE j.outbox_id = outbox.id
        AND j.job_type = 'SEND_EMAIL'
        AND j.status = 'RETRY'
        AND j.scheduled_at <= now()
    )
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
  END IF;
  IF outbox.promoted_at IS NULL AND outbox.available_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
  END IF;
  IF comm.first_provider_attempt_at IS NOT NULL AND EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    WHERE j.outbox_id = outbox.id
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RUNNING'
      AND j.lease_expires_at IS NOT NULL
      AND j.lease_expires_at >= now()
  ) THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased');
  END IF;
  IF comm.first_provider_attempt_at IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    WHERE j.outbox_id = outbox.id
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RETRY'
      AND j.scheduled_at <= now()
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'acceptance_unknown');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    WHERE j.outbox_id = outbox.id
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
    WHERE j.outbox_id = outbox.id
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'DEAD_LETTER'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter');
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
    'leaseToken', token
  );
END;
$$;

-- Invite-path TELLOYA_OFFER bodies use /login/invite/ready without embedding VC- public_ref.
-- Keep subscription public_ref validation for the offer-URL branch only.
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
      'https://profilerelaunch.com/brand/profile-relaunch-logo.png'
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

REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  TO service_role;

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


CREATE FUNCTION public.dev_mail_dispatch_claim_telloya_enquiry_v1(
  p_communication uuid,
  p_customer_origin text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  comm public.communications;
BEGIN
  IF p_communication IS NULL
    OR p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
  END IF;
  SELECT * INTO comm
  FROM public.communications
  WHERE id = p_communication;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF comm.template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  RETURN admin_private.dev_mail_lease_queued_send_v1(comm.id, p_customer_origin, false);
END;
$$;
REVOKE ALL ON FUNCTION public.dev_mail_dispatch_claim_telloya_enquiry_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_claim_telloya_enquiry_v1(uuid, text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Adopt confirmed SETUP-04 preferences into commercial_location_preferences
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.admin_commercial_adopt_setup_preferences_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_expected_version integer,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  context jsonb;
  review admin_private.commercial_setup_preference_reviews%ROWTYPE;
  loc uuid;
  current_version integer;
  new_version integer;
  preference_id uuid;
  outcome jsonb;
  chosen_entitlement uuid;
  provision_state text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_expected_version IS NULL
    OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 32000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'adopt_setup_preferences',
    'subscription', p_subscription,
    'expectedVersion', p_expected_version,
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
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context IS NULL OR (context ->> 'status') IS DISTINCT FROM 'ready' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', COALESCE(context ->> 'reason', 'setup'));
  END IF;
  SELECT * INTO review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription AND status = 'confirmed';
  IF outcome IS NULL AND review.id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'unconfirmed');
  END IF;
  IF outcome IS NULL THEN
    loc := (p_payload ->> 'locationId')::uuid;
    IF loc IS NULL THEN
      outcome := jsonb_build_object('status', 'invalid');
    END IF;
  END IF;
  IF outcome IS NULL THEN
    SELECT entitlement.id, provision.state
    INTO chosen_entitlement, provision_state
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision
      ON provision.entitlement_id = entitlement.id
     AND provision.business_id = entitlement.business_id
     AND provision.location_id = entitlement.location_id
    WHERE entitlement.location_id = loc
      AND entitlement.business_id = (context ->> 'businessId')::uuid
      AND entitlement.commercial_subscription_id = p_subscription
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.source_kind = 'COMMERCIAL_SUBSCRIPTION'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    FOR UPDATE OF provision;
    IF provision_state = 'LIVE' THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'live');
    ELSIF chosen_entitlement IS NULL OR provision_state IS DISTINCT FROM 'PROFILE_REQUIRED' THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    END IF;
  END IF;
  IF outcome IS NULL THEN
    SELECT coalesce(max(pref.version), 0) INTO current_version
    FROM admin_private.commercial_location_preferences pref
    WHERE pref.subscription_id = p_subscription AND pref.location_id = loc;
    IF current_version IS DISTINCT FROM p_expected_version THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    END IF;
  END IF;
  IF outcome IS NULL AND (
    NOT admin_private.commercial_opening_hours_ok_v1(p_payload #> '{preferences,openingHours}')
    OR char_length(p_payload #>> '{preferences,greeting}') NOT BETWEEN 10 AND 400
    OR char_length(p_payload #>> '{preferences,exceptionalHours}') NOT BETWEEN 10 AND 400
    OR char_length(p_payload #>> '{preferences,outOfHours}') NOT BETWEEN 10 AND 800
    OR char_length(p_payload #>> '{preferences,callbackInstructions}') NOT BETWEEN 10 AND 800
    OR char_length(p_payload #>> '{preferences,urgentRules}') NOT BETWEEN 10 AND 800
    OR char_length(p_payload #>> '{preferences,directContactRules}') NOT BETWEEN 10 AND 800
    OR char_length(COALESCE(p_payload ->> 'attestation', '')) NOT BETWEEN 20 AND 500
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'incomplete_preferences');
  END IF;
  IF outcome IS NULL THEN
    new_version := current_version + 1;
    INSERT INTO admin_private.commercial_location_preferences(
      subscription_id, customer_id, business_id, onboarding_request_id, location_id,
      entitlement_id, version, status, timezone, opening_hours,
      exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions,
      callback_windows, urgent_rules, direct_contact_rules, special_instructions,
      voice_presentation, accent, spoken_language, additional_languages, pronunciation_notes,
      confirmation_source, communication_id, message_id, attestation, customer_confirmed_at,
      recorded_by, request_id
    ) VALUES (
      p_subscription,
      (context ->> 'customerId')::uuid,
      (context ->> 'businessId')::uuid,
      (context ->> 'onboardingRequestId')::uuid,
      loc,
      chosen_entitlement,
      new_version, 'CONFIRMED',
      p_payload #>> '{preferences,timezone}',
      p_payload #> '{preferences,openingHours}',
      p_payload #>> '{preferences,exceptionalHours}',
      p_payload #>> '{preferences,outOfHours}',
      p_payload #>> '{preferences,greeting}',
      p_payload #> '{preferences,enquiryDetails}',
      p_payload #>> '{preferences,callbackInstructions}',
      p_payload #> '{preferences,callbackWindows}',
      p_payload #>> '{preferences,urgentRules}',
      p_payload #>> '{preferences,directContactRules}',
      CASE WHEN jsonb_typeof(p_payload #> '{preferences,specialInstructions}') = 'null' THEN NULL
        ELSE p_payload #>> '{preferences,specialInstructions}' END,
      p_payload #>> '{preferences,voicePresentation}',
      p_payload #>> '{preferences,accent}',
      p_payload #>> '{preferences,spokenLanguage}',
      p_payload #> '{preferences,additionalLanguages}',
      CASE WHEN jsonb_typeof(p_payload #> '{preferences,pronunciationNotes}') = 'null' THEN NULL
        ELSE p_payload #>> '{preferences,pronunciationNotes}' END,
      'setup_preference_review',
      NULL, NULL,
      p_payload ->> 'attestation',
      review.confirmed_at, actor, p_request
    ) RETURNING id INTO preference_id;
    INSERT INTO admin_private.commercial_preference_events(
      preference_id, subscription_id, location_id, actor_id, request_id, operation, version
    ) VALUES (
      preference_id, p_subscription, loc, actor, p_request, 'confirm_preferences', new_version
    );
    PERFORM admin_private.telloya_sync_extraction_fields_v1(
      loc, p_subscription, p_payload #> '{preferences,enquiryDetails}'
    );
    outcome := jsonb_build_object('status', 'success', 'preferenceVersion', new_version);
  END IF;
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_adopt_setup_preferences_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_adopt_setup_preferences_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 6. Admin operational monitoring (no caller PII)
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.admin_telloya_operations_v1(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  items jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  SELECT COALESCE(jsonb_agg(row_value ORDER BY business_name, location_name), '[]'::jsonb)
    INTO items
  FROM (
    SELECT
      jsonb_build_object(
        'subscriptionId', owner.subscription_id,
        'businessName', bus.display_name,
        'locationName', COALESCE(NULLIF(loc.location_name, ''), 'Location'),
        'environment', owner.environment,
        'e164', owner.e164,
        'agentBound', owner.agent_ref IS NOT NULL,
        'callsReceived', (
          SELECT count(*)::integer
          FROM admin_private.commercial_usage_events event
          WHERE event.subscription_id = owner.subscription_id
            AND event.location_id = owner.location_id
            AND event.environment = owner.environment
            AND event.call_scope = 'customer_phone'
        ),
        'enquiriesCaptured', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.enquiry_kind = 'actionable_enquiry'
        ),
        'lastProcessedAt', (
          SELECT max(receipt.updated_at)
          FROM public.telloya_voice_event_receipts receipt
          JOIN public.telloya_voice_leads lead
            ON lead.environment = receipt.environment
           AND lead.provider_call_ref = receipt.provider_call_ref
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND receipt.processing_status = 'accepted'
        ),
        'activeCalls', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.summary = 'Call in progress.'
            AND lead.analysis_pending
        ),
        'awaitingAnalysis', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.summary = 'Awaiting analysis.'
            AND lead.analysis_pending
            AND lead.updated_at >= pg_catalog.now() - interval '15 minutes'
        ),
        'missingAnalysis', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.summary = 'Awaiting analysis.'
            AND lead.analysis_pending
            AND lead.updated_at < pg_catalog.now() - interval '15 minutes'
        ),
        'providerFailures', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.provider_error
        ),
        'callsFinalised', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.finalised
        ),
        'bindingErrors', (
          SELECT count(*)::integer
          FROM admin_private.telloya_operational_event_diagnostics d
          WHERE d.environment = owner.environment
            AND d.reason IN ('unknown_binding', 'binding_mismatch')
            AND d.created_at > now() - interval '7 days'
        ),
        'webhookFailures', (
          SELECT count(*)::integer
          FROM admin_private.telloya_operational_event_diagnostics d
          WHERE d.environment = owner.environment
            AND d.reason LIKE 'usage_%'
            AND d.created_at > now() - interval '7 days'
        ),
        'notificationsQueued', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND intent.status = 'queued'
            AND comm.delivery_status = 'NONE'
        ),
        'notificationsAccepted', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND comm.delivery_status = 'PROVIDER_ACCEPTED'
        ),
        'notificationsDelivered', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND comm.delivery_status = 'DELIVERED'
        ),
        'notificationsFailed', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          LEFT JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND (
              intent.status = 'failed'
              OR comm.delivery_status IN ('FAILED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED')
            )
        ),
        'notificationsSkipped', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          WHERE intent.subscription_id = owner.subscription_id
            AND intent.status LIKE 'skipped_%'
        ),
        'usageIssues', (
          SELECT count(*)::integer
          FROM admin_private.telloya_operational_event_diagnostics d
          WHERE d.environment = owner.environment
            AND d.reason LIKE 'usage_%'
        ),
        'attention', (
          EXISTS (
            SELECT 1 FROM public.telloya_voice_leads lead
            WHERE lead.business_id = owner.business_id
              AND lead.location_id = owner.location_id
              AND lead.call_scope = 'customer_phone'
              AND lead.summary = 'Awaiting analysis.'
              AND lead.analysis_pending
              AND lead.updated_at < pg_catalog.now() - interval '15 minutes'
          )
          OR EXISTS (
            SELECT 1 FROM admin_private.telloya_operational_event_diagnostics d
            WHERE d.environment = owner.environment
              AND (
                d.reason IN ('unknown_binding', 'binding_mismatch')
                OR d.reason LIKE 'usage_%'
              )
              AND d.created_at > now() - interval '7 days'
          )
        )
      ) AS row_value,
      bus.display_name AS business_name,
      COALESCE(NULLIF(loc.location_name, ''), 'Location') AS location_name
    FROM admin_private.commercial_provider_number_owners owner
    JOIN public.businesses bus ON bus.id = owner.business_id
    JOIN public.locations loc ON loc.id = owner.location_id
  ) staged;
  RETURN jsonb_build_object('status', 'ready', 'items', items);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_telloya_operations_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_operations_v1(text) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Customer enquiry extras (CREATE OR REPLACE, same signature)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_enquiry_v1(
  p_token_hash text,
  p_enquiry_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  match_count integer;
  active_count integer;
  lead_id uuid;
  lead_created_at timestamptz;
  lead_caller_name text;
  lead_service_requested text;
  lead_incomplete boolean;
  lead_summary text;
  lead_callback_number text;
  lead_job_location text;
  lead_callback_window text;
  lead_kind text;
  lead_follow boolean;
  lead_complete boolean;
  lead_answers jsonb;
  lead_pending boolean;
  location_name text;
  service_status text;
  summary jsonb;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END;
  IF customer IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_enquiry_selector IS NULL OR p_enquiry_selector !~ '^te-[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  SELECT count(*)::integer INTO match_count
  FROM public.telloya_voice_leads lead
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = lead.location_id
   AND loc.business_id = lead.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id) = p_enquiry_selector
    AND lead.environment = p_environment
    AND lead.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment, lead.provider_call_ref, lead.business_id, lead.location_id, loc.subscription_id
    );
  IF match_count IS DISTINCT FROM 1 THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  SELECT count(*)::integer INTO active_count
  FROM public.telloya_voice_leads lead
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = lead.location_id
   AND loc.business_id = lead.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id) = p_enquiry_selector
    AND lead.environment = p_environment
    AND loc.service_status IN ('active', 'pilot')
    AND lead.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment, lead.provider_call_ref, lead.business_id, lead.location_id, loc.subscription_id
    );
  IF active_count IS DISTINCT FROM 1 THEN
    RETURN jsonb_build_object('status', 'unavailable', 'reason', 'service_not_active');
  END IF;
  SELECT
    lead.id, lead.created_at, lead.caller_name, lead.service_requested, lead.incomplete,
    lead.summary, lead.callback_number, lead.job_location, lead.callback_window,
    lead.enquiry_kind, lead.follow_up_requested, lead.capture_complete, lead.captured_answers,
    lead.analysis_pending, loc.location_name, loc.service_status
  INTO
    lead_id, lead_created_at, lead_caller_name, lead_service_requested, lead_incomplete,
    lead_summary, lead_callback_number, lead_job_location, lead_callback_window,
    lead_kind, lead_follow, lead_complete, lead_answers, lead_pending, location_name, service_status
  FROM public.telloya_voice_leads lead
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = lead.location_id
   AND loc.business_id = lead.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id) = p_enquiry_selector
    AND lead.environment = p_environment
    AND loc.service_status IN ('active', 'pilot')
    AND lead.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment, lead.provider_call_ref, lead.business_id, lead.location_id, loc.subscription_id
    );
  IF lead_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
  END IF;
  summary := admin_private.customer_portal_telloya_enquiry_summary_json_v1(
    lead_id, lead_created_at, lead_caller_name, lead_service_requested,
    lead_incomplete, lead_summary, location_name
  );
  RETURN jsonb_build_object(
    'status', 'ready',
    'enquiry', summary || jsonb_build_object(
      'callbackNumber', lead_callback_number,
      'jobLocation', lead_job_location,
      'callbackWindow', lead_callback_window,
      'summary', CASE WHEN lead_summary = 'redacted' THEN NULL ELSE lead_summary END,
      'enquiryKind', lead_kind,
      'followUpRequested', lead_follow,
      'captureComplete', lead_complete,
      'analysisPending', lead_pending,
      'capturedAnswers', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'key', ans.key,
          'label', COALESCE(field.field_label, ans.key),
          'value', ans.value
        ) ORDER BY ans.key)
        FROM jsonb_each_text(COALESCE(lead_answers, '{}'::jsonb)) AS ans(key, value)
        LEFT JOIN admin_private.telloya_approved_extraction_fields field
          ON field.location_id = (
            SELECT lead.location_id FROM public.telloya_voice_leads lead WHERE lead.id = lead_id
          )
         AND field.field_key = ans.key
      ), '[]'::jsonb)
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Draft enquiry template
-- ---------------------------------------------------------------------------

ALTER TABLE public.communications DROP CONSTRAINT communications_invitation_case_check;
ALTER TABLE public.communications ADD CONSTRAINT communications_invitation_case_check CHECK (
  (
    template_key IS DISTINCT FROM 'CUSTOMER_PORTAL_INVITATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_OFFER'
    AND template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED'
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
    template_key IN ('TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED')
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
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 1
  )
  OR (
    template_key = 'CUSTOMER_PORTAL_INVITATION'
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND invitation_request_id IS NOT NULL
  )
  OR (
    template_key IN ('TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED')
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND commercial_subscription_id IS NOT NULL
  )
);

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
    'TELLOYA_ENQUIRY_CAPTURED'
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
    'TELLOYA_ENQUIRY_CAPTURED'
  ));

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES (
  'TELLOYA_ENQUIRY_CAPTURED', 1, 'Telloya enquiry captured',
  'New Telloya enquiry — [Business name]',
  E'Hello,\n\nA telephone enquiry was captured for your Telloya receptionist. Open Setup Centre or the Telloya workspace to review the details and call the customer back if needed.\n\nThis message does not mean an appointment was booked. A transcript and recording are not included.\n\nTelloya',
  'DRAFT',
  'Catalogue row for captured-enquiry notice. Approval uses the settings command. Do not dispatch from this migration.'
);



CREATE OR REPLACE FUNCTION admin_private.telloya_voice_redact_expired_leads_v1(p_now timestamptz)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  redacted integer;
BEGIN
  UPDATE public.telloya_voice_leads AS lead
  SET caller_name = NULL,
      callback_number = NULL,
      service_requested = NULL,
      job_location = NULL,
      callback_window = NULL,
      captured_answers = '{}'::jsonb,
      summary = 'redacted',
      updated_at = p_now
  WHERE lead.created_at < p_now - interval '90 days'
    AND lead.summary IS DISTINCT FROM 'redacted'
    AND NOT EXISTS (
      SELECT 1
      FROM admin_private.telloya_lead_legal_holds AS hold
      WHERE hold.lead_id = lead.id
        AND hold.released_at IS NULL
    );
  GET DIAGNOSTICS redacted = ROW_COUNT;
  RETURN redacted;
END;
$fn$;

NOTIFY pgrst, 'reload schema';

COMMIT;
