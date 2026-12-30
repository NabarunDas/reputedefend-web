#!/usr/bin/env python3
"""Collect complete S3 LIST and score private Step 22B results; never print keys."""
import csv
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

LEDGER = "4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2"
HEAD = "20261017114946|get_help_legacy_country_match_prod_v1"
BASELINE_PATH = Path(__file__).with_name("restore-acl-default-baseline.json")
PRIVATE_INVOKER_BASELINE_PATH = Path(__file__).with_name("restore-private-invoker-baseline.json")
APP_SCHEMAS = ("", "public", "admin_private")
LIVE_POLICY = "live_production_catalog_2026-12-30"
EXPECTED_LEGITIMATE = 24
EXPECTED_OWNER = 12
EXPECTED_TABLE_LEFTOVERS = 12
PRIVATE_INVOKER_DIGEST = "177e7b3dde0d79a26d3d7382c59ff6cd"
RECOVERY_REF = "mwslcylayvqjiwdldwos"
REVIEWED_RESTORE_SOURCE = "012d69ea2222d5d4bd62cb4e1e24cb0a7ba2450d"
IDENTITY_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
SOURCE_COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
ZERO_REQUIRED = (
    "admin_identity_id_v1_service_role", "admin_rpc_service_role_missing",
    "admin_rpc_anon_or_authenticated", "admin_rpc_unexpected_acl_grantee",
    "public_function_public_execute", "public_function_anon_or_authenticated",
    "public_table_anon_or_authenticated_dml", "public_sequence_anon_or_authenticated",
    "postgres_app_default_acl_forbidden", "enabled_direct_http_trigger_candidates",
    "admin_private_explicit_public_execute", "admin_private_null_acl_non_invoker",
    "admin_private_null_acl_non_postgres", "admin_private_effective_unauthorised",
    "admin_private_schema_usage_anon", "admin_private_schema_usage_authenticated",
    "admin_private_extension_functions",
)
DB_FIELDS = {
    "public_tables", "public_tables_with_rls", "auth_users", "storage_metadata",
    "migration_records", "admin_required_roles_present", "admin_prefixed_rpc_count",
    "admin_identity_id_v1_present", "admin_identity_id_v1_service_role",
    "admin_rpc_service_role_missing", "admin_rpc_anon_or_authenticated",
    "admin_rpc_unexpected_acl_grantee", "public_function_public_execute",
    "public_function_anon_or_authenticated", "public_table_anon_or_authenticated_dml",
    "public_table_anon_or_authenticated_non_dml", "public_sequence_anon_or_authenticated",
    "postgres_app_default_acl_forbidden",
    "enabled_direct_http_trigger_candidates", "admin_private_explicit_public_execute",
    "admin_private_null_acl_non_invoker", "admin_private_null_acl_non_postgres",
    "admin_private_effective_unauthorised", "admin_private_schema_usage_anon",
    "admin_private_schema_usage_authenticated", "admin_private_extension_functions",
}


def load_default_acl_baseline() -> dict:
    baseline = json.loads(BASELINE_PATH.read_text())
    if not isinstance(baseline, dict) or baseline.get("policy") != LIVE_POLICY:
        raise ValueError("reviewed default-ACL baseline missing")
    if baseline.get("source") != "live_source_snapshot" or baseline.get("not_backup_time_proof") is not True:
        raise ValueError("default-ACL baseline is not a labeled live source snapshot")
    required = baseline.get("required_legitimate")
    if not isinstance(required, list) or not isinstance(baseline.get("forbidden"), dict):
        raise ValueError("invalid default-ACL baseline")
    if not isinstance(baseline.get("empty_overrides"), list):
        raise ValueError("invalid empty-override baseline")
    owner = [e for e in required if isinstance(e, dict) and e.get("grantee") == "postgres"]
    leftovers = [e for e in required if isinstance(e, dict) and e.get("grantee") in ("anon", "authenticated", "service_role")]
    seq_data_api = [e for e in leftovers if e.get("objtype") == "S"]
    if (len(required) != EXPECTED_LEGITIMATE or len(owner) != EXPECTED_OWNER
            or len(leftovers) != EXPECTED_TABLE_LEFTOVERS or seq_data_api
            or any(e.get("objtype") != "r" for e in leftovers)):
        raise ValueError("live default-ACL snapshot shape invalid")
    return baseline


def load_private_invoker_baseline() -> dict:
    baseline = json.loads(PRIVATE_INVOKER_BASELINE_PATH.read_text())
    if not isinstance(baseline, dict) or baseline.get("policy") != LIVE_POLICY:
        raise ValueError("reviewed private-invoker baseline missing")
    digest = baseline.get("digest")
    if not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{32}", digest):
        raise ValueError("invalid private-invoker digest")
    if digest != PRIVATE_INVOKER_DIGEST:
        raise ValueError("private-invoker digest pin mismatch")
    if (baseline.get("schema") != "admin_private"
            or baseline.get("owner") != "postgres"
            or baseline.get("prosecdef") is not False
            or baseline.get("proacl") is not None
            or baseline.get("extension") is not False
            or baseline.get("not_a_count_whitelist") is not True
            or "required_count" in baseline
            or "whitelisted_count" in baseline):
        raise ValueError("private-invoker baseline is a count whitelist or wrong posture")
    return baseline


def private_invoker_digest(identities) -> str:
    """Exact identity set, not a numeric whitelist."""
    if not isinstance(identities, list) or not identities:
        raise ValueError("private invoker identity baseline missing")
    if any(not isinstance(item, str) or "\n" in item or "\x00" in item for item in identities):
        raise ValueError("invalid private invoker identity")
    names = []
    for item in identities:
        if not item.endswith(")") or "(" not in item:
            raise ValueError("invalid private invoker identity")
        name = item[:item.index("(")]
        if not IDENTITY_NAME_RE.fullmatch(name):
            raise ValueError("invalid private invoker identity")
        names.append(item)
    if names != sorted(names) or len(set(names)) != len(names):
        raise ValueError("private invoker identities must be unique and sorted")
    return hashlib.md5("\n".join(names).encode("utf-8")).hexdigest()


def score_private_invokers(root: Path, baseline: dict) -> dict:
    payload = json.loads((root / "private_invoker.json").read_text())
    if not isinstance(payload, dict):
        raise ValueError("invalid private invoker snapshot")
    identities = payload.get("identities")
    digest = payload.get("digest")
    computed = private_invoker_digest(identities)
    if not isinstance(digest, str) or digest != computed:
        raise ValueError("private invoker digest does not match identities")
    matched = computed == baseline["digest"]
    return {
        "status": "PASS" if matched else "REVIEW_REQUIRED",
        "digest": computed,
        "matched": matched,
    }


def _entry_tuple(schema: str, objtype: str, entry: dict) -> tuple:
    return (
        entry["grantor"], schema, objtype,
        entry["grantee"], entry["privilege"], bool(entry["grantable"]),
    )


def application_default_state(snapshot) -> tuple[set[tuple], set[tuple]]:
    """Return (grants, empty override keys). Empty `{}` rows are first-class."""
    if not isinstance(snapshot, list):
        raise ValueError("invalid default-ACL snapshot")
    grants: set[tuple] = set()
    empty: set[tuple] = set()
    for item in snapshot:
        if not isinstance(item, dict) or item.get("grantor") != "postgres":
            continue
        schema = item.get("schema")
        objtype = item.get("objtype")
        entries = item.get("entries")
        if schema not in APP_SCHEMAS or objtype not in ("r", "S", "f") or not isinstance(entries, list):
            continue
        if not entries:
            empty.add(("postgres", schema, objtype))
            continue
        for entry in entries:
            if not isinstance(entry, dict):
                raise ValueError("invalid default-ACL entry")
            grants.add(_entry_tuple(schema, objtype, entry))
    return grants, empty


def compare_default_acls(snapshot, baseline: dict) -> dict:
    """Compare restored defaults to the live Production catalog snapshot."""
    actual, actual_empty = application_default_state(snapshot)
    forbidden_spec = baseline["forbidden"]
    forbidden = 0
    non_forbidden: set[tuple] = set()
    for grantor, schema, objtype, grantee, privilege, grantable in actual:
        spec = forbidden_spec.get(objtype, {})
        if grantee in spec.get("grantees", []) and privilege in spec.get("privileges", []):
            forbidden += 1
        else:
            non_forbidden.add((grantor, schema, objtype, grantee, privilege, grantable))
    legitimate = set()
    for entry in baseline["required_legitimate"]:
        if not isinstance(entry, dict):
            raise ValueError("invalid legitimate default-ACL entry")
        legitimate.add(_entry_tuple(entry["schema"], entry["objtype"], entry))
    expected_empty = set()
    for item in baseline.get("empty_overrides", []):
        if not isinstance(item, dict):
            raise ValueError("invalid empty-override baseline")
        expected_empty.add((item["grantor"], item["schema"], item["objtype"]))
    missing = sorted(legitimate - actual)
    unexpected = sorted(non_forbidden - legitimate)
    unexpected_empty = sorted(actual_empty - expected_empty)
    missing_empty = sorted(expected_empty - actual_empty)
    return {
        "forbidden": forbidden,
        "missing_legitimate": len(missing),
        "unexpected": len(unexpected),
        "unexpected_empty": len(unexpected_empty),
        "missing_empty": len(missing_empty),
        "missing": missing,
        "extra": unexpected,
        "extra_empty": unexpected_empty,
    }


def defaults_snapshot_from_baseline(baseline: dict) -> list[dict]:
    grouped: dict[tuple, list] = {}
    for entry in baseline["required_legitimate"]:
        key = (entry["grantor"], entry["schema"], entry["objtype"], entry["grantee"])
        grouped.setdefault(key, []).append({
            "grantor": entry["grantor"],
            "grantee": entry["grantee"],
            "privilege": entry["privilege"],
            "grantable": entry["grantable"],
        })
    rows = [
        {"grantor": grantor, "schema": schema, "objtype": objtype, "entries": entries}
        for (grantor, schema, objtype, _grantee), entries in grouped.items()
    ]
    for grantor, schema, objtype in (
        (item["grantor"], item["schema"], item["objtype"])
        for item in baseline.get("empty_overrides", [])
    ):
        rows.append({"grantor": grantor, "schema": schema, "objtype": objtype, "entries": []})
    return rows


BACKUP_ID_RE = re.compile(r"^[0-9]{8}T[0-9]{6}Z$")
ARCHIVE_SHA_RE = re.compile(r"^[a-f0-9]{64}$")


def diagnose_dump_default_acls(sql: str) -> dict:
    """Diagnostic-only dump text notes. Never backup-bound fidelity proof.

    Do not extend this into a SQL parser. Owner-grant substrings may be
    present while leftovers or forbidden grants are missing or extra.
    """
    if not isinstance(sql, str) or not sql.strip():
        raise ValueError("invalid dump SQL")
    text = re.sub(r"\s+", " ", sql).lower()
    notes = ["heuristic_cannot_prove_leftover_or_forbidden_grants"]
    if "grant all on tables to postgres" in text:
        notes.append("owner_table_grant_text_present")
    else:
        notes.append("owner_table_grant_text_absent")
    if "grant all on sequences to postgres" in text:
        notes.append("owner_sequence_grant_text_present")
    else:
        notes.append("owner_sequence_grant_text_absent")
    if "grant execute on functions to postgres" in text or "grant all on functions to postgres" in text:
        notes.append("owner_function_grant_text_present")
    else:
        notes.append("owner_function_grant_text_absent")
    return {
        "diagnostic_only": True,
        "claims_backup_fidelity": False,
        "policy": LIVE_POLICY,
        "notes": notes,
    }


dump_replays_live_default_acls = diagnose_dump_default_acls


def archive_identity_bindings(payload: dict) -> dict | None:
    """Return pinned identity fields, or None when any required binding is missing."""
    if not isinstance(payload, dict):
        return None
    archive_id, archive_sha = payload.get("archive_id"), payload.get("archive_sha256")
    recovery_ref, ledger = payload.get("recovery_ref"), payload.get("ledger_digest")
    source = payload.get("source_commit")
    if not (isinstance(archive_id, str) and BACKUP_ID_RE.fullmatch(archive_id)
            and isinstance(archive_sha, str) and ARCHIVE_SHA_RE.fullmatch(archive_sha)
            and recovery_ref == RECOVERY_REF
            and ledger == LEDGER
            and isinstance(source, str) and SOURCE_COMMIT_RE.fullmatch(source)
            and source == REVIEWED_RESTORE_SOURCE):
        return None
    return {
        "archive_id": archive_id,
        "archive_sha256": archive_sha,
        "recovery_ref": recovery_ref,
        "ledger_digest": ledger,
        "source_commit": source,
    }


def public_rpc_grant_exposure(db: dict) -> str:
    """Data API grant posture for public and admin_private functions.

    Completes the non-admin RPC grant review from existing live counters.
    Not a per-function purpose inventory.
    """
    if (
        db["public_function_public_execute"] == 0
        and db["public_function_anon_or_authenticated"] == 0
        and db["admin_rpc_anon_or_authenticated"] == 0
        and db["admin_rpc_unexpected_acl_grantee"] == 0
        and db["admin_private_effective_unauthorised"] == 0
    ):
        return "PASS"
    return "REVIEW_REQUIRED"


def backup_bound_acl_status(root: Path, *, default_ok: bool, private_ok: bool, db_ok: bool) -> str:
    """PASS only with live ACL fidelity and SHA-verified archive-byte evidence.

    Caller-populated booleans are not proof. Review must be
    review_mode=verified_archive with archive_bytes_verified, matching
    archive_bytes_sha256, schema_sql_sha256 and extracted DDL members.
    Missing digest, ledger, recovery ref, restore source, archive identity,
    or any live security/private/default mismatch stays REVIEW_REQUIRED.
    """
    if not (default_ok and private_ok and db_ok):
        return "REVIEW_REQUIRED"
    selected_path = root / "selected_archive.json"
    review_path = root / "archive_review.json"
    if not selected_path.exists() or not review_path.exists():
        return "REVIEW_REQUIRED"
    selected = json.loads(selected_path.read_text())
    review = json.loads(review_path.read_text())
    selected_bind = archive_identity_bindings(selected)
    review_bind = archive_identity_bindings(review)
    if selected_bind is None or review_bind is None:
        if isinstance(selected, dict) and isinstance(review, dict):
            selected_id, selected_sha = selected.get("archive_id"), selected.get("archive_sha256")
            if selected_id is not None and not (
                    isinstance(selected_id, str) and BACKUP_ID_RE.fullmatch(selected_id)
                    and isinstance(selected_sha, str) and ARCHIVE_SHA_RE.fullmatch(selected_sha)):
                raise ValueError("invalid selected archive identity")
        elif not isinstance(selected, dict) or not isinstance(review, dict):
            raise ValueError("invalid archive review evidence")
        return "REVIEW_REQUIRED"
    if selected_bind != review_bind:
        return "REVIEW_REQUIRED"
    if (review.get("policy") != LIVE_POLICY
            or review.get("private_invoker_digest") != PRIVATE_INVOKER_DIGEST
            or review.get("acl_effect_reviewed") is not True
            or review.get("matches_live_baseline") is not True
            or review.get("review_mode") != "verified_archive"
            or review.get("archive_bytes_verified") is not True
            or review.get("diagnostic_only") is not False
            or review.get("archive_bytes_sha256") != review_bind["archive_sha256"]
            or not isinstance(review.get("schema_sql_sha256"), str)
            or not ARCHIVE_SHA_RE.fullmatch(review.get("schema_sql_sha256") or "")
            or sorted(review.get("extracted_members") or []) != [
                "history_schema.sql", "roles.sql", "schema.sql",
            ]):
        return "REVIEW_REQUIRED"
    return "PASS"


def archive_acl_review_stub(sql: str, archive_id: str, archive_sha: str, source_commit: str) -> dict:
    """Hash-only dump diagnostic stub. Never backup-bound PASS."""
    if not (BACKUP_ID_RE.fullmatch(archive_id) and ARCHIVE_SHA_RE.fullmatch(archive_sha)
            and SOURCE_COMMIT_RE.fullmatch(source_commit)):
        raise ValueError("invalid archive review identity")
    diagnostic = diagnose_dump_default_acls(sql)
    return {
        "policy": LIVE_POLICY,
        "archive_id": archive_id,
        "archive_sha256": archive_sha,
        "acl_effect_reviewed": False,
        "matches_live_baseline": False,
        "status": "REVIEW_REQUIRED",
        "private_invoker_digest": PRIVATE_INVOKER_DIGEST,
        "ledger_digest": LEDGER,
        "recovery_ref": RECOVERY_REF,
        "source_commit": source_commit,
        "diagnostic_only": True,
        "claims_backup_fidelity": False,
        "dump_acl": diagnostic,
    }


def collect_inventory(fetch_page) -> dict:
    """Explicitly follow service continuation tokens until a final page.

    Never accept a truncated/malformed/repeated page as complete. S3 is live,
    not a point-in-time evidence snapshot; duplicate keys require review.
    """
    keys: set[str] = set()
    tokens: set[str] = set()
    token = None
    pages = 0
    while True:
        page = fetch_page(token)
        if not isinstance(page, dict) or type(page.get("IsTruncated")) is not bool:
            raise ValueError("missing list truncation metadata")
        contents = page.get("Contents", [])
        count = page.get("KeyCount")
        if contents is None and count == 0:
            contents = []
        if not isinstance(contents, list) or type(count) is not int or count != len(contents):
            raise ValueError("invalid list page count")
        pages += 1
        for obj in contents:
            key = obj.get("Key") if isinstance(obj, dict) else None
            if not isinstance(key, str) or not key.startswith("cases/") or key in keys:
                raise ValueError("invalid or duplicate list key")
            keys.add(key)
        next_token = page.get("NextContinuationToken")
        if not page["IsTruncated"]:
            if next_token is not None:
                raise ValueError("unexpected final continuation token")
            return {"complete": True, "page_count": pages, "keys": sorted(keys)}
        if not isinstance(next_token, str) or not next_token or next_token in tokens:
            raise ValueError("missing or repeated continuation token")
        tokens.add(next_token)
        token = next_token


def list_evidence(bucket: str, region: str) -> dict:
    def fetch_page(token):
        cmd = [
            "aws", "s3api", "list-objects-v2", "--bucket", bucket,
            "--prefix", "cases/", "--region", region,
            "--max-keys", "1000", "--no-paginate", "--output", "json",
        ]
        if token is not None:
            cmd.extend(["--continuation-token", token])
        result = subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=120)
        return json.loads(result.stdout)

    return collect_inventory(fetch_page)


def score(root: Path, bucket: str) -> dict:
    ledger = json.loads((root / "ledger.json").read_text())
    if (not isinstance(ledger, dict) or ledger.get("digest") != LEDGER
            or ledger.get("row_count") != 42
            or ledger.get("policy") != "current_overlay_baseline"
            or ledger.get("head") != HEAD
            or ledger.get("migration_aligned") is not True):
        raise ValueError("restored ledger not verified")
    db = json.loads((root / "db.json").read_text())
    if not isinstance(db, dict) or set(db) != DB_FIELDS or any(type(v) is not int or v < 0 for v in db.values()):
        raise ValueError("invalid aggregate response")
    cron = int((root / "cron.txt").read_text())
    net = int((root / "net.txt").read_text())
    if cron < 0 or net < 0:
        raise ValueError("invalid job count")
    raw = json.loads((root / "objects.json").read_text())
    if (not isinstance(raw, dict) or set(raw) != {"complete", "page_count", "keys"}
            or raw["complete"] is not True or type(raw["page_count"]) is not int or raw["page_count"] < 1
            or not isinstance(raw["keys"], list)
            or not all(isinstance(x, str) and x.startswith("cases/") for x in raw["keys"])
            or len(set(raw["keys"])) != len(raw["keys"])):
        raise ValueError("invalid or incomplete inventory response")
    objects = set(raw["keys"])
    with (root / "refs.csv").open(newline="") as file:
        rows = list(csv.reader(file))
    if any(len(row) != 3 or row[2] not in ("t", "f") for row in rows):
        raise ValueError("invalid reference response")
    refs = {r[1] for r in rows if r[0] == bucket and r[1].startswith("cases/")}
    invalid = sum(r[0] != bucket or not r[1].startswith("cases/") for r in rows)
    missing, extra = len(refs - objects), len(objects - refs)
    security_ok = (
        db["public_tables"] > 0 and db["public_tables"] == db["public_tables_with_rls"]
        and db["migration_records"] == 42
        and db["admin_required_roles_present"] == 3
        and db["admin_prefixed_rpc_count"] > 1
        and db["admin_identity_id_v1_present"] == 1
        and not any(db[k] for k in ZERO_REQUIRED)
        and cron == 0 and net == 0
    )
    private_invoker = score_private_invokers(root, load_private_invoker_baseline())
    private_ok = private_invoker["matched"]
    defaults = json.loads((root / "defaults.json").read_text())
    default_acl = compare_default_acls(defaults, load_default_acl_baseline())
    default_ok = (
        default_acl["forbidden"] == 0
        and default_acl["missing_legitimate"] == 0
        and default_acl["unexpected"] == 0
        and default_acl["unexpected_empty"] == 0
        and default_acl["missing_empty"] == 0
    )
    db_ok = security_ok and private_ok and default_ok
    backup_bound = backup_bound_acl_status(
        root, default_ok=default_ok, private_ok=private_ok, db_ok=db_ok,
    )
    inventory_ok = not (invalid or missing or extra or db["storage_metadata"])
    zero = not rows and not objects and db["storage_metadata"] == 0
    return {
        "database_automatic_checks": "PASS" if db_ok else "REVIEW_REQUIRED",
        "restored_ledger": "PASS",
        "default_acl": {
            "status": "LIVE_BASELINE_MATCH_ONLY" if default_ok else "REVIEW_REQUIRED",
            "backup_bound_fidelity": backup_bound,
            "forbidden": default_acl["forbidden"],
            "missing_legitimate": default_acl["missing_legitimate"],
            "unexpected": default_acl["unexpected"],
            "unexpected_empty": default_acl["unexpected_empty"],
        },
        "database": db,
        "private_invoker": {
            "status": private_invoker["status"],
            "digest": private_invoker["digest"],
        },
        "visible_active_cron_jobs": cron,
        "visible_pending_pg_net_requests": net,
        "inventory": {
            "status": "PASS_REFERENCE_ONLY" if inventory_ok else "REVIEW_REQUIRED",
            "list_pages": raw["page_count"],
            "restored_version_rows": len(rows),
            "references_with_content_sha256": sum(r[2] == "t" for r in rows),
            "live_listed_keys": len(objects),
            "invalid_bucket_or_prefix_references": invalid,
            "missing_references": missing,
            "unreferenced_live_keys": extra,
            "bytes": "NOT_APPLICABLE" if zero else "NOT_VERIFIED",
        },
        "external_inhibition_and_rpc_scope": "REVIEW_REQUIRED",
        "external_inhibition_and_rpc_review": {
            "status": "REVIEW_REQUIRED",
            "admin_prefixed_rpc": "LIVE_SCORED",
            "non_admin_public_rpc_grants": public_rpc_grant_exposure(db),
            "non_admin_public_rpc_inventory": "ISSUE_672_FIVE_GROUP_MATCH",
            "recovery_dashboard_auth_edge": "DISABLED_OR_ABSENT",
            "vercel_develop_preview_supabase": "CANONICAL_DEV_ONLY",
            "vercel_production_and_generic_preview": "NOT_INDEPENDENTLY_VERIFIED",
            "dev_mcp_lists_recovery": False,
            "stripe_retell_resend_recovery_bindings": "REVIEW_REQUIRED",
            "evidence_bytes": "NOT_VERIFIED",
            "full_service_rto": "NOT_VERIFIED",
            "cleanup": "NOT_APPROVED",
            "source": "issue_672_2026-12-30",
        },
        "production_security_residuals": {
            "status": "OUTSTANDING",
            "finding": "G-B15",
            "public_table_default_leftovers": {
                "privileges": ["TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"],
                "grantees": ["anon", "authenticated", "service_role"],
                "schema": "public",
                "objtype": "r",
                "note": "Outstanding Production security residual. Restore-fidelity leftovers, not a restore defect.",
            },
            "public_table_existing_non_dml": {
                "status": "LIVE_SCORED",
                "metric": "public_table_anon_or_authenticated_non_dml",
                "count": db["public_table_anon_or_authenticated_non_dml"],
                "zero_required": False,
                "privileges": ["TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"],
                "note": "Recovery-catalog count is not independent live Production proof. Do not infer severity from the default snapshot.",
            },
            "non_admin_public_rpc_grants": public_rpc_grant_exposure(db),
            "recovery_provider_and_auth_hooks": "REVIEW_REQUIRED",
        },
        "full_service_rto": "NOT_VERIFIED",
        "database_writes": False,
        "evidence_bytes_read": False,
        "overall": "REVIEW_REQUIRED",
    }


def main():
    try:
        if len(sys.argv) == 5 and sys.argv[1] == "list":
            # Called only with private mktemp output path by the operator shell.
            result = list_evidence(sys.argv[3], sys.argv[4])
            Path(sys.argv[2]).write_text(json.dumps(result))
            return 0
        if len(sys.argv) == 3 and sys.argv[1] == "dump-acl":
            report = diagnose_dump_default_acls(Path(sys.argv[2]).read_text())
            print(json.dumps(report, indent=2, sort_keys=True))
            return 0
        if len(sys.argv) == 6 and sys.argv[1] == "archive-review-stub":
            report = archive_acl_review_stub(
                Path(sys.argv[2]).read_text(), sys.argv[3], sys.argv[4], sys.argv[5],
            )
            print(json.dumps(report, indent=2, sort_keys=True))
            return 0
        if len(sys.argv) != 3:
            raise ValueError("wrong arguments")
        report = score(Path(sys.argv[1]), sys.argv[2])
        print(json.dumps(report, indent=2, sort_keys=True))
        if report["database_automatic_checks"] != "PASS" or report["inventory"]["status"] != "PASS_REFERENCE_ONLY":
            return 2
        return 0
    except (OSError, ValueError, TypeError, KeyError, IndexError, subprocess.SubprocessError):
        print("STOP: Invalid, incomplete or missing private validation results", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
