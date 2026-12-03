BEGIN;
-- TELLOYA-SETUP-02 — customer setup questionnaire drafts and portal RPCs.
-- Source-only. Do not apply this file to hosted DEV or Production without
-- independent owner verification. Do not edit or replay applied migrations.
-- Draft answers are not confirmed commercial preferences, configuration,
-- provider provisioning, telephone allocation, or service activation.
-- Submission is for consultation review only.

CREATE TABLE admin_private.commercial_setup_questionnaire_drafts (
  subscription_id uuid PRIMARY KEY
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  onboarding_request_id uuid NOT NULL REFERENCES public.onboarding_requests(id),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version > 0),
  status text NOT NULL CHECK (status IN ('draft', 'submitted')),
  current_step text NOT NULL CHECK (current_step IN (
    'business', 'hours', 'receptionist', 'calls', 'notifications', 'review'
  )),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  uncertainty jsonb NOT NULL DEFAULT '{}'::jsonb,
  location_overrides jsonb NOT NULL DEFAULT '[]'::jsonb,
  submitted_at timestamptz NULL,
  actor_kind text NOT NULL CHECK (actor_kind IN ('customer')),
  actor_customer_id uuid NOT NULL REFERENCES public.customers(id),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_questionnaire_drafts_answers_object
    CHECK (jsonb_typeof(answers) = 'object'),
  CONSTRAINT commercial_setup_questionnaire_drafts_uncertainty_object
    CHECK (jsonb_typeof(uncertainty) = 'object'),
  CONSTRAINT commercial_setup_questionnaire_drafts_overrides_array
    CHECK (jsonb_typeof(location_overrides) = 'array'),
  CONSTRAINT commercial_setup_questionnaire_drafts_answers_size
    CHECK (octet_length(answers::text) <= 48000),
  CONSTRAINT commercial_setup_questionnaire_drafts_uncertainty_size
    CHECK (octet_length(uncertainty::text) <= 4000),
  CONSTRAINT commercial_setup_questionnaire_drafts_overrides_size
    CHECK (octet_length(location_overrides::text) <= 16000),
  CONSTRAINT commercial_setup_questionnaire_drafts_submit_consistency CHECK (
    (status = 'draft' AND submitted_at IS NULL)
    OR (status = 'submitted' AND submitted_at IS NOT NULL)
  )
);

CREATE TABLE admin_private.commercial_setup_questionnaire_events (
  id bigserial PRIMARY KEY,
  subscription_id uuid NOT NULL
    REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  actor_customer_id uuid NOT NULL,
  request_id uuid NULL,
  operation text NOT NULL CHECK (operation IN ('save', 'submit')),
  from_version integer NOT NULL CHECK (from_version >= 0),
  to_version integer NOT NULL CHECK (to_version > 0),
  before_status text NULL,
  after_status text NOT NULL CHECK (after_status IN ('draft', 'submitted')),
  current_step text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_setup_questionnaire_events_version_order
    CHECK (to_version = from_version + 1)
);

CREATE UNIQUE INDEX commercial_setup_questionnaire_events_request_uidx
  ON admin_private.commercial_setup_questionnaire_events (request_id)
  WHERE request_id IS NOT NULL;

CREATE INDEX commercial_setup_questionnaire_events_subscription_idx
  ON admin_private.commercial_setup_questionnaire_events (subscription_id, created_at DESC);

ALTER TABLE admin_private.commercial_setup_questionnaire_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.commercial_setup_questionnaire_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_setup_questionnaire_drafts
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.commercial_setup_questionnaire_events
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE admin_private.commercial_setup_questionnaire_events_id_seq
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_questionnaire_payload_ok_v1(
  p_answers jsonb,
  p_uncertainty jsonb,
  p_location_overrides jsonb,
  p_current_step text
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  section text;
  key text;
  uncertainty_key text;
  uncertainty_count integer := 0;
BEGIN
  IF p_current_step IS NULL OR p_current_step NOT IN (
    'business', 'hours', 'receptionist', 'calls', 'notifications', 'review'
  ) THEN
    RETURN false;
  END IF;
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object'
    OR octet_length(p_answers::text) > 48000
  THEN
    RETURN false;
  END IF;
  IF p_uncertainty IS NULL OR jsonb_typeof(p_uncertainty) <> 'object'
    OR octet_length(p_uncertainty::text) > 4000
  THEN
    RETURN false;
  END IF;
  IF p_location_overrides IS NULL OR jsonb_typeof(p_location_overrides) <> 'array'
    OR octet_length(p_location_overrides::text) > 16000
    OR jsonb_array_length(p_location_overrides) > 20
  THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_location_overrides) WITH ORDINALITY AS item(value, ordinality)
    WHERE jsonb_typeof(item.value) <> 'object'
       OR NOT (item.value ? 'locationId')
       OR NOT (item.value ? 'locationName')
       OR jsonb_typeof(item.value -> 'locationId') <> 'string'
       OR jsonb_typeof(item.value -> 'locationName') <> 'string'
       OR (item.value ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       OR char_length(btrim(item.value ->> 'locationName')) < 1
       OR char_length(btrim(item.value ->> 'locationName')) > 120
       OR EXISTS (
         SELECT 1
         FROM jsonb_object_keys(item.value) AS keys(key)
         WHERE keys.key NOT IN ('locationId', 'locationName', 'hours', 'calls')
       )
       OR (
         item.value ? 'hours'
         AND jsonb_typeof(item.value -> 'hours') IS DISTINCT FROM 'null'
         AND (
           jsonb_typeof(item.value -> 'hours') <> 'object'
           OR NOT admin_private.commercial_setup_questionnaire_payload_ok_v1(
             jsonb_build_object('hours', item.value -> 'hours'),
             '{}'::jsonb,
             '[]'::jsonb,
             'hours'
           )
         )
       )
       OR (
         item.value ? 'calls'
         AND jsonb_typeof(item.value -> 'calls') IS DISTINCT FROM 'null'
         AND (
           jsonb_typeof(item.value -> 'calls') <> 'object'
           OR NOT admin_private.commercial_setup_questionnaire_payload_ok_v1(
             jsonb_build_object('calls', item.value -> 'calls'),
             '{}'::jsonb,
             '[]'::jsonb,
             'calls'
           )
         )
       )
  ) THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT lower(item.value ->> 'locationId')
    FROM jsonb_array_elements(p_location_overrides) AS item(value)
    GROUP BY 1
    HAVING count(*) > 1
  ) THEN
    RETURN false;
  END IF;

  FOR section IN SELECT jsonb_object_keys(p_answers)
  LOOP
    IF section NOT IN ('business', 'hours', 'receptionist', 'calls', 'notifications') THEN
      RETURN false;
    END IF;
    IF jsonb_typeof(p_answers -> section) IS DISTINCT FROM 'object' THEN
      RETURN false;
    END IF;
  END LOOP;

  IF p_answers ? 'business' THEN
    FOR key IN SELECT jsonb_object_keys(p_answers -> 'business')
    LOOP
      IF key NOT IN (
        'tradingName', 'customerFacingName', 'website', 'description', 'servicesProvided',
        'areasCovered', 'servicesNotProvided', 'faqs', 'otherKnowledge'
      ) THEN
        RETURN false;
      END IF;
    END LOOP;
    IF (p_answers -> 'business' ? 'faqs')
      AND (
        jsonb_typeof(p_answers #>'{business,faqs}') <> 'array'
        OR jsonb_array_length(p_answers #>'{business,faqs}') > 12
      )
    THEN
      RETURN false;
    END IF;
  END IF;

  IF p_answers ? 'hours' THEN
    FOR key IN SELECT jsonb_object_keys(p_answers -> 'hours')
    LOOP
      IF key NOT IN (
        'timezone', 'openingHours', 'exceptionalHours', 'holidayNotes',
        'callbackWindows', 'outOfHours', 'urgentRules'
      ) THEN
        RETURN false;
      END IF;
    END LOOP;
    IF (p_answers -> 'hours' ? 'openingHours')
      AND jsonb_typeof(p_answers #>'{hours,openingHours}') IS DISTINCT FROM 'null'
      AND (
        jsonb_typeof(p_answers #>'{hours,openingHours}') <> 'array'
        OR jsonb_array_length(p_answers #>'{hours,openingHours}') <> 7
      )
    THEN
      RETURN false;
    END IF;
  END IF;

  IF p_answers ? 'receptionist' THEN
    FOR key IN SELECT jsonb_object_keys(p_answers -> 'receptionist')
    LOOP
      IF key NOT IN (
        'voicePresentation', 'accent', 'spokenLanguage', 'additionalLanguages', 'personality',
        'receptionistName', 'greeting', 'pronunciationNotes', 'communicationPreferences'
      ) THEN
        RETURN false;
      END IF;
    END LOOP;
    IF (p_answers #>> '{receptionist,voicePresentation}') IS NOT NULL
      AND (p_answers #>> '{receptionist,voicePresentation}') NOT IN ('female', 'male', 'no_preference')
    THEN
      RETURN false;
    END IF;
    IF (p_answers #>> '{receptionist,personality}') IS NOT NULL
      AND (p_answers #>> '{receptionist,personality}') NOT IN ('friendly', 'professional', 'calm', 'reassuring')
    THEN
      RETURN false;
    END IF;
    IF (p_answers -> 'receptionist' ? 'additionalLanguages')
      AND (
        jsonb_typeof(p_answers #>'{receptionist,additionalLanguages}') <> 'array'
        OR jsonb_array_length(p_answers #>'{receptionist,additionalLanguages}') > 4
      )
    THEN
      RETURN false;
    END IF;
  END IF;

  IF p_answers ? 'calls' THEN
    FOR key IN SELECT jsonb_object_keys(p_answers -> 'calls')
    LOOP
      IF key NOT IN (
        'newEnquiries', 'existingCustomers', 'urgentEnquiries', 'callbackRequests', 'complaints',
        'salesUnwanted', 'unanswerable', 'escalation', 'specialInstructions', 'enquiryDetails',
        'directContactRules'
      ) THEN
        RETURN false;
      END IF;
    END LOOP;
    IF (p_answers -> 'calls' ? 'enquiryDetails') THEN
      IF jsonb_typeof(p_answers #>'{calls,enquiryDetails}') <> 'array'
        OR jsonb_array_length(p_answers #>'{calls,enquiryDetails}') > 8
      THEN
        RETURN false;
      END IF;
      IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_answers #>'{calls,enquiryDetails}') AS item(value)
        WHERE jsonb_typeof(item.value) <> 'string'
           OR char_length(btrim(item.value #>> '{}')) < 3
           OR char_length(btrim(item.value #>> '{}')) > 80
      ) THEN
        RETURN false;
      END IF;
      IF EXISTS (
        SELECT 1
        FROM (
          SELECT lower(btrim(item.value #>> '{}')) AS normalised
          FROM jsonb_array_elements(p_answers #>'{calls,enquiryDetails}') AS item(value)
        ) normalised
        GROUP BY normalised.normalised
        HAVING count(*) > 1
      ) THEN
        RETURN false;
      END IF;
    END IF;
    IF EXISTS (
      SELECT 1
      FROM (VALUES
        ('newEnquiries'),
        ('existingCustomers'),
        ('urgentEnquiries'),
        ('callbackRequests'),
        ('complaints'),
        ('salesUnwanted'),
        ('unanswerable'),
        ('escalation')
      ) AS scenario(key)
      WHERE (p_answers -> 'calls' ? scenario.key)
        AND jsonb_typeof(p_answers -> 'calls' -> scenario.key) IS DISTINCT FROM 'null'
        AND (
          jsonb_typeof(p_answers -> 'calls' -> scenario.key) <> 'string'
          OR btrim(p_answers -> 'calls' ->> scenario.key) <> ''
             AND btrim(p_answers -> 'calls' ->> scenario.key) NOT IN (
               'capture_details_and_message',
               'offer_callback',
               'escalate_urgently',
               'polite_decline',
               'share_approved_contact',
               'follow_extra_instructions'
             )
        )
    ) THEN
      RETURN false;
    END IF;
  END IF;

  IF p_answers ? 'notifications' THEN
    FOR key IN SELECT jsonb_object_keys(p_answers -> 'notifications')
    LOOP
      IF key NOT IN (
        'primaryRecipientName', 'primaryRecipientEmail', 'additionalEmails',
        'deliveryMethods', 'urgentNotification', 'summaryRequirements'
      ) THEN
        RETURN false;
      END IF;
    END LOOP;
    IF (p_answers -> 'notifications' ? 'additionalEmails')
      AND (
        jsonb_typeof(p_answers #>'{notifications,additionalEmails}') <> 'array'
        OR jsonb_array_length(p_answers #>'{notifications,additionalEmails}') > 5
      )
    THEN
      RETURN false;
    END IF;
  END IF;

  FOR uncertainty_key IN SELECT jsonb_object_keys(p_uncertainty)
  LOOP
    uncertainty_count := uncertainty_count + 1;
    IF uncertainty_count > 80 THEN
      RETURN false;
    END IF;
    IF char_length(uncertainty_key) > 80
      OR uncertainty_key !~ '^[a-z]+(\.[a-zA-Z]+)+$'
      OR (p_uncertainty -> uncertainty_key) IS DISTINCT FROM 'true'::jsonb
    THEN
      RETURN false;
    END IF;
  END LOOP;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_questionnaire_payload_ok_v1(jsonb, jsonb, jsonb, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_questionnaire_context_v1(
  p_customer uuid,
  p_selector text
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
  locations jsonb;
  customer_row public.customers;
BEGIN
  IF p_customer IS NULL OR p_selector IS NULL OR p_selector !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  SELECT * INTO sub
  FROM public.commercial_subscriptions
  WHERE public_ref = p_selector
  LIMIT 1;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM p_customer OR sub.grant_kind IS DISTINCT FROM 'BILLABLE' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  SELECT membership.status INTO membership
  FROM public.business_memberships membership
  WHERE membership.customer_id = p_customer
    AND membership.business_id = sub.business_id;
  IF membership IS DISTINCT FROM 'verified' THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;

  handover := admin_private.commercial_setup_handover_v1(sub.id);
  IF handover IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF handover ->> 'operationalStatus' = 'active' THEN
    RETURN jsonb_build_object('status', 'active');
  END IF;
  IF handover ->> 'financialStatus' IS DISTINCT FROM 'verified' THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;

  SELECT * INTO request
  FROM public.onboarding_requests
  WHERE commercial_subscription_id = sub.id
    AND customer_id = p_customer
    AND business_id = sub.business_id
  ORDER BY created_at DESC
  LIMIT 1;
  IF request.id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'locationId', location.id,
    'locationName', COALESCE(NULLIF(pg_catalog.btrim(location.location_name), ''), 'Selected location')
  ) ORDER BY location.id), '[]'::jsonb)
  INTO locations
  FROM admin_private.onboarding_request_locations selected
  JOIN public.locations location ON location.id = selected.location_id
  WHERE selected.onboarding_request_id = request.id
    AND location.business_id = sub.business_id;

  SELECT * INTO customer_row FROM public.customers WHERE id = p_customer;

  RETURN jsonb_build_object(
    'status', 'ready',
    'subscriptionId', sub.id,
    'customerId', p_customer,
    'businessId', sub.business_id,
    'onboardingRequestId', request.id,
    'reference', sub.public_ref,
    'businessName', COALESCE(NULLIF(pg_catalog.btrim(handover ->> 'businessName'), ''), 'Your business'),
    'product', handover ->> 'product',
    'financialVerified', true,
    'selectedLocations', locations,
    'prepopulate', jsonb_build_object(
      'tradingName', COALESCE(NULLIF(pg_catalog.btrim(handover ->> 'businessName'), ''), NULL),
      'contactName', COALESCE(NULLIF(pg_catalog.btrim(customer_row.full_name), ''), NULL),
      'contactEmail', COALESCE(NULLIF(pg_catalog.btrim(customer_row.email), ''), NULL),
      'contactPhone', COALESCE(NULLIF(pg_catalog.btrim(customer_row.phone), ''), NULL),
      'locations', locations,
      'timezoneHint', 'Europe/London'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_questionnaire_context_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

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
    ) END
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_setup_questionnaire_v1(text, text) IS
  'Read-only setup questionnaire draft for one owned, financially verified Telloya or Complete subscription. Does not confirm preferences, configure a provider, allocate a number, or activate a service.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_questionnaire_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_questionnaire_v1(text, text) TO service_role;

-- Concurrent requests that share an idempotency key must return one consistent receipt.
CREATE OR REPLACE FUNCTION admin_private.commercial_setup_questionnaire_store_receipt_v1(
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

REVOKE ALL ON FUNCTION admin_private.commercial_setup_questionnaire_store_receipt_v1(uuid, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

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

  -- Customer location-specific editing is deferred in SETUP-02.
  -- Non-empty override payloads are rejected; empty arrays preserve existing authorised overrides.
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
        location_overrides, submitted_at, actor_kind, actor_customer_id, created_at, updated_at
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
    -- Empty override arrays mean "leave existing overrides unchanged".
    overrides := draft.location_overrides;
    before_status := draft.status;
    next_version := draft.record_version + 1;
    UPDATE admin_private.commercial_setup_questionnaire_drafts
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
        actor_customer_id = customer,
        updated_at = now_ts
    WHERE subscription_id = draft.subscription_id
    RETURNING * INTO draft;
  END IF;

  INSERT INTO admin_private.commercial_setup_questionnaire_events (
    subscription_id, customer_id, business_id, actor_customer_id, request_id,
    operation, from_version, to_version, before_status, after_status, current_step
  ) VALUES (
    draft.subscription_id,
    customer,
    draft.business_id,
    customer,
    p_request,
    p_operation,
    p_expected_version,
    next_version,
    before_status,
    draft.status,
    draft.current_step
  );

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

COMMIT;
