#!/usr/bin/env python3
"""STALE generator. Do not run.

The canonical SETUP-05 migration is
supabase/migrations/20261205010000_telloya_operational_call_integration_v1.sql.
Independent-review corrections live only in that file. Regenerating from this
script would overwrite them.
"""
raise SystemExit(
    "Do not regenerate SETUP-05 SQL from this script. Edit the migration file."
)
from pathlib import Path

header = r'''BEGIN;
-- TELLOYA-SETUP-05 — operational call integration after manual Retell/Twilio
-- configuration. Source-only. Do not apply this file to hosted DEV or
-- Production without independent owner verification. Do not edit or replay
-- applied migrations. This file does not create Retell agents, purchase
-- Twilio numbers, enable forwarding, dispatch mail, create Stripe charges,
-- or open admission or activation gates.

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
    CHECK (call_scope IN ('customer_phone', 'admin_web_qa'));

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
    'skipped_not_actionable', 'accepted', 'failed'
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
  v_scope := COALESCE(NULLIF(p_event ->> 'callScope', ''), 'customer_phone');
  IF v_environment NOT IN ('dev', 'production')
    OR v_event NOT IN ('call_started', 'call_ended', 'call_analyzed')
    OR v_call_id IS NULL
    OR v_call_id !~ '^[A-Za-z0-9_-]{1,128}$'
    OR v_hash IS NULL
    OR v_hash !~ '^[0-9a-f]{64}$'
    OR v_agent_id IS NULL
    OR v_agent_id !~ '^[A-Za-z0-9_-]{8,128}$'
    OR v_scope NOT IN ('customer_phone', 'admin_web_qa')
    OR (v_scope = 'customer_phone' AND (v_to_number IS NULL OR v_to_number !~ '^\+[1-9][0-9]{7,14}$'))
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
    RETURN jsonb_build_object(
      'outcome', 'duplicate',
      'leadId', v_lead.id,
      'communicationId', v_intent.communication_id,
      'notificationStatus', v_intent.status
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

  IF v_scope = 'admin_web_qa' THEN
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
    v_answers := COALESCE(p_event -> 'capturedAnswers', '{}'::jsonb);
    IF v_callback IS NOT NULL AND v_callback !~ '^\+[1-9][0-9]{7,14}$' THEN
      v_callback := NULL;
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
    'callScope', v_scope,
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

  IF v_event = 'call_analyzed' AND v_scope = 'customer_phone' THEN
    v_notify := CASE
      WHEN v_lead.enquiry_kind IN ('information', 'failed', 'unknown')
        AND v_lead.callback_number IS NULL THEN 'skipped_not_actionable'
      ELSE 'pending'
    END;
    INSERT INTO admin_private.telloya_enquiry_notification_intents (
      lead_id, subscription_id, environment, status
    ) VALUES (
      v_lead.id, v_owner.subscription_id, v_environment, v_notify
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
      CASE WHEN v_notify = 'skipped_not_actionable' THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (lead_id) DO NOTHING;

    IF v_intent.status = 'pending' THEN
      SELECT status INTO v_template_status
      FROM admin_private.communication_templates
      WHERE template_key = 'TELLOYA_ENQUIRY_CAPTURED' AND version = 1;
      SELECT answers #>> '{notifications,primaryRecipientEmail}' INTO v_email
      FROM admin_private.commercial_setup_preference_reviews
      WHERE subscription_id = v_owner.subscription_id AND status = 'confirmed';
      IF v_email IS NOT NULL THEN
        v_email_hash := encode(extensions.digest(convert_to(lower(v_email), 'UTF8'), 'sha256'), 'hex');
      END IF;
      IF v_template_status IS DISTINCT FROM 'APPROVED' THEN
        UPDATE admin_private.telloya_enquiry_notification_intents
          SET status = 'skipped_draft_template',
              recipient_email_hash = v_email_hash,
              updated_at = now()
          WHERE id = v_intent.id
          RETURNING * INTO v_intent;
      ELSIF v_email IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.customer_contact_verifications ver
        WHERE ver.customer_id = v_owner.customer_id
          AND ver.channel = 'email'
          AND admin_private.normalize_email_v1(ver.verified_value) = admin_private.normalize_email_v1(v_email)
      ) THEN
        UPDATE admin_private.telloya_enquiry_notification_intents
          SET status = 'skipped_unverified',
              recipient_email_hash = v_email_hash,
              updated_at = now()
          WHERE id = v_intent.id
          RETURNING * INTO v_intent;
      ELSE
        UPDATE admin_private.telloya_enquiry_notification_intents
          SET status = 'queued',
              recipient_email_hash = v_email_hash,
              updated_at = now()
          WHERE id = v_intent.id
          RETURNING * INTO v_intent;
      END IF;
    END IF;
  END IF;

  -- Bounded delayed-analysis mark: ended calls still pending after 15 minutes.
  INSERT INTO admin_private.telloya_operational_event_diagnostics (
    environment, event_type, provider_call_ref, body_sha256, reason
  )
  SELECT
    lead.environment,
    'call_analyzed',
    lead.provider_call_ref,
    repeat('0', 64),
    'missing_analysis'
  FROM public.telloya_voice_leads lead
  WHERE lead.environment = v_environment
    AND lead.analysis_pending
    AND lead.finalised = false
    AND lead.updated_at < now() - interval '15 minutes'
    AND lead.call_scope = 'customer_phone'
  ORDER BY lead.updated_at
  LIMIT 20
  ON CONFLICT DO NOTHING;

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
    RETURN jsonb_build_object('outcome', 'duplicate');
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
        'missingAnalysis', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.analysis_pending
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
          WHERE intent.subscription_id = owner.subscription_id
            AND intent.status = 'queued'
        ),
        'notificationsAccepted', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND comm.delivery_status IN ('PROVIDER_ACCEPTED', 'DELIVERED')
        ),
        'notificationsFailed', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          WHERE intent.subscription_id = owner.subscription_id
            AND intent.status IN ('failed', 'skipped_unverified')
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
              AND lead.analysis_pending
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
        SELECT jsonb_agg(jsonb_build_object('key', key, 'value', value) ORDER BY key)
        FROM jsonb_each_text(COALESCE(lead_answers, '{}'::jsonb))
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

'''

footer = '''
NOTIFY pgrst, 'reload schema';

COMMIT;
'''

out = Path(__file__).resolve().parents[1] / "supabase/migrations/20261205010000_telloya_operational_call_integration_v1.sql"
text = header + footer
out.write_text(text)
print(f"wrote {out} bytes={out.stat().st_size} chars={len(text)}")
