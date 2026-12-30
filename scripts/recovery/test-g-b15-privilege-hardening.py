#!/usr/bin/env python3
"""PostgreSQL 17 regression for Gate B G-B15 table privilege hardening.

Applies the leftover Production default-ACL shape, the new overlay, and
checks effective privileges including inherited grants. Does not contact
hosted databases. Historical restore-acl-default-baseline.json is not
modified.
"""
from __future__ import annotations

import hashlib
import os
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent.parent
MIGRATION = REPO / "supabase/migrations/20261230120000_public_table_privilege_hardening_v1.sql"
OVERLAY_20261004 = REPO / "supabase/migrations/20261004223358_data_api_default_privileges_hardening_v1.sql"
BASELINE = ROOT / "restore-acl-default-baseline.json"
PG17_BIN = Path("/usr/lib/postgresql/17/bin")
PINNED_BASELINE_SHA256 = "36b2f67812d0cd7fc0b9f5bd99d8ce38b40c0ea56417afd15452d8840fe6951f"


def find_pg17(name: str) -> str:
    path = PG17_BIN / name
    if path.exists():
        return str(path)
    raise FileNotFoundError(
        f"PostgreSQL 17 {name} is required at {path}. Install postgresql-17."
    )


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class Postgres17Cluster:
    def __init__(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.datadir = Path(self.temp.name) / "data"
        self.port = free_port()
        self.initdb = find_pg17("initdb")
        self.pg_ctl = find_pg17("pg_ctl")
        self.psql = find_pg17("psql")
        os.environ["PATH"] = str(PG17_BIN) + os.pathsep + os.environ.get("PATH", "")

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
        raise RuntimeError(log.read_text() if log.exists() else "postgres 17 did not start")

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


ROLES = """
CREATE ROLE anon NOINHERIT;
CREATE ROLE authenticated NOINHERIT;
CREATE ROLE service_role BYPASSRLS;
CREATE ROLE supabase_admin;
CREATE ROLE inherited_auth IN ROLE authenticated;
"""

PRELUDE = """
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO PUBLIC, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated, service_role;

CREATE TABLE public.cases (id int PRIMARY KEY, status text);
ALTER TABLE public.cases OWNER TO postgres;
REVOKE ALL ON TABLE public.cases FROM PUBLIC;
GRANT ALL ON TABLE public.cases TO postgres;
GRANT ALL ON TABLE public.cases TO anon, authenticated, service_role;
REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE public.cases FROM anon, authenticated;
GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.cases TO PUBLIC;
"""

EXT_TABLE = """
CREATE TABLE public.g_b15_ext_table (id int PRIMARY KEY);
ALTER TABLE public.g_b15_ext_table OWNER TO postgres;
REVOKE ALL ON TABLE public.g_b15_ext_table FROM PUBLIC;
GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.g_b15_ext_table
  TO anon, authenticated, service_role;
"""

ATTACH_EXT = """
DO $attach$
BEGIN
  BEGIN
    EXECUTE 'ALTER EXTENSION plpgsql ADD TABLE public.g_b15_ext_table';
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO pg_depend (classid, objid, objsubid, refclassid, refobjid, refobjsubid, deptype)
    SELECT 'pg_class'::regclass, 'public.g_b15_ext_table'::regclass, 0,
           'pg_extension'::regclass, e.oid, 0, 'e'
    FROM pg_extension e
    WHERE e.extname = 'plpgsql'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass
          AND d.objid = 'public.g_b15_ext_table'::regclass
          AND d.deptype = 'e'
      );
  END;
END
$attach$;
"""

APPLICATION_TABLE = """
  n.nspname = 'public'
  AND c.relkind IN ('r','p')
  AND o.rolname = 'postgres'
  AND NOT EXISTS (
    SELECT 1 FROM pg_depend d
    WHERE d.classid = 'pg_class'::regclass
      AND d.objid = c.oid
      AND d.deptype = 'e'
  )
"""

DIRECT_LEFTOVERS = f"""
SELECT count(*) FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_roles o ON o.oid = c.relowner
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
LEFT JOIN pg_roles g ON g.oid = a.grantee
WHERE {APPLICATION_TABLE}
  AND a.privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
  AND (a.grantee = 0 OR g.rolname IN ('anon','authenticated','service_role'))
"""

EFFECTIVE_LEFTOVERS = f"""
SELECT count(*) FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_roles o ON o.oid = c.relowner
CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role'),('inherited_auth')) AS r(rolname)
WHERE {APPLICATION_TABLE}
  AND (
    has_table_privilege(r.rolname, c.oid, 'TRUNCATE')
    OR has_table_privilege(r.rolname, c.oid, 'REFERENCES')
    OR has_table_privilege(r.rolname, c.oid, 'TRIGGER')
    OR has_table_privilege(r.rolname, c.oid, 'MAINTAIN')
  )
"""

DEFAULT_LEFTOVERS = """
SELECT count(*) FROM pg_default_acl d
JOIN pg_roles o ON o.oid = d.defaclrole
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
LEFT JOIN pg_roles g ON g.oid = a.grantee
WHERE o.rolname = 'postgres' AND d.defaclobjtype = 'r'
  AND (d.defaclnamespace = 0 OR n.nspname = 'public')
  AND a.privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
  AND (a.grantee = 0 OR g.rolname IN ('anon','authenticated','service_role'))
"""

EXT_LEFTOVERS = """
SELECT count(*) FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
LEFT JOIN pg_roles g ON g.oid = a.grantee
WHERE n.nspname = 'public' AND c.relname = 'g_b15_ext_table'
  AND a.privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
  AND (a.grantee = 0 OR g.rolname IN ('anon','authenticated','service_role'))
"""

SUPABASE_ADMIN_DEFAULTS = """
SELECT count(*) FROM pg_default_acl d
JOIN pg_namespace n ON n.oid = d.defaclnamespace
JOIN pg_roles o ON o.oid = d.defaclrole
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
JOIN pg_roles g ON g.oid = a.grantee
WHERE n.nspname = 'public' AND o.rolname = 'supabase_admin' AND d.defaclobjtype = 'r'
  AND g.rolname IN ('anon','authenticated','service_role')
"""

SERVICE_ROLE_DML = """
SELECT count(*) FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'cases'
  AND has_table_privilege('service_role', c.oid, 'SELECT')
  AND has_table_privilege('service_role', c.oid, 'INSERT')
  AND has_table_privilege('service_role', c.oid, 'UPDATE')
  AND has_table_privilege('service_role', c.oid, 'DELETE')
"""

MEMBERSHIP = """
SELECT count(*) FROM pg_auth_members m
JOIN pg_roles r ON r.oid = m.roleid
JOIN pg_roles u ON u.oid = m.member
WHERE r.rolname = 'leftover_grantor' AND u.rolname = 'authenticated'
"""


class GB15PrivilegeHardening(unittest.TestCase):
    cluster: Postgres17Cluster
    db = "gb15"
    direct_before: str
    effective_before: str
    default_before: str
    ext_before: str
    admin_defaults_before: str
    service_dml_before: str

    @classmethod
    def setUpClass(cls) -> None:
        if not MIGRATION.is_file():
            raise FileNotFoundError(MIGRATION)
        cls.cluster = Postgres17Cluster()
        cls.cluster.start()
        version = int(cls.cluster.sql("SHOW server_version_num"))
        if version < 170000:
            cls.cluster.stop()
            raise unittest.SkipTest(f"PostgreSQL 17 required, got {version}")
        cls.cluster.sql(ROLES)
        cls.cluster.sql(f"CREATE DATABASE {cls.db}")
        cls.cluster.sql(PRELUDE, db=cls.db)
        cls.cluster.sql(EXT_TABLE, db=cls.db)
        cls.cluster.sql(ATTACH_EXT, db=cls.db)
        cls.direct_before = cls.cluster.sql(DIRECT_LEFTOVERS, db=cls.db)
        cls.effective_before = cls.cluster.sql(EFFECTIVE_LEFTOVERS, db=cls.db)
        cls.default_before = cls.cluster.sql(DEFAULT_LEFTOVERS, db=cls.db)
        cls.ext_before = cls.cluster.sql(EXT_LEFTOVERS, db=cls.db)
        cls.admin_defaults_before = cls.cluster.sql(SUPABASE_ADMIN_DEFAULTS, db=cls.db)
        cls.service_dml_before = cls.cluster.sql(SERVICE_ROLE_DML, db=cls.db)
        cls.cluster.file(MIGRATION, db=cls.db)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.cluster.stop()

    def test_leftovers_exist_before_overlay(self) -> None:
        self.assertGreater(int(self.direct_before), 0)
        self.assertGreater(int(self.effective_before), 0)
        self.assertGreater(int(self.default_before), 0)
        self.assertGreater(int(self.ext_before), 0)
        self.assertEqual(self.service_dml_before, "1")
        self.assertGreater(int(self.admin_defaults_before), 0)

    def test_overlay_revokes_leftovers_and_preserves_service_role_dml(self) -> None:
        self.assertEqual(self.cluster.sql(DIRECT_LEFTOVERS, db=self.db), "0")
        self.assertEqual(self.cluster.sql(EFFECTIVE_LEFTOVERS, db=self.db), "0")
        self.assertEqual(self.cluster.sql(DEFAULT_LEFTOVERS, db=self.db), "0")
        self.assertEqual(self.cluster.sql(SERVICE_ROLE_DML, db=self.db), "1")
        self.assertFalse(self._priv("anon", "cases", "TRUNCATE"))
        self.assertFalse(self._priv("authenticated", "cases", "MAINTAIN"))
        self.assertFalse(self._priv("inherited_auth", "cases", "TRUNCATE"))
        self.assertFalse(self._priv("inherited_auth", "cases", "REFERENCES"))
        self.assertFalse(self._priv("inherited_auth", "cases", "TRIGGER"))
        self.assertFalse(self._priv("inherited_auth", "cases", "MAINTAIN"))
        self.assertTrue(self._priv("service_role", "cases", "SELECT"))
        self.assertFalse(self._priv("service_role", "cases", "TRUNCATE"))

    def test_extension_managed_table_is_out_of_revocation_scope(self) -> None:
        self.assertGreater(int(self.cluster.sql(EXT_LEFTOVERS, db=self.db)), 0)
        self.assertTrue(self._priv("anon", "g_b15_ext_table", "TRUNCATE"))

    def test_future_postgres_tables_do_not_inherit_leftovers(self) -> None:
        self.cluster.sql(
            "CREATE TABLE public.g_b15_probe (id int PRIMARY KEY); ALTER TABLE public.g_b15_probe OWNER TO postgres;",
            db=self.db,
        )
        for role in ("anon", "authenticated", "service_role", "inherited_auth"):
            for priv in ("TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"):
                self.assertFalse(self._priv(role, "g_b15_probe", priv), f"{role} {priv}")
        self.assertEqual(self.cluster.sql(DEFAULT_LEFTOVERS, db=self.db), "0")

    def test_inherited_data_api_grantor_fails_closed_without_rewriting_membership(self) -> None:
        db = "gb15_inherit"
        self.cluster.sql(f"CREATE DATABASE {db}")
        self.cluster.sql(PRELUDE, db=db)
        self.cluster.sql(
            """
            CREATE ROLE leftover_grantor NOLOGIN;
            GRANT leftover_grantor TO authenticated WITH INHERIT TRUE;
            GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.cases TO leftover_grantor;
            """,
            db=db,
        )
        self.assertEqual(self.cluster.sql(MEMBERSHIP, db=db), "1")
        self.assertGreater(int(self.cluster.sql(EFFECTIVE_LEFTOVERS, db=db)), 0)
        with self.assertRaises(RuntimeError) as caught:
            self.cluster.file(MIGRATION, db=db)
        self.assertIn("g-b15 unresolved leftover", str(caught.exception).lower())
        self.assertEqual(self.cluster.sql(MEMBERSHIP, db=db), "1")
        self.assertEqual(
            self.cluster.sql(
                "SELECT count(*) FROM pg_roles WHERE rolname = 'leftover_grantor'",
                db=db,
            ),
            "1",
        )
        self.assertGreater(int(self.cluster.sql(EFFECTIVE_LEFTOVERS, db=db)), 0)

    def test_supabase_admin_defaults_are_untouched(self) -> None:
        after = self.cluster.sql(SUPABASE_ADMIN_DEFAULTS, db=self.db)
        self.assertEqual(after, self.admin_defaults_before)
        sql = MIGRATION.read_text(encoding="utf-8")
        body = "\n".join(
            line for line in sql.splitlines() if not line.lstrip().startswith("--")
        )
        self.assertNotIn("supabase_admin", body)
        self.assertNotIn("schema auth", body.lower())
        self.assertNotIn("schema storage", body.lower())
        self.assertNotIn("revoke select", body.lower())
        self.assertNotIn("revoke insert", body.lower())
        self.assertNotIn("grant ", body.lower())
        self.assertNotIn("alter role", body.lower())
        self.assertNotIn("drop role", body.lower())
        self.assertNotIn("pg_auth_members", body.lower())

    def test_historical_baseline_file_is_pinned(self) -> None:
        raw = BASELINE.read_bytes()
        text = raw.decode("utf-8")
        self.assertIn("TRUNCATE", text)
        self.assertIn("MAINTAIN", text)
        self.assertEqual(hashlib.sha256(raw).hexdigest(), PINNED_BASELINE_SHA256)
        self.assertTrue(OVERLAY_20261004.is_file())
        overlay = OVERLAY_20261004.read_text(encoding="utf-8")
        self.assertIn("revoke select, insert, update, delete", overlay)
        self.assertNotIn("TRUNCATE", overlay)

    def test_overlay_is_idempotent(self) -> None:
        self.cluster.file(MIGRATION, db=self.db)
        self.assertEqual(self.cluster.sql(DIRECT_LEFTOVERS, db=self.db), "0")
        self.assertEqual(self.cluster.sql(EFFECTIVE_LEFTOVERS, db=self.db), "0")
        self.assertEqual(self.cluster.sql(SERVICE_ROLE_DML, db=self.db), "1")

    def _priv(self, role: str, table: str, privilege: str) -> bool:
        value = self.cluster.sql(
            f"SELECT has_table_privilege('{role}', 'public.{table}', '{privilege}')",
            db=self.db,
        )
        return value == "t"


if __name__ == "__main__":
    unittest.main()
