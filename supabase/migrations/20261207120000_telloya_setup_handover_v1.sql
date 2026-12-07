BEGIN;
-- TELLOYA-SETUP-06 — record confirmed customer preferences for authorised
-- locations, and keep a paid accepted offer readable.
-- Source-only. Do not apply this file to hosted DEV or Production.
-- Does not provision Retell, buy a number, activate forwarding, or activate a service.
-- 20261207010000 is already applied on clean DEV and must not be replayed.

CREATE FUNCTION admin_private.setup_call_instruction_v1(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE btrim(coalesce(p_value, ''))
    WHEN 'capture_details_and_message' THEN
      'Capture the caller''s details and the message. Do not promise a time or outcome that was not approved.'
    WHEN 'offer_callback' THEN
      'Offer a callback. No preferred callback time was approved, so do not promise a time.'
    WHEN 'escalate_urgently' THEN
      'Treat the call as urgent and escalate using only approved instructions. Do not invent emergency cover or a response time.'
    WHEN 'polite_decline' THEN
      'Decline politely and do not continue the conversation.'
    WHEN 'share_approved_contact' THEN
      'The customer asked to share an approved direct contact. If no contact was provided, do not share a number and take a message instead.'
    WHEN 'follow_extra_instructions' THEN
      'Follow only the approved special instructions. Do not add steps that were not approved.'
    ELSE CASE
      WHEN char_length(btrim(coalesce(p_value, ''))) BETWEEN 10 AND 800 THEN btrim(p_value)
      ELSE NULL
    END
  END;
$$;

REVOKE ALL ON FUNCTION admin_private.setup_call_instruction_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.map_confirmed_location_preferences_v1(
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
      'Offer a callback. No preferred callback time was approved, so do not promise a time. Approved windows: ' || window_note || '.',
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

CREATE FUNCTION admin_private.record_confirmed_review_preferences_v1(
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
    IF current_row.id IS NOT NULL AND current_row.status = 'CONFIRMED' THEN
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

CREATE FUNCTION public.admin_commercial_record_confirmed_preferences_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  review admin_private.commercial_setup_preference_reviews;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'record_confirmed_preferences',
    'subscription', p_subscription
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
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;
  -- Same order as record_confirmed_review_preferences_v1: advisory lock, then the row,
  -- and only then the current confirmed snapshot.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscription::text, 0));
  PERFORM 1 FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  SELECT * INTO review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription AND status = 'confirmed'
  FOR UPDATE;
  IF review.id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'unconfirmed');
  ELSE
    outcome := admin_private.record_confirmed_review_preferences_v1(review, actor, p_request);
  END IF;
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_record_confirmed_preferences_v1(text, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_record_confirmed_preferences_v1(text, uuid, uuid)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_record_confirmed_preferences_v1(text, uuid, uuid) IS
  'Records an already-confirmed customer preference snapshot for authorised locations after the same subscription, payment, membership, onboarding, and location checks as other setup commands. A conflicting confirmed configuration is left unchanged. No second staff attestation. Does not provision a provider, buy a number, or activate a service.';

CREATE OR REPLACE FUNCTION public.customer_portal_setup_preference_review_command_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_operation text,
  p_expected_review_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  prior admin_private.customer_commercial_command_receipts;
  fingerprint text;
  review admin_private.commercial_setup_preference_reviews;
  previous admin_private.commercial_setup_preference_reviews;
  response jsonb;
  now_ts timestamptz := pg_catalog.now();
  before_status text;
  v_notes text;
  readiness admin_private.commercial_setup_configuration_readiness;
  adoption jsonb;
  eligibility jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;

  IF p_request IS NULL
    OR p_selector IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('confirm', 'request_changes')
    OR p_expected_review_version IS NULL
    OR p_expected_review_version < 1
    OR p_payload IS NULL
    OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := encode(
    extensions.digest(
      convert_to(
        p_selector || '|' || p_operation || '|' || p_expected_review_version::text || '|'
          || coalesce(p_payload::text, ''),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  SELECT * INTO prior
  FROM admin_private.customer_commercial_command_receipts
  WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;

  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_selector);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    response := jsonb_build_object('status', context ->> 'status');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  -- Same order as record_confirmed_review_preferences_v1: advisory lock, then the row.
  PERFORM pg_advisory_xact_lock(hashtextextended(((context ->> 'subscriptionId')::uuid)::text, 0));
  PERFORM 1 FROM public.commercial_subscriptions
  WHERE id = (context ->> 'subscriptionId')::uuid
  FOR UPDATE;

  SELECT * INTO review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = (context ->> 'subscriptionId')::uuid
    AND review_version = p_expected_review_version
  FOR UPDATE;

  IF review.id IS NULL THEN
    response := jsonb_build_object('status', 'stale');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;
  IF review.customer_id IS DISTINCT FROM customer THEN
    response := jsonb_build_object('status', 'forbidden');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;
  IF review.status = 'superseded' OR review.review_version IS DISTINCT FROM p_expected_review_version THEN
    response := jsonb_build_object('status', 'stale', 'reviewVersion', review.review_version);
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;
  IF review.status IS DISTINCT FROM 'ready_for_review' THEN
    response := jsonb_build_object('status', 'invalid', 'reason', 'not_ready', 'reviewStatus', review.status);
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  eligibility := admin_private.commercial_setup_admin_context_v1((context ->> 'subscriptionId')::uuid);
  IF eligibility ->> 'status' IS DISTINCT FROM 'ready' THEN
    response := eligibility;
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;
  IF review.customer_id IS DISTINCT FROM (eligibility ->> 'customerId')::uuid
    OR review.business_id IS DISTINCT FROM (eligibility ->> 'businessId')::uuid
    OR review.onboarding_request_id IS DISTINCT FROM (eligibility ->> 'onboardingRequestId')::uuid
    OR review.subscription_id IS DISTINCT FROM (eligibility ->> 'subscriptionId')::uuid
  THEN
    response := jsonb_build_object('status', 'denied', 'reason', 'ownership');
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  before_status := review.status;

  IF p_operation = 'request_changes' THEN
    v_notes := nullif(btrim(p_payload ->> 'notes'), '');
    IF v_notes IS NULL OR char_length(v_notes) > 4000 THEN
      response := jsonb_build_object('status', 'invalid', 'reason', 'notes');
      RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
        p_request, customer, fingerprint, response
      );
    END IF;
    UPDATE admin_private.commercial_setup_preference_reviews AS review_row
    SET status = 'change_requested',
        record_version = review.record_version + 1,
        updated_at = now_ts
    WHERE review_row.id = review.id
    RETURNING * INTO review;
    INSERT INTO admin_private.commercial_setup_preference_change_requests (
      review_id, subscription_id, customer_id, review_version, notes, status, created_at
    ) VALUES (
      review.id, review.subscription_id, customer, review.review_version, v_notes, 'open', now_ts
    );
    PERFORM admin_private.commercial_setup_preference_event_v1(
      review, customer, NULL, p_request, 'request_changes',
      review.record_version - 1, review.review_version, before_status, v_notes
    );
    response := jsonb_build_object(
      'status', 'ok',
      'operation', 'request_changes',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status
    );
    RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
      p_request, customer, fingerprint, response
    );
  END IF;

  SELECT * INTO previous
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = review.subscription_id
    AND status = 'confirmed'
    AND id IS DISTINCT FROM review.id
  FOR UPDATE;
  IF previous.id IS NOT NULL THEN
    UPDATE admin_private.commercial_setup_preference_reviews AS previous_row
    SET status = 'superseded',
        record_version = previous.record_version + 1,
        superseded_at = now_ts,
        superseded_by_review_version = review.review_version,
        updated_at = now_ts
    WHERE previous_row.id = previous.id
    RETURNING * INTO previous;
    PERFORM admin_private.commercial_setup_preference_event_v1(
      previous, customer, NULL, p_request, 'supersede',
      previous.record_version - 1, previous.review_version, 'confirmed', 'replaced_by_later_confirmation'
    );
  END IF;

  UPDATE admin_private.commercial_setup_preference_reviews AS review_row
  SET status = 'confirmed',
      record_version = review.record_version + 1,
      confirmed_at = now_ts,
      confirmed_by_customer_id = customer,
      updated_at = now_ts
  WHERE review_row.id = review.id
  RETURNING * INTO review;

  PERFORM admin_private.commercial_setup_preference_event_v1(
    review, customer, NULL, p_request, 'confirm',
    review.record_version - 1, review.review_version, before_status, NULL
  );

  readiness := admin_private.commercial_setup_preference_derive_readiness_v1(review, now_ts);
  adoption := admin_private.record_confirmed_review_preferences_v1(review, customer, p_request);

  response := jsonb_build_object(
    'status', 'ok',
    'operation', 'confirm',
    'reviewVersion', review.review_version,
    'recordVersion', review.record_version,
    'reviewStatus', review.status,
    'confirmedAt', review.confirmed_at,
    'readinessStatus', readiness.status,
    'adoption', adoption
  );
  RETURN admin_private.commercial_setup_questionnaire_store_receipt_v1(
    p_request, customer, fingerprint, response
  );
END;
$$;


COMMENT ON FUNCTION public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb) IS
  'Customer confirm or request-changes. Confirmation records authorised location preferences from the confirmed snapshot when the facts are complete. It does not call Retell, buy a number, activate forwarding, dispatch mail, or activate a service.';

REVOKE ALL ON FUNCTION public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_setup_preference_review_command_v1(text, uuid, text, text, integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_preference_completeness_v1(
  p_answers jsonb,
  p_uncertainty jsonb,
  p_questionnaire_version integer,
  p_reviewed_questionnaire_version integer
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  blocking jsonb := '[]'::jsonb;
  incomplete jsonb := '[]'::jsonb;
  optional_items jsonb := '[]'::jsonb;
  required_paths text[] := ARRAY[
    'business.tradingName',
    'hours.timezone',
    'hours.openingHours',
    'receptionist.personality',
    'receptionist.voicePresentation',
    'receptionist.spokenLanguage',
    'calls.newEnquiries',
    'notifications.primaryRecipientName',
    'notifications.primaryRecipientEmail',
    'receptionist.greeting'
  ];
  required_labels text[] := ARRAY[
    'Trading name',
    'Timezone',
    'Opening hours',
    'Receptionist personality',
    'Preferred voice',
    'Primary language',
    'New enquiry handling',
    'Primary notification name',
    'Primary notification email',
    'Welcome greeting'
  ];
  optional_paths text[] := ARRAY[
    'business.website',
    'business.servicesNotProvided',
    'business.otherKnowledge',
    'hours.exceptionalHours',
    'hours.holidayNotes',
    'hours.urgentRules',
    'receptionist.accent',
    'receptionist.receptionistName',
    'calls.specialInstructions',
    'notifications.urgentNotification'
  ];
  optional_labels text[] := ARRAY[
    'Website',
    'Services not provided',
    'Other useful knowledge',
    'Holiday and exceptional hours',
    'Holiday notes',
    'Emergency availability',
    'Preferred accent',
    'Receptionist name',
    'Special call instructions',
    'Urgent notification preference'
  ];
  idx integer;
  path text;
  value jsonb;
  uncertain boolean;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RETURN jsonb_build_object(
      'blocking', jsonb_build_array(jsonb_build_object(
        'path', 'answers', 'label', 'Preference answers', 'reason', 'missing'
      )),
      'incomplete', '[]'::jsonb,
      'optional', '[]'::jsonb,
      'publishable', false
    );
  END IF;

  FOR idx IN 1 .. array_length(required_paths, 1) LOOP
    path := required_paths[idx];
    value := p_answers #> string_to_array(path, '.');
    uncertain := COALESCE((p_uncertainty ->> path)::boolean, false)
      OR (p_uncertainty ? path);
    IF NOT admin_private.commercial_setup_preference_present_v1(value) THEN
      blocking := blocking || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', required_labels[idx], 'reason', 'missing'
      ));
    ELSIF uncertain THEN
      blocking := blocking || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', required_labels[idx], 'reason', 'uncertain'
      ));
    END IF;
  END LOOP;

  FOR idx IN 1 .. array_length(optional_paths, 1) LOOP
    path := optional_paths[idx];
    value := p_answers #> string_to_array(path, '.');
    uncertain := COALESCE((p_uncertainty ->> path)::boolean, false) OR (p_uncertainty ? path);
    IF uncertain THEN
      incomplete := incomplete || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', optional_labels[idx], 'reason', 'uncertain'
      ));
    ELSIF NOT admin_private.commercial_setup_preference_present_v1(value) THEN
      optional_items := optional_items || jsonb_build_array(jsonb_build_object(
        'path', path, 'label', optional_labels[idx], 'reason', 'optional_empty'
      ));
    END IF;
  END LOOP;

  IF p_questionnaire_version IS DISTINCT FROM p_reviewed_questionnaire_version THEN
    incomplete := incomplete || jsonb_build_array(jsonb_build_object(
      'path', 'questionnaire.version',
      'label', 'Questionnaire version',
      'reason', 'consultation_evidence_mismatch'
    ));
  END IF;

  RETURN jsonb_build_object(
    'blocking', blocking,
    'incomplete', incomplete,
    'optional', optional_items,
    'publishable', jsonb_array_length(blocking) = 0
  );
END;
$$;


REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_completeness_v1(jsonb, jsonb, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.commercial_offer_classify_v1(p_customer uuid, p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  plan public.plan_versions;
  agreement public.commercial_agreement_versions;
  conditions public.commercial_plan_conditions;
  req public.onboarding_requests;
  membership text;
  business_name text;
  locations jsonb;
  services jsonb;
  kind text;
  total_minor integer;
  guard_quantity integer;
  conditions_view jsonb;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM p_customer THEN
    RETURN jsonb_build_object('kind', 'unavailable');
  END IF;
  SELECT status INTO membership
  FROM public.business_memberships
  WHERE customer_id = p_customer AND business_id = sub.business_id;
  IF membership IS DISTINCT FROM 'verified' THEN
    RETURN jsonb_build_object('kind', 'unavailable', 'reason', 'authority');
  END IF;
  SELECT * INTO req
  FROM public.onboarding_requests
  WHERE commercial_subscription_id = sub.id
    AND customer_id = p_customer
    AND business_id = sub.business_id
  ORDER BY created_at ASC, id ASC
  LIMIT 1;
  IF req.id IS NULL OR req.product_code NOT IN ('TELLOYA', 'COMPLETE') THEN
    RETURN jsonb_build_object('kind', 'unavailable');
  END IF;
  SELECT display_name INTO business_name FROM public.businesses WHERE id = sub.business_id;
  locations := admin_private.commercial_offer_locations_v1(req.id, sub.business_id);
  services := admin_private.commercial_offer_services_v1(sub.id);
  SELECT * INTO plan FROM public.plan_versions WHERE id = sub.plan_version_id;

  IF sub.state = 'CANCELED' OR sub.state = 'ENDED' OR req.state IN ('DECLINED', 'CLOSED') THEN
    kind := 'withdrawn';
  ELSIF sub.state IN ('ACCEPTED', 'PAYMENT_PENDING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END') THEN
    kind := 'accepted';
  ELSIF sub.state IS DISTINCT FROM 'OFFERED' THEN
    kind := 'unavailable';
  ELSIF plan.id IS NULL THEN
    kind := 'unavailable';
  ELSIF plan.status = 'RETIRED' THEN
    kind := 'superseded';
  ELSIF plan.effective_to IS NOT NULL AND plan.effective_to <= pg_catalog.now() THEN
    kind := 'expired';
  ELSIF plan.status IS DISTINCT FROM 'APPROVED'
    OR plan.product_code IS DISTINCT FROM req.product_code
    OR plan.effective_from > pg_catalog.now()
    OR (
      plan.amount_minor IS DISTINCT FROM sub.amount_minor
      AND sub.amount_minor IS DISTINCT FROM admin_private.commercial_billable_amount_v1(sub.id)
    )
    OR plan.tax_behaviour IS DISTINCT FROM sub.tax_behaviour
    OR plan.billing_cadence IS DISTINCT FROM sub.cadence_snapshot
    OR plan.terms_ref IS DISTINCT FROM sub.terms_ref
    OR plan.currency IS DISTINCT FROM sub.currency
    OR sub.grant_kind IS DISTINCT FROM 'BILLABLE'
  THEN
    kind := 'changed';
  ELSE
    SELECT * INTO agreement
    FROM public.commercial_agreement_versions
    WHERE product_code = plan.product_code
      AND version_ref = plan.terms_ref
      AND status = 'APPROVED';
    IF agreement.id IS NULL THEN
      kind := 'terms_pending';
    ELSE
      SELECT * INTO conditions
      FROM public.commercial_plan_conditions
      WHERE plan_version_id = plan.id
        AND status = 'APPROVED';
      SELECT coalesce(sum(item.quantity), 0) INTO guard_quantity
      FROM public.commercial_subscription_items AS item
      WHERE item.subscription_id = sub.id
        AND item.component_code = 'GUARD';
      IF conditions.id IS NULL THEN
        kind := 'conditions_pending';
      ELSIF guard_quantity > 0 AND conditions.guard_unit_amount_minor IS NULL THEN
        kind := 'changed';
      ELSIF conditions.base_amount_minor
        + coalesce(conditions.guard_unit_amount_minor, 0) * guard_quantity
        IS DISTINCT FROM sub.amount_minor THEN
        kind := 'changed';
      ELSE
        kind := 'eligible';
        conditions_view := jsonb_build_object(
          'tier', conditions.tier_label,
          'includedMinutes', to_jsonb(conditions.included_minutes),
          'minutesRollover', conditions.minutes_rollover,
          'baseAmountMinor', conditions.base_amount_minor,
          'guardIncluded', guard_quantity > 0,
          'guardUnitMinor', to_jsonb(conditions.guard_unit_amount_minor),
          'guardQuantity', guard_quantity,
          'overagePermitted', conditions.overage_rate_minor IS NOT NULL,
          'overageRateMinor', to_jsonb(conditions.overage_rate_minor)
        );
      END IF;
    END IF;
  END IF;

  IF kind = 'accepted' THEN
    RETURN (
      SELECT jsonb_build_object(
        'kind', 'accepted',
        'subscriptionState', sub.state,
        'offerRef', sub.public_ref,
        'offerVersion', acceptance.subscription_record_version,
        'product', CASE acceptance.product_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Complete' END,
        'productCode', acceptance.product_code,
        'businessName', acceptance.terms_snapshot ->> 'businessName',
        'locations', coalesce(acceptance.terms_snapshot -> 'locations', '[]'::jsonb),
        'guardLocations', coalesce(acceptance.terms_snapshot -> 'guardLocations', '[]'::jsonb),
        'services', coalesce(acceptance.terms_snapshot -> 'services', '[]'::jsonb),
        'priceMinor', acceptance.amount_minor,
        'currency', acceptance.currency,
        'taxBehaviour', acceptance.tax_behaviour,
        'taxMinor', acceptance.tax_amount_minor,
        'totalMinor', CASE
          WHEN acceptance.tax_behaviour = 'EXCLUSIVE' THEN acceptance.amount_minor + acceptance.tax_amount_minor
          ELSE acceptance.amount_minor
        END,
        'cadence', acceptance.cadence,
        'recurring', acceptance.cadence <> 'ONCE',
        'agreement', jsonb_build_object(
          'title', acceptance.agreement_title,
          'body', acceptance.agreement_body,
          'cancellation', acceptance.cancellation_text,
          'versionRef', acceptance.agreement_version_ref,
          'confirmations', coalesce(acceptance.terms_snapshot -> 'confirmations', '[]'::jsonb)
        ),
        'conditions', jsonb_build_object(
          'tier', acceptance.plan_tier,
          'includedMinutes', to_jsonb(acceptance.included_minutes),
          'minutesRollover', acceptance.minutes_rollover,
          'baseAmountMinor', acceptance.base_amount_minor,
          'guardIncluded', acceptance.guard_included,
          'guardUnitMinor', to_jsonb(acceptance.guard_unit_amount_minor),
          'guardQuantity', acceptance.guard_quantity,
          'overagePermitted', acceptance.overage_permitted,
          'overageRateMinor', to_jsonb(acceptance.overage_rate_minor),
          'overageOptIn', acceptance.overage_opt_in,
          'overageCapMinor', to_jsonb(acceptance.overage_cap_minor)
        ),
        'agreementHash', acceptance.agreement_content_hash,
        'acceptedAt', acceptance.accepted_at,
        'subscriptionId', sub.id
      )
      FROM public.commercial_offer_acceptances AS acceptance
      WHERE acceptance.subscription_id = sub.id
        AND acceptance.customer_id = p_customer
    );
  END IF;

  total_minor := CASE
    WHEN sub.tax_behaviour = 'EXCLUSIVE' THEN sub.amount_minor + coalesce(sub.tax_amount_minor, 0)
    ELSE sub.amount_minor
  END;

  RETURN jsonb_build_object(
    'kind', kind,
    'offerRef', sub.public_ref,
    'offerVersion', sub.record_version,
    'product', CASE req.product_code WHEN 'TELLOYA' THEN 'Telloya' ELSE 'Complete' END,
    'productCode', req.product_code,
    'businessName', business_name,
    'locations', locations,
    'services', services,
    'priceMinor', CASE WHEN kind = 'eligible' THEN sub.amount_minor ELSE NULL END,
    'currency', CASE WHEN kind = 'eligible' THEN sub.currency ELSE NULL END,
    'taxBehaviour', CASE WHEN kind = 'eligible' THEN sub.tax_behaviour ELSE NULL END,
    'taxMinor', CASE WHEN kind = 'eligible' THEN to_jsonb(sub.tax_amount_minor) ELSE 'null'::jsonb END,
    'totalMinor', CASE WHEN kind = 'eligible' THEN total_minor ELSE NULL END,
    'cadence', CASE WHEN kind = 'eligible' THEN sub.cadence_snapshot ELSE NULL END,
    'recurring', CASE WHEN kind = 'eligible' THEN sub.cadence_snapshot <> 'ONCE' ELSE NULL END,
    'agreement', CASE WHEN kind = 'eligible' THEN jsonb_build_object(
      'title', agreement.title,
      'body', agreement.body_text,
      'cancellation', agreement.cancellation_text,
      'versionRef', agreement.version_ref,
      'confirmations', agreement.required_confirmations
    ) ELSE NULL END,
    'conditions', CASE WHEN kind = 'eligible' THEN conditions_view ELSE NULL END,
    'conditionsId', CASE WHEN kind = 'eligible' THEN conditions.id ELSE NULL END,
    'conditionsVersion', CASE WHEN kind = 'eligible' THEN conditions.record_version ELSE NULL END,
    'agreementHash', CASE WHEN kind = 'eligible' THEN agreement.content_hash ELSE NULL END,
    'agreementId', CASE WHEN kind = 'eligible' THEN agreement.id ELSE NULL END,
    'guardLocations', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'locationId', location.id,
        'locationName', coalesce(nullif(pg_catalog.btrim(location.location_name), ''), 'Selected location')
      ) ORDER BY location.location_name, location.id)
      FROM admin_private.commercial_offer_guard_locations chosen
      JOIN public.locations location ON location.id = chosen.location_id
      WHERE chosen.subscription_id = sub.id
    ), '[]'::jsonb),
    'planVersionId', sub.plan_version_id,
    'subscriptionId', sub.id
  );
END;
$$;


CREATE OR REPLACE FUNCTION admin_private.commercial_offer_customer_view_v1(p_classified jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  kind text;
  agreement jsonb;
  payment_state text;
  payment_next text;
  sub_id uuid;
  business_id uuid;
  product_code text;
  tax_behaviour text;
  elig jsonb;
BEGIN
  IF p_classified IS NULL OR p_classified ->> 'kind' IS NULL OR p_classified ->> 'kind' = 'unavailable' THEN
    IF p_classified ->> 'reason' = 'authority' THEN
      RETURN jsonb_build_object(
        'status', 'unavailable',
        'reason', 'authority',
        'nextStep', 'You are not authorised to review this offer.'
      );
    END IF;
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  kind := p_classified ->> 'kind';
  IF kind = 'eligible' THEN
    agreement := p_classified -> 'agreement';
    agreement := agreement - 'contentHash';
    RETURN jsonb_build_object(
      'status', 'ready',
      'offerRef', p_classified ->> 'offerRef',
      'offerVersion', p_classified -> 'offerVersion',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'guardLocations', coalesce(p_classified -> 'guardLocations', '[]'::jsonb),
      'services', p_classified -> 'services',
      'priceMinor', p_classified -> 'priceMinor',
      'currency', p_classified ->> 'currency',
      'taxBehaviour', p_classified ->> 'taxBehaviour',
      'taxMinor', p_classified -> 'taxMinor',
      'totalMinor', p_classified -> 'totalMinor',
      'cadence', p_classified ->> 'cadence',
      'recurring', p_classified -> 'recurring',
      'agreement', agreement,
      'conditions', p_classified -> 'conditions',
      'nextStep', 'Accept the agreement to record this offer. Payment and service setup follow separately.'
    );
  END IF;
  IF kind = 'accepted' AND p_classified ->> 'subscriptionState' IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END') THEN
    agreement := p_classified -> 'agreement';
    RETURN jsonb_build_object(
      'status', 'accepted',
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'guardLocations', coalesce(p_classified -> 'guardLocations', '[]'::jsonb),
      'services', p_classified -> 'services',
      'priceMinor', p_classified -> 'priceMinor',
      'currency', p_classified ->> 'currency',
      'taxBehaviour', p_classified ->> 'taxBehaviour',
      'taxMinor', p_classified -> 'taxMinor',
      'totalMinor', p_classified -> 'totalMinor',
      'cadence', p_classified ->> 'cadence',
      'recurring', p_classified -> 'recurring',
      'agreement', agreement,
      'conditions', p_classified -> 'conditions',
      'acceptedAt', p_classified ->> 'acceptedAt',
      'paymentConfirmed', true,
      'nextStep', 'This offer is accepted and the payment is confirmed. Continue setup from My Products. This page is the accepted offer record. It does not start the receptionist.'
    );
  END IF;
  IF kind = 'accepted' THEN
    agreement := p_classified -> 'agreement';
    payment_state := CASE
      WHEN p_classified ->> 'cadence' IS DISTINCT FROM 'MONTH'
        OR p_classified ->> 'taxBehaviour' IS DISTINCT FROM 'NOT_APPLICABLE' THEN 'unsupported'
      WHEN p_classified ->> 'subscriptionState' = 'PAYMENT_PENDING' THEN 'started'
      ELSE 'preparing'
    END;
    -- Telloya: hide payment CTA unless Checkout eligibility already clears.
    IF payment_state = 'preparing' AND p_classified ->> 'productCode' = 'TELLOYA' THEN
      BEGIN
        sub_id := NULLIF(p_classified ->> 'subscriptionId', '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        sub_id := NULL;
      END;
      IF sub_id IS NOT NULL THEN
        SELECT subscription.business_id, subscription.tax_behaviour
        INTO business_id, tax_behaviour
        FROM public.commercial_subscriptions AS subscription
        WHERE subscription.id = sub_id;
        IF business_id IS NOT NULL THEN
          elig := admin_private.telloya_commercial_checkout_eligibility_v1(
            business_id,
            coalesce(tax_behaviour, p_classified ->> 'taxBehaviour')
          );
          IF coalesce(elig ->> 'ok', 'false') IS DISTINCT FROM 'true' THEN
            payment_state := 'unsupported';
          END IF;
        ELSE
          payment_state := 'unsupported';
        END IF;
      ELSE
        payment_state := 'unsupported';
      END IF;
    END IF;
    payment_next := CASE
      WHEN payment_state = 'unsupported' THEN
        'This offer is accepted. This billing arrangement is not ready for secure payment. Nothing has been paid and the service has not started.'
      WHEN payment_state = 'started' THEN
        'This offer is accepted. Payment has not been completed. Returning from a payment page does not record a payment. Nothing has been paid and the service has not started.'
      ELSE
        'This offer is accepted. Payment has not been completed. Payment setup is being prepared. Nothing has been paid and the service has not started.'
    END;
    RETURN jsonb_build_object(
      'status', 'accepted',
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'guardLocations', coalesce(p_classified -> 'guardLocations', '[]'::jsonb),
      'services', p_classified -> 'services',
      'priceMinor', p_classified -> 'priceMinor',
      'currency', p_classified ->> 'currency',
      'taxBehaviour', p_classified ->> 'taxBehaviour',
      'taxMinor', p_classified -> 'taxMinor',
      'totalMinor', p_classified -> 'totalMinor',
      'cadence', p_classified ->> 'cadence',
      'recurring', p_classified -> 'recurring',
      'agreement', agreement,
      'conditions', p_classified -> 'conditions',
      'acceptedAt', p_classified ->> 'acceptedAt',
      'payment', jsonb_build_object(
        'state', payment_state,
        'cadence', p_classified ->> 'cadence',
        'totalMinor', p_classified -> 'totalMinor',
        'guardChargeMinor', CASE
          WHEN coalesce((p_classified -> 'conditions' ->> 'guardIncluded')::boolean, false) THEN
            to_jsonb(
              coalesce((p_classified -> 'conditions' ->> 'guardUnitMinor')::integer, 0)
              * coalesce((p_classified -> 'conditions' ->> 'guardQuantity')::integer, 0)
            )
          ELSE 'null'::jsonb
        END
      ),
      'nextStep', payment_next
    );
  END IF;
  IF kind = 'terms_pending' THEN
    RETURN jsonb_build_object(
      'status', 'terms_pending',
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'nextStep', 'The agreement for this offer is not available yet. It cannot be accepted until that agreement is approved.'
    );
  END IF;
  IF kind = 'conditions_pending' THEN
    RETURN jsonb_build_object(
      'status', 'conditions_pending',
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'locations', p_classified -> 'locations',
      'nextStep', 'The commercial terms for this offer are not available yet. It cannot be accepted until those terms are approved.'
    );
  END IF;
  IF kind IN ('withdrawn', 'expired', 'changed', 'superseded') THEN
    RETURN jsonb_build_object(
      'status', kind,
      'offerRef', p_classified ->> 'offerRef',
      'product', p_classified ->> 'product',
      'businessName', p_classified ->> 'businessName',
      'nextStep', CASE kind
        WHEN 'withdrawn' THEN 'This offer has been withdrawn. It cannot be accepted.'
        WHEN 'expired' THEN 'This offer has expired. It cannot be accepted.'
        WHEN 'superseded' THEN 'This offer has been replaced. It cannot be accepted.'
        ELSE 'This offer has changed. Refresh the page before doing anything else. It has not been accepted.'
      END
    );
  END IF;
  RETURN jsonb_build_object('status', 'unavailable');
END;
$$;



CREATE FUNCTION admin_private.commercial_setup_preference_apply_override_gaps_v1(
  p_completeness jsonb,
  p_answers jsonb,
  p_overrides jsonb
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  blocking jsonb := COALESCE(p_completeness -> 'blocking', '[]'::jsonb);
  item jsonb;
  mapped jsonb;
  gap jsonb;
  existing jsonb;
  location_id text;
  path text;
  already boolean;
BEGIN
  IF p_completeness IS NULL OR jsonb_typeof(p_completeness) IS DISTINCT FROM 'object' THEN
    p_completeness := jsonb_build_object(
      'blocking', '[]'::jsonb, 'incomplete', '[]'::jsonb, 'optional', '[]'::jsonb, 'publishable', false
    );
    blocking := '[]'::jsonb;
  END IF;
  IF p_overrides IS NULL OR jsonb_typeof(p_overrides) IS DISTINCT FROM 'array' THEN
    RETURN p_completeness;
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_overrides) AS element(value)
  LOOP
    location_id := item ->> 'locationId';
    IF location_id IS NULL OR location_id !~ '^[0-9a-fA-F-]{36}$' THEN
      CONTINUE;
    END IF;
    IF NOT (item ? 'hours' OR item ? 'calls') THEN
      CONTINUE;
    END IF;
    mapped := admin_private.map_confirmed_location_preferences_v1(
      p_answers, p_overrides, location_id::uuid
    );
    IF COALESCE((mapped ->> 'ok')::boolean, false) THEN
      CONTINUE;
    END IF;
    FOR gap IN SELECT value FROM jsonb_array_elements(COALESCE(mapped -> 'missing', '[]'::jsonb)) AS gap_element(value)
    LOOP
      path := 'locationOverrides.' || location_id || '.' || COALESCE(gap ->> 'path', 'unknown');
      already := false;
      FOR existing IN SELECT value FROM jsonb_array_elements(blocking) AS existing_element(value)
      LOOP
        IF existing ->> 'path' = path THEN
          already := true;
        END IF;
      END LOOP;
      IF already THEN
        CONTINUE;
      END IF;
      blocking := blocking || jsonb_build_array(jsonb_build_object(
        'path', path,
        'label', COALESCE(gap ->> 'label', 'Preference') || ' for this location',
        'reason', 'missing'
      ));
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object(
    'blocking', blocking,
    'incomplete', COALESCE(p_completeness -> 'incomplete', '[]'::jsonb),
    'optional', COALESCE(p_completeness -> 'optional', '[]'::jsonb),
    'publishable', jsonb_array_length(blocking) = 0
  );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_preference_apply_override_gaps_v1(jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.commercial_setup_review_override_gaps_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.completeness := admin_private.commercial_setup_preference_apply_override_gaps_v1(
    NEW.completeness, NEW.answers, NEW.location_overrides
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_review_override_gaps_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_setup_review_override_gaps
  BEFORE INSERT OR UPDATE ON admin_private.commercial_setup_preference_reviews
  FOR EACH ROW
  EXECUTE FUNCTION admin_private.commercial_setup_review_override_gaps_v1();


CREATE OR REPLACE FUNCTION public.admin_commercial_setup_preference_review_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_operation text,
  p_expected_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  context jsonb;
  draft admin_private.commercial_setup_questionnaire_drafts;
  consultation admin_private.commercial_setup_consultations;
  review admin_private.commercial_setup_preference_reviews;
  working admin_private.commercial_setup_preference_reviews;
  outcome jsonb;
  now_ts timestamptz := pg_catalog.now();
  before_status text;
  next_review integer;
  v_answers jsonb;
  v_uncertainty jsonb;
  v_overrides jsonb;
  v_outstanding text;
  v_next_actions text;
  v_completeness jsonb;
  override_count integer;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;

  IF p_request IS NULL
    OR p_subscription IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('prepare', 'save_draft', 'publish', 'revise')
    OR p_expected_version IS NULL
    OR p_expected_version < 0
    OR p_payload IS NULL
    OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 64000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  fingerprint := md5(jsonb_build_object(
    'operation', p_operation,
    'subscription', p_subscription,
    'expectedVersion', p_expected_version,
    'payload', p_payload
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
    RETURN jsonb_build_object('status', 'reauth_required');
  END IF;

  PERFORM 1 FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context);
    RETURN context;
  END IF;

  SELECT * INTO draft
  FROM admin_private.commercial_setup_questionnaire_drafts
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  SELECT * INTO consultation
  FROM admin_private.commercial_setup_consultations
  WHERE subscription_id = p_subscription
  FOR UPDATE;

  SELECT * INTO working
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription
    AND status IN ('draft', 'ready_for_review', 'change_requested')
  FOR UPDATE;

  IF consultation.subscription_id IS NULL OR consultation.status IS DISTINCT FROM 'completed' THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'consultation');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF draft.subscription_id IS NULL THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'questionnaire');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF p_operation = 'prepare' THEN
    IF working.id IS NOT NULL AND working.status = 'draft' THEN
      IF working.record_version IS DISTINCT FROM p_expected_version THEN
        outcome := jsonb_build_object('status', 'stale', 'recordVersion', working.record_version, 'reviewVersion', working.review_version);
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      v_completeness := admin_private.commercial_setup_preference_completeness_v1(
        draft.answers, draft.uncertainty, draft.record_version, consultation.reviewed_questionnaire_version
      );
      v_completeness := admin_private.commercial_setup_preference_apply_override_gaps_v1(
        v_completeness, draft.answers, draft.location_overrides
      );
      UPDATE admin_private.commercial_setup_preference_reviews AS review_row
      SET record_version = working.record_version + 1,
          questionnaire_record_version = draft.record_version,
          consultation_record_version = consultation.record_version,
          reviewed_questionnaire_version = consultation.reviewed_questionnaire_version,
          answers = draft.answers,
          uncertainty = draft.uncertainty,
          location_overrides = draft.location_overrides,
          completeness = v_completeness,
          outstanding_information = consultation.outstanding_information,
          agreed_next_actions = consultation.agreed_next_actions,
          prepared_by_staff_id = actor,
          updated_at = now_ts
      WHERE review_row.id = working.id
      RETURNING * INTO review;
      PERFORM admin_private.commercial_setup_preference_event_v1(
        review, NULL, actor, p_request, 'prepare',
        working.record_version, review.review_version, working.status, 'refresh_from_questionnaire'
      );
    ELSIF working.id IS NOT NULL THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'working_exists', 'reviewStatus', working.status);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    ELSE
      IF p_expected_version <> 0 THEN
        outcome := jsonb_build_object('status', 'stale');
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      SELECT COALESCE(MAX(review_version), 0) + 1 INTO next_review
      FROM admin_private.commercial_setup_preference_reviews
      WHERE subscription_id = p_subscription;
      v_completeness := admin_private.commercial_setup_preference_completeness_v1(
        draft.answers, draft.uncertainty, draft.record_version, consultation.reviewed_questionnaire_version
      );
      v_completeness := admin_private.commercial_setup_preference_apply_override_gaps_v1(
        v_completeness, draft.answers, draft.location_overrides
      );
      INSERT INTO admin_private.commercial_setup_preference_reviews (
        subscription_id, customer_id, business_id, onboarding_request_id,
        review_version, record_version, status,
        questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
        answers, uncertainty, location_overrides, completeness,
        outstanding_information, agreed_next_actions, prepared_by_staff_id,
        created_at, updated_at
      ) VALUES (
        (context ->> 'subscriptionId')::uuid,
        (context ->> 'customerId')::uuid,
        (context ->> 'businessId')::uuid,
        (context ->> 'onboardingRequestId')::uuid,
        next_review, 1, 'draft',
        draft.record_version, consultation.record_version, consultation.reviewed_questionnaire_version,
        draft.answers, draft.uncertainty, draft.location_overrides, v_completeness,
        consultation.outstanding_information, consultation.agreed_next_actions, actor,
        now_ts, now_ts
      )
      RETURNING * INTO review;
      PERFORM admin_private.commercial_setup_preference_event_v1(
        review, NULL, actor, p_request, 'prepare', 0, NULL, NULL, NULL
      );
    END IF;
    outcome := jsonb_build_object(
      'status', 'ok',
      'operation', 'prepare',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status,
      'completeness', review.completeness
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF working.id IS NULL THEN
    outcome := jsonb_build_object('status', 'stale');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF working.record_version IS DISTINCT FROM p_expected_version THEN
    outcome := jsonb_build_object('status', 'stale', 'recordVersion', working.record_version, 'reviewVersion', working.review_version);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF p_operation = 'save_draft' THEN
    IF working.status IS DISTINCT FROM 'draft' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'not_draft', 'reviewStatus', working.status);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    v_answers := COALESCE(p_payload -> 'answers', working.answers);
    v_uncertainty := COALESCE(p_payload -> 'uncertainty', working.uncertainty);
    v_overrides := COALESCE(p_payload -> 'locationOverrides', working.location_overrides);
    v_outstanding := COALESCE(nullif(p_payload ->> 'outstandingInformation', ''), working.outstanding_information);
    v_next_actions := COALESCE(nullif(p_payload ->> 'agreedNextActions', ''), working.agreed_next_actions);
    IF jsonb_typeof(v_overrides) <> 'array'
      OR NOT admin_private.commercial_setup_questionnaire_payload_ok_v1(
        v_answers, v_uncertainty, v_overrides, 'review'
      )
    THEN
      outcome := jsonb_build_object('status', 'invalid');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    override_count := jsonb_array_length(v_overrides);
    IF override_count > 0 THEN
      SELECT count(*)::integer INTO override_count
      FROM jsonb_array_elements(v_overrides) AS item(value)
      JOIN admin_private.onboarding_request_locations selected
        ON selected.location_id = (item.value ->> 'locationId')::uuid
       AND selected.onboarding_request_id = working.onboarding_request_id
      JOIN public.locations location
        ON location.id = selected.location_id
       AND location.business_id = working.business_id;
      IF override_count IS DISTINCT FROM jsonb_array_length(v_overrides) THEN
        outcome := jsonb_build_object('status', 'invalid', 'reason', 'location');
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
    END IF;
    v_completeness := admin_private.commercial_setup_preference_completeness_v1(
      v_answers, v_uncertainty, working.questionnaire_record_version, working.reviewed_questionnaire_version
    );
    v_completeness := admin_private.commercial_setup_preference_apply_override_gaps_v1(
      v_completeness, v_answers, v_overrides
    );
    UPDATE admin_private.commercial_setup_preference_reviews AS review_row
    SET record_version = working.record_version + 1,
        answers = v_answers,
        uncertainty = v_uncertainty,
        location_overrides = v_overrides,
        completeness = v_completeness,
        outstanding_information = v_outstanding,
        agreed_next_actions = v_next_actions,
        prepared_by_staff_id = actor,
        updated_at = now_ts
    WHERE review_row.id = working.id
    RETURNING * INTO review;
    PERFORM admin_private.commercial_setup_preference_event_v1(
      review, NULL, actor, p_request, 'save_draft',
      working.record_version, review.review_version, working.status, NULL
    );
    outcome := jsonb_build_object(
      'status', 'ok',
      'operation', 'save_draft',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status,
      'completeness', review.completeness
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  IF p_operation = 'publish' THEN
    IF working.status IS DISTINCT FROM 'draft' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'not_draft', 'reviewStatus', working.status);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    v_completeness := admin_private.commercial_setup_preference_completeness_v1(
      working.answers, working.uncertainty, working.questionnaire_record_version, working.reviewed_questionnaire_version
    );
    v_completeness := admin_private.commercial_setup_preference_apply_override_gaps_v1(
      v_completeness, working.answers, working.location_overrides
    );
    IF NOT COALESCE((v_completeness ->> 'publishable')::boolean, false) THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'blocking', 'completeness', v_completeness);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    UPDATE admin_private.commercial_setup_preference_reviews AS review_row
    SET status = 'ready_for_review',
        record_version = working.record_version + 1,
        completeness = v_completeness,
        published_at = now_ts,
        published_by_staff_id = actor,
        updated_at = now_ts
    WHERE review_row.id = working.id
    RETURNING * INTO review;
    PERFORM admin_private.commercial_setup_preference_event_v1(
      review, NULL, actor, p_request, 'publish',
      working.record_version, review.review_version, working.status, NULL
    );
    outcome := jsonb_build_object(
      'status', 'ok',
      'operation', 'publish',
      'reviewVersion', review.review_version,
      'recordVersion', review.record_version,
      'reviewStatus', review.status
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  -- revise: supersede change_requested working version and open a new draft.
  IF working.status IS DISTINCT FROM 'change_requested' THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'not_change_requested', 'reviewStatus', working.status);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  before_status := working.status;
  UPDATE admin_private.commercial_setup_preference_reviews AS review_row
  SET status = 'superseded',
      record_version = working.record_version + 1,
      superseded_at = now_ts,
      superseded_by_review_version = working.review_version + 1,
      updated_at = now_ts
  WHERE review_row.id = working.id
  RETURNING * INTO working;
  PERFORM admin_private.commercial_setup_preference_event_v1(
    working, NULL, actor, p_request, 'supersede',
    working.record_version - 1, working.review_version, before_status, 'revised_after_change_request'
  );
  UPDATE admin_private.commercial_setup_preference_change_requests
  SET status = 'addressed',
      addressed_at = now_ts,
      addressed_by_review_version = working.review_version + 1
  WHERE subscription_id = p_subscription
    AND status = 'open';

  SELECT COALESCE(MAX(review_version), 0) + 1 INTO next_review
  FROM admin_private.commercial_setup_preference_reviews
  WHERE subscription_id = p_subscription;
  v_completeness := admin_private.commercial_setup_preference_completeness_v1(
    working.answers, working.uncertainty, working.questionnaire_record_version, working.reviewed_questionnaire_version
  );
  v_completeness := admin_private.commercial_setup_preference_apply_override_gaps_v1(
    v_completeness, working.answers, working.location_overrides
  );
  INSERT INTO admin_private.commercial_setup_preference_reviews (
    subscription_id, customer_id, business_id, onboarding_request_id,
    review_version, record_version, status,
    questionnaire_record_version, consultation_record_version, reviewed_questionnaire_version,
    answers, uncertainty, location_overrides, completeness,
    outstanding_information, agreed_next_actions, prepared_by_staff_id,
    created_at, updated_at
  ) VALUES (
    working.subscription_id, working.customer_id, working.business_id, working.onboarding_request_id,
    next_review, 1, 'draft',
    working.questionnaire_record_version, working.consultation_record_version, working.reviewed_questionnaire_version,
    working.answers, working.uncertainty, working.location_overrides, v_completeness,
    working.outstanding_information, working.agreed_next_actions, actor,
    now_ts, now_ts
  )
  RETURNING * INTO review;
  PERFORM admin_private.commercial_setup_preference_event_v1(
    review, NULL, actor, p_request, 'revise', 0, working.review_version, NULL, 'from_change_request'
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', 'revise',
    'reviewVersion', review.review_version,
    'recordVersion', review.record_version,
    'reviewStatus', review.status,
    'supersededReviewVersion', working.review_version
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;


COMMENT ON FUNCTION public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb) IS
  'Admin prepare, save_draft, publish, or revise a preference review snapshot. Location overrides use the same required-field rules as preference adoption. Does not confirm customer preferences, write commercial_location_preferences, call Retell, allocate a number, dispatch mail, or activate a service.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_preference_review_command_v1(text, uuid, uuid, text, integer, jsonb)
  TO service_role;

COMMIT;
