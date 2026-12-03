-- TELLOYA-SETUP-02A — Expose authoritative plan tier on the customer setup handover.
-- Source-only. Schema/function change only. containsDataChange false.
-- Do not edit or replay applied migrations (including 20261203010000).
-- Do not apply from Cursor. Do not apply to Production until independently verified.
--
-- Background: admin_private.commercial_setup_handover_v1 already includes
-- acceptance.plan_tier as `plan`. The customer-facing projection previously
-- stripped that key, so Setup Centre fell back to the bare product name
-- ("Telloya") when the accepted-offer read path was unavailable.
-- This migration keeps `plan` on the customer response. It does not infer
-- plan from payment amounts.

CREATE OR REPLACE FUNCTION public.customer_portal_setup_handover_v1(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  subscriptions jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  SELECT COALESCE(jsonb_agg(
    (built.item - 'customerName' - 'businessId' - 'monthlyPriceMinor' - 'currency' - 'guardLocationCount' - 'nextAction' - 'preferenceProgress' - 'configurationProgress' - 'allocationProgress' - 'forwardingProgress' - 'testProgress')
    ORDER BY built.item ->> 'reference'
  ), '[]'::jsonb)
  INTO subscriptions
  FROM (
    SELECT admin_private.commercial_setup_handover_v1(subscription.id) AS item
    FROM public.commercial_subscriptions subscription
    WHERE subscription.customer_id = customer
      AND subscription.grant_kind = 'BILLABLE'
      AND subscription.state IN ('ACCEPTED', 'PAYMENT_PENDING', 'ACTIVE')
  ) built
  WHERE built.item IS NOT NULL;
  RETURN jsonb_build_object('subscriptions', subscriptions);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_setup_handover_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_handover_v1(text) TO service_role;

COMMENT ON FUNCTION public.customer_portal_setup_handover_v1(text) IS
  'Read-only setup handover for the signed-in customer. Includes authoritative plan tier from the accepted commercial offer when present. A telephone number appears only after forwarding instructions are SHARED for that location. Shared instructions say not to enable forwarding yet. Provider agent references, staff attestation, and internal allocation evidence stay off this response.';
