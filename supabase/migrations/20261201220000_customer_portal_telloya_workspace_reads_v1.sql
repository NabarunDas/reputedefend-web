BEGIN;

-- CUSTOMER-PORTAL TELLOYA WORKSPACE READS v1.
-- Repository source only. Do not apply to hosted DEV or Production.
-- Do not replay this file. containsDataChange is false. safeToReplay is false.
--
-- Read-only projections for the Customer Portal Telloya workspace:
-- overview, calls, enquiries, enquiry detail, usage, and settings.
-- Creates no customer, subscription, payment, entitlement, allocation,
-- provision, lead, usage, admission, or Stripe rows. Does not grant or
-- activate a service. Does not open service_provisions.state = LIVE.
-- Does not expose provider_call_ref, UUIDs, Stripe ids, receipts,
-- recordings, or transcripts.
--
-- Opaque selectors:
--   location  'tl-' || encode(digest(location.id::text, 'sha256'), 'hex')
--   enquiry   'te-' || encode(digest(lead.id::text, 'sha256'), 'hex')
--   call      'tc-' || encode(digest(usage_event.id::text, 'sha256'), 'hex')
--
-- Ownership: verified business_memberships AND commercial_subscriptions.customer_id
-- must equal the session customer. Locations with more than one distinct owned
-- subscription_id fail closed (excluded). Ranking among entitlements of the
-- same subscription remains allowed.
--
-- Environment: every public/private RPC takes trusted p_environment in
-- ('dev','production'). Unknown lanes return unauthorized. Usage events,
-- admissions, lead joins, counts, and corrections are filtered to that lane.
-- Never mix lanes.
--
-- Retention read cutoff: lead.created_at >= now() - interval '90 days',
-- summary IS DISTINCT FROM 'redacted', no open legal hold, and
-- lead.finalised = true (incomplete finalised leads still surface via incomplete).
--
-- Authority: TELLOYA entitlements on VOICE commercial_subscriptions. Enquiries
-- require a matching customer_phone usage event or admitted/bound admission for
-- the same environment and provider_call_ref owned by an authorized
-- subscription. admin_web_qa is excluded. Usage minutes are subscription-wide
-- for the requested environment/lane; location call/enquiry counts stay
-- location-scoped.

-- ---------------------------------------------------------------------------
-- Opaque selectors
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_location_selector_v1(p_location uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'tl-' || encode(extensions.digest(p_location::text, 'sha256'), 'hex');
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_enquiry_selector_v1(p_lead uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'te-' || encode(extensions.digest(p_lead::text, 'sha256'), 'hex');
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_call_selector_v1(p_event uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'tc-' || encode(extensions.digest(p_event::text, 'sha256'), 'hex');
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_location_selector_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_enquiry_selector_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_call_selector_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- UI status / label helpers
-- ---------------------------------------------------------------------------

-- Map location_status raw values onto TelloyaServiceStatus for the workspace UI.
CREATE FUNCTION admin_private.customer_portal_telloya_service_status_v1(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_raw
    WHEN 'active' THEN 'active'
    WHEN 'pilot' THEN 'pilot'
    WHEN 'setup' THEN 'setup'
    WHEN 'ready_for_provider' THEN 'pending'
    WHEN 'pending' THEN 'pending'
    WHEN 'suspended' THEN 'suspended'
    WHEN 'expired' THEN 'ended'
    WHEN 'cancelled' THEN 'ended'
    WHEN 'unavailable' THEN 'unavailable'
    ELSE 'unavailable'
  END;
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_status_label_v1(p_status text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_status
    WHEN 'active' THEN 'Active'
    WHEN 'pilot' THEN 'Pilot'
    WHEN 'setup' THEN 'Setup in progress'
    WHEN 'pending' THEN 'Pending activation'
    WHEN 'suspended' THEN 'Suspended'
    WHEN 'ended' THEN 'Ended'
    WHEN 'unavailable' THEN 'Unavailable'
    ELSE 'Unavailable'
  END;
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_next_action_v1(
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
    WHEN 'pilot' THEN 'This pilot is open until its approved end.'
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

CREATE FUNCTION admin_private.customer_portal_telloya_period_label_v1(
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
    ELSE
      to_char(p_start AT TIME ZONE 'UTC', 'FMDD')
      || chr(8211)  -- en dash
      || to_char((p_end - interval '1 second') AT TIME ZONE 'UTC', 'FMDD Mon YYYY')
  END;
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_plan_label_v1(
  p_plan_tier text,
  p_tier_code text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN nullif(btrim(p_plan_tier), '') IS NOT NULL THEN btrim(p_plan_tier) || ' plan'
    WHEN p_tier_code = 'BASIC' THEN 'Basic plan'
    WHEN p_tier_code = 'GROWTH' THEN 'Growth plan'
    WHEN p_tier_code = 'PRO' THEN 'Pro plan'
    WHEN p_tier_code = 'CUSTOM' THEN 'Custom plan'
    ELSE NULL
  END;
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_call_status_v1(
  p_duration_seconds integer,
  p_lead_incomplete boolean,
  p_lead_call_status text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_duration_seconds IS NULL THEN 'unavailable'
    WHEN coalesce(p_lead_incomplete, false) THEN 'incomplete'
    WHEN p_lead_call_status = 'incomplete' THEN 'incomplete'
    WHEN p_lead_call_status = 'failed' THEN 'failed'
    WHEN p_lead_call_status = 'rejected' THEN 'failed'
    WHEN p_lead_call_status = 'completed' THEN 'completed'
    ELSE 'unavailable'
  END;
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_call_status_label_v1(p_status text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_status
    WHEN 'completed' THEN 'Completed'
    WHEN 'incomplete' THEN 'Incomplete capture'
    WHEN 'failed' THEN 'Failed'
    WHEN 'unavailable' THEN 'Duration unavailable'
    ELSE 'Unavailable'
  END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_service_status_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_status_label_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_next_action_v1(text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_period_label_v1(timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_plan_label_v1(text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_call_status_v1(integer, boolean, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_call_status_label_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Retention / privacy predicate (90-day cutoff + finalised + not held/redacted)
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_lead_retention_ok_v1(
  p_lead_id uuid,
  p_created_at timestamptz,
  p_summary text,
  p_finalised boolean
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p_lead_id IS NOT NULL
    AND p_created_at IS NOT NULL
    AND p_created_at >= pg_catalog.now() - interval '90 days'
    AND p_summary IS DISTINCT FROM 'redacted'
    AND p_finalised IS TRUE
    AND NOT EXISTS (
      SELECT 1
      FROM admin_private.telloya_lead_legal_holds hold
      WHERE hold.lead_id = p_lead_id
        AND hold.released_at IS NULL
    );
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_lead_retention_ok_v1(
  uuid, timestamptz, text, boolean
) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Authorized Telloya locations for a verified customer
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_authorized_locations_v1(p_customer uuid)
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
    admin_private.customer_portal_telloya_service_status_v1(chosen.raw_status) AS service_status,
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

COMMENT ON FUNCTION admin_private.customer_portal_telloya_authorized_locations_v1(uuid) IS
  'Verified-membership Telloya locations owned by the session customer. Ambiguous multi-subscription locations fail closed. Internal ids only; never returned to the browser.';

-- Fail-closed location resolver. Unknown or ambiguous selectors return no row.
CREATE FUNCTION admin_private.customer_portal_telloya_resolve_location_v1(
  p_customer uuid,
  p_location_selector text
)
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
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  match_count integer;
BEGIN
  IF p_customer IS NULL THEN
    RETURN;
  END IF;

  IF p_location_selector IS NULL OR btrim(p_location_selector) = '' THEN
    RETURN QUERY
    SELECT *
    FROM admin_private.customer_portal_telloya_authorized_locations_v1(p_customer) loc
    ORDER BY loc.business_name, loc.location_name, loc.location_id
    LIMIT 1;
    RETURN;
  END IF;

  IF p_location_selector !~ '^tl-[0-9a-f]{64}$' THEN
    RETURN;
  END IF;

  SELECT count(*)::integer INTO match_count
  FROM admin_private.customer_portal_telloya_authorized_locations_v1(p_customer) loc
  WHERE loc.location_selector = p_location_selector;

  IF match_count IS DISTINCT FROM 1 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT *
  FROM admin_private.customer_portal_telloya_authorized_locations_v1(p_customer) loc
  WHERE loc.location_selector = p_location_selector;
END;
$$;

COMMENT ON FUNCTION admin_private.customer_portal_telloya_resolve_location_v1(uuid, text) IS
  'Resolves one authorized Telloya location for a customer. Fail closed on unknown or ambiguous selectors.';

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_authorized_locations_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_resolve_location_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Lead ownership: usage event OR admitted/bound admission on authorized sub
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_lead_authorized_v1(
  p_environment text,
  p_provider_call_ref text,
  p_business_id uuid,
  p_location_id uuid,
  p_subscription_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p_environment IS NOT NULL
    AND p_provider_call_ref IS NOT NULL
    AND p_business_id IS NOT NULL
    AND p_location_id IS NOT NULL
    AND p_subscription_id IS NOT NULL
    AND (
      EXISTS (
        SELECT 1
        FROM admin_private.commercial_usage_events event
        WHERE event.environment = p_environment
          AND event.provider_call_ref = p_provider_call_ref
          AND event.call_scope = 'customer_phone'
          AND event.subscription_id = p_subscription_id
          AND event.business_id = p_business_id
          AND event.location_id = p_location_id
      )
      OR EXISTS (
        SELECT 1
        FROM admin_private.commercial_usage_admissions admission
        WHERE admission.environment = p_environment
          AND admission.provider_call_ref = p_provider_call_ref
          AND admission.decision = 'admitted'
          AND admission.state = 'bound'
          AND admission.call_scope = 'customer_phone'
          AND admission.subscription_id = p_subscription_id
          AND admission.business_id = p_business_id
          AND admission.location_id = p_location_id
      )
    );
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_lead_authorized_v1(text, text, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- Shared location options array for scope/settings.
CREATE FUNCTION admin_private.customer_portal_telloya_location_options_v1(p_customer uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'selector', loc.location_selector,
      'name', loc.location_name,
      'businessName', loc.business_name
    )
    ORDER BY loc.business_name, loc.location_name, loc.location_id
  ), '[]'::jsonb)
  FROM admin_private.customer_portal_telloya_authorized_locations_v1(p_customer) loc;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_location_options_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- Enquiry summary JSON (no callback number / full summary).
CREATE FUNCTION admin_private.customer_portal_telloya_enquiry_summary_json_v1(
  p_lead_id uuid,
  p_created_at timestamptz,
  p_caller_name text,
  p_service_requested text,
  p_incomplete boolean,
  p_summary text,
  p_location_name text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'selector', admin_private.customer_portal_telloya_enquiry_selector_v1(p_lead_id),
    'createdAt', p_created_at,
    'callerName', p_caller_name,
    'serviceRequested', p_service_requested,
    'incomplete', coalesce(p_incomplete, false),
    'locationName', p_location_name,
    'summaryPreview', CASE
      WHEN p_summary IS NULL OR p_summary = 'redacted' THEN NULL
      ELSE left(p_summary, 280)
    END
  );
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_enquiry_summary_json_v1(
  uuid, timestamptz, text, text, boolean, text, text
) FROM PUBLIC, anon, authenticated, service_role;

-- Environment-scoped customer_phone seconds (does not alter the global helper).
CREATE FUNCTION admin_private.customer_portal_telloya_usage_customer_seconds_v1(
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
    AND coalesce(correction.duration_seconds, event.duration_seconds) IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_usage_customer_seconds_v1(
  uuid, timestamptz, timestamptz, text
) FROM PUBLIC, anon, authenticated, service_role;

-- Usage minutes helper: included from acceptance; used via env-scoped seconds;
-- open reservations are NOT final; remaining = included - ceil(used/60).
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
  used_seconds integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    CASE
      WHEN p_period_start IS NULL OR p_period_end IS NULL THEN NULL
      ELSE CEIL(seconds.used_seconds::numeric / 60.0)::integer
    END AS used_minutes,
    CASE
      WHEN p_period_start IS NULL OR p_period_end IS NULL OR p_included_minutes IS NULL THEN NULL
      ELSE GREATEST(
        p_included_minutes - CEIL(seconds.used_seconds::numeric / 60.0)::integer,
        0
      )
    END AS remaining_minutes,
    seconds.used_seconds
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

-- Clamp list pagination.
CREATE FUNCTION admin_private.customer_portal_telloya_clamp_limit_v1(p_limit integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_limit IS NULL THEN 25
    WHEN p_limit < 1 THEN 1
    WHEN p_limit > 50 THEN 50
    ELSE p_limit
  END;
$$;

CREATE FUNCTION admin_private.customer_portal_telloya_clamp_offset_v1(p_offset integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_offset IS NULL OR p_offset < 0 THEN 0
    ELSE p_offset
  END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_clamp_limit_v1(integer)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_clamp_offset_v1(integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Overview
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_overview_v1(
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
  ELSIF service_status IN ('suspended', 'ended', 'unavailable') THEN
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

-- ---------------------------------------------------------------------------
-- Calls
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_calls_v1(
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

  -- Never invent live call lists while the service is not active/pilot.
  IF selected.service_status NOT IN ('active', 'pilot') THEN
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

-- ---------------------------------------------------------------------------
-- Enquiries list
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_enquiries_v1(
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

  IF selected.service_status NOT IN ('active', 'pilot') THEN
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

-- ---------------------------------------------------------------------------
-- Enquiry detail
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_enquiry_v1(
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
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment,
      lead.provider_call_ref,
      lead.business_id,
      lead.location_id,
      loc.subscription_id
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
    AND loc.service_status IN ('active', 'pilot')
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment,
      lead.provider_call_ref,
      lead.business_id,
      lead.location_id,
      loc.subscription_id
    );

  IF active_count IS DISTINCT FROM 1 THEN
    RETURN jsonb_build_object('status', 'unavailable', 'reason', 'service_not_active');
  END IF;

  SELECT
    lead.id,
    lead.created_at,
    lead.caller_name,
    lead.service_requested,
    lead.incomplete,
    lead.summary,
    lead.callback_number,
    lead.job_location,
    lead.callback_window,
    loc.location_name,
    loc.service_status
  INTO
    lead_id,
    lead_created_at,
    lead_caller_name,
    lead_service_requested,
    lead_incomplete,
    lead_summary,
    lead_callback_number,
    lead_job_location,
    lead_callback_window,
    location_name,
    service_status
  FROM public.telloya_voice_leads lead
  JOIN admin_private.customer_portal_telloya_authorized_locations_v1(customer) loc
    ON loc.location_id = lead.location_id
   AND loc.business_id = lead.business_id
  WHERE admin_private.customer_portal_telloya_enquiry_selector_v1(lead.id) = p_enquiry_selector
    AND lead.environment = p_environment
    AND loc.service_status IN ('active', 'pilot')
    AND admin_private.customer_portal_telloya_lead_retention_ok_v1(
      lead.id, lead.created_at, lead.summary, lead.finalised
    )
    AND admin_private.customer_portal_telloya_lead_authorized_v1(
      lead.environment,
      lead.provider_call_ref,
      lead.business_id,
      lead.location_id,
      loc.subscription_id
    );

  IF lead_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
  END IF;

  summary := admin_private.customer_portal_telloya_enquiry_summary_json_v1(
    lead_id,
    lead_created_at,
    lead_caller_name,
    lead_service_requested,
    lead_incomplete,
    lead_summary,
    location_name
  );

  RETURN jsonb_build_object(
    'status', 'ready',
    'enquiry', summary || jsonb_build_object(
      'callbackNumber', lead_callback_number,
      'jobLocation', lead_job_location,
      'callbackWindow', lead_callback_window,
      'summary', CASE
        WHEN lead_summary = 'redacted' THEN NULL
        ELSE lead_summary
      END
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

-- ---------------------------------------------------------------------------
-- Usage
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_usage_v1(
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

  IF selected.service_status IN ('suspended', 'ended', 'unavailable') THEN
    metric_state := 'unavailable';
    notes := jsonb_build_array(
      CASE selected.service_status
        WHEN 'suspended' THEN 'Usage is unavailable while this Telloya service is suspended.'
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

-- ---------------------------------------------------------------------------
-- Settings (read-only; no cancel/upgrade mutations)
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.customer_portal_telloya_settings_v1(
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
  forwarding text;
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

  IF selected.forwarding_instructed THEN
    forwarding := 'Forwarding instructions recorded. Live forwarding remains a separate activation step.';
  ELSE
    forwarding := 'Forwarding is not active yet.';
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'settings', jsonb_build_object(
      'asOf', as_of,
      'status', selected.service_status,
      'statusLabel', admin_private.customer_portal_telloya_status_label_v1(selected.service_status),
      'planLabel', selected.plan_label,
      'businessName', selected.business_name,
      'locations', locations,
      'forwardingStatus', forwarding,
      'receptionistCapabilities', jsonb_build_array(
        'Capture caller name and callback number',
        'Record service requested and callback window',
        'Store a short lead summary when captured'
      ),
      'billingHref', '/portal/payments',
      'supportHref', '/portal/messages',
      'notes', jsonb_build_array(
        'Plan changes and cancellation are handled through ProfileRelaunch support — this page does not invent self-service controls.',
        'Provider settings are not edited from the Customer Portal.',
        'Capabilities listed are supported capture features, not a live configuration dump.'
      )
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_overview_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_calls_v1(text, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_enquiries_v1(text, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_enquiry_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_usage_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_settings_v1(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Public SECURITY DEFINER wrappers (service_role only)
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.customer_portal_telloya_overview_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_telloya_overview_v1(
    p_token_hash, p_location_selector, p_environment
  );
$$;

CREATE FUNCTION public.customer_portal_telloya_calls_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text,
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_telloya_calls_v1(
    p_token_hash, p_location_selector, p_environment, p_limit, p_offset
  );
$$;

CREATE FUNCTION public.customer_portal_telloya_enquiries_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text,
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_telloya_enquiries_v1(
    p_token_hash, p_location_selector, p_environment, p_limit, p_offset
  );
$$;

CREATE FUNCTION public.customer_portal_telloya_enquiry_v1(
  p_token_hash text,
  p_enquiry_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_telloya_enquiry_v1(
    p_token_hash, p_enquiry_selector, p_environment
  );
$$;

CREATE FUNCTION public.customer_portal_telloya_usage_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_telloya_usage_v1(
    p_token_hash, p_location_selector, p_environment
  );
$$;

CREATE FUNCTION public.customer_portal_telloya_settings_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.customer_portal_telloya_settings_v1(
    p_token_hash, p_location_selector, p_environment
  );
$$;

COMMENT ON FUNCTION public.customer_portal_telloya_overview_v1(text, text, text) IS
  'Read-only Telloya workspace overview. Portal session hash + trusted environment. No LIVE invent; no provider refs.';
COMMENT ON FUNCTION public.customer_portal_telloya_calls_v1(text, text, text, integer, integer) IS
  'Read-only Telloya call list for one authorized location and environment. customer_phone only; duration after corrections; includes total/limit/offset/hasMore.';
COMMENT ON FUNCTION public.customer_portal_telloya_enquiries_v1(text, text, text, integer, integer) IS
  'Read-only Telloya enquiry list for one environment. Requires authorized usage/admission linkage; excludes redacted, held, unfinalised, and >90-day leads.';
COMMENT ON FUNCTION public.customer_portal_telloya_enquiry_v1(text, text, text) IS
  'Read-only Telloya enquiry detail by opaque selector and environment. Fail closed; requires active/pilot location.';
COMMENT ON FUNCTION public.customer_portal_telloya_usage_v1(text, text, text) IS
  'Read-only Telloya usage for the current subscription period and environment. Open reservations are not final usage. Minutes are subscription-wide for the lane.';
COMMENT ON FUNCTION public.customer_portal_telloya_settings_v1(text, text, text) IS
  'Read-only Telloya settings projection. Capabilities are supported capture features, not a live configuration dump. No cancel or upgrade mutations.';

REVOKE ALL ON FUNCTION public.customer_portal_telloya_overview_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_portal_telloya_calls_v1(text, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_portal_telloya_enquiries_v1(text, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_portal_telloya_enquiry_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_portal_telloya_usage_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_portal_telloya_settings_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_overview_v1(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_calls_v1(text, text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_enquiries_v1(text, text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_enquiry_v1(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_usage_v1(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_settings_v1(text, text, text) TO service_role;

COMMIT;
