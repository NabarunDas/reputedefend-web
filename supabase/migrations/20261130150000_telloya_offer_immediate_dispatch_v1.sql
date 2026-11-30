BEGIN;

-- ADMIN-TY / issue #528. Immediate shared dispatch for an already-queued TELLOYA_OFFER.
-- Schema and functions only. containsDataChange false.
-- Does not insert an activation row, enable a worker, or send mail by itself.
-- Reuses admin_private.dev_mail_lease_queued_send_v1 with p_recent = false (same as pack publish).
-- Sweep claim (dev_mail_dispatch_claim_v1) keeps the activation gate; this path does not.

CREATE OR REPLACE FUNCTION admin_private.dev_mail_lease_queued_send_v1(
  p_communication uuid,
  p_customer_origin text,
  p_recent boolean
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  comm public.communications;
  expected text;
  text_upload text;
  html_upload text;
  text_urls integer;
  html_urls integer;
  outbox admin_private.job_outbox;
  row admin_private.jobs;
  token uuid;
  attempt_no integer;
  v_key text;
  v_link text;
  v_case_ref text;
  v_ready text;
BEGIN
  IF p_communication IS NULL
    OR p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
  END IF;
  SELECT * INTO comm
  FROM public.communications
  WHERE id = p_communication
  FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.communications WHERE id = p_communication) THEN
      RETURN jsonb_build_object('status', 'conflict', 'reason', 'locked');
    END IF;
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF comm.lifecycle IS DISTINCT FROM 'QUEUED' OR comm.content_locked IS NOT TRUE THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF comm.template_key = 'PAYMENT_CONFIRMATION' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'payment_worker_owned');
  END IF;
  IF comm.template_key = 'TELLOYA_OFFER' THEN
    IF comm.case_id IS NOT NULL
      OR comm.commercial_subscription_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.commercial_subscriptions sub
        JOIN public.customers cu ON cu.id = sub.customer_id
        WHERE sub.id = comm.commercial_subscription_id
          AND sub.customer_id = comm.customer_id
          AND sub.business_id = comm.business_id
          AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(cu.email)
      )
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient_mismatch');
    END IF;
    v_ready := admin_private.telloya_offer_mail_provider_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.cases cs
    JOIN public.customers cu ON cu.id = cs.customer_id
    WHERE cs.id = comm.case_id
      AND comm.customer_id = cs.customer_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(cu.email)
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient_mismatch');
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.email_suppressions s
    WHERE s.address_normalized = admin_private.normalize_email_v1(comm.recipient)
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'suppressed');
  END IF;
  IF comm.delivery_status IN (
    'PROVIDER_ACCEPTED', 'DELIVERED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE',
    'BOUNCED', 'COMPLAINED', 'SUPPRESSED', 'FAILED'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed');
  END IF;
  v_key := 'send-email:' || comm.id::text || ':v' || comm.content_version::text;
  IF comm.delivery_status = 'ACCEPTANCE_UNKNOWN' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'acceptance_unknown');
  END IF;
  IF length(v_key) > 200 THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  IF comm.template_key = 'TELLOYA_OFFER' THEN
    SELECT sub.public_ref INTO v_case_ref
    FROM public.commercial_subscriptions sub
    WHERE sub.id = comm.commercial_subscription_id;
  ELSE
    SELECT cs.public_ref INTO v_case_ref FROM public.cases cs WHERE cs.id = comm.case_id;
  END IF;
  v_link := admin_private.dev_mail_link_reason_v1(comm.template_key, comm.body_text, comm.body_html, p_customer_origin, v_case_ref);
  IF v_link IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', v_link);
  END IF;
  IF comm.template_key = 'GUIDED_PACK_READY' THEN
    expected := 'documents';
    text_upload := substring(comm.body_text from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
    html_upload := substring(coalesce(comm.body_html, '') from 'https://[A-Za-z0-9.-]+/portal/cases/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}/(?:payments|documents)');
    text_urls := admin_private.fulfilment_page_count_v1(comm.body_text, expected);
    html_urls := admin_private.fulfilment_page_count_v1(comm.body_html, expected);
    IF comm.body_html IS NULL
      OR text_urls IS DISTINCT FROM 1
      OR html_urls IS DISTINCT FROM 1
      OR text_upload IS DISTINCT FROM html_upload
      OR text_upload IS NULL
      OR position(p_customer_origin || '/portal/cases/' IN text_upload) IS DISTINCT FROM 1
      OR right(text_upload, length(expected)) IS DISTINCT FROM expected
      OR position('/action/' in comm.body_text) > 0
      OR position('/action/' in comm.body_html) > 0
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
    END IF;
  END IF;
  SELECT * INTO outbox FROM admin_private.job_outbox WHERE event_key = v_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF outbox.topic IS DISTINCT FROM 'SEND_EMAIL'
    OR outbox.aggregate_id IS DISTINCT FROM comm.id
    OR outbox.payload->>'communicationId' IS DISTINCT FROM comm.id::text
    OR outbox.payload->>'contentVersion' IS DISTINCT FROM comm.content_version::text
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  IF p_recent
    AND comm.first_provider_attempt_at IS NULL
    AND coalesce(comm.queued_at, comm.created_at) < now() - interval '2 hours'
    AND NOT EXISTS (
      SELECT 1
      FROM admin_private.jobs j
      WHERE j.outbox_id = outbox.id
        AND j.job_type = 'SEND_EMAIL'
        AND j.status = 'RETRY'
        AND j.scheduled_at <= now()
    )
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
  END IF;
  IF outbox.promoted_at IS NULL AND outbox.available_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
  END IF;
  IF comm.first_provider_attempt_at IS NOT NULL AND EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    WHERE j.outbox_id = outbox.id
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RUNNING'
      AND j.lease_expires_at IS NOT NULL
      AND j.lease_expires_at >= now()
  ) THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased');
  END IF;
  IF comm.first_provider_attempt_at IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    WHERE j.outbox_id = outbox.id
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RETRY'
      AND j.scheduled_at <= now()
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'acceptance_unknown');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    WHERE j.outbox_id = outbox.id
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RUNNING'
      AND j.lease_expires_at IS NOT NULL
      AND j.lease_expires_at >= now()
  ) THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    WHERE j.outbox_id = outbox.id
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'DEAD_LETTER'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter');
  END IF;
  IF outbox.promoted_at IS NULL THEN
    INSERT INTO admin_private.jobs(outbox_id, job_type, idempotency_key, payload, status, scheduled_at)
    VALUES (outbox.id, 'SEND_EMAIL', outbox.event_key, outbox.payload, 'PENDING', outbox.available_at)
    ON CONFLICT (outbox_id) DO NOTHING;
    UPDATE admin_private.job_outbox
      SET promoted_at = now(), last_error = NULL
      WHERE id = outbox.id AND promoted_at IS NULL;
  END IF;
  SELECT * INTO row FROM admin_private.jobs WHERE outbox_id = outbox.id FOR UPDATE;
  IF row.id IS NULL OR row.job_type IS DISTINCT FROM 'SEND_EMAIL' OR row.idempotency_key IS DISTINCT FROM v_key THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  IF row.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'already_processed', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'DEAD_LETTER' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', row.status);
  END IF;
  IF row.status = 'RUNNING' AND row.lease_expires_at IS NOT NULL AND row.lease_expires_at >= now() THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased', 'jobId', row.id);
  END IF;
  IF row.status IN ('PENDING', 'RETRY') AND row.scheduled_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'jobId', row.id);
  END IF;
  IF row.status = 'RUNNING' THEN
    IF row.attempts >= row.max_attempts THEN
      PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'DEAD_LETTER', 'Maximum attempts exhausted after worker lease expiry');
      UPDATE admin_private.jobs
        SET status = 'DEAD_LETTER', dead_lettered_at = now(), lease_expires_at = NULL,
            lease_owner = NULL, lease_token = NULL,
            last_error = 'Maximum attempts exhausted after worker lease expiry',
            updated_at = now(), record_version = row.record_version + 1
        WHERE id = row.id AND status = 'RUNNING';
      RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
    END IF;
    PERFORM admin_private.finish_job_attempt_v1(row.id, row.lease_token, 'LEASE_EXPIRED', 'Lease expired before completion');
  ELSIF row.attempts >= row.max_attempts THEN
    UPDATE admin_private.jobs
      SET status = 'DEAD_LETTER', dead_lettered_at = now(), lease_expires_at = NULL,
          lease_owner = NULL, lease_token = NULL,
          last_error = 'Maximum attempts exhausted after worker lease expiry',
          updated_at = now(), record_version = row.record_version + 1
      WHERE id = row.id AND status IN ('PENDING', 'RETRY');
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter', 'jobId', row.id, 'jobStatus', 'DEAD_LETTER');
  END IF;
  token := extensions.gen_random_uuid();
  SELECT coalesce(max(a.attempt_number), 0) + 1 INTO attempt_no
  FROM admin_private.job_attempts a WHERE a.job_id = row.id;
  UPDATE admin_private.jobs
    SET status = 'RUNNING', claimed_at = now(),
        lease_expires_at = now() + make_interval(secs => 120),
        lease_owner = 'dev-mail-dispatch', lease_token = token,
        attempts = row.attempts + 1, updated_at = now(),
        record_version = row.record_version + 1
    WHERE id = row.id AND attempts < max_attempts
    RETURNING * INTO row;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'leased');
  END IF;
  INSERT INTO admin_private.job_attempts(job_id, attempt_number, lease_owner, lease_token, deployment_id)
  VALUES (row.id, attempt_no, 'dev-mail-dispatch', token, NULL);
  RETURN jsonb_build_object(
    'status', 'success',
    'replay', false,
    'jobId', row.id,
    'jobType', row.job_type,
    'idempotencyKey', row.idempotency_key,
    'payload', row.payload,
    'leaseToken', token
  );
END;
$$;

-- Invite-path TELLOYA_OFFER bodies use /login/invite/ready without embedding VC- public_ref.
-- Keep subscription public_ref validation for the offer-URL branch only.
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
      'https://profilerelaunch.com/brand/profile-relaunch-logo.png'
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

REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  TO service_role;

-- Exact communication only. Caller supplies the id returned by telloya_offer_mail_v1.
-- Does not accept a recipient. Does not require activation. Sweep stays closed.
CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_claim_telloya_offer_v1(
  p_communication uuid,
  p_customer_origin text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  comm public.communications;
BEGIN
  IF p_communication IS NULL
    OR p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
  END IF;
  SELECT * INTO comm
  FROM public.communications
  WHERE id = p_communication;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_queued');
  END IF;
  IF comm.template_key IS DISTINCT FROM 'TELLOYA_OFFER' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
  END IF;
  RETURN admin_private.dev_mail_lease_queued_send_v1(comm.id, p_customer_origin, false);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.dev_mail_lease_queued_send_v1(uuid, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.dev_mail_dispatch_claim_telloya_offer_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_claim_telloya_offer_v1(uuid, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
