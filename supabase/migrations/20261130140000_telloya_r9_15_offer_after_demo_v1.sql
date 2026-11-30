-- ADMIN-TY-R9-15: issue Telloya offers after demo attestation; auto-finalise on mailbox proof.
-- Does not loosen agreement acceptance or payment gates (still require verified membership).

CREATE OR REPLACE FUNCTION admin_private.telloya_demo_authority_prefix_v1()
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'Admin-attested business authority after completed offline demonstration.'::text;
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_issuance_authority_ok_v1(
  p_customer uuid,
  p_business uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_memberships AS membership
    WHERE membership.customer_id = p_customer
      AND membership.business_id = p_business
      AND (
        membership.status = 'verified'
        OR (
          membership.status = 'pending'
          AND membership.evidence LIKE admin_private.telloya_demo_authority_prefix_v1() || '%'
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_offer_issuance_authority_ok_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.telloya_offer_issuance_authority_ok_v1(uuid, uuid)
  TO service_role;

-- Promote pending demo-attested membership after genuine MAILBOX_OTP proof.
CREATE OR REPLACE FUNCTION admin_private.telloya_finalise_demo_authority_after_mailbox_v1(
  p_customer uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  membership public.business_memberships;
  updated integer := 0;
BEGIN
  IF p_customer IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF admin_private.contact_verified_v1(p_customer, 'email') IS DISTINCT FROM true
     AND admin_private.contact_verified_v1(p_customer, 'phone') IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'pending_contact');
  END IF;

  FOR membership IN
    SELECT * FROM public.business_memberships
    WHERE customer_id = p_customer
      AND status = 'pending'
      AND evidence LIKE admin_private.telloya_demo_authority_prefix_v1() || '%'
    FOR UPDATE
  LOOP
    UPDATE public.business_memberships
      SET status = 'verified',
          verified_at = now(),
          verified_by = NULL,
          record_version = record_version + 1,
          updated_at = now()
      WHERE customer_id = membership.customer_id
        AND business_id = membership.business_id
        AND status = 'pending'
        AND evidence LIKE admin_private.telloya_demo_authority_prefix_v1() || '%';
    IF FOUND THEN
      updated := updated + 1;
      PERFORM admin_private.write_record_audit_v1(
        NULL,
        'MEMBERSHIP_CHANGED',
        'success',
        membership.business_id,
        gen_random_uuid(),
        'business',
        membership.evidence,
        jsonb_build_object(
          'customerId', membership.customer_id,
          'previousStatus', 'pending',
          'status', 'verified',
          'source', 'telloya_mailbox_otp_auto_finalise'
        )
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object('status', 'ok', 'finalised', updated);
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_finalise_demo_authority_after_mailbox_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.telloya_finalise_demo_authority_after_mailbox_v1(uuid)
  TO service_role;

-- Auto-finalise after invited mailbox OTP
CREATE OR REPLACE FUNCTION admin_private.customer_portal_finish_invited_otp_v1(
  p_pending_hash text,
  p_session_hash text,
  p_auth_user uuid,
  p_email text,
  p_invitation_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  challenge admin_private.customer_portal_login_challenges;
  invitation admin_private.onboarding_invitations;
  authenticated_at timestamptz;
BEGIN
  IF p_pending_hash IS NULL OR p_pending_hash !~ '^[a-f0-9]{64}$'
    OR p_session_hash IS NULL OR p_session_hash !~ '^[a-f0-9]{64}$'
    OR p_invitation_hash IS NULL OR p_invitation_hash !~ '^[a-f0-9]{64}$'
    OR p_pending_hash = p_session_hash
    OR p_pending_hash = p_invitation_hash
    OR p_session_hash = p_invitation_hash
    OR p_auth_user IS NULL
    OR p_email IS NULL OR length(p_email) > 320 OR p_email <> lower(btrim(p_email))
    OR p_email ~ '[[:cntrl:]]'
    OR p_email = 'admin@profilerelaunch.com'
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO challenge
  FROM admin_private.customer_portal_login_challenges
  WHERE pending_hash = p_pending_hash
  FOR UPDATE;
  IF challenge.pending_hash IS NULL
    OR challenge.invitation_hash IS NULL
    OR challenge.invitation_hash IS DISTINCT FROM p_invitation_hash
    OR challenge.consumed_at IS NOT NULL
    OR challenge.sent_at IS NULL
    OR challenge.expires_at <= now()
    OR lower(p_email) IS DISTINCT FROM challenge.expected_email_snapshot
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  invitation := admin_private.customer_portal_open_invitation_v1(p_invitation_hash);
  IF invitation IS NULL
    OR invitation.customer_id IS DISTINCT FROM challenge.customer_id
    OR invitation.email_snapshot IS DISTINCT FROM challenge.expected_email_snapshot
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF NOT admin_private.customer_portal_auth_identity_current_v1(p_auth_user, challenge.expected_email_snapshot) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF admin_private.verified_current_email_v1(challenge.customer_id) IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  authenticated_at := now();
  PERFORM set_config('admin_private.mailbox_otp', '1', true);
  INSERT INTO public.customer_contact_verifications (
    customer_id, channel, verified_value, verified_at, verified_by, evidence, proof_kind
  ) VALUES (
    challenge.customer_id, 'email', challenge.expected_email_snapshot, authenticated_at, NULL, p_pending_hash, 'MAILBOX_OTP'
  );
  UPDATE admin_private.customer_portal_login_challenges
    SET consumed_at = authenticated_at
    WHERE pending_hash = p_pending_hash
      AND invitation_hash = p_invitation_hash
      AND consumed_at IS NULL
      AND sent_at IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invited challenge was not consumed';
  END IF;
  UPDATE admin_private.onboarding_invitations
    SET consumed_at = authenticated_at, mailbox_proved_at = authenticated_at
    WHERE token_hash = p_invitation_hash
      AND consumed_at IS NULL
      AND mailbox_proved_at IS NULL
      AND expires_at > authenticated_at;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invitation was not consumed';
  END IF;
  INSERT INTO admin_private.customer_portal_sessions (
    token_hash, customer_id, auth_user_id, email_snapshot, authenticated_at, created_at, expires_at, revoked_at, revocation_reason
  ) VALUES (
    p_session_hash, challenge.customer_id, p_auth_user, challenge.expected_email_snapshot,
    authenticated_at, authenticated_at, authenticated_at + interval '8 hours', NULL, ''
  );
  PERFORM admin_private.telloya_finalise_demo_authority_after_mailbox_v1(challenge.customer_id);
  RETURN jsonb_build_object('status', 'ok');
END;
$$;
CREATE OR REPLACE FUNCTION public.customer_portal_finish_invited_otp_v1(
  p_pending_hash text,
  p_session_hash text,
  p_auth_user uuid,
  p_email text,
  p_invitation_hash text
) RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_finish_invited_otp_v1(
    p_pending_hash, p_session_hash, p_auth_user, p_email, p_invitation_hash
  );
$$;

COMMENT ON FUNCTION public.customer_portal_finish_invited_otp_v1(text, text, uuid, text, text) IS
  'After Supabase verifyOtp, records MAILBOX_OTP, consumes that invitation, inserts a portal session, and auto-finalises pending Telloya demo-attested memberships when contact proof now exists.';

-- Allow Telloya prepare_offer with demo-attested pending membership
CREATE OR REPLACE FUNCTION public.admin_commercial_command_v1(
  p_token text,
  p_request uuid,
  p_operation text,
  p_payload jsonb,
  p_version integer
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
  enquiry public.enquiries;
  req public.onboarding_requests;
  previous text;
  outcome text := 'success';
  result jsonb;
  note text;
  chosen_product text;
  mailbox text;
  matched_customer uuid;
  supplied_customer uuid;
  matched_business uuid;
  supplied_business uuid;
  membership public.business_memberships;
  membership_status text;
  saved jsonb;
  location_ids uuid[] := ARRAY[]::uuid[];
  created_location uuid;
  email_verified boolean := false;
  occupying uuid;
  plan public.plan_versions;
  opened_subscription uuid;
  opened_ref text;
  attempt integer;
  covered integer;
  piece record;
  ready boolean;
  membership_exists boolean := false;
  preserved_membership text;
  live_offer public.commercial_subscriptions;
  telloya_limit integer;
  guard_limit integer;
  component_count integer;
  plan_count integer;
  chosen_conditions public.commercial_plan_conditions;
  composed_amount integer;
  guard_ids uuid[] := ARRAY[]::uuid[];
  addon_count integer := 0;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN RETURN jsonb_build_object('status', 'unauthorized'); END IF;
  actor := (s->>'userId')::uuid;
  IF p_request IS NULL OR p_version IS NULL OR p_version < 0 OR p_operation IS NULL
    OR p_operation NOT IN (
      'classify', 'review', 'match_customer', 'match_business', 'select_locations',
      'mark_ready', 'decline', 'prepare_offer'
    )
    OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 8000
    OR jsonb_typeof(p_payload->'enquiryId') IS DISTINCT FROM 'string'
    OR (p_payload->>'enquiryId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR jsonb_typeof(p_payload->'reason') IS DISTINCT FROM 'string'
    OR char_length(btrim(p_payload->>'reason')) NOT BETWEEN 10 AND 1000
  THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  note := btrim(p_payload->>'reason');
  fingerprint := md5(jsonb_build_object('operation', p_operation, 'payload', p_payload, 'version', p_version)::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.fingerprint = fingerprint THEN RETURN receipt.response; END IF;
    RETURN jsonb_build_object('status', 'conflict');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('onboarding:' || (p_payload->>'enquiryId'), 0));
  SELECT * INTO enquiry FROM public.enquiries WHERE id = (p_payload->>'enquiryId')::uuid FOR UPDATE;
  IF enquiry.id IS NULL THEN RETURN jsonb_build_object('status', 'denied'); END IF;
  SELECT * INTO req FROM public.onboarding_requests
  WHERE enquiry_id = enquiry.id AND state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF p_operation = 'classify' THEN
    chosen_product := p_payload->>'product';
    IF chosen_product IS NULL OR chosen_product NOT IN ('TELLOYA', 'COMPLETE') OR p_version <> 0 THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF enquiry.status NOT IN ('new', 'open', 'waiting')
      OR NOT admin_private.commercial_enquiry_supported_v1(enquiry.payload)
    THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    IF req.id IS NOT NULL THEN
      IF req.product_code IS DISTINCT FROM chosen_product THEN RETURN jsonb_build_object('status', 'conflict', 'reason', 'product'); END IF;
      result := jsonb_build_object('status', 'success', 'id', enquiry.id, 'requestId', req.id, 'version', req.record_version, 'existing', true);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, result);
      RETURN result;
    END IF;
    PERFORM admin_private.ensure_commercial_product_v1(chosen_product);
    mailbox := lower(btrim(enquiry.payload->>'email'));
    INSERT INTO public.onboarding_requests(enquiry_id, email_snapshot, product_code, plan_family, state)
    VALUES (enquiry.id, mailbox, chosen_product, 'VOICE', 'RECEIVED')
    RETURNING * INTO req;
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'classify', NULL, 'RECEIVED', note,
      jsonb_build_object('product', chosen_product, 'invitationSent', false));
    result := jsonb_build_object('status', 'success', 'id', enquiry.id, 'requestId', req.id, 'version', req.record_version);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, result);
    RETURN result;
  END IF;

  IF req.id IS NULL OR req.record_version IS DISTINCT FROM p_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'version');
  END IF;
  previous := req.state;
  email_verified := admin_private.contact_verified_v1(req.customer_id, 'email');
  IF p_operation IN ('review', 'match_customer', 'match_business', 'select_locations', 'mark_ready')
    AND (req.commercial_subscription_id IS NOT NULL OR req.state = 'OFFERED')
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'frozen');
  END IF;

  IF p_operation = 'review' THEN
    IF req.state = 'DECLINED' THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    IF req.state = 'RECEIVED' THEN
      UPDATE public.onboarding_requests SET state = 'IN_REVIEW' WHERE id = req.id RETURNING * INTO req;
    END IF;
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'review', previous, req.state, note, '{}'::jsonb);
  ELSIF p_operation = 'match_customer' THEN
    IF req.state IN ('DECLINED', 'CLOSED', 'OFFERED') THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    mailbox := req.email_snapshot;
    SELECT customers.id INTO matched_customer FROM public.customers AS customers WHERE lower(customers.email) = mailbox;
    IF p_payload ? 'customerId' AND jsonb_typeof(p_payload->'customerId') <> 'null' THEN
      IF (p_payload->>'customerId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object('status', 'invalid');
      END IF;
      supplied_customer := (p_payload->>'customerId')::uuid;
      IF matched_customer IS NULL OR matched_customer IS DISTINCT FROM supplied_customer THEN
        RETURN jsonb_build_object('status', 'denied');
      END IF;
    ELSIF matched_customer IS NULL THEN
      IF coalesce(p_payload->>'create', '') <> 'true' THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
      IF req.customer_id IS NOT NULL THEN RETURN jsonb_build_object('status', 'denied'); END IF;
      BEGIN
        saved := public.admin_record_save_v1(
          p_token, 'client', NULL, 0,
          jsonb_build_object(
            'name', btrim(enquiry.payload->>'fullName'),
            'email', mailbox,
            'phone', coalesce(enquiry.payload->>'phone', '')
          ),
          note,
          admin_private.commercial_request_uuid_v1(p_request, 'customer')
        );
        IF saved->>'status' = 'success' THEN
          matched_customer := (saved->>'id')::uuid;
        ELSIF saved->>'status' = 'conflict' THEN
          RAISE EXCEPTION 'commercial nested refused' USING ERRCODE = 'P0001';
        ELSE
          RAISE EXCEPTION 'commercial nested refused' USING ERRCODE = 'P0001';
        END IF;
      EXCEPTION
        WHEN SQLSTATE 'P0001' THEN
          IF SQLERRM <> 'commercial nested refused' THEN RAISE; END IF;
          IF saved->>'status' = 'conflict' THEN
            SELECT customers.id INTO matched_customer FROM public.customers AS customers WHERE lower(customers.email) = mailbox;
          END IF;
          IF matched_customer IS NULL THEN RETURN saved; END IF;
      END;
    END IF;
    IF matched_customer IS NULL OR (req.customer_id IS NOT NULL AND req.customer_id IS DISTINCT FROM matched_customer) THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    email_verified := admin_private.contact_verified_v1(matched_customer, 'email');
    UPDATE public.onboarding_requests
    SET customer_id = matched_customer,
        state = CASE WHEN email_verified THEN 'IN_REVIEW' ELSE 'MAILBOX_REQUIRED' END
    WHERE id = req.id
    RETURNING * INTO req;
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'match_customer', previous, req.state, note,
      jsonb_build_object('customerId', matched_customer, 'emailVerified', email_verified, 'invitationSent', false));
  ELSIF p_operation = 'match_business' THEN
    IF req.customer_id IS NULL OR req.state IN ('DECLINED', 'CLOSED', 'OFFERED') THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    membership_status := coalesce(p_payload->>'membership', 'pending');
    IF membership_status NOT IN ('pending', 'verified') THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
    matched_business := NULL;
    IF p_payload ? 'businessId' AND jsonb_typeof(p_payload->'businessId') <> 'null' THEN
      IF (p_payload->>'businessId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object('status', 'invalid');
      END IF;
      supplied_business := (p_payload->>'businessId')::uuid;
      IF NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = supplied_business) THEN
        RETURN jsonb_build_object('status', 'invalid');
      END IF;
      matched_business := supplied_business;
    ELSIF coalesce(p_payload->>'create', '') = 'true' THEN
      IF jsonb_typeof(p_payload->'name') IS DISTINCT FROM 'string'
        OR char_length(btrim(p_payload->>'name')) NOT BETWEEN 1 AND 200
        OR jsonb_typeof(p_payload->'website') IS DISTINCT FROM 'string'
        OR ((p_payload->>'website') <> '' AND (p_payload->>'website') !~ '^https?://[^[:space:]]+$')
      THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
    ELSE
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF matched_business IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.onboarding_requests other
      WHERE other.business_id = matched_business AND other.plan_family = 'VOICE'
        AND other.state NOT IN ('CLOSED', 'DECLINED') AND other.id <> req.id
    ) THEN RETURN jsonb_build_object('status', 'conflict', 'reason', 'business'); END IF;
    membership_exists := false;
    IF matched_business IS NOT NULL THEN
      SELECT * INTO membership FROM public.business_memberships
      WHERE customer_id = req.customer_id AND business_id = matched_business;
      membership_exists := FOUND;
    END IF;
    IF membership_exists AND membership.status = 'revoked' THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'revoked');
    END IF;
    IF membership_exists THEN
      preserved_membership := membership.status;
    ELSE
      IF (s->>'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
        RETURN jsonb_build_object('status', 'reauth_required');
      END IF;
      IF membership_status = 'verified'
        AND NOT (
          admin_private.contact_verified_v1(req.customer_id, 'email')
          OR admin_private.contact_verified_v1(req.customer_id, 'phone')
        )
      THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'membership'); END IF;
      preserved_membership := membership_status;
      BEGIN
        IF matched_business IS NULL THEN
          saved := public.admin_record_save_v1(
            p_token, 'business', NULL, 0,
            jsonb_build_object('name', btrim(p_payload->>'name'), 'website', p_payload->>'website'),
            note,
            admin_private.commercial_request_uuid_v1(p_request, 'business')
          );
          IF saved->>'status' IS DISTINCT FROM 'success' THEN
            RAISE EXCEPTION 'commercial nested refused' USING ERRCODE = 'P0001';
          END IF;
          matched_business := (saved->>'id')::uuid;
          IF EXISTS (
            SELECT 1 FROM public.onboarding_requests other
            WHERE other.business_id = matched_business AND other.plan_family = 'VOICE'
              AND other.state NOT IN ('CLOSED', 'DECLINED') AND other.id <> req.id
          ) THEN
            saved := jsonb_build_object('status', 'conflict', 'reason', 'business');
            RAISE EXCEPTION 'commercial nested refused' USING ERRCODE = 'P0001';
          END IF;
        END IF;
        saved := public.admin_membership_save_v1(
          p_token, req.customer_id, matched_business, 0, preserved_membership, note,
          admin_private.commercial_request_uuid_v1(p_request, 'membership')
        );
        IF saved->>'status' IS DISTINCT FROM 'success' THEN
          RAISE EXCEPTION 'commercial nested refused' USING ERRCODE = 'P0001';
        END IF;
      EXCEPTION
        WHEN SQLSTATE 'P0001' THEN
          IF SQLERRM <> 'commercial nested refused' THEN RAISE; END IF;
          RETURN saved;
      END;
    END IF;
    UPDATE public.onboarding_requests SET business_id = matched_business WHERE id = req.id RETURNING * INTO req;
    DELETE FROM admin_private.onboarding_request_locations
    WHERE onboarding_request_id = req.id
      AND location_id IN (SELECT locations.id FROM public.locations AS locations WHERE locations.business_id IS DISTINCT FROM matched_business);
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'match_business', previous, req.state, note,
      jsonb_build_object('businessId', matched_business, 'membership', preserved_membership, 'emailVerified', admin_private.contact_verified_v1(req.customer_id, 'email')));
  ELSIF p_operation = 'select_locations' THEN
    IF req.business_id IS NULL OR req.state IN ('DECLINED', 'CLOSED') THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    location_ids := ARRAY[]::uuid[];
    IF p_payload ? 'locationIds' AND jsonb_typeof(p_payload->'locationIds') = 'array' THEN
      IF EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(p_payload->'locationIds') AS value
        WHERE value !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      ) THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
      SELECT coalesce(array_agg(value::uuid), ARRAY[]::uuid[]) INTO location_ids
      FROM jsonb_array_elements_text(p_payload->'locationIds') AS value;
    ELSIF coalesce(p_payload->>'create', '') <> 'true' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF coalesce(cardinality(location_ids), 0) > 0 AND EXISTS (
      SELECT 1 FROM unnest(location_ids) AS picked(id)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.locations location
        WHERE location.id = picked.id AND location.business_id = req.business_id
      )
    ) THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    IF coalesce(p_payload->>'create', '') = 'true' THEN
      IF jsonb_typeof(p_payload->'locationName') IS DISTINCT FROM 'string'
        OR char_length(coalesce(p_payload->>'locationName', '')) > 200
        OR jsonb_typeof(p_payload->'country') IS DISTINCT FROM 'string'
        OR char_length(btrim(p_payload->>'country')) NOT BETWEEN 1 AND 100
        OR coalesce(cardinality(location_ids), 0) + 1 > 20
      THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
      BEGIN
        saved := public.admin_record_save_v1(
          p_token, 'location', NULL, 0,
          jsonb_build_object(
            'name', coalesce(p_payload->>'locationName', ''),
            'country', btrim(p_payload->>'country'),
            'profileUrl', '',
            'businessId', req.business_id
          ),
          note,
          admin_private.commercial_request_uuid_v1(p_request, 'location')
        );
        IF saved->>'status' IS DISTINCT FROM 'success' THEN
          RAISE EXCEPTION 'commercial nested refused' USING ERRCODE = 'P0001';
        END IF;
        created_location := (saved->>'id')::uuid;
      EXCEPTION
        WHEN SQLSTATE 'P0001' THEN
          IF SQLERRM <> 'commercial nested refused' THEN RAISE; END IF;
          RETURN saved;
      END;
      location_ids := location_ids || created_location;
    END IF;
    IF location_ids IS NULL OR cardinality(location_ids) < 1 OR cardinality(location_ids) > 20 THEN
      RAISE EXCEPTION 'location selection failed its own checks';
    END IF;
    DELETE FROM admin_private.onboarding_request_locations
    WHERE onboarding_request_id = req.id AND NOT (location_id = ANY(location_ids));
    INSERT INTO admin_private.onboarding_request_locations(onboarding_request_id, location_id)
    SELECT req.id, picked.id FROM unnest(location_ids) AS picked(id)
    ON CONFLICT DO NOTHING;
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'select_locations', previous, req.state, note,
      jsonb_build_object('locationCount', cardinality(location_ids)));
  ELSIF p_operation = 'mark_ready' THEN
    IF req.customer_id IS NULL OR req.business_id IS NULL OR req.state IN ('DECLINED', 'CLOSED') THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM admin_private.onboarding_request_locations WHERE onboarding_request_id = req.id
    ) THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    SELECT status INTO membership_status FROM public.business_memberships
    WHERE customer_id = req.customer_id AND business_id = req.business_id;
    IF membership_status IS NULL OR membership_status = 'revoked' THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', CASE WHEN membership_status = 'revoked' THEN 'revoked' ELSE 'membership' END);
    END IF;
    email_verified := admin_private.contact_verified_v1(req.customer_id, 'email');
    IF req.state IN ('RECEIVED', 'IN_REVIEW', 'MAILBOX_REQUIRED') THEN
      UPDATE public.onboarding_requests
      SET state = CASE WHEN email_verified THEN 'IN_REVIEW' ELSE 'MAILBOX_REQUIRED' END
      WHERE id = req.id
      RETURNING * INTO req;
    END IF;
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'mark_ready', previous, req.state, note,
      jsonb_build_object('invitationSent', false, 'emailVerified', email_verified, 'membership', membership_status));
  ELSIF p_operation = 'decline' THEN
    IF char_length(note) NOT BETWEEN 10 AND 2000 THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
    IF req.state = 'DECLINED' THEN
      result := jsonb_build_object('status', 'success', 'id', enquiry.id, 'requestId', req.id, 'version', req.record_version, 'existing', true);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, result);
      RETURN result;
    END IF;
    IF req.commercial_subscription_id IS NOT NULL THEN
      SELECT * INTO live_offer FROM public.commercial_subscriptions WHERE id = req.commercial_subscription_id FOR UPDATE;
      IF live_offer.id IS NULL OR live_offer.state IS DISTINCT FROM 'OFFERED' THEN
        RETURN jsonb_build_object('status', 'denied', 'reason', 'offer_state');
      END IF;
      UPDATE public.commercial_subscriptions
      SET state = 'CANCELED', canceled_at = pg_catalog.now()
      WHERE id = live_offer.id AND state = 'OFFERED';
      IF NOT FOUND THEN RETURN jsonb_build_object('status', 'conflict', 'reason', 'offer'); END IF;
      INSERT INTO public.commercial_subscription_events(subscription_id, actor_id, request_id, from_state, to_state, reason)
      VALUES (live_offer.id, actor, p_request, 'OFFERED', 'CANCELED', note);
    END IF;
    UPDATE public.onboarding_requests SET state = 'DECLINED', decline_reason = note WHERE id = req.id RETURNING * INTO req;
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'decline', previous, 'DECLINED', note,
      jsonb_build_object('invitationSent', false, 'offerWithdrawn', live_offer.id IS NOT NULL));
  ELSIF p_operation = 'prepare_offer' THEN
    IF enquiry.source = 'telloya' AND req.product_code IN ('TELLOYA', 'COMPLETE') AND NOT EXISTS (
      SELECT 1 FROM admin_private.telloya_admin_demos AS demo
      WHERE demo.enquiry_id = enquiry.id AND demo.status = 'COMPLETED'
    ) THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'demonstration_not_completed');
    END IF;
    IF req.customer_id IS NULL OR req.business_id IS NULL OR req.state IN ('DECLINED', 'CLOSED') THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    SELECT status INTO membership_status FROM public.business_memberships
    WHERE customer_id = req.customer_id AND business_id = req.business_id;
    IF membership_status IS DISTINCT FROM 'verified'
       AND NOT (
         req.product_code = 'TELLOYA'
         AND admin_private.telloya_offer_issuance_authority_ok_v1(req.customer_id, req.business_id)
       ) THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    SELECT count(*) INTO covered FROM admin_private.onboarding_request_locations WHERE onboarding_request_id = req.id;
    IF covered < 1 THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    IF req.commercial_subscription_id IS NOT NULL THEN
      result := jsonb_build_object('status', 'success', 'id', enquiry.id, 'requestId', req.id, 'version', req.record_version, 'existing', true);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response) VALUES (p_request, actor, fingerprint, result);
      RETURN result;
    END IF;
    IF p_payload ? 'planVersionId' AND jsonb_typeof(p_payload->'planVersionId') <> 'null' THEN
      IF (p_payload->>'planVersionId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object('status', 'invalid');
      END IF;
      SELECT * INTO plan FROM public.plan_versions WHERE id = (p_payload->>'planVersionId')::uuid;
    ELSE
      SELECT count(*) INTO plan_count FROM public.plan_versions
      WHERE product_code = req.product_code AND status = 'APPROVED'
        AND amount_minor IS NOT NULL AND tax_behaviour = 'NOT_APPLICABLE'
        AND terms_ref IS NOT NULL AND effective_from <= pg_catalog.now()
        AND (effective_to IS NULL OR effective_to > pg_catalog.now());
      IF plan_count = 0 THEN
        RETURN jsonb_build_object('status', 'terms_unconfigured', 'id', enquiry.id, 'requestId', req.id);
      END IF;
      IF plan_count IS DISTINCT FROM 1 OR EXISTS (
        SELECT 1 FROM public.plan_versions tiered
        WHERE tiered.product_code = req.product_code AND tiered.status = 'APPROVED'
          AND tiered.tier_code IS NOT NULL
          AND tiered.amount_minor IS NOT NULL AND tiered.tax_behaviour = 'NOT_APPLICABLE'
          AND tiered.terms_ref IS NOT NULL AND tiered.effective_from <= pg_catalog.now()
          AND (tiered.effective_to IS NULL OR tiered.effective_to > pg_catalog.now())
      ) THEN
        RETURN jsonb_build_object('status', 'tier_required', 'id', enquiry.id, 'requestId', req.id);
      END IF;
      SELECT * INTO plan FROM public.plan_versions
      WHERE product_code = req.product_code AND status = 'APPROVED'
        AND tier_code IS NULL
        AND amount_minor IS NOT NULL AND tax_behaviour = 'NOT_APPLICABLE'
        AND terms_ref IS NOT NULL AND effective_from <= pg_catalog.now()
        AND (effective_to IS NULL OR effective_to > pg_catalog.now());
      IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'terms_unconfigured', 'id', enquiry.id, 'requestId', req.id);
      END IF;
    END IF;
    SELECT * INTO chosen_conditions FROM public.commercial_plan_conditions
    WHERE plan_version_id = plan.id AND status = 'APPROVED';
    IF plan.tier_code IS NOT NULL AND chosen_conditions.id IS NOT NULL
      AND chosen_conditions.tier_code IS DISTINCT FROM plan.tier_code THEN
      RETURN jsonb_build_object('status', 'tier_mismatch', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    IF plan.id IS NULL OR plan.product_code IS DISTINCT FROM req.product_code OR plan.status IS DISTINCT FROM 'APPROVED'
      OR plan.amount_minor IS NULL OR plan.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE'
      OR plan.terms_ref IS NULL OR plan.effective_from > pg_catalog.now()
      OR (plan.effective_to IS NOT NULL AND plan.effective_to <= pg_catalog.now())
    THEN RETURN jsonb_build_object('status', 'terms_unconfigured', 'id', enquiry.id, 'requestId', req.id); END IF;
    SELECT count(*) INTO component_count FROM public.plan_components AS pieces WHERE pieces.plan_version_id = plan.id;
    SELECT pieces.quantity_limit INTO telloya_limit FROM public.plan_components AS pieces
    WHERE pieces.plan_version_id = plan.id AND pieces.component_code = 'TELLOYA';
    SELECT pieces.quantity_limit INTO guard_limit FROM public.plan_components AS pieces
    WHERE pieces.plan_version_id = plan.id AND pieces.component_code = 'GUARD';
    IF req.product_code = 'TELLOYA' AND (component_count IS DISTINCT FROM 1 OR telloya_limit IS NULL OR guard_limit IS NOT NULL) THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'components', 'id', enquiry.id, 'requestId', req.id);
    ELSIF req.product_code = 'COMPLETE' AND (component_count IS DISTINCT FROM 2 OR telloya_limit IS NULL OR guard_limit IS NULL) THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'components', 'id', enquiry.id, 'requestId', req.id);
    ELSIF req.product_code NOT IN ('TELLOYA', 'COMPLETE') THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'components', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    IF covered IS DISTINCT FROM telloya_limit THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'locations', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    IF chosen_conditions.id IS NULL OR chosen_conditions.status IS DISTINCT FROM 'APPROVED' THEN
      RETURN jsonb_build_object(
        'status', 'terms_unconfigured',
        'reason', CASE WHEN plan.tier_code = 'CUSTOM' THEN 'quotation' ELSE 'conditions' END,
        'id', enquiry.id, 'requestId', req.id
      );
    END IF;
    IF plan.tier_code IS NOT NULL AND chosen_conditions.tier_code IS DISTINCT FROM plan.tier_code THEN
      RETURN jsonb_build_object('status', 'tier_mismatch', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    IF plan.currency IS DISTINCT FROM 'GBP'
      OR plan.billing_cadence IS DISTINCT FROM 'MONTH'
      OR plan.amount_minor IS NULL
      OR plan.amount_minor <= 0
      OR (
        req.product_code = 'TELLOYA'
        AND (
          chosen_conditions.base_amount_minor IS DISTINCT FROM plan.amount_minor
          OR (
            chosen_conditions.guard_unit_amount_minor IS NOT NULL
            AND chosen_conditions.guard_unit_amount_minor IS DISTINCT FROM 999
          )
        )
      )
      OR (
        req.product_code = 'COMPLETE'
        AND (
          chosen_conditions.guard_unit_amount_minor IS NULL
          OR chosen_conditions.base_amount_minor
            + chosen_conditions.guard_unit_amount_minor * guard_limit
            IS DISTINCT FROM plan.amount_minor
        )
      )
    THEN
      RETURN jsonb_build_object(
        'status', 'terms_unconfigured',
        'reason', CASE WHEN plan.tier_code = 'CUSTOM' AND plan.amount_minor IS NULL THEN 'quotation' ELSE 'price' END,
        'id', enquiry.id, 'requestId', req.id
      );
    END IF;
    IF plan.terms_ref IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.commercial_agreement_versions agreement
      WHERE agreement.product_code = plan.product_code
        AND agreement.version_ref = plan.terms_ref
        AND agreement.status = 'APPROVED'
    ) THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'agreement', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    addon_count := 0;
    guard_ids := ARRAY[]::uuid[];
    IF p_payload ? 'guardLocationIds' AND jsonb_typeof(p_payload->'guardLocationIds') = 'array' THEN
      IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(p_payload->'guardLocationIds') AS listed(value)
        WHERE listed.value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ) THEN
        RETURN jsonb_build_object('status', 'invalid');
      END IF;
      SELECT coalesce(array_agg(DISTINCT listed.value::uuid), ARRAY[]::uuid[])
      INTO guard_ids
      FROM jsonb_array_elements_text(p_payload->'guardLocationIds') AS listed(value);
      addon_count := coalesce(cardinality(guard_ids), 0);
    ELSIF p_payload ? 'guardLocationIds' AND p_payload->'guardLocationIds' IS DISTINCT FROM 'null'::jsonb THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF addon_count > 999 THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF addon_count > 0 AND EXISTS (
      SELECT 1
      FROM unnest(guard_ids) AS picked(location_id)
      WHERE NOT EXISTS (
        SELECT 1
        FROM public.locations location
        WHERE location.id = picked.location_id
          AND location.business_id = req.business_id
      )
    ) THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'guard', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    IF req.product_code = 'COMPLETE' AND addon_count > 0 THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'guard', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    IF req.product_code = 'TELLOYA' AND addon_count > 0
      AND chosen_conditions.guard_unit_amount_minor IS DISTINCT FROM 999
    THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'price', 'id', enquiry.id, 'requestId', req.id);
    END IF;
    composed_amount := plan.amount_minor;
    IF req.product_code = 'TELLOYA' AND addon_count > 0 THEN
      composed_amount := plan.amount_minor + 999 * addon_count;
    END IF;
    SELECT id INTO occupying FROM public.commercial_subscriptions
    WHERE business_id = req.business_id AND state IN ('ACTIVE', 'PAUSED', 'PAST_DUE', 'CANCEL_AT_PERIOD_END')
    LIMIT 1;
    IF EXISTS (
      SELECT 1 FROM public.commercial_subscriptions
      WHERE business_id = req.business_id AND state IN ('OFFERED', 'ACCEPTED', 'PAYMENT_PENDING')
    ) THEN RETURN jsonb_build_object('status', 'conflict', 'reason', 'offer'); END IF;
    FOR attempt IN 1..8 LOOP
      opened_ref := admin_private.commercial_public_ref_v1();
      BEGIN
        INSERT INTO public.commercial_subscriptions(
          public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
          amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref,
          succeeds_subscription_id
        ) VALUES (
          opened_ref, req.customer_id, req.business_id, 'VOICE', plan.id, 'BILLABLE', 'DRAFT',
          composed_amount, plan.currency, plan.tax_behaviour, NULL, plan.billing_cadence, plan.terms_ref,
          occupying
        ) RETURNING id INTO opened_subscription;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        opened_subscription := NULL;
      END;
    END LOOP;
    IF opened_subscription IS NULL THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
    FOR piece IN
      SELECT pieces.component_code, pieces.quantity_limit
      FROM public.plan_components AS pieces
      WHERE pieces.plan_version_id = plan.id
    LOOP
      INSERT INTO public.commercial_subscription_items(
        subscription_id, component_code, quantity, quantity_limit_snapshot
      ) VALUES (opened_subscription, piece.component_code, piece.quantity_limit, piece.quantity_limit);
    END LOOP;
    IF req.product_code = 'TELLOYA' AND addon_count > 0 THEN
      INSERT INTO public.commercial_subscription_items(
        subscription_id, component_code, quantity, quantity_limit_snapshot
      ) VALUES (opened_subscription, 'GUARD', addon_count, addon_count);
      INSERT INTO admin_private.commercial_offer_guard_locations(subscription_id, location_id)
      SELECT opened_subscription, picked.location_id
      FROM unnest(guard_ids) AS picked(location_id);
    END IF;
    UPDATE public.commercial_subscriptions SET state = 'OFFERED' WHERE id = opened_subscription;
    UPDATE public.onboarding_requests
    SET commercial_subscription_id = opened_subscription, state = 'OFFERED'
    WHERE id = req.id
    RETURNING * INTO req;
    INSERT INTO public.commercial_subscription_events(subscription_id, actor_id, request_id, from_state, to_state, reason)
    VALUES (opened_subscription, actor, p_request, 'DRAFT', 'OFFERED', note);
    PERFORM admin_private.onboarding_event_v1(req.id, actor, p_request, 'prepare_offer', previous, 'OFFERED', note,
      jsonb_build_object('planVersionId', plan.id, 'tierCode', plan.tier_code, 'amountMinor', composed_amount, 'guardLocationCount', addon_count, 'taxBehaviour', plan.tax_behaviour, 'invitationSent', false, 'paymentRecorded', false));
  ELSE
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF req.record_version IS NOT DISTINCT FROM p_version THEN
    UPDATE public.onboarding_requests
    SET updated_at = pg_catalog.now()
    WHERE id = req.id
    RETURNING * INTO req;
  END IF;

  result := jsonb_build_object('status', outcome, 'id', enquiry.id, 'requestId', req.id, 'version', req.record_version);
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, result);
  RETURN result;
END;
$$;

-- Prepare offer from draft without mailbox verification gate
CREATE OR REPLACE FUNCTION public.telloya_prepare_offer_from_draft_v1(
  p_token text,
  p_request uuid,
  p_enquiry uuid,
  p_expected_draft_version integer,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_receipt admin_private.telloya_approve_send_receipts;
  v_fingerprint text;
  v_enquiry public.enquiries;
  v_req public.onboarding_requests;
  v_draft admin_private.telloya_offer_drafts;
  v_plan public.plan_versions;
  v_conditions public.commercial_plan_conditions;
  v_sub public.commercial_subscriptions;
  v_prepare jsonb;
  v_prepare_key uuid;
  v_guard_ids uuid[];
  v_guard_count integer;
  v_result jsonb;
  v_reason text;
  v_plan_amount integer;
  v_minutes integer;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_enquiry IS NULL OR p_expected_draft_version IS NULL OR p_expected_draft_version < 1 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_reason := left(btrim(coalesce(p_reason, '')), 500);
  IF char_length(v_reason) < 8 THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'reason');
  END IF;

  v_fingerprint := 'prepare_from_draft:' || p_enquiry::text || ':' || p_expected_draft_version::text;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO v_receipt FROM admin_private.telloya_approve_send_receipts WHERE request_id = p_request;
  IF FOUND THEN
    IF v_receipt.fingerprint IS DISTINCT FROM v_fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict', 'reason', 'fingerprint');
    END IF;
    RETURN v_receipt.response;
  END IF;

  SELECT * INTO v_enquiry FROM public.enquiries WHERE id = p_enquiry;
  IF v_enquiry.id IS NULL OR v_enquiry.source IS DISTINCT FROM 'telloya' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_telloya');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.telloya_admin_demos AS demo
    WHERE demo.enquiry_id = v_enquiry.id AND demo.status = 'COMPLETED'
  ) THEN
    RETURN jsonb_build_object('status', 'demonstration_not_completed');
  END IF;

  SELECT * INTO v_req FROM public.onboarding_requests
  WHERE enquiry_id = v_enquiry.id
    AND product_code = 'TELLOYA'
    AND state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF v_req.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'onboarding_missing');
  END IF;
  IF v_req.customer_id IS NULL OR v_req.business_id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'identity');
  END IF;
  IF admin_private.telloya_offer_issuance_authority_ok_v1(v_req.customer_id, v_req.business_id) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'authority');
  END IF;
  -- R9-15: mailbox verification is not required to issue the offer email; acceptance/payment stay gated.
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.onboarding_request_locations WHERE onboarding_request_id = v_req.id
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'operating_location');
  END IF;

  SELECT * INTO v_draft FROM admin_private.telloya_offer_drafts
  WHERE onboarding_request_id = v_req.id
  FOR UPDATE;
  IF v_draft.onboarding_request_id IS NULL THEN
    RETURN jsonb_build_object('status', 'draft_required');
  END IF;
  IF v_draft.record_version IS DISTINCT FROM p_expected_draft_version THEN
    RETURN jsonb_build_object('status', 'stale_draft', 'version', v_draft.record_version);
  END IF;
  IF v_draft.plan_tier IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'plan_tier');
  END IF;
  IF v_draft.proposed_guard_quantity > 0 AND cardinality(v_draft.guard_location_ids) = 0 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'guard_unresolved');
  END IF;
  v_guard_ids := coalesce(v_draft.guard_location_ids, '{}'::uuid[]);
  v_guard_count := cardinality(v_guard_ids);
  IF v_guard_count > 0 AND EXISTS (
    SELECT 1 FROM unnest(v_guard_ids) AS picked(location_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.locations AS location
      WHERE location.id = picked.location_id AND location.business_id = v_req.business_id
    )
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'guard');
  END IF;

  IF v_draft.plan_tier = 'custom' THEN
    IF v_draft.custom_amount_minor IS NULL OR v_draft.custom_amount_minor <= 0
       OR v_draft.custom_included_minutes IS NULL OR v_draft.custom_included_minutes < 1 THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'custom_incomplete');
    END IF;
    SELECT plan.* INTO v_plan
    FROM public.plan_versions AS plan
    JOIN public.commercial_plan_conditions AS conditions
      ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
    WHERE plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED' AND plan.tier_code = 'CUSTOM'
      AND plan.amount_minor = v_draft.custom_amount_minor
      AND conditions.included_minutes = v_draft.custom_included_minutes
      AND plan.currency = 'GBP' AND plan.billing_cadence = 'MONTH'
      AND plan.tax_behaviour = 'NOT_APPLICABLE'
      AND plan.amount_minor IS NOT NULL AND plan.effective_from <= pg_catalog.now()
      AND (plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now())
    ORDER BY plan.version_number DESC
    LIMIT 1;
  ELSE
    SELECT published.amount_minor, published.included_minutes
    INTO v_plan_amount, v_minutes
    FROM admin_private.telloya_published_standard_v1(v_draft.plan_tier) AS published;
    IF v_plan_amount IS NULL OR v_minutes IS NULL THEN
      RETURN jsonb_build_object('status', 'invalid', 'reason', 'plan_tier');
    END IF;
    SELECT plan.* INTO v_plan
    FROM public.plan_versions AS plan
    JOIN public.commercial_plan_conditions AS conditions
      ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
    WHERE plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED'
      AND lower(plan.tier_code) = v_draft.plan_tier
      AND plan.amount_minor = v_plan_amount
      AND conditions.included_minutes = v_minutes
      AND plan.currency = 'GBP' AND plan.billing_cadence = 'MONTH'
      AND plan.tax_behaviour = 'NOT_APPLICABLE'
      AND plan.amount_minor IS NOT NULL AND plan.effective_from <= pg_catalog.now()
      AND (plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now())
    ORDER BY plan.version_number DESC
    LIMIT 1;
  END IF;
  IF v_plan.id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'terms_unconfigured',
      'reason', CASE
        WHEN v_draft.plan_tier = 'custom' THEN 'custom_approval'
        ELSE 'standard_mismatch'
      END
    );
  END IF;
  SELECT * INTO v_conditions FROM public.commercial_plan_conditions
  WHERE plan_version_id = v_plan.id AND status = 'APPROVED';
  IF v_conditions.id IS NULL THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'conditions');
  END IF;
  IF v_draft.plan_tier = 'custom'
     AND (
       v_plan.amount_minor IS DISTINCT FROM v_draft.custom_amount_minor
       OR v_conditions.included_minutes IS DISTINCT FROM v_draft.custom_included_minutes
     ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'custom_mismatch');
  END IF;
  IF v_draft.plan_tier IS DISTINCT FROM 'custom' THEN
    SELECT published.amount_minor, published.included_minutes
    INTO v_plan_amount, v_minutes
    FROM admin_private.telloya_published_standard_v1(v_draft.plan_tier) AS published;
    IF v_plan.amount_minor IS DISTINCT FROM v_plan_amount
       OR v_conditions.included_minutes IS DISTINCT FROM v_minutes THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'standard_mismatch');
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.commercial_agreement_versions AS agreement
    WHERE agreement.product_code = 'TELLOYA'
      AND agreement.version_ref = v_plan.terms_ref
      AND agreement.status = 'APPROVED'
  ) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'agreement');
  END IF;

  IF v_req.commercial_subscription_id IS NOT NULL THEN
    SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = v_req.commercial_subscription_id;
    IF v_sub.plan_version_id IS DISTINCT FROM v_plan.id
       OR v_sub.amount_minor IS DISTINCT FROM (v_plan.amount_minor + 999 * v_guard_count)
       OR (
         SELECT count(*)::integer FROM admin_private.commercial_offer_guard_locations
         WHERE subscription_id = v_sub.id
       ) IS DISTINCT FROM v_guard_count
       OR EXISTS (
         SELECT 1 FROM unnest(v_guard_ids) AS picked(location_id)
         WHERE NOT EXISTS (
           SELECT 1 FROM admin_private.commercial_offer_guard_locations AS chosen
           WHERE chosen.subscription_id = v_sub.id AND chosen.location_id = picked.location_id
         )
       ) THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'offer_mismatch');
    END IF;
    v_result := jsonb_build_object(
      'status', 'success',
      'existing', true,
      'subscriptionId', v_sub.id,
      'version', v_sub.record_version,
      'amountMinor', v_sub.amount_minor,
      'planVersionId', v_sub.plan_version_id,
      'draftVersion', v_draft.record_version,
      'onboardingRequestId', v_req.id
    );
    BEGIN
      INSERT INTO admin_private.telloya_approve_send_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, v_actor, v_fingerprint, v_result);
    EXCEPTION WHEN unique_violation THEN
      SELECT * INTO v_receipt FROM admin_private.telloya_approve_send_receipts WHERE request_id = p_request;
      IF FOUND THEN
        IF v_receipt.fingerprint IS DISTINCT FROM v_fingerprint THEN
          RETURN jsonb_build_object('status', 'conflict', 'reason', 'fingerprint');
        END IF;
        RETURN v_receipt.response;
      END IF;
      RAISE;
    END;
    RETURN v_result;
  END IF;

  v_prepare_key := admin_private.commercial_request_uuid_v1(p_request, 'prepare');
  v_prepare := public.admin_commercial_command_v1(
    p_token,
    v_prepare_key,
    'prepare_offer',
    jsonb_build_object(
      'enquiryId', p_enquiry,
      'planVersionId', v_plan.id,
      'guardLocationIds', to_jsonb(v_guard_ids),
      'reason', v_reason
    ),
    v_req.record_version
  );
  IF v_prepare->>'status' IS DISTINCT FROM 'success' THEN
    RETURN v_prepare;
  END IF;

  SELECT * INTO v_req FROM public.onboarding_requests WHERE id = v_req.id;
  SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = v_req.commercial_subscription_id;
  v_result := jsonb_build_object(
    'status', 'success',
    'existing', false,
    'subscriptionId', v_sub.id,
    'version', v_sub.record_version,
    'amountMinor', v_sub.amount_minor,
    'planVersionId', v_sub.plan_version_id,
    'draftVersion', v_draft.record_version,
    'requestVersion', v_req.record_version,
    'onboardingRequestId', v_req.id
  );
  BEGIN
    INSERT INTO admin_private.telloya_approve_send_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, v_actor, v_fingerprint, v_result);
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_receipt FROM admin_private.telloya_approve_send_receipts WHERE request_id = p_request;
    IF FOUND THEN
      IF v_receipt.fingerprint IS DISTINCT FROM v_fingerprint THEN
        RETURN jsonb_build_object('status', 'conflict', 'reason', 'fingerprint');
      END IF;
      RETURN v_receipt.response;
    END IF;
    RAISE;
  END;
  RETURN v_result;
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_prepare_offer_from_draft_v1(text, uuid, uuid, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_prepare_offer_from_draft_v1(text, uuid, uuid, integer, text)
  TO service_role;

-- Queue offer mail with demo attestation; invite CTA when mailbox unverified
DROP FUNCTION IF EXISTS public.telloya_offer_mail_v1(text, uuid, uuid, integer, text);
DROP FUNCTION IF EXISTS public.telloya_offer_mail_v1(text, uuid, uuid, integer, text, text);
CREATE OR REPLACE FUNCTION public.telloya_offer_mail_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_expected_version integer,
  p_origin text,
  p_invitation_hashes text[] DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_enabled boolean := false;
  v_sub public.commercial_subscriptions;
  v_link record;
  v_email text;
  v_customer_name text;
  v_existing public.communications;
  v_tier text;
  v_minutes integer;
  v_plan_amount integer;
  v_guard integer;
  v_template_version integer;
  v_template_reason text;
  v_template_body text;
  v_plan_label text;
  v_minutes_text text;
  v_guard_text text;
  v_base_price text;
  v_price text;
  v_href text;
  v_custom_notes text := '';
  v_composed jsonb;
  v_comm public.communications;
  v_onboarding public.onboarding_requests;
  v_next_generation integer;
  v_chosen_hash text;
  v_email_verified boolean := false;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_expected_version IS NULL
     OR p_origin IS NULL OR p_origin !~ '^https://[a-z0-9.-]+$'
     OR (
       p_origin !~ '^https://([a-z0-9-]+\.)*(profilerelaunch\.com|telloya\.com)$'
       AND p_origin <> 'https://localhost'
       AND p_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
     ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT control.mail_enabled INTO v_enabled FROM admin_private.telloya_offer_mail_control AS control LIMIT 1;
  IF COALESCE(v_enabled, false) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'mail_disabled');
  END IF;
  SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'offer_not_open');
  END IF;
  SELECT * INTO v_existing
  FROM public.communications
  WHERE commercial_subscription_id = p_subscription AND template_key = 'TELLOYA_OFFER' AND lifecycle IS DISTINCT FROM 'CANCELLED'
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('status', 'replay', 'communicationId', v_existing.id, 'deliveryStatus', v_existing.delivery_status);
  END IF;
  SELECT * INTO v_link FROM admin_private.telloya_linked_offer_v1(v_sub.id) AS linked;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ineligible');
  END IF;
  IF v_sub.state IS DISTINCT FROM 'OFFERED' THEN
    RETURN jsonb_build_object('status', 'offer_not_open');
  END IF;
  IF v_sub.record_version IS DISTINCT FROM p_expected_version THEN
    RETURN jsonb_build_object('status', 'stale_version', 'version', v_sub.record_version);
  END IF;
  IF v_link.demo_completed IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'demonstration_not_completed');
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.telloya_offer_amendments AS amendment
    WHERE amendment.subscription_id = v_sub.id AND amendment.status = 'REQUESTED'
  ) THEN
    RETURN jsonb_build_object('status', 'amendment_pending');
  END IF;
  IF admin_private.telloya_offer_issuance_authority_ok_v1(v_sub.customer_id, v_sub.business_id) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'authority');
  END IF;
  IF v_sub.public_ref !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT admin_private.normalize_email_v1(email), full_name INTO v_email, v_customer_name
  FROM public.customers WHERE id = v_sub.customer_id;
  IF v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  -- R9-15: unverified mailbox may receive the offer+portal access email; test allowlist still applies.
  IF admin_private.telloya_offer_mail_test_recipient_permitted_v1(v_sub.customer_id, v_email) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'test_recipient_not_allowed');
  END IF;
  SELECT version, reason, body_text_template
  INTO v_template_version, v_template_reason, v_template_body
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_OFFER' AND status = 'APPROVED'
  ORDER BY version DESC
  LIMIT 1;
  IF v_template_version IS NULL THEN
    RETURN jsonb_build_object('status', 'template_unapproved');
  END IF;
  -- Approved immutable body must exactly equal the versioned composer contract.
  -- A generic reason/body mention is not enough.
  IF v_template_body IS DISTINCT FROM admin_private.telloya_offer_composer_contract_body_v1() THEN
    RETURN jsonb_build_object(
      'status', 'template_unapproved',
      'reason', 'composer_contract',
      'composerContract', admin_private.telloya_offer_composer_contract_id_v1()
    );
  END IF;
  SELECT chosen.tier_code, chosen.included_minutes, chosen.amount_minor
  INTO v_tier, v_minutes, v_plan_amount
  FROM (
    SELECT plan.tier_code, conditions.included_minutes, plan.amount_minor
    FROM public.plan_versions AS plan
    JOIN public.commercial_plan_conditions AS conditions
      ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
    WHERE plan.id = v_sub.plan_version_id AND plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED'
    LIMIT 1
  ) AS chosen;
  SELECT count(*)::integer INTO v_guard
  FROM admin_private.commercial_offer_guard_locations AS chosen
  WHERE chosen.subscription_id = v_sub.id;
  v_plan_label := CASE v_tier
    WHEN 'BASIC' THEN 'Basic'
    WHEN 'GROWTH' THEN 'Growth'
    WHEN 'PRO' THEN 'Pro'
    WHEN 'CUSTOM' THEN 'Custom'
    ELSE NULL
  END;
  IF v_plan_label IS NULL OR v_plan_amount IS NULL OR v_sub.amount_minor IS DISTINCT FROM v_plan_amount + (999 * v_guard) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured');
  END IF;
  IF v_sub.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE'
     OR EXISTS (
       SELECT 1 FROM public.plan_versions AS plan
       WHERE plan.id = v_sub.plan_version_id
         AND plan.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE'
     ) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'tax');
  END IF;
  IF v_sub.terms_ref IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.commercial_agreement_versions AS agreement
    WHERE agreement.product_code = 'TELLOYA'
      AND agreement.version_ref = v_sub.terms_ref
      AND agreement.status = 'APPROVED'
  ) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'agreement');
  END IF;
  SELECT coalesce(draft.custom_requirements, '') INTO v_custom_notes
  FROM public.onboarding_requests AS request
  LEFT JOIN admin_private.telloya_offer_drafts AS draft ON draft.onboarding_request_id = request.id
  WHERE request.commercial_subscription_id = v_sub.id
  ORDER BY request.created_at DESC
  LIMIT 1;
  v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text END;
  v_guard_text := CASE
    WHEN v_guard = 0 THEN 'not included'
    ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
      || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
  END;
  v_base_price := admin_private.telloya_gbp_v1(v_plan_amount);
  v_price := admin_private.telloya_gbp_v1(v_sub.amount_minor);
  v_email_verified := admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS TRUE;
  IF v_email_verified IS DISTINCT FROM true THEN
    -- Combined offer + portal access: placeholder materialised at SEND_EMAIL time.
    IF p_invitation_hashes IS NULL OR cardinality(p_invitation_hashes) IS DISTINCT FROM 3
       OR EXISTS (SELECT 1 FROM unnest(p_invitation_hashes) AS hash WHERE hash !~ '^[a-f0-9]{64}$')
       OR (SELECT count(DISTINCT hash) FROM unnest(p_invitation_hashes) AS hash) IS DISTINCT FROM 3
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'invitation_hashes');
    END IF;
    v_href := p_origin || '/login/invite/ready';
  ELSE
    v_href := p_origin || '/portal/onboarding/offer/' || v_sub.public_ref;
  END IF;
  v_composed := admin_private.telloya_offer_compose_v1(
    v_link.enquiry_ref, v_customer_name, v_plan_label, v_minutes_text,
    v_base_price, v_guard_text, v_price, v_custom_notes, false, v_href
  );
  BEGIN
    INSERT INTO public.communications(
      case_id, customer_id, business_id, commercial_subscription_id,
      channel, communication_type, direction, recipient, subject, body_text, body_html,
      status, lifecycle, delivery_status, template_key, template_version,
      author_id, reviewer_id, reviewed_at, queued_at, sender_address, reply_to_address,
      content_version, record_version, content_locked, link_key_version
    ) VALUES (
      NULL, v_sub.customer_id, v_sub.business_id, v_sub.id,
      'EMAIL', 'TELLOYA_OFFER', 'OUTBOUND', v_email,
      v_composed->>'subject', v_composed->>'text', v_composed->>'html',
      'PENDING', 'QUEUED', 'NONE', 'TELLOYA_OFFER', v_template_version,
      v_actor, v_actor, pg_catalog.now(), pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
      1, 1, true, 1
    ) RETURNING * INTO v_comm;
    PERFORM admin_private.enqueue_outbox_v1(
      'send-email:' || v_comm.id::text || ':v' || v_comm.content_version::text,
      'SEND_EMAIL', 'communication', v_comm.id,
      jsonb_build_object('communicationId', v_comm.id, 'contentVersion', v_comm.content_version)
    );
    PERFORM admin_private.append_delivery_event_v1(v_comm.id, 'QUEUED', 'Telloya offer email queued for the provider. Queued is not delivered.');
    PERFORM admin_private.write_record_audit_v1(
      v_actor, 'COMMUNICATION_CHANGED', 'success', v_comm.id, p_request, 'communication',
      'Queued a Telloya offer email. The provider has not accepted it.',
      jsonb_build_object(
        'operation', 'queue_telloya_offer',
        'enquiryRef', v_link.enquiry_ref,
        'composerVersion', 1,
        'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
        'templateVersion', v_template_version
      )
    );
    IF v_email_verified IS DISTINCT FROM true THEN
      SELECT * INTO v_onboarding
      FROM public.onboarding_requests AS request
      WHERE request.commercial_subscription_id = v_sub.id
        AND request.product_code = 'TELLOYA'
        AND request.state NOT IN ('CLOSED', 'DECLINED')
      ORDER BY request.created_at DESC
      LIMIT 1;
      IF v_onboarding.id IS NULL OR v_onboarding.customer_id IS DISTINCT FROM v_sub.customer_id THEN
        RAISE EXCEPTION 'telloya_offer_mail_missing_onboarding';
      END IF;
      -- Replace any open invitation so the offer email owns portal access.
      PERFORM set_config('admin.invitation_maintenance', 'on', true);
      UPDATE admin_private.onboarding_invitations
        SET revoked_at = now()
        WHERE onboarding_request_id = v_onboarding.id
          AND consumed_at IS NULL
          AND revoked_at IS NULL;
      PERFORM set_config('admin.invitation_maintenance', 'off', true);
      SELECT coalesce(max(generation), 0) + 1 INTO v_next_generation
      FROM admin_private.onboarding_invitations
      WHERE onboarding_request_id = v_onboarding.id;
      IF v_next_generation > 3 THEN
        RAISE EXCEPTION 'telloya_offer_mail_invitation_cap';
      END IF;
      v_chosen_hash := p_invitation_hashes[v_next_generation];
      IF v_chosen_hash IS NULL THEN
        RAISE EXCEPTION 'telloya_offer_mail_invitation_hash';
      END IF;
      PERFORM set_config('admin.invitation_dispatch', 'on', true);
      INSERT INTO admin_private.onboarding_invitations(
        token_hash, onboarding_request_id, email_snapshot, expires_at, customer_id,
        send_count, generation, link_key_version, communication_id
      ) VALUES (
        v_chosen_hash, v_onboarding.id, v_email, now() + interval '7 days', v_sub.customer_id,
        1, v_next_generation, coalesce(v_comm.link_key_version, 1), v_comm.id
      );
      PERFORM set_config('admin.invitation_dispatch', 'off', true);
    END IF;
    RETURN jsonb_build_object(
      'status', 'queued',
      'communicationId', v_comm.id,
      'deliveryStatus', v_comm.delivery_status,
      'composerVersion', 1,
      'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
      'portalAccess', CASE WHEN v_email_verified THEN 'offer' ELSE 'invite' END
    );
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.communications
    WHERE commercial_subscription_id = p_subscription AND template_key = 'TELLOYA_OFFER' AND lifecycle IS DISTINCT FROM 'CANCELLED'
    ORDER BY created_at DESC LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('status', 'replay', 'communicationId', v_existing.id, 'deliveryStatus', v_existing.delivery_status);
    END IF;
    RAISE;
  END;
END;
$fn$;

-- Lightweight Admin read: whether demo attestation is already on the membership.
CREATE OR REPLACE FUNCTION public.telloya_demo_authority_status_v1(
  p_token text,
  p_enquiry uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_req public.onboarding_requests;
  membership public.business_memberships;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_enquiry IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_req FROM public.onboarding_requests
  WHERE enquiry_id = p_enquiry
    AND product_code = 'TELLOYA'
    AND state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_req.id IS NULL OR v_req.customer_id IS NULL OR v_req.business_id IS NULL THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  SELECT * INTO membership FROM public.business_memberships
  WHERE customer_id = v_req.customer_id AND business_id = v_req.business_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  IF membership.status = 'verified' THEN
    RETURN jsonb_build_object('status', 'verified');
  END IF;
  IF membership.status = 'revoked' THEN
    RETURN jsonb_build_object('status', 'revoked');
  END IF;
  IF membership.status = 'pending'
     AND membership.evidence LIKE admin_private.telloya_demo_authority_prefix_v1() || '%' THEN
    RETURN jsonb_build_object('status', 'attested_pending');
  END IF;
  RETURN jsonb_build_object('status', 'missing');
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_demo_authority_status_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_demo_authority_status_v1(text, uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.telloya_offer_mail_v1(text, uuid, uuid, integer, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_mail_v1(text, uuid, uuid, integer, text, text[])
  TO service_role;


-- R9-15 provider-ready: demo-attested pending + invite-bound unverified mailbox.
CREATE OR REPLACE FUNCTION admin_private.telloya_offer_mail_provider_ready_v1(
  p_communication uuid
) RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_comm public.communications;
  v_sub public.commercial_subscriptions;
  v_email text;
  v_recipient text;
  v_enabled boolean := false;
  v_template_body text;
BEGIN
  IF p_communication IS NULL THEN
    RETURN 'invalid';
  END IF;
  SELECT * INTO v_comm FROM public.communications AS communications WHERE communications.id = p_communication;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  -- Callers only invoke this for TELLOYA_OFFER; non-Telloya returns NULL.
  IF v_comm.template_key IS DISTINCT FROM 'TELLOYA_OFFER' THEN
    RETURN NULL;
  END IF;
  IF v_comm.case_id IS NOT NULL OR v_comm.commercial_subscription_id IS NULL THEN
    RETURN 'structure';
  END IF;
  SELECT * INTO v_sub
  FROM public.commercial_subscriptions AS subscriptions
  WHERE subscriptions.id = v_comm.commercial_subscription_id;
  IF NOT FOUND
     OR v_sub.customer_id IS DISTINCT FROM v_comm.customer_id
     OR v_sub.business_id IS DISTINCT FROM v_comm.business_id
  THEN
    RETURN 'subscription_mismatch';
  END IF;
  IF v_sub.state IS DISTINCT FROM 'OFFERED' THEN
    RETURN 'offer_not_open';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_offer_amendments AS amendment
    WHERE amendment.subscription_id = v_sub.id
      AND amendment.status = 'REQUESTED'
  ) THEN
    RETURN 'amendment_pending';
  END IF;
  SELECT control.mail_enabled INTO v_enabled
  FROM admin_private.telloya_offer_mail_control AS control
  LIMIT 1;
  IF COALESCE(v_enabled, false) IS DISTINCT FROM true THEN
    RETURN 'mail_disabled';
  END IF;
  IF admin_private.telloya_offer_issuance_authority_ok_v1(v_sub.customer_id, v_sub.business_id) IS DISTINCT FROM true THEN
    RETURN 'authority';
  END IF;
  IF admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS DISTINCT FROM true THEN
    IF NOT EXISTS (
      SELECT 1
      FROM admin_private.onboarding_invitations AS invitation
      WHERE invitation.communication_id = v_comm.id
        AND invitation.revoked_at IS NULL
        AND invitation.consumed_at IS NULL
        AND invitation.expires_at > now()
    ) THEN
      RETURN 'recipient_unverified';
    END IF;
    IF position('/login/invite/ready' IN coalesce(v_comm.body_text, '')) = 0
       OR position('/login/invite/ready' IN coalesce(v_comm.body_html, '')) = 0
    THEN
      RETURN 'invite_placeholder';
    END IF;
  END IF;
  SELECT admin_private.normalize_email_v1(customers.email) INTO v_email
  FROM public.customers AS customers
  WHERE customers.id = v_sub.customer_id;
  v_recipient := admin_private.normalize_email_v1(v_comm.recipient);
  IF v_email IS NULL OR v_recipient IS NULL OR v_email IS DISTINCT FROM v_recipient THEN
    RETURN 'recipient_mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.telloya_offer_mail_test_recipients AS allowed
    WHERE allowed.enabled IS TRUE
      AND allowed.customer_id = v_sub.customer_id
      AND allowed.email_normalized = v_email
  ) THEN
    RETURN 'test_recipient_not_allowed';
  END IF;
  SELECT templates.body_text_template INTO v_template_body
  FROM admin_private.communication_templates AS templates
  WHERE templates.template_key = 'TELLOYA_OFFER'
    AND templates.status = 'APPROVED'
  ORDER BY templates.version DESC
  LIMIT 1;
  IF v_template_body IS NULL
     OR v_template_body IS DISTINCT FROM admin_private.telloya_offer_composer_contract_body_v1()
  THEN
    RETURN 'template';
  END IF;
  IF position(
       admin_private.telloya_offer_composer_contract_id_v1()
       IN coalesce(v_comm.body_html, '')
     ) = 0
  THEN
    RETURN 'template';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_offer_mail_provider_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.telloya_offer_mail_provider_ready_v1(uuid)
  TO service_role;

-- R9-15 load_send: materialise invite for TELLOYA_OFFER with placeholder.
CREATE OR REPLACE FUNCTION public.communication_load_send_v1(p_communication uuid, p_content_version integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  row public.communications;
  origin text;
  upload text;
  invitation_hash text;
  invitation_request uuid;
  invitation_generation integer;
  result jsonb;
BEGIN
  IF p_communication IS NULL OR p_content_version IS NULL OR p_content_version < 1 THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO row FROM public.communications WHERE id = p_communication;
  IF row.id IS NULL OR row.lifecycle IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF row.lifecycle <> 'QUEUED' OR row.content_locked IS NOT TRUE OR row.content_version <> p_content_version
    OR btrim(coalesce(row.recipient, '')) = '' OR btrim(coalesce(row.subject, '')) = ''
    OR btrim(coalesce(row.body_text, '')) = '' OR btrim(coalesce(row.sender_address, '')) = ''
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF row.template_key IN ('EVIDENCE_REQUEST', 'QUOTE_OFFER') THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/action/[0-9a-f-]{36}');
    IF upload IS NULL OR position('#t=' in row.body_text) > 0 OR position('#t=' in coalesce(row.body_html, '')) > 0 THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    origin := regexp_replace(upload, '/action/.*$', '');
  ELSIF row.template_key = 'GUIDED_PAYMENT_REQUEST' THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/payments');
    IF upload IS NULL
      OR position('#t=' in row.body_text) > 0
      OR position('#t=' in coalesce(row.body_html, '')) > 0
      OR position('/action/' in row.body_text) > 0
      OR position('/action/' in coalesce(row.body_html, '')) > 0
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    origin := regexp_replace(upload, '/portal/cases/.*$', '');
  ELSIF row.template_key IN ('PAYMENT_CONFIRMATION', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION') THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
    IF upload IS NULL OR position('#t=' in row.body_text) > 0 OR position('#t=' in coalesce(row.body_html, '')) > 0
      OR position('/action/' in row.body_text) > 0 OR position('/action/' in coalesce(row.body_html, '')) > 0
    THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    origin := regexp_replace(upload, '/portal/cases/.*$', '');
  ELSIF row.template_key = 'CUSTOMER_PORTAL_INVITATION' THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/login/invite/ready');
    IF upload IS NULL
      OR position('#t=' in row.body_text) > 0
      OR position('#t=' in coalesce(row.body_html, '')) > 0
      OR row.body_text ~ '/login/invite/[a-f0-9]{64}'
      OR coalesce(row.body_html, '') ~ '/login/invite/[a-f0-9]{64}'
      OR admin_private.invitation_placeholder_count_v1(row.body_text) IS DISTINCT FROM 1
      OR admin_private.invitation_placeholder_count_v1(row.body_html) IS DISTINCT FROM 1
    THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    origin := regexp_replace(upload, '/login/invite/ready$', '');
    SELECT token_hash INTO invitation_hash
    FROM admin_private.onboarding_invitations
    WHERE communication_id = row.id
      AND revoked_at IS NULL
      AND consumed_at IS NULL
      AND expires_at > now();
    IF invitation_hash IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  ELSIF row.template_key = 'TELLOYA_OFFER' THEN
    IF position('/login/invite/ready' IN row.body_text) > 0 THEN
      upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/login/invite/ready');
      IF upload IS NULL
        OR position('#t=' in row.body_text) > 0
        OR position('#t=' in coalesce(row.body_html, '')) > 0
        OR row.body_text ~ '/login/invite/[a-f0-9]{64}'
        OR coalesce(row.body_html, '') ~ '/login/invite/[a-f0-9]{64}'
        OR admin_private.invitation_placeholder_count_v1(row.body_text) IS DISTINCT FROM 1
        OR admin_private.invitation_placeholder_count_v1(row.body_html) IS DISTINCT FROM 1
      THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
      origin := regexp_replace(upload, '/login/invite/ready$', '');
      SELECT token_hash, onboarding_request_id, generation
        INTO invitation_hash, invitation_request, invitation_generation
      FROM admin_private.onboarding_invitations
      WHERE communication_id = row.id
        AND revoked_at IS NULL
        AND consumed_at IS NULL
        AND expires_at > now();
      IF invitation_hash IS NULL OR invitation_request IS NULL OR invitation_generation IS NULL THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
    ELSE
      upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}');
      IF upload IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
      origin := regexp_replace(upload, '/portal/onboarding/offer/.*$', '');
    END IF;
  END IF;
  result := jsonb_build_object(
    'status', 'success',
    'communicationId', row.id,
    'lifecycle', row.lifecycle,
    'deliveryStatus', coalesce(row.delivery_status, 'NONE'),
    'contentVersion', row.content_version,
    'contentLocked', row.content_locked,
    'recipient', row.recipient,
    'subject', row.subject,
    'bodyText', row.body_text,
    'bodyHtml', row.body_html,
    'templateKey', row.template_key,
    'customerActionId', row.customer_action_id,
    'customerOrigin', origin,
    'senderAddress', row.sender_address,
    'replyToAddress', row.reply_to_address,
    'inReplyTo', row.in_reply_to,
    'referencesHeader', row.references_header,
    'rfcMessageId', row.rfc_message_id,
    'linkKeyVersion', row.link_key_version,
    'firstProviderAttemptAt', row.first_provider_attempt_at,
    'suppressed', EXISTS (
      SELECT 1 FROM admin_private.email_suppressions s
      WHERE s.address_normalized = admin_private.normalize_email_v1(row.recipient)
    )
  );
  IF row.template_key = 'CUSTOMER_PORTAL_INVITATION' THEN
    result := result || jsonb_build_object(
      'invitationRequestId', row.invitation_request_id,
      'invitationGeneration', row.invitation_generation,
      'invitationTokenHash', invitation_hash
    );
  ELSIF row.template_key = 'TELLOYA_OFFER' AND invitation_hash IS NOT NULL THEN
    result := result || jsonb_build_object(
      'invitationRequestId', invitation_request,
      'invitationGeneration', invitation_generation,
      'invitationTokenHash', invitation_hash
    );
  END IF;
  RETURN result;
END; $$;

REVOKE ALL ON FUNCTION public.communication_load_send_v1(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.communication_load_send_v1(uuid, integer) TO service_role;

-- R9-15 link reason: invite placeholder or offer portal URL.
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
    IF position(p_case_ref IN coalesce(p_text, '')) = 0 OR position(p_case_ref IN coalesce(p_html, '')) = 0 THEN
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


-- ---------------------------------------------------------------------------
-- R9-15 correction: break circular dependency between offer mail eligibility
-- and mailbox verification. Owner-bound allowlisting and exact customer/email
-- matching stay. Acceptance and payment remain verified-only.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.telloya_demo_attested_request_ok_v1(
  p_customer uuid,
  p_business uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.onboarding_requests AS request
    JOIN admin_private.telloya_admin_demos AS demo
      ON demo.enquiry_id = request.enquiry_id
     AND demo.status = 'COMPLETED'
    WHERE request.customer_id = p_customer
      AND request.business_id = p_business
      AND request.product_code = 'TELLOYA'
      AND request.state NOT IN ('CLOSED', 'DECLINED')
      AND admin_private.telloya_offer_issuance_authority_ok_v1(request.customer_id, request.business_id)
      AND EXISTS (
        SELECT 1
        FROM admin_private.onboarding_request_locations AS selected
        JOIN public.locations AS location ON location.id = selected.location_id
        WHERE selected.onboarding_request_id = request.id
          AND location.business_id = request.business_id
      )
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_demo_attested_request_ok_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.telloya_demo_attested_request_ok_v1(uuid, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_mail_test_recipient_authority_ok_v1(
  p_customer_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    (
      admin_private.contact_verified_v1(p_customer_id, 'email') IS TRUE
      AND EXISTS (
        SELECT 1
        FROM public.business_memberships AS membership
        WHERE membership.customer_id = p_customer_id
          AND membership.status = 'verified'
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.onboarding_requests AS request
      WHERE request.customer_id = p_customer_id
        AND request.product_code = 'TELLOYA'
        AND request.state NOT IN ('CLOSED', 'DECLINED')
        AND request.business_id IS NOT NULL
        AND admin_private.telloya_demo_attested_request_ok_v1(request.customer_id, request.business_id)
    );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_offer_mail_test_recipient_authority_ok_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.telloya_offer_mail_test_recipient_authority_ok_v1(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_mail_test_recipient_permitted_v1(
  p_customer_id uuid,
  p_email_normalized text
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_customer_email text;
BEGIN
  IF p_customer_id IS NULL OR p_email_normalized IS NULL THEN
    RETURN false;
  END IF;
  SELECT admin_private.normalize_email_v1(c.email) INTO v_customer_email
  FROM public.customers AS c
  WHERE c.id = p_customer_id;
  IF v_customer_email IS NULL OR v_customer_email IS DISTINCT FROM p_email_normalized THEN
    RETURN false;
  END IF;
  IF admin_private.telloya_offer_mail_test_recipient_authority_ok_v1(p_customer_id) IS DISTINCT FROM true THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM admin_private.telloya_offer_mail_test_recipients AS allowed
    WHERE allowed.enabled IS TRUE
      AND allowed.customer_id = p_customer_id
      AND allowed.email_normalized = p_email_normalized
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_offer_mail_test_recipient_permitted_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_offer_mail_test_recipient_provision_v1(
  p_grant_ref text,
  p_request uuid,
  p_customer_id uuid,
  p_email text,
  p_note text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_grant admin_private.telloya_offer_mail_test_owner_grants;
  v_email text;
  v_customer_email text;
  v_note text;
  v_row admin_private.telloya_offer_mail_test_recipients;
  v_email_hash text;
BEGIN
  IF p_grant_ref IS NULL OR p_request IS NULL OR p_customer_id IS NULL OR p_email IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_grant
  FROM admin_private.telloya_offer_mail_test_owner_grants AS grants
  WHERE grants.grant_ref = p_grant_ref
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'grant_not_found');
  END IF;
  IF v_grant.enabled IS DISTINCT FROM true OR v_grant.consumed_at IS NOT NULL OR v_grant.expires_at <= pg_catalog.now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'grant_unusable');
  END IF;
  IF v_grant.bound_customer_id IS DISTINCT FROM p_customer_id THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'grant_customer_mismatch');
  END IF;
  v_email := admin_private.normalize_email_v1(p_email);
  IF v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'email');
  END IF;
  SELECT admin_private.normalize_email_v1(c.email) INTO v_customer_email
  FROM public.customers AS c
  WHERE c.id = p_customer_id;
  IF v_customer_email IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'customer_missing');
  END IF;
  IF v_customer_email IS DISTINCT FROM v_email THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'email_mismatch');
  END IF;
  IF md5(v_email) IS DISTINCT FROM v_grant.bound_email_hash THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'grant_email_mismatch');
  END IF;
  IF admin_private.telloya_offer_mail_test_recipient_authority_ok_v1(p_customer_id) IS DISTINCT FROM true THEN
    IF admin_private.contact_verified_v1(p_customer_id, 'email') IS DISTINCT FROM true THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient_unverified');
    END IF;
    RETURN jsonb_build_object('status', 'denied', 'reason', 'authority');
  END IF;
  v_note := coalesce(left(p_note, 200), '');
  v_email_hash := md5(v_email);
  INSERT INTO admin_private.telloya_offer_mail_test_recipients AS allowed(
    customer_id, email_normalized, enabled, note, grant_ref, authorized_at, record_version
  ) VALUES (
    p_customer_id, v_email, true, v_note, p_grant_ref, pg_catalog.now(), 1
  )
  ON CONFLICT (customer_id) DO UPDATE
    SET email_normalized = EXCLUDED.email_normalized,
        enabled = true,
        note = EXCLUDED.note,
        grant_ref = EXCLUDED.grant_ref,
        authorized_at = pg_catalog.now(),
        record_version = allowed.record_version + 1
  RETURNING * INTO v_row;
  UPDATE admin_private.telloya_offer_mail_test_owner_grants AS grants
    SET consumed_at = pg_catalog.now(),
        consumed_customer_id = p_customer_id,
        enabled = false
    WHERE grants.id = v_grant.id;
  PERFORM admin_private.write_record_audit_v1(
    NULL, 'SETTINGS_CHANGED', 'success', v_row.id, p_request, 'telloya_offer_mail_test_recipient',
    'Owner-grant provisioned a Telloya offer mail test recipient. This does not send email.',
    jsonb_build_object(
      'operation', 'provision_telloya_offer_mail_test_recipient',
      'customerId', p_customer_id,
      'emailHash', v_email_hash,
      'grantRef', p_grant_ref,
      'enabled', true
    )
  );
  RETURN jsonb_build_object(
    'status', 'success',
    'id', v_row.id,
    'customerId', v_row.customer_id,
    'enabled', v_row.enabled,
    'version', v_row.record_version
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_offer_mail_test_recipient_provision_v1(text, uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_mail_test_recipient_provision_v1(text, uuid, uuid, text, text)
  TO service_role;

-- Telloya demo-attested requests are invitation-ready without a separate mark_ready click.
CREATE OR REPLACE FUNCTION admin_private.customer_portal_invitation_ready_v1(p_request uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.onboarding_requests AS req
    JOIN public.customers AS customer ON customer.id = req.customer_id
    JOIN public.businesses AS business ON business.id = req.business_id
    JOIN public.business_memberships AS membership
      ON membership.customer_id = req.customer_id
     AND membership.business_id = req.business_id
    WHERE req.id = p_request
      AND req.state NOT IN ('DECLINED', 'CLOSED')
      AND lower(customer.email) = req.email_snapshot
      AND lower(customer.email) <> 'admin@profilerelaunch.com'
      AND membership.status IS DISTINCT FROM 'revoked'
      AND EXISTS (
        SELECT 1
        FROM admin_private.onboarding_request_locations AS selected
        JOIN public.locations AS location ON location.id = selected.location_id
        WHERE selected.onboarding_request_id = req.id
          AND location.business_id = req.business_id
      )
      AND (
        EXISTS (
          SELECT 1
          FROM admin_private.onboarding_request_events AS ready
          WHERE ready.onboarding_request_id = req.id
            AND ready.operation = 'mark_ready'
            AND NOT EXISTS (
              SELECT 1
              FROM admin_private.onboarding_request_events AS later
              WHERE later.onboarding_request_id = req.id
                AND later.id > ready.id
                AND later.operation IN ('match_customer', 'match_business', 'select_locations', 'decline')
            )
        )
        OR (
          req.product_code = 'TELLOYA'
          AND req.enquiry_id IS NOT NULL
          AND admin_private.telloya_demo_attested_request_ok_v1(req.customer_id, req.business_id)
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_invitation_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- Auto-finalise only matching Telloya demo-attested memberships after genuine mailbox proof.
CREATE OR REPLACE FUNCTION admin_private.telloya_finalise_demo_authority_after_mailbox_v1(
  p_customer uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  membership public.business_memberships;
  updated integer := 0;
BEGIN
  IF p_customer IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF admin_private.contact_verified_v1(p_customer, 'email') IS DISTINCT FROM true
     AND admin_private.contact_verified_v1(p_customer, 'phone') IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'pending_contact');
  END IF;

  FOR membership IN
    SELECT * FROM public.business_memberships
    WHERE customer_id = p_customer
      AND status = 'pending'
      AND evidence LIKE admin_private.telloya_demo_authority_prefix_v1() || '%'
    FOR UPDATE
  LOOP
    IF admin_private.telloya_demo_attested_request_ok_v1(membership.customer_id, membership.business_id)
       IS DISTINCT FROM true THEN
      CONTINUE;
    END IF;
    UPDATE public.business_memberships
      SET status = 'verified',
          verified_at = now(),
          verified_by = NULL,
          record_version = record_version + 1,
          updated_at = now()
      WHERE customer_id = membership.customer_id
        AND business_id = membership.business_id
        AND status = 'pending'
        AND evidence LIKE admin_private.telloya_demo_authority_prefix_v1() || '%';
    IF FOUND THEN
      updated := updated + 1;
      PERFORM admin_private.write_record_audit_v1(
        NULL,
        'MEMBERSHIP_CHANGED',
        'success',
        membership.business_id,
        gen_random_uuid(),
        'business',
        membership.evidence,
        jsonb_build_object(
          'customerId', membership.customer_id,
          'previousStatus', 'pending',
          'status', 'verified',
          'source', 'telloya_mailbox_otp_auto_finalise'
        )
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object('status', 'ok', 'finalised', updated);
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_finalise_demo_authority_after_mailbox_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.telloya_finalise_demo_authority_after_mailbox_v1(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.telloya_offer_invitation_context_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_req public.onboarding_requests;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_req
  FROM public.onboarding_requests AS request
  WHERE request.commercial_subscription_id = p_subscription
    AND request.product_code = 'TELLOYA'
    AND request.state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY request.created_at DESC
  LIMIT 1;
  IF v_req.id IS NULL THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  RETURN jsonb_build_object(
    'status', 'ready',
    'onboardingRequestId', v_req.id,
    'enquiryId', v_req.enquiry_id,
    'customerId', v_req.customer_id,
    'businessId', v_req.business_id
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_offer_invitation_context_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_invitation_context_v1(text, uuid)
  TO service_role;

-- R9-15: allow Telloya demo-attested pending membership to reach OFFERED only.
CREATE OR REPLACE FUNCTION admin_private.guard_commercial_subscription_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  plan public.plan_versions;
  occupying uuid;
  cancel_undo boolean := false;
BEGIN
  NEW.updated_at := pg_catalog.now();
  IF TG_OP = 'UPDATE' THEN
    NEW.record_version := OLD.record_version + 1;
    IF OLD.state <> 'DRAFT' AND (
      NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
      OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.tax_behaviour IS DISTINCT FROM OLD.tax_behaviour
      OR NEW.tax_amount_minor IS DISTINCT FROM OLD.tax_amount_minor
      OR NEW.cadence_snapshot IS DISTINCT FROM OLD.cadence_snapshot
      OR NEW.terms_ref IS DISTINCT FROM OLD.terms_ref
      OR NEW.grant_kind IS DISTINCT FROM OLD.grant_kind
      OR NEW.plan_version_id IS DISTINCT FROM OLD.plan_version_id
      OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
      OR NEW.business_id IS DISTINCT FROM OLD.business_id
      OR NEW.plan_family IS DISTINCT FROM OLD.plan_family
      OR NEW.public_ref IS DISTINCT FROM OLD.public_ref
    ) THEN
      RAISE EXCEPTION 'accepted commercial snapshots are immutable';
    END IF;
    IF OLD.current_period_end IS NOT NULL AND (
      NEW.current_period_end IS NULL OR NEW.current_period_end < OLD.current_period_end
    ) THEN
      RAISE EXCEPTION 'evidenced commercial period cannot be shortened';
    END IF;
  END IF;

  SELECT * INTO plan FROM public.plan_versions WHERE id = NEW.plan_version_id;
  IF NEW.state <> 'DRAFT' AND (
    TG_OP = 'INSERT'
    OR (TG_OP = 'UPDATE' AND (OLD.state = 'DRAFT' OR NEW.plan_version_id IS DISTINCT FROM OLD.plan_version_id))
  ) THEN
    IF plan.status <> 'APPROVED' OR plan.terms_ref IS NULL OR char_length(btrim(plan.terms_ref)) = 0 THEN
      RAISE EXCEPTION 'unapproved plan cannot be offered';
    END IF;
    IF NEW.currency IS DISTINCT FROM plan.currency
      OR NEW.cadence_snapshot IS DISTINCT FROM plan.billing_cadence
      OR NEW.terms_ref IS DISTINCT FROM plan.terms_ref
    THEN
      RAISE EXCEPTION 'commercial snapshot must match the approved plan';
    END IF;
    IF NEW.grant_kind = 'BILLABLE' AND (plan.amount_minor IS NULL OR plan.tax_behaviour IS NULL) THEN
      RAISE EXCEPTION 'unpriced plan cannot be offered as billable';
    END IF;
    IF NEW.grant_kind = 'BILLABLE' AND (
      NEW.tax_behaviour IS DISTINCT FROM plan.tax_behaviour
      OR NEW.amount_minor IS DISTINCT FROM admin_private.commercial_billable_amount_v1(NEW.id)
    ) THEN
      RAISE EXCEPTION 'billable snapshot must match the approved plan';
    END IF;
    IF NEW.grant_kind = 'NON_BILLABLE_PILOT' AND (
      NEW.amount_minor IS NOT NULL
      OR NEW.tax_behaviour IS NOT NULL
      OR NEW.tax_amount_minor IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'non-billable pilot cannot carry a price';
    END IF;
  END IF;

  IF NEW.grant_kind = 'NON_BILLABLE_PILOT'
    AND NEW.state NOT IN ('DRAFT', 'CANCELED', 'ENDED')
    AND (NEW.pilot_ends_at IS NULL OR NEW.pilot_ends_at <= pg_catalog.now())
  THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'non-billable pilot requires a future end';
    ELSIF OLD.state IS DISTINCT FROM NEW.state OR OLD.pilot_ends_at IS DISTINCT FROM NEW.pilot_ends_at THEN
      RAISE EXCEPTION 'non-billable pilot requires a future end';
    END IF;
  END IF;

  -- R9-15: Telloya-only OFFERED may use demo-attested pending authority.
  -- Unaccepted Telloya OFFERED may withdraw to CANCELED without mailbox proof.
  -- Acceptance/payment/active states still require a verified membership.
  -- Other products stay verified-only for every non-DRAFT state.
  IF NEW.state <> 'DRAFT' THEN
    IF EXISTS (
      SELECT 1
      FROM public.business_memberships membership
      WHERE membership.customer_id = NEW.customer_id
        AND membership.business_id = NEW.business_id
        AND membership.status = 'verified'
    ) THEN
      NULL;
    ELSIF NEW.state = 'OFFERED'
      AND plan.product_code = 'TELLOYA'
      AND admin_private.telloya_demo_attested_request_ok_v1(NEW.customer_id, NEW.business_id) IS TRUE THEN
      NULL;
    ELSIF NEW.state = 'CANCELED'
      AND TG_OP = 'UPDATE'
      AND OLD.state = 'OFFERED'
      AND plan.product_code = 'TELLOYA' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'billing customer needs a verified membership before the subscription leaves draft';
    END IF;
  END IF;

  SELECT id INTO occupying
  FROM public.commercial_subscriptions existing
  WHERE existing.business_id = NEW.business_id
    AND existing.id IS DISTINCT FROM NEW.id
    AND existing.state IN ('ACTIVE', 'PAUSED', 'PAST_DUE', 'CANCEL_AT_PERIOD_END')
  FOR UPDATE;

  IF NEW.state IN ('OFFERED', 'ACCEPTED', 'PAYMENT_PENDING') THEN
    IF occupying IS NOT NULL AND NEW.succeeds_subscription_id IS DISTINCT FROM occupying THEN
      RAISE EXCEPTION 'incoming subscription must succeed the occupying subscription';
    END IF;
    IF occupying IS NULL AND NEW.succeeds_subscription_id IS NOT NULL THEN
      RAISE EXCEPTION 'succeeds_subscription_id requires an occupying subscription';
    END IF;
  END IF;

  IF NEW.succeeds_subscription_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.commercial_subscriptions predecessor
    WHERE predecessor.id = NEW.succeeds_subscription_id
      AND predecessor.business_id = NEW.business_id
      AND predecessor.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'replacement must stay on the same business';
  END IF;

  IF NEW.stripe_customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.stripe_customer_maps mapped
    WHERE mapped.customer_id = NEW.customer_id
      AND mapped.stripe_customer_id = NEW.stripe_customer_id
  ) THEN
    RAISE EXCEPTION 'commercial stripe customer must match stripe_customer_maps';
  END IF;

  IF NEW.stripe_subscription_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.guard_subscriptions guard_row
    WHERE guard_row.stripe_subscription_id = NEW.stripe_subscription_id
  ) THEN
    RAISE EXCEPTION 'commercial stripe subscription must not reuse a Guard subscription';
  END IF;

  IF NEW.grant_kind = 'BILLABLE' AND NEW.state = 'ACTIVE' AND (TG_OP = 'INSERT' OR OLD.state IS DISTINCT FROM 'ACTIVE') THEN
    cancel_undo := TG_OP = 'UPDATE'
      AND OLD.state = 'CANCEL_AT_PERIOD_END'
      AND OLD.cancel_at_period_end
      AND NEW.cancel_at_period_end IS FALSE
      AND NEW.current_period_start IS NOT NULL
      AND NEW.current_period_end IS NOT NULL
      AND NEW.current_period_end > NEW.current_period_start
      AND NEW.stripe_customer_id IS NOT NULL
      AND NEW.stripe_subscription_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.commercial_payment_evidence evidence
        WHERE evidence.subscription_id = NEW.id
          AND evidence.amount_minor = NEW.amount_minor
          AND evidence.currency = NEW.currency
          AND evidence.period_start = NEW.current_period_start
          AND evidence.period_end = NEW.current_period_end
      );
    IF NOT cancel_undo AND (
      coalesce(current_setting('admin_private.commercial_settlement_lease', true), '') = ''
      OR coalesce(current_setting('admin_private.commercial_settlement_event', true), '') = ''
      OR NEW.current_period_start IS NULL
      OR NEW.current_period_end IS NULL
      OR NEW.current_period_end <= NEW.current_period_start
      OR NEW.stripe_customer_id IS NULL
      OR NEW.stripe_subscription_id IS NULL
      OR NEW.cancel_at_period_end
      OR NOT EXISTS (
        SELECT 1
        FROM public.commercial_payment_evidence evidence
        WHERE evidence.subscription_id = NEW.id
          AND evidence.provider_event_id = current_setting('admin_private.commercial_settlement_event', true)
          AND evidence.amount_minor = NEW.amount_minor
          AND evidence.currency = NEW.currency
          AND evidence.period_start = NEW.current_period_start
          AND evidence.period_end = NEW.current_period_end
      )
      OR NOT EXISTS (
        SELECT 1
        FROM admin_private.jobs job
        JOIN admin_private.job_outbox outbox ON outbox.id = job.outbox_id
        WHERE job.status = 'RUNNING'
          AND job.lease_owner = 'dev-payment-events'
          AND job.lease_token::text = current_setting('admin_private.commercial_settlement_lease', true)
          AND job.lease_expires_at >= pg_catalog.now()
          AND outbox.topic = 'PROCESS_STRIPE_EVENT'
          AND outbox.payload->>'eventId' = current_setting('admin_private.commercial_settlement_event', true)
          AND outbox.payload->>'eventType' = 'invoice.paid'
          AND outbox.payload->>'livemode' = 'false'
      )
    ) THEN
      RAISE EXCEPTION 'billable subscription cannot become active until trusted payment evidence exists';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Evidence guard: allow renewal evidence while occupying (invoice.paid + lease)
-- ---------------------------------------------------------------------------


REVOKE ALL ON FUNCTION admin_private.guard_commercial_subscription_v1() FROM PUBLIC, anon, authenticated, service_role;

-- R9-15: mailbox OTP may verify demo-attested membership without an Admin actor.
ALTER TABLE public.business_memberships
  DROP CONSTRAINT business_memberships_check;

ALTER TABLE public.business_memberships
  ADD CONSTRAINT business_memberships_check CHECK (
    (status = 'pending' AND verified_at IS NULL AND verified_by IS NULL)
    OR (status = 'revoked' AND verified_at IS NULL AND verified_by IS NULL)
    OR (status = 'verified' AND verified_at IS NOT NULL)
  );
