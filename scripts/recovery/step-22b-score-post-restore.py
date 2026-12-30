#!/usr/bin/env python3
"""Score private Step 22B aggregate results; never print object keys."""
import csv
import json
import sys
from pathlib import Path


def score(root: Path, bucket: str) -> dict:
    db = json.loads((root / "db.json").read_text())
    fields = {"public_tables", "public_tables_with_rls", "auth_users", "storage_metadata",
              "migration_records", "admin_prefixed_rpc_count", "admin_rpc_service_role_missing",
              "admin_rpc_anon_or_authenticated", "admin_rpc_unexpected_acl_grantee",
              "enabled_direct_http_trigger_candidates"}
    if not isinstance(db, dict) or set(db) != fields or any(type(v) is not int or v < 0 for v in db.values()):
        raise ValueError("invalid aggregate response")
    cron = int((root / "cron.txt").read_text())
    net = int((root / "net.txt").read_text())
    if cron < 0 or net < 0:
        raise ValueError("invalid job count")
    raw = json.loads((root / "objects.json").read_text())
    if raw is not None and (not isinstance(raw, list) or not all(isinstance(x, str) and x.startswith("cases/") for x in raw)):
        raise ValueError("invalid inventory response")
    objects = set(raw or [])
    with (root / "refs.csv").open(newline="") as file:
        rows = list(csv.reader(file))
    if any(len(row) != 3 or row[2] not in ("t", "f") for row in rows):
        raise ValueError("invalid reference response")
    refs = {r[1] for r in rows if r[0] == bucket and r[1].startswith("cases/")}
    invalid = sum(r[0] != bucket or not r[1].startswith("cases/") for r in rows)
    missing, extra = len(refs - objects), len(objects - refs)
    db_ok = (
        db["public_tables"] > 0 and db["public_tables"] == db["public_tables_with_rls"]
        and db["migration_records"] == 42
        and db["admin_prefixed_rpc_count"] > 0
        and not any(db[k] for k in (
            "admin_rpc_service_role_missing", "admin_rpc_anon_or_authenticated",
            "admin_rpc_unexpected_acl_grantee", "enabled_direct_http_trigger_candidates"))
        and cron == 0 and net == 0
    )
    inventory_ok = not (invalid or missing or extra or db["storage_metadata"])
    zero = not rows and not objects and db["storage_metadata"] == 0
    return {
        "database_automatic_checks": "PASS" if db_ok else "REVIEW_REQUIRED",
        "restored_ledger": "PASS",
        "database": db,
        "visible_active_cron_jobs": cron,
        "visible_pending_pg_net_requests": net,
        "inventory": {
            "status": "PASS_REFERENCE_ONLY" if inventory_ok else "REVIEW_REQUIRED",
            "restored_version_rows": len(rows),
            "references_with_content_sha256": sum(r[2] == "t" for r in rows),
            "live_listed_keys": len(objects),
            "invalid_bucket_or_prefix_references": invalid,
            "missing_references": missing,
            "unreferenced_live_keys": extra,
            "bytes": "NOT_APPLICABLE" if zero else "NOT_VERIFIED",
        },
        "external_inhibition_and_rpc_scope": "REVIEW_REQUIRED",
        "full_service_rto": "NOT_VERIFIED",
        "database_writes": False,
        "evidence_bytes_read": False,
        "overall": "REVIEW_REQUIRED",
    }


def main():
    try:
        report = score(Path(sys.argv[1]), sys.argv[2])
        print(json.dumps(report, indent=2, sort_keys=True))
        if report["database_automatic_checks"] != "PASS" or report["inventory"]["status"] != "PASS_REFERENCE_ONLY":
            return 2
        return 0
    except (OSError, ValueError, TypeError, KeyError, IndexError):
        print("STOP: Invalid or missing private validation results", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
