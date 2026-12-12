-- TELLOYA-VOICE-04: closed activation readiness.
-- Forward-only. Do not edit 20261211160000 or 20261211210000.
-- 20261211210000 is applied once on DEV. Do not replay it. Do not apply this
-- file to hosted DEV or Production.
--
-- The operational router and the lifecycle bind now require the agent version
-- stored on the admission. A null version is denied on approval and on replay,
-- including when the event omits agentVersion. Nothing writes a guessed
-- version onto an older row.
--
-- Activation, suspension and recovery are per subscription and location.
-- They stay closed: no operational release row, no LIVE provision, and the
-- live constraint is left in place. The welcome command previews the existing
-- DRAFT TELLOYA_ACTIVATION_CONFIRMATION template. It does not approve that
-- template, queue mail, or record a delivery.
--
-- No call-duration cap and no numeric abuse limit are added. An exhausted
-- allowance denies the next reservation only. An admitted call finishes on
-- the period it was admitted on, including after a release is revoked or the
-- configuration changes. Missing provider configuration and a production
-- environment fail closed. Diagnostics stay on admission_unbound.
-- Actual Retell lifecycle agent_version propagation has not been observed
-- and is not claimed here.
--
-- Later controlled release, not performed by this file:
-- 1. Apply this file in a reviewed change. Do not replay 154 or 155.
-- 2. Record forwarding from the customer's own number. A direct test is not that evidence.
-- 3. Record a current production provider configuration. The present table accepts only dev.
-- 4. A later reviewed change may insert one scoped commercial_operational_releases row.
-- 5. Only after that may a later reviewed change consider service_provisions_live_closed.
-- 6. admin_commercial_activation_v1 stays closed until those gates exist.
-- Rollback sets revoked_at on that release and/or sets this control to suspended.
-- Neither statement writes LIVE.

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
  scope text;
  decided jsonb;
  config admin_private.commercial_telephone_provider_configurations%ROWTYPE;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  pinned integer;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;
  env := p_payload ->> 'environment';
  to_number := p_payload ->> 'toNumber';
  scope := p_payload ->> 'callScope';
  IF env NOT IN ('dev', 'production')
    OR to_number IS NULL
    OR to_number !~ '^\+[1-9][0-9]{7,14}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;

  -- An open test window owns this number. The direct-test reserve admits only
  -- DIRECT_REACHABILITY. A forwarded window stays denied here and does not
  -- continue into a customer minute.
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

  decided := public.commercial_usage_reserve_inbound_v1(p_payload);
  decided := decided || pg_catalog.jsonb_build_object('controlledTest', false);
  IF decided ->> 'status' IN ('admitted', 'replay') AND coalesce(decided ->> 'billable', 'false') = 'true' THEN
    -- Pin the version that approved this call. A replay does not copy a later configuration.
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
    -- A missing pin is not a successful admission or replay, and it is not filled
    -- from a later configuration. Older rows stay null.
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

CREATE OR REPLACE FUNCTION admin_private.commercial_usage_bind_inbound_admission_v1(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_environment text;
  v_call_ref text;
  v_number text;
  v_quoted text;
  v_event_agent text;
  v_now timestamptz;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_row admin_private.commercial_usage_admissions%ROWTYPE;
  v_reservation admin_private.commercial_usage_reservations%ROWTYPE;
  v_reservation_id uuid;
BEGIN
  IF p_event IS NULL OR pg_catalog.jsonb_typeof(p_event) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;
  BEGIN
    v_environment := p_event->>'environment';
    v_call_ref := NULLIF(p_event->>'providerCallRef', '');
    v_number := NULLIF(p_event->>'toNumber', '');
    v_quoted := NULLIF(p_event->>'admissionRef', '');
    v_event_agent := NULLIF(p_event->>'agentRef', '');
    IF NULLIF(p_event->>'now', '') IS NOT NULL THEN
      v_now := (p_event->>'now')::timestamptz;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN
      RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END;
  IF v_environment NOT IN ('dev', 'production')
    OR v_call_ref IS NULL
    OR v_call_ref !~ '^[A-Za-z0-9_-]{1,128}$'
    OR v_number IS NULL
    OR v_number !~ '^\+[1-9][0-9]{7,14}$'
    OR v_now IS NULL
    OR (v_quoted IS NOT NULL AND v_quoted !~ '^adm_[0-9a-f]{32}$')
    OR (v_event_agent IS NOT NULL AND v_event_agent !~ '^[A-Za-z0-9_-]{8,128}$')
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('commercial-usage:' || v_environment || ':' || v_call_ref)::bigint);

  IF v_quoted IS NOT NULL THEN
    SELECT * INTO v_row
    FROM admin_private.commercial_usage_admissions
    WHERE admission_ref = v_quoted AND environment = v_environment;
  ELSE
    SELECT * INTO v_row
    FROM admin_private.commercial_usage_admissions
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
  END IF;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unbound', 'reason', 'correlation_unverified', 'billable', false);
  END IF;
  PERFORM admin_private.commercial_usage_lock_period_v1(v_row.subscription_id, v_row.period_start);
  SELECT * INTO v_row
  FROM admin_private.commercial_usage_admissions
  WHERE id = v_row.id
  FOR UPDATE;

  -- Identity is checked before any reservation, expiry, or bind update.
  -- The version is the one stored on this admission, not the current configuration.
  IF v_event_agent IS NOT NULL AND v_event_agent IS DISTINCT FROM v_row.agent_ref THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'admissionRef', v_row.admission_ref
    );
  END IF;
  -- An admitted customer call with no stored version cannot be settled.
  -- Do not copy the current configuration onto that row.
  IF v_row.call_scope = 'customer_phone'
    AND v_row.decision = 'admitted'
    AND v_row.agent_version IS NULL
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'admissionRef', v_row.admission_ref
    );
  END IF;
  IF v_row.agent_version IS NOT NULL AND (
    NOT (p_event ? 'agentVersion')
    OR pg_catalog.jsonb_typeof(p_event -> 'agentVersion') IS DISTINCT FROM 'number'
    OR (p_event ->> 'agentVersion') !~ '^[0-9]+$'
    OR (p_event ->> 'agentVersion')::integer IS DISTINCT FROM v_row.agent_version
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'admissionRef', v_row.admission_ref
    );
  END IF;

  IF v_row.decision IS DISTINCT FROM 'admitted' OR v_row.to_number IS DISTINCT FROM v_number THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;
  IF v_row.provider_call_ref IS NOT NULL AND v_row.provider_call_ref IS DISTINCT FROM v_call_ref THEN
    RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;
  IF v_row.state = 'reserved'
    AND v_row.bound_at IS NULL
    AND v_row.expires_at <= pg_catalog.clock_timestamp()
  THEN
    IF v_row.provider_call_ref IS NOT NULL AND EXISTS (
      SELECT 1 FROM admin_private.commercial_usage_events AS event
      WHERE event.environment = v_row.environment AND event.provider_call_ref = v_row.provider_call_ref
    ) THEN
      UPDATE admin_private.commercial_usage_admissions
      SET state = 'bound', bound_at = pg_catalog.clock_timestamp()
      WHERE id = v_row.id AND state = 'reserved';
    ELSE
      IF v_row.reservation_id IS NOT NULL THEN
        UPDATE admin_private.commercial_usage_reservations
        SET state = 'released'
        WHERE id = v_row.reservation_id AND state = 'open';
      END IF;
      UPDATE admin_private.commercial_usage_admissions
      SET state = 'expired', released_at = pg_catalog.clock_timestamp()
      WHERE id = v_row.id AND state = 'reserved';
    END IF;
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'admission_expired', 'billable', false, 'admissionRef', v_row.admission_ref
    );
  END IF;
  IF v_row.state NOT IN ('reserved', 'bound') THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'admission_closed', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;

  SELECT * INTO v_owner
  FROM admin_private.commercial_provider_number_owners
  WHERE provider = 'telloya_voice' AND e164 = v_number AND environment = v_environment;
  IF NOT FOUND
    OR v_owner.subscription_id IS DISTINCT FROM v_row.subscription_id
    OR v_owner.business_id IS DISTINCT FROM v_row.business_id
    OR v_owner.location_id IS DISTINCT FROM v_row.location_id
    OR v_owner.customer_id IS DISTINCT FROM v_row.customer_id
    OR v_owner.agent_ref IS DISTINCT FROM v_row.agent_ref
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;

  IF v_row.state = 'bound' AND v_row.provider_call_ref = v_call_ref THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'replay',
      'decision', 'bound',
      'billable', true,
      'admissionRef', v_row.admission_ref,
      'agentRef', v_row.agent_ref,
      'providerCallRef', v_call_ref
    );
  END IF;

  v_reservation_id := v_row.reservation_id;
  IF v_reservation_id IS NULL THEN
    BEGIN
      INSERT INTO admin_private.commercial_usage_reservations(
        environment, provider_call_ref, subscription_id, location_id, business_id,
        period_start, period_end, reserved_seconds, state, plan_version_id,
        included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
        overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
      )
      SELECT
        v_row.environment, v_call_ref, v_row.subscription_id, v_row.location_id, v_row.business_id,
        v_row.period_start, v_row.period_end, 0, 'open', acceptance.plan_version_id,
        v_row.included_minutes_snapshot, false, v_row.overage_opt_in_snapshot,
        v_row.overage_rate_minor_snapshot, v_row.overage_cap_minor_snapshot, v_row.overage_consent_at
      FROM public.commercial_offer_acceptances AS acceptance
      WHERE acceptance.subscription_id = v_row.subscription_id
      RETURNING id INTO v_reservation_id;
    EXCEPTION
      WHEN unique_violation THEN
        SELECT * INTO v_reservation
        FROM admin_private.commercial_usage_reservations
        WHERE environment = v_environment AND provider_call_ref = v_call_ref;
        IF NOT FOUND
          OR v_reservation.subscription_id IS DISTINCT FROM v_row.subscription_id
          OR v_reservation.business_id IS DISTINCT FROM v_row.business_id
          OR v_reservation.location_id IS DISTINCT FROM v_row.location_id
          OR v_reservation.period_start IS DISTINCT FROM v_row.period_start
          OR v_reservation.period_end IS DISTINCT FROM v_row.period_end
        THEN
          RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'billable', false, 'admissionRef', v_row.admission_ref);
        END IF;
        v_reservation_id := v_reservation.id;
    END;
  END IF;
  IF v_reservation_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'acceptance_absent', 'billable', false, 'admissionRef', v_row.admission_ref);
  END IF;

  UPDATE admin_private.commercial_usage_admissions
  SET provider_call_ref = v_call_ref,
      reservation_id = v_reservation_id,
      state = 'bound',
      bound_at = pg_catalog.clock_timestamp()
  WHERE id = v_row.id AND state = 'reserved';

  RETURN pg_catalog.jsonb_build_object(
    'status', 'bound',
    'billable', true,
    'admissionRef', v_row.admission_ref,
    'agentRef', v_row.agent_ref,
    'providerCallRef', v_call_ref,
    'reserveSeconds', 0
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb) IS
  'Customer admission router. An open direct-test window stays on the telephone reserve. A customer admission or replay is returned only with the immutable agent version stored on that admission. A null version is denied and is not backfilled. No release row is inserted.';

COMMENT ON FUNCTION admin_private.commercial_usage_bind_inbound_admission_v1(jsonb) IS
  'Binds one admitted customer call to its provider call. A customer admission with no stored agent version is denied before any update, including when the event omits agentVersion. A stored version must be echoed. The current configuration is not consulted.';

-- Per-subscription, per-location control. State is closed or suspended.
-- live is constrained false. This table does not open a release and does not
-- set a provision to LIVE.
CREATE TABLE admin_private.telloya_activation_controls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('dev', 'production')),
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions (id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  business_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('closed', 'suspended')),
  live boolean NOT NULL DEFAULT false CHECK (live = false),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT telloya_activation_controls_location_fk
    FOREIGN KEY (location_id, business_id) REFERENCES public.locations (id, business_id) ON DELETE RESTRICT,
  CONSTRAINT telloya_activation_controls_scope UNIQUE (subscription_id, location_id)
);

CREATE TABLE admin_private.telloya_activation_welcome_previews (
  request_id uuid PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES public.commercial_subscriptions (id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  template_key text NOT NULL CHECK (template_key = 'TELLOYA_ACTIVATION_CONFIRMATION'),
  template_status text NOT NULL CHECK (char_length(template_status) BETWEEN 1 AND 40),
  recipient_verified boolean NOT NULL,
  queued boolean NOT NULL CHECK (queued = false),
  delivered boolean NOT NULL CHECK (delivered = false),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE admin_private.telloya_activation_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.telloya_activation_welcome_previews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON admin_private.telloya_activation_controls FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON admin_private.telloya_activation_welcome_previews FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE admin_private.telloya_activation_controls IS
  'Closed activation control for one subscription and location. live cannot be true. Suspension and recovery do not insert an operational release and do not change service_provisions.';

COMMENT ON TABLE admin_private.telloya_activation_welcome_previews IS
  'Audit of an activation welcome preview. The recipient address is not stored. queued and delivered stay false. The template is not approved here.';

CREATE FUNCTION public.admin_telloya_activation_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_environment text,
  p_operation text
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
  payment_state text := 'outstanding';
  entitlement_state text := 'outstanding';
  provider_state text := 'outstanding';
  owner_state text := 'outstanding';
  release_state text := 'closed';
  constraint_state text := 'absent';
  template_status text := 'absent';
  recipient_ok boolean := false;
  checks jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized', 'live', false, 'activationPermitted', false);
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_operation IS NULL OR p_operation NOT IN ('evaluate', 'suspend', 'recover', 'welcome')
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
    'environment', p_environment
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

  IF sub.state IN ('ACTIVE', 'PAST_DUE', 'CANCEL_AT_PERIOD_END')
    AND sub.current_period_end IS NOT NULL
    AND sub.current_period_end > pg_catalog.now()
    AND EXISTS (
      SELECT 1
      FROM public.commercial_payment_evidence evidence
      WHERE evidence.subscription_id = sub.id
        AND evidence.period_end = sub.current_period_end
        AND evidence.period_end > pg_catalog.now()
    )
  THEN
    payment_state := 'met';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.location_id = p_location
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
  ) THEN
    entitlement_state := 'met';
  END IF;

  -- Production configuration cannot be stored: the provider table accepts only dev.
  -- A dev row is not production evidence.
  IF p_environment = 'production' THEN
    provider_state := 'unverified';
  ELSIF EXISTS (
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
  ) THEN
    provider_state := 'met';
  END IF;

  IF p_environment = 'production' THEN
    owner_state := 'outstanding';
  ELSIF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.environment = p_environment
      AND owner.subscription_id = sub.id
      AND owner.location_id = p_location
      AND owner.business_id = sub.business_id
      AND owner.customer_id = sub.customer_id
  ) THEN
    owner_state := 'met';
  END IF;

  -- A direct test, a test notice, and forwarding instructions are not
  -- verification that the customer's own number forwards here.
  IF admin_private.commercial_operational_release_open_v1(p_environment) THEN
    release_state := 'open';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'service_provisions_live_closed'
  ) THEN
    constraint_state := 'present';
  END IF;

  checks := pg_catalog.jsonb_build_object(
    'payment', payment_state,
    'entitlement', entitlement_state,
    'providerConfiguration', provider_state,
    'numberOwnership', owner_state,
    'forwardingVerification', 'outstanding',
    'operationalRelease', release_state,
    'liveConstraint', constraint_state,
    'privacyControls', 'present'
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
  ELSIF p_operation = 'recover' THEN
    UPDATE admin_private.telloya_activation_controls
    SET state = 'closed',
        environment = p_environment,
        updated_at = pg_catalog.now()
    WHERE subscription_id = sub.id
      AND location_id = p_location
      AND state = 'suspended';
  ELSIF p_operation = 'welcome' THEN
    SELECT template.status INTO template_status
    FROM admin_private.communication_templates template
    WHERE template.template_key = 'TELLOYA_ACTIVATION_CONFIRMATION'
    ORDER BY template.version DESC
    LIMIT 1;
    template_status := coalesce(template_status, 'absent');
    recipient_ok := EXISTS (
      SELECT 1
      FROM public.customer_contact_verifications verification
      WHERE verification.customer_id = sub.customer_id
        AND verification.channel = 'email'
        AND verification.verified_value IS NOT NULL
        AND char_length(btrim(verification.verified_value)) BETWEEN 3 AND 320
    );
    IF NOT recipient_ok THEN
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
        'checks', checks
      );
    ELSE
      outcome := pg_catalog.jsonb_build_object(
        'status', 'draft',
        'live', false,
        'activationPermitted', false,
        'queued', false,
        'delivered', false,
        'recipientVerified', true,
        'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
        'templateStatus', template_status,
        'checks', checks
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
    'checks', checks
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text)
  TO service_role;

COMMENT ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text) IS
  'Audited per-subscription activation control. evaluate, suspend and recover stay closed: activationPermitted and live are false, no release row is inserted, and service_provisions is not changed. welcome previews TELLOYA_ACTIVATION_CONFIRMATION for a verified recipient and does not queue or send. The template is not approved. A later controlled release is a separate reviewed change: record forwarding from the customer''s own number, record a production provider configuration, then insert one scoped release. Only after that may a later change consider the live constraint. Rollback revokes that release or sets this control to suspended. Neither writes LIVE. An admitted call keeps the period it was admitted on. No call-duration cap or numeric abuse limit is introduced here. Repeated calls are not held in advance. An exhausted allowance denies the next reservation only. Provider configuration that is missing, or a production environment, stays fail-closed. Diagnostics stay on the existing admission_unbound reason and do not store extra caller detail. Owner decisions that remain open: a maximum call duration, numeric abuse limits, whether forwarding must be verified before payment, when this welcome template may be approved for a real send, production provider verification, and physical forwarding. Actual Retell agent_version propagation on live lifecycle events is unverified.';

-- A suspended control uses the existing suspended customer copy.
-- A closed control does not invent an answering state.
CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_resolve_location_v1(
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
AS $fn$
DECLARE
  match_count integer;
BEGIN
  IF p_customer IS NULL THEN
    RETURN;
  END IF;

  IF p_location_selector IS NULL OR btrim(p_location_selector) = '' THEN
    RETURN QUERY
    SELECT
      loc.location_id,
      loc.business_id,
      loc.subscription_id,
      loc.entitlement_id,
      loc.location_name,
      loc.business_name,
      loc.location_selector,
      CASE WHEN hold.state = 'suspended' THEN 'suspended' ELSE loc.raw_status END,
      CASE WHEN hold.state = 'suspended' THEN 'suspended' ELSE loc.service_status END,
      loc.plan_label,
      loc.period_start,
      loc.period_end,
      loc.included_minutes,
      loc.overage_opt_in,
      loc.overage_rate_minor,
      loc.overage_cap_minor,
      loc.forwarding_instructed
    FROM admin_private.customer_portal_telloya_authorized_locations_v1(p_customer) loc
    LEFT JOIN admin_private.telloya_activation_controls hold
      ON hold.subscription_id = loc.subscription_id
     AND hold.location_id = loc.location_id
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
  SELECT
    loc.location_id,
    loc.business_id,
    loc.subscription_id,
    loc.entitlement_id,
    loc.location_name,
    loc.business_name,
    loc.location_selector,
    CASE WHEN hold.state = 'suspended' THEN 'suspended' ELSE loc.raw_status END,
    CASE WHEN hold.state = 'suspended' THEN 'suspended' ELSE loc.service_status END,
    loc.plan_label,
    loc.period_start,
    loc.period_end,
    loc.included_minutes,
    loc.overage_opt_in,
    loc.overage_rate_minor,
    loc.overage_cap_minor,
    loc.forwarding_instructed
  FROM admin_private.customer_portal_telloya_authorized_locations_v1(p_customer) loc
  LEFT JOIN admin_private.telloya_activation_controls hold
    ON hold.subscription_id = loc.subscription_id
   AND hold.location_id = loc.location_id
  WHERE loc.location_selector = p_location_selector;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_telloya_resolve_location_v1(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.customer_portal_telloya_resolve_location_v1(uuid, text) IS
  'Resolves one authorized Telloya location. A suspended activation control uses the existing suspended status. A closed control does not mark the location active. Active and pilot still require a LIVE provision, which service_provisions_live_closed rejects.';
