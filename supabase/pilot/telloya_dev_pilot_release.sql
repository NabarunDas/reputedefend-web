-- Separately gated DEV pilot check. This file is not a migration.
-- Do not place it under supabase/migrations. A normal migrate does not run it.
-- It does not drop service_provisions_live_closed, does not set any provision LIVE,
-- does not buy a number, place a call, or send mail.
--
-- Run only after the owner sets both session values for one named subscription:
--   SET telloya.pilot_approval = 'approve-dev-only';
--   SET telloya.pilot_subscription = '<subscription uuid>';
-- The function raises unless both are present, the subscription is ACTIVE,
-- a passed FORWARDED_CONNECTION session exists, and the live constraint is still present.
-- Rollback: the function writes nothing. There is no row to undo.

CREATE OR REPLACE FUNCTION admin_private.telloya_dev_pilot_release_check_v1()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  approval text := current_setting('telloya.pilot_approval', true);
  target text := current_setting('telloya.pilot_subscription', true);
  sub_id uuid;
  proven boolean := false;
  isolated boolean := false;
BEGIN
  IF approval IS DISTINCT FROM 'approve-dev-only' OR target IS NULL OR target !~* '^[0-9a-f-]{36}$' THEN
    RAISE EXCEPTION 'telloya pilot release refused: set telloya.pilot_approval and telloya.pilot_subscription for one DEV subscription';
  END IF;
  sub_id := target::uuid;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'service_provisions_live_closed'
  ) THEN
    RAISE EXCEPTION 'telloya pilot release refused: service_provisions_live_closed is missing';
  END IF;
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_sessions session
    WHERE session.subscription_id = sub_id
      AND session.intent = 'FORWARDED_CONNECTION'
      AND session.status = 'recorded'
      AND session.recorded_outcome = 'passed'
  ) INTO proven;
  SELECT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_provider_configurations config
    JOIN admin_private.commercial_location_allocations allocation
      ON allocation.e164 = config.e164
     AND allocation.subscription_id = sub_id
    WHERE config.unexpected_calls_isolated
      AND config.revoked_at IS NULL
      AND config.status = 'current'
  ) INTO isolated;
  IF proven IS DISTINCT FROM true OR isolated IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'telloya pilot release refused: a passed forwarded test and an isolated provider read are both required';
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'status', 'checked',
    'live', false,
    'activationPermitted', false,
    'constraint', 'service_provisions_live_closed',
    'note', 'Check only. This function does not drop the live constraint and does not mark a provision LIVE.'
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_pilot_release_check_v1()
  FROM PUBLIC, anon, authenticated, service_role;
