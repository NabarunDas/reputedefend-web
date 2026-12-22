BEGIN;
-- Forward migration: correct Telloya billing-period labels across months
-- and years, keep usage JSON valid when a billing-period boundary is absent,
-- stop Managed Business Number usage reads from presenting fabricated routing
-- totals while the service is still in setup, keep approved callback windows
-- from contradicting operational receptionist copy, map genuine holiday notes
-- into exceptional hours without inventing callback windows, block stale
-- configuration readiness when a later preference draft is prepared, and
-- expose receptionist connection method with mixed internal-QA evidence.
-- Source-only until applied. Does not rewrite confirmed preference snapshots,
-- allocate a telephone number, dispatch mail, or activate a receptionist.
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
    result,
    '{usage,periodLabel}',
    to_jsonb(coalesce(
      admin_private.customer_portal_telloya_period_label_v1(selected.period_start, selected.period_end),
      result -> 'usage' ->> 'periodLabel',
      'Not started'
    ))
  );
  -- to_jsonb(SQL NULL) is SQL NULL, and jsonb_set(target, path, NULL) returns NULL.
  -- Keep the valid usage object when either billing-period boundary is absent.
  IF selected.period_start IS NOT NULL THEN
    result := jsonb_set(result, '{usage,periodStart}', to_jsonb(selected.period_start));
  END IF;
  IF selected.period_end IS NOT NULL THEN
    result := jsonb_set(result, '{usage,periodEnd}', to_jsonb(selected.period_end));
  END IF;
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

CREATE OR REPLACE FUNCTION admin_private.setup_exceptional_hours_v1(p_hours jsonb)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  exceptional text;
  holiday text;
BEGIN
  exceptional := btrim(coalesce(p_hours ->> 'exceptionalHours', ''));
  holiday := btrim(coalesce(p_hours ->> 'holidayNotes', ''));
  -- Legacy callback-like notes stay available for explicit correction.
  -- Do not treat them as genuine holiday instructions, and do not invent
  -- callback windows from them.
  IF holiday ~* '(weekday|weekdays|callback)'
     AND holiday ~* '([0-9]|am|pm)'
     AND holiday !~* '(holiday|bank holiday|closed|christmas|boxing|new year|easter)'
  THEN
    holiday := '';
  END IF;
  IF char_length(exceptional) NOT BETWEEN 10 AND 400 THEN
    exceptional := '';
  END IF;
  IF char_length(holiday) NOT BETWEEN 10 AND 400 THEN
    holiday := '';
  END IF;
  IF exceptional <> '' AND holiday <> '' AND holiday IS DISTINCT FROM exceptional THEN
    RETURN left(exceptional || ' Holiday notes: ' || holiday, 400);
  END IF;
  IF exceptional <> '' THEN
    RETURN exceptional;
  END IF;
  IF holiday <> '' THEN
    RETURN holiday;
  END IF;
  RETURN 'No exceptional or holiday hours were recorded.';
END;
$$;

REVOKE ALL ON FUNCTION admin_private.setup_exceptional_hours_v1(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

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
  exceptional := admin_private.setup_exceptional_hours_v1(hours);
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

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_block_stale_readiness_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'draft' THEN
    UPDATE admin_private.commercial_setup_configuration_readiness
    SET status = 'input_blocked',
        missing_technical_prerequisites = jsonb_build_array(
          jsonb_build_object(
            'path', 'review.confirmation',
            'label', 'Customer confirmation of the revised preferences',
            'reason', 'awaiting_reconfirmation'
          )
        )
    WHERE subscription_id = NEW.subscription_id
      AND review_id IS DISTINCT FROM NEW.id
      AND status = 'input_ready';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_block_stale_readiness_v1()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS commercial_setup_preference_block_stale_readiness
  ON admin_private.commercial_setup_preference_reviews;
CREATE TRIGGER commercial_setup_preference_block_stale_readiness
  AFTER INSERT ON admin_private.commercial_setup_preference_reviews
  FOR EACH ROW
  EXECUTE FUNCTION admin_private.commercial_setup_preference_block_stale_readiness_v1();

CREATE OR REPLACE FUNCTION public.customer_portal_receptionist_review_v1(
  p_token_hash text,
  p_selector text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  projection jsonb;
  locations jsonb;
  customer_stage text;
  connection_method text;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_selector);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN jsonb_build_object('status', context ->> 'status');
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;
  projection := admin_private.commercial_receptionist_review_projection_v1((context ->> 'subscriptionId')::uuid);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'locationId', location ->> 'locationId',
    'locationName', location ->> 'locationName',
    'configurationVersion', location -> 'configurationVersion',
    'receptionistName', location ->> 'receptionistName',
    'internalQa', location ->> 'internalQa',
    'demonstrationStatus', location ->> 'demonstrationStatus',
    'arrangedFor', location -> 'arrangedFor',
    'acceptanceStatus', location ->> 'acceptanceStatus',
    'acceptanceComment', location ->> 'acceptanceComment',
    'snapshot', admin_private.customer_receptionist_snapshot_v1(
      (context ->> 'subscriptionId')::uuid,
      (location ->> 'locationId')::uuid,
      (location ->> 'configurationVersion')::integer,
      customer
    )
  ) ORDER BY location ->> 'locationName'), '[]'::jsonb)
  INTO locations
  FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location;
  customer_stage := CASE
    WHEN coalesce((projection ->> 'changesCount')::integer, 0) > 0 THEN 'changes'
    WHEN EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'internalQa' = 'passed'
        AND location ->> 'acceptanceStatus' = 'awaiting'
        AND location ->> 'demonstrationStatus' = 'approval_requested'
    ) THEN 'approval'
    WHEN coalesce((projection ->> 'readyForTelephoneVerification')::boolean, false) THEN 'connection'
    ELSE 'preparation'
  END;
  connection_method := CASE
    WHEN EXISTS (
      SELECT 1
      FROM admin_private.commercial_offer_managed_number offer
      WHERE offer.subscription_id = (context ->> 'subscriptionId')::uuid
        AND offer.connection_method = 'managed_business_number'
    ) THEN 'managed_business_number'
    WHEN EXISTS (
      SELECT 1
      FROM public.commercial_subscriptions subscription
      WHERE subscription.id = (context ->> 'subscriptionId')::uuid
        AND subscription.grant_kind = 'BILLABLE'
    ) THEN 'existing_forwarding'
    ELSE 'unknown'
  END;
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'product', context ->> 'product',
    'locations', locations,
    'customerStage', customer_stage,
    'connectionMethod', connection_method,
    'live', false,
    'forwardingVerified', false
  );
END;
$$;

COMMENT ON FUNCTION public.customer_portal_receptionist_review_v1(text, text) IS
  'Signed-in customer view of receptionist review evidence, including locations that have not yet passed internal testing. Connection method is taken from the accepted offer. The snapshot does not include provider identifiers, and customer approval is not service activation.';

REVOKE ALL ON FUNCTION public.customer_portal_receptionist_review_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_receptionist_review_v1(text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.record_confirmed_review_preferences_v1(
  p_review admin_private.commercial_setup_preference_reviews,
  p_actor uuid,
  p_request uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  context jsonb;
  loc record;
  gap jsonb;
  mapped jsonb;
  prefs jsonb;
  current_row admin_private.commercial_location_preferences;
  new_version integer;
  preference_id uuid;
  request_for_location uuid;
  event_request uuid;
  attestation text;
  special text;
  pronunciation text;
  current_review admin_private.commercial_setup_preference_reviews;
  recorded jsonb := '[]'::jsonb;
  missing jsonb := '[]'::jsonb;
  outstanding jsonb := '[]'::jsonb;
  failed jsonb := '[]'::jsonb;
  conflicts jsonb := '[]'::jsonb;
  pending jsonb := '[]'::jsonb;
  item jsonb;
  location_missing jsonb;
  location_outstanding jsonb;
  inserted integer := 0;
  identical boolean;
BEGIN
  IF p_review.id IS NULL OR p_review.status IS DISTINCT FROM 'confirmed' OR p_review.confirmed_at IS NULL OR p_actor IS NULL OR p_request IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'exception', 'reason', 'unconfirmed',
      'recorded', '[]'::jsonb, 'failed', '[]'::jsonb, 'conflicts', '[]'::jsonb,
      'missing', '[]'::jsonb, 'outstanding', '[]'::jsonb
    );
  END IF;
  -- Advisory lock, then the subscription row. Callers must use this same order.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_review.subscription_id::text, 0));
  PERFORM 1 FROM public.commercial_subscriptions WHERE id = p_review.subscription_id FOR UPDATE;
  SELECT * INTO current_review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_review.subscription_id
    AND status = 'confirmed'
  FOR UPDATE;
  IF current_review.id IS DISTINCT FROM p_review.id
    OR current_review.status IS DISTINCT FROM 'confirmed'
    OR current_review.review_version IS DISTINCT FROM p_review.review_version
    OR current_review.confirmed_at IS DISTINCT FROM p_review.confirmed_at
    OR current_review.answers IS DISTINCT FROM p_review.answers
    OR current_review.location_overrides IS DISTINCT FROM p_review.location_overrides
  THEN
    RETURN jsonb_build_object(
      'status', 'denied', 'reason', 'superseded',
      'recorded', '[]'::jsonb, 'failed', '[]'::jsonb, 'conflicts', '[]'::jsonb,
      'missing', '[]'::jsonb, 'outstanding', '[]'::jsonb
    );
  END IF;

  context := admin_private.commercial_setup_admin_context_v1(p_review.subscription_id);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN context || jsonb_build_object(
      'recorded', '[]'::jsonb, 'failed', '[]'::jsonb, 'conflicts', '[]'::jsonb,
      'missing', '[]'::jsonb, 'outstanding', '[]'::jsonb
    );
  END IF;
  IF p_review.subscription_id IS DISTINCT FROM (context ->> 'subscriptionId')::uuid
    OR p_review.customer_id IS DISTINCT FROM (context ->> 'customerId')::uuid
    OR p_review.business_id IS DISTINCT FROM (context ->> 'businessId')::uuid
    OR p_review.onboarding_request_id IS DISTINCT FROM (context ->> 'onboardingRequestId')::uuid
  THEN
    RETURN jsonb_build_object(
      'status', 'denied', 'reason', 'ownership',
      'recorded', '[]'::jsonb, 'failed', '[]'::jsonb, 'conflicts', '[]'::jsonb,
      'missing', '[]'::jsonb, 'outstanding', '[]'::jsonb
    );
  END IF;

  attestation := left(
    format(
      'Adopted from customer-confirmed preference review %s version %s. No separate staff attestation.',
      p_review.id,
      p_review.review_version
    ),
    500
  );

  FOR loc IN
    SELECT
      location.id AS location_id,
      COALESCE(NULLIF(btrim(location.location_name), ''), 'Selected location') AS location_name,
      entitlement.id AS entitlement_id,
      provision.state AS provision_state
    FROM admin_private.onboarding_request_locations selected
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = (context ->> 'businessId')::uuid
    LEFT JOIN public.product_entitlements entitlement
      ON entitlement.location_id = location.id
     AND entitlement.business_id = location.business_id
     AND entitlement.commercial_subscription_id = p_review.subscription_id
     AND entitlement.component_code = 'TELLOYA'
     AND entitlement.source_kind = 'COMMERCIAL_SUBSCRIPTION'
     AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    LEFT JOIN public.service_provisions provision
      ON provision.entitlement_id = entitlement.id
     AND provision.business_id = entitlement.business_id
     AND provision.location_id = entitlement.location_id
    WHERE selected.onboarding_request_id = (context ->> 'onboardingRequestId')::uuid
    ORDER BY location.id
  LOOP
    IF loc.entitlement_id IS NOT NULL THEN
      PERFORM 1 FROM public.service_provisions WHERE entitlement_id = loc.entitlement_id FOR UPDATE;
    END IF;
    location_missing := '[]'::jsonb;
    location_outstanding := '[]'::jsonb;
    IF loc.entitlement_id IS NULL OR loc.provision_state = 'LIVE' OR loc.provision_state IS DISTINCT FROM 'PROFILE_REQUIRED' THEN
      location_missing := jsonb_build_array(jsonb_build_object(
        'path', 'location.' || loc.location_id::text,
        'label', 'Location is not waiting for preferences',
        'reason', 'missing',
        'locationId', loc.location_id,
        'locationName', loc.location_name
      ));
      missing := missing || location_missing;
      failed := failed || jsonb_build_array(jsonb_build_object(
        'locationId', loc.location_id,
        'locationName', loc.location_name,
        'missing', location_missing,
        'outstanding', '[]'::jsonb
      ));
      CONTINUE;
    END IF;
    mapped := admin_private.map_confirmed_location_preferences_v1(
      p_review.answers, p_review.location_overrides, loc.location_id
    );
    IF coalesce((mapped ->> 'ok')::boolean, false) IS NOT TRUE THEN
      FOR gap IN SELECT value FROM jsonb_array_elements(coalesce(mapped -> 'missing', '[]'::jsonb)) AS element(value)
      LOOP
        location_missing := location_missing || jsonb_build_array(
          gap || jsonb_build_object('locationId', loc.location_id, 'locationName', loc.location_name)
        );
      END LOOP;
      IF jsonb_array_length(location_missing) = 0 THEN
        location_missing := jsonb_build_array(jsonb_build_object(
          'path', 'location.' || loc.location_id::text,
          'label', 'Preference answers',
          'reason', 'missing',
          'locationId', loc.location_id,
          'locationName', loc.location_name
        ));
      END IF;
      missing := missing || location_missing;
      failed := failed || jsonb_build_array(jsonb_build_object(
        'locationId', loc.location_id,
        'locationName', loc.location_name,
        'missing', location_missing,
        'outstanding', '[]'::jsonb
      ));
      CONTINUE;
    END IF;
    FOR gap IN SELECT value FROM jsonb_array_elements(coalesce(mapped -> 'outstanding', '[]'::jsonb)) AS element(value)
    LOOP
      location_outstanding := location_outstanding || jsonb_build_array(
        gap || jsonb_build_object('locationId', loc.location_id, 'locationName', loc.location_name)
      );
    END LOOP;
    prefs := mapped -> 'preferences';
    special := NULLIF(prefs ->> 'specialInstructions', '');
    pronunciation := CASE
      WHEN prefs -> 'pronunciationNotes' IS NULL OR jsonb_typeof(prefs -> 'pronunciationNotes') = 'null' THEN NULL
      ELSE prefs ->> 'pronunciationNotes'
    END;
    SELECT * INTO current_row
    FROM admin_private.commercial_location_preferences pref
    WHERE pref.subscription_id = p_review.subscription_id
      AND pref.location_id = loc.location_id
    ORDER BY pref.version DESC
    LIMIT 1
    FOR UPDATE;
    identical := current_row.id IS NOT NULL
      AND current_row.status = 'CONFIRMED'
      AND current_row.customer_id = p_review.customer_id
      AND current_row.business_id = p_review.business_id
      AND current_row.onboarding_request_id = p_review.onboarding_request_id
      AND current_row.entitlement_id = loc.entitlement_id
      AND current_row.confirmation_source = 'setup_preference_review'
      AND current_row.communication_id IS NULL
      AND current_row.message_id IS NULL
      AND current_row.customer_confirmed_at = p_review.confirmed_at
      AND current_row.attestation = attestation
      AND current_row.timezone = prefs ->> 'timezone'
      AND current_row.opening_hours = prefs -> 'openingHours'
      AND current_row.exceptional_hours = prefs ->> 'exceptionalHours'
      AND current_row.out_of_hours = prefs ->> 'outOfHours'
      AND current_row.greeting = prefs ->> 'greeting'
      AND current_row.enquiry_details = prefs -> 'enquiryDetails'
      AND current_row.callback_instructions = prefs ->> 'callbackInstructions'
      AND current_row.callback_windows = prefs -> 'callbackWindows'
      AND current_row.urgent_rules = prefs ->> 'urgentRules'
      AND current_row.direct_contact_rules = prefs ->> 'directContactRules'
      AND current_row.special_instructions IS NOT DISTINCT FROM special
      AND current_row.voice_presentation = prefs ->> 'voicePresentation'
      AND current_row.accent = prefs ->> 'accent'
      AND current_row.spoken_language = prefs ->> 'spokenLanguage'
      AND current_row.additional_languages = coalesce(prefs -> 'additionalLanguages', '[]'::jsonb)
      AND current_row.pronunciation_notes IS NOT DISTINCT FROM pronunciation;
    IF identical THEN
      outstanding := outstanding || location_outstanding;
      recorded := recorded || jsonb_build_array(jsonb_build_object(
        'locationId', loc.location_id,
        'locationName', loc.location_name,
        'preferenceVersion', current_row.version,
        'result', 'already_recorded'
      ));
      CONTINUE;
    END IF;
    -- Customer reconfirmation of a later published review may insert version N+1
    -- while provision is still PROFILE_REQUIRED. Admin recover of a later, different
    -- confirmed snapshot still conflicts and leaves the existing row unchanged.
    -- LIVE provision is never rewritten here.
    IF current_row.id IS NOT NULL AND current_row.status = 'CONFIRMED'
      AND NOT (
        current_row.confirmation_source = 'setup_preference_review'
        AND loc.provision_state = 'PROFILE_REQUIRED'
        AND p_review.confirmed_by_customer_id IS NOT NULL
        AND p_actor = p_review.confirmed_by_customer_id
      ) THEN
      conflicts := conflicts || jsonb_build_array(jsonb_build_object(
        'locationId', loc.location_id,
        'locationName', loc.location_name,
        'label', 'Existing preferences differ',
        'reason', 'changed'
      ));
      CONTINUE;
    END IF;
    pending := pending || jsonb_build_array(jsonb_build_object(
      'locationId', loc.location_id,
      'locationName', loc.location_name,
      'entitlementId', loc.entitlement_id,
      'version', coalesce(current_row.version, 0) + 1,
      'preferences', prefs,
      'outstanding', location_outstanding
    ));
  END LOOP;

  IF jsonb_array_length(conflicts) > 0 THEN
    RETURN jsonb_build_object(
      'status', 'conflict', 'reason', 'changed',
      'recorded', recorded, 'failed', failed, 'conflicts', conflicts,
      'missing', missing, 'outstanding', outstanding
    );
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(pending) AS element(value)
  LOOP
    prefs := item -> 'preferences';
    new_version := (item ->> 'version')::integer;
    request_for_location := admin_private.commercial_request_uuid_v1(p_request, 'pref-' || (item ->> 'locationId'));
    event_request := admin_private.commercial_request_uuid_v1(p_request, 'evt-' || (item ->> 'locationId'));
    INSERT INTO admin_private.commercial_location_preferences(
      subscription_id, customer_id, business_id, onboarding_request_id, location_id,
      entitlement_id, version, status, timezone, opening_hours,
      exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions,
      callback_windows, urgent_rules, direct_contact_rules, special_instructions,
      voice_presentation, accent, spoken_language, additional_languages, pronunciation_notes,
      confirmation_source, communication_id, message_id, attestation, customer_confirmed_at,
      recorded_by, request_id
    ) VALUES (
      p_review.subscription_id, p_review.customer_id, p_review.business_id, p_review.onboarding_request_id,
      (item ->> 'locationId')::uuid, (item ->> 'entitlementId')::uuid, new_version, 'CONFIRMED',
      prefs ->> 'timezone', prefs -> 'openingHours',
      prefs ->> 'exceptionalHours', prefs ->> 'outOfHours', prefs ->> 'greeting',
      prefs -> 'enquiryDetails', prefs ->> 'callbackInstructions',
      prefs -> 'callbackWindows', prefs ->> 'urgentRules', prefs ->> 'directContactRules',
      NULLIF(prefs ->> 'specialInstructions', ''),
      prefs ->> 'voicePresentation', prefs ->> 'accent', prefs ->> 'spokenLanguage',
      coalesce(prefs -> 'additionalLanguages', '[]'::jsonb),
      CASE
        WHEN prefs -> 'pronunciationNotes' IS NULL OR jsonb_typeof(prefs -> 'pronunciationNotes') = 'null' THEN NULL
        ELSE prefs ->> 'pronunciationNotes'
      END,
      'setup_preference_review', NULL, NULL, attestation, p_review.confirmed_at,
      p_actor, request_for_location
    ) RETURNING id INTO preference_id;
    INSERT INTO admin_private.commercial_preference_events(
      preference_id, subscription_id, location_id, actor_id, request_id, operation, version
    ) VALUES (
      preference_id, p_review.subscription_id, (item ->> 'locationId')::uuid, p_actor, event_request, 'confirm_preferences', new_version
    );
    PERFORM admin_private.telloya_sync_extraction_fields_v1(
      (item ->> 'locationId')::uuid, p_review.subscription_id, prefs -> 'enquiryDetails'
    );
    outstanding := outstanding || coalesce(item -> 'outstanding', '[]'::jsonb);
    recorded := recorded || jsonb_build_array(jsonb_build_object(
      'locationId', item ->> 'locationId',
      'locationName', item ->> 'locationName',
      'preferenceVersion', new_version,
      'result', 'recorded'
    ));
    inserted := inserted + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'status', CASE
      WHEN jsonb_array_length(recorded) = 0 THEN 'exception'
      WHEN jsonb_array_length(failed) > 0 OR jsonb_array_length(missing) > 0 THEN 'partial'
      WHEN inserted = 0 THEN 'already_recorded'
      ELSE 'recorded'
    END,
    'reason', CASE WHEN jsonb_array_length(recorded) = 0 THEN 'not_recorded' ELSE NULL END,
    'recorded', recorded,
    'failed', failed,
    'conflicts', conflicts,
    'missing', missing,
    'outstanding', outstanding
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.record_confirmed_review_preferences_v1(
  admin_private.commercial_setup_preference_reviews, uuid, uuid
) FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
