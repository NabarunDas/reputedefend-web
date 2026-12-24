-- Telloya service lifecycle: Admin activation-stage controls stay out of
-- this SQL file (application code). This statement restores historical
-- Customer Portal reads after DEV operational suspension and distinguishes
-- that state from incomplete setup.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261224200000 to hosted DEV.
-- Do not apply 20261224200000 to Production.
-- Does not send mail, change provider routing, or charge a customer.
-- Does not rewrite previously applied migrations.
-- Does not restart onboarding or invalidate completed evidence.

BEGIN;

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
      'This Telloya service is suspended. New calls are paused. Historical calls, enquiries and usage remain available.'
    WHEN 'ended' THEN 'This Telloya period has ended.'
    WHEN 'unavailable' THEN 'Status temporarily unavailable.'
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_overview_v1(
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
  sess jsonb;
  customer uuid;
  selected record;
  locations jsonb;
  as_of timestamptz := pg_catalog.now();
  period_label text;
  calls_count integer := 0;
  enquiries_count integer := 0;
  usage_row record;
  calls_metric jsonb;
  enquiries_metric jsonb;
  minutes_metric jsonb;
  recent jsonb := '[]'::jsonb;
  next_action text;
  service_status text;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END;
  IF customer IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  SELECT * INTO selected
  FROM admin_private.customer_portal_telloya_resolve_location_v1(customer, p_location_selector);
  IF selected.location_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  locations := admin_private.customer_portal_telloya_location_options_v1(customer);
  service_status := selected.service_status;
  period_label := admin_private.customer_portal_telloya_period_label_v1(
    selected.period_start,
    selected.period_end
  );
  next_action := admin_private.customer_portal_telloya_next_action_v1(
    service_status,
    selected.location_name
  );

  -- LIVE gate stays closed: active/pilot only when location_status returns them
  -- (which require provision LIVE). Never invent live metrics for setup/pending.
  IF service_status IN ('setup', 'pending') THEN
    calls_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Call counts unavailable until the service is live'
    );
    enquiries_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Enquiry counts unavailable until the service is live'
    );
    minutes_metric := jsonb_build_object(
      'state', 'pending',
      'value', NULL,
      'label', 'Included minutes will appear after activation'
    );
    period_label := NULL;
  ELSIF service_status IN ('ended', 'unavailable') THEN
    calls_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Live call activity is paused while suspended'
    );
    enquiries_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Live enquiry activity is paused while suspended'
    );
    minutes_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Usage is unavailable while suspended'
    );
    IF service_status = 'ended' THEN
      calls_metric := jsonb_set(calls_metric, '{label}', to_jsonb('Call activity is unavailable for this period'::text));
      enquiries_metric := jsonb_set(enquiries_metric, '{label}', to_jsonb('Enquiry activity is unavailable for this period'::text));
      minutes_metric := jsonb_set(minutes_metric, '{label}', to_jsonb('Usage is unavailable for this period'::text));
    ELSIF service_status = 'unavailable' THEN
      calls_metric := jsonb_set(calls_metric, '{label}', to_jsonb('Call counts temporarily unavailable'::text));
      enquiries_metric := jsonb_set(enquiries_metric, '{label}', to_jsonb('Enquiry counts temporarily unavailable'::text));
      minutes_metric := jsonb_set(minutes_metric, '{label}', to_jsonb('Usage temporarily unavailable'::text));
    END IF;
  ELSIF selected.period_start IS NULL OR selected.period_end IS NULL THEN
    -- active/pilot without a recorded period: do not invent zero metrics.
    calls_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Call counts unavailable for this period'
    );
    enquiries_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Enquiry counts unavailable for this period'
    );
    minutes_metric := jsonb_build_object(
      'state', 'unavailable',
      'value', NULL,
      'label', 'Included minutes unavailable'
    );
    period_label := NULL;
  ELSE
    -- active / pilot with a recorded period: count authorized linked activity.
    SELECT count(*)::integer INTO calls_count
    FROM admin_private.commercial_usage_events event
    WHERE event.subscription_id = selected.subscription_id
      AND event.business_id = selected.business_id
      AND event.location_id = selected.location_id
      AND event.environment = p_environment
      AND event.call_scope = 'customer_phone'
      AND event.period_start = selected.period_start
      AND event.period_end = selected.period_end;

    SELECT count(*)::integer INTO enquiries_count
    FROM public.telloya_voice_leads lead
    WHERE lead.business_id = selected.business_id
      AND lead.location_id = selected.location_id
      AND lead.environment = p_environment
      AND lead.created_at >= selected.period_start
      AND lead.created_at < selected.period_end
      AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
        lead.id, lead.created_at, lead.summary, lead.finalised
      )
      AND admin_private.customer_portal_telloya_lead_authorized_v1(
        lead.environment,
        lead.provider_call_ref,
        lead.business_id,
        lead.location_id,
        selected.subscription_id
      );

    SELECT * INTO usage_row
    FROM admin_private.customer_portal_telloya_usage_minutes_v1(
      selected.subscription_id,
      selected.period_start,
      selected.period_end,
      selected.included_minutes,
      p_environment
    );

    IF calls_count = 0 THEN
      calls_metric := jsonb_build_object(
        'state', 'zero',
        'value', 0,
        'label', '0 calls this period'
      );
    ELSE
      calls_metric := jsonb_build_object(
        'state', 'ready',
        'value', calls_count,
        'label', calls_count::text || ' calls this period'
      );
    END IF;

    IF enquiries_count = 0 THEN
      enquiries_metric := jsonb_build_object(
        'state', 'zero',
        'value', 0,
        'label', '0 enquiries this period'
      );
    ELSE
      enquiries_metric := jsonb_build_object(
        'state', 'ready',
        'value', enquiries_count,
        'label', enquiries_count::text || ' enquiries this period'
      );
    END IF;

    IF selected.included_minutes IS NULL THEN
      minutes_metric := jsonb_build_object(
        'state', 'unavailable',
        'value', NULL,
        'label', 'Included minutes unavailable'
      );
    ELSE
      minutes_metric := jsonb_build_object(
        'state', 'ready',
        'value', usage_row.remaining_minutes,
        'label',
          usage_row.remaining_minutes::text
          || ' of '
          || selected.included_minutes::text
          || ' minutes remaining'
      );
    END IF;

    SELECT COALESCE(jsonb_agg(item.summary ORDER BY item.ord), '[]'::jsonb)
      INTO recent
    FROM (
      SELECT
        admin_private.customer_portal_telloya_enquiry_summary_json_v1(
          lead.id,
          lead.created_at,
          lead.caller_name,
          lead.service_requested,
          lead.incomplete,
          lead.summary,
          selected.location_name
        ) AS summary,
        row_number() OVER (ORDER BY lead.created_at DESC, lead.id DESC) AS ord
      FROM public.telloya_voice_leads lead
      WHERE lead.business_id = selected.business_id
        AND lead.location_id = selected.location_id
        AND lead.environment = p_environment
        AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
          lead.id, lead.created_at, lead.summary, lead.finalised
        )
        AND admin_private.customer_portal_telloya_lead_authorized_v1(
          lead.environment,
          lead.provider_call_ref,
          lead.business_id,
          lead.location_id,
          selected.subscription_id
        )
      ORDER BY lead.created_at DESC, lead.id DESC
      LIMIT 5
    ) item;

    IF next_action IS NULL AND EXISTS (
      SELECT 1
      FROM public.telloya_voice_leads lead
      WHERE lead.business_id = selected.business_id
        AND lead.location_id = selected.location_id
        AND lead.environment = p_environment
        AND lead.incomplete = true
        AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
          lead.id, lead.created_at, lead.summary, lead.finalised
        )
        AND admin_private.customer_portal_telloya_lead_authorized_v1(
          lead.environment, lead.provider_call_ref,
          lead.business_id, lead.location_id, selected.subscription_id
        )
    ) THEN
      next_action := 'Review incomplete enquiry captures when you can.';
    ELSIF next_action IS NULL THEN
      next_action := 'No incomplete enquiry captures for this location.';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'data', jsonb_build_object(
      'asOf', as_of,
      'status', service_status,
      'statusLabel', admin_private.customer_portal_telloya_status_label_v1(service_status),
      'nextAction', next_action,
      'businessName', selected.business_name,
      'locations', locations,
      'selectedLocationSelector', selected.location_selector,
      'planLabel', selected.plan_label,
      'callsHandled', calls_metric,
      'enquiriesCaptured', enquiries_metric,
      'minutesRemaining', minutes_metric,
      'recentEnquiries', recent,
      'periodLabel', period_label
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_calls_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text,
  p_limit integer,
  p_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  selected record;
  lim integer;
  off integer;
  total_count integer := 0;
  rows jsonb;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END;
  IF customer IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  SELECT * INTO selected
  FROM admin_private.customer_portal_telloya_resolve_location_v1(customer, p_location_selector);
  IF selected.location_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  lim := admin_private.customer_portal_telloya_clamp_limit_v1(p_limit);
  off := admin_private.customer_portal_telloya_clamp_offset_v1(p_offset);

  -- Historical call lists remain available after DEV operational suspension.
  -- Setup and pending stay unavailable. Ended, cancelled, and revoked stay unauthorized or unavailable.
  IF selected.service_status NOT IN ('active', 'pilot', 'suspended') THEN
    RETURN jsonb_build_object(
      'status', 'unavailable',
      'reason', 'service_not_active'
    );
  END IF;

  SELECT count(*)::integer INTO total_count
  FROM admin_private.commercial_usage_events event
  WHERE event.subscription_id = selected.subscription_id
    AND event.business_id = selected.business_id
    AND event.location_id = selected.location_id
    AND event.environment = p_environment
    AND event.call_scope = 'customer_phone';

  SELECT COALESCE(jsonb_agg(item.row_value ORDER BY item.ord), '[]'::jsonb)
    INTO rows
  FROM (
    SELECT
      jsonb_build_object(
        'selector', admin_private.customer_portal_telloya_call_selector_v1(event.id),
        'occurredAt', coalesce(event.ended_at, event.created_at),
        'durationSeconds', coalesce(correction.duration_seconds, event.duration_seconds),
        'locationName', selected.location_name,
        'status', call_status.status,
        'statusLabel', admin_private.customer_portal_telloya_call_status_label_v1(call_status.status)
      ) AS row_value,
      row_number() OVER (
        ORDER BY coalesce(event.ended_at, event.created_at) DESC, event.id DESC
      ) AS ord
    FROM admin_private.commercial_usage_events event
    LEFT JOIN LATERAL (
      SELECT c.duration_seconds
      FROM admin_private.commercial_usage_corrections c
      WHERE c.event_id = event.id
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 1
    ) correction ON true
    LEFT JOIN public.telloya_voice_leads lead
      ON lead.environment = event.environment
     AND lead.provider_call_ref = event.provider_call_ref
     AND lead.business_id = event.business_id
     AND lead.location_id = event.location_id
     AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
       lead.id, lead.created_at, lead.summary, lead.finalised
     )
    CROSS JOIN LATERAL (
      SELECT admin_private.customer_portal_telloya_call_status_v1(
        coalesce(correction.duration_seconds, event.duration_seconds),
        lead.incomplete,
        lead.call_status
      ) AS status
    ) call_status
    WHERE event.subscription_id = selected.subscription_id
      AND event.business_id = selected.business_id
      AND event.location_id = selected.location_id
      AND event.environment = p_environment
      AND event.call_scope = 'customer_phone'
    ORDER BY coalesce(event.ended_at, event.created_at) DESC, event.id DESC
    LIMIT lim OFFSET off
  ) item;

  RETURN jsonb_build_object(
    'status', 'ready',
    'calls', rows,
    'total', total_count,
    'limit', lim,
    'offset', off,
    'hasMore', (off + lim) < total_count
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_enquiries_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text,
  p_limit integer,
  p_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  selected record;
  lim integer;
  off integer;
  total_count integer := 0;
  rows jsonb;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END;
  IF customer IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  SELECT * INTO selected
  FROM admin_private.customer_portal_telloya_resolve_location_v1(customer, p_location_selector);
  IF selected.location_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  lim := admin_private.customer_portal_telloya_clamp_limit_v1(p_limit);
  off := admin_private.customer_portal_telloya_clamp_offset_v1(p_offset);

  IF selected.service_status NOT IN ('active', 'pilot', 'suspended') THEN
    RETURN jsonb_build_object(
      'status', 'unavailable',
      'reason', 'service_not_active'
    );
  END IF;

  SELECT count(*)::integer INTO total_count
  FROM public.telloya_voice_leads lead
  WHERE lead.business_id = selected.business_id
    AND lead.location_id = selected.location_id
    AND lead.environment = p_environment
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment,
      lead.provider_call_ref,
      lead.business_id,
      lead.location_id,
      selected.subscription_id
    );

  SELECT COALESCE(jsonb_agg(item.summary ORDER BY item.ord), '[]'::jsonb)
    INTO rows
  FROM (
    SELECT
      admin_private.customer_portal_telloya_enquiry_summary_json_v1(
        lead.id,
        lead.created_at,
        lead.caller_name,
        lead.service_requested,
        lead.incomplete,
        lead.summary,
        selected.location_name
      ) AS summary,
      row_number() OVER (ORDER BY lead.created_at DESC, lead.id DESC) AS ord
    FROM public.telloya_voice_leads lead
    WHERE lead.business_id = selected.business_id
      AND lead.location_id = selected.location_id
      AND lead.environment = p_environment
      AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
        lead.id, lead.created_at, lead.summary, lead.finalised
      )
      AND admin_private.customer_portal_telloya_lead_authorized_v1(
        lead.environment,
        lead.provider_call_ref,
        lead.business_id,
        lead.location_id,
        selected.subscription_id
      )
    ORDER BY lead.created_at DESC, lead.id DESC
    LIMIT lim OFFSET off
  ) item;

  RETURN jsonb_build_object(
    'status', 'ready',
    'enquiries', rows,
    'total', total_count,
    'limit', lim,
    'offset', off,
    'hasMore', (off + lim) < total_count
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_enquiry_v1(
  p_token_hash text,
  p_enquiry_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  match_count integer;
  active_count integer;
  lead_id uuid;
  lead_created_at timestamptz;
  lead_caller_name text;
  lead_service_requested text;
  lead_incomplete boolean;
  lead_summary text;
  lead_callback_number text;
  lead_job_location text;
  lead_callback_window text;
  lead_kind text;
  lead_follow boolean;
  lead_complete boolean;
  lead_answers jsonb;
  lead_pending boolean;
  location_name text;
  service_status text;
  summary jsonb;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END;
  IF customer IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_enquiry_selector IS NULL OR p_enquiry_selector !~ '^te-[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  SELECT count(*)::integer INTO match_count
  FROM public.telloya_voice_leads lead
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = lead.location_id
   AND loc.business_id = lead.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id) = p_enquiry_selector
    AND lead.environment = p_environment
    AND lead.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment, lead.provider_call_ref, lead.business_id, lead.location_id, loc.subscription_id
    );
  IF match_count IS DISTINCT FROM 1 THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  SELECT count(*)::integer INTO active_count
  FROM public.telloya_voice_leads lead
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = lead.location_id
   AND loc.business_id = lead.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id) = p_enquiry_selector
    AND lead.environment = p_environment
    AND loc.service_status IN ('active', 'pilot', 'suspended')
    AND lead.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment, lead.provider_call_ref, lead.business_id, lead.location_id, loc.subscription_id
    );
  IF active_count IS DISTINCT FROM 1 THEN
    RETURN jsonb_build_object('status', 'unavailable', 'reason', 'service_not_active');
  END IF;
  SELECT
    lead.id, lead.created_at, lead.caller_name, lead.service_requested, lead.incomplete,
    lead.summary, lead.callback_number, lead.job_location, lead.callback_window,
    lead.enquiry_kind, lead.follow_up_requested, lead.capture_complete, lead.captured_answers,
    lead.analysis_pending, loc.location_name, loc.service_status
  INTO
    lead_id, lead_created_at, lead_caller_name, lead_service_requested, lead_incomplete,
    lead_summary, lead_callback_number, lead_job_location, lead_callback_window,
    lead_kind, lead_follow, lead_complete, lead_answers, lead_pending, location_name, service_status
  FROM public.telloya_voice_leads lead
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = lead.location_id
   AND loc.business_id = lead.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id) = p_enquiry_selector
    AND lead.environment = p_environment
    AND loc.service_status IN ('active', 'pilot', 'suspended')
    AND lead.call_scope = 'customer_phone'
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment, lead.provider_call_ref, lead.business_id, lead.location_id, loc.subscription_id
    );
  IF lead_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
  END IF;
  summary := admin_private.customer_portal_telloya_enquiry_summary_json_v1(
    lead_id, lead_created_at, lead_caller_name, lead_service_requested,
    lead_incomplete, lead_summary, location_name
  );
  RETURN jsonb_build_object(
    'status', 'ready',
    'enquiry', summary || jsonb_build_object(
      'callbackNumber', lead_callback_number,
      'jobLocation', lead_job_location,
      'callbackWindow', lead_callback_window,
      'summary', CASE WHEN lead_summary = 'redacted' THEN NULL ELSE lead_summary END,
      'enquiryKind', lead_kind,
      'followUpRequested', lead_follow,
      'captureComplete', lead_complete,
      'analysisPending', lead_pending,
      'capturedAnswers', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'key', ans.key,
          'label', COALESCE(field.field_label, ans.key),
          'value', ans.value
        ) ORDER BY ans.key)
        FROM jsonb_each_text(COALESCE(lead_answers, '{}'::jsonb)) AS ans(key, value)
        LEFT JOIN admin_private.telloya_approved_extraction_fields field
          ON field.location_id = (
            SELECT lead.location_id FROM public.telloya_voice_leads lead WHERE lead.id = lead_id
          )
         AND field.field_key = ans.key
      ), '[]'::jsonb)
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_usage_v1(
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
  sess jsonb;
  customer uuid;
  selected record;
  as_of timestamptz := pg_catalog.now();
  period_label text;
  usage_row record;
  metric_state text;
  notes jsonb;
  overage_note text;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END;
  IF customer IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  SELECT * INTO selected
  FROM admin_private.customer_portal_telloya_resolve_location_v1(customer, p_location_selector);
  IF selected.location_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  period_label := coalesce(
    admin_private.customer_portal_telloya_period_label_v1(selected.period_start, selected.period_end),
    'Not started'
  );

  IF selected.service_status IN ('setup', 'pending') THEN
    metric_state := 'pending';
    notes := jsonb_build_array(
      'Included minutes come from the accepted offer.',
      'Usage totals appear after the service is active and eligible calls are recorded.',
      'Minutes are subscription-wide for this environment/lane; location call and enquiry counts remain location-scoped.'
    );
    RETURN jsonb_build_object(
      'status', 'ready',
      'usage', jsonb_build_object(
        'asOf', as_of,
        'periodLabel', period_label,
        'includedMinutes', selected.included_minutes,
        'usedMinutes', NULL,
        'remainingMinutes', NULL,
        'metricState', metric_state,
        'overageOptIn', selected.overage_opt_in,
        'overageRateMinor', selected.overage_rate_minor,
        'overageCapMinor', selected.overage_cap_minor,
        'notes', notes
      )
    );
  END IF;

  IF selected.service_status IN ('ended', 'unavailable') THEN
    metric_state := 'unavailable';
    notes := jsonb_build_array(
      CASE selected.service_status
        WHEN 'ended' THEN 'Usage is unavailable for this ended Telloya period.'
        ELSE 'Usage is temporarily unavailable.'
      END,
      'Minutes are subscription-wide for this environment/lane; location call and enquiry counts remain location-scoped.'
    );
    RETURN jsonb_build_object(
      'status', 'ready',
      'usage', jsonb_build_object(
        'asOf', as_of,
        'periodLabel', period_label,
        'includedMinutes', selected.included_minutes,
        'usedMinutes', NULL,
        'remainingMinutes', NULL,
        'metricState', metric_state,
        'overageOptIn', selected.overage_opt_in,
        'overageRateMinor', selected.overage_rate_minor,
        'overageCapMinor', selected.overage_cap_minor,
        'notes', notes
      )
    );
  END IF;

  SELECT * INTO usage_row
  FROM admin_private.customer_portal_telloya_usage_minutes_v1(
    selected.subscription_id,
    selected.period_start,
    selected.period_end,
    selected.included_minutes,
    p_environment
  );

  IF selected.period_start IS NULL OR selected.period_end IS NULL OR selected.included_minutes IS NULL THEN
    metric_state := 'unavailable';
  ELSIF usage_row.used_minutes = 0 THEN
    metric_state := 'zero';
  ELSE
    metric_state := 'ready';
  END IF;

  notes := jsonb_build_array(
    'Used minutes reflect eligible customer calls after recorded corrections.',
    'Open reservations are not treated as final usage.',
    'Unused minutes do not roll over.',
    'Minutes are subscription-wide for this environment/lane; location call and enquiry counts remain location-scoped.'
  );

  IF selected.overage_opt_in IS TRUE AND selected.overage_rate_minor IS NOT NULL THEN
    IF selected.overage_cap_minor IS NOT NULL THEN
      overage_note :=
        'Extra minutes are authorised at the recorded overage rate up to a recorded monthly cap. The cap is not a committed charge.';
    ELSE
      overage_note := 'Extra minutes are authorised at the recorded overage rate.';
    END IF;
    notes := notes || jsonb_build_array(overage_note);
  ELSIF selected.overage_opt_in IS FALSE THEN
    notes := notes || jsonb_build_array('Additional minutes are not authorised on this offer.');
  END IF;

  IF selected.service_status = 'suspended' THEN
    notes := jsonb_build_array(
      'New calls are paused while this Telloya service is suspended. Recorded usage is unchanged.'
    ) || notes;
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'usage', jsonb_build_object(
      'asOf', as_of,
      'periodLabel', period_label,
      'includedMinutes', selected.included_minutes,
      'usedMinutes', usage_row.used_minutes,
      'remainingMinutes', usage_row.remaining_minutes,
      'metricState', metric_state,
      'overageOptIn', selected.overage_opt_in,
      'overageRateMinor', selected.overage_rate_minor,
      'overageCapMinor', selected.overage_cap_minor,
      'notes', notes
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

COMMIT;
