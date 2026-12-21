BEGIN;
-- Owner-approved Telloya connection agreement TELLOYA-REVIEW-2026-12-20-C.
-- Additive repository source only. Not applied to DEV. Not applied to Production.
-- Do not replay this file. It does not rewrite an applied migration.
-- Historic TELLOYA-REVIEW-2026-11-28-B stays APPROVED. Issued and accepted
-- offers keep their snapshotted terms_ref and plan_version_id. Closing the
-- old plan window with effective_to does not withdraw an otherwise valid
-- issued -B offer whose plan this file cloned onto -C (successor
-- effective_from equals that closed plan's effective_to). A -B plan that
-- expired independently is not revived merely because a live same-shape -C
-- plan exists. Genuine expiry, withdrawal, retirement and supersession stay
-- in force. New Telloya offers created after this file is applied bind to -C.
-- Complete/Recovery plans are not rewritten.

CREATE OR REPLACE FUNCTION admin_private.commercial_agreement_confirmations_ok_v1(p_confirmations jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT p_confirmations IS NOT NULL
    AND jsonb_typeof(p_confirmations) = 'array'
    AND (
      SELECT count(*) = count(DISTINCT item ->> 'key')
      FROM jsonb_array_elements(p_confirmations) AS item
    )
    AND (
      SELECT coalesce(bool_and(
        jsonb_typeof(item) = 'object'
        AND (SELECT count(*) FROM jsonb_object_keys(item)) = 2
        AND item ? 'key'
        AND item ? 'label'
        AND jsonb_typeof(item -> 'key') = 'string'
        AND jsonb_typeof(item -> 'label') = 'string'
        AND (item ->> 'key') ~ '^[a-z][a-z0-9_]{0,31}$'
        AND char_length(btrim(item ->> 'label')) BETWEEN 10 AND 280
      ), true)
      FROM jsonb_array_elements(p_confirmations) AS item
    );
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_adopt_connection_agreement_v1()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  actor uuid;
  closed_at timestamptz;
  old_plan public.plan_versions;
  new_plan_id uuid;
  next_version integer;
  cloned integer := 0;
  v_body text := $telloya_c_body$### Telloya — Paid Service Agreement

**Between:** ProfileRelaunch Ltd (company number 17520826), registered in England and Wales, registered office 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom (`we`, `our`), providing the Telloya service, and the business named on the accepted offer (`you`, `your`). Notices about this agreement can be sent to contact@profilerelaunch.com.

**1. When the agreement begins**
1.1 Telloya is supplied only for the business, selected plan and operating location(s) expressly identified in the accepted written offer. An enquiry, demonstration, advertised price or draft offer does not create a subscription.
1.2 The agreement is formed when an authorised representative accepts the offer and the exact version of these terms shown with it. The monthly subscription and any initial payment are a separate part of the checkout process. A successful checkout return screen is not confirmation of payment or live activation.
1.3 If the accepted offer conflicts with general website information, the accepted offer and this agreement govern the purchased Telloya service. Changes to an already accepted order require a documented amendment or a new accepted offer.

**2. What Telloya provides**
2.1 Telloya is an AI receptionist configured for the named business. The standard Basic, Growth or Pro plan covers one operating location and one associated receptionist telephone number, subject to setup and number availability. A separately approved Custom quote may describe a different configuration. The accepted offer names the telephone connection method: either your existing number using call forwarding, or a Telloya Managed Business Number.
2.2 Standard setup is included. More complex or additional setup requires a separately agreed quote before it is charged.
2.3 A phone number reservation, a successful payment, or saved forwarding or routing instructions do not make the receptionist live. We will communicate the setup steps and confirm readiness. If the accepted offer keeps your existing number, you are responsible for enabling or disabling call forwarding through your own telephone provider when instructed. If the accepted offer includes Managed Business Number, we arrange a dedicated UK business number connected to the mobile you already use, and you do not configure call forwarding with your telephone provider for that connection method. When Managed Business Number is included, calls to the dedicated business number ring your existing mobile first. If you cannot answer, Telloya answers, subject to the AI receptionist minutes named on the offer. Once the mobile routing allowance is exhausted, calls route directly to the AI receptionist, subject to that same AI receptionist allowance.
2.4 Telloya is not an emergency, medical, legal or guaranteed-call-answering service. Do not rely on it as your sole way to receive urgent or safety-critical calls.

**3. Price, scope and included minutes**
3.1 The monthly subscription price is the GBP amount displayed in your accepted offer. The standard published base prices are Basic £49 (120 AI receptionist minutes), Growth £79 (300 AI receptionist minutes) and Pro £120 (500 AI receptionist minutes) per monthly billing period. Custom prices and AI receptionist minutes exist only where agreed in a separate approved quotation. AI receptionist minutes are not mobile routing minutes.
3.2 Optional Relaunch Guard is charged at £9.99 each month for each confirmed Guard location listed in your accepted offer. A Guard-only location does not receive a Telloya receptionist or its own receptionist telephone number. Optional Managed Business Number is charged at £9.99 each month when named on the accepted offer. It includes 1,000 mobile routing minutes in each monthly billing period. Those mobile routing minutes are a separate allowance from the AI receptionist minutes in clause 3.1. Unused mobile routing minutes expire at the end of the period and do not roll over. Additional AI receptionist minutes do not increase the mobile routing allowance.
3.3 The accepted offer identifies your plan, location coverage, any Guard quantity, whether Managed Business Number is included, and the total. Enquiry selections or expressions of interest do not constitute a purchase. Unused AI receptionist minutes expire at the end of the period and do not roll over.
3.4 The accepted offer does not authorise a later charge for an unapproved additional location, additional number or complex setup. Any such change requires a documented offer and your acceptance.

**4. Additional minutes and spending limits**
4.1 Additional AI receptionist minutes are priced at £0.25 per minute, but we may charge for them only if you expressly opt in and accept a hard monetary spending cap for the relevant billing period. The cap is a maximum amount you authorise, not an amount automatically charged. Optional extra AI receptionist minutes do not purchase additional mobile routing minutes and do not increase the mobile routing allowance.
4.2 We will not charge overage until the metering, cap enforcement and invoicing rules relevant to your plan have been verified and communicated to you. If capped overage has not been activated, we may pause service after the included allowance rather than incur unauthorised charges.
4.3 The treatment of part-used minutes will be confirmed before any such overage charging becomes active. We will not apply an undisclosed rounding method to make a charge.

**5. Payment, renewal and tax**
5.1 You consent to the recurring monthly GBP subscription amount shown on the accepted offer. Once the initial invoice payment is verified, the subscription and setup journey may proceed. Payment by itself does not promise immediate live activation.
5.2 The subscription renews monthly until cancelled in accordance with section 6. We will not silently increase an accepted subscription amount, add Guard locations, or add or remove Managed Business Number without the necessary accepted change.
5.3 ProfileRelaunch Ltd is currently not UK VAT-registered. No UK VAT is added while that status and treatment remain applicable. This does not mean the supply is legally exempt or zero-rated. International paid orders are subject to separate country-specific eligibility and tax confirmation before payment.
5.4 Your bank or payment provider may impose currency conversion charges where you pay from a non-GBP account; we do not control those fees.

**6. Cancellation, service failure and refunds**
6.1 You may request cancellation at any time. The usual cancellation takes effect at the end of the period you have already paid for; there is no additional cancellation fee. Until self-service cancellation is available, send a cancellation request to contact@profilerelaunch.com and we will confirm the recorded request and effective date.
6.2 There is no automatic pro-rata refund merely because you cancel during a paid period. This does not remove any refund, credit or other remedy required by applicable law or resulting from a service failure for which we are responsible.
6.3 Either party may terminate for a material breach that is not remedied within 14 days after written notice, unless the nature of the breach or law requires a different response. Any accrued fees and rights that should survive termination remain unaffected.

**7. Availability and support**
7.1 Telloya may be unavailable because of telephone carriers, forwarding configuration, voice-provider services, the internet, maintenance or other interruptions. We will use reasonable care and skill in providing the contracted service but do not promise uninterrupted availability.
7.2 There is no guaranteed callback time, call-answering percentage or service-credit schedule unless one is specifically included in your accepted offer. If we do not perform the contracted service properly, you may contact us about a remedy without losing statutory rights.
7.3 Support and complaints: contact@profilerelaunch.com; include the relevant business, subscription reference and description of the issue.

**8. Responsibilities**
8.1 The person accepting confirms they are authorised to bind the business. You will provide accurate business information, confirm that your use and telephone connection arrangements are lawful, and inform us promptly of material changes.
8.2 You are responsible for your own carrier subscription, outgoing call charges and decisions following a lead summary. If the accepted offer keeps your existing number, you remain responsible for that telephone service and for switching forwarding on or off at that provider when instructed. If the accepted offer includes Managed Business Number, you remain responsible for the mobile that rings first and you do not configure call forwarding for the dedicated business number. Do not ask the receptionist to make misleading claims or collect unnecessary sensitive personal information.
8.3 We remain responsible for the service obligations we have accepted, even where we use contracted technical providers to deliver parts of the service.

**9. Personal data and AI calls**
9.1 Telloya uses an AI voice. Before live operation, we will put in place the applicable caller disclosures and data protection information for your service, including how a caller can access the relevant privacy information.
9.2 Our intended ProfileRelaunch retention policy for Telloya is structured lead details and summaries only, not full call audio or transcripts in our own systems. Lead details and summaries are kept for 90 days unless a valid erasure request or documented legal hold requires otherwise. Caller data is not authorised for AI-model training.
9.3 A separate Telloya privacy supplement and, where required, a data-processing agreement will explain the roles, rights, third-party provider processing and any international transfers. Third-party provider settings and safeguards must be verified before the relevant live processing begins.
9.4 Nothing in these terms authorises unlawful recording or use of personal data.

**10. Confidentiality and intellectual property**
10.1 Each party will keep the other's non-public business information confidential, except where disclosure is required for delivery, professional advisers or law. The obligation does not cover information independently known or publicly available through no breach.
10.2 Each party retains ownership of its pre-existing materials and know-how. You may use your own lead information for your business. We will not use your business name or calls in public marketing without your permission.

**11. Liability**
11.1 Neither party limits liability that cannot lawfully be limited, including for death or personal injury caused by negligence, fraud or fraudulent misrepresentation.
11.2 Subject to section 11.1 and applicable law, ProfileRelaunch's total liability arising from this Telloya subscription is limited to the greater of £1,000 or twice the subscription fees you paid for this Telloya service in the 12 months before the event giving rise to the claim.
11.3 Subject to section 11.1 and any mandatory rights, we do not compensate for indirect or consequential losses, except where a loss cannot lawfully be excluded.

**12. Law, changes and remaining terms**
12.1 This agreement is governed by the law of England and Wales. The courts of England and Wales have jurisdiction, without removing any non-excludable right to bring proceedings elsewhere.
12.2 We do not change the agreed fee or operative agreement text for an existing accepted subscription merely by changing website wording. Material changes require the applicable agreed procedure and notice.
12.3 If any clause is unenforceable, the rest remains effective. Delaying enforcement does not waive a right. A person not party to this contract has no right to enforce it under the Contracts (Rights of Third Parties) Act 1999, where applicable.
$telloya_c_body$;
  v_cancel text := $telloya_c_cancel$**6. Cancellation, service failure and refunds**
6.1 You may request cancellation at any time. The usual cancellation takes effect at the end of the period you have already paid for; there is no additional cancellation fee. Until self-service cancellation is available, send a cancellation request to contact@profilerelaunch.com and we will confirm the recorded request and effective date.
6.2 There is no automatic pro-rata refund merely because you cancel during a paid period. This does not remove any refund, credit or other remedy required by applicable law or resulting from a service failure for which we are responsible.
6.3 Either party may terminate for a material breach that is not remedied within 14 days after written notice, unless the nature of the breach or law requires a different response. Any accrued fees and rights that should survive termination remain unaffected.$telloya_c_cancel$;
  v_title text := $telloya_c_title$Telloya — Paid Service Agreement$telloya_c_title$;
  v_ref text := $telloya_c_ref$TELLOYA-REVIEW-2026-12-20-C$telloya_c_ref$;
  v_confirmations jsonb := $telloya_c_confirm$[{"key":"business_authority","label":"I can accept this subscription for the business named on this offer."},{"key":"recurring_payment","label":"I agree to the monthly GBP price shown on this offer."},{"key":"connection_duty","label":"I will follow the telephone connection method named on this offer. If it keeps my existing number, I will forward calls only when Telloya asks. If it includes Managed Business Number, I will not configure call forwarding with my telephone provider."}]$telloya_c_confirm$::jsonb;
BEGIN
  SELECT coalesce(
    (
      SELECT agreement.approved_by
      FROM public.commercial_agreement_versions AS agreement
      WHERE agreement.product_code = 'TELLOYA'
        AND agreement.version_ref = 'TELLOYA-REVIEW-2026-11-28-B'
        AND agreement.status = 'APPROVED'
      LIMIT 1
    ),
    (
      SELECT plan.approved_by
      FROM public.plan_versions AS plan
      WHERE plan.product_code = 'TELLOYA'
        AND plan.status = 'APPROVED'
        AND plan.approved_by IS NOT NULL
      LIMIT 1
    ),
    'c12c2020-0000-4000-8000-20261220000c'::uuid
  )
  INTO actor;

  IF NOT EXISTS (
    SELECT 1
    FROM public.product_catalogue AS catalogue
    WHERE catalogue.code = 'TELLOYA'
  ) THEN
    RETURN jsonb_build_object(
      'status', 'ok',
      'versionRef', v_ref,
      'clonedPlans', 0
    );
  END IF;

  INSERT INTO public.commercial_agreement_versions(
    product_code, version_ref, title, body_text, cancellation_text, content_hash,
    required_confirmations, status, approved_by, approved_at
  )
  SELECT
    'TELLOYA',
    v_ref,
    v_title,
    v_body,
    v_cancel,
    admin_private.commercial_agreement_hash_v1('TELLOYA', v_ref, v_title, v_body, v_cancel, v_confirmations),
    v_confirmations,
    'APPROVED',
    actor,
    pg_catalog.now()
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.commercial_agreement_versions AS existing
    WHERE existing.product_code = 'TELLOYA'
      AND existing.version_ref = v_ref
  );

  FOR old_plan IN
    SELECT *
    FROM public.plan_versions AS plan
    WHERE plan.product_code = 'TELLOYA'
      AND plan.status = 'APPROVED'
      AND plan.terms_ref = 'TELLOYA-REVIEW-2026-11-28-B'
      AND (plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now())
    ORDER BY plan.tier_code NULLS FIRST, plan.version_number
  LOOP
    IF EXISTS (
      SELECT 1
      FROM public.plan_versions AS live
      WHERE live.product_code = 'TELLOYA'
        AND live.status = 'APPROVED'
        AND live.terms_ref = v_ref
        AND live.tier_code IS NOT DISTINCT FROM old_plan.tier_code
        AND (live.effective_to IS NULL OR live.effective_to > pg_catalog.now())
    ) THEN
      CONTINUE;
    END IF;

    closed_at := pg_catalog.clock_timestamp();
    UPDATE public.plan_versions
    SET effective_to = closed_at
    WHERE id = old_plan.id
      AND (effective_to IS NULL OR effective_to > closed_at);

    SELECT coalesce(max(plan.version_number), 0) + 1
    INTO next_version
    FROM public.plan_versions AS plan
    WHERE plan.product_code = 'TELLOYA';

    INSERT INTO public.plan_versions(
      product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
      amount_minor, tax_behaviour, terms_ref
    ) VALUES (
      'TELLOYA', next_version, old_plan.tier_code, 'DRAFT', closed_at, old_plan.billing_cadence, old_plan.currency,
      old_plan.amount_minor, old_plan.tax_behaviour, v_ref
    )
    RETURNING id INTO new_plan_id;

    INSERT INTO public.plan_components(plan_version_id, component_code, quantity_limit, scope)
    SELECT new_plan_id, piece.component_code, piece.quantity_limit, piece.scope
    FROM public.plan_components AS piece
    WHERE piece.plan_version_id = old_plan.id;

    INSERT INTO public.commercial_plan_conditions(
      plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
      base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
      status, approved_by, approved_at
    )
    SELECT
      new_plan_id,
      conditions.tier_code,
      conditions.tier_label,
      conditions.included_minutes,
      conditions.minutes_rollover,
      conditions.base_amount_minor,
      conditions.guard_unit_amount_minor,
      conditions.overage_rate_minor,
      conditions.content_hash,
      'APPROVED',
      coalesce(conditions.approved_by, actor),
      pg_catalog.now()
    FROM public.commercial_plan_conditions AS conditions
    WHERE conditions.plan_version_id = old_plan.id
      AND conditions.status IN ('APPROVED', 'RETIRED');

    UPDATE public.plan_versions
    SET status = 'APPROVED', approved_by = coalesce(old_plan.approved_by, actor), approved_at = pg_catalog.now()
    WHERE id = new_plan_id;

    cloned := cloned + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'ok',
    'versionRef', v_ref,
    'clonedPlans', cloned
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_adopt_connection_agreement_v1() FROM PUBLIC, anon, authenticated, service_role;


-- Issued Telloya offers stay eligible when this file closed their plan window
-- by cloning that exact plan onto TELLOYA-REVIEW-2026-12-20-C (successor
-- effective_from equals the closed plan's effective_to). A -B plan that
-- expired independently is not revived merely because a live same-shape -C
-- plan exists. Withdrawal, retirement and supersession are unchanged. New
-- offers still bind to -C.
CREATE OR REPLACE FUNCTION admin_private.commercial_issued_offer_plan_window_ok_v1(
  p_plan_id uuid,
  p_subscription_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  plan public.plan_versions;
  sub public.commercial_subscriptions;
BEGIN
  IF p_plan_id IS NULL OR p_subscription_id IS NULL THEN
    RETURN false;
  END IF;
  SELECT * INTO plan FROM public.plan_versions WHERE id = p_plan_id;
  IF plan.id IS NULL THEN
    RETURN false;
  END IF;
  IF plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now() THEN
    RETURN true;
  END IF;

  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription_id;
  IF sub.id IS NULL
    OR sub.plan_version_id IS DISTINCT FROM plan.id
    OR sub.state IS DISTINCT FROM 'OFFERED'
    OR sub.terms_ref IS DISTINCT FROM 'TELLOYA-REVIEW-2026-11-28-B'
    OR plan.status IS DISTINCT FROM 'APPROVED'
    OR plan.product_code IS DISTINCT FROM 'TELLOYA'
    OR plan.terms_ref IS DISTINCT FROM 'TELLOYA-REVIEW-2026-11-28-B'
  THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.plan_versions AS successor
    JOIN public.commercial_agreement_versions AS issued
      ON issued.product_code = 'TELLOYA'
     AND issued.version_ref = sub.terms_ref
     AND issued.status = 'APPROVED'
    JOIN public.commercial_agreement_versions AS live
      ON live.product_code = 'TELLOYA'
     AND live.version_ref = successor.terms_ref
     AND live.status = 'APPROVED'
    WHERE successor.product_code = 'TELLOYA'
      AND successor.tier_code IS NOT DISTINCT FROM plan.tier_code
      AND successor.status = 'APPROVED'
      AND successor.id IS DISTINCT FROM plan.id
      AND successor.terms_ref = 'TELLOYA-REVIEW-2026-12-20-C'
      AND successor.amount_minor IS NOT DISTINCT FROM plan.amount_minor
      AND successor.tax_behaviour IS NOT DISTINCT FROM plan.tax_behaviour
      AND successor.billing_cadence IS NOT DISTINCT FROM plan.billing_cadence
      AND successor.currency IS NOT DISTINCT FROM plan.currency
      AND successor.effective_from IS NOT DISTINCT FROM plan.effective_to
      AND successor.effective_from <= pg_catalog.now()
      AND (successor.effective_to IS NULL OR successor.effective_to > pg_catalog.now())
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_issued_offer_plan_window_ok_v1(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_offer_classify_v1(p_customer uuid, p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  plan public.plan_versions;
  agreement public.commercial_agreement_versions;
  conditions public.commercial_plan_conditions;
  req public.onboarding_requests;
  membership text;
  business_name text;
  locations jsonb;
  services jsonb;
  kind text;
  total_minor integer;
  guard_quantity integer;
  conditions_view jsonb;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM p_customer THEN
    RETURN jsonb_build_object('kind', 'unavailable');
  END IF;
  SELECT status INTO membership
  FROM public.business_memberships
  WHERE customer_id = p_customer AND business_id = sub.business_id;
  IF membership IS DISTINCT FROM 'verified' THEN
    RETURN jsonb_build_object('kind', 'unavailable', 'reason', 'authority');
  END IF;
  SELECT * INTO req
  FROM public.onboarding_requests
  WHERE commercial_subscription_id = sub.id
    AND customer_id = p_customer
    AND business_id = sub.business_id
  ORDER BY created_at ASC, id ASC
  LIMIT 1;
  IF req.id IS NULL OR req.product_code NOT IN ('TELLOYA', 'COMPLETE') THEN
    RETURN jsonb_build_object('kind', 'unavailable');
  END IF;
  SELECT display_name INTO business_name FROM public.businesses WHERE id = sub.business_id;
  locations := admin_private.commercial_offer_locations_v1(req.id, sub.business_id);
  services := admin_private.commercial_offer_services_v1(sub.id);
  SELECT * INTO plan FROM public.plan_versions WHERE id = sub.plan_version_id;

  IF sub.state = 'CANCELED' OR sub.state = 'ENDED' OR req.state IN ('DECLINED', 'CLOSED') THEN
    kind := 'withdrawn';
  ELSIF sub.state IN ('ACCEPTED', 'PAYMENT_PENDING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END') THEN
    kind := 'accepted';
  ELSIF sub.state IS DISTINCT FROM 'OFFERED' THEN
    kind := 'unavailable';
  ELSIF plan.id IS NULL THEN
    kind := 'unavailable';
  ELSIF plan.status = 'RETIRED' THEN
    kind := 'superseded';
  ELSIF NOT admin_private.commercial_issued_offer_plan_window_ok_v1(plan.id, sub.id) THEN
    kind := 'expired';
  ELSIF plan.status IS DISTINCT FROM 'APPROVED'
    OR plan.product_code IS DISTINCT FROM req.product_code
    OR plan.effective_from > pg_catalog.now()
    OR (
      plan.amount_minor IS DISTINCT FROM sub.amount_minor
      AND sub.amount_minor IS DISTINCT FROM admin_private.commercial_billable_amount_v1(sub.id)
    )
    OR plan.tax_behaviour IS DISTINCT FROM sub.tax_behaviour
    OR plan.billing_cadence IS DISTINCT FROM sub.cadence_snapshot
    OR plan.terms_ref IS DISTINCT FROM sub.terms_ref
    OR plan.currency IS DISTINCT FROM sub.currency
    OR sub.grant_kind IS DISTINCT FROM 'BILLABLE'
  THEN
    kind := 'changed';
  ELSE
    SELECT * INTO agreement
    FROM public.commercial_agreement_versions
    WHERE product_code = plan.product_code
      AND version_ref = plan.terms_ref
      AND status = 'APPROVED';
    IF agreement.id IS NULL THEN
      kind := 'terms_pending';
    ELSE
      SELECT * INTO conditions
      FROM public.commercial_plan_conditions
      WHERE plan_version_id = plan.id
        AND status = 'APPROVED';
      SELECT coalesce(sum(item.quantity), 0) INTO guard_quantity
      FROM public.commercial_subscription_items AS item
      WHERE item.subscription_id = sub.id
        AND item.component_code = 'GUARD';
      IF conditions.id IS NULL THEN
        kind := 'conditions_pending';
      ELSIF guard_quantity > 0 AND conditions.guard_unit_amount_minor IS NULL THEN
        kind := 'changed';
      ELSIF conditions.base_amount_minor
        + coalesce(conditions.guard_unit_amount_minor, 0) * guard_quantity
        + coalesce((
            SELECT managed.amount_minor
            FROM admin_private.commercial_offer_managed_number managed
            WHERE managed.subscription_id = sub.id
          ), 0)
        IS DISTINCT FROM sub.amount_minor THEN
        kind := 'changed';
      ELSE
        kind := 'eligible';
        conditions_view := jsonb_build_object(
          'tier', conditions.tier_label,
          'includedMinutes', to_jsonb(conditions.included_minutes),
          'minutesRollover', conditions.minutes_rollover,
          'baseAmountMinor', conditions.base_amount_minor,
          'guardIncluded', guard_quantity > 0,
          'guardUnitMinor', to_jsonb(conditions.guard_unit_amount_minor),
          'guardQuantity', guard_quantity,
          'overagePermitted', conditions.overage_rate_minor IS NOT NULL,
          'overageRateMinor', to_jsonb(conditions.overage_rate_minor)
        );
        IF EXISTS (
          SELECT 1 FROM admin_private.commercial_offer_managed_number managed
          WHERE managed.subscription_id = sub.id
        ) THEN
          conditions_view := conditions_view || jsonb_build_object(
            'managedBusinessNumberIncluded', true,
            'managedBusinessNumberMinor', 999,
            'managedRoutingMinutes', 1000
          );
        END IF;
      END IF;
    END IF;
  END IF;

  IF kind = 'accepted' THEN
    RETURN (
      SELECT jsonb_build_object(
        'kind', 'accepted',
        'subscriptionState', sub.state,
        'offerRef', sub.public_ref,
        'offerVersion', acceptance.subscription_record_version,
        'product', CASE acceptance.product_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Complete' END,
        'productCode', acceptance.product_code,
        'businessName', acceptance.terms_snapshot ->> 'businessName',
        'locations', coalesce(acceptance.terms_snapshot -> 'locations', '[]'::jsonb),
        'guardLocations', coalesce(acceptance.terms_snapshot -> 'guardLocations', '[]'::jsonb),
        'services', coalesce(acceptance.terms_snapshot -> 'services', '[]'::jsonb),
        'priceMinor', acceptance.amount_minor,
        'currency', acceptance.currency,
        'taxBehaviour', acceptance.tax_behaviour,
        'taxMinor', acceptance.tax_amount_minor,
        'totalMinor', CASE
          WHEN acceptance.tax_behaviour = 'EXCLUSIVE' THEN acceptance.amount_minor + acceptance.tax_amount_minor
          ELSE acceptance.amount_minor
        END,
        'cadence', acceptance.cadence,
        'recurring', acceptance.cadence <> 'ONCE',
        'agreement', jsonb_build_object(
          'title', acceptance.agreement_title,
          'body', acceptance.agreement_body,
          'cancellation', acceptance.cancellation_text,
          'versionRef', acceptance.agreement_version_ref,
          'confirmations', coalesce(acceptance.terms_snapshot -> 'confirmations', '[]'::jsonb)
        ),
        'conditions', (
          jsonb_build_object(
            'tier', acceptance.plan_tier,
            'includedMinutes', to_jsonb(acceptance.included_minutes),
            'minutesRollover', acceptance.minutes_rollover,
            'baseAmountMinor', acceptance.base_amount_minor,
            'guardIncluded', acceptance.guard_included,
            'guardUnitMinor', to_jsonb(acceptance.guard_unit_amount_minor),
            'guardQuantity', acceptance.guard_quantity,
            'overagePermitted', acceptance.overage_permitted,
            'overageRateMinor', to_jsonb(acceptance.overage_rate_minor),
            'overageOptIn', acceptance.overage_opt_in,
            'overageCapMinor', to_jsonb(acceptance.overage_cap_minor)
          ) || CASE WHEN EXISTS (
            SELECT 1 FROM admin_private.commercial_offer_managed_number managed
            WHERE managed.subscription_id = sub.id
          ) THEN jsonb_build_object(
            'managedBusinessNumberIncluded', true,
            'managedBusinessNumberMinor', 999,
            'managedRoutingMinutes', 1000
          ) ELSE '{}'::jsonb END
        ),
        'agreementHash', acceptance.agreement_content_hash,
        'acceptedAt', acceptance.accepted_at,
        'subscriptionId', sub.id
      )
      FROM public.commercial_offer_acceptances AS acceptance
      WHERE acceptance.subscription_id = sub.id
        AND acceptance.customer_id = p_customer
    );
  END IF;

  total_minor := CASE
    WHEN sub.tax_behaviour = 'EXCLUSIVE' THEN sub.amount_minor + coalesce(sub.tax_amount_minor, 0)
    ELSE sub.amount_minor
  END;

  RETURN jsonb_build_object(
    'kind', kind,
    'offerRef', sub.public_ref,
    'offerVersion', sub.record_version,
    'product', CASE req.product_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Complete' END,
    'productCode', req.product_code,
    'businessName', business_name,
    'locations', locations,
    'services', services,
    'priceMinor', CASE WHEN kind = 'eligible' THEN sub.amount_minor ELSE NULL END,
    'currency', CASE WHEN kind = 'eligible' THEN sub.currency ELSE NULL END,
    'taxBehaviour', CASE WHEN kind = 'eligible' THEN sub.tax_behaviour ELSE NULL END,
    'taxMinor', CASE WHEN kind = 'eligible' THEN to_jsonb(sub.tax_amount_minor) ELSE 'null'::jsonb END,
    'totalMinor', CASE WHEN kind = 'eligible' THEN total_minor ELSE NULL END,
    'cadence', CASE WHEN kind = 'eligible' THEN sub.cadence_snapshot ELSE NULL END,
    'recurring', CASE WHEN kind = 'eligible' THEN sub.cadence_snapshot <> 'ONCE' ELSE NULL END,
    'agreement', CASE WHEN kind = 'eligible' THEN jsonb_build_object(
      'title', agreement.title,
      'body', agreement.body_text,
      'cancellation', agreement.cancellation_text,
      'versionRef', agreement.version_ref,
      'confirmations', agreement.required_confirmations
    ) ELSE NULL END,
    'conditions', CASE WHEN kind = 'eligible' THEN conditions_view ELSE NULL END,
    'conditionsId', CASE WHEN kind = 'eligible' THEN conditions.id ELSE NULL END,
    'conditionsVersion', CASE WHEN kind = 'eligible' THEN conditions.record_version ELSE NULL END,
    'agreementHash', CASE WHEN kind = 'eligible' THEN agreement.content_hash ELSE NULL END,
    'agreementId', CASE WHEN kind = 'eligible' THEN agreement.id ELSE NULL END,
    'guardLocations', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'locationId', location.id,
        'locationName', coalesce(nullif(pg_catalog.btrim(location.location_name), ''), 'Selected location')
      ) ORDER BY location.location_name, location.id)
      FROM admin_private.commercial_offer_guard_locations chosen
      JOIN public.locations location ON location.id = chosen.location_id
      WHERE chosen.subscription_id = sub.id
    ), '[]'::jsonb),
    'planVersionId', sub.plan_version_id,
    'subscriptionId', sub.id
  );
END;
$$;
CREATE OR REPLACE FUNCTION public.customer_portal_commercial_offer_command_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_data jsonb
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
  email text;
  sub public.commercial_subscriptions;
  classified jsonb;
  fingerprint text;
  prior admin_private.customer_commercial_command_receipts;
  expected_confirmations jsonb;
  submitted_confirmations jsonb;
  result jsonb;
  acceptance_id uuid;
  accepted_stamp timestamptz;
  locked_plan public.plan_versions;
  locked_conditions public.commercial_plan_conditions;
  submitted_conditions jsonb;
  overage_opt_in boolean;
  overage_cap integer;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL OR (sess ->> 'authUserId') IS NULL OR (sess ->> 'email') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  actor := (sess ->> 'authUserId')::uuid;
  email := sess ->> 'email';
  IF p_request IS NULL OR p_selector IS NULL OR p_selector !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF (
    SELECT count(*) FROM jsonb_object_keys(p_data)
  ) <> 10
    OR NOT (
      p_data ? 'offerVersion' AND p_data ? 'priceMinor' AND p_data ? 'taxBehaviour'
      AND p_data ? 'taxMinor' AND p_data ? 'cadence' AND p_data ? 'agreementRef'
      AND p_data ? 'agreementAccepted' AND p_data ? 'recurringConsent' AND p_data ? 'confirmations'
      AND p_data ? 'conditions'
    )
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := p_selector || '|' || p_data::text;
  SELECT * INTO prior
  FROM admin_private.customer_commercial_command_receipts
  WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;

  SELECT * INTO sub
  FROM public.commercial_subscriptions
  WHERE public_ref = p_selector
  FOR UPDATE;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('commercial-offer:' || sub.id::text, 1));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = sub.id FOR UPDATE;
  -- Lock order: this subscription, then its plan_versions row, then the approved
  -- commercial_plan_conditions row, then the approved agreement. A retirement or
  -- amendment locks plan_versions and does not lock a subscription before that
  -- plan row, so the two transactions cannot deadlock. A retirement that commits
  -- before this plan lock is visible to the recheck below.
  SELECT * INTO locked_plan
  FROM public.plan_versions
  WHERE id = sub.plan_version_id
  FOR UPDATE;
  classified := admin_private.commercial_offer_classify_v1(customer, sub.id);
  IF classified IS NULL OR classified ->> 'kind' IS NULL OR classified ->> 'kind' = 'unavailable' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF classified ->> 'kind' IS DISTINCT FROM 'eligible' AND classified ->> 'kind' IS DISTINCT FROM 'accepted' THEN
    result := jsonb_build_object('status', classified ->> 'kind', 'offerRef', classified ->> 'offerRef');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  IF jsonb_typeof(p_data -> 'offerVersion') <> 'number'
    OR jsonb_typeof(p_data -> 'priceMinor') <> 'number'
    OR jsonb_typeof(p_data -> 'taxBehaviour') <> 'string'
    OR jsonb_typeof(p_data -> 'cadence') <> 'string'
    OR jsonb_typeof(p_data -> 'agreementRef') <> 'string'
    OR jsonb_typeof(p_data -> 'agreementAccepted') <> 'boolean'
    OR jsonb_typeof(p_data -> 'recurringConsent') <> 'boolean'
    OR jsonb_typeof(p_data -> 'confirmations') <> 'object'
    OR (p_data ->> 'agreementAccepted')::boolean IS DISTINCT FROM true
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF classified ->> 'kind' = 'accepted' THEN
    SELECT coalesce(jsonb_object_agg(item ->> 'key', true), '{}'::jsonb)
    INTO expected_confirmations
    FROM jsonb_array_elements(coalesce(classified -> 'agreement' -> 'confirmations', '[]'::jsonb)) AS item;
    IF (p_data ->> 'offerVersion')::integer IS DISTINCT FROM (classified ->> 'offerVersion')::integer
      OR (p_data ->> 'priceMinor')::integer IS DISTINCT FROM (classified ->> 'priceMinor')::integer
      OR p_data ->> 'taxBehaviour' IS DISTINCT FROM classified ->> 'taxBehaviour'
      OR (p_data ->> 'taxMinor') IS DISTINCT FROM (classified ->> 'taxMinor')
      OR p_data ->> 'cadence' IS DISTINCT FROM classified ->> 'cadence'
      OR p_data ->> 'agreementRef' IS DISTINCT FROM classified -> 'agreement' ->> 'versionRef'
      OR (p_data -> 'confirmations') IS DISTINCT FROM expected_confirmations
      OR (p_data -> 'conditions') IS DISTINCT FROM (classified -> 'conditions')
      OR ((p_data ->> 'recurringConsent')::boolean IS DISTINCT FROM true AND (classified ->> 'recurring')::boolean)
      OR ((p_data ->> 'recurringConsent')::boolean AND NOT (classified ->> 'recurring')::boolean)
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    result := jsonb_build_object(
      'status', 'success',
      'existing', true,
      'offerRef', classified ->> 'offerRef',
      'acceptedAt', classified ->> 'acceptedAt'
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  IF (p_data ->> 'offerVersion')::integer IS DISTINCT FROM sub.record_version
    OR (p_data ->> 'priceMinor')::integer IS DISTINCT FROM sub.amount_minor
    OR p_data ->> 'taxBehaviour' IS DISTINCT FROM sub.tax_behaviour
    OR p_data ->> 'cadence' IS DISTINCT FROM sub.cadence_snapshot
    OR p_data ->> 'agreementRef' IS DISTINCT FROM classified -> 'agreement' ->> 'versionRef'
    OR (
      sub.tax_amount_minor IS NULL AND jsonb_typeof(p_data -> 'taxMinor') <> 'null'
    )
    OR (
      sub.tax_amount_minor IS NOT NULL
      AND (p_data ->> 'taxMinor')::integer IS DISTINCT FROM sub.tax_amount_minor
    )
  THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  IF locked_plan.id IS NULL
    OR locked_plan.status IS DISTINCT FROM 'APPROVED'
    OR locked_plan.product_code IS DISTINCT FROM classified ->> 'productCode'
    OR locked_plan.effective_from > pg_catalog.now()
    OR NOT admin_private.commercial_issued_offer_plan_window_ok_v1(locked_plan.id, sub.id)
    OR (
      locked_plan.amount_minor IS DISTINCT FROM sub.amount_minor
      AND sub.amount_minor IS DISTINCT FROM admin_private.commercial_billable_amount_v1(sub.id)
    )
    OR locked_plan.tax_behaviour IS DISTINCT FROM sub.tax_behaviour
    OR locked_plan.billing_cadence IS DISTINCT FROM sub.cadence_snapshot
    OR locked_plan.terms_ref IS DISTINCT FROM sub.terms_ref
    OR locked_plan.currency IS DISTINCT FROM sub.currency
  THEN
    result := jsonb_build_object(
      'status', CASE
        WHEN locked_plan.status = 'RETIRED' THEN 'superseded'
        WHEN NOT admin_private.commercial_issued_offer_plan_window_ok_v1(locked_plan.id, sub.id) THEN 'expired'
        ELSE 'changed'
      END,
      'offerRef', sub.public_ref
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  SELECT * INTO locked_conditions
  FROM public.commercial_plan_conditions
  WHERE id = (classified ->> 'conditionsId')::uuid
    AND plan_version_id = locked_plan.id
    AND status = 'APPROVED'
  FOR UPDATE;
  IF NOT FOUND THEN
    result := jsonb_build_object('status', 'conditions_pending', 'offerRef', sub.public_ref);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  submitted_conditions := p_data -> 'conditions';
  IF jsonb_typeof(submitted_conditions) <> 'object'
    OR (
      SELECT count(*) FROM jsonb_object_keys(submitted_conditions)
    ) NOT IN (11, 14)
    OR NOT (
      submitted_conditions ? 'tier' AND submitted_conditions ? 'includedMinutes'
      AND submitted_conditions ? 'minutesRollover' AND submitted_conditions ? 'baseAmountMinor'
      AND submitted_conditions ? 'guardIncluded' AND submitted_conditions ? 'guardUnitMinor'
      AND submitted_conditions ? 'guardQuantity' AND submitted_conditions ? 'overagePermitted'
      AND submitted_conditions ? 'overageRateMinor' AND submitted_conditions ? 'overageOptIn'
      AND submitted_conditions ? 'overageCapMinor'
    )
    OR (
      (SELECT count(*) FROM jsonb_object_keys(submitted_conditions)) = 14
      AND NOT (
        submitted_conditions ? 'managedBusinessNumberIncluded'
        AND submitted_conditions ? 'managedBusinessNumberMinor'
        AND submitted_conditions ? 'managedRoutingMinutes'
      )
    )
    OR jsonb_typeof(submitted_conditions -> 'overageOptIn') <> 'boolean'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF (submitted_conditions - 'overageOptIn' - 'overageCapMinor') IS DISTINCT FROM (classified -> 'conditions') THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  overage_opt_in := (submitted_conditions ->> 'overageOptIn')::boolean;
  IF overage_opt_in THEN
    IF (classified -> 'conditions' ->> 'overagePermitted')::boolean IS DISTINCT FROM true
      OR jsonb_typeof(submitted_conditions -> 'overageCapMinor') <> 'number'
      OR (submitted_conditions ->> 'overageCapMinor') !~ '^[0-9]+$'
      OR (submitted_conditions ->> 'overageCapMinor')::integer < 1
      OR (submitted_conditions ->> 'overageCapMinor')::integer > 100000000
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    overage_cap := (submitted_conditions ->> 'overageCapMinor')::integer;
  ELSE
    IF jsonb_typeof(submitted_conditions -> 'overageCapMinor') <> 'null' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    overage_cap := NULL;
  END IF;

  IF sub.cadence_snapshot IN ('MONTH', 'YEAR') AND (p_data ->> 'recurringConsent')::boolean IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF sub.cadence_snapshot = 'ONCE' AND (p_data ->> 'recurringConsent')::boolean THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT coalesce(jsonb_object_agg(item ->> 'key', true), '{}'::jsonb)
  INTO expected_confirmations
  FROM jsonb_array_elements(coalesce(classified -> 'agreement' -> 'confirmations', '[]'::jsonb)) AS item;
  submitted_confirmations := p_data -> 'confirmations';
  IF submitted_confirmations IS DISTINCT FROM expected_confirmations THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_each(submitted_confirmations) AS entered
    WHERE jsonb_typeof(entered.value) <> 'boolean' OR (entered.value)::text <> 'true'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  PERFORM 1
  FROM public.commercial_agreement_versions
  WHERE id = (classified ->> 'agreementId')::uuid
    AND status = 'APPROVED'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'terms_pending', 'offerRef', sub.public_ref);
  END IF;

  UPDATE public.commercial_subscriptions
  SET state = 'ACCEPTED'
  WHERE id = sub.id
    AND state = 'OFFERED'
    AND record_version = sub.record_version
    AND customer_id = customer;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;

  INSERT INTO public.commercial_offer_acceptances(
    request_id, subscription_id, customer_id, business_id, product_code, plan_version_id,
    agreement_version_id, agreement_version_ref, agreement_content_hash, agreement_title,
    agreement_body, cancellation_text, terms_snapshot, amount_minor, currency, tax_behaviour,
    tax_amount_minor, cadence, subscription_record_version, recurring_consent_at,
    plan_tier, included_minutes, minutes_rollover, base_amount_minor,
    guard_included, guard_unit_amount_minor, guard_quantity,
    managed_business_number_included, managed_business_number_amount_minor, managed_routing_minutes,
    overage_permitted, overage_rate_minor, overage_opt_in, overage_cap_minor, overage_consent_at,
    conditions_id, conditions_record_version, confirmations,
    email_snapshot, actor_customer_id, auth_user_id
  ) VALUES (
    p_request, sub.id, customer, sub.business_id, classified ->> 'productCode', (classified ->> 'planVersionId')::uuid,
    (classified ->> 'agreementId')::uuid, classified -> 'agreement' ->> 'versionRef', classified ->> 'agreementHash',
    classified -> 'agreement' ->> 'title', classified -> 'agreement' ->> 'body', classified -> 'agreement' ->> 'cancellation',
    jsonb_build_object(
      'offerRef', sub.public_ref,
      'offerVersion', sub.record_version,
      'product', classified ->> 'product',
      'businessName', classified ->> 'businessName',
      'locations', classified -> 'locations',
      'guardLocations', coalesce(classified -> 'guardLocations', '[]'::jsonb),
      'services', classified -> 'services',
      'priceMinor', sub.amount_minor,
      'currency', sub.currency,
      'taxBehaviour', sub.tax_behaviour,
      'taxMinor', to_jsonb(sub.tax_amount_minor),
      'totalMinor', classified -> 'totalMinor',
      'cadence', sub.cadence_snapshot,
      'agreementRef', classified -> 'agreement' ->> 'versionRef',
      'agreementHash', classified ->> 'agreementHash',
      'confirmations', classified -> 'agreement' -> 'confirmations',
      'conditions', classified -> 'conditions' || jsonb_build_object(
        'overageOptIn', overage_opt_in,
        'overageCapMinor', to_jsonb(overage_cap)
      )
    ),
    sub.amount_minor, sub.currency, sub.tax_behaviour, sub.tax_amount_minor, sub.cadence_snapshot,
    sub.record_version,
    CASE WHEN sub.cadence_snapshot = 'ONCE' THEN NULL ELSE pg_catalog.now() END,
    locked_conditions.tier_label,
    locked_conditions.included_minutes,
    locked_conditions.minutes_rollover,
    locked_conditions.base_amount_minor,
    coalesce((classified -> 'conditions' ->> 'guardIncluded')::boolean, false),
    locked_conditions.guard_unit_amount_minor,
    coalesce((classified -> 'conditions' ->> 'guardQuantity')::integer, 0),
    EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub.id
    ),
    CASE WHEN EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub.id
    ) THEN 999 ELSE NULL END,
    CASE WHEN EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub.id
    ) THEN 1000 ELSE NULL END,
    locked_conditions.overage_rate_minor IS NOT NULL,
    locked_conditions.overage_rate_minor,
    overage_opt_in,
    overage_cap,
    CASE WHEN overage_opt_in THEN pg_catalog.now() ELSE NULL END,
    locked_conditions.id,
    locked_conditions.record_version,
    submitted_confirmations, email, customer, actor
  )
  RETURNING id, accepted_at INTO acceptance_id, accepted_stamp;

  INSERT INTO public.commercial_subscription_events(
    subscription_id, actor_id, request_id, from_state, to_state, reason
  ) VALUES (
    sub.id, actor, p_request, 'OFFERED', 'ACCEPTED', 'Customer accepted the commercial offer.'
  );

  result := jsonb_build_object(
    'status', 'success',
    'existing', false,
    'offerRef', sub.public_ref,
    'acceptedAt', accepted_stamp
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, result);
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) TO service_role;

SELECT admin_private.telloya_adopt_connection_agreement_v1();

COMMIT;
