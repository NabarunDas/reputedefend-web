#!/usr/bin/env python3
"""Synthetic, local-only tests for inventory reconciliation and aggregate scoring."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("scorer", Path(__file__).with_name("step-22b-score-post-restore.py"))
scorer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scorer)


class ValidationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.bucket = "synthetic-evidence"
        self.aggregates = {
            "public_tables": 102, "public_tables_with_rls": 102,
            "auth_users": 1, "storage_metadata": 0, "migration_records": 42,
            "admin_prefixed_rpc_count": 20, "admin_rpc_service_role_missing": 0,
            "admin_rpc_anon_or_authenticated": 0, "admin_rpc_unexpected_acl_grantee": 0,
            "enabled_direct_http_trigger_candidates": 0,
        }
        self.write()

    def write(self, refs="", keys=None, cron=0, net=0):
        (self.root / "db.json").write_text(json.dumps(self.aggregates))
        (self.root / "refs.csv").write_text(refs)
        (self.root / "objects.json").write_text(json.dumps(keys))
        (self.root / "cron.txt").write_text(str(cron))
        (self.root / "net.txt").write_text(str(net))

    def result(self):
        return scorer.score(self.root, self.bucket)

    def test_empty_inventory(self):
        r = self.result()
        self.assertEqual(r["database_automatic_checks"], "PASS")
        self.assertEqual(r["inventory"]["bytes"], "NOT_APPLICABLE")
        self.assertEqual(r["full_service_rto"], "NOT_VERIFIED")
        self.assertEqual(r["overall"], "REVIEW_REQUIRED")

    def test_matching_nonempty_inventory(self):
        self.write("synthetic-evidence,cases/sample-private-key,t\n", ["cases/sample-private-key"])
        r = self.result()
        self.assertEqual(r["inventory"]["status"], "PASS_REFERENCE_ONLY")
        self.assertEqual(r["inventory"]["bytes"], "NOT_VERIFIED")
        self.assertNotIn("sample-private-key", json.dumps(r))

    def test_missing_and_extra(self):
        self.write("synthetic-evidence,cases/missing,t\n", ["cases/extra"])
        r = self.result()["inventory"]
        self.assertEqual((r["missing_references"],r["unreferenced_live_keys"]), (1,1))
        self.assertEqual(r["status"], "REVIEW_REQUIRED")

    def test_cross_bucket(self):
        self.write("other,cases/key,f\n", [])
        self.assertEqual(self.result()["inventory"]["invalid_bucket_or_prefix_references"], 1)
        self.assertEqual(self.result()["inventory"]["status"], "REVIEW_REQUIRED")

    def test_unexpected_storage_metadata(self):
        self.aggregates["storage_metadata"] = 1
        self.write()
        self.assertEqual(self.result()["inventory"]["status"], "REVIEW_REQUIRED")
        self.assertEqual(self.result()["inventory"]["bytes"], "NOT_VERIFIED")

    def test_security_and_ledger_counts(self):
        for key in ("admin_rpc_service_role_missing","admin_rpc_anon_or_authenticated","admin_rpc_unexpected_acl_grantee","enabled_direct_http_trigger_candidates"):
            with self.subTest(key=key):
                self.aggregates[key] = 1
                self.write()
                self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")
                self.aggregates[key] = 0
        self.aggregates["public_tables_with_rls"] = 101
        self.write()
        self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")

    def test_jobs(self):
        for c,n in ((1,0),(0,1)):
            self.write(cron=c,net=n)
            self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")

    def test_malformed_inventory(self):
        self.write(keys={"unexpected": "shape"})
        with self.assertRaises(ValueError):
            self.result()

    def test_unknown_aggregate_field(self):
        self.aggregates["unexpected"] = "sensitive"
        self.write()
        with self.assertRaises(ValueError):
            self.result()


if __name__ == "__main__":
    unittest.main()
