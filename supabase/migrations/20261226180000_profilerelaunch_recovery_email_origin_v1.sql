-- Source-only pending. Not applied to canonical DEV. Do not apply to DEV or Production
-- from this change. Align Recovery branded mail with the existing dispatch allowlist
-- and evidence text. Production dispatch stays closed. Do not enable production send.

CREATE OR REPLACE FUNCTION admin_private.evidence_request_plain_text_v1(
  p_case_ref text,
  p_items text[],
  p_upload text,
  p_prose text,
  p_content_version integer,
  p_reply boolean
) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE
  item text;
  bullets text := '';
  intro text;
  close text;
BEGIN
  IF p_case_ref IS NULL OR btrim(p_case_ref) = '' OR p_upload IS NULL OR position('#t=' in p_upload) > 0
     OR coalesce(array_length(p_items, 1), 0) NOT BETWEEN 1 AND 20 THEN
    RETURN NULL;
  END IF;
  FOREACH item IN ARRAY p_items LOOP
    IF item IS NULL OR btrim(item) = '' OR length(item) > 200 OR item ~ '[<>]' THEN RETURN NULL; END IF;
    bullets := bullets || '- ' || item || E'\n';
  END LOOP;
  IF coalesce(p_content_version, 1) <= 1 THEN
    intro := E'Hello,\n\nThank you for contacting ProfileRelaunch.\n\nWe\'re reviewing your Google Business Profile enquiry. To help us understand the issue and advise you on the next steps, could you please provide the following information?';
  ELSE
    intro := admin_private.evidence_request_introduction_v1(p_prose, p_upload);
  END IF;
  IF intro IS NULL OR btrim(intro) = '' THEN RETURN NULL; END IF;
  close := CASE WHEN p_reply
    THEN E'If you\'re unsure what to provide or have any questions, simply reply to this email. We\'re happy to help.'
    ELSE E'If you\'re unsure what to provide, you can contact our team through the ProfileRelaunch website.'
  END;
  RETURN 'ProfileRelaunch' || E'\n\nSupporting documents\n\n' || intro
    || E'\n\nDocuments requested\n' || rtrim(bullets, E'\n')
    || E'\n\nPlease use the secure button below to upload your documents.\n\nUpload your documents securely\n'
    || p_upload
    || E'\n\n' || close
    || E'\n\nKind regards,\n\nProfileRelaunch Support Team\n\nCase reference: '
    || btrim(p_case_ref)
    || E'\n\nhttps://profilerelaunch.com\n\nProfileRelaunch is a trading name of ProfileRelaunch Ltd.\n\nCompany number 17520826. Registered in England and Wales.\n\nRegistered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom\n\nFor your security, please never share passwords, verification codes or sign-in credentials.';
END;
$fn$;

CREATE OR REPLACE FUNCTION admin_private.dev_mail_link_reason_core_v1(
  p_template text, p_text text, p_html text, p_origin text, p_case_ref text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  body text := coalesce(p_text, '') || ' ' || coalesce(p_html, '');
  url text;
  action_id text;
  text_action text;
  html_action text;
  text_actions integer;
  html_actions integer;
  ref text;
  needs_portal boolean;
  offer_text text;
  offer_html text;
  offer_count_text integer;
  offer_count_html integer;
  invite_count_text integer;
  invite_count_html integer;
  invite_text text;
  invite_html text;
BEGIN
  IF position('#t=' in coalesce(p_text, '')) > 0 OR position('#t=' in coalesce(p_html, '')) > 0 THEN
    RETURN 'origin';
  END IF;
  FOR url IN
    SELECT m[1] FROM regexp_matches(body, 'https?://[^[:space:]<>"]+', 'g') AS m
  LOOP
    IF position('?' in url) > 0 OR position('#' in url) > 0 OR left(url, 8) IS DISTINCT FROM 'https://' THEN
      RETURN 'origin';
    END IF;
    -- Exact branding only. Not a path, subdomain, token, or action link.
    IF url IN (
      'https://profilerelaunch.com',
      'https://profilerelaunch.com/',
      'https://www.profilerelaunch.com',
      'https://www.profilerelaunch.com/',
      'https://profilerelaunch.com/brand/profile-relaunch-logo.png',
      'https://profilerelaunch.com/brand/profile-relaunch-logo-light.png',
      'https://telloya.com',
      'https://telloya.com/',
      'https://www.telloya.com',
      'https://www.telloya.com/',
      'https://telloya.com/brand/telloya-connected-t-lockup-email.png'
    ) THEN
      CONTINUE;
    END IF;
    IF p_origin IS NULL THEN
      IF url !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app(/|$)' THEN
        RETURN 'foreign_link';
      END IF;
    ELSIF NOT (url = p_origin OR left(url, length(p_origin) + 1) = p_origin || '/') THEN
      RETURN 'foreign_link';
    END IF;
    IF position('/portal/cases/' IN url) > 0 THEN
      IF p_case_ref IS NULL
        OR (
          position('/portal/cases/' || p_case_ref || '/' IN url) = 0
          AND right(url, length('/portal/cases/' || p_case_ref)) IS DISTINCT FROM '/portal/cases/' || p_case_ref
        )
      THEN
        RETURN 'origin';
      END IF;
    END IF;
    IF position('/action/' IN url) > 0 THEN
      IF p_template IN (
        'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT',
        'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION'
      ) THEN
        RETURN 'origin';
      END IF;
      IF p_origin IS NULL THEN
        IF url !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RETURN 'origin';
        END IF;
      ELSE
        IF left(url, length(p_origin) + 8) IS DISTINCT FROM p_origin || '/action/' THEN
          RETURN 'origin';
        END IF;
        action_id := substring(url FROM length(p_origin) + 9);
        IF action_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RETURN 'origin';
        END IF;
      END IF;
    END IF;
  END LOOP;
  IF p_template IN ('CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT') THEN
    IF position('/action/' in body) > 0 THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;
  IF p_template = 'TELLOYA_OFFER' THEN
    IF p_case_ref IS NULL OR p_case_ref !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
      RETURN 'origin';
    END IF;
    IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
      RETURN 'origin';
    END IF;
    -- Invite-placeholder TELLOYA_OFFER bodies do not embed the VC- public_ref; the offer-URL
    -- branch still requires the href to end with p_case_ref. Do not require VC- in invite bodies.
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    SELECT count(*) INTO offer_count_text
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}', 'g');
    SELECT count(*) INTO offer_count_html
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}', 'g');
    invite_count_text := (length(coalesce(p_text, '')) - length(replace(coalesce(p_text, ''), '/login/invite/ready', ''))) / length('/login/invite/ready');
    invite_count_html := (length(coalesce(p_html, '')) - length(replace(coalesce(p_html, ''), '/login/invite/ready', ''))) / length('/login/invite/ready');
    offer_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}');
    offer_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}');
    invite_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/login/invite/ready');
    invite_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/login/invite/ready');
    IF invite_count_text = 1 AND invite_count_html = 1 AND offer_count_text = 0 AND offer_count_html = 0 THEN
      IF invite_text IS DISTINCT FROM invite_html OR invite_text IS NULL THEN
        RETURN 'origin';
      END IF;
      IF p_origin IS NOT NULL AND left(invite_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
        RETURN 'origin';
      END IF;
      IF p_origin IS NULL AND invite_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/login/invite/ready$' THEN
        RETURN 'origin';
      END IF;
      RETURN NULL;
    END IF;
    IF offer_count_text IS DISTINCT FROM 1
      OR offer_count_html IS DISTINCT FROM 1
      OR offer_text IS DISTINCT FROM offer_html
      OR offer_text IS NULL
      OR right(offer_text, length(p_case_ref)) IS DISTINCT FROM p_case_ref
      OR invite_count_text IS DISTINCT FROM 0
      OR invite_count_html IS DISTINCT FROM 0
    THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND left(offer_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND offer_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;

  IF p_template = 'TELLOYA_ENQUIRY_CAPTURED' THEN
    IF p_case_ref IS NULL OR p_case_ref !~ '^te-[0-9a-f]{64}$' THEN
      RETURN 'origin';
    END IF;
    IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_text, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    SELECT count(*) INTO offer_count_text
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}', 'g');
    SELECT count(*) INTO offer_count_html
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}', 'g');
    offer_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}');
    offer_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/telloya/enquiries/te-[0-9a-f]{64}');
    IF offer_count_text IS DISTINCT FROM 1
      OR offer_count_html IS DISTINCT FROM 1
      OR offer_text IS DISTINCT FROM offer_html
      OR offer_text IS NULL
      OR right(offer_text, length(p_case_ref)) IS DISTINCT FROM p_case_ref
    THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND left(offer_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND offer_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/portal/telloya/enquiries/te-[0-9a-f]{64}$' THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;

  IF p_template = 'TELLOYA_TEST_SUMMARY' THEN
    IF p_case_ref IS NULL OR p_case_ref !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
      RETURN 'origin';
    END IF;
    IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
      RETURN 'origin';
    END IF;
    IF position(p_case_ref IN coalesce(p_text, '')) = 0 OR position(p_case_ref IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    SELECT count(*) INTO offer_count_text
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection', 'g');
    SELECT count(*) INTO offer_count_html
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection', 'g');
    offer_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection');
    offer_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection');
    IF offer_count_text IS DISTINCT FROM 1
      OR offer_count_html IS DISTINCT FROM 1
      OR offer_text IS DISTINCT FROM offer_html
      OR offer_text IS NULL
      OR position('/' || p_case_ref || '/connection' IN offer_text) = 0
    THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NOT NULL AND left(offer_text, length(p_origin) + 1) IS DISTINCT FROM p_origin || '/' THEN
      RETURN 'origin';
    END IF;
    IF p_origin IS NULL AND offer_text !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app/portal/onboarding/setup/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/connection$' THEN
      RETURN 'origin';
    END IF;
    RETURN NULL;
  END IF;

  needs_portal := p_template IN (
    'EVIDENCE_REQUEST', 'QUOTE_OFFER', 'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION'
  );
  IF NOT needs_portal THEN
    RETURN 'origin';
  END IF;
  IF p_case_ref IS NOT NULL THEN
    IF position(p_case_ref IN coalesce(p_text, '')) = 0 OR position(p_case_ref IN coalesce(p_html, '')) = 0 THEN
      RETURN 'origin';
    END IF;
    FOR ref IN
      SELECT m[1] FROM regexp_matches(body, '((?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})', 'g') AS m
    LOOP
      IF ref IS DISTINCT FROM p_case_ref THEN
        RETURN 'origin';
      END IF;
    END LOOP;
  END IF;
  IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_text, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  IF p_origin IS NULL AND position('https://profilerelaunch-customer-git-develop-' IN coalesce(p_text, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  IF p_origin IS NOT NULL AND position(p_origin IN coalesce(p_html, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  IF p_template IN ('EVIDENCE_REQUEST', 'QUOTE_OFFER') THEN
    SELECT count(*) INTO text_actions
    FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g');
    SELECT count(*) INTO html_actions
    FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g');
    text_action := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
    html_action := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
    IF text_actions IS DISTINCT FROM 1 OR html_actions IS DISTINCT FROM 1 OR text_action IS DISTINCT FROM html_action THEN
      RETURN 'origin';
    END IF;
  END IF;
  IF p_template = 'GUIDED_PACK_READY'
    AND (
      admin_private.fulfilment_page_count_v1(p_text, 'documents') IS DISTINCT FROM 1
      OR admin_private.fulfilment_page_count_v1(p_html, 'documents') IS DISTINCT FROM 1
    )
  THEN
    RETURN 'origin';
  END IF;
  IF p_template = 'GUIDED_COMPLETION'
    AND (
      position('/portal/cases/' IN coalesce(p_text, '')) = 0
      OR position('/documents' IN coalesce(p_text, '')) = 0
      OR position('/portal/cases/' IN coalesce(p_html, '')) = 0
      OR position('/documents' IN coalesce(p_html, '')) = 0
    )
  THEN
    RETURN 'origin';
  END IF;
  IF p_template = 'GUIDED_PAYMENT_REQUEST'
    AND (
      position('/portal/cases/' IN coalesce(p_text, '')) = 0
      OR position('/payments' IN coalesce(p_text, '')) = 0
      OR position('/portal/cases/' IN coalesce(p_html, '')) = 0
      OR position('/payments' IN coalesce(p_html, '')) = 0
      OR position('/action/' IN body) > 0
    )
  THEN
    RETURN 'origin';
  END IF;
  RETURN NULL;
END;
$fn$;

CREATE OR REPLACE FUNCTION admin_private.dev_mail_link_reason_payment_v1(
  p_template text, p_text text, p_html text, p_origin text, p_case_ref text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  body text := coalesce(p_text, '') || ' ' || coalesce(p_html, '');
  url text;
  setup_text text;
  setup_html text;
  receipt_text text;
  receipt_html text;
  setup_count_text integer;
  setup_count_html integer;
  receipt_count_text integer;
  receipt_count_html integer;
  v_setup text;
  v_receipt text;
BEGIN
  IF p_template IS DISTINCT FROM 'TELLOYA_PAYMENT_CONFIRMATION' THEN
    RETURN admin_private.dev_mail_link_reason_core_v1(p_template, p_text, p_html, p_origin, p_case_ref);
  END IF;
  IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
    RETURN 'origin';
  END IF;
  IF p_origin IS NULL OR NOT admin_private.telloya_payment_confirmation_origin_ok_v1(p_origin) THEN
    RETURN 'origin';
  END IF;
  v_setup := p_origin || '/portal/onboarding/setup';
  v_receipt := p_origin || '/portal/payments';
  -- Query strings and fragments are validated on extracted URLs only.
  -- CSS hex colours in the HTML body are not URL fragments.
  FOR url IN
    SELECT m[1] FROM regexp_matches(body, 'https?://[^[:space:]<>"]+', 'g') AS m
  LOOP
    IF left(url, 8) IS DISTINCT FROM 'https://'
      OR position('?' in url) > 0
      OR position('#' in url) > 0
    THEN
      RETURN 'origin';
    END IF;
    IF url IN (
      'https://profilerelaunch.com',
      'https://profilerelaunch.com/',
      'https://www.profilerelaunch.com',
      'https://www.profilerelaunch.com/',
      'https://profilerelaunch.com/brand/profile-relaunch-logo.png',
      'https://profilerelaunch.com/brand/profile-relaunch-logo-light.png',
      'https://telloya.com',
      'https://telloya.com/',
      'https://www.telloya.com',
      'https://www.telloya.com/',
      'https://telloya.com/brand/telloya-connected-t-lockup-email.png'
    ) THEN
      CONTINUE;
    END IF;
    IF NOT (url = p_origin OR left(url, length(p_origin) + 1) = p_origin || '/') THEN
      RETURN 'foreign_link';
    END IF;
    IF url IS DISTINCT FROM v_setup AND url IS DISTINCT FROM v_receipt THEN
      RETURN 'origin';
    END IF;
  END LOOP;
  SELECT count(*) INTO setup_count_text
  FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/onboarding/setup', 'g');
  SELECT count(*) INTO setup_count_html
  FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/onboarding/setup', 'g');
  SELECT count(*) INTO receipt_count_text
  FROM regexp_matches(coalesce(p_text, ''), 'https://[^[:space:]<>"]+/portal/payments', 'g');
  SELECT count(*) INTO receipt_count_html
  FROM regexp_matches(coalesce(p_html, ''), 'https://[^[:space:]<>"]+/portal/payments', 'g');
  setup_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/setup');
  setup_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/onboarding/setup');
  receipt_text := substring(coalesce(p_text, '') FROM 'https://[^[:space:]<>"]+/portal/payments');
  receipt_html := substring(coalesce(p_html, '') FROM 'https://[^[:space:]<>"]+/portal/payments');
  IF setup_count_text IS DISTINCT FROM 1
    OR setup_count_html IS DISTINCT FROM 1
    OR receipt_count_text IS DISTINCT FROM 1
    OR receipt_count_html IS DISTINCT FROM 1
    OR setup_text IS DISTINCT FROM setup_html
    OR receipt_text IS DISTINCT FROM receipt_html
    OR setup_text IS DISTINCT FROM v_setup
    OR receipt_text IS DISTINCT FROM v_receipt
  THEN
    RETURN 'origin';
  END IF;
  IF position('Your Telloya payment is confirmed' IN coalesce(p_text, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  IF position('The receptionist will not start answering calls' IN coalesce(p_text, '')) = 0 THEN
    RETURN 'origin';
  END IF;
  RETURN NULL;
END;
$fn$;

CREATE OR REPLACE FUNCTION admin_private.dev_mail_link_reason_v1(
  p_template text, p_text text, p_html text, p_origin text, p_case_ref text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $fn$
DECLARE
  body text := coalesce(p_text, '') || ' ' || coalesce(p_html, '');
  url text;
  setup_path text;
  review_url text;
BEGIN
  IF p_template IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW' THEN
    RETURN admin_private.dev_mail_link_reason_payment_v1(p_template, p_text, p_html, p_origin, p_case_ref);
  END IF;
  IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
    RETURN 'origin';
  END IF;
  IF p_case_ref IS NOT NULL AND p_case_ref ~ '^VC-[0-9]{2}-[A-Z0-9]{6}$' THEN
    setup_path := '/portal/onboarding/setup/' || p_case_ref || '/receptionist';
    review_url := p_origin || setup_path;
  END IF;
  FOR url IN
    SELECT m[1] FROM regexp_matches(body, 'https?://[^[:space:]<>"]+', 'g') AS m
  LOOP
    IF left(url, 8) IS DISTINCT FROM 'https://'
      OR position('?' in url) > 0
      OR position('#' in url) > 0
    THEN
      RETURN 'origin';
    END IF;
    IF url IN (
      'https://profilerelaunch.com',
      'https://profilerelaunch.com/',
      'https://www.profilerelaunch.com',
      'https://www.profilerelaunch.com/',
      'https://profilerelaunch.com/brand/profile-relaunch-logo.png',
      'https://profilerelaunch.com/brand/profile-relaunch-logo-light.png',
      'https://telloya.com',
      'https://telloya.com/',
      'https://www.telloya.com',
      'https://www.telloya.com/',
      'https://telloya.com/brand/telloya-connected-t-lockup-email.png'
    ) THEN
      CONTINUE;
    END IF;
    IF review_url IS NOT NULL AND url = review_url THEN
      CONTINUE;
    END IF;
    RETURN 'foreign_link';
  END LOOP;
  IF setup_path IS NOT NULL THEN
    IF position(setup_path IN coalesce(p_text, '')) = 0
      OR position(setup_path IN coalesce(p_html, '')) = 0
    THEN
      RETURN 'origin';
    END IF;
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.evidence_request_plain_text_v1(text, text[], text, text, integer, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_core_v1(text, text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_payment_v1(text, text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;

