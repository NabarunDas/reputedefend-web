BEGIN;
-- TELLOYA-SETUP-04 — versioned final preference review, customer confirmation,
-- and technical configuration readiness derivation.
-- Source-only. Do not apply this file to hosted DEV or Production without
-- independent owner verification. Do not edit or replay applied migrations.
-- Confirmation does not write commercial_location_preferences, does not call Retell,
-- does not allocate a telephone number, does not dispatch mail, and
-- does not activate a service.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE admin_private.commercial_setup_preference_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  onboarding_request_id uuid NOT NULL REFERENCES public.onboarding_requests(id),
  review_version integer NOT NULL CHECK (review_version > 0),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version > 0),
  status text NOT NULL CHECK (status IN (
    'draft', 'ready_for_review', 'confirmed', 'change_requested', 'superseded'
  )),
  questionnaire_record_version integer NOT NULL CHECK (questionnaire_record_version > 0),
  consultation_record_version integer NOT NULL CHECK (consultation_record_version > 0),
  reviewed_questionnaire_version integer NOT NULL CHECK (reviewed_questionnaire_version > 0),
  answers jsonb NOT NULL,
  uncertainty jsonb NOT NULL DEFAULT '{}'::jsonb,
  location_overrides jsonb NOT NULL DEFAULT '[]'::jsonb,
  completeness jsonb NOT NULL,
  outstanding_information text,
  agreed_next_actions text,
  prepared_by_staff_id uuid,
  published_at timestamptz,
  published_by_staff_id uuid,
  confirmed_at timestamptz,
  confirmed_by_customer_id uuid,
  superseded_at timestamptz,
  superseded_by_review_version integer,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_preference_reviews_subscription_version_uid
    UNIQUE (subscription_id, review_version),
  CONSTRAINT commercial_setup_preference_reviews_answers_object
    CHECK (jsonb_typeof(answers) = 'object'),
  CONSTRAINT commercial_setup_preference_reviews_uncertainty_object
    CHECK (jsonb_typeof(uncertainty) = 'object'),
  CONSTRAINT commercial_setup_preference_reviews_overrides_array
    CHECK (jsonb_typeof(location_overrides) = 'array'),
  CONSTRAINT commercial_setup_preference_reviews_completeness_object
    CHECK (jsonb_typeof(completeness) = 'object'),
  CONSTRAINT commercial_setup_preference_reviews_text_bounds CHECK (
    (outstanding_information IS NULL OR char_length(outstanding_information) <= 4000)
    AND (agreed_next_actions IS NULL OR char_length(agreed_next_actions) <= 4000)
  )
);

CREATE UNIQUE INDEX commercial_setup_preference_reviews_one_working_idx
  ON admin_private.commercial_setup_preference_reviews (subscription_id)
  WHERE status IN ('draft', 'ready_for_review', 'change_requested');

CREATE UNIQUE INDEX commercial_setup_preference_reviews_one_confirmed_idx
  ON admin_private.commercial_setup_preference_reviews (subscription_id)
  WHERE status = 'confirmed';

CREATE INDEX commercial_setup_preference_reviews_customer_idx
  ON admin_private.commercial_setup_preference_reviews (customer_id, subscription_id);

ALTER TABLE admin_private.commercial_setup_preference_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_setup_preference_reviews FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_setup_preference_reviews
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.commercial_setup_preference_review_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  review_id uuid NOT NULL
    REFERENCES admin_private.commercial_setup_preference_reviews(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  actor_customer_id uuid,
  actor_staff_id uuid,
  request_id uuid,
  operation text NOT NULL CHECK (operation IN (
    'prepare', 'save_draft', 'publish', 'confirm', 'request_changes', 'revise', 'supersede'
  )),
  from_record_version integer NOT NULL,
  to_record_version integer NOT NULL,
  from_review_version integer,
  to_review_version integer NOT NULL,
  before_status text,
  after_status text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX commercial_setup_preference_review_events_review_idx
  ON admin_private.commercial_setup_preference_review_events (review_id, id);

ALTER TABLE admin_private.commercial_setup_preference_review_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_setup_preference_review_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_setup_preference_review_events
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.commercial_setup_preference_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id uuid NOT NULL
    REFERENCES admin_private.commercial_setup_preference_reviews(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  review_version integer NOT NULL CHECK (review_version > 0),
  notes text NOT NULL CHECK (char_length(btrim(notes)) > 0 AND char_length(notes) <= 4000),
  status text NOT NULL CHECK (status IN ('open', 'addressed')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  addressed_at timestamptz,
  addressed_by_review_version integer
);

CREATE INDEX commercial_setup_preference_change_requests_subscription_idx
  ON admin_private.commercial_setup_preference_change_requests (subscription_id, created_at);

ALTER TABLE admin_private.commercial_setup_preference_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_setup_preference_change_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_setup_preference_change_requests
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE admin_private.commercial_setup_configuration_readiness (
  subscription_id uuid PRIMARY KEY
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  review_id uuid NOT NULL
    REFERENCES admin_private.commercial_setup_preference_reviews(id),
  review_version integer NOT NULL CHECK (review_version > 0),
  status text NOT NULL CHECK (status IN ('input_ready', 'input_blocked')),
  missing_technical_prerequisites jsonb NOT NULL DEFAULT '[]'::jsonb,
  configuration_input jsonb NOT NULL,
  derived_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_configuration_readiness_prereq_array
    CHECK (jsonb_typeof(missing_technical_prerequisites) = 'array'),
  CONSTRAINT commercial_setup_configuration_readiness_input_object
    CHECK (jsonb_typeof(configuration_input) = 'object')
);

ALTER TABLE admin_private.commercial_setup_configuration_readiness ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_setup_configuration_readiness FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_setup_configuration_readiness
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.commercial_setup_preference_reviews IS
  'Immutable versioned snapshots of proposed final receptionist preferences. Customer confirmation does not provision a provider or activate a service.';
COMMENT ON TABLE admin_private.commercial_setup_configuration_readiness IS
  'Derived technical configuration input from a confirmed preference snapshot. Never a live provider configuration.';

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_present_v1(p_value jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_value IS NULL OR p_value = 'null'::jsonb THEN false
    WHEN jsonb_typeof(p_value) = 'string' THEN btrim(p_value #>> '{}') <> ''
    WHEN jsonb_typeof(p_value) = 'array' THEN jsonb_array_length(p_value) > 0
    WHEN jsonb_typeof(p_value) = 'object' THEN p_value <> '{}'::jsonb
    WHEN jsonb_typeof(p_value) = 'boolean' THEN true
    WHEN jsonb_typeof(p_value) = 'number' THEN true
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_present_v1(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_approved_faqs_v1(p_answers jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'question', btrim(entry ->> 'question'),
    'answer', btrim(entry ->> 'answer')
  )), '[]'::jsonb)
  FROM jsonb_array_elements(COALESCE(p_answers -> 'business' -> 'faqs', '[]'::jsonb)) AS entry
  WHERE jsonb_typeof(entry) = 'object'
    AND btrim(COALESCE(entry ->> 'question', '')) <> ''
    AND btrim(COALESCE(entry ->> 'answer', '')) <> '';
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_approved_faqs_v1(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_completeness_v1(
  p_answers jsonb,
  p_uncertainty jsonb,
  p_questionnaire_version integer,
  p_reviewed_questionnaire_version integer
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  blocking jsonb := '[]'::jsonb;
  incomplete jsonb := '[]'::jsonb;
  optional_items jsonb := '[]'::jsonb;
  required_paths text[] := ARRAY[
    'business.tradingName',
    'hours.timezone',
    'hours.openingHours',
    'receptionist.personality',
    'receptionist.voicePresentation',
    'receptionist.spokenLanguage',
    'calls.newEnquiries',
    'notifications.primaryRecipientName',
    'notifications.primaryRecipientEmail'
  ];
  required_labels text[] := ARRAY[
    'Trading name',
    'Timezone',
    'Opening hours',
    'Receptionist personality',
    'Preferred voice',
    'Primary language',
    'New enquiry handling',
    'Primary notification name',
    'Primary notification email'
  ];
  optional_paths text[] := ARRAY[
    'business.website',
    'business.servicesNotProvided',
    'business.otherKnowledge',
    'hours.exceptionalHours',
    'hours.holidayNotes',
    'hours.urgentRules',
    'receptionist.accent',
    'receptionist.receptionistName',
    'receptionist.greeting',
    'calls.specialInstructions',
    'notifications.urgentNotification'
  ];
  optional_labels text[] := ARRAY[
    'Website',
    'Services not provided',
    'Other useful knowledge',
    'Holiday and exceptional hours',
    'Holiday notes',
    'Emergency availability',
    'Preferred accent',
    'Receptionist name',
    'Welcome greeting',
    'Special call instructions',
    'Urgent notification preference'
  ];
  idx integer;
  path text;
  value jsonb;
  uncertain boolean;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RETURN jsonb_build_object(
      'blocking', jsonb_build_array(jsonb_build_object(
        'path', 'answers', 'label', 'Preference answers', 'reason', 'missing'
      )),
      'incomplete', '[]'::jsonb,
      'optional', '[]'::jsonb,
      'publishable', false
    );
  END IF;

  FOR idx IN 1 .. array_length(required_paths, 1) LOOP
    path := required_paths[idx];
    value := p_answers #> string_to_array(path, '.');
    uncertain := COALESCE((p_uncertainty ->> path)::boolean, false)
      OR (p_uncertainty ? path);
    IF NOT admin_private.commercial_setup_preference_present_v1(value) THEN
      blocking := blocking || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', required_labels[idx], 'reason', 'missing'
      ));
    ELSIF uncertain THEN
      blocking := blocking || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', required_labels[idx], 'reason', 'uncertain'
      ));
    END IF;
  END LOOP;

  FOR idx IN 1 .. array_length(optional_paths, 1) LOOP
    path := optional_paths[idx];
    value := p_answers #> string_to_array(path, '.');
    uncertain := COALESCE((p_uncertainty ->> path)::boolean, false) OR (p_uncertainty ? path);
    IF uncertain THEN
      incomplete := incomplete || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', optional_labels[idx], 'reason', 'uncertain'
      ));
    ELSIF NOT admin_private.commercial_setup_preference_present_v1(value) THEN
      optional_items := optional_items || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', optional_labels[idx], 'reason', 'optional_empty'
      ));
    END IF;
  END LOOP;

  IF p_questionnaire_version IS DISTINCT FROM p_reviewed_questionnaire_version THEN
    incomplete := incomplete || jsonb_build_array(jsonb_build_object(
      'path', 'questionnaire.version',
      'label', 'Questionnaire version',
      'reason', 'consultation_evidence_mismatch'
    ));
  END IF;

  RETURN jsonb_build_object(
    'blocking', blocking,
    'incomplete', incomplete,
    'optional', optional_items,
    'publishable', jsonb_array_length(blocking) = 0
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_completeness_v1(jsonb, jsonb, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_configuration_input_v1(
  p_review admin_private.commercial_setup_preference_reviews,
  p_confirmed_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  prefs jsonb;
  missing jsonb;
  publishable boolean;
BEGIN
  prefs := p_review.answers;
  prefs := jsonb_set(prefs, '{business,faqs}', admin_private.commercial_setup_approved_faqs_v1(p_review.answers), true);
  missing := jsonb_build_array(
    'retell_agent',
    'provider_voice_id',
    'telephone_number_allocation',
    'forwarding_instructions',
    'operator_attested_configuration'
  );
  publishable := COALESCE((p_review.completeness ->> 'publishable')::boolean, false);
  RETURN jsonb_build_object(
    'schemaVersion', 1,
    'source', 'customer_confirmed_preference_review',
    'reviewId', p_review.id,
    'reviewVersion', p_review.review_version,
    'questionnaireRecordVersion', p_review.questionnaire_record_version,
    'consultationRecordVersion', p_review.consultation_record_version,
    'confirmedAt', p_confirmed_at,
    'customerPreferences', prefs,
    'locationOverrides', p_review.location_overrides,
    'providerSettings', jsonb_build_object(
      'voiceProvider', NULL,
      'agentId', NULL,
      'telephoneNumber', NULL
    ),
    'missingTechnicalPrerequisites', missing,
    'preferenceCompleteness', p_review.completeness,
    'provisioningAllowed', false,
    'activationAllowed', false,
    'inputStatus', CASE WHEN publishable THEN 'input_ready' ELSE 'input_blocked' END
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_configuration_input_v1(admin_private.commercial_setup_preference_reviews, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_customer_projection_v1(
  p_review admin_private.commercial_setup_preference_reviews
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF p_review.id IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_review.status NOT IN ('ready_for_review', 'confirmed', 'change_requested') THEN
    RETURN jsonb_build_object(
      'status', 'preparing',
      'reviewVersion', p_review.review_version,
      'recordVersion', p_review.record_version
    );
  END IF;
  RETURN jsonb_build_object(
    'status', p_review.status,
    'reviewVersion', p_review.review_version,
    'recordVersion', p_review.record_version,
    'answers', p_review.answers,
    'uncertainty', p_review.uncertainty,
    'locationOverrides', p_review.location_overrides,
    'outstandingInformation', p_review.outstanding_information,
    'agreedNextActions', p_review.agreed_next_actions,
    'publishedAt', p_review.published_at,
    'confirmedAt', p_review.confirmed_at
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_customer_projection_v1(admin_private.commercial_setup_preference_reviews)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_working_v1(p_subscription uuid)
RETURNS admin_private.commercial_setup_preference_reviews
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  review admin_private.commercial_setup_preference_reviews;
BEGIN
  SELECT * INTO review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription
    AND status IN ('draft', 'ready_for_review', 'change_requested')
  ORDER BY review_version DESC
  LIMIT 1;
  IF review.id IS NOT NULL THEN
    RETURN review;
  END IF;
  SELECT * INTO review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription
    AND status = 'confirmed'
  ORDER BY review_version DESC
  LIMIT 1;
  RETURN review;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_working_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_event_v1(
  p_review admin_private.commercial_setup_preference_reviews,
  p_actor_customer uuid,
  p_actor_staff uuid,
  p_request uuid,
  p_operation text,
  p_from_record integer,
  p_from_review integer,
  p_before_status text,
  p_reason text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO admin_private.commercial_setup_preference_review_events (
    review_id, subscription_id, customer_id, business_id,
    actor_customer_id, actor_staff_id, request_id, operation,
    from_record_version, to_record_version, from_review_version, to_review_version,
    before_status, after_status, reason
  ) VALUES (
    p_review.id, p_review.subscription_id, p_review.customer_id, p_review.business_id,
    p_actor_customer, p_actor_staff, p_request, p_operation,
    p_from_record, p_review.record_version, p_from_review, p_review.review_version,
    p_before_status, p_review.status, p_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_event_v1(
  admin_private.commercial_setup_preference_reviews, uuid, uuid, uuid, text, integer, integer, text, text
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_derive_readiness_v1(
  p_review admin_private.commercial_setup_preference_reviews,
  p_confirmed_at timestamptz
) RETURNS admin_private.commercial_setup_configuration_readiness
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  input jsonb;
  row admin_private.commercial_setup_configuration_readiness;
  publishable boolean;
BEGIN
  input := admin_private.commercial_setup_configuration_input_v1(p_review, p_confirmed_at);
  publishable := COALESCE((p_review.completeness ->> 'publishable')::boolean, false);
  INSERT INTO admin_private.commercial_setup_configuration_readiness (
    subscription_id, review_id, review_version, status,
    missing_technical_prerequisites, configuration_input, derived_at
  ) VALUES (
    p_review.subscription_id,
    p_review.id,
    p_review.review_version,
    CASE WHEN publishable THEN 'input_ready' ELSE 'input_blocked' END,
    input -> 'missingTechnicalPrerequisites',
    input,
    p_confirmed_at
  )
  ON CONFLICT (subscription_id) DO UPDATE
    SET review_id = EXCLUDED.review_id,
        review_version = EXCLUDED.review_version,
        status = EXCLUDED.status,
        missing_technical_prerequisites = EXCLUDED.missing_technical_prerequisites,
        configuration_input = EXCLUDED.configuration_input,
        derived_at = EXCLUDED.derived_at
  RETURNING * INTO row;
  RETURN row;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_derive_readiness_v1(
  admin_private.commercial_setup_preference_reviews, timestamptz
) FROM PUBLIC, anon, authenticated, service_role;


-- ---------------------------------------------------------------------------
-- 3. Customer RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.customer_portal_setup_preference_review_v1(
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
  review admin_private.commercial_setup_preference_reviews;
  change_request admin_private.commercial_setup_preference_change_requests;
  readiness admin_private.commercial_setup_configuration_readiness;
  consultation admin_private.commercial_setup_consultations;
  customer_state text;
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

  review := admin_private.commercial_setup_preference_working_v1((context ->> 'subscriptionId')::uuid);
  IF review.id IS NOT NULL AND review.customer_id IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid;

  SELECT * INTO change_request
  FROM admin_private.commercial_setup_preference_change_requests
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND customer_id = customer
    AND status = 'open'
  ORDER BY created_at DESC
  LIMIT 1;

  SELECT * INTO readiness
  FROM admin_private.commercial_setup_configuration_readiness
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid;

  IF review.id IS NULL THEN
    customer_state := CASE
      WHEN consultation.status = 'completed' THEN 'preparing'
      ELSE 'none'
    END;
  ELSIF review.status = 'ready_for_review' THEN
    customer_state := 'ready_for_review';
  ELSIF review.status = 'change_requested' THEN
    customer_state := 'change_requested';
  ELSIF review.status = 'confirmed' THEN
    customer_state := CASE
      WHEN readiness.subscription_id IS NOT NULL THEN 'preparing_receptionist'
      ELSE 'confirmed'
    END;
  ELSE
    customer_state := 'preparing';
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'product', context ->> 'product',
    'customerState', customer_state,
    'review', admin_private.commercial_setup_preference_customer_projection_v1(review),
    'openChangeRequest', CASE
      WHEN change_request.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'reviewVersion', change_request.review_version,
        'notes', change_request.notes,
        'createdAt', change_request.created_at
      )
    END,
    'confirmedAt', CASE WHEN review.status = 'confirmed' THEN review.confirmed_at ELSE NULL END
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_setup_preference_review_v1(text, text) IS
  'Read-only customer projection of the current final preference review. Never returns internal notes, staff identifiers, or provider configuration. Does not confirm preferences by itself.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_preference_review_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_preference_review_v1(text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.customer_portal_setup_preference_review_command_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_operation text,
  p_expected_review_version integer,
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
  review admin_private.commercial_setup_preference_reviews;
  previous admin_private.commercial_setup_preference_reviews;
  response jsonb;
  now_ts timestamptz := pg_catalog.now();
  before_status text;
  v_notes text;
  readiness admin_private.commercial_setup_configuration_readiness;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;

  IF p_request IS NULL
    OR p_selector IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('confirm', 'request_changes')
    OR p_expected_review_version IS NULL
    OR p_expected_review_version < 1
    OR p_payload IS NULL
    OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := encode(
    extensions.digest(
      convert_to(
        p_selector || '|' || p_operation || '|' || p_expected_review_version::text || '|'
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
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  PERFORM 1 FROM public.commercial_subscriptions
  WHERE id = (context ->> 'subscriptionId')::uuid
  FOR UPDATE;

  SELECT * INTO review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND review_version = p_expected_review_version
  FOR UPDATE;

  IF review.id IS NULL THEN
    response := jsonb_build_object('status', 'stale');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;
  IF review.customer_id IS DISTINCT FROM customer THEN
    response := jsonb_build_object('status', 'forbidden');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;
  IF review.status = 'superseded' OR review.review_version IS DISTINCT FROM p_expected_review_version THEN
    response := jsonb_build_object('status', 'stale', 'reviewVersion', review.review_version);
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;
  IF review.status IS DISTINCT FROM 'ready_for_review' THEN
    response := jsonb_build_object('status', 'invalid', 'reason', 'not_ready', 'reviewStatus', review.status);
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  before_status := review.status;

  IF p_operation = 'request_changes' THEN
    v_notes := nullif(btrim(p_payload ->> 'notes'), '');
    IF v_notes IS NULL OR char_length(v_notes) > 4000 THEN
      response := jsonb_build_object('status', 'invalid', 'reason', 'notes');
      RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    UPDATE admin_private.commercial_setup_preference_reviews AS review_row
    SET status = 'change_requested',
        record_version = review.record_version + 1,
        updated_at = now_ts
    WHERE review_row.id = review.id
    RETURNING * INTO review;
    INSERT INTO admin_private.commercial_setup_preference_change_requests (
      review_id, subscription_id, customer_id, review_version, notes, status, created_at
    ) VALUES (
      review.id, review.subscription_id, customer, review.review_version, v_notes, 'open', now_ts
    );
    PERFORM admin_private.commercial_setup_preference_event_v1(
      review, customer, NULL, p_request, 'request_changes',
      review.record_version - 1, review.review_version, before_status, v_notes
    );
    response := jsonb_build_object(
      'status', 'ok',
      'operation', 'request_changes',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status
    );
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  SELECT * INTO previous
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = review.subscription_id
    AND status = 'confirmed'
    AND id IS DISTINCT FROM review.id
  FOR UPDATE;
  IF previous.id IS NOT NULL THEN
    UPDATE admin_private.commercial_setup_preference_reviews AS previous_row
    SET status = 'superseded',
        record_version = previous.record_version + 1,
        superseded_at = now_ts,
        superseded_by_review_version = review.review_version,
        updated_at = now_ts
    WHERE previous_row.id = previous.id
    RETURNING * INTO previous;
    PERFORM admin_private.commercial_setup_preference_event_v1(
      previous, customer, NULL, p_request, 'supersede',
      previous.record_version - 1, previous.review_version, 'confirmed', 'replaced_by_later_confirmation'
    );
  END IF;

  UPDATE admin_private.commercial_setup_preference_reviews AS review_row
  SET status = 'confirmed',
      record_version = review.record_version + 1,
      confirmed_at = now_ts,
      confirmed_by_customer_id = customer,
      updated_at = now_ts
  WHERE review_row.id = review.id
  RETURNING * INTO review;

  PERFORM admin_private.commercial_setup_preference_event_v1(
    review, customer, NULL, p_request, 'confirm',
    review.record_version - 1, review.review_version, before_status, NULL
  );

  readiness := admin_private.commercial_setup_preference_derive_readiness_v1(review, now_ts);

  response := jsonb_build_object(
    'status', 'ok',
    'operation', 'confirm',
    'reviewVersion', review.review_version,
    'recordVersion', review.record_version,
    'reviewStatus', review.status,
    'confirmedAt', review.confirmed_at,
    'readinessStatus', readiness.status
  );
  RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
    p_request, customer, fingerprint, response
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb) IS
  'Customer confirm or request-changes for a published preference review version. Confirmation derives configuration readiness input only. It does not write commercial_location_preferences, call Retell, allocate a number, dispatch mail, or activate a service.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb)
  TO service_role;


-- ---------------------------------------------------------------------------
-- 4. Admin RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_preference_review_v1(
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
  consultation admin_private.commercial_setup_consultations;
  review admin_private.commercial_setup_preference_reviews;
  versions jsonb;
  change_requests jsonb;
  readiness admin_private.commercial_setup_configuration_readiness;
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
  WHERE subscription_id = p_subscription;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = p_subscription;

  review := admin_private.commercial_setup_preference_working_v1(p_subscription);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', row.id,
    'reviewVersion', row.review_version,
    'recordVersion', row.record_version,
    'status', row.status,
    'questionnaireRecordVersion', row.questionnaire_record_version,
    'consultationRecordVersion', row.consultation_record_version,
    'reviewedQuestionnaireVersion', row.reviewed_questionnaire_version,
    'publishedAt', row.published_at,
    'confirmedAt', row.confirmed_at,
    'supersededByReviewVersion', row.superseded_by_review_version,
    'createdAt', row.created_at,
    'updatedAt', row.updated_at
  ) ORDER BY row.review_version), '[]'::jsonb)
  INTO versions
  FROM admin_private.commercial_setup_preference_reviews row
  WHERE row.subscription_id = p_subscription;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id,
    'reviewVersion', item.review_version,
    'notes', item.notes,
    'status', item.status,
    'createdAt', item.created_at,
    'addressedAt', item.addressed_at,
    'addressedByReviewVersion', item.addressed_by_review_version
  ) ORDER BY item.created_at), '[]'::jsonb)
  INTO change_requests
  FROM admin_private.commercial_setup_preference_change_requests item
  WHERE item.subscription_id = p_subscription;

  SELECT * INTO readiness
  FROM admin_private.commercial_setup_configuration_readiness
  WHERE subscription_id = p_subscription;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'operation', event.operation,
    'fromRecordVersion', event.from_record_version,
    'toRecordVersion', event.to_record_version,
    'fromReviewVersion', event.from_review_version,
    'toReviewVersion', event.to_review_version,
    'beforeStatus', event.before_status,
    'afterStatus', event.after_status,
    'reason', event.reason,
    'createdAt', event.created_at
  ) ORDER BY event.id), '[]'::jsonb)
  INTO events
  FROM admin_private.commercial_setup_preference_review_events event
  WHERE event.subscription_id = p_subscription;

  RETURN jsonb_build_object(
    'status', 'ready',
    'subscriptionId', context ->> 'subscriptionId',
    'reference', context ->> 'reference',
    'consultationStatus', CASE WHEN consultation.subscription_id IS NULL THEN 'none' ELSE consultation.status END,
    'consultationRecordVersion', consultation.record_version,
    'reviewedQuestionnaireVersion', consultation.reviewed_questionnaire_version,
    'outstandingInformation', consultation.outstanding_information,
    'agreedNextActions', consultation.agreed_next_actions,
    'questionnaireRecordVersion', draft.record_version,
    'questionnaireStatus', CASE WHEN draft.subscription_id IS NULL THEN 'none' ELSE draft.status END,
    'currentQuestionnaireAnswers', draft.answers,
    'currentQuestionnaireUncertainty', draft.uncertainty,
    'currentLocationOverrides', draft.location_overrides,
    'review', CASE WHEN review.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', review.id,
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'status', review.status,
      'questionnaireRecordVersion', review.questionnaire_record_version,
      'consultationRecordVersion', review.consultation_record_version,
      'reviewedQuestionnaireVersion', review.reviewed_questionnaire_version,
      'answers', review.answers,
      'uncertainty', review.uncertainty,
      'locationOverrides', review.location_overrides,
      'completeness', review.completeness,
      'outstandingInformation', review.outstanding_information,
      'agreedNextActions', review.agreed_next_actions,
      'publishedAt', review.published_at,
      'confirmedAt', review.confirmed_at,
      'updatedAt', review.updated_at
    ) END,
    'versions', versions,
    'changeRequests', change_requests,
    'configurationReadiness', CASE WHEN readiness.subscription_id IS NULL THEN NULL ELSE jsonb_build_object(
      'status', readiness.status,
      'reviewVersion', readiness.review_version,
      'missingTechnicalPrerequisites', readiness.missing_technical_prerequisites,
      'configurationInput', readiness.configuration_input,
      'derivedAt', readiness.derived_at
    ) END,
    'events', events
  );
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_preference_review_v1(text, uuid) IS
  'Admin read of the current preference review workspace. Does not publish, confirm, provision, or activate.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_preference_review_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_preference_review_v1(text, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_preference_review_command_v1(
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
  draft admin_private.commercial_setup_questionnaire_drafts;
  consultation admin_private.commercial_setup_consultations;
  review admin_private.commercial_setup_preference_reviews;
  working admin_private.commercial_setup_preference_reviews;
  outcome jsonb;
  now_ts timestamptz := pg_catalog.now();
  before_status text;
  next_review integer;
  v_answers jsonb;
  v_uncertainty jsonb;
  v_overrides jsonb;
  v_outstanding text;
  v_next_actions text;
  v_completeness jsonb;
  override_count integer;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;

  IF p_request IS NULL
    OR p_subscription IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('prepare', 'save_draft', 'publish', 'revise')
    OR p_expected_version IS NULL
    OR p_expected_version < 0
    OR p_payload IS NULL
    OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 64000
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

  SELECT * INTO draft
  FROM admin_private.commercial_setup_questionnaire_drafts
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  SELECT * INTO working
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription
    AND status IN ('draft', 'ready_for_review', 'change_requested')
  FOR UPDATE;

  IF consultation.subscription_id IS NULL OR consultation.status IS DISTINCT FROM 'completed' THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'consultation');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF draft.subscription_id IS NULL THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'questionnaire');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF p_operation = 'prepare' THEN
    IF working.id IS NOT NULL AND working.status = 'draft' THEN
      IF working.record_version IS DISTINCT FROM p_expected_version THEN
        outcome := jsonb_build_object('status', 'stale', 'recordVersion', working.record_version, 'reviewVersion', working.review_version);
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      v_completeness := admin_private.commercial_setup_preference_completeness_v1(
        draft.answers, draft.uncertainty, draft.record_version, consultation.reviewed_questionnaire_version
      );
      UPDATE admin_private.commercial_setup_preference_reviews AS review_row
      SET record_version = working.record_version + 1,
          questionnaire_record_version = draft.record_version,
          consultation_record_version = consultation.record_version,
          reviewed_questionnaire_version = consultation.reviewed_questionnaire_version,
          answers = draft.answers,
          uncertainty = draft.uncertainty,
          location_overrides = draft.location_overrides,
          completeness = v_completeness,
          outstanding_information = consultation.outstanding_information,
          agreed_next_actions = consultation.agreed_next_actions,
          prepared_by_staff_id = actor,
          updated_at = now_ts
      WHERE review_row.id = working.id
      RETURNING * INTO review;
      PERFORM admin_private.commercial_setup_preference_event_v1(
        review, NULL, actor, p_request, 'prepare',
        working.record_version, review.review_version, working.status, 'refresh_from_questionnaire'
      );
    ELSIF working.id IS NOT NULL THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'working_exists', 'reviewStatus', working.status);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    ELSE
      IF p_expected_version <> 0 THEN
        outcome := jsonb_build_object('status', 'stale');
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      SELECT COALESCE(MAX(review_version), 0) + 1 INTO next_review
      FROM admin_private.commercial_setup_preference_reviews
      WHERE subscription_id = p_subscription;
      v_completeness := admin_private.commercial_setup_preference_completeness_v1(
        draft.answers, draft.uncertainty, draft.record_version, consultation.reviewed_questionnaire_version
      );
      INSERT INTO admin_private.commercial_setup_preference_reviews (
        subscription_id, customer_id, business_id, onboarding_request_id,
        review_version, record_version, status,
        questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
        answers, uncertainty, location_overrides, completeness,
        outstanding_information, agreed_next_actions, prepared_by_staff_id,
        created_at, updated_at
      ) VALUES (
        (context ->> 'subscriptionId')::uuid,
        (context ->> 'customerId')::uuid,
        (context ->> 'businessId')::uuid,
        (context ->> 'onboardingRequestId')::uuid,
        next_review, 1, 'draft',
        draft.record_version, consultation.record_version, consultation.reviewed_questionnaire_version,
        draft.answers, draft.uncertainty, draft.location_overrides, v_completeness,
        consultation.outstanding_information, consultation.agreed_next_actions, actor,
        now_ts, now_ts
      )
      RETURNING * INTO review;
      PERFORM admin_private.commercial_setup_preference_event_v1(
        review, NULL, actor, p_request, 'prepare', 0, NULL, NULL, NULL
      );
    END IF;
    outcome := jsonb_build_object(
      'status', 'ok',
      'operation', 'prepare',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status,
      'completeness', review.completeness
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF working.id IS NULL THEN
    outcome := jsonb_build_object('status', 'stale');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF working.record_version IS DISTINCT FROM p_expected_version THEN
    outcome := jsonb_build_object('status', 'stale', 'recordVersion', working.record_version, 'reviewVersion', working.review_version);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF p_operation = 'save_draft' THEN
    IF working.status IS DISTINCT FROM 'draft' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'not_draft', 'reviewStatus', working.status);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    v_answers := COALESCE(p_payload -> 'answers', working.answers);
    v_uncertainty := COALESCE(p_payload -> 'uncertainty', working.uncertainty);
    v_overrides := COALESCE(p_payload -> 'locationOverrides', working.location_overrides);
    v_outstanding := COALESCE(nullif(p_payload ->> 'outstandingInformation', ''), working.outstanding_information);
    v_next_actions := COALESCE(nullif(p_payload ->> 'agreedNextActions', ''), working.agreed_next_actions);
    IF jsonb_typeof(v_overrides) <> 'array'
      OR NOT admin_private.commercial_setup_questionnaire_payload_ok_v1(
        v_answers, v_uncertainty, v_overrides, 'review'
      )
    THEN
      outcome := jsonb_build_object('status', 'invalid');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    override_count := jsonb_array_length(v_overrides);
    IF override_count > 0 THEN
      SELECT count(*)::integer INTO override_count
      FROM jsonb_array_elements(v_overrides) AS item(value)
      JOIN admin_private.onboarding_request_locations selected
        ON selected.location_id = (item.value ->> 'locationId')::uuid
       AND selected.onboarding_request_id = working.onboarding_request_id
      JOIN public.locations location
        ON location.id = selected.location_id
       AND location.business_id = working.business_id;
      IF override_count IS DISTINCT FROM jsonb_array_length(v_overrides) THEN
        outcome := jsonb_build_object('status', 'invalid', 'reason', 'location');
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
    END IF;
    v_completeness := admin_private.commercial_setup_preference_completeness_v1(
      v_answers, v_uncertainty, working.questionnaire_record_version, working.reviewed_questionnaire_version
    );
    UPDATE admin_private.commercial_setup_preference_reviews AS review_row
    SET record_version = working.record_version + 1,
        answers = v_answers,
        uncertainty = v_uncertainty,
        location_overrides = v_overrides,
        completeness = v_completeness,
        outstanding_information = v_outstanding,
        agreed_next_actions = v_next_actions,
        prepared_by_staff_id = actor,
        updated_at = now_ts
    WHERE review_row.id = working.id
    RETURNING * INTO review;
    PERFORM admin_private.commercial_setup_preference_event_v1(
      review, NULL, actor, p_request, 'save_draft',
      working.record_version, review.review_version, working.status, NULL
    );
    outcome := jsonb_build_object(
      'status', 'ok',
      'operation', 'save_draft',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status,
      'completeness', review.completeness
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF p_operation = 'publish' THEN
    IF working.status IS DISTINCT FROM 'draft' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'not_draft', 'reviewStatus', working.status);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    v_completeness := admin_private.commercial_setup_preference_completeness_v1(
      working.answers, working.uncertainty, working.questionnaire_record_version, working.reviewed_questionnaire_version
    );
    IF NOT COALESCE((v_completeness ->> 'publishable')::boolean, false) THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'blocking', 'completeness', v_completeness);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    UPDATE admin_private.commercial_setup_preference_reviews AS review_row
    SET status = 'ready_for_review',
        record_version = working.record_version + 1,
        completeness = v_completeness,
        published_at = now_ts,
        published_by_staff_id = actor,
        updated_at = now_ts
    WHERE review_row.id = working.id
    RETURNING * INTO review;
    PERFORM admin_private.commercial_setup_preference_event_v1(
      review, NULL, actor, p_request, 'publish',
      working.record_version, review.review_version, working.status, NULL
    );
    outcome := jsonb_build_object(
      'status', 'ok',
      'operation', 'publish',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  -- revise: supersede change_requested working version and open a new draft.
  IF working.status IS DISTINCT FROM 'change_requested' THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'not_change_requested', 'reviewStatus', working.status);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  before_status := working.status;
  UPDATE admin_private.commercial_setup_preference_reviews AS review_row
  SET status = 'superseded',
      record_version = working.record_version + 1,
      superseded_at = now_ts,
      superseded_by_review_version = working.review_version + 1,
      updated_at = now_ts
  WHERE review_row.id = working.id
  RETURNING * INTO working;
  PERFORM admin_private.commercial_setup_preference_event_v1(
    working, NULL, actor, p_request, 'supersede',
    working.record_version - 1, working.review_version, before_status, 'revised_after_change_request'
  );
  UPDATE admin_private.commercial_setup_preference_change_requests
  SET status = 'addressed',
      addressed_at = now_ts,
      addressed_by_review_version = working.review_version + 1
  WHERE subscription_id = p_subscription
    AND status = 'open';

  SELECT COALESCE(MAX(review_version), 0) + 1 INTO next_review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription;
  v_completeness := admin_private.commercial_setup_preference_completeness_v1(
    working.answers, working.uncertainty, working.questionnaire_record_version, working.reviewed_questionnaire_version
  );
  INSERT INTO admin_private.commercial_setup_preference_reviews (
    subscription_id, customer_id, business_id, onboarding_request_id,
    review_version, record_version, status,
    questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
    answers, uncertainty, location_overrides, completeness,
    outstanding_information, agreed_next_actions, prepared_by_staff_id,
    created_at, updated_at
  ) VALUES (
    working.subscription_id, working.customer_id, working.business_id, working.onboarding_request_id,
    next_review, 1, 'draft',
    working.questionnaire_record_version, working.consultation_record_version, working.reviewed_questionnaire_version,
    working.answers, working.uncertainty, working.location_overrides, v_completeness,
    working.outstanding_information, working.agreed_next_actions, actor,
    now_ts, now_ts
  )
  RETURNING * INTO review;
  PERFORM admin_private.commercial_setup_preference_event_v1(
    review, NULL, actor, p_request, 'revise', 0, working.review_version, NULL, 'from_change_request'
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', 'revise',
    'reviewVersion', review.review_version,
    'recordVersion', review.record_version,
    'reviewStatus', review.status,
    'supersededReviewVersion', working.review_version
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb) IS
  'Admin prepare, save_draft, publish, or revise a preference review snapshot. Requires completed consultation. Does not confirm customer preferences, write commercial_location_preferences, call Retell, allocate a number, dispatch mail, or activate a service.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb)
  TO service_role;


-- ---------------------------------------------------------------------------
-- 5. Queue enrichment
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
      'preferenceReviewStatus', built.preference_review_status,
      'preferenceReviewVersion', built.preference_review_version,
      'preferenceReviewRecordVersion', built.preference_review_record_version,
      'configurationReadinessStatus', built.configuration_readiness_status,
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
        WHEN review.id IS NULL THEN 'none'
        ELSE review.status
      END AS preference_review_status,
      review.review_version AS preference_review_version,
      review.record_version AS preference_review_record_version,
      readiness.status AS configuration_readiness_status,
      CASE
        WHEN readiness.status = 'input_ready' THEN 'preparing_receptionist'
        WHEN review.status = 'confirmed' THEN 'preferences_confirmed'
        WHEN review.status = 'change_requested' THEN 'preferences_change_requested'
        WHEN review.status = 'ready_for_review' THEN 'preferences_ready_for_review'
        WHEN review.status = 'draft' OR consultation.status = 'completed' THEN 'preferences_preparing'
        WHEN consultation.status = 'arranged' THEN 'consultation_arranged'
        WHEN assistance.status = 'open' THEN 'assistance_requested'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required') THEN 'consultation_to_arrange'
        WHEN draft.status = 'submitted' THEN 'submitted_for_review'
        WHEN draft.status = 'draft' THEN 'questionnaire_in_progress'
        ELSE 'awaiting_questionnaire'
      END AS setup_filter,
      CASE
        WHEN readiness.status = 'input_ready' THEN 'Configuration input ready — do not provision yet'
        WHEN review.status = 'confirmed' THEN 'Preferences confirmed — prepare receptionist input'
        WHEN review.status = 'change_requested' THEN 'Review requested preference changes'
        WHEN review.status = 'ready_for_review' THEN 'Waiting for customer preference confirmation'
        WHEN review.status = 'draft' THEN 'Finish final preferences for customer review'
        WHEN consultation.status = 'completed' THEN 'Prepare final preferences'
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
    LEFT JOIN LATERAL (
      SELECT working.*
      FROM admin_private.commercial_setup_preference_reviews working
      WHERE working.subscription_id = subscription.id
        AND working.status IN ('draft', 'ready_for_review', 'change_requested', 'confirmed')
      ORDER BY CASE working.status
        WHEN 'change_requested' THEN 1
        WHEN 'ready_for_review' THEN 2
        WHEN 'draft' THEN 3
        WHEN 'confirmed' THEN 4
        ELSE 5
      END, working.review_version DESC
      LIMIT 1
    ) review ON true
    LEFT JOIN admin_private.commercial_setup_configuration_readiness readiness
      ON readiness.subscription_id = subscription.id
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
  'Read-only Admin queue of paid Telloya and Complete subscriptions that are not operationally active. Adds questionnaire, assistance, consultation and preference-review status plus a derived setupFilter and next meaningful action. It does not itself provision a service, confirm preferences, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_queue_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_queue_v1(text) TO service_role;


-- ---------------------------------------------------------------------------
-- 6. Draft communication templates (not approved, not dispatched)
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
    'SETUP_PREFERENCES_READY', 'SETUP_PREFERENCES_CONFIRMED'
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
    'SETUP_PREFERENCES_READY', 'SETUP_PREFERENCES_CONFIRMED'
  ));

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES
(
  'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 1, 'Setup assistance acknowledgement',
  'We have your Telloya setup help request',
  E'Hello,\n\nThank you for asking for help setting up your Telloya receptionist. A member of the setup team will review your request and contact you using the details you provided.\n\nThis message does not book an appointment or turn your receptionist on.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya',
  'DRAFT',
  'Catalogue row for setup assistance acknowledgement. Approval uses the settings command. Do not dispatch from this migration.'
),
(
  'SETUP_CONSULTATION_ARRANGED', 1, 'Setup consultation arranged',
  'Your Telloya setup consultation is arranged',
  E'Hello,\n\nYour setup consultation is arranged for the time and method agreed with your setup team. Please use the details shown in Setup Centre.\n\nThis is not a booking engine confirmation, a payment step, or service activation.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya',
  'DRAFT',
  'Catalogue row for consultation arranged notice. Approval uses the settings command. Do not dispatch from this migration.'
),
(
  'SETUP_CONSULTATION_RESCHEDULED', 1, 'Setup consultation rescheduled',
  'Your Telloya setup consultation has been rescheduled',
  E'Hello,\n\nYour setup consultation has been moved to the new time agreed with your setup team. The previous time no longer applies. Current details are shown in Setup Centre.\n\nThis is not service activation.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya',
  'DRAFT',
  'Catalogue row for consultation rescheduled notice. Approval uses the settings command. Do not dispatch from this migration.'
),
(
  'SETUP_CONSULTATION_CANCELLED', 1, 'Setup consultation cancelled',
  'Your Telloya setup consultation has been cancelled',
  E'Hello,\n\nYour setup consultation has been cancelled. Your questionnaire answers remain saved. Your setup team will contact you when a new conversation should be arranged.\n\nThis page and this message do not invent available appointment times.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya',
  'DRAFT',
  'Catalogue row for consultation cancelled notice. Approval uses the settings command. Do not dispatch from this migration.'
),
(
  'SETUP_PREFERENCES_READY', 1, 'Final preferences ready for review',
  'Your AI receptionist is ready for your review',
  E'Hello,\n\nYour receptionist is taking shape. We have brought together your business information and agreed preferences. Please review the details in Setup Centre so we can prepare your receptionist for the next stage.\n\nConfirming your preferences does not turn the receptionist on and does not take a further payment.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya',
  'DRAFT',
  'Catalogue row for preference-review ready notice. Approval uses the settings command. Do not dispatch from this migration.'
),
(
  'SETUP_PREFERENCES_CONFIRMED', 1, 'Customer preferences confirmed',
  'We have your confirmed Telloya receptionist preferences',
  E'Hello,\n\nThank you. Your receptionist preferences are confirmed. Technical setup comes next. This is not yet an operational receptionist and no telephone number has been allocated.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya',
  'DRAFT',
  'Catalogue row for preference-confirmed notice. Approval uses the settings command. Do not dispatch from this migration.'
);

COMMIT;
