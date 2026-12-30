#!/usr/bin/env python3
"""Validate an operator-supplied official Supabase CA certificate.

The certificate must be downloaded from the approved recovery project's
Database Settings SSL panel, not taken from the TLS handshake.
Never disable verification. Never trust a certificate merely because the
remote endpoint presented it.

A subject or issuer containing "Supabase" is not proof of authenticity.
The DER SHA-256 fingerprint must equal the independently verified official
Supabase prod-ca-2021 CA pin. Missing or mismatched fingerprints are rejected.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

# Independently retrieved from
# https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
# (Supabase Root 2021 CA). Mandatory in preflight and restore.
PINNED_OFFICIAL_SUPABASE_CA_SHA256 = (
    "807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"
)


def run_openssl(args: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["openssl", *args],
        check=False,
        capture_output=True,
        text=True,
    )


def fail(reason: str) -> dict[str, object]:
    return {"ok": False, "reason": reason}


def validate(path: Path, expected_sha256: str | None) -> dict[str, object]:
    if not path.is_file() or path.is_symlink():
        return fail("ca-file-missing")
    raw = path.read_bytes()
    if not raw.strip():
        return fail("ca-file-empty")
    text = raw.decode("utf-8", errors="replace")
    if "PRIVATE KEY" in text.upper():
        return fail("ca-file-contains-private-key")
    if "BEGIN CERTIFICATE" not in text:
        return fail("ca-file-not-pem")
    if text.count("BEGIN CERTIFICATE") != 1:
        return fail("ca-file-not-single-cert")

    parsed = run_openssl(["x509", "-inform", "PEM", "-in", str(path), "-noout", "-subject", "-issuer"])
    if parsed.returncode != 0:
        return fail("ca-file-unreadable")

    extensions = run_openssl(
        ["x509", "-inform", "PEM", "-in", str(path), "-noout", "-text"]
    )
    if extensions.returncode != 0:
        return fail("ca-file-unreadable")
    body = extensions.stdout or ""
    if "CA:TRUE" not in body.upper().replace(" ", ""):
        return fail("ca-file-not-ca")

    binary = subprocess.run(
        ["openssl", "x509", "-inform", "PEM", "-in", str(path), "-outform", "DER"],
        check=False,
        capture_output=True,
    )
    if binary.returncode != 0 or not binary.stdout:
        return fail("ca-file-der-failed")
    digest = hashlib.sha256(binary.stdout).hexdigest()

    if expected_sha256 and expected_sha256.lower() != PINNED_OFFICIAL_SUPABASE_CA_SHA256:
        return fail("ca-fingerprint-mismatch")
    if digest != PINNED_OFFICIAL_SUPABASE_CA_SHA256:
        return fail("ca-fingerprint-mismatch")

    subject_line = next((line.strip() for line in (parsed.stdout or "").splitlines() if line.lower().startswith("subject")), "")
    issuer_line = next((line.strip() for line in (parsed.stdout or "").splitlines() if line.lower().startswith("issuer")), "")
    return {
        "ok": True,
        "path": str(path.resolve()),
        "sha256": digest,
        "subject": subject_line,
        "issuer": issuer_line,
        "source": "operator-supplied-official-supabase-ca",
        "pin": PINNED_OFFICIAL_SUPABASE_CA_SHA256,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", required=True)
    parser.add_argument("--expected-sha256", default="")
    args = parser.parse_args()
    result = validate(Path(args.file), args.expected_sha256.strip() or None)
    json.dump(result, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")
    raise SystemExit(0 if result.get("ok") else 2)


if __name__ == "__main__":
    main()
