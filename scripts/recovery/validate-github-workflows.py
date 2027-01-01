#!/usr/bin/env python3
"""Parse GitHub workflow YAML and bash -n every extracted `run` script.

This is the parser gate the backup/restore workflows previously bypassed:
text-presence tests can pass while PyYAML rejects the file.
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import yaml
except ImportError:  # pragma: no cover - CI installs python3-yaml
    print("ERROR: PyYAML is required (python3 -c 'import yaml')", file=sys.stderr)
    raise SystemExit(2)

REPO = Path(__file__).resolve().parents[2]
WORKFLOWS = REPO / ".github" / "workflows"
OIDC_WORKFLOWS = {"prod-db-backup.yml", "prod-db-restore-rehearsal.yml"}
ALLOWED_PERMISSION_KEYS = {"contents", "id-token"}

SHELL_SCRIPTS = [
    REPO / "scripts" / "prod-db-backup-aws.sh",
    REPO / "scripts" / "prod-db-backup-verify-source.sh",
    REPO / "scripts" / "recovery" / "restore-prod-backup-to-sandbox.sh",
    REPO / "scripts" / "recovery" / "step-22b-preflight.sh",
    REPO / "scripts" / "recovery" / "step-22b-operator.sh",
    REPO / "scripts" / "recovery" / "step-22b-post-restore.sh",
    REPO / "scripts" / "recovery" / "step-22b-archive-review.sh",
    REPO / "scripts" / "recovery" / "step-22b-score-post-restore.py",
    REPO / "scripts" / "recovery" / "review-archive-acl.py",
    REPO / "scripts" / "recovery" / "test-step-22b-post-restore.py",
    REPO / "scripts" / "recovery" / "test-restore-acl-fidelity.py",
    REPO / "scripts" / "recovery" / "test-g-b15-privilege-hardening.py",
    REPO / "scripts" / "recovery" / "test-sequence-function-privilege-hardening.py",
    REPO / "scripts" / "recovery" / "test-review-archive-acl.py",
    REPO / "scripts" / "recovery" / "classify-production-ledger.py",
    REPO / "scripts" / "recovery" / "inspect-backup-sql.py",
    REPO / "scripts" / "recovery" / "run-gitleaks.sh",
    REPO / "scripts" / "recovery" / "gitleaks-summarize.py",
    REPO / "scripts" / "recovery" / "gitleaks-verify-archive.py",
    REPO / "scripts" / "recovery" / "test-gitleaks-wrapper.py",
    REPO / "scripts" / "recovery" / "run-semgrep.sh",
    REPO / "scripts" / "recovery" / "semgrep-summarize.py",
    REPO / "scripts" / "recovery" / "test-semgrep-wrapper.py",
    REPO / "scripts" / "recovery" / "ci-install-postgres-postgrest.sh",
    REPO / "scripts" / "recovery" / "classify-ci-impact.py",
    REPO / "scripts" / "recovery" / "verify-ci-aggregate.py",
    REPO / "scripts" / "recovery" / "test-ci-impact-classifier.py",
    REPO / "scripts" / "recovery" / "test-ci-aggregate.py",
]


def bash_n(source: str, label: str) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".sh", delete=False) as handle:
        handle.write(source)
        path = handle.name
    result = subprocess.run(["bash", "-n", path], capture_output=True, text=True)
    Path(path).unlink(missing_ok=True)
    if result.returncode != 0:
        print(f"ERROR: bash -n failed for {label}", file=sys.stderr)
        sys.stderr.write(result.stderr)
        raise SystemExit(result.returncode)


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    raise SystemExit(2)


def inspect_permission_block(label: str, permissions: object, allow_oidc: bool, required: bool) -> None:
    """Reject write-all/read-all, extra keys, contents write, and unauthorized id-token write."""
    if permissions is None:
        if required:
            fail(f"{label} is missing a permissions mapping")
        return
    if isinstance(permissions, str):
        if permissions in {"write-all", "read-all"}:
            fail(f"{label} permission escalation ({permissions})")
        fail(f"{label} has invalid permissions {permissions!r}")
    if not isinstance(permissions, dict):
        fail(f"{label} permissions must be a mapping")
    unexpected = set(permissions) - ALLOWED_PERMISSION_KEYS
    if unexpected:
        fail(f"{label} unexpected permission keys {sorted(unexpected)}")
    contents = permissions.get("contents")
    if required and contents != "read":
        fail(f"{label} contents must be read")
    if contents == "write":
        fail(f"{label} permission escalation (contents: write)")
    token = permissions.get("id-token")
    if token not in (None, "write", "read"):
        fail(f"{label} unexpected id-token value")
    if token == "write" and not allow_oidc:
        fail(f"{label} permission escalation (id-token: write)")
    for key, value in permissions.items():
        if key not in ALLOWED_PERMISSION_KEYS and value == "write":
            fail(f"{label} permission escalation ({key}: write)")


def inspect_workflow_permissions(path: Path, loaded: dict, source: str) -> None:
    """Least-privilege contract at workflow and job level."""
    allow_oidc = path.name in OIDC_WORKFLOWS
    inspect_permission_block(path.name, loaded.get("permissions"), allow_oidc, True)
    if "pull_request_target" in source:
        fail(f"{path.name} must not use pull_request_target")
    jobs = loaded.get("jobs")
    if isinstance(jobs, dict):
        for job_name, job in jobs.items():
            if not isinstance(job, dict):
                continue
            inspect_permission_block(
                f"{path.name} job {job_name}",
                job.get("permissions"),
                allow_oidc,
                False,
            )
    inspect_checkout_credentials(path, loaded)


def inspect_checkout_credentials(path: Path, node: object) -> None:
    if isinstance(node, dict):
        uses = node.get("uses")
        if isinstance(uses, str) and uses.startswith("actions/checkout@"):
            options = node.get("with")
            persist = options.get("persist-credentials") if isinstance(options, dict) else None
            if persist is not False:
                print(
                    f"ERROR: {path.name} checkout must set persist-credentials: false",
                    file=sys.stderr,
                )
                raise SystemExit(2)
        for value in node.values():
            inspect_checkout_credentials(path, value)
    elif isinstance(node, list):
        for value in node:
            inspect_checkout_credentials(path, value)


def walk_run_scripts(node: object, label: str, found: list[tuple[str, str]]) -> None:
    if isinstance(node, dict):
        run = node.get("run")
        if isinstance(run, str) and run.strip():
            name = node.get("name") or label
            found.append((str(name), run))
        for key, value in node.items():
            walk_run_scripts(value, f"{label}.{key}", found)
    elif isinstance(node, list):
        for index, value in enumerate(node):
            walk_run_scripts(value, f"{label}[{index}]", found)


def main() -> None:
    files = sorted(WORKFLOWS.glob("*.yml")) + sorted(WORKFLOWS.glob("*.yaml"))
    if not files:
        print("ERROR: no GitHub workflow files found", file=sys.stderr)
        raise SystemExit(2)
    for path in files:
        source = path.read_text()
        loaded = yaml.safe_load(source)
        if not isinstance(loaded, dict):
            print(f"ERROR: {path} did not load as a mapping", file=sys.stderr)
            raise SystemExit(2)
        inspect_workflow_permissions(path, loaded, source)
        scripts: list[tuple[str, str]] = []
        walk_run_scripts(loaded, path.name, scripts)
        for name, script in scripts:
            bash_n(script, f"{path.name}:{name}")
        print(f"PASS: {path.relative_to(REPO)} ({len(scripts)} run scripts)")
    for script in SHELL_SCRIPTS:
        if script.suffix == ".py":
            compile(script.read_text(), str(script), "exec")
            print(f"PASS: python compile {script.relative_to(REPO)}")
            continue
        bash_n(script.read_text(), str(script.relative_to(REPO)))
        print(f"PASS: {script.relative_to(REPO)}")
    print("PASS: GitHub workflow YAML and shell syntax")


if __name__ == "__main__":
    main()

