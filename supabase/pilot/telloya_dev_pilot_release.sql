-- Separately gated DEV pilot release. This file is not a migration.
-- Do not place it under supabase/migrations. A normal migrate does not run it.
-- Executing this file only defines functions. It does not drop a constraint,
-- insert a grant, set LIVE, buy a number, place a call, or send mail.
--
-- Run the release function only after the owner sets all three session values
-- in the same transaction as the function call:
--   BEGIN;
--   SELECT set_config('telloya.pilot_approval', 'approve-dev-only', true);
--   SELECT set_config('telloya.pilot_subscription', '<subscription uuid>', true);
--   SELECT set_config('telloya.pilot_location', '<location uuid>', true);
--   SELECT admin_private.telloya_dev_pilot_release_v1();
--   COMMIT;
-- The function then removes service_provisions_live_closed for this database,
-- replaces the provision guard so LIVE is allowed only for the unrevoked grant
-- whose subscription owns that provision's Telloya entitlement, and records the
-- dev environment release plus that one location release.
-- It still does not set the provision LIVE. The existing activation command does
-- that when the checklist is met. Another subscription at the same business and
-- location stays closed.
--
-- Rollback is admin_private.telloya_dev_pilot_rollback_v1() with the same
-- session values. It returns the named provision to READY_FOR_PROVIDER_VERIFICATION,
-- revokes the grant and releases, and restores the closed guard and constraint.

CREATE OR REPLACE FUNCTION admin_private.telloya_dev_pilot_release_v1()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  approval text := current_setting('telloya.pilot_approval', true);
  target text := current_setting('telloya.pilot_subscription', true);
  place text := current_setting('telloya.pilot_location', true);
  sub public.commercial_subscriptions;
BEGIN
  IF approval IS DISTINCT FROM 'approve-dev-only'
    OR target IS NULL OR target !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR place IS NULL OR place !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN
    RAISE EXCEPTION 'telloya pilot release refused: set telloya.pilot_approval, telloya.pilot_subscription and telloya.pilot_location';
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = target::uuid;
  IF sub.id IS NULL THEN
    RAISE EXCEPTION 'telloya pilot release refused: subscription is not active';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.locations location
    WHERE location.id = place::uuid AND location.business_id = sub.business_id
  ) THEN
    RAISE EXCEPTION 'telloya pilot release refused: location is not on this subscription';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.service_provisions provision
    JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND entitlement.location_id = place::uuid
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      AND provision.business_id = entitlement.business_id
      AND provision.location_id = entitlement.location_id
  ) THEN
    RAISE EXCEPTION 'telloya pilot release refused: provision entitlement is not this subscription';
  END IF;
  IF sub.state IS DISTINCT FROM 'ACTIVE' THEN
    RAISE EXCEPTION 'telloya pilot release refused: subscription is not active';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'service_provisions_live_closed'
  ) THEN
    RAISE EXCEPTION 'telloya pilot release refused: service_provisions_live_closed is already absent';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_telephone_test_sessions session
    JOIN admin_private.commercial_connection_test_readiness ready
      ON ready.subscription_id = session.subscription_id
     AND ready.location_id = session.location_id
     AND ready.configuration_version = session.configuration_version
     AND ready.instruction_version = session.instruction_version
     AND ready.revoked_at IS NULL
     AND ready.expires_at > pg_catalog.now()
    WHERE session.subscription_id = sub.id
      AND session.location_id = place::uuid
      AND session.intent = 'FORWARDED_CONNECTION'
      AND session.status = 'recorded'
      AND session.recorded_outcome = 'passed'
  ) THEN
    RAISE EXCEPTION 'telloya pilot release refused: no current passed forwarded test';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_location_allocations allocation
    JOIN admin_private.commercial_telephone_provider_configurations config
      ON config.e164 = allocation.e164
     AND config.environment = 'dev'
     AND config.status = 'current'
     AND config.revoked_at IS NULL
     AND config.unexpected_calls_isolated
    WHERE allocation.subscription_id = sub.id
      AND allocation.location_id = place::uuid
  ) THEN
    RAISE EXCEPTION 'telloya pilot release refused: the allocated number is not isolated';
  END IF;

  INSERT INTO admin_private.telloya_named_operational_grants (
    environment, subscription_id, location_id, business_id, note
  ) VALUES (
    'dev', sub.id, place::uuid, sub.business_id,
    'DEV pilot grant for one named subscription and location. It does not by itself set LIVE.'
  );
  INSERT INTO admin_private.telloya_location_operational_releases (
    environment, subscription_id, location_id, business_id, note
  ) VALUES (
    'dev', sub.id, place::uuid, sub.business_id,
    'DEV pilot location release. An environment release does not admit any other location.'
  );
  IF NOT admin_private.commercial_operational_release_open_v1('dev') THEN
    INSERT INTO admin_private.commercial_operational_releases (environment, purpose, note)
    VALUES ('dev', 'customer_phone', 'DEV pilot environment release for the named location grant only.');
  END IF;

  ALTER TABLE public.service_provisions DROP CONSTRAINT service_provisions_live_closed;

  CREATE OR REPLACE FUNCTION admin_private.guard_service_provision_v1()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $guard$
  DECLARE
    entitlement public.product_entitlements;
  BEGIN
    NEW.updated_at := pg_catalog.now();
    IF NEW.state = 'LIVE' AND NOT EXISTS (
      SELECT 1
      FROM admin_private.telloya_named_operational_grants grant_row
      JOIN public.product_entitlements owned
        ON owned.id = NEW.entitlement_id
      WHERE grant_row.subscription_id = owned.commercial_subscription_id
        AND grant_row.location_id = NEW.location_id
        AND grant_row.business_id = NEW.business_id
        AND grant_row.environment = 'dev'
        AND grant_row.revoked_at IS NULL
        AND owned.component_code = 'TELLOYA'
        AND owned.business_id = NEW.business_id
        AND owned.location_id = NEW.location_id
    ) THEN
      RAISE EXCEPTION 'Telloya LIVE requires the named DEV grant';
    END IF;
    IF TG_OP = 'UPDATE' THEN
      NEW.record_version := OLD.record_version + 1;
      IF NEW.entitlement_id IS DISTINCT FROM OLD.entitlement_id
        OR NEW.business_id IS DISTINCT FROM OLD.business_id
        OR NEW.location_id IS DISTINCT FROM OLD.location_id
      THEN
        RAISE EXCEPTION 'provision identity is immutable';
      END IF;
    END IF;
    SELECT * INTO entitlement FROM public.product_entitlements WHERE id = NEW.entitlement_id;
    IF entitlement.component_code IS DISTINCT FROM 'TELLOYA'
      OR entitlement.business_id IS DISTINCT FROM NEW.business_id
      OR entitlement.location_id IS DISTINCT FROM NEW.location_id
    THEN
      RAISE EXCEPTION 'provision must match its Telloya entitlement location';
    END IF;
    RETURN NEW;
  END;
  $guard$;

  RETURN pg_catalog.jsonb_build_object(
    'status', 'released',
    'live', false,
    'subscriptionId', sub.id,
    'locationId', place::uuid,
    'constraint', 'replaced'
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_pilot_release_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.telloya_dev_pilot_rollback_v1()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  approval text := current_setting('telloya.pilot_approval', true);
  target text := current_setting('telloya.pilot_subscription', true);
  place text := current_setting('telloya.pilot_location', true);
BEGIN
  IF approval IS DISTINCT FROM 'approve-dev-only'
    OR target IS NULL OR target !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR place IS NULL OR place !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN
    RAISE EXCEPTION 'telloya pilot rollback refused: set the same three session values';
  END IF;
  UPDATE public.service_provisions provision
  SET state = 'READY_FOR_PROVIDER_VERIFICATION',
      live_at = NULL,
      suspended_at = NULL,
      suspension_reason = NULL
  WHERE provision.state IN ('LIVE', 'SUSPENDED')
    AND EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = target::uuid
        AND entitlement.business_id = provision.business_id
        AND entitlement.location_id = provision.location_id
        AND entitlement.location_id = place::uuid
        AND entitlement.component_code = 'TELLOYA'
    );
  UPDATE admin_private.telloya_named_operational_grants grant_row
  SET revoked_at = pg_catalog.now()
  WHERE grant_row.subscription_id = target::uuid
    AND grant_row.location_id = place::uuid
    AND grant_row.revoked_at IS NULL;
  UPDATE admin_private.telloya_location_operational_releases release
  SET revoked_at = pg_catalog.now()
  WHERE release.subscription_id = target::uuid
    AND release.location_id = place::uuid
    AND release.revoked_at IS NULL;
  UPDATE admin_private.commercial_operational_releases release
  SET revoked_at = pg_catalog.now()
  WHERE release.environment = 'dev'
    AND release.purpose = 'customer_phone'
    AND release.revoked_at IS NULL;
  UPDATE admin_private.telloya_activation_controls control
  SET state = 'closed', updated_at = pg_catalog.now()
  WHERE control.subscription_id = target::uuid
    AND control.location_id = place::uuid;

  CREATE OR REPLACE FUNCTION admin_private.guard_service_provision_v1()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $guard$
  DECLARE
    entitlement public.product_entitlements;
  BEGIN
    NEW.updated_at := pg_catalog.now();
    IF NEW.state = 'LIVE' THEN
      RAISE EXCEPTION 'Telloya LIVE requires a future provider-verified command';
    END IF;
    IF TG_OP = 'UPDATE' THEN
      NEW.record_version := OLD.record_version + 1;
      IF NEW.entitlement_id IS DISTINCT FROM OLD.entitlement_id
        OR NEW.business_id IS DISTINCT FROM OLD.business_id
        OR NEW.location_id IS DISTINCT FROM OLD.location_id
      THEN
        RAISE EXCEPTION 'provision identity is immutable';
      END IF;
    END IF;
    SELECT * INTO entitlement FROM public.product_entitlements WHERE id = NEW.entitlement_id;
    IF entitlement.component_code IS DISTINCT FROM 'TELLOYA'
      OR entitlement.business_id IS DISTINCT FROM NEW.business_id
      OR entitlement.location_id IS DISTINCT FROM NEW.location_id
    THEN
      RAISE EXCEPTION 'provision must match its Telloya entitlement location';
    END IF;
    RETURN NEW;
  END;
  $guard$;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'service_provisions_live_closed'
  ) THEN
    ALTER TABLE public.service_provisions
      ADD CONSTRAINT service_provisions_live_closed CHECK (state <> 'LIVE');
  END IF;
  RETURN pg_catalog.jsonb_build_object('status', 'rolled_back', 'live', false);
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_pilot_rollback_v1()
  FROM PUBLIC, anon, authenticated, service_role;
