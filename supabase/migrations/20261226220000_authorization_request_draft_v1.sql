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
