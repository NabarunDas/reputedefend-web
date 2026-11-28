-- ADMIN-TY-R9-05: Telloya commercial Checkout purchaser-country eligibility.
-- Source-only. Do not apply to DEV or Production in this phase.
-- Replaces customer_portal_commercial_payment_prepare_v1 only; does not edit
-- 20261103213000. Reuses admin_private.commercial_country_v1 and
-- seller_vat_status_v1. Complete / Guard / Recovery paths unchanged.
-- COMMERCIAL_CHECKOUT remains exempt from evaluate_commercial_eligibility_v1
-- (Recovery/Guard service codes); Telloya uses this dedicated fence instead.
-- containsDataChange: false. appliedToDev: false. safeToReplay: false.

CREATE OR REPLACE FUNCTION admin_private.telloya_commercial_checkout_eligibility_v1(
  p_business uuid,
  p_tax text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  place jsonb;
  seller text;
BEGIN
  -- Purchasing country comes only from a verified business_establishments row.
  -- Browser headers, Google listing country, and offer metadata are ignored.
  place := admin_private.commercial_country_v1(p_business);
  IF coalesce(place ->> 'ok', 'false') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'reason', coalesce(place ->> 'reason', 'unresolved_establishment'),
      'countryCode', place ->> 'countryCode',
      'sellerVatStatus', admin_private.seller_vat_status_v1()
    );
  END IF;

  seller := admin_private.seller_vat_status_v1();
  IF place ->> 'countryCode' = 'GB' THEN
    -- Owner policy: UK not-VAT-registered seller — no UK VAT while that status
    -- remains valid and applicable. Tax behaviour must already be NOT_APPLICABLE.
    IF seller IS DISTINCT FROM 'NOT_VAT_REGISTERED' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'reason', 'seller_vat_not_eligible',
        'countryCode', 'GB',
        'sellerVatStatus', seller
      );
    END IF;
    IF p_tax IS DISTINCT FROM 'NOT_APPLICABLE' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'reason', 'tax_determination_mismatch',
        'countryCode', 'GB',
        'sellerVatStatus', seller
      );
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'reason', 'uk_not_vat_registered',
      'countryCode', 'GB',
      'sellerVatStatus', seller
    );
  END IF;

  -- International enquiries remain allowed upstream. Paid Checkout stays closed
  -- until a durable per-country eligibility/tax decision is recorded (not yet).
  RETURN jsonb_build_object(
    'ok', false,
    'reason', 'country_not_eligible',
    'countryCode', place ->> 'countryCode',
    'sellerVatStatus', seller
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_commercial_checkout_eligibility_v1(uuid, text) FROM PUBLIC, anon, authenticated;
-- Private helper; no public grants.

CREATE OR REPLACE FUNCTION public.customer_portal_commercial_payment_prepare_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_livemode boolean DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  actor uuid;
  sub public.commercial_subscriptions;
  acceptance public.commercial_offer_acceptances;
  prior admin_private.customer_commercial_command_receipts;
  fingerprint text;
  prep public.commercial_checkout_preparations;
  price_op uuid;
  checkout_op uuid;
  guard_charge integer;
  item_guard integer;
  occupying uuid;
  result jsonb;
  replay_success boolean := false;
  telloya_elig jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL OR (sess ->> 'authUserId') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  actor := (sess ->> 'authUserId')::uuid;
  IF p_request IS NULL OR p_selector IS NULL OR p_selector !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := p_selector || '|' || coalesce(p_livemode::text, 'unset');
  SELECT * INTO prior
  FROM admin_private.customer_commercial_command_receipts
  WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    -- A stored refusal stays immutable. A stored success is not authority:
    -- the same lock order below rechecks membership and the current records.
    IF coalesce(prior.response ->> 'status', '') IS DISTINCT FROM 'success' THEN
      RETURN prior.response;
    END IF;
    replay_success := true;
  END IF;

  SELECT * INTO sub
  FROM public.commercial_subscriptions
  WHERE public_ref = p_selector
  FOR UPDATE;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('commercial-payment:' || sub.id::text, 1));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = sub.id FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1
    FROM public.business_memberships AS membership
    WHERE membership.customer_id = customer
      AND membership.business_id = sub.business_id
      AND membership.status = 'verified'
  ) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF sub.state NOT IN ('ACCEPTED', 'PAYMENT_PENDING') OR sub.grant_kind IS DISTINCT FROM 'BILLABLE' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  SELECT * INTO acceptance
  FROM public.commercial_offer_acceptances
  WHERE subscription_id = sub.id
    AND customer_id = customer
    AND business_id = sub.business_id;
  IF acceptance.id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF acceptance.plan_version_id IS DISTINCT FROM sub.plan_version_id
    OR acceptance.amount_minor IS DISTINCT FROM sub.amount_minor
    OR acceptance.currency IS DISTINCT FROM sub.currency
    OR acceptance.tax_behaviour IS DISTINCT FROM sub.tax_behaviour
    OR acceptance.tax_amount_minor IS DISTINCT FROM sub.tax_amount_minor
    OR acceptance.cadence IS DISTINCT FROM sub.cadence_snapshot
    OR acceptance.agreement_version_ref IS DISTINCT FROM sub.terms_ref
  THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict'), replay_success
    );
  END IF;
  IF acceptance.cadence = 'MONTH' AND acceptance.recurring_consent_at IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT coalesce(sum(item.quantity), 0) INTO item_guard
  FROM public.commercial_subscription_items AS item
  WHERE item.subscription_id = sub.id
    AND item.component_code = 'GUARD';
  IF item_guard IS DISTINCT FROM acceptance.guard_quantity THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict'), replay_success
    );
  END IF;
  guard_charge := CASE
    WHEN acceptance.guard_included THEN acceptance.guard_unit_amount_minor * acceptance.guard_quantity
    ELSE 0
  END;
  IF acceptance.base_amount_minor + guard_charge IS DISTINCT FROM acceptance.amount_minor THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict'), replay_success
    );
  END IF;

  IF acceptance.cadence IS DISTINCT FROM 'MONTH'
    OR acceptance.currency IS DISTINCT FROM 'GBP'
    OR acceptance.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE'
  THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint,
      jsonb_build_object(
        'status', 'unsupported',
        'cadence', acceptance.cadence,
        'currency', acceptance.currency,
        'taxBehaviour', acceptance.tax_behaviour
      ),
      replay_success
    );
  END IF;

  -- Telloya Checkout: authoritative purchaser-country + seller VAT fence.
  -- Reuses commercial_country_v1 (verified establishment only). Complete unchanged.
  -- Runs before existing-prep short-circuit so retries re-check eligibility.
  IF acceptance.product_code = 'TELLOYA' THEN
    telloya_elig := admin_private.telloya_commercial_checkout_eligibility_v1(
      sub.business_id,
      acceptance.tax_behaviour
    );
    IF coalesce(telloya_elig ->> 'ok', 'false') IS DISTINCT FROM 'true' THEN
      RETURN admin_private.commercial_payment_finish_v1(
        p_request, customer, fingerprint,
        jsonb_build_object(
          'status', 'unsupported',
          'reason', coalesce(telloya_elig ->> 'reason', 'country_not_eligible'),
          'cadence', acceptance.cadence,
          'currency', acceptance.currency,
          'taxBehaviour', acceptance.tax_behaviour
        ),
        replay_success
      );
    END IF;
  END IF;

  IF p_livemode IS NOT NULL AND NOT admin_private.payment_livemode_accepted_v1(p_livemode) THEN
    RETURN jsonb_build_object('status', 'lane_mismatch');
  END IF;

  IF sub.stripe_subscription_id IS NOT NULL THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict', 'reason', 'existing_subscription'), replay_success
    );
  END IF;
  SELECT existing.id INTO occupying
  FROM public.commercial_subscriptions AS existing
  WHERE existing.business_id = sub.business_id
    AND existing.id IS DISTINCT FROM sub.id
    AND existing.state IN ('ACTIVE', 'PAUSED', 'PAST_DUE', 'CANCEL_AT_PERIOD_END');
  IF occupying IS NOT NULL THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict', 'reason', 'existing_subscription'), replay_success
    );
  END IF;

  SELECT * INTO prep FROM public.commercial_checkout_preparations WHERE subscription_id = sub.id;
  IF prep.id IS NOT NULL THEN
    result := admin_private.commercial_payment_preparation_response_v1(prep.id, true);
    RETURN admin_private.commercial_payment_finish_v1(p_request, customer, fingerprint, result, replay_success);
  END IF;
  IF replay_success THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF sub.state IS DISTINCT FROM 'ACCEPTED' THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict'), replay_success
    );
  END IF;

  INSERT INTO public.provider_operations(
    idempotency_key, kind, purpose, customer_id, commercial_subscription_id, status
  ) VALUES (
    extensions.gen_random_uuid(), 'CREATE_RECURRING_PRICE', 'COMMERCIAL_PRICE', customer, sub.id, 'PENDING'
  ) RETURNING id INTO price_op;
  INSERT INTO public.provider_operations(
    idempotency_key, kind, purpose, customer_id, commercial_subscription_id, status
  ) VALUES (
    extensions.gen_random_uuid(), 'CREATE_SUBSCRIPTION_CHECKOUT', 'COMMERCIAL_CHECKOUT', customer, sub.id, 'PENDING'
  ) RETURNING id INTO checkout_op;
  INSERT INTO public.commercial_checkout_preparations(
    subscription_id, acceptance_id, customer_id, business_id, amount_minor, currency, cadence,
    tax_behaviour, tax_amount_minor, guard_quantity, guard_charge_minor, overage_opt_in, overage_cap_minor,
    price_operation_id, checkout_operation_id
  ) VALUES (
    sub.id, acceptance.id, customer, sub.business_id, acceptance.amount_minor, 'GBP', 'MONTH',
    acceptance.tax_behaviour, acceptance.tax_amount_minor, acceptance.guard_quantity, guard_charge,
    acceptance.overage_opt_in, acceptance.overage_cap_minor, price_op, checkout_op
  ) RETURNING * INTO prep;

  UPDATE public.commercial_subscriptions
  SET state = 'PAYMENT_PENDING'
  WHERE id = sub.id
    AND state = 'ACCEPTED'
    AND customer_id = customer
    AND stripe_subscription_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'commercial payment preparation did not reserve the subscription';
  END IF;
  INSERT INTO public.commercial_subscription_events(
    subscription_id, actor_id, request_id, from_state, to_state, reason
  ) VALUES (
    sub.id, actor, p_request, 'ACCEPTED', 'PAYMENT_PENDING',
    'Customer payment preparation reserved. No payment has been collected.'
  );

  result := admin_private.commercial_payment_preparation_response_v1(prep.id, false);
  IF result ->> 'status' IS DISTINCT FROM 'success'
    OR (result ->> 'amountMinor')::integer IS DISTINCT FROM acceptance.amount_minor
    OR coalesce((result ->> 'overageOptIn')::boolean, false) IS DISTINCT FROM acceptance.overage_opt_in
  THEN
    RAISE EXCEPTION 'commercial payment preparation response did not match the acceptance';
  END IF;
  RETURN admin_private.commercial_payment_finish_v1(p_request, customer, fingerprint, result, false);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_commercial_payment_prepare_v1(text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_payment_prepare_v1(text, uuid, text, boolean) TO service_role;

COMMENT ON FUNCTION public.customer_portal_commercial_payment_prepare_v1(text, uuid, text, boolean) IS
  'Reserves commercial Checkout preparation. Telloya requires verified UK purchasing establishment and current NOT_VAT_REGISTERED seller for NOT_APPLICABLE tax; Complete unchanged. Country is never taken from the browser.';

COMMENT ON FUNCTION admin_private.telloya_commercial_checkout_eligibility_v1(uuid, text) IS
  'Telloya-only Checkout eligibility from verified establishment country and current seller VAT position. Fail-closed for non-GB until per-country decisions exist.';
