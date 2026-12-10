-- TELLOYA-VOICE-01: branded controlled-test notice and scoped customer read.
-- Forward-only. Do not edit 20261209140000, 20261209160000, or 20261210120000.
-- TELLOYA_TEST_SUMMARY version 2 stays DRAFT. This file does not approve it,
-- activate dispatch, place a call, or send mail.
-- A viewed row means the connection page loaded that summary. It is not approval.
-- Preview and health are VOLATILE because they call admin_session_v1, which
-- updates last_seen_at. PostgREST runs a STABLE function read-only (SQLSTATE 25006).

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES (
  'TELLOYA_TEST_SUMMARY', 2, 'Controlled test success',
  'Your Telloya receptionist test was successful',
  E'Hello,\n\nWe''ve successfully tested your AI receptionist.\n\nView your test summary\n\nThis was a controlled test. Your receptionist is not yet answering live business calls.\n\nKind regards,\nThe Telloya Team',
  'DRAFT',
  'Source-only draft. Approval of this rendered version is a separate operator action. This migration does not send mail.'
);

CREATE FUNCTION admin_private.telloya_test_notice_html_ok_v1(
  p_html text,
  p_text text,
  p_link text,
  p_summary text
) RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT p_html IS NOT NULL
    AND p_text IS NOT NULL
    AND char_length(p_html) BETWEEN 400 AND 30000
    AND char_length(p_text) BETWEEN 40 AND 8000
    AND position('<script' in pg_catalog.lower(p_html)) = 0
    AND position('javascript:' in pg_catalog.lower(p_html)) = 0
    AND position('<iframe' in pg_catalog.lower(p_html)) = 0
    AND position(admin_private.escape_html_v1(p_link) IN p_html) > 0
    AND position('View your test summary' IN p_html) > 0
    AND position('This was a controlled test.' IN p_html) > 0
    AND position(replace(replace(admin_private.escape_html_v1(p_summary), '"', '&quot;'), '''', '&#39;') IN p_html) > 0
    AND position(p_link IN p_text) > 0
    AND position(p_summary IN p_text) > 0
    AND position('View your test summary' IN p_text) > 0
    AND position('This was a controlled test. Your receptionist is not yet answering live business calls.' IN p_text) > 0
    AND position('?' IN p_link) = 0
    AND position('#' IN p_link) = 0;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_test_notice_html_ok_v1(text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

DROP FUNCTION public.customer_portal_telloya_test_summary_v1(text);

CREATE FUNCTION public.customer_portal_telloya_test_summary_v1(
  p_token_hash text,
  p_reference text DEFAULT NULL,
  p_location uuid DEFAULT NULL,
  p_record boolean DEFAULT true,
  p_summary uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  sess jsonb;
  customer uuid;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_reference IS NOT NULL AND p_reference !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN pg_catalog.jsonb_build_object('label', 'controlled_test', 'summaries', '[]'::jsonb);
  END IF;
  IF p_record IS TRUE AND p_summary IS NOT NULL THEN
    INSERT INTO admin_private.commercial_telephone_test_summary_reads (summary_id, customer_id)
    SELECT summary.id, customer
    FROM admin_private.commercial_telephone_test_summaries summary
    WHERE summary.id = p_summary
      AND summary.customer_id = customer
      AND summary.label = 'controlled_test'
      AND (p_location IS NULL OR summary.location_id = p_location)
      AND (
        p_reference IS NULL
        OR EXISTS (
          SELECT 1
          FROM admin_private.commercial_telephone_test_sessions session
          JOIN public.commercial_subscriptions sub
            ON sub.id = session.subscription_id
           AND sub.customer_id = summary.customer_id
           AND sub.business_id = summary.business_id
          WHERE session.id = summary.session_id
            AND session.location_id = summary.location_id
            AND sub.public_ref = p_reference
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads prior
        WHERE prior.summary_id = summary.id AND prior.customer_id = customer
      );
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'label', 'controlled_test',
    'viewedMeans', 'loaded',
    'summaries', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'summaryId', summary.id,
        'locationId', summary.location_id,
        'createdAt', summary.created_at,
        'summary', summary.summary,
        'label', summary.label,
        'viewed', EXISTS (
          SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads prior
          WHERE prior.summary_id = summary.id AND prior.customer_id = customer
        ),
        'callerName', lead.caller_name,
        'callbackNumber', lead.callback_number,
        'serviceRequested', lead.service_requested,
        'jobLocation', lead.job_location,
        'callbackWindow', lead.callback_window
      ) ORDER BY summary.created_at)
      FROM admin_private.commercial_telephone_test_summaries summary
      LEFT JOIN public.telloya_voice_leads lead
        ON lead.id = summary.lead_id
       AND lead.business_id = summary.business_id
       AND lead.location_id = summary.location_id
      WHERE summary.customer_id = customer
        AND summary.label = 'controlled_test'
        AND (
          p_reference IS NULL
          OR EXISTS (
            SELECT 1
            FROM admin_private.commercial_telephone_test_sessions session
            JOIN public.commercial_subscriptions sub
              ON sub.id = session.subscription_id
             AND sub.customer_id = summary.customer_id
             AND sub.business_id = summary.business_id
            WHERE session.id = summary.session_id
              AND session.location_id = summary.location_id
              AND sub.public_ref = p_reference
          )
        )
    ), '[]'::jsonb)
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.customer_portal_telloya_test_summary_v1(text, text, uuid, boolean, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_test_summary_v1(text, text, uuid, boolean, uuid)
  TO service_role;

COMMENT ON FUNCTION public.customer_portal_telloya_test_summary_v1(text, text, uuid, boolean, uuid) IS
  'Returns labelled controlled-test summaries for the signed-in customer. A read is stored only for the summary id on screen, and only when that summary belongs to this customer. viewed means that page loaded that summary, not that the customer approved it. Another summary at the same location is not marked.';

CREATE FUNCTION admin_private.telloya_test_notice_fingerprint_v1(
  p_version integer,
  p_summary uuid,
  p_location uuid,
  p_subscription uuid,
  p_recipient text,
  p_html text,
  p_text text
) RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT encode(extensions.digest(convert_to(
    p_version::text || E'\n' || p_summary::text || E'\n' || p_location::text || E'\n'
      || p_subscription::text || E'\n' || p_recipient || E'\n' || p_html || E'\n' || p_text,
    'UTF8'), 'sha256'), 'hex');
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_test_notice_fingerprint_v1(integer, uuid, uuid, uuid, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_prepare_test_notice_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_payload jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  template_status text;
  template_version integer;
  template_subject text;
  summary_row admin_private.commercial_telephone_test_summaries;
  chosen_location uuid;
  chosen_summary uuid;
  customer_origin text;
  public_ref text;
  record_link text;
  body_html text;
  body_text text;
  recipient text;
  existing public.communications;
  queued public.communications;
  event_key text;
  outcome jsonb;
  session_intent text;
  lead_status text;
  lead_finalised boolean;
  lead_duration integer;
  lead_error boolean;
  rendered_html text;
  rendered_text text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid');
  END IF;
  SELECT template.status, template.version, template.subject_template
    INTO template_status, template_version, template_subject
  FROM admin_private.communication_templates template
  WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
    AND template.status = 'APPROVED'
  ORDER BY template.version DESC
  LIMIT 1;
  IF template_status IS DISTINCT FROM 'APPROVED' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'skipped_draft_template',
      'queued', false,
      'delivered', false,
      'live', false,
      'templateVersion', (
        SELECT max(template.version)
        FROM admin_private.communication_templates template
        WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
      )
    );
  END IF;
  IF coalesce(p_payload ->> 'authorizeTestDelivery', '') IS DISTINCT FROM 'true' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'authorization_required',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'reauth_required', 'queued', false, 'delivered', false, 'live', false);
  END IF;
  IF (p_payload ->> 'summaryId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR coalesce(p_payload ->> 'customerOrigin', '') !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'queued', false, 'delivered', false, 'live', false);
  END IF;
  chosen_summary := (p_payload ->> 'summaryId')::uuid;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  customer_origin := p_payload ->> 'customerOrigin';
  SELECT summary.* INTO summary_row
  FROM admin_private.commercial_telephone_test_summaries summary
  JOIN admin_private.commercial_telephone_test_summary_reads summary_read
    ON summary_read.summary_id = summary.id
   AND summary_read.customer_id = summary.customer_id
  JOIN admin_private.commercial_telephone_test_sessions session
    ON session.id = summary.session_id
  JOIN public.commercial_subscriptions sub
    ON sub.id = session.subscription_id
   AND sub.customer_id = summary.customer_id
   AND sub.business_id = summary.business_id
  WHERE summary.id = chosen_summary
    AND summary.location_id = chosen_location
    AND session.subscription_id = p_subscription
    AND session.location_id = chosen_location
    AND session.customer_id = summary.customer_id
    AND session.business_id = summary.business_id
    AND summary.label = 'controlled_test'
    AND sub.public_ref ~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$'
  LIMIT 1;
  IF summary_row.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'summary_not_read',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  SELECT admin_private.normalize_email_v1(customer.email) INTO recipient
  FROM public.customers customer
  WHERE customer.id = summary_row.customer_id;
  IF recipient IS NULL OR NOT EXISTS (
    SELECT 1
    FROM admin_private.telloya_enquiry_notification_test_recipients allowed
    WHERE allowed.environment = 'dev'
      AND allowed.enabled IS TRUE
      AND allowed.email_normalized = recipient
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'recipient_not_allowlisted',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  SELECT sub.public_ref INTO public_ref
  FROM public.commercial_subscriptions sub
  WHERE sub.id = p_subscription;
  record_link := customer_origin || '/portal/onboarding/setup/' || public_ref || '/connection';
  IF template_version = 1 THEN
    body_html := '<p>' || admin_private.escape_html_v1(summary_row.summary) || '</p><p><a href="'
      || admin_private.escape_html_v1(record_link) || '">Open the controlled test record</a></p>';
    body_text := summary_row.summary || pg_catalog.chr(10) || record_link;
  ELSE
    SELECT session.intent, lead.call_status, lead.finalised, lead.duration_seconds, lead.provider_error
      INTO session_intent, lead_status, lead_finalised, lead_duration, lead_error
    FROM admin_private.commercial_telephone_test_sessions session
    JOIN public.telloya_voice_leads lead
      ON lead.id = summary_row.lead_id
     AND lead.business_id = summary_row.business_id
     AND lead.location_id = summary_row.location_id
    WHERE session.id = summary_row.session_id;
    IF session_intent IS DISTINCT FROM 'DIRECT_REACHABILITY'
      OR lead_status IS DISTINCT FROM 'completed'
      OR lead_finalised IS DISTINCT FROM true
      OR coalesce(lead_duration, 0) <= 0
      OR lead_error IS DISTINCT FROM false
      OR template_subject IS DISTINCT FROM 'Your Telloya receptionist test was successful'
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'not_successful_direct_test',
        'queued', false, 'delivered', false, 'live', false
      );
    END IF;
    rendered_html := p_payload ->> 'renderedHtml';
    rendered_text := p_payload ->> 'renderedText';
    IF rendered_html IS NULL
      OR rendered_text IS NULL
      OR NOT admin_private.telloya_test_notice_html_ok_v1(rendered_html, rendered_text, record_link, summary_row.summary)
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'render_rejected',
        'queued', false, 'delivered', false, 'live', false
      );
    END IF;
    body_html := rendered_html;
    body_text := rendered_text;
  END IF;
  IF coalesce(p_payload ->> 'contentFingerprint', '') !~ '^[0-9a-f]{64}$'
    OR coalesce(p_payload ->> 'templateVersion', '') !~ '^[0-9]+$'
    OR (p_payload ->> 'templateVersion')::integer IS DISTINCT FROM template_version
    OR admin_private.telloya_test_notice_fingerprint_v1(
      template_version, summary_row.id, chosen_location, p_subscription, recipient, body_html, body_text
    ) IS DISTINCT FROM (p_payload ->> 'contentFingerprint')
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'preview_stale',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.dev_mail_dispatch_activation gate
    WHERE pg_catalog.now() >= gate.active_from
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'dispatch_inactive',
      'queued', false, 'delivered', false, 'live', false
    );
  END IF;
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'prepare_test_notice',
    'subscription', p_subscription,
    'summary', summary_row.id,
    'location', chosen_location,
    'origin', customer_origin,
    'templateVersion', template_version,
    'contentFingerprint', p_payload ->> 'contentFingerprint',
    'authorizeTestDelivery', true
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  SELECT communication.* INTO existing
  FROM public.communications communication
  JOIN admin_private.commercial_telephone_test_notices notice
    ON notice.communication_id = communication.id
  WHERE notice.summary_id = summary_row.id
    AND notice.location_id = chosen_location
    AND notice.subscription_id = p_subscription
    AND notice.customer_id = summary_row.customer_id
    AND communication.template_key = 'TELLOYA_TEST_SUMMARY'
  LIMIT 1;
  IF existing.id IS NOT NULL THEN
    outcome := pg_catalog.jsonb_build_object(
      'status', 'replay',
      'communicationId', existing.id,
      'deliveryStatus', existing.delivery_status,
      'queued', true,
      'delivered', existing.delivery_status = 'DELIVERED',
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO public.communications(
    case_id, customer_id, business_id, commercial_subscription_id,
    channel, communication_type, direction, recipient, subject, body_text, body_html,
    status, lifecycle, delivery_status, template_key, template_version,
    author_id, queued_at, sender_address, reply_to_address,
    content_version, record_version, content_locked, link_key_version
  ) VALUES (
    NULL, summary_row.customer_id, summary_row.business_id, p_subscription,
    'EMAIL', 'TELLOYA_TEST_SUMMARY', 'OUTBOUND', recipient,
    template_subject, body_text, body_html,
    'PENDING', 'QUEUED', 'NONE', 'TELLOYA_TEST_SUMMARY', template_version,
    NULL, pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
    1, 1, true, 1
  ) RETURNING * INTO queued;
  INSERT INTO admin_private.commercial_telephone_test_notices(
    summary_id, communication_id, session_id, location_id, subscription_id, customer_id
  ) VALUES (
    summary_row.id, queued.id, summary_row.session_id, chosen_location, p_subscription, summary_row.customer_id
  );
  event_key := 'send-email:' || queued.id::text || ':v' || queued.content_version::text;
  PERFORM admin_private.enqueue_outbox_v1(
    event_key, 'SEND_EMAIL', 'communication', queued.id,
    pg_catalog.jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
  );
  PERFORM admin_private.append_delivery_event_v1(
    queued.id, 'QUEUED', 'Controlled test summary queued. Queued is not delivered and this template is not claimed for sending.'
  );
  outcome := pg_catalog.jsonb_build_object(
    'status', 'queued',
    'communicationId', queued.id,
    'deliveryStatus', 'NONE',
    'templateVersion', template_version,
    'queued', true,
    'delivered', false,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

COMMENT ON FUNCTION public.admin_commercial_prepare_test_notice_v1(text, uuid, uuid, jsonb) IS
  'While no TELLOYA_TEST_SUMMARY version is APPROVED, returns skipped and inserts nothing. Version 1 keeps the earlier paragraph. A later approved version queues the server-rendered snapshot only for a successful controlled direct test, an allowlisted recipient, and the exact customer link. It does not approve the template or call a mail provider.';

CREATE FUNCTION public.admin_commercial_preview_test_notice_v1(
  p_token text,
  p_subscription uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  summary_row admin_private.commercial_telephone_test_summaries;
  chosen_location uuid;
  chosen_summary uuid;
  customer_origin text;
  public_ref text;
  record_link text;
  recipient text;
  customer_name text;
  receptionist_name text;
  template_status text;
  template_version integer;
  template_subject text;
  session_intent text;
  caller_name text;
  callback_number text;
  service_requested text;
  job_location text;
  callback_window text;
  lead_status text;
  lead_finalised boolean;
  lead_duration integer;
  lead_error boolean;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR coalesce(p_payload ->> 'customerOrigin', '') !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
    OR (
      nullif(p_payload ->> 'summaryId', '') IS NOT NULL
      AND (p_payload ->> 'summaryId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    )
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'queued', false, 'delivered', false);
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  IF nullif(p_payload ->> 'summaryId', '') IS NULL THEN
    SELECT summary.id INTO chosen_summary
    FROM admin_private.commercial_telephone_test_summaries summary
    JOIN admin_private.commercial_telephone_test_sessions session
      ON session.id = summary.session_id
    WHERE session.subscription_id = p_subscription
      AND summary.location_id = chosen_location
      AND summary.label = 'controlled_test'
    ORDER BY summary.created_at DESC
    LIMIT 1;
  ELSE
    chosen_summary := (p_payload ->> 'summaryId')::uuid;
  END IF;
  customer_origin := p_payload ->> 'customerOrigin';
  SELECT summary.* INTO summary_row
  FROM admin_private.commercial_telephone_test_summaries summary
  JOIN admin_private.commercial_telephone_test_sessions session
    ON session.id = summary.session_id
  JOIN public.commercial_subscriptions sub
    ON sub.id = session.subscription_id
   AND sub.customer_id = summary.customer_id
   AND sub.business_id = summary.business_id
  WHERE summary.id = chosen_summary
    AND summary.location_id = chosen_location
    AND session.subscription_id = p_subscription
    AND summary.label = 'controlled_test'
  LIMIT 1;
  IF summary_row.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'summary_missing', 'queued', false, 'delivered', false);
  END IF;
  SELECT customer.full_name, admin_private.normalize_email_v1(customer.email)
    INTO customer_name, recipient
  FROM public.customers customer
  WHERE customer.id = summary_row.customer_id;
  SELECT coalesce(
    nullif(pg_catalog.btrim(review.answers #>> '{receptionist,receptionistName}'), ''),
    business.display_name
  )
    INTO receptionist_name
  FROM public.businesses business
  LEFT JOIN admin_private.commercial_setup_preference_reviews review
    ON review.subscription_id = p_subscription
   AND review.status = 'confirmed'
  WHERE business.id = summary_row.business_id
  ORDER BY review.review_version DESC NULLS LAST
  LIMIT 1;
  SELECT session.intent, voice.caller_name, voice.callback_number, voice.service_requested,
         voice.job_location, voice.callback_window, voice.call_status, voice.finalised,
         voice.duration_seconds, voice.provider_error
    INTO session_intent, caller_name, callback_number, service_requested,
         job_location, callback_window, lead_status, lead_finalised,
         lead_duration, lead_error
  FROM admin_private.commercial_telephone_test_sessions session
  JOIN public.telloya_voice_leads voice
    ON voice.id = summary_row.lead_id
   AND voice.business_id = summary_row.business_id
   AND voice.location_id = summary_row.location_id
  WHERE session.id = summary_row.session_id;
  SELECT template.status, template.version, template.subject_template
    INTO template_status, template_version, template_subject
  FROM admin_private.communication_templates template
  WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
    AND (
      template.status = 'APPROVED'
      OR NOT EXISTS (
        SELECT 1 FROM admin_private.communication_templates approved
        WHERE approved.template_key = 'TELLOYA_TEST_SUMMARY'
          AND approved.status = 'APPROVED'
      )
    )
  ORDER BY template.version DESC
  LIMIT 1;
  SELECT sub.public_ref INTO public_ref
  FROM public.commercial_subscriptions sub
  WHERE sub.id = p_subscription;
  record_link := customer_origin || '/portal/onboarding/setup/' || public_ref || '/connection';
  RETURN pg_catalog.jsonb_build_object(
    'status', 'ready',
    'summaryId', summary_row.id,
    'queued', false,
    'delivered', false,
    'live', false,
    'templateStatus', template_status,
    'templateVersion', template_version,
    'newerDraftVersion', (
      SELECT max(draft.version)
      FROM admin_private.communication_templates draft
      WHERE draft.template_key = 'TELLOYA_TEST_SUMMARY'
        AND draft.status = 'DRAFT'
        AND draft.version > template_version
    ),
    'subject', template_subject,
    'recipient', recipient,
    'customerName', customer_name,
    'receptionistName', receptionist_name,
    'summary', summary_row.summary,
    'callerName', caller_name,
    'callbackNumber', callback_number,
    'serviceRequested', service_requested,
    'jobLocation', job_location,
    'callbackWindow', callback_window,
    'link', record_link,
    'locationId', summary_row.location_id,
    'subscriptionId', p_subscription,
    'recipientAllowlisted', EXISTS (
      SELECT 1
      FROM admin_private.telloya_enquiry_notification_test_recipients allowed
      WHERE allowed.environment = 'dev'
        AND allowed.enabled IS TRUE
        AND allowed.email_normalized = recipient
    ),
    'dispatchReady', EXISTS (
      SELECT 1 FROM admin_private.dev_mail_dispatch_activation gate
      WHERE pg_catalog.now() >= gate.active_from
    ),
    'successfulDirect', session_intent = 'DIRECT_REACHABILITY'
      AND lead_status = 'completed'
      AND lead_finalised
      AND coalesce(lead_duration, 0) > 0
      AND lead_error IS FALSE,
    'customerRead', EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads summary_read
      WHERE summary_read.summary_id = summary_row.id
        AND summary_read.customer_id = summary_row.customer_id
    ),
    'noticeStatus', (
      SELECT communication.delivery_status
      FROM admin_private.commercial_telephone_test_notices notice
      JOIN public.communications communication ON communication.id = notice.communication_id
      WHERE notice.summary_id = summary_row.id
      LIMIT 1
    )
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_preview_test_notice_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_preview_test_notice_v1(text, uuid, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_preview_test_notice_v1(text, uuid, jsonb) IS
  'Reads the fields for one controlled-test notice. It does not queue mail, approve a template, or write a read. The recipient is the customer email, not a value supplied by the caller.';

CREATE FUNCTION public.admin_telloya_voice_health_v1(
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
    'note', 'Not recorded / awaiting reconciliation means this database has no matching receipt for that stage. It does not mean the provider sent nothing. A conflict means a receipt was already stored. A diagnostic can record an admission as well as a rejection. Arrivals rejected before a database write are in the runtime log telloya_voice_webhook.',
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
            lead.call_scope AS scope,
            communication.delivery_status AS "noticeStatus",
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
              ) AND summary.id IS NOT NULL THEN 'Processed'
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
  'Bounded read of voice receipts, diagnostics, and admissions for the last 7 days. Processed requires an accepted ended receipt, an accepted analyzed receipt, and a stored summary. Ended without analysis is awaiting analysis. An unbound admission is not a call. The admission row id is returned; the admission correlation token is not. The literal diagnostic ref inbound is not shown as a call. It does not store raw payloads, caller numbers, or credentials.';

NOTIFY pgrst, 'reload schema';
