import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  PRODUCTION_BASELINE_LEDGER_DIGEST,
  pinnedProductionBaselineLedger,
} from "./production-backup-ledger"

const repoRoot = path.resolve(new URL("../../../..", import.meta.url).pathname)
const preflightPath = path.join(repoRoot, "scripts/recovery/step-22b-preflight.sh")
const inspectPath = path.join(repoRoot, "scripts/recovery/inspect-backup-sql.py")
const reviewPath = path.join(repoRoot, "scripts/recovery/review-backup-sql-local.py")
const triggerReviewPath = path.join(repoRoot, "scripts/recovery/review-trigger-definitions-local.py")
const iamDiagnosePath = path.join(repoRoot, "scripts/recovery/diagnose-iam-simulation-local.py")
const caValidatePath = path.join(repoRoot, "scripts/recovery/validate-supabase-ca.py")
const officialCaPath = path.join(repoRoot, "scripts/recovery/supabase-prod-ca-2021.crt")
const PINNED_CA_SHA256 = "807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"
const preflight = readFileSync(preflightPath, "utf8")
const inspect = readFileSync(inspectPath, "utf8")
const APPROVED_CALLER_ARN =
  "arn:aws:sts::337909767363:assumed-role/ProfileRelaunchStep22BRecoveryExecution/session"

const PINNED = "mwslcylayvqjiwdldwos"
const DIGEST = PRODUCTION_BASELINE_LEDGER_DIGEST
const BACKUP_ID = "20261230T063910Z"
const EVIDENCE_BUCKET = "profilerelaunch-evidence-prod-euw2-337909767363"
const BACKUP_BUCKET = "profilerelaunch-prod-db-backups-euw2-20261005"
const EVIDENCE_KEY = "cases/do-not-print-this-customer-object.pdf"
const POOLER = "aws-0-eu-west-2.pooler.supabase.com"
const SECRET = "sk_live_thisvaluemustneverappear"

const overlayLines = pinnedProductionBaselineLedger()
  .map(row => `${row.version}|${row.name}`)
  .join("\n")

function overlayCopy(): string {
  const rows = overlayLines
    .split("\n")
    .filter(Boolean)
    .map(line => {
      const [version, name] = line.split("|")
      return [version, "\\N", name, "\\N", "\\N", "\\N"].join("\t")
    })
    .join("\n")
  return [
    'COPY "supabase_migrations"."schema_migrations" ("version", "statements", "name", "created_by", "idempotency_key", "rollback") FROM stdin;',
    rows,
    "\\.",
    "",
  ].join("\n")
}

function rolesSql(): string {
  const lines = Array.from({ length: 15 }, (_, index) => `-- roles line ${index + 1}`)
  lines[12] = 'GRANT SET ON PARAMETER "log_min_messages" TO authenticator;'
  return `${lines.join("\n")}\n`
}

function manifest(id: string, createdAt: string, overrides: Record<string, unknown> = {}) {
  return {
    backup_format: "profilerelaunch-logical-v1",
    backup_id: id,
    source_project_ref: "cxwwekdzkkjjbiyofrov",
    ledger_policy: "current_overlay_baseline",
    ledger_digest: DIGEST,
    ledger_row_count: 42,
    overlay_version: "20261017114946",
    previous_canonical: "20261014170000",
    migration_aligned: true,
    previous_backup_gap_over_rpo: false,
    database_migration_head: "20261017114946|get_help_legacy_country_match_prod_v1",
    created_at_utc: createdAt,
    ...overrides,
  }
}

function writeExecutable(file: string, body: string) {
  writeFileSync(file, body, { mode: 0o755 })
  chmodSync(file, 0o755)
}

function writeDump(dir: string, options?: { schemaExtra?: string; dataExtra?: string; roles?: string }) {
  writeFileSync(path.join(dir, "roles.sql"), options?.roles ?? rolesSql())
  writeFileSync(
    path.join(dir, "schema.sql"),
    `CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;\nCREATE TABLE public.cases (id uuid);\n${options?.schemaExtra ?? ""}`,
  )
  writeFileSync(
    path.join(dir, "data.sql"),
    `COPY public.cases (id) FROM stdin;\n00000000-0000-0000-0000-000000000001\n\\.\n${options?.dataExtra ?? ""}`,
  )
  writeFileSync(path.join(dir, "history_schema.sql"), "CREATE SCHEMA supabase_migrations;\n")
  writeFileSync(path.join(dir, "history_data.sql"), overlayCopy())
}

function packArchive(
  id: string,
  createdAt: string,
  dumpDir: string,
  destDir: string,
  options?: { innerCreatedAt?: string },
) {
  const payload = manifest(id, createdAt)
  const inner = options?.innerCreatedAt ? manifest(id, options.innerCreatedAt) : payload
  writeFileSync(path.join(dumpDir, "manifest.json"), `${JSON.stringify(inner, null, 2)}\n`)
  const archive = path.join(destDir, `profilerelaunch-prod-db-${id}.tar.gz`)
  const packed = spawnSync(
    "tar",
    ["-czf", archive, "roles.sql", "schema.sql", "data.sql", "history_schema.sql", "history_data.sql", "manifest.json"],
    { cwd: dumpDir, encoding: "utf8" },
  )
  if (packed.status !== 0) throw new Error(packed.stderr)
  const sha = createHash("sha256").update(readFileSync(archive)).digest("hex")
  writeFileSync(path.join(destDir, `profilerelaunch-prod-db-${id}.tar.gz.sha256`), `${sha}\n`)
  writeFileSync(path.join(destDir, "manifest.json"), `${JSON.stringify(payload, null, 2)}\n`)
  writeFileSync(path.join(destDir, `${id}.json`), `${JSON.stringify(payload, null, 2)}\n`)
  return payload
}

function mintSupabaseCa(dir: string): { file: string; sha256: string } {
  mkdirSync(dir, { recursive: true })
  const key = path.join(dir, "ca-key.pem")
  const file = path.join(dir, "supabase-ca.pem")
  const minted = spawnSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      file,
      "-days",
      "1",
      "-subj",
      "/CN=Supabase Root 2021",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
    ],
    { encoding: "utf8" },
  )
  if (minted.status !== 0) throw new Error(minted.stderr)
  const der = spawnSync("openssl", ["x509", "-in", file, "-outform", "DER"])
  if (der.status !== 0) throw new Error(String(der.stderr))
  return { file, sha256: createHash("sha256").update(der.stdout as Buffer).digest("hex") }
}

function inspectDump(dir: string) {
  return spawnSync("python3", [inspectPath, "--dir", dir, "--repo", repoRoot], { encoding: "utf8", cwd: repoRoot })
}

type PreflightResult = {
  status: number | null
  stdout: string
  stderr: string
  output: string
  awsLog: string
  psqlLog: string
  opensslLog: string
}

function createPreflightFixture() {
  const root = mkdtempSync(path.join(tmpdir(), "step22b-preflight-"))
  const bin = path.join(root, "bin")
  const awsRoot = path.join(root, "aws")
  mkdirSync(bin)
  mkdirSync(awsRoot)
  writeExecutable(
    path.join(bin, "aws"),
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "\${FAKE_AWS_LOG:?}"
cmd="\${1:-}"
shift || true
if [[ "\$cmd" == "sts" && "\${1:-}" == "get-caller-identity" ]]; then
  if [[ "\$*" == *Account* ]]; then
    printf '%s\\n' "\${FAKE_ACCOUNT:-337909767363}"
    exit 0
  fi
  if [[ "\$*" == *Arn* ]]; then
    printf '%s\\n' "\${FAKE_CALLER_ARN:-arn:aws:sts::337909767363:assumed-role/ProfileRelaunchStep22BRecoveryExecution/session}"
    exit 0
  fi
  exit 1
fi
if [[ "\$cmd" == "s3api" && "\${1:-}" == "list-objects-v2" ]]; then
  bucket=""
  while [[ \$# -gt 0 ]]; do
    case "\$1" in
      --bucket) bucket="\$2"; shift 2 ;;
      *) shift ;;
    esac
  done
  if [[ "\$bucket" == "${EVIDENCE_BUCKET}" ]]; then
    cat "\$FAKE_AWS_ROOT/evidence-list.json"
    exit 0
  fi
  cat "\$FAKE_AWS_ROOT/completed-list.json"
  exit 0
fi
if [[ "\$cmd" == "s3api" && "\${1:-}" == "get-object" ]]; then
  echo "get-object must not run" >&2
  exit 1
fi
if [[ "\$cmd" == "s3api" && "\${1:-}" == "head-object" ]]; then
  echo "head-object must not run" >&2
  exit 1
fi
if [[ "\$cmd" == "s3" && "\${1:-}" == "cp" ]]; then
  src="\$2"
  dest="\$3"
  if [[ "\$src" != s3://* ]]; then
    echo "upload refused" >&2
    exit 1
  fi
  rest="\${src#s3://}"
  bucket="\${rest%%/*}"
  key="\${rest#*/}"
  if [[ "\$bucket" == "${EVIDENCE_BUCKET}" ]]; then
    echo "evidence bytes refused" >&2
    exit 1
  fi
  cp "\$FAKE_AWS_ROOT/s3/\$bucket/\$key" "\$dest"
  exit 0
fi
if [[ "\$cmd" == "iam" ]]; then
  sub="\${1:-}"
  if [[ "\$sub" == "simulate-principal-policy" ]]; then
    if [[ "\$*" == *GetBucketLocation* && "\$*" != *ListBucket* ]]; then
      cat "\$FAKE_AWS_ROOT/iam-sim-location.json"
      exit 0
    fi
    if [[ "\$*" == *ListBucket* && "\$*" == *other/* ]]; then
      cat "\$FAKE_AWS_ROOT/iam-sim-other.json"
      exit 0
    fi
    if [[ "\$*" == *ListBucket* && "\$*" == *ContextEntries* ]]; then
      cat "\$FAKE_AWS_ROOT/iam-sim-cases.json"
      exit 0
    fi
    if [[ "\$*" == *GetObject* || "\$*" == *GetObjectVersion* || "\$*" == *PutObject* || "\$*" == *DeleteObject* || "\$*" == *RestoreObject* || "\$*" == *ReplicateObject* || "\$*" == *PutObjectAcl* ]]; then
      cat "\$FAKE_AWS_ROOT/iam-sim-objects.json"
      exit 0
    fi
    echo "simulate missing s3:prefix context" >&2
    exit 1
  fi
  if [[ "\$sub" == "list-attached-role-policies" ]]; then
    cat "\$FAKE_AWS_ROOT/iam-attached.json"
    exit 0
  fi
  if [[ "\$sub" == "get-policy" ]]; then
    printf '%s\\n' '{"Policy":{"DefaultVersionId":"v1"}}'
    exit 0
  fi
  if [[ "\$sub" == "get-policy-version" ]]; then
    cat "\$FAKE_AWS_ROOT/iam-policy-version.json"
    exit 0
  fi
  if [[ "\$sub" == "list-role-policies" ]]; then
    printf '%s\\n' '{"PolicyNames":[]}'
    exit 0
  fi
  echo "unexpected iam invocation: \$*" >&2
  exit 1
fi
if [[ "\$cmd" == "codebuild" || "\$cmd" == "cloudformation" ]]; then
  echo "infrastructure change refused" >&2
  exit 1
fi
echo "unexpected aws invocation: \$cmd \$*" >&2
exit 1
`,
  )
  writeExecutable(
    path.join(bin, "timeout"),
    `#!/usr/bin/env bash
set -euo pipefail
shift
exec "$@"
`,
  )
  writeExecutable(
    path.join(bin, "git"),
    `#!/usr/bin/env bash
set -euo pipefail
while [[ "\${1:-}" == "-C" ]]; do
  shift 2
done
cmd="\${1:-}"
shift || true
if [[ "\$cmd" == "rev-parse" ]]; then
  if [[ "\$*" == *"--abbrev-ref"* ]]; then
    printf '%s\\n' "\${FAKE_GIT_ABBREV:-HEAD}"
    exit 0
  fi
  printf '%s\\n' "\${FAKE_GIT_HEAD:-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa}"
  exit 0
fi
if [[ "\$cmd" == "status" ]]; then
  if [[ "\${FAKE_GIT_STATUS_FAIL:-}" == "1" ]]; then
    echo "git status failed" >&2
    exit 1
  fi
  if [[ "\${FAKE_GIT_DIRTY:-}" == "1" ]]; then
    printf '%s\\n' " M scripts/recovery/step-22b-preflight.sh"
  fi
  exit 0
fi
echo "unexpected git invocation: \$cmd \$*" >&2
exit 1
`,
  )
  writeExecutable(
    path.join(bin, "openssl"),
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "\$*" >> "\${FAKE_OPENSSL_LOG:?}"
if [[ "\$*" == *s_client* ]]; then
  if [[ "\${FAKE_TLS_FAIL:-}" == "1" ]]; then
    echo "verify error:num=19:self-signed certificate in certificate chain" >&2
    exit 1
  fi
  exit 0
fi
exec /usr/bin/openssl "\$@"
`,
  )
  copyFileSync(officialCaPath, path.join(root, "supabase-ca.pem"))
  writeExecutable(
    path.join(bin, "psql"),
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "\$*" >> "\${FAKE_PSQL_LOG:?}"
printf 'pgsslmode=%s\\n' "\${PGSSLMODE:-}" >> "\${FAKE_PSQL_LOG:?}"
printf 'pguser=%s\\n' "\${PGUSER:-}" >> "\${FAKE_PSQL_LOG:?}"
if [[ "\${1:-}" == "--version" ]]; then
  echo "psql (PostgreSQL) 17.12"
  exit 0
fi
if [[ "\$*" == *INSERT* || "\$*" == *UPDATE* || "\$*" == *DELETE* || "\$*" == *--file* || "\$*" == *COPY* ]]; then
  echo "database write refused" >&2
  exit 1
fi
if [[ "\${FAKE_PSQL_FAIL:-}" == "1" ]]; then
  echo "connection failed" >&2
  exit 1
fi
printf '%s\\n' "\${FAKE_EMPTY_CHECK:-postgres|17|0|0|0|false}"
`,
  )
  return { root, bin, awsRoot }
}

function seedBackup(
  fixture: ReturnType<typeof createPreflightFixture>,
  options?: {
    newestIneligible?: boolean
    createdAt?: string
    innerCreatedAt?: string
    schemaExtra?: string
    dataExtra?: string
    iamGetObject?: string
    identityAllowsGetObject?: boolean
    iamOtherList?: "implicitDeny" | "allowed" | "missing"
    iamLocation?: "allowed" | "implicitDeny" | "missing"
  },
) {
  const createdAt = options?.createdAt ?? "2026-12-30T06:39:10Z"
  const dumpDir = path.join(fixture.root, "dump")
  mkdirSync(dumpDir)
  writeDump(dumpDir, { schemaExtra: options?.schemaExtra, dataExtra: options?.dataExtra })
  const dayDir = path.join(fixture.awsRoot, "s3", BACKUP_BUCKET, "backups/2026/12/30", BACKUP_ID)
  mkdirSync(dayDir, { recursive: true })
  mkdirSync(path.join(fixture.awsRoot, "s3", BACKUP_BUCKET, "completed"), { recursive: true })
  packArchive(BACKUP_ID, createdAt, dumpDir, dayDir, { innerCreatedAt: options?.innerCreatedAt })
  writeFileSync(
    path.join(fixture.awsRoot, "s3", BACKUP_BUCKET, "completed", `${BACKUP_ID}.json`),
    readFileSync(path.join(dayDir, `${BACKUP_ID}.json`)),
  )
  const contents = [
    { Key: `completed/${BACKUP_ID}.json`, LastModified: "2026-12-30T06:39:41.000Z" },
  ]
  if (options?.newestIneligible) {
    const badId = "20261230T073910Z"
    const bad = manifest(badId, "2026-12-30T07:39:10Z", {
      ledger_row_count: 41,
      migration_aligned: false,
      ledger_digest: "0cda43e307616842bef9d2301fa2e9d893f3c2e55015ae27bbd2aa82ffff84d9",
    })
    writeFileSync(
      path.join(fixture.awsRoot, "s3", BACKUP_BUCKET, "completed", `${badId}.json`),
      `${JSON.stringify(bad, null, 2)}\n`,
    )
    contents.unshift({ Key: `completed/${badId}.json`, LastModified: "2026-12-30T07:39:41.000Z" })
  }
  writeFileSync(path.join(fixture.awsRoot, "completed-list.json"), `${JSON.stringify({ Contents: contents })}\n`)
  writeFileSync(
    path.join(fixture.awsRoot, "evidence-list.json"),
    `${JSON.stringify({ KeyCount: 1, Contents: [{ Key: EVIDENCE_KEY }] })}\n`,
  )
  const getDecision = options?.iamGetObject ?? "implicitDeny"
  const objectResources = [
    `arn:aws:s3:::${EVIDENCE_BUCKET}/*`,
    `arn:aws:s3:::${EVIDENCE_BUCKET}/cases/*`,
  ]
  const objectActions = [
    "s3:GetObject",
    "s3:GetObjectVersion",
    "s3:PutObject",
    "s3:DeleteObject",
    "s3:DeleteObjectVersion",
    "s3:RestoreObject",
    "s3:ReplicateObject",
    "s3:PutObjectAcl",
  ]
  const objectResults = objectActions.flatMap(action =>
    objectResources.map(resource => ({
      EvalActionName: action,
      EvalResourceName: resource,
      EvalDecision: action.startsWith("s3:Get") ? getDecision : "implicitDeny",
    })),
  )
  const casesResults = [
    { EvalActionName: "s3:ListBucket", EvalResourceName: `arn:aws:s3:::${EVIDENCE_BUCKET}`, EvalDecision: "allowed" },
    ...objectResults,
  ]
  const otherListDecision = options?.iamOtherList ?? "implicitDeny"
  const otherResults = [
    ...(otherListDecision === "missing"
      ? []
      : [{
          EvalActionName: "s3:ListBucket",
          EvalResourceName: `arn:aws:s3:::${EVIDENCE_BUCKET}`,
          EvalDecision: otherListDecision,
        }]),
    ...objectResults,
  ]
  writeFileSync(path.join(fixture.awsRoot, "iam-sim-cases.json"), `${JSON.stringify({ EvaluationResults: casesResults })}\n`)
  writeFileSync(path.join(fixture.awsRoot, "iam-sim-other.json"), `${JSON.stringify({ EvaluationResults: otherResults })}\n`)
  writeFileSync(path.join(fixture.awsRoot, "iam-sim-objects.json"), `${JSON.stringify({ EvaluationResults: objectResults })}\n`)
  const locationDecision = options?.iamLocation ?? "allowed"
  writeFileSync(
    path.join(fixture.awsRoot, "iam-sim-location.json"),
    `${JSON.stringify({
      EvaluationResults: locationDecision === "missing"
        ? []
        : [
            {
              EvalActionName: "s3:GetBucketLocation",
              EvalResourceName: `arn:aws:s3:::${EVIDENCE_BUCKET}`,
              EvalDecision: locationDecision,
            },
          ],
    })}\n`,
  )
  writeFileSync(
    path.join(fixture.awsRoot, "iam-attached.json"),
    `${JSON.stringify({
      AttachedPolicies: [{ PolicyName: "inventory-list-only", PolicyArn: `arn:aws:iam::337909767363:policy/inventory-list-only` }],
    })}\n`,
  )
  const objectStatement = options?.identityAllowsGetObject
    ? { Effect: "Allow", Action: ["s3:GetObject"], Resource: `arn:aws:s3:::${EVIDENCE_BUCKET}/*` }
    : { Effect: "Deny", Action: objectActions, Resource: `arn:aws:s3:::${EVIDENCE_BUCKET}/*` }
  writeFileSync(
    path.join(fixture.awsRoot, "iam-policy-version.json"),
    `${JSON.stringify({
      PolicyVersion: {
        Document: {
          Statement: [
            { Effect: "Allow", Action: "s3:ListBucket", Resource: `arn:aws:s3:::${EVIDENCE_BUCKET}` },
            objectStatement,
          ],
        },
      },
    })}\n`,
  )
}

function runPreflight(
  fixture: ReturnType<typeof createPreflightFixture>,
  overrides: Record<string, string | undefined> = {},
): PreflightResult {
  const env = {
    ...process.env,
    PATH: `${fixture.bin}:${process.env.PATH}`,
    APPROVED_RESTORE_PROJECT_REF: PINNED,
    STEP22B_REHEARSAL_T0: "2026-12-30T08:00:00Z",
    STEP22B_RESTORE_POOLER_HOST: POOLER,
    STEP22B_SUPABASE_CA_FILE: path.join(fixture.root, "supabase-ca.pem"),
    PGPASSWORD: "fixture-password-not-a-secret-for-prod",
    FAKE_AWS_ROOT: fixture.awsRoot,
    FAKE_AWS_LOG: path.join(fixture.root, "aws.log"),
    FAKE_OPENSSL_LOG: path.join(fixture.root, "openssl.log"),
    FAKE_PSQL_LOG: path.join(fixture.root, "psql.log"),
    FAKE_ACCOUNT: "337909767363",
    FAKE_CALLER_ARN: APPROVED_CALLER_ARN,
    FAKE_EMPTY_CHECK: "postgres|17|0|0|0|false",
  } as NodeJS.ProcessEnv
  for (const key of [
    "PGHOSTADDR",
    "PGSERVICE",
    "PGSERVICEFILE",
    "PGSYSCONFDIR",
    "PGOPTIONS",
    "PGPASSFILE",
    "PGHOST",
    "PGPORT",
    "PGSSLMODE",
    "PGSSLROOTCERT",
    "PGCHANNELBINDING",
    "PGSSLCERT",
    "PGSSLKEY",
    "PGSSLCRL",
  ]) {
    delete env[key]
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      const next = Object.fromEntries(Object.entries(env).filter(([name]) => name !== key))
      Object.keys(env).forEach(name => {
        if (!(name in next)) delete env[name]
      })
      Object.assign(env, next)
    }
    else env[key] = value
  }
  const result = spawnSync("bash", [preflightPath], {
    cwd: repoRoot,
    env,
    encoding: "utf8",
    timeout: 15000,
  })
  const stdout = result.stdout ?? ""
  const stderr = result.stderr ?? ""
  return {
    status: result.status,
    stdout,
    stderr,
    output: `${stdout}\n${stderr}`,
    awsLog: existsSync(path.join(fixture.root, "aws.log")) ? readFileSync(path.join(fixture.root, "aws.log"), "utf8") : "",
    psqlLog: existsSync(path.join(fixture.root, "psql.log")) ? readFileSync(path.join(fixture.root, "psql.log"), "utf8") : "",
    opensslLog: existsSync(path.join(fixture.root, "openssl.log"))
      ? readFileSync(path.join(fixture.root, "openssl.log"), "utf8")
      : "",
  }
}

describe("Step 22B SQL inspector", () => {
  it("passes a reviewed overlay dump and redacts provider secrets", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-inspect-pass-"))
    try {
      writeDump(dir)
      const passed = inspectDump(dir)
      expect(passed.status, passed.stderr).toBe(0)
      const body = JSON.parse(passed.stdout)
      expect(body.status).toBe("PASS")
      expect(body.unreviewed).toEqual([])
      expect(body.reviewed).toEqual([
        expect.objectContaining({ file: "roles.sql", line: 13, id: "roles_logging_grant", reviewed: true }),
      ])

      writeFileSync(path.join(dir, "schema.sql"), `CREATE EXTENSION pg_cron;\nSELECT cron.schedule('x', '* * * * *', 'select 1');\n`)
      const cron = inspectDump(dir)
      expect(cron.status).toBe(2)
      const cronBody = JSON.parse(cron.stdout)
      expect(cronBody.status).toBe("BLOCKED")
      expect(cronBody.unreviewed.some((item: { id: string }) => item.id === "extension_pg_cron")).toBe(true)
      expect(cron.stdout).not.toContain("cron.schedule")

      writeDump(dir, { dataExtra: `COPY vault.secrets (name, secret) FROM stdin;\nstripe\t${SECRET}\n\\.\n` })
      const secrets = inspectDump(dir)
      expect(secrets.status).toBe(2)
      expect(secrets.stdout).toContain("provider_secrets")
      expect(secrets.stdout).not.toContain(SECRET)
      expect(secrets.stderr).not.toContain(SECRET)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("fails closed on unreviewed extensions and outbound http", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-inspect-http-"))
    try {
      writeDump(dir, { schemaExtra: "CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions;\nSELECT extensions.http_post('https://example.invalid');\n" })
      const result = inspectDump(dir)
      expect(result.status).toBe(2)
      const body = JSON.parse(result.stdout)
      expect(body.unreviewed.some((item: { id: string }) => item.id === "extension_http")).toBe(true)
      expect(body.unreviewed.some((item: { category: string }) => item.category === "outbound_http")).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("blocks quoted identifiers, COPY PROGRAM, and psql meta-commands without printing dump text", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-inspect-quoted-"))
    try {
      writeDump(dir, { schemaExtra: `SELECT "net"."http_post"('https://example.invalid');\n` })
      const quoted = inspectDump(dir)
      expect(quoted.status).toBe(2)
      const quotedBody = JSON.parse(quoted.stdout)
      expect(quotedBody.status).toBe("BLOCKED")
      expect(quotedBody.unreviewed.some((item: { id: string }) => item.id === "net_http" || item.id === "http_post")).toBe(true)
      expect(quoted.stdout).not.toContain("https://example.invalid")
      expect(quoted.stdout).not.toContain('"net"')

      writeDump(dir, { schemaExtra: "COPY public.cases FROM PROGRAM 'curl https://example.invalid';\n" })
      const copyProgram = inspectDump(dir)
      expect(copyProgram.status).toBe(2)
      const copyBody = JSON.parse(copyProgram.stdout)
      expect(copyBody.unreviewed.some((item: { id: string }) => item.id === "copy_program")).toBe(true)
      expect(copyProgram.stdout).not.toContain("curl")
      expect(copyProgram.stdout).not.toContain("example.invalid")

      writeDump(dir, { schemaExtra: "\\connect otherdb\n" })
      const connect = inspectDump(dir)
      expect(connect.status).toBe(2)
      const connectBody = JSON.parse(connect.stdout)
      expect(connectBody.unreviewed.some((item: { id: string }) => item.id === "psql_connect")).toBe(true)
      expect(connect.stdout).not.toContain("otherdb")

      writeDump(dir, { schemaExtra: "\\restrict fixture-token\n" })
      const restrict = inspectDump(dir)
      expect(restrict.status, restrict.stderr).toBe(0)
      expect(JSON.parse(restrict.stdout).status).toBe("PASS")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("blocks first-line quoted COPY, inline psql meta, comment-split COPY PROGRAM, and dynamic EXECUTE", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-inspect-residual-"))
    try {
      writeDump(dir)
      writeFileSync(
        path.join(dir, "data.sql"),
        `COPY "vault"."secrets" (name, secret) FROM stdin;\nfixture\tnot-a-provider-secret\n\\.\n`,
      )
      const firstLine = inspectDump(dir)
      expect(firstLine.status).toBe(2)
      const firstBody = JSON.parse(firstLine.stdout)
      expect(firstBody.unreviewed.some((item: { id: string }) => item.id === "copy_vault.secrets")).toBe(true)
      expect(firstLine.stdout).not.toContain("not-a-provider-secret")

      writeDump(dir, { schemaExtra: "SELECT 1; \\connect other_database\n" })
      const inline = inspectDump(dir)
      expect(inline.status).toBe(2)
      expect(JSON.parse(inline.stdout).unreviewed.some((item: { id: string }) => item.id === "psql_connect")).toBe(true)
      expect(inline.stdout).not.toContain("other_database")

      writeDump(dir, { schemaExtra: "COPY public.test FROM /* note */ PROGRAM 'false';\n" })
      const commented = inspectDump(dir)
      expect(commented.status).toBe(2)
      expect(JSON.parse(commented.stdout).unreviewed.some((item: { id: string }) => item.id === "copy_program")).toBe(true)
      expect(commented.stdout).not.toContain("public.test")
      expect(commented.stdout).not.toContain("'false'")

      writeDump(dir, { schemaExtra: "DO $$ BEGIN EXECUTE 'SELECT 1'; END $$;\n" })
      const dynamic = inspectDump(dir)
      expect(dynamic.status).toBe(2)
      const dynamicBody = JSON.parse(dynamic.stdout)
      expect(dynamicBody.unreviewed.some((item: { id: string }) => item.id === "dynamic_do" || item.id === "dynamic_execute")).toBe(true)
      expect(dynamic.stdout).not.toContain("SELECT 1")

      writeDump(dir, {
        schemaExtra: "INSERT INTO public.cases (id) VALUES ('00000000-0000-0000-0000-000000000002') ON CONFLICT DO NOTHING;\n",
      })
      const conflict = inspectDump(dir)
      expect(conflict.status, conflict.stderr).toBe(0)
      expect(JSON.parse(conflict.stdout).unreviewed).toEqual([])

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const trigger = inspectDump(dir)
      expect(trigger.status, trigger.stderr).toBe(0)
      const triggerBody = JSON.parse(trigger.stdout)
      expect(triggerBody.status).toBe("PASS")
      expect(triggerBody.reviewed.some((item: { category: string; reviewed: boolean }) => (
        item.category === "trigger_execute" && item.reviewed
      ))).toBe(true)
      expect(trigger.stdout).not.toContain("set_updated_at")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER evil AFTER INSERT ON public.cases FOR EACH ROW EXECUTE FUNCTION public.not_in_overlay();\n",
      })
      const unmatched = inspectDump(dir)
      expect(unmatched.status).toBe(2)
      expect(JSON.parse(unmatched.stdout).unreviewed.some((item: { id: string }) => (
        item.id.startsWith("unmatched_trigger_definition") || item.id.startsWith("unmatched_trigger_execute")
      ))).toBe(true)
      expect(unmatched.stdout).not.toContain("not_in_overlay")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 15000)

  it("blocks segmented anonymous DO and incomplete overlay trigger identities", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-inspect-do-trigger-"))
    try {
      writeDump(dir, { schemaExtra: "DO $$ BEGIN PERFORM 1; END $$;\n" })
      const doOnly = inspectDump(dir)
      expect(doOnly.status).toBe(2)
      expect(JSON.parse(doOnly.stdout).unreviewed.some((item: { id: string }) => item.id === "dynamic_do")).toBe(true)
      expect(doOnly.stdout).not.toContain("PERFORM")

      writeDump(dir, { schemaExtra: "DO LANGUAGE plpgsql $$ BEGIN NULL; END $$;\n" })
      const doLanguage = inspectDump(dir)
      expect(doLanguage.status).toBe(2)
      expect(JSON.parse(doLanguage.stdout).unreviewed.some((item: { id: string }) => item.id === "dynamic_do")).toBe(true)

      writeDump(dir, { schemaExtra: "SELECT 'DO $$ BEGIN NULL; END $$';\n" })
      const quotedDo = inspectDump(dir)
      expect(quotedDo.status).toBe(2)
      expect(JSON.parse(quotedDo.stdout).unreviewed.some((item: { id: string }) => item.id === "dynamic_do")).toBe(true)
      expect(quotedDo.stdout).not.toContain("BEGIN NULL")

      writeDump(dir, { schemaExtra: 'CREATE TABLE public."DO" (id uuid);\n' })
      const quotedIdent = inspectDump(dir)
      expect(quotedIdent.status, quotedIdent.stderr).toBe(0)
      expect(JSON.parse(quotedIdent.stdout).unreviewed).toEqual([])

      writeDump(dir, {
        schemaExtra:
          "INSERT INTO public.cases (id) VALUES ('00000000-0000-0000-0000-000000000002') ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id;\n",
      })
      const conflictUpdate = inspectDump(dir)
      expect(conflictUpdate.status, conflictUpdate.stderr).toBe(0)
      expect(JSON.parse(conflictUpdate.stdout).unreviewed).toEqual([])

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at AFTER UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const wrongTiming = inspectDump(dir)
      expect(wrongTiming.status).toBe(2)
      expect(JSON.parse(wrongTiming.stdout).unreviewed.some((item: { id: string }) => item.id.startsWith("unmatched_trigger_definition"))).toBe(true)
      expect(wrongTiming.stdout).not.toContain("set_updated_at")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.not_an_overlay_table FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const wrongTable = inspectDump(dir)
      expect(wrongTable.status).toBe(2)
      expect(JSON.parse(wrongTable.stdout).unreviewed.some((item: { id: string }) => item.id.startsWith("unmatched_trigger_definition"))).toBe(true)

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at('unexpected');\n",
      })
      const wrongArgs = inspectDump(dir)
      expect(wrongArgs.status).toBe(2)
      expect(JSON.parse(wrongArgs.stdout).unreviewed.some((item: { id: string }) => item.id.startsWith("unmatched_trigger_definition"))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 15000)

  it("preserves string and quoted-identifier case and blocks event triggers", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-inspect-case-event-"))
    try {
      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.\"SET_UPDATED_AT\"();\n",
      })
      const quotedFn = inspectDump(dir)
      expect(quotedFn.status).toBe(2)
      expect(JSON.parse(quotedFn.stdout).unreviewed.some((item: { id: string }) => item.id.startsWith("unmatched_trigger_definition"))).toBe(true)
      expect(quotedFn.stdout).not.toContain("SET_UPDATED_AT")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_revoke_case_access AFTER UPDATE OF status ON public.cases FOR EACH ROW WHEN (NEW.status IN ('CLOSED','CANCELLED') AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION admin_private.revoke_case_access_on_case_status_v1();\n",
      })
      const whenExact = inspectDump(dir)
      expect(whenExact.status, whenExact.stderr).toBe(0)
      expect(JSON.parse(whenExact.stdout).status).toBe("PASS")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_revoke_case_access AFTER UPDATE OF status ON public.cases FOR EACH ROW WHEN (NEW.status IN ('closed','CANCELLED') AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION admin_private.revoke_case_access_on_case_status_v1();\n",
      })
      const whenCase = inspectDump(dir)
      expect(whenCase.status).toBe(2)
      expect(JSON.parse(whenCase.stdout).unreviewed.some((item: { id: string }) => item.id.startsWith("unmatched_trigger_definition"))).toBe(true)
      expect(whenCase.stdout).not.toContain("CLOSED")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_revoke_case_access AFTER UPDATE OF status ON public.cases FOR EACH ROW WHEN (((NEW.status = ANY (ARRAY['CLOSED'::text, 'CANCELLED'::text])) AND (OLD.status IS DISTINCT FROM NEW.status))) EXECUTE FUNCTION admin_private.revoke_case_access_on_case_status_v1();\n",
      })
      const whenDump = inspectDump(dir)
      expect(whenDump.status, whenDump.stderr).toBe(0)

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER case_document_versions_unpublish_on_visibility AFTER UPDATE OF customer_visible ON public.case_document_versions FOR EACH ROW WHEN (((OLD.customer_visible IS DISTINCT FROM NEW.customer_visible) AND (NEW.customer_visible = false))) EXECUTE FUNCTION admin_private.unpublish_on_visibility_loss_v1();\n",
      })
      const whenUnpublish = inspectDump(dir)
      expect(whenUnpublish.status, whenUnpublish.stderr).toBe(0)

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER case_document_versions_stale_packs AFTER UPDATE OF review_status, scan_status, upload_status, validation_status ON public.case_document_versions FOR EACH ROW WHEN (((OLD.upload_status IS DISTINCT FROM NEW.upload_status) OR (OLD.scan_status IS DISTINCT FROM NEW.scan_status) OR (OLD.validation_status IS DISTINCT FROM NEW.validation_status) OR (OLD.review_status IS DISTINCT FROM NEW.review_status))) EXECUTE FUNCTION admin_private.stale_approved_packs_v1();\n",
      })
      const whenStale = inspectDump(dir)
      expect(whenStale.status, whenStale.stderr).toBe(0)

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER case_document_versions_stale_packs AFTER UPDATE ON public.case_document_versions FOR EACH ROW EXECUTE FUNCTION admin_private.stale_approved_packs_v1();\n",
      })
      const updateVsOf = inspectDump(dir)
      expect(updateVsOf.status).toBe(2)
      expect(JSON.parse(updateVsOf.stdout).unreviewed.some((item: { id: string }) => item.id.startsWith("unmatched_trigger_definition"))).toBe(true)

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_revoke_case_access AFTER UPDATE OF status ON public.cases FOR EACH ROW WHEN (NEW.status = public.evil()) EXECUTE FUNCTION admin_private.revoke_case_access_on_case_status_v1();\n",
      })
      const unknownWhen = inspectDump(dir)
      expect(unknownWhen.status).toBe(2)
      expect(JSON.parse(unknownWhen.stdout).unreviewed.some((item: { id: string }) => item.id.startsWith("unmatched_trigger_definition"))).toBe(true)
      expect(unknownWhen.stdout).not.toContain("evil")

      const ident = spawnSync(
        "python3",
        ["-c", [
          "import sys",
          "sys.path.insert(0, 'scripts/recovery')",
          "from overlay_sql_catalog import parse_create_trigger, canonicalize_when_clause, normalize_sql_fragment",
          "a = parse_create_trigger(\"CREATE TRIGGER t BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.foo('UPPER');\");",
          "b = parse_create_trigger(\"CREATE TRIGGER t BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.foo('upper');\");",
          "assert a and b and a['id'] != b['id'] and a['args'] != b['args']",
          "verified = \"(((new.status = ANY (ARRAY['CLOSED'::text, 'CANCELLED'::text])) AND (old.status IS DISTINCT FROM new.status)))\"",
          "overlay = \"(NEW.status IN ('CLOSED','CANCELLED') AND OLD.status IS DISTINCT FROM NEW.status)\"",
          "assert canonicalize_when_clause(overlay, trigger='cases_revoke_case_access', table='public.cases') == normalize_sql_fragment(verified)",
          "print('distinct')",
        ].join("\n")],
        { encoding: "utf8", cwd: repoRoot },
      )
      expect(ident.status, ident.stderr).toBe(0)
      expect(ident.stdout).toContain("distinct")

      writeDump(dir, {
        schemaExtra:
          "CREATE EVENT TRIGGER reject_drop ON sql_drop EXECUTE FUNCTION public.abort_any_command();\n",
      })
      const eventTrigger = inspectDump(dir)
      expect(eventTrigger.status).toBe(2)
      expect(JSON.parse(eventTrigger.stdout).unreviewed.some((item: { id: string }) => (
        item.id.startsWith("unmatched_event_trigger") || item.id === "ambiguous_event_trigger"
      ))).toBe(true)
      expect(eventTrigger.stdout).not.toContain("abort_any_command")
      expect(eventTrigger.stdout).not.toContain("sql_drop")

      writeDump(dir, { schemaExtra: "CREATE TRIGGER incomplete BEFORE UPDATE ON public.cases;\n" })
      const ambiguous = inspectDump(dir)
      expect(ambiguous.status).toBe(2)
      expect(JSON.parse(ambiguous.stdout).unreviewed.some((item: { id: string }) => item.id === "ambiguous_trigger")).toBe(true)

      writeDump(dir, {
        schemaExtra:
          "CREATE CONSTRAINT TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const constraint = inspectDump(dir)
      expect(constraint.status).toBe(2)
      expect(JSON.parse(constraint.stdout).unreviewed.some((item: { id: string }) => item.id === "ambiguous_trigger")).toBe(true)
      expect(constraint.stdout).not.toContain("CONSTRAINT")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const deferred = inspectDump(dir)
      expect(deferred.status).toBe(2)
      expect(JSON.parse(deferred.stdout).unreviewed.some((item: { id: string }) => item.id === "ambiguous_trigger")).toBe(true)
      expect(deferred.stdout).not.toContain("INITIALLY")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const immediate = inspectDump(dir)
      expect(immediate.status).toBe(2)
      expect(JSON.parse(immediate.stdout).unreviewed.some((item: { id: string }) => item.id === "ambiguous_trigger")).toBe(true)

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases REFERENCING OLD TABLE AS old_rows FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const referencing = inspectDump(dir)
      expect(referencing.status).toBe(2)
      expect(JSON.parse(referencing.stdout).unreviewed.some((item: { id: string }) => item.id === "ambiguous_trigger")).toBe(true)
      expect(referencing.stdout).not.toContain("old_rows")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 25000)

  it("does not rewrite unverified IN lists to text ANY-ARRAY", () => {
    const result = spawnSync(
      "python3",
      ["-c", [
        "import sys",
        "sys.path.insert(0, 'scripts/recovery')",
        "from overlay_sql_catalog import parse_create_trigger, canonicalize_when_clause, normalize_sql_fragment",
        "uuid_in = \"(NEW.id IN ('11111111-1111-1111-1111-111111111111'))\"",
        "uuid_any = \"(NEW.id = ANY (ARRAY['11111111-1111-1111-1111-111111111111'::text]))\"",
        "rewritten = canonicalize_when_clause(uuid_in, trigger='cases_revoke_case_access', table='public.cases')",
        "assert rewritten == normalize_sql_fragment(uuid_in)",
        "assert '::text' not in rewritten",
        "assert rewritten != normalize_sql_fragment(uuid_any)",
        "overlay_uuid = parse_create_trigger(\"CREATE TRIGGER cases_revoke_case_access AFTER UPDATE OF status ON public.cases FOR EACH ROW WHEN (NEW.id IN ('11111111-1111-1111-1111-111111111111')) EXECUTE FUNCTION admin_private.revoke_case_access_on_case_status_v1();\")",
        "dump_uuid = parse_create_trigger(\"CREATE TRIGGER cases_revoke_case_access AFTER UPDATE OF status ON public.cases FOR EACH ROW WHEN ((NEW.id = ANY (ARRAY['11111111-1111-1111-1111-111111111111'::text]))) EXECUTE FUNCTION admin_private.revoke_case_access_on_case_status_v1();\")",
        "assert overlay_uuid and dump_uuid and overlay_uuid['id'] != dump_uuid['id']",
        "other_table = canonicalize_when_clause(\"(NEW.status IN ('CLOSED','CANCELLED'))\", trigger='cases_revoke_case_access', table='public.other')",
        "assert other_table == normalize_sql_fragment(\"(NEW.status IN ('CLOSED','CANCELLED'))\")",
        "assert '::text' not in other_table",
        "other_trigger = canonicalize_when_clause(\"(NEW.status IN ('CLOSED','CANCELLED'))\", trigger='not_the_verified_trigger', table='public.cases')",
        "assert other_trigger == normalize_sql_fragment(\"(NEW.status IN ('CLOSED','CANCELLED'))\")",
        "print('unverified-in-blocked')",
      ].join("\n")],
      { encoding: "utf8", cwd: repoRoot },
    )
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain("unverified-in-blocked")
  })

  it("classifies unmatched trigger hashes without printing dump SQL or allowlisting", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-trigger-review-"))
    const review = (schemaExtra: string) => spawnSync(
      "python3",
      [triggerReviewPath, "--dir", dir, "--repo", repoRoot],
      { encoding: "utf8", cwd: repoRoot },
    )
    try {
      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const exact = review("")
      expect(JSON.parse(inspectDump(dir).stdout).status).toBe("PASS")
      expect(exact.status, exact.stderr).toBe(0)
      const exactBody = JSON.parse(exact.stdout)
      expect(exactBody.status).toBe("ALIGNED")
      expect(exactBody.summary.exact_match).toBeGreaterThan(0)
      expect(exact.stdout).not.toContain("CREATE TRIGGER")
      expect(exact.stdout).not.toContain("EXECUTE FUNCTION")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_set_updated_at BEFORE UPDATE ON cases FOR EACH ROW EXECUTE FUNCTION set_updated_at();\n",
      })
      const schema = review("")
      expect(inspectDump(dir).status).toBe(2)
      expect(schema.status).toBe(2)
      const schemaBody = JSON.parse(schema.stdout)
      expect(schemaBody.status).toBe("FORMAT_CANDIDATES")
      expect(schemaBody.unmatched.some((row: { category: string }) => row.category === "format_schema_qualification")).toBe(true)
      expect(schema.stdout).not.toContain("CREATE TRIGGER")
      expect(schema.stdout).not.toContain("EXECUTE FUNCTION")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER admin_audit_immutable BEFORE DELETE OR TRUNCATE OR UPDATE ON public.admin_audit_events FOR EACH STATEMENT EXECUTE FUNCTION admin_private.reject_audit_change_v1();\n",
      })
      const eventOrder = review("")
      expect(inspectDump(dir).status, inspectDump(dir).stderr).toBe(0)
      expect(eventOrder.status, eventOrder.stderr).toBe(0)
      expect(JSON.parse(eventOrder.stdout).status).toBe("ALIGNED")
      expect(eventOrder.stdout).not.toContain("CREATE TRIGGER")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER cases_revoke_case_access AFTER UPDATE OF status ON public.cases FOR EACH ROW WHEN (((NEW.status = ANY (ARRAY['CLOSED'::text, 'CANCELLED'::text])) AND (OLD.status IS DISTINCT FROM NEW.status))) EXECUTE FUNCTION admin_private.revoke_case_access_on_case_status_v1();\n",
      })
      const whenExpr = review("")
      expect(inspectDump(dir).status, inspectDump(dir).stderr).toBe(0)
      expect(whenExpr.status, whenExpr.stderr).toBe(0)
      expect(JSON.parse(whenExpr.stdout).status).toBe("ALIGNED")
      expect(whenExpr.stdout).not.toContain("CLOSED")
      expect(whenExpr.stdout).not.toContain("ARRAY")
      expect(whenExpr.stdout).not.toContain("WHEN (")

      writeDump(dir, {
        schemaExtra:
          "CREATE TRIGGER evil AFTER INSERT ON public.cases FOR EACH ROW EXECUTE FUNCTION public.not_in_overlay();\n",
      })
      const dumpOnly = review("")
      expect(inspectDump(dir).status).toBe(2)
      expect(dumpOnly.status).toBe(2)
      expect(JSON.parse(dumpOnly.stdout).unmatched.some((row: { category: string }) => row.category === "dump_only")).toBe(true)
      expect(dumpOnly.stdout).not.toContain("CREATE TRIGGER")
      expect(dumpOnly.stdout).not.toContain("not_in_overlay();")

      writeDump(dir, {
        schemaExtra:
          "CREATE CONSTRAINT TRIGGER cases_set_updated_at BEFORE UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n",
      })
      const constraint = review("")
      expect(inspectDump(dir).status).toBe(2)
      expect(constraint.status).toBe(2)
      expect(JSON.parse(constraint.stdout).summary.unsupported_advanced_definition).toBeGreaterThan(0)
      expect(constraint.stdout).not.toContain("CREATE CONSTRAINT")
      expect(constraint.stdout).not.toContain("INITIALLY")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 20000)

  it("labels outbound tokens hidden in comments or strings as REVIEW_REQUIRED and BLOCKED", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sql-inspect-hidden-"))
    try {
      writeDump(dir, { schemaExtra: "-- SELECT net.http_get('https://example.invalid');\n" })
      const comment = inspectDump(dir)
      expect(comment.status).toBe(2)
      const commentBody = JSON.parse(comment.stdout)
      expect(commentBody.status).toBe("BLOCKED")
      expect(commentBody.review_required.some((item: { id: string; certainty: string }) => (
        item.certainty === "review_required" && (item.id === "net_http" || item.id === "http_get")
      ))).toBe(true)
      expect(comment.stdout).not.toContain("https://example.invalid")
      expect(comment.stdout).not.toContain("net.http_get")

      writeDump(dir, { schemaExtra: "SELECT 'net.http_post';\n" })
      const stringed = inspectDump(dir)
      expect(stringed.status).toBe(2)
      const stringBody = JSON.parse(stringed.stdout)
      expect(stringBody.review_required.some((item: { certainty: string }) => item.certainty === "review_required")).toBe(true)
      expect(stringed.stdout).not.toContain("net.http_post")

      writeDump(dir, { schemaExtra: "SELECT $$net.http_get$$;\n" })
      const dollar = inspectDump(dir)
      expect(dollar.status).toBe(2)
      expect(JSON.parse(dollar.stdout).review_required.length).toBeGreaterThan(0)

      writeDump(dir, { schemaExtra: "\\timing\n" })
      const unknown = inspectDump(dir)
      expect(unknown.status).toBe(2)
      const unknownBody = JSON.parse(unknown.stdout)
      expect(unknownBody.review_required.some((item: { id: string }) => item.id === "psql_timing")).toBe(true)

      writeDump(dir)
      const localReview = spawnSync("python3", [reviewPath, "--dir", dir, "--repo", repoRoot], {
        encoding: "utf8",
        cwd: repoRoot,
      })
      expect(localReview.status, localReview.stderr).toBe(0)
      const reviewBody = JSON.parse(localReview.stdout)
      expect(reviewBody.status).toBe("REVIEW_REQUIRED")
      expect(reviewBody.inspection_status).toBe("PASS")
      expect(localReview.stdout).not.toContain("CREATE")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("Step 22B read-only CloudShell preflight", () => {
  it("is syntactically valid and does not restore or write", () => {
    const syntax = spawnSync("bash", ["-n", preflightPath], { encoding: "utf8" })
    expect(syntax.status, syntax.stderr).toBe(0)
    expect(preflight).toContain("does not restore")
    expect(preflight).toContain('PINNED_RESTORE_PROJECT_REF="mwslcylayvqjiwdldwos"')
    expect(preflight).toContain('DELETED_RESTORE_PROJECT_REF="wuruhkqptsrovzjrygkq"')
    expect(preflight).toContain("PGSSLMODE=\"verify-full\"")
    expect(preflight).toContain("-starttls postgres")
    expect(preflight).toContain("-verify_hostname")
    expect(preflight).toContain("-verify_return_error")
    expect(preflight).toContain("inner-manifest-mismatch")
    expect(preflight).toContain("^aws-[0-9]+-eu-west-2\\.pooler\\.supabase\\.com$")
    expect(preflight).toContain("postgres|17|0|0|0|false")
    expect(preflight).toContain(EVIDENCE_BUCKET)
    expect(preflight).toContain("simulate-principal-policy")
    expect(preflight).toContain("SIMULATION_ONLY")
    expect(preflight).toContain("s3_inventory_effective")
    expect(preflight).toContain("REVIEW_REQUIRED")
    expect(preflight).toContain("dirty working tree")
    expect(preflight).toContain("status --porcelain")
    expect(preflight).toContain("detached")
    expect(preflight).not.toContain("STEP22B_SKIP_SOURCE_CLEAN_CHECK")
    expect(preflight).toContain("inspect-backup-sql.py")
    expect(preflight).not.toContain("start-build")
    expect(preflight).not.toContain("restore-prod-backup-to-sandbox.sh <")
    expect(preflight).not.toMatch(/psql[^\n]*--file/)
    expect(preflight).not.toMatch(/s3api get-object|s3api head-object/)
    expect(preflight).toContain("Never GetObject, HeadObject, or copy evidence object bytes")
    expect(inspect).toContain("Matched text is never printed")
    expect(preflight).toContain("STEP22B_SUPABASE_CA_FILE")
    expect(preflight).toContain(`PINNED_SUPABASE_CA_SHA256="${PINNED_CA_SHA256}"`)
    expect(preflight).toContain("iam:root")
    expect(preflight).toContain("ProfileRelaunchStep22BRecoveryExecution")
    expect(preflight).toContain("--cli-input-json")
    expect(preflight).toContain("ContextEntries")
    expect(preflight).toContain("ContextKeyName")
    expect(preflight).toContain('"s3:prefix"')
    expect(preflight).toContain("ContextKeyValues")
    expect(preflight).toContain('("s3:prefix", prefix)')
    expect(preflight).toContain('("s3:prefix", "other/")')
    expect(preflight).toContain('simulate("list-cases"')
    expect(preflight).toContain('simulate("list-other"')
    expect(preflight).toContain('simulate("objects"')
    expect(preflight).toContain("list-not-allowed")
    expect(preflight).toContain("MissingContextValues")
    expect(preflight).not.toContain("PGSSLMODE=disable")
    expect(preflight).toContain("do not use openssl s_client -showcerts")
  })

  it("rejects every restore target except the source-pinned recovery ref", () => {
    const denied = [undefined, "", "mguynvowyhupycznwbyd", "wuruhkqptsrovzjrygkq", "cxwwekdzkkjjbiyofrov", "zxrpyhqjlkkyjphctiam"]
    for (const ref of denied) {
      const env = (
        ref === undefined
          ? Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "APPROVED_RESTORE_PROJECT_REF"))
          : { ...process.env, APPROVED_RESTORE_PROJECT_REF: ref }
      ) as NodeJS.ProcessEnv
      const result = spawnSync("bash", [preflightPath], {
        encoding: "utf8",
        env: { ...env, STEP22B_REHEARSAL_T0: "2026-12-30T08:00:00Z" },
        timeout: 8000,
      })
      expect(result.status, `${ref ?? "(unset)"}: ${result.stderr}`).toBe(2)
      expect(`${result.stdout}\n${result.stderr}`).toContain("must equal the source-pinned restore ref mwslcylayvqjiwdldwos")
    }
  })

  it("selects the latest eligible backup, verifies overlay digest and RPO, and reports REVIEW_REQUIRED for IAM", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture, { newestIneligible: true })
      const result = runPreflight(fixture)
      expect(result.status, result.output).toBe(2)
      expect(result.stdout).toContain("OVERALL: REVIEW_REQUIRED")
      expect(result.stdout).toContain(`backup_id: ${BACKUP_ID}`)
      expect(result.stdout).toContain("ledger_digest")
      expect(result.stdout).toContain(DIGEST)
      expect(result.stdout).toContain("sql_inspection: PASS")
      expect(result.stdout).toContain("empty_target: PASS")
      expect(result.stdout).toContain("s3_inventory_iam_simulation: SIMULATION_ONLY")
      expect(result.stdout).toContain("s3_inventory_effective: REVIEW_REQUIRED")
      expect(result.stdout).toContain("bound_backup_id:")
      expect(result.stdout).toContain("bound_archive_sha256:")
      expect(result.stdout).toContain("bound_source_commit:")
      expect(result.stdout).toContain("restore_executed: no")
      expect(result.stdout).toContain("evidence_bytes_read: no")
      expect(result.output).not.toContain(EVIDENCE_KEY)
      expect(result.output).not.toContain(SECRET)
      expect(result.awsLog).toContain("simulate-principal-policy")
      expect(result.awsLog).toContain('"ContextKeyName":"s3:prefix"')
      expect(result.awsLog).toContain("ContextKeyValues")
      expect(result.awsLog).toContain("cases/")
      expect(result.awsLog).toContain('"ContextKeyValues":["other/"]')
      expect(result.awsLog).toContain("s3:GetBucketLocation")
      expect(result.awsLog).toContain("list-attached-role-policies")
      expect(result.awsLog).toContain("list-objects-v2")
      expect(result.awsLog).not.toContain("get-object")
      expect(result.awsLog).not.toContain("head-object")
      expect(result.awsLog).not.toContain("start-build")
      expect(result.awsLog).not.toContain(`s3 cp s3://${EVIDENCE_BUCKET}`)
      expect(result.opensslLog).toContain("-starttls postgres")
      expect(result.opensslLog).toContain("-verify_hostname")
      expect(result.opensslLog).toContain("-verify_return_error")
      expect(result.opensslLog).toContain("-CAfile")
      expect(result.psqlLog).toContain("SELECT")
      expect(result.psqlLog).toContain(`pguser=postgres.${PINNED}`)
      expect(result.psqlLog).toContain("pgsslmode=verify-full")
      expect(result.psqlLog).not.toContain("--file")
      expect(result.psqlLog).not.toContain("INSERT")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("blocks when RPO versus rehearsal T0 exceeds four hours", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture, { createdAt: "2026-12-30T06:39:10Z" })
      const result = runPreflight(fixture, { STEP22B_REHEARSAL_T0: "2026-12-30T12:00:00Z" })
      expect(result.status).toBe(2)
      expect(result.stdout).toContain("OVERALL: BLOCKED")
      expect(result.stdout).toMatch(/rpo_vs_t0\s+BLOCKED/)
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("blocks unreviewed executable SQL and does not print dump text", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture, { schemaExtra: "CREATE EXTENSION pg_net;\nSELECT net.http_get('https://example.invalid');\n" })
      const result = runPreflight(fixture)
      expect(result.status).toBe(2)
      expect(result.stdout).toContain("OVERALL: BLOCKED")
      expect(result.output).toContain("UNREVIEWED")
      expect(result.output).toContain("outbound_http")
      expect(result.output).not.toContain("https://example.invalid")
      expect(result.output).not.toContain("net.http_get")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("blocks when evidence GetObject is not denied", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture, { iamGetObject: "allowed" })
      const result = runPreflight(fixture)
      expect(result.status).toBe(2)
      expect(result.stdout).toContain("s3_inventory_iam_simulation: BLOCKED")
      expect(result.stdout).toContain("s3_inventory_effective: BLOCKED")
      expect(result.awsLog).not.toContain("get-object")
      expect(result.output).not.toContain(EVIDENCE_KEY)
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("does not treat IAM simulation as effective inventory-only proof", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture, { identityAllowsGetObject: true })
      const result = runPreflight(fixture)
      expect(result.status).toBe(2)
      expect(result.stdout).toContain("s3_inventory_iam_simulation: SIMULATION_ONLY")
      expect(result.stdout).toContain("s3_inventory_effective: BLOCKED")
      expect(result.awsLog).toContain("list-attached-role-policies")
      expect(result.awsLog).toContain("get-policy-version")
      expect(result.awsLog).not.toContain("get-object")
      expect(result.output).not.toContain(EVIDENCE_KEY)
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("stops before the database when TLS verification fails", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture)
      const result = runPreflight(fixture, { FAKE_TLS_FAIL: "1" })
      expect(result.status).toBe(2)
      expect(result.stdout).toMatch(/tls_endpoint\s+BLOCKED/)
      expect(result.output).toContain("database not contacted")
      expect(result.opensslLog).toContain("s_client")
      expect(result.psqlLog).not.toContain("SELECT")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("blocks inherited PGHOSTADDR before contacting the database", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture)
      const result = runPreflight(fixture, { PGHOSTADDR: "10.0.0.1" })
      expect(result.status).toBe(2)
      expect(result.stdout).toMatch(/libpq_settings\s+BLOCKED/)
      expect(result.output).toContain("inherited-PGHOSTADDR")
      expect(result.psqlLog).not.toContain("SELECT")
      expect(result.opensslLog).toBe("")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("blocks a dirty working tree, a git status failure, and a non-detached HEAD", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture)
      const dirty = runPreflight(fixture, { FAKE_GIT_DIRTY: "1" })
      expect(dirty.status).toBe(2)
      expect(dirty.stdout).toMatch(/source_commit\s+BLOCKED/)
      expect(dirty.output).toContain("dirty working tree")

      const statusFail = runPreflight(fixture, { FAKE_GIT_STATUS_FAIL: "1" })
      expect(statusFail.status).toBe(2)
      expect(statusFail.output).toContain("git status failed")

      const attached = runPreflight(fixture, { FAKE_GIT_ABBREV: "cursor/step-22b-preflight-8c12" })
      expect(attached.status).toBe(2)
      expect(attached.output).toContain("not detached HEAD")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  }, 20000)

  it("revalidates the inner archive manifest after extraction", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture, { innerCreatedAt: "2026-12-30T01:00:00Z" })
      const result = runPreflight(fixture)
      expect(result.status).toBe(2)
      expect(result.stdout).toMatch(/backup_checksum_manifest\s+BLOCKED/)
      expect(result.output).toContain("inner-manifest-mismatch")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("blocks a non-empty or wrong-region recovery target", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture)
      const region = runPreflight(fixture, { STEP22B_RESTORE_POOLER_HOST: "aws-0-eu-west-1.pooler.supabase.com" })
      expect(region.status).toBe(2)
      expect(region.output).toContain("Unexpected pooler hostname")

      const nonempty = runPreflight(fixture, { FAKE_EMPTY_CHECK: "postgres|17|3|1|2|true" })
      expect(nonempty.status).toBe(2)
      expect(nonempty.output).toContain("Target is not empty PostgreSQL 17")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  })

  it("validates the official Supabase CA fingerprint and rejects a counterfeit Supabase-named CA", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "step22b-ca-"))
    try {
      const ok = spawnSync("python3", [caValidatePath, "--file", officialCaPath], { encoding: "utf8" })
      expect(ok.status, ok.stderr).toBe(0)
      const body = JSON.parse(ok.stdout)
      expect(body.ok).toBe(true)
      expect(body.sha256).toBe(PINNED_CA_SHA256)
      expect(body.pin).toBe(PINNED_CA_SHA256)

      const counterfeit = mintSupabaseCa(dir)
      expect(counterfeit.sha256).not.toBe(PINNED_CA_SHA256)
      const fake = spawnSync("python3", [caValidatePath, "--file", counterfeit.file], { encoding: "utf8" })
      expect(fake.status).toBe(2)
      expect(JSON.parse(fake.stdout).reason).toBe("ca-fingerprint-mismatch")
      expect(JSON.parse(fake.stdout).ok).toBe(false)

      const other = path.join(dir, "other.pem")
      const minted = spawnSync(
        "openssl",
        [
          "req", "-x509", "-newkey", "rsa:2048", "-nodes",
          "-keyout", path.join(dir, "other-key.pem"),
          "-out", other, "-days", "1",
          "-subj", "/CN=Example Root",
          "-addext", "basicConstraints=critical,CA:TRUE",
        ],
        { encoding: "utf8" },
      )
      expect(minted.status, minted.stderr).toBe(0)
      const rejected = spawnSync("python3", [caValidatePath, "--file", other], { encoding: "utf8" })
      expect(rejected.status).toBe(2)
      expect(JSON.parse(rejected.stdout).reason).toBe("ca-fingerprint-mismatch")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("requires an operator-supplied official Supabase CA and records its fingerprint", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture)
      const missing = runPreflight(fixture, { STEP22B_SUPABASE_CA_FILE: undefined })
      expect(missing.status).toBe(2)
      expect(missing.output).toContain("Official recovery-project Supabase CA is required")
      expect(missing.psqlLog).not.toContain("SELECT")

      const mismatch = runPreflight(fixture, { STEP22B_EXPECTED_SUPABASE_CA_SHA256: "a".repeat(64) })
      expect(mismatch.status).toBe(2)
      expect(mismatch.output).toContain("ca-fingerprint-mismatch")
      expect(mismatch.psqlLog).not.toContain("SELECT")

      const ok = runPreflight(fixture)
      expect(ok.stdout).toMatch(/tls_endpoint\s+PASS/)
      expect(ok.stdout).toContain(`tls_ca_sha256: ${PINNED_CA_SHA256}`)
      expect(ok.psqlLog).toContain("pgsslmode=verify-full")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  }, 20000)

  it("refuses iam:root and unapproved callers before archive download or recovery DB contact", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture)
      const root = runPreflight(fixture, {
        FAKE_CALLER_ARN: "arn:aws:iam::337909767363:root",
      })
      expect(root.status).toBe(2)
      expect(root.output).toContain("iam:root")
      expect(root.stdout).toMatch(/iam_caller\s+BLOCKED/)
      expect(root.stdout).toMatch(/s3_inventory_effective\s+BLOCKED/)
      expect(root.awsLog).not.toContain("simulate-principal-policy")
      expect(root.awsLog).not.toContain("s3 cp")
      expect(root.awsLog).not.toContain("list-objects-v2")
      expect(root.psqlLog).not.toContain("SELECT")
      expect(root.opensslLog).toBe("")
      expect(root.output).not.toContain(EVIDENCE_KEY)

      const cloudshell = runPreflight(fixture, {
        FAKE_CALLER_ARN: "arn:aws:sts::337909767363:assumed-role/CloudShellRole/session",
      })
      expect(cloudshell.status).toBe(2)
      expect(cloudshell.stdout).toMatch(/iam_caller\s+BLOCKED/)
      expect(cloudshell.output).toContain("unapproved-caller")
      expect(cloudshell.awsLog).not.toContain("s3 cp")
      expect(cloudshell.awsLog).not.toContain("list-objects-v2")
      expect(cloudshell.psqlLog).not.toContain("SELECT")
      expect(cloudshell.opensslLog).toBe("")

      const recovery = runPreflight(fixture, {
        FAKE_CALLER_ARN: APPROVED_CALLER_ARN,
      })
      expect(recovery.status).toBe(2)
      expect(recovery.stdout).toContain("OVERALL: REVIEW_REQUIRED")
      expect(recovery.stdout).toContain("s3_inventory_iam_simulation: SIMULATION_ONLY")
      expect(recovery.stdout).toContain("s3_inventory_effective: REVIEW_REQUIRED")
      expect(recovery.stdout).toMatch(/iam_caller\s+PASS/)
      expect(recovery.awsLog).toContain("ContextKeyValues")
      expect(recovery.awsLog).toContain("cases/")
      expect(recovery.awsLog).toContain("other/")
      expect(recovery.awsLog).toContain("s3:GetBucketLocation")
      expect(recovery.awsLog).not.toContain("get-object")
      const simulateLines = recovery.awsLog.split("\n").filter(line => line.includes("simulate-principal-policy"))
      expect(simulateLines.some(line => line.includes("s3:ListBucket") && !line.includes("s3:GetObject"))).toBe(true)
      expect(simulateLines.some(line => line.includes("s3:GetObject") && !line.includes("s3:ListBucket"))).toBe(true)
      expect(simulateLines.some(line => line.includes("s3:ListBucket") && line.includes("s3:GetObject"))).toBe(false)
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  }, 20000)

  it("fails closed when other-prefix or GetBucketLocation simulation results are missing", () => {
    const otherFixture = createPreflightFixture()
    const locationFixture = createPreflightFixture()
    try {
      seedBackup(otherFixture, { iamOtherList: "missing" })
      const missingOther = runPreflight(otherFixture)
      expect(missingOther.status).toBe(2)
      expect(missingOther.stdout).toContain("s3_inventory_iam_simulation: BLOCKED")
      expect(missingOther.output).toContain("other-prefix-not-denied")
      expect(missingOther.awsLog).not.toContain("get-object")

      seedBackup(locationFixture, { iamLocation: "missing" })
      const missingLocation = runPreflight(locationFixture)
      expect(missingLocation.status).toBe(2)
      expect(missingLocation.stdout).toContain("s3_inventory_iam_simulation: BLOCKED")
      expect(missingLocation.output).toContain("get-bucket-location-not-allowed")
      expect(missingLocation.awsLog).not.toContain("get-object")
    } finally {
      rmSync(otherFixture.root, { recursive: true, force: true })
      rmSync(locationFixture.root, { recursive: true, force: true })
    }
  }, 20000)

  it("diagnoses IAM simulations one action and resource at a time without broadening permissions", () => {
    const fixture = createPreflightFixture()
    try {
      seedBackup(fixture)
      const env = {
        ...process.env,
        PATH: `${fixture.bin}:${process.env.PATH}`,
        FAKE_AWS_LOG: path.join(fixture.root, "aws.log"),
        FAKE_AWS_ROOT: fixture.awsRoot,
        FAKE_CALLER_ARN: APPROVED_CALLER_ARN,
      }
      const diagnostic = spawnSync("python3", [iamDiagnosePath], { encoding: "utf8", cwd: repoRoot, env })
      expect(diagnostic.status, diagnostic.stderr).toBe(0)
      const body = JSON.parse(diagnostic.stdout)
      expect(body.status).toBe("DIAGNOSTIC_ONLY")
      expect(body.probes.some((row: { probe: string; decision: string }) => (
        row.probe === "evidence-list-cases" && row.decision === "allowed"
      ))).toBe(true)
      expect(body.probes.some((row: { probe: string; decision: string }) => (
        row.probe === "evidence-list-other" && row.decision === "implicitdeny"
      ))).toBe(true)
      expect(body.probes.some((row: { probe: string; missing_context: string[] }) => (
        row.probe === "evidence-list-no-context"
      ))).toBe(true)
      expect(body.probes.some((row: { probe: string; decision: string }) => (
        row.probe === "evidence-list-cases-delimiter" && row.decision === "allowed"
      ))).toBe(true)
      const objectProbes = body.probes.filter((row: { action: string }) => (
        row.action.startsWith("s3:") && !row.action.includes("ListBucket") && !row.action.includes("GetBucketLocation")
      ))
      expect(objectProbes.length).toBe(16)
      expect(objectProbes.every((row: { decision: string }) => (
        row.decision === "implicitdeny" || row.decision === "explicitdeny"
      ))).toBe(true)
      const awsLog = readFileSync(path.join(fixture.root, "aws.log"), "utf8")
      expect(awsLog).toContain("simulate-principal-policy")
      expect(awsLog).toContain("--cli-input-json")
      const delimiterLine = awsLog.split("\n").find(line => line.includes('"s3:delimiter"'))
      expect(delimiterLine).toBeDefined()
      expect(delimiterLine).toContain('"s3:prefix"')
      expect(delimiterLine).toContain("cases/")
      expect(awsLog.split("\n").some(line => line.includes("s3:ListBucket") && line.includes("s3:GetObject"))).toBe(false)
      expect(awsLog).not.toContain("get-object")
      expect(awsLog).not.toContain("head-object")
      expect(diagnostic.stdout).not.toContain("PutRolePolicy")

      const root = spawnSync("python3", [iamDiagnosePath], {
        encoding: "utf8",
        cwd: repoRoot,
        env: { ...env, FAKE_CALLER_ARN: "arn:aws:iam::337909767363:root" },
      })
      expect(root.status).toBe(2)
      expect(JSON.parse(root.stdout).reason).toBe("iam-root")
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  }, 20000)
})
