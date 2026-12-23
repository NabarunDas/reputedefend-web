-- Telloya telephone setup and activation readiness. Source-only.
-- Do not apply 20261223120000 to hosted DEV.
-- Do not apply 20261223120000 to Production.
-- appliedToDev stays false until a human applies this file.
--
-- Read-only activation evaluate returns a structured readiness report when a
-- Managed Business Number connection is unverified. Live release and live
-- answering stay closed. SETUP_RECEPTIONIST_REVIEW may be claimed through the
-- existing develop mail dispatch path. This file does not send mail, call a
-- provider, turn answering on, or mark a telephone connection verified.

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_telloya_activation_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_environment text,
  p_operation text,
  p_payload jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_operation = 'release'
    AND admin_private.telloya_managed_activation_blocked_v1(p_subscription)
  THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'managed_connection_unverified',
      'live', false,
      'activationPermitted', false
    );
  END IF;
  RETURN admin_private.admin_telloya_activation_command_mvp_v1(
    p_token, p_request, p_subscription, p_location, p_version, p_environment, p_operation, p_payload
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text, jsonb) IS
  'Evaluate returns the MVP readiness report, including outstanding managed routing. Release stays denied while the managed connection is unverified. Live answering stays off.';

CREATE FUNCTION admin_private.telloya_receptionist_review_mail_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  comm public.communications;
BEGIN
  SELECT * INTO comm FROM public.communications WHERE id = p_communication;
  IF comm.id IS NULL
    OR comm.template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    OR comm.case_id IS NOT NULL
    OR comm.commercial_subscription_id IS NULL
  THEN
    RETURN 'not_send_email';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.communication_templates template
    WHERE template.template_key = 'SETUP_RECEPTIONIST_REVIEW'
      AND template.version = comm.template_version
      AND template.status = 'APPROVED'
  ) THEN
    RETURN 'template_not_approved';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_receptionist_demonstrations demo
    JOIN public.commercial_subscriptions sub ON sub.id = demo.subscription_id
    JOIN public.customers customer ON customer.id = demo.customer_id
    WHERE demo.notification_communication_id = comm.id
      AND demo.subscription_id = comm.commercial_subscription_id
      AND demo.customer_id = comm.customer_id
      AND demo.business_id = comm.business_id
      AND demo.status = 'approval_requested'
      AND sub.customer_id = comm.customer_id
      AND sub.business_id = comm.business_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(customer.email)
      AND admin_private.contact_verified_v1(demo.customer_id, 'email') IS TRUE
      AND admin_private.telloya_offer_mail_test_recipient_permitted_v1(demo.customer_id, comm.recipient) IS TRUE
  ) THEN
    RETURN 'review_not_linked';
  END IF;
  -- Demonstration status stays approval_requested after the customer decides.
  -- Dispatch eligibility uses the acceptance row for this subscription, location
  -- and configuration version, not the demonstration status alone.
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_receptionist_demonstrations demo
    JOIN admin_private.commercial_receptionist_acceptances decision
      ON decision.subscription_id = demo.subscription_id
     AND decision.location_id = demo.location_id
     AND decision.configuration_version = demo.configuration_version
    WHERE demo.notification_communication_id = comm.id
      AND demo.subscription_id = comm.commercial_subscription_id
      AND demo.location_id = decision.location_id
      AND demo.configuration_version = decision.configuration_version
  ) THEN
    RETURN 'review_already_decided';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_receptionist_review_mail_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_receptionist_review_mail_ready_v1(uuid) IS
  'SETUP_RECEPTIONIST_REVIEW may be claimed only when the template is approved, the recipient is an enabled DEV test address, the communication is linked to the current approval request, and no customer acceptance exists for that subscription, location and configuration version. Demonstration status remaining approval_requested after acceptance is not permission to send. This is not a general template bypass.';

CREATE FUNCTION admin_private.suppress_obsolete_receptionist_review_notices_v1(
  p_subscription uuid,
  p_keep_demo uuid
) RETURNS integer
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  suppressed integer := 0;
  notice public.communications;
BEGIN
  FOR notice IN
    SELECT mail.*
    FROM public.communications mail
    WHERE mail.template_key = 'SETUP_RECEPTIONIST_REVIEW'
      AND mail.commercial_subscription_id = p_subscription
      AND mail.lifecycle = 'QUEUED'
      AND mail.delivery_status = 'NONE'
      AND mail.first_provider_attempt_at IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM admin_private.commercial_receptionist_demonstrations demo
        WHERE demo.id = p_keep_demo
          AND demo.notification_communication_id = mail.id
      )
    FOR UPDATE
  LOOP
    UPDATE public.communications
    SET lifecycle = 'CANCELLED',
        cancelled_at = pg_catalog.now(),
        updated_at = pg_catalog.now(),
        record_version = record_version + 1
    WHERE id = notice.id
      AND lifecycle = 'QUEUED'
      AND delivery_status = 'NONE';
    IF FOUND THEN
      PERFORM admin_private.append_delivery_event_v1(
        notice.id, 'PERMANENT_FAILURE', 'Obsolete receptionist review notice suppressed. A later approval request replaced it. Nothing was sent.'
      );
      UPDATE admin_private.commercial_receptionist_demonstrations recorded
      SET notification_communication_id = NULL,
          updated_at = pg_catalog.now()
      WHERE recorded.notification_communication_id = notice.id
        AND recorded.id IS DISTINCT FROM p_keep_demo;
      suppressed := suppressed + 1;
    END IF;
  END LOOP;
  RETURN suppressed;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.suppress_obsolete_receptionist_review_notices_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.queue_receptionist_review_notice_v1(
  p_demonstration uuid,
  p_actor uuid
) RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  demo admin_private.commercial_receptionist_demonstrations;
  template_version integer;
  template_subject text;
  template_body text;
  recipient text;
  queued public.communications;
  portal_path text;
  body_text text;
BEGIN
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations
  WHERE id = p_demonstration;
  IF demo.id IS NULL THEN
    RETURN 'template_approval_required';
  END IF;
  PERFORM admin_private.suppress_obsolete_receptionist_review_notices_v1(demo.subscription_id, demo.id);
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations
  WHERE id = p_demonstration;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_receptionist_acceptances decision
    WHERE decision.subscription_id = demo.subscription_id
      AND decision.location_id = demo.location_id
      AND decision.configuration_version = demo.configuration_version
  ) THEN
    RETURN 'already_decided';
  END IF;
  IF demo.notification_communication_id IS NOT NULL THEN
    RETURN 'already_queued';
  END IF;
  SELECT version, subject_template, body_text_template
  INTO template_version, template_subject, template_body
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_RECEPTIONIST_REVIEW'
    AND status = 'APPROVED'
  ORDER BY version DESC
  LIMIT 1;
  IF template_version IS NULL THEN
    RETURN 'template_approval_required';
  END IF;
  SELECT admin_private.normalize_email_v1(email) INTO recipient
  FROM public.customers
  WHERE id = demo.customer_id;
  IF recipient IS NULL
    OR admin_private.contact_verified_v1(demo.customer_id, 'email') IS DISTINCT FROM true
    OR admin_private.telloya_offer_mail_test_recipient_permitted_v1(demo.customer_id, recipient) IS DISTINCT FROM true
  THEN
    RETURN 'recipient_not_allowed';
  END IF;
  SELECT CASE
    WHEN subscription.public_ref ~ '^VC-[0-9]{2}-[A-Z0-9]{6}$'
      THEN E'\n\nReview your receptionist in Setup Centre: /portal/onboarding/setup/' || subscription.public_ref || '/receptionist'
    ELSE ''
  END
  INTO portal_path
  FROM public.commercial_subscriptions subscription
  WHERE subscription.id = demo.subscription_id;
  body_text := template_body || coalesce(portal_path, '');
  INSERT INTO public.communications(
    case_id, customer_id, business_id, commercial_subscription_id,
    channel, communication_type, direction, recipient, subject, body_text, body_html,
    status, lifecycle, delivery_status, template_key, template_version,
    author_id, reviewer_id, reviewed_at, queued_at, sender_address, reply_to_address,
    content_version, record_version, content_locked, link_key_version
  ) VALUES (
    NULL, demo.customer_id, demo.business_id, demo.subscription_id,
    'EMAIL', 'SETUP_RECEPTIONIST_REVIEW', 'OUTBOUND', recipient,
    template_subject, body_text, '<p>' || replace(body_text, E'\n', '<br>') || '</p>',
    'PENDING', 'QUEUED', 'NONE', 'SETUP_RECEPTIONIST_REVIEW', template_version,
    p_actor, p_actor, pg_catalog.now(), pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
    1, 1, true, 1
  ) RETURNING * INTO queued;
  PERFORM admin_private.enqueue_outbox_v1(
    'send-email:' || queued.id::text || ':v' || queued.content_version::text,
    'SEND_EMAIL', 'communication', queued.id,
    jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
  );
  PERFORM admin_private.append_delivery_event_v1(
    queued.id, 'QUEUED', 'Receptionist review notice queued for automatic develop dispatch. Queued is not sent or delivered.'
  );
  UPDATE admin_private.commercial_receptionist_demonstrations recorded
  SET notification_communication_id = queued.id,
      updated_at = pg_catalog.now()
  WHERE recorded.id = demo.id;
  RETURN 'queued';
END;
$$;

COMMENT ON FUNCTION admin_private.queue_receptionist_review_notice_v1(uuid, uuid) IS
  'Queues SETUP_RECEPTIONIST_REVIEW only when that template is approved, the customer is on the existing DEV mail allowlist, and no customer acceptance exists for this subscription, location and configuration version. Obsolete queued notices for the same subscription are cancelled first. A second call while a notice is already linked does not queue another message. Dispatch uses the existing develop mail claim path and does not approve the template.';

CREATE FUNCTION public.admin_receptionist_review_notice_id_v1(p_subscription uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT recorded.notification_communication_id
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = p_subscription
    AND recorded.notification_communication_id IS NOT NULL
  ORDER BY recorded.updated_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.admin_receptionist_review_notice_id_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_receptionist_review_notice_id_v1(uuid)
  TO service_role;

ALTER FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  RENAME TO dev_mail_link_reason_payment_v1;

CREATE FUNCTION admin_private.dev_mail_link_reason_v1(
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
BEGIN
  IF p_template IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW' THEN
    RETURN admin_private.dev_mail_link_reason_payment_v1(p_template, p_text, p_html, p_origin, p_case_ref);
  END IF;
  IF position('/action/' IN body) > 0 OR position('/portal/cases/' IN body) > 0 THEN
    RETURN 'origin';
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
      'https://telloya.com',
      'https://telloya.com/',
      'https://www.telloya.com',
      'https://www.telloya.com/',
      'https://telloya.com/brand/telloya-connected-t-lockup-email.png'
    ) THEN
      CONTINUE;
    END IF;
    RETURN 'foreign_link';
  END LOOP;
  IF p_case_ref IS NOT NULL AND p_case_ref ~ '^VC-[0-9]{2}-[A-Z0-9]{6}$' THEN
    setup_path := '/portal/onboarding/setup/' || p_case_ref || '/receptionist';
    IF position(setup_path IN coalesce(p_text, '')) = 0
      OR position(setup_path IN coalesce(p_html, '')) = 0
    THEN
      RETURN 'origin';
    END IF;
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_payment_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_claim_v1(p_communication uuid, p_customer_origin text)
RETURNS jsonb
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
  IF comm.template_key IS NULL OR comm.template_key NOT IN (
    'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
    'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION', 'TELLOYA_OFFER',
    'TELLOYA_TEST_SUMMARY', 'TELLOYA_PAYMENT_CONFIRMATION', 'SETUP_RECEPTIONIST_REVIEW'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_send_email');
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
  ELSIF comm.template_key = 'TELLOYA_PAYMENT_CONFIRMATION' THEN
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
    v_ready := admin_private.telloya_payment_confirmation_mail_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF comm.template_key = 'TELLOYA_TEST_SUMMARY' THEN
    v_ready := admin_private.telloya_test_summary_mail_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF comm.template_key = 'SETUP_RECEPTIONIST_REVIEW' THEN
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
    v_ready := admin_private.telloya_receptionist_review_mail_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.cases cs
    JOIN public.customers cu ON cu.id = cs.customer_id
    WHERE cs.id = comm.case_id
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
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.dev_mail_dispatch_activation gate
    WHERE coalesce(comm.queued_at, comm.created_at) >= gate.active_from
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'before_activation');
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
  -- A recorded attempt is safe to repeat only when the job itself is a due RETRY.
  -- A live lease stays a conflict. An expired lease without that RETRY stays unsent.
  IF comm.first_provider_attempt_at IS NOT NULL AND EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    JOIN admin_private.job_outbox ob ON ob.id = j.outbox_id
    WHERE ob.event_key = v_key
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
    JOIN admin_private.job_outbox ob ON ob.id = j.outbox_id
    WHERE ob.event_key = v_key
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'DEAD_LETTER'
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'dead_letter');
  END IF;
  IF comm.first_provider_attempt_at IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM admin_private.jobs j
    JOIN admin_private.job_outbox ob ON ob.id = j.outbox_id
    WHERE ob.event_key = v_key
      AND j.job_type = 'SEND_EMAIL'
      AND j.status = 'RETRY'
      AND j.scheduled_at <= now()
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'acceptance_unknown');
  END IF;

  IF length(v_key) > 200 THEN RETURN jsonb_build_object('status', 'invalid'); END IF;

  IF comm.template_key IN ('TELLOYA_OFFER', 'TELLOYA_TEST_SUMMARY', 'TELLOYA_PAYMENT_CONFIRMATION', 'SETUP_RECEPTIONIST_REVIEW') THEN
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
  IF outbox.promoted_at IS NULL AND outbox.available_at > now() THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_ready');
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
    'leaseToken', token,
    'attemptNumber', row.attempts,
    'attempts', row.attempts,
    'maxAttempts', row.max_attempts
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.communication_begin_provider_attempt_v1(
  p_communication uuid, p_content_version integer, p_idempotency_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  row public.communications;
  started timestamptz;
  permitted boolean;
  v_ready text;
BEGIN
  IF p_communication IS NULL OR p_content_version IS NULL OR p_content_version < 1 THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO row FROM public.communications WHERE id = p_communication FOR UPDATE;
  IF row.id IS NULL OR row.lifecycle <> 'QUEUED' OR row.content_locked IS NOT TRUE
    OR row.content_version <> p_content_version
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_idempotency_key IS NULL
    OR p_idempotency_key <> ('send-email:' || row.id::text || ':v' || row.content_version::text)
  THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  IF row.delivery_status IN ('DELIVERED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED', 'FAILED')
    OR EXISTS (
      SELECT 1 FROM admin_private.email_suppressions s
      WHERE s.address_normalized = admin_private.normalize_email_v1(row.recipient)
    )
  THEN RETURN jsonb_build_object('status', 'denied'); END IF;
  IF row.template_key = 'TELLOYA_OFFER' THEN
    v_ready := admin_private.telloya_offer_mail_provider_ready_v1(row.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  END IF;
  IF row.template_key = 'TELLOYA_TEST_SUMMARY' THEN
    v_ready := admin_private.telloya_test_summary_mail_ready_v1(row.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  END IF;
  IF row.template_key = 'TELLOYA_PAYMENT_CONFIRMATION' THEN
    v_ready := admin_private.telloya_payment_confirmation_mail_ready_v1(row.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  END IF;
  IF row.template_key = 'SETUP_RECEPTIONIST_REVIEW' THEN
    v_ready := admin_private.telloya_receptionist_review_mail_ready_v1(row.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  END IF;
  IF row.delivery_status IN ('PROVIDER_ACCEPTED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE') THEN
    RETURN jsonb_build_object(
      'status', 'success',
      'firstProviderAttemptAt', row.first_provider_attempt_at,
      'providerCallPermitted', false
    );
  END IF;
  UPDATE public.communications
    SET first_provider_attempt_at = coalesce(first_provider_attempt_at, now()),
        updated_at = now()
    WHERE id = row.id
    RETURNING first_provider_attempt_at INTO started;
  permitted := started IS NOT NULL AND started > now() - interval '23 hours';
  RETURN jsonb_build_object(
    'status', 'success',
    'firstProviderAttemptAt', started,
    'providerCallPermitted', permitted
  );
END; $$;

REVOKE ALL ON FUNCTION public.dev_mail_dispatch_claim_v1(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_claim_v1(uuid, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.communication_begin_provider_attempt_v1(uuid, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.communication_begin_provider_attempt_v1(uuid, integer, text)
  TO service_role;

COMMIT;
