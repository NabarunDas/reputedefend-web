#!/usr/bin/env python3
"""Conservative, dependency-aware CI change classifier.

Uncertain, shared, or release-critical changes force the full suite.
Isolated application changes run only that application plus mandatory checks.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

SCHEMA_VERSION = 1
ALWAYS_JOBS = ("security", "change_impact", "verify")
SELECTIVE_JOBS = ("database", "core", "admin", "customer", "telloya")
ALL_JOBS = ALWAYS_JOBS + SELECTIVE_JOBS
APPS = ("core", "admin", "customer", "telloya")
REPO = Path(__file__).resolve().parents[2]

FULL_PREFIXES = (
    ".github/",
    "supabase/",
    "lib/",
    "scripts/",
    "infra/",
    "packages/",
)
FULL_FILES = {
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.base.json",
    "jsconfig.json",
    "next.config.ts",
    "next.config.js",
    "next.config.mjs",
    "eslint.config.mjs",
    "eslint.config.js",
    "eslint.config.cjs",
    "vitest.config.ts",
    "vitest.config.mjs",
    "vitest.config.js",
    "postcss.config.mjs",
    "postcss.config.js",
    "tailwind.config.ts",
    "tailwind.config.js",
}
FULL_BASENAME_PREFIXES = (
    "classify-ci-impact.py",
    "verify-ci-aggregate.py",
    "test-ci-impact-classifier.py",
    "test-ci-aggregate.py",
)
FULL_PATH_TOKENS = {
    "payment",
    "payments",
    "billing",
    "stripe",
    "checkout",
    "auth",
    "authorization",
    "authentication",
    "session",
    "sessions",
    "security",
    "oauth",
    "oidc",
    "rls",
    "retell",
    "asterisk",
    "twilio",
    "turnstile",
    "resend",
}
OPERATIONAL_DOC_TOKENS = {
    "readiness",
    "gate",
    "cutover",
    "signoff",
    "manifest",
    "runbook",
    "contract",
    "migration",
    "operator",
    "rehearsal",
    "restore",
    "backup",
    "security",
    "ledger",
    "acl",
    "privilege",
    "sequence",
    "acceptance",
    "audit",
}
STANDALONE_DOC_SUFFIXES = {".md", ".txt", ".rst"}
STANDALONE_DOC_NAMES = {"readme.md", "license", "license.md", "copying", "changelog.md", "authors"}
SOURCE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}
DOC_REF_RE = re.compile(r"(docs/[A-Za-z0-9_./-]+\.(?:md|sql|txt))")
RELATIVE_IMPORT_RE = re.compile(
    r"""(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](\.[^'"]+)['"]"""
)


class ClassificationError(RuntimeError):
    """Change detection could not complete."""


@dataclass(frozen=True)
class ChangedFile:
    path: str
    status: str
    previous_path: str | None = None

    @property
    def paths(self) -> tuple[str, ...]:
        if self.previous_path and self.previous_path != self.path:
            return (self.path, self.previous_path)
        return (self.path,)


@dataclass
class ImpactGraph:
    consumers: dict[str, set[str]] = field(default_factory=dict)

    def add(self, path: str, app: str) -> None:
        self.consumers.setdefault(normalize_path(path), set()).add(app)

    def apps_for(self, path: str) -> set[str]:
        found: set[str] = set()
        normalized = normalize_path(path)
        found.update(self.consumers.get(normalized, set()))
        stem, suffix = os.path.splitext(normalized)
        if suffix:
            found.update(self.consumers.get(stem, set()))
        else:
            for ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".md", ".sql"):
                found.update(self.consumers.get(stem + ext, set()))
        return found


@dataclass
class ClassificationContext:
    event: str = "pull_request"
    base_ref: str = ""
    ref: str = ""
    force_full: bool = False


def normalize_path(path: str) -> str:
    return path.replace("\\", "/").lstrip("./")


def path_tokens(path: str) -> set[str]:
    return {part.lower() for part in re.split(r"[/._-]+", normalize_path(path)) if part}


def owner_app(path: str) -> str | None:
    normalized = normalize_path(path)
    if normalized.startswith("apps/telloya/"):
        return "telloya"
    if normalized.startswith("apps/admin/"):
        return "admin"
    if normalized.startswith("apps/customer/"):
        return "customer"
    if normalized.startswith(("app/", "components/", "styles/", "public/", "test/")):
        return "core"
    return None


def is_shared_path(path: str) -> bool:
    normalized = normalize_path(path)
    if normalized in FULL_FILES:
        return True
    if any(normalized.startswith(prefix) for prefix in FULL_PREFIXES):
        return True
    basename = Path(normalized).name
    if basename in FULL_FILES or basename in FULL_BASENAME_PREFIXES:
        return True
    if Path(normalized).suffix in {".sql"}:
        return True
    if path_tokens(normalized) & FULL_PATH_TOKENS:
        return True
    return False


def is_standalone_doc_candidate(path: str) -> bool:
    normalized = normalize_path(path)
    name = Path(normalized).name.lower()
    suffix = Path(normalized).suffix.lower()
    if name in STANDALONE_DOC_NAMES:
        return True
    if suffix not in STANDALONE_DOC_SUFFIXES:
        return False
    if normalized.startswith("docs/") or name in STANDALONE_DOC_NAMES:
        return True
    if normalized.endswith("/README.md") or normalized == "README.md":
        return True
    return False


def is_operational_doc(path: str) -> bool:
    tokens = path_tokens(path)
    return bool(tokens & OPERATIONAL_DOC_TOKENS) or Path(path).suffix.lower() == ".sql"


def parse_name_status_z(data: bytes) -> list[ChangedFile]:
    parts = data.split(b"\0")
    files: list[ChangedFile] = []
    index = 0
    while index < len(parts) and parts[index]:
        status = parts[index].decode("utf-8", "replace")
        letter = status[:1]
        if letter in {"R", "C"}:
            previous = parts[index + 1].decode("utf-8", "replace")
            current = parts[index + 2].decode("utf-8", "replace")
            files.append(ChangedFile(path=normalize_path(current), status=letter, previous_path=normalize_path(previous)))
            index += 3
            continue
        files.append(
            ChangedFile(
                path=normalize_path(parts[index + 1].decode("utf-8", "replace")),
                status=letter,
            )
        )
        index += 2
    return files


def collect_from_git(base: str, head: str, repo: Path = REPO) -> list[ChangedFile]:
    if not base or set(base) <= {"0"}:
        raise ClassificationError("git base SHA is missing or null; cannot detect changed files")
    result = subprocess.run(
        ["git", "diff", "--name-status", "--find-renames", "-z", f"{base}...{head}"],
        cwd=repo,
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).decode("utf-8", "replace").strip() or "git diff failed"
        raise ClassificationError(detail)
    return parse_name_status_z(result.stdout)


def resolve_relative_import(source: Path, spec: str, repo: Path) -> list[Path]:
    if not spec.startswith("."):
        return []
    raw = (source.parent / spec).resolve()
    try:
        raw.relative_to(repo.resolve())
    except ValueError:
        return []
    candidates = [raw]
    if raw.suffix == "":
        for ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".md", ".sql"):
            candidates.append(raw.with_suffix(ext))
        for index_name in ("index.ts", "index.tsx", "index.js", "index.mjs"):
            candidates.append(raw / index_name)
    return [candidate for candidate in candidates if candidate.is_file()]


def iter_source_files(repo: Path) -> Iterable[Path]:
    roots = [
        repo / "apps",
        repo / "lib",
        repo / "test",
        repo / "app",
        repo / "components",
        repo / "scripts",
    ]
    skip_parts = {".git", "node_modules", ".next", "dist", "coverage"}
    for root in roots:
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if not path.is_file():
                continue
            if skip_parts.intersection(path.parts):
                continue
            if path.suffix.lower() not in SOURCE_SUFFIXES | {".md", ".mjs"}:
                continue
            yield path


def build_impact_graph(repo: Path) -> ImpactGraph:
    graph = ImpactGraph()
    repo_resolved = repo.resolve()
    for path in iter_source_files(repo):
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        rel = normalize_path(str(path.relative_to(repo_resolved)))
        consumer = owner_app(rel)
        if consumer is None:
            if rel.startswith(("lib/", "scripts/", "supabase/", "infra/", ".github/")):
                consumer = "full"
            else:
                continue
        for spec in RELATIVE_IMPORT_RE.findall(text):
            for target in resolve_relative_import(path, spec, repo_resolved):
                graph.add(str(target.relative_to(repo_resolved)), consumer)
        for doc_path in DOC_REF_RE.findall(text):
            graph.add(doc_path, consumer)
    return graph


def force_full_reason(context: ClassificationContext) -> str | None:
    if context.force_full:
        return "full verification was requested manually"
    event = (context.event or "").lower()
    if event == "workflow_dispatch":
        return "workflow_dispatch always runs the complete verification suite"
    if event == "push" and (context.ref.endswith("/main") or context.ref == "main"):
        return "pushes to main always run the complete verification suite"
    if (context.base_ref or "").lower() == "main":
        return "pull requests targeting main always run the complete verification suite"
    return None


def job_record(run: bool, reason: str) -> dict[str, object]:
    return {"run": run, "reason": reason}


def classify(
    files: list[ChangedFile],
    context: ClassificationContext | None = None,
    graph: ImpactGraph | None = None,
) -> dict[str, object]:
    context = context or ClassificationContext()
    reasons: list[str] = []
    affected: set[str] = set()
    docs_only_candidates = 0
    classified = 0

    forced = force_full_reason(context)
    if forced:
        return build_result(files, context, "full", forced, set(APPS), include_database=True)

    if not files:
        return build_result(
            files,
            context,
            "full",
            "no changed files were detected; running the complete suite",
            set(APPS),
            include_database=True,
        )

    for changed in files:
        for path in changed.paths:
            classified += 1
            if is_shared_path(path):
                reasons.append(f"{path} is shared, security-sensitive, or database-wide")
                return build_result(files, context, "full", "; ".join(reasons), set(APPS), include_database=True)
            app = owner_app(path)
            consumers = graph.apps_for(path) if graph is not None else set()
            if "full" in consumers:
                reasons.append(f"{path} is consumed by shared tests or scripts")
                return build_result(files, context, "full", "; ".join(reasons), set(APPS), include_database=True)
            if app:
                affected.add(app)
                affected.update(consumer for consumer in consumers if consumer in APPS)
                continue
            if is_standalone_doc_candidate(path):
                if graph is None:
                    reasons.append(f"{path} documentation could not be proven standalone")
                    return build_result(files, context, "full", "; ".join(reasons), set(APPS), include_database=True)
                if is_operational_doc(path) or consumers:
                    if consumers:
                        affected.update(consumer for consumer in consumers if consumer in APPS)
                        if not (consumers & set(APPS)):
                            reasons.append(f"{path} is consumed outside an isolated application")
                            return build_result(files, context, "full", "; ".join(reasons), set(APPS), include_database=True)
                    else:
                        fallback = owner_app(path.replace("docs/", "apps/", 1)) if path.startswith("docs/") else None
                        if path.startswith("docs/admin/"):
                            affected.add("admin")
                        elif path.startswith("docs/telloya/"):
                            affected.add("telloya")
                        elif path.startswith(("docs/customer/", "docs/customer-platform/", "docs/commercial/")):
                            affected.add("customer")
                        elif fallback:
                            affected.add(fallback)
                        else:
                            reasons.append(f"{path} is an operational document without an isolated owner")
                            return build_result(files, context, "full", "; ".join(reasons), set(APPS), include_database=True)
                    continue
                docs_only_candidates += 1
                continue
            reasons.append(f"{path} is unknown or unclassified")
            return build_result(files, context, "full", "; ".join(reasons), set(APPS), include_database=True)

    if docs_only_candidates == classified and not affected:
        return build_result(
            files,
            context,
            "docs_only",
            "standalone documentation with no automated consumers",
            set(),
            include_database=False,
        )
    if not affected:
        return build_result(
            files,
            context,
            "full",
            "classification was uncertain; running the complete suite",
            set(APPS),
            include_database=True,
        )
    ordered = [app for app in APPS if app in affected]
    return build_result(
        files,
        context,
        "selective",
        "isolated application changes: " + ", ".join(ordered),
        set(ordered),
        include_database=False,
    )


def build_result(
    files: list[ChangedFile],
    context: ClassificationContext,
    mode: str,
    reason: str,
    affected: set[str],
    include_database: bool,
) -> dict[str, object]:
    jobs: dict[str, dict[str, object]] = {}
    for name in ALWAYS_JOBS:
        jobs[name] = job_record(True, "mandatory on every run")
    for name in SELECTIVE_JOBS:
        if mode == "full" or (name == "database" and include_database) or name in affected:
            why = "complete verification suite" if mode == "full" else f"affected application: {name}"
            if name == "database" and include_database and mode != "full":
                why = "database or recovery impact"
            jobs[name] = job_record(True, why)
        else:
            if mode == "docs_only":
                skip = "standalone documentation; application verification not required"
            else:
                skip = f"classified as unaffected ({reason})"
            jobs[name] = job_record(False, skip)
    selected = [name for name, record in jobs.items() if record["run"]]
    skipped = [name for name, record in jobs.items() if not record["run"]]
    return {
        "ok": True,
        "schema_version": SCHEMA_VERSION,
        "mode": mode,
        "reason": reason,
        "event": context.event,
        "base_ref": context.base_ref,
        "ref": context.ref,
        "files": [
            {
                "path": item.path,
                "status": item.status,
                "previous_path": item.previous_path,
            }
            for item in files
        ],
        "affected_apps": [app for app in APPS if app in affected],
        "jobs": jobs,
        "selected_jobs": selected,
        "skipped_jobs": skipped,
    }


def failed_result(message: str, context: ClassificationContext | None = None) -> dict[str, object]:
    context = context or ClassificationContext()
    return {
        "ok": False,
        "schema_version": SCHEMA_VERSION,
        "mode": "invalid",
        "reason": message,
        "event": context.event,
        "base_ref": context.base_ref,
        "ref": context.ref,
        "files": [],
        "affected_apps": [],
        "jobs": {},
        "selected_jobs": [],
        "skipped_jobs": [],
    }


def write_github_output(path: Path, result: dict[str, object]) -> None:
    jobs = result.get("jobs") if isinstance(result.get("jobs"), dict) else {}
    lines = [
        f"ok={'true' if result.get('ok') else 'false'}",
        f"mode={result.get('mode', 'invalid')}",
        f"reason={result.get('reason', '')}",
        f"affected_apps={','.join(result.get('affected_apps') or [])}",
        f"selected_jobs={','.join(result.get('selected_jobs') or [])}",
        f"skipped_jobs={','.join(result.get('skipped_jobs') or [])}",
    ]
    for name in ALL_JOBS:
        record = jobs.get(name) if isinstance(jobs, dict) else None
        run = bool(isinstance(record, dict) and record.get("run"))
        lines.append(f"run_{name}={'true' if run else 'false'}")
    payload = json.dumps(result, separators=(",", ":"), sort_keys=True)
    lines.append("classification_json<<" + "CLASSIFICATION_EOF")
    lines.append(payload)
    lines.append("CLASSIFICATION_EOF")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-git", action="store_true")
    parser.add_argument("--base", default="")
    parser.add_argument("--head", default="HEAD")
    parser.add_argument("--files-json", default="")
    parser.add_argument("--event", default="pull_request")
    parser.add_argument("--base-ref", default="")
    parser.add_argument("--ref", default="")
    parser.add_argument("--force-full", default="false")
    parser.add_argument("--repo", default=str(REPO))
    parser.add_argument("--output", default="")
    parser.add_argument("--github-output", default="")
    parser.add_argument("--skip-graph", action="store_true")
    return parser.parse_args(argv)


def truthy(value: str) -> bool:
    return value.strip().lower() in {"1", "true", "yes", "on"}


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    context = ClassificationContext(
        event=args.event,
        base_ref=args.base_ref,
        ref=args.ref,
        force_full=truthy(args.force_full),
    )
    repo = Path(args.repo)
    try:
        if args.files_json:
            raw = json.loads(args.files_json)
            if not isinstance(raw, list):
                raise ClassificationError("files JSON must be a list")
            files = [
                ChangedFile(
                    path=normalize_path(str(item["path"])),
                    status=str(item.get("status") or "M"),
                    previous_path=normalize_path(str(item["previous_path"])) if item.get("previous_path") else None,
                )
                for item in raw
            ]
        elif args.from_git:
            files = collect_from_git(args.base, args.head, repo)
        else:
            raise ClassificationError("provide --from-git or --files-json")
        graph = None if args.skip_graph else build_impact_graph(repo)
        result = classify(files, context, graph)
    except ClassificationError as error:
        result = failed_result(str(error), context)
        if args.output:
            Path(args.output).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        if args.github_output:
            write_github_output(Path(args.github_output), result)
        print(json.dumps(result, indent=2))
        print(f"ERROR: {error}", file=sys.stderr)
        return 2
    except (json.JSONDecodeError, KeyError, TypeError, ValueError) as error:
        result = failed_result(f"invalid classifier input: {error}", context)
        if args.output:
            Path(args.output).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        if args.github_output:
            write_github_output(Path(args.github_output), result)
        print(json.dumps(result, indent=2))
        print(f"ERROR: invalid classifier input: {error}", file=sys.stderr)
        return 2

    text = json.dumps(result, indent=2)
    print(text)
    if args.output:
        Path(args.output).write_text(text + "\n", encoding="utf-8")
    if args.github_output:
        write_github_output(Path(args.github_output), result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
