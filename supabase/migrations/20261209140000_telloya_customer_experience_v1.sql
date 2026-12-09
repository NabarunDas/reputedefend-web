-- TELLOYA-CUSTOMER-EXPERIENCE-01
-- Source-only. Do not apply to hosted DEV or Production from this change.
-- Do not replay 20261208210000.
--
-- A shared forwarding instruction is not permission to show an answering
-- number. The customer sees that number only after an admin records a current
-- controlled-test release for the exact allocation, instruction and accepted
-- configuration. Confirmation binds to that release. Withdrawing it keeps the
-- audit and clears the current confirmation. Nothing here proves forwarding,
-- stores a passed connection, or moves a provision to LIVE.
--
-- The customer review copies a snapshot from the published configuration for
-- that version, plus an operator attestation for the details that configuration
-- row does not store. It does not copy provider agent identifiers, attestations
-- text, or call ids. Approval is refused while that snapshot is incomplete.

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
    'snapshot', admin_private.customer_receptionist_snapshot_v1(
      (context ->> 'subscriptionId')::uuid,
      (location ->> 'locationId')::uuid,
      (location ->> 'configurationVersion')::integer,
      customer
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

-- Published snapshot. Core fields come from the configuration row for the
-- exact version. Personality, services, approved answers and a masked
-- notification summary are not columns on that row, so they come only from
-- an operator attestation for the same version. Missing values stay missing.

CREATE TABLE admin_private.commercial_receptionist_snapshot_attestations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  personality text NOT NULL CHECK (char_length(btrim(personality)) BETWEEN 2 AND 80),
  services jsonb NOT NULL,
  faqs jsonb NOT NULL,
  notifications text NOT NULL CHECK (position('@' IN notifications) = 0 AND char_length(btrim(notifications)) BETWEEN 8 AND 200),
  recorded_by uuid NOT NULL,
  attestation text NOT NULL CHECK (char_length(btrim(attestation)) BETWEEN 20 AND 500),
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_receptionist_snapshot_attestations_version_key
    UNIQUE (subscription_id, location_id, configuration_version)
);

REVOKE ALL ON admin_private.commercial_receptionist_snapshot_attestations FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE admin_private.commercial_receptionist_snapshot_attestations ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION admin_private.commercial_snapshot_attestation_protect_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'receptionist snapshot attestations are append-only' USING ERRCODE = '55000';
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_snapshot_attestation_protect_v1() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_receptionist_snapshot_attestations_protect
  BEFORE UPDATE OR DELETE ON admin_private.commercial_receptionist_snapshot_attestations
  FOR EACH ROW EXECUTE FUNCTION admin_private.commercial_snapshot_attestation_protect_v1();


CREATE FUNCTION admin_private.customer_receptionist_snapshot_v1(
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_customer uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cfg admin_private.commercial_location_configurations;
  attested admin_private.commercial_receptionist_snapshot_attestations;
  hours text;
  voice text;
  recorded_voice text;
  caller jsonb := '[]'::jsonb;
  missing jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO cfg
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = p_location
    AND config.version = p_version
    AND config.customer_id = p_customer;
  IF cfg.id IS NULL THEN
    RETURN jsonb_build_object('complete', false, 'missing', jsonb_build_array('configuration'));
  END IF;
  hours := admin_private.commercial_hours_summary_v1(cfg.opening_hours);
  voice := CASE cfg.voice_presentation
    WHEN 'female' THEN 'Female'
    WHEN 'male' THEN 'Male'
    ELSE 'No preference'
  END;
  recorded_voice := CASE
    WHEN cfg.chosen_voice ~ '^[[:alpha:]][[:alpha:] ]{0,40}$' THEN cfg.chosen_voice
    ELSE NULL
  END;
  IF jsonb_typeof(cfg.enquiry_details) = 'array' THEN
    SELECT coalesce(jsonb_agg(item), '[]'::jsonb) INTO caller
    FROM jsonb_array_elements_text(cfg.enquiry_details) AS element(item)
    WHERE btrim(item) <> '';
  END IF;
  SELECT * INTO attested
  FROM admin_private.commercial_receptionist_snapshot_attestations recorded
  WHERE recorded.subscription_id = p_subscription
    AND recorded.location_id = p_location
    AND recorded.configuration_version = p_version
    AND recorded.customer_id = p_customer;
  IF btrim(cfg.greeting) = '' THEN missing := missing || jsonb_build_array('greeting'); END IF;
  IF hours IS NULL OR btrim(hours) = '' THEN missing := missing || jsonb_build_array('hours'); END IF;
  IF caller = '[]'::jsonb THEN missing := missing || jsonb_build_array('callerFields'); END IF;
  IF btrim(cfg.direct_contact_rules) = '' THEN missing := missing || jsonb_build_array('handling'); END IF;
  IF btrim(cfg.callback_instructions) = '' THEN missing := missing || jsonb_build_array('messages'); END IF;
  IF btrim(cfg.urgent_rules) = '' THEN missing := missing || jsonb_build_array('urgent'); END IF;
  IF btrim(cfg.exceptional_hours) = '' THEN missing := missing || jsonb_build_array('hoursNote'); END IF;
  IF btrim(cfg.out_of_hours) = '' THEN missing := missing || jsonb_build_array('outOfHours'); END IF;
  IF attested.id IS NULL THEN
    missing := missing || jsonb_build_array('personality', 'services', 'faqs', 'notifications');
  END IF;
  RETURN jsonb_build_object(
    'greeting', cfg.greeting,
    'voice', voice,
    'recordedVoice', recorded_voice,
    'personality', attested.personality,
    'language', CASE cfg.spoken_language
      WHEN 'en' THEN 'English'
      WHEN 'en-GB' THEN 'English'
      WHEN 'en-US' THEN 'English'
      ELSE cfg.spoken_language
    END,
    'accent', cfg.accent,
    'hours', hours,
    'hoursNote', cfg.exceptional_hours,
    'outOfHours', cfg.out_of_hours,
    'callerFields', caller,
    'services', coalesce(attested.services, '[]'::jsonb),
    'faqs', coalesce(attested.faqs, '[]'::jsonb),
    'handling', cfg.direct_contact_rules,
    'callback', cfg.callback_instructions,
    'urgent', cfg.urgent_rules,
    'notifications', attested.notifications,
    'missing', missing,
    'complete', jsonb_array_length(missing) = 0
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_receptionist_snapshot_v1(uuid, uuid, integer, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_commercial_receptionist_snapshot_v1(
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
  personality text;
  notifications text;
  services jsonb;
  faqs jsonb;
  item jsonb;
  question text;
  answer text;
  service_name text;
  seen text[] := ARRAY[]::text[];
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 12000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p_payload -> 'services') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_payload -> 'faqs') IS DISTINCT FROM 'array'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  personality := p_payload ->> 'personality';
  notifications := p_payload ->> 'notifications';
  services := p_payload -> 'services';
  faqs := p_payload -> 'faqs';
  IF personality IS NULL OR btrim(personality) IS DISTINCT FROM personality
    OR char_length(personality) NOT BETWEEN 2 AND 80
    OR notifications IS NULL OR btrim(notifications) IS DISTINCT FROM notifications
    OR position('@' IN notifications) > 0
    OR char_length(notifications) NOT BETWEEN 8 AND 200
    OR jsonb_array_length(services) > 12
    OR jsonb_array_length(faqs) > 12
    OR p_payload ->> 'attestation' IS NULL
    OR char_length(btrim(p_payload ->> 'attestation')) NOT BETWEEN 20 AND 500
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(services) AS element(value) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'string' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    service_name := item #>> '{}';
    IF service_name IS NULL OR btrim(service_name) IS DISTINCT FROM service_name
      OR char_length(service_name) NOT BETWEEN 2 AND 80 OR service_name = ANY (seen)
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    seen := seen || service_name;
  END LOOP;
  seen := ARRAY[]::text[];
  FOR item IN SELECT value FROM jsonb_array_elements(faqs) AS element(value) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
      OR item ->> 'question' IS NULL OR item ->> 'answer' IS NULL
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    question := item ->> 'question';
    answer := item ->> 'answer';
    IF btrim(question) IS DISTINCT FROM question OR btrim(answer) IS DISTINCT FROM answer
      OR char_length(question) NOT BETWEEN 8 AND 200
      OR char_length(answer) NOT BETWEEN 8 AND 400
      OR question = ANY (seen)
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    seen := seen || question;
  END LOOP;
  fingerprint := md5(jsonb_build_object(
    'operation', 'attest_snapshot',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'personality', personality,
    'services', services,
    'faqs', faqs,
    'notifications', notifications
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'live', false);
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
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_receptionist_snapshot_attestations (
    subscription_id, customer_id, business_id, location_id, configuration_version,
    personality, services, faqs, notifications, recorded_by, attestation, request_id
  ) VALUES (
    sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
    personality, services, faqs, notifications, actor, btrim(p_payload ->> 'attestation'), p_request
  );
  outcome := jsonb_build_object('status', 'ok', 'configurationVersion', current_version, 'live', false);
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
EXCEPTION
  WHEN unique_violation THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_receptionist_snapshot_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_receptionist_snapshot_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_receptionist_snapshot_v1(text, uuid, uuid, integer, jsonb) IS
  'Records operator-attested receptionist details for one published configuration version. It does not invent values, edit the provider, or activate the service.';

CREATE OR REPLACE FUNCTION public.customer_portal_receptionist_decision_v1(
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
  decision text;
  comment text;
  demo admin_private.commercial_receptionist_demonstrations;
  existing admin_private.commercial_receptionist_acceptances;
  provision public.service_provisions;
  ready_count integer;
  location_count integer;
  outcome jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  decision := p_payload ->> 'decision';
  comment := nullif(pg_catalog.btrim(p_payload ->> 'comment'), '');
  IF decision NOT IN ('accepted', 'changes_requested')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (decision = 'changes_requested' AND (comment IS NULL OR char_length(comment) < 12 OR char_length(comment) > 2000))
    OR (decision = 'accepted' AND comment IS NOT NULL AND char_length(comment) > 2000)
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'decision', decision,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'comment', comment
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
    outcome := jsonb_build_object('status', coalesce(context ->> 'status', 'unavailable'));
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    outcome := jsonb_build_object('status', 'forbidden');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receptionist-review:' || (context ->> 'subscriptionId'), 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.state IS DISTINCT FROM 'ACTIVE'
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.customer_id = customer
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF provision.entitlement_id IS NULL
    OR current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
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
      FROM admin_private.commercial_agent_test_evidence evidence
      WHERE evidence.subscription_id = sub.id
        AND evidence.location_id = chosen_location
        AND evidence.configuration_version = current_version
        AND evidence.outcome = 'VERIFIED_PASSED'
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version;
  IF demo.status IS DISTINCT FROM 'approval_requested' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO existing
  FROM admin_private.commercial_receptionist_acceptances recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version;
  IF existing.id IS NOT NULL THEN
    IF existing.decision IS DISTINCT FROM decision THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSE
      outcome := jsonb_build_object('status', 'ok', 'decision', existing.decision, 'alreadyRecorded', true, 'live', false);
    END IF;
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF decision = 'accepted'
    AND coalesce((admin_private.customer_receptionist_snapshot_v1(sub.id, chosen_location, current_version, customer) ->> 'complete')::boolean, false) IS DISTINCT FROM true
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'snapshot', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_receptionist_acceptances (
    subscription_id, customer_id, business_id, location_id, configuration_version, decision, comment, request_id
  ) VALUES (
    sub.id, customer, sub.business_id, chosen_location, current_version, decision, comment, p_request
  );
  INSERT INTO admin_private.commercial_receptionist_review_events (
    subscription_id, location_id, customer_id, request_id, operation, configuration_version
  ) VALUES (
    sub.id, chosen_location, customer, p_request,
    CASE WHEN decision = 'accepted' THEN 'accept_receptionist' ELSE 'request_changes' END,
    current_version
  );
  IF decision = 'accepted' THEN
    UPDATE public.service_provisions provision_row
    SET customer_confirmed_at = pg_catalog.now()
    WHERE provision_row.entitlement_id = provision.entitlement_id
      AND provision_row.state = 'AWAITING_CONFIRMATION'
      AND provision_row.customer_confirmed_at IS NULL
      AND provision_row.live_at IS NULL;
    SELECT count(*)::integer,
           count(*) FILTER (
             WHERE acceptance.decision = 'accepted'
               AND evidence.outcome = 'VERIFIED_PASSED'
               AND evidence.configuration_version = config.version
               AND provision_row.customer_confirmed_at IS NOT NULL
               AND provision_row.state = 'AWAITING_CONFIRMATION'
               AND provision_row.live_at IS NULL
           )::integer
    INTO location_count, ready_count
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row ON provision_row.entitlement_id = entitlement.id
    JOIN LATERAL (
      SELECT recorded.version
      FROM admin_private.commercial_location_configurations recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = entitlement.location_id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN admin_private.commercial_receptionist_acceptances acceptance
      ON acceptance.subscription_id = sub.id
     AND acceptance.location_id = entitlement.location_id
     AND acceptance.configuration_version = config.version
    LEFT JOIN LATERAL (
      SELECT recorded.outcome, recorded.configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = entitlement.location_id
        AND recorded.configuration_version = config.version
        AND recorded.outcome = 'VERIFIED_PASSED'
      ORDER BY recorded.version DESC
      LIMIT 1
    ) evidence ON true
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE');
    IF location_count > 0 AND ready_count = location_count THEN
      UPDATE public.service_provisions provision_row
      SET state = 'READY_FOR_PROVIDER_VERIFICATION'
      WHERE provision_row.entitlement_id IN (
        SELECT entitlement.id
        FROM public.product_entitlements entitlement
        WHERE entitlement.commercial_subscription_id = sub.id
          AND entitlement.component_code = 'TELLOYA'
          AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      )
        AND provision_row.state = 'AWAITING_CONFIRMATION'
        AND provision_row.customer_confirmed_at IS NOT NULL
        AND provision_row.live_at IS NULL;
    END IF;
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'decision', decision,
    'configurationVersion', current_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_receptionist_decision_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_receptionist_decision_v1(text, uuid, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_receptionist_decision_v1(text, uuid, jsonb) IS
  'Records the authorised customer decision for one location and the current published configuration. Acceptance is refused until the published snapshot for that version is complete. An earlier decision for that version is left unchanged. Acceptance may move AWAITING_CONFIRMATION to READY_FOR_PROVIDER_VERIFICATION. It does not set LIVE, enable forwarding, or place a call.';


-- A SHARED instruction is not a customer release. The release row is the only
-- authority for showing an answering number or accepting a confirmation.

CREATE TABLE admin_private.commercial_connection_test_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  business_id uuid NOT NULL,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  allocation_id uuid NOT NULL,
  allocation_version integer NOT NULL CHECK (allocation_version >= 1),
  instruction_id uuid NOT NULL,
  instruction_version integer NOT NULL CHECK (instruction_version >= 1),
  e164 text NOT NULL CHECK (e164 ~ '^\+[1-9][0-9]{7,14}$'),
  released_by uuid NOT NULL,
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT commercial_connection_test_releases_version_key
    UNIQUE (subscription_id, location_id, configuration_version, allocation_version, instruction_version)
);

REVOKE ALL ON admin_private.commercial_connection_test_releases FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE admin_private.commercial_connection_test_releases ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION admin_private.commercial_connection_test_releases_protect_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'connection test releases are append-only' USING ERRCODE = '55000';
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_test_releases_protect_v1() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_connection_test_releases_protect
  BEFORE UPDATE OR DELETE ON admin_private.commercial_connection_test_releases
  FOR EACH ROW EXECUTE FUNCTION admin_private.commercial_connection_test_releases_protect_v1();

ALTER TABLE admin_private.commercial_connection_verifications
  DROP CONSTRAINT commercial_connection_verifications_status_check,
  DROP CONSTRAINT commercial_connection_verifications_shape;

ALTER TABLE admin_private.commercial_connection_verifications
  ADD CONSTRAINT commercial_connection_verifications_status_check
    CHECK (status IN ('pending', 'forwarding_confirmed', 'withdrawn', 'failed')),
  ADD CONSTRAINT commercial_connection_verifications_shape CHECK (
    (status = 'pending' AND forwarding_confirmed_at IS NULL AND failure_reason IS NULL AND provider_call_ref IS NULL)
    OR (status = 'forwarding_confirmed' AND forwarding_confirmed_at IS NOT NULL AND failure_reason IS NULL AND provider_call_ref IS NULL)
    OR (status = 'withdrawn' AND forwarding_confirmed_at IS NOT NULL AND failure_reason IS NULL AND provider_call_ref IS NULL)
    OR (status = 'failed' AND failure_reason IS NOT NULL AND provider_call_ref IS NOT NULL AND char_length(failure_reason) BETWEEN 10 AND 400)
  );

ALTER TABLE admin_private.commercial_connection_events
  DROP CONSTRAINT commercial_connection_events_operation_check;

ALTER TABLE admin_private.commercial_connection_events
  ADD CONSTRAINT commercial_connection_events_operation_check
    CHECK (operation IN ('confirm_forwarding', 'withdraw_forwarding', 'record_failed_connection', 'activation_closed'));

ALTER TABLE admin_private.commercial_connection_events
  ADD COLUMN instruction_version integer CHECK (instruction_version IS NULL OR instruction_version >= 1),
  ADD COLUMN allocation_version integer CHECK (allocation_version IS NULL OR allocation_version >= 1),
  ADD COLUMN release_id uuid;

COMMENT ON TABLE admin_private.commercial_connection_test_releases IS
  'Append-only authority to show one answering number for a controlled connection test. It matches one allocation version, one shared instruction version and one accepted configuration. It does not enable live traffic.';

CREATE FUNCTION public.admin_commercial_release_connection_test_v1(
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
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'live', false, 'forwardingVerified', false);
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
  'Records that one location may be shown its answering number for a controlled connection test. Requires payment, entitlement, acceptance, a passed internal test and a shared instruction for the current allocation. It does not place a call or set LIVE.';

CREATE OR REPLACE FUNCTION public.customer_portal_connection_v1(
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
        'releaseId', release.id,
        'allocationVersion', CASE WHEN release.id IS NULL THEN NULL ELSE allocation.version END,
        'instructionVersion', CASE WHEN release.id IS NULL THEN NULL ELSE instruction.version END,
        'stage', CASE
          WHEN acceptance.decision IS DISTINCT FROM 'accepted' THEN 'before_acceptance'
          WHEN release.id IS NULL THEN 'waiting_for_telloya'
          WHEN verification.status = 'failed' THEN 'failed'
          WHEN verification.status = 'forwarding_confirmed' AND coalesce(customer_event.confirmed, false) THEN 'confirmed'
          ELSE 'ready'
        END,
        'e164', CASE WHEN release.id IS NULL THEN NULL ELSE release.e164 END,
        'forwardingLabel', CASE
          WHEN release.id IS NULL THEN NULL
          WHEN instruction.forwarding_mode = 'UNANSWERED' THEN 'Unanswered calls'
          WHEN instruction.forwarding_mode = 'BUSY' THEN 'Busy calls'
          WHEN instruction.forwarding_mode = 'UNREACHABLE' THEN 'Unreachable calls'
          WHEN instruction.forwarding_mode = 'UNANSWERED_BUSY_UNREACHABLE' THEN 'Unanswered, busy, or unreachable calls'
          ELSE NULL
        END,
        'carrierName', CASE
          WHEN release.id IS NOT NULL AND instruction.carrier_known THEN instruction.carrier_name
          ELSE NULL
        END,
        'existingNumberMasked', CASE
          WHEN release.id IS NOT NULL AND instruction.customer_telephone IS NOT NULL
            THEN 'ending ' || right(instruction.customer_telephone, 4)
          ELSE NULL
        END,
        'instructionsAvailable', false,
        'customerConfirmed', coalesce(customer_event.confirmed, false),
        'withdrawn', coalesce(verification.status = 'withdrawn', false),
        'verified', false,
        'live', false
      ) AS item
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row ON provision_row.entitlement_id = entitlement.id
    JOIN public.commercial_subscriptions subscription ON subscription.id = sub_id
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
      SELECT alloc_row.id, alloc_row.version, alloc_row.e164
      FROM admin_private.commercial_location_allocations alloc_row
      WHERE alloc_row.subscription_id = sub_id
        AND alloc_row.location_id = entitlement.location_id
        AND alloc_row.configuration_version = config.version
      ORDER BY alloc_row.version DESC
      LIMIT 1
    ) allocation ON true
    LEFT JOIN LATERAL (
      SELECT instr_row.id, instr_row.version, instr_row.e164, instr_row.forwarding_mode,
             instr_row.carrier_known, instr_row.carrier_name, instr_row.customer_telephone
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub_id
        AND instr_row.location_id = entitlement.location_id
        AND instr_row.configuration_version = config.version
        AND instr_row.status = 'SHARED'
      ORDER BY instr_row.version DESC
      LIMIT 1
    ) instruction ON true
    LEFT JOIN LATERAL (
      SELECT release_row.id, release_row.e164
      FROM admin_private.commercial_connection_test_releases release_row
      WHERE release_row.subscription_id = sub_id
        AND release_row.location_id = entitlement.location_id
        AND release_row.configuration_version = config.version
        AND release_row.allocation_version = allocation.version
        AND release_row.instruction_version = instruction.version
        AND release_row.e164 = allocation.e164
        AND release_row.e164 = instruction.e164
        AND acceptance.decision = 'accepted'
        AND subscription.state = 'ACTIVE'
        AND subscription.current_period_end > pg_catalog.now()
        AND provision_row.live_at IS NULL
        AND provision_row.state IS DISTINCT FROM 'LIVE'
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_agent_test_evidence evidence
          WHERE evidence.subscription_id = sub_id
            AND evidence.location_id = entitlement.location_id
            AND evidence.configuration_version = config.version
            AND evidence.outcome = 'VERIFIED_PASSED'
        )
      ORDER BY release_row.created_at DESC
      LIMIT 1
    ) release ON true
    LEFT JOIN admin_private.commercial_connection_verifications verification
      ON verification.subscription_id = sub_id
     AND verification.location_id = entitlement.location_id
     AND verification.configuration_version = config.version
    LEFT JOIN LATERAL (
      SELECT event.operation = 'confirm_forwarding' AS confirmed
      FROM admin_private.commercial_connection_events event
      WHERE event.subscription_id = sub_id
        AND event.location_id = entitlement.location_id
        AND event.release_id = release.id
        AND event.actor_id = customer
        AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
      ORDER BY event.id DESC
      LIMIT 1
    ) customer_event ON true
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

COMMENT ON FUNCTION public.customer_portal_connection_v1(text, text) IS
  'Signed-in customer view of telephone connection. The answering number is returned only for a current controlled-test release matching the accepted configuration, allocation and shared instruction. A shared instruction alone is not enough. Confirmation is not verification, and this read never reports the service as live.';

CREATE OR REPLACE FUNCTION public.customer_portal_forwarding_confirmation_v1(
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
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  release admin_private.commercial_connection_test_releases;
  verification_row admin_private.commercial_connection_verifications;
  operation text;
  latest text;
  outcome jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  operation := p_payload ->> 'operation';
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
    OR operation NOT IN ('confirm', 'withdraw')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'releaseId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'operation', operation,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'releaseId', p_payload ->> 'releaseId'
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
  SELECT * INTO release
  FROM admin_private.commercial_connection_test_releases release_row
  WHERE release_row.id = (p_payload ->> 'releaseId')::uuid
    AND release_row.subscription_id = sub.id
    AND release_row.location_id = chosen_location
    AND release_row.configuration_version = current_version
    AND release_row.allocation_id = allocation.id
    AND release_row.allocation_version = allocation.version
    AND release_row.instruction_id = instruction.id
    AND release_row.instruction_version = instruction.version
    AND release_row.e164 = allocation.e164
    AND release_row.e164 = instruction.e164;
  IF provision.entitlement_id IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.state = 'LIVE'
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR release.id IS NULL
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
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'not_released', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT event.operation INTO latest
  FROM admin_private.commercial_connection_events event
  WHERE event.subscription_id = sub.id
    AND event.location_id = chosen_location
    AND event.release_id = release.id
    AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
  ORDER BY event.id DESC
  LIMIT 1;
  SELECT * INTO verification_row
  FROM admin_private.commercial_connection_verifications verification
  WHERE verification.subscription_id = sub.id
    AND verification.location_id = chosen_location
    AND verification.configuration_version = current_version
  FOR UPDATE;
  IF operation = 'confirm' AND latest = 'confirm_forwarding' AND verification_row.status = 'forwarding_confirmed' THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', 'forwarding_confirmed', 'forwardingVerified', false, 'live', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'withdraw' AND (latest IS DISTINCT FROM 'confirm_forwarding' OR verification_row.status IS DISTINCT FROM 'forwarding_confirmed') THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', coalesce(verification_row.status, 'pending'), 'forwardingVerified', false, 'live', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF verification_row.id IS NULL THEN
    INSERT INTO admin_private.commercial_connection_verifications (
      subscription_id, customer_id, business_id, location_id, configuration_version, status, forwarding_confirmed_at
    ) VALUES (
      sub.id, customer, sub.business_id, chosen_location, current_version,
      CASE WHEN operation = 'confirm' THEN 'forwarding_confirmed' ELSE 'withdrawn' END,
      pg_catalog.now()
    ) RETURNING * INTO verification_row;
  ELSE
    UPDATE admin_private.commercial_connection_verifications verification
    SET status = CASE WHEN operation = 'confirm' THEN 'forwarding_confirmed' ELSE 'withdrawn' END,
        forwarding_confirmed_at = CASE
          WHEN operation = 'confirm' THEN pg_catalog.now()
          ELSE verification.forwarding_confirmed_at
        END,
        failure_reason = NULL,
        provider_call_ref = NULL,
        record_version = verification.record_version + 1,
        updated_at = pg_catalog.now()
    WHERE verification.id = verification_row.id
    RETURNING * INTO verification_row;
  END IF;
  INSERT INTO admin_private.commercial_connection_events (
    subscription_id, location_id, actor_id, request_id, operation, configuration_version,
    instruction_version, allocation_version, release_id
  ) VALUES (
    sub.id, chosen_location, customer, p_request,
    CASE WHEN operation = 'confirm' THEN 'confirm_forwarding' ELSE 'withdraw_forwarding' END,
    current_version, instruction.version, allocation.version, release.id
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'alreadyRecorded', false,
    'verificationStatus', verification_row.status,
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.customer_portal_forwarding_confirmation_v1(text, uuid, jsonb) IS
  'Records or withdraws the signed-in customer statement that forwarding is configured, bound to one controlled-test release. Withdrawal keeps the event and clears the current confirmation. It does not verify forwarding, place a call, or activate the receptionist.';

-- Operator projections for the customer snapshot and the controlled-test release.
-- These replace the read models only. They do not record a release or an attestation.

CREATE OR REPLACE FUNCTION admin_private.commercial_receptionist_review_projection_v1(p_subscription uuid)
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
      config.version AS configuration_version,
      config.agent_ref,
      nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,receptionistName}'), '') AS receptionist_name,
      CASE
        WHEN evidence.outcome = 'VERIFIED_PASSED' AND evidence.configuration_version = config.version THEN 'passed'
        ELSE 'needed'
      END AS internal_qa,
      coalesce(demo.status, 'not_arranged') AS demonstration_status,
      demo.arranged_for,
      demo.completed_at,
      demo.staff_note,
      coalesce(demo.record_version, 0) AS demonstration_version,
      CASE
        WHEN decision.decision = 'accepted' THEN 'accepted'
        WHEN decision.decision = 'changes_requested' THEN 'changes_requested'
        ELSE 'awaiting'
      END AS acceptance_status,
      decision.comment AS acceptance_comment,
      provision.record_version AS provision_version,
      provision.state AS provision_state,
      provision.customer_confirmed_at,
      published.snapshot AS snapshot,
      published.preference_personality,
      published.preference_faqs,
      published.notification_hint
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
      SELECT recorded.version, recorded.agent_ref
      FROM admin_private.commercial_location_configurations recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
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
      SELECT recorded.outcome, recorded.configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) evidence ON true
    LEFT JOIN admin_private.commercial_receptionist_demonstrations demo
      ON demo.subscription_id = sub.id
     AND demo.location_id = location.id
     AND demo.configuration_version = config.version
    LEFT JOIN admin_private.commercial_receptionist_acceptances decision
      ON decision.subscription_id = sub.id
     AND decision.location_id = location.id
     AND decision.configuration_version = config.version
    LEFT JOIN LATERAL (
      SELECT CASE
        WHEN config.version IS NULL THEN NULL
        ELSE admin_private.customer_receptionist_snapshot_v1(sub.id, location.id, config.version, sub.customer_id)
      END AS snapshot,
      nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,personality}'), '') AS preference_personality,
      CASE
        WHEN position('@' IN coalesce(naming.answers #>> '{notifications,primaryRecipientEmail}', '')) > 0
          AND split_part(naming.answers #>> '{notifications,primaryRecipientEmail}', '@', 2) !~ '[[:space:]@]'
          AND char_length(split_part(naming.answers #>> '{notifications,primaryRecipientEmail}', '@', 2)) BETWEEN 3 AND 80
        THEN 'Email ending ' || split_part(naming.answers #>> '{notifications,primaryRecipientEmail}', '@', 2)
        ELSE NULL
      END AS notification_hint,
      coalesce((
        SELECT jsonb_agg(jsonb_build_object('question', item ->> 'question', 'answer', item ->> 'answer'))
        FROM jsonb_array_elements(coalesce(naming.answers #> '{business,faqs}', '[]'::jsonb)) item
        WHERE jsonb_typeof(item) = 'object'
          AND char_length(coalesce(item ->> 'question', '')) BETWEEN 8 AND 200
          AND char_length(coalesce(item ->> 'answer', '')) BETWEEN 8 AND 400
      ), '[]'::jsonb) AS preference_faqs
    ) published ON true
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'acceptedCount', count(*) FILTER (WHERE acceptance_status = 'accepted' AND internal_qa = 'passed'),
    'changesCount', count(*) FILTER (WHERE acceptance_status = 'changes_requested'),
    'awaitingCount', count(*) FILTER (WHERE acceptance_status = 'awaiting' AND internal_qa = 'passed'),
    'locationCount', count(*),
    'readyForTelephoneVerification',
      count(*) > 0
      AND count(*) FILTER (
        WHERE acceptance_status = 'accepted'
          AND internal_qa = 'passed'
          AND customer_confirmed_at IS NOT NULL
          AND provision_state = 'READY_FOR_PROVIDER_VERIFICATION'
      ) = count(*),
    'locations', coalesce(jsonb_agg(jsonb_build_object(
      'locationId', location_id,
      'locationName', location_name,
      'configurationVersion', coalesce(configuration_version, 0),
      'agentRef', agent_ref,
      'receptionistName', receptionist_name,
      'internalQa', internal_qa,
      'demonstrationStatus', demonstration_status,
      'arrangedFor', arranged_for,
      'completedAt', completed_at,
      'staffNote', staff_note,
      'demonstrationVersion', demonstration_version,
      'acceptanceStatus', acceptance_status,
      'acceptanceComment', acceptance_comment,
      'provisionVersion', provision_version,
      'provisionState', provision_state,
      'publishedSnapshot', CASE WHEN snapshot IS NULL THEN NULL ELSE snapshot || jsonb_build_object(
        'preferencePersonality', CASE
          WHEN char_length(coalesce(preference_personality, '')) BETWEEN 2 AND 80 THEN preference_personality
          ELSE NULL
        END,
        'preferenceFaqs', preference_faqs,
        'notificationHint', notification_hint
      ) END
    ) ORDER BY location_name), '[]'::jsonb)
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'acceptedCount', 0,
    'changesCount', 0,
    'awaitingCount', 0,
    'locationCount', 0,
    'readyForTelephoneVerification', false,
    'locations', '[]'::jsonb
  ));
END;
$$;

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
      SELECT instr_row.id, instr_row.version, instr_row.e164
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
        ) blocker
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
