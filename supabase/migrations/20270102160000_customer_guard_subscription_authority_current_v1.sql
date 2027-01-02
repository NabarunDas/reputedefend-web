-- Gate B G-B-09 follow-up: Guard command receipts are idempotency evidence
-- only. They must not independently authorise retrieve, create, schedule or
-- setCancel of a provider subscription after the current session, coverage,
-- action, membership, subscription, offer, consent, cancellation intent or
-- lane is no longer eligible.
--
-- Source-only. Do not apply without owner approval. Do not apply to Production.
-- Never replay 20270102140000. Never replay 20270102120000.
-- Never replay 20270101200000. Never replay 20270101180000.
-- Preserve current signatures, role grants, SECURITY DEFINER, empty
-- search_path, original request fingerprint/receipt lock, audit and version
-- behaviour. Do not rewrite historical rows. Do not reset customer data.
-- Do not switch buckets. Do not enable MONITORING_PERSISTENCE_ENABLED.

BEGIN;

CREATE FUNCTION admin_private.customer_guard_cached_current_v1(
  p_cached jsonb,
  p_actor uuid,
  p_customer uuid,
  p_email text,
  p_selector text,
  p_action_selector text,
  p_action_id uuid,
  p_operation text,
  p_data jsonb,
  p_portal boolean
) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  a public.customer_actions;
  cov public.guard_coverages;
  sub public.guard_subscriptions;
  consent public.guard_recurring_consents;
  offer public.guard_price_change_offers;
  map public.guard_provider_price_maps;
  old_map public.guard_provider_price_maps;
  op public.provider_operations;
  cus public.stripe_customer_maps;
  cont public.guard_continuations;
  included public.guard_coverages;
  caps jsonb;
  elig jsonb;
  v_customer uuid;
  v_email text;
  v_status text;
  named_op uuid;
  named_sub uuid;
  named_customer uuid;
  named_order uuid;
  named_coverage uuid;
  expected_kind text;
  expected_intent text;
  trial_end timestamptz;
  current jsonb;
  provider_bound boolean;
BEGIN
  IF p_cached IS NULL OR p_actor IS NULL OR p_operation IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  v_status := p_cached->>'status';
  IF v_status IS NULL OR v_status IS DISTINCT FROM 'success' THEN
    RETURN p_cached;
  END IF;

  provider_bound := p_operation IN (
    'accept_price', 'start_checkout', 'start_recovery',
    'request_period_end_cancellation', 'undo_period_end_cancellation'
  ) OR (p_operation = 'accept' AND nullif(p_cached->>'providerOperationId', '') IS NOT NULL);

  IF provider_bound
    AND NOT admin_private.payment_external_lane_allowed_v1(p_data->>'declaredLivemode')
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'lane_mismatch');
  END IF;

  IF p_portal THEN
    IF p_customer IS NULL OR p_selector IS NULL OR p_action_selector IS NULL OR p_email IS NULL THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT * INTO cov FROM public.guard_coverages
      WHERE customer_id = p_customer AND admin_private.customer_portal_guard_selector_v1(id) = p_selector
      FOR UPDATE;
    IF cov.id IS NULL THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
    SELECT * INTO a FROM public.customer_actions action
      WHERE action.customer_id = p_customer
        AND action.business_id = cov.business_id
        AND action.location_id = cov.location_id
        AND lower(action.expected_email_snapshot) = lower(p_email)
        AND admin_private.customer_portal_action_selector_v1(action.id) = p_action_selector
      FOR UPDATE;
    IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
    v_customer := p_customer;
    v_email := p_email;
  ELSE
    IF p_action_id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT * INTO a FROM public.customer_actions WHERE id = p_action_id FOR UPDATE;
    IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    v_customer := coalesce(p_customer, a.customer_id);
    IF v_customer IS NULL OR a.customer_id IS DISTINCT FROM v_customer THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT email INTO v_email FROM public.customers WHERE id = v_customer;
    IF v_email IS NULL OR lower(a.expected_email_snapshot) IS DISTINCT FROM lower(v_email) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_email IS NOT NULL AND lower(p_email) IS DISTINCT FROM lower(v_email) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF a.guard_coverage_id IS NOT NULL THEN
      SELECT * INTO cov FROM public.guard_coverages WHERE id = a.guard_coverage_id FOR UPDATE;
    END IF;
  END IF;

  IF a.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.business_memberships m
    WHERE m.customer_id = a.customer_id AND m.business_id = a.business_id AND m.status = 'verified'
  ) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF NOT admin_private.contact_verified_v1(a.customer_id, 'email') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF NOT admin_private.guard_location_authorized_v1(a.customer_id, a.business_id, a.location_id) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF NOT provider_bound THEN
    IF nullif(p_cached->>'providerOperationId', '') IS NOT NULL
      OR nullif(p_cached->>'stripeSubscriptionId', '') IS NOT NULL
      OR nullif(p_cached->>'idempotencyKey', '') IS NOT NULL
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation IN ('accept_permission', 'decline_permission') AND a.kind <> 'GUARD_PERMISSION' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'accept_consent' AND a.kind <> 'GUARD_SUBSCRIPTION_START' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'decline_price' AND a.kind <> 'GUARD_PRICE_CHANGE_ACCEPTANCE' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation IN ('accept', 'decline') AND a.kind NOT IN (
      'GUARD_PERMISSION', 'GUARD_SUBSCRIPTION_START', 'GUARD_PRICE_CHANGE_ACCEPTANCE'
    ) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    RETURN p_cached;
  END IF;

  BEGIN
    named_op := nullif(p_cached->>'providerOperationId', '')::uuid;
    named_sub := nullif(p_cached->>'guardSubscriptionId', '')::uuid;
    named_customer := nullif(p_cached->>'customerId', '')::uuid;
    named_order := nullif(p_cached->>'serviceOrderId', '')::uuid;
    named_coverage := nullif(p_cached->>'guardCoverageId', '')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END;

  IF p_operation IN ('accept_price', 'accept') THEN
    IF a.kind <> 'GUARD_PRICE_CHANGE_ACCEPTANCE' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF a.status NOT IN ('OPEN', 'COMPLETED') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT * INTO offer FROM public.guard_price_change_offers
      WHERE id = a.guard_price_change_offer_id FOR UPDATE;
    SELECT * INTO sub FROM public.guard_subscriptions
      WHERE id = a.guard_subscription_id FOR UPDATE;
    IF offer.id IS NULL OR sub.id IS NULL THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF sub.customer_id IS DISTINCT FROM a.customer_id
      OR sub.business_id IS DISTINCT FROM a.business_id
      OR sub.location_id IS DISTINCT FROM a.location_id
      OR offer.subscription_id IS DISTINCT FROM sub.id
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF cov.id IS NOT NULL AND sub.coverage_id IS NOT NULL AND sub.coverage_id IS DISTINCT FROM cov.id THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF named_customer IS NOT NULL AND named_customer IS DISTINCT FROM sub.customer_id THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF named_sub IS NOT NULL AND named_sub IS DISTINCT FROM sub.id THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF named_order IS NOT NULL AND named_order IS DISTINCT FROM sub.service_order_id THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF a.status = 'OPEN' AND NOT admin_private.customer_action_eligible_v1(a) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF offer.status NOT IN ('ACCEPTED', 'SCHEDULE_PENDING', 'SCHEDULED', 'APPLIED') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF sub.lifecycle_state IN ('CANCELED', 'ENDED') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT * INTO map FROM public.guard_provider_price_maps WHERE price_version_id = offer.new_price_version_id;
    SELECT * INTO old_map FROM public.guard_provider_price_maps WHERE price_version_id = offer.old_price_version_id;
    IF offer.status = 'APPLIED' THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status', 'success',
        'actionStatus', a.status,
        'offerStatus', 'APPLIED',
        'replay', true
      ));
    END IF;
    IF offer.provider_operation_id IS NULL THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status', 'success',
        'actionStatus', a.status,
        'offerStatus', offer.status,
        'replay', true,
        'unapplied', true,
        'reason', CASE
          WHEN sub.cancel_at_period_end IS TRUE OR sub.cancellation_intent IN (
            'CANCEL_AT_PERIOD_END', 'REQUEST_IMMEDIATE_CANCELLATION'
          ) THEN 'cancel_at_period_end'
          ELSE 'schedule_operation_missing'
        END,
        'cancelAtPeriodEnd', sub.cancel_at_period_end
      ));
    END IF;
    SELECT * INTO op FROM public.provider_operations WHERE id = offer.provider_operation_id FOR UPDATE;
    IF op.id IS NULL
      OR op.guard_subscription_id IS DISTINCT FROM sub.id
      OR op.customer_id IS DISTINCT FROM a.customer_id
      OR op.service_order_id IS DISTINCT FROM sub.service_order_id
      OR op.kind NOT IN ('CREATE_SUBSCRIPTION_SCHEDULE', 'UPDATE_SUBSCRIPTION_SCHEDULE')
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF op.status = 'SUCCEEDED' THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status', 'success',
        'actionStatus', a.status,
        'offerStatus', offer.status,
        'replay', true,
        'providerOperationId', op.id,
        'idempotencyKey', op.idempotency_key,
        'providerOperationStatus', op.status,
        'subscriptionItemId', sub.stripe_subscription_item_id,
        'newStripePriceId', map.stripe_price_id,
        'oldStripePriceId', coalesce(old_map.stripe_price_id, sub.stripe_price_id),
        'cancelAtPeriodEnd', sub.cancel_at_period_end,
        'scheduleId', op.provider_object_id,
        'stripeSubscriptionId', sub.stripe_subscription_id,
        'periodEnd', coalesce(offer.effective_renewal_at, sub.current_period_end),
        'stripeCustomerId', sub.stripe_customer_id,
        'customerId', sub.customer_id,
        'serviceOrderId', sub.service_order_id,
        'guardSubscriptionId', sub.id
      ));
    END IF;
    IF a.expires_at IS NOT NULL AND a.expires_at <= now() THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF sub.cancel_at_period_end IS TRUE
      OR sub.cancellation_intent IN ('CANCEL_AT_PERIOD_END', 'REQUEST_IMMEDIATE_CANCELLATION')
    THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status', 'success',
        'actionStatus', a.status,
        'offerStatus', offer.status,
        'replay', true,
        'unapplied', true,
        'reason', 'cancel_at_period_end',
        'cancelAtPeriodEnd', sub.cancel_at_period_end
      ));
    END IF;
    IF op.status NOT IN ('PENDING', 'SUBMITTED')
      OR sub.price_version_id IS DISTINCT FROM offer.old_price_version_id
      OR offer.effective_renewal_at IS NULL
      OR offer.effective_renewal_at <= now()
      OR sub.current_period_end IS DISTINCT FROM offer.effective_renewal_at
      OR old_map.stripe_price_id IS DISTINCT FROM sub.stripe_price_id
      OR sub.stripe_subscription_item_id IS NULL
      OR map.stripe_price_id IS NULL
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    RETURN jsonb_strip_nulls(jsonb_build_object(
      'status', 'success',
      'actionStatus', a.status,
      'offerStatus', offer.status,
      'replay', true,
      'providerOperationId', op.id,
      'idempotencyKey', op.idempotency_key,
      'providerOperationStatus', op.status,
      'subscriptionItemId', sub.stripe_subscription_item_id,
      'newStripePriceId', map.stripe_price_id,
      'oldStripePriceId', old_map.stripe_price_id,
      'cancelAtPeriodEnd', sub.cancel_at_period_end,
      'scheduleId', op.provider_object_id,
      'stripeSubscriptionId', sub.stripe_subscription_id,
      'periodEnd', offer.effective_renewal_at,
      'stripeCustomerId', sub.stripe_customer_id,
      'customerId', sub.customer_id,
      'serviceOrderId', sub.service_order_id,
      'guardSubscriptionId', sub.id
    ));
  END IF;

  IF a.kind <> 'GUARD_SUBSCRIPTION_START' OR a.guard_subscription_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF a.status NOT IN ('OPEN', 'COMPLETED') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF a.expires_at IS NOT NULL AND a.expires_at <= now() THEN
    IF named_op IS NULL THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  END IF;

  SELECT * INTO sub FROM public.guard_subscriptions WHERE id = a.guard_subscription_id FOR UPDATE;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM a.customer_id
    OR sub.location_id IS DISTINCT FROM a.location_id
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF named_sub IS NOT NULL AND named_sub IS DISTINCT FROM sub.id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF named_customer IS NOT NULL AND named_customer IS DISTINCT FROM sub.customer_id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF named_order IS NOT NULL AND named_order IS DISTINCT FROM sub.service_order_id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF cov.id IS NOT NULL THEN
    IF sub.coverage_id IS DISTINCT FROM cov.id
      AND NOT EXISTS (
        SELECT 1 FROM public.guard_continuations cont2
        WHERE cont2.id = sub.continuation_id AND cont2.customer_id = cov.customer_id
          AND (cont2.included_coverage_id = cov.id OR cont2.paid_coverage_id = cov.id)
      )
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF named_coverage IS NOT NULL AND named_coverage IS DISTINCT FROM cov.id
      AND named_coverage IS DISTINCT FROM sub.coverage_id
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  END IF;

  SELECT * INTO consent FROM public.guard_recurring_consents WHERE subscription_id = sub.id;
  caps := admin_private.customer_portal_guard_subscription_capabilities_v1(sub, consent.id IS NOT NULL);

  IF named_op IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO op FROM public.provider_operations WHERE id = named_op FOR UPDATE;
  IF op.id IS NULL OR op.guard_subscription_id IS DISTINCT FROM sub.id
    OR op.customer_id IS DISTINCT FROM sub.customer_id
    OR op.status NOT IN ('PENDING', 'SUBMITTED', 'SUCCEEDED')
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF p_operation = 'start_checkout' THEN
    expected_kind := 'CREATE_SUBSCRIPTION_CHECKOUT';
  ELSIF p_operation = 'start_recovery' THEN
    expected_kind := 'CREATE_RECOVERY_CHECKOUT';
  ELSIF p_operation = 'request_period_end_cancellation' THEN
    expected_kind := 'CANCEL_SUBSCRIPTION_PERIOD_END';
    expected_intent := 'CANCEL_AT_PERIOD_END';
  ELSIF p_operation = 'undo_period_end_cancellation' THEN
    expected_kind := 'UNDO_SUBSCRIPTION_CANCELLATION';
    expected_intent := 'UNDO_PERIOD_END';
  ELSE
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF op.kind IS DISTINCT FROM expected_kind THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF op.status <> 'SUCCEEDED' THEN
    IF a.expires_at IS NOT NULL AND a.expires_at <= now() THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'start_checkout' AND (caps->>'checkout') IS DISTINCT FROM 'true' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'start_recovery' AND (caps->>'recovery') IS DISTINCT FROM 'true' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'request_period_end_cancellation' THEN
      IF sub.cancellation_intent IS DISTINCT FROM expected_intent
        AND sub.requested_cancel_at_period_end IS NOT TRUE
      THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
      IF sub.lifecycle_state IN ('CANCELED', 'ENDED') THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
      IF sub.cancellation_intent IS DISTINCT FROM expected_intent
        AND sub.cancellation_intent IS NOT NULL
      THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
    END IF;
    IF p_operation = 'undo_period_end_cancellation' THEN
      IF sub.cancellation_intent IS DISTINCT FROM expected_intent THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
      IF sub.lifecycle_state IN ('CANCELED', 'ENDED') THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
    END IF;
  ELSE
    IF p_operation IN ('request_period_end_cancellation', 'undo_period_end_cancellation')
      AND sub.cancellation_intent IS DISTINCT FROM expected_intent
      AND NOT (
        p_operation = 'request_period_end_cancellation' AND sub.cancel_at_period_end IS TRUE
      )
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  END IF;

  IF p_operation IN ('start_checkout', 'start_recovery') THEN
    elig := admin_private.evaluate_commercial_eligibility_v1(
      sub.business_id, 'RELAUNCH_GUARD', sub.tax_behaviour, sub.currency, sub.amount_minor, sub.location_id, false
    );
    IF coalesce(elig->>'ok', 'false') IS DISTINCT FROM 'true' THEN
      RETURN jsonb_build_object(
        'status', 'eligibility_blocked',
        'reason', coalesce(elig->>'reason', 'pending_review'),
        'message', admin_private.commercial_eligibility_message_v1()
      );
    END IF;
  END IF;

  IF p_operation = 'start_checkout' THEN
    IF consent.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT * INTO map FROM public.guard_provider_price_maps WHERE price_version_id = sub.price_version_id;
    SELECT * INTO cus FROM public.stripe_customer_maps WHERE customer_id = sub.customer_id;
    IF sub.continuation_id IS NOT NULL THEN
      SELECT * INTO cont FROM public.guard_continuations WHERE id = sub.continuation_id;
      SELECT * INTO included FROM public.guard_coverages WHERE id = cont.included_coverage_id;
      IF included.included_end_at IS NOT NULL
        AND included.included_end_at >= now() + interval '48 hours 5 minutes'
      THEN
        trial_end := included.included_end_at;
      END IF;
    END IF;
    RETURN jsonb_strip_nulls(jsonb_build_object(
      'status', 'success',
      'providerOperationId', op.id,
      'idempotencyKey', op.idempotency_key,
      'stripeCustomerId', cus.stripe_customer_id,
      'stripePriceId', map.stripe_price_id,
      'amountMinor', sub.amount_minor,
      'customerId', sub.customer_id,
      'serviceOrderId', sub.service_order_id,
      'guardCoverageId', sub.coverage_id,
      'guardSubscriptionId', sub.id,
      'priceVersionId', sub.price_version_id,
      'continuationId', sub.continuation_id,
      'mode', 'subscription',
      'trialEnd', trial_end,
      'includedEndAt', included.included_end_at,
      'providerOperationStatus', op.status
    ));
  END IF;

  IF p_operation = 'start_recovery' THEN
    SELECT * INTO cus FROM public.stripe_customer_maps WHERE customer_id = sub.customer_id;
    RETURN jsonb_strip_nulls(jsonb_build_object(
      'status', 'success',
      'providerOperationId', op.id,
      'idempotencyKey', op.idempotency_key,
      'stripeCustomerId', cus.stripe_customer_id,
      'stripeSubscriptionId', sub.stripe_subscription_id,
      'customerId', sub.customer_id,
      'serviceOrderId', sub.service_order_id,
      'guardSubscriptionId', sub.id,
      'priceVersionId', sub.price_version_id,
      'mode', 'setup',
      'providerOperationStatus', op.status
    ));
  END IF;

  RETURN jsonb_strip_nulls(jsonb_build_object(
    'status', 'success',
    'providerOperationId', op.id,
    'idempotencyKey', op.idempotency_key,
    'stripeSubscriptionId', sub.stripe_subscription_id,
    'providerOperationStatus', op.status
  ));
END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_guard_cached_current_v1(
  jsonb, uuid, uuid, text, text, text, uuid, text, jsonb, boolean
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.accept_guard_price_change_v1(
  p_action public.customer_actions, p_actor uuid, p_request uuid, p_accepted boolean
) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  offer public.guard_price_change_offers; sub public.guard_subscriptions; map public.guard_provider_price_maps;
  old_map public.guard_provider_price_maps;
  a public.customer_actions; op public.provider_operations;
  v_expired boolean;
  v_cancel boolean;
BEGIN
  SELECT * INTO offer FROM public.guard_price_change_offers WHERE id = p_action.guard_price_change_offer_id FOR UPDATE;
  SELECT * INTO sub FROM public.guard_subscriptions WHERE id = offer.subscription_id FOR UPDATE;
  IF offer.id IS NULL OR sub.id IS NULL THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF sub.customer_id IS DISTINCT FROM p_action.customer_id
    OR sub.business_id IS DISTINCT FROM p_action.business_id
    OR sub.location_id IS DISTINCT FROM p_action.location_id
    OR offer.subscription_id IS DISTINCT FROM sub.id
    OR (p_action.guard_subscription_id IS NOT NULL AND p_action.guard_subscription_id IS DISTINCT FROM sub.id)
  THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF p_action.guard_coverage_id IS NOT NULL AND sub.coverage_id IS NOT NULL
    AND sub.coverage_id IS DISTINCT FROM p_action.guard_coverage_id
  THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF p_action.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.business_memberships m
    WHERE m.customer_id = p_action.customer_id AND m.business_id = p_action.business_id AND m.status = 'verified'
  ) THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF NOT admin_private.contact_verified_v1(p_action.customer_id, 'email') THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF NOT admin_private.guard_location_authorized_v1(p_action.customer_id, p_action.business_id, p_action.location_id) THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF offer.status IN ('EXPIRED','DECLINED','CANCELLED') THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF NOT p_accepted THEN
    UPDATE public.guard_price_change_offers SET status = 'DECLINED', declined_at = now() WHERE id = offer.id AND status = 'OFFERED';
    UPDATE public.customer_actions SET status = 'DECLINED', completed_at = now() WHERE id = p_action.id RETURNING * INTO a;
    PERFORM admin_private.guard_subscription_append_v1(sub.id, 'CUSTOMER', p_actor, 'PRICE_CHANGE_DECLINED', sub.lifecycle_state, sub.lifecycle_state,
      'Price-change offer declined', jsonb_build_object('offerId', offer.id));
    RETURN jsonb_build_object('status','success','actionStatus', a.status, 'offerStatus', 'DECLINED');
  END IF;
  v_expired := p_action.expires_at IS NOT NULL AND p_action.expires_at <= now();
  v_cancel := sub.cancel_at_period_end IS TRUE
    OR sub.cancellation_intent IN ('CANCEL_AT_PERIOD_END', 'REQUEST_IMMEDIATE_CANCELLATION');
  IF sub.lifecycle_state IN ('CANCELED', 'ENDED') THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  SELECT * INTO map FROM public.guard_provider_price_maps WHERE price_version_id = offer.new_price_version_id;
  SELECT * INTO old_map FROM public.guard_provider_price_maps WHERE price_version_id = offer.old_price_version_id;
  IF offer.status IN ('ACCEPTED','SCHEDULE_PENDING','SCHEDULED','APPLIED') THEN
    UPDATE public.customer_actions SET status = 'COMPLETED', completed_at = coalesce(completed_at, now())
      WHERE id = p_action.id AND status = 'OPEN';
    IF offer.status = 'APPLIED' THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status','success','replay', true, 'offerStatus', 'APPLIED'
      ));
    END IF;
    IF offer.provider_operation_id IS NULL THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status','success','offerId', offer.id, 'replay', true,
        'unapplied', true,
        'reason', CASE WHEN v_cancel THEN 'cancel_at_period_end' ELSE 'schedule_operation_missing' END,
        'cancelAtPeriodEnd', sub.cancel_at_period_end
      ));
    END IF;
    SELECT * INTO op FROM public.provider_operations WHERE id = offer.provider_operation_id;
    IF op.id IS NULL
      OR op.guard_subscription_id IS DISTINCT FROM sub.id
      OR op.customer_id IS DISTINCT FROM p_action.customer_id
      OR op.service_order_id IS DISTINCT FROM sub.service_order_id
      OR op.kind NOT IN ('CREATE_SUBSCRIPTION_SCHEDULE','UPDATE_SUBSCRIPTION_SCHEDULE')
    THEN
      RETURN jsonb_build_object('status','unavailable');
    END IF;
    IF op.status = 'SUCCEEDED' THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status','success','offerId', offer.id, 'replay', true,
        'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
        'providerOperationStatus', op.status, 'subscriptionItemId', sub.stripe_subscription_item_id,
        'newStripePriceId', map.stripe_price_id, 'oldStripePriceId', coalesce(old_map.stripe_price_id, sub.stripe_price_id),
        'cancelAtPeriodEnd', sub.cancel_at_period_end, 'scheduleId', op.provider_object_id,
        'stripeSubscriptionId', sub.stripe_subscription_id,
        'periodEnd', coalesce(offer.effective_renewal_at, sub.current_period_end),
        'stripeCustomerId', sub.stripe_customer_id,
        'customerId', sub.customer_id, 'serviceOrderId', sub.service_order_id,
        'guardSubscriptionId', sub.id
      ));
    END IF;
    IF v_expired THEN
      RETURN jsonb_build_object('status','unavailable');
    END IF;
    IF v_cancel THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'status','success','offerId', offer.id, 'replay', true,
        'unapplied', true, 'reason', 'cancel_at_period_end',
        'cancelAtPeriodEnd', sub.cancel_at_period_end
      ));
    END IF;
    IF op.status NOT IN ('PENDING','SUBMITTED')
      OR sub.price_version_id IS DISTINCT FROM offer.old_price_version_id
      OR offer.effective_renewal_at IS NULL
      OR offer.effective_renewal_at <= now()
      OR sub.current_period_end IS DISTINCT FROM offer.effective_renewal_at
      OR old_map.stripe_price_id IS DISTINCT FROM sub.stripe_price_id
      OR sub.stripe_subscription_item_id IS NULL
      OR map.stripe_price_id IS NULL
    THEN
      RETURN jsonb_build_object('status','unavailable');
    END IF;
    RETURN jsonb_strip_nulls(jsonb_build_object(
      'status','success','offerId', offer.id, 'replay', true,
      'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
      'providerOperationStatus', op.status, 'subscriptionItemId', sub.stripe_subscription_item_id,
      'newStripePriceId', map.stripe_price_id, 'oldStripePriceId', old_map.stripe_price_id,
      'cancelAtPeriodEnd', sub.cancel_at_period_end, 'scheduleId', op.provider_object_id,
      'stripeSubscriptionId', sub.stripe_subscription_id, 'periodEnd', offer.effective_renewal_at,
      'stripeCustomerId', sub.stripe_customer_id,
      'customerId', sub.customer_id, 'serviceOrderId', sub.service_order_id,
      'guardSubscriptionId', sub.id
    ));
  END IF;
  IF offer.status IS DISTINCT FROM 'OFFERED' OR p_action.status IS DISTINCT FROM 'OPEN' THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF v_expired OR NOT admin_private.customer_action_eligible_v1(p_action) THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF NOT v_cancel THEN
    IF sub.price_version_id IS DISTINCT FROM offer.old_price_version_id
      OR offer.effective_renewal_at IS NULL
      OR offer.effective_renewal_at <= now()
      OR sub.current_period_end IS DISTINCT FROM offer.effective_renewal_at
      OR old_map.stripe_price_id IS DISTINCT FROM sub.stripe_price_id
    THEN
      RETURN jsonb_build_object('status','unavailable');
    END IF;
  END IF;
  UPDATE public.guard_price_change_offers SET status = 'ACCEPTED', accepted_at = now() WHERE id = offer.id RETURNING * INTO offer;
  UPDATE public.customer_actions SET status = 'COMPLETED', completed_at = now() WHERE id = p_action.id RETURNING * INTO a;
  PERFORM admin_private.guard_subscription_append_v1(sub.id, 'CUSTOMER', p_actor, 'PRICE_CHANGE_ACCEPTED', sub.lifecycle_state, sub.lifecycle_state,
    'Price-change accepted for next renewal', jsonb_build_object('offerId', offer.id, 'newAmountMinor', offer.new_amount_minor));
  PERFORM admin_private.write_payment_ledger_v1(sub.customer_id, sub.service_order_id, NULL, 'GUARD_PRICE_CHANGE', offer.new_amount_minor, 'GBP',
    offer.id::text, 'CUSTOMER', p_actor, 'PRICE_CHANGE_ACCEPTED');
  IF v_cancel THEN
    RETURN jsonb_strip_nulls(jsonb_build_object(
      'status','success','offerId', offer.id, 'unapplied', true, 'reason', 'cancel_at_period_end',
      'cancelAtPeriodEnd', true
    ));
  END IF;
  IF map.id IS NOT NULL AND sub.stripe_subscription_id IS NOT NULL AND sub.stripe_subscription_item_id IS NOT NULL THEN
    UPDATE public.guard_price_change_offers SET status = 'SCHEDULE_PENDING' WHERE id = offer.id AND status = 'ACCEPTED' RETURNING * INTO offer;
    INSERT INTO public.provider_operations(
      idempotency_key, kind, purpose, customer_id, service_order_id, guard_subscription_id, status
    ) VALUES (
      p_request, 'CREATE_SUBSCRIPTION_SCHEDULE', 'GUARD_SUBSCRIPTION', sub.customer_id, sub.service_order_id, sub.id, 'PENDING'
    ) ON CONFLICT (idempotency_key) DO UPDATE SET kind = public.provider_operations.kind
      RETURNING * INTO op;
    UPDATE public.guard_price_change_offers SET provider_operation_id = op.id WHERE id = offer.id;
  END IF;
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'status','success','offerId', offer.id, 'subscriptionItemId', sub.stripe_subscription_item_id,
    'newStripePriceId', map.stripe_price_id, 'oldStripePriceId', old_map.stripe_price_id,
    'cancelAtPeriodEnd', sub.cancel_at_period_end, 'scheduleId', op.provider_object_id,
    'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
    'stripeSubscriptionId', sub.stripe_subscription_id, 'periodEnd', offer.effective_renewal_at,
    'providerOperationStatus', op.status, 'stripeCustomerId', sub.stripe_customer_id,
    'customerId', sub.customer_id, 'serviceOrderId', sub.service_order_id,
    'guardSubscriptionId', sub.id
  ));
END; $$;

CREATE OR REPLACE FUNCTION admin_private.customer_guard_subscription_apply_v1(
  p_action public.customer_actions,
  p_actor uuid,
  p_request uuid,
  p_fingerprint text,
  p_operation text,
  p_data jsonb,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path=''
AS $apply$
DECLARE
  sub public.guard_subscriptions;
  consent public.guard_recurring_consents;
  map public.guard_provider_price_maps;
  op public.provider_operations;
  cus public.stripe_customer_maps;
  cont public.guard_continuations;
  included public.guard_coverages;
  trial_end timestamptz;
  cached jsonb;
  elig jsonb;
  request_key uuid;
BEGIN
  IF p_action.id IS NULL OR p_actor IS NULL OR p_request IS NULL OR p_fingerprint IS NULL
    OR p_subscription IS NULL OR p_operation IS NULL OR p_data IS NULL
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO sub FROM public.guard_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM p_action.customer_id
    OR sub.location_id IS DISTINCT FROM p_action.location_id
  THEN RETURN jsonb_build_object('status', 'denied'); END IF;
  IF p_action.guard_subscription_id IS NOT NULL AND p_action.guard_subscription_id IS DISTINCT FROM sub.id THEN
    RETURN jsonb_build_object('status', 'denied');
  END IF;
  IF p_operation IN ('start_checkout', 'start_recovery') THEN
    elig := admin_private.evaluate_commercial_eligibility_v1(sub.business_id, 'RELAUNCH_GUARD', sub.tax_behaviour, sub.currency, sub.amount_minor, sub.location_id, false);
    IF coalesce(elig->>'ok', 'false') IS DISTINCT FROM 'true' THEN
      RETURN jsonb_build_object('status', 'eligibility_blocked', 'reason', coalesce(elig->>'reason', 'pending_review'), 'message', admin_private.commercial_eligibility_message_v1());
    END IF;
  END IF;
  IF p_operation = 'start_checkout' THEN
    SELECT * INTO consent FROM public.guard_recurring_consents WHERE subscription_id = sub.id;
    IF consent.id IS NULL THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'consent_required'); END IF;
    IF sub.coverage_id IS NOT NULL AND NOT admin_private.guard_non_billing_ready_v1(sub.coverage_id) THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
    END IF;
    IF NOT admin_private.guard_tax_provider_ready_v1(sub.tax_behaviour, sub.amount_minor, sub.amount_minor) THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'tax_not_provider_ready');
    END IF;
    SELECT * INTO map FROM public.guard_provider_price_maps WHERE price_version_id = sub.price_version_id;
    IF map.id IS NULL OR map.amount_minor IS DISTINCT FROM sub.amount_minor THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'wrong_price');
    END IF;
    IF sub.continuation_id IS NOT NULL THEN
      SELECT * INTO cont FROM public.guard_continuations WHERE id = sub.continuation_id;
      SELECT * INTO included FROM public.guard_coverages WHERE id = cont.included_coverage_id;
      IF included.activated_at IS NULL OR included.included_start_at IS NULL OR included.included_end_at IS NULL THEN
        RETURN jsonb_build_object('status', 'denied', 'reason', 'included_never_activated');
      END IF;
      IF included.included_end_at > now()
        AND included.included_end_at < now() + interval '48 hours 5 minutes'
      THEN
        RETURN jsonb_build_object('status', 'denied', 'reason', 'included_trial_window_unsupported');
      END IF;
      IF included.included_end_at >= now() + interval '48 hours 5 minutes' THEN
        trial_end := included.included_end_at;
      END IF;
    END IF;
    SELECT * INTO cus FROM public.stripe_customer_maps WHERE customer_id = sub.customer_id;
    request_key := coalesce(NULLIF(p_data->>'idempotencyKey', '')::uuid, p_request);
    SELECT * INTO op FROM public.provider_operations
      WHERE idempotency_key = request_key AND kind = 'CREATE_SUBSCRIPTION_CHECKOUT'
        AND guard_subscription_id = sub.id
      FOR UPDATE;
    IF op.id IS NULL THEN
      SELECT * INTO op FROM public.provider_operations
        WHERE guard_subscription_id = sub.id AND kind = 'CREATE_SUBSCRIPTION_CHECKOUT'
          AND status IN ('PENDING', 'SUBMITTED')
        ORDER BY created_at ASC LIMIT 1
        FOR UPDATE;
    END IF;
    IF op.id IS NULL THEN
      INSERT INTO public.provider_operations(
        idempotency_key, kind, purpose, customer_id, service_order_id, guard_subscription_id, status
      ) VALUES (
        request_key, 'CREATE_SUBSCRIPTION_CHECKOUT',
        'GUARD_SUBSCRIPTION', sub.customer_id, sub.service_order_id, sub.id, 'PENDING'
      ) RETURNING * INTO op;
    END IF;
    UPDATE public.guard_subscriptions SET lifecycle_state = 'PENDING_PROVIDER' WHERE id = sub.id AND lifecycle_state = 'PENDING_CUSTOMER';
    PERFORM admin_private.guard_subscription_append_v1(sub.id, 'CUSTOMER', p_actor, 'CHECKOUT_CREATED', 'PENDING_CUSTOMER', 'PENDING_PROVIDER',
      'Subscription Checkout prepared', jsonb_build_object('providerOperationId', op.id, 'trialEnd', trial_end));
    cached := jsonb_build_object(
      'status', 'success', 'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
      'stripeCustomerId', cus.stripe_customer_id, 'stripePriceId', map.stripe_price_id, 'amountMinor', sub.amount_minor,
      'customerId', sub.customer_id, 'serviceOrderId', sub.service_order_id, 'guardCoverageId', sub.coverage_id,
      'guardSubscriptionId', sub.id, 'priceVersionId', sub.price_version_id, 'continuationId', sub.continuation_id,
      'mode', 'subscription', 'trialEnd', trial_end, 'includedEndAt', included.included_end_at,
      'providerOperationStatus', op.status
    );
    INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, p_fingerprint, cached, now());
    RETURN cached;
  END IF;
  IF p_operation = 'start_recovery' THEN
    op := admin_private.guard_reuse_provider_operation_v1(
      p_request, 'CREATE_RECOVERY_CHECKOUT', 'GUARD_RECOVERY', sub.customer_id, sub.service_order_id, sub.id
    );
    SELECT * INTO cus FROM public.stripe_customer_maps WHERE customer_id = sub.customer_id;
    cached := jsonb_build_object(
      'status', 'success', 'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
      'stripeCustomerId', cus.stripe_customer_id, 'stripeSubscriptionId', sub.stripe_subscription_id,
      'customerId', sub.customer_id, 'serviceOrderId', sub.service_order_id, 'guardSubscriptionId', sub.id,
      'priceVersionId', sub.price_version_id, 'mode', 'setup', 'providerOperationStatus', op.status
    );
    INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, p_fingerprint, cached, now());
    RETURN cached;
  END IF;
  IF p_operation = 'request_period_end_cancellation' THEN
    IF sub.lifecycle_state IN ('CANCELED', 'ENDED') THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    UPDATE public.guard_subscriptions SET
      cancellation_intent = 'CANCEL_AT_PERIOD_END', requested_cancel_at_period_end = true
      WHERE id = sub.id RETURNING * INTO sub;
    op := admin_private.guard_reuse_provider_operation_v1(
      p_request, 'CANCEL_SUBSCRIPTION_PERIOD_END', 'GUARD_SUBSCRIPTION', sub.customer_id, sub.service_order_id, sub.id
    );
    PERFORM admin_private.guard_subscription_append_v1(sub.id, 'CUSTOMER', p_actor, 'CANCELLATION_REQUESTED', NULL, sub.lifecycle_state,
      'Customer requested period-end cancellation', jsonb_build_object('providerOperationId', op.id));
    cached := jsonb_build_object(
      'status', 'success', 'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
      'stripeSubscriptionId', sub.stripe_subscription_id, 'providerOperationStatus', op.status
    );
    INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, p_fingerprint, cached, now());
    RETURN cached;
  END IF;
  IF p_operation = 'undo_period_end_cancellation' THEN
    IF sub.lifecycle_state IN ('CANCELED', 'ENDED') THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'already_ended'); END IF;
    UPDATE public.guard_subscriptions SET
      cancellation_intent = 'UNDO_PERIOD_END', requested_cancel_at_period_end = false
      WHERE id = sub.id RETURNING * INTO sub;
    op := admin_private.guard_reuse_provider_operation_v1(
      p_request, 'UNDO_SUBSCRIPTION_CANCELLATION', 'GUARD_SUBSCRIPTION', sub.customer_id, sub.service_order_id, sub.id
    );
    PERFORM admin_private.guard_subscription_append_v1(sub.id, 'CUSTOMER', p_actor, 'CANCELLATION_REQUESTED', NULL, sub.lifecycle_state,
      'Customer requested undo of scheduled cancellation', jsonb_build_object('providerOperationId', op.id));
    cached := jsonb_build_object(
      'status', 'success', 'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
      'stripeSubscriptionId', sub.stripe_subscription_id, 'providerOperationStatus', op.status
    );
    INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, p_fingerprint, cached, now());
    RETURN cached;
  END IF;
  IF p_operation <> 'request_immediate_cancellation' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  UPDATE public.guard_subscriptions SET cancellation_intent = 'REQUEST_IMMEDIATE_CANCELLATION' WHERE id = sub.id;
  PERFORM admin_private.guard_subscription_append_v1(sub.id, 'CUSTOMER', p_actor, 'CANCELLATION_REQUESTED', sub.lifecycle_state, sub.lifecycle_state,
    'Customer requested immediate cancellation review', '{}'::jsonb);
  cached := jsonb_build_object('status', 'success', 'reviewRequired', true);
  INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, p_fingerprint, cached, now());
  RETURN cached;
END;
$apply$;

CREATE OR REPLACE FUNCTION public.customer_portal_guard_command_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_action_selector text,
  p_operation text,
  p_data jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $portal$
DECLARE
  v_customer uuid;
  v_auth uuid;
  v_email text;
  cov public.guard_coverages;
  a public.customer_actions;
  sub public.guard_subscriptions;
  consent public.guard_recurring_consents;
  caps jsonb;
  fp text;
  cached jsonb;
  result jsonb;
  safe jsonb;
BEGIN
  SELECT customer_id, auth_user_id, email INTO v_customer, v_auth, v_email
  FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL OR v_auth IS NULL OR v_email IS NULL THEN RETURN NULL; END IF;
  IF p_request IS NULL OR p_selector IS NULL OR p_action_selector IS NULL OR p_operation IS NULL OR p_data IS NULL
    OR p_selector !~ '^gd-[a-f0-9]{64}$'
    OR p_action_selector !~ '^ca-[a-f0-9]{64}$'
    OR p_operation NOT IN (
      'accept_permission', 'decline_permission', 'accept_consent', 'accept_price', 'decline_price',
      'start_checkout', 'start_recovery', 'request_period_end_cancellation', 'undo_period_end_cancellation',
      'request_immediate_cancellation'
    )
    OR jsonb_typeof(p_data) <> 'object' OR octet_length(p_data::text) > 4096
    OR p_data ? 'subscriptionId' OR p_data ? 'customerId' OR p_data ? 'coverageId'
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_operation = 'accept_permission' AND p_data IS DISTINCT FROM jsonb_build_object('accepted', true, 'permissionVersion', 'GUARD_PERMISSION_V1') THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_operation = 'decline_permission' AND p_data IS DISTINCT FROM '{}'::jsonb THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_operation = 'accept_consent' AND p_data IS DISTINCT FROM jsonb_build_object('accepted', true, 'consentVersion', 'GUARD_RECURRING_CONSENT_V1') THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_operation = 'accept_price' AND NOT (
    p_data = jsonb_build_object('accepted', true)
    OR (
      p_data->>'declaredLivemode' IN ('true', 'false')
      AND p_data = jsonb_build_object('accepted', true, 'declaredLivemode', p_data->>'declaredLivemode')
    )
  ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_operation = 'decline_price' AND p_data IS DISTINCT FROM '{}'::jsonb THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_operation IN (
    'start_checkout', 'start_recovery', 'request_period_end_cancellation', 'undo_period_end_cancellation', 'request_immediate_cancellation'
  ) AND (
    p_data->>'idempotencyKey' IS NULL
    OR p_data->>'idempotencyKey' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR NOT (
      p_data = jsonb_build_object('idempotencyKey', p_data->>'idempotencyKey')
      OR (
        p_data->>'declaredLivemode' IN ('true', 'false')
        AND p_data = jsonb_build_object('idempotencyKey', p_data->>'idempotencyKey', 'declaredLivemode', p_data->>'declaredLivemode')
      )
    )
  ) THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  IF p_operation IN ('start_checkout', 'start_recovery', 'request_period_end_cancellation', 'undo_period_end_cancellation')
    AND NOT admin_private.payment_external_lane_allowed_v1(p_data->>'declaredLivemode')
  THEN RETURN jsonb_build_object('status','denied','reason','lane_mismatch'); END IF;
  fp := md5(jsonb_build_array(
    p_selector,
    p_action_selector,
    p_operation,
    CASE WHEN p_operation = 'accept_price' THEN jsonb_build_object('accepted', true) ELSE p_data END
  )::text);
  cached := admin_private.customer_action_receipt_v1(v_auth, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_guard_cached_current_v1(
      cached, v_auth, v_customer, v_email, p_selector, p_action_selector, NULL, p_operation, p_data, true
    );
  END IF;
  SELECT * INTO cov FROM public.guard_coverages
  WHERE customer_id = v_customer AND admin_private.customer_portal_guard_selector_v1(id) = p_selector
  FOR UPDATE;
  IF cov.id IS NULL THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  SELECT * INTO a FROM public.customer_actions action
  WHERE action.customer_id = v_customer
    AND action.business_id = cov.business_id
    AND action.location_id = cov.location_id
    AND lower(action.expected_email_snapshot) = lower(v_email)
    AND admin_private.customer_portal_action_selector_v1(action.id) = p_action_selector
  FOR UPDATE;
  IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF p_operation IN ('accept_permission', 'decline_permission') THEN
    IF a.kind <> 'GUARD_PERMISSION' OR a.guard_coverage_id IS DISTINCT FROM cov.id THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'accept_permission' AND (
      a.status = 'COMPLETED' OR EXISTS (
        SELECT 1 FROM public.guard_permissions p WHERE p.coverage_id = a.guard_coverage_id AND p.status = 'ACTIVE'
      )
    ) THEN
      result := admin_private.accept_guard_permission_v1(a, v_auth, p_request);
    ELSIF NOT admin_private.customer_action_eligible_v1(a) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    ELSIF p_operation = 'accept_permission' THEN
      result := admin_private.accept_guard_permission_v1(a, v_auth, p_request);
    ELSE
      result := admin_private.decline_guard_permission_v1(a, v_auth, p_request);
    END IF;
    safe := jsonb_build_object('status', result->>'status', 'actionStatus', result->>'actionStatus');
    INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, v_auth, fp, safe, now());
    RETURN safe;
  END IF;
  IF p_operation IN ('accept_price', 'decline_price') THEN
    IF a.kind <> 'GUARD_PRICE_CHANGE_ACCEPTANCE' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'decline_price' AND NOT admin_private.customer_action_eligible_v1(a) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'accept_price' AND a.status = 'OPEN' AND NOT admin_private.customer_action_eligible_v1(a) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'accept_price' AND a.status NOT IN ('OPEN', 'COMPLETED') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT * INTO sub FROM public.guard_subscriptions WHERE id = a.guard_subscription_id;
    IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM cov.customer_id OR sub.location_id IS DISTINCT FROM cov.location_id
      OR (sub.coverage_id IS NOT NULL AND sub.coverage_id IS DISTINCT FROM cov.id)
    THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    IF p_operation = 'accept_price' AND NOT admin_private.payment_external_lane_allowed_v1(p_data->>'declaredLivemode') THEN
      RETURN jsonb_build_object('status','denied','reason','lane_mismatch');
    END IF;
    result := admin_private.accept_guard_price_change_v1(a, v_auth, p_request, p_operation = 'accept_price');
    safe := jsonb_strip_nulls(jsonb_build_object(
      'status', result->>'status',
      'actionStatus', result->>'actionStatus',
      'offerStatus', result->>'offerStatus',
      'replay', result->'replay',
      'unapplied', result->'unapplied',
      'reason', result->>'reason',
      'providerOperationId', result->>'providerOperationId',
      'idempotencyKey', result->>'idempotencyKey',
      'providerOperationStatus', result->>'providerOperationStatus',
      'subscriptionItemId', result->>'subscriptionItemId',
      'newStripePriceId', result->>'newStripePriceId',
      'oldStripePriceId', result->>'oldStripePriceId',
      'stripeSubscriptionId', result->>'stripeSubscriptionId',
      'stripeCustomerId', result->>'stripeCustomerId',
      'periodEnd', result->>'periodEnd',
      'cancelAtPeriodEnd', result->'cancelAtPeriodEnd',
      'scheduleId', result->>'scheduleId',
      'customerId', result->>'customerId',
      'serviceOrderId', result->>'serviceOrderId',
      'guardSubscriptionId', result->>'guardSubscriptionId'
    ));
    INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, v_auth, fp, safe, now());
    RETURN safe;
  END IF;
  IF a.kind <> 'GUARD_SUBSCRIPTION_START' OR a.guard_subscription_id IS NULL OR a.expires_at <= now()
    OR a.status NOT IN ('OPEN', 'COMPLETED')
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_operation = 'accept_consent' THEN
    IF NOT admin_private.customer_action_eligible_v1(a) THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    result := admin_private.accept_guard_recurring_consent_v1(a, v_auth, p_request);
    safe := jsonb_build_object('status', result->>'status');
    INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, v_auth, fp, safe, now());
    RETURN safe;
  END IF;
  SELECT * INTO sub FROM public.guard_subscriptions WHERE id = a.guard_subscription_id;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM cov.customer_id OR sub.location_id IS DISTINCT FROM cov.location_id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF sub.coverage_id IS NOT NULL AND sub.coverage_id IS DISTINCT FROM cov.id
    AND NOT EXISTS (
      SELECT 1 FROM public.guard_continuations cont
      WHERE cont.id = sub.continuation_id AND cont.customer_id = cov.customer_id
        AND (cont.included_coverage_id = cov.id OR cont.paid_coverage_id = cov.id)
    )
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO consent FROM public.guard_recurring_consents WHERE subscription_id = sub.id;
  caps := admin_private.customer_portal_guard_subscription_capabilities_v1(sub, consent.id IS NOT NULL);
  IF (p_operation = 'start_checkout' AND (caps->>'checkout') IS DISTINCT FROM 'true')
    OR (p_operation = 'start_recovery' AND (caps->>'recovery') IS DISTINCT FROM 'true')
    OR (p_operation = 'request_period_end_cancellation' AND (caps->>'periodEndCancellation') IS DISTINCT FROM 'true')
    OR (p_operation = 'undo_period_end_cancellation' AND (caps->>'undoPeriodEndCancellation') IS DISTINCT FROM 'true')
    OR (p_operation = 'request_immediate_cancellation' AND (caps->>'immediateCancellationReview') IS DISTINCT FROM 'true')
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  RETURN admin_private.customer_guard_subscription_apply_v1(
    a, v_auth, p_request, fp, p_operation, p_data, a.guard_subscription_id
  );
END;
$portal$;

CREATE OR REPLACE FUNCTION public.customer_guard_subscription_command_v1(
  p_token_hash text, p_request uuid, p_operation text, p_data jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $command$
DECLARE
  sess admin_private.customer_action_sessions;
  a public.customer_actions;
  sub public.guard_subscriptions;
  consent public.guard_recurring_consents;
  caps jsonb;
  fp text;
  cached jsonb;
  result jsonb;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_request IS NULL
    OR p_operation IS NULL OR p_operation NOT IN (
      'start_checkout', 'start_recovery', 'request_period_end_cancellation', 'undo_period_end_cancellation', 'request_immediate_cancellation'
    )
    OR p_data IS NULL OR jsonb_typeof(p_data) <> 'object'
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_operation IN ('start_checkout', 'start_recovery', 'request_period_end_cancellation', 'undo_period_end_cancellation')
    AND NOT admin_private.payment_external_lane_allowed_v1(p_data->>'declaredLivemode')
  THEN RETURN jsonb_build_object('status','denied','reason','lane_mismatch'); END IF;
  SELECT * INTO sess FROM admin_private.customer_action_sessions WHERE token_hash = p_token_hash AND expires_at > now();
  IF sess.token_hash IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  fp := md5(jsonb_build_array(sess.action_id, p_operation, coalesce(p_data, '{}'::jsonb))::text);
  cached := admin_private.customer_action_receipt_v1(sess.auth_user_id, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_guard_cached_current_v1(
      cached, sess.auth_user_id, NULL, NULL, NULL, NULL, sess.action_id, p_operation, coalesce(p_data, '{}'::jsonb), false
    );
  END IF;
  SELECT * INTO a FROM public.customer_actions WHERE id = sess.action_id FOR UPDATE;
  IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF a.kind <> 'GUARD_SUBSCRIPTION_START' OR a.guard_subscription_id IS NULL OR a.expires_at <= now()
    OR a.status NOT IN ('OPEN', 'COMPLETED')
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO sub FROM public.guard_subscriptions
    WHERE id = a.guard_subscription_id FOR UPDATE;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM a.customer_id OR sub.location_id IS DISTINCT FROM a.location_id THEN
    RETURN jsonb_build_object('status','denied');
  END IF;
  IF sub.coverage_id IS NOT NULL AND a.guard_coverage_id IS NOT NULL AND sub.coverage_id IS DISTINCT FROM a.guard_coverage_id
    AND NOT EXISTS (
      SELECT 1 FROM public.guard_continuations cont
      WHERE cont.id = sub.continuation_id AND cont.customer_id = a.customer_id
        AND (cont.included_coverage_id = a.guard_coverage_id OR cont.paid_coverage_id = a.guard_coverage_id)
    )
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO consent FROM public.guard_recurring_consents WHERE subscription_id = sub.id;
  caps := admin_private.customer_portal_guard_subscription_capabilities_v1(sub, consent.id IS NOT NULL);
  IF (p_operation = 'start_checkout' AND (caps->>'checkout') IS DISTINCT FROM 'true')
    OR (p_operation = 'start_recovery' AND (caps->>'recovery') IS DISTINCT FROM 'true')
    OR (p_operation = 'request_period_end_cancellation' AND (caps->>'periodEndCancellation') IS DISTINCT FROM 'true')
    OR (p_operation = 'undo_period_end_cancellation' AND (caps->>'undoPeriodEndCancellation') IS DISTINCT FROM 'true')
    OR (p_operation = 'request_immediate_cancellation' AND (caps->>'immediateCancellationReview') IS DISTINCT FROM 'true')
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  BEGIN
    result := admin_private.customer_guard_subscription_apply_v1(
      a, sess.auth_user_id, p_request, fp, p_operation, coalesce(p_data, '{}'::jsonb), sub.id
    );
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM LIKE 'gross_price:%' THEN
      RETURN jsonb_build_object(
        'status', 'denied',
        'reason', split_part(SQLERRM, ':', 2),
        'message', 'The quoted total is the final customer price. Tax cannot be added on top.'
      );
    END IF;
    RAISE;
  END;
  RETURN result;
END;
$command$;

CREATE OR REPLACE FUNCTION public.customer_action_command_v1(p_token_hash text, p_request uuid, p_operation text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  sess admin_private.customer_action_sessions; a public.customer_actions; fp text; cached jsonb; result jsonb; data jsonb;
  v_email text;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_request IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO sess FROM admin_private.customer_action_sessions WHERE token_hash = p_token_hash AND expires_at > now();
  IF sess.token_hash IS NULL THEN RETURN admin_private.customer_action_command_core_v1(p_token_hash, p_request, p_operation, p_data); END IF;
  SELECT * INTO a FROM public.customer_actions WHERE id = sess.action_id;
  IF a.kind NOT IN ('GUARD_SUBSCRIPTION_START','GUARD_PRICE_CHANGE_ACCEPTANCE') THEN
    RETURN admin_private.customer_action_command_core_v1(p_token_hash, p_request, p_operation, p_data);
  END IF;
  IF p_operation IS NULL OR p_operation NOT IN ('accept','decline')
    OR p_data IS NULL OR jsonb_typeof(p_data) <> 'object'
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  data := coalesce(p_data, '{}'::jsonb);
  fp := md5(jsonb_build_array(
    sess.action_id,
    p_operation,
    CASE WHEN a.kind = 'GUARD_PRICE_CHANGE_ACCEPTANCE' AND p_operation = 'accept'
      THEN jsonb_build_object('accepted', true)
      ELSE data
    END
  )::text);
  cached := admin_private.customer_action_receipt_v1(sess.auth_user_id, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_guard_cached_current_v1(
      cached, sess.auth_user_id, a.customer_id, NULL, NULL, NULL, a.id, p_operation, data, false
    );
  END IF;
  SELECT * INTO a FROM public.customer_actions WHERE id = sess.action_id FOR UPDATE;
  IF a.kind = 'GUARD_SUBSCRIPTION_START' THEN
    IF p_operation <> 'accept' OR data->'accepted' IS DISTINCT FROM 'true'::jsonb
      OR data->>'consentVersion' IS DISTINCT FROM 'GUARD_RECURRING_CONSENT_V1'
    THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
    IF NOT admin_private.customer_action_eligible_v1(a) AND a.status <> 'COMPLETED' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    result := admin_private.accept_guard_recurring_consent_v1(a, sess.auth_user_id, p_request);
  ELSE
    IF p_operation = 'accept' AND (data->'accepted' IS DISTINCT FROM 'true'::jsonb) THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF p_operation = 'decline' AND NOT admin_private.customer_action_eligible_v1(a) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'accept' AND a.status = 'OPEN' AND NOT admin_private.customer_action_eligible_v1(a) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'accept' AND a.status NOT IN ('OPEN', 'COMPLETED') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF p_operation = 'accept' AND NOT admin_private.payment_external_lane_allowed_v1(data->>'declaredLivemode') THEN
      RETURN jsonb_build_object('status','denied','reason','lane_mismatch');
    END IF;
    SELECT email INTO v_email FROM public.customers WHERE id = a.customer_id;
    IF v_email IS NULL OR lower(a.expected_email_snapshot) IS DISTINCT FROM lower(v_email) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    result := admin_private.accept_guard_price_change_v1(a, sess.auth_user_id, p_request, p_operation = 'accept');
  END IF;
  INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, sess.auth_user_id, fp, result, now());
  RETURN result;
END; $$;

CREATE OR REPLACE FUNCTION public.guard_record_price_schedule_v1(p_operation uuid, p_schedule_id text, p_subscription_item_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  op public.provider_operations;
  offer public.guard_price_change_offers;
  sub public.guard_subscriptions;
  recorded jsonb;
BEGIN
  IF p_operation IS NULL OR p_schedule_id IS NULL OR p_schedule_id !~ '^sub_sched_[A-Za-z0-9]+$' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  SELECT * INTO op FROM public.provider_operations
    WHERE id = p_operation AND kind = 'CREATE_SUBSCRIPTION_SCHEDULE' FOR UPDATE;
  IF op.id IS NULL THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  SELECT * INTO sub FROM public.guard_subscriptions WHERE id = op.guard_subscription_id FOR UPDATE;
  SELECT * INTO offer FROM public.guard_price_change_offers
    WHERE provider_operation_id = op.id FOR UPDATE;
  IF sub.id IS NULL
    OR offer.id IS NULL
    OR offer.subscription_id IS DISTINCT FROM sub.id
    OR op.customer_id IS DISTINCT FROM sub.customer_id
    OR op.service_order_id IS DISTINCT FROM sub.service_order_id
  THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  IF offer.status = 'SCHEDULED'
    AND op.status = 'SUCCEEDED'
    AND op.provider_object_id IS NOT DISTINCT FROM p_schedule_id
  THEN
    RETURN jsonb_build_object('status','success','scheduleId', p_schedule_id);
  END IF;
  IF sub.cancel_at_period_end IS TRUE THEN
    RETURN jsonb_build_object('status','denied','reason','cancel_at_period_end');
  END IF;
  IF offer.status NOT IN ('ACCEPTED','SCHEDULE_PENDING')
    OR op.status NOT IN ('PENDING','SUBMITTED')
  THEN
    RETURN jsonb_build_object('status','unavailable');
  END IF;
  recorded := public.payment_record_provider_refs_v1(p_operation, p_schedule_id, 'subscription_schedule', 'SUCCEEDED');
  IF recorded->>'status' IS DISTINCT FROM 'success' THEN RETURN recorded; END IF;
  UPDATE public.guard_subscriptions SET
    stripe_schedule_id = coalesce(stripe_schedule_id, p_schedule_id),
    stripe_subscription_item_id = coalesce(stripe_subscription_item_id, p_subscription_item_id)
    WHERE id = sub.id;
  UPDATE public.guard_price_change_offers SET
    status = 'SCHEDULED', scheduled_at = coalesce(scheduled_at, now())
    WHERE id = offer.id AND provider_operation_id = op.id AND status IN ('ACCEPTED','SCHEDULE_PENDING');
  PERFORM admin_private.guard_subscription_append_v1(
    sub.id, 'PROVIDER', NULL, 'PRICE_CHANGE_SCHEDULED', sub.lifecycle_state, sub.lifecycle_state,
    'Provider schedule confirmed for next renewal',
    jsonb_build_object('scheduleId', p_schedule_id, 'subscriptionItemId', p_subscription_item_id)
  );
  RETURN jsonb_build_object('status','success','scheduleId', p_schedule_id);
END; $$;

REVOKE ALL ON FUNCTION public.guard_record_price_schedule_v1(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_record_price_schedule_v1(uuid, text, text) TO service_role;

COMMIT;
