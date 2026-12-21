BEGIN;
-- Forward migration: customer payment preparation includes the immutable
-- accepted Managed Business Number charge. The previous amount check was
-- base plus Guard only, so Growth + Managed Business Number (£88.99) was
-- refused as conflict (HTTP 409) with zero Checkout preparations.
-- Cross-checks the final amount with admin_private.commercial_billable_amount_v1,
-- which already returns 8899 for that composition. Does not edit or replay
-- 20261103213000, 20261104190000, 20261105190000, 20261128120000, or
-- 20261128140000. Does not change catalogue prices, Stripe products, live
-- records, accepted agreements, or stored command receipts. A new request
-- UUID after this apply is a legitimate fresh payment attempt. Source-only
-- until applied to DEV. Do not apply to Production in this change.

CREATE OR REPLACE FUNCTION admin_private.commercial_managed_number_charge_v1(
  p_subscription uuid,
  p_included boolean,
  p_amount integer,
  p_routing integer
) RETURNS integer
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  managed admin_private.commercial_offer_managed_number;
BEGIN
  SELECT * INTO managed
  FROM admin_private.commercial_offer_managed_number
  WHERE subscription_id = p_subscription;
  IF coalesce(p_included, false) THEN
    IF managed.subscription_id IS NULL
      OR managed.amount_minor IS DISTINCT FROM 999
      OR managed.routing_minutes IS DISTINCT FROM 1000
      OR managed.connection_method IS DISTINCT FROM 'managed_business_number'
      OR p_amount IS DISTINCT FROM 999
      OR p_routing IS DISTINCT FROM 1000
    THEN
      RETURN NULL;
    END IF;
    RETURN 999;
  END IF;
  IF managed.subscription_id IS NOT NULL
    OR p_amount IS NOT NULL
    OR p_routing IS NOT NULL
  THEN
    RETURN NULL;
  END IF;
  RETURN 0;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_managed_number_charge_v1(uuid, boolean, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_managed_number_charge_v1(uuid, boolean, integer, integer) IS
  'Returns 999 when the accepted Managed Business Number row, amount and 1,000 routing minutes match. Returns 0 when the add-on is absent. Returns NULL on any mismatch. Unused routing minutes do not change the charge.';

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
  managed_charge integer;
  billed integer;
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
  managed_charge := admin_private.commercial_managed_number_charge_v1(
    sub.id,
    acceptance.managed_business_number_included,
    acceptance.managed_business_number_amount_minor,
    acceptance.managed_routing_minutes
  );
  IF managed_charge IS NULL THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict'), replay_success
    );
  END IF;
  IF acceptance.base_amount_minor + guard_charge + managed_charge IS DISTINCT FROM acceptance.amount_minor THEN
    RETURN admin_private.commercial_payment_finish_v1(
      p_request, customer, fingerprint, jsonb_build_object('status', 'conflict'), replay_success
    );
  END IF;
  billed := admin_private.commercial_billable_amount_v1(sub.id);
  IF billed IS DISTINCT FROM acceptance.amount_minor THEN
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
  'Reserves commercial Checkout preparation. Telloya requires verified UK purchasing establishment and current NOT_VAT_REGISTERED seller for NOT_APPLICABLE tax; Complete unchanged. Amount is base plus Guard plus the immutable accepted Managed Business Number charge, cross-checked with commercial_billable_amount_v1. Country is never taken from the browser. Stored command receipts stay immutable; a new request UUID is a fresh attempt.';

CREATE OR REPLACE FUNCTION public.telloya_offer_admin_v1(p_token text, p_enquiry uuid) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_sub public.commercial_subscriptions;
  v_amendments jsonb;
  v_mail public.communications;
  v_recipient text;
  v_managed boolean;
  v_included integer;
  v_guard integer;
  v_payment_eligible boolean;
  v_elig jsonb;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT sub.* INTO v_sub
  FROM public.onboarding_requests AS request
  JOIN public.commercial_subscriptions AS sub ON sub.id = request.commercial_subscription_id
  WHERE request.enquiry_id = p_enquiry AND request.state NOT IN ('DECLINED', 'CLOSED')
  ORDER BY request.created_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'no_offer');
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', amendment.id, 'status', amendment.status, 'version', amendment.record_version, 'text', amendment.request_text
  ) ORDER BY amendment.created_at), '[]'::jsonb)
  INTO v_amendments
  FROM admin_private.telloya_offer_amendments AS amendment
  WHERE amendment.subscription_id = v_sub.id OR amendment.revision_subscription_id = v_sub.id;
  SELECT * INTO v_mail
  FROM public.communications AS mail
  WHERE mail.commercial_subscription_id = v_sub.id
    AND mail.template_key = 'TELLOYA_OFFER'
    AND mail.lifecycle IS DISTINCT FROM 'CANCELLED'
  ORDER BY mail.created_at DESC
  LIMIT 1;
  SELECT admin_private.normalize_email_v1(email) INTO v_recipient
  FROM public.customers WHERE id = v_sub.customer_id;
  SELECT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number AS managed
    WHERE managed.subscription_id = v_sub.id
      AND managed.connection_method = 'managed_business_number'
  ) INTO v_managed;
  SELECT conditions.included_minutes INTO v_included
  FROM public.commercial_plan_conditions AS conditions
  WHERE conditions.plan_version_id = v_sub.plan_version_id AND conditions.status = 'APPROVED';
  SELECT count(*)::integer INTO v_guard
  FROM admin_private.commercial_offer_guard_locations AS chosen
  WHERE chosen.subscription_id = v_sub.id;
  v_payment_eligible := false;
  IF v_sub.state IN ('ACCEPTED', 'PAYMENT_PENDING')
    AND v_sub.grant_kind = 'BILLABLE'
    AND v_sub.currency = 'GBP'
    AND v_sub.cadence_snapshot = 'MONTH'
    AND v_sub.tax_behaviour = 'NOT_APPLICABLE'
    AND v_sub.amount_minor IS NOT DISTINCT FROM admin_private.commercial_billable_amount_v1(v_sub.id)
  THEN
    v_elig := admin_private.telloya_commercial_checkout_eligibility_v1(v_sub.business_id, v_sub.tax_behaviour);
    v_payment_eligible := coalesce(v_elig ->> 'ok', 'false') = 'true';
  END IF;
  RETURN jsonb_build_object(
    'status', 'ready', 'subscriptionId', v_sub.id, 'offerRef', v_sub.public_ref,
    'state', v_sub.state, 'version', v_sub.record_version, 'amendments', v_amendments,
    'planVersionId', v_sub.plan_version_id, 'amountMinor', v_sub.amount_minor,
    'emailQueued', v_mail.id IS NOT NULL,
    'emailLifecycle', v_mail.lifecycle,
    'emailDeliveryStatus', v_mail.delivery_status,
    'emailRecipient', v_recipient,
    'agreementAccepted', v_sub.state IN ('ACCEPTED', 'PAYMENT_PENDING', 'ACTIVE', 'PAUSED', 'PAST_DUE', 'CANCEL_AT_PERIOD_END'),
    'paymentStatus', CASE
      WHEN v_sub.state IN ('ACTIVE', 'PAUSED', 'PAST_DUE', 'CANCEL_AT_PERIOD_END')
        OR EXISTS (SELECT 1 FROM public.commercial_payment_evidence AS evidence WHERE evidence.subscription_id = v_sub.id)
        THEN 'paid'
      WHEN v_sub.state = 'PAYMENT_PENDING' THEN 'verifying'
      ELSE 'none'
    END,
    'paymentEligible', v_payment_eligible,
    'provisionState', (
      SELECT provision.state
      FROM public.service_provisions AS provision
      JOIN public.product_entitlements AS entitlement ON entitlement.id = provision.entitlement_id
      WHERE entitlement.commercial_subscription_id = v_sub.id
      ORDER BY provision.updated_at DESC
      LIMIT 1
    ),
    'tier', (SELECT tier_code FROM public.plan_versions WHERE id = v_sub.plan_version_id),
    'includedMinutes', v_included,
    'managedBusinessNumberIncluded', v_managed,
    'managedBusinessNumberAmountMinor', CASE WHEN v_managed THEN 999 ELSE 0 END,
    'managedRoutingMinutes', CASE WHEN v_managed THEN 1000 ELSE 0 END,
    'connectionMethod', CASE WHEN v_managed THEN 'managed_business_number' ELSE 'existing_number' END,
    'guardQuantity', v_guard,
    'agreementVersionRef', v_sub.terms_ref,
    'enquiryRef', (
      SELECT enquiry.public_ref FROM public.onboarding_requests AS request
      JOIN public.enquiries AS enquiry ON enquiry.id = request.enquiry_id
      WHERE request.commercial_subscription_id = v_sub.id
      ORDER BY request.created_at DESC LIMIT 1
    ),
    'plans', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', plan.id, 'tier', plan.tier_code,
        'label', CASE plan.tier_code WHEN 'BASIC' THEN 'Basic' WHEN 'GROWTH' THEN 'Growth' WHEN 'PRO' THEN 'Pro' WHEN 'CUSTOM' THEN 'Custom' ELSE plan.tier_code END,
        'amountMinor', plan.amount_minor, 'includedMinutes', conditions.included_minutes, 'locationCap', pieces.quantity_limit
      ) ORDER BY plan.tier_code, plan.amount_minor), '[]'::jsonb)
      FROM public.plan_versions AS plan
      JOIN public.commercial_plan_conditions AS conditions
        ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
      JOIN public.plan_components AS pieces
        ON pieces.plan_version_id = plan.id AND pieces.component_code = 'TELLOYA'
      WHERE plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED'
        AND plan.amount_minor IS NOT NULL AND plan.effective_from <= pg_catalog.now()
        AND (plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now())
        AND pieces.quantity_limit = (
          SELECT count(*)::integer FROM admin_private.onboarding_request_locations AS chosen
          JOIN public.onboarding_requests AS request ON request.id = chosen.onboarding_request_id
          WHERE request.commercial_subscription_id = v_sub.id AND request.state NOT IN ('DECLINED', 'CLOSED')
        )
    ),
    'locations', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', location.id, 'name', location.location_name,
        'selected', EXISTS (
          SELECT 1 FROM admin_private.commercial_offer_guard_locations AS chosen
          WHERE chosen.subscription_id = v_sub.id AND chosen.location_id = location.id
        )
      ) ORDER BY location.location_name), '[]'::jsonb)
      FROM public.locations AS location
      WHERE location.business_id = v_sub.business_id
    )
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_offer_admin_v1(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_admin_v1(text, uuid) TO service_role;

COMMIT;
