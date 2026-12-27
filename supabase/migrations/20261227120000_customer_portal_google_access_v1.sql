-- Additive customer portal Google Manager access projection. Extends
-- public.customer_portal_case_service_v1 with a case-scoped status from
-- current public.location_manager_access rows. Does not leak identifiers or
-- evidence. Also CREATE OR REPLACE of managed notice target and snapshot
-- reason so customer emails use Managed Review and the contracted
-- success-fee invoice sentence. Not applied to hosted canonical DEV. Do
-- not apply without owner approval. Do not apply to Production. Do not
-- replay applied files.

BEGIN;

CREATE FUNCTION admin_private.customer_portal_google_access_view_v1(
  p_case uuid,
  p_customer uuid,
  p_track text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path=''
AS $google$
DECLARE
  v_location uuid;
  v_status text;
BEGIN
  IF p_track IS DISTINCT FROM 'MANAGED' THEN
    RETURN NULL;
  END IF;
  SELECT c.location_id INTO v_location
  FROM public.cases c
  WHERE c.id = p_case AND c.customer_id = p_customer;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF v_location IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT a.status INTO v_status
  FROM public.location_manager_access a
  WHERE a.location_id = v_location;
  IF v_status IS NULL THEN
    RETURN jsonb_build_object('status', 'unverified');
  END IF;
  IF v_status = 'VERIFIED' THEN
    RETURN jsonb_build_object('status', 'verified');
  END IF;
  IF v_status = 'REVOKED' THEN
    RETURN jsonb_build_object('status', 'revoked');
  END IF;
  RETURN jsonb_build_object('status', 'unavailable');
END;
$google$;

CREATE OR REPLACE FUNCTION public.customer_portal_case_service_v1(p_token_hash text, p_reference text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path=''
AS $service$
DECLARE
  v_customer uuid;
  v_auth uuid;
  v_email text;
  v_case uuid;
  v_business text;
  v_location text;
  v_track text;
  v_reference text;
BEGIN
  SELECT customer_id, auth_user_id, email INTO v_customer, v_auth, v_email
  FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL OR v_auth IS NULL OR v_email IS NULL THEN RETURN NULL; END IF;
  IF p_reference IS NULL OR p_reference !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  v_case := admin_private.customer_portal_owned_case_v1(v_customer, p_reference);
  IF v_case IS NULL THEN RETURN jsonb_build_object('found', false); END IF;
  SELECT c.public_ref, c.service_track, b.display_name
    INTO v_reference, v_track, v_business
  FROM public.cases c
  JOIN public.businesses b ON b.id = c.business_id
  WHERE c.id = v_case AND c.customer_id = v_customer;
  IF v_reference IS NULL OR v_business IS NULL OR v_track IS NULL THEN RETURN NULL; END IF;
  SELECT l.location_name INTO v_location
  FROM public.cases c
  LEFT JOIN public.locations l ON l.id = c.location_id
  WHERE c.id = v_case;
  RETURN jsonb_build_object(
    'found', true,
    'case', jsonb_build_object(
      'reference', v_reference,
      'businessName', v_business,
      'locationName', v_location,
      'serviceTrack', v_track
    ),
    'quote', admin_private.customer_portal_quote_view_v1(v_case, v_customer, v_email),
    'serviceAgreement', admin_private.customer_portal_agreement_view_v1(v_case, v_customer, v_email, 'SERVICE_AGREEMENT'),
    'casePermission', admin_private.customer_portal_agreement_view_v1(v_case, v_customer, v_email, 'CASE_MANAGEMENT_PERMISSION'),
    'googleAccess', admin_private.customer_portal_google_access_view_v1(v_case, v_customer, v_track),
    'actions', admin_private.customer_portal_service_actions_v1(v_case, v_customer, v_email)
  );
END;
$service$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_google_access_view_v1(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.customer_portal_case_service_v1(text, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.customer_portal_case_service_v1(text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.managed_notice_target_v1(p_case uuid, p_kind text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
DECLARE
  c public.cases;
  cust public.customers;
  ord public.service_orders;
  sub public.case_submissions;
  result_row public.case_submission_results;
  inv public.payment_invoices;
  chosen_service text;
  chosen_label text;
  notice_kind text;
  variant text;
  amount integer;
  receipt_amount integer;
BEGIN
  IF p_kind NOT IN ('submission', 'result', 'invoice', 'completion') THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case;
  IF c.id IS NULL OR c.service_track IS DISTINCT FROM 'MANAGED' THEN RETURN NULL; END IF;
  IF c.case_type = 'PROFILE_RECOVERY' THEN
    chosen_service := 'MANAGED_RELAUNCH';
    chosen_label := 'Managed Profile Recovery';
  ELSIF c.case_type = 'REVIEW_PROTECTION' THEN
    chosen_service := 'MANAGED_REVIEW';
    chosen_label := 'Managed Review';
  ELSE
    RETURN NULL;
  END IF;
  IF c.public_ref !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN RETURN NULL; END IF;
  SELECT * INTO cust FROM public.customers WHERE id = c.customer_id;
  IF cust.id IS NULL OR NOT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE admin_private.normalize_email_v1(u.email) = admin_private.normalize_email_v1(cust.email)
      AND u.email_confirmed_at IS NOT NULL
      AND u.deleted_at IS NULL
  ) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO ord FROM public.service_orders candidate
  WHERE candidate.case_id = c.id
    AND candidate.service_code = chosen_service
    AND candidate.payment_model = 'SUCCESS_FEE'
  ORDER BY candidate.created_at, candidate.id
  LIMIT 1;
  IF NOT FOUND THEN
    ord := NULL;
  END IF;

  IF p_kind = 'submission' THEN
    IF ord.id IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO sub FROM public.case_submissions s
    WHERE s.case_id = c.id AND s.track = 'MANAGED'
      AND NOT EXISTS (
        SELECT 1 FROM public.managed_customer_notices n
        WHERE n.kind = 'SUBMISSION' AND n.submission_id = s.id
      )
    ORDER BY s.created_at, s.id
    LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;
    variant := CASE
      WHEN sub.id = (
        SELECT earliest.id FROM public.case_submissions earliest
        WHERE earliest.case_id = c.id ORDER BY earliest.created_at, earliest.id LIMIT 1
      ) THEN 'submitted' ELSE 'follow_up'
    END;
    RETURN jsonb_build_object(
      'variant', variant, 'submissionId', sub.id, 'invoiceId', NULL,
      'amountMinor', ord.amount_minor, 'serviceCode', chosen_service,
      'serviceName', chosen_label, 'caseRef', c.public_ref, 'kind', 'SUBMISSION'
    );
  END IF;

  IF p_kind = 'result' THEN
    IF ord.id IS NULL THEN RETURN NULL; END IF;
    SELECT r.* INTO result_row
    FROM public.case_submission_results r
    JOIN public.case_submissions s ON s.id = r.submission_id
    WHERE s.case_id = c.id
      AND NOT EXISTS (
        SELECT 1 FROM public.managed_customer_notices n
        WHERE n.kind = 'RESULT' AND n.submission_id = s.id
      )
    ORDER BY r.created_at, s.id
    LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;
    variant := CASE result_row.result WHEN 'DECIDED' THEN 'google_reply' WHEN 'WITHDRAWN' THEN 'unsuccessful_reply' ELSE NULL END;
    IF variant IS NULL THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(
      'variant', variant, 'submissionId', result_row.submission_id, 'invoiceId', NULL,
      'amountMinor', ord.amount_minor, 'serviceCode', chosen_service,
      'serviceName', chosen_label, 'caseRef', c.public_ref, 'kind', 'RESULT'
    );
  END IF;

  IF p_kind = 'invoice' THEN
    IF ord.id IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO inv FROM public.payment_invoices candidate
    WHERE candidate.service_order_id = ord.id
      AND candidate.status IN ('ISSUED', 'PAID')
      AND candidate.amount_minor = ord.amount_minor
      AND NOT EXISTS (
        SELECT 1 FROM public.managed_customer_notices n
        WHERE n.kind = 'INVOICE' AND n.invoice_id = candidate.id
      )
    ORDER BY candidate.created_at, candidate.id
    LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(
      'variant', 'invoice', 'submissionId', NULL, 'invoiceId', inv.id,
      'amountMinor', inv.amount_minor, 'serviceCode', chosen_service,
      'serviceName', chosen_label, 'caseRef', c.public_ref, 'kind', 'INVOICE'
    );
  END IF;

  notice_kind := 'COMPLETION';
  IF EXISTS (
    SELECT 1 FROM public.managed_customer_notices n
    WHERE n.case_id = c.id AND n.kind = notice_kind
  ) THEN
    RETURN NULL;
  END IF;
  IF c.status = 'CANCELLED' AND c.outcome = 'WITHDRAWN' THEN
    IF ord.id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.payment_receipts receipt
      JOIN public.payment_obligations obligation ON obligation.id = receipt.obligation_id
      WHERE obligation.service_order_id = ord.id AND obligation.kind = 'SUCCESS_FEE'
    ) THEN
      RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
      'variant', 'withdrawn', 'submissionId', NULL, 'invoiceId', NULL,
      'amountMinor', NULL, 'serviceCode', chosen_service,
      'serviceName', chosen_label, 'caseRef', c.public_ref, 'kind', 'COMPLETION'
    );
  END IF;
  IF c.status IS DISTINCT FROM 'CLOSED' OR ord.id IS NULL THEN RETURN NULL; END IF;
  SELECT receipt.amount_minor INTO receipt_amount
  FROM public.payment_receipts receipt
  JOIN public.payment_obligations obligation ON obligation.id = receipt.obligation_id
  WHERE obligation.service_order_id = ord.id AND obligation.kind = 'SUCCESS_FEE'
  LIMIT 1;
  IF c.outcome IN ('RESTORED', 'REMOVED') THEN
    IF receipt_amount IS NULL OR receipt_amount IS DISTINCT FROM ord.amount_minor THEN RETURN NULL; END IF;
    variant := 'complete_paid';
    amount := ord.amount_minor;
  ELSIF c.outcome IN ('NOT_RESTORED', 'PARTIALLY_RESTORED', 'NOT_REMOVED', 'RESPONSE_RECOMMENDED') THEN
    IF receipt_amount IS NOT NULL THEN RETURN NULL; END IF;
    variant := 'complete_no_fee';
    amount := NULL;
  ELSE
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'variant', variant, 'submissionId', NULL, 'invoiceId', NULL,
    'amountMinor', amount, 'serviceCode', chosen_service,
    'serviceName', chosen_label, 'caseRef', c.public_ref, 'kind', 'COMPLETION'
  );
END;
$$;
REVOKE ALL ON FUNCTION admin_private.managed_notice_target_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.managed_snapshot_reason_v1(
  p_case uuid, p_template text, p_subject text, p_text text, p_html text, p_origin text
) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
DECLARE
  target jsonb;
  kind text;
  page text;
  button text;
  expected text;
  amount_label text;
  amount integer;
  stripped text;
  sentence text;
BEGIN
  kind := CASE p_template
    WHEN 'MANAGED_PROGRESS' THEN 'submission'
    WHEN 'MANAGED_RESULT' THEN 'result'
    WHEN 'MANAGED_INVOICE' THEN 'invoice'
    WHEN 'MANAGED_COMPLETION' THEN 'completion'
    ELSE NULL
  END;
  IF kind IS NULL THEN RETURN 'template'; END IF;
  target := admin_private.managed_notice_target_v1(p_case, kind);
  IF target IS NULL THEN RETURN 'target'; END IF;
  page := CASE WHEN p_template = 'MANAGED_INVOICE' THEN '/payments' ELSE '' END;
  button := CASE WHEN p_template = 'MANAGED_INVOICE' THEN 'View your invoice' ELSE 'Open your case' END;
  expected := p_origin || '/portal/cases/' || (target->>'caseRef') || page;
  sentence := CASE target->>'variant'
    WHEN 'submitted' THEN 'We have submitted your case to Google through Google''s own process. This email is our note of that submission. It does not mean Google has made a decision.'
    WHEN 'follow_up' THEN 'We have sent Google a further update on your case. This email is our note of that follow-up. It does not mean Google has made a decision.'
    WHEN 'google_reply' THEN 'Google has sent a reply. A reply is not the same as the agreed successful outcome. We still check the original profile or review ourselves before any success fee is discussed.'
    WHEN 'unsuccessful_reply' THEN 'The response does not meet the agreed success criteria, so no success fee is payable for this request.'
    WHEN 'invoice' THEN 'Your success fee invoice is ready. It is the contracted success fee, payable within 14 days from the signed-in Customer Portal. We do not charge a saved card.'
    WHEN 'complete_paid' THEN 'Your case is complete. The agreed outcome was checked and the success fee has been paid.'
    WHEN 'complete_no_fee' THEN 'We have closed this case. The agreed successful outcome was not shown, so no success fee is payable.'
    WHEN 'withdrawn' THEN 'This service has been withdrawn. No success fee is payable.'
    ELSE NULL
  END;
  IF sentence IS NULL OR p_origin !~ '^https://[A-Za-z0-9.-]+$' THEN RETURN 'snapshot'; END IF;
  IF p_subject IS NULL OR length(btrim(p_subject)) NOT BETWEEN 8 AND 200
    OR position(target->>'caseRef' IN p_subject) = 0
    OR position(target->>'serviceName' IN coalesce(p_text, '')) = 0
    OR position(sentence IN coalesce(p_text, '')) = 0
    OR position(button IN coalesce(p_text, '')) = 0
    OR position(button IN coalesce(p_html, '')) = 0
    OR position('For your security, please never share passwords, verification codes or sign-in credentials.' IN coalesce(p_text, '')) = 0
    OR position('For your security, please never share passwords, verification codes or sign-in credentials.' IN coalesce(p_html, '')) = 0
    OR position('reply to this email' IN lower(coalesce(p_text, ''))) = 0
    OR position('reply to this email' IN lower(coalesce(p_html, ''))) = 0
    OR position('#t=' IN coalesce(p_subject, '') || coalesce(p_text, '') || coalesce(p_html, '')) > 0
    OR position('/action/' IN coalesce(p_text, '') || coalesce(p_html, '')) > 0
    OR position('pi_' IN lower(coalesce(p_text, '') || coalesce(p_html, ''))) > 0
    OR position('cus_' IN lower(coalesce(p_text, '') || coalesce(p_html, ''))) > 0
    OR (coalesce(p_subject, '') || coalesce(p_text, '') || coalesce(p_html, '')) ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    OR position('SUCCESS_FEE' IN coalesce(p_text, '') || coalesce(p_html, '')) > 0
    OR (length(coalesce(p_text, '')) - length(replace(coalesce(p_text, ''), expected, ''))) IS DISTINCT FROM length(expected)
    OR (length(coalesce(p_html, '')) - length(replace(coalesce(p_html, ''), expected, ''))) IS DISTINCT FROM length(expected)
    OR position(expected || '/' IN coalesce(p_text, '')) > 0
    OR position(expected || '/' IN coalesce(p_html, '')) > 0
  THEN
    RETURN 'snapshot';
  END IF;
  IF target->>'variant' IN ('submitted', 'follow_up', 'google_reply', 'unsuccessful_reply')
    AND position('This note does not finish the case and it does not create a fee.' IN coalesce(p_text, '')) = 0
  THEN
    RETURN 'snapshot';
  END IF;
  IF target->>'variant' = 'complete_paid' AND target->>'serviceCode' = 'MANAGED_RELAUNCH'
    AND position('We checked the original profile restriction named in your agreement.' IN coalesce(p_text, '')) = 0
  THEN
    RETURN 'snapshot';
  END IF;
  IF target->>'variant' = 'complete_paid' AND target->>'serviceCode' = 'MANAGED_REVIEW'
    AND position('We checked the exact review named in your agreement.' IN coalesce(p_text, '')) = 0
  THEN
    RETURN 'snapshot';
  END IF;
  IF target->>'variant' IN ('complete_paid', 'complete_no_fee', 'withdrawn')
    AND position('Relaunch Guard is optional. This email does not enrol you or charge you.' IN coalesce(p_text, '')) = 0
  THEN
    RETURN 'snapshot';
  END IF;
  IF target->>'variant' IN ('invoice', 'complete_paid') THEN
    amount := (target->>'amountMinor')::integer;
    amount_label := '£' || (amount / 100)::text || '.' || lpad((amount % 100)::text, 2, '0') || ' GBP';
    IF position(amount_label IN coalesce(p_text, '')) = 0
      OR position('No additional taxes or mandatory fees charged by ProfileRelaunch.' IN coalesce(p_text, '')) = 0
    THEN
      RETURN 'snapshot';
    END IF;
  END IF;
  stripped := replace(replace(coalesce(p_text, ''), expected, ''), 'https://profilerelaunch.com', '');
  IF position('https://' IN stripped) > 0 OR position('http://' IN stripped) > 0 THEN RETURN 'snapshot'; END IF;
  stripped := replace(replace(coalesce(p_html, ''), expected, ''), 'https://profilerelaunch.com', '');
  IF position('https://' IN stripped) > 0 OR position('http://' IN stripped) > 0 THEN RETURN 'snapshot'; END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.managed_snapshot_reason_v1(uuid, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
