-- Telloya / Complete commercial payment confirmation reads.
-- Repository file only. Do not apply to hosted DEV from Cursor. Do not apply to Production.
-- Reuses commercial_payment_evidence and commercial_checkout_preparations.
-- Does not insert evidence, settle invoices, grant entitlements, or open Stripe Checkout.
-- A return URL offer/checkout selector is correlation only and is never payment proof.

BEGIN;

CREATE FUNCTION admin_private.customer_portal_commercial_receipt_selector_v1(p_evidence uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'cm-' || encode(extensions.digest(p_evidence::text, 'sha256'), 'hex');
$$;

CREATE FUNCTION admin_private.customer_portal_commercial_transaction_ref_v1(p_evidence uuid, p_paid_at timestamptz)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'CM-'
    || to_char(timezone('UTC', p_paid_at), 'YY')
    || '-'
    || upper(substr(encode(extensions.digest(p_evidence::text, 'sha256'), 'hex'), 1, 6));
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_commercial_receipt_selector_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_commercial_transaction_ref_v1(uuid, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;

-- Session-scoped confirmation for one owned commercial subscription (offer ref).
-- Optional checkout session id is a soft correlation hint against the durable preparation.
CREATE FUNCTION public.customer_portal_commercial_payment_confirmation_v1(
  p_token_hash text,
  p_selector text,
  p_checkout_session_id text DEFAULT NULL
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
  sub public.commercial_subscriptions;
  acceptance public.commercial_offer_acceptances;
  prep public.commercial_checkout_preparations;
  evidence public.commercial_payment_evidence;
  handover jsonb;
  business_name text;
  checkout_matched boolean := false;
  verified boolean := false;
  setup_eligible boolean := false;
  provider_transaction_ref text := NULL;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_selector IS NULL OR p_selector !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_checkout_session_id IS NOT NULL
    AND p_checkout_session_id !~ '^cs_[A-Za-z0-9][A-Za-z0-9_]{7,248}$'
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  SELECT * INTO sub
  FROM public.commercial_subscriptions
  WHERE public_ref = p_selector;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.business_memberships membership
    WHERE membership.customer_id = customer
      AND membership.business_id = sub.business_id
      AND membership.status = 'verified'
  ) THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  SELECT * INTO acceptance
  FROM public.commercial_offer_acceptances
  WHERE subscription_id = sub.id
    AND customer_id = customer
    AND business_id = sub.business_id;
  IF acceptance.id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  SELECT * INTO prep
  FROM public.commercial_checkout_preparations
  WHERE subscription_id = sub.id
    AND acceptance_id = acceptance.id
    AND customer_id = customer
    AND business_id = sub.business_id;

  IF p_checkout_session_id IS NOT NULL AND prep.id IS NOT NULL THEN
    checkout_matched := prep.checkout_session_id IS NOT DISTINCT FROM p_checkout_session_id;
  ELSIF p_checkout_session_id IS NULL AND prep.checkout_session_id IS NOT NULL THEN
    checkout_matched := true;
  END IF;

  SELECT display_name INTO business_name
  FROM public.businesses
  WHERE id = sub.business_id;

  -- Initial settlement evidence stays authoritative after later renewals.
  SELECT * INTO evidence
  FROM public.commercial_payment_evidence
  WHERE subscription_id = sub.id
    AND amount_minor = acceptance.amount_minor
    AND currency = 'GBP'
  ORDER BY created_at ASC, id ASC
  LIMIT 1;

  verified := sub.state = 'ACTIVE'
    AND sub.amount_minor = acceptance.amount_minor
    AND sub.currency = 'GBP'
    AND evidence.id IS NOT NULL
    AND evidence.period_start IS NOT NULL
    AND evidence.period_end IS NOT NULL
    AND evidence.period_end > evidence.period_start
    AND prep.id IS NOT NULL
    AND prep.acceptance_id = acceptance.id
    AND prep.customer_id = customer
    AND prep.business_id = sub.business_id
    AND prep.amount_minor = acceptance.amount_minor
    AND prep.currency = 'GBP'
    AND prep.cadence = 'MONTH';

  IF verified THEN
    handover := admin_private.commercial_setup_handover_v1(sub.id);
    setup_eligible := handover IS NOT NULL
      AND handover ->> 'financialStatus' = 'verified'
      AND handover ->> 'operationalStatus' = 'not_started';
    SELECT receipt.provider_object_id INTO provider_transaction_ref
    FROM admin_private.stripe_event_receipts receipt
    WHERE receipt.provider_event_id = evidence.provider_event_id
      AND receipt.provider_object_id ~ '^in_[A-Za-z0-9]+$';
    RETURN jsonb_build_object(
      'status', 'verified',
      'offerRef', sub.public_ref,
      'product', CASE acceptance.product_code WHEN 'COMPLETE' THEN 'Complete' ELSE 'Telloya' END,
      'businessName', coalesce(nullif(btrim(business_name), ''), 'Your business'),
      'amountMinor', evidence.amount_minor,
      'currency', evidence.currency,
      'cadence', acceptance.cadence,
      'subscriptionState', sub.state,
      'checkoutMatched', checkout_matched,
      -- evidence.created_at is reconciliation/recording time, not Stripe paid_at.
      'paidAt', evidence.created_at,
      'periodStart', evidence.period_start,
      'periodEnd', evidence.period_end,
      'transactionRef', admin_private.customer_portal_commercial_transaction_ref_v1(evidence.id, evidence.created_at),
      'providerTransactionRef', provider_transaction_ref,
      'receiptSelector', admin_private.customer_portal_commercial_receipt_selector_v1(evidence.id),
      'setupEligible', setup_eligible,
      'paymentScope', 'initial_settlement',
      'message', 'Your subscription payment has been confirmed in your account.'
    );
  END IF;

  IF sub.state IN ('ACCEPTED', 'PAYMENT_PENDING') AND sub.grant_kind = 'BILLABLE' THEN
    RETURN jsonb_build_object(
      'status', 'pending',
      'offerRef', sub.public_ref,
      'product', CASE acceptance.product_code WHEN 'COMPLETE' THEN 'Complete' ELSE 'Telloya' END,
      'businessName', coalesce(nullif(btrim(business_name), ''), 'Your business'),
      'amountMinor', acceptance.amount_minor,
      'currency', acceptance.currency,
      'cadence', acceptance.cadence,
      'subscriptionState', sub.state,
      'checkoutMatched', checkout_matched,
      'checkoutStarted', prep.id IS NOT NULL AND prep.checkout_session_id IS NOT NULL,
      'paidAt', NULL,
      'periodStart', NULL,
      'periodEnd', NULL,
      'transactionRef', NULL,
      'providerTransactionRef', NULL,
      'receiptSelector', NULL,
      'setupEligible', false,
      'paymentScope', NULL,
      'message', 'We''re checking your payment. Your payment is not yet confirmed in your account, and your service hasn''t started. If you completed Checkout, please don''t start another payment while verification is in progress.'
    );
  END IF;

  RETURN jsonb_build_object('status', 'unavailable');
END;
$$;

COMMENT ON FUNCTION public.customer_portal_commercial_payment_confirmation_v1(text, text, text) IS
  'Session-owned commercial payment confirmation. Offer and checkout selectors are correlation only; verified status requires durable commercial_payment_evidence.';

REVOKE ALL ON FUNCTION public.customer_portal_commercial_payment_confirmation_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_payment_confirmation_v1(text, text, text)
  TO service_role;

-- Receipt document for a verified commercial settlement. Selector is opaque.
CREATE FUNCTION public.customer_portal_commercial_receipt_v1(
  p_token_hash text,
  p_selector text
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
  evidence public.commercial_payment_evidence;
  sub public.commercial_subscriptions;
  acceptance public.commercial_offer_acceptances;
  business_name text;
  provider_transaction_ref text := NULL;
  initial_evidence_id uuid;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_selector IS NULL OR p_selector !~ '^cm-[a-f0-9]{64}$' THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT evidence_row.* INTO evidence
  FROM public.commercial_payment_evidence evidence_row
  WHERE admin_private.customer_portal_commercial_receipt_selector_v1(evidence_row.id) = p_selector;
  IF evidence.id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = evidence.subscription_id;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.business_memberships membership
    WHERE membership.customer_id = customer
      AND membership.business_id = sub.business_id
      AND membership.status = 'verified'
  ) THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO acceptance
  FROM public.commercial_offer_acceptances
  WHERE subscription_id = sub.id
    AND customer_id = customer
    AND business_id = sub.business_id;
  IF acceptance.id IS NULL
    OR acceptance.amount_minor IS DISTINCT FROM evidence.amount_minor
    OR sub.state IS DISTINCT FROM 'ACTIVE'
  THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  -- Receipt remains the initial settlement document after later renewals.
  SELECT evidence_row.id INTO initial_evidence_id
  FROM public.commercial_payment_evidence evidence_row
  WHERE evidence_row.subscription_id = sub.id
    AND evidence_row.amount_minor = acceptance.amount_minor
    AND evidence_row.currency = 'GBP'
  ORDER BY evidence_row.created_at ASC, evidence_row.id ASC
  LIMIT 1;
  IF initial_evidence_id IS DISTINCT FROM evidence.id THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT display_name INTO business_name FROM public.businesses WHERE id = sub.business_id;

  SELECT receipt.provider_object_id INTO provider_transaction_ref
  FROM admin_private.stripe_event_receipts receipt
  WHERE receipt.provider_event_id = evidence.provider_event_id
    AND receipt.provider_object_id ~ '^in_[A-Za-z0-9]+$';

  RETURN jsonb_build_object(
    'status', 'ready',
    'selector', p_selector,
    'transactionRef', admin_private.customer_portal_commercial_transaction_ref_v1(evidence.id, evidence.created_at),
    'providerTransactionRef', provider_transaction_ref,
    'offerRef', sub.public_ref,
    'product', CASE acceptance.product_code WHEN 'COMPLETE' THEN 'Complete' ELSE 'Telloya' END,
    'businessName', coalesce(nullif(btrim(business_name), ''), 'Your business'),
    'amountMinor', evidence.amount_minor,
    'currency', evidence.currency,
    'cadence', acceptance.cadence,
    'taxBehaviour', acceptance.tax_behaviour,
    'taxAmountMinor', acceptance.tax_amount_minor,
    -- evidence.created_at is reconciliation/recording time, not Stripe paid_at.
    'paidAt', evidence.created_at,
    'periodStart', evidence.period_start,
    'periodEnd', evidence.period_end,
    'paymentScope', 'initial_settlement'
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text) IS
  'Session-owned commercial receipt for a verified settlement. Never exposes Stripe event or Checkout identifiers.';

REVOKE ALL ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text)
  TO service_role;

-- Timeline: after Checkout starts, PAYMENT_PENDING is "checking", not "awaiting your payment".
DROP FUNCTION IF EXISTS admin_private.customer_portal_onboarding_projection_v1(
  text, text, boolean, integer, boolean, text, boolean, text, boolean
);

CREATE FUNCTION admin_private.customer_portal_onboarding_projection_v1(
  p_request_state text,
  p_membership text,
  p_email_verified boolean,
  p_location_count integer,
  p_mark_ready boolean,
  p_subscription_state text,
  p_payment_recorded boolean,
  p_checkout_started boolean,
  p_provision_state text,
  p_provision_ready boolean
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  stage text;
  label text;
  waiting text := 'us';
  action_needed boolean := false;
  next_step text;
  completed jsonb := jsonb_build_array('Request received');
  reveal boolean := false;
BEGIN
  IF p_request_state IN ('DECLINED', 'CLOSED') THEN
    RETURN jsonb_build_object(
      'stage', CASE WHEN p_request_state = 'DECLINED' THEN 'declined' ELSE 'closed' END,
      'statusLabel', 'Request closed',
      'waitingFor', 'us',
      'customerActionRequired', false,
      'nextStep', 'This request is closed.',
      'completed', completed,
      'revealBusiness', p_membership = 'verified'
    );
  END IF;

  IF p_membership = 'revoked' THEN
    IF p_request_state IS DISTINCT FROM 'RECEIVED' THEN
      completed := completed || jsonb_build_array('Under review');
    END IF;
    RETURN jsonb_build_object(
      'stage', 'under_review',
      'statusLabel', 'Request in progress',
      'waitingFor', 'us',
      'customerActionRequired', false,
      'nextStep', 'We are reviewing this request.',
      'completed', completed,
      'revealBusiness', false
    );
  END IF;

  IF p_membership = 'pending' THEN
    IF p_request_state IS DISTINCT FROM 'RECEIVED' THEN
      completed := completed || jsonb_build_array('Under review');
    END IF;
    RETURN jsonb_build_object(
      'stage', 'verification',
      'statusLabel', 'Awaiting verification',
      'waitingFor', 'us',
      'customerActionRequired', false,
      'nextStep', 'We are checking that you can act for this business.',
      'completed', completed,
      'revealBusiness', false
    );
  END IF;

  reveal := p_membership = 'verified';
  IF p_request_state IS DISTINCT FROM 'RECEIVED' THEN
    completed := completed || jsonb_build_array('Under review');
  END IF;
  IF p_email_verified THEN
    completed := completed || jsonb_build_array('Email checked');
  END IF;
  IF reveal THEN
    completed := completed || jsonb_build_array('Business authority checked');
    IF coalesce(p_location_count, 0) > 0 THEN
      completed := completed || jsonb_build_array('Locations selected');
    END IF;
  END IF;

  IF p_subscription_state IN (
    'OFFERED', 'ACCEPTED', 'PAYMENT_PENDING',
    'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END'
  ) THEN
    completed := completed || jsonb_build_array('Offer recorded');
  END IF;

  IF p_provision_ready THEN
    stage := 'ready';
    label := 'Ready for use';
    next_step := 'The service is ready to use.';
    completed := completed || jsonb_build_array('Service setup recorded', 'Ready for use');
  ELSIF p_request_state IN ('PROVISIONING', 'READY')
    OR (p_provision_state IS NOT NULL AND p_provision_state <> 'ENDED')
    OR p_subscription_state IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END')
  THEN
    stage := 'service_setup';
    label := 'Service setup';
    IF p_provision_state IN (
      'PROFILE_REQUIRED', 'AGENT_REQUIRED', 'NUMBER_REQUIRED',
      'FORWARDING_REQUIRED', 'TEST_REQUIRED', 'AWAITING_CONFIRMATION',
      'READY_FOR_PROVIDER_VERIFICATION', 'SUSPENDED'
    ) THEN
      completed := completed || jsonb_build_array('Service setup recorded');
    END IF;
    IF p_provision_state = 'AWAITING_CONFIRMATION' THEN
      waiting := 'you';
      action_needed := true;
      next_step := 'We need you to confirm this setup.';
    ELSIF p_subscription_state = 'ACTIVE' AND p_provision_state IS NULL THEN
      next_step := 'Payment is recorded. Service setup has not started.';
      completed := completed || jsonb_build_array('Payment recorded', 'Offer accepted');
      label := 'Setup pending';
    ELSE
      next_step := 'We are setting up the service.';
      IF p_subscription_state = 'ACTIVE' THEN
        completed := completed || jsonb_build_array('Payment recorded', 'Offer accepted');
      END IF;
    END IF;
  ELSIF p_request_state = 'AWAITING_PAYMENT' OR p_subscription_state = 'PAYMENT_PENDING' THEN
    stage := 'awaiting_customer';
    completed := completed || jsonb_build_array('Offer accepted');
    IF p_payment_recorded THEN
      label := 'Payment recorded';
      completed := completed || jsonb_build_array('Payment recorded');
      next_step := 'A payment has been recorded. We are checking it.';
    ELSIF p_checkout_started THEN
      label := 'Checking your payment';
      next_step := 'We''re checking your payment. Don''t start another payment while verification is in progress. Your service has not started.';
    ELSE
      label := 'Awaiting your payment';
      waiting := 'you';
      action_needed := true;
      next_step := 'A payment step has been recorded. There is no payment button on this page.';
    END IF;
  ELSIF p_subscription_state = 'ACCEPTED' THEN
    stage := 'awaiting_customer';
    label := 'Acceptance recorded';
    next_step := 'Your acceptance is recorded. We will confirm the next step.';
    completed := completed || jsonb_build_array('Acceptance recorded', 'Offer accepted');
  ELSIF p_subscription_state = 'OFFERED' THEN
    stage := 'offer_preparation';
    label := 'Offer prepared';
    next_step := 'An offer has been prepared. There is nothing to accept or pay on this page.';
  ELSIF p_request_state = 'OFFERED' THEN
    stage := 'offer_preparation';
    label := 'Offer being prepared';
    next_step := 'We are preparing the offer. There is nothing to accept or pay yet.';
  ELSIF reveal AND p_email_verified AND p_mark_ready AND coalesce(p_location_count, 0) > 0 AND p_request_state = 'IN_REVIEW' THEN
    stage := 'offer_preparation';
    label := 'Offer being prepared';
    next_step := 'We are preparing the offer. There is nothing to accept or pay yet.';
  ELSIF p_request_state = 'MAILBOX_REQUIRED' AND NOT p_email_verified THEN
    stage := 'verification';
    label := 'Awaiting verification';
    waiting := 'you';
    action_needed := true;
      next_step := 'Confirm the email address on this request. Signing in does not complete that check.';
  ELSIF p_request_state = 'IN_REVIEW' THEN
    stage := 'under_review';
    label := 'Request in progress';
    next_step := 'We are reviewing this request.';
  ELSIF p_request_state = 'RECEIVED' THEN
    stage := 'received';
    label := 'Request received';
    next_step := 'We have received this request and will review it.';
  ELSE
    stage := 'under_review';
    label := 'Request in progress';
    next_step := 'We are reviewing this request.';
  END IF;

  RETURN jsonb_build_object(
    'stage', stage,
    'statusLabel', label,
    'waitingFor', waiting,
    'customerActionRequired', action_needed,
    'nextStep', next_step,
    'completed', completed,
    'revealBusiness', reveal
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_onboarding_projection_v1(
  text, text, boolean, integer, boolean, text, boolean, boolean, text, boolean
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_onboarding_status_v1(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  req record;
  membership text;
  email_verified boolean;
  location_count integer;
  mark_ready boolean;
  subscription_state text;
  payment_recorded boolean;
  checkout_started boolean;
  provision_state text;
  provision_ready boolean;
  projected jsonb;
  business_name text;
  location_names jsonb;
  offer_ref text;
  offer_state text;
  items jsonb := '[]'::jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF customer IS NULL THEN
    RETURN NULL;
  END IF;

  FOR req IN
    SELECT id, product_code, state, business_id, commercial_subscription_id, created_at, updated_at
    FROM public.onboarding_requests
    WHERE customer_id = customer
      AND product_code IN ('TELLOYA', 'COMPLETE')
    ORDER BY created_at ASC, id ASC
  LOOP
    membership := NULL;
    location_count := 0;
    mark_ready := false;
    subscription_state := NULL;
    payment_recorded := false;
    checkout_started := false;
    provision_state := NULL;
    provision_ready := false;
    business_name := NULL;
    location_names := NULL;
    offer_ref := NULL;
    offer_state := NULL;

    IF req.business_id IS NOT NULL THEN
      SELECT status INTO membership
      FROM public.business_memberships
      WHERE customer_id = customer
        AND business_id = req.business_id;
    END IF;

    email_verified := admin_private.contact_verified_v1(customer, 'email');

    IF membership = 'verified' THEN
      SELECT count(*)::integer INTO location_count
      FROM admin_private.onboarding_request_locations
      WHERE onboarding_request_id = req.id;

      mark_ready := EXISTS (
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
      );

      IF req.commercial_subscription_id IS NOT NULL THEN
        SELECT state INTO subscription_state
        FROM public.commercial_subscriptions
        WHERE id = req.commercial_subscription_id
          AND customer_id = customer
          AND business_id = req.business_id;
        IF subscription_state IS NOT NULL THEN
          payment_recorded := EXISTS (
            SELECT 1
            FROM public.commercial_payment_evidence AS evidence
            WHERE evidence.subscription_id = req.commercial_subscription_id
          );
          checkout_started := EXISTS (
            SELECT 1
            FROM public.commercial_checkout_preparations AS preparation
            WHERE preparation.subscription_id = req.commercial_subscription_id
              AND preparation.customer_id = customer
              AND preparation.business_id = req.business_id
              AND preparation.checkout_session_id IS NOT NULL
          );
        END IF;
      END IF;

      IF subscription_state IS NOT NULL THEN
        WITH selected AS (
          SELECT location_id
          FROM admin_private.onboarding_request_locations
          WHERE onboarding_request_id = req.id
        ),
        matched AS (
          SELECT
            selected.location_id,
            provision.state,
            provision.updated_at,
            (
              entitlement.state = 'ELIGIBLE'
              AND provision.state = 'LIVE'
              AND provision.live_at IS NOT NULL
              AND provision.profile_ready_at IS NOT NULL
              AND provision.agent_configured_at IS NOT NULL
              AND provision.number_allocated_at IS NOT NULL
              AND provision.forwarding_instructed_at IS NOT NULL
              AND provision.customer_confirmed_at IS NOT NULL
              AND provision.provider_binding_ref IS NOT NULL
              AND btrim(provision.provider_binding_ref) <> ''
              AND provision.provider_test_outcome = 'PASSED'
              AND provision.provider_test_call_ref IS NOT NULL
              AND btrim(provision.provider_test_call_ref) <> ''
              AND provision.agent_test_passed_at IS NOT NULL
            ) AS location_ready
          FROM selected
          JOIN public.product_entitlements AS entitlement
            ON entitlement.location_id = selected.location_id
           AND entitlement.business_id = req.business_id
           AND entitlement.commercial_subscription_id = req.commercial_subscription_id
           AND entitlement.component_code = 'TELLOYA'
           AND entitlement.state IN ('PENDING', 'ELIGIBLE')
          JOIN public.service_provisions AS provision
            ON provision.entitlement_id = entitlement.id
           AND provision.business_id = entitlement.business_id
           AND provision.location_id = entitlement.location_id
          JOIN public.commercial_subscriptions AS subscription
            ON subscription.id = req.commercial_subscription_id
           AND subscription.id = entitlement.commercial_subscription_id
           AND subscription.customer_id = customer
           AND subscription.business_id = req.business_id
        )
        SELECT
          CASE
            WHEN (SELECT count(*) FROM selected) = 0 THEN NULL
            WHEN (SELECT count(*) FROM matched) = 0 THEN NULL
            WHEN (SELECT count(*) FROM matched) < (SELECT count(*) FROM selected) THEN 'NOT_STARTED'
            ELSE (
              SELECT matched.state
              FROM matched
              ORDER BY
                CASE
                  WHEN matched.state = 'LIVE' THEN 0
                  WHEN matched.state = 'ENDED' THEN 2
                  ELSE 1
                END,
                matched.updated_at DESC
              LIMIT 1
            )
          END,
          (
            (SELECT count(*) FROM selected) > 0
            AND (SELECT count(*) FROM matched WHERE matched.location_ready) = (SELECT count(*) FROM selected)
          )
        INTO provision_state, provision_ready;
      END IF;

      SELECT display_name INTO business_name
      FROM public.businesses
      WHERE id = req.business_id;

      SELECT coalesce(jsonb_agg(picked.location_name ORDER BY picked.location_name, picked.id), '[]'::jsonb)
      INTO location_names
      FROM (
        SELECT location.id, location.location_name
        FROM admin_private.onboarding_request_locations AS selected
        JOIN public.locations AS location
          ON location.id = selected.location_id
         AND location.business_id = req.business_id
        WHERE selected.onboarding_request_id = req.id
          AND location.location_name IS NOT NULL
          AND btrim(location.location_name) <> ''
      ) AS picked;
    END IF;

    projected := admin_private.customer_portal_onboarding_projection_v1(
      req.state,
      membership,
      email_verified,
      location_count,
      mark_ready,
      subscription_state,
      payment_recorded,
      checkout_started,
      provision_state,
      coalesce(provision_ready, false)
    );

    IF membership = 'verified' AND req.commercial_subscription_id IS NOT NULL AND subscription_state = 'OFFERED' THEN
      SELECT subscription.public_ref INTO offer_ref
      FROM public.commercial_subscriptions AS subscription
      JOIN public.plan_versions AS plan ON plan.id = subscription.plan_version_id
      JOIN public.commercial_agreement_versions AS agreement
        ON agreement.product_code = plan.product_code
       AND agreement.version_ref = plan.terms_ref
       AND agreement.status = 'APPROVED'
      JOIN public.commercial_plan_conditions AS conditions
        ON conditions.plan_version_id = plan.id
       AND conditions.status = 'APPROVED'
      WHERE subscription.id = req.commercial_subscription_id
        AND subscription.customer_id = customer
        AND subscription.business_id = req.business_id
        AND subscription.state = 'OFFERED'
        AND subscription.grant_kind = 'BILLABLE'
        AND plan.status = 'APPROVED'
        AND plan.product_code = req.product_code
        AND plan.amount_minor IS NOT DISTINCT FROM subscription.amount_minor
        AND plan.tax_behaviour IS NOT DISTINCT FROM subscription.tax_behaviour
        AND plan.billing_cadence = subscription.cadence_snapshot
        AND plan.terms_ref = subscription.terms_ref
        AND plan.currency = subscription.currency
        AND plan.effective_from <= pg_catalog.now()
        AND (plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now())
        AND conditions.base_amount_minor + coalesce((
          SELECT sum(item.quantity) * conditions.guard_unit_amount_minor
          FROM public.commercial_subscription_items AS item
          WHERE item.subscription_id = subscription.id
            AND item.component_code = 'GUARD'
        ), 0) = subscription.amount_minor
        AND (
          conditions.guard_unit_amount_minor IS NOT NULL
          OR NOT EXISTS (
            SELECT 1
            FROM public.commercial_subscription_items AS item
            WHERE item.subscription_id = subscription.id
              AND item.component_code = 'GUARD'
          )
        );
      IF offer_ref IS NOT NULL THEN
        offer_state := 'eligible';
        projected := jsonb_set(projected, '{customerActionRequired}', 'true'::jsonb);
        projected := jsonb_set(projected, '{waitingFor}', '"you"'::jsonb);
        projected := jsonb_set(projected, '{nextStep}', '"Review the offer. Accepting it is a separate step. It does not take a payment or start the service."'::jsonb);
      END IF;
    ELSIF membership = 'verified' AND subscription_state = 'ACCEPTED' AND projected ->> 'statusLabel' = 'Acceptance recorded' THEN
      SELECT subscription.public_ref INTO offer_ref
      FROM public.commercial_subscriptions AS subscription
      WHERE subscription.id = req.commercial_subscription_id
        AND subscription.customer_id = customer
        AND subscription.business_id = req.business_id
        AND EXISTS (
          SELECT 1 FROM public.commercial_offer_acceptances AS acceptance
          WHERE acceptance.subscription_id = subscription.id
            AND acceptance.customer_id = customer
        );
      IF offer_ref IS NOT NULL THEN
        offer_state := 'accepted';
        projected := jsonb_set(projected, '{statusLabel}', '"Offer accepted"'::jsonb);
        projected := jsonb_set(projected, '{nextStep}', '"Your offer is accepted. Payment and service setup follow separately. Nothing has been paid and the service has not started."'::jsonb);
        projected := jsonb_set(projected, '{completed}', (
          SELECT coalesce(jsonb_agg(to_jsonb(CASE WHEN item = 'Acceptance recorded' THEN 'Offer accepted' ELSE item END) ORDER BY ord), '[]'::jsonb)
          FROM jsonb_array_elements_text(projected -> 'completed') WITH ORDINALITY AS done(item, ord)
        ));
      END IF;
    ELSIF membership = 'verified'
      AND req.commercial_subscription_id IS NOT NULL
      AND subscription_state IN ('ACCEPTED', 'PAYMENT_PENDING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END')
    THEN
      SELECT subscription.public_ref INTO offer_ref
      FROM public.commercial_subscriptions AS subscription
      WHERE subscription.id = req.commercial_subscription_id
        AND subscription.customer_id = customer
        AND subscription.business_id = req.business_id
        AND EXISTS (
          SELECT 1 FROM public.commercial_offer_acceptances AS acceptance
          WHERE acceptance.subscription_id = subscription.id
            AND acceptance.customer_id = customer
        );
      IF offer_ref IS NOT NULL THEN
        offer_state := 'accepted';
      END IF;
    END IF;

    items := items || jsonb_build_array(jsonb_build_object(
      'product', CASE req.product_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Complete' END,
      'stage', projected ->> 'stage',
      'statusLabel', projected ->> 'statusLabel',
      'waitingFor', projected ->> 'waitingFor',
      'customerActionRequired', projected -> 'customerActionRequired',
      'businessName', CASE WHEN coalesce((projected ->> 'revealBusiness')::boolean, false) THEN business_name ELSE NULL END,
      'locations', CASE WHEN coalesce((projected ->> 'revealBusiness')::boolean, false) THEN coalesce(location_names, '[]'::jsonb) ELSE NULL END,
      'completed', projected -> 'completed',
      'nextStep', projected ->> 'nextStep',
      'receivedAt', req.created_at,
      'updatedAt', req.updated_at,
      'offerRef', offer_ref,
      'offerState', offer_state
    ));
  END LOOP;

  RETURN jsonb_build_object('requests', items);
END;
$$;

-- Preserve the setup-handover products wrapper and patch Checkout-started pending rows.
CREATE OR REPLACE FUNCTION public.customer_portal_products_v1(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  base jsonb;
  sess jsonb;
  customer uuid;
  paid record;
  checking record;
  businesses jsonb;
  rebuilt jsonb;
  entry jsonb;
  found boolean;
  telloya_pending jsonb;
  guard_pending jsonb;
  telloya_locations jsonb;
  guard_locations jsonb;
BEGIN
  base := admin_private.customer_portal_products_v1(p_token_hash);
  IF base IS NOT NULL
    AND coalesce(base #>> '{reads,telloya}', '') = 'ok'
  THEN
    sess := admin_private.customer_portal_session_v1(p_token_hash);
  END IF;
  IF sess IS NOT NULL THEN
    customer := (sess ->> 'customerId')::uuid;
    businesses := coalesce(base -> 'businesses', '[]'::jsonb);

    FOR checking IN
      SELECT
        business.id AS business_id,
        business.display_name AS business_name
      FROM public.commercial_subscriptions subscription
      JOIN public.commercial_checkout_preparations preparation
        ON preparation.subscription_id = subscription.id
       AND preparation.checkout_session_id IS NOT NULL
      JOIN public.businesses business ON business.id = subscription.business_id
      JOIN public.business_memberships membership
        ON membership.business_id = subscription.business_id
       AND membership.customer_id = customer
       AND membership.status = 'verified'
      JOIN public.commercial_subscription_items item
        ON item.subscription_id = subscription.id
       AND item.component_code = 'TELLOYA'
      WHERE subscription.state = 'PAYMENT_PENDING'
        AND subscription.grant_kind = 'BILLABLE'
        AND subscription.customer_id = customer
        AND NOT EXISTS (
          SELECT 1 FROM public.commercial_payment_evidence evidence
          WHERE evidence.subscription_id = subscription.id
        )
      ORDER BY business.id
    LOOP
      telloya_pending := jsonb_build_object(
        'status', 'pending',
        'locations', jsonb_build_array(jsonb_build_object(
          'locationName', 'Selected location',
          'status', 'pending',
          'nextStep', 'We''re checking your payment. Don''t start another payment while verification is in progress.'
        ))
      );
      found := false;
      rebuilt := '[]'::jsonb;
      FOR entry IN SELECT value FROM jsonb_array_elements(businesses) AS listed(value)
      LOOP
        IF entry ->> 'businessId' = checking.business_id::text THEN
          found := true;
          IF coalesce(entry #>> '{telloya,status}', '') IN ('not_subscribed', 'pending') THEN
            entry := jsonb_set(entry, '{telloya}', telloya_pending, true);
          END IF;
        END IF;
        rebuilt := rebuilt || jsonb_build_array(entry);
      END LOOP;
      IF NOT found THEN
        rebuilt := rebuilt || jsonb_build_array(jsonb_build_object(
          'businessId', checking.business_id,
          'businessName', checking.business_name,
          'telloya', telloya_pending,
          'guard', jsonb_build_object('status', 'not_subscribed', 'locations', '[]'::jsonb)
        ));
      END IF;
      businesses := rebuilt;
    END LOOP;

    FOR paid IN
      SELECT
        business.id AS business_id,
        business.display_name AS business_name,
        preparation.guard_quantity AS guard_quantity,
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'locationName', COALESCE(NULLIF(btrim(location.location_name), ''), 'Selected location'),
            'status', 'pending',
            'nextStep', 'Payment received. Your AI receptionist setup has not started.'
          ) ORDER BY location.id)
          FROM public.onboarding_requests request
          JOIN admin_private.onboarding_request_locations selected
            ON selected.onboarding_request_id = request.id
          JOIN public.locations location ON location.id = selected.location_id
          WHERE request.commercial_subscription_id = subscription.id
            AND request.business_id = business.id
            AND request.customer_id = customer
        ), '[]'::jsonb) AS telloya_locations,
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'locationName', COALESCE(NULLIF(btrim(location.location_name), ''), 'Selected location'),
            'status', 'pending',
            'monitoringRecorded', false,
            'allocation', CASE allocation.state WHEN 'PREVIEW' THEN 'preview' WHEN 'RESERVED' THEN 'reserved' ELSE NULL END,
            'nextStep', 'Included in your package. Monitoring setup is pending.'
          ) ORDER BY location.id)
          FROM public.bundle_guard_allocations allocation
          JOIN public.locations location
            ON location.id = allocation.location_id
           AND location.business_id = allocation.business_id
          WHERE allocation.subscription_id = subscription.id
            AND allocation.customer_id = customer
            AND allocation.business_id = business.id
            AND allocation.component_code = 'GUARD'
            AND allocation.state IN ('RESERVED', 'PREVIEW')
        ), '[]'::jsonb) AS guard_locations
      FROM public.commercial_subscriptions subscription
      JOIN public.commercial_checkout_preparations preparation
        ON preparation.subscription_id = subscription.id
      JOIN public.businesses business ON business.id = subscription.business_id
      JOIN public.business_memberships membership
        ON membership.business_id = subscription.business_id
       AND membership.customer_id = customer
       AND membership.status = 'verified'
      JOIN public.commercial_subscription_items item
        ON item.subscription_id = subscription.id
       AND item.component_code = 'TELLOYA'
      WHERE subscription.state = 'ACTIVE'
        AND subscription.grant_kind = 'BILLABLE'
        AND subscription.customer_id = customer
        AND EXISTS (
          SELECT 1 FROM public.commercial_payment_evidence evidence
          WHERE evidence.subscription_id = subscription.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.product_entitlements entitlement
          WHERE entitlement.commercial_subscription_id = subscription.id
            AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        )
      ORDER BY business.id
    LOOP
      telloya_locations := paid.telloya_locations;
      IF jsonb_array_length(telloya_locations) = 0 THEN
        telloya_locations := jsonb_build_array(jsonb_build_object(
          'locationName', 'Selected location',
          'status', 'pending',
          'nextStep', 'Payment received. Your AI receptionist setup has not started.'
        ));
      END IF;
      telloya_pending := jsonb_build_object('status', 'pending', 'locations', telloya_locations);
      guard_locations := paid.guard_locations;
      guard_pending := CASE
        WHEN paid.guard_quantity > 0 THEN jsonb_build_object(
          'status', 'pending',
          'includedQuantity', paid.guard_quantity,
          'assignment', CASE
            WHEN jsonb_array_length(guard_locations) = 0 THEN 'pending_confirmation'
            ELSE 'recorded'
          END,
          'locations', guard_locations
        )
        ELSE NULL
      END;
      found := false;
      rebuilt := '[]'::jsonb;
      FOR entry IN SELECT value FROM jsonb_array_elements(businesses) AS listed(value)
      LOOP
        IF entry ->> 'businessId' = paid.business_id::text THEN
          found := true;
          IF coalesce(entry #>> '{telloya,status}', '') IN ('not_subscribed', 'pending')
            AND NOT EXISTS (
              SELECT 1
              FROM jsonb_array_elements(coalesce(entry #> '{telloya,locations}', '[]'::jsonb)) AS loc(value)
              WHERE loc.value ->> 'status' IN ('active', 'ready_for_provider')
            )
          THEN
            entry := jsonb_set(entry, '{telloya}', telloya_pending, true);
          END IF;
          IF guard_pending IS NOT NULL
            AND coalesce(entry #>> '{guard,status}', '') IN ('not_subscribed', 'pending')
            AND jsonb_array_length(coalesce(entry #> '{guard,locations}', '[]'::jsonb)) = 0
          THEN
            entry := jsonb_set(entry, '{guard}', guard_pending, true);
          END IF;
        END IF;
        rebuilt := rebuilt || jsonb_build_array(entry);
      END LOOP;
      IF NOT found THEN
        rebuilt := rebuilt || jsonb_build_array(jsonb_build_object(
          'businessId', paid.business_id,
          'businessName', paid.business_name,
          'telloya', telloya_pending,
          'guard', COALESCE(guard_pending, jsonb_build_object('status', 'not_subscribed', 'locations', '[]'::jsonb))
        ));
      END IF;
      businesses := rebuilt;
    END LOOP;
    base := jsonb_set(base, '{businesses}', businesses, true);
  END IF;
  IF base IS NOT NULL AND jsonb_typeof(base -> 'businesses') = 'array' THEN
    SELECT COALESCE(jsonb_agg(listed.entry - 'businessId' ORDER BY listed.ordinality), '[]'::jsonb)
    INTO businesses
    FROM jsonb_array_elements(base -> 'businesses') WITH ORDINALITY AS listed(entry, ordinality);
    base := jsonb_set(base, '{businesses}', businesses, true);
  END IF;
  RETURN base;
END;
$$;

COMMENT ON FUNCTION public.customer_portal_products_v1(text) IS
  'Read-only Customer Portal products projection. Checkout-started PAYMENT_PENDING shows payment checking. Verified payment stays pending until setup exists. Guard locations come only from an open allocation.';

REVOKE ALL ON FUNCTION public.customer_portal_products_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_products_v1(text) TO service_role;

COMMIT;
