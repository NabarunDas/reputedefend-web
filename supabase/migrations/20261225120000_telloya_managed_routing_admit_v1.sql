-- Telloya Managed Business Number caller admission before any mobile dial.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261225120000 to hosted DEV.
-- Do not apply 20261225120000 to Production.
-- Additive. Does not rewrite telloya_managed_routing_decision_v1.
-- Does not mark destination_verified or test_result. Does not send mail.
-- Does not consume AI inbound minutes for a mobile ring.
-- Does not change provider routing, VoIPline, Retell, or Stripe.

BEGIN;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_assigned_subscription_v1(p_number text)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT setup.subscription_id
  FROM admin_private.telloya_managed_number_setup setup
  WHERE setup.assigned_number_e164 = p_number
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_assigned_subscription_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_assigned_subscription_v1(p_number_e164 text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT admin_private.telloya_managed_assigned_subscription_v1(p_number_e164);
$$;

REVOKE ALL ON FUNCTION public.telloya_managed_assigned_subscription_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_assigned_subscription_v1(text)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_managed_routing_operational_caller_v1(
  p_environment text,
  p_number text,
  p_from_number text,
  p_subscription uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $fn$
DECLARE
  config admin_private.commercial_telephone_provider_configurations%ROWTYPE;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  grant_row admin_private.telloya_named_operational_grants;
BEGIN
  IF NOT admin_private.commercial_operational_release_open_v1(p_environment) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'operational_release_closed');
  END IF;

  SELECT * INTO config
  FROM admin_private.commercial_telephone_provider_configurations
  WHERE e164 = p_number
    AND environment = p_environment
    AND revoked_at IS NULL
    AND status = 'current'
  ORDER BY approved_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified');
  END IF;

  SELECT * INTO owner
  FROM admin_private.commercial_provider_number_owners
  WHERE provider = 'telloya_voice'
    AND e164 = p_number
    AND environment = p_environment;
  IF NOT FOUND
    OR owner.subscription_id IS DISTINCT FROM p_subscription
    OR owner.agent_ref IS DISTINCT FROM config.agent_ref
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified');
  END IF;

  IF EXISTS (
    SELECT 1
    FROM admin_private.telloya_activation_controls hold
    WHERE hold.subscription_id = owner.subscription_id
      AND hold.location_id = owner.location_id
      AND hold.state = 'suspended'
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'location_suspended');
  END IF;

  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(owner.subscription_id, owner.location_id);

  IF p_environment = 'dev' THEN
    IF NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'wrong_environment');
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
        RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'grant_expired');
      END IF;
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'grant_required');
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
      OR p_from_number IS DISTINCT FROM grant_row.authorised_from_e164
    THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'unauthorised_caller');
    END IF;
    IF grant_row.allocated_e164 IS NULL
      OR p_number IS DISTINCT FROM grant_row.allocated_e164
    THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'grant_number');
    END IF;
    IF owner.customer_id IS DISTINCT FROM (
         SELECT subscription.customer_id FROM public.commercial_subscriptions subscription
         WHERE subscription.id = grant_row.subscription_id
       )
      OR owner.location_id IS DISTINCT FROM grant_row.location_id
      OR owner.subscription_id IS DISTINCT FROM grant_row.subscription_id
      OR owner.e164 IS DISTINCT FROM grant_row.allocated_e164
    THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'grant_identity');
    END IF;
    IF grant_row.authorised_agent_ref IS NOT NULL
      AND (
        owner.agent_ref IS DISTINCT FROM grant_row.authorised_agent_ref
        OR config.agent_ref IS DISTINCT FROM grant_row.authorised_agent_ref
      )
    THEN
      RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'agent_unverified');
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.telloya_location_operational_releases release
    WHERE release.environment = p_environment
      AND release.subscription_id = owner.subscription_id
      AND release.location_id = owner.location_id
      AND release.business_id = owner.business_id
      AND release.revoked_at IS NULL
  ) THEN
    RETURN pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'location_release_closed');
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'status', 'admitted',
    'reason', 'caller_admitted',
    'agentRef', owner.agent_ref,
    'agentVersion', config.agent_version,
    'locationId', owner.location_id
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_managed_routing_operational_caller_v1(text, text, text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.telloya_managed_routing_admit_v1(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  env text;
  purpose text;
  number_e164 text;
  call_id text;
  from_number text;
  withheld boolean;
  reserve_minutes integer;
  subscription uuid;
  setup admin_private.telloya_managed_number_setup;
  session_row admin_private.commercial_telephone_test_sessions;
  caller jsonb;
  reserved jsonb;
  routed jsonb;
  closed jsonb;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'action', 'unavailable', 'admitAi', false, 'reason', 'invalid');
  END IF;
  env := p_payload ->> 'environment';
  purpose := coalesce(p_payload ->> 'purpose', 'operational');
  number_e164 := p_payload ->> 'numberE164';
  call_id := p_payload ->> 'callId';
  from_number := p_payload ->> 'fromNumber';
  withheld := coalesce((p_payload ->> 'withheld')::boolean, false);
  reserve_minutes := coalesce((p_payload ->> 'reserveMinutes')::integer, 1);
  IF env NOT IN ('dev', 'production')
    OR purpose NOT IN ('operational', 'controlled_setup')
    OR number_e164 IS NULL
    OR number_e164 !~ '^\+[1-9][0-9]{7,14}$'
    OR call_id IS NULL
    OR char_length(call_id) < 8
    OR char_length(call_id) > 128
    OR reserve_minutes < 1
    OR reserve_minutes > 180
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'action', 'unavailable', 'admitAi', false, 'reason', 'invalid');
  END IF;

  subscription := admin_private.telloya_managed_assigned_subscription_v1(number_e164);
  IF subscription IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'action', 'unavailable',
      'admitAi', false,
      'reason', 'not_managed_number'
    );
  END IF;

  SELECT * INTO setup
  FROM admin_private.telloya_managed_number_setup recorded
  WHERE recorded.subscription_id = subscription
  FOR UPDATE;

  IF setup.assigned_number_e164 IS DISTINCT FROM number_e164 THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'denied',
      'action', 'unavailable',
      'admitAi', false,
      'reason', 'not_managed_number',
      'subscriptionId', subscription
    );
  END IF;

  closed := pg_catalog.jsonb_build_object(
    'status', 'ready',
    'action', 'unavailable',
    'decision', 'unavailable',
    'admitAi', false,
    'consumeRoutingAllowance', false,
    'disconnectConnectedCall', false,
    'subscriptionId', subscription,
    'destinationMobileE164', setup.destination_mobile_e164
  );

  IF withheld OR from_number IS NULL OR from_number !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN closed || pg_catalog.jsonb_build_object('reason', 'unauthorised_caller');
  END IF;

  IF env = 'dev' AND NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
    RETURN closed || pg_catalog.jsonb_build_object('reason', 'wrong_environment');
  END IF;

  IF purpose = 'controlled_setup' THEN
    IF env IS DISTINCT FROM 'dev' THEN
      RETURN closed || pg_catalog.jsonb_build_object('reason', 'controlled_setup_dev_only');
    END IF;
    SELECT * INTO session_row
    FROM admin_private.commercial_telephone_test_sessions session
    WHERE session.environment = 'dev'
      AND session.status = 'open'
      AND session.expires_at > pg_catalog.now()
      AND session.intent = 'DIRECT_REACHABILITY'
      AND session.subscription_id = subscription
      AND session.allocated_e164 = number_e164
      AND session.approved_caller_e164 = from_number
    FOR UPDATE;
    IF session_row.id IS NULL THEN
      RETURN closed || pg_catalog.jsonb_build_object('reason', 'unauthorised_caller');
    END IF;
    IF setup.destination_mobile_e164 IS NULL OR setup.destination_mobile_e164 !~ '^\+447[0-9]{9}$' THEN
      RETURN closed || pg_catalog.jsonb_build_object('reason', 'destination_missing');
    END IF;
    RETURN pg_catalog.jsonb_build_object(
      'status', 'ready',
      'action', 'ring_mobile',
      'decision', 'ring_mobile',
      'reason', 'controlled_setup',
      'subscriptionId', subscription,
      'destinationMobileE164', setup.destination_mobile_e164,
      'admitAi', false,
      'consumeRoutingAllowance', false,
      'disconnectConnectedCall', false,
      'controlledTest', true,
      'billable', false,
      'usedMinutes', 0,
      'reservedMinutes', 0,
      'includedMinutes', 1000
    );
  END IF;

  caller := admin_private.telloya_managed_routing_operational_caller_v1(env, number_e164, from_number, subscription);
  IF caller IS NULL OR caller ->> 'status' IS DISTINCT FROM 'admitted' THEN
    RETURN closed || pg_catalog.jsonb_build_object('reason', coalesce(caller ->> 'reason', 'denied'));
  END IF;

  routed := public.telloya_managed_routing_decision_v1(number_e164, call_id, reserve_minutes);
  IF routed ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN closed || pg_catalog.jsonb_build_object(
      'reason', coalesce(routed ->> 'reason', 'unavailable'),
      'status', coalesce(routed ->> 'status', 'denied')
    );
  END IF;
  IF routed ->> 'decision' = 'ring_mobile' AND routed ->> 'destinationMobileE164' ~ '^\+447[0-9]{9}$' THEN
    RETURN routed || pg_catalog.jsonb_build_object(
      'action', 'ring_mobile',
      'admitAi', false,
      'consumeRoutingAllowance', (routed ->> 'reason') IS DISTINCT FROM 'connected_call_continues',
      'controlledTest', false,
      'billable', true
    );
  END IF;
  IF routed ->> 'reason' IN ('routing_exhausted_ai_available', 'routing_exhausted_follow_ai_policy') THEN
    reserved := public.commercial_operational_reserve_inbound_v1(pg_catalog.jsonb_build_object(
      'environment', env,
      'toNumber', number_e164,
      'approvedCallerE164', from_number,
      'callScope', 'customer_phone',
      'providerCallRef', NULL,
      'eventTimestamp', extract(epoch from pg_catalog.clock_timestamp())::bigint,
      'now', pg_catalog.now()
    ));
    IF reserved IS NULL OR coalesce(reserved ->> 'status', '') NOT IN ('admitted', 'replay') THEN
      RETURN closed || pg_catalog.jsonb_build_object('reason', coalesce(reserved ->> 'reason', 'denied'));
    END IF;
    RETURN routed || pg_catalog.jsonb_build_object(
      'action', 'ai_receptionist',
      'admitAi', true,
      'consumeRoutingAllowance', false,
      'destinationMobileE164', NULL,
      'controlledTest', coalesce((reserved ->> 'controlledTest')::boolean, false),
      'billable', coalesce((reserved ->> 'billable')::boolean, false),
      'admissionId', reserved ->> 'admissionRef',
      'agentId', reserved ->> 'agentRef',
      'agentVersion', reserved -> 'agentVersion'
    );
  END IF;
  RETURN closed || pg_catalog.jsonb_build_object(
    'reason', coalesce(routed ->> 'reason', 'unavailable'),
    'admitAi', false
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.telloya_managed_routing_admit_v1(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telloya_managed_routing_admit_v1(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.telloya_managed_routing_admit_v1(jsonb) IS
  'Admits a Managed Business Number inbound before any mobile or AI dial. Ordinary Twilio numbers are not managed assigned numbers and are refused. Controlled setup requires an open DIRECT_REACHABILITY test session for the exact DEV customer, DID and approved caller and does not mark verification passed or consume routing allowance.';

COMMIT;
