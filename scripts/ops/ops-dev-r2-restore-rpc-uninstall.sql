-- OPS-DEV-R2 post-restoration: remove temporary restore RPC and disable the capability.
-- Run against profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam) only after restore succeeds
-- and ADMIN_CLEAN_DEV_CATALOGUE_RESTORE is removed from the Admin Preview environment.
-- Do not run against rollback DEV or Production.

BEGIN;

DROP FUNCTION IF EXISTS public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, jsonb);
DROP FUNCTION IF EXISTS public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, text, text, text, jsonb);

-- Keep receipts for audit; revoke all non-service access.
REVOKE ALL ON TABLE admin_private.ops_dev_r2_restore_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE admin_private.ops_dev_r2_restore_lock FROM PUBLIC, anon, authenticated;

-- Clear any held lock row.
UPDATE admin_private.ops_dev_r2_restore_lock
  SET held_by = NULL, held_at = NULL
  WHERE singleton;

COMMIT;

-- Operator checklist after this script:
-- 1. Confirm ADMIN_CLEAN_DEV_CATALOGUE_RESTORE is unset / false on the Admin Preview deploy.
-- 2. Confirm ADMIN_CLEAN_DEV_PREVIEW_AUTH remains the only Auth opt-in for the clean DEV Preview.
-- 3. Confirm the restore route returns capability-disabled when the opt-in is absent.
-- 4. Do not leave the restore RPC installed on any other project.
