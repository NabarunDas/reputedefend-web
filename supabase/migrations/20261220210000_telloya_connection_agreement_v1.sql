BEGIN;
-- Owner-approved Telloya connection agreement TELLOYA-REVIEW-2026-12-20-C.
-- Additive repository source only. Not applied to DEV. Not applied to Production.
-- Do not replay this file. It does not rewrite an applied migration.
-- Historic TELLOYA-REVIEW-2026-11-28-B stays APPROVED. Issued and accepted
-- offers keep their snapshotted terms_ref and plan_version_id. New Telloya
-- offers created after this file is applied bind to -C.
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

SELECT admin_private.telloya_adopt_connection_agreement_v1();

COMMIT;
