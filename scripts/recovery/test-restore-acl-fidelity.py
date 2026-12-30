#!/usr/bin/env python3
"""Local PostgreSQL regression for restore ACL fidelity.

Reproduces empty-Supabase default privileges vs pg_dump object ACLs.
Does not contact hosted databases.
"""
from __future__ import annotations

import os
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NEUTRALIZE = ROOT / "neutralize-restore-default-acls.sql"
RESTORE = ROOT / "restore-prod-backup-to-sandbox.sh"

DUMP_SCHEMA = """
CREATE TABLE public.cases (id int PRIMARY KEY, status text);
ALTER TABLE public.cases OWNER TO postgres;
REVOKE ALL ON TABLE public.cases FROM PUBLIC;
GRANT ALL ON TABLE public.cases TO postgres;

CREATE SEQUENCE public.cases_id_seq;
ALTER SEQUENCE public.cases_id_seq OWNER TO postgres;
REVOKE ALL ON SEQUENCE public.cases_id_seq FROM PUBLIC;
GRANT ALL ON SEQUENCE public.cases_id_seq TO postgres;

CREATE FUNCTION public.admin_revoke_demo() RETURNS void
LANGUAGE sql AS $$ SELECT 1; $$;
ALTER FUNCTION public.admin_revoke_demo() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_revoke_demo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_revoke_demo() TO service_role;
"""

ACL_COUNTS = """
SELECT json_build_object(
  'public_execute',
  (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE n.nspname='public' AND p.prokind='f' AND a.privilege_type='EXECUTE' AND a.grantee=0),
  'direct_anon_fn',
  (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND p.prokind='f' AND a.privilege_type='EXECUTE' AND g.rolname='anon'),
  'direct_authenticated_fn',
  (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND p.prokind='f' AND a.privilege_type='EXECUTE' AND g.rolname='authenticated'),
  'service_role_fn',
  (SELECT count(DISTINCT p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND p.prokind='f' AND a.privilege_type='EXECUTE' AND g.rolname='service_role'),
  'table_dml',
  (SELECT count(DISTINCT c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
   JOIN pg_roles g ON g.oid=a.grantee
   WHERE n.nspname='public' AND c.relkind IN ('r','p')
     AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
     AND g.rolname IN ('anon','authenticated')),
  'sequence_privs',
  (SELECT count(DISTINCT c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('S', c.relowner))) a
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
            """
        )

    @classmethod
    def tearDownClass(cls) -> None:
        cls.cluster.stop()

    def counts(self, db: str) -> dict:
        import json
        return json.loads(self.cluster.sql(ACL_COUNTS, db=db))

    def test_dump_acls_do_not_revoke_destination_default_grants(self):
        prepare_destination(self.cluster, "leaky")
        self.cluster.sql(DUMP_SCHEMA, db="leaky")
        got = self.counts("leaky")
        self.assertEqual(got["public_execute"], 0)
        self.assertEqual(got["direct_anon_fn"], 1)
        self.assertEqual(got["direct_authenticated_fn"], 1)
        self.assertEqual(got["service_role_fn"], 1)
        self.assertEqual(got["table_dml"], 1)
        self.assertEqual(got["sequence_privs"], 1)

    def test_neutralize_before_schema_matches_dump_object_acls(self):
        prepare_destination(self.cluster, "fixed")
        self.cluster.file(NEUTRALIZE, db="fixed")
        self.cluster.sql(DUMP_SCHEMA, db="fixed")
        got = self.counts("fixed")
        self.assertEqual(got["public_execute"], 0)
        self.assertEqual(got["direct_anon_fn"], 0)
        self.assertEqual(got["direct_authenticated_fn"], 0)
        self.assertEqual(got["service_role_fn"], 1)
        self.assertEqual(got["table_dml"], 0)
        self.assertEqual(got["sequence_privs"], 0)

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


if __name__ == "__main__":
    unittest.main()
