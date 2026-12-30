-- Neutralize destination ALTER DEFAULT PRIVILEGES before schema CREATE.
--
-- pg_dump emits object ACLs that differ from PostgreSQL acldefault(), not from
-- the destination's default privileges. An empty Supabase project grants
-- anon/authenticated/service_role on new objects created by postgres. The dump
-- then REVOKE ALL FROM PUBLIC and GRANT owner/service_role, which does not
-- remove those destination-inherited Data API grants.
--
-- Scope: reviewed restore creator `postgres` only, and only application
-- schemas `public` and `admin_private`, plus postgres global defaults
-- (defaclnamespace=0). Reset dest extras relative to acldefault: REVOKE
-- PUBLIC/anon/authenticated/service_role only. Never REVOKE ALL FROM the
-- postgres owner/grantor just to erase a catalog row. Owner rights stay
-- and dump ALTER DEFAULT PRIVILEGES replays exact reviewed grants including
-- owner. Empty dest ACL rows (`{}`) are explicit overrides, not the same as
-- a missing row, and must remain visible to post-restore comparison.
-- Global defaults are additive: neutralizing Data API globals is required or
-- public CREATE still inherits dest grants, and it also changes postgres
-- CREATE in schemas with no schema-specific default. Schema-specific managed
-- defaults (postgres IN SCHEMA auth, supabase_admin anywhere) are not modified.
--
-- Apply as postgres in the restore transaction after roles.sql and before
-- schema.sql. Does not modify Production or DEV. Object ACLs in schema.sql
-- remain the source of restored grants. Do not GRANT additional access.
DO $neutralize_restore_default_acls$
DECLARE
  rec record;
  obj text;
  cmd text;
BEGIN
  FOR rec IN
    SELECT DISTINCT
      quote_ident(grantor.rolname) AS grantor,
      d.defaclnamespace,
      CASE
        WHEN d.defaclnamespace = 0 THEN NULL
        ELSE quote_ident(ns.nspname)
      END AS nsp,
      d.defaclobjtype,
      CASE
        WHEN a.grantee = 0 THEN 'PUBLIC'
        ELSE quote_ident(grantee.rolname)
      END AS grantee
    FROM pg_catalog.pg_default_acl d
    LEFT JOIN pg_catalog.pg_namespace ns ON ns.oid = d.defaclnamespace
    JOIN pg_catalog.pg_roles grantor ON grantor.oid = d.defaclrole
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    LEFT JOIN pg_catalog.pg_roles grantee ON grantee.oid = a.grantee
    WHERE d.defaclobjtype IN ('r', 'S', 'f')
      AND grantor.rolname = 'postgres'
      AND (
        a.grantee = 0
        OR grantee.rolname IN ('anon', 'authenticated', 'service_role')
      )
      AND (
        d.defaclnamespace = 0
        OR ns.nspname IN ('public', 'admin_private')
      )
  LOOP
    obj := CASE rec.defaclobjtype
      WHEN 'r' THEN 'TABLES'
      WHEN 'S' THEN 'SEQUENCES'
      WHEN 'f' THEN 'FUNCTIONS'
    END;
    IF rec.nsp IS NULL THEN
      cmd := format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %s REVOKE ALL ON %s FROM %s',
        rec.grantor, obj, rec.grantee
      );
    ELSE
      cmd := format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %s IN SCHEMA %s REVOKE ALL ON %s FROM %s',
        rec.grantor, rec.nsp, obj, rec.grantee
      );
    END IF;
    EXECUTE cmd;
  END LOOP;
END
$neutralize_restore_default_acls$;
