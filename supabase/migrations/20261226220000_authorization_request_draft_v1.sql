-- Additive authorization-request draft and CASE_UPDATE origin extraction.
-- Not applied to hosted canonical DEV. Do not apply without separate owner
-- approval. Do not apply to Production. Do not replay 20261226200000.

CREATE FUNCTION admin_private.authorization_request_snapshot_reason_v1(
  p_subject text,
  p_text text,
  p_html text,
  p_origin text,
  p_case_ref text,
  p_kind text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  expected_url text;
BEGIN
  IF p_kind IS DISTINCT FROM 'SERVICE_AGREEMENT' AND p_kind IS DISTINCT FROM 'CASE_MANAGEMENT_PERMISSION' THEN
    RETURN 'kind';
  END IF;
  IF p_origin IS NULL OR p_origin !~ '^https://[A-Za-z0-9.-]+$' THEN
    RETURN 'origin';
  END IF;
  IF p_case_ref IS NULL OR p_case_ref !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN 'case_ref';
  END IF;
  IF p_subject IS NULL OR p_text IS NULL OR p_html IS NULL THEN
    RETURN 'snapshot';
  END IF;
  IF position(p_case_ref IN p_subject) = 0 OR position(p_case_ref IN p_text) = 0 OR position(p_case_ref IN p_html) = 0 THEN
    RETURN 'case_ref';
  END IF;
  expected_url := p_origin || '/portal/cases/' || p_case_ref || '/service';
  IF position(expected_url IN p_text) = 0 OR position(expected_url IN p_html) = 0 THEN
    RETURN 'destination';
  END IF;
  IF position('#t=' IN p_subject) > 0 OR position('#t=' IN p_text) > 0 OR position('#t=' IN p_html) > 0
    OR position('/action/' IN p_text) > 0 OR position('/action/' IN p_html) > 0
  THEN
    RETURN 'secret_link';
  END IF;
  IF p_kind = 'SERVICE_AGREEMENT' THEN
    IF p_text !~* 'operational service agreement' OR p_html !~* 'operational service agreement' THEN
      RETURN 'kind';
    END IF;
  ELSE
    IF p_text !~* 'case-management permission' OR p_html !~* 'case-management permission' THEN
      RETURN 'kind';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.authorization_request_snapshot_reason_v1(text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.authorization_request_live_reason_v1(
  p_communication uuid,
  p_origin text
) RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  row public.communications;
  a public.customer_actions;
  cs public.cases;
  origin text;
  expected_url text;
BEGIN
  IF p_communication IS NULL THEN RETURN 'communication'; END IF;
  SELECT * INTO row FROM public.communications WHERE id = p_communication;
  IF row.id IS NULL THEN RETURN 'communication'; END IF;
  IF row.template_key IS DISTINCT FROM 'CASE_UPDATE' OR row.customer_action_id IS NULL THEN
    RETURN NULL;
  END IF;
  origin := btrim(coalesce(p_origin, ''));
  IF origin !~ '^https://[A-Za-z0-9.-]+$' THEN
    RETURN 'origin';
  END IF;
  SELECT * INTO a FROM public.customer_actions WHERE id = row.customer_action_id;
  IF a.id IS NULL OR a.kind IS DISTINCT FROM 'AGREEMENT_ACCEPTANCE' THEN
    RETURN 'mismatch';
  END IF;
  SELECT * INTO cs FROM public.cases WHERE id = a.case_id;
  IF cs.id IS NULL
    OR cs.id IS DISTINCT FROM row.case_id
    OR a.customer_id IS DISTINCT FROM row.customer_id
    OR a.business_id IS DISTINCT FROM row.business_id
    OR a.customer_id IS DISTINCT FROM cs.customer_id
    OR a.business_id IS DISTINCT FROM cs.business_id
  THEN
    RETURN 'mismatch';
  END IF;
  IF a.status = 'REVOKED' OR a.revoked_at IS NOT NULL THEN RETURN 'revoked'; END IF;
  IF a.status IN ('COMPLETED', 'DECLINED') OR a.completed_at IS NOT NULL THEN RETURN 'completed'; END IF;
  IF a.status IS DISTINCT FROM 'OPEN' THEN RETURN 'action'; END IF;
  IF a.expires_at IS NULL OR a.expires_at <= now() THEN RETURN 'expired'; END IF;
  IF cs.public_ref IS NULL OR cs.public_ref !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN 'case_ref';
  END IF;
  expected_url := origin || '/portal/cases/' || cs.public_ref || '/service';
  IF position(expected_url IN coalesce(row.body_text, '')) = 0
    OR position(expected_url IN coalesce(row.body_html, '')) = 0
  THEN
    RETURN 'destination';
  END IF;
  IF position('#t=' IN coalesce(row.body_text, '')) > 0
    OR position('#t=' IN coalesce(row.body_html, '')) > 0
    OR position('/action/' IN coalesce(row.body_text, '')) > 0
    OR position('/action/' IN coalesce(row.body_html, '')) > 0
  THEN
    RETURN 'secret_link';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.authorization_request_live_reason_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_draft_authorization_request_v1(
  p_token text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  actor uuid;
  case_id uuid;
  action_id uuid;
  origin text;
  subject text;
  body_text text;
  body_html text;
  from_address text;
  reply_to text;
  fp text;
  cached jsonb;
  cs public.cases;
  c public.customers;
  a public.customer_actions;
  v public.agreement_versions;
  comm public.communications;
  reason text;
  expected_kind text;
  result jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN RETURN jsonb_build_object('status', 'unauthorized'); END IF;
  actor := (s->>'userId')::uuid;
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 400000
  THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  BEGIN
    case_id := (p_payload->>'caseId')::uuid;
    action_id := (p_payload->>'actionId')::uuid;
  EXCEPTION WHEN invalid_text_representation OR datatype_mismatch THEN
    RETURN jsonb_build_object('status', 'invalid');
  END;
  origin := btrim(coalesce(p_payload->>'customerOrigin', ''));
  subject := btrim(coalesce(p_payload->>'subject', ''));
  body_text := p_payload->>'bodyText';
  body_html := p_payload->>'bodyHtml';
  from_address := lower(btrim(coalesce(p_payload->>'fromAddress', '')));
  expected_kind := btrim(coalesce(p_payload->>'kind', ''));
  IF case_id IS NULL OR action_id IS NULL
    OR origin !~ '^https://[A-Za-z0-9.-]+$'
    OR subject = '' OR body_text IS NULL OR body_html IS NULL
    OR expected_kind NOT IN ('SERVICE_AGREEMENT', 'CASE_MANAGEMENT_PERMISSION')
  THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  IF from_address = '' THEN
    from_address := NULL;
  ELSIF from_address !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' OR length(from_address) > 254 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_payload->>'replyTo' IS NULL OR btrim(p_payload->>'replyTo') = '' THEN
    reply_to := NULL;
  ELSE
    reply_to := lower(btrim(p_payload->>'replyTo'));
    IF length(reply_to) > 254 OR reply_to !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
  END IF;
  fp := md5(jsonb_build_array(
    'draft_authorization_request', case_id, action_id, origin, subject,
    md5(body_text), md5(body_html), coalesce(from_address, ''), coalesce(reply_to, ''), expected_kind
  )::text);
  cached := admin_private.communication_receipt_v1(actor, p_request, fp);
  IF cached IS NOT NULL THEN RETURN cached; END IF;

  SELECT * INTO cs FROM public.cases WHERE id = case_id FOR UPDATE;
  IF cs.id IS NULL THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  IF cs.status IN ('CLOSED', 'CANCELLED') THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'case_closed');
  END IF;
  SELECT * INTO a FROM public.customer_actions WHERE id = action_id FOR UPDATE;
  IF a.id IS NULL OR a.case_id IS DISTINCT FROM cs.id THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'mismatch');
  END IF;
  IF a.kind IS DISTINCT FROM 'AGREEMENT_ACCEPTANCE' OR a.status IS DISTINCT FROM 'OPEN' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'action');
  END IF;
  IF a.expires_at IS NULL OR a.expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'expired');
  END IF;
  SELECT * INTO v FROM public.agreement_versions WHERE id = a.agreement_version_id;
  IF v.id IS NULL OR v.case_id IS DISTINCT FROM cs.id OR v.agreement_kind IS DISTINCT FROM expected_kind THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'mismatch');
  END IF;
  IF a.customer_id IS DISTINCT FROM cs.customer_id OR a.business_id IS DISTINCT FROM cs.business_id THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'mismatch');
  END IF;
  SELECT * INTO c FROM public.customers WHERE id = cs.customer_id;
  IF c.id IS NULL OR NOT admin_private.contact_verified_v1(cs.customer_id, 'email') THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'contact_unverified');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.business_memberships m
    WHERE m.customer_id = cs.customer_id AND m.business_id = cs.business_id AND m.status = 'verified'
  ) THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'authority_unverified'); END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.email_suppressions sup
    WHERE sup.address_normalized = admin_private.normalize_email_v1(c.email)
  ) THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'suppressed'); END IF;
  IF p_payload ? 'recipient'
    AND nullif(btrim(coalesce(p_payload->>'recipient', '')), '') IS NOT NULL
    AND admin_private.normalize_email_v1(p_payload->>'recipient') IS DISTINCT FROM admin_private.normalize_email_v1(c.email)
  THEN RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient_mismatch'); END IF;
  IF admin_private.normalize_email_v1(a.expected_email_snapshot) IS DISTINCT FROM admin_private.normalize_email_v1(c.email) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient_mismatch');
  END IF;
  IF cs.public_ref IS NULL OR cs.public_ref !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'case_ref');
  END IF;
  reason := admin_private.authorization_request_snapshot_reason_v1(
    subject, body_text, body_html, origin, cs.public_ref, expected_kind
  );
  IF reason IS NOT NULL THEN RETURN jsonb_build_object('status', 'denied', 'reason', reason); END IF;

  SELECT * INTO comm FROM public.communications
    WHERE customer_action_id = a.id
      AND template_key = 'CASE_UPDATE'
      AND lifecycle IS DISTINCT FROM 'CANCELLED'
    ORDER BY created_at DESC
    LIMIT 1;
  IF comm.id IS NOT NULL THEN
    result := jsonb_build_object(
      'status', 'success', 'id', comm.id, 'lifecycle', comm.lifecycle,
      'deliveryStatus', comm.delivery_status, 'replay', true, 'version', comm.record_version
    );
    INSERT INTO admin_private.communication_command_receipts(request_id, actor_id, fingerprint, response, created_at)
    VALUES (p_request, actor, fp, result, now());
    RETURN result;
  END IF;

  INSERT INTO public.communications(
    case_id, customer_id, business_id, customer_action_id,
    channel, communication_type, direction, recipient, subject, body_text, body_html,
    status, lifecycle, delivery_status, template_key, template_version,
    author_id, sender_address, reply_to_address,
    content_version, record_version, content_locked
  ) VALUES (
    cs.id, cs.customer_id, cs.business_id, a.id,
    'EMAIL', 'CASE_UPDATE', 'OUTBOUND', admin_private.normalize_email_v1(c.email), subject, body_text, body_html,
    'PENDING', 'DRAFT', 'NONE', 'CASE_UPDATE', 1,
    actor, from_address, reply_to,
    1, 1, false
  ) RETURNING * INTO comm;

  PERFORM admin_private.write_record_audit_v1(
    actor, 'COMMUNICATION_CHANGED', 'success', comm.id, p_request, 'communication',
    'Drafted an authorization request. It has not been reviewed or sent.',
    jsonb_build_object(
      'operation', 'draft_authorization_request',
      'communicationId', comm.id,
      'actionId', a.id,
      'caseId', cs.id,
      'kind', expected_kind
    )
  );
  result := jsonb_build_object(
    'status', 'success', 'id', comm.id, 'lifecycle', comm.lifecycle,
    'deliveryStatus', comm.delivery_status, 'replay', false, 'version', comm.record_version
  );
  INSERT INTO admin_private.communication_command_receipts(request_id, actor_id, fingerprint, response, created_at)
  VALUES (p_request, actor, fp, result, now());
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_draft_authorization_request_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_draft_authorization_request_v1(text, uuid, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.communication_load_send_v1(p_communication uuid, p_content_version integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  row public.communications;
  origin text;
  upload text;
  invitation_hash text;
  invitation_request uuid;
  invitation_generation integer;
  case_public_ref text;
  expected_url text;
  result jsonb;
BEGIN
  IF p_communication IS NULL OR p_content_version IS NULL OR p_content_version < 1 THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO row FROM public.communications WHERE id = p_communication;
  IF row.id IS NULL OR row.lifecycle IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF row.lifecycle <> 'QUEUED' OR row.content_locked IS NOT TRUE OR row.content_version <> p_content_version
    OR btrim(coalesce(row.recipient, '')) = '' OR btrim(coalesce(row.subject, '')) = ''
    OR btrim(coalesce(row.body_text, '')) = '' OR btrim(coalesce(row.sender_address, '')) = ''
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF row.template_key IN ('EVIDENCE_REQUEST', 'QUOTE_OFFER') THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/action/[0-9a-f-]{36}');
    IF upload IS NULL OR position('#t=' in row.body_text) > 0 OR position('#t=' in coalesce(row.body_html, '')) > 0 THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    origin := regexp_replace(upload, '/action/.*$', '');
  ELSIF row.template_key = 'GUIDED_PAYMENT_REQUEST' THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/payments');
    IF upload IS NULL
      OR position('#t=' in row.body_text) > 0
      OR position('#t=' in coalesce(row.body_html, '')) > 0
      OR position('/action/' in row.body_text) > 0
      OR position('/action/' in coalesce(row.body_html, '')) > 0
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    origin := regexp_replace(upload, '/portal/cases/.*$', '');
  ELSIF row.template_key IN ('PAYMENT_CONFIRMATION', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION') THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
    IF upload IS NULL OR position('#t=' in row.body_text) > 0 OR position('#t=' in coalesce(row.body_html, '')) > 0
      OR position('/action/' in row.body_text) > 0 OR position('/action/' in coalesce(row.body_html, '')) > 0
    THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    origin := regexp_replace(upload, '/portal/cases/.*$', '');
  ELSIF row.template_key = 'CUSTOMER_PORTAL_INVITATION' THEN
    upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/login/invite/ready');
    IF upload IS NULL
      OR position('#t=' in row.body_text) > 0
      OR position('#t=' in coalesce(row.body_html, '')) > 0
      OR row.body_text ~ '/login/invite/[a-f0-9]{64}'
      OR coalesce(row.body_html, '') ~ '/login/invite/[a-f0-9]{64}'
      OR admin_private.invitation_placeholder_count_v1(row.body_text) IS DISTINCT FROM 1
      OR admin_private.invitation_placeholder_count_v1(row.body_html) IS DISTINCT FROM 1
    THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    origin := regexp_replace(upload, '/login/invite/ready$', '');
    SELECT token_hash INTO invitation_hash
    FROM admin_private.onboarding_invitations
    WHERE communication_id = row.id
      AND revoked_at IS NULL
      AND consumed_at IS NULL
      AND expires_at > now();
    IF invitation_hash IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  ELSIF row.template_key = 'TELLOYA_OFFER' THEN
    IF position('/login/invite/ready' IN row.body_text) > 0 THEN
      upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/login/invite/ready');
      IF upload IS NULL
        OR position('#t=' in row.body_text) > 0
        OR position('#t=' in coalesce(row.body_html, '')) > 0
        OR row.body_text ~ '/login/invite/[a-f0-9]{64}'
        OR coalesce(row.body_html, '') ~ '/login/invite/[a-f0-9]{64}'
        OR admin_private.invitation_placeholder_count_v1(row.body_text) IS DISTINCT FROM 1
        OR admin_private.invitation_placeholder_count_v1(row.body_html) IS DISTINCT FROM 1
      THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
      origin := regexp_replace(upload, '/login/invite/ready$', '');
      SELECT token_hash, onboarding_request_id, generation
        INTO invitation_hash, invitation_request, invitation_generation
      FROM admin_private.onboarding_invitations
      WHERE communication_id = row.id
        AND revoked_at IS NULL
        AND consumed_at IS NULL
        AND expires_at > now();
      IF invitation_hash IS NULL OR invitation_request IS NULL OR invitation_generation IS NULL THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
    ELSE
      upload := substring(row.body_text from 'https://[A-Za-z0-9.-]+/portal/onboarding/offer/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}');
      IF upload IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
      origin := regexp_replace(upload, '/portal/onboarding/offer/.*$', '');
    END IF;
  ELSIF row.template_key = 'CASE_UPDATE' THEN
    IF row.customer_action_id IS NOT NULL THEN
      SELECT cs.public_ref INTO case_public_ref
      FROM public.customer_actions a
      JOIN public.cases cs ON cs.id = a.case_id
      WHERE a.id = row.customer_action_id
        AND cs.id = row.case_id
        AND a.kind = 'AGREEMENT_ACCEPTANCE';
      IF case_public_ref IS NULL OR case_public_ref !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
      expected_url := substring(
        row.body_text
        from 'https://[A-Za-z0-9.-]+/portal/cases/' || case_public_ref || '/service'
      );
      IF expected_url IS NULL
        OR position('#t=' in row.body_text) > 0
        OR position('#t=' in coalesce(row.body_html, '')) > 0
        OR position('/action/' in row.body_text) > 0
        OR position('/action/' in coalesce(row.body_html, '')) > 0
      THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
      origin := regexp_replace(expected_url, '/portal/cases/.*$', '');
      IF admin_private.authorization_request_live_reason_v1(row.id, origin) IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
    END IF;
  END IF;
  result := jsonb_build_object(
    'status', 'success',
    'communicationId', row.id,
    'lifecycle', row.lifecycle,
    'deliveryStatus', coalesce(row.delivery_status, 'NONE'),
    'contentVersion', row.content_version,
    'contentLocked', row.content_locked,
    'recipient', row.recipient,
    'subject', row.subject,
    'bodyText', row.body_text,
    'bodyHtml', row.body_html,
    'templateKey', row.template_key,
    'customerActionId', row.customer_action_id,
    'casePublicRef', case_public_ref,
    'customerOrigin', origin,
    'senderAddress', row.sender_address,
    'replyToAddress', row.reply_to_address,
    'inReplyTo', row.in_reply_to,
    'referencesHeader', row.references_header,
    'rfcMessageId', row.rfc_message_id,
    'linkKeyVersion', row.link_key_version,
    'firstProviderAttemptAt', row.first_provider_attempt_at,
    'suppressed', EXISTS (
      SELECT 1 FROM admin_private.email_suppressions s
      WHERE s.address_normalized = admin_private.normalize_email_v1(row.recipient)
    )
  );
  IF row.template_key = 'CUSTOMER_PORTAL_INVITATION' THEN
    result := result || jsonb_build_object(
      'invitationRequestId', row.invitation_request_id,
      'invitationGeneration', row.invitation_generation,
      'invitationTokenHash', invitation_hash
    );
  ELSIF row.template_key = 'TELLOYA_OFFER' AND invitation_hash IS NOT NULL THEN
    result := result || jsonb_build_object(
      'invitationRequestId', invitation_request,
      'invitationGeneration', invitation_generation,
      'invitationTokenHash', invitation_hash
    );
  END IF;
  RETURN result;
END; $$;

REVOKE ALL ON FUNCTION public.communication_load_send_v1(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.communication_load_send_v1(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_communication_command_v1(
  p_token text, p_request uuid, p_operation text, p_payload jsonb, p_version integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  case_status text;
  result jsonb;
  review_text text;
  review_html text;
  review_key text;
  review_version integer;
  review_action uuid;
  review_request uuid;
  review_case uuid;
  review_upload text;
  review_html_upload text;
  review_text_urls integer;
  review_html_urls integer;
  review_scoped_action uuid;
  review_open_request uuid;
  auth_reason text;
BEGIN
  PERFORM set_config(
    'profilerelaunch.reply_to',
    CASE
      WHEN coalesce(p_payload->>'serverReplyTo', '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
       AND length(btrim(p_payload->>'serverReplyTo')) <= 254
      THEN lower(btrim(p_payload->>'serverReplyTo'))
      ELSE ''
    END,
    true
  );
  IF btrim(coalesce(p_operation, '')) = 'review'
    AND p_payload IS NOT NULL
    AND jsonb_typeof(p_payload) = 'object'
    AND NULLIF(p_payload->>'communicationId', '') IS NOT NULL
  THEN
    SELECT m.body_text, m.body_html, m.template_key, m.template_version,
           m.customer_action_id, m.evidence_request_id, m.case_id
      INTO review_text, review_html, review_key, review_version,
           review_action, review_request, review_case
      FROM public.communications m
      WHERE m.id = NULLIF(p_payload->>'communicationId', '')::uuid;
    IF review_key = 'EVIDENCE_REQUEST' AND coalesce(review_version, 0) >= 3 THEN
      review_upload := substring(coalesce(review_text, '') from 'https://[A-Za-z0-9.-]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
      review_html_upload := substring(coalesce(review_html, '') from 'https://[A-Za-z0-9.-]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
      SELECT count(*)::integer INTO review_text_urls
        FROM regexp_matches(coalesce(review_text, ''), 'https://[A-Za-z0-9.-]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g');
      SELECT count(*)::integer INTO review_html_urls
        FROM regexp_matches(coalesce(review_html, ''), 'https://[A-Za-z0-9.-]+/action/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g');
      SELECT a.id INTO review_scoped_action
        FROM public.customer_actions a
        WHERE a.id = review_action
          AND a.kind = 'COMMUNICATION_ACCESS'
          AND a.status = 'OPEN'
          AND a.expires_at > now()
          AND a.evidence_request_id IS NOT DISTINCT FROM review_request;
      SELECT r.id INTO review_open_request
        FROM public.evidence_requests r
        WHERE r.id = review_request
          AND r.status = 'OPEN'
          AND r.case_id = review_case;
      IF review_text IS NULL
        OR review_html IS NULL
        OR review_upload IS NULL
        OR review_html_upload IS NULL
        OR review_text_urls IS DISTINCT FROM 1
        OR review_html_urls IS DISTINCT FROM 1
        OR review_upload IS DISTINCT FROM review_html_upload
        OR review_upload IS DISTINCT FROM 'https://' || substring(review_upload from 'https://([A-Za-z0-9.-]+)') || '/action/' || review_action::text
        OR review_scoped_action IS NULL
        OR review_open_request IS NULL
        OR position('#t=' in coalesce(review_text, '')) > 0
        OR position('#t=' in coalesce(review_html, '')) > 0
        OR review_html ~* '<\s*(script|iframe|object|embed)\y|javascript:|data:text/html|\son[a-z]+\s*='
      THEN
        RETURN jsonb_build_object('status', 'denied');
      END IF;
    END IF;
  END IF;
  IF btrim(coalesce(p_operation, '')) = 'queue'
    AND p_payload IS NOT NULL
    AND jsonb_typeof(p_payload) = 'object'
    AND NULLIF(p_payload->>'communicationId', '') IS NOT NULL
  THEN
    SELECT c.status INTO case_status
      FROM public.communications m
      JOIN public.cases c ON c.id = m.case_id
      WHERE m.id = NULLIF(p_payload->>'communicationId', '')::uuid
      FOR UPDATE OF c;
    IF case_status IN ('CLOSED', 'CANCELLED') THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    auth_reason := admin_private.authorization_request_live_reason_v1(
      NULLIF(p_payload->>'communicationId', '')::uuid,
      p_payload->>'customerOrigin'
    );
    IF auth_reason IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', auth_reason);
    END IF;
  END IF;
  BEGIN
    result := admin_private.admin_communication_command_core_v1(p_token, p_request, p_operation, p_payload, p_version);
    RETURN result;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM IN (
      'closed_case_send_refused',
      'superseded_communication_immutable',
      'evidence_request_not_specific',
      'evidence_request_link_invalid'
    ) THEN
      RETURN jsonb_build_object('status', 'denied');
    END IF;
    RAISE;
  END;
END;
$fn$;
