-- Telloya operational inbound caller contract.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261224120000 to hosted DEV.
-- Do not apply 20261224120000 to Production.
-- Aligns commercial_operational_reserve_inbound_v1 with the webhook
-- approvedCallerE164 contract used by commercial_telephone_reserve_inbound_v1.
-- Does not weaken caller, customer, location, allocated number, agent,
-- grant expiry or environment checks. Does not change provider routing,
-- send mail, or mark forwarding as verified.

BEGIN;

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
  from_number text;
  scope text;
  decided jsonb;
  config admin_private.commercial_telephone_provider_configurations%ROWTYPE;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  grant_row admin_private.telloya_named_operational_grants;
  pinned integer;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;
  env := p_payload ->> 'environment';
  to_number := p_payload ->> 'toNumber';
  from_number := p_payload ->> 'approvedCallerE164';
  scope := p_payload ->> 'callScope';
  IF env NOT IN ('dev', 'production')
    OR to_number IS NULL
    OR to_number !~ '^\+[1-9][0-9]{7,14}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'rejected_payload', 'billable', false, 'controlledTest', false);
  END IF;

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

  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_activation_controls hold
    WHERE hold.subscription_id = owner.subscription_id
      AND hold.location_id = owner.location_id
      AND hold.state = 'suspended'
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'location_suspended', 'billable', false, 'controlledTest', false
    );
  END IF;

  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(owner.subscription_id, owner.location_id);

  IF env = 'dev' THEN
    IF NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'wrong_environment', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF NOT admin_private.telloya_dev_direct_dial_grant_open_v1(owner.subscription_id, owner.location_id) THEN
      IF EXISTS (
        SELECT 1
        FROM admin_private.telloya_named_operational_grants recorded
        WHERE recorded.environment = 'dev'
          AND recorded.subscription_id = owner.subscription_id
          AND recorded.location_id = owner.location_id
          AND recorded.expires_at IS NOT NULL
          AND recorded.expires_at <= pg_catalog.now()
      ) THEN
        RETURN pg_catalog.jsonb_build_object(
          'status', 'denied', 'reason', 'grant_expired', 'billable', false, 'controlledTest', false
        );
      END IF;
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'grant_required', 'billable', false, 'controlledTest', false
      );
    END IF;
    SELECT * INTO grant_row
    FROM admin_private.telloya_named_operational_grants recorded
    WHERE recorded.environment = 'dev'
      AND recorded.subscription_id = owner.subscription_id
      AND recorded.location_id = owner.location_id
      AND recorded.business_id = owner.business_id
      AND recorded.admission_mode = 'direct_dial'
      AND recorded.revoked_at IS NULL
      AND recorded.expires_at > pg_catalog.now();
    IF grant_row.id IS NULL
      OR grant_row.authorised_from_e164 IS NULL
      OR from_number IS DISTINCT FROM grant_row.authorised_from_e164
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'unauthorised_caller', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF grant_row.allocated_e164 IS NULL
      OR to_number IS DISTINCT FROM grant_row.allocated_e164
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'grant_number', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF owner.customer_id IS DISTINCT FROM (
         SELECT subscription.customer_id FROM public.commercial_subscriptions subscription
         WHERE subscription.id = grant_row.subscription_id
       )
      OR owner.location_id IS DISTINCT FROM grant_row.location_id
      OR owner.subscription_id IS DISTINCT FROM grant_row.subscription_id
      OR owner.e164 IS DISTINCT FROM grant_row.allocated_e164
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'grant_identity', 'billable', false, 'controlledTest', false
      );
    END IF;
    IF grant_row.authorised_agent_ref IS NOT NULL
      AND (
        owner.agent_ref IS DISTINCT FROM grant_row.authorised_agent_ref
        OR config.agent_ref IS DISTINCT FROM grant_row.authorised_agent_ref
      )
    THEN
      RETURN pg_catalog.jsonb_build_object(
        'status', 'denied', 'reason', 'agent_unverified', 'billable', false, 'controlledTest', false
      );
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.telloya_location_operational_releases release
    WHERE release.environment = env
      AND release.subscription_id = owner.subscription_id
      AND release.location_id = owner.location_id
      AND release.business_id = owner.business_id
      AND release.revoked_at IS NULL
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied', 'reason', 'location_release_closed', 'billable', false, 'controlledTest', false
    );
  END IF;

  decided := public.commercial_usage_reserve_inbound_v1(p_payload);
  decided := decided || pg_catalog.jsonb_build_object('controlledTest', false);
  IF decided ->> 'status' IN ('admitted', 'replay') AND coalesce(decided ->> 'billable', 'false') = 'true' THEN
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

REVOKE ALL ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.commercial_operational_reserve_inbound_v1(jsonb) IS
  'Reserves one inbound customer-phone admission. The authorised caller is p_payload.approvedCallerE164, matching the webhook parser and commercial_telephone_reserve_inbound_v1. fromNumber is not the caller contract.';

COMMIT;
