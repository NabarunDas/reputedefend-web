#!/usr/bin/env python3
"""CloudShell-local dump-vs-overlay review. Never prints dump SQL.

Compares SHA-256 of CREATE FUNCTION bodies that contain plpgsql EXECUTE
against overlay-approved source definitions. Reports MATCH / MISMATCH /
DUMP_ONLY / SOURCE_ONLY using function identities and hashes only.
Unrecognised statements stay BLOCKED. This is not a restore and not a
blanket allowlist.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import tarfile
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from overlay_sql_catalog import (  # noqa: E402
    function_body_hashes,
    load_overlay_catalog,
    plpgsql_execute_functions_from_text,
)


def load_inspector():
    spec = importlib.util.spec_from_file_location(
        "inspect_backup_sql", SCRIPT_DIR / "inspect-backup-sql.py"
    )
    if spec is None or spec.loader is None:
        raise SystemExit("inspect-helper")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def review_dir(directory: Path, repo_root: Path) -> dict[str, object]:
    inspector = load_inspector()
    catalog = load_overlay_catalog(repo_root)
    dump_hashes: dict[str, str] = {}
    dump_dynamic: set[str] = set()
    for name in ("schema.sql", "history_schema.sql", "roles.sql"):
        path = directory / name
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        dump_hashes.update(function_body_hashes(text))
        dump_dynamic.update(plpgsql_execute_functions_from_text(text))

    source_hashes = catalog.get("function_body_hashes") or {}
    source_dynamic = set(catalog.get("plpgsql_execute_functions") or [])
    rows = []
    for name in sorted(dump_dynamic | source_dynamic):
        dump_hash = dump_hashes.get(name)
        source_hash = source_hashes.get(name) if isinstance(source_hashes, dict) else None
        if dump_hash and source_hash and dump_hash == source_hash:
            status = "MATCH"
        elif dump_hash and source_hash:
            status = "MISMATCH"
        elif dump_hash:
            status = "DUMP_ONLY"
        else:
            status = "SOURCE_ONLY"
        rows.append(
            {
                "function": name,
                "status": status,
                "dump_sha256": dump_hash,
                "source_sha256": source_hash,
            }
        )
    blocked = any(row["status"] != "MATCH" for row in rows if row["function"] in dump_dynamic)
    inspection = inspector.inspect_dir(directory, repo_root)
    overall = "BLOCKED" if blocked or inspection["status"] != "PASS" else "REVIEW_REQUIRED"
    if not dump_dynamic and inspection["status"] == "PASS":
        overall = "REVIEW_REQUIRED"
    return {
        "status": overall,
        "note": "Hashes only. Dump SQL is not printed. MATCH is not a restore authorisation.",
        "functions": rows,
        "inspection_status": inspection["status"],
        "unreviewed": len(inspection.get("unreviewed") or []),
        "review_required": len(inspection.get("review_required") or []),
    }


def extract_archive(archive: Path, dest: Path) -> None:
    allowed = {
        "roles.sql",
        "schema.sql",
        "data.sql",
        "history_schema.sql",
        "history_data.sql",
        "manifest.json",
    }
    with tarfile.open(archive, "r:gz") as tar:
        names = []
        for member in tar.getmembers():
            if (
                member.name not in allowed
                or member.issym()
                or member.islnk()
                or not member.isfile()
                or "/" in member.name
            ):
                raise SystemExit("unsafe-member")
            names.append(member.name)
        if sorted(names) != sorted(allowed):
            raise SystemExit("members")
        try:
            tar.extractall(dest, filter="data")
        except TypeError:
            tar.extractall(dest)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", help="Already-extracted dump directory")
    parser.add_argument("--archive", help="Private local tar.gz; extracted to a temp dir and deleted")
    parser.add_argument("--repo", default=str(SCRIPT_DIR.parents[1]))
    args = parser.parse_args()
    repo_root = Path(args.repo).resolve()
    if args.dir:
        result = review_dir(Path(args.dir), repo_root)
    elif args.archive:
        with tempfile.TemporaryDirectory(prefix="step22b-sql-review-") as tmp:
            dest = Path(tmp) / "extract"
            dest.mkdir()
            extract_archive(Path(args.archive), dest)
            result = review_dir(dest, repo_root)
    else:
        print(json.dumps({"status": "BLOCKED", "reason": "supply --dir or --archive"}))
        raise SystemExit(2)
    json.dump(result, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")
    raise SystemExit(0 if result["status"] != "BLOCKED" else 2)


if __name__ == "__main__":
    main()
