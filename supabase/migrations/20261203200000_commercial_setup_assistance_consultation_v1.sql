BEGIN;
-- TELLOYA-SETUP-03 — commercial setup assistance requests and consultations.
-- Source-only. Do not apply this file to hosted DEV or Production without
-- independent owner verification. Do not edit or replay applied migrations.
-- Assistance and consultation records do not confirm commercial preferences,
-- configure a provider, allocate a telephone number, dispatch mail, call Retell,
-- or activate a service.

-- ---------------------------------------------------------------------------
-- 1. Assistance requests
-- ---------------------------------------------------------------------------

CREATE TABLE admin_private.commercial_setup_assistance_requests (
  subscription_id uuid PRIMARY KEY
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  onboarding_request_id uuid NOT NULL REFERENCES public.onboarding_requests(id),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version > 0),
  status text NOT NULL CHECK (status IN ('open', 'resolved', 'cancelled')),
  contact_method text NOT NULL CHECK (contact_method IN ('telephone', 'video', 'either')),
  preferred_days text[] NOT NULL DEFAULT '{}'::text[],
  preferred_time_window text NULL,
  timezone text NOT NULL,
  notes text NULL,
  contact_name text NULL,
  contact_email text NULL,
  contact_phone text NULL,
  questionnaire_step text NULL CHECK (
    questionnaire_step IS NULL OR questionnaire_step IN (
      'business', 'hours', 'receptionist', 'calls', 'notifications', 'review'
    )
  ),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_assistance_preferred_days_bounds CHECK (
    cardinality(preferred_days) <= 7
    AND preferred_days <@ ARRAY['mon','tue','wed','thu','fri','sat','sun']::text[]
  ),
  CONSTRAINT commercial_setup_assistance_time_window_len CHECK (
    preferred_time_window IS NULL
    OR char_length(btrim(preferred_time_window)) BETWEEN 0 AND 200
  ),
  CONSTRAINT commercial_setup_assistance_timezone_len CHECK (
    char_length(btrim(timezone)) BETWEEN 1 AND 64
  ),
  CONSTRAINT commercial_setup_assistance_notes_len CHECK (
    notes IS NULL OR char_length(notes) <= 2000
  ),
  CONSTRAINT commercial_setup_assistance_contact_name_len CHECK (
    contact_name IS NULL OR char_length(btrim(contact_name)) BETWEEN 1 AND 120
  ),
  CONSTRAINT commercial_setup_assistance_contact_email_len CHECK (
    contact_email IS NULL OR char_length(btrim(contact_email)) BETWEEN 3 AND 254
  ),
  CONSTRAINT commercial_setup_assistance_contact_phone_len CHECK (
    contact_phone IS NULL OR char_length(btrim(contact_phone)) BETWEEN 1 AND 40
  )
);

CREATE UNIQUE INDEX commercial_setup_assistance_open_subscription_uidx
  ON admin_private.commercial_setup_assistance_requests (subscription_id)
  WHERE status = 'open';

CREATE TABLE admin_private.commercial_setup_assistance_events (
  id bigserial PRIMARY KEY,
  subscription_id uuid NOT NULL
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  actor_customer_id uuid NULL,
  actor_staff_id uuid NULL,
  request_id uuid NULL,
  operation text NOT NULL CHECK (operation IN ('request', 'update', 'resolve', 'cancel')),
  from_version integer NOT NULL CHECK (from_version >= 0),
  to_version integer NOT NULL CHECK (to_version > 0),
  before_status text NULL CHECK (before_status IS NULL OR before_status IN ('open', 'resolved', 'cancelled')),
  after_status text NOT NULL CHECK (after_status IN ('open', 'resolved', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_assistance_events_version_order
    CHECK (to_version = from_version + 1),
  CONSTRAINT commercial_setup_assistance_events_actor_presence CHECK (
    actor_customer_id IS NOT NULL OR actor_staff_id IS NOT NULL
  )
);

CREATE UNIQUE INDEX commercial_setup_assistance_events_request_uidx
  ON admin_private.commercial_setup_assistance_events (request_id)
  WHERE request_id IS NOT NULL;

CREATE INDEX commercial_setup_assistance_events_subscription_idx
  ON admin_private.commercial_setup_assistance_events (subscription_id, created_at DESC);

ALTER TABLE admin_private.commercial_setup_assistance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_setup_assistance_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_setup_assistance_requests
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_setup_assistance_events
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE admin_private.commercial_setup_assistance_events_id_seq
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Consultations
-- ---------------------------------------------------------------------------

CREATE TABLE admin_private.commercial_setup_consultations (
  subscription_id uuid PRIMARY KEY
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  onboarding_request_id uuid NOT NULL REFERENCES public.onboarding_requests(id),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version > 0),
  status text NOT NULL CHECK (status IN (
    'to_arrange', 'requested', 'arranged', 'completed', 'cancelled', 'reschedule_required'
  )),
  arranged_at timestamptz NULL,
  arranged_timezone text NULL,
  contact_method text NULL CHECK (
    contact_method IS NULL OR contact_method IN ('telephone', 'video', 'either')
  ),
  meeting_details text NULL,
  customer_notes text NULL,
  internal_notes text NULL,
  outstanding_information text NULL,
  agreed_next_actions text NULL,
  reviewed_questionnaire_version integer NULL CHECK (
    reviewed_questionnaire_version IS NULL OR reviewed_questionnaire_version > 0
  ),
  completed_at timestamptz NULL,
  completed_by_staff_id uuid NULL,
  arranged_by_staff_id uuid NULL,
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_consultation_arranged_timezone_len CHECK (
    arranged_timezone IS NULL OR char_length(btrim(arranged_timezone)) BETWEEN 1 AND 64
  ),
  CONSTRAINT commercial_setup_consultation_meeting_details_len CHECK (
    meeting_details IS NULL OR char_length(meeting_details) <= 2000
  ),
  CONSTRAINT commercial_setup_consultation_customer_notes_len CHECK (
    customer_notes IS NULL OR char_length(customer_notes) <= 2000
  ),
  CONSTRAINT commercial_setup_consultation_internal_notes_len CHECK (
    internal_notes IS NULL OR char_length(internal_notes) <= 4000
  ),
  CONSTRAINT commercial_setup_consultation_outstanding_len CHECK (
    outstanding_information IS NULL OR char_length(outstanding_information) <= 4000
  ),
  CONSTRAINT commercial_setup_consultation_agreed_actions_len CHECK (
    agreed_next_actions IS NULL OR char_length(agreed_next_actions) <= 4000
  ),
  CONSTRAINT commercial_setup_consultation_cancel_reason_len CHECK (
    cancel_reason IS NULL OR char_length(btrim(cancel_reason)) BETWEEN 1 AND 1000
  ),
  CONSTRAINT commercial_setup_consultation_status_consistency CHECK (
    (
      status IN ('to_arrange', 'requested')
      AND arranged_at IS NULL
      AND completed_at IS NULL
      AND completed_by_staff_id IS NULL
      AND cancelled_at IS NULL
    )
    OR (
      status = 'arranged'
      AND arranged_at IS NOT NULL
      AND arranged_timezone IS NOT NULL
      AND contact_method IS NOT NULL
      AND completed_at IS NULL
      AND completed_by_staff_id IS NULL
      AND cancelled_at IS NULL
    )
    OR (
      status = 'reschedule_required'
      AND completed_at IS NULL
      AND completed_by_staff_id IS NULL
      AND cancelled_at IS NULL
    )
    OR (
      status = 'completed'
      AND completed_at IS NOT NULL
      AND completed_by_staff_id IS NOT NULL
      AND cancelled_at IS NULL
    )
    OR (
      status = 'cancelled'
      AND cancelled_at IS NOT NULL
      AND completed_at IS NULL
      AND completed_by_staff_id IS NULL
    )
  )
);

CREATE TABLE admin_private.commercial_setup_consultation_events (
  id bigserial PRIMARY KEY,
  subscription_id uuid NOT NULL
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  actor_staff_id uuid NULL,
  request_id uuid NULL,
  operation text NOT NULL CHECK (operation IN (
    'ensure', 'arrange', 'reschedule', 'complete', 'cancel', 'mark_reschedule_required'
  )),
  from_version integer NOT NULL CHECK (from_version >= 0),
  to_version integer NOT NULL CHECK (to_version > 0),
  before_status text NULL CHECK (
    before_status IS NULL OR before_status IN (
      'to_arrange', 'requested', 'arranged', 'completed', 'cancelled', 'reschedule_required'
    )
  ),
  after_status text NOT NULL CHECK (after_status IN (
    'to_arrange', 'requested', 'arranged', 'completed', 'cancelled', 'reschedule_required'
  )),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_consultation_events_version_order
    CHECK (to_version = from_version + 1),
  CONSTRAINT commercial_setup_consultation_events_actor_presence CHECK (
    operation = 'ensure' OR actor_staff_id IS NOT NULL
  )
);

CREATE UNIQUE INDEX commercial_setup_consultation_events_request_uidx
  ON admin_private.commercial_setup_consultation_events (request_id)
  WHERE request_id IS NOT NULL;

CREATE INDEX commercial_setup_consultation_events_subscription_idx
  ON admin_private.commercial_setup_consultation_events (subscription_id, created_at DESC);

ALTER TABLE admin_private.commercial_setup_consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_setup_consultation_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_setup_consultations
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_setup_consultation_events
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE admin_private.commercial_setup_consultation_events_id_seq
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Widen questionnaire authorship for Admin-assisted editing
-- ---------------------------------------------------------------------------

ALTER TABLE admin_private.commercial_setup_questionnaire_drafts
  DROP CONSTRAINT IF EXISTS commercial_setup_questionnaire_drafts_actor_kind_check;

ALTER TABLE admin_private.commercial_setup_questionnaire_drafts
  ALTER COLUMN actor_customer_id DROP NOT NULL;

ALTER TABLE admin_private.commercial_setup_questionnaire_drafts
  ADD COLUMN IF NOT EXISTS actor_staff_id uuid NULL;

ALTER TABLE admin_private.commercial_setup_questionnaire_drafts
  ADD CONSTRAINT commercial_setup_questionnaire_drafts_actor_kind_check
    CHECK (actor_kind IN ('customer', 'staff'));

ALTER TABLE admin_private.commercial_setup_questionnaire_drafts
  ADD CONSTRAINT commercial_setup_questionnaire_drafts_actor_presence CHECK (
    (actor_kind = 'customer' AND actor_customer_id IS NOT NULL AND actor_staff_id IS NULL)
    OR (actor_kind = 'staff' AND actor_staff_id IS NOT NULL)
  );

ALTER TABLE admin_private.commercial_setup_questionnaire_events
  ALTER COLUMN actor_customer_id DROP NOT NULL;

ALTER TABLE admin_private.commercial_setup_questionnaire_events
  ADD COLUMN IF NOT EXISTS actor_staff_id uuid NULL;

ALTER TABLE admin_private.commercial_setup_questionnaire_events
  DROP CONSTRAINT IF EXISTS commercial_setup_questionnaire_events_operation_check;

ALTER TABLE admin_private.commercial_setup_questionnaire_events
  ADD CONSTRAINT commercial_setup_questionnaire_events_operation_check
    CHECK (operation IN ('save', 'submit', 'admin_save'));

ALTER TABLE admin_private.commercial_setup_questionnaire_events
  DROP CONSTRAINT IF EXISTS commercial_setup_questionnaire_events_actor_presence;

ALTER TABLE admin_private.commercial_setup_questionnaire_events
  ADD CONSTRAINT commercial_setup_questionnaire_events_actor_presence CHECK (
    (actor_customer_id IS NOT NULL AND actor_staff_id IS NULL)
    OR (actor_staff_id IS NOT NULL)
  );


-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_assistance_days_ok_v1(
  p_days text[]
) RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT p_days IS NOT NULL
    AND cardinality(p_days) <= 7
    AND p_days <@ ARRAY['mon','tue','wed','thu','fri','sat','sun']::text[]
    AND cardinality(p_days) = (
      SELECT count(DISTINCT d)::integer FROM unnest(p_days) AS d
    );
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_assistance_days_ok_v1(text[])
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_admin_context_v1(
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  membership text;
  handover jsonb;
  request public.onboarding_requests;
BEGIN
  IF p_subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'subscription');
  END IF;

  SELECT * INTO sub
  FROM public.commercial_subscriptions
  WHERE id = p_subscription;
  IF sub.id IS NULL OR sub.grant_kind IS DISTINCT FROM 'BILLABLE' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'subscription');
  END IF;
  IF sub.state IN ('CANCELED', 'ENDED') OR sub.canceled_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'inactive');
  END IF;
  IF sub.state IS DISTINCT FROM 'ACTIVE' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'inactive');
  END IF;
  IF sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'expired');
  END IF;

  SELECT membership.status INTO membership
  FROM public.business_memberships membership
  WHERE membership.customer_id = sub.customer_id
    AND membership.business_id = sub.business_id;
  IF membership IS DISTINCT FROM 'verified' THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', CASE WHEN membership = 'revoked' THEN 'revoked' ELSE 'membership' END
    );
  END IF;

  handover := admin_private.commercial_setup_handover_v1(sub.id);
  IF handover IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'handover');
  END IF;
  IF handover ->> 'financialStatus' IS DISTINCT FROM 'verified' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'payment');
  END IF;
  IF handover ->> 'operationalStatus' IS NOT DISTINCT FROM 'active' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'active');
  END IF;

  SELECT * INTO request
  FROM public.onboarding_requests
  WHERE commercial_subscription_id = sub.id
    AND state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY created_at DESC
  LIMIT 1;
  IF request.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'onboarding');
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'subscriptionId', sub.id,
    'customerId', sub.customer_id,
    'businessId', sub.business_id,
    'onboardingRequestId', request.id,
    'reference', sub.public_ref,
    'subscriptionVersion', sub.record_version,
    'onboardingVersion', request.record_version,
    'financialStatus', handover ->> 'financialStatus',
    'operationalStatus', handover ->> 'operationalStatus'
  );
END;
$$;

COMMENT ON FUNCTION admin_private.commercial_setup_admin_context_v1(uuid) IS
  'Eligibility context for Admin commercial setup questionnaire, assistance, and consultation reads and mutations. Does not require begin_setup. Does not confirm preferences, dispatch mail, call Retell, or activate a service.';

REVOKE ALL ON FUNCTION admin_private.commercial_setup_admin_context_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_consultation_ensure_v1(
  p_subscription uuid,
  p_customer uuid,
  p_business uuid,
  p_onboarding uuid,
  p_desired_status text,
  p_request uuid DEFAULT NULL,
  p_actor_staff uuid DEFAULT NULL
) RETURNS admin_private.commercial_setup_consultations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  row admin_private.commercial_setup_consultations;
  before_status text;
  next_version integer;
  now_ts timestamptz := pg_catalog.now();
BEGIN
  IF p_desired_status IS NULL OR p_desired_status NOT IN ('to_arrange', 'requested') THEN
    RAISE EXCEPTION 'consultation ensure desired status invalid';
  END IF;

  SELECT * INTO row
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  IF row.subscription_id IS NULL THEN
    INSERT INTO admin_private.commercial_setup_consultations (
      subscription_id, customer_id, business_id, onboarding_request_id,
      record_version, status, created_at, updated_at
    ) VALUES (
      p_subscription, p_customer, p_business, p_onboarding,
      1, p_desired_status, now_ts, now_ts
    )
    RETURNING * INTO row;

    INSERT INTO admin_private.commercial_setup_consultation_events (
      subscription_id, customer_id, business_id, actor_staff_id, request_id,
      operation, from_version, to_version, before_status, after_status
    ) VALUES (
      row.subscription_id, p_customer, p_business, p_actor_staff, p_request,
      'ensure', 0, 1, NULL, row.status
    );
    RETURN row;
  END IF;

  IF row.status IN ('arranged', 'completed', 'cancelled') THEN
    RETURN row;
  END IF;

  IF p_desired_status = 'requested'
    AND row.status IN ('to_arrange', 'reschedule_required')
  THEN
    before_status := row.status;
    next_version := row.record_version + 1;
    UPDATE admin_private.commercial_setup_consultations AS consultation_row
    SET status = 'requested',
        record_version = next_version,
        updated_at = now_ts,
        arranged_at = NULL,
        arranged_timezone = NULL,
        contact_method = CASE
          WHEN consultation_row.status = 'reschedule_required' THEN consultation_row.contact_method
          ELSE NULL
        END,
        cancelled_at = NULL,
        cancel_reason = NULL
    WHERE consultation_row.subscription_id = p_subscription
    RETURNING * INTO row;

    INSERT INTO admin_private.commercial_setup_consultation_events (
      subscription_id, customer_id, business_id, actor_staff_id, request_id,
      operation, from_version, to_version, before_status, after_status
    ) VALUES (
      row.subscription_id, row.customer_id, row.business_id, p_actor_staff, p_request,
      'ensure', next_version - 1, next_version, before_status, row.status
    );
  END IF;

  RETURN row;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_consultation_ensure_v1(uuid, uuid, uuid, uuid, text, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_assistance_customer_projection_v1(
  p_row admin_private.commercial_setup_assistance_requests
) RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN p_row.subscription_id IS NULL THEN NULL ELSE jsonb_build_object(
    'status', p_row.status,
    'contactMethod', p_row.contact_method,
    'preferredDays', to_jsonb(p_row.preferred_days),
    'preferredTimeWindow', p_row.preferred_time_window,
    'timezone', p_row.timezone,
    'notes', p_row.notes,
    'updatedAt', p_row.updated_at,
    'recordVersion', p_row.record_version
  ) END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_assistance_customer_projection_v1(admin_private.commercial_setup_assistance_requests)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_consultation_customer_projection_v1(
  p_row admin_private.commercial_setup_consultations
) RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN p_row.subscription_id IS NULL THEN NULL ELSE jsonb_build_object(
    'status', p_row.status,
    'recordVersion', p_row.record_version,
    'arrangedAt', p_row.arranged_at,
    'arrangedTimezone', p_row.arranged_timezone,
    'contactMethod', p_row.contact_method,
    'meetingDetails', p_row.meeting_details,
    'customerNotes', p_row.customer_notes,
    'completedAt', p_row.completed_at
  ) END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_consultation_customer_projection_v1(admin_private.commercial_setup_consultations)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_assistance_store_receipt_v1(
  p_request uuid,
  p_customer uuid,
  p_fingerprint text,
  p_response jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  prior admin_private.customer_commercial_command_receipts;
BEGIN
  BEGIN
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, p_customer, p_fingerprint, p_response);
    RETURN p_response;
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO prior
    FROM admin_private.customer_commercial_command_receipts
    WHERE request_id = p_request;
    IF prior.request_id IS NULL THEN
      RAISE;
    END IF;
    IF prior.customer_id IS DISTINCT FROM p_customer OR prior.fingerprint IS DISTINCT FROM p_fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_assistance_store_receipt_v1(uuid, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;


-- ---------------------------------------------------------------------------
-- 4. Customer RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.customer_portal_setup_questionnaire_v1(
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
  draft admin_private.commercial_setup_questionnaire_drafts;
  assistance admin_private.commercial_setup_assistance_requests;
  consultation admin_private.commercial_setup_consultations;
  consultation_projection jsonb;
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

  SELECT * INTO draft
  FROM admin_private.commercial_setup_questionnaire_drafts
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND customer_id = customer;

  SELECT * INTO assistance
  FROM admin_private.commercial_setup_assistance_requests
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND customer_id = customer;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND customer_id = customer;

  consultation_projection := admin_private.commercial_setup_consultation_customer_projection_v1(consultation);
  IF consultation_projection IS NULL AND draft.status = 'submitted' THEN
    consultation_projection := jsonb_build_object(
      'status', 'to_arrange',
      'recordVersion', NULL,
      'arrangedAt', NULL,
      'arrangedTimezone', NULL,
      'contactMethod', NULL,
      'meetingDetails', NULL,
      'customerNotes', NULL,
      'completedAt', NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'product', context ->> 'product',
    'financialVerified', true,
    'prepopulate', context -> 'prepopulate',
    'draft', CASE WHEN draft.subscription_id IS NULL THEN NULL ELSE jsonb_build_object(
      'status', draft.status,
      'schemaVersion', draft.schema_version,
      'recordVersion', draft.record_version,
      'currentStep', draft.current_step,
      'answers', draft.answers,
      'uncertainty', draft.uncertainty,
      'locationOverrides', draft.location_overrides,
      'submittedAt', draft.submitted_at,
      'updatedAt', draft.updated_at
    ) END,
    'assistance', admin_private.commercial_setup_assistance_customer_projection_v1(assistance),
    'consultation', consultation_projection
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_setup_questionnaire_v1(text, text) IS
  'Read-only setup questionnaire draft plus customer-safe assistance and consultation fields for one owned, financially verified Telloya or Complete subscription. Does not confirm preferences, configure a provider, allocate a number, or activate a service. Never returns internal_notes.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_questionnaire_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_questionnaire_v1(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.customer_portal_setup_assistance_v1(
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
  assistance admin_private.commercial_setup_assistance_requests;
  consultation admin_private.commercial_setup_consultations;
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

  SELECT * INTO assistance
  FROM admin_private.commercial_setup_assistance_requests
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND customer_id = customer;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND customer_id = customer;

  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'assistance', admin_private.commercial_setup_assistance_customer_projection_v1(assistance),
    'consultation', admin_private.commercial_setup_consultation_customer_projection_v1(consultation)
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_setup_assistance_v1(text, text) IS
  'Read-only customer-safe assistance and consultation projection. Never returns internal_notes or staff identifiers. Does not book, confirm preferences, or activate a service.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_assistance_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_assistance_v1(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.customer_portal_setup_assistance_command_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_operation text,
  p_expected_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  prior admin_private.customer_commercial_command_receipts;
  fingerprint text;
  assistance admin_private.commercial_setup_assistance_requests;
  customer_row public.customers;
  response jsonb;
  next_version integer;
  now_ts timestamptz := pg_catalog.now();
  before_status text;
  v_contact_method text;
  v_preferred_days text[];
  v_preferred_time_window text;
  v_timezone text;
  v_notes text;
  v_questionnaire_step text;
  v_contact_name text;
  v_contact_email text;
  v_contact_phone text;
  already_open boolean := false;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;

  IF p_request IS NULL
    OR p_selector IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('request', 'update')
    OR p_expected_version IS NULL
    OR p_expected_version < 0
    OR p_payload IS NULL
    OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := encode(
    extensions.digest(
      convert_to(
        p_selector || '|' || p_operation || '|' || p_expected_version::text || '|'
          || coalesce(p_payload::text, ''),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  SELECT * INTO prior
  FROM admin_private.customer_commercial_command_receipts
  WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;

  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_selector);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    response := jsonb_build_object('status', context ->> 'status');
    RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  v_contact_method := nullif(btrim(p_payload ->> 'contactMethod'), '');
  v_preferred_time_window := nullif(btrim(p_payload ->> 'preferredTimeWindow'), '');
  v_timezone := nullif(btrim(p_payload ->> 'timezone'), '');
  v_notes := nullif(p_payload ->> 'notes', '');
  v_questionnaire_step := nullif(btrim(p_payload ->> 'questionnaireStep'), '');

  IF p_payload ? 'preferredDays' THEN
    IF jsonb_typeof(p_payload -> 'preferredDays') IS DISTINCT FROM 'array' THEN
      response := jsonb_build_object('status', 'invalid');
      RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    SELECT coalesce(array_agg(btrim(value #>> '{}') ORDER BY ordinality), '{}'::text[])
    INTO v_preferred_days
    FROM jsonb_array_elements(p_payload -> 'preferredDays') WITH ORDINALITY AS item(value, ordinality);
  ELSE
    v_preferred_days := '{}'::text[];
  END IF;

  IF v_contact_method IS NULL OR v_contact_method NOT IN ('telephone', 'video', 'either')
    OR v_timezone IS NULL
    OR char_length(v_timezone) > 64
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = v_timezone)
    OR NOT admin_private.commercial_setup_assistance_days_ok_v1(v_preferred_days)
    OR (v_preferred_time_window IS NOT NULL AND char_length(v_preferred_time_window) > 200)
    OR (v_notes IS NOT NULL AND char_length(v_notes) > 2000)
    OR (
      v_questionnaire_step IS NOT NULL
      AND v_questionnaire_step NOT IN ('business', 'hours', 'receptionist', 'calls', 'notifications', 'review')
    )
  THEN
    response := jsonb_build_object('status', 'invalid');
    RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  SELECT * INTO customer_row FROM public.customers WHERE id = customer;
  v_contact_name := nullif(btrim(coalesce(p_payload ->> 'contactName', customer_row.full_name)), '');
  v_contact_email := nullif(btrim(coalesce(p_payload ->> 'contactEmail', customer_row.email)), '');
  v_contact_phone := nullif(btrim(coalesce(p_payload ->> 'contactPhone', customer_row.phone)), '');

  IF (p_payload ? 'contactName' AND (v_contact_name IS NULL OR char_length(v_contact_name) > 120))
    OR (p_payload ? 'contactEmail' AND (
      v_contact_email IS NULL
      OR char_length(v_contact_email) > 254
      OR v_contact_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    ))
    OR (p_payload ? 'contactPhone' AND (v_contact_phone IS NULL OR char_length(v_contact_phone) > 40))
  THEN
    response := jsonb_build_object('status', 'invalid');
    RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  SELECT * INTO assistance
  FROM admin_private.commercial_setup_assistance_requests
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
  FOR UPDATE;

  IF p_operation = 'request' THEN
    IF assistance.subscription_id IS NOT NULL AND assistance.status = 'open' THEN
      already_open := true;
      response := jsonb_build_object(
        'status', 'ok',
        'operation', 'request',
        'alreadyOpen', true,
        'duplicate', false,
        'reference', context ->> 'reference',
        'recordVersion', assistance.record_version,
        'assistanceStatus', assistance.status,
        'updatedAt', assistance.updated_at,
        'assistance', admin_private.commercial_setup_assistance_customer_projection_v1(assistance)
      );
      RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;

    IF assistance.subscription_id IS NULL THEN
      IF p_expected_version <> 0 THEN
        response := jsonb_build_object('status', 'stale');
        RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
          p_request, customer, fingerprint, response
        );
      END IF;
      before_status := NULL;
      next_version := 1;
      INSERT INTO admin_private.commercial_setup_assistance_requests (
        subscription_id, customer_id, business_id, onboarding_request_id,
        record_version, status, contact_method, preferred_days, preferred_time_window,
        timezone, notes, contact_name, contact_email, contact_phone, questionnaire_step,
        created_at, updated_at
      ) VALUES (
        (context ->> 'subscriptionId')::uuid,
        customer,
        (context ->> 'businessId')::uuid,
        (context ->> 'onboardingRequestId')::uuid,
        next_version,
        'open',
        v_contact_method,
        v_preferred_days,
        v_preferred_time_window,
        v_timezone,
        v_notes,
        v_contact_name,
        v_contact_email,
        v_contact_phone,
        v_questionnaire_step,
        now_ts,
        now_ts
      )
      RETURNING * INTO assistance;
    ELSE
      IF assistance.record_version IS DISTINCT FROM p_expected_version THEN
        response := jsonb_build_object('status', 'stale', 'recordVersion', assistance.record_version);
        RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
          p_request, customer, fingerprint, response
        );
      END IF;
      before_status := assistance.status;
      next_version := assistance.record_version + 1;
      UPDATE admin_private.commercial_setup_assistance_requests AS assistance_row
      SET record_version = next_version,
          status = 'open',
          contact_method = v_contact_method,
          preferred_days = v_preferred_days,
          preferred_time_window = v_preferred_time_window,
          timezone = v_timezone,
          notes = v_notes,
          contact_name = v_contact_name,
          contact_email = v_contact_email,
          contact_phone = v_contact_phone,
          questionnaire_step = v_questionnaire_step,
          updated_at = now_ts
      WHERE assistance_row.subscription_id = assistance.subscription_id
      RETURNING * INTO assistance;
    END IF;
  ELSE
    -- update
    IF assistance.subscription_id IS NULL OR assistance.status IS DISTINCT FROM 'open' THEN
      response := jsonb_build_object('status', 'invalid');
      RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    IF assistance.customer_id IS DISTINCT FROM customer THEN
      response := jsonb_build_object('status', 'forbidden');
      RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    IF assistance.record_version IS DISTINCT FROM p_expected_version THEN
      response := jsonb_build_object('status', 'stale', 'recordVersion', assistance.record_version);
      RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    before_status := assistance.status;
    next_version := assistance.record_version + 1;
    UPDATE admin_private.commercial_setup_assistance_requests AS assistance_row
    SET record_version = next_version,
        contact_method = v_contact_method,
        preferred_days = v_preferred_days,
        preferred_time_window = v_preferred_time_window,
        timezone = v_timezone,
        notes = v_notes,
        contact_name = coalesce(v_contact_name, assistance.contact_name),
        contact_email = coalesce(v_contact_email, assistance.contact_email),
        contact_phone = coalesce(v_contact_phone, assistance.contact_phone),
        questionnaire_step = v_questionnaire_step,
        updated_at = now_ts
    WHERE assistance_row.subscription_id = assistance.subscription_id
    RETURNING * INTO assistance;
  END IF;

  INSERT INTO admin_private.commercial_setup_assistance_events (
    subscription_id, customer_id, business_id, actor_customer_id, actor_staff_id,
    request_id, operation, from_version, to_version, before_status, after_status
  ) VALUES (
    assistance.subscription_id, customer, assistance.business_id, customer, NULL,
    p_request, p_operation, p_expected_version, next_version, before_status, assistance.status
  );

  PERFORM admin_private.commercial_setup_consultation_ensure_v1(
    assistance.subscription_id,
    customer,
    assistance.business_id,
    assistance.onboarding_request_id,
    'requested',
    p_request,
    NULL
  );

  response := jsonb_build_object(
    'status', 'ok',
    'operation', p_operation,
    'alreadyOpen', already_open,
    'duplicate', false,
    'reference', context ->> 'reference',
    'recordVersion', assistance.record_version,
    'assistanceStatus', assistance.status,
    'updatedAt', assistance.updated_at,
    'assistance', admin_private.commercial_setup_assistance_customer_projection_v1(assistance)
  );
  RETURN admin_private.commercial_setup_assistance_store_receipt_v1(
    p_request, customer, fingerprint, response
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_setup_assistance_command_v1(text, uuid, text, text, integer, jsonb) IS
  'Create or update a structured setup assistance request for one owned, financially verified subscription. Does not book a consultation, confirm preferences, provision a provider, allocate a telephone number, dispatch mail, or activate a service.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_assistance_command_v1(text, uuid, text, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_assistance_command_v1(text, uuid, text, text, integer, jsonb)
  TO service_role;


-- Extend questionnaire command: ensure consultation to_arrange on successful submit.
CREATE OR REPLACE FUNCTION public.customer_portal_setup_questionnaire_command_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_operation text,
  p_expected_version integer,
  p_current_step text,
  p_answers jsonb,
  p_uncertainty jsonb,
  p_location_overrides jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  prior admin_private.customer_commercial_command_receipts;
  fingerprint text;
  draft admin_private.commercial_setup_questionnaire_drafts;
  response jsonb;
  next_version integer;
  now_ts timestamptz := pg_catalog.now();
  overrides jsonb;
  before_status text;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;

  IF p_request IS NULL
    OR p_selector IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('save', 'submit')
    OR p_expected_version IS NULL
    OR p_expected_version < 0
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := encode(
    extensions.digest(
      convert_to(
        p_selector || '|' || p_operation || '|' || p_expected_version::text || '|'
          || coalesce(p_current_step, '') || '|'
          || coalesce(p_answers::text, '') || '|'
          || coalesce(p_uncertainty::text, '') || '|'
          || coalesce(p_location_overrides::text, ''),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  SELECT * INTO prior
  FROM admin_private.customer_commercial_command_receipts
  WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;

  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_selector);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    response := jsonb_build_object('status', context ->> 'status');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  overrides := coalesce(p_location_overrides, '[]'::jsonb);
  IF NOT admin_private.commercial_setup_questionnaire_payload_ok_v1(
    p_answers, coalesce(p_uncertainty, '{}'::jsonb), overrides, p_current_step
  ) THEN
    response := jsonb_build_object('status', 'invalid');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  -- Customer location-specific editing remains deferred.
  IF jsonb_array_length(overrides) > 0 THEN
    response := jsonb_build_object('status', 'invalid');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  SELECT * INTO draft
  FROM admin_private.commercial_setup_questionnaire_drafts
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
  FOR UPDATE;

  IF draft.subscription_id IS NULL THEN
    IF p_expected_version <> 0 THEN
      response := jsonb_build_object('status', 'stale');
      RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    before_status := NULL;
    next_version := 1;
    overrides := '[]'::jsonb;
    BEGIN
      INSERT INTO admin_private.commercial_setup_questionnaire_drafts (
        subscription_id, customer_id, business_id, onboarding_request_id,
        schema_version, record_version, status, current_step, answers, uncertainty,
        location_overrides, submitted_at, actor_kind, actor_customer_id, actor_staff_id,
        created_at, updated_at
      ) VALUES (
        (context ->> 'subscriptionId')::uuid,
        customer,
        (context ->> 'businessId')::uuid,
        (context ->> 'onboardingRequestId')::uuid,
        1,
        next_version,
        CASE WHEN p_operation = 'submit' THEN 'submitted' ELSE 'draft' END,
        p_current_step,
        p_answers,
        coalesce(p_uncertainty, '{}'::jsonb),
        overrides,
        CASE WHEN p_operation = 'submit' THEN now_ts ELSE NULL END,
        'customer',
        customer,
        NULL,
        now_ts,
        now_ts
      )
      RETURNING * INTO draft;
    EXCEPTION WHEN unique_violation THEN
      SELECT * INTO draft
      FROM admin_private.commercial_setup_questionnaire_drafts
      WHERE subscription_id = (context ->> 'subscriptionId')::uuid
      FOR UPDATE;
      response := jsonb_build_object('status', 'stale', 'recordVersion', draft.record_version);
      RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END;
  ELSE
    IF draft.customer_id IS DISTINCT FROM customer THEN
      response := jsonb_build_object('status', 'forbidden');
      RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    IF draft.record_version IS DISTINCT FROM p_expected_version THEN
      response := jsonb_build_object('status', 'stale', 'recordVersion', draft.record_version);
      RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    overrides := draft.location_overrides;
    before_status := draft.status;
    next_version := draft.record_version + 1;
    UPDATE admin_private.commercial_setup_questionnaire_drafts AS draft_row
    SET record_version = next_version,
        status = CASE
          WHEN p_operation = 'submit' THEN 'submitted'
          WHEN draft.status = 'submitted'
            AND draft.answers IS NOT DISTINCT FROM p_answers
            AND draft.uncertainty IS NOT DISTINCT FROM coalesce(p_uncertainty, '{}'::jsonb)
            AND draft.location_overrides IS NOT DISTINCT FROM overrides
          THEN 'submitted'
          ELSE 'draft'
        END,
        current_step = p_current_step,
        answers = p_answers,
        uncertainty = coalesce(p_uncertainty, '{}'::jsonb),
        location_overrides = overrides,
        submitted_at = CASE
          WHEN p_operation = 'submit' THEN coalesce(draft.submitted_at, now_ts)
          WHEN draft.status = 'submitted'
            AND draft.answers IS NOT DISTINCT FROM p_answers
            AND draft.uncertainty IS NOT DISTINCT FROM coalesce(p_uncertainty, '{}'::jsonb)
            AND draft.location_overrides IS NOT DISTINCT FROM overrides
          THEN draft.submitted_at
          ELSE NULL
        END,
        actor_kind = 'customer',
        actor_customer_id = customer,
        actor_staff_id = NULL,
        updated_at = now_ts
    WHERE draft_row.subscription_id = draft.subscription_id
    RETURNING * INTO draft;
  END IF;

  INSERT INTO admin_private.commercial_setup_questionnaire_events (
    subscription_id, customer_id, business_id, actor_customer_id, actor_staff_id, request_id,
    operation, from_version, to_version, before_status, after_status, current_step
  ) VALUES (
    draft.subscription_id,
    customer,
    draft.business_id,
    customer,
    NULL,
    p_request,
    p_operation,
    p_expected_version,
    next_version,
    before_status,
    draft.status,
    draft.current_step
  );

  IF p_operation = 'submit' AND draft.status = 'submitted' THEN
    PERFORM admin_private.commercial_setup_consultation_ensure_v1(
      draft.subscription_id,
      customer,
      draft.business_id,
      draft.onboarding_request_id,
      'to_arrange',
      p_request,
      NULL
    );
  END IF;

  response := jsonb_build_object(
    'status', 'ok',
    'operation', p_operation,
    'reference', context ->> 'reference',
    'recordVersion', draft.record_version,
    'draftStatus', draft.status,
    'currentStep', draft.current_step,
    'submittedAt', draft.submitted_at,
    'updatedAt', draft.updated_at
  );
  RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
    p_request, customer, fingerprint, response
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_setup_questionnaire_command_v1(text, uuid, text, text, integer, text, jsonb, jsonb, jsonb) IS
  'Save or submit a setup questionnaire draft for one owned, financially verified subscription. Submission is consultation review only and does not confirm preferences, create configuration evidence, provision a provider, allocate a telephone number, or activate a service.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_questionnaire_command_v1(text, uuid, text, text, integer, text, jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_questionnaire_command_v1(text, uuid, text, text, integer, text, jsonb, jsonb, jsonb)
  TO service_role;


-- ---------------------------------------------------------------------------
-- 5. Admin RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_questionnaire_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  context jsonb;
  draft admin_private.commercial_setup_questionnaire_drafts;
  locations jsonb;
  events jsonb;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN NULL;
  END IF;

  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN context;
  END IF;

  SELECT * INTO draft
  FROM admin_private.commercial_setup_questionnaire_drafts
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'locationId', location.id,
    'locationName', COALESCE(NULLIF(pg_catalog.btrim(location.location_name), ''), 'Selected location')
  ) ORDER BY location.id), '[]'::jsonb)
  INTO locations
  FROM admin_private.onboarding_request_locations selected
  JOIN public.locations location ON location.id = selected.location_id
  WHERE selected.onboarding_request_id = (context ->> 'onboardingRequestId')::uuid
    AND location.business_id = (context ->> 'businessId')::uuid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'operation', event.operation,
    'fromVersion', event.from_version,
    'toVersion', event.to_version,
    'beforeStatus', event.before_status,
    'afterStatus', event.after_status,
    'currentStep', event.current_step,
    'createdAt', event.created_at,
    'actorKind', CASE WHEN event.actor_staff_id IS NOT NULL THEN 'staff' ELSE 'customer' END
  ) ORDER BY event.id DESC), '[]'::jsonb)
  INTO events
  FROM (
    SELECT *
    FROM admin_private.commercial_setup_questionnaire_events event
    WHERE event.subscription_id = (context ->> 'subscriptionId')::uuid
    ORDER BY event.id DESC
    LIMIT 20
  ) event;

  RETURN jsonb_build_object(
    'subscriptionId', (context ->> 'subscriptionId')::uuid,
    'reference', context ->> 'reference',
    'customerId', (context ->> 'customerId')::uuid,
    'businessId', (context ->> 'businessId')::uuid,
    'onboardingRequestId', (context ->> 'onboardingRequestId')::uuid,
    'selectedLocations', locations,
    'draft', CASE WHEN draft.subscription_id IS NULL THEN NULL ELSE jsonb_build_object(
      'status', draft.status,
      'schemaVersion', draft.schema_version,
      'recordVersion', draft.record_version,
      'currentStep', draft.current_step,
      'answers', draft.answers,
      'uncertainty', draft.uncertainty,
      'locationOverrides', draft.location_overrides,
      'submittedAt', draft.submitted_at,
      'updatedAt', draft.updated_at,
      'actorKind', draft.actor_kind
    ) END,
    'events', events
  );
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_questionnaire_v1(text, uuid) IS
  'Read-only Admin view of one subscription setup questionnaire draft, recent events, and authorised locations. Does not confirm preferences, activate a service, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_questionnaire_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_questionnaire_v1(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_questionnaire_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_expected_version integer,
  p_current_step text,
  p_answers jsonb,
  p_uncertainty jsonb,
  p_location_overrides jsonb
) RETURNS jsonb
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
  draft admin_private.commercial_setup_questionnaire_drafts;
  v_overrides jsonb;
  next_version integer;
  before_status text;
  now_ts timestamptz := pg_catalog.now();
  outcome jsonb;
  owned_override_count integer;
  override_count integer;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;

  IF p_request IS NULL
    OR p_subscription IS NULL
    OR p_expected_version IS NULL
    OR p_expected_version < 0
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := md5(jsonb_build_object(
    'operation', 'admin_save',
    'subscription', p_subscription,
    'expectedVersion', p_expected_version,
    'currentStep', p_current_step,
    'answers', p_answers,
    'uncertainty', p_uncertainty,
    'locationOverrides', p_location_overrides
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

  PERFORM 1 FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context);
    RETURN context;
  END IF;

  v_overrides := coalesce(p_location_overrides, '[]'::jsonb);
  IF NOT admin_private.commercial_setup_questionnaire_payload_ok_v1(
    p_answers, coalesce(p_uncertainty, '{}'::jsonb), v_overrides, p_current_step
  ) THEN
    outcome := jsonb_build_object('status', 'invalid');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  override_count := jsonb_array_length(v_overrides);
  IF override_count > 0 THEN
    SELECT count(*)::integer INTO owned_override_count
    FROM jsonb_array_elements(v_overrides) AS item(value)
    JOIN admin_private.onboarding_request_locations selected
      ON selected.location_id = (item.value ->> 'locationId')::uuid
     AND selected.onboarding_request_id = (context ->> 'onboardingRequestId')::uuid
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = (context ->> 'businessId')::uuid;
    IF owned_override_count IS DISTINCT FROM override_count THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'location');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
  END IF;

  SELECT * INTO draft
  FROM admin_private.commercial_setup_questionnaire_drafts
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  IF draft.subscription_id IS NULL THEN
    IF p_expected_version <> 0 THEN
      outcome := jsonb_build_object('status', 'stale');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    before_status := NULL;
    next_version := 1;
    INSERT INTO admin_private.commercial_setup_questionnaire_drafts (
      subscription_id, customer_id, business_id, onboarding_request_id,
      schema_version, record_version, status, current_step, answers, uncertainty,
      location_overrides, submitted_at, actor_kind, actor_customer_id, actor_staff_id,
      created_at, updated_at
    ) VALUES (
      (context ->> 'subscriptionId')::uuid,
      (context ->> 'customerId')::uuid,
      (context ->> 'businessId')::uuid,
      (context ->> 'onboardingRequestId')::uuid,
      1, next_version, 'draft', p_current_step, p_answers, coalesce(p_uncertainty, '{}'::jsonb),
      v_overrides, NULL, 'staff', NULL, actor, now_ts, now_ts
    )
    RETURNING * INTO draft;
  ELSE
    IF draft.record_version IS DISTINCT FROM p_expected_version THEN
      outcome := jsonb_build_object('status', 'stale', 'recordVersion', draft.record_version);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF override_count = 0 THEN
      v_overrides := draft.location_overrides;
    END IF;
    before_status := draft.status;
    next_version := draft.record_version + 1;
    UPDATE admin_private.commercial_setup_questionnaire_drafts AS draft_row
    SET record_version = next_version,
        status = CASE WHEN draft.status = 'submitted' THEN 'submitted' ELSE 'draft' END,
        current_step = p_current_step,
        answers = p_answers,
        uncertainty = coalesce(p_uncertainty, '{}'::jsonb),
        location_overrides = v_overrides,
        actor_kind = 'staff',
        actor_customer_id = NULL,
        actor_staff_id = actor,
        updated_at = now_ts
    WHERE draft_row.subscription_id = draft.subscription_id
    RETURNING * INTO draft;
  END IF;

  INSERT INTO admin_private.commercial_setup_questionnaire_events (
    subscription_id, customer_id, business_id, actor_customer_id, actor_staff_id, request_id,
    operation, from_version, to_version, before_status, after_status, current_step
  ) VALUES (
    draft.subscription_id, draft.customer_id, draft.business_id, NULL, actor, p_request,
    'admin_save', p_expected_version, next_version, before_status, draft.status, draft.current_step
  );

  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', 'admin_save',
    'recordVersion', draft.record_version,
    'draftStatus', draft.status,
    'currentStep', draft.current_step,
    'updatedAt', draft.updated_at
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_questionnaire_command_v1(text, uuid, uuid, integer, text, jsonb, jsonb, jsonb) IS
  'Admin-assisted save of a setup questionnaire draft (admin_save). Does not submit as customer confirmation, confirm preferences, provision a provider, allocate a number, dispatch mail, call Retell, or activate a service.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_questionnaire_command_v1(text, uuid, uuid, integer, text, jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_questionnaire_command_v1(text, uuid, uuid, integer, text, jsonb, jsonb, jsonb)
  TO service_role;


CREATE OR REPLACE FUNCTION public.admin_commercial_setup_consultation_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_operation text,
  p_expected_version integer,
  p_payload jsonb
) RETURNS jsonb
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
  consultation admin_private.commercial_setup_consultations;
  draft admin_private.commercial_setup_questionnaire_drafts;
  before_status text;
  next_version integer;
  now_ts timestamptz := pg_catalog.now();
  outcome jsonb;
  v_arranged_at timestamptz;
  v_arranged_timezone text;
  v_contact_method text;
  v_meeting_details text;
  v_customer_notes text;
  v_internal_notes text;
  v_outstanding_information text;
  v_agreed_next_actions text;
  v_reviewed_version integer;
  v_cancel_reason text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;

  IF p_request IS NULL
    OR p_subscription IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('arrange', 'reschedule', 'complete', 'cancel', 'mark_reschedule_required')
    OR p_expected_version IS NULL
    OR p_expected_version < 0
    OR p_payload IS NULL
    OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 16000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := md5(jsonb_build_object(
    'operation', p_operation,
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

  PERFORM 1 FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context);
    RETURN context;
  END IF;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  IF consultation.subscription_id IS NULL THEN
    IF p_expected_version <> 0 THEN
      outcome := jsonb_build_object('status', 'stale');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    before_status := NULL;
    next_version := 1;
  ELSE
    IF consultation.record_version IS DISTINCT FROM p_expected_version THEN
      outcome := jsonb_build_object('status', 'stale', 'recordVersion', consultation.record_version);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    before_status := consultation.status;
    next_version := consultation.record_version + 1;
  END IF;

  IF p_operation IN ('arrange', 'reschedule') THEN
    BEGIN
      v_arranged_at := (p_payload ->> 'arrangedAt')::timestamptz;
    EXCEPTION WHEN others THEN
      v_arranged_at := NULL;
    END;
    v_arranged_timezone := nullif(btrim(p_payload ->> 'arrangedTimezone'), '');
    v_contact_method := nullif(btrim(p_payload ->> 'contactMethod'), '');
    v_meeting_details := nullif(p_payload ->> 'meetingDetails', '');
    v_customer_notes := nullif(p_payload ->> 'customerNotes', '');
    IF v_arranged_at IS NULL
      OR v_arranged_timezone IS NULL OR char_length(v_arranged_timezone) > 64
      OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = v_arranged_timezone)
      OR v_contact_method IS NULL OR v_contact_method NOT IN ('telephone', 'video', 'either')
      OR (v_meeting_details IS NOT NULL AND char_length(v_meeting_details) > 2000)
      OR (v_customer_notes IS NOT NULL AND char_length(v_customer_notes) > 2000)
      OR (
        p_operation = 'arrange'
        AND consultation.subscription_id IS NOT NULL
        AND consultation.status NOT IN ('to_arrange', 'requested', 'reschedule_required', 'cancelled')
      )
      OR (
        p_operation = 'reschedule'
        AND (
          consultation.subscription_id IS NULL
          OR consultation.status NOT IN ('arranged', 'reschedule_required')
        )
      )
    THEN
      outcome := jsonb_build_object('status', 'invalid');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF consultation.subscription_id IS NULL THEN
      INSERT INTO admin_private.commercial_setup_consultations (
        subscription_id, customer_id, business_id, onboarding_request_id,
        record_version, status, arranged_at, arranged_timezone, contact_method,
        meeting_details, customer_notes, arranged_by_staff_id, created_at, updated_at
      ) VALUES (
        (context ->> 'subscriptionId')::uuid,
        (context ->> 'customerId')::uuid,
        (context ->> 'businessId')::uuid,
        (context ->> 'onboardingRequestId')::uuid,
        next_version, 'arranged', v_arranged_at, v_arranged_timezone, v_contact_method,
        v_meeting_details, v_customer_notes, actor, now_ts, now_ts
      )
      RETURNING * INTO consultation;
    ELSE
      UPDATE admin_private.commercial_setup_consultations AS consultation_row
      SET record_version = next_version,
          status = 'arranged',
          arranged_at = v_arranged_at,
          arranged_timezone = v_arranged_timezone,
          contact_method = v_contact_method,
          meeting_details = v_meeting_details,
          customer_notes = v_customer_notes,
          arranged_by_staff_id = actor,
          cancelled_at = NULL,
          cancel_reason = NULL,
          completed_at = NULL,
          completed_by_staff_id = NULL,
          updated_at = now_ts
      WHERE consultation_row.subscription_id = consultation.subscription_id
      RETURNING * INTO consultation;
    END IF;

  ELSIF p_operation = 'complete' THEN
    BEGIN
      v_reviewed_version := NULLIF(p_payload ->> 'reviewedQuestionnaireVersion', '')::integer;
    EXCEPTION WHEN others THEN
      v_reviewed_version := NULL;
    END;
    v_outstanding_information := nullif(p_payload ->> 'outstandingInformation', '');
    v_agreed_next_actions := nullif(p_payload ->> 'agreedNextActions', '');
    v_internal_notes := nullif(p_payload ->> 'internalNotes', '');
    IF consultation.subscription_id IS NULL
      OR consultation.status IS DISTINCT FROM 'arranged'
      OR v_reviewed_version IS NULL OR v_reviewed_version < 1
      OR (v_outstanding_information IS NOT NULL AND char_length(v_outstanding_information) > 4000)
      OR (v_agreed_next_actions IS NOT NULL AND char_length(v_agreed_next_actions) > 4000)
      OR (v_internal_notes IS NOT NULL AND char_length(v_internal_notes) > 4000)
    THEN
      outcome := jsonb_build_object('status', 'invalid');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;

    SELECT * INTO draft
    FROM admin_private.commercial_setup_questionnaire_drafts
    WHERE subscription_id = consultation.subscription_id
    FOR SHARE;
    IF draft.subscription_id IS NULL THEN
      outcome := jsonb_build_object('status', 'invalid');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF draft.record_version IS DISTINCT FROM v_reviewed_version THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'questionnaire_version');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;

    UPDATE admin_private.commercial_setup_consultations AS consultation_row
    SET record_version = next_version,
        status = 'completed',
        reviewed_questionnaire_version = v_reviewed_version,
        outstanding_information = v_outstanding_information,
        agreed_next_actions = v_agreed_next_actions,
        internal_notes = v_internal_notes,
        completed_at = now_ts,
        completed_by_staff_id = actor,
        updated_at = now_ts
    WHERE consultation_row.subscription_id = consultation.subscription_id
    RETURNING * INTO consultation;

  ELSIF p_operation = 'cancel' THEN
    v_cancel_reason := nullif(btrim(p_payload ->> 'cancelReason'), '');
    IF consultation.subscription_id IS NULL
      OR v_cancel_reason IS NULL OR char_length(v_cancel_reason) > 1000
      OR consultation.status IN ('completed', 'cancelled')
    THEN
      outcome := jsonb_build_object('status', 'invalid');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    UPDATE admin_private.commercial_setup_consultations AS consultation_row
    SET record_version = next_version,
        status = 'cancelled',
        cancelled_at = now_ts,
        cancel_reason = v_cancel_reason,
        completed_at = NULL,
        completed_by_staff_id = NULL,
        updated_at = now_ts
    WHERE consultation_row.subscription_id = consultation.subscription_id
    RETURNING * INTO consultation;

  ELSE
    -- mark_reschedule_required
    IF consultation.subscription_id IS NULL
      OR consultation.status IS DISTINCT FROM 'arranged'
    THEN
      outcome := jsonb_build_object('status', 'invalid');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    UPDATE admin_private.commercial_setup_consultations AS consultation_row
    SET record_version = next_version,
        status = 'reschedule_required',
        updated_at = now_ts
    WHERE consultation_row.subscription_id = consultation.subscription_id
    RETURNING * INTO consultation;
  END IF;

  INSERT INTO admin_private.commercial_setup_consultation_events (
    subscription_id, customer_id, business_id, actor_staff_id, request_id,
    operation, from_version, to_version, before_status, after_status
  ) VALUES (
    consultation.subscription_id, consultation.customer_id, consultation.business_id,
    actor, p_request, p_operation, consultation.record_version - 1, consultation.record_version,
    before_status, consultation.status
  );

  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', p_operation,
    'recordVersion', consultation.record_version,
    'consultationStatus', consultation.status,
    'arrangedAt', consultation.arranged_at,
    'completedAt', consultation.completed_at,
    'updatedAt', consultation.updated_at
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_consultation_command_v1(text, uuid, uuid, text, integer, jsonb) IS
  'Admin arrange/reschedule/complete/cancel/mark_reschedule_required for setup consultations. Explicit evidence only. Does not auto-complete from questionnaire submit, confirm preferences, activate a service, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_consultation_command_v1(text, uuid, uuid, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_consultation_command_v1(text, uuid, uuid, text, integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_assistance_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_operation text,
  p_expected_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  assistance admin_private.commercial_setup_assistance_requests;
  context jsonb;
  before_status text;
  next_version integer;
  now_ts timestamptz := pg_catalog.now();
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;

  IF p_request IS NULL
    OR p_subscription IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('resolve', 'cancel')
    OR p_expected_version IS NULL
    OR p_expected_version < 1
    OR p_payload IS NULL
    OR jsonb_typeof(p_payload) <> 'object'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := md5(jsonb_build_object(
    'operation', p_operation,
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

  SELECT * INTO assistance
  FROM admin_private.commercial_setup_assistance_requests
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  IF assistance.subscription_id IS NULL OR assistance.status IS DISTINCT FROM 'open' THEN
    outcome := jsonb_build_object('status', 'invalid');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  PERFORM 1 FROM public.commercial_subscriptions WHERE id = assistance.subscription_id FOR UPDATE;
  context := admin_private.commercial_setup_admin_context_v1(assistance.subscription_id);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context);
    RETURN context;
  END IF;

  IF assistance.record_version IS DISTINCT FROM p_expected_version THEN
    outcome := jsonb_build_object('status', 'stale', 'recordVersion', assistance.record_version);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  before_status := assistance.status;
  next_version := assistance.record_version + 1;
  UPDATE admin_private.commercial_setup_assistance_requests AS assistance_row
  SET record_version = next_version,
      status = CASE WHEN p_operation = 'resolve' THEN 'resolved' ELSE 'cancelled' END,
      updated_at = now_ts
  WHERE assistance_row.subscription_id = assistance.subscription_id
  RETURNING * INTO assistance;

  INSERT INTO admin_private.commercial_setup_assistance_events (
    subscription_id, customer_id, business_id, actor_customer_id, actor_staff_id,
    request_id, operation, from_version, to_version, before_status, after_status
  ) VALUES (
    assistance.subscription_id, assistance.customer_id, assistance.business_id,
    NULL, actor, p_request, p_operation, p_expected_version, next_version,
    before_status, assistance.status
  );

  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', p_operation,
    'recordVersion', assistance.record_version,
    'assistanceStatus', assistance.status,
    'updatedAt', assistance.updated_at
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_assistance_command_v1(text, uuid, uuid, text, integer, jsonb) IS
  'Admin resolve or cancel an open setup assistance request. Does not confirm preferences, activate a service, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_assistance_command_v1(text, uuid, uuid, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_assistance_command_v1(text, uuid, uuid, text, integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_assistance_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  context jsonb;
  assistance admin_private.commercial_setup_assistance_requests;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN NULL;
  END IF;

  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN context;
  END IF;

  SELECT * INTO assistance
  FROM admin_private.commercial_setup_assistance_requests
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid;

  RETURN jsonb_build_object(
    'subscriptionId', (context ->> 'subscriptionId')::uuid,
    'customerId', (context ->> 'customerId')::uuid,
    'businessId', (context ->> 'businessId')::uuid,
    'onboardingRequestId', (context ->> 'onboardingRequestId')::uuid,
    'status', assistance.status,
    'recordVersion', assistance.record_version,
    'contactMethod', assistance.contact_method,
    'preferredDays', to_jsonb(assistance.preferred_days),
    'preferredTimeWindow', assistance.preferred_time_window,
    'timezone', assistance.timezone,
    'notes', assistance.notes,
    'contactName', assistance.contact_name,
    'contactEmail', assistance.contact_email,
    'contactPhone', assistance.contact_phone,
    'questionnaireStep', assistance.questionnaire_step,
    'createdAt', assistance.created_at,
    'updatedAt', assistance.updated_at
  );
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_assistance_v1(text, uuid) IS
  'Read-only Admin view of one subscription setup assistance request. Does not confirm preferences, activate a service, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_assistance_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_assistance_v1(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_consultation_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  context jsonb;
  consultation admin_private.commercial_setup_consultations;
  events jsonb;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN NULL;
  END IF;

  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN context;
  END IF;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'operation', event.operation,
    'fromVersion', event.from_version,
    'toVersion', event.to_version,
    'beforeStatus', event.before_status,
    'afterStatus', event.after_status,
    'createdAt', event.created_at
  ) ORDER BY event.id DESC), '[]'::jsonb)
  INTO events
  FROM (
    SELECT *
    FROM admin_private.commercial_setup_consultation_events event
    WHERE event.subscription_id = (context ->> 'subscriptionId')::uuid
    ORDER BY event.id DESC
    LIMIT 20
  ) event;

  RETURN jsonb_build_object(
    'subscriptionId', (context ->> 'subscriptionId')::uuid,
    'customerId', (context ->> 'customerId')::uuid,
    'businessId', (context ->> 'businessId')::uuid,
    'onboardingRequestId', (context ->> 'onboardingRequestId')::uuid,
    'status', consultation.status,
    'recordVersion', consultation.record_version,
    'arrangedAt', consultation.arranged_at,
    'arrangedTimezone', consultation.arranged_timezone,
    'contactMethod', consultation.contact_method,
    'meetingDetails', consultation.meeting_details,
    'customerNotes', consultation.customer_notes,
    'internalNotes', consultation.internal_notes,
    'outstandingInformation', consultation.outstanding_information,
    'agreedNextActions', consultation.agreed_next_actions,
    'reviewedQuestionnaireVersion', consultation.reviewed_questionnaire_version,
    'completedAt', consultation.completed_at,
    'cancelledAt', consultation.cancelled_at,
    'cancelReason', consultation.cancel_reason,
    'updatedAt', consultation.updated_at,
    'events', events
  );
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_consultation_v1(text, uuid) IS
  'Read-only Admin view of one subscription setup consultation, including internal notes and a recent events summary. Does not confirm preferences, activate a service, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_consultation_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_consultation_v1(text, uuid) TO service_role;


-- ---------------------------------------------------------------------------
-- 6. Enrich admin_commercial_setup_queue_v1
-- ---------------------------------------------------------------------------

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
      admin_private.commercial_setup_handover_v1(subscription.id) AS item,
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
        WHEN consultation.status = 'completed' THEN 'consultation_completed'
        WHEN consultation.status = 'arranged' THEN 'consultation_arranged'
        WHEN assistance.status = 'open' THEN 'assistance_requested'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required') THEN 'consultation_to_arrange'
        WHEN draft.status = 'submitted' THEN 'submitted_for_review'
        WHEN draft.status = 'draft' THEN 'questionnaire_in_progress'
        ELSE 'awaiting_questionnaire'
      END AS setup_filter,
      CASE
        WHEN consultation.status = 'completed' THEN NULL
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
  'Read-only Admin queue of paid Telloya and Complete subscriptions that are not operationally active. Adds questionnaire, assistance and consultation status fields plus a derived setupFilter and next meaningful action. It does not itself provision a service, confirm preferences, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_queue_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_queue_v1(text) TO service_role;

COMMIT;
