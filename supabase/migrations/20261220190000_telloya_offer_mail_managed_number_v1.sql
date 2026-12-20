BEGIN;
-- Forward migration: include persisted Managed Business Number in Telloya
-- offer email amount validation, HTML and plain-text composition, and add a
-- staff-authorised read-only readiness RPC. Source-only until applied to DEV.
-- Do not edit or replay 20261201120000, 20261220120000, or 20261220180000.
-- Does not change catalogue prices, Stripe, telephony, recipient allowlists,
-- invitation hashes, or template approval. Does not queue or send mail.
-- Opening Admin enquiry pages must call telloya_offer_mail_readiness_v1, not
-- telloya_offer_mail_v1.

DROP FUNCTION IF EXISTS admin_private.telloya_offer_compose_v1(text, text, text, text, text, text, text, text, boolean, text);
CREATE FUNCTION admin_private.telloya_offer_compose_v1(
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
      WHEN nullif(btrim(coalesce(p_managed_text, '')), '') IS NULL THEN ''
      ELSE E'\nManaged Business Number: ' || p_managed_text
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
    || '<img src="https://telloya.com/brand/telloya-connected-t-lockup-email.png" alt="Telloya" width="180" height="88" '
    || 'style="display:block;width:180px;height:auto;max-width:100%;border:0;outline:none;text-decoration:none;" />'
    || '<p style="margin:8px 0 0 0;font-family:' || v_font || ';font-size:16px;line-height:1.4;font-weight:700;color:#FFFFFF;">Telloya</p>'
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
      WHEN nullif(btrim(coalesce(p_managed_text, '')), '') IS NULL THEN ''
      ELSE '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
        || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Managed Business Number</td>'
        || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
        || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_managed_text) || '</td></tr>'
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

DROP FUNCTION IF EXISTS admin_private.telloya_offer_body_reason_v1(text, text, text, text, text, text, text, text, text, text);
CREATE FUNCTION admin_private.telloya_offer_body_reason_v1(
  p_enquiry_ref text,
  p_plan_label text,
  p_minutes_text text,
  p_base_price text,
  p_guard_text text,
  p_total_price text,
  p_href text,
  p_subject text,
  p_text text,
  p_html text,
  p_managed_text text DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
DECLARE
  v_contract text := admin_private.telloya_offer_composer_contract_id_v1();
  v_expected_subject text := 'Your Telloya proposal — ' || p_enquiry_ref;
BEGIN
  IF p_subject IS NULL AND p_text IS NULL AND p_html IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_subject IS NULL OR p_text IS NULL OR p_html IS NULL THEN
    RETURN 'incomplete_body';
  END IF;
  IF char_length(p_subject) > 200
     OR char_length(p_text) NOT BETWEEN 20 AND 20000
     OR char_length(p_html) NOT BETWEEN 20 AND 200000
  THEN
    RETURN 'length';
  END IF;
  IF p_subject IS DISTINCT FROM v_expected_subject THEN
    RETURN 'subject';
  END IF;
  IF position(v_contract IN p_html) = 0 THEN
    RETURN 'composer_contract';
  END IF;
  IF position(v_contract IN p_text) > 0 THEN
    RETURN 'composer_contract_text';
  END IF;
  IF position('TELLOYA_OFFER_COMPOSER_CONTRACT_V1' IN p_html) > 0 THEN
    RETURN 'composer_contract_stale';
  END IF;
  IF position(p_enquiry_ref IN p_text) = 0 OR position(p_enquiry_ref IN p_html) = 0 THEN
    RETURN 'enquiry_ref';
  END IF;
  IF position(p_plan_label IN p_text) = 0 OR position(p_plan_label IN p_html) = 0 THEN
    RETURN 'plan';
  END IF;
  IF position(p_base_price IN p_text) = 0 OR position(p_base_price IN p_html) = 0 THEN
    RETURN 'base_price';
  END IF;
  IF position(p_total_price IN p_text) = 0 OR position(p_total_price IN p_html) = 0 THEN
    RETURN 'total_price';
  END IF;
  IF position(p_minutes_text IN p_text) = 0 OR position(p_minutes_text IN p_html) = 0 THEN
    RETURN 'minutes';
  END IF;
  IF position(p_guard_text IN p_text) = 0 OR position(p_guard_text IN p_html) = 0 THEN
    RETURN 'guard';
  END IF;
  IF nullif(btrim(coalesce(p_managed_text, '')), '') IS NULL THEN
    IF position('Managed Business Number' IN p_text) > 0 OR position('Managed Business Number' IN p_html) > 0 THEN
      RETURN 'managed_number';
    END IF;
  ELSIF position(p_managed_text IN p_text) = 0 OR position(p_managed_text IN p_html) = 0 THEN
    RETURN 'managed_number';
  END IF;
  IF position('Telloya — a ProfileRelaunch company' IN p_text) = 0
     OR position('Telloya — a ProfileRelaunch company' IN p_html) = 0
  THEN
    RETURN 'operator';
  END IF;
  IF position('The Telloya team' IN p_text) = 0 OR position('The Telloya team' IN p_html) = 0 THEN
    RETURN 'signoff';
  END IF;
  IF position('Telloya is operated by ProfileRelaunch Ltd.' IN p_text) = 0
     OR position('Telloya is operated by ProfileRelaunch Ltd.' IN p_html) = 0
  THEN
    RETURN 'legal';
  END IF;
  IF position('For your security, please never share passwords, verification codes or sign-in credentials.' IN p_text) = 0
     OR position('For your security, please never share passwords, verification codes or sign-in credentials.' IN p_html) = 0
  THEN
    RETURN 'security';
  END IF;
  IF position('#t=' IN p_text) > 0 OR position('#t=' IN p_html) > 0 THEN
    RETURN 'token';
  END IF;
  IF position(p_href IN p_text) = 0 OR position(p_href IN p_html) = 0 THEN
    RETURN 'href';
  END IF;
  IF (length(p_text) - length(replace(p_text, p_href, ''))) / nullif(length(p_href), 0) IS DISTINCT FROM 1 THEN
    RETURN 'href_count_text';
  END IF;
  IF (length(p_html) - length(replace(p_html, p_href, ''))) / nullif(length(p_href), 0) IS DISTINCT FROM 1 THEN
    RETURN 'href_count_html';
  END IF;
  IF position('Georgia' IN p_html) > 0 THEN
    RETURN 'layout';
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION admin_private.telloya_offer_body_reason_v1(text, text, text, text, text, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_offer_mail_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_expected_version integer,
  p_origin text,
  p_invitation_hashes text[] DEFAULT NULL,
  p_subject text DEFAULT NULL,
  p_text text DEFAULT NULL,
  p_html text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_enabled boolean := false;
  v_sub public.commercial_subscriptions;
  v_link record;
  v_email text;
  v_customer_name text;
  v_existing public.communications;
  v_tier text;
  v_minutes integer;
  v_plan_amount integer;
  v_guard integer;
  v_template_version integer;
  v_template_reason text;
  v_template_body text;
  v_plan_label text;
  v_minutes_text text;
  v_guard_text text;
  v_managed_text text := NULL;
  v_managed_charge integer := 0;
  v_managed_amount integer;
  v_managed_minutes integer;
  v_billable integer;
  v_base_price text;
  v_price text;
  v_href text;
  v_custom_notes text := '';
  v_composed jsonb;
  v_comm public.communications;
  v_onboarding public.onboarding_requests;
  v_next_generation integer;
  v_chosen_hash text;
  v_email_verified boolean := false;
  v_body_reason text;
  v_subject text;
  v_text text;
  v_html text;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_expected_version IS NULL
     OR p_origin IS NULL OR p_origin !~ '^https://[a-z0-9.-]+$'
     OR (
       p_origin !~ '^https://([a-z0-9-]+\.)*(profilerelaunch\.com|telloya\.com)$'
       AND p_origin <> 'https://localhost'
       AND p_origin !~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
     ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT control.mail_enabled INTO v_enabled FROM admin_private.telloya_offer_mail_control AS control LIMIT 1;
  IF COALESCE(v_enabled, false) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'mail_disabled');
  END IF;
  SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'offer_not_open');
  END IF;
  SELECT * INTO v_existing
  FROM public.communications
  WHERE commercial_subscription_id = p_subscription AND template_key = 'TELLOYA_OFFER' AND lifecycle IS DISTINCT FROM 'CANCELLED'
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('status', 'replay', 'communicationId', v_existing.id, 'deliveryStatus', v_existing.delivery_status);
  END IF;
  SELECT * INTO v_link FROM admin_private.telloya_linked_offer_v1(v_sub.id) AS linked;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ineligible');
  END IF;
  IF v_sub.state IS DISTINCT FROM 'OFFERED' THEN
    RETURN jsonb_build_object('status', 'offer_not_open');
  END IF;
  IF v_sub.record_version IS DISTINCT FROM p_expected_version THEN
    RETURN jsonb_build_object('status', 'stale_version', 'version', v_sub.record_version);
  END IF;
  IF v_link.demo_completed IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'demonstration_not_completed');
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.telloya_offer_amendments AS amendment
    WHERE amendment.subscription_id = v_sub.id AND amendment.status = 'REQUESTED'
  ) THEN
    RETURN jsonb_build_object('status', 'amendment_pending');
  END IF;
  IF admin_private.telloya_offer_issuance_authority_ok_v1(v_sub.customer_id, v_sub.business_id) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'authority');
  END IF;
  IF v_sub.public_ref !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT admin_private.normalize_email_v1(email), full_name INTO v_email, v_customer_name
  FROM public.customers WHERE id = v_sub.customer_id;
  IF v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF admin_private.telloya_offer_mail_test_recipient_permitted_v1(v_sub.customer_id, v_email) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'test_recipient_not_allowed');
  END IF;
  SELECT version, reason, body_text_template
  INTO v_template_version, v_template_reason, v_template_body
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_OFFER' AND status = 'APPROVED'
  ORDER BY version DESC
  LIMIT 1;
  IF v_template_version IS NULL THEN
    RETURN jsonb_build_object('status', 'template_unapproved');
  END IF;
  IF v_template_body IS DISTINCT FROM admin_private.telloya_offer_composer_contract_body_v1() THEN
    RETURN jsonb_build_object(
      'status', 'template_unapproved',
      'reason', 'composer_contract',
      'composerContract', admin_private.telloya_offer_composer_contract_id_v1()
    );
  END IF;
  SELECT chosen.tier_code, chosen.included_minutes, chosen.amount_minor
  INTO v_tier, v_minutes, v_plan_amount
  FROM (
    SELECT plan.tier_code, conditions.included_minutes, plan.amount_minor
    FROM public.plan_versions AS plan
    JOIN public.commercial_plan_conditions AS conditions
      ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
    WHERE plan.id = v_sub.plan_version_id AND plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED'
    LIMIT 1
  ) AS chosen;
  SELECT count(*)::integer INTO v_guard
  FROM admin_private.commercial_offer_guard_locations AS chosen
  WHERE chosen.subscription_id = v_sub.id;
  v_plan_label := CASE v_tier
    WHEN 'BASIC' THEN 'Basic'
    WHEN 'GROWTH' THEN 'Growth'
    WHEN 'PRO' THEN 'Pro'
    WHEN 'CUSTOM' THEN 'Custom'
    ELSE NULL
  END;
  SELECT managed.amount_minor, managed.routing_minutes
  INTO v_managed_amount, v_managed_minutes
  FROM admin_private.commercial_offer_managed_number AS managed
  WHERE managed.subscription_id = v_sub.id;
  IF FOUND THEN
    IF v_managed_amount IS DISTINCT FROM 999 OR v_managed_minutes IS DISTINCT FROM 1000 THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'managed_number');
    END IF;
    v_managed_charge := 999;
    v_managed_text := 'Managed Business Number included at ' || admin_private.telloya_gbp_v1(999)
      || ' / month with 1,000 mobile routing minutes';
  END IF;
  v_billable := admin_private.commercial_billable_amount_v1(v_sub.id);
  IF v_plan_label IS NULL OR v_plan_amount IS NULL
     OR v_sub.amount_minor IS DISTINCT FROM v_plan_amount + (999 * v_guard) + v_managed_charge
     OR (v_billable IS NOT NULL AND v_billable IS DISTINCT FROM v_sub.amount_minor)
  THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured');
  END IF;
  IF v_sub.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE'
     OR EXISTS (
       SELECT 1 FROM public.plan_versions AS plan
       WHERE plan.id = v_sub.plan_version_id
         AND plan.tax_behaviour IS DISTINCT FROM 'NOT_APPLICABLE'
     ) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'tax');
  END IF;
  IF v_sub.terms_ref IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.commercial_agreement_versions AS agreement
    WHERE agreement.product_code = 'TELLOYA'
      AND agreement.version_ref = v_sub.terms_ref
      AND agreement.status = 'APPROVED'
  ) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'agreement');
  END IF;
  SELECT coalesce(draft.custom_requirements, '') INTO v_custom_notes
  FROM public.onboarding_requests AS request
  LEFT JOIN admin_private.telloya_offer_drafts AS draft ON draft.onboarding_request_id = request.id
  WHERE request.commercial_subscription_id = v_sub.id
  ORDER BY request.created_at DESC
  LIMIT 1;
  v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text END;
  v_guard_text := CASE
    WHEN v_guard = 0 THEN 'not included'
    ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
      || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
  END;
  v_base_price := admin_private.telloya_gbp_v1(v_plan_amount);
  v_price := admin_private.telloya_gbp_v1(v_sub.amount_minor);
  v_email_verified := admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS TRUE;
  IF v_email_verified IS DISTINCT FROM true THEN
    IF p_invitation_hashes IS NULL OR cardinality(p_invitation_hashes) IS DISTINCT FROM 3
       OR EXISTS (SELECT 1 FROM unnest(p_invitation_hashes) AS hash WHERE hash !~ '^[a-f0-9]{64}$')
       OR (SELECT count(DISTINCT hash) FROM unnest(p_invitation_hashes) AS hash) IS DISTINCT FROM 3
    THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'invitation_hashes');
    END IF;
    v_href := p_origin || '/login/invite/ready';
  ELSE
    v_href := p_origin || '/portal/onboarding/offer/' || v_sub.public_ref;
  END IF;

  v_body_reason := admin_private.telloya_offer_body_reason_v1(
    v_link.enquiry_ref, v_plan_label, v_minutes_text, v_base_price, v_guard_text, v_price,
    v_href, p_subject, p_text, p_html, v_managed_text
  );
  IF v_body_reason IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', v_body_reason);
  END IF;

  IF p_subject IS NOT NULL AND p_text IS NOT NULL AND p_html IS NOT NULL THEN
    v_subject := p_subject;
    v_text := p_text;
    v_html := p_html;
  ELSE
    v_composed := admin_private.telloya_offer_compose_v1(
      v_link.enquiry_ref, v_customer_name, v_plan_label, v_minutes_text,
      v_base_price, v_guard_text, v_price, v_custom_notes, false, v_href, v_managed_text
    );
    v_subject := v_composed->>'subject';
    v_text := v_composed->>'text';
    v_html := v_composed->>'html';
  END IF;

  BEGIN
    INSERT INTO public.communications(
      case_id, customer_id, business_id, commercial_subscription_id,
      channel, communication_type, direction, recipient, subject, body_text, body_html,
      status, lifecycle, delivery_status, template_key, template_version,
      author_id, reviewer_id, reviewed_at, queued_at, sender_address, reply_to_address,
      content_version, record_version, content_locked, link_key_version
    ) VALUES (
      NULL, v_sub.customer_id, v_sub.business_id, v_sub.id,
      'EMAIL', 'TELLOYA_OFFER', 'OUTBOUND', v_email,
      v_subject, v_text, v_html,
      'PENDING', 'QUEUED', 'NONE', 'TELLOYA_OFFER', v_template_version,
      v_actor, v_actor, pg_catalog.now(), pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
      1, 1, true, 1
    ) RETURNING * INTO v_comm;
    PERFORM admin_private.enqueue_outbox_v1(
      'send-email:' || v_comm.id::text || ':v' || v_comm.content_version::text,
      'SEND_EMAIL', 'communication', v_comm.id,
      jsonb_build_object('communicationId', v_comm.id, 'contentVersion', v_comm.content_version)
    );
    PERFORM admin_private.append_delivery_event_v1(v_comm.id, 'QUEUED', 'Telloya offer email queued for the provider. Queued is not delivered.');
    PERFORM admin_private.write_record_audit_v1(
      v_actor, 'COMMUNICATION_CHANGED', 'success', v_comm.id, p_request, 'communication',
      'Queued a Telloya offer email. The provider has not accepted it.',
      jsonb_build_object(
        'operation', 'queue_telloya_offer',
        'enquiryRef', v_link.enquiry_ref,
        'composerVersion', 2,
        'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
        'templateVersion', v_template_version
      )
    );
    IF v_email_verified IS DISTINCT FROM true THEN
      SELECT * INTO v_onboarding
      FROM public.onboarding_requests AS request
      WHERE request.commercial_subscription_id = v_sub.id
        AND request.product_code = 'TELLOYA'
        AND request.state NOT IN ('CLOSED', 'DECLINED')
      ORDER BY request.created_at DESC
      LIMIT 1;
      IF v_onboarding.id IS NULL OR v_onboarding.customer_id IS DISTINCT FROM v_sub.customer_id THEN
        RAISE EXCEPTION 'telloya_offer_mail_missing_onboarding';
      END IF;
      PERFORM set_config('admin.invitation_maintenance', 'on', true);
      UPDATE admin_private.onboarding_invitations
        SET revoked_at = now()
        WHERE onboarding_request_id = v_onboarding.id
          AND consumed_at IS NULL
          AND revoked_at IS NULL;
      PERFORM set_config('admin.invitation_maintenance', 'off', true);
      SELECT coalesce(max(generation), 0) + 1 INTO v_next_generation
      FROM admin_private.onboarding_invitations
      WHERE onboarding_request_id = v_onboarding.id;
      IF v_next_generation > 3 THEN
        RAISE EXCEPTION 'telloya_offer_mail_invitation_cap';
      END IF;
      v_chosen_hash := p_invitation_hashes[v_next_generation];
      IF v_chosen_hash IS NULL THEN
        RAISE EXCEPTION 'telloya_offer_mail_invitation_hash';
      END IF;
      PERFORM set_config('admin.invitation_dispatch', 'on', true);
      INSERT INTO admin_private.onboarding_invitations(
        token_hash, onboarding_request_id, email_snapshot, expires_at, customer_id,
        send_count, generation, link_key_version, communication_id
      ) VALUES (
        v_chosen_hash, v_onboarding.id, v_email, now() + interval '7 days', v_sub.customer_id,
        1, v_next_generation, coalesce(v_comm.link_key_version, 1), v_comm.id
      );
      PERFORM set_config('admin.invitation_dispatch', 'off', true);
    END IF;
    RETURN jsonb_build_object(
      'status', 'queued',
      'communicationId', v_comm.id,
      'deliveryStatus', v_comm.delivery_status,
      'composerVersion', 2,
      'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
      'portalAccess', CASE WHEN v_email_verified THEN 'offer' ELSE 'invite' END
    );
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.communications
    WHERE commercial_subscription_id = p_subscription AND template_key = 'TELLOYA_OFFER' AND lifecycle IS DISTINCT FROM 'CANCELLED'
    ORDER BY created_at DESC LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('status', 'replay', 'communicationId', v_existing.id, 'deliveryStatus', v_existing.delivery_status);
    END IF;
    RAISE;
  END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.telloya_offer_mail_v1(text, uuid, uuid, integer, text, text[], text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_mail_v1(text, uuid, uuid, integer, text, text[], text, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.telloya_offer_preview_v1(
  p_token text,
  p_enquiry uuid,
  p_origin text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_sub public.commercial_subscriptions;
  v_link record;
  v_email text;
  v_customer_name text;
  v_tier text;
  v_minutes integer;
  v_plan_amount integer;
  v_guard integer;
  v_plan_label text;
  v_minutes_text text;
  v_guard_text text;
  v_managed_text text;
  v_managed boolean := false;
  v_base_price text;
  v_price text;
  v_href text := NULL;
  v_custom_notes text := '';
  v_composed jsonb;
  v_mail public.communications;
  v_draft admin_private.telloya_offer_drafts;
  v_req public.onboarding_requests;
  v_enquiry_ref text;
  v_origin_ok boolean := false;
  v_total_minor integer;
  v_fields jsonb;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_enquiry IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_origin_ok := p_origin IS NOT NULL
    AND nullif(btrim(p_origin), '') IS NOT NULL
    AND p_origin ~ '^https://[a-z0-9.-]+$'
    AND (
      p_origin ~ '^https://([a-z0-9-]+\.)*(profilerelaunch\.com|telloya\.com)$'
      OR p_origin = 'https://localhost'
      OR p_origin ~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app$'
    );

  SELECT public_ref INTO v_enquiry_ref FROM public.enquiries WHERE id = p_enquiry;

  SELECT sub.* INTO v_sub
  FROM public.onboarding_requests AS request
  JOIN public.commercial_subscriptions AS sub ON sub.id = request.commercial_subscription_id
  WHERE request.enquiry_id = p_enquiry AND request.state NOT IN ('DECLINED', 'CLOSED')
  ORDER BY request.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_link FROM admin_private.telloya_linked_offer_v1(v_sub.id) AS linked;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'ineligible');
    END IF;
    v_enquiry_ref := v_link.enquiry_ref;
    SELECT admin_private.normalize_email_v1(email), full_name INTO v_email, v_customer_name
    FROM public.customers WHERE id = v_sub.customer_id;
    SELECT chosen.tier_code, chosen.included_minutes, chosen.amount_minor
    INTO v_tier, v_minutes, v_plan_amount
    FROM (
      SELECT plan.tier_code, conditions.included_minutes, plan.amount_minor
      FROM public.plan_versions AS plan
      JOIN public.commercial_plan_conditions AS conditions
        ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
      WHERE plan.id = v_sub.plan_version_id
      LIMIT 1
    ) AS chosen;
    SELECT count(*)::integer INTO v_guard
    FROM admin_private.commercial_offer_guard_locations AS chosen
    WHERE chosen.subscription_id = v_sub.id;
    SELECT coalesce(draft.custom_requirements, '') INTO v_custom_notes
    FROM public.onboarding_requests AS request
    LEFT JOIN admin_private.telloya_offer_drafts AS draft ON draft.onboarding_request_id = request.id
    WHERE request.commercial_subscription_id = v_sub.id
    ORDER BY request.created_at DESC LIMIT 1;
    IF v_origin_ok THEN
      IF admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS TRUE THEN
        v_href := p_origin || '/portal/onboarding/offer/' || v_sub.public_ref;
      ELSE
        v_href := p_origin || '/login/invite/ready';
      END IF;
    END IF;
    SELECT * INTO v_mail
    FROM public.communications
    WHERE commercial_subscription_id = v_sub.id AND template_key = 'TELLOYA_OFFER' AND lifecycle IS DISTINCT FROM 'CANCELLED'
    ORDER BY created_at DESC LIMIT 1;

    v_plan_label := CASE v_tier
      WHEN 'BASIC' THEN 'Basic'
      WHEN 'GROWTH' THEN 'Growth'
      WHEN 'PRO' THEN 'Pro'
      WHEN 'CUSTOM' THEN 'Custom'
      ELSE coalesce(v_tier, 'Plan')
    END;
    v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text || ' AI receptionist minutes' END;
    v_guard_text := CASE
      WHEN coalesce(v_guard, 0) = 0 THEN 'not included'
      ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
        || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
    END;
    SELECT EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = v_sub.id
    ) INTO v_managed;
    IF v_managed THEN
      v_managed_text := 'Managed Business Number included at ' || admin_private.telloya_gbp_v1(999)
        || ' / month with 1,000 mobile routing minutes';
    ELSE
      v_managed_text := NULL;
    END IF;
    v_base_price := admin_private.telloya_gbp_v1(coalesce(v_plan_amount, 0));
    v_price := admin_private.telloya_gbp_v1(v_sub.amount_minor);
    IF v_plan_amount IS NULL
       OR v_sub.amount_minor IS DISTINCT FROM v_plan_amount + (999 * v_guard)
          + (CASE WHEN v_managed_text IS NOT NULL THEN 999 ELSE 0 END)
    THEN
      RETURN jsonb_build_object('status', 'terms_unconfigured');
    END IF;
    v_composed := admin_private.telloya_offer_compose_v1(
      coalesce(v_enquiry_ref, 'TY-00-000000'),
      v_customer_name, v_plan_label, v_minutes_text, v_base_price, v_guard_text, v_price,
      v_custom_notes, false, v_href, v_managed_text
    );
    v_fields := jsonb_build_object(
      'enquiryRef', coalesce(v_enquiry_ref, 'TY-00-000000'),
      'customerName', v_customer_name,
      'planLabel', v_plan_label,
      'minutesText', v_minutes_text,
      'basePrice', v_base_price,
      'guardText', v_guard_text,
      'managedNumberText', v_managed_text,
      'totalPrice', v_price,
      'customNotes', v_custom_notes,
      'draftEstimate', false,
      'reviewHref', v_href
    );
    RETURN jsonb_build_object(
      'status', 'ready',
      'previewOnly', true,
      'previewMode', 'approved_offer',
      'sendable', false,
      'subject', v_composed->>'subject',
      'text', v_composed->>'text',
      'html', v_composed->>'html',
      'recipient', v_email,
      'composerVersion', 2,
      'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
      'composeFields', v_fields,
      'queued', v_mail.id IS NOT NULL,
      'deliveryStatus', v_mail.delivery_status,
      'lifecycle', v_mail.lifecycle
    );
  END IF;

  SELECT * INTO v_req FROM public.onboarding_requests
  WHERE enquiry_id = p_enquiry AND product_code = 'TELLOYA' AND state NOT IN ('DECLINED', 'CLOSED')
  ORDER BY created_at DESC LIMIT 1;
  IF v_req.id IS NULL THEN
    RETURN jsonb_build_object('status', 'no_offer');
  END IF;
  SELECT * INTO v_draft FROM admin_private.telloya_offer_drafts WHERE onboarding_request_id = v_req.id;
  IF v_draft.onboarding_request_id IS NULL OR v_draft.plan_tier IS NULL THEN
    RETURN jsonb_build_object('status', 'draft_required');
  END IF;

  IF v_draft.plan_tier = 'basic' THEN
    v_tier := 'BASIC';
    v_plan_amount := 4900;
    v_minutes := 120;
  ELSIF v_draft.plan_tier = 'growth' THEN
    v_tier := 'GROWTH';
    v_plan_amount := 7900;
    v_minutes := 300;
  ELSIF v_draft.plan_tier = 'pro' THEN
    v_tier := 'PRO';
    v_plan_amount := 12000;
    v_minutes := 500;
  ELSIF v_draft.plan_tier = 'custom' THEN
    IF v_draft.custom_amount_minor IS NULL OR v_draft.custom_amount_minor <= 0 THEN
      RETURN jsonb_build_object('status', 'invalid', 'reason', 'custom_incomplete');
    END IF;
    v_tier := 'CUSTOM';
    v_plan_amount := v_draft.custom_amount_minor;
    v_minutes := v_draft.custom_included_minutes;
  ELSE
    RETURN jsonb_build_object('status', 'draft_required');
  END IF;

  IF cardinality(v_draft.guard_location_ids) > 0 THEN
    v_guard := cardinality(v_draft.guard_location_ids);
  ELSE
    v_guard := coalesce(v_draft.proposed_guard_quantity, 0);
  END IF;
  v_custom_notes := coalesce(v_draft.custom_requirements, '');
  SELECT admin_private.normalize_email_v1(email), full_name INTO v_email, v_customer_name
  FROM public.customers WHERE id = v_req.customer_id;

  v_plan_label := CASE v_tier
    WHEN 'BASIC' THEN 'Basic'
    WHEN 'GROWTH' THEN 'Growth'
    WHEN 'PRO' THEN 'Pro'
    WHEN 'CUSTOM' THEN 'Custom'
    ELSE coalesce(v_tier, 'Plan')
  END;
  v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text || ' AI receptionist minutes' END;
  v_guard_text := CASE
    WHEN coalesce(v_guard, 0) = 0 THEN 'not included'
    ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
      || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
  END;
  v_managed := coalesce(v_draft.proposed_managed_business_number, false);
  IF v_managed THEN
    v_managed_text := 'Managed Business Number included at ' || admin_private.telloya_gbp_v1(999)
      || ' / month with 1,000 mobile routing minutes';
  ELSE
    v_managed_text := NULL;
  END IF;
  v_total_minor := coalesce(v_plan_amount, 0) + 999 * coalesce(v_guard, 0)
    + CASE WHEN v_managed THEN 999 ELSE 0 END;
  v_base_price := admin_private.telloya_gbp_v1(coalesce(v_plan_amount, 0));
  v_price := admin_private.telloya_gbp_v1(v_total_minor);
  v_composed := admin_private.telloya_offer_compose_v1(
    coalesce(v_enquiry_ref, 'TY-00-000000'),
    v_customer_name, v_plan_label, v_minutes_text, v_base_price, v_guard_text, v_price,
    v_custom_notes, true, NULL, v_managed_text
  );
  v_fields := jsonb_build_object(
    'enquiryRef', coalesce(v_enquiry_ref, 'TY-00-000000'),
    'customerName', v_customer_name,
    'planLabel', v_plan_label,
    'minutesText', v_minutes_text,
    'basePrice', v_base_price,
    'guardText', v_guard_text,
    'managedNumberText', v_managed_text,
    'totalPrice', v_price,
    'customNotes', v_custom_notes,
    'draftEstimate', true,
    'reviewHref', NULL
  );
  RETURN jsonb_build_object(
    'status', 'ready',
    'previewOnly', true,
    'previewMode', 'draft_estimate',
    'sendable', false,
    'subject', v_composed->>'subject',
    'text', v_composed->>'text',
    'html', v_composed->>'html',
    'recipient', v_email,
    'composerVersion', 2,
    'composerContract', admin_private.telloya_offer_composer_contract_id_v1(),
    'composeFields', v_fields,
    'queued', false
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.telloya_offer_preview_v1(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_preview_v1(text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.telloya_offer_compose_context_v1(
  p_token text,
  p_subscription uuid,
  p_origin text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_sub public.commercial_subscriptions;
  v_link record;
  v_customer_name text;
  v_tier text;
  v_minutes integer;
  v_plan_amount integer;
  v_guard integer;
  v_plan_label text;
  v_minutes_text text;
  v_guard_text text;
  v_managed_text text;
  v_base_price text;
  v_price text;
  v_href text;
  v_custom_notes text := '';
  v_email_verified boolean := false;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL OR p_origin IS NULL OR p_origin !~ '^https://[a-z0-9.-]+$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF NOT FOUND OR v_sub.state IS DISTINCT FROM 'OFFERED' THEN
    RETURN jsonb_build_object('status', 'offer_not_open');
  END IF;
  SELECT * INTO v_link FROM admin_private.telloya_linked_offer_v1(v_sub.id) AS linked;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ineligible');
  END IF;
  SELECT full_name INTO v_customer_name FROM public.customers WHERE id = v_sub.customer_id;
  SELECT chosen.tier_code, chosen.included_minutes, chosen.amount_minor
  INTO v_tier, v_minutes, v_plan_amount
  FROM (
    SELECT plan.tier_code, conditions.included_minutes, plan.amount_minor
    FROM public.plan_versions AS plan
    JOIN public.commercial_plan_conditions AS conditions
      ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
    WHERE plan.id = v_sub.plan_version_id AND plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED'
    LIMIT 1
  ) AS chosen;
  SELECT count(*)::integer INTO v_guard
  FROM admin_private.commercial_offer_guard_locations AS chosen
  WHERE chosen.subscription_id = v_sub.id;
  v_plan_label := CASE v_tier
    WHEN 'BASIC' THEN 'Basic'
    WHEN 'GROWTH' THEN 'Growth'
    WHEN 'PRO' THEN 'Pro'
    WHEN 'CUSTOM' THEN 'Custom'
    ELSE NULL
  END;
  IF v_plan_label IS NULL OR v_plan_amount IS NULL THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured');
  END IF;
  SELECT coalesce(draft.custom_requirements, '') INTO v_custom_notes
  FROM public.onboarding_requests AS request
  LEFT JOIN admin_private.telloya_offer_drafts AS draft ON draft.onboarding_request_id = request.id
  WHERE request.commercial_subscription_id = v_sub.id
  ORDER BY request.created_at DESC
  LIMIT 1;
  v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text || ' AI receptionist minutes' END;
  v_guard_text := CASE
    WHEN v_guard = 0 THEN 'not included'
    ELSE v_guard::text || CASE WHEN v_guard = 1 THEN ' location' ELSE ' locations' END
      || ' at ' || admin_private.telloya_gbp_v1(999) || ' each (' || admin_private.telloya_gbp_v1(999 * v_guard) || ')'
  END;
  IF EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = v_sub.id
  ) THEN
    v_managed_text := 'Managed Business Number included at ' || admin_private.telloya_gbp_v1(999)
      || ' / month with 1,000 mobile routing minutes';
  ELSE
    v_managed_text := NULL;
  END IF;
  v_base_price := admin_private.telloya_gbp_v1(v_plan_amount);
  v_price := admin_private.telloya_gbp_v1(v_sub.amount_minor);
  IF v_sub.amount_minor IS DISTINCT FROM v_plan_amount + (999 * v_guard)
        + (CASE WHEN v_managed_text IS NOT NULL THEN 999 ELSE 0 END)
     OR (
       admin_private.commercial_billable_amount_v1(v_sub.id) IS NOT NULL
       AND v_sub.amount_minor IS DISTINCT FROM admin_private.commercial_billable_amount_v1(v_sub.id)
     )
  THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured');
  END IF;
  v_email_verified := admin_private.contact_verified_v1(v_sub.customer_id, 'email') IS TRUE;
  IF v_email_verified THEN
    v_href := p_origin || '/portal/onboarding/offer/' || v_sub.public_ref;
  ELSE
    v_href := p_origin || '/login/invite/ready';
  END IF;
  RETURN jsonb_build_object(
    'status', 'ready',
    'enquiryRef', v_link.enquiry_ref,
    'customerName', v_customer_name,
    'planLabel', v_plan_label,
    'minutesText', v_minutes_text,
    'basePrice', v_base_price,
    'guardText', v_guard_text,
    'managedNumberText', v_managed_text,
    'totalPrice', v_price,
    'customNotes', v_custom_notes,
    'draftEstimate', false,
    'reviewHref', v_href,
    'portalAccess', CASE WHEN v_email_verified THEN 'offer' ELSE 'invite' END,
    'composerVersion', 2,
    'composerContract', admin_private.telloya_offer_composer_contract_id_v1()
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.telloya_offer_compose_context_v1(text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_compose_context_v1(text, uuid, text)
  TO service_role;

DROP FUNCTION IF EXISTS public.telloya_offer_mail_readiness_v1(text, uuid);
CREATE FUNCTION public.telloya_offer_mail_readiness_v1(
  p_token text,
  p_customer uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_enabled boolean := false;
  v_template_ok boolean := false;
  v_recipient_ok boolean := false;
  v_email text;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    SELECT coalesce(control.mail_enabled, false) INTO v_enabled
    FROM admin_private.telloya_offer_mail_control AS control
    LIMIT 1;
    v_enabled := coalesce(v_enabled, false);
    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT template.body_text_template
        FROM admin_private.communication_templates AS template
        WHERE template.template_key = 'TELLOYA_OFFER'
          AND template.status = 'APPROVED'
        ORDER BY template.version DESC
        LIMIT 1
      ) AS latest
      WHERE latest.body_text_template = admin_private.telloya_offer_composer_contract_body_v1()
    ) INTO v_template_ok;
    v_template_ok := coalesce(v_template_ok, false);
    IF p_customer IS NOT NULL THEN
      SELECT admin_private.normalize_email_v1(customer.email) INTO v_email
      FROM public.customers AS customer
      WHERE customer.id = p_customer;
      IF v_email IS NULL THEN
        RETURN jsonb_build_object(
          'status', 'unavailable',
          'mailEnabled', v_enabled,
          'templateApproved', v_template_ok,
          'recipientAuthorised', false
        );
      END IF;
      v_recipient_ok := admin_private.telloya_offer_mail_test_recipient_permitted_v1(p_customer, v_email) IS TRUE;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'status', 'unavailable',
      'mailEnabled', false,
      'templateApproved', false,
      'recipientAuthorised', false
    );
  END;
  RETURN jsonb_build_object(
    'status', 'success',
    'mailEnabled', v_enabled,
    'templateApproved', v_template_ok,
    'recipientAuthorised', v_recipient_ok
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.telloya_offer_mail_readiness_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_mail_readiness_v1(text, uuid)
  TO service_role;

COMMIT;
