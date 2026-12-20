BEGIN;
-- Forward migration: include Managed Business Number in Telloya offer email
-- composition from the saved draft or issued offer.
-- Source-only until applied to DEV. Do not edit or replay 20261201120000,
-- 20261218230000, or 20261219180000.
-- Does not change catalogue prices, Stripe, telephony provisioning, or
-- commercial approval gates. Does not queue or send mail.
-- Uses the existing 999 pence catalogue add-on amount already stored for
-- Managed Business Number and Relaunch Guard.

CREATE OR REPLACE FUNCTION public.telloya_offer_preview_v1(
  p_token text,
  p_enquiry uuid,
  p_origin text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_sub public.commercial_subscriptions;
  v_link record;
  v_email text;
  v_customer_name text;
  v_tier text;
  v_minutes integer;
  v_plan_amount integer;
  v_guard integer;
  v_plan_label text;
  v_minutes_text text;
  v_guard_text text;
  v_managed_text text;
  v_managed boolean := false;
  v_base_price text;
  v_price text;
  v_href text := NULL;
  v_custom_notes text := '';
  v_composed jsonb;
  v_mail public.communications;
  v_draft admin_private.telloya_offer_drafts;
  v_req public.onboarding_requests;
  v_enquiry_ref text;
  v_origin_ok boolean := false;
  v_total_minor integer;
  v_fields jsonb;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_enquiry IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_origin_ok := p_origin IS NOT NULL
    AND nullif(btrim(p_origin), '') IS NOT NULL
    AND p_origin ~ '^https://[a-z0-9.-]+$'
    AND (
      p_origin ~ '^https://([a-z0-9-]+\.)*(profilerelaunch\.com|telloya\.com)$'
      OR p_origin = 'https://localhost'
      OR p_origin ~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
    );

  SELECT public_ref INTO v_enquiry_ref FROM public.enquiries WHERE id = p_enquiry;

  SELECT sub.* INTO v_sub
  FROM public.onboarding_requests AS request
  JOIN public.commercial_subscriptions AS sub ON sub.id = request.commercial_subscription_id
  WHERE request.enquiry_id = p_enquiry AND request.state NOT IN ('DECLINED', 'CLOSED')
  ORDER BY request.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_link FROM admin_private.telloya_linked_offer_v1(v_sub.id) AS linked;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'ineligible');
    END IF;
    v_enquiry_ref := v_link.enquiry_ref;
    SELECT admin_private.normalize_email_v1(email), full_name INTO v_email, v_customer_name
    FROM public.customers WHERE id = v_sub.customer_id;
    SELECT chosen.tier_code, chosen.included_minutes, chosen.amount_minor
    INTO v_tier, v_minutes, v_plan_amount
    FROM (
      SELECT plan.tier_code, conditions.included_minutes, plan.amount_minor
      FROM public.plan_versions AS plan
      JOIN public.commercial_plan_conditions AS conditions
        ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
      WHERE plan.id = v_sub.plan_version_id
      LIMIT 1
    ) AS chosen;
    SELECT count(*)::integer INTO v_guard
    FROM admin_private.commercial_offer_guard_locations AS chosen
    WHERE chosen.subscription_id = v_sub.id;
    SELECT coalesce(draft.custom_requirements, '') INTO v_custom_notes
    FROM public.onboarding_requests AS request
    LEFT JOIN admin_private.telloya_offer_drafts AS draft ON draft.onboarding_request_id = request.id
    WHERE request.commercial_subscription_id = v_sub.id
    ORDER BY request.created_at DESC LIMIT 1;
    IF v_origin_ok THEN
      IF admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS TRUE THEN
        v_href := p_origin || '/portal/onboarding/offer/' || v_sub.public_ref;
      ELSE
        v_href := p_origin || '/login/invite/ready';
      END IF;
    END IF;
    SELECT * INTO v_mail
    FROM public.communications
    WHERE commercial_subscription_id = v_sub.id AND template_key = 'TELLOYA_OFFER' AND lifecycle IS DISTINCT FROM 'CANCELLED'
    ORDER BY created_at DESC LIMIT 1;

    v_plan_label := CASE v_tier
      WHEN 'BASIC' THEN 'Basic'
      WHEN 'GROWTH' THEN 'Growth'
      WHEN 'PRO' THEN 'Pro'
      WHEN 'CUSTOM' THEN 'Custom'
      ELSE coalesce(v_tier, 'Plan')
    END;
    v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text || ' AI receptionist minutes' END;
    v_guard_text := CASE
      WHEN coalesce(v_guard, 0) = 0 THEN 'not included'
      ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
        || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
    END;
    SELECT EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = v_sub.id
    ) INTO v_managed;
    IF v_managed THEN
      v_managed_text := 'Managed Business Number included at ' || admin_private.telloya_gbp_v1(999)
        || ' / month with 1,000 mobile routing minutes';
    ELSE
      v_managed_text := NULL;
    END IF;
    v_base_price := admin_private.telloya_gbp_v1(coalesce(v_plan_amount, 0));
    v_price := admin_private.telloya_gbp_v1(v_sub.amount_minor);
    v_composed := admin_private.telloya_offer_compose_v1(
      coalesce(v_enquiry_ref, 'TY-00-000000'),
      v_customer_name, v_plan_label, v_minutes_text, v_base_price, v_guard_text, v_price,
      v_custom_notes, false, v_href
    );
    v_fields := jsonb_build_object(
      'enquiryRef', coalesce(v_enquiry_ref, 'TY-00-000000'),
      'customerName', v_customer_name,
      'planLabel', v_plan_label,
      'minutesText', v_minutes_text,
      'basePrice', v_base_price,
      'guardText', v_guard_text,
      'managedNumberText', v_managed_text,
      'totalPrice', v_price,
      'customNotes', v_custom_notes,
      'draftEstimate', false,
      'reviewHref', v_href
    );
    RETURN jsonb_build_object(
      'status', 'ready',
      'previewOnly', true,
      'previewMode', 'approved_offer',
      'sendable', false,
      'subject', v_composed->>'subject',
      'text', v_composed->>'text',
      'html', v_composed->>'html',
      'recipient', v_email,
      'composerVersion', 2,
      'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
      'composeFields', v_fields,
      'queued', v_mail.id IS NOT NULL,
      'deliveryStatus', v_mail.delivery_status,
      'lifecycle', v_mail.lifecycle
    );
  END IF;

  SELECT * INTO v_req FROM public.onboarding_requests
  WHERE enquiry_id = p_enquiry AND product_code = 'TELLOYA' AND state NOT IN ('DECLINED', 'CLOSED')
  ORDER BY created_at DESC LIMIT 1;
  IF v_req.id IS NULL THEN
    RETURN jsonb_build_object('status', 'no_offer');
  END IF;
  SELECT * INTO v_draft FROM admin_private.telloya_offer_drafts WHERE onboarding_request_id = v_req.id;
  IF v_draft.onboarding_request_id IS NULL OR v_draft.plan_tier IS NULL THEN
    RETURN jsonb_build_object('status', 'draft_required');
  END IF;

  IF v_draft.plan_tier = 'basic' THEN
    v_tier := 'BASIC';
    v_plan_amount := 4900;
    v_minutes := 120;
  ELSIF v_draft.plan_tier = 'growth' THEN
    v_tier := 'GROWTH';
    v_plan_amount := 7900;
    v_minutes := 300;
  ELSIF v_draft.plan_tier = 'pro' THEN
    v_tier := 'PRO';
    v_plan_amount := 12000;
    v_minutes := 500;
  ELSIF v_draft.plan_tier = 'custom' THEN
    IF v_draft.custom_amount_minor IS NULL OR v_draft.custom_amount_minor <= 0 THEN
      RETURN jsonb_build_object('status', 'invalid', 'reason', 'custom_incomplete');
    END IF;
    v_tier := 'CUSTOM';
    v_plan_amount := v_draft.custom_amount_minor;
    v_minutes := v_draft.custom_included_minutes;
  ELSE
    RETURN jsonb_build_object('status', 'draft_required');
  END IF;

  IF cardinality(v_draft.guard_location_ids) > 0 THEN
    v_guard := cardinality(v_draft.guard_location_ids);
  ELSE
    v_guard := coalesce(v_draft.proposed_guard_quantity, 0);
  END IF;
  v_custom_notes := coalesce(v_draft.custom_requirements, '');
  SELECT admin_private.normalize_email_v1(email), full_name INTO v_email, v_customer_name
  FROM public.customers WHERE id = v_req.customer_id;

  v_plan_label := CASE v_tier
    WHEN 'BASIC' THEN 'Basic'
    WHEN 'GROWTH' THEN 'Growth'
    WHEN 'PRO' THEN 'Pro'
    WHEN 'CUSTOM' THEN 'Custom'
    ELSE coalesce(v_tier, 'Plan')
  END;
  v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text || ' AI receptionist minutes' END;
  v_guard_text := CASE
    WHEN coalesce(v_guard, 0) = 0 THEN 'not included'
    ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
      || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
  END;
  v_managed := coalesce(v_draft.proposed_managed_business_number, false);
  IF v_managed THEN
    v_managed_text := 'Managed Business Number included at ' || admin_private.telloya_gbp_v1(999)
      || ' / month with 1,000 mobile routing minutes';
  ELSE
    v_managed_text := NULL;
  END IF;
  v_total_minor := coalesce(v_plan_amount, 0) + 999 * coalesce(v_guard, 0)
    + CASE WHEN v_managed THEN 999 ELSE 0 END;
  v_base_price := admin_private.telloya_gbp_v1(coalesce(v_plan_amount, 0));
  v_price := admin_private.telloya_gbp_v1(v_total_minor);
  v_composed := admin_private.telloya_offer_compose_v1(
    coalesce(v_enquiry_ref, 'TY-00-000000'),
    v_customer_name, v_plan_label, v_minutes_text, v_base_price, v_guard_text, v_price,
    v_custom_notes, true, NULL
  );
  v_fields := jsonb_build_object(
    'enquiryRef', coalesce(v_enquiry_ref, 'TY-00-000000'),
    'customerName', v_customer_name,
    'planLabel', v_plan_label,
    'minutesText', v_minutes_text,
    'basePrice', v_base_price,
    'guardText', v_guard_text,
    'managedNumberText', v_managed_text,
    'totalPrice', v_price,
    'customNotes', v_custom_notes,
    'draftEstimate', true,
    'reviewHref', NULL
  );
  RETURN jsonb_build_object(
    'status', 'ready',
    'previewOnly', true,
    'previewMode', 'draft_estimate',
    'sendable', false,
    'subject', v_composed->>'subject',
    'text', v_composed->>'text',
    'html', v_composed->>'html',
    'recipient', v_email,
    'composerVersion', 2,
    'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
    'composeFields', v_fields,
    'queued', false
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_offer_preview_v1(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_preview_v1(text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.telloya_offer_compose_context_v1(
  p_token text,
  p_subscription uuid,
  p_origin text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_sub public.commercial_subscriptions;
  v_link record;
  v_customer_name text;
  v_tier text;
  v_minutes integer;
  v_plan_amount integer;
  v_guard integer;
  v_plan_label text;
  v_minutes_text text;
  v_guard_text text;
  v_managed_text text;
  v_base_price text;
  v_price text;
  v_href text;
  v_custom_notes text := '';
  v_email_verified boolean := false;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL OR p_origin IS NULL OR p_origin !~ '^https://[a-z0-9.-]+$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF NOT FOUND OR v_sub.state IS DISTINCT FROM 'OFFERED' THEN
    RETURN jsonb_build_object('status', 'offer_not_open');
  END IF;
  SELECT * INTO v_link FROM admin_private.telloya_linked_offer_v1(v_sub.id) AS linked;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ineligible');
  END IF;
  SELECT full_name INTO v_customer_name FROM public.customers WHERE id = v_sub.customer_id;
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
  IF v_plan_label IS NULL OR v_plan_amount IS NULL THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured');
  END IF;
  SELECT coalesce(draft.custom_requirements, '') INTO v_custom_notes
  FROM public.onboarding_requests AS request
  LEFT JOIN admin_private.telloya_offer_drafts AS draft ON draft.onboarding_request_id = request.id
  WHERE request.commercial_subscription_id = v_sub.id
  ORDER BY request.created_at DESC
  LIMIT 1;
  v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text || ' AI receptionist minutes' END;
  v_guard_text := CASE
    WHEN v_guard = 0 THEN 'not included'
    ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
      || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
  END;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = v_sub.id
  ) THEN
    v_managed_text := 'Managed Business Number included at ' || admin_private.telloya_gbp_v1(999)
      || ' / month with 1,000 mobile routing minutes';
  ELSE
    v_managed_text := NULL;
  END IF;
  v_base_price := admin_private.telloya_gbp_v1(v_plan_amount);
  v_price := admin_private.telloya_gbp_v1(v_sub.amount_minor);
  v_email_verified := admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS TRUE;
  IF v_email_verified THEN
    v_href := p_origin || '/portal/onboarding/offer/' || v_sub.public_ref;
  ELSE
    v_href := p_origin || '/login/invite/ready';
  END IF;
  RETURN jsonb_build_object(
    'status', 'ready',
    'enquiryRef', v_link.enquiry_ref,
    'customerName', v_customer_name,
    'planLabel', v_plan_label,
    'minutesText', v_minutes_text,
    'basePrice', v_base_price,
    'guardText', v_guard_text,
    'managedNumberText', v_managed_text,
    'totalPrice', v_price,
    'customNotes', v_custom_notes,
    'draftEstimate', false,
    'reviewHref', v_href,
    'portalAccess', CASE WHEN v_email_verified THEN 'offer' ELSE 'invite' END,
    'composerVersion', 2,
    'composerContract', admin_private.telloya_offer_composer_contract_id_v1()
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_offer_compose_context_v1(text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_compose_context_v1(text, uuid, text)
  TO service_role;

COMMIT;
