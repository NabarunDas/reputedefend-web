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
    REPO / "scripts" / "recovery" / "test-review-archive-acl.py",
    REPO / "scripts" / "recovery" / "classify-production-ledger.py",
    REPO / "scripts" / "recovery" / "inspect-backup-sql.py",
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
        loaded = yaml.safe_load(path.read_text())
        if not isinstance(loaded, dict):
            print(f"ERROR: {path} did not load as a mapping", file=sys.stderr)
            raise SystemExit(2)
        scripts: list[tuple[str, str]] = []
        walk_run_scripts(loaded, path.name, scripts)
        for name, source in scripts:
            bash_n(source, f"{path.name}:{name}")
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

