BEGIN;
-- Forward migration: correct Telloya billing-period labels across months
-- and years, and stop Managed Business Number usage reads from presenting
-- fabricated routing totals while the service is still in setup, and keep
-- approved callback windows from contradicting operational receptionist copy. Source-only
-- until applied. Does not rewrite confirmed preference snapshots, allocate a
-- telephone number, dispatch mail, or activate a receptionist.
-- Do not edit or replay 20261201220000 or 20261218230000.

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_period_label_v1(
  p_start timestamptz,
  p_end timestamptz
)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_start IS NULL OR p_end IS NULL THEN NULL
    ELSE (
      WITH bounds AS (
        SELECT
          (p_start AT TIME ZONE 'Europe/London')::date AS start_day,
          (p_end AT TIME ZONE 'Europe/London')::date AS end_day
      )
      SELECT CASE
        WHEN start_day = end_day THEN to_char(start_day, 'FMDD Mon YYYY')
        WHEN date_trunc('month', start_day) = date_trunc('month', end_day) THEN
          to_char(start_day, 'FMDD') || chr(8211) || to_char(end_day, 'FMDD Mon YYYY')
        WHEN extract(year FROM start_day) = extract(year FROM end_day) THEN
          to_char(start_day, 'FMDD Mon') || chr(8211) || to_char(end_day, 'FMDD Mon YYYY')
        ELSE
          to_char(start_day, 'FMDD Mon YYYY') || chr(8211) || to_char(end_day, 'FMDD Mon YYYY')
      END
      FROM bounds
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.customer_portal_telloya_usage_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  sess jsonb;
  customer uuid;
  selected record;
  managed admin_private.commercial_offer_managed_number;
  setup admin_private.telloya_managed_number_setup;
  used integer;
  extra jsonb;
  notes jsonb;
  status_label text;
  display_number text;
  masked text;
  period_end text;
  metric_state text;
BEGIN
  result := admin_private.customer_portal_telloya_usage_v1(
    p_token_hash, p_location_selector, p_environment
  );
  IF result IS NULL OR result ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN result;
  END IF;
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN result;
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN result;
  END;
  SELECT * INTO selected
  FROM admin_private.customer_portal_telloya_resolve_location_v1(customer, p_location_selector);
  IF selected.subscription_id IS NULL THEN
    RETURN result;
  END IF;
  result := jsonb_set(
    jsonb_set(
      jsonb_set(
        result,
        '{usage,periodLabel}',
        to_jsonb(coalesce(
          admin_private.customer_portal_telloya_period_label_v1(selected.period_start, selected.period_end),
          result -> 'usage' ->> 'periodLabel',
          'Not started'
        ))
      ),
      '{usage,periodStart}',
      to_jsonb(selected.period_start)
    ),
    '{usage,periodEnd}',
    to_jsonb(selected.period_end)
  );
  SELECT * INTO managed FROM admin_private.commercial_offer_managed_number WHERE subscription_id = selected.subscription_id;
  IF managed.subscription_id IS NULL THEN
    RETURN result;
  END IF;
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = selected.subscription_id;
  metric_state := result -> 'usage' ->> 'metricState';
  used := CASE
    WHEN metric_state = 'pending' THEN NULL
    WHEN selected.period_start IS NULL OR selected.period_end IS NULL THEN NULL
    ELSE admin_private.telloya_managed_routing_used_minutes_v1(selected.subscription_id, selected.period_start, selected.period_end)
  END;
  status_label := CASE
    WHEN setup.destination_verified
      AND EXISTS (
        SELECT 1 FROM admin_private.telloya_location_operational_releases release
        WHERE release.subscription_id = selected.subscription_id
          AND release.revoked_at IS NULL
      ) THEN 'connected'
    WHEN setup.configuration_status = 'configured' THEN 'configured'
    ELSE 'pending'
  END;
  display_number := CASE
    WHEN setup.assigned_number_e164 IS NULL THEN NULL
    WHEN setup.assigned_number_e164 LIKE '+44%' THEN '0' || substr(setup.assigned_number_e164, 4)
    ELSE setup.assigned_number_e164
  END;
  masked := CASE
    WHEN setup.destination_mobile_e164 IS NULL THEN NULL
    ELSE regexp_replace(setup.destination_mobile_e164, '[0-9](?=[0-9]{4})', '*', 'g')
  END;
  period_end := CASE
    WHEN selected.period_end IS NULL THEN NULL
    ELSE to_char(selected.period_end AT TIME ZONE 'Europe/London', 'DD Mon YYYY')
  END;
  extra := jsonb_build_object(
    'connectionMethod', 'managed_business_number',
    'managedNumberDisplay', display_number,
    'managedNumberStatus', status_label,
    'routingIncludedMinutes', managed.routing_minutes,
    'routingUsedMinutes', used,
    'routingRemainingMinutes', CASE
      WHEN used IS NULL THEN NULL
      ELSE greatest(managed.routing_minutes - used, 0)
    END,
    'routingPeriodEnd', period_end,
    'destinationMobileMasked', masked
  );
  notes := coalesce(result -> 'usage' -> 'notes', '[]'::jsonb);
  IF metric_state IS DISTINCT FROM 'pending' AND used IS NOT NULL AND used >= managed.routing_minutes THEN
    notes := notes || jsonb_build_array(
      'Your included mobile routing minutes have been used. Calls to your business number are now going directly to your Telloya AI receptionist, subject to your remaining AI allowance.'
    );
  ELSIF metric_state IS DISTINCT FROM 'pending' AND used IS NOT NULL AND used >= 800 THEN
    notes := notes || jsonb_build_array(
      'You have used 80% of this period''s included mobile routing minutes. Remaining inbound calls can still ring your registered mobile until the allowance is used.'
    );
  END IF;
  RETURN jsonb_set(
    jsonb_set(result, '{usage}', coalesce(result -> 'usage', '{}'::jsonb) || extra),
    '{usage,notes}',
    notes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_telloya_usage_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_usage_v1(text, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.map_confirmed_location_preferences_v1(
  p_answers jsonb,
  p_overrides jsonb,
  p_location uuid
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  base jsonb := p_answers;
  item jsonb;
  hours jsonb;
  calls jsonb;
  receptionist jsonb;
  row jsonb;
  built jsonb := '[]'::jsonb;
  windows jsonb := '[]'::jsonb;
  details jsonb := '[]'::jsonb;
  detail text;
  day_name text;
  seen text[] := ARRAY[]::text[];
  greeting text;
  language text;
  voice text;
  accent text;
  contact text;
  callback text;
  urgent text;
  exceptional text;
  closed_hours text;
  special text;
  outstanding jsonb := '[]'::jsonb;
  missing jsonb := '[]'::jsonb;
  window_note text := '';
BEGIN
  IF base IS NULL OR jsonb_typeof(base) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'missing', jsonb_build_array(jsonb_build_object(
      'path', 'answers', 'label', 'Preference answers', 'reason', 'missing'
    )));
  END IF;
  IF p_overrides IS NOT NULL AND jsonb_typeof(p_overrides) = 'array' THEN
    FOR item IN SELECT value FROM jsonb_array_elements(p_overrides) AS element(value)
    LOOP
      IF item ->> 'locationId' = p_location::text THEN
        IF item ? 'hours' AND jsonb_typeof(item -> 'hours') = 'object' THEN
          base := jsonb_set(base, '{hours}', coalesce(base -> 'hours', '{}'::jsonb) || (item -> 'hours'));
        END IF;
        IF item ? 'calls' AND jsonb_typeof(item -> 'calls') = 'object' THEN
          base := jsonb_set(base, '{calls}', coalesce(base -> 'calls', '{}'::jsonb) || (item -> 'calls'));
        END IF;
      END IF;
    END LOOP;
  END IF;

  hours := coalesce(base -> 'hours', '{}'::jsonb);
  calls := coalesce(base -> 'calls', '{}'::jsonb);
  receptionist := coalesce(base -> 'receptionist', '{}'::jsonb);

  IF coalesce(hours ->> 'timezone', '') !~ '^[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)+$'
    OR char_length(hours ->> 'timezone') > 80 THEN
    missing := missing || jsonb_build_array(jsonb_build_object('path', 'hours.timezone', 'label', 'Timezone', 'reason', 'missing'));
  END IF;
  greeting := btrim(coalesce(receptionist ->> 'greeting', ''));
  IF char_length(greeting) NOT BETWEEN 10 AND 400 THEN
    missing := missing || jsonb_build_array(jsonb_build_object('path', 'receptionist.greeting', 'label', 'Welcome greeting', 'reason', 'missing'));
  END IF;
  language := btrim(coalesce(receptionist ->> 'spokenLanguage', ''));
  IF language !~ '^[a-z]{2}(-[A-Z]{2})?$' THEN
    missing := missing || jsonb_build_array(jsonb_build_object('path', 'receptionist.spokenLanguage', 'label', 'Primary language', 'reason', 'missing'));
  END IF;
  voice := receptionist ->> 'voicePresentation';
  IF voice IS NULL OR voice NOT IN ('female', 'male', 'no_preference') THEN
    missing := missing || jsonb_build_array(jsonb_build_object('path', 'receptionist.voicePresentation', 'label', 'Preferred voice', 'reason', 'missing'));
  END IF;

  IF jsonb_typeof(hours -> 'openingHours') IS DISTINCT FROM 'array' THEN
    missing := missing || jsonb_build_array(jsonb_build_object('path', 'hours.openingHours', 'label', 'Opening hours', 'reason', 'missing'));
  ELSE
    FOR row IN SELECT value FROM jsonb_array_elements(hours -> 'openingHours') AS element(value)
    LOOP
      day_name := CASE row ->> 'day'
        WHEN 'mon' THEN 'monday' WHEN 'tue' THEN 'tuesday' WHEN 'wed' THEN 'wednesday'
        WHEN 'thu' THEN 'thursday' WHEN 'fri' THEN 'friday' WHEN 'sat' THEN 'saturday'
        WHEN 'sun' THEN 'sunday' ELSE row ->> 'day'
      END;
      built := built || jsonb_build_array(jsonb_build_object(
        'breaks', coalesce(row -> 'breaks', '[]'::jsonb),
        'closed', row -> 'closed',
        'closes', row -> 'closes',
        'day', to_jsonb(day_name),
        'opens', row -> 'opens'
      ));
      seen := seen || day_name;
    END LOOP;
    IF NOT admin_private.commercial_opening_hours_ok_v1(built) THEN
      missing := missing || jsonb_build_array(jsonb_build_object('path', 'hours.openingHours', 'label', 'Opening hours', 'reason', 'missing'));
    END IF;
  END IF;

  IF calls -> 'enquiryDetails' IS NOT NULL AND jsonb_typeof(calls -> 'enquiryDetails') = 'array' THEN
    FOR detail IN SELECT btrim(value) FROM jsonb_array_elements_text(calls -> 'enquiryDetails') AS element(value)
    LOOP
      IF char_length(detail) BETWEEN 3 AND 80 THEN
        details := details || jsonb_build_array(to_jsonb(detail));
      END IF;
    END LOOP;
  END IF;
  IF jsonb_array_length(details) NOT BETWEEN 1 AND 8 THEN
    missing := missing || jsonb_build_array(jsonb_build_object('path', 'calls.enquiryDetails', 'label', 'Enquiry details', 'reason', 'missing'));
  END IF;

  IF jsonb_array_length(missing) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'missing', missing, 'outstanding', '[]'::jsonb);
  END IF;

  accent := btrim(coalesce(receptionist ->> 'accent', ''));
  IF char_length(accent) NOT BETWEEN 2 AND 40 OR accent ~* 'voice_' THEN
    accent := 'No preference';
  END IF;
  exceptional := btrim(coalesce(hours ->> 'exceptionalHours', ''));
  IF char_length(exceptional) NOT BETWEEN 10 AND 400 THEN
    exceptional := 'No exceptional or holiday hours were recorded.';
  END IF;
  closed_hours := btrim(coalesce(hours ->> 'outOfHours', ''));
  IF char_length(closed_hours) NOT BETWEEN 10 AND 800 THEN
    closed_hours := 'Outside opening hours, take a message. No other arrangement was recorded.';
  END IF;
  contact := btrim(coalesce(calls ->> 'directContactRules', ''));
  IF char_length(contact) NOT BETWEEN 10 AND 800 THEN
    contact := 'No direct telephone number was approved. Do not share a number or invent one.';
    IF calls ->> 'escalation' = 'share_approved_contact' THEN
      outstanding := outstanding || jsonb_build_array(jsonb_build_object(
        'path', 'calls.directContactRules', 'label', 'Approved direct contact', 'reason', 'outstanding'
      ));
    END IF;
  END IF;

  IF hours -> 'callbackWindows' IS NOT NULL AND jsonb_typeof(hours -> 'callbackWindows') = 'array' THEN
    FOR row IN SELECT value FROM jsonb_array_elements(hours -> 'callbackWindows') AS element(value)
    LOOP
      day_name := CASE row ->> 'day'
        WHEN 'mon' THEN 'monday' WHEN 'tue' THEN 'tuesday' WHEN 'wed' THEN 'wednesday'
        WHEN 'thu' THEN 'thursday' WHEN 'fri' THEN 'friday' WHEN 'sat' THEN 'saturday'
        WHEN 'sun' THEN 'sunday' ELSE NULL
      END;
      IF day_name IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'missing', jsonb_build_array(jsonb_build_object(
          'path', 'hours.callbackWindows', 'label', 'Callback windows', 'reason', 'missing'
        )));
      END IF;
      windows := windows || jsonb_build_array(jsonb_build_object(
        'day', day_name, 'starts', row ->> 'starts', 'ends', row ->> 'ends'
      ));
      window_note := window_note || CASE WHEN window_note = '' THEN '' ELSE ', ' END
        || initcap(day_name) || ' ' || (row ->> 'starts') || '–' || (row ->> 'ends');
    END LOOP;
  END IF;
  callback := admin_private.setup_call_instruction_v1(calls ->> 'callbackRequests');
  IF callback IS NULL THEN
    callback := 'No callback arrangement was approved. Do not promise a callback time.';
  ELSIF btrim(coalesce(calls ->> 'callbackRequests', '')) = 'offer_callback' AND window_note <> '' THEN
    callback := left(
      'Offer a callback only inside these approved windows: ' || window_note || '. This is not a guaranteed appointment or a guaranteed callback.',
      800
    );
  END IF;
  urgent := NULLIF(btrim(coalesce(hours ->> 'urgentRules', '')), '');
  IF urgent IS NULL OR char_length(urgent) NOT BETWEEN 10 AND 800 THEN
    urgent := coalesce(
      admin_private.setup_call_instruction_v1(calls ->> 'urgentEnquiries'),
      'No urgent instruction was approved. Do not invent emergency cover or a response time.'
    );
  END IF;
  special := NULLIF(btrim(coalesce(calls ->> 'specialInstructions', '')), '');
  IF special IS NOT NULL AND char_length(special) > 1000 THEN
    RETURN jsonb_build_object('ok', false, 'missing', jsonb_build_array(jsonb_build_object(
      'path', 'calls.specialInstructions', 'label', 'Special call instructions', 'reason', 'missing'
    )));
  END IF;
  IF (special IS NULL OR char_length(special) < 10)
    AND (
      calls ->> 'newEnquiries' = 'follow_extra_instructions'
      OR calls ->> 'existingCustomers' = 'follow_extra_instructions'
      OR calls ->> 'urgentEnquiries' = 'follow_extra_instructions'
      OR calls ->> 'callbackRequests' = 'follow_extra_instructions'
      OR calls ->> 'complaints' = 'follow_extra_instructions'
      OR calls ->> 'salesUnwanted' = 'follow_extra_instructions'
      OR calls ->> 'unanswerable' = 'follow_extra_instructions'
      OR calls ->> 'escalation' = 'follow_extra_instructions'
    ) THEN
    RETURN jsonb_build_object('ok', false, 'missing', jsonb_build_array(jsonb_build_object(
      'path', 'calls.specialInstructions', 'label', 'Special call instructions', 'reason', 'missing'
    )));
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'missing', '[]'::jsonb,
    'outstanding', outstanding,
    'preferences', jsonb_build_object(
      'timezone', hours ->> 'timezone',
      'openingHours', built,
      'exceptionalHours', exceptional,
      'outOfHours', closed_hours,
      'greeting', greeting,
      'enquiryDetails', details,
      'callbackInstructions', callback,
      'callbackWindows', windows,
      'urgentRules', urgent,
      'directContactRules', contact,
      'specialInstructions', to_jsonb(special),
      'voicePresentation', voice,
      'accent', accent,
      'spokenLanguage', language,
      'additionalLanguages', coalesce(receptionist -> 'additionalLanguages', '[]'::jsonb),
      'pronunciationNotes', receptionist -> 'pronunciationNotes'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.map_confirmed_location_preferences_v1(jsonb, jsonb, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
