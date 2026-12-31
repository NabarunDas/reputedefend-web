#!/usr/bin/env bash
# Scan the working tree and git history with Gitleaks. Never print secret values.
# Fail closed on scanner errors, missing/invalid reports, checksum mismatch, or secrets.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
GITLEAKS_VERSION="${GITLEAKS_VERSION:-8.24.3}"
GITLEAKS_ARCHIVE_SHA256="${GITLEAKS_ARCHIVE_SHA256:-9991e0b2903da4c8f6122b5c3186448b927a5da4deef1fe45271c3793f4ee29c}"
GITLEAKS_BINARY_SHA256="${GITLEAKS_BINARY_SHA256:-e18325d568268b6efb6cd0cc721f8bea5667f4cd1c8d03618ab61987f41269ad}"
REPORT_DIR="${GITLEAKS_REPORT_DIR:-$(mktemp -d)}"
KEEP_REPORTS="${GITLEAKS_KEEP_REPORTS:-0}"

cleanup() {
  if [[ "$KEEP_REPORTS" != "1" ]]; then
    rm -rf "$REPORT_DIR"
  fi
}
trap cleanup EXIT

run_detect() {
  local report="$1"
  shift
  set +e
  "$@" --report-path "$report" >/dev/null
  local status=$?
  set -e
  if [[ "$status" -ne 0 && "$status" -ne 1 ]]; then
    echo "ERROR: gitleaks scanner error (exit ${status})" >&2
    exit 2
  fi
  printf '%s\n' "$status"
}

cd "$REPO_ROOT"
mkdir -p "$REPORT_DIR"

archive="${REPORT_DIR}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
url="https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
curl -fsSL --retry 3 --retry-all-errors --retry-delay 2 -o "$archive" "$url"
python3 "${REPO_ROOT}/scripts/recovery/gitleaks-verify-archive.py" "$archive" "$GITLEAKS_ARCHIVE_SHA256"
tar -xzf "$archive" -C "$REPORT_DIR" gitleaks
chmod +x "${REPORT_DIR}/gitleaks"
python3 "${REPO_ROOT}/scripts/recovery/gitleaks-verify-archive.py" "${REPORT_DIR}/gitleaks" "$GITLEAKS_BINARY_SHA256"
bin="${REPORT_DIR}/gitleaks"

tree_report="${REPORT_DIR}/gitleaks-tree.json"
history_report="${REPORT_DIR}/gitleaks-history.json"

tree_status="$(run_detect "$tree_report" \
  "$bin" detect \
    --source "$REPO_ROOT" \
    --no-git \
    --redact \
    --no-banner \
    --log-level error \
    --report-format json \
    --config "${REPO_ROOT}/.gitleaks.toml")"

history_status="$(run_detect "$history_report" \
  "$bin" detect \
    --source "$REPO_ROOT" \
    --redact \
    --no-banner \
    --log-level error \
    --report-format json \
    --config "${REPO_ROOT}/.gitleaks.toml")"

python3 "${REPO_ROOT}/scripts/recovery/gitleaks-summarize.py" \
  --scanner-status "$tree_status" \
  --scanner-status "$history_status" \
  "$tree_report" \
  "$history_report"
