#!/usr/bin/env python3
"""Conservative, dependency-aware CI change classifier.

Isolation is allowed only for audited presentational/copy leaf paths whose
dependents can be proved from HEAD and the comparison base. API routes,
server actions, login, offer acceptance, static assets, missing graphs,
and unresolved local imports force the full suite.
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
UNSAFE_STATUSES = {"D", "R", "C"}
SOURCE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}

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
FULL_BASENAMES = {
    "classify-ci-impact.py",
    "verify-ci-aggregate.py",
    "test-ci-impact-classifier.py",
    "test-ci-aggregate.py",
}
PRESENTATIONAL_PREFIXES = (
    "apps/telloya/components/",
    "apps/telloya/app/how-it-works/",
    "apps/telloya/app/features/",
    "apps/telloya/app/industries/",
    "apps/telloya/app/cookies/",
    "apps/telloya/app/privacy/",
    "apps/telloya/app/terms/",
    "apps/telloya/app/call-forwarding/",
    "apps/admin/components/",
    "apps/customer/components/",
    "components/",
    "styles/",
)
OPERATIONAL_SEGMENTS = {
    "api",
    "login",
    "signin",
    "sign-in",
    "signout",
    "sign-out",
    "invite",
    "session",
    "sessions",
    "identity",
    "offer",
    "offers",
    "accept",
    "acceptance",
    "agreement",
    "agreements",
    "action",
    "actions",
}
OPERATIONAL_BASENAMES = {
    "route.ts",
    "route.js",
    "route.tsx",
    "actions.ts",
    "actions.js",
    "actions.tsx",
}
GRAPH_SUFFIXES = SOURCE_SUFFIXES | {".md", ".css", ".mjs"}
SENSITIVE_SEGMENTS = {
    "payment",
    "payments",
    "billing",
    "stripe",
    "checkout",
    "invoice",
    "invoices",
    "webhook",
    "webhooks",
    "auth",
    "authorization",
    "authentication",
    "identity",
    "session",
    "sessions",
    "security",
    "oauth",
    "oidc",
    "rls",
    "secret",
    "secrets",
    "credential",
    "credentials",
    "provider",
    "providers",
    "recovery",
    "telephony",
    "retell",
    "asterisk",
    "twilio",
    "turnstile",
    "resend",
    "voice",
    "sip",
    "pbx",
    "jwt",
    "rbac",
    "contract",
    "contracts",
    "manifest",
    "operational",
}
STANDALONE_DOC_ALLOWLIST = {
    "README.md",
    "LICENSE",
    "LICENSE.md",
    "COPYING",
    "AUTHORS",
    "CHANGELOG.md",
}
SPEC_RE = re.compile(
    r"""(?:from\s+|import\s*\(\s*|require\s*\(\s*|export\s+(?:\*|\{[^}]*\})\s+from\s+|import\s+)['"]([^'"]+)['"]"""
)
DOC_REF_RE = re.compile(r"(docs/[A-Za-z0-9_./-]+\.(?:md|sql|txt))")
USE_SERVER_RE = re.compile(r"""['"]use server['"]""")
CONTROL_RE = re.compile(r"[\x00-\x1f]")
WORKSPACE_ALIAS_PREFIXES = ("@profilerelaunch/", "apps/")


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
    file_importers: dict[str, set[str]] = field(default_factory=dict)
    unresolved_targets: set[str] = field(default_factory=set)
    operational_files: set[str] = field(default_factory=set)
    unreliable: bool = False
    errors: list[str] = field(default_factory=list)

    def add_importer(self, target: str, importer: str) -> None:
        self.file_importers.setdefault(normalize_path(target), set()).add(normalize_path(importer))

    def importer_files(self, path: str) -> set[str]:
        seen: set[str] = set()
        stack = list(_path_keys(path))
        while stack:
            current = stack.pop()
            for importer in self.file_importers.get(current, ()):
                if importer not in seen:
                    seen.add(importer)
                    stack.extend(_path_keys(importer))
        return seen

    def apps_for(self, path: str) -> set[str]:
        apps: set[str] = set()
        for importer in self.importer_files(path):
            owner = owner_app(importer)
            apps.add(owner or "full")
        if any(normalize_path(path) == target or normalize_path(path).startswith(target + ".") for target in self.unresolved_targets):
            apps.add("full")
        if any(target in _path_keys(path) or normalize_path(path) in _path_keys(target) for target in self.unresolved_targets):
            apps.add("full")
        return apps


@dataclass
class ClassificationContext:
    event: str = "pull_request"
    base_ref: str = ""
    ref: str = ""
    force_full: bool = False


def sanitize_github_value(value: object) -> str:
    text = "" if value is None else str(value)
    text = CONTROL_RE.sub(" ", text)
    return " ".join(text.split())


def normalize_path(path: str) -> str:
    text = path.replace("\\", "/")
    if CONTROL_RE.search(text):
        raise ValueError("path contains a control character")
    while text.startswith("./"):
        text = text[2:]
    parts: list[str] = []
    absolute = text.startswith("/")
    for part in text.split("/"):
        if part in ("", "."):
            continue
        if part == "..":
            if not parts:
                raise ValueError("path escapes the repository")
            parts.pop()
            continue
        parts.append(part)
    normalized = "/".join(parts)
    if absolute:
        raise ValueError("absolute paths are not allowed")
    return normalized


def _path_keys(path: str) -> set[str]:
    try:
        normalized = normalize_path(path)
    except ValueError:
        return set()
    keys = {normalized}
    stem, suffix = os.path.splitext(normalized)
    if suffix:
        keys.add(stem)
    else:
        for ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".md", ".sql"):
            keys.add(stem + ext)
        keys.add(stem + "/index")
    return keys


def path_segments(path: str) -> set[str]:
    try:
        normalized = normalize_path(path)
    except ValueError:
        return set()
    return {part.lower() for part in re.split(r"[/._-]+", normalized) if part}


def owner_app(path: str) -> str | None:
    try:
        normalized = normalize_path(path)
    except ValueError:
        return None
    if normalized.startswith("apps/telloya/"):
        return "telloya"
    if normalized.startswith("apps/admin/"):
        return "admin"
    if normalized.startswith("apps/customer/"):
        return "customer"
    if normalized.startswith(("app/", "components/", "styles/", "public/")):
        return "core"
    return None


def is_sensitive_path(path: str) -> bool:
    try:
        normalized = normalize_path(path)
    except ValueError:
        return True
    if normalized in FULL_FILES or Path(normalized).name in FULL_FILES or Path(normalized).name in FULL_BASENAMES:
        return True
    if any(normalized.startswith(prefix) for prefix in FULL_PREFIXES):
        return True
    if Path(normalized).suffix.lower() == ".sql":
        return True
    if path_segments(normalized) & SENSITIVE_SEGMENTS:
        return True
    if "/lib/" in f"/{normalized}":
        return True
    return False


def is_operational_path(path: str) -> bool:
    try:
        normalized = normalize_path(path)
    except ValueError:
        return True
    if "/api/" in f"/{normalized}/" or normalized.startswith("api/"):
        return True
    if Path(normalized).name.lower() in OPERATIONAL_BASENAMES:
        return True
    if path_segments(normalized) & OPERATIONAL_SEGMENTS:
        return True
    return False


def is_isolated_leaf(path: str) -> bool:
    try:
        normalized = normalize_path(path)
    except ValueError:
        return False
    if is_sensitive_path(normalized) or is_operational_path(normalized):
        return False
    return any(normalized.startswith(prefix) for prefix in PRESENTATIONAL_PREFIXES)


def is_standalone_doc(path: str) -> bool:
    try:
        normalized = normalize_path(path)
    except ValueError:
        return False
    return normalized in STANDALONE_DOC_ALLOWLIST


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
            files.append(ChangedFile(path=_safe_path(current), status=letter, previous_path=_safe_path(previous)))
            index += 3
            continue
        files.append(ChangedFile(path=_safe_path(parts[index + 1].decode("utf-8", "replace")), status=letter))
        index += 2
    return files


def _safe_path(raw: str) -> str:
    try:
        return normalize_path(raw)
    except ValueError:
        return raw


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


def resolve_spec(source: str, spec: str, available: set[str]) -> tuple[str | None, str | None]:
    if spec.startswith("."):
        raw = str((Path(source).parent / spec).as_posix())
        try:
            candidate = normalize_path(raw)
        except ValueError:
            return None, raw
        return _existing_or_unresolved(candidate, available)
    if spec.startswith("@/"):
        rest = spec[2:]
        if source.startswith("apps/"):
            parts = source.split("/")
            if len(parts) >= 2:
                mapped = "/".join(parts[:2] + [rest])
                try:
                    candidate = normalize_path(mapped)
                except ValueError:
                    return None, mapped
                return _existing_or_unresolved(candidate, available)
        mapped = rest
        try:
            candidate = normalize_path(mapped)
        except ValueError:
            return None, mapped
        return _existing_or_unresolved(candidate, available)
    if spec.startswith(WORKSPACE_ALIAS_PREFIXES):
        return None, spec
    return None, None


def _existing_or_unresolved(candidate: str, available: set[str]) -> tuple[str | None, str | None]:
    options = [candidate]
    stem, suffix = os.path.splitext(candidate)
    if not suffix:
        options.extend(stem + ext for ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".md", ".sql"))
        options.extend(
            str(Path(candidate) / name)
            for name in ("index.ts", "index.tsx", "index.js", "index.mjs")
        )
    for option in options:
        normalized = option.replace("\\", "/")
        if normalized in available:
            return normalized, None
        stem_option, _ = os.path.splitext(normalized)
        if stem_option in available:
            return normalized, None
    return None, candidate


def iter_source_files(repo: Path) -> Iterable[Path]:
    roots = [repo / "apps", repo / "lib", repo / "test", repo / "app", repo / "components", repo / "styles", repo / "scripts"]
    skip_parts = {".git", "node_modules", ".next", "dist", "coverage"}
    for root in roots:
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if not path.is_file() or skip_parts.intersection(path.parts):
                continue
            if path.suffix.lower() not in GRAPH_SUFFIXES:
                continue
            yield path


def build_impact_graph_from_contents(contents: dict[str, str]) -> ImpactGraph:
    graph = ImpactGraph()
    available = {normalize_path(path) for path in contents if _is_normal_path(path)}
    for raw_path, text in contents.items():
        try:
            rel = normalize_path(raw_path)
        except ValueError:
            graph.unreliable = True
            graph.errors.append("invalid source path")
            continue
        if USE_SERVER_RE.search(text):
            graph.operational_files.add(rel)
        for spec in SPEC_RE.findall(text):
            resolved, unresolved = resolve_spec(rel, spec, available)
            if resolved:
                graph.add_importer(resolved, rel)
            elif unresolved:
                try:
                    graph.unresolved_targets.add(normalize_path(unresolved))
                except ValueError:
                    graph.unresolved_targets.add(unresolved.replace("\\", "/"))
                if spec.startswith(WORKSPACE_ALIAS_PREFIXES):
                    graph.unreliable = True
                    graph.errors.append(f"unresolved workspace import {spec} from {rel}")
                graph.add_importer(unresolved.replace("\\", "/"), rel)
        for doc_path in DOC_REF_RE.findall(text):
            graph.add_importer(doc_path, rel)
    return graph


def _is_normal_path(path: str) -> bool:
    try:
        normalize_path(path)
        return True
    except ValueError:
        return False


def build_impact_graph(repo: Path) -> ImpactGraph:
    contents: dict[str, str] = {}
    repo_resolved = repo.resolve()
    for path in iter_source_files(repo):
        try:
            rel = normalize_path(str(path.relative_to(repo_resolved)))
            contents[rel] = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError, ValueError) as error:
            graph = ImpactGraph(unreliable=True)
            graph.errors.append(str(error))
            return graph
    return build_impact_graph_from_contents(contents)


def tree_relative_path(treeish: str, raw: str) -> str:
    prefix = f"{treeish}:"
    if raw.startswith(prefix):
        return raw[len(prefix):]
    return raw


def git_ls_tree_paths(repo: Path, treeish: str) -> list[str]:
    listed = subprocess.run(
        ["git", "ls-tree", "-r", "-z", "--name-only", treeish],
        cwd=repo,
        capture_output=True,
        check=False,
    )
    if listed.returncode != 0:
        detail = (listed.stderr or listed.stdout).decode("utf-8", "replace").strip() or "git ls-tree failed"
        raise ClassificationError(detail)
    paths: list[str] = []
    for item in listed.stdout.split(b"\0"):
        if not item:
            continue
        paths.append(tree_relative_path(treeish, item.decode("utf-8", "replace")))
    return paths


def parse_cat_file_batch(data: bytes, wanted: list[str]) -> dict[str, str]:
    contents: dict[str, str] = {}
    offset = 0
    for path in wanted:
        newline = data.find(b"\n", offset)
        if newline < 0:
            raise ClassificationError(f"truncated git cat-file batch while reading {path}")
        header = data[offset:newline].decode("utf-8", "replace")
        offset = newline + 1
        if header.endswith(" missing"):
            raise ClassificationError(f"git cat-file missing object for {path}")
        parts = header.split()
        if len(parts) < 3 or parts[1] != "blob":
            raise ClassificationError(f"unexpected git object for {path}: {header}")
        try:
            size = int(parts[2])
        except ValueError as error:
            raise ClassificationError(f"invalid git blob size for {path}") from error
        blob = data[offset : offset + size]
        if len(blob) != size:
            raise ClassificationError(f"truncated git blob for {path}")
        offset += size
        if offset < len(data) and data[offset : offset + 1] == b"\n":
            offset += 1
        try:
            contents[normalize_path(path)] = blob.decode("utf-8")
        except (UnicodeDecodeError, ValueError) as error:
            raise ClassificationError(f"cannot decode {path}: {error}") from error
    return contents


def collect_git_contents(repo: Path, treeish: str) -> dict[str, str]:
    listed = git_ls_tree_paths(repo, treeish)
    wanted = [path for path in listed if Path(path).suffix.lower() in GRAPH_SUFFIXES]
    if not wanted:
        return {}
    payload = "".join(f"{treeish}:{path}\n" for path in wanted)
    batch = subprocess.run(
        ["git", "cat-file", "--batch"],
        cwd=repo,
        input=payload.encode("utf-8"),
        capture_output=True,
        check=False,
    )
    if batch.returncode != 0:
        detail = (batch.stderr or batch.stdout).decode("utf-8", "replace").strip() or "git cat-file failed"
        raise ClassificationError(detail)
    return parse_cat_file_batch(batch.stdout, wanted)


def merge_graphs(*graphs: ImpactGraph | None) -> ImpactGraph:
    merged = ImpactGraph()
    for graph in graphs:
        if graph is None:
            merged.unreliable = True
            merged.errors.append("dependency graph is missing")
            continue
        if graph.unreliable:
            merged.unreliable = True
            merged.errors.extend(graph.errors)
        for target, importers in graph.file_importers.items():
            merged.file_importers.setdefault(target, set()).update(importers)
        merged.unresolved_targets.update(graph.unresolved_targets)
        merged.operational_files.update(graph.operational_files)
    return merged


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
    return {"run": run, "reason": sanitize_github_value(reason)}


def classify(
    files: list[ChangedFile],
    context: ClassificationContext | None = None,
    graph: ImpactGraph | None = None,
) -> dict[str, object]:
    context = context or ClassificationContext()
    forced = force_full_reason(context)
    if forced:
        return build_result(files, context, "full", forced, set(APPS), include_database=True)
    if graph is None or graph.unreliable:
        return build_result(
            files,
            context,
            "full",
            "dependency graph is missing or unreliable; isolation cannot be proved",
            set(APPS),
            include_database=True,
        )
    if not files:
        return build_result(
            files,
            context,
            "full",
            "no changed files were detected; running the complete suite",
            set(APPS),
            include_database=True,
        )

    affected: set[str] = set()
    docs_only_candidates = 0
    classified = 0
    for changed in files:
        if changed.status in UNSAFE_STATUSES:
            return build_result(
                files,
                context,
                "full",
                f"{changed.path} was renamed or deleted; isolation cannot be proved from HEAD alone",
                set(APPS),
                include_database=True,
            )
        for raw_path in changed.paths:
            classified += 1
            try:
                path = normalize_path(raw_path)
            except ValueError:
                return build_result(
                    files,
                    context,
                    "full",
                    "changed path is invalid or contains unsafe characters",
                    set(APPS),
                    include_database=True,
                )
            consumers = graph.apps_for(path)
            if (
                "full" in consumers
                or is_sensitive_path(path)
                or is_operational_path(path)
                or path in graph.operational_files
            ):
                return build_result(
                    files,
                    context,
                    "full",
                    f"{path} is shared, sensitive, operational, or has unproven dependents",
                    set(APPS),
                    include_database=True,
                )
            if is_isolated_leaf(path):
                owner = owner_app(path)
                if owner is None:
                    return build_result(
                        files,
                        context,
                        "full",
                        f"{path} is not an isolated application leaf",
                        set(APPS),
                        include_database=True,
                    )
                affected.add(owner)
                affected.update(app for app in consumers if app in APPS)
                continue
            if is_standalone_doc(path):
                if consumers:
                    if "full" in consumers or not (consumers & set(APPS)):
                        return build_result(
                            files,
                            context,
                            "full",
                            f"{path} is consumed outside an isolated application",
                            set(APPS),
                            include_database=True,
                        )
                    affected.update(app for app in consumers if app in APPS)
                    continue
                docs_only_candidates += 1
                continue
            return build_result(
                files,
                context,
                "full",
                f"{path} is unknown, not an audited leaf, or unclassified",
                set(APPS),
                include_database=True,
            )

    if docs_only_candidates == classified and not affected:
        return build_result(
            files,
            context,
            "docs_only",
            "audited standalone documentation with no automated consumers",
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
        "isolated application leaf changes: " + ", ".join(ordered),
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
    safe_reason = sanitize_github_value(reason)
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
                skip = "audited standalone documentation; application verification not required"
            else:
                skip = f"classified as unaffected ({safe_reason})"
            jobs[name] = job_record(False, skip)
    selected = [name for name, record in jobs.items() if record["run"]]
    skipped = [name for name, record in jobs.items() if not record["run"]]
    safe_files = []
    for item in files:
        try:
            path = normalize_path(item.path)
        except ValueError:
            path = "invalid-path"
        previous = None
        if item.previous_path:
            try:
                previous = normalize_path(item.previous_path)
            except ValueError:
                previous = "invalid-path"
        safe_files.append({"path": path, "status": item.status, "previous_path": previous})
    return {
        "ok": True,
        "schema_version": SCHEMA_VERSION,
        "mode": mode,
        "reason": safe_reason,
        "event": sanitize_github_value(context.event),
        "base_ref": sanitize_github_value(context.base_ref),
        "ref": sanitize_github_value(context.ref),
        "files": safe_files,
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
        "reason": sanitize_github_value(message),
        "event": sanitize_github_value(context.event),
        "base_ref": sanitize_github_value(context.base_ref),
        "ref": sanitize_github_value(context.ref),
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
        f"mode={sanitize_github_value(result.get('mode', 'invalid'))}",
        f"reason={sanitize_github_value(result.get('reason', ''))}",
        f"affected_apps={sanitize_github_value(','.join(result.get('affected_apps') or []))}",
        f"selected_jobs={sanitize_github_value(','.join(result.get('selected_jobs') or []))}",
        f"skipped_jobs={sanitize_github_value(','.join(result.get('skipped_jobs') or []))}",
    ]
    for name in ALL_JOBS:
        record = jobs.get(name) if isinstance(jobs, dict) else None
        run = bool(isinstance(record, dict) and record.get("run"))
        lines.append(f"run_{name}={'true' if run else 'false'}")
    payload = sanitize_github_value(json.dumps(result, separators=(",", ":"), sort_keys=True))
    delimiter = "CLASSIFICATION_EOF"
    lines.append(f"classification_json<<{delimiter}")
    lines.append(payload)
    lines.append(delimiter)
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


def load_changed_files(args: argparse.Namespace, repo: Path) -> list[ChangedFile]:
    if args.files_json:
        raw = json.loads(args.files_json)
        if not isinstance(raw, list):
            raise ClassificationError("files JSON must be a list")
        files = []
        for item in raw:
            previous = item.get("previous_path")
            files.append(
                ChangedFile(
                    path=str(item["path"]),
                    status=str(item.get("status") or "M"),
                    previous_path=str(previous) if previous else None,
                )
            )
        return files
    if args.from_git:
        return collect_from_git(args.base, args.head, repo)
    raise ClassificationError("provide --from-git or --files-json")


def load_graph(args: argparse.Namespace, repo: Path) -> ImpactGraph | None:
    if args.skip_graph:
        return None
    graphs = [build_impact_graph(repo)]
    if args.from_git and args.base and set(args.base) > {"0"}:
        try:
            base_contents = collect_git_contents(repo, args.base)
            graphs.append(build_impact_graph_from_contents(base_contents))
        except ClassificationError as error:
            failed = ImpactGraph(unreliable=True)
            failed.errors.append(str(error))
            graphs.append(failed)
    return merge_graphs(*graphs)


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
        files = load_changed_files(args, repo)
        graph = load_graph(args, repo)
        result = classify(files, context, graph)
    except ClassificationError as error:
        result = failed_result(str(error), context)
        _write_outputs(args, result)
        print(json.dumps(result, indent=2))
        print(f"ERROR: {error}", file=sys.stderr)
        return 2
    except (json.JSONDecodeError, KeyError, TypeError, ValueError) as error:
        result = failed_result(f"invalid classifier input: {error}", context)
        _write_outputs(args, result)
        print(json.dumps(result, indent=2))
        print(f"ERROR: invalid classifier input: {error}", file=sys.stderr)
        return 2

    print(json.dumps(result, indent=2))
    _write_outputs(args, result)
    return 0


def _write_outputs(args: argparse.Namespace, result: dict[str, object]) -> None:
    if args.output:
        Path(args.output).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    if args.github_output:
        write_github_output(Path(args.github_output), result)


if __name__ == "__main__":
    raise SystemExit(main())
