BEGIN;
-- Issued-offer Admin summary fields and Managed Business Number-aware
-- replacement offers. Source-only. Do not apply this file to DEV or Production
-- without owner approval. Do not enable TELLOYA_ADMIN_JOURNEY_ENABLED,
-- TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED, or offer mail from this change.
-- Function and grant changes only. Existing customers, issued offers, accepted
-- subscriptions, payments and historic agreement snapshots are unchanged until
-- an administrator successfully issues a replacement.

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

DROP FUNCTION IF EXISTS public.telloya_offer_revision_v1(text, uuid, uuid, integer, text, uuid, uuid[]);

CREATE FUNCTION public.telloya_offer_revision_v1(
  p_token text,
  p_request uuid,
  p_amendment uuid,
  p_expected_version integer,
  p_decision text,
  p_plan uuid,
  p_locations uuid[],
  p_managed boolean DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_row admin_private.telloya_offer_amendments;
  v_sub public.commercial_subscriptions;
  v_link record;
  v_plan public.plan_versions;
  v_conditions public.commercial_plan_conditions;
  v_current uuid[];
  v_next uuid[];
  v_covered integer;
  v_telloya_limit integer;
  v_guard integer;
  v_amount integer;
  v_new uuid;
  v_ref text;
  v_attempt integer;
  v_billed integer;
  v_had_managed boolean;
  v_managed boolean;
  v_terms text;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_amendment IS NULL OR p_expected_version IS NULL
     OR p_decision NOT IN ('REVISED','NOTED','DECLINED') THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_row FROM admin_private.telloya_offer_amendments WHERE id = p_amendment FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  IF v_row.record_version IS DISTINCT FROM p_expected_version THEN
    RETURN jsonb_build_object('status', 'stale_version', 'version', v_row.record_version);
  END IF;
  IF v_row.status IS DISTINCT FROM 'REQUESTED' THEN
    RETURN jsonb_build_object('status', 'replay', 'decision', v_row.status, 'version', v_row.record_version, 'subscriptionId', v_row.revision_subscription_id);
  END IF;
  SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = v_row.subscription_id FOR UPDATE;
  IF v_sub.id IS NULL OR v_sub.customer_id IS DISTINCT FROM v_row.customer_id THEN
    RETURN jsonb_build_object('status', 'ineligible');
  END IF;
  SELECT * INTO v_link FROM admin_private.telloya_linked_offer_v1(v_sub.id) AS linked
  WHERE linked.customer_id = v_row.customer_id;
  IF v_link.request_id IS NULL THEN
    RETURN jsonb_build_object('status', 'ineligible');
  END IF;
  IF v_sub.state IS DISTINCT FROM 'OFFERED' THEN
    RETURN jsonb_build_object('status', 'offer_not_open');
  END IF;
  IF p_decision = 'DECLINED' THEN
    UPDATE admin_private.telloya_offer_amendments
    SET status = 'DECLINED', decided_at = pg_catalog.now(), decided_by = v_actor, record_version = record_version + 1
    WHERE id = v_row.id;
    PERFORM admin_private.write_record_audit_v1(
      v_actor, 'COMMERCE_CHANGED', 'success', v_sub.id, p_request, 'commercial_subscription',
      'Declined a Telloya amendment. The open offer is unchanged.',
      jsonb_build_object('enquiryId', v_link.enquiry_id, 'enquiryRef', v_link.enquiry_ref, 'decision', 'DECLINED')
    );
    RETURN jsonb_build_object('status', 'recorded', 'decision', 'DECLINED', 'version', v_row.record_version + 1, 'subscriptionId', v_sub.id);
  END IF;
  IF p_decision = 'NOTED' THEN
    UPDATE admin_private.telloya_offer_amendments
    SET status = 'NOTED', decided_at = pg_catalog.now(), decided_by = v_actor, record_version = record_version + 1
    WHERE id = v_row.id;
    PERFORM admin_private.onboarding_event_v1(
      v_link.request_id, v_actor, p_request, 'note_amendment', 'OFFERED', 'OFFERED',
      'Recorded a Telloya request that does not change the commercial offer.',
      jsonb_build_object('enquiryId', v_link.enquiry_id, 'enquiryRef', v_link.enquiry_ref, 'amendmentId', v_row.id)
    );
    PERFORM admin_private.write_record_audit_v1(
      v_actor, 'COMMERCE_CHANGED', 'success', v_sub.id, p_request, 'commercial_subscription',
      'Recorded a Telloya configuration request. The open offer is unchanged.',
      jsonb_build_object('enquiryId', v_link.enquiry_id, 'enquiryRef', v_link.enquiry_ref, 'decision', 'NOTED')
    );
    RETURN jsonb_build_object('status', 'recorded', 'decision', 'NOTED', 'version', v_row.record_version + 1, 'subscriptionId', v_sub.id);
  END IF;
  IF NOT v_link.demo_completed THEN
    RETURN jsonb_build_object('status', 'demonstration_not_completed');
  END IF;
  IF p_plan IS NULL OR p_locations IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_locations) AS listed(id) GROUP BY listed.id HAVING count(*) > 1) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT coalesce(array_agg(chosen.location_id ORDER BY chosen.location_id), ARRAY[]::uuid[])
  INTO v_current
  FROM admin_private.commercial_offer_guard_locations AS chosen
  WHERE chosen.subscription_id = v_sub.id;
  SELECT coalesce(array_agg(listed.id ORDER BY listed.id), ARRAY[]::uuid[])
  INTO v_next
  FROM unnest(p_locations) AS listed(id);
  SELECT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number AS managed
    WHERE managed.subscription_id = v_sub.id
      AND managed.connection_method = 'managed_business_number'
  ) INTO v_had_managed;
  v_managed := coalesce(p_managed, v_had_managed);
  IF v_sub.plan_version_id = p_plan AND v_current = v_next AND v_managed IS NOT DISTINCT FROM v_had_managed THEN
    RETURN jsonb_build_object('status', 'unchanged', 'subscriptionId', v_sub.id, 'amountMinor', v_sub.amount_minor);
  END IF;
  SELECT * INTO v_plan FROM public.plan_versions WHERE id = p_plan;
  SELECT * INTO v_conditions FROM public.commercial_plan_conditions
  WHERE plan_version_id = v_plan.id AND status = 'APPROVED';
  SELECT count(*)::integer INTO v_covered
  FROM admin_private.onboarding_request_locations
  WHERE onboarding_request_id = v_link.request_id;
  SELECT pieces.quantity_limit INTO v_telloya_limit
  FROM public.plan_components AS pieces
  WHERE pieces.plan_version_id = v_plan.id AND pieces.component_code = 'TELLOYA';
  v_guard := coalesce(cardinality(v_next), 0);
  SELECT agreement.version_ref INTO v_terms
  FROM public.commercial_agreement_versions AS agreement
  WHERE agreement.product_code = 'TELLOYA'
    AND agreement.status = 'APPROVED'
    AND agreement.version_ref = v_plan.terms_ref;
  IF v_plan.id IS NULL OR v_plan.product_code IS DISTINCT FROM 'TELLOYA' OR v_plan.status IS DISTINCT FROM 'APPROVED'
     OR v_plan.amount_minor IS NULL OR v_plan.currency IS DISTINCT FROM 'GBP'
     OR v_plan.billing_cadence IS DISTINCT FROM 'MONTH' OR v_plan.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE'
     OR v_plan.terms_ref IS NULL OR v_plan.effective_from > pg_catalog.now()
     OR (v_plan.effective_to IS NOT NULL AND v_plan.effective_to <= pg_catalog.now())
     OR v_conditions.id IS NULL OR v_conditions.tier_code IS DISTINCT FROM v_plan.tier_code
     OR v_conditions.base_amount_minor IS DISTINCT FROM v_plan.amount_minor
     OR v_telloya_limit IS NULL OR v_covered IS DISTINCT FROM v_telloya_limit
     OR EXISTS (
       SELECT 1 FROM public.plan_components AS pieces
       WHERE pieces.plan_version_id = v_plan.id AND pieces.component_code = 'GUARD'
     )
     OR v_terms IS NULL
  THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured');
  END IF;
  IF v_guard > 0 AND (
    v_conditions.guard_unit_amount_minor IS DISTINCT FROM 999
    OR EXISTS (
      SELECT 1 FROM unnest(v_next) AS picked(location_id)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.locations AS location
        WHERE location.id = picked.location_id AND location.business_id = v_sub.business_id
      )
    )
  ) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'guard');
  END IF;
  v_amount := v_plan.amount_minor
    + CASE WHEN v_guard > 0 THEN 999 * v_guard ELSE 0 END
    + CASE WHEN v_managed THEN 999 ELSE 0 END;
  FOR v_attempt IN 1..8 LOOP
    v_ref := admin_private.commercial_public_ref_v1();
    BEGIN
      INSERT INTO public.commercial_subscriptions(
        public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
        amount_minor, currency, tax_behaviour, tax_amount_minor, cadence_snapshot, terms_ref
      ) VALUES (
        v_ref, v_sub.customer_id, v_sub.business_id, 'VOICE', v_plan.id, 'BILLABLE', 'DRAFT',
        v_amount, v_plan.currency, v_plan.tax_behaviour, NULL, v_plan.billing_cadence, v_terms
      ) RETURNING id INTO v_new;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      v_new := NULL;
    END;
  END LOOP;
  IF v_new IS NULL THEN
    RAISE EXCEPTION 'telloya_revision_ref_exhausted' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
  SELECT v_new, pieces.component_code, pieces.quantity_limit, pieces.quantity_limit
  FROM public.plan_components AS pieces
  WHERE pieces.plan_version_id = v_plan.id;
  IF v_guard > 0 THEN
    INSERT INTO public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
    VALUES (v_new, 'GUARD', v_guard, v_guard);
    INSERT INTO admin_private.commercial_offer_guard_locations(subscription_id, location_id)
    SELECT v_new, picked.location_id FROM unnest(v_next) AS picked(location_id);
  END IF;
  IF v_managed THEN
    INSERT INTO admin_private.commercial_offer_managed_number (
      subscription_id, amount_minor, routing_minutes, connection_method
    ) VALUES (
      v_new, 999, 1000, 'managed_business_number'
    );
  END IF;
  v_billed := admin_private.commercial_billable_amount_v1(v_new);
  IF v_billed IS DISTINCT FROM v_amount THEN
    RAISE EXCEPTION 'telloya_revision_amount' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.commercial_subscriptions
  SET state = 'CANCELED', canceled_at = pg_catalog.now(), updated_at = pg_catalog.now()
  WHERE id = v_sub.id AND state = 'OFFERED';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'telloya_revision_supersede' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.commercial_subscription_events(subscription_id, actor_id, request_id, from_state, to_state, reason)
  VALUES (v_sub.id, v_actor, p_request, 'OFFERED', 'CANCELED', 'Replaced after an approved Telloya amendment');
  UPDATE public.commercial_subscriptions SET state = 'OFFERED', updated_at = pg_catalog.now() WHERE id = v_new;
  INSERT INTO public.commercial_subscription_events(subscription_id, actor_id, request_id, from_state, to_state, reason)
  VALUES (v_new, v_actor, p_request, 'DRAFT', 'OFFERED', 'Issued the revised Telloya offer');
  UPDATE public.onboarding_requests
  SET commercial_subscription_id = v_new
  WHERE id = v_link.request_id AND commercial_subscription_id = v_sub.id;
  PERFORM admin_private.onboarding_event_v1(
    v_link.request_id, v_actor, p_request, 'revise_offer', 'OFFERED', 'OFFERED',
    'Issued a revised Telloya offer for the same enquiry.',
    jsonb_build_object(
      'enquiryId', v_link.enquiry_id, 'enquiryRef', v_link.enquiry_ref,
      'previousSubscriptionId', v_sub.id, 'subscriptionId', v_new,
      'planVersionId', v_plan.id, 'amountMinor', v_amount, 'guardLocationCount', v_guard,
      'managedBusinessNumber', v_managed, 'agreementVersionRef', v_terms,
      'previousAgreementVersionRef', v_sub.terms_ref
    )
  );
  UPDATE admin_private.telloya_offer_amendments
  SET status = 'APPROVED', revision_subscription_id = v_new, decided_at = pg_catalog.now(), decided_by = v_actor, record_version = record_version + 1
  WHERE id = v_row.id;
  PERFORM admin_private.write_record_audit_v1(
    v_actor, 'COMMERCE_CHANGED', 'success', v_new, p_request, 'commercial_subscription',
    'Issued a revised Telloya offer. The previous offer is canceled.',
    jsonb_build_object(
      'enquiryId', v_link.enquiry_id, 'enquiryRef', v_link.enquiry_ref,
      'previousSubscriptionId', v_sub.id, 'amountMinor', v_amount,
      'managedBusinessNumber', v_managed, 'agreementVersionRef', v_terms
    )
  );
  RETURN jsonb_build_object(
    'status', 'recorded', 'decision', 'REVISED', 'version', v_row.record_version + 1,
    'subscriptionId', v_new, 'offerRef', v_ref, 'amountMinor', v_amount,
    'guardLocationCount', v_guard, 'managedBusinessNumber', v_managed,
    'agreementVersionRef', v_terms, 'previousSubscriptionId', v_sub.id
  );
END;
$fn$;

COMMENT ON FUNCTION public.telloya_offer_revision_v1(text, uuid, uuid, integer, text, uuid, uuid[], boolean) IS
  'Telloya replacement-offer command. Defaults Managed Business Number from the open offer when p_managed is omitted. Prices plan plus Guard plus Managed Business Number. Binds the replacement to the selected approved plan current agreement. Cancels the previous offer only after the replacement amount is verified. One transaction.';

REVOKE ALL ON FUNCTION public.telloya_offer_revision_v1(text, uuid, uuid, integer, text, uuid, uuid[], boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_revision_v1(text, uuid, uuid, integer, text, uuid, uuid[], boolean) TO service_role;

COMMIT;
