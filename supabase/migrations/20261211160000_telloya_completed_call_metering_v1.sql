-- TELLOYA-VOICE-02 completed-call metering.
-- Source only. Do not apply to hosted DEV or Production from this change.
-- Historical reservation rows stay. New period bindings store reserved_seconds 0
-- and do not hold a minute. Admission uses completed customer_phone seconds.
-- A direct test, a test notice, and forwarding verification are unchanged.
-- This migration creates no charge, sends no message, and does not set LIVE.

ALTER TABLE admin_private.commercial_usage_reservations
  DROP CONSTRAINT commercial_usage_reservations_reserved_seconds_check;

ALTER TABLE admin_private.commercial_usage_reservations
  ADD CONSTRAINT commercial_usage_reservations_reserved_seconds_check
  CHECK (reserved_seconds = 0 OR reserved_seconds = 60);

COMMENT ON CONSTRAINT commercial_usage_reservations_reserved_seconds_check
  ON admin_private.commercial_usage_reservations IS
  '0 is a period binding with no minutes held. 60 is historical and is not written for a new call.';

CREATE OR REPLACE FUNCTION admin_private.commercial_usage_reserve_inbound_v1(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_environment text;
  v_call_ref text;
  v_scope text;
  v_number text;
  v_now timestamptz;
  v_hash text;
  v_quoted text;
  v_asserted_subscription uuid;
  v_asserted_business uuid;
  v_asserted_location uuid;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_subscription public.commercial_subscriptions%ROWTYPE;
  v_existing admin_private.commercial_usage_admissions%ROWTYPE;
  v_provision_state text;
  v_terms jsonb;
  v_included integer;
  v_overage boolean;
  v_rate integer;
  v_cap integer;
  v_plan uuid;
  v_consent timestamptz;
  v_confirmed integer;
  v_open integer;
  v_holds integer;
  v_committed integer;
  v_included_seconds integer;
  v_overage_seconds integer;
  v_minutes integer;
  v_raw integer;
  v_reason text;
  v_locked_period timestamptz;
  v_admission_ref text;
  v_admission_id uuid;
  v_reservation_id uuid;
BEGIN
  IF p_event IS NULL OR pg_catalog.jsonb_typeof(p_event) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;

  BEGIN
    v_environment := p_event->>'environment';
    v_call_ref := NULLIF(p_event->>'providerCallRef', '');
    v_scope := p_event->>'callScope';
    v_number := NULLIF(p_event->>'toNumber', '');
    v_hash := p_event->>'bodySha256';
    v_quoted := NULLIF(p_event->>'quotedAdmissionRef', '');
    IF NULLIF(p_event->>'now', '') IS NOT NULL THEN
      v_now := (p_event->>'now')::timestamptz;
    END IF;
    IF NULLIF(p_event->>'assertedSubscriptionId', '') IS NOT NULL THEN
      v_asserted_subscription := (p_event->>'assertedSubscriptionId')::uuid;
    END IF;
    IF NULLIF(p_event->>'assertedBusinessId', '') IS NOT NULL THEN
      v_asserted_business := (p_event->>'assertedBusinessId')::uuid;
    END IF;
    IF NULLIF(p_event->>'assertedLocationId', '') IS NOT NULL THEN
      v_asserted_location := (p_event->>'assertedLocationId')::uuid;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
      RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END;

  IF v_environment NOT IN ('dev', 'production')
    OR v_scope NOT IN ('customer_phone', 'admin_web_qa')
    OR v_hash IS NULL
    OR v_hash !~ '^[0-9a-f]{64}$'
    OR v_now IS NULL
    OR (v_call_ref IS NOT NULL AND v_call_ref !~ '^[A-Za-z0-9_-]{1,128}$')
    OR (v_quoted IS NOT NULL AND v_quoted !~ '^adm_[0-9a-f]{32}$')
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'commercial-usage-body:' || v_environment || ':' || v_hash, 0
  ));

  IF v_quoted IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM admin_private.commercial_usage_admissions
    WHERE admission_ref = v_quoted;
    IF NOT FOUND OR v_existing.environment IS DISTINCT FROM v_environment THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'unknown_admission', 'billable', false);
    END IF;
    IF v_existing.body_sha256 = v_hash THEN
      RETURN admin_private.commercial_usage_finish_replay_v1(v_existing.id, v_environment, v_hash);
    END IF;
    INSERT INTO admin_private.commercial_usage_admission_conflicts(admission_id, body_sha256)
    VALUES (v_existing.id, v_hash)
    ON CONFLICT (admission_id, body_sha256) DO NOTHING;
    RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'billable', false, 'admissionRef', v_existing.admission_ref);
  END IF;

  IF v_call_ref IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('commercial-usage:' || v_environment || ':' || v_call_ref)::bigint);
    SELECT * INTO v_existing
    FROM admin_private.commercial_usage_admissions
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
    IF FOUND THEN
      IF v_existing.body_sha256 = v_hash THEN
        RETURN admin_private.commercial_usage_finish_replay_v1(v_existing.id, v_environment, v_hash);
      END IF;
      INSERT INTO admin_private.commercial_usage_admission_conflicts(admission_id, body_sha256)
      VALUES (v_existing.id, v_hash)
      ON CONFLICT (admission_id, body_sha256) DO NOTHING;
      RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'billable', false, 'admissionRef', v_existing.admission_ref);
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM admin_private.commercial_usage_admissions
  WHERE environment = v_environment AND body_sha256 = v_hash;
  IF FOUND THEN
    RETURN admin_private.commercial_usage_finish_replay_v1(v_existing.id, v_environment, v_hash);
  END IF;

  IF v_scope = 'admin_web_qa' THEN
    v_admission_ref := 'adm_' || replace(extensions.gen_random_uuid()::text, '-', '');
    INSERT INTO admin_private.commercial_usage_admissions(
      admission_ref, environment, call_scope, body_sha256, decision, state, reason, expires_at, released_at
    ) VALUES (
      v_admission_ref, v_environment, 'admin_web_qa', v_hash, 'excluded', 'released',
      'internal_admin_web_call', v_now, v_now
    );
    RETURN pg_catalog.jsonb_build_object(
      'status', 'excluded',
      'reason', 'internal_admin_web_call',
      'billable', false,
      'admissionRef', v_admission_ref
    );
  END IF;

  IF v_number IS NULL OR v_number !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;

  SELECT * INTO v_owner
  FROM admin_private.commercial_provider_number_owners
  WHERE provider = 'telloya_voice'
    AND e164 = v_number
    AND environment = v_environment;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'unknown_number', 'billable', false);
  END IF;

  IF (v_asserted_subscription IS NOT NULL AND v_asserted_subscription IS DISTINCT FROM v_owner.subscription_id)
    OR (v_asserted_business IS NOT NULL AND v_asserted_business IS DISTINCT FROM v_owner.business_id)
    OR (v_asserted_location IS NOT NULL AND v_asserted_location IS DISTINCT FROM v_owner.location_id)
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'billable', false);
  END IF;

  SELECT * INTO v_subscription
  FROM public.commercial_subscriptions
  WHERE id = v_owner.subscription_id
    AND business_id = v_owner.business_id
    AND customer_id = v_owner.customer_id;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription_absent', 'billable', false);
  END IF;
  IF v_subscription.state IN ('DRAFT', 'OFFERED', 'ACCEPTED', 'PAYMENT_PENDING', 'PAST_DUE') THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription_unpaid', 'billable', false);
  END IF;
  IF v_subscription.state NOT IN ('ACTIVE', 'CANCEL_AT_PERIOD_END') THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription_inactive', 'billable', false);
  END IF;

  SELECT provision.state INTO v_provision_state
  FROM public.service_provisions AS provision
  JOIN public.product_entitlements AS entitlement
    ON entitlement.id = provision.entitlement_id
  WHERE provision.business_id = v_owner.business_id
    AND provision.location_id = v_owner.location_id
    AND entitlement.commercial_subscription_id = v_owner.subscription_id
    AND entitlement.component_code = 'TELLOYA'
    AND entitlement.business_id = v_owner.business_id
    AND entitlement.location_id = v_owner.location_id
    AND entitlement.state = 'ELIGIBLE'
  ORDER BY CASE WHEN provision.state = 'LIVE' THEN 0 ELSE 1 END
  LIMIT 1;
  IF v_provision_state IS DISTINCT FROM 'LIVE' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provision_inactive', 'billable', false);
  END IF;

  IF v_subscription.current_period_start IS NULL
    OR v_subscription.current_period_end IS NULL
    OR v_subscription.current_period_end <= v_subscription.current_period_start
    OR v_now < v_subscription.current_period_start
    OR v_now >= v_subscription.current_period_end
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'invalid_billing_period', 'billable', false);
  END IF;

  v_locked_period := v_subscription.current_period_start;
  PERFORM admin_private.commercial_usage_lock_period_v1(v_subscription.id, v_locked_period);
  SELECT * INTO v_subscription
  FROM public.commercial_subscriptions
  WHERE id = v_owner.subscription_id
    AND business_id = v_owner.business_id
    AND customer_id = v_owner.customer_id;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription_absent', 'billable', false);
  END IF;
  IF v_subscription.current_period_start IS NOT NULL
    AND v_subscription.current_period_start IS DISTINCT FROM v_locked_period
    AND v_locked_period IS NOT NULL
    AND v_subscription.current_period_start::text >= v_locked_period::text
  THEN
    PERFORM admin_private.commercial_usage_lock_period_v1(v_subscription.id, v_subscription.current_period_start);
    SELECT * INTO v_subscription
    FROM public.commercial_subscriptions
    WHERE id = v_owner.subscription_id
      AND business_id = v_owner.business_id
      AND customer_id = v_owner.customer_id;
  END IF;
  IF NOT FOUND OR v_subscription.state IN ('DRAFT', 'OFFERED', 'ACCEPTED', 'PAYMENT_PENDING', 'PAST_DUE') THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription_unpaid', 'billable', false);
  END IF;
  IF v_subscription.state NOT IN ('ACTIVE', 'CANCEL_AT_PERIOD_END') THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription_inactive', 'billable', false);
  END IF;
  SELECT provision.state INTO v_provision_state
  FROM public.service_provisions AS provision
  JOIN public.product_entitlements AS entitlement
    ON entitlement.id = provision.entitlement_id
  WHERE provision.business_id = v_owner.business_id
    AND provision.location_id = v_owner.location_id
    AND entitlement.commercial_subscription_id = v_owner.subscription_id
    AND entitlement.component_code = 'TELLOYA'
    AND entitlement.business_id = v_owner.business_id
    AND entitlement.location_id = v_owner.location_id
    AND entitlement.state = 'ELIGIBLE'
  ORDER BY CASE WHEN provision.state = 'LIVE' THEN 0 ELSE 1 END
  LIMIT 1;
  IF v_provision_state IS DISTINCT FROM 'LIVE' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provision_inactive', 'billable', false);
  END IF;
  IF v_subscription.current_period_start IS NULL
    OR v_subscription.current_period_end IS NULL
    OR v_subscription.current_period_end <= v_subscription.current_period_start
    OR v_now < v_subscription.current_period_start
    OR v_now >= v_subscription.current_period_end
    OR v_subscription.current_period_start IS DISTINCT FROM v_locked_period
      AND v_subscription.current_period_start::text < v_locked_period::text
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'invalid_billing_period', 'billable', false);
  END IF;
  PERFORM admin_private.commercial_usage_release_expired_admissions_v1(v_subscription.id, pg_catalog.clock_timestamp());

  v_terms := admin_private.commercial_usage_load_acceptance_v1(v_subscription.id, v_owner.business_id, p_event);
  IF v_terms->>'status' IS DISTINCT FROM 'ok' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', coalesce(v_terms->>'reason', 'acceptance_absent'),
      'billable', false
    );
  END IF;
  v_included := (v_terms->>'includedMinutes')::integer;
  v_overage := (v_terms->>'overageOptIn')::boolean;
  v_rate := (v_terms->>'overageRateMinor')::integer;
  v_cap := (v_terms->>'overageCapMinor')::integer;
  v_plan := (v_terms->>'planVersionId')::uuid;
  IF NULLIF(v_terms->>'overageConsentAt', '') IS NOT NULL THEN
    v_consent := (v_terms->>'overageConsentAt')::timestamptz;
  END IF;
  IF v_included IS NULL OR v_plan IS NULL OR coalesce((v_terms->>'minutesRollover')::boolean, false) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'acceptance_inconsistent', 'billable', false);
  END IF;

  -- Completed customer_phone seconds only. Open reservations are not minutes.
  -- A call already admitted may finish above the allowance. The next call is
  -- admitted only while completed usage is strictly below the included
  -- allowance plus whole extra minutes the accepted cap can pay at 25 minor
  -- units. This statement does not create a charge.
  -- The period lock orders two admissions. It does not hold a minute. Two
  -- calls that both observe completed usage below the allowance are both
  -- admitted. Rate limits, maximum duration, and catalogue rounding of a
  -- proposed charge stay outside this decision.
  v_confirmed := admin_private.commercial_usage_customer_seconds_v1(
    v_subscription.id, v_subscription.current_period_start, v_subscription.current_period_end
  );
  v_included_seconds := v_included * 60;
  v_overage_seconds := 0;
  IF v_overage THEN
    IF v_rate IS DISTINCT FROM 25 THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'overage_rate_not_accepted', 'billable', false);
    END IF;
    IF v_cap IS NULL OR v_cap < 1 OR v_consent IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'spending_cap_missing', 'billable', false);
    END IF;
    v_overage_seconds := (v_cap / 25) * 60;
  END IF;
  IF v_confirmed < v_included_seconds THEN
    v_reason := 'allow_included';
  ELSIF v_confirmed < v_included_seconds + v_overage_seconds THEN
    v_reason := 'allow_overage';
  ELSIF NOT v_overage THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'allowance_exhausted', 'billable', false);
  ELSE
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'spending_cap_exhausted', 'billable', false);
  END IF;

  v_admission_ref := 'adm_' || replace(extensions.gen_random_uuid()::text, '-', '');
  IF v_call_ref IS NOT NULL THEN
    INSERT INTO admin_private.commercial_usage_reservations(
      environment, provider_call_ref, subscription_id, location_id, business_id,
      period_start, period_end, reserved_seconds, state, plan_version_id,
      included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
      overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
    ) VALUES (
      v_environment, v_call_ref, v_subscription.id, v_owner.location_id, v_owner.business_id,
      v_subscription.current_period_start, v_subscription.current_period_end,
      0, 'open', v_plan, v_included, false, v_overage, v_rate, v_cap, v_consent
    )
    RETURNING id INTO v_reservation_id;
  END IF;

  INSERT INTO admin_private.commercial_usage_admissions(
    admission_ref, environment, call_scope, provider_call_ref, body_sha256, to_number, agent_ref,
    subscription_id, business_id, location_id, customer_id, period_start, period_end,
    decision, state, reservation_id, reason, included_minutes_snapshot, minutes_rollover_snapshot,
    overage_opt_in_snapshot, overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at,
    expires_at
  ) VALUES (
    v_admission_ref, v_environment, 'customer_phone', v_call_ref, v_hash, v_number, v_owner.agent_ref,
    v_subscription.id, v_owner.business_id, v_owner.location_id, v_owner.customer_id,
    v_subscription.current_period_start, v_subscription.current_period_end,
    'admitted', 'reserved', v_reservation_id, v_reason, v_included, false,
    v_overage, v_rate, v_cap, v_consent,
    pg_catalog.clock_timestamp() + interval '10 minutes'
  )
  RETURNING id INTO v_admission_id;

  RETURN pg_catalog.jsonb_build_object(
    'status', 'admitted',
    'reason', v_reason,
    'reserveSeconds', 0,
    'billable', true,
    'admissionRef', v_admission_ref,
    'agentRef', v_owner.agent_ref,
    'providerCallRef', v_call_ref
  );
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
CREATE OR REPLACE FUNCTION admin_private.commercial_usage_admission_view_v1(
  p_row admin_private.commercial_usage_admissions
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
BEGIN
  IF p_row.decision = 'excluded' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'replay',
      'decision', 'excluded',
      'reason', 'internal_admin_web_call',
      'billable', false,
      'admissionRef', p_row.admission_ref
    );
  END IF;
  IF p_row.state = 'bound'
    OR (
      p_row.state = 'reserved'
      AND p_row.bound_at IS NULL
      AND p_row.expires_at > pg_catalog.clock_timestamp()
    )
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'replay',
      'decision', 'admitted',
      'reason', p_row.reason,
      'billable', true,
      'admissionRef', p_row.admission_ref,
      'agentRef', p_row.agent_ref,
      'reserveSeconds', 0,
      'providerCallRef', p_row.provider_call_ref
    );
  END IF;
  IF p_row.state = 'expired'
    OR (
      p_row.state = 'reserved'
      AND p_row.bound_at IS NULL
      AND p_row.expires_at <= pg_catalog.clock_timestamp()
    )
  THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'replay',
      'decision', p_row.decision,
      'reason', 'admission_expired',
      'billable', false,
      'admissionRef', p_row.admission_ref,
      'state', 'expired'
    );
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'status', 'replay',
    'decision', p_row.decision,
    'reason', 'admission_closed',
    'billable', false,
    'admissionRef', p_row.admission_ref,
    'state', p_row.state
  );
END;
$fn$;
CREATE OR REPLACE FUNCTION admin_private.commercial_usage_apply_event_v1(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_environment text;
  v_event_type text;
  v_call_ref text;
  v_scope text;
  v_subscription uuid;
  v_business uuid;
  v_location uuid;
  v_ended timestamptz;
  v_duration integer;
  v_quality text;
  v_hash text;
  v_included integer;
  v_overage boolean;
  v_rate integer;
  v_cap integer;
  v_subscription_row public.commercial_subscriptions%ROWTYPE;
  v_reservation admin_private.commercial_usage_reservations%ROWTYPE;
  v_receipt admin_private.commercial_usage_receipts%ROWTYPE;
  v_existing admin_private.commercial_usage_events%ROWTYPE;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_event_id uuid;
  v_terms jsonb;
  v_plan uuid;
  v_consent timestamptz;
BEGIN
  IF p_event IS NULL OR pg_catalog.jsonb_typeof(p_event) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected');
  END IF;

  BEGIN
    v_environment := p_event->>'environment';
    v_event_type := p_event->>'eventType';
    v_call_ref := p_event->>'providerCallRef';
    v_scope := p_event->>'callScope';
    v_hash := p_event->>'bodySha256';
    v_quality := p_event->>'durationQuality';
    IF NULLIF(p_event->>'subscriptionId', '') IS NOT NULL THEN
      v_subscription := (p_event->>'subscriptionId')::uuid;
    END IF;
    IF NULLIF(p_event->>'businessId', '') IS NOT NULL THEN
      v_business := (p_event->>'businessId')::uuid;
    END IF;
    IF NULLIF(p_event->>'locationId', '') IS NOT NULL THEN
      v_location := (p_event->>'locationId')::uuid;
    END IF;
    IF NULLIF(p_event->>'endedAt', '') IS NOT NULL THEN
      v_ended := (p_event->>'endedAt')::timestamptz;
    END IF;
    IF p_event ? 'durationSeconds' AND pg_catalog.jsonb_typeof(p_event->'durationSeconds') IS DISTINCT FROM 'null' THEN
      IF (p_event->>'durationSeconds') !~ '^[0-9]+$' THEN
        RETURN pg_catalog.jsonb_build_object('status', 'rejected');
      END IF;
      v_duration := (p_event->>'durationSeconds')::integer;
    END IF;
    IF p_event ? 'includedMinutes' AND pg_catalog.jsonb_typeof(p_event->'includedMinutes') IS DISTINCT FROM 'null' THEN
      IF (p_event->>'includedMinutes') !~ '^[0-9]+$' THEN
        RETURN pg_catalog.jsonb_build_object('status', 'rejected');
      END IF;
      v_included := (p_event->>'includedMinutes')::integer;
    END IF;
    IF NULLIF(p_event->>'overageOptIn', '') IS NOT NULL THEN
      v_overage := (p_event->>'overageOptIn')::boolean;
    END IF;
    IF p_event ? 'overageRateMinor' AND pg_catalog.jsonb_typeof(p_event->'overageRateMinor') IS DISTINCT FROM 'null' THEN
      IF (p_event->>'overageRateMinor') !~ '^[0-9]+$' THEN
        RETURN pg_catalog.jsonb_build_object('status', 'rejected');
      END IF;
      v_rate := (p_event->>'overageRateMinor')::integer;
    END IF;
    IF p_event ? 'overageCapMinor' AND pg_catalog.jsonb_typeof(p_event->'overageCapMinor') IS DISTINCT FROM 'null' THEN
      IF (p_event->>'overageCapMinor') !~ '^[0-9]+$' THEN
        RETURN pg_catalog.jsonb_build_object('status', 'rejected');
      END IF;
      v_cap := (p_event->>'overageCapMinor')::integer;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
      RETURN pg_catalog.jsonb_build_object('status', 'rejected');
  END;

  IF v_environment NOT IN ('dev', 'production')
    OR v_event_type NOT IN ('call_started', 'call_ended', 'call_analyzed')
    OR v_scope NOT IN ('customer_phone', 'admin_web_qa')
    OR v_call_ref IS NULL
    OR v_call_ref !~ '^[A-Za-z0-9_-]{1,128}$'
    OR v_hash IS NULL
    OR v_hash !~ '^[0-9a-f]{64}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected');
  END IF;

  IF v_event_type = 'call_ended' AND (
    v_quality NOT IN ('confirmed', 'missing')
    OR (v_quality = 'confirmed' AND v_duration IS NULL)
    OR (v_quality = 'missing' AND v_duration IS NOT NULL)
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected');
  END IF;

  IF v_scope = 'admin_web_qa' THEN
    v_subscription := NULL;
    v_business := NULL;
    v_location := NULL;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('commercial-usage:' || v_environment || ':' || v_call_ref)::bigint
  );

  IF v_scope = 'customer_phone' THEN
    SELECT * INTO v_subscription_row
    FROM public.commercial_subscriptions
    WHERE id = v_subscription;
    IF NOT FOUND OR v_subscription_row.business_id IS DISTINCT FROM v_business THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied');
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.locations
      WHERE id = v_location AND business_id = v_business
    ) THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied');
    END IF;
    SELECT * INTO v_reservation
    FROM admin_private.commercial_usage_reservations
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
    IF FOUND AND (
      v_reservation.subscription_id IS DISTINCT FROM v_subscription
      OR v_reservation.business_id IS DISTINCT FROM v_business
      OR v_reservation.location_id IS DISTINCT FROM v_location
    ) THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied');
    END IF;
  END IF;

  SELECT * INTO v_receipt
  FROM admin_private.commercial_usage_receipts
  WHERE environment = v_environment
    AND event_type = v_event_type
    AND provider_call_ref = v_call_ref;
  IF FOUND THEN
    SELECT id INTO v_event_id
    FROM admin_private.commercial_usage_events
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
    IF v_receipt.body_sha256 = v_hash THEN
      RETURN pg_catalog.jsonb_build_object('status', 'replay', 'eventId', v_event_id);
    END IF;
    INSERT INTO admin_private.commercial_usage_receipt_conflicts(receipt_id, body_sha256)
    VALUES (v_receipt.id, v_hash)
    ON CONFLICT (receipt_id, body_sha256) DO NOTHING;
    RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'eventId', v_event_id);
  END IF;

  IF v_event_type = 'call_started' AND v_scope = 'customer_phone' AND v_reservation.id IS NULL THEN
    SELECT id INTO v_event_id
    FROM admin_private.commercial_usage_events
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
    IF v_event_id IS NULL AND (
      v_subscription_row.current_period_start IS NULL
      OR v_subscription_row.current_period_end IS NULL
      OR v_subscription_row.current_period_end <= v_subscription_row.current_period_start
    ) THEN
      RETURN pg_catalog.jsonb_build_object('status', 'unattributed');
    END IF;
    IF v_event_id IS NULL THEN
      v_terms := admin_private.commercial_usage_load_acceptance_v1(v_subscription, v_business, p_event);
      IF v_terms->>'status' IS DISTINCT FROM 'ok' THEN
        RETURN v_terms;
      END IF;
      v_included := (v_terms->>'includedMinutes')::integer;
      v_overage := (v_terms->>'overageOptIn')::boolean;
      v_rate := (v_terms->>'overageRateMinor')::integer;
      v_cap := (v_terms->>'overageCapMinor')::integer;
      v_plan := (v_terms->>'planVersionId')::uuid;
      IF NULLIF(v_terms->>'overageConsentAt', '') IS NOT NULL THEN
        v_consent := (v_terms->>'overageConsentAt')::timestamptz;
      END IF;
    END IF;
  END IF;

  IF v_event_type = 'call_ended' AND v_scope = 'customer_phone' AND v_reservation.id IS NULL THEN
    IF v_subscription_row.current_period_start IS NULL
      OR v_subscription_row.current_period_end IS NULL
      OR v_subscription_row.current_period_end <= v_subscription_row.current_period_start
      OR v_ended IS NULL
      OR v_ended < v_subscription_row.current_period_start
      OR v_ended >= v_subscription_row.current_period_end
    THEN
      INSERT INTO admin_private.commercial_usage_receipts(
        environment, event_type, provider_call_ref, body_sha256
      ) VALUES (v_environment, v_event_type, v_call_ref, v_hash);
      RETURN pg_catalog.jsonb_build_object('status', 'unattributed');
    END IF;
    v_terms := admin_private.commercial_usage_load_acceptance_v1(v_subscription, v_business, p_event);
    IF v_terms->>'status' IS DISTINCT FROM 'ok' THEN
      RETURN v_terms;
    END IF;
    v_included := (v_terms->>'includedMinutes')::integer;
    v_overage := (v_terms->>'overageOptIn')::boolean;
    v_rate := (v_terms->>'overageRateMinor')::integer;
    v_cap := (v_terms->>'overageCapMinor')::integer;
    v_plan := (v_terms->>'planVersionId')::uuid;
    IF NULLIF(v_terms->>'overageConsentAt', '') IS NOT NULL THEN
      v_consent := (v_terms->>'overageConsentAt')::timestamptz;
    END IF;
  END IF;

  INSERT INTO admin_private.commercial_usage_receipts(
    environment, event_type, provider_call_ref, body_sha256
  ) VALUES (v_environment, v_event_type, v_call_ref, v_hash);

  v_event_id := NULL;

  IF v_event_type = 'call_started' AND v_scope = 'customer_phone' AND v_reservation.id IS NULL THEN
    SELECT id INTO v_event_id
    FROM admin_private.commercial_usage_events
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
    IF v_event_id IS NULL THEN
      INSERT INTO admin_private.commercial_usage_reservations(
        environment, provider_call_ref, subscription_id, location_id, business_id,
        period_start, period_end, reserved_seconds, state, plan_version_id,
        included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
        overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
      ) VALUES (
        v_environment, v_call_ref, v_subscription, v_location, v_business,
        v_subscription_row.current_period_start, v_subscription_row.current_period_end,
        0, 'open', v_plan, v_included, false, v_overage, v_rate, v_cap, v_consent
      );
      v_period_start := v_subscription_row.current_period_start;
      v_period_end := v_subscription_row.current_period_end;
    END IF;
    v_event_id := NULL;
  ELSIF v_reservation.id IS NOT NULL THEN
    v_period_start := v_reservation.period_start;
    v_period_end := v_reservation.period_end;
  END IF;

  IF v_event_type = 'call_ended' THEN
    SELECT * INTO v_existing
    FROM admin_private.commercial_usage_events
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
    IF FOUND THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'eventId', v_existing.id);
    END IF;
    IF v_scope = 'customer_phone' AND v_reservation.id IS NOT NULL THEN
      v_period_start := v_reservation.period_start;
      v_period_end := v_reservation.period_end;
      v_plan := v_reservation.plan_version_id;
      v_included := v_reservation.included_minutes_snapshot;
      v_overage := v_reservation.overage_opt_in_snapshot;
      v_rate := v_reservation.overage_rate_minor_snapshot;
      v_cap := v_reservation.overage_cap_minor_snapshot;
      v_consent := v_reservation.overage_consent_at;
    ELSIF v_scope = 'customer_phone' THEN
      v_period_start := v_subscription_row.current_period_start;
      v_period_end := v_subscription_row.current_period_end;
    END IF;
    INSERT INTO admin_private.commercial_usage_events(
      environment, provider_call_ref, call_scope, subscription_id, business_id, location_id,
      plan_version_id, period_start, period_end, duration_seconds, duration_quality, ended_at, body_sha256,
      included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
      overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
    ) VALUES (
      v_environment, v_call_ref, v_scope, v_subscription, v_business, v_location,
      CASE WHEN v_scope = 'customer_phone' THEN v_plan ELSE NULL END,
      v_period_start, v_period_end, v_duration, v_quality, v_ended, v_hash,
      CASE WHEN v_scope = 'customer_phone' THEN v_included ELSE NULL END,
      false,
      coalesce(CASE WHEN v_scope = 'customer_phone' THEN v_overage ELSE false END, false),
      CASE WHEN v_scope = 'customer_phone' THEN v_rate ELSE NULL END,
      CASE WHEN v_scope = 'customer_phone' THEN v_cap ELSE NULL END,
      CASE WHEN v_scope = 'customer_phone' THEN v_consent ELSE NULL END
    )
    RETURNING id INTO v_event_id;
    IF v_reservation.id IS NOT NULL AND v_reservation.state = 'open' THEN
      UPDATE admin_private.commercial_usage_reservations
      SET state = 'consumed'
      WHERE id = v_reservation.id AND state = 'open';
    END IF;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'status', 'accepted',
    'eventId', v_event_id,
    'periodStart', v_period_start,
    'periodEnd', v_period_end
  );
END;
$fn$;
CREATE OR REPLACE FUNCTION admin_private.commercial_usage_ingest_inbound_admission_v1(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
  v_environment text;
  v_event_type text;
  v_call_ref text;
  v_number text;
  v_quoted text;
  v_hash text;
  v_quality text;
  v_duration integer;
  v_ended timestamptz;
  v_asserted_subscription uuid;
  v_asserted_business uuid;
  v_asserted_location uuid;
  v_asserted_customer uuid;
  v_caller_name text;
  v_callback text;
  v_service text;
  v_window text;
  v_summary text;
  v_row admin_private.commercial_usage_admissions%ROWTYPE;
  v_owner admin_private.commercial_provider_number_owners%ROWTYPE;
  v_reservation admin_private.commercial_usage_reservations%ROWTYPE;
  v_receipt admin_private.commercial_usage_receipts%ROWTYPE;
  v_existing admin_private.commercial_usage_events%ROWTYPE;
  v_plan uuid;
  v_reservation_id uuid;
  v_event_id uuid;
  v_lead_id uuid;
BEGIN
  IF p_event IS NULL OR pg_catalog.jsonb_typeof(p_event) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;

  BEGIN
    v_environment := p_event->>'environment';
    v_event_type := p_event->>'eventType';
    v_call_ref := NULLIF(p_event->>'providerCallRef', '');
    v_number := NULLIF(p_event->>'toNumber', '');
    v_quoted := NULLIF(p_event->>'admissionRef', '');
    v_hash := NULLIF(p_event->>'bodySha256', '');
    v_quality := NULLIF(p_event->>'durationQuality', '');
    v_caller_name := NULLIF(p_event->>'callerName', '');
    v_callback := NULLIF(p_event->>'callbackNumber', '');
    v_service := NULLIF(p_event->>'serviceRequested', '');
    v_window := NULLIF(p_event->>'callbackWindow', '');
    v_summary := NULLIF(p_event->>'summary', '');
    IF p_event ? 'durationSeconds' AND pg_catalog.jsonb_typeof(p_event->'durationSeconds') IS DISTINCT FROM 'null' THEN
      IF (p_event->>'durationSeconds') !~ '^[0-9]+$' THEN
        RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
      END IF;
      v_duration := (p_event->>'durationSeconds')::integer;
    END IF;
    IF NULLIF(p_event->>'endedAt', '') IS NOT NULL THEN
      v_ended := (p_event->>'endedAt')::timestamptz;
    END IF;
    IF NULLIF(p_event->>'assertedSubscriptionId', '') IS NOT NULL THEN
      v_asserted_subscription := (p_event->>'assertedSubscriptionId')::uuid;
    END IF;
    IF NULLIF(p_event->>'assertedBusinessId', '') IS NOT NULL THEN
      v_asserted_business := (p_event->>'assertedBusinessId')::uuid;
    END IF;
    IF NULLIF(p_event->>'assertedLocationId', '') IS NOT NULL THEN
      v_asserted_location := (p_event->>'assertedLocationId')::uuid;
    END IF;
    IF NULLIF(p_event->>'assertedCustomerId', '') IS NOT NULL THEN
      v_asserted_customer := (p_event->>'assertedCustomerId')::uuid;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
      RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END;

  IF v_environment NOT IN ('dev', 'production')
    OR v_event_type NOT IN ('call_started', 'call_ended', 'call_analyzed')
    OR v_call_ref IS NULL
    OR v_call_ref !~ '^[A-Za-z0-9_-]{1,128}$'
    OR v_hash IS NULL
    OR v_hash !~ '^[0-9a-f]{64}$'
    OR (v_quoted IS NOT NULL AND v_quoted !~ '^adm_[0-9a-f]{32}$')
    OR (v_number IS NOT NULL AND v_number !~ '^\+[1-9][0-9]{7,14}$')
    OR (v_caller_name IS NOT NULL AND pg_catalog.char_length(v_caller_name) > 120)
    OR (v_service IS NOT NULL AND pg_catalog.char_length(v_service) > 280)
    OR (v_window IS NOT NULL AND pg_catalog.char_length(v_window) > 120)
    OR (v_summary IS NOT NULL AND pg_catalog.char_length(v_summary) > 600)
    OR (v_callback IS NOT NULL AND v_callback !~ '^\+[0-9]{8,15}$')
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;

  IF v_event_type = 'call_ended' AND (
    v_quality IS NULL
    OR v_quality NOT IN ('confirmed', 'missing')
    OR (v_quality = 'confirmed' AND v_duration IS NULL)
    OR (v_quality = 'missing' AND v_duration IS NOT NULL)
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'rejected', 'reason', 'rejected_payload', 'billable', false);
  END IF;
  IF v_event_type <> 'call_ended' THEN
    v_duration := NULL;
    v_quality := NULL;
    v_ended := NULL;
  END IF;
  IF v_event_type <> 'call_analyzed' THEN
    v_caller_name := NULL;
    v_callback := NULL;
    v_service := NULL;
    v_window := NULL;
    v_summary := NULL;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'commercial-usage-body:' || v_environment || ':' || v_hash, 0
  ));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(
    'commercial-usage:' || v_environment || ':' || v_call_ref
  )::bigint);

  IF v_quoted IS NOT NULL THEN
    SELECT * INTO v_row
    FROM admin_private.commercial_usage_admissions
    WHERE admission_ref = v_quoted AND environment = v_environment;
  ELSE
    SELECT * INTO v_row
    FROM admin_private.commercial_usage_admissions
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
  END IF;
  IF NOT FOUND OR v_row.decision IS DISTINCT FROM 'admitted' OR v_row.subscription_id IS NULL THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'unmatched_admission'
    );
  END IF;

  PERFORM admin_private.commercial_usage_lock_period_v1(v_row.subscription_id, v_row.period_start);
  SELECT * INTO v_row
  FROM admin_private.commercial_usage_admissions
  WHERE id = v_row.id
  FOR UPDATE;

  IF v_row.environment IS DISTINCT FROM v_environment
    OR v_row.decision IS DISTINCT FROM 'admitted'
    OR v_row.to_number IS NULL
    OR v_number IS NULL
    OR v_row.to_number IS DISTINCT FROM v_number
    OR (v_asserted_subscription IS NOT NULL AND v_asserted_subscription IS DISTINCT FROM v_row.subscription_id)
    OR (v_asserted_business IS NOT NULL AND v_asserted_business IS DISTINCT FROM v_row.business_id)
    OR (v_asserted_location IS NOT NULL AND v_asserted_location IS DISTINCT FROM v_row.location_id)
    OR (v_asserted_customer IS NOT NULL AND v_asserted_customer IS DISTINCT FROM v_row.customer_id)
  THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'cross_tenant'
    );
  END IF;

  IF v_row.provider_call_ref IS NOT NULL AND v_row.provider_call_ref IS DISTINCT FROM v_call_ref THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'call_conflict'
    );
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_usage_admissions AS other
    WHERE other.environment = v_environment
      AND other.provider_call_ref = v_call_ref
      AND other.id IS DISTINCT FROM v_row.id
  ) THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'call_conflict'
    );
  END IF;

  IF v_row.state = 'disconnected' THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'admission_disconnected'
    );
  END IF;
  IF v_row.state = 'reserved'
    AND v_row.bound_at IS NULL
    AND v_row.expires_at <= pg_catalog.clock_timestamp()
    AND NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_usage_events AS event
      WHERE event.environment = v_environment AND event.provider_call_ref = v_call_ref
    )
  THEN
    IF v_row.reservation_id IS NOT NULL THEN
      UPDATE admin_private.commercial_usage_reservations
      SET state = 'released'
      WHERE id = v_row.reservation_id AND state = 'open';
    END IF;
    UPDATE admin_private.commercial_usage_admissions
    SET state = 'expired', released_at = pg_catalog.clock_timestamp()
    WHERE id = v_row.id AND state = 'reserved';
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'admission_expired'
    );
  END IF;
  IF v_row.state NOT IN ('reserved', 'bound') THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash,
      CASE WHEN v_row.state = 'expired' THEN 'admission_expired' ELSE 'admission_closed' END
    );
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
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'cross_tenant'
    );
  END IF;

  SELECT acceptance.plan_version_id INTO v_plan
  FROM public.commercial_offer_acceptances AS acceptance
  WHERE acceptance.subscription_id = v_row.subscription_id;
  IF v_plan IS NULL THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'acceptance_absent'
    );
  END IF;

  SELECT * INTO v_existing
  FROM admin_private.commercial_usage_events
  WHERE environment = v_environment AND provider_call_ref = v_call_ref;
  IF FOUND THEN
    v_event_id := v_existing.id;
  END IF;
  IF v_existing.id IS NOT NULL AND (
    v_existing.environment IS DISTINCT FROM v_environment
    OR v_existing.provider_call_ref IS DISTINCT FROM v_call_ref
    OR v_existing.call_scope IS DISTINCT FROM 'customer_phone'
    OR v_existing.subscription_id IS DISTINCT FROM v_row.subscription_id
    OR v_existing.business_id IS DISTINCT FROM v_row.business_id
    OR v_existing.location_id IS DISTINCT FROM v_row.location_id
    OR v_existing.period_start IS DISTINCT FROM v_row.period_start
    OR v_existing.period_end IS DISTINCT FROM v_row.period_end
    OR v_existing.plan_version_id IS DISTINCT FROM v_plan
    OR v_existing.included_minutes_snapshot IS DISTINCT FROM v_row.included_minutes_snapshot
    OR v_existing.minutes_rollover_snapshot IS DISTINCT FROM v_row.minutes_rollover_snapshot
    OR v_existing.overage_opt_in_snapshot IS DISTINCT FROM v_row.overage_opt_in_snapshot
    OR v_existing.overage_rate_minor_snapshot IS DISTINCT FROM v_row.overage_rate_minor_snapshot
    OR v_existing.overage_cap_minor_snapshot IS DISTINCT FROM v_row.overage_cap_minor_snapshot
    OR v_existing.overage_consent_at IS DISTINCT FROM v_row.overage_consent_at
    OR NOT EXISTS (
      SELECT 1
      FROM public.commercial_subscriptions AS subscription
      WHERE subscription.id = v_existing.subscription_id
        AND subscription.customer_id = v_row.customer_id
        AND subscription.business_id = v_row.business_id
    )
    OR EXISTS (
      SELECT 1
      FROM admin_private.commercial_usage_receipts AS receipt
      WHERE receipt.provider_call_ref = v_call_ref
        AND (
          receipt.environment IS DISTINCT FROM v_environment
          OR v_existing.call_scope IS DISTINCT FROM 'customer_phone'
          OR v_existing.subscription_id IS DISTINCT FROM v_row.subscription_id
          OR v_existing.period_start IS DISTINCT FROM v_row.period_start
        )
    )
  ) THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash, 'usage_event_conflict'
    );
  END IF;

  v_reservation_id := v_row.reservation_id;
  IF v_reservation_id IS NOT NULL THEN
    SELECT * INTO v_reservation
    FROM admin_private.commercial_usage_reservations
    WHERE id = v_reservation_id;
  ELSE
    SELECT * INTO v_reservation
    FROM admin_private.commercial_usage_reservations
    WHERE environment = v_environment AND provider_call_ref = v_call_ref;
    v_reservation_id := v_reservation.id;
  END IF;

  IF v_reservation.id IS NULL AND v_existing.id IS NULL THEN
    BEGIN
      INSERT INTO admin_private.commercial_usage_reservations(
        environment, provider_call_ref, subscription_id, location_id, business_id,
        period_start, period_end, reserved_seconds, state, plan_version_id,
        included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
        overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
      ) VALUES (
        v_environment, v_call_ref, v_row.subscription_id, v_row.location_id, v_row.business_id,
        v_row.period_start, v_row.period_end, 0, 'open', v_plan,
        v_row.included_minutes_snapshot, v_row.minutes_rollover_snapshot, v_row.overage_opt_in_snapshot,
        v_row.overage_rate_minor_snapshot, v_row.overage_cap_minor_snapshot, v_row.overage_consent_at
      )
      RETURNING id INTO v_reservation_id;
    EXCEPTION
      WHEN unique_violation THEN
        SELECT * INTO v_reservation
        FROM admin_private.commercial_usage_reservations
        WHERE environment = v_environment AND provider_call_ref = v_call_ref;
        IF NOT FOUND THEN
          RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
            v_environment, v_event_type, v_call_ref, v_hash, 'call_conflict'
          );
        END IF;
        v_reservation_id := v_reservation.id;
    END;
    IF v_reservation_id IS NOT NULL THEN
      SELECT * INTO v_reservation
      FROM admin_private.commercial_usage_reservations
      WHERE id = v_reservation_id;
    END IF;
    IF v_reservation.id IS NULL THEN
      RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
        v_environment, v_event_type, v_call_ref, v_hash, 'call_conflict'
      );
    END IF;
  END IF;
  IF v_reservation.id IS NOT NULL AND (
    v_reservation.state NOT IN ('open', 'consumed')
    OR v_reservation.environment IS DISTINCT FROM v_environment
    OR v_reservation.provider_call_ref IS DISTINCT FROM v_call_ref
    OR v_reservation.subscription_id IS DISTINCT FROM v_row.subscription_id
    OR v_reservation.business_id IS DISTINCT FROM v_row.business_id
    OR v_reservation.location_id IS DISTINCT FROM v_row.location_id
    OR v_reservation.period_start IS DISTINCT FROM v_row.period_start
    OR v_reservation.period_end IS DISTINCT FROM v_row.period_end
    OR v_reservation.reserved_seconds NOT IN (0, 60)
    OR v_reservation.plan_version_id IS DISTINCT FROM v_plan
    OR v_reservation.included_minutes_snapshot IS DISTINCT FROM v_row.included_minutes_snapshot
    OR v_reservation.minutes_rollover_snapshot IS DISTINCT FROM v_row.minutes_rollover_snapshot
    OR v_reservation.overage_opt_in_snapshot IS DISTINCT FROM v_row.overage_opt_in_snapshot
    OR v_reservation.overage_rate_minor_snapshot IS DISTINCT FROM v_row.overage_rate_minor_snapshot
    OR v_reservation.overage_cap_minor_snapshot IS DISTINCT FROM v_row.overage_cap_minor_snapshot
    OR v_reservation.overage_consent_at IS DISTINCT FROM v_row.overage_consent_at
  ) THEN
    RETURN admin_private.commercial_usage_ingest_diagnostic_v1(
      v_environment, v_event_type, v_call_ref, v_hash,
      CASE WHEN v_reservation.state = 'released' THEN 'reservation_released' ELSE 'call_conflict' END
    );
  END IF;

  IF v_row.state = 'reserved' THEN
    UPDATE admin_private.commercial_usage_admissions
    SET provider_call_ref = v_call_ref,
        reservation_id = v_reservation_id,
        state = 'bound',
        bound_at = pg_catalog.clock_timestamp()
    WHERE id = v_row.id AND state = 'reserved';
  END IF;

  SELECT * INTO v_receipt
  FROM admin_private.commercial_usage_receipts
  WHERE environment = v_environment
    AND event_type = v_event_type
    AND provider_call_ref = v_call_ref;
  SELECT id INTO v_event_id
  FROM admin_private.commercial_usage_events
  WHERE environment = v_environment AND provider_call_ref = v_call_ref;
  IF v_receipt.id IS NOT NULL THEN
    IF v_receipt.body_sha256 = v_hash THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'replay',
        'reason', 'duplicate_delivery',
        'billable', false,
        'admissionRef', v_row.admission_ref,
        'eventId', v_event_id,
        'periodStart', v_row.period_start,
        'periodEnd', v_row.period_end
      );
    END IF;
    INSERT INTO admin_private.commercial_usage_receipt_conflicts(receipt_id, body_sha256)
    VALUES (v_receipt.id, v_hash)
    ON CONFLICT (receipt_id, body_sha256) DO NOTHING;
    RETURN pg_catalog.jsonb_build_object(
      'status', 'conflict',
      'billable', false,
      'admissionRef', v_row.admission_ref,
      'eventId', v_event_id
    );
  END IF;

  INSERT INTO admin_private.commercial_usage_receipts(
    environment, event_type, provider_call_ref, body_sha256
  ) VALUES (
    v_environment, v_event_type, v_call_ref, v_hash
  );

  IF v_event_type = 'call_ended' THEN
    IF v_event_id IS NOT NULL THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'conflict',
        'billable', false,
        'admissionRef', v_row.admission_ref,
        'eventId', v_event_id
      );
    END IF;
    INSERT INTO admin_private.commercial_usage_events(
      environment, provider_call_ref, call_scope, subscription_id, business_id, location_id,
      plan_version_id, period_start, period_end, duration_seconds, duration_quality, ended_at, body_sha256,
      included_minutes_snapshot, minutes_rollover_snapshot, overage_opt_in_snapshot,
      overage_rate_minor_snapshot, overage_cap_minor_snapshot, overage_consent_at
    ) VALUES (
      v_environment, v_call_ref, 'customer_phone', v_row.subscription_id, v_row.business_id, v_row.location_id,
      v_reservation.plan_version_id, v_row.period_start, v_row.period_end, v_duration, v_quality, v_ended, v_hash,
      v_row.included_minutes_snapshot, false, v_row.overage_opt_in_snapshot,
      v_row.overage_rate_minor_snapshot, v_row.overage_cap_minor_snapshot, v_row.overage_consent_at
    )
    RETURNING id INTO v_event_id;
    UPDATE admin_private.commercial_usage_reservations
    SET state = 'consumed'
    WHERE id = v_reservation.id AND state = 'open';
  ELSIF v_event_type = 'call_analyzed' AND v_summary IS NOT NULL THEN
    INSERT INTO public.telloya_voice_leads(
      environment, business_id, location_id, provider_call_ref,
      callback_number, caller_name, service_requested, callback_window,
      summary, incomplete, call_status, finalised, finalised_by,
      provider_error, created_at
    )
    SELECT
      v_environment, v_row.business_id, v_row.location_id, v_call_ref,
      v_callback, v_caller_name, v_service, v_window,
      v_summary, false, 'completed', true, 'analysis',
      false, pg_catalog.clock_timestamp()
    WHERE NOT EXISTS (
      SELECT 1 FROM public.telloya_voice_leads AS lead
      WHERE lead.environment = v_environment AND lead.provider_call_ref = v_call_ref
    )
    RETURNING id INTO v_lead_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'status', 'accepted',
    'billable', true,
    'admissionRef', v_row.admission_ref,
    'providerCallRef', v_call_ref,
    'eventId', v_event_id,
    'reservationId', v_reservation.id,
    'reserveSeconds', 0,
    'periodStart', v_row.period_start,
    'periodEnd', v_row.period_end,
    'leadId', v_lead_id
  );
END;
$fn$;

COMMENT ON FUNCTION admin_private.commercial_usage_reserve_inbound_v1(jsonb) IS
  'Admits one customer_phone call when the paid eligible service is LIVE and completed usage is strictly below the included allowance plus accepted extra minutes. The admitted call may finish. Duration is metered once on completion. QA and direct tests are not this allowance. No minute is reserved and no charge is created.';

COMMENT ON FUNCTION public.commercial_usage_reserve_inbound_v1(jsonb) IS
  'Service-role wrapper. Admits from completed usage only. Does not reserve a minute, cut off a call, or create a charge.';
