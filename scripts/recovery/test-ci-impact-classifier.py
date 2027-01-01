#!/usr/bin/env python3
"""Regression tests for conservative CI change classification."""

from __future__ import annotations

import argparse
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
collect_git_contents = classify_mod.collect_git_contents
build_impact_graph = classify_mod.build_impact_graph
build_impact_graph_from_contents = classify_mod.build_impact_graph_from_contents
merge_graphs = classify_mod.merge_graphs
tree_relative_path = classify_mod.tree_relative_path
parse_cat_file_batch = classify_mod.parse_cat_file_batch
load_graph = classify_mod.load_graph
ClassificationError = classify_mod.ClassificationError
normalize_path = classify_mod.normalize_path
write_github_output = classify_mod.write_github_output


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


def write_tree(root: Path, files: dict[str, str]) -> None:
    for rel, content in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")


def init_git_repo(root: Path) -> None:
    subprocess.run(["git", "init", "-b", "main"], cwd=root, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "ci@example.test"], cwd=root, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.name", "CI"], cwd=root, check=True, capture_output=True)
    subprocess.run(["git", "config", "commit.gpgsign", "false"], cwd=root, check=True, capture_output=True)


def git_commit(root: Path, message: str) -> str:
    subprocess.run(["git", "add", "."], cwd=root, check=True, capture_output=True)
    subprocess.run(["git", "commit", "-m", message], cwd=root, check=True, capture_output=True)
    return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()


class ClassifierRegression(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.graph = build_impact_graph(ROOT)
        cls.pr = ClassificationContext(event="pull_request", base_ref="develop", ref="refs/heads/feature")

    def classify(self, files: list[ChangedFile], context: ClassificationContext | None = None, graph: ImpactGraph | None = None):
        return classify(files, context or self.pr, self.graph if graph is None else graph)

    def test_telloya_only_change(self) -> None:
        result = self.classify(changed("apps/telloya/components/footer.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["telloya"])
        running(result, "security", "change_impact", "telloya", "verify")
        skipped(result, "database", "core", "admin", "customer")

    def test_admin_only_change(self) -> None:
        result = self.classify(changed("apps/admin/components/label.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["admin"])
        running(result, "security", "change_impact", "admin", "verify")
        skipped(result, "database", "core", "customer", "telloya")

    def test_customer_only_change(self) -> None:
        result = self.classify(changed("apps/customer/components/customer-footer.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["customer"])
        running(result, "security", "change_impact", "customer", "verify")
        skipped(result, "database", "core", "admin", "telloya")

    def test_core_only_change(self) -> None:
        result = self.classify(changed("components/footer.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["core"])
        running(result, "security", "change_impact", "core", "verify")
        skipped(result, "database", "admin", "customer", "telloya")

    def test_presentational_copy_route_is_telloya_only(self) -> None:
        result = self.classify(changed("apps/telloya/app/how-it-works/page.tsx"))
        self.assertEqual(result["mode"], "selective")
        self.assertEqual(result["affected_apps"], ["telloya"])
        skipped(result, "database", "core", "admin", "customer")

    def test_multiple_applications_changed(self) -> None:
        result = self.classify(
            changed("apps/telloya/components/footer.tsx", "apps/customer/components/customer-footer.tsx")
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
        self.assertEqual(result["mode"], "full")
        self.assertIn("admin", result["affected_apps"])
        running(result, "admin", "security", "change_impact", "verify")

    def test_unproven_markdown_is_full(self) -> None:
        result = self.classify(changed("docs/notes/standalone-note.md"))
        self.assertEqual(result["mode"], "full")

    def test_workflow_changed(self) -> None:
        result = self.classify(changed(".github/workflows/admin-foundation.yml"))
        self.assertEqual(result["mode"], "full")
        running(result, "database", "core", "admin", "customer", "telloya")

    def test_renamed_file_forces_full(self) -> None:
        files = [
            ChangedFile(
                path="apps/telloya/app/how-it-works/overview.tsx",
                status="R",
                previous_path="apps/telloya/app/how-it-works/page.tsx",
            )
        ]
        result = self.classify(files)
        self.assertEqual(result["mode"], "full")
        running(result, "admin", "customer", "core", "database", "telloya")

    def test_deleted_file_forces_full(self) -> None:
        result = self.classify(changed("apps/admin/app/work/page.tsx", status="D"))
        self.assertEqual(result["mode"], "full")
        running(result, "telloya", "customer", "core", "database", "admin")

    def test_unknown_file_runs_full_suite(self) -> None:
        result = self.classify(changed("unclassified.bin"))
        self.assertEqual(result["mode"], "full")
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

    def test_missing_graph_is_full(self) -> None:
        result = classify(changed("apps/admin/app/work/page.tsx"), self.pr, None)
        self.assertEqual(result["mode"], "full")
        self.assertIn("isolation cannot be proved", result["reason"])
        running(result, "admin", "customer", "core", "telloya", "database")

    def test_unreliable_graph_is_full(self) -> None:
        graph = ImpactGraph(unreliable=True, errors=["read failed"])
        result = self.classify(changed("apps/admin/app/work/page.tsx"), graph=graph)
        self.assertEqual(result["mode"], "full")

    def test_provider_path_is_full_without_token_match_in_filename(self) -> None:
        result = self.classify(changed("apps/admin/lib/provider/connection.ts"))
        self.assertEqual(result["mode"], "full")
        running(result, "admin", "customer", "core", "telloya", "database")

    def test_recovery_manifest_is_full_without_graph_consumers(self) -> None:
        empty = ImpactGraph()
        result = self.classify(changed("apps/admin/lib/recovery/manifest.ts"), graph=empty)
        self.assertEqual(result["mode"], "full")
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
        self.assertEqual(result["mode"], "full")

    def test_normalize_path_keeps_dot_github(self) -> None:
        self.assertEqual(normalize_path(".github/workflows/admin-foundation.yml"), ".github/workflows/admin-foundation.yml")
        self.assertEqual(normalize_path("./apps/admin/app/work/page.tsx"), "apps/admin/app/work/page.tsx")
        with self.assertRaises(ValueError):
            normalize_path("apps/admin/app/work/page.tsx\necho pwned")

    def test_newline_quote_and_dollar_paths_are_full_and_safe(self) -> None:
        files = [
            ChangedFile("apps/admin/app/work/page.tsx\n`reboot`; echo \"$HOME\"", "M"),
            ChangedFile("apps/admin/app/work/'quote'.tsx", "M"),
            ChangedFile("apps/admin/app/work/$(touch pwned).tsx", "M"),
        ]
        result = classify(files, self.pr, self.graph)
        self.assertEqual(result["mode"], "full")
        self.assertNotIn("\n", result["reason"])
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "github-output"
            write_github_output(output, result)
            text = output.read_text()
            self.assertNotIn("\n`reboot`", text)
            self.assertNotIn("$(touch pwned)", text.split("classification_json", 1)[0])
            self.assertIn("reason=", text)
            for line in text.splitlines():
                if line.startswith("reason="):
                    self.assertNotIn("\n", line)

    def test_api_route_is_full(self) -> None:
        result = self.classify(changed("apps/admin/app/api/enquiries/route.ts"))
        self.assertEqual(result["mode"], "full")
        running(result, "admin", "customer", "core", "telloya", "database")

    def test_server_actions_file_is_full(self) -> None:
        result = self.classify(changed("apps/customer/app/setup/actions.ts"))
        self.assertEqual(result["mode"], "full")

    def test_login_client_is_full(self) -> None:
        result = self.classify(changed("apps/customer/app/login/login-client.tsx"))
        self.assertEqual(result["mode"], "full")

    def test_offer_accept_form_is_full(self) -> None:
        result = self.classify(changed("apps/customer/app/portal/onboarding/offer/[selector]/accept-form.tsx"))
        self.assertEqual(result["mode"], "full")

    def test_static_asset_is_full(self) -> None:
        result = self.classify(changed("apps/telloya/public/brand/telloya-logo-approved.webp"))
        self.assertEqual(result["mode"], "full")

    def test_app_page_is_not_isolated_from_prefix_alone(self) -> None:
        result = self.classify(changed("apps/admin/app/work/page.tsx"))
        self.assertEqual(result["mode"], "full")
        result = self.classify(changed("apps/customer/app/page.tsx"))
        self.assertEqual(result["mode"], "full")

    def test_tree_relative_path_strips_treeish_prefix(self) -> None:
        sha = "abc123"
        self.assertEqual(tree_relative_path(sha, f"{sha}:apps/admin/components/index.ts"), "apps/admin/components/index.ts")
        self.assertEqual(tree_relative_path(sha, "apps/admin/components/index.ts"), "apps/admin/components/index.ts")

    def test_collect_git_contents_reads_base_only_edge(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            init_git_repo(repo)
            write_tree(
                repo,
                {
                    "apps/admin/components/label.tsx": "export const Label = 'ok'\n",
                    "apps/admin/components/orphan.ts": "export const orphan = 1\n",
                    "apps/admin/components/styles.css": ".label { color: black }\n",
                    "apps/customer/components/consumer.ts": (
                        "import { Label } from '../../admin/components/label'\n"
                        "import '../../admin/components/styles.css'\n"
                        "const required = require('../../admin/components/orphan')\n"
                        "export const used = Label\n"
                    ),
                },
            )
            base = git_commit(repo, "base")
            (repo / "apps/customer/components/consumer.ts").write_text("export const used = 'detached'\n", encoding="utf-8")
            git_commit(repo, "head")
            contents = collect_git_contents(repo, base)
            self.assertGreater(len(contents), 0)
            self.assertIn("apps/admin/components/label.tsx", contents)
            self.assertIn("apps/admin/components/orphan.ts", contents)
            self.assertIn("apps/admin/components/styles.css", contents)
            self.assertIn("apps/customer/components/consumer.ts", contents)
            self.assertTrue(contents["apps/admin/components/label.tsx"].startswith("export const Label"))
            self.assertNotIn("import", contents["apps/admin/components/label.tsx"])
            self.assertNotIn("import", contents["apps/admin/components/orphan.ts"])
            self.assertFalse(any(path.startswith(base) for path in contents))
            self.assertFalse(any(":" in path for path in contents))
            graph = build_impact_graph_from_contents(contents)
            self.assertIn("apps/customer/components/consumer.ts", graph.importer_files("apps/admin/components/label.tsx"))
            self.assertIn("apps/customer/components/consumer.ts", graph.importer_files("apps/admin/components/orphan.ts"))
            self.assertIn("apps/customer/components/consumer.ts", graph.importer_files("apps/admin/components/styles.css"))
            head_graph = build_impact_graph(repo)
            self.assertNotIn("apps/customer/components/consumer.ts", head_graph.importer_files("apps/admin/components/label.tsx"))
            merged = merge_graphs(head_graph, graph)
            result = classify(changed("apps/admin/components/label.tsx"), self.pr, merged)
            running(result, "admin", "customer")
            self.assertIn("customer", result["affected_apps"])

    def test_parse_cat_file_batch_missing_object_fails_closed(self) -> None:
        with self.assertRaises(ClassificationError):
            parse_cat_file_batch(b"aaaaaaaa missing\n", ["apps/admin/components/label.tsx"])

    def test_collect_git_contents_missing_tree_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            init_git_repo(repo)
            write_tree(repo, {"apps/admin/components/label.tsx": "export const Label = 'ok'\n"})
            git_commit(repo, "base")
            with self.assertRaises(ClassificationError):
                collect_git_contents(repo, "d" * 40)

    def test_load_graph_marks_failed_base_collection_unreliable(self) -> None:
        args = argparse.Namespace(skip_graph=False, from_git=True, base="deadbeef" + "0" * 32)
        graph = load_graph(args, ROOT)
        self.assertTrue(graph.unreliable)
        result = classify(changed("apps/admin/components/label.tsx"), self.pr, graph)
        self.assertEqual(result["mode"], "full")

    def test_use_server_presentational_file_is_full(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            write_tree(
                root,
                {"apps/admin/components/save.ts": "'use server'\nexport async function save() { return null }\n"},
            )
            graph = build_impact_graph(root)
            result = classify(changed("apps/admin/components/save.ts"), self.pr, graph)
            self.assertEqual(result["mode"], "full")

    def test_workspace_alias_import_is_full(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            write_tree(
                root,
                {
                    "apps/customer/components/consumer.ts": "import { Label } from '@profilerelaunch/admin'\nexport const used = Label\n",
                    "apps/admin/components/label.tsx": "export const Label = 'ok'\n",
                },
            )
            graph = build_impact_graph(root)
            self.assertTrue(graph.unreliable)
            result = classify(changed("apps/admin/components/label.tsx"), self.pr, graph)
            self.assertEqual(result["mode"], "full")

    def test_transitive_barrel_selects_customer_or_full(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            write_tree(
                root,
                {
                    "apps/admin/components/label.tsx": "export const Label = 'ok'\n",
                    "apps/admin/components/index.ts": "export * from './label'\n",
                    "apps/customer/components/consumer.ts": "import { Label } from '../../admin/components'\nexport const used = Label\n",
                },
            )
            graph = build_impact_graph(root)
            result = classify(changed("apps/admin/components/label.tsx"), self.pr, graph)
            running(result, "admin", "customer")
            self.assertIn(result["mode"], {"selective", "full"})
            if result["mode"] == "selective":
                self.assertEqual(set(result["affected_apps"]), {"admin", "customer"})

    def test_admin_helper_via_barrel_does_not_skip_customer(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            write_tree(
                root,
                {
                    "apps/admin/lib/helper.ts": "export const helper = 1\n",
                    "apps/admin/lib/index.ts": "export * from './helper'\n",
                    "apps/customer/lib/use.ts": "import { helper } from '../../admin/lib'\nexport const value = helper\n",
                },
            )
            graph = build_impact_graph(root)
            result = classify(changed("apps/admin/lib/helper.ts"), self.pr, graph)
            self.assertEqual(result["mode"], "full")
            running(result, "admin", "customer", "core", "telloya", "database")
            skipped_apps = [name for name in ("admin", "customer") if not result["jobs"][name]["run"]]
            self.assertEqual(skipped_apps, [])

    def test_deleted_cross_app_target_is_full(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            write_tree(
                root,
                {
                    "apps/customer/lib/use.ts": "import { helper } from '../../admin/lib/helper'\nexport const value = helper\n",
                },
            )
            graph = build_impact_graph(root)
            result = classify(changed("apps/admin/lib/helper.ts", status="D"), self.pr, graph)
            self.assertEqual(result["mode"], "full")
            running(result, "admin", "customer")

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
            reason_lines = [line for line in text.splitlines() if line.startswith("reason=")]
            self.assertEqual(len(reason_lines), 1)
            self.assertNotIn("`", reason_lines[0])

    def test_cli_skip_graph_is_full(self) -> None:
        completed = subprocess.run(
            [
                "python3",
                str(MODULE_PATH),
                "--files-json",
                json.dumps([{"path": "apps/admin/app/work/page.tsx", "status": "M"}]),
                "--event",
                "pull_request",
                "--base-ref",
                "develop",
                "--skip-graph",
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["mode"], "full")


if __name__ == "__main__":
    unittest.main()
