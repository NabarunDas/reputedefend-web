BEGIN;
-- Managed Business Number catalogue add-on, connection method, routing ledger,
-- and commercial amount extension. Source-only. Do not apply this file to DEV
-- or Production without owner approval. Do not provision live telephone numbers,
-- alter AWS Asterisk, VoIPline, Retell, or Stripe products, or treat a mock as
-- live integration evidence.
-- Additive and backward-compatible. Existing customers, invoices, agreements,
-- subscriptions and historical prices are unchanged until an administrator
-- explicitly selects Managed Business Number on a new or amended offer.
-- Existing-number call forwarding remains the default.

ALTER TABLE admin_private.telloya_offer_drafts
  ADD COLUMN IF NOT EXISTS proposed_managed_business_number boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS admin_private.commercial_offer_managed_number (
  subscription_id uuid PRIMARY KEY REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  amount_minor integer NOT NULL CHECK (amount_minor = 999),
  routing_minutes integer NOT NULL CHECK (routing_minutes = 1000),
  connection_method text NOT NULL CHECK (connection_method = 'managed_business_number'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_number_setup (
  subscription_id uuid PRIMARY KEY REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  preferred_dialling_area text NOT NULL DEFAULT '' CHECK (char_length(preferred_dialling_area) <= 80),
  destination_mobile_e164 text NULL CHECK (destination_mobile_e164 IS NULL OR destination_mobile_e164 ~ '^\+447[0-9]{9}$'),
  assigned_number_e164 text NULL CHECK (assigned_number_e164 IS NULL OR assigned_number_e164 ~ '^\+44[1-9][0-9]{8,9}$'),
  provider_allocation_ref text NOT NULL DEFAULT '' CHECK (char_length(provider_allocation_ref) <= 128),
  configuration_status text NOT NULL DEFAULT 'pending' CHECK (configuration_status IN ('pending', 'configured')),
  test_result text NOT NULL DEFAULT 'pending' CHECK (test_result IN ('pending', 'passed', 'failed')),
  destination_verified boolean NOT NULL DEFAULT false,
  actor_id uuid NOT NULL,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT telloya_managed_number_setup_no_loop CHECK (
    assigned_number_e164 IS NULL
    OR destination_mobile_e164 IS NULL
    OR assigned_number_e164 IS DISTINCT FROM destination_mobile_e164
  ),
  CONSTRAINT telloya_managed_number_setup_verified_shape CHECK (
    destination_verified = false
    OR (
      configuration_status = 'configured'
      AND test_result = 'passed'
      AND assigned_number_e164 IS NOT NULL
      AND destination_mobile_e164 IS NOT NULL
    )
  )
);

CREATE UNIQUE INDEX telloya_managed_number_assigned_unique_idx
  ON admin_private.telloya_managed_number_setup (assigned_number_e164)
  WHERE assigned_number_e164 IS NOT NULL;

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_usage (
  event_id text PRIMARY KEY CHECK (char_length(event_id) BETWEEN 8 AND 128),
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  number_e164 text NOT NULL CHECK (number_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  call_id text NULL CHECK (call_id IS NULL OR char_length(call_id) BETWEEN 8 AND 128),
  billing_period_start timestamptz NOT NULL,
  billing_period_end timestamptz NOT NULL,
  billable_seconds integer NOT NULL CHECK (billable_seconds >= 0 AND billable_seconds <= 86400),
  billable_minutes integer NOT NULL CHECK (billable_minutes >= 0 AND billable_minutes <= 1440),
  started_at timestamptz NOT NULL,
  ended_at timestamptz NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT telloya_managed_routing_usage_period CHECK (billing_period_end > billing_period_start),
  CONSTRAINT telloya_managed_routing_usage_span CHECK (ended_at >= started_at)
);

CREATE INDEX IF NOT EXISTS telloya_managed_routing_usage_subscription_period_idx
  ON admin_private.telloya_managed_routing_usage (subscription_id, billing_period_start);

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_reservations (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  call_id text NOT NULL CHECK (char_length(call_id) BETWEEN 8 AND 128),
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  number_e164 text NOT NULL CHECK (number_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  billing_period_start timestamptz NOT NULL,
  billing_period_end timestamptz NOT NULL,
  reserved_minutes integer NOT NULL CHECK (reserved_minutes >= 1 AND reserved_minutes <= 180),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'released', 'consumed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  released_at timestamptz NULL,
  settled_event_id text NULL,
  CONSTRAINT telloya_managed_routing_reservations_period CHECK (billing_period_end > billing_period_start)
);

CREATE UNIQUE INDEX telloya_managed_routing_reservations_open_call_idx
  ON admin_private.telloya_managed_routing_reservations (subscription_id, call_id)
  WHERE state = 'open';

CREATE INDEX telloya_managed_routing_reservations_open_idx
  ON admin_private.telloya_managed_routing_reservations (subscription_id, billing_period_start)
  WHERE state = 'open';

ALTER TABLE admin_private.commercial_offer_managed_number ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_managed_number_setup ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_managed_routing_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_managed_routing_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_offer_managed_number FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.telloya_managed_number_setup FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_usage FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_reservations FROM PUBLIC, anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION admin_private.commercial_billable_amount_v1(p_subscription uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
  plan public.plan_versions;
  conditions public.commercial_plan_conditions;
  guard_rows integer := 0;
  guard_qty integer := 0;
  snapshots_match boolean := false;
  guard_component integer := 0;
  location_count integer := 0;
  managed_charge integer := 0;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO plan FROM public.plan_versions WHERE id = sub.plan_version_id;
  IF plan.id IS NULL OR plan.amount_minor IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(managed.amount_minor, 0)
    INTO managed_charge
  FROM (SELECT 1) AS probe
  LEFT JOIN admin_private.commercial_offer_managed_number managed
    ON managed.subscription_id = sub.id;
  managed_charge := coalesce(managed_charge, 0);
  SELECT count(*)::integer,
         coalesce(sum(item.quantity), 0)::integer,
         coalesce(bool_and(item.quantity = item.quantity_limit_snapshot), false)
  INTO guard_rows, guard_qty, snapshots_match
  FROM public.commercial_subscription_items item
  WHERE item.subscription_id = sub.id
    AND item.component_code = 'GUARD';
  SELECT count(*)::integer INTO guard_component
  FROM public.plan_components component
  WHERE component.plan_version_id = plan.id
    AND component.component_code = 'GUARD';
  IF plan.product_code = 'TELLOYA' AND guard_rows > 0 AND guard_component = 0 THEN
    SELECT * INTO conditions
    FROM public.commercial_plan_conditions
    WHERE plan_version_id = plan.id
      AND status = 'APPROVED';
    SELECT count(*)::integer INTO location_count
    FROM admin_private.commercial_offer_guard_locations chosen
    WHERE chosen.subscription_id = sub.id;
    IF conditions.id IS NULL
      OR conditions.base_amount_minor IS DISTINCT FROM plan.amount_minor
      OR conditions.guard_unit_amount_minor IS DISTINCT FROM 999
      OR guard_rows IS DISTINCT FROM 1
      OR snapshots_match IS DISTINCT FROM true
      OR guard_qty < 1
      OR location_count IS DISTINCT FROM guard_qty
      OR plan.currency IS DISTINCT FROM 'GBP'
      OR plan.billing_cadence IS DISTINCT FROM 'MONTH'
    THEN
      RETURN NULL;
    END IF;
    RETURN plan.amount_minor + 999 * guard_qty + managed_charge;
  END IF;
  RETURN plan.amount_minor + managed_charge;
END;
$$;

COMMENT ON FUNCTION admin_private.commercial_billable_amount_v1(uuid) IS
  'Billable amount for one commercial subscription. Telloya plus confirmed Guard locations is the plan amount plus 999 minor units for each confirmed location. Managed Business Number adds 999 when the accepted add-on row exists. Unused routing minutes do not change this amount.';


CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_used_minutes_v1(
  p_subscription uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(sum(usage.billable_minutes), 0)::integer
  FROM admin_private.telloya_managed_routing_usage usage
  WHERE usage.subscription_id = p_subscription
    AND usage.billing_period_start = p_period_start
    AND usage.billing_period_end = p_period_end;
$$;

DROP FUNCTION IF EXISTS admin_private.telloya_managed_routing_reserved_minutes_v1(uuid);

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_reserved_minutes_v1(
  p_subscription uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(sum(reservation.reserved_minutes), 0)::integer
  FROM admin_private.telloya_managed_routing_reservations reservation
  WHERE reservation.subscription_id = p_subscription
    AND reservation.billing_period_start = p_period_start
    AND reservation.billing_period_end = p_period_end
    AND reservation.state = 'open'
    AND reservation.expires_at > pg_catalog.now();
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_connection_ready_v1(p_subscription uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_offer_managed_number managed
    JOIN admin_private.telloya_managed_number_setup setup
      ON setup.subscription_id = managed.subscription_id
    WHERE managed.subscription_id = p_subscription
      AND setup.configuration_status = 'configured'
      AND setup.test_result = 'passed'
      AND setup.destination_verified
      AND setup.assigned_number_e164 IS NOT NULL
      AND setup.destination_mobile_e164 IS NOT NULL
      AND setup.assigned_number_e164 IS DISTINCT FROM setup.destination_mobile_e164
      AND setup.destination_mobile_e164 ~ '^\+447[0-9]{9}$'
  );
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_release_expired_reservations_v1(p_subscription uuid)
RETURNS integer
LANGUAGE sql
VOLATILE
SET search_path = ''
AS $$
  WITH expired AS (
    UPDATE admin_private.telloya_managed_routing_reservations reservation
    SET state = 'released',
        released_at = pg_catalog.now()
    WHERE reservation.subscription_id = p_subscription
      AND reservation.state = 'open'
      AND reservation.expires_at <= pg_catalog.now()
    RETURNING 1
  )
  SELECT coalesce(count(*), 0)::integer FROM expired;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_used_minutes_v1(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_reserved_minutes_v1(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.telloya_managed_connection_ready_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.telloya_managed_release_expired_reservations_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;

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
        + coalesce((
            SELECT managed.amount_minor
            FROM admin_private.commercial_offer_managed_number managed
            WHERE managed.subscription_id = sub.id
          ), 0)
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
        IF EXISTS (
          SELECT 1 FROM admin_private.commercial_offer_managed_number managed
          WHERE managed.subscription_id = sub.id
        ) THEN
          conditions_view := conditions_view || jsonb_build_object(
            'managedBusinessNumberIncluded', true,
            'managedBusinessNumberMinor', 999,
            'managedRoutingMinutes', 1000
          );
        END IF;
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
        'conditions', (
          jsonb_build_object(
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
          ) || CASE WHEN EXISTS (
            SELECT 1 FROM admin_private.commercial_offer_managed_number managed
            WHERE managed.subscription_id = sub.id
          ) THEN jsonb_build_object(
            'managedBusinessNumberIncluded', true,
            'managedBusinessNumberMinor', 999,
            'managedRoutingMinutes', 1000
          ) ELSE '{}'::jsonb END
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

CREATE OR REPLACE FUNCTION public.telloya_offer_draft_v1(
  p_token text,
  p_enquiry_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  enquiry public.enquiries;
  req public.onboarding_requests;
  draft admin_private.telloya_offer_drafts;
  closed_exists boolean := false;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN RETURN jsonb_build_object('status', 'unauthorized'); END IF;
  IF p_enquiry_id IS NULL THEN RETURN jsonb_build_object('status', 'invalid'); END IF;

  SELECT * INTO enquiry FROM public.enquiries WHERE id = p_enquiry_id;
  IF enquiry.id IS NULL OR enquiry.source IS DISTINCT FROM 'telloya' THEN
    RETURN jsonb_build_object('status', 'denied');
  END IF;

  SELECT * INTO req FROM public.onboarding_requests
  WHERE enquiry_id = enquiry.id
    AND product_code = 'TELLOYA'
    AND state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY created_at DESC
  LIMIT 1;

  IF req.id IS NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.onboarding_requests
      WHERE enquiry_id = enquiry.id AND product_code = 'TELLOYA'
    ) INTO closed_exists;
    IF closed_exists THEN
      RETURN jsonb_build_object('status', 'ready', 'draft', NULL, 'locked', true, 'version', 0);
    END IF;
    RETURN jsonb_build_object('status', 'ready', 'draft', NULL, 'locked', false, 'version', 0);
  END IF;

  SELECT * INTO draft FROM admin_private.telloya_offer_drafts
  WHERE onboarding_request_id = req.id;

  RETURN jsonb_build_object(
    'status', 'ready',
    'locked', req.commercial_subscription_id IS NOT NULL,
    'onboardingRequestId', req.id,
    'version', coalesce(draft.record_version, 0),
    'draft', CASE WHEN draft.onboarding_request_id IS NULL THEN NULL ELSE jsonb_build_object(
      'planTier', draft.plan_tier,
      'customAmountPence', draft.custom_amount_minor,
      'customIncludedMinutes', draft.custom_included_minutes,
      'customRequirements', draft.custom_requirements,
      'proposedGuardQuantity', draft.proposed_guard_quantity,
      'guardLocationIds', to_jsonb(draft.guard_location_ids),
      'overageOptIn', draft.overage_opt_in,
      'overageCapPence', draft.overage_cap_minor,
      'proposedManagedBusinessNumber', draft.proposed_managed_business_number,
      'notes', draft.notes,
      'version', draft.record_version,
      'updatedAt', draft.updated_at
    ) END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.telloya_offer_draft_command_v1(
  p_token text,
  p_request uuid,
  p_operation text,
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
  enquiry public.enquiries;
  req public.onboarding_requests;
  draft admin_private.telloya_offer_drafts;
  expected integer;
  selected_plan_tier text;
  selected_custom_amount integer := NULL;
  selected_custom_minutes integer := NULL;
  selected_custom_requirements text := '';
  selected_proposed_guard integer;
  guard_ids uuid[] := '{}'::uuid[];
  selected_overage_opt_in boolean := false;
  selected_overage_cap integer := NULL;
  selected_notes text := '';
  selected_managed boolean := false;
  location_ok integer;
  before_state jsonb := NULL;
  after_state jsonb;
  from_version integer := 0;
  result jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN RETURN jsonb_build_object('status', 'unauthorized'); END IF;
  actor := (s->>'userId')::uuid;

  IF p_request IS NULL OR p_operation IS DISTINCT FROM 'save'
    OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
    OR octet_length(p_payload::text) > 8000
    OR jsonb_typeof(p_payload->'enquiryId') IS DISTINCT FROM 'string'
    OR (p_payload->>'enquiryId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN RETURN jsonb_build_object('status', 'invalid'); END IF;

  fingerprint := md5(jsonb_build_object('operation', p_operation, 'payload', p_payload)::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.fingerprint = fingerprint THEN RETURN receipt.response; END IF;
    RETURN jsonb_build_object('status', 'conflict');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('telloya-offer-draft:' || (p_payload->>'enquiryId'), 0));
  SELECT * INTO enquiry FROM public.enquiries WHERE id = (p_payload->>'enquiryId')::uuid FOR UPDATE;
  IF enquiry.id IS NULL OR enquiry.source IS DISTINCT FROM 'telloya' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_telloya');
  END IF;

  SELECT * INTO req FROM public.onboarding_requests
  WHERE enquiry_id = enquiry.id
    AND product_code = 'TELLOYA'
    AND state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF req.id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.onboarding_requests
      WHERE enquiry_id = enquiry.id AND product_code = 'TELLOYA'
    ) THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'onboarding_closed');
    END IF;
    RETURN jsonb_build_object('status', 'denied', 'reason', 'onboarding_missing');
  END IF;
  IF req.product_code IS DISTINCT FROM 'TELLOYA' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'wrong_product');
  END IF;
  IF req.commercial_subscription_id IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'offer_locked');
  END IF;

  expected := coalesce((p_payload->>'expectedVersion')::integer, -1);
  IF expected < 0 THEN RETURN jsonb_build_object('status', 'invalid'); END IF;

  SELECT * INTO draft FROM admin_private.telloya_offer_drafts
  WHERE onboarding_request_id = req.id
  FOR UPDATE;
  IF draft.onboarding_request_id IS NULL AND expected <> 0 THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'stale_version');
  END IF;
  IF draft.onboarding_request_id IS NOT NULL AND draft.record_version <> expected THEN
    RETURN jsonb_build_object('status', 'conflict', 'reason', 'stale_version');
  END IF;

  IF jsonb_typeof(p_payload->'planTier') = 'null' OR p_payload->>'planTier' IS NULL OR btrim(p_payload->>'planTier') = '' THEN
    selected_plan_tier := NULL;
  ELSE
    selected_plan_tier := lower(btrim(p_payload->>'planTier'));
    IF selected_plan_tier NOT IN ('basic', 'growth', 'pro', 'custom') THEN
      RETURN jsonb_build_object('status', 'invalid', 'reason', 'plan_tier');
    END IF;
  END IF;

  IF selected_plan_tier = 'custom' THEN
    IF p_payload ? 'customAmountPence' AND jsonb_typeof(p_payload->'customAmountPence') <> 'null' THEN
      IF jsonb_typeof(p_payload->'customAmountPence') IS DISTINCT FROM 'number'
        OR (p_payload->>'customAmountPence') !~ '^[0-9]+$'
      THEN
        RETURN jsonb_build_object('status', 'invalid', 'reason', 'custom_amount');
      END IF;
      selected_custom_amount := (p_payload->>'customAmountPence')::integer;
      IF selected_custom_amount IS NULL OR selected_custom_amount <= 0 OR selected_custom_amount > 10000000 THEN
        RETURN jsonb_build_object('status', 'invalid', 'reason', 'custom_amount');
      END IF;
    ELSE
      RETURN jsonb_build_object('status', 'invalid', 'reason', 'custom_amount');
    END IF;
    IF p_payload ? 'customIncludedMinutes' AND jsonb_typeof(p_payload->'customIncludedMinutes') <> 'null' THEN
      IF jsonb_typeof(p_payload->'customIncludedMinutes') IS DISTINCT FROM 'number'
        OR (p_payload->>'customIncludedMinutes') !~ '^[0-9]+$'
      THEN
        RETURN jsonb_build_object('status', 'invalid', 'reason', 'custom_minutes');
      END IF;
      selected_custom_minutes := (p_payload->>'customIncludedMinutes')::integer;
      IF selected_custom_minutes IS NULL OR selected_custom_minutes < 1 OR selected_custom_minutes > 1000000 THEN
        RETURN jsonb_build_object('status', 'invalid', 'reason', 'custom_minutes');
      END IF;
    ELSE
      selected_custom_minutes := NULL;
    END IF;
    selected_custom_requirements := left(coalesce(p_payload->>'customRequirements', ''), 1000);
  ELSE
    selected_custom_amount := NULL;
    selected_custom_minutes := NULL;
    selected_custom_requirements := '';
  END IF;

  selected_proposed_guard := coalesce((p_payload->>'proposedGuardQuantity')::integer, 0);
  IF selected_proposed_guard < 0 OR selected_proposed_guard > 50 THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'guard_quantity');
  END IF;

  IF jsonb_typeof(p_payload->'guardLocationIds') = 'array' THEN
    SELECT coalesce(array_agg(value::uuid), '{}'::uuid[])
      INTO guard_ids
    FROM jsonb_array_elements_text(p_payload->'guardLocationIds') AS value;
    IF cardinality(guard_ids) > 20 THEN
      RETURN jsonb_build_object('status', 'invalid', 'reason', 'guard_locations');
    END IF;
    IF cardinality(guard_ids) > 0 THEN
      IF req.business_id IS NULL THEN
        RETURN jsonb_build_object('status', 'denied', 'reason', 'business_required');
      END IF;
      SELECT count(*)::integer INTO location_ok
      FROM public.locations location
      WHERE location.business_id = req.business_id
        AND location.id = ANY (guard_ids);
      IF location_ok <> cardinality(guard_ids) THEN
        RETURN jsonb_build_object('status', 'denied', 'reason', 'guard_location_mismatch');
      END IF;
      selected_proposed_guard := cardinality(guard_ids);
    END IF;
  END IF;

  selected_overage_opt_in := coalesce((p_payload->>'overageOptIn')::boolean, false);
  IF selected_overage_opt_in THEN
    IF p_payload ? 'overageCapPence' AND jsonb_typeof(p_payload->'overageCapPence') <> 'null' THEN
      selected_overage_cap := (p_payload->>'overageCapPence')::integer;
      IF selected_overage_cap IS NULL OR selected_overage_cap <= 0 THEN
        RETURN jsonb_build_object('status', 'invalid', 'reason', 'overage_cap');
      END IF;
    END IF;
  ELSE
    selected_overage_cap := NULL;
  END IF;

  selected_notes := left(coalesce(p_payload->>'notes', ''), 1000);
  selected_managed := coalesce((p_payload->>'proposedManagedBusinessNumber')::boolean, false);

  IF draft.onboarding_request_id IS NOT NULL THEN
    from_version := draft.record_version;
    before_state := jsonb_build_object(
      'planTier', draft.plan_tier,
      'customAmountPence', draft.custom_amount_minor,
      'customIncludedMinutes', draft.custom_included_minutes,
      'customRequirements', draft.custom_requirements,
      'proposedGuardQuantity', draft.proposed_guard_quantity,
      'guardLocationIds', to_jsonb(draft.guard_location_ids),
      'overageOptIn', draft.overage_opt_in,
      'overageCapPence', draft.overage_cap_minor,
      'proposedManagedBusinessNumber', draft.proposed_managed_business_number,
      'notes', draft.notes,
      'version', draft.record_version
    );
  END IF;

  IF draft.onboarding_request_id IS NULL THEN
    INSERT INTO admin_private.telloya_offer_drafts (
      onboarding_request_id, enquiry_id, plan_tier, custom_amount_minor, custom_included_minutes,
      custom_requirements, proposed_guard_quantity, guard_location_ids, overage_opt_in,
      overage_cap_minor, proposed_managed_business_number, notes, record_version, actor_id
    ) VALUES (
      req.id, enquiry.id, selected_plan_tier, selected_custom_amount, selected_custom_minutes,
      selected_custom_requirements, selected_proposed_guard, guard_ids, selected_overage_opt_in,
      selected_overage_cap, selected_managed, selected_notes, 1, actor
    )
    RETURNING * INTO draft;
  ELSE
    UPDATE admin_private.telloya_offer_drafts SET
      plan_tier = selected_plan_tier,
      custom_amount_minor = selected_custom_amount,
      custom_included_minutes = selected_custom_minutes,
      custom_requirements = selected_custom_requirements,
      proposed_guard_quantity = selected_proposed_guard,
      guard_location_ids = guard_ids,
      overage_opt_in = selected_overage_opt_in,
      overage_cap_minor = selected_overage_cap,
      proposed_managed_business_number = selected_managed,
      notes = selected_notes,
      record_version = draft.record_version + 1,
      actor_id = actor,
      updated_at = now()
    WHERE onboarding_request_id = req.id
    RETURNING * INTO draft;
  END IF;

  after_state := jsonb_build_object(
    'planTier', draft.plan_tier,
    'customAmountPence', draft.custom_amount_minor,
    'customIncludedMinutes', draft.custom_included_minutes,
    'customRequirements', draft.custom_requirements,
    'proposedGuardQuantity', draft.proposed_guard_quantity,
    'guardLocationIds', to_jsonb(draft.guard_location_ids),
    'overageOptIn', draft.overage_opt_in,
    'overageCapPence', draft.overage_cap_minor,
    'proposedManagedBusinessNumber', draft.proposed_managed_business_number,
    'notes', draft.notes,
    'version', draft.record_version
  );

  INSERT INTO admin_private.telloya_offer_draft_events (
    onboarding_request_id, enquiry_id, actor_id, from_version, to_version, before_state, after_state
  ) VALUES (
    req.id, enquiry.id, actor, from_version, draft.record_version, before_state, after_state
  );

  result := jsonb_build_object(
    'status', 'success',
    'message', 'Draft offer estimate saved. This is not an official commercial offer and does not record customer consent.',
    'version', draft.record_version,
    'draft', after_state
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, result);
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.telloya_prepare_offer_from_draft_v1(
  p_token text,
  p_request uuid,
  p_enquiry uuid,
  p_expected_draft_version integer,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_actor uuid;
  v_receipt admin_private.telloya_approve_send_receipts;
  v_fingerprint text;
  v_enquiry public.enquiries;
  v_req public.onboarding_requests;
  v_draft admin_private.telloya_offer_drafts;
  v_plan public.plan_versions;
  v_conditions public.commercial_plan_conditions;
  v_sub public.commercial_subscriptions;
  v_prepare jsonb;
  v_prepare_key uuid;
  v_guard_ids uuid[];
  v_guard_count integer;
  v_managed_charge integer := 0;
  v_result jsonb;
  v_reason text;
  v_plan_amount integer;
  v_minutes integer;
  v_elig jsonb;
BEGIN
  v_actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_enquiry IS NULL OR p_expected_draft_version IS NULL OR p_expected_draft_version < 1 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_reason := left(btrim(coalesce(p_reason, '')), 500);
  IF char_length(v_reason) < 8 THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'reason');
  END IF;

  v_fingerprint := 'prepare_from_draft:' || p_enquiry::text || ':' || p_expected_draft_version::text;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO v_receipt FROM admin_private.telloya_approve_send_receipts WHERE request_id = p_request;
  IF FOUND THEN
    IF v_receipt.fingerprint IS DISTINCT FROM v_fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict', 'reason', 'fingerprint');
    END IF;
    RETURN v_receipt.response;
  END IF;

  SELECT * INTO v_enquiry FROM public.enquiries WHERE id = p_enquiry;
  IF v_enquiry.id IS NULL OR v_enquiry.source IS DISTINCT FROM 'telloya' THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_telloya');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.telloya_admin_demos AS demo
    WHERE demo.enquiry_id = v_enquiry.id AND demo.status = 'COMPLETED'
  ) THEN
    RETURN jsonb_build_object('status', 'demonstration_not_completed');
  END IF;

  SELECT * INTO v_req FROM public.onboarding_requests
  WHERE enquiry_id = v_enquiry.id
    AND product_code = 'TELLOYA'
    AND state NOT IN ('CLOSED', 'DECLINED')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF v_req.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'onboarding_missing');
  END IF;
  IF v_req.customer_id IS NULL OR v_req.business_id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'identity');
  END IF;
  IF admin_private.telloya_offer_issuance_authority_ok_v1(v_req.customer_id, v_req.business_id) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'authority');
  END IF;
  -- R9-15: mailbox verification is not required to issue the offer email; acceptance/payment stay gated.
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.onboarding_request_locations WHERE onboarding_request_id = v_req.id
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'operating_location');
  END IF;

  SELECT * INTO v_draft FROM admin_private.telloya_offer_drafts
  WHERE onboarding_request_id = v_req.id
  FOR UPDATE;
  IF v_draft.onboarding_request_id IS NULL THEN
    RETURN jsonb_build_object('status', 'draft_required');
  END IF;
  IF v_draft.record_version IS DISTINCT FROM p_expected_draft_version THEN
    RETURN jsonb_build_object('status', 'stale_draft', 'version', v_draft.record_version);
  END IF;
  IF v_draft.plan_tier IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'plan_tier');
  END IF;
  IF v_draft.proposed_guard_quantity > 0 AND cardinality(v_draft.guard_location_ids) = 0 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'guard_unresolved');
  END IF;
  v_guard_ids := coalesce(v_draft.guard_location_ids, '{}'::uuid[]);
  v_guard_count := cardinality(v_guard_ids);
  IF v_guard_count > 0 AND EXISTS (
    SELECT 1 FROM unnest(v_guard_ids) AS picked(location_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.locations AS location
      WHERE location.id = picked.location_id AND location.business_id = v_req.business_id
    )
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'guard');
  END IF;

  IF v_draft.plan_tier = 'custom' THEN
    IF v_draft.custom_amount_minor IS NULL OR v_draft.custom_amount_minor <= 0
       OR v_draft.custom_included_minutes IS NULL OR v_draft.custom_included_minutes < 1 THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'custom_incomplete');
    END IF;
    SELECT plan.* INTO v_plan
    FROM public.plan_versions AS plan
    JOIN public.commercial_plan_conditions AS conditions
      ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
    WHERE plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED' AND plan.tier_code = 'CUSTOM'
      AND plan.amount_minor = v_draft.custom_amount_minor
      AND conditions.included_minutes = v_draft.custom_included_minutes
      AND plan.currency = 'GBP' AND plan.billing_cadence = 'MONTH'
      AND plan.tax_behaviour = 'NOT_APPLICABLE'
      AND plan.amount_minor IS NOT NULL AND plan.effective_from <= pg_catalog.now()
      AND (plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now())
    ORDER BY plan.version_number DESC
    LIMIT 1;
  ELSE
    SELECT published.amount_minor, published.included_minutes
    INTO v_plan_amount, v_minutes
    FROM admin_private.telloya_published_standard_v1(v_draft.plan_tier) AS published;
    IF v_plan_amount IS NULL OR v_minutes IS NULL THEN
      RETURN jsonb_build_object('status', 'invalid', 'reason', 'plan_tier');
    END IF;
    SELECT plan.* INTO v_plan
    FROM public.plan_versions AS plan
    JOIN public.commercial_plan_conditions AS conditions
      ON conditions.plan_version_id = plan.id AND conditions.status = 'APPROVED'
    WHERE plan.product_code = 'TELLOYA' AND plan.status = 'APPROVED'
      AND lower(plan.tier_code) = v_draft.plan_tier
      AND plan.amount_minor = v_plan_amount
      AND conditions.included_minutes = v_minutes
      AND plan.currency = 'GBP' AND plan.billing_cadence = 'MONTH'
      AND plan.tax_behaviour = 'NOT_APPLICABLE'
      AND plan.amount_minor IS NOT NULL AND plan.effective_from <= pg_catalog.now()
      AND (plan.effective_to IS NULL OR plan.effective_to > pg_catalog.now())
    ORDER BY plan.version_number DESC
    LIMIT 1;
  END IF;
  IF v_plan.id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'terms_unconfigured',
      'reason', CASE
        WHEN v_draft.plan_tier = 'custom' THEN 'custom_approval'
        ELSE 'standard_mismatch'
      END
    );
  END IF;
  SELECT * INTO v_conditions FROM public.commercial_plan_conditions
  WHERE plan_version_id = v_plan.id AND status = 'APPROVED';
  IF v_conditions.id IS NULL THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'conditions');
  END IF;
  IF v_draft.plan_tier = 'custom'
     AND (
       v_plan.amount_minor IS DISTINCT FROM v_draft.custom_amount_minor
       OR v_conditions.included_minutes IS DISTINCT FROM v_draft.custom_included_minutes
     ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'custom_mismatch');
  END IF;
  IF v_draft.plan_tier IS DISTINCT FROM 'custom' THEN
    SELECT published.amount_minor, published.included_minutes
    INTO v_plan_amount, v_minutes
    FROM admin_private.telloya_published_standard_v1(v_draft.plan_tier) AS published;
    IF v_plan.amount_minor IS DISTINCT FROM v_plan_amount
       OR v_conditions.included_minutes IS DISTINCT FROM v_minutes THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'standard_mismatch');
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.commercial_agreement_versions AS agreement
    WHERE agreement.product_code = 'TELLOYA'
      AND agreement.version_ref = v_plan.terms_ref
      AND agreement.status = 'APPROVED'
  ) THEN
    RETURN jsonb_build_object('status', 'terms_unconfigured', 'reason', 'agreement');
  END IF;

  -- Same authoritative Telloya Checkout fence as payment prepare.
  -- Purchasing country comes only from a current VERIFIED business_establishments row.
  v_elig := admin_private.telloya_commercial_checkout_eligibility_v1(
    v_req.business_id,
    v_plan.tax_behaviour
  );
  IF coalesce(v_elig ->> 'ok', 'false') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', coalesce(v_elig ->> 'reason', 'unresolved_establishment')
    );
  END IF;

  IF coalesce(v_draft.proposed_managed_business_number, false) THEN
    v_managed_charge := 999;
  END IF;
  IF v_req.commercial_subscription_id IS NOT NULL THEN
    SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = v_req.commercial_subscription_id;
    IF v_sub.plan_version_id IS DISTINCT FROM v_plan.id
       OR v_sub.amount_minor IS DISTINCT FROM (v_plan.amount_minor + 999 * v_guard_count + v_managed_charge)
       OR (
         SELECT count(*)::integer FROM admin_private.commercial_offer_guard_locations
         WHERE subscription_id = v_sub.id
       ) IS DISTINCT FROM v_guard_count
       OR EXISTS (
         SELECT 1 FROM unnest(v_guard_ids) AS picked(location_id)
         WHERE NOT EXISTS (
           SELECT 1 FROM admin_private.commercial_offer_guard_locations AS chosen
           WHERE chosen.subscription_id = v_sub.id AND chosen.location_id = picked.location_id
         )
       ) THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'offer_mismatch');
    END IF;
    v_result := jsonb_build_object(
      'status', 'success',
      'existing', true,
      'subscriptionId', v_sub.id,
      'version', v_sub.record_version,
      'amountMinor', v_sub.amount_minor,
      'planVersionId', v_sub.plan_version_id,
      'draftVersion', v_draft.record_version,
      'onboardingRequestId', v_req.id
    );
    BEGIN
      INSERT INTO admin_private.telloya_approve_send_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, v_actor, v_fingerprint, v_result);
    EXCEPTION WHEN unique_violation THEN
      SELECT * INTO v_receipt FROM admin_private.telloya_approve_send_receipts WHERE request_id = p_request;
      IF FOUND THEN
        IF v_receipt.fingerprint IS DISTINCT FROM v_fingerprint THEN
          RETURN jsonb_build_object('status', 'conflict', 'reason', 'fingerprint');
        END IF;
        RETURN v_receipt.response;
      END IF;
      RAISE;
    END;
    RETURN v_result;
  END IF;

  v_prepare_key := admin_private.commercial_request_uuid_v1(p_request, 'prepare');
  v_prepare := public.admin_commercial_command_v1(
    p_token,
    v_prepare_key,
    'prepare_offer',
    jsonb_build_object(
      'enquiryId', p_enquiry,
      'planVersionId', v_plan.id,
      'guardLocationIds', to_jsonb(v_guard_ids),
      'reason', v_reason
    ),
    v_req.record_version
  );
  IF v_prepare->>'status' IS DISTINCT FROM 'success' THEN
    RETURN v_prepare;
  END IF;

  IF coalesce(v_draft.proposed_managed_business_number, false) THEN
    INSERT INTO admin_private.commercial_offer_managed_number (
      subscription_id, amount_minor, routing_minutes, connection_method
    ) VALUES (
      (v_prepare->>'subscriptionId')::uuid, 999, 1000, 'managed_business_number'
    )
    ON CONFLICT (subscription_id) DO UPDATE
      SET amount_minor = EXCLUDED.amount_minor,
          routing_minutes = EXCLUDED.routing_minutes,
          connection_method = EXCLUDED.connection_method;
    UPDATE public.commercial_subscriptions
      SET amount_minor = v_plan.amount_minor + 999 * v_guard_count + 999
    WHERE id = (v_prepare->>'subscriptionId')::uuid
      AND state = 'DRAFT';
  END IF;

  SELECT * INTO v_req FROM public.onboarding_requests WHERE id = v_req.id;
  SELECT * INTO v_sub FROM public.commercial_subscriptions WHERE id = v_req.commercial_subscription_id;
  v_result := jsonb_build_object(
    'status', 'success',
    'existing', false,
    'subscriptionId', v_sub.id,
    'version', v_sub.record_version,
    'amountMinor', v_sub.amount_minor,
    'planVersionId', v_sub.plan_version_id,
    'draftVersion', v_draft.record_version,
    'requestVersion', v_req.record_version,
    'onboardingRequestId', v_req.id
  );
  BEGIN
    INSERT INTO admin_private.telloya_approve_send_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, v_actor, v_fingerprint, v_result);
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_receipt FROM admin_private.telloya_approve_send_receipts WHERE request_id = p_request;
    IF FOUND THEN
      IF v_receipt.fingerprint IS DISTINCT FROM v_fingerprint THEN
        RETURN jsonb_build_object('status', 'conflict', 'reason', 'fingerprint');
      END IF;
      RETURN v_receipt.response;
    END IF;
    RAISE;
  END;
  RETURN v_result;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.customer_portal_commercial_offer_command_v1(
  p_token_hash text,
  p_request uuid,
  p_selector text,
  p_data jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  actor uuid;
  email text;
  sub public.commercial_subscriptions;
  classified jsonb;
  fingerprint text;
  prior admin_private.customer_commercial_command_receipts;
  expected_confirmations jsonb;
  submitted_confirmations jsonb;
  result jsonb;
  acceptance_id uuid;
  accepted_stamp timestamptz;
  locked_plan public.plan_versions;
  locked_conditions public.commercial_plan_conditions;
  submitted_conditions jsonb;
  overage_opt_in boolean;
  overage_cap integer;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL OR (sess ->> 'authUserId') IS NULL OR (sess ->> 'email') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  actor := (sess ->> 'authUserId')::uuid;
  email := sess ->> 'email';
  IF p_request IS NULL OR p_selector IS NULL OR p_selector !~ '^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF (
    SELECT count(*) FROM jsonb_object_keys(p_data)
  ) <> 10
    OR NOT (
      p_data ? 'offerVersion' AND p_data ? 'priceMinor' AND p_data ? 'taxBehaviour'
      AND p_data ? 'taxMinor' AND p_data ? 'cadence' AND p_data ? 'agreementRef'
      AND p_data ? 'agreementAccepted' AND p_data ? 'recurringConsent' AND p_data ? 'confirmations'
      AND p_data ? 'conditions'
    )
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := p_selector || '|' || p_data::text;
  SELECT * INTO prior
  FROM admin_private.customer_commercial_command_receipts
  WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;

  SELECT * INTO sub
  FROM public.commercial_subscriptions
  WHERE public_ref = p_selector
  FOR UPDATE;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('commercial-offer:' || sub.id::text, 1));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = sub.id FOR UPDATE;
  -- Lock order: this subscription, then its plan_versions row, then the approved
  -- commercial_plan_conditions row, then the approved agreement. A retirement or
  -- amendment locks plan_versions and does not lock a subscription before that
  -- plan row, so the two transactions cannot deadlock. A retirement that commits
  -- before this plan lock is visible to the recheck below.
  SELECT * INTO locked_plan
  FROM public.plan_versions
  WHERE id = sub.plan_version_id
  FOR UPDATE;
  classified := admin_private.commercial_offer_classify_v1(customer, sub.id);
  IF classified IS NULL OR classified ->> 'kind' IS NULL OR classified ->> 'kind' = 'unavailable' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF classified ->> 'kind' IS DISTINCT FROM 'eligible' AND classified ->> 'kind' IS DISTINCT FROM 'accepted' THEN
    result := jsonb_build_object('status', classified ->> 'kind', 'offerRef', classified ->> 'offerRef');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  IF jsonb_typeof(p_data -> 'offerVersion') <> 'number'
    OR jsonb_typeof(p_data -> 'priceMinor') <> 'number'
    OR jsonb_typeof(p_data -> 'taxBehaviour') <> 'string'
    OR jsonb_typeof(p_data -> 'cadence') <> 'string'
    OR jsonb_typeof(p_data -> 'agreementRef') <> 'string'
    OR jsonb_typeof(p_data -> 'agreementAccepted') <> 'boolean'
    OR jsonb_typeof(p_data -> 'recurringConsent') <> 'boolean'
    OR jsonb_typeof(p_data -> 'confirmations') <> 'object'
    OR (p_data ->> 'agreementAccepted')::boolean IS DISTINCT FROM true
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF classified ->> 'kind' = 'accepted' THEN
    SELECT coalesce(jsonb_object_agg(item ->> 'key', true), '{}'::jsonb)
    INTO expected_confirmations
    FROM jsonb_array_elements(coalesce(classified -> 'agreement' -> 'confirmations', '[]'::jsonb)) AS item;
    IF (p_data ->> 'offerVersion')::integer IS DISTINCT FROM (classified ->> 'offerVersion')::integer
      OR (p_data ->> 'priceMinor')::integer IS DISTINCT FROM (classified ->> 'priceMinor')::integer
      OR p_data ->> 'taxBehaviour' IS DISTINCT FROM classified ->> 'taxBehaviour'
      OR (p_data ->> 'taxMinor') IS DISTINCT FROM (classified ->> 'taxMinor')
      OR p_data ->> 'cadence' IS DISTINCT FROM classified ->> 'cadence'
      OR p_data ->> 'agreementRef' IS DISTINCT FROM classified -> 'agreement' ->> 'versionRef'
      OR (p_data -> 'confirmations') IS DISTINCT FROM expected_confirmations
      OR (p_data -> 'conditions') IS DISTINCT FROM (classified -> 'conditions')
      OR ((p_data ->> 'recurringConsent')::boolean IS DISTINCT FROM true AND (classified ->> 'recurring')::boolean)
      OR ((p_data ->> 'recurringConsent')::boolean AND NOT (classified ->> 'recurring')::boolean)
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    result := jsonb_build_object(
      'status', 'success',
      'existing', true,
      'offerRef', classified ->> 'offerRef',
      'acceptedAt', classified ->> 'acceptedAt'
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  IF (p_data ->> 'offerVersion')::integer IS DISTINCT FROM sub.record_version
    OR (p_data ->> 'priceMinor')::integer IS DISTINCT FROM sub.amount_minor
    OR p_data ->> 'taxBehaviour' IS DISTINCT FROM sub.tax_behaviour
    OR p_data ->> 'cadence' IS DISTINCT FROM sub.cadence_snapshot
    OR p_data ->> 'agreementRef' IS DISTINCT FROM classified -> 'agreement' ->> 'versionRef'
    OR (
      sub.tax_amount_minor IS NULL AND jsonb_typeof(p_data -> 'taxMinor') <> 'null'
    )
    OR (
      sub.tax_amount_minor IS NOT NULL
      AND (p_data ->> 'taxMinor')::integer IS DISTINCT FROM sub.tax_amount_minor
    )
  THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  IF locked_plan.id IS NULL
    OR locked_plan.status IS DISTINCT FROM 'APPROVED'
    OR locked_plan.product_code IS DISTINCT FROM classified ->> 'productCode'
    OR locked_plan.effective_from > pg_catalog.now()
    OR (locked_plan.effective_to IS NOT NULL AND locked_plan.effective_to <= pg_catalog.now())
    OR (
      locked_plan.amount_minor IS DISTINCT FROM sub.amount_minor
      AND sub.amount_minor IS DISTINCT FROM admin_private.commercial_billable_amount_v1(sub.id)
    )
    OR locked_plan.tax_behaviour IS DISTINCT FROM sub.tax_behaviour
    OR locked_plan.billing_cadence IS DISTINCT FROM sub.cadence_snapshot
    OR locked_plan.terms_ref IS DISTINCT FROM sub.terms_ref
    OR locked_plan.currency IS DISTINCT FROM sub.currency
  THEN
    result := jsonb_build_object(
      'status', CASE
        WHEN locked_plan.status = 'RETIRED' THEN 'superseded'
        WHEN locked_plan.effective_to IS NOT NULL AND locked_plan.effective_to <= pg_catalog.now() THEN 'expired'
        ELSE 'changed'
      END,
      'offerRef', sub.public_ref
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  SELECT * INTO locked_conditions
  FROM public.commercial_plan_conditions
  WHERE id = (classified ->> 'conditionsId')::uuid
    AND plan_version_id = locked_plan.id
    AND status = 'APPROVED'
  FOR UPDATE;
  IF NOT FOUND THEN
    result := jsonb_build_object('status', 'conditions_pending', 'offerRef', sub.public_ref);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, result);
    RETURN result;
  END IF;

  submitted_conditions := p_data -> 'conditions';
  IF jsonb_typeof(submitted_conditions) <> 'object'
    OR (
      SELECT count(*) FROM jsonb_object_keys(submitted_conditions)
    ) NOT IN (11, 14)
    OR NOT (
      submitted_conditions ? 'tier' AND submitted_conditions ? 'includedMinutes'
      AND submitted_conditions ? 'minutesRollover' AND submitted_conditions ? 'baseAmountMinor'
      AND submitted_conditions ? 'guardIncluded' AND submitted_conditions ? 'guardUnitMinor'
      AND submitted_conditions ? 'guardQuantity' AND submitted_conditions ? 'overagePermitted'
      AND submitted_conditions ? 'overageRateMinor' AND submitted_conditions ? 'overageOptIn'
      AND submitted_conditions ? 'overageCapMinor'
    )
    OR (
      (SELECT count(*) FROM jsonb_object_keys(submitted_conditions)) = 14
      AND NOT (
        submitted_conditions ? 'managedBusinessNumberIncluded'
        AND submitted_conditions ? 'managedBusinessNumberMinor'
        AND submitted_conditions ? 'managedRoutingMinutes'
      )
    )
    OR jsonb_typeof(submitted_conditions -> 'overageOptIn') <> 'boolean'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF (submitted_conditions - 'overageOptIn' - 'overageCapMinor') IS DISTINCT FROM (classified -> 'conditions') THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  overage_opt_in := (submitted_conditions ->> 'overageOptIn')::boolean;
  IF overage_opt_in THEN
    IF (classified -> 'conditions' ->> 'overagePermitted')::boolean IS DISTINCT FROM true
      OR jsonb_typeof(submitted_conditions -> 'overageCapMinor') <> 'number'
      OR (submitted_conditions ->> 'overageCapMinor') !~ '^[0-9]+$'
      OR (submitted_conditions ->> 'overageCapMinor')::integer < 1
      OR (submitted_conditions ->> 'overageCapMinor')::integer > 100000000
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    overage_cap := (submitted_conditions ->> 'overageCapMinor')::integer;
  ELSE
    IF jsonb_typeof(submitted_conditions -> 'overageCapMinor') <> 'null' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    overage_cap := NULL;
  END IF;

  IF sub.cadence_snapshot IN ('MONTH', 'YEAR') AND (p_data ->> 'recurringConsent')::boolean IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF sub.cadence_snapshot = 'ONCE' AND (p_data ->> 'recurringConsent')::boolean THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT coalesce(jsonb_object_agg(item ->> 'key', true), '{}'::jsonb)
  INTO expected_confirmations
  FROM jsonb_array_elements(coalesce(classified -> 'agreement' -> 'confirmations', '[]'::jsonb)) AS item;
  submitted_confirmations := p_data -> 'confirmations';
  IF submitted_confirmations IS DISTINCT FROM expected_confirmations THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_each(submitted_confirmations) AS entered
    WHERE jsonb_typeof(entered.value) <> 'boolean' OR (entered.value)::text <> 'true'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  PERFORM 1
  FROM public.commercial_agreement_versions
  WHERE id = (classified ->> 'agreementId')::uuid
    AND status = 'APPROVED'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'terms_pending', 'offerRef', sub.public_ref);
  END IF;

  UPDATE public.commercial_subscriptions
  SET state = 'ACCEPTED'
  WHERE id = sub.id
    AND state = 'OFFERED'
    AND record_version = sub.record_version
    AND customer_id = customer;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;

  INSERT INTO public.commercial_offer_acceptances(
    request_id, subscription_id, customer_id, business_id, product_code, plan_version_id,
    agreement_version_id, agreement_version_ref, agreement_content_hash, agreement_title,
    agreement_body, cancellation_text, terms_snapshot, amount_minor, currency, tax_behaviour,
    tax_amount_minor, cadence, subscription_record_version, recurring_consent_at,
    plan_tier, included_minutes, minutes_rollover, base_amount_minor,
    guard_included, guard_unit_amount_minor, guard_quantity,
    managed_business_number_included, managed_business_number_amount_minor, managed_routing_minutes,
    overage_permitted, overage_rate_minor, overage_opt_in, overage_cap_minor, overage_consent_at,
    conditions_id, conditions_record_version, confirmations,
    email_snapshot, actor_customer_id, auth_user_id
  ) VALUES (
    p_request, sub.id, customer, sub.business_id, classified ->> 'productCode', (classified ->> 'planVersionId')::uuid,
    (classified ->> 'agreementId')::uuid, classified -> 'agreement' ->> 'versionRef', classified ->> 'agreementHash',
    classified -> 'agreement' ->> 'title', classified -> 'agreement' ->> 'body', classified -> 'agreement' ->> 'cancellation',
    jsonb_build_object(
      'offerRef', sub.public_ref,
      'offerVersion', sub.record_version,
      'product', classified ->> 'product',
      'businessName', classified ->> 'businessName',
      'locations', classified -> 'locations',
      'guardLocations', coalesce(classified -> 'guardLocations', '[]'::jsonb),
      'services', classified -> 'services',
      'priceMinor', sub.amount_minor,
      'currency', sub.currency,
      'taxBehaviour', sub.tax_behaviour,
      'taxMinor', to_jsonb(sub.tax_amount_minor),
      'totalMinor', classified -> 'totalMinor',
      'cadence', sub.cadence_snapshot,
      'agreementRef', classified -> 'agreement' ->> 'versionRef',
      'agreementHash', classified ->> 'agreementHash',
      'confirmations', classified -> 'agreement' -> 'confirmations',
      'conditions', classified -> 'conditions' || jsonb_build_object(
        'overageOptIn', overage_opt_in,
        'overageCapMinor', to_jsonb(overage_cap)
      )
    ),
    sub.amount_minor, sub.currency, sub.tax_behaviour, sub.tax_amount_minor, sub.cadence_snapshot,
    sub.record_version,
    CASE WHEN sub.cadence_snapshot = 'ONCE' THEN NULL ELSE pg_catalog.now() END,
    locked_conditions.tier_label,
    locked_conditions.included_minutes,
    locked_conditions.minutes_rollover,
    locked_conditions.base_amount_minor,
    coalesce((classified -> 'conditions' ->> 'guardIncluded')::boolean, false),
    locked_conditions.guard_unit_amount_minor,
    coalesce((classified -> 'conditions' ->> 'guardQuantity')::integer, 0),
    EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub.id
    ),
    CASE WHEN EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub.id
    ) THEN 999 ELSE NULL END,
    CASE WHEN EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub.id
    ) THEN 1000 ELSE NULL END,
    locked_conditions.overage_rate_minor IS NOT NULL,
    locked_conditions.overage_rate_minor,
    overage_opt_in,
    overage_cap,
    CASE WHEN overage_opt_in THEN pg_catalog.now() ELSE NULL END,
    locked_conditions.id,
    locked_conditions.record_version,
    submitted_confirmations, email, customer, actor
  )
  RETURNING id, accepted_at INTO acceptance_id, accepted_stamp;

  INSERT INTO public.commercial_subscription_events(
    subscription_id, actor_id, request_id, from_state, to_state, reason
  ) VALUES (
    sub.id, actor, p_request, 'OFFERED', 'ACCEPTED', 'Customer accepted the commercial offer.'
  );

  result := jsonb_build_object(
    'status', 'success',
    'existing', false,
    'offerRef', sub.public_ref,
    'acceptedAt', accepted_stamp
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, result);
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_offer_draft_v1(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_draft_v1(text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.telloya_offer_draft_command_v1(text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_offer_draft_command_v1(text, uuid, text, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.telloya_prepare_offer_from_draft_v1(text, uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_prepare_offer_from_draft_v1(text, uuid, uuid, integer, text) TO service_role;
REVOKE ALL ON FUNCTION public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_offer_command_v1(text, uuid, text, jsonb) TO service_role;

DROP FUNCTION IF EXISTS public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.telloya_managed_routing_decision_v1(text, timestamptz, timestamptz, text, integer);

CREATE TABLE IF NOT EXISTS admin_private.telloya_managed_routing_warnings (
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions(id) ON DELETE CASCADE,
  billing_period_start timestamptz NOT NULL,
  threshold text NOT NULL CHECK (threshold IN ('warn_80', 'exhausted_100')),
  used_minutes integer NOT NULL CHECK (used_minutes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, billing_period_start, threshold)
);
ALTER TABLE admin_private.telloya_managed_routing_warnings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.telloya_managed_routing_warnings FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_eligibility_v1(p_subscription uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  sub public.commercial_subscriptions;
BEGIN
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL THEN
    RETURN 'missing_subscription';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN 'not_managed_number';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.commercial_offer_acceptances acceptance
    WHERE acceptance.subscription_id = p_subscription
  ) THEN
    RETURN 'not_accepted';
  END IF;
  IF sub.state IS DISTINCT FROM 'ACTIVE' THEN
    RETURN 'not_active';
  END IF;
  IF sub.current_period_start IS NULL OR sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
    RETURN 'period_closed';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.service_provisions provision
    JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
    WHERE entitlement.commercial_subscription_id = p_subscription
      AND provision.state = 'SUSPENDED'
  ) THEN
    RETURN 'suspended';
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_private.telloya_activation_controls control
    WHERE control.subscription_id = p_subscription
      AND control.state = 'suspended'
  ) THEN
    RETURN 'suspended';
  END IF;
  IF NOT admin_private.telloya_managed_connection_ready_v1(p_subscription) THEN
    RETURN 'connection_unverified';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.telloya_location_operational_releases release
    WHERE release.subscription_id = p_subscription
      AND release.revoked_at IS NULL
  ) THEN
    RETURN 'not_released';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_eligibility_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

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
  sub public.commercial_subscriptions;
  setup admin_private.telloya_managed_number_setup;
  reservation admin_private.telloya_managed_routing_reservations;
  period_start timestamptz;
  period_end timestamptz;
  used integer;
BEGIN
  IF p_event_id IS NULL OR char_length(p_event_id) < 8 OR char_length(p_event_id) > 128
    OR p_subscription IS NULL
    OR p_number_e164 IS NULL OR p_number_e164 !~ '^\+[1-9][0-9]{7,14}$'
    OR p_billable_seconds IS NULL OR p_billable_seconds < 0 OR p_billable_seconds > 86400
    OR p_started_at IS NULL OR p_ended_at IS NULL OR p_ended_at < p_started_at
    OR (p_call_id IS NOT NULL AND (char_length(p_call_id) < 8 OR char_length(p_call_id) > 128))
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing_subscription');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;

  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup
  WHERE subscription_id = p_subscription
  FOR UPDATE;
  IF setup.assigned_number_e164 IS DISTINCT FROM p_number_e164 THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'number_mismatch');
  END IF;

  PERFORM admin_private.telloya_managed_release_expired_reservations_v1(p_subscription);

  minutes := ceil(p_billable_seconds::numeric / 60.0)::integer;
  SELECT * INTO existing FROM admin_private.telloya_managed_routing_usage WHERE event_id = p_event_id;
  IF existing.event_id IS NOT NULL THEN
    IF existing.subscription_id IS DISTINCT FROM p_subscription
      OR existing.number_e164 IS DISTINCT FROM p_number_e164
      OR existing.billable_seconds IS DISTINCT FROM p_billable_seconds
      OR existing.call_id IS DISTINCT FROM p_call_id
    THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN jsonb_build_object('status', 'success', 'duplicate', true, 'minutes', existing.billable_minutes);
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
    IF reservation.number_e164 IS DISTINCT FROM p_number_e164 THEN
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
    p_event_id, p_subscription, p_number_e164, p_call_id, period_start, period_end,
    p_billable_seconds, minutes, p_started_at, p_ended_at
  );

  IF reservation.id IS NOT NULL AND reservation.state = 'open' THEN
    UPDATE admin_private.telloya_managed_routing_reservations
    SET state = 'consumed',
        released_at = pg_catalog.now(),
        settled_event_id = p_event_id
    WHERE id = reservation.id
      AND state = 'open';
  END IF;

  used := admin_private.telloya_managed_routing_used_minutes_v1(p_subscription, period_start, period_end);
  IF used >= 800 THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes
    ) VALUES (p_subscription, period_start, 'warn_80', used)
    ON CONFLICT DO NOTHING;
  END IF;
  IF used >= 1000 THEN
    INSERT INTO admin_private.telloya_managed_routing_warnings (
      subscription_id, billing_period_start, threshold, used_minutes
    ) VALUES (p_subscription, period_start, 'exhausted_100', used)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN jsonb_build_object(
    'status', 'success',
    'duplicate', false,
    'minutes', minutes,
    'usedMinutes', used,
    'overageCharged', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_ingest_v1(text, uuid, text, integer, timestamptz, timestamptz, text)
  TO service_role;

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
  remaining integer;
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

  used := admin_private.telloya_managed_routing_used_minutes_v1(sub.id, sub.current_period_start, sub.current_period_end);
  reserved := admin_private.telloya_managed_routing_reserved_minutes_v1(sub.id, sub.current_period_start, sub.current_period_end);
  remaining := managed.routing_minutes - used - reserved;
  IF remaining >= p_reserve_minutes THEN
    decision := 'ring_mobile';
    reason := 'allowance_available';
    INSERT INTO admin_private.telloya_managed_routing_reservations (
      call_id, subscription_id, number_e164, billing_period_start, billing_period_end,
      reserved_minutes, state, expires_at
    ) VALUES (
      p_call_id, sub.id, p_number_e164, sub.current_period_start, sub.current_period_end,
      p_reserve_minutes, 'open', pg_catalog.now() + interval '15 minutes'
    )
    ON CONFLICT (subscription_id, call_id) WHERE state = 'open' DO NOTHING;
    GET DIAGNOSTICS inserted = ROW_COUNT;
    IF inserted > 0 THEN
      reserved := reserved + p_reserve_minutes;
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
        reserved := admin_private.telloya_managed_routing_reserved_minutes_v1(sub.id, existing.billing_period_start, existing.billing_period_end);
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
    'disconnectConnectedCall', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_decision_v1(text, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_decision_v1(text, text, integer)
  TO service_role;


CREATE OR REPLACE FUNCTION public.telloya_managed_number_setup_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_expected_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid;
  sub public.commercial_subscriptions;
  current admin_private.telloya_managed_number_setup;
  area text;
  destination text;
  assigned text;
  allocation_ref text;
  configuration text;
  recorded_test text;
  dest_verified boolean;
  details_changed boolean;
BEGIN
  actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_expected_version IS NULL OR p_expected_version < 0
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'missing');
  END IF;
  area := coalesce(p_payload ->> 'preferredDiallingArea', '');
  destination := nullif(p_payload ->> 'destinationMobileE164', '');
  assigned := nullif(p_payload ->> 'assignedNumberE164', '');
  allocation_ref := coalesce(p_payload ->> 'providerAllocationRef', '');
  configuration := coalesce(p_payload ->> 'configurationStatus', 'pending');
  recorded_test := coalesce(p_payload ->> 'testResult', 'pending');
  IF char_length(area) > 80
    OR char_length(allocation_ref) > 128
    OR (destination IS NOT NULL AND destination !~ '^\+447[0-9]{9}$')
    OR (assigned IS NOT NULL AND assigned !~ '^\+44[1-9][0-9]{8,9}$')
    OR configuration NOT IN ('pending', 'configured')
    OR recorded_test NOT IN ('pending', 'passed', 'failed')
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF assigned IS NOT NULL AND destination IS NOT NULL AND assigned = destination THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'routing_loop');
  END IF;
  IF configuration = 'configured' AND (assigned IS NULL OR destination IS NULL) THEN
    RETURN jsonb_build_object('status', 'invalid', 'reason', 'configuration_requires_numbers');
  END IF;
  IF recorded_test = 'passed' AND (configuration IS DISTINCT FROM 'configured' OR assigned IS NULL OR destination IS NULL) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'verification_incomplete');
  END IF;
  IF assigned IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_private.telloya_managed_number_setup other
    WHERE other.subscription_id IS DISTINCT FROM p_subscription
      AND (
        other.assigned_number_e164 = assigned
        OR other.destination_mobile_e164 = assigned
      )
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'duplicate_allocation');
  END IF;
  IF destination IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_private.telloya_managed_number_setup other
    WHERE other.subscription_id IS DISTINCT FROM p_subscription
      AND other.assigned_number_e164 = destination
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'routing_loop');
  END IF;

  SELECT * INTO current FROM admin_private.telloya_managed_number_setup WHERE subscription_id = p_subscription FOR UPDATE;
  dest_verified := false;
  IF current.subscription_id IS NULL THEN
    IF p_expected_version IS DISTINCT FROM 0 THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    dest_verified := (recorded_test = 'passed');
    BEGIN
      INSERT INTO admin_private.telloya_managed_number_setup (
        subscription_id, preferred_dialling_area, destination_mobile_e164, assigned_number_e164,
        provider_allocation_ref, configuration_status, test_result, destination_verified, actor_id, record_version
      ) VALUES (
        p_subscription, area, destination, assigned, allocation_ref, configuration, recorded_test, dest_verified, actor, 1
      );
    EXCEPTION WHEN unique_violation THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'duplicate_allocation');
    END;
    RETURN jsonb_build_object('status', 'success', 'recordVersion', 1, 'destinationVerified', dest_verified);
  END IF;
  IF current.record_version IS DISTINCT FROM p_expected_version THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  details_changed := current.destination_mobile_e164 IS DISTINCT FROM destination
    OR current.assigned_number_e164 IS DISTINCT FROM assigned
    OR current.provider_allocation_ref IS DISTINCT FROM allocation_ref;
  IF details_changed THEN
    IF recorded_test = 'passed' THEN
      RETURN jsonb_build_object('status', 'denied', 'reason', 'verification_stale');
    END IF;
    recorded_test := CASE WHEN recorded_test = 'failed' THEN 'failed' ELSE 'pending' END;
    dest_verified := false;
  ELSE
    dest_verified := (recorded_test = 'passed');
  END IF;
  BEGIN
    UPDATE admin_private.telloya_managed_number_setup
    SET preferred_dialling_area = area,
        destination_mobile_e164 = destination,
        assigned_number_e164 = assigned,
        provider_allocation_ref = allocation_ref,
        configuration_status = configuration,
        test_result = recorded_test,
        destination_verified = dest_verified,
        actor_id = actor,
        record_version = current.record_version + 1,
        updated_at = now()
    WHERE subscription_id = p_subscription;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'duplicate_allocation');
  END;
  RETURN jsonb_build_object('status', 'success', 'recordVersion', current.record_version + 1, 'destinationVerified', dest_verified);
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_number_setup_command_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_number_setup_command_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.telloya_enquiry_connection_discussion_v1(
  p_token text,
  p_request uuid,
  p_enquiry uuid,
  p_version integer,
  p_method text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  enquiry public.enquiries;
  note text;
BEGIN
  sess := public.admin_session_v1(p_token);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_request IS NULL OR p_enquiry IS NULL OR p_version IS NULL
    OR p_method IS NULL OR p_method NOT IN ('existing_forwarding', 'managed_business_number', 'unknown')
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO enquiry FROM public.enquiries WHERE id = p_enquiry FOR UPDATE;
  IF enquiry.id IS NULL OR enquiry.record_version IS DISTINCT FROM p_version THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  IF enquiry.source IS DISTINCT FROM 'telloya' THEN
    RETURN jsonb_build_object('status', 'denied');
  END IF;
  note := CASE p_method
    WHEN 'managed_business_number' THEN 'Discussion record: Managed Business Number. This is not a commercial selection or a charge.'
    WHEN 'existing_forwarding' THEN 'Discussion record: existing number with customer-managed forwarding. This is not a commercial selection.'
    ELSE 'Discussion record: connection method not yet agreed. This is not a commercial selection.'
  END;
  UPDATE public.enquiries
  SET payload = jsonb_set(coalesce(payload, '{}'::jsonb), '{agreedConnectionMethod}', to_jsonb(p_method), true),
      record_version = record_version + 1,
      updated_at = now()
  WHERE id = p_enquiry;
  INSERT INTO public.enquiry_events(enquiry_id, actor_id, event, note)
  VALUES (p_enquiry, (sess ->> 'userId')::uuid, 'triaged', note);
  RETURN jsonb_build_object('status', 'success');
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_enquiry_connection_discussion_v1(text, uuid, uuid, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_enquiry_connection_discussion_v1(text, uuid, uuid, integer, text)
  TO service_role;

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
  v_minutes_text := CASE WHEN v_minutes IS NULL THEN 'confirmed in the quotation' ELSE v_minutes::text END;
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
  SELECT * INTO managed FROM admin_private.commercial_offer_managed_number WHERE subscription_id = selected.subscription_id;
  IF managed.subscription_id IS NULL THEN
    RETURN result;
  END IF;
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = selected.subscription_id;
  used := CASE
    WHEN selected.period_start IS NULL OR selected.period_end IS NULL THEN 0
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
    'routingRemainingMinutes', greatest(managed.routing_minutes - used, 0),
    'routingPeriodEnd', period_end,
    'destinationMobileMasked', masked
  );
  notes := coalesce(result -> 'usage' -> 'notes', '[]'::jsonb);
  IF used >= managed.routing_minutes THEN
    notes := notes || jsonb_build_array(
      'Your included mobile routing minutes have been used. Calls to your business number are now going directly to your Telloya AI receptionist, subject to your remaining AI allowance.'
    );
  ELSIF used >= 800 THEN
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

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_activation_blocked_v1(p_subscription uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) AND NOT admin_private.telloya_managed_connection_ready_v1(p_subscription);
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_activation_blocked_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_activation_blocked_v1(p_subscription uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.telloya_managed_activation_blocked_v1(p_subscription);
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_activation_blocked_v1(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_activation_blocked_v1(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_number_setup_v1(
  p_token text,
  p_subscription uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid;
  setup admin_private.telloya_managed_number_setup;
BEGIN
  actor := admin_private.telloya_admin_demo_actor_v1(p_token);
  IF actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF p_subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number managed
    WHERE managed.subscription_id = p_subscription
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'not_managed_number');
  END IF;
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = p_subscription;
  IF setup.subscription_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'ready',
      'recordVersion', 0,
      'preferredDiallingArea', '',
      'destinationMobileE164', NULL,
      'assignedNumberE164', NULL,
      'providerAllocationRef', '',
      'configurationStatus', 'pending',
      'testResult', 'pending',
      'destinationVerified', false
    );
  END IF;
  RETURN jsonb_build_object(
    'status', 'ready',
    'recordVersion', setup.record_version,
    'preferredDiallingArea', setup.preferred_dialling_area,
    'destinationMobileE164', setup.destination_mobile_e164,
    'assignedNumberE164', setup.assigned_number_e164,
    'providerAllocationRef', setup.provider_allocation_ref,
    'configurationStatus', setup.configuration_status,
    'testResult', setup.test_result,
    'destinationVerified', setup.destination_verified
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_number_setup_v1(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_number_setup_v1(text, uuid)
  TO service_role;

ALTER TABLE public.commercial_offer_acceptances
  ADD COLUMN IF NOT EXISTS managed_business_number_included boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS managed_business_number_amount_minor integer,
  ADD COLUMN IF NOT EXISTS managed_routing_minutes integer;

ALTER TABLE public.commercial_offer_acceptances
  DROP CONSTRAINT IF EXISTS commercial_offer_acceptances_price_composition;

ALTER TABLE public.commercial_offer_acceptances
  ADD CONSTRAINT commercial_offer_acceptances_price_composition CHECK (
    base_amount_minor
    + CASE WHEN guard_included THEN guard_unit_amount_minor * guard_quantity ELSE 0 END
    + CASE WHEN managed_business_number_included THEN managed_business_number_amount_minor ELSE 0 END
    = amount_minor
  );

ALTER TABLE public.commercial_offer_acceptances
  DROP CONSTRAINT IF EXISTS commercial_offer_acceptances_managed_shape;

ALTER TABLE public.commercial_offer_acceptances
  ADD CONSTRAINT commercial_offer_acceptances_managed_shape CHECK (
    (
      managed_business_number_included = false
      AND managed_business_number_amount_minor IS NULL
      AND managed_routing_minutes IS NULL
    )
    OR (
      managed_business_number_included = true
      AND managed_business_number_amount_minor = 999
      AND managed_routing_minutes = 1000
    )
  );

ALTER FUNCTION public.customer_portal_connection_v1(text, text)
  RENAME TO customer_portal_connection_standard_v1;

ALTER FUNCTION public.customer_portal_connection_standard_v1(text, text)
  SET SCHEMA admin_private;

REVOKE ALL ON FUNCTION admin_private.customer_portal_connection_standard_v1(text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.customer_portal_connection_v1(
  p_token_hash text,
  p_selector text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  sess jsonb;
  customer uuid;
  sub public.commercial_subscriptions;
  membership text;
  setup admin_private.telloya_managed_number_setup;
  assigned text;
  masked text;
  check_status text;
  stage text;
  setup_status text;
  business_name text;
  locations jsonb;
  managed boolean;
BEGIN
  result := admin_private.customer_portal_connection_standard_v1(p_token_hash, p_selector);
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN result;
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN result;
  END;
  SELECT * INTO sub
  FROM public.commercial_subscriptions
  WHERE public_ref = p_selector
    AND customer_id = customer
    AND grant_kind = 'BILLABLE'
  LIMIT 1;
  IF sub.id IS NULL THEN
    RETURN result;
  END IF;
  SELECT membership.status INTO membership
  FROM public.business_memberships membership
  WHERE membership.customer_id = customer
    AND membership.business_id = sub.business_id;
  IF membership IS DISTINCT FROM 'verified' THEN
    RETURN result;
  END IF;
  managed := EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number offer
    WHERE offer.subscription_id = sub.id
  );
  IF NOT managed THEN
    IF result IS NULL OR result ->> 'status' IS DISTINCT FROM 'ready' THEN
      RETURN result;
    END IF;
    RETURN result || jsonb_build_object(
      'connectionMethod', 'existing_forwarding',
      'managedSetupStatus', NULL
    );
  END IF;
  IF sub.state NOT IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END') THEN
    RETURN result;
  END IF;
  SELECT * INTO setup FROM admin_private.telloya_managed_number_setup WHERE subscription_id = sub.id;
  assigned := setup.assigned_number_e164;
  masked := CASE
    WHEN setup.destination_mobile_e164 IS NULL THEN NULL
    ELSE regexp_replace(setup.destination_mobile_e164, '[0-9](?=[0-9]{4})', '*', 'g')
  END;
  check_status := CASE
    WHEN setup.destination_verified THEN 'verified'
    WHEN setup.test_result = 'failed' THEN 'failed'
    WHEN setup.configuration_status = 'configured' THEN 'pending'
    ELSE 'not_started'
  END;
  stage := CASE
    WHEN assigned IS NULL THEN 'waiting_for_telloya'
    ELSE 'ready'
  END;
  setup_status := CASE
    WHEN EXISTS (
      SELECT 1 FROM admin_private.telloya_location_operational_releases release
      WHERE release.subscription_id = sub.id
        AND release.revoked_at IS NULL
    ) AND setup.destination_verified THEN 'live'
    WHEN setup.destination_verified THEN 'verified'
    WHEN setup.configuration_status = 'configured' THEN 'configured'
    ELSE 'pending'
  END;
  SELECT display_name INTO business_name FROM public.businesses WHERE id = sub.business_id;
  IF result IS NOT NULL AND result ->> 'status' = 'ready' AND jsonb_typeof(result -> 'locations') = 'array' THEN
    SELECT coalesce(jsonb_agg(
      (place.item - 'forwardingLabel' - 'carrierName' - 'serviceName' - 'guideShared' - 'guideAcknowledged')
      || jsonb_build_object(
        'e164', CASE WHEN assigned IS NULL THEN NULL ELSE assigned END,
        'releaseId', NULL,
        'stage', stage,
        'forwardingLabel', NULL,
        'carrierName', NULL,
        'serviceName', NULL,
        'guideShared', false,
        'guideAcknowledged', false,
        'checkStatus', check_status,
        'existingNumberMasked', masked,
        'customerConfirmed', false,
        'instructionsAvailable', false,
        'verified', false,
        'live', false
      )
    ), '[]'::jsonb)
    INTO locations
    FROM jsonb_array_elements(coalesce(result -> 'locations', '[]'::jsonb)) AS place(item);
  ELSE
    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'locationId', location.id,
        'locationName', coalesce(nullif(btrim(location.location_name), ''), 'Selected location'),
        'configurationVersion', 1,
        'e164', CASE WHEN assigned IS NULL THEN NULL ELSE assigned END,
        'releaseId', NULL,
        'stage', stage,
        'forwardingLabel', NULL,
        'carrierName', NULL,
        'serviceName', NULL,
        'guideShared', false,
        'guideAcknowledged', false,
        'checkStatus', check_status,
        'existingNumberMasked', masked,
        'customerConfirmed', false,
        'instructionsAvailable', false,
        'verified', false,
        'live', false,
        'withdrawn', false
      ) ORDER BY location.id
    ), '[]'::jsonb)
    INTO locations
    FROM public.onboarding_requests request
    JOIN admin_private.onboarding_request_locations selected
      ON selected.onboarding_request_id = request.id
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = sub.business_id
    WHERE request.commercial_subscription_id = sub.id
      AND request.customer_id = customer
      AND request.business_id = sub.business_id;
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', sub.public_ref,
    'businessName', coalesce(nullif(btrim(business_name), ''), 'Your business'),
    'locations', locations,
    'live', false,
    'forwardingVerified', false,
    'activationPermitted', false,
    'connectionMethod', 'managed_business_number',
    'managedSetupStatus', setup_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_connection_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_connection_v1(text, text)
  TO service_role;

ALTER FUNCTION public.customer_portal_save_connection_v1(text, uuid, jsonb)
  RENAME TO customer_portal_save_connection_standard_v1;

ALTER FUNCTION public.customer_portal_save_connection_standard_v1(text, uuid, jsonb)
  SET SCHEMA admin_private;

REVOKE ALL ON FUNCTION admin_private.customer_portal_save_connection_standard_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.customer_portal_save_connection_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  selector text;
  sub_id uuid;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  selector := p_payload ->> 'reference';
  SELECT subscription.id INTO sub_id
  FROM public.commercial_subscriptions subscription
  WHERE subscription.public_ref = selector
    AND subscription.customer_id = customer
    AND subscription.grant_kind = 'BILLABLE'
  LIMIT 1;
  IF sub_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub_id
    )
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'managed_business_number', 'live', false, 'forwardingVerified', false);
  END IF;
  RETURN admin_private.customer_portal_save_connection_standard_v1(p_token_hash, p_request, p_payload);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_save_connection_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_save_connection_v1(text, uuid, jsonb)
  TO service_role;

ALTER FUNCTION public.customer_portal_forwarding_confirmation_v1(text, uuid, jsonb)
  RENAME TO customer_portal_forwarding_confirmation_standard_v1;

ALTER FUNCTION public.customer_portal_forwarding_confirmation_standard_v1(text, uuid, jsonb)
  SET SCHEMA admin_private;

REVOKE ALL ON FUNCTION admin_private.customer_portal_forwarding_confirmation_standard_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.customer_portal_forwarding_confirmation_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  selector text;
  sub_id uuid;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  selector := coalesce(p_payload ->> 'reference', p_payload ->> 'selector');
  SELECT subscription.id INTO sub_id
  FROM public.commercial_subscriptions subscription
  WHERE subscription.public_ref = selector
    AND subscription.customer_id = customer
    AND subscription.grant_kind = 'BILLABLE'
  LIMIT 1;
  IF sub_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM admin_private.commercial_offer_managed_number managed
      WHERE managed.subscription_id = sub_id
    )
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'managed_business_number', 'live', false, 'forwardingVerified', false);
  END IF;
  RETURN admin_private.customer_portal_forwarding_confirmation_standard_v1(p_token_hash, p_request, p_payload);
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_forwarding_confirmation_v1(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_forwarding_confirmation_v1(text, uuid, jsonb)
  TO service_role;

ALTER FUNCTION admin_private.commercial_activation_readiness_v1(uuid)
  RENAME TO commercial_activation_readiness_standard_v1;

CREATE FUNCTION admin_private.commercial_activation_readiness_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  req jsonb;
  rewritten jsonb := '[]'::jsonb;
  item jsonb;
  managed boolean;
  ready boolean;
BEGIN
  result := admin_private.commercial_activation_readiness_standard_v1(p_subscription);
  managed := EXISTS (
    SELECT 1 FROM admin_private.commercial_offer_managed_number offer
    WHERE offer.subscription_id = p_subscription
  );
  IF NOT managed THEN
    RETURN result;
  END IF;
  ready := admin_private.telloya_managed_connection_ready_v1(p_subscription);
  FOR item IN SELECT jsonb_array_elements(coalesce(result -> 'requirements', '[]'::jsonb))
  LOOP
    IF item ->> 'id' = 'forwarding_verified' THEN
      item := jsonb_build_object(
        'id', 'managed_connection',
        'label', 'Managed routing verification',
        'status', CASE WHEN ready THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN ready THEN 'The assigned business number and destination mobile are recorded and verified. Call forwarding is not used.'
          ELSE 'Managed Business Number verification is outstanding. A forwarding test is not a substitute. Live answering stays off.'
        END
      );
    ELSIF item ->> 'id' = 'safe_instruction' THEN
      item := item || jsonb_build_object(
        'status', 'met',
        'explanation', 'Managed Business Number does not use customer call-forwarding instructions.'
      );
    ELSIF item ->> 'id' = 'business_number' THEN
      item := item || jsonb_build_object(
        'status', CASE WHEN ready THEN 'met' ELSE 'outstanding' END,
        'explanation', CASE
          WHEN ready THEN 'The dedicated managed business number is assigned. Callers must dial that number.'
          ELSE 'The dedicated managed business number is not yet assigned and verified.'
        END
      );
    END IF;
    rewritten := rewritten || jsonb_build_array(item);
  END LOOP;
  RETURN result || jsonb_build_object('requirements', rewritten);
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_activation_readiness_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.commercial_activation_readiness_standard_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

ALTER FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  RENAME TO admin_telloya_activation_command_mvp_v1;

ALTER FUNCTION public.admin_telloya_activation_command_mvp_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  SET SCHEMA admin_private;

REVOKE ALL ON FUNCTION admin_private.admin_telloya_activation_command_mvp_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_telloya_activation_command_v1(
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
  IF p_operation IN ('evaluate', 'release')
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

ALTER FUNCTION admin_private.commercial_forwarding_projection_v1(uuid)
  RENAME TO commercial_forwarding_projection_standard_v1;

CREATE FUNCTION admin_private.commercial_forwarding_projection_v1(p_subscription uuid)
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
  SELECT coalesce(jsonb_agg(
    loc || jsonb_build_object(
      'e164', assigned,
      'forwardingMode', NULL,
      'forwardingLabel', NULL,
      'carrierKnown', false,
      'carrierName', NULL,
      'instruction', NULL,
      'notice', 'Telloya assigns and configures this business number. You do not need to set up call forwarding.',
      'connectionEvidence', CASE
        WHEN setup.destination_verified THEN 'verified'
        WHEN assigned IS NOT NULL THEN 'allocated'
        ELSE 'waiting'
      END,
      'status', CASE WHEN assigned IS NOT NULL THEN 'shared' ELSE 'needed' END
    )
  ), '[]'::jsonb)
  INTO locations
  FROM jsonb_array_elements(coalesce(result -> 'customer' -> 'locations', '[]'::jsonb)) AS loc;
  RETURN result
    || jsonb_build_object(
      'complete', assigned IS NOT NULL AND setup.destination_verified,
      'customer', jsonb_build_object(
        'state', CASE
          WHEN setup.destination_verified THEN 'shared'
          WHEN assigned IS NOT NULL THEN 'partial'
          ELSE 'needed'
        END,
        'sharedCount', CASE WHEN assigned IS NOT NULL THEN coalesce((result -> 'customer' ->> 'locationCount')::integer, 0) ELSE 0 END,
        'locationCount', coalesce((result -> 'customer' ->> 'locationCount')::integer, 0),
        'locations', locations
      )
    );
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_forwarding_projection_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.commercial_forwarding_projection_standard_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.customer_portal_commercial_receipt_v1(
  p_token_hash text,
  p_selector text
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
  evidence public.commercial_payment_evidence;
  sub public.commercial_subscriptions;
  acceptance public.commercial_offer_acceptances;
  business_name text;
  bill_to_email text := NULL;
  provider_transaction_ref text := NULL;
  initial_evidence_id uuid;
  payment_scope text;
  lines jsonb := '[]'::jsonb;
  plan_label text;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL OR (sess ->> 'customerId') IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_selector IS NULL OR p_selector !~ '^cm-[a-f0-9]{64}$' THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT evidence_row.* INTO evidence
  FROM public.commercial_payment_evidence evidence_row
  WHERE admin_private.customer_portal_commercial_receipt_selector_v1(evidence_row.id) = p_selector;
  IF evidence.id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = evidence.subscription_id;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.business_memberships membership
    WHERE membership.customer_id = customer
      AND membership.business_id = sub.business_id
      AND membership.status = 'verified'
  ) THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO acceptance
  FROM public.commercial_offer_acceptances
  WHERE subscription_id = sub.id
    AND customer_id = customer
    AND business_id = sub.business_id;
  IF acceptance.id IS NULL
    OR acceptance.amount_minor IS DISTINCT FROM evidence.amount_minor
    OR evidence.currency IS DISTINCT FROM 'GBP'
    OR sub.state NOT IN ('ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCEL_AT_PERIOD_END', 'CANCELED', 'ENDED')
  THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT evidence_row.id INTO initial_evidence_id
  FROM public.commercial_payment_evidence evidence_row
  WHERE evidence_row.subscription_id = sub.id
    AND evidence_row.amount_minor = acceptance.amount_minor
    AND evidence_row.currency = 'GBP'
  ORDER BY evidence_row.created_at ASC, evidence_row.id ASC
  LIMIT 1;
  payment_scope := CASE
    WHEN initial_evidence_id IS NOT DISTINCT FROM evidence.id THEN 'initial_settlement'
    ELSE 'renewal_settlement'
  END;

  SELECT display_name INTO business_name FROM public.businesses WHERE id = sub.business_id;
  SELECT nullif(btrim(customers.email), '') INTO bill_to_email
  FROM public.customers customers
  WHERE customers.id = customer;

  SELECT receipt.provider_object_id INTO provider_transaction_ref
  FROM admin_private.stripe_event_receipts receipt
  WHERE receipt.provider_event_id = evidence.provider_event_id
    AND receipt.provider_object_id ~ '^in_[A-Za-z0-9]+$';

  plan_label := CASE
    WHEN acceptance.product_code = 'COMPLETE' THEN 'Complete'
    WHEN acceptance.plan_tier IS NOT NULL THEN 'Telloya ' || acceptance.plan_tier
    ELSE 'Telloya'
  END;
  lines := jsonb_build_array(
    jsonb_build_object('description', plan_label, 'detail', NULL, 'amountMinor', acceptance.base_amount_minor)
  );
  IF acceptance.guard_included THEN
    lines := lines || jsonb_build_array(
      jsonb_build_object(
        'description', 'Relaunch Guard',
        'detail', acceptance.guard_quantity::text || CASE WHEN acceptance.guard_quantity = 1 THEN ' location' ELSE ' locations' END,
        'amountMinor', acceptance.guard_unit_amount_minor * acceptance.guard_quantity
      )
    );
  END IF;
  IF acceptance.managed_business_number_included THEN
    lines := lines || jsonb_build_array(
      jsonb_build_object(
        'description', 'Managed Business Number',
        'detail', '1,000 mobile routing minutes',
        'amountMinor', acceptance.managed_business_number_amount_minor
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'ready',
    'selector', p_selector,
    'transactionRef', admin_private.customer_portal_commercial_transaction_ref_v1(evidence.id, evidence.created_at),
    'providerTransactionRef', provider_transaction_ref,
    'offerRef', sub.public_ref,
    'product', CASE acceptance.product_code WHEN 'COMPLETE' THEN 'Complete' ELSE 'Telloya' END,
    'planTier', acceptance.plan_tier,
    'businessName', coalesce(nullif(btrim(business_name), ''), 'Your business'),
    'billToEmail', bill_to_email,
    'amountMinor', evidence.amount_minor,
    'currency', evidence.currency,
    'cadence', acceptance.cadence,
    'taxBehaviour', acceptance.tax_behaviour,
    'taxAmountMinor', acceptance.tax_amount_minor,
    'paidAt', evidence.created_at,
    'periodStart', evidence.period_start,
    'periodEnd', evidence.period_end,
    'paymentScope', payment_scope,
    'lines', lines
  );
END;
$$;

REVOKE ALL ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_commercial_receipt_v1(text, text)
  TO service_role;


COMMIT;
