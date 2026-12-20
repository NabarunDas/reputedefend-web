BEGIN;
-- Forward migration: customer onboarding eligibility reuses
-- admin_private.commercial_offer_classify_v1 so Managed Business Number
-- amounts are not rejected by the legacy plan-only / base-plus-Guard check.
-- Also includes Managed Business Number in offer services, stops treating
-- an administrator free-text note that mentions Managed Business Number as a
-- composed add-on row, binds invitation continue to the redeemed request,
-- and accepts both the old and corrected Managed Business Number email
-- wording in body_reason. Source-only until applied to DEV.
-- Apply this SQL before deploying the Customer application that calls
-- public.customer_portal_invitation_offer_ref_v1. Application-first is safe
-- for invitation continue (it fails closed to /portal) but email queueing
-- that still stores the old wording needs this body_reason change before a
-- later resend or validation of those rows. Do not apply to Production in
-- this change. Do not edit or replay 20261103120000, 20261202200000,
-- 20261218230000, or 20261220190000. Does not change catalogue prices,
-- Stripe, telephony, DEV offer rows, or approved agreements.

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_managed_display_v1(p_managed_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN nullif(btrim(coalesce(p_managed_text, '')), '') IS NULL THEN NULL
    WHEN p_managed_text LIKE 'Managed Business Number included at %'
      THEN 'Included at ' || substr(p_managed_text, char_length('Managed Business Number included at ') + 1)
    ELSE p_managed_text
  END
$$;
REVOKE ALL ON FUNCTION admin_private.telloya_offer_managed_display_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_offer_services_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(named.service ORDER BY named.sort_order), '[]'::jsonb)
  FROM (
    SELECT
      CASE item.component_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Relaunch Guard' END AS service,
      CASE item.component_code WHEN 'TELLOYA' THEN 0 ELSE 1 END AS sort_order
    FROM public.commercial_subscription_items AS item
    WHERE item.subscription_id = p_subscription
    UNION ALL
    SELECT 'Managed Business Number', 2
    WHERE EXISTS (
      SELECT 1
      FROM admin_private.commercial_offer_managed_number AS managed
      WHERE managed.subscription_id = p_subscription
    )
  ) AS named;
$$;
REVOKE ALL ON FUNCTION admin_private.commercial_offer_services_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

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

CREATE OR REPLACE FUNCTION admin_private.telloya_offer_body_reason_v1(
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
  v_managed_display text;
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
  v_managed_display := admin_private.telloya_offer_managed_display_v1(p_managed_text);
  IF v_managed_display IS NULL THEN
    IF position(E'\nManaged Business Number: ' IN p_text) > 0
       OR position('>Managed Business Number</td>' IN p_html) > 0 THEN
      RETURN 'managed_number';
    END IF;
  ELSIF (position(v_managed_display IN p_text) = 0 AND position(p_managed_text IN p_text) = 0)
     OR (position(v_managed_display IN p_html) = 0 AND position(p_managed_text IN p_html) = 0)
  THEN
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

CREATE OR REPLACE FUNCTION admin_private.customer_portal_onboarding_status_v1(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  req record;
  membership text;
  email_verified boolean;
  location_count integer;
  mark_ready boolean;
  subscription_state text;
  payment_recorded boolean;
  checkout_started boolean;
  provision_state text;
  provision_ready boolean;
  projected jsonb;
  business_name text;
  location_names jsonb;
  offer_ref text;
  offer_state text;
  classified jsonb;
  items jsonb := '[]'::jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF customer IS NULL THEN
    RETURN NULL;
  END IF;

  FOR req IN
    SELECT id, product_code, state, business_id, commercial_subscription_id, created_at, updated_at
    FROM public.onboarding_requests
    WHERE customer_id = customer
      AND product_code IN ('TELLOYA', 'COMPLETE')
    ORDER BY created_at ASC, id ASC
  LOOP
    membership := NULL;
    location_count := 0;
    mark_ready := false;
    subscription_state := NULL;
    payment_recorded := false;
    checkout_started := false;
    provision_state := NULL;
    provision_ready := false;
    business_name := NULL;
    location_names := NULL;
    offer_ref := NULL;
    offer_state := NULL;

    IF req.business_id IS NOT NULL THEN
      SELECT status INTO membership
      FROM public.business_memberships
      WHERE customer_id = customer
        AND business_id = req.business_id;
    END IF;

    email_verified := admin_private.contact_verified_v1(customer, 'email');

    IF membership = 'verified' THEN
      SELECT count(*)::integer INTO location_count
      FROM admin_private.onboarding_request_locations
      WHERE onboarding_request_id = req.id;

      mark_ready := EXISTS (
        SELECT 1
        FROM admin_private.onboarding_request_events AS ready
        WHERE ready.onboarding_request_id = req.id
          AND ready.operation = 'mark_ready'
          AND NOT EXISTS (
            SELECT 1
            FROM admin_private.onboarding_request_events AS later
            WHERE later.onboarding_request_id = req.id
              AND later.id > ready.id
              AND later.operation IN ('match_customer', 'match_business', 'select_locations', 'decline')
          )
      );

      IF req.commercial_subscription_id IS NOT NULL THEN
        SELECT state INTO subscription_state
        FROM public.commercial_subscriptions
        WHERE id = req.commercial_subscription_id
          AND customer_id = customer
          AND business_id = req.business_id;
        IF subscription_state IS NOT NULL THEN
          payment_recorded := EXISTS (
            SELECT 1
            FROM public.commercial_payment_evidence AS evidence
            WHERE evidence.subscription_id = req.commercial_subscription_id
          );
          checkout_started := EXISTS (
            SELECT 1
            FROM public.commercial_checkout_preparations AS preparation
            WHERE preparation.subscription_id = req.commercial_subscription_id
              AND preparation.customer_id = customer
              AND preparation.business_id = req.business_id
              AND preparation.checkout_session_id IS NOT NULL
          );
        END IF;
      END IF;

      IF subscription_state IS NOT NULL THEN
        WITH selected AS (
          SELECT location_id
          FROM admin_private.onboarding_request_locations
          WHERE onboarding_request_id = req.id
        ),
        matched AS (
          SELECT
            selected.location_id,
            provision.state,
            provision.updated_at,
            (
              entitlement.state = 'ELIGIBLE'
              AND provision.state = 'LIVE'
              AND provision.live_at IS NOT NULL
              AND provision.profile_ready_at IS NOT NULL
              AND provision.agent_configured_at IS NOT NULL
              AND provision.number_allocated_at IS NOT NULL
              AND provision.forwarding_instructed_at IS NOT NULL
              AND provision.customer_confirmed_at IS NOT NULL
              AND provision.provider_binding_ref IS NOT NULL
              AND btrim(provision.provider_binding_ref) <> ''
              AND provision.provider_test_outcome = 'PASSED'
              AND provision.provider_test_call_ref IS NOT NULL
              AND btrim(provision.provider_test_call_ref) <> ''
              AND provision.agent_test_passed_at IS NOT NULL
            ) AS location_ready
          FROM selected
          JOIN public.product_entitlements AS entitlement
            ON entitlement.location_id = selected.location_id
           AND entitlement.business_id = req.business_id
           AND entitlement.commercial_subscription_id = req.commercial_subscription_id
           AND entitlement.component_code = 'TELLOYA'
           AND entitlement.state IN ('PENDING', 'ELIGIBLE')
          JOIN public.service_provisions AS provision
            ON provision.entitlement_id = entitlement.id
           AND provision.business_id = entitlement.business_id
           AND provision.location_id = entitlement.location_id
          JOIN public.commercial_subscriptions AS subscription
            ON subscription.id = req.commercial_subscription_id
           AND subscription.id = entitlement.commercial_subscription_id
           AND subscription.customer_id = customer
           AND subscription.business_id = req.business_id
        )
        SELECT
          CASE
            WHEN (SELECT count(*) FROM selected) = 0 THEN NULL
            WHEN (SELECT count(*) FROM matched) = 0 THEN NULL
            WHEN (SELECT count(*) FROM matched) < (SELECT count(*) FROM selected) THEN 'NOT_STARTED'
            ELSE (
              SELECT matched.state
              FROM matched
              ORDER BY
                CASE
                  WHEN matched.state = 'LIVE' THEN 0
                  WHEN matched.state = 'ENDED' THEN 2
                  ELSE 1
                END,
                matched.updated_at DESC
              LIMIT 1
            )
          END,
          (
            (SELECT count(*) FROM selected) > 0
            AND (SELECT count(*) FROM matched WHERE matched.location_ready) = (SELECT count(*) FROM selected)
          )
        INTO provision_state, provision_ready;
      END IF;

      SELECT display_name INTO business_name
      FROM public.businesses
      WHERE id = req.business_id;

      SELECT coalesce(jsonb_agg(picked.location_name ORDER BY picked.location_name, picked.id), '[]'::jsonb)
      INTO location_names
      FROM (
        SELECT location.id, location.location_name
        FROM admin_private.onboarding_request_locations AS selected
        JOIN public.locations AS location
          ON location.id = selected.location_id
         AND location.business_id = req.business_id
        WHERE selected.onboarding_request_id = req.id
          AND location.location_name IS NOT NULL
          AND btrim(location.location_name) <> ''
      ) AS picked;
    END IF;

    projected := admin_private.customer_portal_onboarding_projection_v1(
      req.state,
      membership,
      email_verified,
      location_count,
      mark_ready,
      subscription_state,
      payment_recorded,
      checkout_started,
      provision_state,
      coalesce(provision_ready, false)
    );

    IF membership = 'verified' AND req.commercial_subscription_id IS NOT NULL AND subscription_state = 'OFFERED' THEN
      classified := admin_private.commercial_offer_classify_v1(customer, req.commercial_subscription_id);
      IF classified->>'kind' = 'eligible'
         AND classified->>'productCode' IS NOT DISTINCT FROM req.product_code
         AND classified->>'offerRef' ~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$'
      THEN
        offer_ref := classified->>'offerRef';
        offer_state := 'eligible';
        projected := jsonb_set(projected, '{stage}', '"awaiting_customer"'::jsonb);
        projected := jsonb_set(projected, '{statusLabel}', '"Your offer is ready"'::jsonb);
        projected := jsonb_set(projected, '{customerActionRequired}', 'true'::jsonb);
        projected := jsonb_set(projected, '{waitingFor}', '"you"'::jsonb);
        projected := jsonb_set(projected, '{nextStep}', '"Review the offer. Accepting it is a separate step. It does not take a payment or start the service."'::jsonb);
      END IF;
    ELSIF membership = 'verified' AND subscription_state = 'ACCEPTED' AND projected ->> 'statusLabel' = 'Acceptance recorded' THEN
      SELECT subscription.public_ref INTO offer_ref
      FROM public.commercial_subscriptions AS subscription
      WHERE subscription.id = req.commercial_subscription_id
        AND subscription.customer_id = customer
        AND subscription.business_id = req.business_id
        AND EXISTS (
          SELECT 1 FROM public.commercial_offer_acceptances AS acceptance
          WHERE acceptance.subscription_id = subscription.id
            AND acceptance.customer_id = customer
        );
      IF offer_ref IS NOT NULL THEN
        offer_state := 'accepted';
        projected := jsonb_set(projected, '{statusLabel}', '"Offer accepted"'::jsonb);
        projected := jsonb_set(projected, '{nextStep}', '"Your offer is accepted. Payment and service setup follow separately. Nothing has been paid and the service has not started."'::jsonb);
        projected := jsonb_set(projected, '{completed}', (
          SELECT coalesce(jsonb_agg(to_jsonb(CASE WHEN item = 'Acceptance recorded' THEN 'Offer accepted' ELSE item END) ORDER BY ord), '[]'::jsonb)
          FROM jsonb_array_elements_text(projected -> 'completed') WITH ORDINALITY AS done(item, ord)
        ));
      END IF;
    ELSIF membership = 'verified'
      AND req.commercial_subscription_id IS NOT NULL
      AND subscription_state IN ('ACCEPTED', 'PAYMENT_PENDING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END')
    THEN
      SELECT subscription.public_ref INTO offer_ref
      FROM public.commercial_subscriptions AS subscription
      WHERE subscription.id = req.commercial_subscription_id
        AND subscription.customer_id = customer
        AND subscription.business_id = req.business_id
        AND EXISTS (
          SELECT 1 FROM public.commercial_offer_acceptances AS acceptance
          WHERE acceptance.subscription_id = subscription.id
            AND acceptance.customer_id = customer
        );
      IF offer_ref IS NOT NULL THEN
        offer_state := 'accepted';
      END IF;
    END IF;

    items := items || jsonb_build_array(jsonb_build_object(
      'product', CASE req.product_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Complete' END,
      'stage', projected ->> 'stage',
      'statusLabel', projected ->> 'statusLabel',
      'waitingFor', projected ->> 'waitingFor',
      'customerActionRequired', projected -> 'customerActionRequired',
      'businessName', CASE WHEN coalesce((projected ->> 'revealBusiness')::boolean, false) THEN business_name ELSE NULL END,
      'locations', CASE WHEN coalesce((projected ->> 'revealBusiness')::boolean, false) THEN coalesce(location_names, '[]'::jsonb) ELSE NULL END,
      'completed', projected -> 'completed',
      'nextStep', projected ->> 'nextStep',
      'receivedAt', req.created_at,
      'updatedAt', req.updated_at,
      'offerRef', offer_ref,
      'offerState', offer_state
    ));
  END LOOP;

  RETURN jsonb_build_object('requests', items);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_onboarding_status_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_invitation_offer_ref_v1(
  p_token_hash text,
  p_invitation_hash text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess admin_private.customer_portal_sessions;
  invitation admin_private.onboarding_invitations;
  req public.onboarding_requests;
  classified jsonb;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$'
     OR p_invitation_hash IS NULL OR p_invitation_hash !~ '^[a-f0-9]{64}$'
  THEN
    RETURN NULL;
  END IF;
  SELECT * INTO sess
  FROM admin_private.customer_portal_sessions
  WHERE token_hash = p_token_hash
    AND revoked_at IS NULL
    AND expires_at > now()
    AND last_activity_at IS NOT NULL
    AND last_activity_at + interval '30 minutes' > now();
  IF sess.token_hash IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO invitation
  FROM admin_private.onboarding_invitations
  WHERE token_hash = p_invitation_hash
    AND customer_id = sess.customer_id
    AND consumed_at IS NOT NULL
    AND revoked_at IS NULL;
  IF invitation.token_hash IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO req
  FROM public.onboarding_requests
  WHERE id = invitation.onboarding_request_id
    AND customer_id = sess.customer_id;
  IF req.id IS NULL OR req.commercial_subscription_id IS NULL THEN
    RETURN NULL;
  END IF;
  classified := admin_private.commercial_offer_classify_v1(sess.customer_id, req.commercial_subscription_id);
  IF classified->>'kind' IS DISTINCT FROM 'eligible'
     OR classified->>'offerRef' IS NULL
     OR classified->>'offerRef' !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$'
  THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('offerRef', classified->>'offerRef');
END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_invitation_offer_ref_v1(text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.customer_portal_invitation_offer_ref_v1(
  p_token_hash text,
  p_invitation_hash text
) RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_invitation_offer_ref_v1(p_token_hash, p_invitation_hash);
$$;

COMMENT ON FUNCTION public.customer_portal_invitation_offer_ref_v1(text, text) IS
  'Read-only. Returns the eligible public offer reference bound to a redeemed invitation for the current portal session. Does not accept an offer, collect money, or activate a service.';

REVOKE ALL ON FUNCTION public.customer_portal_invitation_offer_ref_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_invitation_offer_ref_v1(text, text) TO service_role;

COMMIT;
