#!/usr/bin/env python3
"""Synthetic, local-only tests for inventory reconciliation and aggregate scoring."""
import importlib.util
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace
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
            "admin_required_roles_present": 3, "admin_prefixed_rpc_count": 91,
            "admin_identity_id_v1_present": 1, "admin_identity_id_v1_service_role": 0,
            "admin_rpc_service_role_missing": 0,
            "admin_rpc_anon_or_authenticated": 0, "admin_rpc_unexpected_acl_grantee": 0,
            "public_function_public_execute": 0, "public_function_anon_or_authenticated": 0,
            "public_table_anon_or_authenticated_dml": 0,
            "public_table_anon_or_authenticated_non_dml": 0,
            "public_sequence_anon_or_authenticated": 0,
            "postgres_app_default_acl_forbidden": 0,
            "enabled_direct_http_trigger_candidates": 0,
            "admin_private_explicit_public_execute": 0,
            "admin_private_null_acl_non_invoker": 0,
            "admin_private_null_acl_non_postgres": 0,
            "admin_private_effective_unauthorised": 0,
            "admin_private_schema_usage_anon": 0,
            "admin_private_schema_usage_authenticated": 0,
            "admin_private_extension_functions": 0,
        }
        self.private_identities = ["helper(integer)", "other(text)"]
        self.private_digest = scorer.private_invoker_digest(self.private_identities)
        self._invoker_patch = patch.object(
            scorer, "load_private_invoker_baseline",
            return_value={
                "policy": scorer.LIVE_POLICY,
                "digest": self.private_digest,
                "schema": "admin_private",
                "owner": "postgres",
                "prosecdef": False,
                "proacl": None,
                "extension": False,
                "not_a_count_whitelist": True,
            },
        )
        self._invoker_patch.start()
        self.addCleanup(self._invoker_patch.stop)
        self.write()

    def write(self, refs="", keys=None, cron=0, net=0, defaults=None, private_invoker=None):
        (self.root / "db.json").write_text(json.dumps(self.aggregates))
        if defaults is None:
            defaults = scorer.defaults_snapshot_from_baseline(scorer.load_default_acl_baseline())
        (self.root / "defaults.json").write_text(json.dumps(defaults))
        if private_invoker is None:
            private_invoker = {
                "digest": self.private_digest,
                "identities": self.private_identities,
            }
        (self.root / "private_invoker.json").write_text(json.dumps(private_invoker))
        (self.root / "refs.csv").write_text(refs)
        (self.root / "objects.json").write_text(json.dumps(
            {"complete": True, "page_count": 1, "keys": [] if keys is None else keys}))
        (self.root / "ledger.json").write_text(json.dumps(
            {"digest": scorer.LEDGER, "row_count": 42,
             "policy": "current_overlay_baseline", "head": scorer.HEAD,
             "migration_aligned": True}))
        (self.root / "cron.txt").write_text(str(cron))
        (self.root / "net.txt").write_text(str(net))

    def result(self):
        return scorer.score(self.root, self.bucket)

    def test_empty_inventory(self):
        r = self.result()
        self.assertEqual(r["database_automatic_checks"], "PASS")
        self.assertEqual(r["private_invoker"]["status"], "PASS")
        self.assertEqual(r["private_invoker"]["digest"], self.private_digest)
        self.assertEqual(r["inventory"]["bytes"], "NOT_APPLICABLE")
        self.assertEqual(r["full_service_rto"], "NOT_VERIFIED")
        self.assertEqual(r["overall"], "REVIEW_REQUIRED")
        leftovers = r["production_security_residuals"]["public_table_default_leftovers"]
        self.assertEqual(leftovers["privileges"], ["TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"])
        self.assertEqual(leftovers["grantees"], ["anon", "authenticated", "service_role"])
        self.assertEqual(r["production_security_residuals"]["finding"], "G-B15")
        self.assertEqual(r["production_security_residuals"]["status"], "OUTSTANDING")
        existing = r["production_security_residuals"]["public_table_existing_non_dml"]
        self.assertEqual(existing["count"], 0)
        self.assertIs(existing["zero_required"], False)
        self.assertEqual(existing["privileges"], ["TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"])
        self.assertEqual(r["external_inhibition_and_rpc_scope"], "REVIEW_REQUIRED")
        review = r["external_inhibition_and_rpc_review"]
        self.assertEqual(review["status"], "REVIEW_REQUIRED")
        self.assertEqual(review["non_admin_public_rpc_grants"], "PASS")
        self.assertEqual(review["non_admin_public_rpc_inventory"], "ISSUE_672_FIVE_GROUP_MATCH")
        self.assertEqual(review["recovery_dashboard_auth_edge"], "DISABLED_OR_ABSENT")
        self.assertEqual(review["vercel_develop_preview_supabase"], "CANONICAL_DEV_ONLY")
        self.assertEqual(review["vercel_production_and_generic_preview"], "NOT_INDEPENDENTLY_VERIFIED")
        self.assertIs(review["dev_mcp_lists_recovery"], False)
        self.assertEqual(review["stripe_retell_resend_recovery_bindings"], "REVIEW_REQUIRED")
        self.assertEqual(review["cleanup"], "NOT_APPROVED")
        self.assertEqual(r["production_security_residuals"]["non_admin_public_rpc_grants"], "PASS")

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
        for key in ("admin_identity_id_v1_service_role","admin_rpc_service_role_missing","admin_rpc_anon_or_authenticated","admin_rpc_unexpected_acl_grantee","public_function_public_execute","public_function_anon_or_authenticated","public_table_anon_or_authenticated_dml","public_sequence_anon_or_authenticated","postgres_app_default_acl_forbidden","enabled_direct_http_trigger_candidates","admin_private_explicit_public_execute","admin_private_null_acl_non_invoker","admin_private_null_acl_non_postgres","admin_private_effective_unauthorised","admin_private_schema_usage_anon","admin_private_schema_usage_authenticated","admin_private_extension_functions"):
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

    def test_missing_required_role_fails_closed(self):
        # Simulate missing service_role even if legacy NULL predicates reported
        # all violation counts as zero.
        self.aggregates["admin_required_roles_present"] = 2
        self.write()
        self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")

    def test_identity_exception_is_required_and_must_not_gain_service_role(self):
        r = self.result()
        self.assertEqual(r["database_automatic_checks"], "PASS")
        self.assertEqual(self.aggregates["admin_prefixed_rpc_count"], 91)
        self.assertEqual(self.aggregates["admin_rpc_service_role_missing"], 0)
        self.aggregates["admin_identity_id_v1_present"] = 0
        self.write()
        self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")
        self.aggregates["admin_identity_id_v1_present"] = 1
        self.aggregates["admin_identity_id_v1_service_role"] = 1
        self.write()
        self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")
        shell = Path(__file__).with_name("step-22b-post-restore.sh").read_text()
        self.assertIn("admin_identity_id_v1", shell)
        self.assertIn("acldefault('s'", shell)
        self.assertNotIn("acldefault('S'", shell)

    def test_default_acl_baseline_detects_missing_and_expanded_grants(self):
        baseline = scorer.load_default_acl_baseline()
        matching = scorer.defaults_snapshot_from_baseline(baseline)
        self.assertEqual(len(baseline["required_legitimate"]), 24)
        owner = [e for e in baseline["required_legitimate"] if e["grantee"] == "postgres"]
        leftovers = [e for e in baseline["required_legitimate"] if e["grantee"] != "postgres"]
        self.assertEqual(len(owner), 12)
        self.assertEqual(len(leftovers), 12)
        self.assertTrue(all(e["objtype"] == "r" for e in leftovers))
        self.assertFalse(any(e["objtype"] == "S" and e["grantee"] != "postgres" for e in baseline["required_legitimate"]))
        self.assertEqual(self.result()["default_acl"]["status"], "LIVE_BASELINE_MATCH_ONLY")
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        self.assertEqual(self.result()["default_acl"]["unexpected_empty"], 0)
        expanded = json.loads(json.dumps(matching))
        table_leftover = next(item for item in expanded if item["objtype"] == "r" and item["entries"][0]["grantee"] == "anon")
        table_leftover["entries"].append({
            "grantor": "postgres", "grantee": "anon", "privilege": "SELECT", "grantable": False,
        })
        self.write(defaults=expanded)
        got = self.result()["default_acl"]
        self.assertEqual(got["status"], "REVIEW_REQUIRED")
        self.assertGreater(got["forbidden"], 0)
        missing = json.loads(json.dumps(matching))
        for item in missing:
            item["entries"] = [e for e in item["entries"] if e["privilege"] != "TRUNCATE"]
        self.write(defaults=missing)
        got = self.result()["default_acl"]
        self.assertEqual(got["status"], "REVIEW_REQUIRED")
        self.assertGreater(got["missing_legitimate"], 0)
        leftover_privs = {e["privilege"] for item in matching for e in item["entries"]}
        self.assertTrue({"MAINTAIN", "REFERENCES", "TRIGGER", "TRUNCATE", "SELECT", "USAGE", "EXECUTE"}.issubset(leftover_privs))
        unexpected = json.loads(json.dumps(matching))
        for item in unexpected:
            for entry in item["entries"]:
                if entry["privilege"] == "TRUNCATE" and entry["grantee"] != "postgres":
                    entry["grantable"] = True
        self.write(defaults=unexpected)
        got = self.result()["default_acl"]
        self.assertEqual(got["status"], "REVIEW_REQUIRED")
        self.assertEqual(got["forbidden"], 0)
        self.assertGreater(got["unexpected"], 0)
        self.assertGreater(got["missing_legitimate"], 0)
        empty = json.loads(json.dumps(matching))
        empty.append({"grantor": "postgres", "schema": "", "objtype": "r", "entries": []})
        self.write(defaults=empty)
        got = self.result()["default_acl"]
        self.assertEqual(got["status"], "REVIEW_REQUIRED")
        self.assertGreater(got["unexpected_empty"], 0)
        missing_owner = json.loads(json.dumps(matching))
        missing_owner = [item for item in missing_owner if not (
            item["objtype"] == "f" and item["entries"] and item["entries"][0]["grantee"] == "postgres")]
        self.write(defaults=missing_owner)
        got = self.result()["default_acl"]
        self.assertEqual(got["status"], "REVIEW_REQUIRED")
        self.assertGreater(got["missing_legitimate"], 0)
        seq_update = json.loads(json.dumps(matching))
        seq_update.append({
            "grantor": "postgres", "schema": "public", "objtype": "S",
            "entries": [{"grantor": "postgres", "grantee": "anon", "privilege": "UPDATE", "grantable": False}],
        })
        self.write(defaults=seq_update)
        got = self.result()["default_acl"]
        self.assertEqual(got["status"], "REVIEW_REQUIRED")
        self.assertEqual(got["forbidden"], 0)
        self.assertGreater(got["unexpected"], 0)

    def archive_bindings(self, archive_id="20261230T183912Z", archive_sha=None):
        return {
            "archive_id": archive_id,
            "archive_sha256": archive_sha or ("a" * 64),
            "recovery_ref": scorer.RECOVERY_REF,
            "ledger_digest": scorer.LEDGER,
            "source_commit": scorer.REVIEWED_RESTORE_SOURCE,
        }

    def complete_review(self, selected):
        return {
            **selected,
            "policy": scorer.LIVE_POLICY,
            "acl_effect_reviewed": True,
            "matches_live_baseline": True,
            "private_invoker_digest": scorer.PRIVATE_INVOKER_DIGEST,
            "review_mode": "verified_archive",
            "archive_bytes_verified": True,
            "archive_bytes_sha256": selected["archive_sha256"],
            "diagnostic_only": False,
            "schema_sql_sha256": "c" * 64,
            "extracted_members": ["history_schema.sql", "roles.sql", "schema.sql"],
        }

    def test_backup_bound_fidelity_requires_reviewed_archive_evidence(self):
        selected = self.archive_bindings()
        review = self.complete_review(selected)
        r = self.result()
        self.assertEqual(r["default_acl"]["status"], "LIVE_BASELINE_MATCH_ONLY")
        self.assertEqual(r["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps(review))
        matched = self.result()["default_acl"]
        self.assertEqual(matched["status"], "LIVE_BASELINE_MATCH_ONLY")
        self.assertEqual(matched["backup_bound_fidelity"], "PASS")
        (self.root / "archive_review.json").write_text(json.dumps({**review, "archive_id": "19990101T000000Z"}))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({**review, "archive_sha256": "b" * 64}))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({**review, "acl_effect_reviewed": False}))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({**review, "matches_live_baseline": False}))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        boolean_only = {
            **selected,
            "policy": scorer.LIVE_POLICY,
            "acl_effect_reviewed": True,
            "matches_live_baseline": True,
            "private_invoker_digest": scorer.PRIVATE_INVOKER_DIGEST,
        }
        (self.root / "archive_review.json").write_text(json.dumps(boolean_only))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({
            **review, "review_mode": "unbound_fixture", "diagnostic_only": True,
            "archive_bytes_verified": False,
        }))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({
            **review, "archive_bytes_sha256": "d" * 64,
        }))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({
            **review, "extracted_members": ["schema.sql"],
        }))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps(review))
        (self.root / "selected_archive.json").unlink()
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(review))
        missing = json.loads(json.dumps(scorer.defaults_snapshot_from_baseline(scorer.load_default_acl_baseline())))
        for item in missing:
            item["entries"] = [e for e in item["entries"] if e["privilege"] != "TRUNCATE"]
        self.write(defaults=missing)
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(review))
        mismatched = self.result()["default_acl"]
        self.assertEqual(mismatched["status"], "REVIEW_REQUIRED")
        self.assertEqual(mismatched["backup_bound_fidelity"], "REVIEW_REQUIRED")

    def test_missing_defaults_snapshot_fails_closed(self):
        (self.root / "defaults.json").unlink()
        with self.assertRaises(OSError):
            self.result()

    def test_post_restore_sql_counts_direct_object_acls(self):
        shell = Path(__file__).with_name("step-22b-post-restore.sh").read_text()
        for key in (
            "public_function_public_execute",
            "public_function_anon_or_authenticated",
            "admin_private_explicit_public_execute",
            "admin_private_effective_unauthorised",
            "public_table_anon_or_authenticated_dml",
            "public_table_anon_or_authenticated_non_dml",
            "public_sequence_anon_or_authenticated",
            "postgres_app_default_acl_forbidden",
        ):
            self.assertIn(key, shell)
        public_execute = shell.split("'public_function_public_execute'")[1].split("'public_function_anon_or_authenticated'")[0]
        self.assertIn("n.nspname='public'", public_execute)
        self.assertNotIn("admin_private", public_execute)
        self.assertIn("private_invoker.json", shell)
        self.assertIn("md5(string_agg(ident, E'\\n' ORDER BY ident))", shell)
        self.assertNotIn("required_count", shell)
        self.assertNotIn("whitelisted_count", shell)
        self.assertNotIn("postgres_app_default_acl_data_api", shell)
        self.assertIn("defaults.json", shell)
        self.assertIn("SELECT','INSERT','UPDATE','DELETE'", shell)
        non_dml = shell.split("'public_table_anon_or_authenticated_non_dml'")[1].split("'public_sequence_anon_or_authenticated'")[0]
        self.assertIn("'TRUNCATE'", non_dml)
        self.assertIn("'REFERENCES'", non_dml)
        self.assertIn("'TRIGGER'", non_dml)
        self.assertIn("'MAINTAIN'", non_dml)
        self.assertNotIn("'TRUNCATE'", shell.split("postgres_app_default_acl_forbidden")[1].split("enabled_direct_http")[0])
        self.assertGreater(shell.count("aclexplode"), 3)
        self.assertNotIn("defaclacl <> '{}'", shell)
        self.assertIn("selected_archive.json", shell)
        self.assertIn("archive_review.json", shell)
        self.assertIn("STEP22B_ARCHIVE_REVIEW_FILE", shell)
        self.assertIn("admin_private_extension_functions", shell)
        self.assertIn("STEP22B_APPROVED_SOURCE_COMMIT", shell)
        operator = Path(__file__).with_name("step-22b-operator.sh").read_text()
        self.assertNotIn("acl_effect_reviewed == true", operator)
        self.assertNotIn("STEP22B_ARCHIVE_REVIEW_FILE=", operator)
        self.assertIn("REF=mwslcylayvqjiwdldwos", shell)
        self.assertNotIn("REF=wuruhkqptsrovzjrygkq", shell)

    def test_operator_role_guard_stops_on_false_or_missing_result(self):
        shell = Path(__file__).with_name("step-22b-post-restore.sh").read_text()
        guards = [line for line in shell.splitlines() if '|| stop "required Admin RPC roles missing"' in line]
        self.assertEqual(len(guards), 1)
        for role in ("service_role", "anon", "authenticated"):
            self.assertIn(f"to_regrole('{role}') IS NOT NULL", guards[0])
        for value, rc in (("f", 2), ("", 2), ("t", 0)):
            with self.subTest(value=value):
                result = subprocess.run(
                    ["bash", "-c", 'db() { printf "%s" "$MOCK_ROLE_RESULT"; }; stop() { exit 2; }; ' + guards[0]],
                    env={"MOCK_ROLE_RESULT": value}, capture_output=True, text=True)
                self.assertEqual(result.returncode, rc)

    def test_unverified_ledger_cannot_report_pass(self):
        (self.root / "ledger.json").write_text(json.dumps({"policy": "rejected"}))
        with self.assertRaises(ValueError):
            self.result()

    def test_missing_ledger_cannot_report_pass(self):
        (self.root / "ledger.json").unlink()
        with self.assertRaises(OSError):
            self.result()

    def test_incomplete_inventory_cannot_report_pass(self):
        (self.root / "objects.json").write_text(json.dumps(
            {"complete": False, "page_count": 1, "keys": []}))
        with self.assertRaises(ValueError):
            self.result()

    def test_unknown_aggregate_field(self):
        self.aggregates["unexpected"] = "sensitive"
        self.write()
        with self.assertRaises(ValueError):
            self.result()

    def test_private_invoker_digest_mismatch_fails(self):
        identities = ["zzz_other()"]
        self.write(private_invoker={
            "digest": scorer.private_invoker_digest(identities),
            "identities": identities,
        })
        self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")
        self.assertEqual(self.result()["private_invoker"]["status"], "REVIEW_REQUIRED")

    def test_count_of_155_with_wrong_identities_is_not_a_pass(self):
        self._invoker_patch.stop()
        try:
            identities = [f"fn_{i:03d}()" for i in range(155)]
            self.write(private_invoker={
                "digest": scorer.private_invoker_digest(identities),
                "identities": identities,
            })
            r = self.result()
            self.assertEqual(len(identities), 155)
            self.assertNotEqual(scorer.private_invoker_digest(identities), scorer.PRIVATE_INVOKER_DIGEST)
            self.assertEqual(r["database_automatic_checks"], "REVIEW_REQUIRED")
            self.assertEqual(r["private_invoker"]["status"], "REVIEW_REQUIRED")
        finally:
            self._invoker_patch.start()

    def test_tampered_private_invoker_digest_fails_closed(self):
        with self.assertRaises(ValueError):
            self.write(private_invoker={
                "digest": "0" * 32,
                "identities": self.private_identities,
            })
            self.result()

    def test_unsorted_or_duplicate_identities_fail_closed(self):
        with self.assertRaises(ValueError):
            scorer.private_invoker_digest(["other(text)", "helper(integer)"])
        with self.assertRaises(ValueError):
            scorer.private_invoker_digest(["helper(integer)", "helper(integer)"])
        with self.assertRaises(ValueError):
            scorer.private_invoker_digest([])

    def test_committed_private_invoker_baseline_is_digest_not_count(self):
        self._invoker_patch.stop()
        try:
            baseline = scorer.load_private_invoker_baseline()
            self.assertEqual(baseline["digest"], "177e7b3dde0d79a26d3d7382c59ff6cd")
            self.assertTrue(baseline["not_a_count_whitelist"])
            self.assertNotIn("required_count", baseline)
            self.assertNotIn("whitelisted_count", baseline)
            self.assertEqual(baseline["schema"], "admin_private")
            self.assertIs(baseline["prosecdef"], False)
            self.assertIsNone(baseline["proacl"])
        finally:
            self._invoker_patch.start()

    def test_committed_archive_review_is_not_backup_bound_pass(self):
        review = json.loads(Path(__file__).with_name("restore-acl-archive-review.json").read_text())
        self.assertEqual(review["archive_id"], "20261230T183912Z")
        self.assertEqual(
            review["archive_sha256"],
            "f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1",
        )
        self.assertIs(review["acl_effect_reviewed"], False)
        self.assertIs(review["matches_live_baseline"], False)
        self.assertEqual(review["status"], "REVIEW_REQUIRED")
        self.assertEqual(review["policy"], scorer.LIVE_POLICY)
        self.assertEqual(review["private_invoker_digest"], scorer.PRIVATE_INVOKER_DIGEST)
        self.assertEqual(review["ledger_digest"], scorer.LEDGER)
        self.assertEqual(review["recovery_ref"], scorer.RECOVERY_REF)
        self.assertEqual(review["source_commit"], scorer.REVIEWED_RESTORE_SOURCE)
        selected = {
            "archive_id": review["archive_id"],
            "archive_sha256": review["archive_sha256"],
            "recovery_ref": review["recovery_ref"],
            "ledger_digest": review["ledger_digest"],
            "source_commit": review["source_commit"],
        }
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(review))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")

    def test_backup_bound_requires_digest_source_target_and_ledger(self):
        selected = self.archive_bindings()
        review = self.complete_review(selected)
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        missing_digest = {k: v for k, v in review.items() if k != "private_invoker_digest"}
        (self.root / "archive_review.json").write_text(json.dumps(missing_digest))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({
            **review, "private_invoker_digest": "0" * 32,
        }))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({
            **review, "source_commit": "b" * 40,
        }))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({
            **review, "recovery_ref": "wuruhkqptsrovzjrygkq",
        }))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps({
            **review, "ledger_digest": "0" * 64,
        }))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        (self.root / "archive_review.json").write_text(json.dumps(review))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "PASS")

    def test_backup_bound_fails_closed_on_private_or_security_mismatch(self):
        selected = self.archive_bindings()
        review = self.complete_review(selected)
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(review))
        identities = ["zzz_other()"]
        self.write(private_invoker={
            "digest": scorer.private_invoker_digest(identities),
            "identities": identities,
        })
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(review))
        mismatched = self.result()
        self.assertEqual(mismatched["private_invoker"]["status"], "REVIEW_REQUIRED")
        self.assertEqual(mismatched["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")
        self.write()
        self.aggregates["public_function_public_execute"] = 1
        self.write()
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(review))
        self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")

    def test_extension_member_cannot_bypass_private_invoker_gate(self):
        selected = self.archive_bindings()
        review = self.complete_review(selected)
        self.aggregates["admin_private_extension_functions"] = 1
        self.write()
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(review))
        r = self.result()
        self.assertEqual(r["database_automatic_checks"], "REVIEW_REQUIRED")
        self.assertEqual(r["private_invoker"]["status"], "PASS")
        self.assertEqual(r["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")

    def test_archive_review_stub_never_claims_pass(self):
        stub = scorer.archive_acl_review_stub(
            "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;",
            "20261230T183912Z",
            "f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1",
            scorer.REVIEWED_RESTORE_SOURCE,
        )
        self.assertTrue(stub["diagnostic_only"])
        self.assertFalse(stub["claims_backup_fidelity"])
        self.assertIs(stub["acl_effect_reviewed"], False)
        self.assertIs(stub["matches_live_baseline"], False)
        self.assertEqual(stub["status"], "REVIEW_REQUIRED")
        selected = self.archive_bindings(
            stub["archive_id"], stub["archive_sha256"],
        )
        (self.root / "selected_archive.json").write_text(json.dumps(selected))
        (self.root / "archive_review.json").write_text(json.dumps(stub))
        self.assertEqual(self.result()["default_acl"]["backup_bound_fidelity"], "REVIEW_REQUIRED")

    def test_existing_table_non_dml_is_scored_not_zero_required(self):
        self.aggregates["public_table_anon_or_authenticated_non_dml"] = 12
        self.write()
        r = self.result()
        self.assertEqual(r["database_automatic_checks"], "PASS")
        existing = r["production_security_residuals"]["public_table_existing_non_dml"]
        self.assertEqual(existing["count"], 12)
        self.assertIs(existing["zero_required"], False)
        self.assertEqual(existing["status"], "LIVE_SCORED")
        self.assertEqual(r["production_security_residuals"]["finding"], "G-B15")
        self.assertEqual(r["external_inhibition_and_rpc_review"]["non_admin_public_rpc_grants"], "PASS")

    def test_public_rpc_public_execute_still_fail_closed(self):
        self.aggregates["public_function_public_execute"] = 1
        self.write()
        r = self.result()
        self.assertEqual(r["database_automatic_checks"], "REVIEW_REQUIRED")
        self.assertEqual(r["external_inhibition_and_rpc_review"]["non_admin_public_rpc_grants"], "REVIEW_REQUIRED")
        self.assertEqual(r["production_security_residuals"]["non_admin_public_rpc_grants"], "REVIEW_REQUIRED")
        self.aggregates["public_function_public_execute"] = 0
        self.aggregates["admin_private_effective_unauthorised"] = 1
        self.write()
        self.assertEqual(self.result()["database_automatic_checks"], "REVIEW_REQUIRED")

    def test_missing_private_invoker_snapshot_fails_closed(self):
        (self.root / "private_invoker.json").unlink()
        with self.assertRaises(OSError):
            self.result()


class PaginationTest(unittest.TestCase):
    @staticmethod
    def page(keys, truncated=False, token=None):
        page = {"IsTruncated": truncated, "KeyCount": len(keys),
                "Contents": [{"Key": key} for key in keys]}
        if token is not None:
            page["NextContinuationToken"] = token
        return page

    def test_two_pages_and_exact_service_continuation(self):
        first = self.page([f"cases/key-{i}" for i in range(1000)], True, "opaque-token")
        last = self.page(["cases/key-1000"])
        with patch.object(scorer.subprocess, "run", side_effect=[
            SimpleNamespace(stdout=json.dumps(first)),
            SimpleNamespace(stdout=json.dumps(last)),
        ]) as run:
            result = scorer.list_evidence("synthetic-bucket", "eu-west-2")
        self.assertTrue(result["complete"])
        self.assertEqual(result["page_count"], 2)
        self.assertEqual(len(result["keys"]), 1001)
        self.assertIn("--no-paginate", run.call_args_list[0].args[0])
        self.assertNotIn("--query", run.call_args_list[0].args[0])
        self.assertNotIn("--continuation-token", run.call_args_list[0].args[0])
        self.assertEqual(run.call_args_list[1].args[0][-2:], ["--continuation-token", "opaque-token"])

    def test_empty_final_page(self):
        self.assertEqual(scorer.collect_inventory(lambda _: {"IsTruncated": False, "KeyCount": 0}),
                         {"complete": True, "page_count": 1, "keys": []})
        self.assertEqual(scorer.collect_inventory(lambda _: {"IsTruncated": False, "KeyCount": 0, "Contents": None})["keys"], [])

    def test_truncated_page_without_token(self):
        with self.assertRaises(ValueError):
            scorer.collect_inventory(lambda _: self.page(["cases/a"], True))

    def test_repeated_continuation_token(self):
        pages = iter([self.page(["cases/a"], True, "token"), self.page(["cases/b"], True, "token")])
        with self.assertRaises(ValueError):
            scorer.collect_inventory(lambda _: next(pages))

    def test_missing_truncation_or_wrong_key_count(self):
        for page in ({"KeyCount": 0}, {"IsTruncated": False, "KeyCount": 1, "Contents": []}):
            with self.subTest(page=page):
                with self.assertRaises(ValueError):
                    scorer.collect_inventory(lambda _: page)

    def test_duplicate_keys_between_pages(self):
        pages = iter([self.page(["cases/a"], True, "token"), self.page(["cases/a"])])
        with self.assertRaises(ValueError):
            scorer.collect_inventory(lambda _: next(pages))

    def test_final_page_with_token_invalid(self):
        with self.assertRaises(ValueError):
            scorer.collect_inventory(lambda _: self.page(["cases/a"], False, "token"))

    def test_failed_later_page_not_complete(self):
        pages = iter([self.page(["cases/a"], True, "token")])
        def failed_page(_):
            try:
                return next(pages)
            except StopIteration:
                raise scorer.subprocess.CalledProcessError(1, ["aws"])
        with self.assertRaises(scorer.subprocess.CalledProcessError):
            scorer.collect_inventory(failed_page)


if __name__ == "__main__":
    unittest.main()
