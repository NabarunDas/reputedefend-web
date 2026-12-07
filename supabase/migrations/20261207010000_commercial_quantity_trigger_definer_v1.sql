-- TELLOYA-SETUP database permission correction.
-- Source only. Do not apply this file to DEV. Do not apply this file to Production.
-- appliedToDev stays false until a human applies it.
-- No customer, subscription, entitlement, allocation, or payment row is written.
--
-- admin_private.enforce_purchased_location_quantity_v1() is the constraint
-- function for product_entitlements_quantity and
-- bundle_guard_allocations_quantity. Both triggers are DEFERRABLE INITIALLY
-- DEFERRED. A deferred constraint trigger runs at COMMIT, after a
-- SECURITY DEFINER command has returned, as the session user.
--
-- service_role can execute public.admin_commercial_begin_setup_v1 and has no
-- SELECT on public.commercial_subscriptions. Begin setup inserts the
-- entitlement inside the privileged command, returns, and then the deferred
-- check fails at COMMIT with:
--   permission denied for table commercial_subscriptions
-- PostgreSQL rolls the transaction back, so no commercial_setup_events row
-- remains. PostgREST reports that commit failure as HTTP 403.
--
-- The same function backs the Guard allocation quantity trigger. No current
-- command inserts public.bundle_guard_allocations. The first service_role
-- COMMIT that does would fail the same way.
--
-- Immediate BEFORE triggers, including admin_private.guard_bundle_allocation_v1(),
-- run while the calling SECURITY DEFINER command is still on the stack. They
-- do not lose that context at COMMIT. The other commercial commands read
-- entitlements and allocations; they do not insert or update the two tables
-- these deferred triggers watch.
--
-- Evaluating the constraint with SET CONSTRAINTS inside
-- admin_commercial_begin_setup_v1 was considered. That would fire this check
-- before that one command returns, and would take the subscription row lock
-- earlier. It would not cover a later Guard allocation writer. This change
-- leaves the check deferred, so the same FOR UPDATE locks and the same
-- purchased-quantity rule still run at COMMIT for every writer.
--
-- The function stays in admin_private. search_path stays empty. EXECUTE stays
-- revoked from PUBLIC, anon, authenticated, and service_role. It locks the
-- purchased subscription, counts open Telloya entitlements or open Guard
-- allocations, and raises when that count exceeds the purchased quantity.
-- It returns no row. This file grants no table privilege.

BEGIN;

ALTER FUNCTION admin_private.enforce_purchased_location_quantity_v1()
  SECURITY DEFINER;

REVOKE ALL ON FUNCTION admin_private.enforce_purchased_location_quantity_v1()
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.enforce_purchased_location_quantity_v1() IS
  'Deferred purchased-quantity check for Telloya entitlements and Guard allocations. SECURITY DEFINER so the check still runs when the deferred constraint trigger fires at COMMIT as service_role. EXECUTE stays revoked from PUBLIC, anon, authenticated, and service_role. The function only locks and counts.';

COMMIT;
