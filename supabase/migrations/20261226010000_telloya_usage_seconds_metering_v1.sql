BEGIN;
-- Accurate customer allowance metering in eligible seconds.
-- Source-only. appliedToDev stays false until a human applies this file.
-- containsDataChange is true: existing reservation rows are backfilled
-- (reserved_seconds = reserved_minutes * 60). Warning used_seconds stays
-- nullable and is not invented from rounded minutes.
-- Do not apply 20261226010000 to hosted DEV.
-- Do not apply 20261226010000 to Production.
-- Additive. Does not rewrite 20261225240000 on disk. Does not rewrite
-- historical usage rows. Does not change plan prices, allowances, overage
-- rates, consent, or contractual charging. Automated overage charging stays
-- disabled. Provider billing units remain stored separately from customer
-- allowance consumption. Does not disconnect a connected call. Does not
-- require Asterisk or VoIPline reconfiguration. Does not initiate a charge
-- or a telephone call.

-- ---------------------------------------------------------------------------
-- Schema: reservation seconds and warning seconds (historical rows untouched)
-- ---------------------------------------------------------------------------

ALTER TABLE admin_private.telloya_managed_routing_reservations
  ADD COLUMN IF NOT EXISTS reserved_seconds integer;

UPDATE admin_private.telloya_managed_routing_reservations
SET reserved_seconds = reserved_minutes * 60
WHERE reserved_seconds IS NULL
  AND reserved_minutes IS NOT NULL;

ALTER TABLE admin_private.telloya_managed_routing_reservations
  ALTER COLUMN reserved_seconds SET DEFAULT 60;

ALTER TABLE admin_private.telloya_managed_routing_reservations
  ALTER COLUMN reserved_seconds SET NOT NULL;

ALTER TABLE admin_private.telloya_managed_routing_reservations
  DROP CONSTRAINT IF EXISTS telloya_managed_routing_reservations_seconds_check;

ALTER TABLE admin_private.telloya_managed_routing_reservations
  ADD CONSTRAINT telloya_managed_routing_reservations_seconds_check
  CHECK (reserved_seconds >= 0 AND reserved_seconds <= 10800);

ALTER TABLE admin_private.telloya_managed_routing_warnings
  ADD COLUMN IF NOT EXISTS used_seconds integer;

ALTER TABLE admin_private.telloya_managed_routing_warnings
  DROP CONSTRAINT IF EXISTS telloya_managed_routing_warnings_used_seconds_check;

ALTER TABLE admin_private.telloya_managed_routing_warnings
  ADD CONSTRAINT telloya_managed_routing_warnings_used_seconds_check
  CHECK (used_seconds IS NULL OR used_seconds >= 0);

-- ---------------------------------------------------------------------------
-- Duration presentation
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.telloya_format_duration_v1(p_seconds integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_seconds IS NULL OR p_seconds < 0 THEN NULL
    WHEN p_seconds < 60 THEN p_seconds::text || ' sec'
    WHEN (p_seconds % 60) = 0 THEN (p_seconds / 60)::text || ' min'
    ELSE (p_seconds / 60)::text || ' min ' || (p_seconds % 60)::text || ' sec'
  END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_format_duration_v1(integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Managed routing: consume SUM(billable_seconds), not SUM(ceil minutes)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_used_seconds_v1(
  p_subscription uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(sum(usage.billable_seconds), 0)::integer
  FROM admin_private.telloya_managed_routing_usage usage
  WHERE usage.subscription_id = p_subscription
    AND usage.billing_period_start = p_period_start
    AND usage.billing_period_end = p_period_end;
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_reserved_seconds_v1(
  p_subscription uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(sum(reservation.reserved_seconds), 0)::integer
  FROM admin_private.telloya_managed_routing_reservations reservation
  WHERE reservation.subscription_id = p_subscription
    AND reservation.billing_period_start = p_period_start
    AND reservation.billing_period_end = p_period_end
    AND reservation.state = 'open'
    AND reservation.expires_at > pg_catalog.now();
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_used_minutes_v1(
  p_subscription uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (admin_private.telloya_managed_routing_used_seconds_v1(
    p_subscription, p_period_start, p_period_end
  ) / 60);
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_reserved_minutes_v1(
  p_subscription uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (admin_private.telloya_managed_routing_reserved_seconds_v1(
    p_subscription, p_period_start, p_period_end
  ) / 60);
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_used_seconds_v1(uuid, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_reserved_seconds_v1(uuid, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_used_minutes_v1(uuid, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_reserved_minutes_v1(uuid, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_managed_routing_used_seconds_v1(uuid, timestamptz, timestamptz) IS
  'Customer mobile-routing allowance consumption as the sum of eligible billable seconds. Provider ceil-minutes stay on the raw row and are not used here.';

-- ---------------------------------------------------------------------------
-- AI receptionist: remaining from exact accumulated seconds
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS admin_private.customer_portal_telloya_usage_minutes_v1(uuid, timestamptz, timestamptz, integer, text);

CREATE FUNCTION admin_private.customer_portal_telloya_usage_minutes_v1(
  p_subscription_id uuid,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_included_minutes integer,
  p_environment text
)
RETURNS TABLE (
  used_minutes integer,
  remaining_minutes integer,
  used_seconds integer,
  remaining_seconds integer,
  included_seconds integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    CASE
      WHEN p_period_start IS NULL OR p_period_end IS NULL THEN NULL
      ELSE (seconds.used_seconds / 60)
    END AS used_minutes,
    CASE
      WHEN p_period_start IS NULL OR p_period_end IS NULL OR p_included_minutes IS NULL THEN NULL
      ELSE GREATEST((p_included_minutes * 60 - seconds.used_seconds) / 60, 0)
    END AS remaining_minutes,
    CASE
      WHEN p_period_start IS NULL OR p_period_end IS NULL THEN NULL
      ELSE seconds.used_seconds
    END AS used_seconds,
    CASE
      WHEN p_period_start IS NULL OR p_period_end IS NULL OR p_included_minutes IS NULL THEN NULL
      ELSE GREATEST(p_included_minutes * 60 - seconds.used_seconds, 0)
    END AS remaining_seconds,
    CASE
      WHEN p_included_minutes IS NULL THEN NULL
      ELSE p_included_minutes * 60
    END AS included_seconds
  FROM (
    SELECT CASE
      WHEN p_period_start IS NULL
        OR p_period_end IS NULL
        OR p_subscription_id IS NULL
        OR p_environment IS NULL
        OR p_environment NOT IN ('dev', 'production')
      THEN 0
      ELSE admin_private.customer_portal_telloya_usage_customer_seconds_v1(
        p_subscription_id,
        p_period_start,
        p_period_end,
        p_environment
      )
    END AS used_seconds
  ) seconds;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_usage_minutes_v1(
  uuid, timestamptz, timestamptz, integer, text
) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.customer_portal_telloya_usage_minutes_v1(uuid, timestamptz, timestamptz, integer, text) IS
  'Customer AI allowance from eligible seconds. used_minutes/remaining_minutes are whole-minute floors for backward compatibility. used_seconds and remaining_seconds are authoritative.';

-- ---------------------------------------------------------------------------
-- Private usage projection: seconds fields, 80% from seconds
-- ---------------------------------------------------------------------------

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
  included_seconds integer;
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
  IF admin_private.customer_portal_telloya_historical_access_v1(selected.raw_status, selected.service_status, selected.entitlement_id) = 'unauthorized' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  period_label := coalesce(
    admin_private.customer_portal_telloya_period_label_v1(selected.period_start, selected.period_end),
    'Not started'
  );
  included_seconds := CASE
    WHEN selected.included_minutes IS NULL THEN NULL
    ELSE selected.included_minutes * 60
  END;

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
        'includedSeconds', included_seconds,
        'usedSeconds', NULL,
        'remainingSeconds', NULL,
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
        'includedSeconds', included_seconds,
        'usedSeconds', NULL,
        'remainingSeconds', NULL,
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
  ELSIF coalesce(usage_row.used_seconds, 0) = 0 THEN
    metric_state := 'zero';
  ELSE
    metric_state := 'ready';
  END IF;

  notes := jsonb_build_array(
    'Used time reflects eligible customer calls after recorded corrections, counted in seconds.',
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

  IF metric_state = 'ready'
    AND included_seconds IS NOT NULL
    AND usage_row.used_seconds IS NOT NULL
    AND usage_row.used_seconds >= (included_seconds * 8 / 10)
    AND usage_row.used_seconds < included_seconds
  THEN
    notes := notes || jsonb_build_array(
      'You have used 80% of this period''s included AI receptionist allowance.'
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'usage', jsonb_build_object(
      'asOf', as_of,
      'periodLabel', period_label,
      'includedMinutes', selected.included_minutes,
      'usedMinutes', usage_row.used_minutes,
      'remainingMinutes', usage_row.remaining_minutes,
      'includedSeconds', usage_row.included_seconds,
      'usedSeconds', usage_row.used_seconds,
      'remainingSeconds', usage_row.remaining_seconds,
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

-- ---------------------------------------------------------------------------
-- Public usage: routing seconds, 80% from included seconds
-- ---------------------------------------------------------------------------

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
  used_seconds integer;
  included_seconds integer;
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
  included_seconds := managed.routing_minutes * 60;
  IF metric_state = 'pending' OR selected.period_start IS NULL OR selected.period_end IS NULL THEN
    used_seconds := NULL;
    used := NULL;
  ELSE
    used_seconds := admin_private.telloya_managed_routing_used_seconds_v1(
      selected.subscription_id, selected.period_start, selected.period_end
    );
    used := used_seconds / 60;
  END IF;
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
      WHEN used_seconds IS NULL THEN NULL
      ELSE greatest(included_seconds - used_seconds, 0) / 60
    END,
    'routingIncludedSeconds', included_seconds,
    'routingUsedSeconds', used_seconds,
    'routingRemainingSeconds', CASE
      WHEN used_seconds IS NULL THEN NULL
      ELSE greatest(included_seconds - used_seconds, 0)
    END,
    'routingPeriodEnd', period_end,
    'destinationMobileMasked', masked
  );
  notes := coalesce(result -> 'usage' -> 'notes', '[]'::jsonb);
  IF metric_state IS DISTINCT FROM 'pending' AND used_seconds IS NOT NULL AND used_seconds >= included_seconds THEN
    notes := notes || jsonb_build_array(
      'Your included mobile routing minutes have been used. Calls to your business number are now going directly to your Telloya AI receptionist, subject to your remaining AI allowance.'
    );
  ELSIF metric_state IS DISTINCT FROM 'pending' AND used_seconds IS NOT NULL AND used_seconds >= (included_seconds * 8 / 10) THEN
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

-- ---------------------------------------------------------------------------
-- Overview remaining label uses exact leftover seconds
-- ---------------------------------------------------------------------------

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
  IF admin_private.customer_portal_telloya_historical_access_v1(selected.raw_status, selected.service_status, selected.entitlement_id) = 'unauthorized' THEN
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
        'state', CASE WHEN coalesce(usage_row.used_seconds, 0) = 0 THEN 'zero' ELSE 'ready' END,
        'value', usage_row.remaining_minutes,
        'label',
          coalesce(admin_private.telloya_format_duration_v1(usage_row.remaining_seconds), usage_row.remaining_minutes::text)
          || ' of '
          || selected.included_minutes::text
          || ' min remaining'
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

-- ---------------------------------------------------------------------------
-- Decision: remaining seconds, reserve leftover when under one minute
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_decision_v1(
  p_number_e164 text,
  p_call_id text,
  p_reserve_minutes integer DEFAULT 1
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  managed admin_private.commercial_offer_managed_number;
  setup admin_private.telloya_managed_number_setup;
  sub public.commercial_subscriptions;
  existing admin_private.telloya_managed_routing_reservations;
  used integer;
  reserved integer;
  used_seconds integer;
  reserved_seconds integer;
  included_seconds integer;
  remaining_seconds integer;
  request_seconds integer;
  reserve_seconds integer;
  inserted integer;
  decision text;
  reason text;
  eligibility text;
  subscription uuid;
BEGIN
  IF p_number_e164 IS NULL OR p_number_e164 !~ '^\+[1-9][0-9]{7,14}$'
    OR p_call_id IS NULL OR char_length(p_call_id) < 8 OR char_length(p_call_id) > 128
    OR p_reserve_minutes IS NULL OR p_reserve_minutes < 1 OR p_reserve_minutes > 180
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT recorded.subscription_id INTO subscription
  FROM admin_private.telloya_managed_number_setup recorded
  WHERE recorded.assigned_number_e164 = p_number_e164;
  IF subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number', 'decision', 'ai_receptionist');
  END IF;

  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = subscription FOR UPDATE;
  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup
  WHERE subscription_id = subscription
  FOR UPDATE;
  SELECT * INTO managed FROM admin_private.commercial_offer_managed_number WHERE subscription_id = subscription;
  IF managed.subscription_id IS NULL OR sub.id IS NULL OR setup.assigned_number_e164 IS DISTINCT FROM p_number_e164 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number', 'decision', 'ai_receptionist');
  END IF;

  PERFORM 1
  FROM admin_private.telloya_location_operational_releases release
  WHERE release.subscription_id = sub.id
    AND release.revoked_at IS NULL
  FOR UPDATE;

  PERFORM admin_private.telloya_managed_release_expired_reservations_v1(sub.id);

  SELECT * INTO existing
  FROM admin_private.telloya_managed_routing_reservations
  WHERE subscription_id = sub.id
    AND call_id = p_call_id
    AND state = 'open'
  FOR UPDATE;

  IF existing.id IS NOT NULL AND existing.expires_at > pg_catalog.now() THEN
    RETURN jsonb_build_object(
      'status', 'ready',
      'decision', 'ring_mobile',
      'reason', 'connected_call_continues',
      'subscriptionId', sub.id,
      'destinationMobileE164', setup.destination_mobile_e164,
      'usedMinutes', admin_private.telloya_managed_routing_used_minutes_v1(sub.id, existing.billing_period_start, existing.billing_period_end),
      'reservedMinutes', admin_private.telloya_managed_routing_reserved_minutes_v1(sub.id, existing.billing_period_start, existing.billing_period_end),
      'includedMinutes', managed.routing_minutes,
      'usedSeconds', admin_private.telloya_managed_routing_used_seconds_v1(sub.id, existing.billing_period_start, existing.billing_period_end),
      'reservedSeconds', admin_private.telloya_managed_routing_reserved_seconds_v1(sub.id, existing.billing_period_start, existing.billing_period_end),
      'includedSeconds', managed.routing_minutes * 60,
      'disconnectConnectedCall', false
    );
  END IF;

  eligibility := admin_private.telloya_managed_routing_eligibility_v1(sub.id);
  IF eligibility IS NOT NULL THEN
    RETURN jsonb_build_object(
      'status', 'ready',
      'decision', 'ai_receptionist',
      'reason', eligibility,
      'subscriptionId', sub.id,
      'destinationMobileE164', setup.destination_mobile_e164,
      'usedMinutes', 0,
      'reservedMinutes', 0,
      'includedMinutes', managed.routing_minutes,
      'usedSeconds', 0,
      'reservedSeconds', 0,
      'includedSeconds', managed.routing_minutes * 60,
      'disconnectConnectedCall', false
    );
  END IF;

  IF setup.assigned_number_e164 IS DISTINCT FROM p_number_e164
    OR NOT setup.destination_verified
    OR setup.destination_mobile_e164 IS NULL
  THEN
    RETURN jsonb_build_object(
      'status', 'ready',
      'decision', 'ai_receptionist',
      'reason', 'connection_unverified',
      'subscriptionId', sub.id,
      'disconnectConnectedCall', false
    );
  END IF;

  used_seconds := admin_private.telloya_managed_routing_used_seconds_v1(sub.id, sub.current_period_start, sub.current_period_end);
  reserved_seconds := admin_private.telloya_managed_routing_reserved_seconds_v1(sub.id, sub.current_period_start, sub.current_period_end);
  included_seconds := managed.routing_minutes * 60;
  used := used_seconds / 60;
  reserved := reserved_seconds / 60;
  remaining_seconds := included_seconds - used_seconds - reserved_seconds;
  request_seconds := p_reserve_minutes * 60;
  IF remaining_seconds > 0 THEN
    decision := 'ring_mobile';
    reason := 'allowance_available';
    reserve_seconds := LEAST(request_seconds, remaining_seconds);
    INSERT INTO admin_private.telloya_managed_routing_reservations (
      call_id, subscription_id, number_e164, billing_period_start, billing_period_end,
      reserved_minutes, reserved_seconds, state, expires_at
    ) VALUES (
      p_call_id, sub.id, p_number_e164, sub.current_period_start, sub.current_period_end,
      GREATEST(p_reserve_minutes, 1), reserve_seconds, 'open', pg_catalog.now() + interval '15 minutes'
    )
    ON CONFLICT (subscription_id, call_id) WHERE state = 'open' DO NOTHING;
    GET DIAGNOSTICS inserted = ROW_COUNT;
    IF inserted > 0 THEN
      reserved_seconds := reserved_seconds + reserve_seconds;
      reserved := reserved_seconds / 60;
    ELSE
      SELECT * INTO existing
      FROM admin_private.telloya_managed_routing_reservations
      WHERE subscription_id = sub.id
        AND call_id = p_call_id
        AND state = 'open'
      FOR UPDATE;
      IF existing.id IS NOT NULL AND existing.expires_at > pg_catalog.now() THEN
        decision := 'ring_mobile';
        reason := 'connected_call_continues';
        reserved_seconds := admin_private.telloya_managed_routing_reserved_seconds_v1(sub.id, existing.billing_period_start, existing.billing_period_end);
        reserved := reserved_seconds / 60;
      ELSE
        decision := 'ai_receptionist';
        reason := 'routing_exhausted_ai_available';
      END IF;
    END IF;
  ELSE
    decision := 'ai_receptionist';
    reason := 'routing_exhausted_ai_available';
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'decision', decision,
    'reason', reason,
    'subscriptionId', sub.id,
    'destinationMobileE164', setup.destination_mobile_e164,
    'usedMinutes', used,
    'reservedMinutes', reserved,
    'includedMinutes', managed.routing_minutes,
    'usedSeconds', used_seconds,
    'reservedSeconds', reserved_seconds,
    'includedSeconds', included_seconds,
    'disconnectConnectedCall', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_decision_v1(text, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_decision_v1(text, text, integer)
  TO service_role;

-- ---------------------------------------------------------------------------
-- Ingest: store provider ceil-minutes, consume seconds, warn from seconds
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_ingest_result_v1(
  p_duplicate boolean,
  p_event_minutes integer,
  p_event_seconds integer,
  p_used_seconds integer,
  p_included_seconds integer
) RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'status', 'success',
    'duplicate', p_duplicate,
    'minutes', p_event_minutes,
    'billableSeconds', p_event_seconds,
    'usedMinutes', p_used_seconds / 60,
    'usedSeconds', p_used_seconds,
    'includedSeconds', p_included_seconds,
    'remainingSeconds', greatest(p_included_seconds - p_used_seconds, 0),
    'overageCharged', false
  );
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_ingest_result_v1(
  boolean, integer, integer, integer, integer
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_ingest_v1(
  p_event_id text,
  p_subscription uuid,
  p_number_e164 text,
  p_billable_seconds integer,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_call_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  minutes integer;
  existing admin_private.telloya_managed_routing_usage;
  inserted_event text;
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  managed admin_private.commercial_offer_managed_number;
  reservation admin_private.telloya_managed_routing_reservations;
  period_start timestamptz;
  period_end timestamptz;
  used integer;
  used_seconds integer;
  included_seconds integer;
  number_e164 text;
  leg_outcome text;
BEGIN
  number_e164 := admin_private.telloya_uk_e164_v1(p_number_e164);
  IF p_event_id IS NULL OR char_length(p_event_id) < 8 OR char_length(p_event_id) > 128
    OR p_subscription IS NULL
    OR number_e164 IS NULL
    OR p_billable_seconds IS NULL OR p_billable_seconds < 0 OR p_billable_seconds > 86400
    OR p_started_at IS NULL OR p_ended_at IS NULL OR p_ended_at < p_started_at
    OR (p_call_id IS NOT NULL AND (char_length(p_call_id) < 8 OR char_length(p_call_id) > 128))
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  PERFORM admin_private.telloya_managed_routing_lock_v1(p_subscription);
  SELECT leg.outcome INTO leg_outcome
  FROM admin_private.telloya_managed_routing_leg_events leg
  WHERE leg.event_id = p_event_id;
  IF leg_outcome = 'ai' THEN
    RETURN jsonb_build_object(
      'status', 'success',
      'duplicate', false,
      'minutes', 0,
      'usedMinutes', 0,
      'usedSeconds', 0,
      'overageCharged', false
    );
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing_subscription');
  END IF;
  SELECT * INTO managed FROM admin_private.commercial_offer_managed_number
  WHERE commercial_offer_managed_number.subscription_id = p_subscription;
  IF managed.subscription_id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;

  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup
  WHERE subscription_id = p_subscription;
  IF setup.assigned_number_e164 IS DISTINCT FROM number_e164 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'number_mismatch');
  END IF;

  PERFORM 1
  FROM admin_private.commercial_telephone_test_sessions session
  WHERE session.subscription_id = p_subscription
    AND session.allocated_e164 = number_e164
  ORDER BY session.id
  FOR UPDATE;

  PERFORM admin_private.telloya_managed_release_expired_reservations_v1(p_subscription);

  minutes := ceil(p_billable_seconds::numeric / 60.0)::integer;
  IF p_billable_seconds > 0 AND NOT admin_private.telloya_managed_routing_allowance_authorised_v1(
    p_subscription, number_e164, p_call_id
  ) THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'admission_required',
      'minutes', 0,
      'usedSeconds', 0,
      'overageCharged', false
    );
  END IF;

  SELECT * INTO existing FROM admin_private.telloya_managed_routing_usage usage WHERE usage.event_id = p_event_id;
  IF existing.event_id IS NOT NULL THEN
    IF existing.subscription_id IS DISTINCT FROM p_subscription
      OR existing.number_e164 IS DISTINCT FROM number_e164
      OR existing.billable_seconds IS DISTINCT FROM p_billable_seconds
      OR existing.call_id IS DISTINCT FROM p_call_id
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    used_seconds := admin_private.telloya_managed_routing_used_seconds_v1(
      existing.subscription_id, existing.billing_period_start, existing.billing_period_end
    );
    included_seconds := managed.routing_minutes * 60;
    RETURN admin_private.telloya_managed_routing_ingest_result_v1(
      true,
      existing.billable_minutes,
      existing.billable_seconds,
      used_seconds,
      included_seconds
    );
  END IF;

  IF p_call_id IS NOT NULL THEN
    SELECT * INTO reservation
    FROM admin_private.telloya_managed_routing_reservations
    WHERE subscription_id = p_subscription
      AND call_id = p_call_id
      AND state = 'open'
    FOR UPDATE;
    IF reservation.id IS NULL THEN
      SELECT * INTO reservation
      FROM admin_private.telloya_managed_routing_reservations
      WHERE subscription_id = p_subscription
        AND call_id = p_call_id
      ORDER BY created_at DESC, id DESC
      LIMIT 1
      FOR UPDATE;
    END IF;
  END IF;

  IF reservation.id IS NOT NULL THEN
    IF reservation.number_e164 IS DISTINCT FROM number_e164 THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'number_mismatch');
    END IF;
    period_start := reservation.billing_period_start;
    period_end := reservation.billing_period_end;
  ELSE
    IF sub.current_period_start IS NULL OR sub.current_period_end IS NULL THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'period_closed');
    END IF;
    period_start := sub.current_period_start;
    period_end := sub.current_period_end;
  END IF;

  INSERT INTO admin_private.telloya_managed_routing_usage (
    event_id, subscription_id, number_e164, call_id, billing_period_start, billing_period_end,
    billable_seconds, billable_minutes, started_at, ended_at
  ) VALUES (
    p_event_id, p_subscription, number_e164, p_call_id, period_start, period_end,
    p_billable_seconds, minutes, p_started_at, p_ended_at
  )
  ON CONFLICT (event_id) DO NOTHING
  RETURNING telloya_managed_routing_usage.event_id INTO inserted_event;
  IF inserted_event IS NULL THEN
    SELECT * INTO existing FROM admin_private.telloya_managed_routing_usage usage WHERE usage.event_id = p_event_id;
    IF existing.event_id IS NOT NULL THEN
      IF existing.subscription_id IS DISTINCT FROM p_subscription
        OR existing.number_e164 IS DISTINCT FROM number_e164
        OR existing.billable_seconds IS DISTINCT FROM p_billable_seconds
        OR existing.call_id IS DISTINCT FROM p_call_id
      THEN
        RETURN jsonb_build_object('status', 'conflict');
      END IF;
      used_seconds := admin_private.telloya_managed_routing_used_seconds_v1(
        existing.subscription_id, existing.billing_period_start, existing.billing_period_end
      );
      included_seconds := managed.routing_minutes * 60;
      RETURN admin_private.telloya_managed_routing_ingest_result_v1(
        true,
        existing.billable_minutes,
        existing.billable_seconds,
        used_seconds,
        included_seconds
      );
    END IF;
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF reservation.id IS NOT NULL AND reservation.state = 'open' THEN
    UPDATE admin_private.telloya_managed_routing_reservations
    SET state = 'consumed',
        released_at = pg_catalog.now(),
        settled_event_id = p_event_id
    WHERE id = reservation.id
      AND state = 'open';
  END IF;

  used_seconds := admin_private.telloya_managed_routing_used_seconds_v1(p_subscription, period_start, period_end);
  used := used_seconds / 60;
  included_seconds := managed.routing_minutes * 60;
  IF used_seconds >= (included_seconds * 8 / 10) THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes, used_seconds
    ) VALUES (p_subscription, period_start, 'warn_80', used, used_seconds)
    ON CONFLICT (subscription_id, billing_period_start, threshold) DO UPDATE
    SET used_minutes = EXCLUDED.used_minutes,
        used_seconds = EXCLUDED.used_seconds
    WHERE admin_private.telloya_managed_routing_warnings.used_seconds IS NULL;
  END IF;
  IF used_seconds >= included_seconds THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes, used_seconds
    ) VALUES (p_subscription, period_start, 'exhausted_100', used, used_seconds)
    ON CONFLICT (subscription_id, billing_period_start, threshold) DO UPDATE
    SET used_minutes = EXCLUDED.used_minutes,
        used_seconds = EXCLUDED.used_seconds
    WHERE admin_private.telloya_managed_routing_warnings.used_seconds IS NULL;
  END IF;
  RETURN admin_private.telloya_managed_routing_ingest_result_v1(
    false,
    minutes,
    p_billable_seconds,
    used_seconds,
    included_seconds
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text) IS
  'Operational mobile-leg ingest. minutes and billableSeconds are this event. usedSeconds is cumulative period allowance. Duplicate retries return the same contract without consuming further allowance. Customer allowance uses billable seconds. minutes remains the provider ceil unit stored on the row. AI-fallback outcomes do not write customer routing seconds. overageCharged is always false.';

COMMIT;
