#!/usr/bin/env python3
"""PostgreSQL 17 regression for G-B-09 sequence and private-function hardening.

Applies the leftover sequence ACL shape, the new overlay, and checks
effective privileges including inherited grants. Does not contact hosted
databases. Does not modify restore-acl-default-baseline.json.
"""
from __future__ import annotations

import os
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent.parent
MIGRATION = REPO / "supabase/migrations/20270101180000_sequence_function_privilege_hardening_v1.sql"
PG17_BIN = Path("/usr/lib/postgresql/17/bin")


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
CREATE SCHEMA IF NOT EXISTS admin_private;
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE FUNCTION extensions.gen_random_bytes(n integer) RETURNS bytea
LANGUAGE sql AS 'SELECT substring(decode(replace(gen_random_uuid()::text,''-'',''''),''hex'') FROM 1 FOR n)';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  GRANT UPDATE ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO anon, authenticated, service_role;

CREATE TABLE public.cases (id int PRIMARY KEY, public_ref text);
CREATE TABLE public.enquiries (id int PRIMARY KEY, public_ref text);
CREATE TABLE public.payment_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  note text NOT NULL
);
CREATE TABLE public.guard_check_obligation_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  note text NOT NULL
);
CREATE TABLE public.provider_connection_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  note text NOT NULL
);
CREATE TABLE public.paid_service_agreement_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  note text NOT NULL
);

GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.payment_ledger_id_seq TO anon, authenticated, service_role;
GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.guard_check_obligation_events_id_seq TO anon, authenticated, service_role;
GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.provider_connection_events_id_seq TO anon, authenticated, service_role;
GRANT UPDATE ON SEQUENCE public.paid_service_agreement_events_id_seq TO anon, authenticated, service_role;

CREATE FUNCTION public.set_updated_at() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$ BEGIN RETURN NEW; END; $$;
CREATE FUNCTION public.cases_assign_public_ref() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$ BEGIN RETURN NEW; END; $$;
CREATE FUNCTION public.create_case_intake_v1(uuid, text, text, text, text, text, text, text, text, text, text, text, boolean, boolean, jsonb, text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$ BEGIN END; $$;
CREATE FUNCTION public.create_monitoring_request_v1(uuid, text, text, text, text, text, text, text, integer, boolean, jsonb, text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$ BEGIN END; $$;
CREATE FUNCTION admin_private.enforce_enquiry_ref_immutability() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$ BEGIN RETURN NEW; END; $$;
CREATE FUNCTION admin_private.helper_v1() RETURNS integer
LANGUAGE sql SET search_path = '' AS $$ SELECT 1; $$;
CREATE FUNCTION admin_private.payment_cron_expression_v1() RETURNS text
LANGUAGE sql SET search_path = '' AS $$ SELECT '* * * * *'; $$;
GRANT EXECUTE ON FUNCTION admin_private.payment_cron_expression_v1() TO service_role;
"""

LOW_PRIVILEGE = """
SELECT count(*) FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_roles o ON o.oid = c.relowner
CROSS JOIN (VALUES ('anon'),('authenticated')) AS r(rolname)
WHERE n.nspname IN ('public','admin_private') AND c.relkind = 'S' AND o.rolname = 'postgres'
  AND NOT EXISTS (
    SELECT 1 FROM pg_depend d
    WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
  )
  AND (
    has_sequence_privilege(r.rolname, c.oid, 'USAGE')
    OR has_sequence_privilege(r.rolname, c.oid, 'SELECT')
    OR has_sequence_privilege(r.rolname, c.oid, 'UPDATE')
  )
"""

DEFAULT_LEFTOVERS = """
SELECT count(*) FROM pg_default_acl d
JOIN pg_roles o ON o.oid = d.defaclrole
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
LEFT JOIN pg_roles g ON g.oid = a.grantee
WHERE o.rolname = 'postgres' AND d.defaclobjtype = 'S'
  AND (d.defaclnamespace = 0 OR n.nspname IN ('public','admin_private'))
  AND a.privilege_type IN ('USAGE','SELECT','UPDATE')
  AND (a.grantee = 0 OR g.rolname IN ('anon','authenticated','service_role'))
"""

PRIVATE_PUBLIC_EXECUTE = """
SELECT count(*) FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
LEFT JOIN pg_roles g ON g.oid = a.grantee
WHERE n.nspname = 'admin_private' AND p.prokind = 'f' AND a.privilege_type = 'EXECUTE'
  AND (a.grantee = 0 OR g.rolname IN ('anon','authenticated'))
"""

SEARCH_PATH = """
SELECT count(*) FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE (
    (n.nspname = 'public' AND p.proname IN (
      'set_updated_at','cases_assign_public_ref','generate_case_public_ref',
      'generate_enquiry_public_ref','create_case_intake_v1','create_monitoring_request_v1'
    ))
    OR (n.nspname = 'admin_private' AND p.proname = 'enforce_enquiry_ref_immutability')
  )
  AND NOT coalesce(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']
"""

SERVICE_SEQ = """
SELECT count(*) FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'payment_ledger_id_seq','guard_check_obligation_events_id_seq',
    'provider_connection_events_id_seq','paid_service_agreement_events_id_seq'
  )
  AND has_sequence_privilege('service_role', c.oid, 'UPDATE')
"""

SERVICE_FN = """
SELECT count(*) FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
JOIN pg_roles g ON g.oid = a.grantee
WHERE n.nspname = 'admin_private' AND p.prokind = 'f'
  AND a.privilege_type = 'EXECUTE' AND g.rolname = 'service_role'
"""

SUPABASE_ADMIN_DEFAULTS = """
SELECT count(*) FROM pg_default_acl d
JOIN pg_namespace n ON n.oid = d.defaclnamespace
JOIN pg_roles o ON o.oid = d.defaclrole
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
JOIN pg_roles g ON g.oid = a.grantee
WHERE n.nspname = 'public' AND o.rolname = 'supabase_admin'
  AND d.defaclobjtype = 'S'
  AND g.rolname IN ('anon','authenticated','service_role')
"""

MEMBERSHIP = """
SELECT count(*) FROM pg_auth_members m
JOIN pg_roles r ON r.oid = m.roleid
JOIN pg_roles u ON u.oid = m.member
WHERE r.rolname = 'leftover_grantor' AND u.rolname = 'authenticated'
"""


class SequenceFunctionPrivilegeHardening(unittest.TestCase):
    cluster: Postgres17Cluster
    db = "gb09seq"
    low_before: str
    default_before: str
    public_exec_before: str
    search_before: str
    service_seq_before: str
    service_fn_before: str
    admin_defaults_before: str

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
        cls.low_before = cls.cluster.sql(LOW_PRIVILEGE, db=cls.db)
        cls.default_before = cls.cluster.sql(DEFAULT_LEFTOVERS, db=cls.db)
        cls.public_exec_before = cls.cluster.sql(PRIVATE_PUBLIC_EXECUTE, db=cls.db)
        cls.search_before = cls.cluster.sql(SEARCH_PATH, db=cls.db)
        cls.service_seq_before = cls.cluster.sql(SERVICE_SEQ, db=cls.db)
        cls.service_fn_before = cls.cluster.sql(SERVICE_FN, db=cls.db)
        cls.admin_defaults_before = cls.cluster.sql(SUPABASE_ADMIN_DEFAULTS, db=cls.db)
        cls.cluster.file(MIGRATION, db=cls.db)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.cluster.stop()

    def test_leftovers_exist_before_overlay(self) -> None:
        self.assertGreater(int(self.low_before), 0)
        self.assertGreater(int(self.default_before), 0)
        self.assertGreater(int(self.public_exec_before), 0)
        self.assertGreater(int(self.search_before), 0)
        self.assertEqual(self.service_seq_before, "4")
        self.assertEqual(self.service_fn_before, "1")
        self.assertGreater(int(self.admin_defaults_before), 0)

    def test_overlay_clears_leftovers_and_preserves_service_role(self) -> None:
        self.assertEqual(self.cluster.sql(LOW_PRIVILEGE, db=self.db), "0")
        self.assertEqual(self.cluster.sql(DEFAULT_LEFTOVERS, db=self.db), "0")
        self.assertEqual(self.cluster.sql(PRIVATE_PUBLIC_EXECUTE, db=self.db), "0")
        self.assertEqual(self.cluster.sql(SEARCH_PATH, db=self.db), "0")
        self.assertEqual(self.cluster.sql(SERVICE_SEQ, db=self.db), "4")
        self.assertEqual(self.cluster.sql(SERVICE_FN, db=self.db), "1")
        self.assertFalse(self._seq("anon", "payment_ledger_id_seq", "UPDATE"))
        self.assertFalse(self._seq("authenticated", "paid_service_agreement_events_id_seq", "UPDATE"))
        self.assertFalse(self._seq("inherited_auth", "payment_ledger_id_seq", "USAGE"))
        self.assertTrue(self._seq("service_role", "payment_ledger_id_seq", "UPDATE"))
        self.assertTrue(self._seq("service_role", "paid_service_agreement_events_id_seq", "UPDATE"))

    def test_ordinary_event_inserts_advance_identity_sequences(self) -> None:
        before = int(self.cluster.sql("SELECT coalesce(max(id), 0) FROM public.payment_ledger", db=self.db) or "0")
        self.cluster.sql("INSERT INTO public.payment_ledger(note) VALUES ('ledger')", db=self.db)
        self.cluster.sql("INSERT INTO public.guard_check_obligation_events(note) VALUES ('guard')", db=self.db)
        self.cluster.sql("INSERT INTO public.provider_connection_events(note) VALUES ('provider')", db=self.db)
        self.cluster.sql("INSERT INTO public.paid_service_agreement_events(note) VALUES ('agreement')", db=self.db)
        after = int(self.cluster.sql("SELECT max(id) FROM public.payment_ledger", db=self.db))
        self.assertGreater(after, before)
        ref = self.cluster.sql(
            "SELECT public.generate_case_public_ref('PROFILE_RECOVERY')",
            db=self.db,
        )
        self.assertRegex(ref, r"^PR-\d{2}-[A-Z2-9]{6}$")
        with self.assertRaises(RuntimeError):
            self.cluster.sql("SET ROLE anon; SELECT nextval('public.payment_ledger_id_seq')", db=self.db)

    def test_future_postgres_sequences_do_not_inherit_leftovers(self) -> None:
        self.cluster.sql("CREATE SEQUENCE public.gb09_probe", db=self.db)
        for role in ("anon", "authenticated", "service_role", "inherited_auth"):
            for priv in ("USAGE", "SELECT", "UPDATE"):
                self.assertFalse(self._seq(role, "gb09_probe", priv), f"{role} {priv}")
        self.assertEqual(self.cluster.sql(DEFAULT_LEFTOVERS, db=self.db), "0")

    def test_inherited_data_api_grantor_fails_closed_without_rewriting_membership(self) -> None:
        db = "gb09_inherit"
        self.cluster.sql(f"CREATE DATABASE {db}")
        self.cluster.sql(PRELUDE, db=db)
        self.cluster.sql(
            """
            CREATE ROLE leftover_grantor NOLOGIN;
            GRANT leftover_grantor TO authenticated WITH INHERIT TRUE;
            GRANT UPDATE ON SEQUENCE public.payment_ledger_id_seq TO leftover_grantor;
            """,
            db=db,
        )
        self.assertEqual(self.cluster.sql(MEMBERSHIP, db=db), "1")
        self.assertGreater(int(self.cluster.sql(LOW_PRIVILEGE, db=db)), 0)
        with self.assertRaises(RuntimeError) as caught:
            self.cluster.file(MIGRATION, db=db)
        self.assertIn("g-b09 unresolved low-privilege sequence", str(caught.exception).lower())
        self.assertEqual(self.cluster.sql(MEMBERSHIP, db=db), "1")
        self.assertEqual(
            self.cluster.sql("SELECT count(*) FROM pg_roles WHERE rolname = 'leftover_grantor'", db=db),
            "1",
        )
        self.assertGreater(int(self.cluster.sql(LOW_PRIVILEGE, db=db)), 0)

    def test_supabase_admin_defaults_are_untouched(self) -> None:
        after = self.cluster.sql(SUPABASE_ADMIN_DEFAULTS, db=self.db)
        self.assertEqual(after, self.admin_defaults_before)
        sql = MIGRATION.read_text(encoding="utf-8")
        body = "\n".join(
            line for line in sql.splitlines() if not line.lstrip().startswith("--")
        ).lower()
        self.assertNotIn("supabase_admin", body)
        self.assertNotIn("schema auth", body)
        self.assertNotIn("schema storage", body)
        self.assertNotIn("grant ", body)
        self.assertNotIn("alter role", body)
        self.assertNotIn("drop role", body)
        self.assertNotIn("pg_auth_members", body)
        self.assertNotIn("setval", body)
        self.assertNotIn("restart", body)

    def test_overlay_is_idempotent(self) -> None:
        self.cluster.file(MIGRATION, db=self.db)
        self.assertEqual(self.cluster.sql(LOW_PRIVILEGE, db=self.db), "0")
        self.assertEqual(self.cluster.sql(SERVICE_SEQ, db=self.db), "4")
        self.assertEqual(self.cluster.sql(SERVICE_FN, db=self.db), "1")

    def _seq(self, role: str, sequence: str, privilege: str) -> bool:
        value = self.cluster.sql(
            f"SELECT has_sequence_privilege('{role}', 'public.{sequence}', '{privilege}')",
            db=self.db,
        )
        return value == "t"


if __name__ == "__main__":
    unittest.main()
