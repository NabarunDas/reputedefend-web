BEGIN;
-- Forward migration: explicit Managed Business Number customer handover
-- contract, one verified-payment confirmation email, and Setup Centre
-- copy that never asks an MBN customer to configure network call
-- forwarding. Source-only until applied to DEV. Does not allocate a
-- telephone number, activate live service, or change Production.
-- Do not edit or replay 20261218230000, 20261221140000, or
-- 20261209160000. Settlement amounts, commercial terms, and Stripe
-- evidence stay unchanged.

CREATE OR REPLACE FUNCTION admin_private.commercial_forwarding_projection_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  setup admin_private.telloya_managed_number_setup;
  assigned text;
  locations jsonb;
  loc jsonb;
  rewritten jsonb := '[]'::jsonb;
  managed_state text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN admin_private.commercial_forwarding_projection_standard_v1(p_subscription);
  END IF;
  result := admin_private.commercial_forwarding_projection_standard_v1(p_subscription);
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = p_subscription;
  assigned := setup.assigned_number_e164;
  managed_state := CASE
    WHEN setup.destination_verified THEN 'ready'
    WHEN assigned IS NOT NULL AND (
      setup.configuration_status = 'configured'
      OR setup.test_result IS DISTINCT FROM 'pending'
    ) THEN 'verifying'
    WHEN assigned IS NOT NULL THEN 'assigned'
    ELSE 'awaiting_assignment'
  END;
  FOR loc IN SELECT jsonb_array_elements(coalesce(result -> 'customer' -> 'locations', '[]'::jsonb))
  LOOP
    rewritten := rewritten || jsonb_build_array(
      jsonb_build_object(
        'locationId', loc ->> 'locationId',
        'locationName', loc ->> 'locationName',
        'status', 'needed',
        'managedNumberState', managed_state,
        'assignedNumberE164', CASE
          WHEN managed_state = 'awaiting_assignment' THEN NULL
          ELSE assigned
        END,
        'connectionEvidence', 'none',
        'e164', NULL,
        'forwardingMode', NULL,
        'forwardingLabel', NULL,
        'carrierKnown', NULL,
        'carrierName', NULL,
        'instruction', NULL,
        'instructionVersion', NULL,
        'notice', 'Telloya assigns and configures this business number. You do not need to set up call forwarding.'
      )
    );
  END LOOP;
  RETURN result || jsonb_build_object(
    'complete', false,
    'customer', jsonb_build_object(
      'connectionMethod', 'managed_business_number',
      'state', 'needed',
      'sharedCount', 0,
      'locationCount', coalesce((result -> 'customer' ->> 'locationCount')::integer, jsonb_array_length(rewritten)),
      'locations', rewritten
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_forwarding_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

ALTER FUNCTION admin_private.commercial_setup_handover_v1(uuid)
  RENAME TO commercial_setup_handover_standard_v1;

CREATE FUNCTION admin_private.commercial_setup_handover_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  managed boolean;
  checklist jsonb := '[]'::jsonb;
  item jsonb;
BEGIN
  result := admin_private.commercial_setup_handover_standard_v1(p_subscription);
  IF result IS NULL THEN
    RETURN NULL;
  END IF;
  managed := EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number offer
    WHERE offer.subscription_id = p_subscription
  );
  IF NOT managed THEN
    RETURN result;
  END IF;
  IF coalesce(result ->> 'message', '') ~* 'forwarding' THEN
    result := result || jsonb_build_object(
      'message',
      'Telloya assigns and configures this business number. You do not need to set up call forwarding. The receptionist is not answering live calls.'
    );
  END IF;
  FOR item IN SELECT jsonb_array_elements(coalesce(result -> 'checklist', '[]'::jsonb))
  LOOP
    IF item ->> 'key' = 'number' THEN
      item := item || jsonb_build_object('label', 'Managed Business Number');
    END IF;
    checklist := checklist || jsonb_build_array(item);
  END LOOP;
  IF result ->> 'nextAction' IN (
    'Record forwarding instructions',
    'Record provider and number allocation'
  ) THEN
    result := result || jsonb_build_object(
      'nextAction',
      CASE result ->> 'nextAction'
        WHEN 'Record forwarding instructions' THEN 'Configure the Managed Business Number'
        ELSE 'Assign the Managed Business Number'
      END
    );
  END IF;
  RETURN result || jsonb_build_object('checklist', checklist);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_handover_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.commercial_setup_handover_standard_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_setup_handover_v1(uuid) IS
  'Setup handover for one paid Telloya or Complete subscription. Managed Business Number customers receive an explicit non-forwarding contract. Number allocation is not activation.';

ALTER TABLE admin_private.communication_templates DROP CONSTRAINT communication_templates_key_check;
ALTER TABLE admin_private.communication_templates ADD CONSTRAINT communication_templates_key_check
  CHECK (template_key IN (
    'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
    'GUIDED_PAYMENT_REQUEST', 'PAYMENT_CONFIRMATION', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION',
    'MANAGED_PROGRESS', 'MANAGED_RESULT', 'MANAGED_INVOICE', 'MANAGED_COMPLETION',
    'CUSTOMER_PORTAL_INVITATION', 'TELLOYA_OFFER',
    'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 'SETUP_CONSULTATION_ARRANGED',
    'SETUP_CONSULTATION_RESCHEDULED', 'SETUP_CONSULTATION_CANCELLED',
    'SETUP_PREFERENCES_READY', 'SETUP_PREFERENCES_CONFIRMED',
    'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
    'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION',
    'TELLOYA_PAYMENT_CONFIRMATION'
  ));

ALTER TABLE public.communications DROP CONSTRAINT communications_template_check;
ALTER TABLE public.communications ADD CONSTRAINT communications_template_check CHECK (
  (lifecycle IS NULL AND template_key IS NULL AND template_version IS NULL)
  OR (lifecycle IS NOT NULL AND template_key IN (
    'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
    'GUIDED_PAYMENT_REQUEST', 'PAYMENT_CONFIRMATION', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION',
    'MANAGED_PROGRESS', 'MANAGED_RESULT', 'MANAGED_INVOICE', 'MANAGED_COMPLETION',
    'CUSTOMER_PORTAL_INVITATION', 'TELLOYA_OFFER',
    'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 'SETUP_CONSULTATION_ARRANGED',
    'SETUP_CONSULTATION_RESCHEDULED', 'SETUP_CONSULTATION_CANCELLED',
    'SETUP_PREFERENCES_READY', 'SETUP_PREFERENCES_CONFIRMED',
    'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
    'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION',
    'TELLOYA_PAYMENT_CONFIRMATION'
  ) AND template_version >= 1)
);

ALTER TABLE public.communications DROP CONSTRAINT communications_invitation_case_check;
ALTER TABLE public.communications ADD CONSTRAINT communications_invitation_case_check CHECK (
  (
    template_key IS DISTINCT FROM 'CUSTOMER_PORTAL_INVITATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_OFFER'
    AND template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED'
    AND template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    AND template_key IS DISTINCT FROM 'TELLOYA_TEST_SUMMARY'
    AND template_key IS DISTINCT FROM 'TELLOYA_CONNECTION_READY'
    AND template_key IS DISTINCT FROM 'TELLOYA_ACTIVATION_CONFIRMATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_PAYMENT_CONFIRMATION'
    AND case_id IS NOT NULL
    AND invitation_request_id IS NULL
    AND invitation_generation IS NULL
    AND commercial_subscription_id IS NULL
  )
  OR (
    template_key = 'CUSTOMER_PORTAL_INVITATION'
    AND case_id IS NULL
    AND customer_id IS NOT NULL
    AND invitation_request_id IS NOT NULL
    AND invitation_generation BETWEEN 1 AND 3
    AND link_key_version >= 1
    AND commercial_subscription_id IS NULL
  )
  OR (
    template_key IN (
      'TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
      'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION',
      'TELLOYA_PAYMENT_CONFIRMATION'
    )
    AND case_id IS NULL
    AND customer_id IS NOT NULL
    AND business_id IS NOT NULL
    AND commercial_subscription_id IS NOT NULL
    AND invitation_request_id IS NULL
    AND invitation_generation IS NULL
    AND link_key_version >= 1
  )
);

ALTER TABLE public.communications DROP CONSTRAINT communications_exactly_one_parent;
ALTER TABLE public.communications ADD CONSTRAINT communications_exactly_one_parent CHECK (
  (
    template_key IS DISTINCT FROM 'CUSTOMER_PORTAL_INVITATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_OFFER'
    AND template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED'
    AND template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    AND template_key IS DISTINCT FROM 'TELLOYA_TEST_SUMMARY'
    AND template_key IS DISTINCT FROM 'TELLOYA_CONNECTION_READY'
    AND template_key IS DISTINCT FROM 'TELLOYA_ACTIVATION_CONFIRMATION'
    AND template_key IS DISTINCT FROM 'TELLOYA_PAYMENT_CONFIRMATION'
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 1
  )
  OR (
    template_key = 'CUSTOMER_PORTAL_INVITATION'
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND invitation_request_id IS NOT NULL
  )
  OR (
    template_key IN (
      'TELLOYA_OFFER', 'TELLOYA_ENQUIRY_CAPTURED', 'SETUP_RECEPTIONIST_REVIEW',
      'TELLOYA_TEST_SUMMARY', 'TELLOYA_CONNECTION_READY', 'TELLOYA_ACTIVATION_CONFIRMATION',
      'TELLOYA_PAYMENT_CONFIRMATION'
    )
    AND num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 0
    AND commercial_subscription_id IS NOT NULL
  )
);

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES (
  'TELLOYA_PAYMENT_CONFIRMATION', 1, 'Telloya payment confirmation',
  'Your Telloya payment is confirmed',
  'The live Telloya payment confirmation is composed by the server from the verified settlement. This is not a live-service notice.',
  'DRAFT',
  'Catalogue row for the server-composed verified Telloya payment confirmation. Duplicate Stripe events do not create a second mail.'
);

UPDATE admin_private.communication_templates
SET status = 'APPROVED', approval_source = 'MIGRATED_EXISTING',
    reason = 'Server-composed snapshot. The approved row documents the key and is not the live email. Duplicate Stripe events do not create a second mail.',
    record_version = record_version + 1
WHERE template_key = 'TELLOYA_PAYMENT_CONFIRMATION' AND version = 1 AND status = 'DRAFT';

CREATE TABLE admin_private.commercial_payment_confirmations (
  evidence_id uuid PRIMARY KEY REFERENCES public.commercial_payment_evidence(id) ON DELETE RESTRICT,
  communication_id uuid NOT NULL UNIQUE REFERENCES public.communications(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE RESTRICT,
  queued_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.commercial_payment_confirmations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE admin_private.commercial_payment_confirmations
  FROM PUBLIC, anon, authenticated, service_role;

CREATE UNIQUE INDEX communications_one_telloya_payment_confirmation_idx
  ON public.communications (commercial_subscription_id)
  WHERE template_key = 'TELLOYA_PAYMENT_CONFIRMATION' AND lifecycle IS DISTINCT FROM 'CANCELLED';

CREATE FUNCTION admin_private.telloya_payment_confirmation_origin_ok_v1(p_origin text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT p_origin IS NOT NULL
    AND p_origin ~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$';
$$;

CREATE FUNCTION admin_private.telloya_payment_confirmation_compose_v1(
  p_origin text,
  p_plan_label text,
  p_plan_amount text,
  p_managed_amount text,
  p_guard_text text,
  p_total_amount text,
  p_receipt_ref text,
  p_customer_name text
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
DECLARE
  v_setup text;
  v_receipt text;
  v_greeting text;
  v_subject text := 'Your Telloya payment is confirmed';
  v_text text;
  v_html text;
  v_font text := '-apple-system, BlinkMacSystemFont, ''Segoe UI'', Roboto, Helvetica, Arial, sans-serif';
  v_forest text := '#10261F';
  v_green text := '#0A6E3C';
  v_name text;
BEGIN
  IF NOT admin_private.telloya_payment_confirmation_origin_ok_v1(p_origin) THEN
    RETURN NULL;
  END IF;
  IF p_plan_label IS NULL OR p_plan_amount IS NULL OR p_total_amount IS NULL OR p_receipt_ref IS NULL THEN
    RETURN NULL;
  END IF;
  v_setup := p_origin || '/portal/onboarding/setup';
  v_receipt := p_origin || '/portal/payments';
  v_name := nullif(btrim(coalesce(p_customer_name, '')), '');
  v_greeting := CASE WHEN v_name IS NULL THEN 'Hello,' ELSE 'Hello ' || v_name || ',' END;
  v_text := 'Telloya'
    || E'\n\nYour Telloya payment is confirmed'
    || E'\n\nTelloya — a ProfileRelaunch company'
    || E'\n\n' || v_greeting
    || E'\n\nPayment received: ' || p_total_amount
    || E'\n' || p_plan_label || ': ' || p_plan_amount
    || CASE
      WHEN nullif(btrim(coalesce(p_managed_amount, '')), '') IS NULL THEN ''
      ELSE E'\nManaged Business Number: ' || p_managed_amount
    END
    || CASE
      WHEN nullif(btrim(coalesce(p_guard_text, '')), '') IS NULL THEN ''
      ELSE E'\n' || p_guard_text
    END
    || E'\nReceipt reference: ' || p_receipt_ref
    || E'\n\nThe receptionist will not start answering calls until service setup and checks are complete.'
    || E'\n\nContinue your setup'
    || E'\n' || v_setup
    || E'\n\nView your receipt'
    || E'\n' || v_receipt
    || E'\n\nKind regards,'
    || E'\n\nThe Telloya team'
    || E'\n\nhttps://telloya.com'
    || E'\n\nTelloya is operated by ProfileRelaunch Ltd.'
    || E'\n\nCompany number 17520826. Registered in England and Wales.'
    || E'\n\nRegistered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom'
    || E'\n\nFor your security, please never share passwords, verification codes or sign-in credentials.';
  v_html := '<!-- TELLOYA_PAYMENT_CONFIRMATION_V1 -->'
    || '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
    || '<meta name="viewport" content="width=device-width, initial-scale=1">'
    || '<title>Your Telloya payment is confirmed</title></head>'
    || '<body style="margin:0;padding:0;background-color:#F7F8F3;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F7F8F3;">'
    || '<tr><td align="center" style="padding:24px 16px;">'
    || '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;">'
    || '<tr><td bgcolor="' || v_forest || '" style="background-color:' || v_forest
    || ';padding:20px 24px;"><img src="cid:telloya-logo" width="180" height="88" alt="Telloya" style="display:block;border:0;"></td></tr>'
    || '<tr><td style="padding:24px;font-family:' || v_font || ';color:' || v_forest || ';">'
    || '<p style="margin:0 0 16px 0;font-size:14px;color:#5D6D66;">Telloya — a ProfileRelaunch company</p>'
    || '<h1 style="margin:0 0 16px 0;font-size:24px;line-height:1.3;">Your Telloya payment is confirmed</h1>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">' || admin_private.telloya_offer_html_v1(v_greeting) || '</p>'
    || '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;"><strong>Payment received:</strong> '
    || admin_private.telloya_offer_html_v1(p_total_amount) || '</p>'
    || '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">'
    || admin_private.telloya_offer_html_v1(p_plan_label) || ': '
    || admin_private.telloya_offer_html_v1(p_plan_amount) || '</p>'
    || CASE
      WHEN nullif(btrim(coalesce(p_managed_amount, '')), '') IS NULL THEN ''
      ELSE '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">Managed Business Number: '
        || admin_private.telloya_offer_html_v1(p_managed_amount) || '</p>'
    END
    || CASE
      WHEN nullif(btrim(coalesce(p_guard_text, '')), '') IS NULL THEN ''
      ELSE '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">'
        || admin_private.telloya_offer_html_v1(p_guard_text) || '</p>'
    END
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">Receipt reference: '
    || admin_private.telloya_offer_html_v1(p_receipt_ref) || '</p>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">The receptionist will not start answering calls until service setup and checks are complete.</p>'
    || '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;"><tr><td bgcolor="'
    || v_green || '" style="border-radius:4px;background-color:' || v_green || ';">'
    || '<a href="' || admin_private.telloya_offer_html_v1(v_setup)
    || '" style="display:inline-block;padding:14px 22px;font-family:' || v_font
    || ';font-size:16px;line-height:1.4;font-weight:700;color:#ffffff;text-decoration:none;">Continue your setup</a></td></tr></table>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;"><a href="'
    || admin_private.telloya_offer_html_v1(v_receipt)
    || '" style="color:' || v_green || ';">View your receipt</a></p>'
    || '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">Kind regards,</p>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">The Telloya team</p>'
    || '<p style="margin:0;font-size:12px;line-height:1.5;color:#5D6D66;">Telloya is operated by ProfileRelaunch Ltd. Company number 17520826. Registered in England and Wales. Registered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom</p>'
    || '</td></tr></table></td></tr></table></body></html>';
  RETURN jsonb_build_object('subject', v_subject, 'text', v_text, 'html', v_html);
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_payment_confirmation_compose_v1(text, text, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.telloya_payment_confirmation_origin_ok_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_queue_payment_confirmation_v1(p_origin text, p_evidence uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  evidence public.commercial_payment_evidence;
  sub public.commercial_subscriptions;
  acceptance public.commercial_offer_acceptances;
  existing uuid;
  v_email text;
  v_name text;
  v_plan text;
  v_composed jsonb;
  v_comm public.communications;
  v_template_version integer;
  v_managed text;
  v_guard text;
  v_managed_minor integer := 0;
  v_guard_minor integer := 0;
BEGIN
  IF NOT admin_private.telloya_payment_confirmation_origin_ok_v1(p_origin) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin');
  END IF;
  SELECT * INTO evidence FROM public.commercial_payment_evidence WHERE id = p_evidence;
  IF evidence.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'evidence');
  END IF;
  SELECT communication_id INTO existing
  FROM admin_private.commercial_payment_confirmations
  WHERE evidence_id = evidence.id;
  IF existing IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'already_queued', 'communicationId', existing, 'retryable', false);
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = evidence.subscription_id;
  IF sub.id IS NULL OR sub.state NOT IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END') THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'subscription');
  END IF;
  SELECT * INTO acceptance
  FROM public.commercial_offer_acceptances
  WHERE subscription_id = sub.id;
  IF acceptance.id IS NULL
    OR acceptance.product_code IS DISTINCT FROM 'TELLOYA'
    OR acceptance.amount_minor IS DISTINCT FROM evidence.amount_minor
    OR evidence.currency IS DISTINCT FROM 'GBP'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'unverified');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.commercial_payment_evidence first
    WHERE first.subscription_id = sub.id
      AND first.amount_minor = acceptance.amount_minor
      AND first.currency = 'GBP'
    ORDER BY first.created_at ASC, first.id ASC
    LIMIT 1
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'unverified');
  END IF;
  IF (SELECT first.id
      FROM public.commercial_payment_evidence first
      WHERE first.subscription_id = sub.id
        AND first.amount_minor = acceptance.amount_minor
        AND first.currency = 'GBP'
      ORDER BY first.created_at ASC, first.id ASC
      LIMIT 1) IS DISTINCT FROM evidence.id
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_initial');
  END IF;
  SELECT id INTO existing
  FROM public.communications
  WHERE commercial_subscription_id = sub.id
    AND template_key = 'TELLOYA_PAYMENT_CONFIRMATION'
    AND lifecycle IS DISTINCT FROM 'CANCELLED'
  LIMIT 1;
  IF existing IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'already_queued', 'communicationId', existing, 'retryable', false);
  END IF;
  SELECT version INTO v_template_version
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_PAYMENT_CONFIRMATION' AND status = 'APPROVED'
  ORDER BY version DESC
  LIMIT 1;
  IF v_template_version IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'template');
  END IF;
  SELECT nullif(btrim(email), ''), nullif(btrim(full_name), '')
    INTO v_email, v_name
  FROM public.customers
  WHERE id = sub.customer_id;
  IF v_email IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'recipient');
  END IF;
  v_plan := CASE
    WHEN acceptance.plan_tier IS NOT NULL THEN 'Telloya ' || acceptance.plan_tier
    ELSE 'Telloya'
  END;
  IF acceptance.managed_business_number_included THEN
    v_managed_minor := coalesce(acceptance.managed_business_number_amount_minor, 0);
    v_managed := admin_private.telloya_gbp_v1(v_managed_minor) || '/month';
  ELSE
    v_managed := NULL;
  END IF;
  IF acceptance.guard_included AND acceptance.guard_quantity > 0 THEN
    v_guard_minor := coalesce(acceptance.guard_unit_amount_minor, 0) * acceptance.guard_quantity;
    v_guard := 'Relaunch Guard: ' || acceptance.guard_quantity::text
      || CASE WHEN acceptance.guard_quantity = 1 THEN ' location' ELSE ' locations' END
      || ' at ' || admin_private.telloya_gbp_v1(acceptance.guard_unit_amount_minor)
      || ' each (' || admin_private.telloya_gbp_v1(v_guard_minor) || '/month)';
  ELSE
    v_guard := NULL;
  END IF;
  IF acceptance.base_amount_minor + v_managed_minor + v_guard_minor IS DISTINCT FROM evidence.amount_minor THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'composition');
  END IF;
  v_composed := admin_private.telloya_payment_confirmation_compose_v1(
    p_origin,
    v_plan,
    admin_private.telloya_gbp_v1(acceptance.base_amount_minor) || '/month',
    v_managed,
    v_guard,
    admin_private.telloya_gbp_v1(evidence.amount_minor),
    admin_private.customer_portal_commercial_transaction_ref_v1(evidence.id, evidence.created_at),
    v_name
  );
  IF v_composed IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'compose');
  END IF;
  BEGIN
    INSERT INTO public.communications(
      case_id, customer_id, business_id, commercial_subscription_id,
      channel, communication_type, direction, recipient, subject, body_text, body_html,
      status, lifecycle, delivery_status, template_key, template_version,
      queued_at, sender_address, reply_to_address,
      content_version, record_version, content_locked, link_key_version
    ) VALUES (
      NULL, sub.customer_id, sub.business_id, sub.id,
      'EMAIL', 'TELLOYA_PAYMENT_CONFIRMATION', 'OUTBOUND', v_email,
      v_composed ->> 'subject', v_composed ->> 'text', v_composed ->> 'html',
      'PENDING', 'QUEUED', 'NONE', 'TELLOYA_PAYMENT_CONFIRMATION', v_template_version,
      pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
      1, 1, true, 1
    ) RETURNING * INTO v_comm;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT id INTO existing
      FROM public.communications
      WHERE commercial_subscription_id = sub.id
        AND template_key = 'TELLOYA_PAYMENT_CONFIRMATION'
        AND lifecycle IS DISTINCT FROM 'CANCELLED'
      LIMIT 1;
      RETURN jsonb_build_object('status', 'already_queued', 'communicationId', existing, 'retryable', false);
  END;
  INSERT INTO admin_private.commercial_payment_confirmations(evidence_id, communication_id, subscription_id)
  VALUES (evidence.id, v_comm.id, sub.id);
  PERFORM admin_private.enqueue_outbox_v1(
    'send-email:' || v_comm.id::text || ':v' || v_comm.content_version::text,
    'SEND_EMAIL', 'communication', v_comm.id,
    jsonb_build_object('communicationId', v_comm.id, 'contentVersion', v_comm.content_version)
  );
  PERFORM admin_private.append_delivery_event_v1(
    v_comm.id, 'QUEUED', 'Telloya payment confirmation queued for the provider. Queued is not delivered.'
  );
  RETURN jsonb_build_object(
    'status', 'queued',
    'communicationId', v_comm.id,
    'retryable', false
  );
EXCEPTION
  WHEN unique_violation THEN
    SELECT communication_id INTO existing
    FROM admin_private.commercial_payment_confirmations
    WHERE evidence_id = evidence.id;
    RETURN jsonb_build_object('status', 'already_queued', 'communicationId', existing, 'retryable', false);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_queue_payment_confirmation_v1(text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.telloya_queue_payment_confirmation_v1(p_origin text, p_event_id text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  evidence uuid;
BEGIN
  IF p_event_id IS NULL OR char_length(p_event_id) < 8 OR char_length(p_event_id) > 128 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'event');
  END IF;
  SELECT id INTO evidence
  FROM public.commercial_payment_evidence
  WHERE provider_event_id = p_event_id;
  IF evidence IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'evidence');
  END IF;
  RETURN admin_private.telloya_queue_payment_confirmation_v1(p_origin, evidence);
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_queue_payment_confirmation_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_queue_payment_confirmation_v1(text, text)
  TO service_role;

CREATE FUNCTION public.customer_portal_ensure_telloya_payment_confirmation_v1(
  p_token_hash text,
  p_origin text
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  evidence uuid;
  result jsonb;
  queued integer := 0;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  FOR evidence IN
    SELECT first.id
    FROM public.commercial_subscriptions sub
    JOIN public.commercial_offer_acceptances acceptance
      ON acceptance.subscription_id = sub.id
     AND acceptance.product_code = 'TELLOYA'
    JOIN LATERAL (
      SELECT evidence_row.id
      FROM public.commercial_payment_evidence evidence_row
      WHERE evidence_row.subscription_id = sub.id
        AND evidence_row.amount_minor = acceptance.amount_minor
        AND evidence_row.currency = 'GBP'
      ORDER BY evidence_row.created_at ASC, evidence_row.id ASC
      LIMIT 1
    ) first ON true
    WHERE sub.customer_id = customer
      AND sub.grant_kind = 'BILLABLE'
      AND sub.state IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END')
  LOOP
    result := admin_private.telloya_queue_payment_confirmation_v1(p_origin, evidence);
    IF result ->> 'status' = 'queued' THEN
      queued := queued + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('status', 'ok', 'queued', queued);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_ensure_telloya_payment_confirmation_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_ensure_telloya_payment_confirmation_v1(text, text)
  TO service_role;

CREATE FUNCTION admin_private.telloya_payment_confirmation_mail_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  comm public.communications;
BEGIN
  SELECT * INTO comm FROM public.communications WHERE id = p_communication;
  IF comm.id IS NULL OR comm.template_key IS DISTINCT FROM 'TELLOYA_PAYMENT_CONFIRMATION' THEN
    RETURN 'not_queued';
  END IF;
  IF comm.case_id IS NOT NULL OR comm.commercial_subscription_id IS NULL THEN
    RETURN 'recipient_mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.communication_templates template
    WHERE template.template_key = 'TELLOYA_PAYMENT_CONFIRMATION'
      AND template.status = 'APPROVED'
      AND template.version = comm.template_version
  ) THEN
    RETURN 'template';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.commercial_subscriptions sub
    JOIN public.customers cu ON cu.id = sub.customer_id
    WHERE sub.id = comm.commercial_subscription_id
      AND sub.customer_id = comm.customer_id
      AND sub.business_id = comm.business_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(cu.email)
  ) THEN
    RETURN 'recipient_mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_payment_confirmations confirmation
    WHERE confirmation.communication_id = comm.id
  ) THEN
    RETURN 'not_queued';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_payment_confirmation_mail_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

ALTER FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  RENAME TO dev_mail_link_reason_core_v1;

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

REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.dev_mail_link_reason_core_v1(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

ALTER FUNCTION public.dev_mail_dispatch_candidates_v1(integer, text)
  RENAME TO dev_mail_dispatch_candidates_core_v1;
ALTER FUNCTION public.dev_mail_dispatch_candidates_core_v1(integer, text)
  SET SCHEMA admin_private;

CREATE FUNCTION public.dev_mail_dispatch_candidates_v1(p_limit integer, p_customer_origin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer;
  listed jsonb;
  extra jsonb;
BEGIN
  listed := admin_private.dev_mail_dispatch_candidates_core_v1(p_limit, p_customer_origin);
  IF listed ->> 'status' IS DISTINCT FROM 'success' THEN
    RETURN listed;
  END IF;
  IF NOT admin_private.telloya_payment_confirmation_origin_ok_v1(p_customer_origin) THEN
    RETURN listed;
  END IF;
  v_limit := least(greatest(coalesce(p_limit, 20), 1), 20);
  SELECT coalesce(jsonb_agg(jsonb_build_object('communicationId', picked.id) ORDER BY picked.queued_at NULLS LAST, picked.created_at, picked.id), '[]'::jsonb)
  INTO extra
  FROM (
    SELECT c.id, coalesce(c.queued_at, c.created_at) AS queued_at, c.created_at
    FROM public.communications c
    JOIN admin_private.job_outbox o
      ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
     AND o.topic = 'SEND_EMAIL'
     AND o.aggregate_id = c.id
    JOIN public.commercial_subscriptions sub
      ON sub.id = c.commercial_subscription_id
    JOIN admin_private.dev_mail_dispatch_activation gate
      ON coalesce(c.queued_at, c.created_at) >= gate.active_from
    WHERE c.lifecycle = 'QUEUED'
      AND c.content_locked IS TRUE
      AND c.template_key = 'TELLOYA_PAYMENT_CONFIRMATION'
      AND admin_private.telloya_payment_confirmation_mail_ready_v1(c.id) IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM admin_private.email_suppressions s
        WHERE s.address_normalized = admin_private.normalize_email_v1(c.recipient)
      )
      AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
      AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
      AND c.delivery_status IS DISTINCT FROM 'TRANSIENT_BOUNCE'
      AND c.delivery_status IS DISTINCT FROM 'UNDETERMINED_BOUNCE'
      AND c.delivery_status IS DISTINCT FROM 'BOUNCED'
      AND c.delivery_status IS DISTINCT FROM 'COMPLAINED'
      AND c.delivery_status IS DISTINCT FROM 'SUPPRESSED'
      AND c.delivery_status IS DISTINCT FROM 'FAILED'
      AND c.delivery_status IS DISTINCT FROM 'ACCEPTANCE_UNKNOWN'
      AND (
        c.first_provider_attempt_at IS NULL
        OR admin_private.dev_mail_retry_due_v1(o.id)
      )
      AND admin_private.dev_mail_link_reason_v1(
            c.template_key, c.body_text, c.body_html, p_customer_origin, sub.public_ref
          ) IS NULL
    ORDER BY coalesce(c.queued_at, c.created_at) NULLS LAST, c.created_at, c.id
    LIMIT v_limit
  ) picked;
  RETURN jsonb_build_object(
    'status', 'success',
    'communications', coalesce(listed -> 'communications', '[]'::jsonb) || coalesce(extra, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.dev_mail_dispatch_candidates_v1(integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_candidates_v1(integer, text)
  TO service_role;
REVOKE ALL ON FUNCTION admin_private.dev_mail_dispatch_candidates_core_v1(integer, text)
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
    'TELLOYA_TEST_SUMMARY', 'TELLOYA_PAYMENT_CONFIRMATION'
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

  IF comm.template_key IN ('TELLOYA_OFFER', 'TELLOYA_TEST_SUMMARY', 'TELLOYA_PAYMENT_CONFIRMATION') THEN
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
