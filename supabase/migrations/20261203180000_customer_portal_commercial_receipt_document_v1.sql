-- TELLOYA-SETUP-02B — Commercial receipt document presentation fields + billing history list.
-- Source-only. Function change only. containsDataChange false.
-- Do not edit or replay applied migrations.
-- Do not apply from Cursor. Do not apply to Production until independently verified.
--
-- Extends customer_portal_commercial_receipt_v1 with authoritative planTier and
-- billToEmail. Adds customer_portal_commercial_receipts_v1 for owned initial-
-- settlement receipts on the payments page. Does not modify historical payment
-- evidence rows and does not invent plan tier from price.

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
    -- evidence.created_at is reconciliation/recording time, not Stripe paid_at.
    'paidAt', evidence.created_at,
    'periodStart', evidence.period_start,
    'periodEnd', evidence.period_end,
    'paymentScope', 'initial_settlement'
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text) IS
  'Session-owned commercial receipt for a verified settlement. Includes authoritative plan tier and customer email when known. Never exposes Stripe event or Checkout identifiers.';

REVOKE ALL ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text)
  TO service_role;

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
      AND sub.state = 'ACTIVE'
      AND acceptance.amount_minor IS NOT DISTINCT FROM evidence.amount_minor
      AND evidence.currency = 'GBP'
      AND EXISTS (
        SELECT 1 FROM public.business_memberships membership
        WHERE membership.customer_id = customer
          AND membership.business_id = sub.business_id
          AND membership.status = 'verified'
      )
      AND evidence.id = (
        SELECT evidence_row.id
        FROM public.commercial_payment_evidence evidence_row
        WHERE evidence_row.subscription_id = sub.id
          AND evidence_row.amount_minor = acceptance.amount_minor
          AND evidence_row.currency = 'GBP'
        ORDER BY evidence_row.created_at ASC, evidence_row.id ASC
        LIMIT 1
      )
  ) listed;

  RETURN jsonb_build_object('receipts', v_rows);
END;
$$;

COMMENT ON FUNCTION public.customer_portal_commercial_receipts_v1(text) IS
  'Session-owned list of initial commercial settlement receipts for billing history. paidAt/recordedAt are reconciliation time, not Stripe collection time.';

REVOKE ALL ON FUNCTION public.customer_portal_commercial_receipts_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_receipts_v1(text) TO service_role;
