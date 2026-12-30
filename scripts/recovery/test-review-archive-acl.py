#!/usr/bin/env python3
"""Local tests for archive-bound default-ACL review. No hosted SQL or S3."""
from __future__ import annotations

import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REVIEW_PY = ROOT / "review-archive-acl.py"
OPERATOR = ROOT / "step-22b-operator.sh"
ARCHIVE_SH = ROOT / "step-22b-archive-review.sh"
PIN_ID = "20261230T183912Z"
PIN_SHA = "f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1"
PIN_SOURCE = "012d69ea2222d5d4bd62cb4e1e24cb0a7ba2450d"

spec = importlib.util.spec_from_file_location("review_archive_acl", REVIEW_PY)
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)

MATCHING_DUMP = """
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

OWNER_ONLY = """
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO postgres;
"""


class ArchiveAclReviewTest(unittest.TestCase):
    def test_matching_grant_all_then_revoke_dml_passes(self):
        report = review.review_sql(MATCHING_DUMP)
        self.assertTrue(report["acl_effect_reviewed"])
        self.assertTrue(report["matches_live_baseline"])
        self.assertEqual(report["status"], "PASS")
        self.assertEqual(report["forbidden"], 0)
        self.assertEqual(report["missing_legitimate"], 0)
        self.assertEqual(report["unexpected"], 0)
        self.assertEqual(report["grant_option"], 0)
        self.assertEqual(report["unsupported_statements"], 0)
        self.assertTrue(report["claims_backup_fidelity"])
        leftovers = report["external_inhibition_and_rpc_scope"]["production_default_acl_leftovers"]
        self.assertEqual(leftovers["status"], "OUTSTANDING")
        self.assertEqual(leftovers["privileges"], ["TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"])

    def test_owner_only_missing_leftovers(self):
        report = review.review_sql(OWNER_ONLY)
        self.assertTrue(report["acl_effect_reviewed"])
        self.assertFalse(report["matches_live_baseline"])
        self.assertEqual(report["status"], "REVIEW_REQUIRED")
        self.assertGreater(report["missing_legitimate"], 0)
        self.assertFalse(report["claims_backup_fidelity"])

    def test_grant_all_to_anon_without_revoke_is_forbidden(self):
        sql = OWNER_ONLY + (
            "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
            "GRANT ALL ON TABLES TO anon;\n"
        )
        report = review.review_sql(sql)
        self.assertGreater(report["forbidden"], 0)
        self.assertNotEqual(report["status"], "PASS")

    def test_grant_option_fails_closed(self):
        sql = (
            "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
            "GRANT ALL ON TABLES TO postgres WITH GRANT OPTION;"
        )
        report = review.review_sql(sql)
        self.assertGreater(report["grant_option"], 0)
        self.assertFalse(report["matches_live_baseline"])

    def test_unsupported_types_fail_closed(self):
        sql = (
            "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
            "GRANT USAGE ON TYPES TO PUBLIC;"
        )
        report = review.review_sql(sql)
        self.assertEqual(report["status"], "BLOCKED")
        self.assertFalse(report["acl_effect_reviewed"])
        self.assertEqual(report["unsupported_reason"], "unsupported_object_type")

    def test_revoke_grant_option_for_unsupported(self):
        sql = (
            "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
            "REVOKE GRANT OPTION FOR SELECT ON TABLES FROM anon;"
        )
        report = review.review_sql(sql)
        self.assertEqual(report["status"], "BLOCKED")
        self.assertEqual(report["unsupported_reason"], "grant_option_for")

    def test_cascade_unsupported(self):
        sql = (
            "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
            "REVOKE ALL ON TABLES FROM anon CASCADE;"
        )
        report = review.review_sql(sql)
        self.assertEqual(report["status"], "BLOCKED")
        self.assertEqual(report["unsupported_reason"], "cascade")

    def test_non_postgres_owner_in_public_blocked(self):
        sql = MATCHING_DUMP + (
            "ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public "
            "GRANT SELECT ON TABLES TO anon;"
        )
        report = review.review_sql(sql)
        self.assertEqual(report["status"], "BLOCKED")
        self.assertFalse(report["matches_live_baseline"])
        self.assertGreater(report["unexpected_grantors"], 0)

    def test_managed_schema_defaults_are_ignored(self):
        sql = MATCHING_DUMP + (
            "ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA auth "
            "GRANT ALL ON TABLES TO postgres;"
        )
        report = review.review_sql(sql)
        self.assertEqual(report["status"], "PASS")
        self.assertEqual(report["unexpected_grantors"], 0)

    def test_create_table_does_not_fail_lex(self):
        sql = "CREATE TABLE public.cases (id int PRIMARY KEY);\n" + MATCHING_DUMP
        report = review.review_sql(sql)
        self.assertEqual(report["status"], "PASS")

    def test_comments_are_not_statements(self):
        sql = "-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT ALL ON TABLES TO PUBLIC;\n" + MATCHING_DUMP
        report = review.review_sql(sql)
        self.assertEqual(report["status"], "PASS")

    def test_identity_mismatch_is_blocked(self):
        payload = review.evidence_payload(
            review.review_sql(MATCHING_DUMP),
            review.bind_identity("19990101T000000Z", PIN_SHA, PIN_SOURCE),
        )
        self.assertIsNone(payload["archive_id"])
        self.assertEqual(payload["status"], "BLOCKED")
        self.assertFalse(payload["acl_effect_reviewed"])
        self.assertFalse(payload["claims_backup_fidelity"])

    def test_cli_matching_dump_is_redacted_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "schema.sql"
            path.write_text(MATCHING_DUMP)
            proc = subprocess.run(
                [
                    "python3", str(REVIEW_PY), "--sql", str(path),
                    "--archive-id", PIN_ID, "--archive-sha256", PIN_SHA,
                    "--source-commit", PIN_SOURCE,
                ],
                capture_output=True, text=True, check=False,
            )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        payload = json.loads(proc.stdout)
        encoded = json.dumps(payload)
        self.assertEqual(payload["status"], "PASS")
        self.assertTrue(payload["acl_effect_reviewed"])
        self.assertTrue(payload["matches_live_baseline"])
        self.assertEqual(payload["archive_id"], PIN_ID)
        self.assertEqual(payload["archive_sha256"], PIN_SHA)
        self.assertEqual(payload["source_commit"], PIN_SOURCE)
        self.assertNotIn("GRANT ALL ON TABLES", encoded)
        self.assertNotIn("anon, authenticated", encoded)
        self.assertNotIn("CREATE TABLE", encoded)
        self.assertNotIn("password", encoded.lower())
        self.assertIn("schema_sql_sha256", payload)

    def test_cli_wrong_sha_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "schema.sql"
            path.write_text(MATCHING_DUMP)
            proc = subprocess.run(
                [
                    "python3", str(REVIEW_PY), "--sql", str(path),
                    "--archive-id", PIN_ID, "--archive-sha256", "a" * 64,
                    "--source-commit", PIN_SOURCE,
                ],
                capture_output=True, text=True, check=False,
            )
        self.assertEqual(proc.returncode, 2)
        payload = json.loads(proc.stdout)
        self.assertEqual(payload["status"], "BLOCKED")
        self.assertEqual(payload["unsupported_reason"], "archive_identity_mismatch")
        self.assertNotIn("GRANT ALL", proc.stdout)

    def test_dir_review_hashes_schema_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            (directory / "roles.sql").write_text("GRANT SET ON PARAMETER x TO y;\n")
            (directory / "schema.sql").write_text(MATCHING_DUMP)
            (directory / "history_schema.sql").write_text("-- history\n")
            (directory / "data.sql").write_text("COPY public.cases FROM stdin;\nsecret-row\n\\.\n")
            report = review.review_dir(directory)
        self.assertEqual(report["status"], "PASS")
        self.assertNotIn("secret-row", json.dumps(report))
        self.assertEqual(len(report["ddl_sha256"]["schema.sql"]), 64)

    def test_operator_and_shell_are_read_only_and_pinned(self):
        operator = OPERATOR.read_text()
        shell = ARCHIVE_SH.read_text()
        self.assertIn("preflight|restore|validate|archive-review", operator)
        self.assertIn('bash "$DIR/step-22b-archive-review.sh"', operator)
        self.assertIn("ProfileRelaunchStep22BRecoveryExecution", operator)
        self.assertIn("archive-review", operator)
        self.assertIn('if [[ "$MODE" != "archive-review" ]]; then', operator)
        self.assertIn("PINNED_ARCHIVE_ID=\"20261230T183912Z\"", shell)
        self.assertIn(PIN_SHA, shell)
        self.assertIn(PIN_SOURCE, shell)
        self.assertIn("approved assumed recovery role required", shell)
        self.assertNotIn("psql", shell)
        self.assertNotIn("RESTORE ", shell)
        self.assertNotIn("aws s3 rm", shell)
        self.assertNotIn("aws iam", shell)
        self.assertIn("rm -f -- \"$EXTRACT/data.sql\"", shell)
        self.assertNotIn("cat ", shell)
        syntax = subprocess.run(["bash", "-n", str(OPERATOR)], capture_output=True, text=True)
        self.assertEqual(syntax.returncode, 0, syntax.stderr)
        syntax = subprocess.run(["bash", "-n", str(ARCHIVE_SH)], capture_output=True, text=True)
        self.assertEqual(syntax.returncode, 0, syntax.stderr)

    def test_committed_pin_is_not_auto_pass(self):
        pin = json.loads((ROOT / "restore-acl-archive-review.json").read_text())
        self.assertEqual(pin["archive_id"], PIN_ID)
        self.assertEqual(pin["archive_sha256"], PIN_SHA)
        self.assertEqual(pin["source_commit"], PIN_SOURCE)
        self.assertIs(pin["acl_effect_reviewed"], False)
        self.assertEqual(pin["status"], "REVIEW_REQUIRED")


if __name__ == "__main__":
    unittest.main()
