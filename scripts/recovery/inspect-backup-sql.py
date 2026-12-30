#!/usr/bin/env python3
"""Private Production backup SQL inspection for Step 22B preflight.

Scans dump members for executable outbound calls, scheduled jobs, unreviewed
extensions, dangerous COPY targets and provider-secret shapes. Findings are
file, line, category and id only. Matched text is never printed. Fail closed
on anything that is not on the reviewed allowlist.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

REQUIRED_FILES = (
    "roles.sql",
    "schema.sql",
    "data.sql",
    "history_schema.sql",
    "history_data.sql",
)

ALLOWED_EXTENSIONS = frozenset(
    {
        "plpgsql",
        "uuid-ossp",
        "pgcrypto",
        "pg_stat_statements",
        "pg_graphql",
        "pg_trgm",
        "btree_gin",
        "btree_gist",
        "citext",
        "pgjwt",
        "pgsodium",
        "supabase_vault",
        "pg_jsonschema",
        "hypopg",
        "index_advisor",
        "unaccent",
        "fuzzystrmatch",
        "intarray",
        "ltree",
        "hstore",
        "tablefunc",
        "moddatetime",
        "pg_prewarm",
        "pg_visibility",
        "amcheck",
        "pageinspect",
        "pgrowlocks",
        "pgcrypto",
        "pg_stat_monitor",
    }
)

BLOCKED_EXTENSIONS = frozenset(
    {
        "pg_cron",
        "pg_net",
        "http",
        "dblink",
        "postgres_fdw",
        "file_fdw",
        "mysql_fdw",
        "tds_fdw",
        "oracle_fdw",
        "plpython3u",
        "plpythonu",
        "plperlu",
        "pltclu",
        "wrappers",
    }
)

DANGEROUS_COPY_RELATIONS = frozenset(
    {
        "cron.job",
        "cron.job_run_details",
        "net.http_request_queue",
        "net._http_response",
        "supabase_functions.hooks",
        "vault.secrets",
        "vault.decrypted_secrets",
    }
)

OUTBOUND_PATTERNS: tuple[tuple[str, str, str], ...] = (
    ("scheduled_jobs", "pg_cron", r"\bpg_cron\b"),
    ("scheduled_jobs", "cron_schedule", r"\bcron\.schedule\b"),
    ("scheduled_jobs", "cron_unschedule", r"\bcron\.unschedule\b"),
    ("scheduled_jobs", "cron_alter_job", r"\bcron\.alter_job\b"),
    ("scheduled_jobs", "cron_job_relation", r"\bcron\.job\b"),
    ("outbound_http", "pg_net", r"\bpg_net\b"),
    ("outbound_http", "net_http", r"\bnet\.http"),
    ("outbound_http", "extensions_http", r"\bextensions\.http\b"),
    ("outbound_http", "http_request", r"\bhttp_(?:get|post|put|delete|request)\s*\("),
    ("outbound_http", "dblink", r"\bdblink\b"),
    ("outbound_http", "postgres_fdw", r"\bpostgres_fdw\b"),
    ("outbound_http", "supabase_functions_hooks", r"\bsupabase_functions\.hooks\b"),
)

SECRET_PATTERNS: tuple[tuple[str, str], ...] = (
    ("stripe_key", r"\b(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9]{16,}\b"),
    ("stripe_webhook", r"\bwhsec_[A-Za-z0-9]{16,}\b"),
    ("resend_key", r"\bre_[A-Za-z0-9_-]{16,}\b"),
    ("google_oauth_client_secret", r"\bGOCSPX-[A-Za-z0-9_-]{10,}\b"),
    ("aws_access_key_id", r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    ("jwt", r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
    ("supabase_api_key", r"\bsb_(?:publishable|secret)_[A-Za-z0-9_-]{16,}\b"),
    ("github_token", r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"),
    ("private_key_block", r"-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----"),
    ("postgres_url_password", r"\bpostgres(?:ql)?://[^\s:@/]+:[^\s@/]+@"),
    ("basic_auth_url", r"\bhttps://[^\s:@/]+:[^\s@/]+@"),
)

LOG_MIN_GRANT = re.compile(
    r'^GRANT\s+SET\s+ON\s+PARAMETER\s+"log_min_messages"\s+TO\s+[^;\r\n]+;\s*$',
    re.IGNORECASE,
)
COPY_RE = re.compile(
    r"^COPY\s+(?P<name>(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*)(?:\.(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*))?)\s*\(",
    re.IGNORECASE,
)
EXTENSION_RE = re.compile(
    r"CREATE\s+EXTENSION\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:\"([^\"]+)\"|'([^']+)'|([A-Za-z0-9_-]+))",
    re.IGNORECASE,
)
IDENT_UNQUOTE = re.compile(r'^"(.*)"$')


def unquote_ident(value: str) -> str:
    value = value.strip()
    match = IDENT_UNQUOTE.fullmatch(value)
    if match:
        return match.group(1).replace('""', '"')
    return value.lower()


def relation_name(raw: str) -> str:
    parts = [unquote_ident(part) for part in raw.split(".")]
    return ".".join(parts)


def strip_sql_comments(text: str) -> str:
    without_block = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    lines = []
    for line in without_block.splitlines(keepends=True):
        if "--" in line:
            in_single = False
            in_double = False
            out = []
            index = 0
            while index < len(line):
                ch = line[index]
                nxt = line[index + 1] if index + 1 < len(line) else ""
                if ch == "'" and not in_double:
                    in_single = not in_single
                    out.append(ch)
                elif ch == '"' and not in_single:
                    in_double = not in_double
                    out.append(ch)
                elif ch == "-" and nxt == "-" and not in_single and not in_double:
                    out.append("\n" if line.endswith("\n") else "")
                    break
                else:
                    out.append(ch)
                index += 1
            lines.append("".join(out))
        else:
            lines.append(line)
    return "".join(lines)


def finding(file: str, line: int, category: str, ident: str, reviewed: bool) -> dict[str, object]:
    return {
        "file": file,
        "line": line,
        "category": category,
        "id": ident,
        "reviewed": reviewed,
    }


def reviewed_roles_grant(path: Path) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    reviewed: list[dict[str, object]] = []
    unreviewed: list[dict[str, object]] = []
    if len(lines) != 15:
        unreviewed.append(
            finding("roles.sql", 1, "roles_shape", "roles_sql_line_count", False)
        )
        return reviewed, unreviewed
    if not LOG_MIN_GRANT.fullmatch(lines[12].strip()):
        unreviewed.append(
            finding("roles.sql", 13, "roles_shape", "roles_sql_logging_grant", False)
        )
        return reviewed, unreviewed
    mentions = sum("log_min_messages" in line.lower() for line in lines)
    if mentions != 1:
        unreviewed.append(
            finding("roles.sql", 13, "roles_shape", "roles_sql_logging_grant_count", False)
        )
        return reviewed, unreviewed
    reviewed.append(
        finding("roles.sql", 13, "roles_shape", "roles_logging_grant", True)
    )
    return reviewed, unreviewed


def scan_file(path: Path) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    reviewed: list[dict[str, object]] = []
    unreviewed: list[dict[str, object]] = []
    raw = path.read_text(encoding="utf-8", errors="replace")
    if path.name == "roles.sql":
        extra_reviewed, extra_unreviewed = reviewed_roles_grant(path)
        reviewed.extend(extra_reviewed)
        unreviewed.extend(extra_unreviewed)
    masked = strip_sql_comments(raw)
    lines = masked.splitlines()
    for number, line in enumerate(lines, 1):
        copy_match = COPY_RE.match(line.strip())
        if copy_match:
            rel = relation_name(copy_match.group("name"))
            if rel in DANGEROUS_COPY_RELATIONS:
                category = "provider_secrets" if rel.startswith("vault.") else (
                    "scheduled_jobs" if rel.startswith("cron.") else "outbound_http"
                )
                unreviewed.append(finding(path.name, number, category, f"copy_{rel}", False))
        for ext in EXTENSION_RE.findall(line):
            name = next(part for part in ext if part).lower()
            if name in BLOCKED_EXTENSIONS:
                category = "scheduled_jobs" if name == "pg_cron" else "outbound_http"
                unreviewed.append(finding(path.name, number, category, f"extension_{name}", False))
            elif name not in ALLOWED_EXTENSIONS:
                unreviewed.append(
                    finding(path.name, number, "unreviewed_extension", f"extension_{name}", False)
                )
        for category, ident, pattern in OUTBOUND_PATTERNS:
            if re.search(pattern, line, re.IGNORECASE):
                if path.name == "roles.sql" and ident == "roles_logging_grant":
                    continue
                unreviewed.append(finding(path.name, number, category, ident, False))
        for ident, pattern in SECRET_PATTERNS:
            if re.search(pattern, line):
                unreviewed.append(
                    finding(path.name, number, "provider_secrets", ident, False)
                )
    return reviewed, unreviewed


def inspect_dir(directory: Path) -> dict[str, object]:
    reviewed: list[dict[str, object]] = []
    unreviewed: list[dict[str, object]] = []
    missing = [name for name in REQUIRED_FILES if not (directory / name).is_file()]
    if missing:
        unreviewed.append(
            finding(missing[0], 1, "archive_members", "missing_" + missing[0], False)
        )
    for name in REQUIRED_FILES:
        path = directory / name
        if not path.is_file():
            continue
        file_reviewed, file_unreviewed = scan_file(path)
        reviewed.extend(file_reviewed)
        unreviewed.extend(file_unreviewed)
    # Deduplicate identical line hits from overlapping patterns.
    def key(item: dict[str, object]) -> tuple[object, ...]:
        return (item["file"], item["line"], item["category"], item["id"], item["reviewed"])

    reviewed = [item for i, item in enumerate(reviewed) if key(item) not in {key(x) for x in reviewed[:i]}]
    unreviewed = [item for i, item in enumerate(unreviewed) if key(item) not in {key(x) for x in unreviewed[:i]}]
    status = "PASS" if not unreviewed else "BLOCKED"
    return {
        "status": status,
        "reviewed": reviewed,
        "unreviewed": unreviewed,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", required=True, help="Directory containing extracted dump members")
    args = parser.parse_args()
    directory = Path(args.dir)
    if not directory.is_dir():
        print(json.dumps({"status": "BLOCKED", "reviewed": [], "unreviewed": [
            finding(".", 1, "archive_members", "missing_extract_dir", False)
        ]}))
        raise SystemExit(2)
    result = inspect_dir(directory)
    json.dump(result, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")
    raise SystemExit(0 if result["status"] == "PASS" else 2)


if __name__ == "__main__":
    main()
