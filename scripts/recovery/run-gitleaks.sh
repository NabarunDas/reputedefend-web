#!/usr/bin/env bash
# Scan the working tree and git history with Gitleaks. Never print secret values.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
GITLEAKS_VERSION="${GITLEAKS_VERSION:-8.24.3}"
REPORT_DIR="${GITLEAKS_REPORT_DIR:-$(mktemp -d)}"
GITLEAKS_BIN="${GITLEAKS_BIN:-}"

summarize() {
  python3 - "$1" "$2" <<'PY'
import json, sys

def load(path):
    try:
        data = json.load(open(path, encoding="utf-8"))
    except FileNotFoundError:
        return []
    return data if isinstance(data, list) else []

rows = []
for path in sys.argv[1:]:
    for item in load(path):
        if not isinstance(item, dict):
            continue
        rows.append({
            "rule": item.get("RuleID") or item.get("Description") or "unknown",
            "file": item.get("File") or item.get("Path") or "",
            "line": item.get("StartLine") or 0,
        })
if rows:
    print("GITLEAKS_FINDINGS", len(rows), file=sys.stderr)
    for row in rows:
        print(f"{row['file']}:{row['line']}:{row['rule']}", file=sys.stderr)
    raise SystemExit(1)
print("PASS: gitleaks tree and history (redacted, no findings)")
PY
}

install_gitleaks() {
  if [[ -n "$GITLEAKS_BIN" && -x "$GITLEAKS_BIN" ]]; then
    echo "$GITLEAKS_BIN"
    return
  fi
  if command -v gitleaks >/dev/null 2>&1; then
    command -v gitleaks
    return
  fi
  local archive="gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
  local url="https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/${archive}"
  local dest="${REPORT_DIR}/gitleaks"
  curl -fsSL --retry 3 --retry-all-errors --retry-delay 2 -o "${REPORT_DIR}/${archive}" "$url"
  tar -xzf "${REPORT_DIR}/${archive}" -C "$REPORT_DIR" gitleaks
  chmod +x "$dest"
  echo "$dest"
}

cd "$REPO_ROOT"
mkdir -p "$REPORT_DIR"
bin="$(install_gitleaks)"

# Working tree, including committed files. stdout discarded so a secret never prints.
"$bin" detect \
  --source "$REPO_ROOT" \
  --no-git \
  --redact \
  --no-banner \
  --log-level error \
  --exit-code 0 \
  --report-format json \
  --report-path "${REPORT_DIR}/gitleaks-tree.json" \
  --config "${REPO_ROOT}/.gitleaks.toml" \
  >/dev/null

# Full git history of committed blobs.
"$bin" detect \
  --source "$REPO_ROOT" \
  --redact \
  --no-banner \
  --log-level error \
  --exit-code 0 \
  --report-format json \
  --report-path "${REPORT_DIR}/gitleaks-history.json" \
  --config "${REPO_ROOT}/.gitleaks.toml" \
  >/dev/null

summarize "${REPORT_DIR}/gitleaks-tree.json" "${REPORT_DIR}/gitleaks-history.json"
