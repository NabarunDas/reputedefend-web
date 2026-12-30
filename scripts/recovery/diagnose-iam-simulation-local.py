#!/usr/bin/env python3
"""CloudShell-local IAM simulation diagnostic. Does not change policies.

Runs one SimulatePrincipalPolicy action/resource pair at a time and reports
EvalDecision, matched statement SIDs, and MissingContextValues.

Does not GetObject, HeadObject, or copy evidence bytes.
Does not create, attach, or broaden IAM permissions.
Simulation remains diagnostic-only; it is not effective least-privilege proof.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

ACCOUNT = "337909767363"
APPROVED_RECOVERY_ROLE = "ProfileRelaunchStep22BRecoveryExecution"
EVIDENCE_BUCKET = "profilerelaunch-evidence-prod-euw2-337909767363"
EVIDENCE_PREFIX = "cases/"
BACKUP_BUCKET = "profilerelaunch-prod-db-backups-euw2-20261005"
OBJECT_ACTIONS = (
    "s3:GetObject",
    "s3:GetObjectVersion",
    "s3:PutObject",
    "s3:DeleteObject",
    "s3:DeleteObjectVersion",
    "s3:RestoreObject",
    "s3:ReplicateObject",
    "s3:PutObjectAcl",
)


def fail(reason: str, extra: dict[str, object] | None = None) -> None:
    payload = {"status": "BLOCKED", "reason": reason}
    if extra:
        payload.update(extra)
    json.dump(payload, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")
    raise SystemExit(2)


def caller_identity() -> str:
    raw = subprocess.check_output(
        ["aws", "sts", "get-caller-identity", "--query", "Arn", "--output", "text"],
        text=True,
    )
    return raw.strip()


def simulate(policy_arn: str, action: str, resource: str, context: list[tuple[str, str]] | None) -> dict[str, object]:
    payload: dict[str, object] = {
        "PolicySourceArn": policy_arn,
        "ActionNames": [action],
        "ResourceArns": [resource],
    }
    if context:
        payload["ContextEntries"] = [
            {"ContextKeyName": key, "ContextKeyValues": [value], "ContextKeyType": "string"}
            for key, value in context
        ]
    cmd = [
        "aws",
        "iam",
        "simulate-principal-policy",
        "--cli-input-json",
        json.dumps(payload, separators=(",", ":")),
        "--output",
        "json",
    ]
    raw = subprocess.check_output(cmd, text=True)
    return json.loads(raw or "{}")


def summarize_eval(data: dict[str, object], action: str, resource: str) -> dict[str, object]:
    missing: list[str] = []
    matched: list[str] = []
    decision = ""
    for item in data.get("EvaluationResults") or []:
        if (item.get("EvalActionName") or "").lower() != action.lower():
            continue
        specifics = item.get("ResourceSpecificResults") or []
        chosen = item
        for spec in specifics:
            if spec.get("EvalResourceName") == resource:
                chosen = spec
                break
        if chosen is item and item.get("EvalResourceName") not in (resource, "*", None, ""):
            continue
        decision = (
            chosen.get("EvalResourceDecision")
            or chosen.get("EvalDecision")
            or item.get("EvalDecision")
            or ""
        ).lower()
        missing = list(chosen.get("MissingContextValues") or item.get("MissingContextValues") or [])
        for stmt in chosen.get("MatchedStatements") or item.get("MatchedStatements") or []:
            sid = stmt.get("SourcePolicyId") or stmt.get("SourcePolicyType") or ""
            start = (stmt.get("StartPosition") or {}).get("Line")
            matched.append(f"{sid}:{start}" if start is not None else sid)
        break
    return {
        "action": action,
        "resource": resource,
        "decision": decision or "missing-evaluation",
        "missing_context": missing,
        "matched_statements": matched,
    }


def identity_listbucket_conditions(role: str) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    inline = json.loads(
        subprocess.check_output(
            ["aws", "iam", "list-role-policies", "--role-name", role, "--output", "json"],
            text=True,
        )
    )
    for name in inline.get("PolicyNames") or []:
        body = json.loads(
            subprocess.check_output(
                ["aws", "iam", "get-role-policy", "--role-name", role, "--policy-name", name, "--output", "json"],
                text=True,
            )
        )
        document = body.get("PolicyDocument") or {}
        if isinstance(document, str):
            document = json.loads(document)
        for stmt in document.get("Statement") or []:
            actions = stmt.get("Action") or []
            if isinstance(actions, str):
                actions = [actions]
            if "s3:ListBucket" not in actions:
                continue
            condition = stmt.get("Condition") or {}
            prefix_values = []
            for operator, keys in condition.items():
                if not isinstance(keys, dict):
                    continue
                if "s3:prefix" in keys:
                    values = keys["s3:prefix"]
                    prefix_values.append({"operator": operator, "values": values if isinstance(values, list) else [values]})
            rows.append(
                {
                    "policy": name,
                    "sid": stmt.get("Sid"),
                    "effect": stmt.get("Effect"),
                    "resource": stmt.get("Resource"),
                    "s3_prefix": prefix_values,
                    "condition_keys": sorted(
                        {
                            key
                            for keys in condition.values()
                            if isinstance(keys, dict)
                            for key in keys
                        }
                    ),
                }
            )
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    try:
        caller = caller_identity()
    except subprocess.CalledProcessError:
        fail("caller-identity-failed")
    if caller == f"arn:aws:iam::{ACCOUNT}:root":
        fail("iam-root")
    if not (
        caller.startswith(f"arn:aws:sts::{ACCOUNT}:assumed-role/{APPROVED_RECOVERY_ROLE}/")
        and caller.count("/") == 2
    ):
        fail("unapproved-caller")
    policy_arn = f"arn:aws:iam::{ACCOUNT}:role/{APPROVED_RECOVERY_ROLE}"
    evidence_bucket = os.environ.get("STEP22B_EVIDENCE_BUCKET", EVIDENCE_BUCKET)
    evidence_prefix = os.environ.get("STEP22B_EVIDENCE_PREFIX", EVIDENCE_PREFIX)
    backup_bucket = os.environ.get("STEP22B_BACKUP_BUCKET", BACKUP_BUCKET)
    evidence_arn = f"arn:aws:s3:::{evidence_bucket}"
    backup_arn = f"arn:aws:s3:::{backup_bucket}"
    object_resources = [f"{evidence_arn}/*", f"{evidence_arn}/{evidence_prefix}*"]
    probes = [
        ("evidence-list-no-context", "s3:ListBucket", evidence_arn, None),
        ("evidence-list-cases", "s3:ListBucket", evidence_arn, [("s3:prefix", evidence_prefix)]),
        ("evidence-list-cases-noslash", "s3:ListBucket", evidence_arn, [("s3:prefix", evidence_prefix.rstrip("/"))]),
        ("evidence-list-cases-star", "s3:ListBucket", evidence_arn, [("s3:prefix", f"{evidence_prefix}*")]),
        ("evidence-list-cases-delimiter", "s3:ListBucket", evidence_arn, [("s3:prefix", evidence_prefix), ("s3:delimiter", "/")]),
        ("evidence-list-other", "s3:ListBucket", evidence_arn, [("s3:prefix", "other/")]),
        ("evidence-location", "s3:GetBucketLocation", evidence_arn, None),
        ("backup-list-completed", "s3:ListBucket", backup_arn, [("s3:prefix", "completed/")]),
        ("backup-list-backups", "s3:ListBucket", backup_arn, [("s3:prefix", "backups/")]),
        ("backup-location", "s3:GetBucketLocation", backup_arn, None),
    ]
    for action in OBJECT_ACTIONS:
        for resource in object_resources:
            suffix = "star" if resource.endswith("/*") and not resource.endswith(f"/{evidence_prefix}*") else "prefix"
            probes.append((f"evidence-{action.split(':', 1)[1].lower()}-{suffix}", action, resource, None))
    results = []
    for name, action, resource, context in probes:
        try:
            raw = simulate(policy_arn, action, resource, context)
        except subprocess.CalledProcessError as exc:
            results.append(
                {
                    "probe": name,
                    "action": action,
                    "resource": resource,
                    "decision": "simulate-failed",
                    "missing_context": [],
                    "matched_statements": [],
                    "error": (exc.stderr or "")[:200] if isinstance(exc.stderr, str) else "simulate-failed",
                }
            )
            continue
        row = summarize_eval(raw, action, resource)
        row["probe"] = name
        row["context_keys"] = [key for key, _ in context] if context else []
        results.append(row)
    try:
        conditions = identity_listbucket_conditions(APPROVED_RECOVERY_ROLE)
    except subprocess.CalledProcessError:
        conditions = []
    payload = {
        "status": "DIAGNOSTIC_ONLY",
        "note": (
            "One action and one resource per simulation. Missing context and "
            "identity-policy ListBucket conditions are reported. This does not "
            "broaden IAM and is not effective inventory-only proof."
        ),
        "caller_role": APPROVED_RECOVERY_ROLE,
        "probes": results,
        "identity_listbucket": conditions,
    }
    json.dump(payload, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")
    raise SystemExit(0)


if __name__ == "__main__":
    main()
