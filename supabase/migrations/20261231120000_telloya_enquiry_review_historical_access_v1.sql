-- TELLOYA-ENQUIRY-REVIEW-HISTORICAL-ACCESS-01
-- Source-only additive overlay. Do not apply to hosted DEV or Production
-- from this change. Do not replay 20261209140000, 20261223180000,
-- 20261224200000 or 20261230120000.
--
-- Review, resolve and note are local historical enquiry management. They are
-- not activation and not a provider action. Owned historical enquiries stay
-- writable while the service is operationally suspended, using the same
-- historical-access predicate and unique ownership / denied-ambiguity checks
-- as the enquiry read RPC. Do not treat suspended as a bare extra service
-- status. Cancellation, revoked or expired entitlement, setup, pending,
-- ended, unavailable, ambiguous subscriptions, the wrong customer, business
-- or location, the wrong lane, retention / redaction / non-finalised /
-- ineligible / demo leads, a malformed selector, an invalid note or status,
-- and a missing session stay denied.
--
-- EXECUTE remains service_role only. Review history stays append-only.
-- Request fingerprint, advisory lock and idempotency, including denial
-- receipts, are unchanged. A previously denied request id is not replayed.

CREATE OR REPLACE FUNCTION public.customer_portal_telloya_enquiry_review_v1(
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
  denied_count integer;
  ready_count integer;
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
  SELECT count(*)::integer INTO denied_count
  FROM public.telloya_voice_leads candidate
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = candidate.location_id
   AND loc.business_id = candidate.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(candidate.id) = selector
    AND candidate.environment = p_environment
    AND admin_private.customer_portal_telloya_historical_access_v1(loc.raw_status, loc.service_status, loc.entitlement_id) = 'unauthorized'
    AND candidate.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      candidate.id, candidate.created_at, candidate.summary, candidate.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      candidate.environment, candidate.provider_call_ref, candidate.business_id, candidate.location_id, loc.subscription_id
    );
  IF denied_count IS DISTINCT FROM 0 THEN
    outcome := jsonb_build_object('status', 'denied');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT count(*)::integer INTO ready_count
  FROM public.telloya_voice_leads candidate
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = candidate.location_id
   AND loc.business_id = candidate.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(candidate.id) = selector
    AND candidate.environment = p_environment
    AND admin_private.customer_portal_telloya_historical_access_v1(loc.raw_status, loc.service_status, loc.entitlement_id) = 'ready'
    AND candidate.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      candidate.id, candidate.created_at, candidate.summary, candidate.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      candidate.environment, candidate.provider_call_ref, candidate.business_id, candidate.location_id, loc.subscription_id
    );
  IF ready_count IS DISTINCT FROM 1 THEN
    outcome := jsonb_build_object('status', 'denied');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  BEGIN
    SELECT candidate.* INTO STRICT lead
    FROM public.telloya_voice_leads candidate
    JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
      ON loc.location_id = candidate.location_id
     AND loc.business_id = candidate.business_id
    WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(candidate.id) = selector
      AND candidate.environment = p_environment
      AND admin_private.customer_portal_telloya_historical_access_v1(loc.raw_status, loc.service_status, loc.entitlement_id) = 'ready'
      AND candidate.call_scope = 'customer_phone'
      AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
        candidate.id, candidate.created_at, candidate.summary, candidate.finalised
      )
      AND admin_private.customer_portal_telloya_lead_authorized_v1(
        candidate.environment, candidate.provider_call_ref, candidate.business_id, candidate.location_id, loc.subscription_id
      );
  EXCEPTION
    WHEN no_data_found OR too_many_rows THEN
      outcome := jsonb_build_object('status', 'denied');
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
  END;
  INSERT INTO admin_private.telloya_customer_enquiry_reviews (
    lead_id, customer_id, business_id, location_id, status, note, created_at
  ) VALUES (
    lead.id, customer, lead.business_id, lead.location_id, next_status, note, pg_catalog.clock_timestamp()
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
  'Records that the signed-in customer has reviewed or resolved one of their own historical enquiries, including while the service is operationally suspended. Uses the same historical-access predicate as the enquiry read. Append-only. It does not send a message, book an appointment, activate the service, or change the call.';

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
  JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
    config.subscription_id, config.location_id, config.version
  ) decision ON decision.decision = 'accepted'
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
        'Plan changes and cancellation are arranged through ProfileRelaunch support. This page cannot change your plan or cancel the service.',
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

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_settings_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.customer_portal_telloya_settings_v1(text, text, text) IS
  'Customer Telloya receptionist settings projection. Plan and cancellation notes stay support-only; this page does not offer those controls.';
