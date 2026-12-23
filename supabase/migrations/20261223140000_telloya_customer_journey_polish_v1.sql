-- Telloya customer-journey polish before telephone E2E. Source-only.
-- Do not apply 20261223140000 to hosted DEV.
-- Do not apply 20261223140000 to Production.
-- appliedToDev stays false until a human applies this file.
--
-- Newly queued SETUP_RECEPTIONIST_REVIEW notices stay unlocked until App
-- attaches a branded absolute Setup Centre link. Attachment can be retried on
-- the same communication, including Process queued email. Historical locked
-- snapshots are not rewritten and delivered messages are not resent. Enquiry
-- mail context can include the customer name and urgency when those values
-- were captured. Voice health treats an analysed internal QA or operational
-- call as complete without a controlled-test summary row. A stored or call
-- summary is shown only when that text exists. Operational notice status
-- comes from the enquiry notification intent. This file does not send mail,
-- resend historical notices, change provider routing, allocate numbers,
-- weaken forwarding verification, or turn answering on.

BEGIN;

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
    1, 1, false, 1
  ) RETURNING * INTO queued;
  PERFORM admin_private.enqueue_outbox_v1(
    'send-email:' || queued.id::text || ':v' || queued.content_version::text,
    'SEND_EMAIL', 'communication', queued.id,
    jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
  );
  PERFORM admin_private.append_delivery_event_v1(
    queued.id, 'QUEUED', 'Receptionist review notice queued for branded develop attach. Unlocked stubs are not claimed. Queued is not sent or delivered.'
  );
  UPDATE admin_private.commercial_receptionist_demonstrations recorded
  SET notification_communication_id = queued.id,
      updated_at = pg_catalog.now()
  WHERE recorded.id = demo.id;
  RETURN 'queued';
END;
$$;

COMMENT ON FUNCTION admin_private.queue_receptionist_review_notice_v1(uuid, uuid) IS
  'Queues SETUP_RECEPTIONIST_REVIEW unlocked so App can attach a branded absolute Setup Centre link before claim. Historical locked snapshots stay immutable. Dispatch still uses the existing develop mail claim path.';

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

REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_enquiry_mail_context_v1(p_lead uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_lead public.telloya_voice_leads;
  v_intent admin_private.telloya_enquiry_notification_intents%ROWTYPE;
  v_business text;
  v_location text;
  v_customer text;
  v_urgency text;
  v_selector text;
  v_answers jsonb;
BEGIN
  IF p_lead IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_lead FROM public.telloya_voice_leads WHERE id = p_lead;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  SELECT * INTO v_intent
  FROM admin_private.telloya_enquiry_notification_intents
  WHERE lead_id = v_lead.id;
  IF NOT FOUND OR v_intent.status IS DISTINCT FROM 'pending' THEN
    RETURN jsonb_build_object(
      'status', COALESCE(v_intent.status, 'missing'),
      'communicationId', v_intent.communication_id
    );
  END IF;
  SELECT bus.display_name, COALESCE(NULLIF(loc.location_name, ''), 'Location')
    INTO v_business, v_location
  FROM public.businesses bus
  JOIN public.locations loc ON loc.business_id = bus.id
  WHERE loc.id = v_lead.location_id AND bus.id = v_lead.business_id;
  SELECT cu.full_name
    INTO v_customer
  FROM public.customers cu
  JOIN public.commercial_subscriptions sub ON sub.customer_id = cu.id
  WHERE sub.id = v_intent.subscription_id;
  v_urgency := nullif(btrim(coalesce(v_lead.captured_answers ->> 'urgency', '')), '');
  v_selector := admin_private.customer_portal_telloya_enquiry_selector_v1(v_lead.id);
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'key', ans.key,
    'label', COALESCE(field.field_label, ans.key),
    'value', ans.value
  ) ORDER BY ans.key), '[]'::jsonb)
    INTO v_answers
  FROM jsonb_each_text(COALESCE(v_lead.captured_answers, '{}'::jsonb)) AS ans(key, value)
  LEFT JOIN admin_private.telloya_approved_extraction_fields field
    ON field.location_id = v_lead.location_id
   AND field.field_key = ans.key
  WHERE nullif(btrim(ans.value), '') IS NOT NULL
    AND ans.key IS DISTINCT FROM 'urgency';
  RETURN jsonb_build_object(
    'status', 'ready',
    'leadId', v_lead.id,
    'customerName', v_customer,
    'businessName', v_business,
    'locationName', v_location,
    'callTimeLabel', to_char(timezone('Europe/London', v_lead.created_at), 'FMDay FMDD FMMonth YYYY, HH24:MI'),
    'callerName', v_lead.caller_name,
    'callbackNumber', v_lead.callback_number,
    'serviceRequested', v_lead.service_requested,
    'jobLocation', v_lead.job_location,
    'callbackWindow', v_lead.callback_window,
    'urgency', v_urgency,
    'summary', v_lead.summary,
    'followUpRequested', v_lead.follow_up_requested,
    'incomplete', v_lead.incomplete,
    'enquirySelector', v_selector,
    'additionalAnswers', v_answers
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_enquiry_mail_context_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telloya_enquiry_mail_context_v1(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_receptionist_review_mail_context_v1(p_communication uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  comm public.communications;
  demo admin_private.commercial_receptionist_demonstrations;
  v_name text;
  v_business text;
  v_location text;
  v_ref text;
BEGIN
  IF p_communication IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO comm FROM public.communications WHERE id = p_communication;
  IF NOT FOUND
    OR comm.template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    OR comm.lifecycle IS DISTINCT FROM 'QUEUED'
    OR comm.delivery_status IS DISTINCT FROM 'NONE'
  THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations
  WHERE notification_communication_id = comm.id
  LIMIT 1;
  IF demo.id IS NULL THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  SELECT cu.full_name INTO v_name FROM public.customers cu WHERE cu.id = comm.customer_id;
  SELECT bus.display_name INTO v_business FROM public.businesses bus WHERE bus.id = comm.business_id;
  SELECT loc.location_name INTO v_location FROM public.locations loc WHERE loc.id = demo.location_id;
  SELECT sub.public_ref INTO v_ref
  FROM public.commercial_subscriptions sub
  WHERE sub.id = comm.commercial_subscription_id;
  IF v_business IS NULL OR v_ref IS NULL OR v_ref !~ '^VC-[0-9]{2}-[A-Z0-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  RETURN jsonb_build_object(
    'status', 'ready',
    'locked', comm.content_locked IS TRUE,
    'customerName', v_name,
    'businessName', v_business,
    'locationName', v_location,
    'publicRef', v_ref
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_receptionist_review_mail_context_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_receptionist_review_mail_context_v1(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_receptionist_review_mail_attach_v1(
  p_communication uuid,
  p_origin text,
  p_subject text,
  p_text text,
  p_html text
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  comm public.communications;
  v_ref text;
  v_href text;
  v_reason text;
BEGIN
  IF p_communication IS NULL
    OR p_origin IS NULL
    OR p_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
    OR p_subject IS NULL OR char_length(p_subject) NOT BETWEEN 8 AND 180
    OR p_text IS NULL OR char_length(p_text) NOT BETWEEN 40 AND 20000
    OR p_html IS NULL OR char_length(p_html) NOT BETWEEN 40 AND 80000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO comm
  FROM public.communications
  WHERE id = p_communication
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  IF comm.template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    OR comm.lifecycle IS DISTINCT FROM 'QUEUED'
    OR comm.delivery_status IS DISTINCT FROM 'NONE'
    OR comm.first_provider_attempt_at IS NOT NULL
  THEN
    RETURN jsonb_build_object('status', 'not_queued');
  END IF;
  IF admin_private.telloya_receptionist_review_mail_ready_v1(comm.id) = 'review_already_decided' THEN
    RETURN jsonb_build_object('status', 'already_decided', 'communicationId', comm.id);
  END IF;
  IF comm.content_locked IS TRUE THEN
    RETURN jsonb_build_object('status', 'locked', 'communicationId', comm.id);
  END IF;
  SELECT sub.public_ref INTO v_ref
  FROM public.commercial_subscriptions sub
  WHERE sub.id = comm.commercial_subscription_id;
  IF v_ref IS NULL OR v_ref !~ '^VC-[0-9]{2}-[A-Z0-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'origin');
  END IF;
  v_href := p_origin || '/portal/onboarding/setup/' || v_ref || '/receptionist';
  IF position(v_href IN p_text) = 0 OR position(v_href IN p_html) = 0 THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'href');
  END IF;
  v_reason := admin_private.dev_mail_link_reason_v1(
    'SETUP_RECEPTIONIST_REVIEW', p_text, p_html, p_origin, v_ref
  );
  IF v_reason IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', v_reason);
  END IF;
  UPDATE public.communications
  SET subject = p_subject,
      body_text = p_text,
      body_html = p_html,
      content_locked = true,
      error_message = NULL,
      record_version = record_version + 1,
      updated_at = pg_catalog.now()
  WHERE id = comm.id
    AND content_locked IS FALSE
    AND lifecycle = 'QUEUED'
    AND delivery_status = 'NONE';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  RETURN jsonb_build_object('status', 'attached', 'communicationId', comm.id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_receptionist_review_mail_attach_v1(uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_receptionist_review_mail_attach_v1(uuid, text, text, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_receptionist_review_mail_mark_attach_failed_v1(p_communication uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  comm public.communications;
BEGIN
  IF p_communication IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO comm
  FROM public.communications
  WHERE id = p_communication
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  IF comm.template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    OR comm.lifecycle IS DISTINCT FROM 'QUEUED'
    OR comm.delivery_status IS DISTINCT FROM 'NONE'
    OR comm.first_provider_attempt_at IS NOT NULL
  THEN
    RETURN jsonb_build_object('status', 'not_queued');
  END IF;
  IF admin_private.telloya_receptionist_review_mail_ready_v1(comm.id) = 'review_already_decided' THEN
    RETURN jsonb_build_object('status', 'already_decided', 'communicationId', comm.id);
  END IF;
  IF comm.content_locked IS TRUE THEN
    RETURN jsonb_build_object('status', 'locked', 'communicationId', comm.id);
  END IF;
  UPDATE public.communications
  SET error_message = 'Branded review notice could not be attached. The mail provider was not called.',
      record_version = record_version + 1,
      updated_at = pg_catalog.now()
  WHERE id = comm.id
    AND content_locked IS FALSE
    AND lifecycle = 'QUEUED'
    AND delivery_status = 'NONE'
    AND first_provider_attempt_at IS NULL;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  RETURN jsonb_build_object('status', 'recorded', 'communicationId', comm.id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_receptionist_review_mail_mark_attach_failed_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_receptionist_review_mail_mark_attach_failed_v1(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.receptionist_review_notice_status_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  communication public.communications;
  template_ready boolean;
  recipient text;
  allowed boolean;
  status text;
  portal_path text;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none', 'portalPath', null, 'duplicatePrevented', false);
  END IF;
  portal_path := CASE
    WHEN sub.public_ref ~ '^VC-[0-9]{2}-[A-Z0-9]{6}$'
      THEN '/portal/onboarding/setup/' || sub.public_ref || '/receptionist'
    ELSE NULL
  END;
  SELECT mail.* INTO communication
  FROM admin_private.commercial_receptionist_demonstrations demo
  JOIN public.communications mail ON mail.id = demo.notification_communication_id
  WHERE demo.subscription_id = sub.id
  ORDER BY mail.created_at DESC
  LIMIT 1;
  IF communication.id IS NOT NULL THEN
    status := CASE
      WHEN communication.delivery_status = 'DELIVERED' THEN 'delivered'
      WHEN communication.delivery_status IN ('FAILED', 'BOUNCED', 'TRANSIENT_BOUNCE', 'UNDETERMINED_BOUNCE', 'COMPLAINED', 'SUPPRESSED') THEN 'failed'
      WHEN communication.delivery_status IN ('PROVIDER_ACCEPTED', 'ACCEPTANCE_UNKNOWN') THEN 'sent'
      WHEN communication.lifecycle = 'CANCELLED' THEN 'failed'
      WHEN communication.content_locked IS NOT TRUE AND communication.delivery_status = 'NONE' THEN 'attach_pending'
      ELSE 'queued'
    END;
    RETURN jsonb_build_object(
      'status', status,
      'portalPath', portal_path,
      'duplicatePrevented', status IN ('queued', 'attach_pending', 'sent', 'delivered')
    );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_receptionist_demonstrations demo
    WHERE demo.subscription_id = sub.id AND demo.status = 'approval_requested'
  ) THEN
    RETURN jsonb_build_object('status', 'none', 'portalPath', portal_path, 'duplicatePrevented', false);
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM admin_private.communication_templates template
    WHERE template.template_key = 'SETUP_RECEPTIONIST_REVIEW' AND template.status = 'APPROVED'
  ) INTO template_ready;
  IF NOT template_ready THEN
    RETURN jsonb_build_object('status', 'template_approval_required', 'portalPath', portal_path, 'duplicatePrevented', false);
  END IF;
  SELECT admin_private.normalize_email_v1(email) INTO recipient FROM public.customers WHERE id = sub.customer_id;
  allowed := recipient IS NOT NULL
    AND admin_private.contact_verified_v1(sub.customer_id, 'email')
    AND admin_private.telloya_offer_mail_test_recipient_permitted_v1(sub.customer_id, recipient);
  RETURN jsonb_build_object(
    'status', CASE WHEN allowed THEN 'not_queued' ELSE 'recipient_not_allowed' END,
    'portalPath', portal_path,
    'duplicatePrevented', false
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.receptionist_review_notice_status_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_telloya_voice_health_v1(
  p_token text,
  p_limit integer DEFAULT 20
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  bounded integer;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  bounded := least(greatest(coalesce(p_limit, 20), 1), 20);
  RETURN pg_catalog.jsonb_build_object(
    'status', 'ready',
    'window', '7 days',
    'note', 'Not recorded / awaiting reconciliation means this database has no matching receipt for that stage. It does not mean the provider sent nothing. A conflict means a receipt was already stored. A diagnostic can record an admission as well as a rejection. Arrivals rejected before a database write are in the runtime log telloya_voice_webhook. Internal QA is a web or staff test. A controlled telephone test is a recorded connection check. Operational customer calls are counted separately.',
    'counts', pg_catalog.jsonb_build_object(
      'receipts', (
        SELECT count(*) FROM public.telloya_voice_event_receipts receipt
        WHERE receipt.created_at >= pg_catalog.now() - interval '7 days'
      ),
      'accepted', (
        SELECT count(*) FROM public.telloya_voice_event_receipts receipt
        WHERE receipt.created_at >= pg_catalog.now() - interval '7 days'
          AND receipt.processing_status = 'accepted'
      ),
      'conflicts', (
        SELECT count(*) FROM public.telloya_voice_event_receipts receipt
        WHERE receipt.created_at >= pg_catalog.now() - interval '7 days'
          AND receipt.processing_status = 'conflict'
      ),
      'diagnostics', (
        SELECT count(*) FROM admin_private.telloya_operational_event_diagnostics diagnostic
        WHERE diagnostic.created_at >= pg_catalog.now() - interval '7 days'
      ),
      'admissionsWithoutRecordedLifecycle', (
        SELECT count(*)
        FROM admin_private.commercial_telephone_admissions admission
        WHERE admission.created_at >= pg_catalog.now() - interval '7 days'
          AND (
            admission.provider_call_id IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM public.telloya_voice_event_receipts ended
              WHERE ended.environment = admission.environment
                AND ended.provider_call_ref = admission.provider_call_id
                AND ended.event_type = 'call_ended'
                AND ended.processing_status = 'accepted'
            )
            OR NOT EXISTS (
              SELECT 1 FROM public.telloya_voice_event_receipts analyzed
              WHERE analyzed.environment = admission.environment
                AND analyzed.provider_call_ref = admission.provider_call_id
                AND analyzed.event_type = 'call_analyzed'
                AND analyzed.processing_status = 'accepted'
            )
          )
      )
    ),
    'calls', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(item) ORDER BY item."lastObservedAt" DESC)
      FROM (
        SELECT *
        FROM (
          SELECT
            'call'::text AS kind,
            ref.provider_call_ref AS "callRef",
            admission.id::text AS "admissionId",
            ref.environment,
            business.display_name AS "businessLabel",
            location.location_name AS "locationLabel",
            coalesce((
              SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'event', receipt.event_type,
                'status', receipt.processing_status
              ) ORDER BY receipt.created_at)
              FROM public.telloya_voice_event_receipts receipt
              WHERE receipt.environment = ref.environment
                AND receipt.provider_call_ref = ref.provider_call_ref
                AND receipt.created_at >= pg_catalog.now() - interval '7 days'
            ), '[]'::jsonb) AS receipts,
            coalesce((
              SELECT pg_catalog.jsonb_agg(DISTINCT diagnostic.reason)
              FROM admin_private.telloya_operational_event_diagnostics diagnostic
              WHERE diagnostic.environment = ref.environment
                AND diagnostic.provider_call_ref = ref.provider_call_ref
                AND diagnostic.provider_call_ref <> 'inbound'
                AND diagnostic.created_at >= pg_catalog.now() - interval '7 days'
            ), '[]'::jsonb) AS "diagnosticReasons",
            ref.last_at AS "lastObservedAt",
            lead.duration_seconds AS "durationSeconds",
            (summary.id IS NOT NULL) AS "summaryStored",
            (
              lead.summary IS NOT NULL
              AND btrim(lead.summary) <> ''
              AND lead.summary IS DISTINCT FROM 'Awaiting analysis.'
            ) AS "summaryOnCall",
            lead.call_scope AS scope,
            CASE
              WHEN lead.call_scope = 'controlled_telephone_test' AND communication.delivery_status IS NOT NULL
                THEN communication.delivery_status
              WHEN enquiry_notice.intent_status LIKE 'skipped_%' THEN enquiry_notice.intent_status
              WHEN enquiry_notice.intent_status = 'failed' THEN COALESCE(enquiry_notice.enquiry_delivery, 'failed')
              WHEN enquiry_notice.enquiry_delivery IS NOT NULL THEN enquiry_notice.enquiry_delivery
              WHEN enquiry_notice.intent_status IS NOT NULL THEN enquiry_notice.intent_status
              ELSE communication.delivery_status
            END AS "noticeStatus",
            CASE
              WHEN EXISTS (
                SELECT 1 FROM public.telloya_voice_event_receipts receipt
                WHERE receipt.environment = ref.environment
                  AND receipt.provider_call_ref = ref.provider_call_ref
                  AND receipt.event_type = 'call_ended'
                  AND receipt.processing_status = 'accepted'
              ) AND EXISTS (
                SELECT 1 FROM public.telloya_voice_event_receipts receipt
                WHERE receipt.environment = ref.environment
                  AND receipt.provider_call_ref = ref.provider_call_ref
                  AND receipt.event_type = 'call_analyzed'
                  AND receipt.processing_status = 'accepted'
              ) THEN
                CASE
                  WHEN lead.call_scope = 'admin_web_qa' THEN 'Internal QA complete'
                  WHEN lead.call_scope = 'controlled_telephone_test' THEN 'Controlled test processed'
                  ELSE 'Processed'
                END
              WHEN EXISTS (
                SELECT 1 FROM public.telloya_voice_event_receipts receipt
                WHERE receipt.environment = ref.environment
                  AND receipt.provider_call_ref = ref.provider_call_ref
                  AND receipt.event_type = 'call_ended'
                  AND receipt.processing_status = 'accepted'
              ) THEN 'Awaiting analysis'
              ELSE 'Not recorded / awaiting reconciliation'
            END AS lifecycle
          FROM (
            SELECT environment, provider_call_ref, max(created_at) AS last_at
            FROM (
              SELECT environment, provider_call_ref, created_at
              FROM public.telloya_voice_event_receipts
              WHERE created_at >= pg_catalog.now() - interval '7 days'
                AND provider_call_ref <> 'inbound'
              UNION ALL
              SELECT environment, provider_call_ref, created_at
              FROM admin_private.telloya_operational_event_diagnostics
              WHERE created_at >= pg_catalog.now() - interval '7 days'
                AND provider_call_ref <> 'inbound'
              UNION ALL
              SELECT environment, provider_call_id, created_at
              FROM admin_private.commercial_telephone_admissions
              WHERE created_at >= pg_catalog.now() - interval '7 days'
                AND provider_call_id IS NOT NULL
            ) observed
            GROUP BY environment, provider_call_ref
          ) ref
          LEFT JOIN public.telloya_voice_leads lead
            ON lead.environment = ref.environment
           AND lead.provider_call_ref = ref.provider_call_ref
          LEFT JOIN public.businesses business ON business.id = lead.business_id
          LEFT JOIN public.locations location
            ON location.id = lead.location_id
           AND location.business_id = lead.business_id
          LEFT JOIN admin_private.commercial_telephone_admissions admission
            ON admission.environment = ref.environment
           AND admission.provider_call_id = ref.provider_call_ref
          LEFT JOIN LATERAL (
            SELECT summary.id
            FROM admin_private.commercial_telephone_test_summaries summary
            WHERE summary.lead_id = lead.id
              AND summary.location_id = lead.location_id
              AND summary.business_id = lead.business_id
            ORDER BY summary.created_at DESC
            LIMIT 1
          ) summary ON true
          LEFT JOIN admin_private.commercial_telephone_test_notices notice
            ON notice.summary_id = summary.id
          LEFT JOIN public.communications communication
            ON communication.id = notice.communication_id
          LEFT JOIN LATERAL (
            SELECT intent.status AS intent_status, enquiry_comm.delivery_status AS enquiry_delivery
            FROM admin_private.telloya_enquiry_notification_intents intent
            LEFT JOIN public.communications enquiry_comm ON enquiry_comm.id = intent.communication_id
            WHERE intent.lead_id = lead.id
          ) enquiry_notice ON true
          UNION ALL
          SELECT
            'admission'::text,
            NULL::text,
            admission.id::text,
            admission.environment,
            business.display_name,
            location.location_name,
            '[]'::jsonb,
            '[]'::jsonb,
            admission.created_at,
            NULL::integer,
            false,
            false,
            NULL::text,
            NULL::text,
            'Observed admission'
          FROM admin_private.commercial_telephone_admissions admission
          JOIN admin_private.commercial_telephone_test_sessions session
            ON session.id = admission.session_id
          JOIN public.businesses business ON business.id = session.business_id
          JOIN public.locations location
            ON location.id = session.location_id
           AND location.business_id = session.business_id
          WHERE admission.created_at >= pg_catalog.now() - interval '7 days'
            AND admission.provider_call_id IS NULL
        ) combined
        ORDER BY "lastObservedAt" DESC
        LIMIT bounded
      ) item
    ), '[]'::jsonb)
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_telloya_voice_health_v1(text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_voice_health_v1(text, integer)
  TO service_role;

COMMENT ON FUNCTION public.admin_telloya_voice_health_v1(text, integer) IS
  'Bounded read of voice receipts, diagnostics, and admissions for the last 7 days. Ended plus analysed is complete even without a controlled-test summary row. A stored or call summary is shown only when that text exists. Internal QA, controlled tests and operational customer calls are labelled separately. Operational notice status comes from the enquiry notification intent. An unbound admission is not a call. Caller numbers, transcripts and credentials are not returned.';

NOTIFY pgrst, 'reload schema';

COMMIT;
