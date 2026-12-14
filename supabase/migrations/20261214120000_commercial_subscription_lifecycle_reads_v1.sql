-- Commercial subscription lifecycle reads and stale-failure guard.
-- Source-only. Function change only. containsDataChange false.
-- Do not edit or replay applied migrations. Do not apply from Cursor.
-- Do not apply to DEV or Production until the owner approves this file.
--
-- Replaces the customer receipt reads so a verified renewal is listed and
-- downloadable, and so history remains visible after payment failure,
-- a confirmed period-end cancellation, or a terminal end. Adds a session-owned
-- billing posture read and an Admin exception read. A late payment failure
-- whose period already has payment evidence does not rewind that paid state.
-- This file does not call Stripe, send mail, change a price, or activate voice.

CREATE OR REPLACE FUNCTION public.customer_portal_commercial_receipt_v1(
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
  bill_to_email text := NULL;
  provider_transaction_ref text := NULL;
  initial_evidence_id uuid;
  payment_scope text;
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
    OR evidence.currency IS DISTINCT FROM 'GBP'
    OR sub.state NOT IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END', 'CANCELED', 'ENDED')
  THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT evidence_row.id INTO initial_evidence_id
  FROM public.commercial_payment_evidence evidence_row
  WHERE evidence_row.subscription_id = sub.id
    AND evidence_row.amount_minor = acceptance.amount_minor
    AND evidence_row.currency = 'GBP'
  ORDER BY evidence_row.created_at ASC, evidence_row.id ASC
  LIMIT 1;
  payment_scope := CASE
    WHEN initial_evidence_id IS NOT DISTINCT FROM evidence.id THEN 'initial_settlement'
    ELSE 'renewal_settlement'
  END;

  SELECT display_name INTO business_name FROM public.businesses WHERE id = sub.business_id;
  SELECT nullif(btrim(customers.email), '') INTO bill_to_email
  FROM public.customers customers
  WHERE customers.id = customer;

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
    'planTier', acceptance.plan_tier,
    'businessName', coalesce(nullif(btrim(business_name), ''), 'Your business'),
    'billToEmail', bill_to_email,
    'amountMinor', evidence.amount_minor,
    'currency', evidence.currency,
    'cadence', acceptance.cadence,
    'taxBehaviour', acceptance.tax_behaviour,
    'taxAmountMinor', acceptance.tax_amount_minor,
    'paidAt', evidence.created_at,
    'periodStart', evidence.period_start,
    'periodEnd', evidence.period_end,
    'paymentScope', payment_scope
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text) IS
  'Session-owned commercial receipt for a verified initial settlement or renewal. The amount is the accepted agreement amount. Never exposes Stripe event or Checkout identifiers.';

CREATE OR REPLACE FUNCTION public.customer_portal_commercial_receipts_v1(
  p_token_hash text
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
  v_rows jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;

  SELECT coalesce(jsonb_agg(row_value ORDER BY recorded_at DESC, transaction_ref DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'selector', admin_private.customer_portal_commercial_receipt_selector_v1(evidence.id),
      'transactionRef', admin_private.customer_portal_commercial_transaction_ref_v1(evidence.id, evidence.created_at),
      'product', CASE acceptance.product_code WHEN 'COMPLETE' THEN 'Complete' ELSE 'Telloya' END,
      'planTier', acceptance.plan_tier,
      'amountMinor', evidence.amount_minor,
      'currency', evidence.currency,
      'paidAt', evidence.created_at,
      'recordedAt', evidence.created_at,
      'businessName', coalesce(nullif(btrim(business.display_name), ''), 'Your business')
    ) AS row_value,
    evidence.created_at AS recorded_at,
    admin_private.customer_portal_commercial_transaction_ref_v1(evidence.id, evidence.created_at) AS transaction_ref
    FROM public.commercial_payment_evidence evidence
    JOIN public.commercial_subscriptions sub ON sub.id = evidence.subscription_id
    JOIN public.commercial_offer_acceptances acceptance
      ON acceptance.subscription_id = sub.id
     AND acceptance.customer_id = customer
     AND acceptance.business_id = sub.business_id
    JOIN public.businesses business ON business.id = sub.business_id
    WHERE sub.customer_id = customer
      AND sub.state IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END', 'CANCELED', 'ENDED')
      AND acceptance.amount_minor IS NOT DISTINCT FROM evidence.amount_minor
      AND evidence.currency = 'GBP'
      AND EXISTS (
        SELECT 1 FROM public.business_memberships membership
        WHERE membership.customer_id = customer
          AND membership.business_id = sub.business_id
          AND membership.status = 'verified'
      )
  ) listed;

  RETURN jsonb_build_object('receipts', v_rows);
END;
$$;

COMMENT ON FUNCTION public.customer_portal_commercial_receipts_v1(text) IS
  'Session-owned commercial receipt history, including verified renewals. paidAt is reconciliation time. Hidden once the amount no longer matches the accepted agreement.';

CREATE OR REPLACE FUNCTION public.customer_portal_commercial_billing_v1(
  p_token_hash text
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
  v_rows jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;

  SELECT coalesce(jsonb_agg(row_value ORDER BY offer_ref), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'offerRef', sub.public_ref,
      'product', CASE acceptance.product_code WHEN 'COMPLETE' THEN 'Complete' ELSE 'Telloya' END,
      'planTier', acceptance.plan_tier,
      'businessName', coalesce(nullif(btrim(business.display_name), ''), 'Your business'),
      'amountMinor', sub.amount_minor,
      'currency', sub.currency,
      'cadence', sub.cadence_snapshot,
      'state', sub.state,
      'requestedCancelAtPeriodEnd', sub.requested_cancel_at_period_end,
      'cancelAtPeriodEnd', sub.cancel_at_period_end,
      'periodStart', sub.current_period_start,
      'periodEnd', sub.current_period_end
    ) AS row_value,
    sub.public_ref AS offer_ref
    FROM public.commercial_subscriptions sub
    JOIN public.commercial_offer_acceptances acceptance
      ON acceptance.subscription_id = sub.id
     AND acceptance.customer_id = customer
     AND acceptance.business_id = sub.business_id
    JOIN public.businesses business ON business.id = sub.business_id
    WHERE sub.customer_id = customer
      AND sub.currency = 'GBP'
      AND sub.amount_minor IS NOT DISTINCT FROM acceptance.amount_minor
      AND sub.state IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END', 'CANCELED', 'ENDED')
      AND EXISTS (
        SELECT 1 FROM public.business_memberships membership
        WHERE membership.customer_id = customer
          AND membership.business_id = sub.business_id
          AND membership.status = 'verified'
      )
  ) listed;

  RETURN jsonb_build_object('subscriptions', v_rows);
END;
$$;

COMMENT ON FUNCTION public.customer_portal_commercial_billing_v1(text) IS
  'Session-owned commercial billing posture. Amount and period come from the subscription row. No Stripe identifiers. A requested cancellation is not a provider-confirmed end.';

REVOKE ALL ON FUNCTION public.customer_portal_commercial_billing_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_billing_v1(text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_billing_exceptions_v1(
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
  dead_letters integer;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO dead_letters
  FROM admin_private.jobs job
  WHERE job.status = 'DEAD_LETTER'
    AND job.job_type = 'PROCESS_STRIPE_EVENT';

  SELECT coalesce(jsonb_agg(row_value ORDER BY sort_key), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'kind', 'payment_needs_attention',
      'offerRef', sub.public_ref,
      'businessName', coalesce(nullif(btrim(business.display_name), ''), 'Business'),
      'state', sub.state,
      'amountMinor', sub.amount_minor,
      'currency', sub.currency,
      'periodEnd', sub.current_period_end,
      'requestedCancelAtPeriodEnd', sub.requested_cancel_at_period_end,
      'cancelAtPeriodEnd', sub.cancel_at_period_end,
      'locationName', NULL,
      'deadLetterCount', NULL
    ) AS row_value,
    sub.public_ref || ':payment' AS sort_key
    FROM public.commercial_subscriptions sub
    JOIN public.businesses business ON business.id = sub.business_id
    WHERE sub.state = 'PAST_DUE'

    UNION ALL

    SELECT jsonb_build_object(
      'kind', 'cancellation_requested',
      'offerRef', sub.public_ref,
      'businessName', coalesce(nullif(btrim(business.display_name), ''), 'Business'),
      'state', sub.state,
      'amountMinor', sub.amount_minor,
      'currency', sub.currency,
      'periodEnd', sub.current_period_end,
      'requestedCancelAtPeriodEnd', true,
      'cancelAtPeriodEnd', false,
      'locationName', NULL,
      'deadLetterCount', NULL
    ),
    sub.public_ref || ':requested'
    FROM public.commercial_subscriptions sub
    JOIN public.businesses business ON business.id = sub.business_id
    WHERE sub.requested_cancel_at_period_end
      AND NOT sub.cancel_at_period_end
      AND sub.state IN ('ACTIVE', 'PAST_DUE')

    UNION ALL

    SELECT jsonb_build_object(
      'kind', 'cancellation_confirmed',
      'offerRef', sub.public_ref,
      'businessName', coalesce(nullif(btrim(business.display_name), ''), 'Business'),
      'state', sub.state,
      'amountMinor', sub.amount_minor,
      'currency', sub.currency,
      'periodEnd', sub.current_period_end,
      'requestedCancelAtPeriodEnd', sub.requested_cancel_at_period_end,
      'cancelAtPeriodEnd', sub.cancel_at_period_end,
      'locationName', NULL,
      'deadLetterCount', NULL
    ),
    sub.public_ref || ':confirmed'
    FROM public.commercial_subscriptions sub
    JOIN public.businesses business ON business.id = sub.business_id
    WHERE sub.cancel_at_period_end
      AND sub.state IN ('PAST_DUE', 'CANCEL_AT_PERIOD_END')

    UNION ALL

    SELECT jsonb_build_object(
      'kind', 'subscription_ended',
      'offerRef', sub.public_ref,
      'businessName', coalesce(nullif(btrim(business.display_name), ''), 'Business'),
      'state', sub.state,
      'amountMinor', sub.amount_minor,
      'currency', sub.currency,
      'periodEnd', sub.current_period_end,
      'requestedCancelAtPeriodEnd', sub.requested_cancel_at_period_end,
      'cancelAtPeriodEnd', sub.cancel_at_period_end,
      'locationName', NULL,
      'deadLetterCount', NULL
    ),
    sub.public_ref || ':ended'
    FROM public.commercial_subscriptions sub
    JOIN public.businesses business ON business.id = sub.business_id
    WHERE sub.state IN ('CANCELED', 'ENDED')

    UNION ALL

    SELECT jsonb_build_object(
      'kind', 'service_suspended',
      'offerRef', sub.public_ref,
      'businessName', coalesce(nullif(btrim(business.display_name), ''), 'Business'),
      'state', sub.state,
      'amountMinor', sub.amount_minor,
      'currency', sub.currency,
      'periodEnd', sub.current_period_end,
      'requestedCancelAtPeriodEnd', sub.requested_cancel_at_period_end,
      'cancelAtPeriodEnd', sub.cancel_at_period_end,
      'locationName', location.location_name,
      'deadLetterCount', NULL
    ),
    sub.public_ref || ':suspended:' || location.id::text
    FROM admin_private.telloya_activation_controls control
    JOIN public.commercial_subscriptions sub ON sub.id = control.subscription_id
    JOIN public.businesses business ON business.id = sub.business_id
    JOIN public.locations location ON location.id = control.location_id
    WHERE control.state = 'suspended'

    UNION ALL

    SELECT jsonb_build_object(
      'kind', 'reconciliation',
      'offerRef', NULL,
      'businessName', NULL,
      'state', NULL,
      'amountMinor', NULL,
      'currency', NULL,
      'periodEnd', NULL,
      'requestedCancelAtPeriodEnd', NULL,
      'cancelAtPeriodEnd', NULL,
      'locationName', NULL,
      'deadLetterCount', dead_letters
    ),
    'zzzz-reconciliation'
    WHERE dead_letters > 0
  ) listed;

  RETURN jsonb_build_object('exceptions', v_rows);
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_billing_exceptions_v1(text) IS
  'Staff-only commercial exceptions. Payment failure, a cancellation awaiting the provider, a confirmed period end, a terminal end, a suspended admission control, and dead-lettered Stripe jobs. No Stripe identifiers. A suspended control does not prove the provider stopped answering.';

REVOKE ALL ON FUNCTION public.admin_commercial_billing_exceptions_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_billing_exceptions_v1(text) TO service_role;

CREATE OR REPLACE FUNCTION public.commercial_payment_record_payment_failure_v1(
  p_job uuid,
  p_lease uuid,
  p_facts jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  outbox admin_private.job_outbox;
  rec admin_private.stripe_event_receipts;
  job admin_private.jobs;
  prep public.commercial_checkout_preparations;
  sub public.commercial_subscriptions;
  acc public.commercial_offer_acceptances;
  plan public.plan_versions;
  event_id text;
  invoice_id text;
  event_type text;
  session_id text;
  stripe_customer text;
  stripe_subscription text;
  stripe_price text;
  matches integer;
  from_state text;
  to_state text;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_amount_due integer;
  v_latest_end timestamptz;
BEGIN
  IF p_job IS NULL OR p_lease IS NULL OR p_facts IS NULL OR jsonb_typeof(p_facts) IS DISTINCT FROM 'object' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'invalid', 'retryable', false);
  END IF;
  IF p_facts ? 'verified' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'invalid', 'retryable', false);
  END IF;
  event_id := p_facts->>'eventId';
  invoice_id := p_facts->>'invoiceId';
  event_type := p_facts->>'eventType';
  IF event_id IS NULL OR event_id !~ '^evt_[A-Za-z0-9_]{4,160}$'
    OR invoice_id IS NULL OR invoice_id !~ '^in_[A-Za-z0-9]+$'
    OR event_type IS NULL
    OR event_type NOT IN (
      'invoice.payment_failed',
      'invoice.payment_action_required',
      'invoice.marked_uncollectible'
    )
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'invalid', 'retryable', false);
  END IF;

  SELECT * INTO outbox FROM admin_private.job_outbox WHERE event_key = 'process-stripe-event:' || event_id FOR UPDATE;
  IF outbox.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing', 'retryable', false);
  END IF;
  SELECT * INTO rec FROM admin_private.stripe_event_receipts WHERE provider_event_id = event_id FOR UPDATE;
  SELECT * INTO job FROM admin_private.jobs WHERE id = p_job FOR UPDATE;
  IF job.id IS NULL OR job.outbox_id IS DISTINCT FROM outbox.id THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'lease', 'retryable', false);
  END IF;
  IF rec.processed IS TRUE AND job.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('status', 'already_processed', 'reason', 'event', 'retryable', false);
  END IF;
  IF job.status IS DISTINCT FROM 'RUNNING'
    OR job.lease_token IS DISTINCT FROM p_lease
    OR job.lease_owner IS DISTINCT FROM 'dev-payment-events'
    OR job.lease_expires_at IS NULL
    OR job.lease_expires_at < pg_catalog.now()
    OR job.job_type IS DISTINCT FROM 'PROCESS_STRIPE_EVENT'
    OR job.idempotency_key IS DISTINCT FROM 'process-stripe-event:' || event_id
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'lease', 'retryable', false);
  END IF;
  IF outbox.topic IS DISTINCT FROM 'PROCESS_STRIPE_EVENT'
    OR outbox.payload->>'eventId' IS DISTINCT FROM event_id
    OR outbox.payload->>'eventType' IS DISTINCT FROM event_type
    OR outbox.payload->>'livemode' IS DISTINCT FROM 'false'
    OR outbox.payload->>'objectId' IS DISTINCT FROM invoice_id
    OR rec.provider_event_id IS NULL
    OR rec.event_type IS DISTINCT FROM event_type
    OR rec.livemode IS DISTINCT FROM false
    OR rec.provider_object_id IS DISTINCT FROM invoice_id
    OR rec.processed IS TRUE
  THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'receipt', 'retryable', false);
  END IF;
  IF EXISTS (SELECT 1 FROM public.guard_subscription_invoices guard_invoice WHERE guard_invoice.stripe_invoice_id = invoice_id) THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'guard_event', 'retryable', false);
  END IF;

  IF p_facts->>'checkoutSessionId' IS NULL OR (p_facts->>'checkoutSessionId') !~ '^cs_[A-Za-z0-9][A-Za-z0-9_]{7,248}$'
    OR p_facts->>'stripeCustomerId' IS NULL OR (p_facts->>'stripeCustomerId') !~ '^cus_[A-Za-z0-9]+$'
    OR p_facts->>'stripeSubscriptionId' IS NULL OR (p_facts->>'stripeSubscriptionId') !~ '^sub_[A-Za-z0-9]+$'
    OR p_facts->>'checkoutSubscriptionId' IS NULL OR (p_facts->>'checkoutSubscriptionId') !~ '^sub_[A-Za-z0-9]+$'
    OR p_facts->>'stripePriceId' IS NULL OR (p_facts->>'stripePriceId') !~ '^price_[A-Za-z0-9]+$'
    OR p_facts->>'currency' IS NULL
    OR p_facts->>'invoiceStatus' IS NULL
    OR jsonb_typeof(p_facts->'livemode') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_facts->'checkoutLivemode') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_facts->'subscriptionLivemode') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_facts->'conflictingMetadata') IS DISTINCT FROM 'boolean'
    OR p_facts->>'commercialCustomerId' IS NULL
    OR p_facts->>'commercialSubscriptionId' IS NULL
    OR p_facts->>'acceptanceId' IS NULL
    OR p_facts->>'checkoutOperationId' IS NULL
    OR p_facts->>'checkoutMetadataCustomerId' IS NULL
    OR p_facts->>'checkoutMetadataSubscriptionId' IS NULL
    OR p_facts->>'checkoutMetadataAcceptanceId' IS NULL
    OR p_facts->>'checkoutMetadataOperationId' IS NULL
    OR p_facts->>'subscriptionMetadataCustomerId' IS NULL
    OR p_facts->>'subscriptionMetadataSubscriptionId' IS NULL
    OR p_facts->>'subscriptionMetadataAcceptanceId' IS NULL
    OR p_facts->>'subscriptionMetadataOperationId' IS NULL
  THEN
    RETURN jsonb_build_object('status', 'pending', 'reason', 'provider_incomplete', 'retryable', true);
  END IF;
  IF lower(p_facts->>'currency') IS DISTINCT FROM 'gbp' THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'currency', 'retryable', false);
  END IF;
  IF p_facts->>'checkoutSubscriptionId' IS DISTINCT FROM p_facts->>'stripeSubscriptionId' THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'subscription', 'retryable', false);
  END IF;
  IF (p_facts->>'livemode')::boolean OR (p_facts->>'subscriptionLivemode')::boolean OR (p_facts->>'checkoutLivemode')::boolean THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'livemode', 'retryable', false);
  END IF;
  IF (p_facts->>'conflictingMetadata')::boolean THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'conflicting_metadata', 'retryable', false);
  END IF;
  IF p_facts->>'invoiceStatus' IS NOT DISTINCT FROM 'paid' THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'invoice_paid', 'retryable', false);
  END IF;
  IF p_facts ? 'refunded' AND (p_facts->>'refunded')::boolean THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'refund', 'retryable', false);
  END IF;
  IF p_facts ? 'disputed' AND (p_facts->>'disputed')::boolean THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'dispute', 'retryable', false);
  END IF;
  IF p_facts ? 'billingReason'
    AND p_facts->>'billingReason' IS DISTINCT FROM 'subscription_cycle'
    AND p_facts->>'billingReason' IS DISTINCT FROM 'subscription_create'
  THEN
    RETURN jsonb_build_object('status', 'unsupported', 'reason', 'billing_reason', 'retryable', false);
  END IF;

  session_id := p_facts->>'checkoutSessionId';
  stripe_customer := p_facts->>'stripeCustomerId';
  stripe_subscription := p_facts->>'stripeSubscriptionId';
  stripe_price := p_facts->>'stripePriceId';

  SELECT count(*)::int INTO matches
  FROM public.commercial_checkout_preparations preparation
  WHERE preparation.stripe_price_id = stripe_price
    AND preparation.livemode = false
    AND preparation.checkout_session_id = session_id;
  IF matches = 0 THEN
    RETURN jsonb_build_object('status', 'unmatched', 'reason', 'preparation', 'retryable', false);
  END IF;
  IF matches > 1 THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'ambiguous_price', 'retryable', false);
  END IF;
  SELECT preparation.* INTO prep
  FROM public.commercial_checkout_preparations preparation
  WHERE preparation.stripe_price_id = stripe_price
    AND preparation.livemode = false
    AND preparation.checkout_session_id = session_id
  FOR UPDATE OF preparation;
  IF NOT EXISTS (
    SELECT 1 FROM public.stripe_customer_maps map
    WHERE map.customer_id = prep.customer_id
      AND map.stripe_customer_id = stripe_customer
      AND map.livemode = false
  ) THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'customer', 'retryable', false);
  END IF;
  IF p_facts->>'commercialCustomerId' IS DISTINCT FROM prep.customer_id::text
    OR p_facts->>'checkoutMetadataCustomerId' IS DISTINCT FROM prep.customer_id::text
    OR p_facts->>'subscriptionMetadataCustomerId' IS DISTINCT FROM prep.customer_id::text
  THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'metadata_customer', 'retryable', false);
  END IF;
  IF p_facts->>'commercialSubscriptionId' IS DISTINCT FROM prep.subscription_id::text
    OR p_facts->>'checkoutMetadataSubscriptionId' IS DISTINCT FROM prep.subscription_id::text
    OR p_facts->>'subscriptionMetadataSubscriptionId' IS DISTINCT FROM prep.subscription_id::text
  THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'metadata_subscription', 'retryable', false);
  END IF;
  IF p_facts->>'acceptanceId' IS DISTINCT FROM prep.acceptance_id::text
    OR p_facts->>'checkoutMetadataAcceptanceId' IS DISTINCT FROM prep.acceptance_id::text
    OR p_facts->>'subscriptionMetadataAcceptanceId' IS DISTINCT FROM prep.acceptance_id::text
  THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'metadata_acceptance', 'retryable', false);
  END IF;
  IF p_facts->>'checkoutOperationId' IS DISTINCT FROM prep.checkout_operation_id::text
    OR p_facts->>'checkoutMetadataOperationId' IS DISTINCT FROM prep.checkout_operation_id::text
    OR p_facts->>'subscriptionMetadataOperationId' IS DISTINCT FROM prep.checkout_operation_id::text
  THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'metadata_operation', 'retryable', false);
  END IF;

  PERFORM 1
  FROM public.commercial_subscriptions locked
  WHERE locked.business_id = prep.business_id
  ORDER BY locked.id
  FOR UPDATE;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = prep.subscription_id;
  SELECT * INTO acc FROM public.commercial_offer_acceptances WHERE id = prep.acceptance_id FOR UPDATE;
  SELECT * INTO plan FROM public.plan_versions WHERE id = sub.plan_version_id;

  IF sub.id IS NULL OR acc.id IS NULL OR plan.id IS NULL
    OR acc.subscription_id IS DISTINCT FROM sub.id
    OR sub.customer_id IS DISTINCT FROM prep.customer_id
    OR sub.business_id IS DISTINCT FROM prep.business_id
    OR sub.grant_kind IS DISTINCT FROM 'BILLABLE'
    OR acc.amount_minor IS DISTINCT FROM prep.amount_minor
    OR acc.amount_minor IS DISTINCT FROM sub.amount_minor
  THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'snapshot', 'retryable', false);
  END IF;
  IF sub.stripe_customer_id IS NULL OR sub.stripe_customer_id IS DISTINCT FROM stripe_customer THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'customer', 'retryable', false);
  END IF;
  IF sub.stripe_subscription_id IS NULL OR sub.stripe_subscription_id IS DISTINCT FROM stripe_subscription THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'subscription', 'retryable', false);
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.guard_subscriptions guard_row
    WHERE guard_row.stripe_subscription_id = stripe_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'guard_event', 'retryable', false);
  END IF;
  IF sub.state IN ('CANCELED', 'ENDED', 'PAUSED', 'DRAFT', 'OFFERED', 'ACCEPTED', 'PAYMENT_PENDING') THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'subscription_state', 'retryable', false);
  END IF;
  IF sub.state NOT IN ('ACTIVE', 'PAST_DUE', 'CANCEL_AT_PERIOD_END') THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'subscription_state', 'retryable', false);
  END IF;

  -- State changes only for a valid invoice cycle. A missing period or amount
  -- stays retryable. An invalid, reversed, partial, or inconsistent fact
  -- returns without touching the paid subscription. An exact paid cycle,
  -- same bounds and agreed amount, is already processed.
  IF nullif(p_facts->>'periodStart', '') IS NULL
    OR nullif(p_facts->>'periodEnd', '') IS NULL
    OR nullif(p_facts->>'subscriptionPeriodStart', '') IS NULL
    OR nullif(p_facts->>'subscriptionPeriodEnd', '') IS NULL
    OR coalesce(p_facts->>'amountDueMinor', '') !~ '^[0-9]+$'
    OR coalesce(p_facts->>'amountPaidMinor', '') !~ '^[0-9]+$'
  THEN
    RETURN jsonb_build_object('status', 'pending', 'reason', 'provider_incomplete', 'retryable', true);
  END IF;

  BEGIN
    v_period_start := (p_facts->>'periodStart')::timestamptz;
    v_period_end := (p_facts->>'periodEnd')::timestamptz;
    IF (p_facts->>'subscriptionPeriodStart')::timestamptz IS DISTINCT FROM v_period_start
      OR (p_facts->>'subscriptionPeriodEnd')::timestamptz IS DISTINCT FROM v_period_end
    THEN
      RETURN jsonb_build_object('status', 'mismatch', 'reason', 'period', 'retryable', false);
    END IF;
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'period', 'retryable', false);
  END;
  IF v_period_end <= v_period_start THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'period', 'retryable', false);
  END IF;

  v_amount_due := (p_facts->>'amountDueMinor')::integer;
  IF v_amount_due IS DISTINCT FROM acc.amount_minor
    OR (p_facts->>'amountPaidMinor')::integer <> 0
  THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'amount', 'retryable', false);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.commercial_payment_evidence evidence
    WHERE evidence.subscription_id = sub.id
      AND evidence.period_start = v_period_start
      AND evidence.period_end = v_period_end
      AND evidence.amount_minor = acc.amount_minor
      AND evidence.currency = 'GBP'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.commercial_payment_evidence other_evidence
    WHERE other_evidence.subscription_id = sub.id
      AND other_evidence.period_start < v_period_end
      AND v_period_start < other_evidence.period_end
      AND (
        other_evidence.period_start IS DISTINCT FROM v_period_start
        OR other_evidence.period_end IS DISTINCT FROM v_period_end
      )
  ) THEN
    UPDATE admin_private.stripe_event_receipts SET processed = true WHERE provider_event_id = event_id AND processed IS FALSE;
    UPDATE admin_private.jobs
      SET status = 'SUCCEEDED', completed_at = pg_catalog.now(), lease_expires_at = NULL,
          lease_owner = NULL, lease_token = NULL, last_error = NULL,
          updated_at = pg_catalog.now(), record_version = job.record_version + 1
      WHERE id = job.id AND status = 'RUNNING' AND lease_token = p_lease;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'commercial payment failure lost the job lease';
    END IF;
    PERFORM admin_private.finish_job_attempt_v1(job.id, p_lease, 'SUCCEEDED', NULL);
    RETURN jsonb_build_object(
      'status', 'already_processed',
      'reason', 'period_already_paid',
      'retryable', false,
      'state', sub.state
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.commercial_payment_evidence evidence
    WHERE evidence.subscription_id = sub.id
      AND evidence.period_start < v_period_end
      AND v_period_start < evidence.period_end
  ) THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'period_overlap', 'retryable', false);
  END IF;

  SELECT max(evidence.period_end) INTO v_latest_end
  FROM public.commercial_payment_evidence evidence
  WHERE evidence.subscription_id = sub.id;
  IF v_latest_end IS NOT NULL AND v_period_start IS DISTINCT FROM v_latest_end THEN
    RETURN jsonb_build_object('status', 'mismatch', 'reason', 'period', 'retryable', false);
  END IF;

  from_state := sub.state;
  -- Prefer PAST_DUE so the portal shows payment needs attention; preserve cancel_at_period_end.
  to_state := 'PAST_DUE';

  UPDATE public.commercial_subscriptions
    SET state = to_state
    WHERE id = sub.id
      AND state = from_state
      AND stripe_subscription_id = stripe_subscription;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'commercial payment failure did not update the locked subscription';
  END IF;

  INSERT INTO public.commercial_subscription_events(subscription_id, request_id, from_state, to_state, reason)
  VALUES (sub.id, p_job, from_state, to_state, 'payment_needs_attention');

  UPDATE admin_private.stripe_event_receipts SET processed = true WHERE provider_event_id = event_id AND processed IS FALSE;
  UPDATE admin_private.jobs
    SET status = 'SUCCEEDED', completed_at = pg_catalog.now(), lease_expires_at = NULL,
        lease_owner = NULL, lease_token = NULL, last_error = NULL,
        updated_at = pg_catalog.now(), record_version = job.record_version + 1
    WHERE id = job.id AND status = 'RUNNING' AND lease_token = p_lease;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'commercial payment failure lost the job lease';
  END IF;
  PERFORM admin_private.finish_job_attempt_v1(job.id, p_lease, 'SUCCEEDED', NULL);
  RETURN jsonb_build_object('status', 'settled', 'reason', 'payment_failed', 'retryable', false, 'state', to_state);
END;
$$;

COMMENT ON FUNCTION public.commercial_payment_record_payment_failure_v1(uuid, uuid, jsonb) IS
  'Records a verified commercial invoice payment failure as PAST_DUE only for the next unpaid cycle. An exact paid cycle is already_processed. A partial overlap, invalid period, or wrong amount does not change the paid state. Does not insert payment evidence or mark the invoice paid.';
