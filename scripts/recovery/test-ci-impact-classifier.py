#!/usr/bin/env python3
"""Regression tests for conservative CI change classification."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = Path(__file__).resolve().parent / "classify-ci-impact.py"
spec = importlib.util.spec_from_file_location("classify_ci_impact", MODULE_PATH)
classify_mod = importlib.util.module_from_spec(spec)
assert spec.loader is not None
sys.modules[spec.name] = classify_mod
spec.loader.exec_module(classify_mod)

ChangedFile = classify_mod.ChangedFile
ClassificationContext = classify_mod.ClassificationContext
ImpactGraph = classify_mod.ImpactGraph
classify = classify_mod.classify
collect_from_git = classify_mod.collect_from_git
build_impact_graph = classify_mod.build_impact_graph
ClassificationError = classify_mod.ClassificationError


def changed(*paths: str, status: str = "M") -> list[ChangedFile]:
    return [ChangedFile(path=path, status=status) for path in paths]


def running(result: dict, *names: str) -> None:
    jobs = result["jobs"]
    for name in names:
        assert jobs[name]["run"] is True, name


def skipped(result: dict, *names: str) -> None:
    jobs = result["jobs"]
    for name in names:
        assert jobs[name]["run"] is False, name


class ClassifierRegression(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.graph = build_impact_graph(ROOT)
        cls.pr = ClassificationContext(event="pull_request", base_ref="develop", ref="refs/heads/feature")

    def classify(self, files: list[ChangedFile], context: ClassificationContext | None = None, graph: ImpactGraph | None = None):
        return classify(files, context or self.pr, self.graph if graph is None else graph)

    def test_telloya_only_change(self) -> None:
        result = self.classify(changed("apps/telloya/app/how-it-works/page.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["telloya"])
        running(result, "security", "change_impact", "telloya", "verify")
        skipped(result, "database", "core", "admin", "customer")

    def test_admin_only_change(self) -> None:
        result = self.classify(changed("apps/admin/app/work/page.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["admin"])
        running(result, "security", "change_impact", "admin", "verify")
        skipped(result, "database", "core", "customer", "telloya")

    def test_customer_only_change(self) -> None:
        result = self.classify(changed("apps/customer/app/page.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["customer"])
        running(result, "security", "change_impact", "customer", "verify")
        skipped(result, "database", "core", "admin", "telloya")

    def test_core_only_change(self) -> None:
        result = self.classify(changed("app/page.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["core"])
        running(result, "security", "change_impact", "core", "verify")
        skipped(result, "database", "admin", "customer", "telloya")

    def test_multiple_applications_changed(self) -> None:
        result = self.classify(
            changed("apps/telloya/app/how-it-works/page.tsx", "apps/customer/app/page.tsx")
        )
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["customer", "telloya"])
        running(result, "security", "change_impact", "customer", "telloya", "verify")
        skipped(result, "database", "core", "admin")

    def test_shared_dependency_changed(self) -> None:
        result = self.classify(changed("lib/countries.ts"))
        self.assertEqual(result["mode"], "full")
        running(result, "security", "change_impact", "database", "core", "admin", "customer", "telloya", "verify")
        self.assertEqual(result["skipped_jobs"], [])

    def test_database_migration_changed(self) -> None:
        result = self.classify(changed("supabase/migrations/20270101180000_example.sql"))
        self.assertEqual(result["mode"], "full")
        running(result, "database", "core", "admin", "customer", "telloya")

    def test_documentation_only_change(self) -> None:
        result = self.classify(changed("README.md"))
        self.assertEqual(result["mode"], "docs_only")
        running(result, "security", "change_impact", "verify")
        skipped(result, "database", "core", "admin", "customer", "telloya")

    def test_documentation_consumed_by_automated_tests(self) -> None:
        result = self.classify(changed("docs/admin/production-cutover-readiness.md"))
        self.assertNotEqual(result["mode"], "docs_only")
        self.assertIn("admin", result["affected_apps"])
        running(result, "admin", "security", "change_impact", "verify")

    def test_workflow_changed(self) -> None:
        result = self.classify(changed(".github/workflows/admin-foundation.yml"))
        self.assertEqual(result["mode"], "full")
        running(result, "database", "core", "admin", "customer", "telloya")

    def test_renamed_file_keeps_application_owner(self) -> None:
        files = [
            ChangedFile(
                path="apps/telloya/app/how-it-works/overview.tsx",
                status="R",
                previous_path="apps/telloya/app/how-it-works/page.tsx",
            )
        ]
        result = self.classify(files)
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["telloya"])
        running(result, "telloya")
        skipped(result, "admin", "customer", "core", "database")

    def test_deleted_file_keeps_application_owner(self) -> None:
        result = self.classify(changed("apps/admin/app/work/page.tsx", status="D"))
        self.assertEqual(result["affected_apps"], ["admin"])
        running(result, "admin")
        skipped(result, "telloya", "customer", "core", "database")

    def test_unknown_file_runs_full_suite(self) -> None:
        result = self.classify(changed("unclassified.bin"))
        self.assertEqual(result["mode"], "full")
        self.assertIn("unknown", result["reason"])
        running(result, "database", "core", "admin", "customer", "telloya")

    def test_failed_change_detection_exits_nonzero(self) -> None:
        with self.assertRaises(ClassificationError):
            collect_from_git("0" * 40, "HEAD", ROOT)
        completed = subprocess.run(
            [
                "python3",
                str(MODULE_PATH),
                "--from-git",
                "--base",
                "0" * 40,
                "--head",
                "HEAD",
                "--event",
                "pull_request",
                "--base-ref",
                "develop",
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(completed.returncode, 2)
        payload = json.loads(completed.stdout)
        self.assertFalse(payload["ok"])

    def test_pr_targeting_main_runs_full_suite(self) -> None:
        result = self.classify(
            changed("apps/telloya/app/how-it-works/page.tsx"),
            ClassificationContext(event="pull_request", base_ref="main", ref="refs/heads/feature"),
        )
        self.assertEqual(result["mode"], "full")
        self.assertIn("main", result["reason"])
        running(result, "database", "core", "admin", "customer", "telloya")

    def test_main_branch_push_runs_full_suite(self) -> None:
        result = self.classify(
            changed("README.md"),
            ClassificationContext(event="push", base_ref="", ref="refs/heads/main"),
        )
        self.assertEqual(result["mode"], "full")
        running(result, "database", "core", "admin", "customer", "telloya")

    def test_manually_requested_full_verification(self) -> None:
        result = self.classify(
            changed("apps/customer/app/page.tsx"),
            ClassificationContext(
                event="workflow_dispatch",
                base_ref="develop",
                ref="refs/heads/feature",
                force_full=True,
            ),
        )
        self.assertEqual(result["mode"], "full")
        running(result, "database", "core", "admin", "customer", "telloya")

    def test_workflow_dispatch_without_diff_is_full(self) -> None:
        result = self.classify(
            changed("apps/telloya/app/how-it-works/page.tsx"),
            ClassificationContext(event="workflow_dispatch", ref="refs/heads/feature"),
        )
        self.assertEqual(result["mode"], "full")

    def test_admin_recovery_contract_includes_customer_dependents(self) -> None:
        result = self.classify(changed("apps/admin/lib/recovery/manifest.ts"))
        self.assertIn("admin", result["affected_apps"])
        self.assertIn("customer", result["affected_apps"])
        running(result, "admin", "customer")

    def test_payment_path_is_full(self) -> None:
        result = self.classify(changed("apps/admin/lib/payments/command.ts"))
        self.assertEqual(result["mode"], "full")

    def test_package_lock_is_full(self) -> None:
        result = self.classify(changed("package-lock.json"))
        self.assertEqual(result["mode"], "full")

    def test_classifier_script_change_is_full(self) -> None:
        result = self.classify(changed("scripts/recovery/classify-ci-impact.py"))
        self.assertEqual(result["mode"], "full")

    def test_markdown_is_not_automatically_documentation_only(self) -> None:
        result = self.classify(changed("docs/telloya/phase-c/catalogue-proposal.md"))
        self.assertNotEqual(result["mode"], "docs_only")
        self.assertIn("admin", result["affected_apps"])

    def test_cli_files_json_round_trip(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "classification.json"
            github_output = Path(temp) / "github-output"
            completed = subprocess.run(
                [
                    "python3",
                    str(MODULE_PATH),
                    "--files-json",
                    json.dumps([{"path": "apps/telloya/app/how-it-works/page.tsx", "status": "M"}]),
                    "--event",
                    "pull_request",
                    "--base-ref",
                    "develop",
                    "--output",
                    str(output),
                    "--github-output",
                    str(github_output),
                ],
                cwd=ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            payload = json.loads(output.read_text())
            self.assertEqual(payload["mode"], "selective")
            text = github_output.read_text()
            self.assertIn("run_telloya=true", text)
            self.assertIn("run_admin=false", text)
            self.assertIn("ok=true", text)


if __name__ == "__main__":
    unittest.main()
