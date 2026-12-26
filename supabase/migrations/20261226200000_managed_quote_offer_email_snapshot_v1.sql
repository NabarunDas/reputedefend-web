-- Source-only pending. Not applied to canonical DEV. Do not apply to DEV or
-- Production from this change. CREATE OR REPLACE only: quote offer snapshot
-- validation accepts concise Managed Review / Managed Relaunch SUCCESS_FEE
-- emails with Pay today vs success-fee cards. Each HTML price is bound to its
-- payment label so swapped cards fail. Extra custom stored lines must appear
-- in both HTML and plain text. Existing Guided and previous Managed snapshots
-- remain valid. Production dispatch stays closed.

CREATE OR REPLACE FUNCTION admin_private.quote_offer_present_in_both_v1(
  p_text text,
  p_html text,
  p_phrase text
) RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT p_phrase IS NOT NULL
    AND p_text IS NOT NULL
    AND p_html IS NOT NULL
    AND position(p_phrase IN p_text) > 0
    AND position(p_phrase IN p_html) > 0;
$$;
REVOKE ALL ON FUNCTION admin_private.quote_offer_present_in_both_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.quote_offer_channels_agree_v1(
  p_text text,
  p_html text,
  p_phrase text
) RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT p_phrase IS NULL
    OR p_text IS NULL
    OR p_html IS NULL
    OR ((position(p_phrase IN p_text) > 0) = (position(p_phrase IN p_html) > 0));
$$;
REVOKE ALL ON FUNCTION admin_private.quote_offer_channels_agree_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.quote_offer_extra_lines_in_both_v1(
  p_source text,
  p_standard text,
  p_text text,
  p_html text
) RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  line text;
  html_line text;
BEGIN
  IF p_text IS NULL OR p_html IS NULL THEN RETURN false; END IF;
  IF p_source IS NULL OR btrim(p_source) = '' THEN RETURN true; END IF;
  FOR line IN SELECT btrim(item) FROM regexp_split_to_table(p_source, E'\n') AS item
  LOOP
    IF line = '' OR line LIKE 'Standard wording version %' THEN CONTINUE; END IF;
    IF p_standard IS NOT NULL AND position(line IN p_standard) > 0 THEN CONTINUE; END IF;
    html_line := replace(replace(replace(replace(replace(line, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
    IF position(line IN p_text) = 0 THEN RETURN false; END IF;
    IF position(line IN p_html) = 0 AND position(html_line IN p_html) = 0 THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.quote_offer_extra_lines_in_both_v1(text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- The first money amount in the HTML element after p_label must equal p_amount.
-- Preview text in the same node as the label is skipped. Swapped cards fail.
CREATE OR REPLACE FUNCTION admin_private.quote_offer_html_labelled_amount_v1(
  p_html text,
  p_label text,
  p_amount text
) RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  start_at integer;
  rest text;
  tag_end integer;
  found text;
BEGIN
  IF p_html IS NULL OR p_label IS NULL OR p_amount IS NULL
    OR btrim(p_label) = '' OR btrim(p_amount) = '' THEN
    RETURN false;
  END IF;
  start_at := position(p_label IN p_html);
  IF start_at = 0 THEN RETURN false; END IF;
  rest := substr(p_html, start_at + length(p_label));
  tag_end := position('>' IN rest);
  IF tag_end = 0 THEN RETURN false; END IF;
  rest := substr(rest, tag_end + 1);
  found := (regexp_match(rest, '(£[0-9]+\.[0-9]{2}(?: [A-Z]{3})?)'))[1];
  RETURN found IS NOT DISTINCT FROM p_amount;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.quote_offer_html_labelled_amount_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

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
    AND admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Pay today')
    AND admin_private.quote_offer_present_in_both_v1(p_text, p_html, 'Success fee')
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
      OR position('Pay today: £0.00' IN p_text) = 0
      OR position('Success fee: ' || amount_label IN p_text) = 0
      OR NOT admin_private.quote_offer_html_labelled_amount_v1(p_html, 'Pay today', '£0.00')
      OR NOT admin_private.quote_offer_html_labelled_amount_v1(p_html, 'Success fee', amount_label)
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
