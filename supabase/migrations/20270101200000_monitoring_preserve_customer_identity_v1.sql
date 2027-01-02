-- Source-only. Do not apply without owner approval. Do not apply to Production.
-- Never replay 20270101180000. Never replay 20261227160000.
-- CREATE OR REPLACE of public.create_monitoring_request_v1 so a later public
-- monitoring submission that reuses an existing customer email cannot overwrite
-- that customer's verified identity or contact fields. Submitted contact name
-- and phone stay on the monitoring intake snapshot as submittedContactName and
-- submittedContactPhone, alongside the existing snapshot fields. Historical
-- customers, businesses, locations, monitoring requests, cases and
-- communications are not rewritten. Only a newly created customer receives
-- submitted contact values. Case-insensitive email match and concurrent
-- unique-violation fallback still reuse the existing customer without writing
-- name, phone, or email onto that row. Unrelated case and Telloya functions
-- are unchanged. Empty search_path preserves the 20270101180000 G-B-09 pin.
-- The generic communications parent check is aligned with
-- communications_exactly_one_parent so a monitoring receipt can attach to
-- monitoring_request_id without a case_id; 20261102110000 required case_id
-- and made new monitoring receipts fail. Historical rows are not rewritten.
-- This does not enable MONITORING_PERSISTENCE_ENABLED, grant
-- Google access, send mail, or take payment.

CREATE OR REPLACE FUNCTION public.create_monitoring_request_v1(
  p_submission_key uuid,
  p_full_name text,
  p_email text,
  p_phone text,
  p_business_name text,
  p_country text,
  p_website_url text,
  p_business_profile_url text,
  p_number_of_locations integer,
  p_terms_accepted boolean,
  p_intake_snapshot jsonb,
  p_internal_recipient text
)
RETURNS TABLE (
  monitoring_request_id uuid,
  customer_id uuid,
  business_id uuid,
  location_id uuid,
  status text,
  number_of_locations integer,
  was_existing boolean,
  customer_communication_id uuid,
  customer_communication_status text,
  customer_communication_recipient text,
  internal_communication_id uuid,
  internal_communication_status text,
  internal_communication_recipient text,
  intake_snapshot jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text := btrim(coalesce(p_full_name, ''));
  v_email text := btrim(coalesce(p_email, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_business_name text := btrim(coalesce(p_business_name, ''));
  v_country text := btrim(coalesce(p_country, ''));
  v_website text := nullif(btrim(coalesce(p_website_url, '')), '');
  v_profile_url text := btrim(coalesce(p_business_profile_url, ''));
  v_internal text := btrim(coalesce(p_internal_recipient, ''));
  v_snapshot jsonb := coalesce(p_intake_snapshot, '{}'::jsonb)
    || jsonb_build_object(
      'submittedContactName', v_full_name,
      'submittedContactPhone', v_phone
    );
  v_persisted_snapshot jsonb;
  v_customer_id uuid;
  v_business_id uuid;
  v_location_id uuid;
  v_request_id uuid;
  v_status text;
  v_locations integer;
  v_customer_comm_id uuid;
  v_internal_comm_id uuid;
  v_customer_comm_status text;
  v_internal_comm_status text;
  v_customer_recipient text;
  v_internal_recipient text;
  v_match_count integer;
BEGIN
  IF p_submission_key IS NULL THEN
    RAISE EXCEPTION 'invalid_monitoring_request';
  END IF;
  IF v_full_name = '' OR v_email = '' OR v_business_name = '' OR v_country = '' OR v_profile_url = '' OR v_internal = '' THEN
    RAISE EXCEPTION 'invalid_monitoring_request';
  END IF;
  IF p_number_of_locations IS NULL OR p_number_of_locations < 1 OR p_number_of_locations > 1000 THEN
    RAISE EXCEPTION 'invalid_monitoring_request';
  END IF;
  IF p_terms_accepted IS NOT TRUE THEN
    RAISE EXCEPTION 'invalid_monitoring_request';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_submission_key::text, 0)
  );

  SELECT
    existing_request.id,
    existing_request.customer_id,
    existing_request.business_id,
    existing_request.location_id,
    existing_request.status,
    existing_request.number_of_locations,
    existing_request.intake_snapshot
  INTO
    v_request_id,
    v_customer_id,
    v_business_id,
    v_location_id,
    v_status,
    v_locations,
    v_persisted_snapshot
  FROM public.monitoring_requests AS existing_request
  WHERE existing_request.submission_key = p_submission_key;

  IF v_request_id IS NOT NULL THEN
    v_snapshot := v_persisted_snapshot;
    SELECT
      customer_comm.id,
      customer_comm.status,
      customer_comm.recipient
    INTO
      v_customer_comm_id,
      v_customer_comm_status,
      v_customer_recipient
    FROM public.communications AS customer_comm
    WHERE customer_comm.monitoring_request_id = v_request_id
      AND customer_comm.communication_type = 'MONITORING_REQUEST_RECEIVED_CUSTOMER'
    ORDER BY customer_comm.created_at
    LIMIT 1;

    SELECT
      internal_comm.id,
      internal_comm.status,
      internal_comm.recipient
    INTO
      v_internal_comm_id,
      v_internal_comm_status,
      v_internal_recipient
    FROM public.communications AS internal_comm
    WHERE internal_comm.monitoring_request_id = v_request_id
      AND internal_comm.communication_type = 'MONITORING_REQUEST_RECEIVED_INTERNAL'
    ORDER BY internal_comm.created_at
    LIMIT 1;

    monitoring_request_id := v_request_id;
    customer_id := v_customer_id;
    business_id := v_business_id;
    location_id := v_location_id;
    status := v_status;
    number_of_locations := v_locations;
    was_existing := true;
    customer_communication_id := v_customer_comm_id;
    customer_communication_status := v_customer_comm_status;
    customer_communication_recipient := v_customer_recipient;
    internal_communication_id := v_internal_comm_id;
    internal_communication_status := v_internal_comm_status;
    internal_communication_recipient := v_internal_recipient;
    intake_snapshot := v_snapshot;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT existing_customer.id INTO v_customer_id
  FROM public.customers AS existing_customer
  WHERE lower(existing_customer.email) = lower(v_email)
  LIMIT 1;

  IF v_customer_id IS NULL THEN
    BEGIN
      INSERT INTO public.customers AS new_customer (full_name, email, phone)
      VALUES (v_full_name, v_email, v_phone)
      RETURNING new_customer.id INTO v_customer_id;
    EXCEPTION WHEN unique_violation THEN
      SELECT existing_customer.id INTO v_customer_id
      FROM public.customers AS existing_customer
      WHERE lower(existing_customer.email) = lower(v_email)
      LIMIT 1;
    END;
  END IF;

  -- Existing-email matches keep the stored verified identity and contact
  -- fields. Public monitoring intake never writes phone, name, or email onto
  -- that customer. Submitted contact details live on the monitoring snapshot.

  SELECT COUNT(DISTINCT matched_business.id)
  INTO v_match_count
  FROM (
    SELECT prior_case.business_id, prior_case.location_id
    FROM public.cases AS prior_case
    WHERE prior_case.customer_id = v_customer_id
    UNION ALL
    SELECT prior_request.business_id, prior_request.location_id
    FROM public.monitoring_requests AS prior_request
    WHERE prior_request.customer_id = v_customer_id
  ) AS prior_link
  JOIN public.businesses AS matched_business ON matched_business.id = prior_link.business_id
  JOIN public.locations AS matched_location ON matched_location.id = prior_link.location_id
  WHERE public._intake_norm_text(matched_business.display_name) = public._intake_norm_text(v_business_name)
    AND public._intake_norm_text(matched_location.country) = public._intake_norm_text(v_country)
    AND (
      public._intake_norm_url(v_website) IS NULL
      OR public._intake_norm_url(matched_business.website_url) IS NULL
      OR public._intake_norm_url(matched_business.website_url) = public._intake_norm_url(v_website)
    );

  IF v_match_count = 1 THEN
    SELECT DISTINCT matched_business.id
    INTO v_business_id
    FROM (
      SELECT prior_case.business_id, prior_case.location_id
      FROM public.cases AS prior_case
      WHERE prior_case.customer_id = v_customer_id
      UNION ALL
      SELECT prior_request.business_id, prior_request.location_id
      FROM public.monitoring_requests AS prior_request
      WHERE prior_request.customer_id = v_customer_id
    ) AS prior_link
    JOIN public.businesses AS matched_business ON matched_business.id = prior_link.business_id
    JOIN public.locations AS matched_location ON matched_location.id = prior_link.location_id
    WHERE public._intake_norm_text(matched_business.display_name) = public._intake_norm_text(v_business_name)
      AND public._intake_norm_text(matched_location.country) = public._intake_norm_text(v_country)
      AND (
        public._intake_norm_url(v_website) IS NULL
        OR public._intake_norm_url(matched_business.website_url) IS NULL
        OR public._intake_norm_url(matched_business.website_url) = public._intake_norm_url(v_website)
      );

    IF v_website IS NOT NULL THEN
      UPDATE public.businesses AS matched_business
      SET website_url = COALESCE(matched_business.website_url, v_website)
      WHERE matched_business.id = v_business_id;
    END IF;
  ELSE
    INSERT INTO public.businesses AS new_business (display_name, website_url)
    VALUES (v_business_name, v_website)
    RETURNING new_business.id INTO v_business_id;
  END IF;

  SELECT COUNT(*)
  INTO v_match_count
  FROM public.locations AS matched_location
  WHERE matched_location.business_id = v_business_id
    AND public._intake_norm_url(matched_location.business_profile_url) = public._intake_norm_url(v_profile_url);

  IF v_match_count = 1 THEN
    SELECT matched_location.id
    INTO v_location_id
    FROM public.locations AS matched_location
    WHERE matched_location.business_id = v_business_id
      AND public._intake_norm_url(matched_location.business_profile_url) = public._intake_norm_url(v_profile_url);
  ELSE
    INSERT INTO public.locations AS new_location (business_id, country, business_profile_url)
    VALUES (v_business_id, v_country, v_profile_url)
    RETURNING new_location.id INTO v_location_id;
  END IF;

  INSERT INTO public.monitoring_requests AS created_request (
    submission_key,
    customer_id,
    business_id,
    location_id,
    status,
    number_of_locations,
    source,
    intake_snapshot,
    terms_accepted_at,
    submitted_at
  )
  VALUES (
    p_submission_key,
    v_customer_id,
    v_business_id,
    v_location_id,
    'REQUESTED',
    p_number_of_locations,
    'START_MONITORING',
    v_snapshot,
    now(),
    now()
  )
  RETURNING
    created_request.id,
    created_request.status,
    created_request.number_of_locations,
    created_request.intake_snapshot
  INTO
    v_request_id,
    v_status,
    v_locations,
    v_snapshot;

  INSERT INTO public.monitoring_request_events AS received_event (
    monitoring_request_id,
    event_type,
    actor_type,
    event_data
  )
  VALUES (
    v_request_id,
    'MONITORING_REQUEST_RECEIVED',
    'SYSTEM',
    jsonb_build_object('source', 'START_MONITORING')
  );

  INSERT INTO public.communications AS customer_comm (
    case_id,
    monitoring_request_id,
    channel,
    communication_type,
    direction,
    recipient,
    status
  )
  VALUES (
    NULL,
    v_request_id,
    'EMAIL',
    'MONITORING_REQUEST_RECEIVED_CUSTOMER',
    'OUTBOUND',
    v_email,
    'PENDING'
  )
  RETURNING
    customer_comm.id,
    customer_comm.status,
    customer_comm.recipient
  INTO
    v_customer_comm_id,
    v_customer_comm_status,
    v_customer_recipient;

  INSERT INTO public.communications AS internal_comm (
    case_id,
    monitoring_request_id,
    channel,
    communication_type,
    direction,
    recipient,
    status
  )
  VALUES (
    NULL,
    v_request_id,
    'EMAIL',
    'MONITORING_REQUEST_RECEIVED_INTERNAL',
    'OUTBOUND',
    v_internal,
    'PENDING'
  )
  RETURNING
    internal_comm.id,
    internal_comm.status,
    internal_comm.recipient
  INTO
    v_internal_comm_id,
    v_internal_comm_status,
    v_internal_recipient;

  monitoring_request_id := v_request_id;
  customer_id := v_customer_id;
  business_id := v_business_id;
  location_id := v_location_id;
  status := v_status;
  number_of_locations := v_locations;
  was_existing := false;
  customer_communication_id := v_customer_comm_id;
  customer_communication_status := v_customer_comm_status;
  customer_communication_recipient := v_customer_recipient;
  internal_communication_id := v_internal_comm_id;
  internal_communication_status := v_internal_comm_status;
  internal_communication_recipient := v_internal_recipient;
  intake_snapshot := v_snapshot;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.create_monitoring_request_v1(
  uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text
) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.create_monitoring_request_v1(
      uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text
    ) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.create_monitoring_request_v1(
      uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text
    ) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.create_monitoring_request_v1(
      uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text
    ) TO service_role;
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'communications_invitation_case_check'
      AND conrelid = 'public.communications'::regclass
  ) THEN
    ALTER TABLE public.communications DROP CONSTRAINT communications_invitation_case_check;
    ALTER TABLE public.communications ADD CONSTRAINT communications_invitation_case_check CHECK (
      (
        template_key IS DISTINCT FROM 'CUSTOMER_PORTAL_INVITATION'
        AND template_key IS DISTINCT FROM 'TELLOYA_OFFER'
        AND template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED'
        AND template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
        AND template_key IS DISTINCT FROM 'TELLOYA_TEST_SUMMARY'
        AND template_key IS DISTINCT FROM 'TELLOYA_CONNECTION_READY'
        AND template_key IS DISTINCT FROM 'TELLOYA_ACTIVATION_CONFIRMATION'
        AND template_key IS DISTINCT FROM 'TELLOYA_PAYMENT_CONFIRMATION'
        AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 1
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
        template_key IN (
          'TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
          'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION',
          'TELLOYA_PAYMENT_CONFIRMATION'
        )
        AND case_id IS NULL
        AND customer_id IS NOT NULL
        AND business_id IS NOT NULL
        AND commercial_subscription_id IS NOT NULL
        AND invitation_request_id IS NULL
        AND invitation_generation IS NULL
        AND link_key_version >= 1
      )
    );
  END IF;
END;
$$;
