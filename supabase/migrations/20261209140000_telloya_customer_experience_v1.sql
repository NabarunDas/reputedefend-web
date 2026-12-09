-- TELLOYA-CUSTOMER-EXPERIENCE-01
-- Source-only. Do not apply to hosted DEV or Production from this change.
-- Do not replay 20261208210000.
--
-- Customer forwarding confirmation writes the existing per-location connection
-- record. That status means the customer says forwarding is configured. It is
-- not a passed technical check, and this migration cannot store a passed
-- outcome or move a provision to LIVE.
--
-- The customer review adds a snapshot taken from the published configuration
-- row. It does not copy provider agent identifiers, attestations, or call ids.

CREATE OR REPLACE FUNCTION public.customer_portal_receptionist_review_v1(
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
  projection jsonb;
  locations jsonb;
  customer_stage text;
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
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;
  projection := admin_private.commercial_receptionist_review_projection_v1((context ->> 'subscriptionId')::uuid);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'locationId', location ->> 'locationId',
    'locationName', location ->> 'locationName',
    'configurationVersion', location -> 'configurationVersion',
    'receptionistName', location ->> 'receptionistName',
    'internalQa', location ->> 'internalQa',
    'demonstrationStatus', location ->> 'demonstrationStatus',
    'arrangedFor', location -> 'arrangedFor',
    'acceptanceStatus', location ->> 'acceptanceStatus',
    'acceptanceComment', location ->> 'acceptanceComment',
    'snapshot', (
      SELECT jsonb_build_object(
        'greeting', config.greeting,
        'voice', CASE config.voice_presentation
          WHEN 'female' THEN 'Female'
          WHEN 'male' THEN 'Male'
          ELSE 'No preference'
        END,
        'language', config.spoken_language,
        'accent', config.accent,
        'hoursNote', config.exceptional_hours,
        'outOfHours', config.out_of_hours,
        'callback', config.callback_instructions,
        'urgent', config.urgent_rules
      )
      FROM admin_private.commercial_location_configurations config
      WHERE config.subscription_id = (context ->> 'subscriptionId')::uuid
        AND config.location_id = (location ->> 'locationId')::uuid
        AND config.version = (location ->> 'configurationVersion')::integer
        AND config.customer_id = customer
    )
  ) ORDER BY location ->> 'locationName'), '[]'::jsonb)
  INTO locations
  FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location
  WHERE location ->> 'internalQa' = 'passed';
  customer_stage := CASE
    WHEN coalesce((projection ->> 'changesCount')::integer, 0) > 0 THEN 'changes'
    WHEN EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'internalQa' = 'passed'
        AND location ->> 'acceptanceStatus' = 'awaiting'
        AND location ->> 'demonstrationStatus' = 'approval_requested'
    ) THEN 'approval'
    WHEN coalesce((projection ->> 'readyForTelephoneVerification')::boolean, false) THEN 'connection'
    ELSE 'preparation'
  END;
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'product', context ->> 'product',
    'locations', locations,
    'customerStage', customer_stage,
    'live', false,
    'forwardingVerified', false
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_receptionist_review_v1(text, text) IS
  'Signed-in customer view of a receptionist that has passed internal testing. The snapshot is copied from the published configuration for that version. It does not include provider identifiers, and it does not say the receptionist is answering live calls.';

CREATE FUNCTION public.customer_portal_connection_v1(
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
  sub_id uuid;
  locations jsonb;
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
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;
  sub_id := (context ->> 'subscriptionId')::uuid;
  SELECT coalesce(jsonb_agg(place.item ORDER BY place.location_name), '[]'::jsonb)
  INTO locations
  FROM (
    SELECT
      entitlement.location_id,
      config.location_name AS location_name,
      jsonb_build_object(
        'locationId', entitlement.location_id,
        'locationName', config.location_name,
        'configurationVersion', config.version,
        'stage', CASE
          WHEN acceptance.decision IS DISTINCT FROM 'accepted' THEN 'before_acceptance'
          WHEN allocation.e164 IS NULL OR instruction.e164 IS NULL THEN 'waiting_for_telloya'
          WHEN verification.status = 'failed' THEN 'failed'
          WHEN verification.status = 'forwarding_confirmed' THEN 'confirmed'
          ELSE 'ready'
        END,
        'e164', CASE
          WHEN acceptance.decision = 'accepted' AND instruction.e164 IS NOT NULL THEN instruction.e164
          ELSE NULL
        END,
        'forwardingLabel', CASE
          WHEN acceptance.decision IS DISTINCT FROM 'accepted' OR instruction.e164 IS NULL THEN NULL
          WHEN instruction.forwarding_mode = 'UNANSWERED' THEN 'Unanswered calls'
          WHEN instruction.forwarding_mode = 'BUSY' THEN 'Busy calls'
          WHEN instruction.forwarding_mode = 'UNREACHABLE' THEN 'Unreachable calls'
          WHEN instruction.forwarding_mode = 'UNANSWERED_BUSY_UNREACHABLE' THEN 'Unanswered, busy, or unreachable calls'
          ELSE NULL
        END,
        'carrierName', CASE
          WHEN acceptance.decision = 'accepted' AND instruction.carrier_known THEN instruction.carrier_name
          ELSE NULL
        END,
        'existingNumberMasked', CASE
          WHEN acceptance.decision = 'accepted'
            AND instruction.customer_telephone IS NOT NULL
            THEN 'ending ' || right(instruction.customer_telephone, 4)
          ELSE NULL
        END,
        'customerConfirmed', EXISTS (
          SELECT 1
          FROM admin_private.commercial_connection_events event
          WHERE event.subscription_id = sub_id
            AND event.location_id = entitlement.location_id
            AND event.operation = 'confirm_forwarding'
            AND event.actor_id = customer
            AND event.configuration_version = config.version
        ),
        'verified', false,
        'live', false
      ) AS item
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row ON provision_row.entitlement_id = entitlement.id
    JOIN LATERAL (
      SELECT cfg_row.version, cfg_row.location_name
      FROM admin_private.commercial_location_configurations cfg_row
      WHERE cfg_row.subscription_id = sub_id
        AND cfg_row.location_id = entitlement.location_id
        AND cfg_row.customer_id = customer
      ORDER BY cfg_row.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN admin_private.commercial_receptionist_acceptances acceptance
      ON acceptance.subscription_id = sub_id
     AND acceptance.location_id = entitlement.location_id
     AND acceptance.configuration_version = config.version
     AND acceptance.decision = 'accepted'
    LEFT JOIN LATERAL (
      SELECT alloc_row.e164
      FROM admin_private.commercial_location_allocations alloc_row
      WHERE alloc_row.subscription_id = sub_id
        AND alloc_row.location_id = entitlement.location_id
        AND alloc_row.configuration_version = config.version
      ORDER BY alloc_row.version DESC
      LIMIT 1
    ) allocation ON true
    LEFT JOIN LATERAL (
      SELECT instr_row.e164, instr_row.forwarding_mode, instr_row.carrier_known, instr_row.carrier_name, instr_row.customer_telephone
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub_id
        AND instr_row.location_id = entitlement.location_id
        AND instr_row.configuration_version = config.version
        AND instr_row.status = 'SHARED'
      ORDER BY instr_row.version DESC
      LIMIT 1
    ) instruction ON true
    LEFT JOIN admin_private.commercial_connection_verifications verification
      ON verification.subscription_id = sub_id
     AND verification.location_id = entitlement.location_id
     AND verification.configuration_version = config.version
    WHERE entitlement.commercial_subscription_id = sub_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      AND provision_row.live_at IS NULL
      AND provision_row.state IS DISTINCT FROM 'LIVE'
  ) place;
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'locations', locations,
    'live', false,
    'forwardingVerified', false,
    'activationPermitted', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_connection_v1(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_connection_v1(text, text) TO service_role;

COMMENT ON FUNCTION public.customer_portal_connection_v1(text, text) IS
  'Signed-in customer view of telephone connection for the current configuration. The answering number is returned only after receptionist acceptance and a shared instruction. Confirmation is not verification, and this read never reports the service as live.';

CREATE FUNCTION public.customer_portal_forwarding_confirmation_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  fingerprint text;
  prior admin_private.customer_commercial_command_receipts;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  provision public.service_provisions;
  verification_row admin_private.commercial_connection_verifications;
  outcome jsonb;
  changed boolean := false;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
    OR (p_payload ->> 'operation') IS DISTINCT FROM 'confirm'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'operation', 'confirm',
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO prior FROM admin_private.customer_commercial_command_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_payload ->> 'reference');
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    outcome := jsonb_build_object('status', coalesce(context ->> 'status', 'unavailable'), 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    outcome := jsonb_build_object('status', 'forbidden', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('connection:' || (context ->> 'subscriptionId'), 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.state IS DISTINCT FROM 'ACTIVE'
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT cfg_row.version INTO current_version
  FROM admin_private.commercial_location_configurations cfg_row
  WHERE cfg_row.subscription_id = sub.id
    AND cfg_row.location_id = chosen_location
    AND cfg_row.customer_id = customer
    AND cfg_row.business_id = sub.business_id
  ORDER BY cfg_row.version DESC
  LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  IF provision.entitlement_id IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.state = 'LIVE'
    OR provision.state NOT IN ('AWAITING_CONFIRMATION', 'READY_FOR_PROVIDER_VERIFICATION')
    OR NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        AND entitlement.component_code = 'TELLOYA'
    )
    OR NOT EXISTS (
      SELECT 1
      FROM admin_private.commercial_receptionist_acceptances decision
      WHERE decision.subscription_id = sub.id
        AND decision.location_id = chosen_location
        AND decision.configuration_version = current_version
        AND decision.decision = 'accepted'
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_forwarding_instructions instruction
    WHERE instruction.subscription_id = sub.id
      AND instruction.location_id = chosen_location
      AND instruction.configuration_version = current_version
      AND instruction.status = 'SHARED'
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'not_released', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO verification_row
  FROM admin_private.commercial_connection_verifications verification
  WHERE verification.subscription_id = sub.id
    AND verification.location_id = chosen_location
    AND verification.configuration_version = current_version
  FOR UPDATE;
  IF verification_row.id IS NOT NULL AND verification_row.status = 'forwarding_confirmed' THEN
    outcome := jsonb_build_object(
      'status', 'ok',
      'alreadyRecorded', true,
      'verificationStatus', 'forwarding_confirmed',
      'forwardingVerified', false,
      'live', false
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF verification_row.id IS NULL THEN
    INSERT INTO admin_private.commercial_connection_verifications (
      subscription_id, customer_id, business_id, location_id, configuration_version,
      status, forwarding_confirmed_at
    ) VALUES (
      sub.id, customer, sub.business_id, chosen_location, current_version,
      'forwarding_confirmed', pg_catalog.now()
    ) RETURNING * INTO verification_row;
    changed := true;
  ELSE
    UPDATE admin_private.commercial_connection_verifications verification
    SET status = 'forwarding_confirmed',
        forwarding_confirmed_at = pg_catalog.now(),
        failure_reason = NULL,
        provider_call_ref = NULL,
        record_version = verification.record_version + 1,
        updated_at = pg_catalog.now()
    WHERE verification.id = verification_row.id
    RETURNING * INTO verification_row;
    changed := true;
  END IF;
  IF changed THEN
    INSERT INTO admin_private.commercial_connection_events (
      subscription_id, location_id, actor_id, request_id, operation, configuration_version
    ) VALUES (
      sub.id, chosen_location, customer, p_request, 'confirm_forwarding', current_version
    );
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'alreadyRecorded', false,
    'verificationStatus', 'forwarding_confirmed',
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_forwarding_confirmation_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_forwarding_confirmation_v1(text, uuid, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_forwarding_confirmation_v1(text, uuid, jsonb) IS
  'Records that the signed-in customer says call forwarding is configured for one accepted location. It writes the existing connection record and does not verify forwarding, place a call, or activate the receptionist.';

-- My receptionist reads the accepted configuration for the selected location.
-- Unpublished drafts stay hidden. Provider identifiers stay off this payload.
CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_settings_v1(
  p_token_hash text,
  p_location_selector text,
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
  selected record;
  locations jsonb;
  as_of timestamptz := pg_catalog.now();
  forwarding text;
  rx_name text;
  published jsonb;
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

  SELECT * INTO selected
  FROM admin_private.customer_portal_telloya_resolve_location_v1(customer, p_location_selector);
  IF selected.location_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  locations := admin_private.customer_portal_telloya_location_options_v1(customer);

  IF selected.forwarding_instructed THEN
    forwarding := 'Forwarding instructions recorded. Live forwarding remains a separate activation step.';
  ELSE
    forwarding := 'Forwarding is not active yet.';
  END IF;

  SELECT nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,receptionistName}'), '')
  INTO rx_name
  FROM admin_private.commercial_setup_preference_reviews naming
  WHERE naming.subscription_id = selected.subscription_id
    AND naming.status = 'confirmed'
  ORDER BY naming.review_version DESC
  LIMIT 1;

  SELECT jsonb_build_object(
    'greeting', config.greeting,
    'voice', CASE config.voice_presentation
      WHEN 'female' THEN 'Female'
      WHEN 'male' THEN 'Male'
      ELSE 'No preference'
    END,
    'language', config.spoken_language,
    'accent', config.accent,
    'hoursNote', config.exceptional_hours
  )
  INTO published
  FROM admin_private.commercial_location_configurations config
  JOIN admin_private.commercial_receptionist_acceptances decision
    ON decision.subscription_id = config.subscription_id
   AND decision.location_id = config.location_id
   AND decision.configuration_version = config.version
   AND decision.decision = 'accepted'
  WHERE config.subscription_id = selected.subscription_id
    AND config.location_id = selected.location_id
    AND config.customer_id = customer
  ORDER BY config.version DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'status', 'ready',
    'settings', jsonb_build_object(
      'asOf', as_of,
      'status', selected.service_status,
      'statusLabel', admin_private.customer_portal_telloya_status_label_v1(selected.service_status),
      'planLabel', selected.plan_label,
      'businessName', selected.business_name,
      'locations', locations,
      'forwardingStatus', forwarding,
      'receptionistName', rx_name,
      'published', published,
      'receptionistCapabilities', jsonb_build_array(
        'Capture caller name and callback number',
        'Record service requested and callback window',
        'Store a short lead summary when captured'
      ),
      'billingHref', '/portal/payments',
      'supportHref', '/portal/messages',
      'notes', jsonb_build_array(
        'Plan changes and cancellation are handled through ProfileRelaunch support — this page does not invent self-service controls.',
        'Provider settings are not edited from the Customer Portal.',
        'Capabilities listed are supported capture features, not a live configuration dump.',
        'The published setup is the configuration you approved. Request changes through support.'
      )
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

-- Customer follow-up on an enquiry. Append-only. It does not change the call,
-- send a message, or promise an appointment.
CREATE TABLE admin_private.telloya_customer_enquiry_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.telloya_voice_leads (id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('reviewed', 'resolved')),
  note text CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

REVOKE ALL ON TABLE admin_private.telloya_customer_enquiry_reviews
  FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE admin_private.telloya_customer_enquiry_reviews ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION admin_private.telloya_customer_enquiry_reviews_protect_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'enquiry reviews are append-only';
END;
$$;

CREATE TRIGGER telloya_customer_enquiry_reviews_protect
  BEFORE UPDATE OR DELETE ON admin_private.telloya_customer_enquiry_reviews
  FOR EACH ROW EXECUTE FUNCTION admin_private.telloya_customer_enquiry_reviews_protect_v1();

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_enquiry_summary_json_v1(
  p_lead_id uuid,
  p_created_at timestamptz,
  p_caller_name text,
  p_service_requested text,
  p_incomplete boolean,
  p_summary text,
  p_location_name text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'selector', admin_private.customer_portal_telloya_enquiry_selector_v1(p_lead_id),
    'createdAt', p_created_at,
    'callerName', p_caller_name,
    'serviceRequested', p_service_requested,
    'incomplete', coalesce(p_incomplete, false),
    'locationName', p_location_name,
    'summaryPreview', CASE
      WHEN p_summary IS NULL OR p_summary = 'redacted' THEN NULL
      ELSE left(p_summary, 280)
    END,
    'reviewStatus', coalesce((
      SELECT review.status
      FROM admin_private.telloya_customer_enquiry_reviews review
      WHERE review.lead_id = p_lead_id
      ORDER BY review.created_at DESC, review.id DESC
      LIMIT 1
    ), 'new'),
    'reviewNote', (
      SELECT review.note
      FROM admin_private.telloya_customer_enquiry_reviews review
      WHERE review.lead_id = p_lead_id
      ORDER BY review.created_at DESC, review.id DESC
      LIMIT 1
    )
  );
$$;

CREATE FUNCTION public.customer_portal_telloya_enquiry_review_v1(
  p_token_hash text,
  p_request uuid,
  p_environment text,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  fingerprint text;
  prior admin_private.customer_commercial_command_receipts;
  selector text;
  next_status text;
  note text;
  match_count integer;
  lead public.telloya_voice_leads;
  outcome jsonb;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR p_request IS NULL OR p_payload IS NULL THEN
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
  selector := p_payload ->> 'selector';
  next_status := p_payload ->> 'status';
  note := nullif(pg_catalog.btrim(p_payload ->> 'note'), '');
  IF selector IS NULL OR selector !~ '^te-[0-9a-f]{64}$'
    OR next_status IS DISTINCT FROM 'reviewed' AND next_status IS DISTINCT FROM 'resolved'
    OR (note IS NOT NULL AND char_length(note) > 500)
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'enquiry_review',
    'selector', selector,
    'status', next_status,
    'note', note,
    'environment', p_environment
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO prior FROM admin_private.customer_commercial_command_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;
  SELECT count(*)::integer INTO match_count
  FROM public.telloya_voice_leads candidate
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = candidate.location_id
   AND loc.business_id = candidate.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(candidate.id) = selector
    AND candidate.environment = p_environment
    AND loc.service_status IN ('active', 'pilot')
    AND candidate.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      candidate.id, candidate.created_at, candidate.summary, candidate.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      candidate.environment, candidate.provider_call_ref, candidate.business_id, candidate.location_id, loc.subscription_id
    );
  IF match_count IS DISTINCT FROM 1 THEN
    outcome := jsonb_build_object('status', 'denied');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT candidate.* INTO lead
  FROM public.telloya_voice_leads candidate
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = candidate.location_id
   AND loc.business_id = candidate.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(candidate.id) = selector
    AND candidate.environment = p_environment
    AND loc.service_status IN ('active', 'pilot')
    AND candidate.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      candidate.id, candidate.created_at, candidate.summary, candidate.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      candidate.environment, candidate.provider_call_ref, candidate.business_id, candidate.location_id, loc.subscription_id
    );
  INSERT INTO admin_private.telloya_customer_enquiry_reviews (
    lead_id, customer_id, business_id, location_id, status, note
  ) VALUES (
    lead.id, customer, lead.business_id, lead.location_id, next_status, note
  );
  outcome := jsonb_build_object('status', 'ok', 'reviewStatus', next_status);
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_telloya_enquiry_review_v1(text, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_enquiry_review_v1(text, uuid, text, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_telloya_enquiry_review_v1(text, uuid, text, jsonb) IS
  'Records that the signed-in customer has reviewed or resolved one of their own operational enquiries. Append-only. It does not send a message, book an appointment, or change the call.';
