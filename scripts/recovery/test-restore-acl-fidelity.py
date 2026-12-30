#!/usr/bin/env python3
"""Local PostgreSQL regression for restore ACL fidelity.

Reproduces empty-Supabase default privileges vs pg_dump object ACLs.
Does not contact hosted databases.
"""
from __future__ import annotations

import importlib.util
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
from copy import deepcopy
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NEUTRALIZE = ROOT / "neutralize-restore-default-acls.sql"
RESTORE = ROOT / "restore-prod-backup-to-sandbox.sh"
POST_RESTORE = ROOT / "step-22b-post-restore.sh"
_scorer_spec = importlib.util.spec_from_file_location("scorer", ROOT / "step-22b-score-post-restore.py")
scorer = importlib.util.module_from_spec(_scorer_spec)
_scorer_spec.loader.exec_module(scorer)

# Reviewed backup-shaped baseline: dump-relative ACLs, including the exact
# admin_identity_id_v1() exception, a legitimate service_role grant with GRANT
# OPTION, explicit sequence ACLs, and a sequence left at NULL relacl.
BASELINE_DUMP = """
CREATE SCHEMA IF NOT EXISTS admin_private;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE TABLE public.cases (id int PRIMARY KEY, status text);
ALTER TABLE public.cases OWNER TO postgres;
REVOKE ALL ON TABLE public.cases FROM PUBLIC;
GRANT ALL ON TABLE public.cases TO postgres;

CREATE SEQUENCE public.cases_id_seq;
ALTER SEQUENCE public.cases_id_seq OWNER TO postgres;
REVOKE ALL ON SEQUENCE public.cases_id_seq FROM PUBLIC;
GRANT ALL ON SEQUENCE public.cases_id_seq TO postgres;

CREATE SEQUENCE public.null_acl_seq;
ALTER SEQUENCE public.null_acl_seq OWNER TO postgres;

CREATE FUNCTION public.admin_identity_id_v1() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid; $$;
ALTER FUNCTION public.admin_identity_id_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_identity_id_v1() FROM PUBLIC;

CREATE FUNCTION public.admin_revoke_demo() RETURNS void
LANGUAGE sql AS $$ SELECT 1; $$;
ALTER FUNCTION public.admin_revoke_demo() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_revoke_demo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_revoke_demo() TO service_role WITH GRANT OPTION;

-- pg_dump of the live Production catalog: owner grants plus Data API table
-- leftovers. No Data API sequence defaults. No global/admin_private rows.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM anon, authenticated, service_role;
"""

SNAPSHOT_SQL = r"""
SELECT json_build_object(
  'objects', (
    SELECT coalesce(json_agg(x), '[]'::json) FROM (
      SELECT n.nspname AS schema, c.relkind::text AS kind, c.relname AS identity,
             pg_get_userbyid(c.relowner) AS owner, (c.relacl IS NULL) AS acl_null,
             (
               SELECT coalesce(json_agg(json_build_object(
                 'grantor', pg_get_userbyid(a.grantor),
                 'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                 'privilege', a.privilege_type,
                 'grantable', a.is_grantable
               )), '[]'::json)
               FROM aclexplode(coalesce(c.relacl, acldefault(
                 CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END,
                 c.relowner))) a
             ) AS entries
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public', 'admin_private') AND c.relkind IN ('r', 'p', 'S')
      UNION ALL
      SELECT n.nspname, 'f', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
             pg_get_userbyid(p.proowner), p.proacl IS NULL,
             (
               SELECT coalesce(json_agg(json_build_object(
                 'grantor', pg_get_userbyid(a.grantor),
                 'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                 'privilege', a.privilege_type,
                 'grantable', a.is_grantable
               )), '[]'::json)
               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             )
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname IN ('public', 'admin_private') AND p.prokind = 'f'
        AND p.proname IN ('admin_identity_id_v1', 'admin_revoke_demo')
    ) x
  ),
  'defaults', (
    SELECT coalesce(json_agg(json_build_object(
      'grantor', grantor.rolname,
      'schema', CASE WHEN d.defaclnamespace = 0 THEN '' ELSE ns.nspname END,
      'objtype', d.defaclobjtype::text,
      'entries', (
        SELECT coalesce(json_agg(json_build_object(
          'grantor', pg_get_userbyid(a.grantor),
          'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
          'privilege', a.privilege_type,
          'grantable', a.is_grantable
        )), '[]'::json)
        FROM aclexplode(d.defaclacl) a
      )
    )), '[]'::json)
    FROM pg_default_acl d
    JOIN pg_roles grantor ON grantor.oid = d.defaclrole
    LEFT JOIN pg_namespace ns ON ns.oid = d.defaclnamespace
  ),
  'effective', json_build_object(
    'anon_cases_select', has_table_privilege('anon', 'public.cases', 'SELECT'),
    'authenticated_cases_select', has_table_privilege('authenticated', 'public.cases', 'SELECT'),
    'service_role_demo_execute', has_function_privilege('service_role', 'public.admin_revoke_demo()', 'EXECUTE'),
    'service_role_identity_execute', has_function_privilege('service_role', 'public.admin_identity_id_v1()', 'EXECUTE'),
    'anon_identity_execute', has_function_privilege('anon', 'public.admin_identity_id_v1()', 'EXECUTE'),
    'anon_demo_execute', has_function_privilege('anon', 'public.admin_revoke_demo()', 'EXECUTE')
  )
);
"""

ACL_COUNTS = """
SELECT json_build_object(
  'public_execute',
  (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE n.nspname='public' AND p.prokind='f' AND p.proname IN ('admin_identity_id_v1','admin_revoke_demo')
     AND a.privilege_type='EXECUTE' AND a.grantee=0),
  'direct_anon_fn',
  (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND p.prokind='f' AND p.proname IN ('admin_identity_id_v1','admin_revoke_demo')
     AND a.privilege_type='EXECUTE' AND g.rolname='anon'),
  'service_role_fn',
  (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND p.prokind='f' AND p.proname IN ('admin_identity_id_v1','admin_revoke_demo')
     AND a.privilege_type='EXECUTE' AND g.rolname='service_role'),
  'identity_service_role',
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='admin_identity_id_v1'
     AND pg_get_function_identity_arguments(p.oid)=''
     AND coalesce(has_function_privilege('service_role', p.oid, 'EXECUTE'), true)),
  'null_seq_acl_null',
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname='null_acl_seq' AND c.relkind='S' AND c.relacl IS NULL),
  'table_dml',
  (SELECT count(DISTINCT c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND c.relkind IN ('r','p')
     AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
     AND g.rolname IN ('anon','authenticated')),
  'sequence_privs',
  (SELECT count(DISTINCT c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND c.relkind='S'
     AND a.privilege_type IN ('USAGE','SELECT','UPDATE')
     AND g.rolname IN ('anon','authenticated'))
);
"""


def find_bin(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    for path in Path("/usr/lib/postgresql").glob(f"*/bin/{name}"):
        return str(path)
    raise FileNotFoundError(name)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def canon(value):
    if isinstance(value, dict):
        return {key: canon(item) for key, item in sorted(value.items())}
    if isinstance(value, list):
        return sorted((canon(item) for item in value), key=lambda item: json.dumps(item, sort_keys=True))
    return value


class PostgresCluster:
    def __init__(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.datadir = Path(self.temp.name) / "data"
        self.port = free_port()
        self.initdb = find_bin("initdb")
        self.pg_ctl = find_bin("pg_ctl")
        self.psql = find_bin("psql")
        os.environ["PATH"] = str(Path(self.pg_ctl).parent) + os.pathsep + os.environ.get("PATH", "")

    def start(self) -> None:
        subprocess.run(
            [self.initdb, "-D", str(self.datadir), "-A", "trust", "-U", "postgres",
             "--encoding=UTF8", "--locale=C", "--no-sync"],
            check=True, capture_output=True, text=True,
        )
        log = self.datadir / "pg.log"
        subprocess.run(
            [self.pg_ctl, "-D", str(self.datadir), "-l", str(log), "-o",
             f"-p {self.port} -k {self.datadir} --listen_addresses=127.0.0.1", "start"],
            check=True, capture_output=True, text=True,
        )
        for _ in range(50):
            probe = subprocess.run(
                [self.psql, "-h", "127.0.0.1", "-p", str(self.port), "-U", "postgres",
                 "-d", "postgres", "-At", "-c", "SELECT 1"],
                capture_output=True, text=True,
            )
            if probe.returncode == 0:
                return
            time.sleep(0.1)
        raise RuntimeError(log.read_text() if log.exists() else "postgres did not start")

    def stop(self) -> None:
        subprocess.run(
            [self.pg_ctl, "-D", str(self.datadir), "-m", "fast", "stop"],
            capture_output=True, text=True,
        )
        self.temp.cleanup()

    def sql(self, command: str, *, db: str = "postgres") -> str:
        result = subprocess.run(
            [self.psql, "-h", "127.0.0.1", "-p", str(self.port), "-U", "postgres",
             "-d", db, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", command],
            capture_output=True, text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(result.stderr or result.stdout)
        return result.stdout.strip()

    def file(self, path: Path, *, db: str) -> None:
        result = subprocess.run(
            [self.psql, "-h", "127.0.0.1", "-p", str(self.port), "-U", "postgres",
             "-d", db, "-X", "-v", "ON_ERROR_STOP=1", "-f", str(path)],
            capture_output=True, text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(result.stderr or result.stdout)


def prepare_destination(cluster: PostgresCluster, name: str) -> None:
    cluster.sql(f"CREATE DATABASE {name}")
    cluster.sql(
        """
        CREATE SCHEMA IF NOT EXISTS admin_private;
        CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION supabase_admin;
        CREATE SCHEMA IF NOT EXISTS storage;
        GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES FOR ROLE postgres
          GRANT ALL ON TABLES TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES FOR ROLE postgres
          GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES FOR ROLE postgres
          GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
          GRANT ALL ON TABLES TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
          GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
          GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA auth
          GRANT ALL ON TABLES TO anon;
        ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA auth
          GRANT ALL ON TABLES TO anon;
        ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
          GRANT ALL ON TABLES TO anon;
        """,
        db=name,
    )


class RestoreAclFidelityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.cluster = PostgresCluster()
        cls.cluster.start()
        cls.cluster.sql(
            """
            CREATE ROLE anon NOLOGIN;
            CREATE ROLE authenticated NOLOGIN;
            CREATE ROLE service_role NOLOGIN;
            CREATE ROLE supabase_admin NOLOGIN;
            """
        )
        prepare_destination(cls.cluster, "leaky")
        cls.cluster.sql(BASELINE_DUMP, db="leaky")
        prepare_destination(cls.cluster, "fixed")
        cls.cluster.file(NEUTRALIZE, db="fixed")
        cls.cluster.sql(BASELINE_DUMP, db="fixed")
        cls.cluster.sql("CREATE DATABASE source")
        cls.cluster.sql(BASELINE_DUMP, db="source")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.cluster.stop()

    def counts(self, db: str) -> dict:
        return json.loads(self.cluster.sql(ACL_COUNTS, db=db))

    def snapshot(self, db: str) -> object:
        return canon(json.loads(self.cluster.sql(SNAPSHOT_SQL, db=db)))

    def test_acldefault_sequence_type_is_lowercase_s(self):
        owner = self.cluster.sql("SELECT oid FROM pg_roles WHERE rolname='postgres'")
        seq_default = self.cluster.sql(f"SELECT acldefault('s', '{owner}'::oid)::text")
        server_default = self.cluster.sql(f"SELECT acldefault('S', '{owner}'::oid)::text")
        self.assertNotEqual(seq_default, server_default)
        self.assertIn("acldefault('s'", POST_RESTORE.read_text())
        self.assertNotIn("acldefault('S'", POST_RESTORE.read_text())
        self.assertIn("acldefault('s'", Path(__file__).read_text())

    def test_dump_acls_do_not_revoke_destination_default_grants(self):
        got = self.counts("leaky")
        self.assertEqual(got["public_execute"], 0)
        self.assertEqual(got["direct_anon_fn"], 2)
        self.assertEqual(got["service_role_fn"], 2)
        self.assertEqual(got["identity_service_role"], 1)
        self.assertEqual(got["null_seq_acl_null"], 0)
        self.assertEqual(got["table_dml"], 1)
        self.assertEqual(got["sequence_privs"], 2)

    def test_neutralize_before_schema_matches_dump_object_acls(self):
        got = self.counts("fixed")
        self.assertEqual(got["public_execute"], 0)
        self.assertEqual(got["direct_anon_fn"], 0)
        self.assertEqual(got["service_role_fn"], 1)
        self.assertEqual(got["identity_service_role"], 0)
        self.assertEqual(got["null_seq_acl_null"], 1)
        self.assertEqual(got["table_dml"], 0)
        self.assertEqual(got["sequence_privs"], 0)

    def test_service_role_exception_is_not_granted(self):
        snap = self.snapshot("fixed")
        self.assertFalse(snap["effective"]["service_role_identity_execute"])
        self.assertTrue(snap["effective"]["service_role_demo_execute"])
        self.assertFalse(snap["effective"]["anon_identity_execute"])
        self.assertFalse(snap["effective"]["anon_demo_execute"])
        demo = next(item for item in snap["objects"] if item["identity"] == "admin_revoke_demo()")
        identity = next(item for item in snap["objects"] if item["identity"] == "admin_identity_id_v1()")
        self.assertEqual(identity["owner"], "postgres")
        self.assertFalse(any(
            entry["grantee"] == "service_role" for entry in identity["entries"]))
        self.assertTrue(any(
            entry["grantee"] == "service_role" and entry["privilege"] == "EXECUTE" and entry["grantable"] is True
            for entry in demo["entries"]))

    def application_defaults(self, snap: dict) -> list:
        return [item for item in snap["defaults"]
                if item["grantor"] == "postgres" and item["schema"] in ("", "public", "admin_private")]

    def nonempty_application_defaults(self, snap: dict) -> list:
        return [item for item in self.application_defaults(snap) if item["entries"]]

    def test_normalized_snapshot_matches_backup_baseline(self):
        source = self.snapshot("source")
        restored = self.snapshot("fixed")
        leaky = self.snapshot("leaky")
        self.assertEqual(source["objects"], restored["objects"])
        self.assertEqual(source["effective"], restored["effective"])
        self.assertNotEqual(source["objects"], leaky["objects"])
        self.assertNotEqual(source["effective"], leaky["effective"])
        null_seq = next(item for item in restored["objects"] if item["identity"] == "null_acl_seq")
        self.assertTrue(null_seq["acl_null"])
        self.assertEqual(null_seq["owner"], "postgres")
        baseline = self.local_default_acl_baseline()
        source_cmp = scorer.compare_default_acls(self.application_defaults(source), baseline)
        self.assertEqual(
            (source_cmp["forbidden"], source_cmp["missing_legitimate"],
             source_cmp["unexpected"], source_cmp["unexpected_empty"]),
            (0, 0, 0, 0),
        )
        public_restored = [
            item for item in self.nonempty_application_defaults(restored) if item["schema"] == "public"
        ]
        restored_grants = scorer.compare_default_acls(public_restored, baseline)
        self.assertEqual(
            (restored_grants["forbidden"], restored_grants["missing_legitimate"], restored_grants["unexpected"]),
            (0, 0, 0),
        )
        restored_all = scorer.compare_default_acls(self.application_defaults(restored), baseline)
        empties = [item for item in self.application_defaults(restored) if not item["entries"]]
        if empties:
            self.assertGreater(restored_all["unexpected_empty"], 0)
        leftover_privs = {
            entry["privilege"]
            for item in self.nonempty_application_defaults(restored) if item["objtype"] == "r"
            for entry in item["entries"] if entry["grantee"] != "postgres"
        }
        self.assertTrue({"REFERENCES", "TRIGGER", "TRUNCATE"}.issubset(leftover_privs))
        self.assertNotIn("SELECT", leftover_privs)
        seq_data_api = [
            entry
            for item in self.nonempty_application_defaults(restored) if item["objtype"] == "S"
            for entry in item["entries"] if entry["grantee"] != "postgres"
        ]
        self.assertEqual(seq_data_api, [])
        owner_privs = {
            (item["objtype"], entry["privilege"])
            for item in self.nonempty_application_defaults(source)
            for entry in item["entries"] if entry["grantee"] == "postgres"
        }
        self.assertIn(("r", "SELECT"), owner_privs)
        self.assertIn(("S", "USAGE"), owner_privs)
        self.assertIn(("f", "EXECUTE"), owner_privs)
        expanded = scorer.compare_default_acls(self.application_defaults(leaky), baseline)
        self.assertGreater(expanded["forbidden"], 0)
        missing_snap = json.loads(json.dumps(self.nonempty_application_defaults(source)))
        for item in missing_snap:
            item["entries"] = [e for e in item["entries"] if e["privilege"] != "TRUNCATE"]
        missing = scorer.compare_default_acls(missing_snap, baseline)
        self.assertGreater(missing["missing_legitimate"], 0)
        unexpected_snap = json.loads(json.dumps(self.nonempty_application_defaults(source)))
        for item in unexpected_snap:
            for entry in item["entries"]:
                if entry["privilege"] == "TRUNCATE" and entry["grantee"] != "postgres":
                    entry["grantable"] = True
        unexpected = scorer.compare_default_acls(unexpected_snap, baseline)
        self.assertGreater(unexpected["unexpected"], 0)
        self.assertGreater(unexpected["missing_legitimate"], 0)
        empty_snap = json.loads(json.dumps(self.nonempty_application_defaults(source)))
        empty_snap.append({"grantor": "postgres", "schema": "", "objtype": "r", "entries": []})
        empty = scorer.compare_default_acls(empty_snap, baseline)
        self.assertGreater(empty["unexpected_empty"], 0)
        seq_update = json.loads(json.dumps(self.nonempty_application_defaults(source)))
        seq_update.append({
            "grantor": "postgres", "schema": "public", "objtype": "S",
            "entries": [{"grantor": "postgres", "grantee": "anon", "privilege": "UPDATE", "grantable": False}],
        })
        extra_seq = scorer.compare_default_acls(seq_update, baseline)
        self.assertGreater(extra_seq["unexpected"], 0)
        self.assertEqual(extra_seq["forbidden"], 0)

    def local_default_acl_baseline(self) -> dict:
        baseline = deepcopy(scorer.load_default_acl_baseline())
        maintain = self.cluster.sql(
            """
            SELECT EXISTS (
              SELECT 1 FROM aclexplode(acldefault('r', (SELECT oid FROM pg_roles WHERE rolname='postgres'))) a
              WHERE a.privilege_type = 'MAINTAIN'
            )
            """
        )
        if maintain != "t":
            baseline["required_legitimate"] = [
                entry for entry in baseline["required_legitimate"] if entry["privilege"] != "MAINTAIN"
            ]
        return baseline

    def test_managed_role_and_schema_defaults_are_untouched(self):
        rows = json.loads(self.cluster.sql(
            """
            SELECT coalesce(json_agg(json_build_object(
              'grantor', grantor.rolname,
              'schema', ns.nspname,
              'has_anon', EXISTS (
                SELECT 1 FROM aclexplode(d.defaclacl) a
                JOIN pg_roles g ON g.oid = a.grantee
                WHERE g.rolname = 'anon'
              )
            )), '[]'::json)
            FROM pg_default_acl d
            JOIN pg_roles grantor ON grantor.oid = d.defaclrole
            JOIN pg_namespace ns ON ns.oid = d.defaclnamespace
            WHERE d.defaclobjtype = 'r'
              AND (
                (grantor.rolname = 'supabase_admin' AND ns.nspname IN ('auth', 'public'))
                OR (grantor.rolname = 'postgres' AND ns.nspname = 'auth')
              )
            """,
            db="fixed",
        ))
        expected = {
            ("supabase_admin", "auth"),
            ("supabase_admin", "public"),
            ("postgres", "auth"),
        }
        got = {(row["grantor"], row["schema"]) for row in rows}
        self.assertEqual(got, expected)
        self.assertTrue(all(row["has_anon"] for row in rows))
        sql = NEUTRALIZE.read_text()
        self.assertIn("grantor.rolname = 'postgres'", sql)
        self.assertIn("'public', 'admin_private'", sql)
        self.assertNotIn("grantor.rolname = 'supabase_admin'", sql)
        self.assertNotIn("FOR ROLE supabase_admin", sql)
        self.assertNotIn("grantee.oid = d.defaclrole", sql)
        self.assertNotIn("REVOKE ALL ON TABLES FROM postgres", sql)
        self.assertNotIn("REVOKE ALL ON SEQUENCES FROM postgres", sql)
        self.assertNotIn("REVOKE ALL ON FUNCTIONS FROM postgres", sql)

    def test_owner_default_privileges_preserved_after_neutralize(self):
        self.cluster.sql("CREATE TABLE public.owner_probe (id int)", db="fixed")
        self.cluster.sql("CREATE SEQUENCE public.owner_seq", db="fixed")
        self.cluster.sql(
            "CREATE FUNCTION public.owner_fn() RETURNS int LANGUAGE sql AS $$ SELECT 1; $$",
            db="fixed",
        )
        self.addCleanup(lambda: self.cluster.sql(
            "DROP TABLE IF EXISTS public.owner_probe; DROP SEQUENCE IF EXISTS public.owner_seq; DROP FUNCTION IF EXISTS public.owner_fn()",
            db="fixed",
        ))
        for priv in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"):
            self.assertEqual(
                self.cluster.sql(f"SELECT has_table_privilege('postgres', 'public.owner_probe', '{priv}')", db="fixed"),
                "t",
            )
        self.assertEqual(
            self.cluster.sql("SELECT has_table_privilege('anon', 'public.owner_probe', 'SELECT')", db="fixed"),
            "f",
        )
        self.assertEqual(
            self.cluster.sql("SELECT has_table_privilege('anon', 'public.owner_probe', 'TRUNCATE')", db="fixed"),
            "t",
        )
        for priv in ("USAGE", "SELECT", "UPDATE"):
            self.assertEqual(
                self.cluster.sql(f"SELECT has_sequence_privilege('postgres', 'public.owner_seq', '{priv}')", db="fixed"),
                "t",
            )
            self.assertEqual(
                self.cluster.sql(f"SELECT has_sequence_privilege('anon', 'public.owner_seq', '{priv}')", db="fixed"),
                "f",
            )
        self.assertEqual(
            self.cluster.sql("SELECT has_function_privilege('postgres', 'public.owner_fn()', 'EXECUTE')", db="fixed"),
            "t",
        )
        self.assertEqual(
            self.cluster.sql("SELECT has_function_privilege('anon', 'public.owner_fn()', 'EXECUTE')", db="fixed"),
            "f",
        )

    def test_dump_acl_heuristic_never_claims_backup_fidelity(self):
        owner_only = """
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO postgres;
"""
        seq_update = owner_only + """
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT UPDATE ON SEQUENCES TO anon;
"""
        table_select = owner_only + """
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO anon;
"""
        overlay = (ROOT.parents[1] / "supabase/migrations/20261004223358_data_api_default_privileges_hardening_v1.sql").read_text()
        for sql in (owner_only, seq_update, table_select, BASELINE_DUMP, overlay):
            report = scorer.diagnose_dump_default_acls(sql)
            self.assertTrue(report["diagnostic_only"])
            self.assertFalse(report["claims_backup_fidelity"])
            self.assertIsNot(report.get("consistent"), True)
        restore = RESTORE.read_text()
        self.assertIn('dump-acl "$TMP/schema.sql"', restore)
        self.assertNotIn("PASS: Archive ALTER DEFAULT PRIVILEGES", restore)
        self.assertIn("diagnostic only", restore)

    def test_global_neutralize_preserves_managed_schema_posture(self):
        """Global postgres defaults are additive. Neutralize them for restore
        fidelity, but do not claim every managed schema is unaffected."""
        self.cluster.sql("CREATE TABLE auth.managed_probe (id int)", db="fixed")
        self.cluster.sql(
            "SET SESSION AUTHORIZATION supabase_admin; CREATE TABLE auth.admin_probe (id int); RESET SESSION AUTHORIZATION;",
            db="fixed",
        )
        self.cluster.sql("CREATE TABLE storage.global_probe (id int)", db="fixed")
        self.cluster.sql("CREATE TABLE storage.leaky_probe (id int)", db="leaky")
        self.addCleanup(lambda: self.cluster.sql("DROP TABLE IF EXISTS auth.managed_probe, auth.admin_probe", db="fixed"))
        self.addCleanup(lambda: self.cluster.sql("DROP TABLE IF EXISTS storage.global_probe", db="fixed"))
        self.addCleanup(lambda: self.cluster.sql("DROP TABLE IF EXISTS storage.leaky_probe", db="leaky"))
        self.assertEqual(
            self.cluster.sql("SELECT has_table_privilege('anon', 'auth.managed_probe', 'SELECT')", db="fixed"),
            "t",
        )
        self.assertEqual(
            self.cluster.sql("SELECT has_table_privilege('anon', 'auth.admin_probe', 'SELECT')", db="fixed"),
            "t",
        )
        self.assertEqual(
            self.cluster.sql("SELECT has_table_privilege('anon', 'storage.global_probe', 'SELECT')", db="fixed"),
            "f",
        )
        self.assertEqual(
            self.cluster.sql("SELECT has_table_privilege('anon', 'storage.leaky_probe', 'SELECT')", db="leaky"),
            "t",
        )

    def test_public_rpc_versus_private_invoker_acl_split(self):
        self.cluster.sql("CREATE DATABASE fnacl")
        self.addCleanup(lambda: self.cluster.sql("DROP DATABASE IF EXISTS fnacl"))
        self.cluster.sql(
            """
            CREATE SCHEMA admin_private;
            REVOKE USAGE ON SCHEMA admin_private FROM PUBLIC, anon, authenticated;
            REVOKE USAGE ON SCHEMA public FROM PUBLIC, anon, authenticated;
            GRANT USAGE ON SCHEMA public TO postgres;
            CREATE FUNCTION admin_private.hidden_invoker() RETURNS int
              LANGUAGE sql AS $$ SELECT 1; $$;
            CREATE FUNCTION admin_private.alpha_helper(integer) RETURNS int
              LANGUAGE sql AS $$ SELECT $1; $$;
            CREATE FUNCTION public.exposed_invoker() RETURNS int
              LANGUAGE sql AS $$ SELECT 1; $$;
            CREATE FUNCTION admin_private.explicit_public() RETURNS int
              LANGUAGE sql AS $$ SELECT 1; $$;
            REVOKE ALL ON FUNCTION admin_private.explicit_public() FROM PUBLIC;
            GRANT EXECUTE ON FUNCTION admin_private.explicit_public() TO PUBLIC;
            CREATE FUNCTION admin_private.definer_null() RETURNS int
              LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1; $$;
            """,
            db="fnacl",
        )
        counts = json.loads(self.cluster.sql(
            """
            SELECT json_build_object(
              'public_function_public_execute',
              (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
               CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
               WHERE n.nspname='public' AND p.prokind='f' AND a.privilege_type='EXECUTE' AND a.grantee=0
                 AND p.proname IN ('exposed_invoker','admin_identity_id_v1','admin_revoke_demo')),
              'admin_private_explicit_public_execute',
              (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
               CROSS JOIN LATERAL aclexplode(p.proacl) a
               WHERE n.nspname='admin_private' AND p.prokind='f' AND p.proacl IS NOT NULL
                 AND a.privilege_type='EXECUTE' AND a.grantee=0
                 AND p.proname IN ('explicit_public','hidden_invoker','alpha_helper','definer_null')),
              'admin_private_null_acl_non_invoker',
              (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
               WHERE n.nspname='admin_private' AND p.prokind='f' AND p.proacl IS NULL AND p.prosecdef
                 AND p.proname IN ('definer_null','hidden_invoker','alpha_helper')),
              'schema_usage_anon',
              (SELECT CASE WHEN coalesce(has_schema_privilege(to_regrole('anon')::oid,'admin_private','USAGE'),true) THEN 1 ELSE 0 END),
              'effective_unauthorised',
              (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
               WHERE n.nspname='admin_private' AND p.prokind='f'
                 AND p.proname IN ('hidden_invoker','alpha_helper','explicit_public','definer_null')
                 AND ((coalesce(has_schema_privilege(to_regrole('anon')::oid,n.oid,'USAGE'),true)
                       AND coalesce(has_function_privilege(to_regrole('anon')::oid,p.oid,'EXECUTE'),true))
                      OR (coalesce(has_schema_privilege(to_regrole('authenticated')::oid,n.oid,'USAGE'),true)
                          AND coalesce(has_function_privilege(to_regrole('authenticated')::oid,p.oid,'EXECUTE'),true))))
            )
            """,
            db="fnacl",
        ))
        self.assertEqual(counts["public_function_public_execute"], 1)
        self.assertEqual(counts["admin_private_explicit_public_execute"], 1)
        self.assertEqual(counts["admin_private_null_acl_non_invoker"], 1)
        self.assertEqual(counts["schema_usage_anon"], 0)
        self.assertEqual(counts["effective_unauthorised"], 0)
        payload = json.loads(self.cluster.sql(
            """
            WITH private_invokers AS (
              SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS ident
              FROM pg_proc p
              JOIN pg_namespace n ON n.oid = p.pronamespace
              JOIN pg_roles o ON o.oid = p.proowner
              WHERE n.nspname = 'admin_private'
                AND p.prokind = 'f'
                AND p.proacl IS NULL
                AND NOT p.prosecdef
                AND o.rolname = 'postgres'
                AND p.proname IN ('hidden_invoker','alpha_helper')
                AND NOT EXISTS (
                  SELECT 1 FROM pg_depend d
                  WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
                )
            )
            SELECT json_build_object(
              'digest', md5(string_agg(ident, E'\\n' ORDER BY ident)),
              'identities', coalesce(json_agg(ident ORDER BY ident), '[]'::json)
            )
            FROM private_invokers;
            """,
            db="fnacl",
        ))
        self.assertEqual(payload["identities"], ["alpha_helper(integer)", "hidden_invoker()"])
        self.assertEqual(payload["digest"], scorer.private_invoker_digest(payload["identities"]))
        self.cluster.sql("GRANT USAGE ON SCHEMA admin_private TO anon", db="fnacl")
        after = int(self.cluster.sql(
            """
            SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname='admin_private' AND p.prokind='f'
              AND p.proname IN ('hidden_invoker','alpha_helper','explicit_public','definer_null')
              AND coalesce(has_schema_privilege(to_regrole('anon')::oid,n.oid,'USAGE'),true)
              AND coalesce(has_function_privilege(to_regrole('anon')::oid,p.oid,'EXECUTE'),true)
            """,
            db="fnacl",
        ))
        self.assertGreater(after, 0)
        self.cluster.sql(
            """
            CREATE FUNCTION admin_private.ext_probe() RETURNS int LANGUAGE sql AS $$ SELECT 1; $$;
            INSERT INTO pg_depend (classid, objid, objsubid, refclassid, refobjid, refobjsubid, deptype)
            SELECT 'pg_proc'::regclass, p.oid, 0, 'pg_extension'::regclass, e.oid, 0, 'e'
            FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            CROSS JOIN pg_extension e
            WHERE n.nspname = 'admin_private' AND p.proname = 'ext_probe'
            LIMIT 1;
            """,
            db="fnacl",
        )
        extension_count = int(self.cluster.sql(
            """
            SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname='admin_private' AND p.prokind='f'
              AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass
                          AND d.objid=p.oid AND d.deptype='e')
            """,
            db="fnacl",
        ))
        self.assertGreater(extension_count, 0)
        excluded = json.loads(self.cluster.sql(
            """
            WITH private_invokers AS (
              SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS ident
              FROM pg_proc p
              JOIN pg_namespace n ON n.oid = p.pronamespace
              JOIN pg_roles o ON o.oid = p.proowner
              WHERE n.nspname = 'admin_private'
                AND p.prokind = 'f'
                AND p.proacl IS NULL
                AND NOT p.prosecdef
                AND o.rolname = 'postgres'
                AND p.proname IN ('hidden_invoker','alpha_helper','ext_probe')
                AND NOT EXISTS (
                  SELECT 1 FROM pg_depend d
                  WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
                )
            )
            SELECT coalesce(json_agg(ident ORDER BY ident), '[]'::json) FROM private_invokers;
            """,
            db="fnacl",
        ))
        self.assertEqual(excluded, ["alpha_helper(integer)", "hidden_invoker()"])
        self.assertNotIn("ext_probe()", excluded)
        shell = POST_RESTORE.read_text()
        public_execute = shell.split("'public_function_public_execute'")[1].split("'public_function_anon_or_authenticated'")[0]
        self.assertIn("n.nspname='public'", public_execute)
        self.assertNotIn("admin_private", public_execute)
        self.assertIn("admin_private_effective_unauthorised", shell)
        self.assertIn("admin_private_extension_functions", shell)
        self.assertIn("has_schema_privilege", shell)
        self.assertIn("private_invoker.json", shell)

    def test_restore_script_applies_neutralize_before_schema(self):
        text = RESTORE.read_text()
        apply = text[text.find("=== 7."):]
        roles = apply.find("roles-restore.sql")
        neutralize = apply.find("NEUTRALIZE_DEFAULT_ACLS")
        schema = apply.find("schema.sql")
        self.assertGreater(roles, 0)
        self.assertGreater(neutralize, roles)
        self.assertGreater(schema, neutralize)
        self.assertIn("--single-transaction", apply)
        self.assertIn("neutralize-restore-default-acls.sql", text)
        self.assertIn('PINNED_RESTORE_PROJECT_REF="mwslcylayvqjiwdldwos"', text)
        self.assertIn('DELETED_RESTORE_PROJECT_REF="wuruhkqptsrovzjrygkq"', text)
        self.assertNotIn('PINNED_RESTORE_PROJECT_REF="wuruhkqptsrovzjrygkq"', text)


if __name__ == "__main__":
    unittest.main()
