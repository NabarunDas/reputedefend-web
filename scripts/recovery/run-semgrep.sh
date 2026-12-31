#!/usr/bin/env bash
# Scan first-party source with maintained Semgrep. Never print secret values or matched snippets.
# Fail closed on scanner errors, missing/invalid reports, checksum mismatch, or high/critical findings.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SEMGREP_VERSION="${SEMGREP_VERSION:-1.190.0}"
SEMGREP_WHEEL_SHA256="${SEMGREP_WHEEL_SHA256:-6a93bd55b979c9bbb9297bc30d6df287e38ddb77fc4102ea03247075d751cadb}"
SEMGREP_WHEEL_NAME="semgrep-${SEMGREP_VERSION}-cp310.cp311.cp312.cp313.cp314.cp315.py310.py311.py312.py313.py314.py315-none-manylinux_2_34_x86_64.whl"
SEMGREP_WHEEL_URL="${SEMGREP_WHEEL_URL:-https://files.pythonhosted.org/packages/3f/42/7f8434f18c4a915ef59b444d074ad8a57cbec65d45df284f21654f94789d/${SEMGREP_WHEEL_NAME}}"
REPORT_DIR="${SEMGREP_REPORT_DIR:-$(mktemp -d)}"
KEEP_REPORTS="${SEMGREP_KEEP_REPORTS:-0}"
export SEMGREP_SEND_METRICS="${SEMGREP_SEND_METRICS:-off}"

cleanup() {
  if [[ "$KEEP_REPORTS" != "1" ]]; then
    rm -rf "$REPORT_DIR"
  fi
}
trap cleanup EXIT

cd "$REPO_ROOT"
mkdir -p "$REPORT_DIR"

wheel="${REPORT_DIR}/${SEMGREP_WHEEL_NAME}"
curl -fsSL --retry 3 --retry-all-errors --retry-delay 2 -o "$wheel" "$SEMGREP_WHEEL_URL"
python3 "${REPO_ROOT}/scripts/recovery/gitleaks-verify-archive.py" "$wheel" "$SEMGREP_WHEEL_SHA256"
python3 -m pip install --target "${REPORT_DIR}/py" --break-system-packages --quiet "$wheel"
export PYTHONPATH="${REPORT_DIR}/py${PYTHONPATH:+:${PYTHONPATH}}"
export PATH="${REPORT_DIR}/py/bin:${PATH}"

report="${REPORT_DIR}/semgrep.json"
set +e
"${REPORT_DIR}/py/bin/semgrep" scan \
  --config p/javascript \
  --config p/typescript \
  --config p/react \
  --config p/nextjs \
  --config p/security-audit \
  --json \
  --output "$report" \
  --quiet \
  --metrics off \
  --exclude node_modules \
  --exclude .next \
  --exclude coverage \
  --exclude dist \
  --exclude out \
  >/dev/null
status=$?
set -e
if [[ "$status" -ne 0 && "$status" -ne 1 ]]; then
  echo "ERROR: semgrep scanner error (exit ${status})" >&2
  exit 2
fi

python3 "${REPO_ROOT}/scripts/recovery/semgrep-summarize.py" \
  --scanner-status "$status" \
  "$report"
