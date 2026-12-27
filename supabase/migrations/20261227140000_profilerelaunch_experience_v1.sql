-- Source-only pending. Not applied to canonical DEV. Do not apply to DEV or
-- Production from this change.
--
-- 1. Quote-offer snapshot labels: Payable today / Conditional success fee.
-- 2. CaseFlow facts: intake/screening flags and communication customerActionId.
-- Additive CREATE OR REPLACE only. No Meadow or production data changes.

BEGIN;

CREATE OR REPLACE FUNCTION admin_private.quote_offer_snapshot_reason_v1(
  p_subject text,
  p_text text,
  p_html text,
  p_origin text,
  p_action uuid,
  p_public_ref text,
  p_service_name text,
  p_amount integer,
  p_currency text,
  p_payment text,
  p_scope text,
  p_exclusions text,
  p_valid timestamptz,
  p_agreement_hash text,
  p_reply_to text,
  p_tax text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  own text;
  amount_label text;
  pay text;
  until_label text;
  expected text;
  stripped text;
  label text;
  concise boolean;
  concise_review boolean;
  managed_visual boolean;
  managed_previous boolean;
  reply_case text := 'If you have any questions about this quotation, simply reply to this email and keep your case reference in the subject.';
  case_ref text;
  reply_quote text := 'If you have any questions about this quotation, simply reply to this email and keep your quotation reference in the subject.';
  reply_legacy text := 'If you have a question about this quotation, reply to this email.';
  website text := 'If you have a question about this quotation, contact us through the ProfileRelaunch website.';
  independence text := 'ProfileRelaunch is independent of Google. We do not control Google''s systems, decisions or timescales.';
  security text := 'For your security, please never share passwords, verification codes or sign-in credentials.';
  pay_when text;
  managed_standard_scope text;
  managed_standard_exclusions text;
  guided_scope text := $scope$Guided Relaunch (£99 upfront). The final customer price is £99 upfront. ProfileRelaunch prepares the work and the customer submits it. We prepare it. You submit it. We organise the evidence and prepare what needs to be submitted. You remain the person who files it with Google. A Guided fee is payable upfront only after you have accepted a valid quotation and this agreement. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch.

Standard wording version SCOPE-2026-10-21.3.$scope$;
  guided_exclusions text := $exclusions$Google makes final platform decisions. Managed success fees are payable only when the defined successful outcome is achieved under the service terms. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch. ProfileRelaunch does not submit the prepared profile work to Google. This quote does not include Managed case work, a success fee, or Relaunch Guard monitoring. This is an upfront guided recovery service. Payment collection is a later step and is not taken by accepting this quote. The quoted amount is payable later through the payment workflow. Accepting this quote does not charge a card and is not payment authorisation.$exclusions$;
  guided_review_scope text := $scope$Guided Review (£59 upfront). The final customer price is £59 upfront. ProfileRelaunch prepares the work and the customer submits it. We prepare it. You submit it. We organise the evidence and prepare what needs to be submitted. You remain the person who files it with Google. A Guided fee is payable upfront only after you have accepted a valid quotation and this agreement. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch.

Standard wording version SCOPE-2026-10-21.3.$scope$;
  guided_review_exclusions text := $exclusions$Google makes final platform decisions. Managed success fees are payable only when the defined successful outcome is achieved under the service terms. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch. ProfileRelaunch does not submit the prepared review work to Google. This quote does not include Managed removal work, a success fee, or Relaunch Guard monitoring. This is an upfront guided review service. Payment collection is a later step and is not taken by accepting this quote. The quoted amount is payable later through the payment workflow. Accepting this quote does not charge a card and is not payment authorisation.$exclusions$;
  managed_review_scope text := $scope$Managed Review (£149 on successful removal). £0 today. The final customer price is £149, payable only on the contractually defined and verified successful removal, with no upfront service fee. You authorise us. We manage the case. With your authorisation, we handle the case work after the assessment. You are not left to assemble and submit it alone. ProfileRelaunch carries out the authorised permitted work, subject to the applicable success-fee terms. The fee is earned only when that specified review is absent at two checks at least 48 hours apart. Evidence that the same review returned during that period means that verification attempt has not succeeded. Reporting, hiding, a rating change, or an acknowledgement is not by itself a successful removal. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch.

Standard wording version SCOPE-2026-10-21.3.$scope$;
  managed_review_exclusions text := $exclusions$Google makes final platform decisions. Managed success fees are payable only when the defined successful outcome is achieved under the service terms. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch. Success relates to the agreed successful removal outcome. Google makes the final platform decision. Accepting this quote is not evidence that removal has occurred and does not create a collectible fee today. No service fee is charged today. The quoted success fee becomes collectible only after the defined successful outcome and the later payment/consent workflow. Accepting this quote is not payment authorisation for future card charging. There is no automatic card charge for a Managed success fee and no collection of that fee in advance. A pending outcome is not invoiced as success. This quote does not include Guided preparation for the customer to submit, or Relaunch Guard monitoring.$exclusions$;
  managed_relaunch_scope text := $scope$Managed Relaunch (£299 on successful restoration). £0 today. The final customer price is £299, payable only upon the contractually defined and verified successful restoration outcome, with no upfront service fee. You authorise us. We manage the case. With your authorisation, we handle the case work after the assessment. You are not left to assemble and submit it alone. ProfileRelaunch carries out the authorised permitted work, subject to the applicable success-fee terms. The fee is earned only when the original restriction is absent at an initial check and again at a second check at least 48 hours later, and the original restriction is not known to have returned between those checks. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch.

Standard wording version SCOPE-2026-10-21.3.$scope$;
  managed_relaunch_exclusions text := $exclusions$Google makes final platform decisions. Managed success fees are payable only when the defined successful outcome is achieved under the service terms. Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch. Success relates to the agreed successful restoration outcome. Google makes the final platform decision. Accepting this quote is not evidence that restoration has occurred and does not create a collectible fee today. No service fee is charged today. The quoted success fee becomes collectible only after the defined successful outcome and the later payment/consent workflow. Accepting this quote is not payment authorisation for future card charging. There is no automatic card charge for a Managed success fee and no collection of that fee in advance. A pending outcome is not invoiced as success. This quote does not include Guided preparation for the customer to submit, or Relaunch Guard monitoring.$exclusions$;
BEGIN
  IF p_subject IS NULL OR p_text IS NULL OR p_html IS NULL OR p_origin IS NULL OR p_action IS NULL
    OR p_public_ref IS NULL OR p_service_name IS NULL OR p_amount IS NULL OR p_currency IS NULL
    OR p_payment IS NULL OR p_valid IS NULL
    OR length(btrim(p_subject)) NOT BETWEEN 1 AND 200
    OR length(p_text) NOT BETWEEN 20 AND 100000
    OR length(p_html) NOT BETWEEN 20 AND 100000
    OR p_origin !~ '^https://[A-Za-z0-9.-]+$'
    OR p_currency !~ '^[A-Z]{3}$'
    OR p_amount < 0
    OR position('#t=' IN p_subject) > 0
    OR p_subject ~ '[<>]'
    OR p_subject ~* 'https?://'
  THEN RETURN 'snapshot_mismatch'; END IF;
  case_ref := substring(p_text from 'Case reference: ((PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})');
  IF case_ref IS NOT NULL THEN
    IF position('Case ' || case_ref IN p_subject) = 0 THEN RETURN 'snapshot_mismatch'; END IF;
  ELSIF position(p_public_ref IN p_subject) = 0 THEN
    RETURN 'snapshot_mismatch';
  END IF;
  own := '£' || (p_amount / 100)::text || '.' || lpad((p_amount % 100)::text, 2, '0');
  amount_label := own || ' ' || p_currency;
  pay := CASE p_payment
    WHEN 'UPFRONT' THEN 'Upfront'
    WHEN 'SUCCESS_FEE' THEN 'Success fee'
    WHEN 'RECURRING_MONTHLY' THEN 'Recurring monthly'
    ELSE NULL
  END;
  IF pay IS NULL THEN RETURN 'snapshot_mismatch'; END IF;
  until_label := to_char(p_valid AT TIME ZONE 'Europe/London', 'FMDD FMMonth YYYY');
  expected := p_origin || '/action/' || p_action::text;
  concise := p_service_name = 'Guided Relaunch'
    AND p_amount = 9900
    AND p_currency = 'GBP'
    AND p_payment = 'UPFRONT'
    AND p_tax IN ('NOT_APPLICABLE', 'INCLUSIVE')
    AND position(replace(guided_scope, E'\n\nStandard wording version SCOPE-2026-10-21.3.', '') IN p_scope) > 0
    AND position(guided_exclusions IN p_exclusions) > 0;
  concise_review := p_service_name = 'Guided Review'
    AND p_amount = 5900
    AND p_currency = 'GBP'
    AND p_payment = 'UPFRONT'
    AND p_tax IN ('NOT_APPLICABLE', 'INCLUSIVE')
    AND position(replace(guided_review_scope, E'\n\nStandard wording version SCOPE-2026-10-21.3.', '') IN p_scope) > 0
    AND position(guided_review_exclusions IN p_exclusions) > 0;
  managed_visual := p_payment = 'SUCCESS_FEE'
    AND p_service_name IN ('Managed Review', 'Managed Relaunch')
    AND admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Payable today')
    AND admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Conditional success fee')
    AND admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Review your quotation');
  managed_previous := p_payment = 'SUCCESS_FEE'
    AND p_service_name IN ('Managed Review', 'Managed Relaunch')
    AND NOT managed_visual
    AND position('Amount due today' IN p_text) > 0
    AND position('Review your quotation' IN p_text) > 0
    AND position('Review your quotation' IN p_html) > 0;
  IF managed_visual THEN
    IF p_service_name = 'Managed Review' THEN
      pay_when := 'Only after verified successful review removal.';
      managed_standard_scope := managed_review_scope;
      managed_standard_exclusions := managed_review_exclusions;
    ELSE
      pay_when := 'Only after verified successful profile restoration.';
      managed_standard_scope := managed_relaunch_scope;
      managed_standard_exclusions := managed_relaunch_exclusions;
    END IF;
    IF NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, p_public_ref)
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, p_service_name)
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, own)
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, p_currency)
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, until_label)
      OR position('Payable today: £0.00' IN p_text) = 0
      OR position('Conditional success fee: ' || amount_label IN p_text) = 0
      OR NOT admin_private.quote_offer_html_labelled_amount_v1(p_html, 'Payable today', '£0.00')
      OR NOT admin_private.quote_offer_html_labelled_amount_v1(p_html, 'Conditional success fee', amount_label)
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, pay_when)
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Two verification checks, at least 48 hours apart.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'No automatic card charge.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'No additional mandatory fees.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Evidence assessment.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Authorised case management.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Outcome verification.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Google makes the final decision.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'This secure link expires before that date and no later than seven days after it is sent.')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Kind regards,')
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'ProfileRelaunch Support Team')
      OR position(independence IN p_text) = 0
      OR position('independent of Google' IN p_html) = 0
      OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, security)
      OR position('https://profilerelaunch.com' IN p_text) = 0
      OR NOT admin_private.quote_offer_extra_lines_in_both_v1(p_scope, managed_standard_scope, p_text, p_html)
      OR NOT admin_private.quote_offer_extra_lines_in_both_v1(p_exclusions, managed_standard_exclusions, p_text, p_html)
      OR position('You authorise us. We manage the case.' IN p_text) > 0
      OR position('You authorise us. We manage the case.' IN p_html) > 0
      OR position('The fee is earned only when' IN p_text) > 0
      OR position('The fee is earned only when' IN p_html) > 0
      OR position('We prepare it. You submit it.' IN p_text) > 0
      OR position('We prepare it. You submit it.' IN p_html) > 0
      OR position('The £99 fee is payable upfront through a separate payment step' IN p_text) > 0
      OR position('The £99 fee is payable upfront through a separate payment step' IN p_html) > 0
      OR NOT admin_private.quote_offer_channels_agree_v1(p_text, p_html, p_public_ref)
      OR NOT admin_private.quote_offer_channels_agree_v1(p_text, p_html, p_service_name)
      OR NOT admin_private.quote_offer_channels_agree_v1(p_text, p_html, own)
      OR NOT admin_private.quote_offer_channels_agree_v1(p_text, p_html, amount_label)
      OR NOT admin_private.quote_offer_channels_agree_v1(p_text, p_html, pay_when)
    THEN RETURN 'snapshot_mismatch'; END IF;
  ELSIF managed_previous THEN
    IF position(p_public_ref IN p_text) = 0
      OR position(p_service_name IN p_text) = 0
      OR position(own IN p_text) = 0
      OR position(until_label IN p_text) = 0
      OR position('Amount due today' IN p_text) = 0
      OR position('£0.00' IN p_text) = 0
      OR position('Nothing to pay upfront' IN p_text) = 0
      OR position('No automatic card charge' IN p_text) = 0
      OR position('This secure link expires before that date and no later than seven days after it is sent.' IN p_text) = 0
      OR position('Kind regards,' IN p_text) = 0
      OR position('ProfileRelaunch Support Team' IN p_text) = 0
      OR position(independence IN p_text) = 0
      OR position('independent of Google' IN p_html) = 0
      OR position(security IN p_text) = 0
      OR position(security IN p_html) = 0
      OR position('https://profilerelaunch.com' IN p_text) = 0
      OR NOT admin_private.quote_offer_lines_present_v1(p_scope, p_text)
      OR NOT admin_private.quote_offer_lines_present_v1(p_exclusions, p_text)
      OR position('The £99 fee is payable upfront through a separate payment step' IN p_text) > 0
      OR position('— inclusive of any applicable taxes.' IN p_text) > 0
    THEN RETURN 'snapshot_mismatch'; END IF;
  ELSE
    IF position('Quotation number: ' || p_public_ref IN p_text) = 0
      OR position('Service: ' || p_service_name IN p_text) = 0
      OR position('Amount: ' || amount_label IN p_text) = 0
      OR position('This quotation is valid until ' || until_label || '.' IN p_text) = 0
      OR position('Included in this quotation' IN p_text) = 0
      OR position('Not included' IN p_text) = 0
      OR position('This secure link expires before that date and no later than seven days after it is sent.' IN p_text) = 0
      OR position('Review and accept quotation' IN p_text) = 0
      OR position('Review and accept quotation' IN p_html) = 0
      OR position('Kind regards,' IN p_text) = 0
      OR position('ProfileRelaunch Support Team' IN p_text) = 0
      OR position(independence IN p_text) = 0
      OR position('independent of Google' IN p_html) = 0
      OR position(security IN p_text) = 0
      OR position(security IN p_html) = 0
      OR position('https://profilerelaunch.com' IN p_text) = 0
    THEN RETURN 'snapshot_mismatch'; END IF;
    IF concise THEN
      IF NOT admin_private.quote_offer_html_labelled_amount_v1(p_html, 'Amount', amount_label)
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Amount: ' || amount_label || ' — inclusive of any applicable taxes.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'No additional taxes or mandatory fees charged by ProfileRelaunch.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Payment: The £99 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'We organise your evidence and prepare the materials needed for your Google Business Profile relaunch submission.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'You review and submit the prepared materials to Google yourself.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Submitting the prepared work to Google or managing the case with Google on your behalf.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Ongoing profile and review monitoring.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'A guaranteed result or processing time; Google makes the final decision.')
        OR NOT admin_private.quote_offer_extra_lines_in_both_v1(p_scope, guided_scope, p_text, p_html)
        OR NOT admin_private.quote_offer_extra_lines_in_both_v1(p_exclusions, guided_exclusions, p_text, p_html)
        OR position('We prepare it. You submit it.' IN p_text) > 0
        OR position('We prepare it. You submit it.' IN p_html) > 0
        OR position('Managed success fees are payable' IN p_text) > 0
        OR position('Managed success fees are payable' IN p_html) > 0
        OR position('Payment: Upfront' IN p_text) > 0
        OR position('Payment: Upfront' IN p_html) > 0
      THEN RETURN 'snapshot_mismatch'; END IF;
    ELSIF concise_review THEN
      IF NOT admin_private.quote_offer_html_labelled_amount_v1(p_html, 'Amount', amount_label)
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Amount: ' || amount_label || ' — inclusive of any applicable taxes.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'No additional taxes or mandatory fees charged by ProfileRelaunch.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Payment: The £59 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'We organise your evidence and prepare the materials needed for your Google Business Profile review submission.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'You review and submit the prepared materials to Google yourself.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Submitting the prepared work to Google or managing the case with Google on your behalf.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Ongoing profile and review monitoring.')
        OR NOT admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'A guaranteed result or processing time; Google makes the final decision.')
        OR NOT admin_private.quote_offer_extra_lines_in_both_v1(p_scope, guided_review_scope, p_text, p_html)
        OR NOT admin_private.quote_offer_extra_lines_in_both_v1(p_exclusions, guided_review_exclusions, p_text, p_html)
        OR position('We prepare it. You submit it.' IN p_text) > 0
        OR position('We prepare it. You submit it.' IN p_html) > 0
        OR position('Managed success fees are payable' IN p_text) > 0
        OR position('Managed success fees are payable' IN p_html) > 0
        OR position('Payment: Upfront' IN p_text) > 0
        OR position('Payment: Upfront' IN p_html) > 0
      THEN RETURN 'snapshot_mismatch'; END IF;
    ELSE
      IF position('Payment: ' || pay IN p_text) = 0
        OR NOT admin_private.quote_offer_lines_present_v1(p_scope, p_text)
        OR NOT admin_private.quote_offer_lines_present_v1(p_exclusions, p_text)
        OR position('The £99 fee is payable upfront through a separate payment step' IN p_text) > 0
        OR position('— inclusive of any applicable taxes.' IN p_text) > 0
      THEN RETURN 'snapshot_mismatch'; END IF;
    END IF;
  END IF;
  IF p_reply_to IS NULL THEN
    IF position(website IN p_text) = 0 OR position(website IN p_html) = 0 THEN
      RETURN 'snapshot_mismatch';
    END IF;
  ELSIF concise OR concise_review OR managed_visual OR managed_previous THEN
    IF (position(reply_case IN p_text) = 0 OR position(reply_case IN p_html) = 0)
      AND (position(reply_quote IN p_text) = 0 OR position(reply_quote IN p_html) = 0)
    THEN RETURN 'snapshot_mismatch'; END IF;
  ELSIF NOT (
    (position(reply_legacy IN p_text) > 0 AND position(reply_legacy IN p_html) > 0)
    OR (position(reply_case IN p_text) > 0 AND position(reply_case IN p_html) > 0)
    OR (position(reply_quote IN p_text) > 0 AND position(reply_quote IN p_html) > 0)
  ) THEN
    RETURN 'snapshot_mismatch';
  END IF;
  FOR label IN SELECT unnest(ARRAY['£99.00', '£59.00', '£299.00', '£149.00', '£9.99'])
  LOOP
    IF position(label IN own) = 0 AND (
      position(label IN p_text) > 0 OR position(label IN p_html) > 0
    ) THEN RETURN 'snapshot_mismatch'; END IF;
  END LOOP;
  IF position('#t=' IN p_text) > 0 OR position('#t=' IN p_html) > 0
    OR position('SHA-256' IN p_text) > 0 OR position('SHA-256' IN p_html) > 0
    OR position('PS-' IN p_text) > 0 OR position('PS-' IN p_html) > 0
    OR position('Standard wording version ' IN p_text) > 0
    OR position('Standard wording version ' IN p_html) > 0
    OR position('<script' IN lower(p_html)) > 0
    OR (p_agreement_hash IS NOT NULL AND (
      position(p_agreement_hash IN p_text) > 0 OR position(p_agreement_hash IN p_html) > 0
    ))
    OR (length(p_text) - length(replace(p_text, expected, ''))) IS DISTINCT FROM length(expected)
    OR (length(p_html) - length(replace(p_html, expected, ''))) IS DISTINCT FROM length(expected)
  THEN RETURN 'snapshot_mismatch'; END IF;
  stripped := replace(replace(p_text, expected, ''), 'https://profilerelaunch.com', '');
  IF position('https://' IN stripped) > 0 OR position('http://' IN stripped) > 0 THEN
    RETURN 'snapshot_mismatch';
  END IF;
  stripped := replace(replace(p_html, expected, ''), 'https://profilerelaunch.com', '');
  IF position('https://' IN stripped) > 0 OR position('http://' IN stripped) > 0 THEN
    RETURN 'snapshot_mismatch';
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION admin_private.quote_offer_snapshot_reason_v1(
  text, text, text, text, uuid, text, text, integer, text, text, text, text, timestamptz, text, text, text
) FROM PUBLIC, anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION public.admin_case_flow_facts_v1(p_token text, p_case_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids uuid[]; payload jsonb;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN RETURN NULL; END IF;
  IF p_case_ids IS NULL THEN RAISE EXCEPTION 'Invalid case flow batch'; END IF;
  IF cardinality(p_case_ids) > 50 THEN RAISE EXCEPTION 'Invalid case flow batch'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_case_ids) x WHERE x IS NULL) THEN RAISE EXCEPTION 'Invalid case flow batch'; END IF;
  IF cardinality(p_case_ids) = 0 THEN RETURN jsonb_build_object('cases', '[]'::jsonb); END IF;
  SELECT array_agg(DISTINCT x) INTO ids FROM unnest(p_case_ids) x;

  SELECT coalesce(jsonb_agg(row.facts ORDER BY row.id), '[]'::jsonb) INTO payload
  FROM (
    SELECT c.id, jsonb_build_object(
      'caseId', c.id,
      'reference', c.public_ref,
      'caseType', c.case_type,
      'technicalStage', c.work_stage,
      'caseStatus', c.status,
      'serviceTrack', c.service_track,
      'outcome', c.outcome,
      'outcomeSummary', c.closure_summary,
      'customerId', c.customer_id,
      'businessId', c.business_id,
      'locationId', c.location_id,
      'plannedNextAction', c.next_action,
      'plannedNextActionDueAt', c.next_action_at,
      'allowedTransitions', coalesce((
        SELECT jsonb_agg(t.to_stage ORDER BY t.to_stage)
        FROM admin_private.case_transitions t WHERE t.from_stage = c.work_stage
      ), '[]'::jsonb),
      -- Exact, unlike the UX-1 reading of a fifty-one row event window.
      'reopened', EXISTS (
        SELECT 1 FROM public.case_work_events e WHERE e.case_id = c.id AND e.event = 'reopen'
      ),
      'intakeReviewComplete', coalesce((
        SELECT e.details->>'outcome' = 'REVIEWED'
          AND coalesce(e.details->>'nextAction', '') = ''
          AND NOT EXISTS (
            SELECT 1 FROM public.case_work_events r
            WHERE r.case_id = c.id AND r.event = 'reopen' AND r.created_at > e.created_at
          )
        FROM public.case_work_events e
        WHERE e.case_id = c.id AND e.event = 'INTAKE_REVIEW'
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 1
      ), false),
      'verificationScreeningComplete', coalesce((
        SELECT e.details->>'outcome' = 'PRELIMINARY_COMPLETE'
          AND (e.details->'discrepancy') = 'false'::jsonb
          AND NOT EXISTS (
            SELECT 1 FROM public.case_work_events r
            WHERE r.case_id = c.id AND r.event = 'reopen' AND r.created_at > e.created_at
          )
        FROM public.case_work_events e
        WHERE e.case_id = c.id AND e.event = 'BUSINESS_VERIFICATION'
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 1
      ), false),
      'tasks', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', t.id, 'title', t.title, 'owner', t.owner, 'kind', t.kind,
          'status', t.status, 'dueAt', t.due_at
        ) ORDER BY t.due_at, t.id)
        FROM public.case_tasks t WHERE t.case_id = c.id
      ), '[]'::jsonb),
      'submissions', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', s.id, 'actor', s.actor, 'submittedAt', s.submitted_at, 'result', sr.result
        ) ORDER BY s.created_at, s.id)
        FROM public.case_submissions s
        LEFT JOIN public.case_submission_results sr ON sr.submission_id = s.id
        WHERE s.case_id = c.id
      ), '[]'::jsonb),
      'authorization', jsonb_build_object(
        'membershipStatus', coalesce((
          SELECT m.status FROM public.business_memberships m
          WHERE m.customer_id = c.customer_id AND m.business_id = c.business_id
        ), 'missing'),
        -- The authoritative readiness aggregate, consumed not recomputed.
        'customerEmailVerified', coalesce((rd.readiness->>'customerEmailVerified')::boolean, false),
        'businessAuthorityVerified', coalesce((rd.readiness->>'businessAuthorityVerified')::boolean, false),
        'serviceAgreementAccepted', coalesce((rd.readiness->>'serviceAgreementAccepted')::boolean, false),
        'caseManagementPermissionActive', coalesce((rd.readiness->>'caseManagementPermissionActive')::boolean, false),
        'managerAccessVerified', coalesce((rd.readiness->>'managerAccessVerified')::boolean, false),
        'authorizationReady', coalesce((rd.readiness->>'authorizationReady')::boolean, false),
        'reviewRequired', coalesce((
          SELECT jsonb_agg(r.authorization_kind ORDER BY r.accepted_at DESC)
          FROM public.authorization_records r
          WHERE r.case_id = c.id AND r.status = 'REVIEW_REQUIRED'
        ), '[]'::jsonb),
        'agreementKinds', coalesce((
          SELECT jsonb_agg(DISTINCT v.agreement_kind)
          FROM public.agreement_versions v WHERE v.case_id = c.id
        ), '[]'::jsonb),
        'hasLocation', c.location_id IS NOT NULL
      ),
      -- The action secret is not a column of customer_actions and is not
      -- derivable from anything returned here.
      'customerActions', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', a.id, 'kind', a.kind,
          'agreementKind', (
            SELECT av.agreement_kind FROM public.agreement_versions av WHERE av.id = a.agreement_version_id
          ),
          'status', a.status, 'expiresAt', a.expires_at
        ) ORDER BY a.created_at DESC)
        FROM (
          SELECT * FROM public.customer_actions
          WHERE case_id = c.id ORDER BY created_at DESC LIMIT 20
        ) a
      ), '[]'::jsonb),
      'evidence', jsonb_build_object(
        'requests', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'status', r.status, 'dueAt', r.due_at, 'createdAt', r.created_at
          ) ORDER BY r.created_at DESC, r.id DESC)
          FROM public.evidence_requests r WHERE r.case_id = c.id
        ), '[]'::jsonb),
        'versions', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'documentId', d.id, 'versionId', v.id, 'evidenceRequestId', d.evidence_request_id,
            'uploadStatus', v.upload_status, 'scanStatus', v.scan_status,
            'validationStatus', v.validation_status, 'reviewStatus', v.review_status
          ) ORDER BY d.created_at DESC, d.id DESC, v.version_number DESC)
          FROM public.case_documents d
          INNER JOIN public.case_document_versions v ON v.document_id = d.id
          WHERE d.case_id = c.id
        ), '[]'::jsonb)
      ),
      'packs', jsonb_build_object(
        'packs', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', p.id, 'packNumber', p.pack_number, 'status', p.status,
            'published', (p.published_at IS NOT NULL AND p.unpublished_at IS NULL),
            'everPublished', (p.published_at IS NOT NULL),
            'itemCount', (
              SELECT count(*) FROM public.case_prepared_pack_items i
              INNER JOIN public.case_document_versions iv ON iv.id = i.version_id
              WHERE i.pack_id = p.id
            )
          ) ORDER BY p.pack_number DESC)
          FROM (
            SELECT * FROM public.case_prepared_packs
            WHERE case_id = c.id ORDER BY pack_number DESC LIMIT 20
          ) p
        ), '[]'::jsonb),
        'eligibleCount', (
          SELECT count(*) FROM public.case_document_versions v
          INNER JOIN public.case_documents d ON d.id = v.document_id
          WHERE d.case_id = c.id
            AND v.upload_status = 'UPLOADED'
            AND v.scan_status = 'NO_THREATS_FOUND'
            AND v.validation_status = 'VALID'
            AND v.review_status = 'ACCEPTED'
        )
      ),
      'commercial', jsonb_build_object(
        -- Case-scoped, so an empty list genuinely means there is no quote.
        'complete', true,
        'quotes', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', qu.id, 'status', qu.status, 'taxBehaviour', qv.tax_behaviour,
            'validUntil', qv.valid_until,
            'actionStatus', act.status, 'actionExpiresAt', act.expires_at,
            'orderId', ord.id
          ) ORDER BY qu.created_at DESC)
          FROM public.quotes qu
          INNER JOIN public.quote_versions qv ON qv.id = qu.current_version_id
          LEFT JOIN LATERAL (
            SELECT a.status, a.expires_at FROM public.customer_actions a
            WHERE a.quote_version_id = qv.id AND a.kind = 'QUOTE_ACCEPTANCE'
            ORDER BY a.created_at DESC LIMIT 1
          ) act ON true
          LEFT JOIN public.service_orders ord ON ord.quote_version_id = qv.id
          WHERE qu.case_id = c.id
        ), '[]'::jsonb)
      ),
      'payment', jsonb_build_object(
        'complete', true,
        'orders', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'orderId', o.id, 'paymentModel', o.payment_model, 'orderState', o.state,
            'obligationKind', ob.kind, 'obligationState', ob.state,
            'setupReady', EXISTS (
              SELECT 1 FROM public.saved_payment_methods pm
              WHERE pm.service_order_id = o.id AND pm.status = 'USABLE'
            ),
            'consentRecorded', pc.id IS NOT NULL,
            'receiptRecorded', pr.id IS NOT NULL
          ) ORDER BY o.created_at DESC)
          FROM public.service_orders o
          LEFT JOIN public.payment_obligations ob ON ob.service_order_id = o.id AND ob.state <> 'VOID'
          LEFT JOIN public.payment_consents pc ON pc.service_order_id = o.id
          LEFT JOIN public.payment_receipts pr ON pr.service_order_id = o.id
          WHERE o.case_id = c.id
        ), '[]'::jsonb)
      ),
      'communications', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', m.id, 'templateKey', m.template_key, 'lifecycle', m.lifecycle,
          'deliveryStatus', m.delivery_status,
          'legacyStatus', CASE WHEN m.lifecycle IS NULL THEN m.status ELSE NULL END,
          'draftedAt', m.created_at,
          'customerActionId', m.customer_action_id
        ) ORDER BY m.updated_at DESC, m.id DESC)
        FROM (
          SELECT * FROM public.communications
          WHERE case_id = c.id ORDER BY updated_at DESC, id DESC LIMIT 50
        ) m
      ), '[]'::jsonb),
      'complaints', jsonb_build_object(
        -- Case-scoped, so an empty list genuinely means there is no complaint.
        'complete', true,
        'open', coalesce((
          SELECT jsonb_agg(jsonb_build_object('id', x.id, 'dueAt', x.due_at)
            ORDER BY x.received_at DESC, x.id DESC)
          FROM public.complaints x
          WHERE x.case_id = c.id AND x.status IN ('OPEN','ACKNOWLEDGED')
        ), '[]'::jsonb)
      )
    ) AS facts
    FROM public.cases c
    CROSS JOIN LATERAL (
      SELECT admin_private.case_authorization_readiness_v1(c.id) AS readiness
    ) rd
    WHERE c.id = ANY(ids)
  ) row;

  RETURN jsonb_build_object('cases', payload);
END; $$;

REVOKE ALL ON FUNCTION public.admin_case_flow_facts_v1(text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_case_flow_facts_v1(text, uuid[]) TO service_role;

COMMIT;
