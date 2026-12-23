-- Telloya operational E2E, DEV mail parity, and email brand alignment.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261223200000 to hosted DEV.
-- Do not apply 20261223200000 to Production.
-- Does not send mail, change provider routing, or charge a customer.
-- Does not rewrite previously delivered email snapshots.

BEGIN;

-- ---------------------------------------------------------------------------
-- DEV mail: quarantine stale queued mail; optional emergency pause; automatic
-- dispatch without per-session activation or per-recipient allowlisting.
-- ---------------------------------------------------------------------------

CREATE TABLE admin_private.dev_mail_legacy_hold (
  communication_id uuid PRIMARY KEY,
  held_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 240)
);

ALTER TABLE admin_private.dev_mail_legacy_hold ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_mail_legacy_hold
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.dev_mail_legacy_hold IS
  'Queued communications captured at apply time under the previous DEV dispatch restrictions. They are not released by automatic dispatch. An operator must review them explicitly.';

CREATE TABLE admin_private.dev_mail_emergency_pause (
  id integer PRIMARY KEY CHECK (id = 1),
  paused_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 240),
  actor_id uuid
);

ALTER TABLE admin_private.dev_mail_emergency_pause ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.dev_mail_emergency_pause
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.dev_mail_emergency_pause IS
  'Optional administrative emergency mail pause. Presence of the singleton row stops automatic DEV dispatch. Absence means dispatch is open.';

INSERT INTO admin_private.dev_mail_legacy_hold (communication_id, reason)
SELECT c.id, 'Held at DEV mail parity apply. Queued before permanent automatic dispatch.'
FROM public.communications c
WHERE c.lifecycle = 'QUEUED'
  AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
  AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
ON CONFLICT (communication_id) DO NOTHING;

CREATE FUNCTION admin_private.dev_mail_dispatch_block_reason_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM admin_private.dev_mail_emergency_pause WHERE id = 1) THEN
    RETURN 'mail_paused';
  END IF;
  IF p_communication IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_private.dev_mail_legacy_hold hold
    WHERE hold.communication_id = p_communication
  ) THEN
    RETURN 'legacy_hold';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.dev_mail_dispatch_block_reason_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.dev_mail_dispatch_gate_ok_v1(p_communication uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.dev_mail_dispatch_block_reason_v1(p_communication) IS NULL;
$$;

REVOKE ALL ON FUNCTION admin_private.dev_mail_dispatch_gate_ok_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_mail_test_recipient_permitted_v1(
  p_customer_id uuid,
  p_email_normalized text
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_customer_email text;
BEGIN
  IF p_customer_id IS NULL OR p_email_normalized IS NULL THEN
    RETURN false;
  END IF;
  SELECT admin_private.normalize_email_v1(c.email) INTO v_customer_email
  FROM public.customers AS c
  WHERE c.id = p_customer_id;
  IF v_customer_email IS NULL OR v_customer_email IS DISTINCT FROM p_email_normalized THEN
    RETURN false;
  END IF;
  IF admin_private.telloya_offer_mail_test_recipient_authority_ok_v1(p_customer_id) IS DISTINCT FROM true THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_offer_mail_test_recipient_permitted_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_readiness_v1()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_paused boolean := false;
  v_schedule boolean := false;
  v_worker boolean := false;
  v_credentials boolean := false;
  v_url text;
  v_bearer text;
  v_bypass text;
BEGIN
  SELECT EXISTS (SELECT 1 FROM admin_private.dev_mail_emergency_pause WHERE id = 1)
    INTO v_paused;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') THEN
    EXECUTE $sql$
      SELECT EXISTS (
        SELECT 1 FROM cron.job
        WHERE jobname = 'dev-mail-dispatch-recovery'
          AND schedule = '*/5 * * * *'
          AND command LIKE '%dev_mail_dispatch_recovery_v1%'
      )
    $sql$ INTO v_schedule;
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM admin_private.job_worker_heartbeats hb
    WHERE hb.worker_name = 'dev-mail-dispatch'
      AND hb.environment = 'preview'
      AND hb.last_success_at IS NOT NULL
      AND hb.last_success_at >= now() - make_interval(secs => hb.late_after_seconds)
  ) INTO v_worker;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'vault') THEN
    EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_url USING 'dev_mail_dispatch_url';
    EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bearer USING 'dev_mail_dispatch_bearer';
    EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bypass USING 'dev_mail_dispatch_bypass';
    v_credentials := coalesce(
      admin_private.dev_mail_dispatch_wake_credentials_v1(v_url, v_bearer, v_bypass)->>'ok',
      'false'
    ) = 'true';
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'automatic', (NOT v_paused) AND v_schedule AND v_worker AND v_credentials,
    'activation', NOT v_paused,
    'paused', v_paused,
    'schedule', v_schedule,
    'workerHealthy', v_worker,
    'credentials', v_credentials
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'status', 'unavailable',
    'automatic', false,
    'activation', false,
    'paused', true,
    'schedule', false,
    'workerHealthy', false,
    'credentials', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.dev_mail_dispatch_readiness_v1()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_readiness_v1()
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_compose_v1(
  p_enquiry_ref text,
  p_customer_name text,
  p_plan_label text,
  p_minutes_text text,
  p_base_price text,
  p_guard_text text,
  p_total_price text,
  p_custom_notes text,
  p_draft_estimate boolean,
  p_review_href text,
  p_managed_text text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
DECLARE
  v_greeting text;
  v_subject text;
  v_text text;
  v_html text;
  v_name text;
  v_notes text;
  v_href text;
  v_is_draft boolean;
  v_draft_banner text := 'Illustrative draft — not an approved offer; no email sent';
  v_portal_no_link text := 'Sign in to the Customer Portal to review your offer when it is issued. This is not a payment link.';
  v_security text := 'For your security, please never share passwords, verification codes or sign-in credentials.';
  v_font text := '-apple-system, BlinkMacSystemFont, ''Segoe UI'', Roboto, Helvetica, Arial, sans-serif';
  v_forest text := '#10261F';
  v_green text := '#0A6E3C';
  v_paper text := '#F7F8F3';
  v_muted text := '#5D6D66';
  v_mist text := '#A8B8B0';
  v_cta text;
  v_title text;
BEGIN
  v_name := nullif(btrim(coalesce(p_customer_name, '')), '');
  v_greeting := CASE
    WHEN v_name IS NULL THEN 'Hello,'
    ELSE 'Hello ' || v_name || ','
  END;
  v_notes := nullif(btrim(coalesce(p_custom_notes, '')), '');
  v_href := nullif(btrim(coalesce(p_review_href, '')), '');
  v_is_draft := coalesce(p_draft_estimate, false);
  v_title := CASE WHEN v_is_draft THEN 'Draft Telloya proposal' ELSE 'Your Telloya proposal' END;
  v_subject := CASE
    WHEN v_is_draft THEN '[Draft estimate] Your Telloya proposal — ' || p_enquiry_ref
    ELSE 'Your Telloya proposal — ' || p_enquiry_ref
  END;
  -- Customer-facing plain text must not expose the internal composer identifier.
  v_text := 'Telloya'
    || E'\n\n' || v_title
    || CASE WHEN v_is_draft THEN E'\n\n' || v_draft_banner ELSE '' END
    || E'\n\nTelloya — a ProfileRelaunch company'
    || E'\n\n' || v_greeting
    || E'\n\nYour offer summary'
    || E'\nPlan: ' || p_plan_label
    || E'\nIncluded minutes: ' || p_minutes_text
    || E'\nMonthly Telloya amount: ' || p_base_price
    || E'\nRelaunch Guard: ' || p_guard_text
    || CASE
      WHEN admin_private.telloya_offer_managed_display_v1(p_managed_text) IS NULL THEN ''
      ELSE E'\nManaged Business Number: ' || admin_private.telloya_offer_managed_display_v1(p_managed_text)
    END
    || E'\nRecurring monthly total: ' || p_total_price
    || CASE WHEN v_notes IS NULL THEN '' ELSE E'\n\nCustom details: ' || v_notes END
    || E'\n\nStandard setup is included. One operating location and one receptionist number apply on standard tiers.'
    || E'\n\nOverage, if offered, needs your authenticated opt-in and a spending cap before any extra charge.'
    || E'\n\nNext steps'
    || E'\n- Review your offer in the Customer Portal.'
    || E'\n- Request changes, or accept the versioned service agreement and recurring consent.'
    || E'\n- Continue to secure payment when that step is available.'
    || CASE
      WHEN v_href IS NOT NULL THEN
        E'\n\nReview your offer'
        || E'\n' || v_href
        || E'\n\nThis link is not a payment link.'
      ELSE
        E'\n\n' || v_portal_no_link
    END
    || E'\n\nKind regards,'
    || E'\n\nThe Telloya team'
    || E'\n\nEnquiry: ' || p_enquiry_ref
    || E'\n\nhttps://telloya.com'
    || E'\n\nTelloya is operated by ProfileRelaunch Ltd.'
    || E'\n\nCompany number 17520826. Registered in England and Wales.'
    || E'\n\nRegistered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom'
    || E'\n\n' || v_security;

  IF v_href IS NOT NULL THEN
    v_cta := '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;border-collapse:collapse;"><tr><td bgcolor="'
      || v_green || '" style="border-radius:4px;background-color:' || v_green || ';"><a href="'
      || admin_private.telloya_offer_html_v1(v_href)
      || '" style="display:inline-block;padding:14px 22px;font-family:' || v_font
      || ';font-size:16px;line-height:1.4;font-weight:700;color:#ffffff;background-color:' || v_green
      || ';text-decoration:none;">Review your offer</a></td></tr></table>'
      || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
      || ';">This link is not a payment link.</p>';
  ELSE
    v_cta := '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
      || ';">' || admin_private.telloya_offer_html_v1(v_portal_no_link) || '</p>';
  END IF;

  v_html := '<!-- TELLOYA_OFFER_COMPOSER_CONTRACT_V2 -->'
    || '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
    || '<meta name="viewport" content="width=device-width, initial-scale=1">'
    || '<title>' || admin_private.telloya_offer_html_v1(v_title) || '</title>'
    || '<!--[if mso]><style type="text/css">body, table, td { font-family: Arial, Helvetica, sans-serif !important; }</style><![endif]-->'
    || '<style>@media only screen and (max-width:620px){.email-container{width:100%!important;}.email-pad{padding-left:20px!important;padding-right:20px!important;}}</style>'
    || '</head><body style="margin:0;padding:0;background-color:' || v_paper || ';">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:'
    || v_paper || ';border-collapse:collapse;"><tr><td align="center" style="padding:24px 12px;">'
    || '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-container" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid '
    || v_mist || ';border-collapse:collapse;">'
    || '<tr><td class="email-pad" bgcolor="' || v_forest || '" style="padding:28px 36px;background-color:' || v_forest || ';">'
    || '<img src="cid:telloya-logo" alt="Telloya" width="180" height="88" '
    || 'style="display:block;width:180px;height:auto;max-width:100%;border:0;outline:none;text-decoration:none;" />'
    || '</td></tr>'
    || '<tr><td class="email-pad" style="padding:20px 36px 8px 36px;font-family:' || v_font || ';">'
    || '<h1 style="margin:0;font-size:22px;line-height:1.35;font-weight:700;color:' || v_forest || ';">'
    || admin_private.telloya_offer_html_v1(v_title) || '</h1></td></tr>'
    || '<tr><td class="email-pad" style="padding:16px 36px 8px 36px;">'
    || CASE
      WHEN v_is_draft THEN
        '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">'
        || admin_private.telloya_offer_html_v1(v_draft_banner) || '</p>'
      ELSE ''
    END
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">Telloya — a ProfileRelaunch company</p>'
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">' || admin_private.telloya_offer_html_v1(v_greeting) || '</p>'
    || '<h2 style="margin:0 0 12px 0;font-family:' || v_font || ';font-size:16px;line-height:1.4;font-weight:700;color:' || v_forest
    || ';">Your offer summary</h2>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 20px 0;border-collapse:collapse;background-color:'
    || v_paper || ';border:1px solid ' || v_mist || ';"><tr><td style="padding:16px 18px;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Plan</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_plan_label) || '</td></tr>'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Included minutes</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_minutes_text) || '</td></tr>'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Monthly Telloya amount</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_base_price) || '</td></tr>'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Relaunch Guard</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_guard_text) || '</td></tr>'
    || CASE
      WHEN admin_private.telloya_offer_managed_display_v1(p_managed_text) IS NULL THEN ''
      ELSE '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
        || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Managed Business Number</td>'
        || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
        || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(admin_private.telloya_offer_managed_display_v1(p_managed_text)) || '</td></tr>'
    END
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Recurring monthly total</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:18px;line-height:1.5;font-weight:700;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_total_price) || '</td></tr>'
    || '</table></td></tr></table>'
    || CASE
      WHEN v_notes IS NULL THEN ''
      ELSE '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
        || ';">Custom details: ' || admin_private.telloya_offer_html_v1(v_notes) || '</p>'
    END
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">Standard setup is included. One operating location and one receptionist number apply on standard tiers.</p>'
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">Overage, if offered, needs your authenticated opt-in and a spending cap before any extra charge.</p>'
    || '<h2 style="margin:0 0 8px 0;font-family:' || v_font || ';font-size:16px;line-height:1.4;font-weight:700;color:' || v_forest
    || ';">Next steps</h2>'
    || '<ul style="margin:0 0 16px 0;padding:0 0 0 20px;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">'
    || '<li style="margin:0 0 6px 0;">Review your offer in the Customer Portal.</li>'
    || '<li style="margin:0 0 6px 0;">Request changes, or accept the versioned service agreement and recurring consent.</li>'
    || '<li style="margin:0 0 6px 0;">Continue to secure payment when that step is available.</li>'
    || '</ul>'
    || v_cta
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">Kind regards,</p>'
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">The Telloya team</p>'
    || '</td></tr>'
    || '<tr><td class="email-pad" style="padding:20px 36px 28px 36px;border-top:1px solid ' || v_mist
    || ';font-family:' || v_font || ';background-color:' || v_paper || ';">'
    || '<p style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:' || v_muted || ';">Enquiry: '
    || admin_private.telloya_offer_html_v1(p_enquiry_ref) || '</p>'
    || '<p style="margin:0 0 6px 0;font-size:14px;line-height:1.5;font-weight:700;color:' || v_forest || ';">Telloya</p>'
    || '<p style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:' || v_muted
    || ';">Your AI Receptionist — operated by ProfileRelaunch Ltd</p>'
    || '<p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;"><a href="https://telloya.com" style="color:'
    || v_green || ';text-decoration:underline;">telloya.com</a></p>'
    || '<p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:' || v_muted
    || ';">Telloya is operated by ProfileRelaunch Ltd.</p>'
    || '<p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:' || v_muted
    || ';">Company number 17520826. Registered in England and Wales.</p>'
    || '<p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:' || v_muted
    || ';">Registered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom</p>'
    || '<p style="margin:8px 0 0 0;font-size:12px;line-height:1.5;color:' || v_muted || ';">'
    || admin_private.telloya_offer_html_v1(v_security) || '</p>'
    || '</td></tr></table></td></tr></table></body></html>';

  RETURN jsonb_build_object(
    'subject', v_subject,
    'text', v_text,
    'html', v_html,
    'composerVersion', 2,
    'composerContract', admin_private.telloya_offer_composer_contract_id_v1()
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_offer_compose_v1(text, text, text, text, text, text, text, text, boolean, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.dev_mail_dispatch_candidates_core_v1(p_limit integer, p_customer_origin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer;
  listed jsonb;
BEGIN
  IF p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin', 'communications', '[]'::jsonb);
  END IF;
  v_limit := least(greatest(coalesce(p_limit, 20), 1), 20);
  SELECT coalesce(jsonb_agg(jsonb_build_object('communicationId', picked.id) ORDER BY picked.queued_at NULLS LAST, picked.created_at, picked.id), '[]'::jsonb)
  INTO listed
  FROM (
    SELECT * FROM (
      SELECT c.id, coalesce(c.queued_at, c.created_at) AS queued_at, c.created_at
      FROM public.communications c
      JOIN admin_private.job_outbox o
        ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
       AND o.topic = 'SEND_EMAIL'
       AND o.aggregate_id = c.id
      JOIN public.cases cs ON cs.id = c.case_id
      JOIN public.customers cu ON cu.id = cs.customer_id
            WHERE admin_private.dev_mail_dispatch_gate_ok_v1(c.id)
        AND c.lifecycle = 'QUEUED'
        AND c.content_locked IS TRUE
        AND c.template_key IN (
          'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
          'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION'
        )
        AND admin_private.normalize_email_v1(c.recipient) = admin_private.normalize_email_v1(cu.email)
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
        AND admin_private.dev_mail_link_reason_v1(c.template_key, c.body_text, c.body_html, p_customer_origin, cs.public_ref) IS NULL
      UNION ALL
      SELECT c.id, coalesce(c.queued_at, c.created_at) AS queued_at, c.created_at
      FROM public.communications c
      JOIN admin_private.job_outbox o
        ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
       AND o.topic = 'SEND_EMAIL'
       AND o.aggregate_id = c.id
      JOIN public.commercial_subscriptions sub
        ON sub.id = c.commercial_subscription_id
            WHERE admin_private.dev_mail_dispatch_gate_ok_v1(c.id)
        AND c.lifecycle = 'QUEUED'
        AND c.content_locked IS TRUE
        AND c.template_key = 'TELLOYA_OFFER'
        AND admin_private.telloya_offer_mail_provider_ready_v1(c.id) IS NULL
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
      UNION ALL
      SELECT c.id, coalesce(c.queued_at, c.created_at) AS queued_at, c.created_at
      FROM public.communications c
      JOIN admin_private.job_outbox o
        ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
       AND o.topic = 'SEND_EMAIL'
       AND o.aggregate_id = c.id
      JOIN public.commercial_subscriptions sub
        ON sub.id = c.commercial_subscription_id
            WHERE admin_private.dev_mail_dispatch_gate_ok_v1(c.id)
        AND c.lifecycle = 'QUEUED'
        AND c.content_locked IS TRUE
        AND c.template_key = 'TELLOYA_TEST_SUMMARY'
        AND admin_private.telloya_test_summary_mail_ready_v1(c.id) IS NULL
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

    ) eligible
    ORDER BY eligible.queued_at NULLS LAST, eligible.created_at, eligible.id
    LIMIT v_limit
  ) picked;
  RETURN jsonb_build_object('status', 'success', 'communications', listed);
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_activation_confirmation_mail_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'activation_unbound'::text;
$$;

CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_candidates_v1(p_limit integer, p_customer_origin text)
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
  IF p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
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
    WHERE admin_private.dev_mail_dispatch_gate_ok_v1(c.id)
      AND c.lifecycle = 'QUEUED'
      AND c.content_locked IS TRUE
      AND c.template_key IN (
        'TELLOYA_PAYMENT_CONFIRMATION', 'SETUP_RECEPTIONIST_REVIEW',
        'TELLOYA_ENQUIRY_CAPTURED', 'TELLOYA_ACTIVATION_CONFIRMATION'
      )
      AND (
        (c.template_key = 'TELLOYA_PAYMENT_CONFIRMATION' AND admin_private.telloya_payment_confirmation_mail_ready_v1(c.id) IS NULL)
        OR (c.template_key = 'SETUP_RECEPTIONIST_REVIEW' AND admin_private.telloya_receptionist_review_mail_ready_v1(c.id) IS NULL)
        OR (c.template_key = 'TELLOYA_ENQUIRY_CAPTURED' AND admin_private.telloya_enquiry_mail_provider_ready_v1(c.id) IS NULL)
        OR (c.template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' AND admin_private.telloya_activation_confirmation_mail_ready_v1(c.id) IS NULL)
      )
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
    'TELLOYA_TEST_SUMMARY', 'TELLOYA_PAYMENT_CONFIRMATION', 'SETUP_RECEPTIONIST_REVIEW',
    'TELLOYA_ENQUIRY_CAPTURED', 'TELLOYA_ACTIVATION_CONFIRMATION'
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
  ELSIF comm.template_key = 'TELLOYA_ENQUIRY_CAPTURED' THEN
    v_ready := admin_private.telloya_enquiry_mail_provider_ready_v1(comm.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  ELSIF comm.template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' THEN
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
    v_ready := admin_private.telloya_activation_confirmation_mail_ready_v1(comm.id);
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
  IF NOT admin_private.dev_mail_dispatch_gate_ok_v1(comm.id) THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', coalesce(admin_private.dev_mail_dispatch_block_reason_v1(comm.id), 'mail_paused')
    );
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

  IF comm.template_key IN ('TELLOYA_OFFER', 'TELLOYA_TEST_SUMMARY', 'TELLOYA_PAYMENT_CONFIRMATION', 'SETUP_RECEPTIONIST_REVIEW', 'TELLOYA_ENQUIRY_CAPTURED', 'TELLOYA_ACTIVATION_CONFIRMATION') THEN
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
  IF NOT admin_private.dev_mail_dispatch_gate_ok_v1(row.id) THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', coalesce(admin_private.dev_mail_dispatch_block_reason_v1(row.id), 'mail_paused')
    );
  END IF;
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
  IF row.template_key = 'TELLOYA_ENQUIRY_CAPTURED' THEN
    v_ready := admin_private.telloya_enquiry_mail_provider_ready_v1(row.id);
    IF v_ready IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', v_ready);
    END IF;
  END IF;
  IF row.template_key = 'TELLOYA_ACTIVATION_CONFIRMATION' THEN
    v_ready := admin_private.telloya_activation_confirmation_mail_ready_v1(row.id);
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

CREATE OR REPLACE FUNCTION admin_private.telloya_enquiry_mail_provider_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_comm public.communications;
  v_intent admin_private.telloya_enquiry_notification_intents%ROWTYPE;
  v_lead public.telloya_voice_leads;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_email text;
  v_template_status text;
BEGIN
  IF p_communication IS NULL THEN
    RETURN 'invalid';
  END IF;
  SELECT * INTO v_comm FROM public.communications WHERE id = p_communication;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_comm.template_key IS DISTINCT FROM 'TELLOYA_ENQUIRY_CAPTURED' THEN
    RETURN 'not_send_email';
  END IF;
  IF v_comm.case_id IS NOT NULL OR v_comm.commercial_subscription_id IS NULL THEN
    RETURN 'structure';
  END IF;
  SELECT * INTO v_intent
  FROM admin_private.telloya_enquiry_notification_intents
  WHERE communication_id = v_comm.id;
  IF NOT FOUND OR v_intent.subscription_id IS DISTINCT FROM v_comm.commercial_subscription_id THEN
    RETURN 'recipient_mismatch';
  END IF;
  SELECT * INTO v_lead FROM public.telloya_voice_leads WHERE id = v_intent.lead_id;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO v_owner
  FROM admin_private.commercial_provider_number_owners
  WHERE subscription_id = v_intent.subscription_id
    AND location_id = v_lead.location_id
    AND environment = v_lead.environment
  LIMIT 1;
  IF NOT FOUND
     OR v_owner.customer_id IS DISTINCT FROM v_comm.customer_id
     OR v_owner.business_id IS DISTINCT FROM v_comm.business_id
  THEN
    RETURN 'recipient_mismatch';
  END IF;
  SELECT status INTO v_template_status
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_ENQUIRY_CAPTURED'
    AND version = v_comm.template_version;
  IF v_template_status IS DISTINCT FROM 'APPROVED' THEN
    RETURN 'template';
  END IF;
  v_email := admin_private.normalize_email_v1(v_comm.recipient);
  IF v_lead.call_scope = 'controlled_telephone_test' THEN
    RETURN 'skipped_test';
  END IF;
  IF v_lead.call_scope IS DISTINCT FROM 'customer_phone' THEN
    RETURN 'skipped_test';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_contact_verifications ver
    WHERE ver.customer_id = v_owner.customer_id
      AND ver.channel = 'email'
      AND admin_private.normalize_email_v1(ver.verified_value) = v_email
  ) THEN
    RETURN 'recipient_unverified';
  END IF;
  IF admin_private.normalize_email_v1(
       (SELECT customers.email FROM public.customers WHERE customers.id = v_owner.customer_id)
     ) IS DISTINCT FROM v_email
  THEN
    RETURN 'recipient_mismatch';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_enquiry_mail_provider_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- DEV-only operational grant: direct dial of the allocated Twilio number.
-- Does not fabricate forwarding evidence. Production has no grants, so LIVE
-- stays closed there. The named CHECK is replaced by a grant-scoped guard.
-- ---------------------------------------------------------------------------

ALTER TABLE admin_private.telloya_named_operational_grants
  ADD COLUMN IF NOT EXISTS admission_mode text NOT NULL DEFAULT 'forwarded'
    CHECK (admission_mode IN ('direct_dial', 'forwarded')),
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS granted_by uuid,
  ADD COLUMN IF NOT EXISTS authorised_from_e164 text
    CHECK (authorised_from_e164 IS NULL OR authorised_from_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  ADD COLUMN IF NOT EXISTS authorised_agent_ref text
    CHECK (authorised_agent_ref IS NULL OR authorised_agent_ref ~ '^[A-Za-z0-9_-]{8,128}$'),
  ADD COLUMN IF NOT EXISTS allocated_e164 text
    CHECK (allocated_e164 IS NULL OR allocated_e164 ~ '^\+[1-9][0-9]{7,14}$');

-- Verified DEV database identity. Production must not apply this file and must
-- not contain this row. Grant, LIVE and DEV inbound fail closed without it.
CREATE TABLE IF NOT EXISTS admin_private.telloya_dev_database_identity (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  project_ref text NOT NULL CHECK (project_ref IN ('zxrpyhqjlkkyjphctiam', 'rmzozuiamjcclvtgutgd')),
  verified_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.telloya_dev_database_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_dev_database_identity
  FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO admin_private.telloya_dev_database_identity (singleton, project_ref)
VALUES (true, 'zxrpyhqjlkkyjphctiam')
ON CONFLICT (singleton) DO NOTHING;

CREATE FUNCTION admin_private.telloya_dev_database_identity_ok_v1()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.telloya_dev_database_identity identity
    WHERE identity.singleton
      AND identity.project_ref IN ('zxrpyhqjlkkyjphctiam', 'rmzozuiamjcclvtgutgd')
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_database_identity_ok_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS admin_private.telloya_activation_communications (
  communication_id uuid PRIMARY KEY,
  subscription_id uuid NOT NULL,
  location_id uuid NOT NULL,
  grant_id uuid NOT NULL,
  live_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE UNIQUE INDEX IF NOT EXISTS telloya_activation_communications_cycle_idx
  ON admin_private.telloya_activation_communications (subscription_id, location_id, live_at);

ALTER TABLE admin_private.telloya_activation_communications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_activation_communications
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.telloya_activation_communications IS
  'Binds one activation confirmation to the exact location, grant and LIVE cycle. Dispatch revalidates this row. A location-name substring is not identity.';

CREATE OR REPLACE FUNCTION admin_private.telloya_activation_confirmation_mail_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  bind admin_private.telloya_activation_communications;
  comm public.communications;
BEGIN
  IF p_communication IS NULL THEN
    RETURN 'activation_unbound';
  END IF;
  IF NOT admin_private.dev_mail_dispatch_gate_ok_v1(p_communication) THEN
    RETURN coalesce(admin_private.dev_mail_dispatch_block_reason_v1(p_communication), 'mail_paused');
  END IF;
  SELECT * INTO comm FROM public.communications WHERE id = p_communication;
  IF comm.id IS NULL
    OR comm.template_key IS DISTINCT FROM 'TELLOYA_ACTIVATION_CONFIRMATION'
  THEN
    RETURN 'activation_unbound';
  END IF;
  SELECT * INTO bind
  FROM admin_private.telloya_activation_communications recorded
  WHERE recorded.communication_id = p_communication;
  IF bind.communication_id IS NULL
    OR bind.subscription_id IS DISTINCT FROM comm.commercial_subscription_id
  THEN
    RETURN 'activation_unbound';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_activation_controls hold
    WHERE hold.subscription_id = bind.subscription_id
      AND hold.location_id = bind.location_id
      AND hold.state = 'suspended'
  ) THEN
    RETURN 'service_inactive';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.service_provisions provision
    JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
    WHERE entitlement.commercial_subscription_id = bind.subscription_id
      AND provision.location_id = bind.location_id
      AND provision.state = 'LIVE'
      AND provision.live_at IS NOT DISTINCT FROM bind.live_at
  ) THEN
    RETURN 'service_inactive';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.telloya_named_operational_grants grant_row
    WHERE grant_row.id = bind.grant_id
      AND grant_row.subscription_id = bind.subscription_id
      AND grant_row.location_id = bind.location_id
      AND grant_row.environment = 'dev'
      AND grant_row.revoked_at IS NULL
      AND grant_row.expires_at IS NOT NULL
      AND grant_row.expires_at > pg_catalog.now()
      AND grant_row.authorised_from_e164 IS NOT NULL
      AND grant_row.allocated_e164 IS NOT NULL
  ) THEN
    RETURN 'service_inactive';
  END IF;
  IF NOT admin_private.telloya_dev_operational_grant_open_v1(bind.subscription_id, bind.location_id) THEN
    RETURN 'service_inactive';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_activation_confirmation_mail_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS admin_private.telloya_named_operational_grant_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('grant', 'revoke', 'expire', 'suspend', 'recover')),
  actor_id uuid,
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.telloya_named_operational_grant_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_named_operational_grant_events
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_dev_operational_grant_open_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.telloya_named_operational_grants grant_row
    JOIN public.commercial_subscriptions subscription ON subscription.id = grant_row.subscription_id
    WHERE grant_row.environment = 'dev'
      AND grant_row.subscription_id = p_subscription
      AND grant_row.location_id = p_location
      AND grant_row.business_id = subscription.business_id
      AND grant_row.revoked_at IS NULL
      AND grant_row.expires_at IS NOT NULL
      AND grant_row.expires_at > pg_catalog.now()
      AND grant_row.authorised_from_e164 IS NOT NULL
      AND grant_row.allocated_e164 IS NOT NULL
      AND admin_private.telloya_dev_database_identity_ok_v1()
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_operational_grant_open_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_dev_direct_dial_grant_open_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.telloya_named_operational_grants grant_row
    JOIN public.commercial_subscriptions subscription ON subscription.id = grant_row.subscription_id
    WHERE grant_row.environment = 'dev'
      AND grant_row.subscription_id = p_subscription
      AND grant_row.location_id = p_location
      AND grant_row.business_id = subscription.business_id
      AND grant_row.admission_mode = 'direct_dial'
      AND grant_row.revoked_at IS NULL
      AND grant_row.expires_at IS NOT NULL
      AND grant_row.expires_at > pg_catalog.now()
      AND grant_row.authorised_from_e164 IS NOT NULL
      AND grant_row.allocated_e164 IS NOT NULL
      AND admin_private.telloya_dev_database_identity_ok_v1()
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_direct_dial_grant_open_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_dev_operational_grant_enforce_expiry_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  grant_row admin_private.telloya_named_operational_grants;
  sub public.commercial_subscriptions;
BEGIN
  SELECT * INTO grant_row
  FROM admin_private.telloya_named_operational_grants existing
  WHERE existing.environment = 'dev'
    AND existing.subscription_id = p_subscription
    AND existing.location_id = p_location
    AND existing.revoked_at IS NULL
    AND existing.expires_at IS NOT NULL
    AND existing.expires_at <= pg_catalog.now()
  FOR UPDATE;
  IF grant_row.id IS NULL THEN
    RETURN false;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  UPDATE public.service_provisions provision_row
  SET state = 'SUSPENDED',
      suspended_at = pg_catalog.now(),
      suspension_reason = 'DEV operational grant expired. New calls are not admitted.',
      live_at = NULL
  FROM public.product_entitlements entitlement
  WHERE provision_row.entitlement_id = entitlement.id
    AND entitlement.commercial_subscription_id = p_subscription
    AND provision_row.location_id = p_location
    AND provision_row.business_id = sub.business_id
    AND provision_row.state = 'LIVE';
  UPDATE admin_private.telloya_location_operational_releases
  SET revoked_at = pg_catalog.now()
  WHERE environment = 'dev'
    AND subscription_id = p_subscription
    AND location_id = p_location
    AND revoked_at IS NULL;
  UPDATE admin_private.telloya_named_operational_grants existing
  SET revoked_at = pg_catalog.now()
  WHERE existing.id = grant_row.id
    AND existing.revoked_at IS NULL;
  INSERT INTO admin_private.telloya_named_operational_grant_events (grant_id, action, actor_id, note)
  VALUES (grant_row.id, 'expire', NULL, 'DEV operational grant expired automatically. New calls are not admitted.');
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_operational_grant_enforce_expiry_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.guard_service_provision_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  entitlement public.product_entitlements;
BEGIN
  NEW.updated_at := pg_catalog.now();
  IF NEW.state = 'LIVE' THEN
    SELECT * INTO entitlement FROM public.product_entitlements WHERE id = NEW.entitlement_id;
    IF entitlement.id IS NULL
      OR NOT admin_private.telloya_dev_operational_grant_open_v1(
        entitlement.commercial_subscription_id, NEW.location_id
      )
    THEN
      RAISE EXCEPTION 'service_provisions_live_closed';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.record_version := OLD.record_version + 1;
    IF NEW.entitlement_id IS DISTINCT FROM OLD.entitlement_id
      OR NEW.business_id IS DISTINCT FROM OLD.business_id
      OR NEW.location_id IS DISTINCT FROM OLD.location_id
    THEN
      RAISE EXCEPTION 'provision identity is immutable';
    END IF;
  END IF;
  SELECT * INTO entitlement FROM public.product_entitlements WHERE id = NEW.entitlement_id;
  IF entitlement.component_code IS DISTINCT FROM 'TELLOYA'
    OR entitlement.business_id IS DISTINCT FROM NEW.business_id
    OR entitlement.location_id IS DISTINCT FROM NEW.location_id
  THEN
    RAISE EXCEPTION 'provision must match its Telloya entitlement location';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION admin_private.service_provision_live_permitted_v1(
  p_entitlement uuid,
  p_location uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.id = p_entitlement
      AND admin_private.telloya_dev_operational_grant_open_v1(
        entitlement.commercial_subscription_id, p_location
      )
  );
$$;

REVOKE ALL ON FUNCTION admin_private.service_provision_live_permitted_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

DO $live$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'service_provisions_live_closed'
  ) THEN
    ALTER TABLE public.service_provisions DROP CONSTRAINT service_provisions_live_closed;
  END IF;
  ALTER TABLE public.service_provisions
    ADD CONSTRAINT service_provisions_live_closed
    CHECK (
      state <> 'LIVE'
      OR admin_private.service_provision_live_permitted_v1(entitlement_id, location_id)
    );
END;
$live$;

CREATE FUNCTION public.admin_telloya_dev_operational_grant_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_operation text,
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
  sub public.commercial_subscriptions;
  grant_row admin_private.telloya_named_operational_grants;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  grant_note text;
  expires timestamptz;
  mode text;
  caller text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_location IS NULL
    OR p_version IS NULL OR p_version < 1
    OR p_operation IS NULL OR p_operation NOT IN ('grant', 'revoke', 'expire', 'evaluate')
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'dev_operational_grant',
    'command', p_operation,
    'subscription', p_subscription,
    'location', p_location,
    'version', p_version,
    'payload', coalesce(p_payload, '{}'::jsonb)
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := jsonb_build_object('status', 'reauth_required', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation IN ('grant', 'revoke', 'expire')
    AND NOT admin_private.telloya_dev_database_identity_ok_v1()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'wrong_environment', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('telloya-dev-grant:' || p_subscription::text || ':' || p_location::text, 0));
  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.business_id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'subscription', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.locations loc
    WHERE loc.id = p_location AND loc.business_id = sub.business_id
  ) OR NOT EXISTS (
    SELECT 1 FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.location_id = p_location
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO grant_row
  FROM admin_private.telloya_named_operational_grants existing
  WHERE existing.environment = 'dev'
    AND existing.subscription_id = p_subscription
    AND existing.location_id = p_location
    AND existing.revoked_at IS NULL
  FOR UPDATE;
  IF p_operation = 'evaluate' THEN
    outcome := jsonb_build_object(
      'status', 'success',
      'granted', grant_row.id IS NOT NULL,
      'admissionMode', grant_row.admission_mode,
      'expiresAt', grant_row.expires_at,
      'authorisedFromE164', grant_row.authorised_from_e164,
      'open', admin_private.telloya_dev_operational_grant_open_v1(p_subscription, p_location),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation = 'grant' THEN
    mode := coalesce(nullif(p_payload ->> 'admissionMode', ''), 'direct_dial');
    IF mode IS DISTINCT FROM 'direct_dial' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'admission_mode', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    grant_note := nullif(btrim(p_payload ->> 'note'), '');
    IF grant_note IS NULL OR char_length(grant_note) > 240 THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'note', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    caller := nullif(p_payload ->> 'authorisedFromE164', '');
    IF caller IS NULL OR caller !~ '^\+[1-9][0-9]{7,14}$' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'authorised_from_e164', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    BEGIN
      expires := (p_payload ->> 'expiresAt')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      expires := NULL;
    END;
    IF expires IS NULL
      OR expires <= pg_catalog.now() + interval '15 minutes'
      OR expires > pg_catalog.now() + interval '72 hours'
    THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'expires_at', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    SELECT * INTO owner
    FROM admin_private.commercial_provider_number_owners recorded
    WHERE recorded.provider = 'telloya_voice'
      AND recorded.environment = 'dev'
      AND recorded.subscription_id = p_subscription
      AND recorded.location_id = p_location
      AND recorded.business_id = sub.business_id
      AND recorded.customer_id = sub.customer_id;
    IF owner.e164 IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'allocation', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF grant_row.id IS NOT NULL THEN
      UPDATE admin_private.telloya_named_operational_grants existing
      SET admission_mode = mode,
          expires_at = expires,
          note = grant_note,
          granted_by = actor,
          authorised_from_e164 = caller,
          authorised_agent_ref = owner.agent_ref,
          allocated_e164 = owner.e164
      WHERE existing.id = grant_row.id
      RETURNING * INTO grant_row;
    ELSE
      INSERT INTO admin_private.telloya_named_operational_grants (
        environment, subscription_id, location_id, business_id, note, admission_mode,
        expires_at, granted_by, authorised_from_e164, authorised_agent_ref, allocated_e164
      ) VALUES (
        'dev', p_subscription, p_location, sub.business_id, grant_note, mode,
        expires, actor, caller, owner.agent_ref, owner.e164
      )
      RETURNING * INTO grant_row;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM admin_private.telloya_location_operational_releases release
      WHERE release.environment = 'dev'
        AND release.subscription_id = p_subscription
        AND release.location_id = p_location
        AND release.revoked_at IS NULL
    ) THEN
      INSERT INTO admin_private.telloya_location_operational_releases (
        environment, subscription_id, location_id, business_id, note
      ) VALUES (
        'dev', p_subscription, p_location, sub.business_id,
        'DEV operational location release for the named grant. It does not admit another location.'
      );
    END IF;
    IF NOT admin_private.commercial_operational_release_open_v1('dev') THEN
      INSERT INTO admin_private.commercial_operational_releases (environment, purpose, note)
      VALUES ('dev', 'customer_phone', 'DEV operational environment release for named grants only.');
    END IF;
    INSERT INTO admin_private.telloya_named_operational_grant_events (grant_id, action, actor_id, note)
    VALUES (grant_row.id, 'grant', actor, grant_note);
    outcome := jsonb_build_object(
      'status', 'granted',
      'grantId', grant_row.id,
      'admissionMode', mode,
      'expiresAt', expires,
      'authorisedFromE164', caller,
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF grant_row.id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'grant_not_found', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation = 'revoke' THEN
    UPDATE public.service_provisions provision_row
    SET state = 'SUSPENDED',
        suspended_at = pg_catalog.now(),
        suspension_reason = 'DEV operational grant revoked. New calls are not admitted.',
        live_at = NULL
    FROM public.product_entitlements entitlement
    WHERE provision_row.entitlement_id = entitlement.id
      AND entitlement.commercial_subscription_id = p_subscription
      AND provision_row.location_id = p_location
      AND provision_row.business_id = sub.business_id
      AND provision_row.state = 'LIVE';
    UPDATE admin_private.telloya_location_operational_releases
    SET revoked_at = pg_catalog.now()
    WHERE environment = 'dev'
      AND subscription_id = p_subscription
      AND location_id = p_location
      AND revoked_at IS NULL;
    UPDATE admin_private.telloya_named_operational_grants existing
    SET revoked_at = pg_catalog.now()
    WHERE existing.id = grant_row.id AND existing.revoked_at IS NULL;
    INSERT INTO admin_private.telloya_named_operational_grant_events (grant_id, action, actor_id, note)
    VALUES (grant_row.id, 'revoke', actor, coalesce(nullif(btrim(p_payload ->> 'note'), ''), 'DEV operational grant revoked.'));
    outcome := jsonb_build_object('status', 'revoked', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation = 'expire' THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
    UPDATE public.service_provisions provision_row
    SET state = 'SUSPENDED',
        suspended_at = pg_catalog.now(),
        suspension_reason = 'DEV operational grant expired. New calls are not admitted.',
        live_at = NULL
    FROM public.product_entitlements entitlement
    WHERE provision_row.entitlement_id = entitlement.id
      AND entitlement.commercial_subscription_id = p_subscription
      AND provision_row.location_id = p_location
      AND provision_row.business_id = sub.business_id
      AND provision_row.state = 'LIVE';
    UPDATE admin_private.telloya_location_operational_releases
    SET revoked_at = pg_catalog.now()
    WHERE environment = 'dev'
      AND subscription_id = p_subscription
      AND location_id = p_location
      AND revoked_at IS NULL;
    UPDATE admin_private.telloya_named_operational_grants existing
    SET expires_at = LEAST(existing.expires_at, pg_catalog.now()),
        revoked_at = coalesce(existing.revoked_at, pg_catalog.now())
    WHERE existing.id = grant_row.id;
    INSERT INTO admin_private.telloya_named_operational_grant_events (grant_id, action, actor_id, note)
    VALUES (grant_row.id, 'expire', actor, coalesce(nullif(btrim(p_payload ->> 'note'), ''), 'DEV operational grant expired.'));
    outcome := jsonb_build_object('status', 'expired', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  RETURN jsonb_build_object('status', 'invalid');
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_telloya_dev_operational_grant_v1(text, uuid, uuid, uuid, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_dev_operational_grant_v1(text, uuid, uuid, uuid, integer, text, jsonb)
  TO service_role;

CREATE FUNCTION admin_private.telloya_dev_direct_dial_prerequisites_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  sub public.commercial_subscriptions;
  entitlement public.product_entitlements;
  config_version integer;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  unmet text[] := ARRAY[]::text[];
  acceptance_ok boolean := false;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL
    OR sub.state IS DISTINCT FROM 'ACTIVE'
    OR sub.grant_kind IS DISTINCT FROM 'BILLABLE'
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    unmet := array_append(unmet, 'subscription');
  END IF;
  SELECT * INTO entitlement
  FROM public.product_entitlements recorded
  WHERE recorded.commercial_subscription_id = p_subscription
    AND recorded.location_id = p_location
    AND recorded.business_id = sub.business_id
    AND recorded.component_code = 'TELLOYA'
    AND recorded.state = 'ELIGIBLE'
    AND recorded.eligible_to IS NOT NULL
    AND recorded.eligible_to > pg_catalog.now();
  IF entitlement.id IS NULL THEN
    unmet := array_append(unmet, 'entitlement');
  END IF;
  SELECT recorded.version INTO config_version
  FROM admin_private.commercial_location_configurations recorded
  WHERE recorded.subscription_id = p_subscription
    AND recorded.location_id = p_location
  ORDER BY recorded.version DESC
  LIMIT 1;
  IF config_version IS NULL THEN
    unmet := array_append(unmet, 'configuration');
  ELSIF NOT admin_private.current_receptionist_qa_passed_v1(p_subscription, p_location, config_version) THEN
    unmet := array_append(unmet, 'internal_qa');
  END IF;
  IF config_version IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM admin_private.current_receptionist_acceptance_v1(p_subscription, p_location, config_version) decision
      WHERE decision.decision = 'accepted'
    ) INTO acceptance_ok;
    IF NOT acceptance_ok THEN
      unmet := array_append(unmet, 'acceptance');
    END IF;
  END IF;
  SELECT * INTO owner
  FROM admin_private.commercial_provider_number_owners recorded
  WHERE recorded.provider = 'telloya_voice'
    AND recorded.environment = 'dev'
    AND recorded.subscription_id = p_subscription
    AND recorded.location_id = p_location
    AND recorded.business_id = sub.business_id
    AND recorded.customer_id = sub.customer_id;
  IF owner.e164 IS NULL THEN
    unmet := array_append(unmet, 'allocation');
  ELSIF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_provider_configurations config
    WHERE config.e164 = owner.e164
      AND config.environment = 'dev'
      AND config.status = 'current'
      AND config.revoked_at IS NULL
      AND config.agent_ref = owner.agent_ref
  ) THEN
    unmet := array_append(unmet, 'provider_configuration');
  END IF;
  RETURN jsonb_build_object(
    'ok', coalesce(array_length(unmet, 1), 0) = 0,
    'unmet', to_jsonb(unmet)
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_direct_dial_prerequisites_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_dev_operational_release_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  checks jsonb;
  sub public.commercial_subscriptions;
BEGIN
  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
  IF NOT admin_private.telloya_dev_direct_dial_grant_open_v1(p_subscription, p_location) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'grant', 'live', false, 'activationPermitted', false);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.telloya_location_operational_releases release
    WHERE release.environment = 'dev'
      AND release.subscription_id = p_subscription
      AND release.location_id = p_location
      AND release.revoked_at IS NULL
  ) OR NOT admin_private.commercial_operational_release_open_v1('dev') THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'release', 'live', false, 'activationPermitted', false);
  END IF;
  checks := admin_private.telloya_dev_direct_dial_prerequisites_v1(p_subscription, p_location);
  IF checks ->> 'ok' IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'prerequisites_outstanding',
      'live', false,
      'activationPermitted', false,
      'unmet', checks -> 'unmet'
    );
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  BEGIN
    UPDATE public.service_provisions provision_row
    SET state = 'LIVE', live_at = pg_catalog.now(), suspended_at = NULL, suspension_reason = NULL
    FROM public.product_entitlements entitlement
    WHERE provision_row.entitlement_id = entitlement.id
      AND entitlement.commercial_subscription_id = p_subscription
      AND provision_row.location_id = p_location
      AND provision_row.business_id = sub.business_id
      AND provision_row.state IN (
        'FORWARDING_REQUIRED',
        'TEST_REQUIRED',
        'AWAITING_CONFIRMATION',
        'READY_FOR_PROVIDER_VERIFICATION',
        'SUSPENDED'
      );
    IF NOT FOUND THEN
      IF EXISTS (
        SELECT 1 FROM public.service_provisions provision_row
        JOIN public.product_entitlements entitlement ON entitlement.id = provision_row.entitlement_id
        WHERE entitlement.commercial_subscription_id = p_subscription
          AND provision_row.location_id = p_location
          AND provision_row.business_id = sub.business_id
          AND provision_row.state = 'LIVE'
      ) THEN
        RETURN jsonb_build_object(
          'status', 'live', 'live', true, 'activationPermitted', true,
          'queued', false, 'delivered', false, 'providerLive', true,
          'admissionMode', 'direct_dial'
        );
      END IF;
      RETURN jsonb_build_object('status', 'denied', 'reason', 'provision', 'live', false, 'activationPermitted', false);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'live_constraint_present', 'live', false, 'activationPermitted', false);
  END;
  INSERT INTO admin_private.telloya_activation_controls (
    environment, subscription_id, location_id, business_id, state, live
  ) VALUES (
    'dev', p_subscription, p_location, sub.business_id, 'closed', false
  )
  ON CONFLICT (subscription_id, location_id) DO UPDATE
    SET state = 'closed', updated_at = pg_catalog.now()
    WHERE admin_private.telloya_activation_controls.state IS DISTINCT FROM 'suspended';
  RETURN jsonb_build_object(
    'status', 'live', 'live', true, 'activationPermitted', true,
    'queued', false, 'delivered', false, 'providerLive', true,
    'admissionMode', 'direct_dial'
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_operational_release_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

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
    AND p_environment IS DISTINCT FROM 'dev'
  THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'wrong_environment',
      'live', false,
      'activationPermitted', false
    );
  END IF;
  IF p_operation IN ('evaluate', 'release', 'suspend', 'recover') THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
  END IF;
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
  'Auth, version, tenant and request receipts stay in the closed command. A named DEV direct-dial grant may set LIVE from that command after those checks, and the receipt stores that live outcome. Unauthorised, stale, conflict, invalid and unrelated denied results do not proceed. Production remains closed because it has no grants.';

-- welcome_queue must accept the live-on v2 body as well as the closed v1 sentence.
-- Recreated from the closed command (20261212150000) with that one render check widened.
-- The MVP wrapper from 20261213210000 stays in place so a named grant can still set LIVE
-- after the DEV pilot drops service_provisions_live_closed.
CREATE OR REPLACE FUNCTION admin_private.admin_telloya_activation_command_closed_v1(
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
AS $fn$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  loc_business uuid;
  outcome jsonb;
  stored text;
  readiness jsonb;
  requirements jsonb;
  provider_met boolean := false;
  location_release_open boolean := false;
  env_release_open boolean := false;
  constraint_present boolean := false;
  template_status text := 'absent';
  template_version integer;
  template_subject text;
  template_body text;
  recipient_ok boolean := false;
  customer_name text;
  customer_email text;
  business_name text;
  location_name text;
  rendered_text text;
  rendered_html text;
  queued public.communications;
  event_key text;
  bound_grant_id uuid;
  cycle_live_at timestamptz;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized', 'live', false, 'activationPermitted', false);
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_operation IS NULL OR p_operation NOT IN ('evaluate', 'suspend', 'recover', 'release', 'welcome', 'welcome_queue')
    OR p_environment IS NULL OR p_environment NOT IN ('dev', 'production')
    OR p_request IS NULL OR p_subscription IS NULL OR p_location IS NULL
    OR p_version IS NULL OR p_version < 1
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false, 'activationPermitted', false);
  END IF;

  fingerprint := pg_catalog.md5(pg_catalog.jsonb_build_object(
    'operation', p_operation,
    'subscription', p_subscription,
    'location', p_location,
    'version', p_version,
    'environment', p_environment,
    'content', coalesce(p_payload ->> 'contentFingerprint', ''),
    'cycle', CASE
      WHEN p_operation IN ('welcome', 'welcome_queue') THEN coalesce((
        SELECT provision.live_at::text
        FROM public.service_provisions provision
        JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
        WHERE entitlement.commercial_subscription_id = p_subscription
          AND provision.location_id = p_location
          AND provision.state = 'LIVE'
        LIMIT 1
      ), '')
      ELSE ''
    END
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'live', false, 'activationPermitted', false);
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'reauth_required', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('telloya-activation:' || p_subscription::text || ':' || p_location::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT location.business_id INTO loc_business
  FROM public.locations location
  WHERE location.id = p_location
    AND location.business_id = sub.business_id;
  IF loc_business IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.location_id = p_location
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  readiness := admin_private.commercial_activation_readiness_v1(sub.id);
  requirements := coalesce(readiness -> 'requirements', '[]'::jsonb);
  requirements := (
    SELECT coalesce(pg_catalog.jsonb_agg(
      CASE
        WHEN item ->> 'id' = 'payment' AND sub.state IS DISTINCT FROM 'ACTIVE' THEN
          item || pg_catalog.jsonb_build_object(
            'status', 'outstanding',
            'explanation', 'Paid eligibility is the current verified settlement on an active subscription. Past due is not admission eligibility.'
          )
        ELSE item
      END
    ), '[]'::jsonb)
    FROM pg_catalog.jsonb_array_elements(requirements) item
  );

  provider_met := p_environment = 'dev' AND EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    JOIN admin_private.commercial_telephone_provider_configurations config
      ON config.e164 = owner.e164
     AND config.environment = 'dev'
     AND config.status = 'current'
     AND config.revoked_at IS NULL
     AND config.agent_ref = owner.agent_ref
    WHERE owner.provider = 'telloya_voice'
      AND owner.environment = 'dev'
      AND owner.subscription_id = sub.id
      AND owner.location_id = p_location
      AND owner.business_id = sub.business_id
      AND owner.customer_id = sub.customer_id
  );
  location_release_open := EXISTS (
    SELECT 1
    FROM admin_private.telloya_location_operational_releases release
    WHERE release.environment = p_environment
      AND release.subscription_id = sub.id
      AND release.location_id = p_location
      AND release.business_id = sub.business_id
      AND release.revoked_at IS NULL
  );
  env_release_open := admin_private.commercial_operational_release_open_v1(p_environment);
  constraint_present := EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'service_provisions_live_closed'
  );
  requirements := requirements || pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'id', 'provider_configuration',
      'label', 'Provider configuration',
      'status', CASE WHEN p_environment = 'production' OR NOT provider_met THEN 'outstanding' ELSE 'met' END,
      'explanation', CASE
        WHEN p_environment = 'production' THEN 'Production provider configuration is unverified. The present table accepts only dev, and a dev row is not production evidence.'
        WHEN provider_met THEN 'A current dev configuration matches the number owner for this location.'
        ELSE 'No current dev provider configuration matches this location.'
      END
    ),
    pg_catalog.jsonb_build_object(
      'id', 'location_release',
      'label', 'Customer location release',
      'status', CASE WHEN location_release_open THEN 'met' ELSE 'outstanding' END,
      'explanation', CASE
        WHEN location_release_open THEN 'A release is recorded for this subscription, location, and environment. It does not remove the live-activation constraint.'
        ELSE 'No release is recorded for this subscription, location, and environment. An environment-wide release does not admit this customer.'
      END
    ),
    pg_catalog.jsonb_build_object(
      'id', 'environment_release',
      'label', 'Environment operational release',
      'status', CASE WHEN env_release_open THEN 'met' ELSE 'outstanding' END,
      'explanation', CASE
        WHEN env_release_open THEN 'An environment-wide release is open. It does not by itself admit this location.'
        ELSE 'The environment-wide operational release is closed.'
      END
    ),
    pg_catalog.jsonb_build_object(
      'id', 'forwarded_test_admission',
      'label', 'Forwarded test admission',
      'status', 'outstanding',
      'explanation', 'A forwarded connection test is not an operational admission and is not verified. A direct test stays on its own path.'
    )
  );

  IF p_operation = 'suspend' THEN
    INSERT INTO admin_private.telloya_activation_controls (
      environment, subscription_id, location_id, business_id, state, live
    ) VALUES (
      p_environment, sub.id, p_location, sub.business_id, 'suspended', false
    )
    ON CONFLICT (subscription_id, location_id) DO UPDATE
      SET state = 'suspended',
          environment = EXCLUDED.environment,
          updated_at = pg_catalog.now();
    IF p_environment = 'dev'
      AND admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location)
    THEN
      UPDATE public.service_provisions provision_row
      SET state = 'SUSPENDED',
          suspended_at = pg_catalog.now(),
          suspension_reason = 'Operator suspended this location. New calls are not admitted.',
          live_at = NULL
      FROM public.product_entitlements entitlement
      WHERE provision_row.entitlement_id = entitlement.id
        AND entitlement.commercial_subscription_id = sub.id
        AND provision_row.location_id = p_location
        AND provision_row.business_id = sub.business_id
        AND provision_row.state = 'LIVE';
      UPDATE admin_private.telloya_location_operational_releases
      SET revoked_at = pg_catalog.now()
      WHERE environment = 'dev'
        AND subscription_id = sub.id
        AND location_id = p_location
        AND revoked_at IS NULL;
    END IF;
  ELSIF p_operation = 'recover' THEN
    UPDATE admin_private.telloya_activation_controls
    SET state = 'closed',
        environment = p_environment,
        updated_at = pg_catalog.now()
    WHERE subscription_id = sub.id
      AND location_id = p_location
      AND state = 'suspended';
    IF p_environment = 'dev'
      AND admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location)
    THEN
      readiness := admin_private.telloya_dev_direct_dial_prerequisites_v1(sub.id, p_location);
      IF readiness ->> 'ok' IS DISTINCT FROM 'true' THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'denied',
          'reason', 'prerequisites_outstanding',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false,
          'unmet', readiness -> 'unmet'
        );
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM admin_private.telloya_location_operational_releases release
        WHERE release.environment = 'dev'
          AND release.subscription_id = sub.id
          AND release.location_id = p_location
          AND release.revoked_at IS NULL
      ) THEN
        INSERT INTO admin_private.telloya_location_operational_releases (
          environment, subscription_id, location_id, business_id, note
        ) VALUES (
          'dev', sub.id, p_location, sub.business_id,
          'DEV operational location release restored after recovery. It does not admit another location.'
        );
      END IF;
      UPDATE public.service_provisions provision_row
      SET state = 'LIVE', live_at = pg_catalog.now(), suspended_at = NULL, suspension_reason = NULL
      FROM public.product_entitlements entitlement
      WHERE provision_row.entitlement_id = entitlement.id
        AND entitlement.commercial_subscription_id = sub.id
        AND provision_row.location_id = p_location
        AND provision_row.business_id = sub.business_id
        AND provision_row.state = 'SUSPENDED';
      IF EXISTS (
        SELECT 1 FROM public.service_provisions provision_row
        JOIN public.product_entitlements entitlement ON entitlement.id = provision_row.entitlement_id
        WHERE entitlement.commercial_subscription_id = sub.id
          AND provision_row.location_id = p_location
          AND provision_row.state = 'LIVE'
      ) THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'live', 'live', true, 'activationPermitted', true,
          'queued', false, 'delivered', false, 'admissionMode', 'direct_dial', 'recovered', true
        );
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
    ELSE
      UPDATE admin_private.telloya_location_operational_releases
      SET revoked_at = pg_catalog.now()
      WHERE subscription_id = sub.id
        AND location_id = p_location
        AND revoked_at IS NULL;
    END IF;
  ELSIF p_operation = 'release' THEN
    IF p_environment = 'dev'
      AND admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location)
    THEN
      outcome := admin_private.telloya_dev_operational_release_v1(sub.id, p_location);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', CASE WHEN constraint_present THEN 'live_constraint_present' ELSE 'prerequisites_outstanding' END,
      'live', false,
      'activationPermitted', false,
      'queued', false,
      'delivered', false,
      'requirements', requirements
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  ELSIF p_operation IN ('welcome', 'welcome_queue') THEN
    SELECT template.status, template.version, template.subject_template, template.body_text_template
      INTO template_status, template_version, template_subject, template_body
    FROM admin_private.communication_templates template
    WHERE template.template_key = 'TELLOYA_ACTIVATION_CONFIRMATION'
    ORDER BY template.version DESC
    LIMIT 1;
    template_status := coalesce(template_status, 'absent');
    SELECT customer.full_name, admin_private.normalize_email_v1(customer.email),
           business.display_name, location.location_name
      INTO customer_name, customer_email, business_name, location_name
    FROM public.customers customer
    JOIN public.businesses business ON business.id = sub.business_id
    JOIN public.locations location ON location.id = p_location AND location.business_id = sub.business_id
    WHERE customer.id = sub.customer_id;
    recipient_ok := customer_email IS NOT NULL AND EXISTS (
      SELECT 1
      FROM public.customer_contact_verifications verification
      WHERE verification.customer_id = sub.customer_id
        AND verification.channel = 'email'
        AND admin_private.normalize_email_v1(verification.verified_value) = customer_email
    );
    IF p_operation = 'welcome_queue' THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.service_provisions provision
        JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
        WHERE entitlement.commercial_subscription_id = sub.id
          AND provision.location_id = p_location
          AND provision.business_id = sub.business_id
          AND provision.state = 'LIVE'
          AND provision.live_at IS NOT NULL
          AND admin_private.telloya_dev_operational_grant_open_v1(sub.id, p_location)
      ) THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'denied',
          'reason', 'service_inactive',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false
        );
      ELSIF template_status IS DISTINCT FROM 'APPROVED' THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'skipped_draft_template',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false,
          'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
          'templateStatus', template_status,
          'templateVersion', template_version
        );
      ELSIF NOT recipient_ok THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'denied',
          'reason', 'recipient_unverified',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false
        );
      ELSE
        rendered_text := p_payload ->> 'renderedText';
        rendered_html := p_payload ->> 'renderedHtml';
        IF rendered_text IS NULL
          OR rendered_html IS NULL
          OR char_length(rendered_text) < 40
          OR char_length(rendered_text) > 8000
          OR char_length(rendered_html) < 400
          OR char_length(rendered_html) > 30000
          OR pg_catalog.strpos(rendered_text, template_body) = 0
          OR (
            pg_catalog.strpos(rendered_text, 'Live answering stays off.') = 0
            AND pg_catalog.strpos(rendered_text, 'Your Telloya receptionist is now answering calls for this location.') = 0
          )
          OR pg_catalog.strpos(rendered_html, 'TELLOYA_ACTIVATION_CONFIRMATION') = 0
          OR pg_catalog.strpos(lower(rendered_html), '<script') > 0
        THEN
          outcome := pg_catalog.jsonb_build_object(
            'status', 'denied',
            'reason', 'render_rejected',
            'live', false,
            'activationPermitted', false,
            'queued', false,
            'delivered', false
          );
        ELSE
          SELECT provision.live_at, grant_row.id
            INTO cycle_live_at, bound_grant_id
          FROM public.service_provisions provision
          JOIN public.product_entitlements entitlement
            ON entitlement.id = provision.entitlement_id
           AND entitlement.commercial_subscription_id = sub.id
          JOIN admin_private.telloya_named_operational_grants grant_row
            ON grant_row.subscription_id = sub.id
           AND grant_row.location_id = p_location
           AND grant_row.environment = 'dev'
           AND grant_row.revoked_at IS NULL
           AND grant_row.expires_at > pg_catalog.now()
          WHERE provision.location_id = p_location
            AND provision.business_id = sub.business_id
            AND provision.state = 'LIVE'
            AND provision.live_at IS NOT NULL
          LIMIT 1;
          IF cycle_live_at IS NULL OR bound_grant_id IS NULL THEN
            outcome := pg_catalog.jsonb_build_object(
              'status', 'denied',
              'reason', 'service_inactive',
              'live', false,
              'activationPermitted', false,
              'queued', false,
              'delivered', false
            );
          ELSE
          SELECT communication.* INTO queued
          FROM admin_private.telloya_activation_communications bind
          JOIN public.communications communication ON communication.id = bind.communication_id
          WHERE bind.subscription_id = sub.id
            AND bind.location_id = p_location
            AND bind.grant_id = bound_grant_id
            AND bind.live_at IS NOT DISTINCT FROM cycle_live_at
            AND communication.lifecycle = 'QUEUED'
          ORDER BY communication.queued_at DESC
          LIMIT 1;
          IF queued.id IS NOT NULL THEN
            outcome := pg_catalog.jsonb_build_object(
              'status', 'replay',
              'communicationId', queued.id,
              'deliveryStatus', queued.delivery_status,
              'live', true,
              'activationPermitted', true,
              'queued', true,
              'delivered', queued.delivery_status = 'DELIVERED',
              'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
              'templateStatus', template_status,
              'templateVersion', template_version,
              'admissionMode', 'direct_dial'
            );
          ELSE
          INSERT INTO public.communications(
            case_id, customer_id, business_id, commercial_subscription_id,
            channel, communication_type, direction, recipient, subject, body_text, body_html,
            status, lifecycle, delivery_status, template_key, template_version,
            author_id, queued_at, sender_address, reply_to_address,
            content_version, record_version, content_locked, link_key_version
          ) VALUES (
            NULL, sub.customer_id, sub.business_id, sub.id,
            'EMAIL', 'TELLOYA_ACTIVATION_CONFIRMATION', 'OUTBOUND', customer_email,
            template_subject, rendered_text, rendered_html,
            'PENDING', 'QUEUED', 'NONE', 'TELLOYA_ACTIVATION_CONFIRMATION', template_version,
            NULL, pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
            1, 1, true, 1
          ) RETURNING * INTO queued;
          INSERT INTO admin_private.telloya_activation_communications (
            communication_id, subscription_id, location_id, grant_id, live_at
          ) VALUES (
            queued.id, sub.id, p_location, bound_grant_id, cycle_live_at
          );
          event_key := 'send-email:' || queued.id::text || ':v' || queued.content_version::text;
          PERFORM admin_private.enqueue_outbox_v1(
            event_key, 'SEND_EMAIL', 'communication', queued.id,
            pg_catalog.jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
          );
          PERFORM admin_private.append_delivery_event_v1(
            queued.id, 'QUEUED', 'Activation confirmation queued from an approved template. Queued is not delivered, and this command does not call a mail provider.'
          );
          outcome := pg_catalog.jsonb_build_object(
            'status', 'queued',
            'communicationId', queued.id,
            'deliveryStatus', 'NONE',
            'live', true,
            'activationPermitted', true,
            'queued', true,
            'delivered', false,
            'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
            'templateStatus', template_status,
            'templateVersion', template_version,
            'admissionMode', 'direct_dial'
          );
          END IF;
          END IF;
        END IF;
      END IF;
    ELSIF NOT recipient_ok THEN
      outcome := pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', 'recipient_unverified',
        'live', false,
        'activationPermitted', false,
        'queued', false,
        'delivered', false,
        'recipientVerified', false,
        'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
        'templateStatus', template_status,
        'templateVersion', template_version,
        'templateSubject', template_subject,
        'templateBody', template_body,
        'customerName', customer_name,
        'businessName', business_name,
        'locationName', location_name,
        'requirements', requirements
      );
    ELSE
      outcome := pg_catalog.jsonb_build_object(
        'status', 'draft',
        'live', EXISTS (
          SELECT 1
          FROM public.service_provisions provision
          JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
          WHERE entitlement.commercial_subscription_id = sub.id
            AND provision.location_id = p_location
            AND provision.state = 'LIVE'
            AND admin_private.telloya_dev_operational_grant_open_v1(sub.id, p_location)
        ),
        'activationPermitted', admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location),
        'queued', false,
        'delivered', false,
        'recipientVerified', true,
        'recipient', customer_email,
        'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
        'templateStatus', template_status,
        'templateVersion', template_version,
        'templateSubject', template_subject,
        'templateBody', template_body,
        'customerName', customer_name,
        'businessName', business_name,
        'locationName', location_name,
        'admissionMode', CASE
          WHEN admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location) THEN 'direct_dial'
          ELSE NULL
        END,
        'requirements', requirements
      );
    END IF;
    INSERT INTO admin_private.telloya_activation_welcome_previews (
      request_id, subscription_id, location_id, template_key, template_status,
      recipient_verified, queued, delivered
    ) VALUES (
      p_request, sub.id, p_location, 'TELLOYA_ACTIVATION_CONFIRMATION', template_status,
      recipient_ok, false, false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT control.state INTO stored
  FROM admin_private.telloya_activation_controls control
  WHERE control.subscription_id = sub.id
    AND control.location_id = p_location;
  outcome := pg_catalog.jsonb_build_object(
    'status', coalesce(stored, 'closed'),
    'live', false,
    'activationPermitted', false,
    'queued', false,
    'delivered', false,
    'requirements', requirements
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.admin_telloya_activation_command_closed_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.admin_telloya_activation_command_closed_v1(text, uuid, uuid, uuid, integer, text, text, jsonb) IS
  'Closed activation command. welcome_queue accepts the closed v1 sentence or the live-on v2 sentence. LIVE remains the MVP wrapper plus a named grant. This replace does not send mail.';


CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_usage_customer_seconds_v1(
  p_subscription_id uuid,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_environment text
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(pg_catalog.sum(
    CASE
      WHEN correction.duration_seconds IS NOT NULL THEN correction.duration_seconds
      ELSE event.duration_seconds
    END
  ), 0::bigint)::integer
  FROM admin_private.commercial_usage_events AS event
  LEFT JOIN LATERAL (
    SELECT correction.duration_seconds
    FROM admin_private.commercial_usage_corrections AS correction
    WHERE correction.event_id = event.id
    ORDER BY correction.created_at DESC, correction.id DESC
    LIMIT 1
  ) AS correction ON true
  WHERE event.subscription_id = p_subscription_id
    AND event.environment = p_environment
    AND event.call_scope = 'customer_phone'
    AND event.period_start = p_period_start
    AND event.period_end = p_period_end
    AND coalesce(correction.duration_seconds, event.duration_seconds) IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.telloya_voice_leads lead
      WHERE lead.provider_call_ref = event.provider_call_ref
        AND lead.environment = event.environment
        AND lead.call_scope = 'controlled_telephone_test'
    );
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_usage_customer_seconds_v1(
  uuid, timestamptz, timestamptz, text
) FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES (
  'TELLOYA_ACTIVATION_CONFIRMATION', 2, 'Activation confirmation',
  'Your Telloya receptionist is now answering',
  E'Hello,\n\nYour Telloya receptionist is now answering calls for this location.\n\nTelloya',
  'DRAFT',
  'Source-only draft for live-service confirmation. This migration does not approve the template or send mail. Version 1 stays the closed draft.'
)
ON CONFLICT (template_key, version) DO NOTHING;

CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_inventory_v1(p_customer_origin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  listed jsonb;
BEGIN
  IF p_customer_origin IS NULL
    OR p_customer_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'origin', 'messages', '[]'::jsonb);
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'communicationId', picked.id,
    'templateKey', picked.template_key,
    'eligible', picked.reason = 'eligible',
    'reason', picked.reason
  ) ORDER BY picked.queued_at NULLS LAST, picked.created_at, picked.id), '[]'::jsonb)
  INTO listed
  FROM (
    SELECT c.id, c.template_key, c.queued_at, c.created_at,
      CASE
        WHEN c.template_key = 'PAYMENT_CONFIRMATION' THEN 'payment_worker_owned'
        WHEN c.template_key IS NULL OR c.template_key NOT IN (
          'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
          'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION'
        ) THEN 'template_out_of_scope'
        WHEN admin_private.normalize_email_v1(c.recipient) IS DISTINCT FROM admin_private.normalize_email_v1(cu.email) THEN 'recipient_mismatch'
        WHEN EXISTS (
          SELECT 1 FROM admin_private.email_suppressions s
          WHERE s.address_normalized = admin_private.normalize_email_v1(c.recipient)
        ) THEN 'suppressed'
        WHEN admin_private.dev_mail_dispatch_block_reason_v1(c.id) IS NOT NULL
          THEN admin_private.dev_mail_dispatch_block_reason_v1(c.id)
        WHEN admin_private.dev_mail_link_reason_v1(c.template_key, c.body_text, c.body_html, p_customer_origin, cs.public_ref) IS NOT NULL
          THEN admin_private.dev_mail_link_reason_v1(c.template_key, c.body_text, c.body_html, p_customer_origin, cs.public_ref)
        ELSE 'eligible'
      END AS reason
    FROM public.communications c
    JOIN admin_private.job_outbox o
      ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
     AND o.topic = 'SEND_EMAIL'
     AND o.aggregate_id = c.id
    JOIN public.cases cs ON cs.id = c.case_id
    JOIN public.customers cu ON cu.id = cs.customer_id
    WHERE c.lifecycle = 'QUEUED'
      AND c.content_locked IS TRUE
      AND (
        c.first_provider_attempt_at IS NULL
        OR admin_private.dev_mail_retry_due_v1(o.id)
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
    ORDER BY c.queued_at NULLS LAST, c.created_at, c.id
    LIMIT 50
  ) picked;
  RETURN jsonb_build_object('status', 'success', 'messages', listed);
END;
$$;

REVOKE ALL ON FUNCTION public.dev_mail_dispatch_inventory_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_inventory_v1(text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.dev_mail_dispatch_recovery_v1()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  n integer;
  v_url text;
  v_bearer text;
  v_bypass text;
  v_http integer;
  v_timed boolean;
  v_error text;
  v_found boolean;
  v_stored bigint;
  v_request bigint;
  v_requested timestamptz;
  v_credentials jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM admin_private.dev_mail_emergency_pause WHERE id = 1) THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', 0, 'wake', 'not_needed', 'paused', true);
  END IF;
  SELECT count(*) INTO n
  FROM public.communications c
  JOIN admin_private.job_outbox o
    ON o.event_key = 'send-email:' || c.id::text || ':v' || c.content_version::text
   AND o.topic = 'SEND_EMAIL'
   AND o.aggregate_id = c.id
  WHERE admin_private.dev_mail_dispatch_gate_ok_v1(c.id)
    AND c.lifecycle = 'QUEUED'
    AND c.content_locked IS TRUE
    AND c.template_key IN (
      'EVIDENCE_REQUEST', 'CASE_UPDATE', 'CONVERSATION_REPLY', 'GUARD_ALERT', 'QUOTE_OFFER',
      'GUIDED_PAYMENT_REQUEST', 'GUIDED_PACK_READY', 'GUIDED_COMPLETION',
      'TELLOYA_OFFER', 'TELLOYA_TEST_SUMMARY', 'TELLOYA_PAYMENT_CONFIRMATION',
      'SETUP_RECEPTIONIST_REVIEW', 'TELLOYA_ENQUIRY_CAPTURED', 'TELLOYA_ACTIVATION_CONFIRMATION'
    )
    AND (
      (
        c.case_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.cases cs
          JOIN public.customers cu ON cu.id = cs.customer_id
          WHERE cs.id = c.case_id
            AND admin_private.normalize_email_v1(c.recipient) = admin_private.normalize_email_v1(cu.email)
        )
      )
      OR (
        c.commercial_subscription_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.commercial_subscriptions sub
          JOIN public.customers cu ON cu.id = sub.customer_id
          WHERE sub.id = c.commercial_subscription_id
            AND admin_private.normalize_email_v1(c.recipient) = admin_private.normalize_email_v1(cu.email)
        )
      )
    )
    AND (
      c.first_provider_attempt_at IS NULL
      OR EXISTS (
        SELECT 1 FROM admin_private.jobs j
        WHERE j.outbox_id = o.id
          AND j.job_type = 'SEND_EMAIL'
          AND j.status = 'RETRY'
          AND j.scheduled_at <= now()
      )
    )
    AND c.delivery_status IS DISTINCT FROM 'PROVIDER_ACCEPTED'
    AND c.delivery_status IS DISTINCT FROM 'DELIVERED'
    AND c.delivery_status IS DISTINCT FROM 'ACCEPTANCE_UNKNOWN'
    AND NOT EXISTS (
      SELECT 1 FROM admin_private.email_suppressions s
      WHERE s.address_normalized = admin_private.normalize_email_v1(c.recipient)
    );
  IF n = 0 THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', 0, 'wake', 'not_needed');
  END IF;
  IF NOT (
      EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_net')
      OR EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace ns ON ns.oid = p.pronamespace
        WHERE ns.nspname = 'net' AND p.proname = 'http_get'
      )
    )
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'vault')
  THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', n, 'wake', 'not_configured');
  END IF;
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_url USING 'dev_mail_dispatch_url';
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bearer USING 'dev_mail_dispatch_bearer';
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1' INTO v_bypass USING 'dev_mail_dispatch_bypass';
  v_credentials := admin_private.dev_mail_dispatch_wake_credentials_v1(v_url, v_bearer, v_bypass);
  IF coalesce(v_credentials->>'ok', 'false') <> 'true' THEN
    RETURN jsonb_build_object('status', 'success', 'eligible', n, 'wake', 'not_configured', 'reason', v_credentials->>'reason');
  END IF;
  SELECT h.request_id, h.requested_at INTO v_stored, v_requested
  FROM admin_private.dev_mail_dispatch_http h
  WHERE h.id = 1;
  IF v_stored IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'net' AND c.relname = '_http_response'
  ) THEN
    v_found := false;
    EXECUTE 'SELECT status_code, timed_out, error_msg, true FROM net._http_response WHERE id = $1'
      INTO v_http, v_timed, v_error, v_found USING v_stored;
    IF v_found IS NOT TRUE THEN
      IF v_requested > now() - interval '2 minutes' THEN
        RETURN jsonb_build_object('status', 'pending', 'eligible', n, 'wake', 'in_flight', 'requestId', v_stored);
      END IF;
      DELETE FROM admin_private.dev_mail_dispatch_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'missing', 'requestId', v_stored);
    END IF;
    IF coalesce(v_timed, false) THEN
      DELETE FROM admin_private.dev_mail_dispatch_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'timed_out', 'requestId', v_stored);
    END IF;
    IF v_error IS NOT NULL OR v_http IS NULL OR v_http >= 400 OR v_http IN (301, 302, 303, 307, 308) THEN
      DELETE FROM admin_private.dev_mail_dispatch_http WHERE id = 1;
      RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'blocked', 'httpStatus', v_http, 'requestId', v_stored);
    END IF;
    DELETE FROM admin_private.dev_mail_dispatch_http WHERE id = 1;
  END IF;
  BEGIN
    EXECUTE 'SELECT net.http_get(url := $1, headers := $2, timeout_milliseconds := $3)'
      INTO v_request
      USING v_url,
        jsonb_build_object(
          'Authorization', 'Bearer ' || v_bearer,
          'Content-Type', 'application/json',
          'x-vercel-protection-bypass', v_bypass
        ),
        5000;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'failed');
  END;
  IF v_request IS NULL THEN
    RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'failed');
  END IF;
  INSERT INTO admin_private.dev_mail_dispatch_http(id, request_id, requested_at)
  VALUES (1, v_request, now())
  ON CONFLICT (id) DO UPDATE
    SET request_id = EXCLUDED.request_id, requested_at = EXCLUDED.requested_at;
  RETURN jsonb_build_object('status', 'pending', 'eligible', n, 'wake', 'requested', 'requestId', v_request);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'blocked', 'eligible', n, 'wake', 'failed');
END;
$$;

REVOKE ALL ON FUNCTION public.dev_mail_dispatch_recovery_v1()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_mail_dispatch_recovery_v1()
  TO service_role;

CREATE FUNCTION public.admin_dev_mail_emergency_pause_v1(
  p_token text,
  p_request uuid,
  p_operation text,
  p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  actor uuid;
  note text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_operation IS NULL OR p_operation NOT IN ('pause', 'resume', 'evaluate') THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_operation = 'evaluate' THEN
    RETURN jsonb_build_object(
      'status', 'success',
      'paused', EXISTS (SELECT 1 FROM admin_private.dev_mail_emergency_pause WHERE id = 1)
    );
  END IF;
  note := coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Administrative emergency mail pause.');
  IF char_length(note) > 240 THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'note');
  END IF;
  IF p_operation = 'pause' THEN
    INSERT INTO admin_private.dev_mail_emergency_pause (id, note, actor_id)
    VALUES (1, note, actor)
    ON CONFLICT (id) DO UPDATE
      SET note = EXCLUDED.note, actor_id = EXCLUDED.actor_id, paused_at = pg_catalog.now();
    RETURN jsonb_build_object('status', 'paused', 'paused', true);
  END IF;
  DELETE FROM admin_private.dev_mail_emergency_pause WHERE id = 1;
  RETURN jsonb_build_object('status', 'resumed', 'paused', false);
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_dev_mail_emergency_pause_v1(text, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_dev_mail_emergency_pause_v1(text, uuid, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_mail_provider_ready_v1(
  p_communication uuid
) RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_comm public.communications;
  v_sub public.commercial_subscriptions;
  v_email text;
  v_recipient text;
  v_enabled boolean := false;
  v_template_body text;
  v_template_status text;
  v_has_v1 boolean;
  v_has_v2 boolean;
BEGIN
  IF p_communication IS NULL THEN
    RETURN 'invalid';
  END IF;
  SELECT * INTO v_comm FROM public.communications AS communications WHERE communications.id = p_communication;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_comm.template_key IS DISTINCT FROM 'TELLOYA_OFFER' THEN
    RETURN NULL;
  END IF;
  IF v_comm.case_id IS NOT NULL OR v_comm.commercial_subscription_id IS NULL THEN
    RETURN 'structure';
  END IF;
  SELECT * INTO v_sub
  FROM public.commercial_subscriptions AS subscriptions
  WHERE subscriptions.id = v_comm.commercial_subscription_id;
  IF NOT FOUND
     OR v_sub.customer_id IS DISTINCT FROM v_comm.customer_id
     OR v_sub.business_id IS DISTINCT FROM v_comm.business_id
  THEN
    RETURN 'subscription_mismatch';
  END IF;
  IF v_sub.state IS DISTINCT FROM 'OFFERED' THEN
    RETURN 'offer_not_open';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_offer_amendments AS amendment
    WHERE amendment.subscription_id = v_sub.id
      AND amendment.status = 'REQUESTED'
  ) THEN
    RETURN 'amendment_pending';
  END IF;
  SELECT control.mail_enabled INTO v_enabled
  FROM admin_private.telloya_offer_mail_control AS control
  LIMIT 1;
  IF COALESCE(v_enabled, false) IS DISTINCT FROM true THEN
    RETURN 'mail_disabled';
  END IF;
  IF admin_private.telloya_offer_issuance_authority_ok_v1(v_sub.customer_id, v_sub.business_id) IS DISTINCT FROM true THEN
    RETURN 'authority';
  END IF;
  IF admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS DISTINCT FROM true THEN
    IF NOT EXISTS (
      SELECT 1
      FROM admin_private.onboarding_invitations AS invitation
      WHERE invitation.communication_id = v_comm.id
        AND invitation.revoked_at IS NULL
        AND invitation.consumed_at IS NULL
        AND invitation.expires_at > now()
    ) THEN
      RETURN 'recipient_unverified';
    END IF;
    IF position('/login/invite/ready' IN coalesce(v_comm.body_text, '')) = 0
       OR position('/login/invite/ready' IN coalesce(v_comm.body_html, '')) = 0
    THEN
      RETURN 'invite_placeholder';
    END IF;
  END IF;
  SELECT admin_private.normalize_email_v1(customers.email) INTO v_email
  FROM public.customers AS customers
  WHERE customers.id = v_sub.customer_id;
  v_recipient := admin_private.normalize_email_v1(v_comm.recipient);
  IF v_email IS NULL OR v_recipient IS NULL OR v_email IS DISTINCT FROM v_recipient THEN
    RETURN 'recipient_mismatch';
  END IF;
  SELECT templates.status, templates.body_text_template
  INTO v_template_status, v_template_body
  FROM admin_private.communication_templates AS templates
  WHERE templates.template_key = 'TELLOYA_OFFER'
    AND templates.version = v_comm.template_version;
  IF NOT FOUND OR v_template_status NOT IN ('APPROVED', 'RETIRED') THEN
    RETURN 'template';
  END IF;
  v_has_v1 := position('TELLOYA_OFFER_COMPOSER_CONTRACT_V1' IN coalesce(v_comm.body_html, '')) > 0;
  v_has_v2 := position('TELLOYA_OFFER_COMPOSER_CONTRACT_V2' IN coalesce(v_comm.body_html, '')) > 0;
  IF v_has_v2 AND NOT v_has_v1 THEN
    IF position('TELLOYA_OFFER_COMPOSER_CONTRACT_V2' IN coalesce(v_template_body, '')) = 0 THEN
      RETURN 'template';
    END IF;
  ELSIF v_has_v1 AND NOT v_has_v2 THEN
    IF position('TELLOYA_OFFER_COMPOSER_CONTRACT_V1' IN coalesce(v_template_body, '')) = 0 THEN
      RETURN 'template';
    END IF;
  ELSE
    RETURN 'template';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_offer_mail_provider_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;


-- Review corrections: inbound grant enforcement, dashboard DEV/production distinction,
-- and remaining DEV mail prepare/preview/ready paths.

CREATE OR REPLACE FUNCTION public.commercial_operational_reserve_inbound_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  env text;
  to_number text;
  from_number text;
  scope text;
  decided jsonb;
  config admin_private.commercial_telephone_provider_configurations%ROWTYPE;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  grant_row admin_private.telloya_named_operational_grants;
  pinned integer;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;
  env := p_payload ->> 'environment';
  to_number := p_payload ->> 'toNumber';
  from_number := p_payload ->> 'fromNumber';
  scope := p_payload ->> 'callScope';
  IF env NOT IN ('dev', 'production')
    OR to_number IS NULL
    OR to_number !~ '^\+[1-9][0-9]{7,14}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_sessions session_row
    WHERE session_row.environment = env
      AND session_row.allocated_e164 = to_number
      AND session_row.status = 'open'
      AND session_row.expires_at > pg_catalog.now()
  ) THEN
    RETURN public.commercial_telephone_reserve_inbound_v1(p_payload);
  END IF;

  IF scope IS DISTINCT FROM 'customer_phone' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'customer_scope_required', 'billable', false, 'controlledTest', false);
  END IF;
  IF NOT admin_private.commercial_operational_release_open_v1(env) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'operational_release_closed', 'billable', false, 'controlledTest', false);
  END IF;

  SELECT * INTO config
  FROM admin_private.commercial_telephone_provider_configurations
  WHERE e164 = to_number
    AND environment = env
    AND revoked_at IS NULL
    AND status = 'current'
  ORDER BY approved_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'billable', false, 'controlledTest', false);
  END IF;

  SELECT * INTO owner
  FROM admin_private.commercial_provider_number_owners
  WHERE provider = 'telloya_voice'
    AND e164 = to_number
    AND environment = env;
  IF NOT FOUND OR owner.agent_ref IS DISTINCT FROM config.agent_ref THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'controlledTest', false);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_activation_controls hold
    WHERE hold.subscription_id = owner.subscription_id
      AND hold.location_id = owner.location_id
      AND hold.state = 'suspended'
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'location_suspended', 'billable', false, 'controlledTest', false
    );
  END IF;

  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(owner.subscription_id, owner.location_id);

  IF env = 'dev' THEN
    IF NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'wrong_environment', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF NOT admin_private.telloya_dev_direct_dial_grant_open_v1(owner.subscription_id, owner.location_id) THEN
      IF EXISTS (
        SELECT 1
        FROM admin_private.telloya_named_operational_grants recorded
        WHERE recorded.environment = 'dev'
          AND recorded.subscription_id = owner.subscription_id
          AND recorded.location_id = owner.location_id
          AND recorded.expires_at IS NOT NULL
          AND recorded.expires_at <= pg_catalog.now()
      ) THEN
        RETURN pg_catalog.jsonb_build_object(
          'status', 'denied', 'reason', 'grant_expired', 'billable', false, 'controlledTest', false
        );
      END IF;
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'grant_required', 'billable', false, 'controlledTest', false
      );
    END IF;
    SELECT * INTO grant_row
    FROM admin_private.telloya_named_operational_grants recorded
    WHERE recorded.environment = 'dev'
      AND recorded.subscription_id = owner.subscription_id
      AND recorded.location_id = owner.location_id
      AND recorded.business_id = owner.business_id
      AND recorded.admission_mode = 'direct_dial'
      AND recorded.revoked_at IS NULL
      AND recorded.expires_at > pg_catalog.now();
    IF grant_row.id IS NULL
      OR grant_row.authorised_from_e164 IS NULL
      OR from_number IS DISTINCT FROM grant_row.authorised_from_e164
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'unauthorised_caller', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF grant_row.allocated_e164 IS NULL
      OR to_number IS DISTINCT FROM grant_row.allocated_e164
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'grant_number', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF owner.customer_id IS DISTINCT FROM (
         SELECT subscription.customer_id FROM public.commercial_subscriptions subscription
         WHERE subscription.id = grant_row.subscription_id
       )
      OR owner.location_id IS DISTINCT FROM grant_row.location_id
      OR owner.subscription_id IS DISTINCT FROM grant_row.subscription_id
      OR owner.e164 IS DISTINCT FROM grant_row.allocated_e164
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'grant_identity', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF grant_row.authorised_agent_ref IS NOT NULL
      AND (
        owner.agent_ref IS DISTINCT FROM grant_row.authorised_agent_ref
        OR config.agent_ref IS DISTINCT FROM grant_row.authorised_agent_ref
      )
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'controlledTest', false
      );
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.telloya_location_operational_releases release
    WHERE release.environment = env
      AND release.subscription_id = owner.subscription_id
      AND release.location_id = owner.location_id
      AND release.business_id = owner.business_id
      AND release.revoked_at IS NULL
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'location_release_closed', 'billable', false, 'controlledTest', false
    );
  END IF;

  decided := public.commercial_usage_reserve_inbound_v1(p_payload);
  decided := decided || pg_catalog.jsonb_build_object('controlledTest', false);
  IF decided ->> 'status' IN ('admitted', 'replay') AND coalesce(decided ->> 'billable', 'false') = 'true' THEN
    IF decided ->> 'status' = 'admitted' THEN
      UPDATE admin_private.commercial_usage_admissions AS admission
      SET agent_version = config.agent_version
      WHERE admission.admission_ref = decided ->> 'admissionRef'
        AND admission.environment = env
        AND admission.call_scope = 'customer_phone'
        AND admission.decision = 'admitted'
        AND admission.agent_version IS NULL;
    END IF;
    SELECT admission.agent_version INTO pinned
    FROM admin_private.commercial_usage_admissions AS admission
    WHERE admission.admission_ref = decided ->> 'admissionRef'
      AND admission.environment = env;
    IF pinned IS NULL THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', 'agent_version_unpinned',
        'billable', false,
        'controlledTest', false,
        'admissionRef', decided ->> 'admissionRef'
      );
    END IF;
    decided := decided || pg_catalog.jsonb_build_object('agentVersion', pinned);
  END IF;
  RETURN decided;
END;
$fn$;


CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_status_label_v1(p_status text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_status
    WHEN 'active' THEN 'Active'
    WHEN 'pilot' THEN 'Operational testing (DEV)'
    WHEN 'setup' THEN 'Setup in progress'
    WHEN 'pending' THEN 'Pending activation'
    WHEN 'suspended' THEN 'Suspended'
    WHEN 'ended' THEN 'Ended'
    WHEN 'unavailable' THEN 'Unavailable'
    ELSE 'Unavailable'
  END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_next_action_v1(
  p_status text,
  p_location_name text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_status
    WHEN 'active' THEN NULL
    WHEN 'pilot' THEN
      'This location is on authorised DEV operational testing. Verified production forwarding is not in place.'
    WHEN 'setup' THEN
      'Finish setup before Telloya can take live calls. Payment does not activate the service by itself.'
    WHEN 'pending' THEN
      'Telloya is not active yet at ' || coalesce(nullif(btrim(p_location_name), ''), 'this location') || '.'
    WHEN 'suspended' THEN
      'This Telloya service is suspended. Contact ProfileRelaunch if you need help.'
    WHEN 'ended' THEN 'This Telloya period has ended.'
    WHEN 'unavailable' THEN 'Status temporarily unavailable.'
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_authorized_locations_v1(p_customer uuid)
RETURNS TABLE (
  location_id uuid,
  business_id uuid,
  subscription_id uuid,
  entitlement_id uuid,
  location_name text,
  business_name text,
  location_selector text,
  raw_status text,
  service_status text,
  plan_label text,
  period_start timestamptz,
  period_end timestamptz,
  included_minutes integer,
  overage_opt_in boolean,
  overage_rate_minor integer,
  overage_cap_minor integer,
  forwarding_instructed boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH owned AS (
    SELECT
      entitlement.location_id,
      entitlement.business_id,
      subscription.id AS subscription_id,
      entitlement.id AS entitlement_id,
      entitlement.state AS entitlement_state,
      entitlement.created_at AS entitlement_created_at,
      COALESCE(NULLIF(btrim(location.location_name), ''), 'This location') AS location_name,
      business.display_name AS business_name,
      admin_private.customer_portal_telloya_location_status_v1(
        plan.status,
        subscription.state,
        subscription.grant_kind,
        subscription.pilot_ends_at,
        subscription.current_period_end,
        EXISTS (
          SELECT 1
          FROM public.commercial_payment_evidence evidence
          WHERE evidence.subscription_id = subscription.id
            AND subscription.current_period_end IS NOT NULL
            AND evidence.period_end = subscription.current_period_end
            AND evidence.period_end > pg_catalog.now()
        ),
        entitlement.state,
        entitlement.eligible_to,
        provision.state,
        provision.profile_ready_at,
        provision.agent_configured_at,
        provision.number_allocated_at,
        provision.forwarding_instructed_at,
        provision.customer_confirmed_at,
        provision.provider_binding_ref IS NOT NULL AND btrim(provision.provider_binding_ref) <> '',
        provision.provider_test_outcome = 'PASSED'
          AND provision.provider_test_call_ref IS NOT NULL
          AND btrim(provision.provider_test_call_ref) <> '',
        provision.agent_test_passed_at,
        provision.live_at
      ) AS raw_status,
      admin_private.customer_portal_telloya_plan_label_v1(
        acceptance.plan_tier,
        plan.tier_code
      ) AS plan_label,
      subscription.current_period_start AS period_start,
      subscription.current_period_end AS period_end,
      acceptance.included_minutes,
      acceptance.overage_opt_in,
      acceptance.overage_rate_minor,
      acceptance.overage_cap_minor,
      provision.state AS provision_state,
      (provision.forwarding_instructed_at IS NOT NULL) AS forwarding_instructed
    FROM public.product_entitlements entitlement
    JOIN public.business_memberships membership
      ON membership.business_id = entitlement.business_id
     AND membership.customer_id = p_customer
     AND membership.status = 'verified'
    JOIN public.businesses business ON business.id = entitlement.business_id
    JOIN public.locations location
      ON location.id = entitlement.location_id
     AND location.business_id = entitlement.business_id
    JOIN public.commercial_subscriptions subscription
      ON subscription.id = entitlement.commercial_subscription_id
     AND subscription.business_id = entitlement.business_id
     AND subscription.plan_family = 'VOICE'
     AND subscription.customer_id = p_customer
    JOIN public.plan_versions plan ON plan.id = subscription.plan_version_id
    LEFT JOIN public.service_provisions provision ON provision.entitlement_id = entitlement.id
    LEFT JOIN public.commercial_offer_acceptances acceptance
      ON acceptance.subscription_id = subscription.id
    WHERE entitlement.component_code = 'TELLOYA'
  ),
  unambiguous AS (
    SELECT location_id
    FROM owned
    GROUP BY location_id
    HAVING count(DISTINCT subscription_id) = 1
  ),
  chosen AS (
    SELECT DISTINCT ON (owned.location_id)
      owned.location_id,
      owned.business_id,
      owned.subscription_id,
      owned.entitlement_id,
      owned.location_name,
      owned.business_name,
      owned.raw_status,
      owned.plan_label,
      owned.period_start,
      owned.period_end,
      owned.included_minutes,
      owned.overage_opt_in,
      owned.overage_rate_minor,
      owned.overage_cap_minor,
      owned.provision_state,
      owned.forwarding_instructed
    FROM owned
    JOIN unambiguous ON unambiguous.location_id = owned.location_id
    ORDER BY owned.location_id,
      CASE owned.entitlement_state
        WHEN 'ELIGIBLE' THEN 0
        WHEN 'PENDING' THEN 1
        WHEN 'EXPIRED' THEN 2
        ELSE 3
      END,
      owned.entitlement_created_at DESC
  )
  SELECT
    chosen.location_id,
    chosen.business_id,
    chosen.subscription_id,
    chosen.entitlement_id,
    chosen.location_name,
    chosen.business_name,
    admin_private.customer_portal_telloya_location_selector_v1(chosen.location_id) AS location_selector,
    chosen.raw_status,
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM admin_private.telloya_activation_controls hold
        WHERE hold.subscription_id = chosen.subscription_id
          AND hold.location_id = chosen.location_id
          AND hold.state = 'suspended'
      ) OR chosen.provision_state = 'SUSPENDED'
      THEN 'suspended'
      WHEN admin_private.telloya_dev_direct_dial_grant_open_v1(chosen.subscription_id, chosen.location_id)
        AND chosen.provision_state = 'LIVE'
        AND chosen.forwarding_instructed IS NOT TRUE
      THEN 'pilot'
      ELSE admin_private.customer_portal_telloya_service_status_v1(chosen.raw_status)
    END AS service_status,
    chosen.plan_label,
    chosen.period_start,
    chosen.period_end,
    chosen.included_minutes,
    chosen.overage_opt_in,
    chosen.overage_rate_minor,
    chosen.overage_cap_minor,
    chosen.forwarding_instructed
  FROM chosen;
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_test_summary_mail_ready_v1(p_communication uuid)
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
  IF comm.id IS NULL OR comm.template_key IS DISTINCT FROM 'TELLOYA_TEST_SUMMARY' OR comm.case_id IS NOT NULL THEN
    RETURN 'not_send_email';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.communication_templates template
    WHERE template.template_key = 'TELLOYA_TEST_SUMMARY'
      AND template.version = comm.template_version
      AND template.status = 'APPROVED'
  ) THEN
    RETURN 'template_not_approved';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_notices notice
    JOIN admin_private.commercial_telephone_test_summaries summary ON summary.id = notice.summary_id
    JOIN admin_private.commercial_telephone_test_sessions session ON session.id = notice.session_id
    JOIN public.commercial_subscriptions sub ON sub.id = notice.subscription_id
    JOIN public.customers customer ON customer.id = notice.customer_id
    WHERE notice.communication_id = comm.id
      AND notice.subscription_id = comm.commercial_subscription_id
      AND notice.customer_id = comm.customer_id
      AND summary.customer_id = comm.customer_id
      AND summary.business_id = comm.business_id
      AND summary.location_id = notice.location_id
      AND summary.label = 'controlled_test'
      AND session.id = notice.session_id
      AND session.subscription_id = comm.commercial_subscription_id
      AND session.customer_id = comm.customer_id
      AND session.business_id = comm.business_id
      AND sub.customer_id = comm.customer_id
      AND sub.business_id = comm.business_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(customer.email)
      AND EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_summary_reads summary_read
        WHERE summary_read.summary_id = summary.id AND summary_read.customer_id = summary.customer_id
      )
      AND EXISTS (
        SELECT 1 FROM public.customer_contact_verifications verification
        WHERE verification.customer_id = comm.customer_id
          AND verification.channel = 'email'
          AND admin_private.normalize_email_v1(verification.verified_value) = admin_private.normalize_email_v1(comm.recipient)
      )
  ) THEN
    RETURN 'summary_not_linked';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_test_summary_mail_ready_v1(uuid)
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
    FROM public.customer_contact_verifications verification
    WHERE verification.customer_id = summary_row.customer_id
      AND verification.channel = 'email'
      AND admin_private.normalize_email_v1(verification.verified_value) = recipient
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'recipient_unverified',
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
CREATE OR REPLACE FUNCTION public.admin_commercial_preview_test_notice_v1(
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
    'recipientAllowlisted', recipient IS NOT NULL AND EXISTS (
      SELECT 1
      FROM public.customer_contact_verifications verification
      WHERE verification.customer_id = summary_row.customer_id
        AND verification.channel = 'email'
        AND admin_private.normalize_email_v1(verification.verified_value) = recipient
    ),
    'dispatchReady', NOT EXISTS (
      SELECT 1 FROM admin_private.dev_mail_emergency_pause pause WHERE pause.id = 1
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

NOTIFY pgrst, 'reload schema';

COMMIT;
