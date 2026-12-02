BEGIN;

-- TELLOYA commercial eligibility before binding offer delivery.
-- Repository source only. Do not apply to hosted DEV or Production.
-- Do not replay this file. containsDataChange is false. safeToReplay is false.
--
-- Reuses admin_private.commercial_country_v1 and
-- admin_private.telloya_commercial_checkout_eligibility_v1.
-- Does not invent purchasing establishments, DEV bypasses, or a second
-- verification store. Does not infer country from service location or Google listing.

CREATE FUNCTION public.admin_business_purchaser_readiness_v1(p_token text, p_business uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session jsonb;
  place jsonb;
  seller text;
  pending_count integer;
  country text;
  legal_name text;
  establishment text;
  tax_path text;
BEGIN
  session := public.admin_session_v1(p_token);
  IF session IS NULL OR session->>'userId' IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_business IS NULL OR NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = p_business) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  BEGIN
    place := admin_private.commercial_country_v1(p_business);
    seller := admin_private.seller_vat_status_v1();
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END;

  IF place IS NULL OR jsonb_typeof(place) IS DISTINCT FROM 'object' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF coalesce(place->>'ok', 'false') = 'true' THEN
    country := place->>'countryCode';
    IF country IS NULL OR country !~ '^[A-Z]{2}$' OR country IN ('UK', 'EU', 'XX') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT establishment_row.legal_name INTO legal_name
    FROM public.business_establishments establishment_row
    WHERE establishment_row.business_id = p_business
      AND establishment_row.superseded_at IS NULL
      AND establishment_row.verification_status = 'VERIFIED'
    LIMIT 1;
    IF legal_name IS NULL OR char_length(btrim(legal_name)) < 2 THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    establishment := 'verified';
  ELSIF place->>'reason' = 'conflicting_establishment' THEN
    establishment := 'conflicting';
    country := NULL;
    legal_name := NULL;
  ELSIF place->>'reason' = 'unresolved_establishment' THEN
    SELECT count(*) INTO pending_count
    FROM public.business_establishments establishment_row
    WHERE establishment_row.business_id = p_business
      AND establishment_row.superseded_at IS NULL
      AND establishment_row.verification_status = 'PENDING';
    establishment := CASE WHEN pending_count > 0 THEN 'pending' ELSE 'missing' END;
    country := NULL;
    legal_name := NULL;
  ELSE
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF seller IS NULL OR seller NOT IN ('NOT_VAT_REGISTERED', 'REGISTERED') THEN
    seller := 'UNKNOWN';
  END IF;

  IF establishment = 'verified' AND country = 'GB' AND seller = 'NOT_VAT_REGISTERED' THEN
    tax_path := 'uk_not_charged';
  ELSIF establishment = 'verified' OR establishment = 'conflicting' THEN
    tax_path := 'review';
  ELSE
    tax_path := 'unavailable';
  END IF;

  RETURN jsonb_build_object(
    'status', establishment,
    'countryCode', country,
    'legalName', legal_name,
    'sellerVat', seller,
    'taxPath', tax_path
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_business_purchaser_readiness_v1(text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_business_purchaser_readiness_v1(text, uuid) TO service_role;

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
  v_elig jsonb;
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

  -- Same authoritative Telloya Checkout fence as payment prepare.
  -- Purchasing country comes only from a current VERIFIED business_establishments row.
  v_elig := admin_private.telloya_commercial_checkout_eligibility_v1(
    v_req.business_id,
    v_plan.tax_behaviour
  );
  IF coalesce(v_elig ->> 'ok', 'false') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', coalesce(v_elig ->> 'reason', 'unresolved_establishment')
    );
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

CREATE OR REPLACE FUNCTION admin_private.commercial_offer_customer_view_v1(p_classified jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  kind text;
  agreement jsonb;
  payment_state text;
  payment_next text;
  sub_id uuid;
  business_id uuid;
  product_code text;
  tax_behaviour text;
  elig jsonb;
BEGIN
  IF p_classified IS NULL OR p_classified ->> 'kind' IS NULL OR p_classified ->> 'kind' = 'unavailable' THEN
    IF p_classified ->> 'reason' = 'authority' THEN
      RETURN jsonb_build_object(
        'status', 'unavailable',
        'reason', 'authority',
        'nextStep', 'You are not authorised to review this offer.'
      );
    END IF;
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  kind := p_classified ->> 'kind';
  IF kind = 'eligible' THEN
    agreement := p_classified -> 'agreement';
    agreement := agreement - 'contentHash';
    RETURN jsonb_build_object(
      'status', 'ready',
      'offerRef', p_classified ->> 'offerRef',
      'offerVersion', p_classified -> 'offerVersion',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'guardLocations', coalesce(p_classified -> 'guardLocations', '[]'::jsonb),
      'services', p_classified -> 'services',
      'priceMinor', p_classified -> 'priceMinor',
      'currency', p_classified ->> 'currency',
      'taxBehaviour', p_classified ->> 'taxBehaviour',
      'taxMinor', p_classified -> 'taxMinor',
      'totalMinor', p_classified -> 'totalMinor',
      'cadence', p_classified ->> 'cadence',
      'recurring', p_classified -> 'recurring',
      'agreement', agreement,
      'conditions', p_classified -> 'conditions',
      'nextStep', 'Accept the agreement to record this offer. Payment and service setup follow separately.'
    );
  END IF;
  IF kind = 'accepted' THEN
    agreement := p_classified -> 'agreement';
    payment_state := CASE
      WHEN p_classified ->> 'cadence' IS DISTINCT FROM 'MONTH'
        OR p_classified ->> 'taxBehaviour' IS DISTINCT FROM 'NOT_APPLICABLE' THEN 'unsupported'
      WHEN p_classified ->> 'subscriptionState' = 'PAYMENT_PENDING' THEN 'started'
      ELSE 'preparing'
    END;
    -- Telloya: hide payment CTA unless Checkout eligibility already clears.
    IF payment_state = 'preparing' AND p_classified ->> 'productCode' = 'TELLOYA' THEN
      BEGIN
        sub_id := NULLIF(p_classified ->> 'subscriptionId', '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        sub_id := NULL;
      END;
      IF sub_id IS NOT NULL THEN
        SELECT subscription.business_id, subscription.tax_behaviour
        INTO business_id, tax_behaviour
        FROM public.commercial_subscriptions AS subscription
        WHERE subscription.id = sub_id;
        IF business_id IS NOT NULL THEN
          elig := admin_private.telloya_commercial_checkout_eligibility_v1(
            business_id,
            coalesce(tax_behaviour, p_classified ->> 'taxBehaviour')
          );
          IF coalesce(elig ->> 'ok', 'false') IS DISTINCT FROM 'true' THEN
            payment_state := 'unsupported';
          END IF;
        ELSE
          payment_state := 'unsupported';
        END IF;
      ELSE
        payment_state := 'unsupported';
      END IF;
    END IF;
    payment_next := CASE
      WHEN payment_state = 'unsupported' THEN
        'This offer is accepted. This billing arrangement is not ready for secure payment. Nothing has been paid and the service has not started.'
      WHEN payment_state = 'started' THEN
        'This offer is accepted. Payment has not been completed. Returning from a payment page does not record a payment. Nothing has been paid and the service has not started.'
      ELSE
        'This offer is accepted. Payment has not been completed. Payment setup is being prepared. Nothing has been paid and the service has not started.'
    END;
    RETURN jsonb_build_object(
      'status', 'accepted',
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'guardLocations', coalesce(p_classified -> 'guardLocations', '[]'::jsonb),
      'services', p_classified -> 'services',
      'priceMinor', p_classified -> 'priceMinor',
      'currency', p_classified ->> 'currency',
      'taxBehaviour', p_classified ->> 'taxBehaviour',
      'taxMinor', p_classified -> 'taxMinor',
      'totalMinor', p_classified -> 'totalMinor',
      'cadence', p_classified ->> 'cadence',
      'recurring', p_classified -> 'recurring',
      'agreement', agreement,
      'conditions', p_classified -> 'conditions',
      'acceptedAt', p_classified ->> 'acceptedAt',
      'payment', jsonb_build_object(
        'state', payment_state,
        'cadence', p_classified ->> 'cadence',
        'totalMinor', p_classified -> 'totalMinor',
        'guardChargeMinor', CASE
          WHEN coalesce((p_classified -> 'conditions' ->> 'guardIncluded')::boolean, false) THEN
            to_jsonb(
              coalesce((p_classified -> 'conditions' ->> 'guardUnitMinor')::integer, 0)
              * coalesce((p_classified -> 'conditions' ->> 'guardQuantity')::integer, 0)
            )
          ELSE 'null'::jsonb
        END
      ),
      'nextStep', payment_next
    );
  END IF;
  IF kind = 'terms_pending' THEN
    RETURN jsonb_build_object(
      'status', 'terms_pending',
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'nextStep', 'The agreement for this offer is not available yet. It cannot be accepted until that agreement is approved.'
    );
  END IF;
  IF kind = 'conditions_pending' THEN
    RETURN jsonb_build_object(
      'status', 'conditions_pending',
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'nextStep', 'The commercial terms for this offer are not available yet. It cannot be accepted until those terms are approved.'
    );
  END IF;
  IF kind IN ('withdrawn', 'expired', 'changed', 'superseded') THEN
    RETURN jsonb_build_object(
      'status', kind,
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'nextStep', CASE kind
        WHEN 'withdrawn' THEN 'This offer has been withdrawn. It cannot be accepted.'
        WHEN 'expired' THEN 'This offer has expired. It cannot be accepted.'
        WHEN 'superseded' THEN 'This offer has been replaced. It cannot be accepted.'
        ELSE 'This offer has changed. Refresh the page before doing anything else. It has not been accepted.'
      END
    );
  END IF;
  RETURN jsonb_build_object('status', 'unavailable');
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_portal_commercial_payment_notice_v1(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  RETURN coalesce((
    SELECT jsonb_agg(item.payload ORDER BY item.offer_ref)
    FROM (
      SELECT
        sub.public_ref AS offer_ref,
        jsonb_build_object(
          'offerRef', sub.public_ref,
          'product', CASE acceptance.product_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Complete' END,
          'totalMinor', CASE
            WHEN acceptance.tax_behaviour = 'EXCLUSIVE' THEN acceptance.amount_minor + acceptance.tax_amount_minor
            ELSE acceptance.amount_minor
          END,
          'cadence', acceptance.cadence,
          'guardChargeMinor', CASE
            WHEN acceptance.guard_included THEN to_jsonb(acceptance.guard_unit_amount_minor * acceptance.guard_quantity)
            ELSE 'null'::jsonb
          END,
          'state', CASE
            WHEN acceptance.cadence IS DISTINCT FROM 'MONTH'
              OR acceptance.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE' THEN 'unsupported'
            WHEN sub.state = 'PAYMENT_PENDING' THEN 'started'
            WHEN acceptance.product_code = 'TELLOYA'
              AND coalesce(
                (admin_private.telloya_commercial_checkout_eligibility_v1(
                  sub.business_id,
                  acceptance.tax_behaviour
                ) ->> 'ok'),
                'false'
              ) IS DISTINCT FROM 'true' THEN 'unsupported'
            ELSE 'preparing'
          END
        ) AS payload
      FROM public.commercial_subscriptions AS sub
      JOIN public.commercial_offer_acceptances AS acceptance
        ON acceptance.subscription_id = sub.id
       AND acceptance.customer_id = sub.customer_id
       AND acceptance.business_id = sub.business_id
      JOIN public.business_memberships AS membership
        ON membership.customer_id = customer
       AND membership.business_id = sub.business_id
       AND membership.status = 'verified'
      WHERE sub.customer_id = customer
        AND sub.state IN ('ACCEPTED', 'PAYMENT_PENDING')
    ) AS item
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_commercial_payment_notice_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_payment_notice_v1(text) TO service_role;

COMMIT;
