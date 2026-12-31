import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const repoRoot = path.resolve(new URL("../../../..", import.meta.url).pathname)
const scriptPath = path.join(repoRoot, "scripts/recovery/restore-prod-backup-to-sandbox.sh")
const runbookPath = path.join(repoRoot, "docs/admin/production-db-restore-rehearsal.md")
const script = readFileSync(scriptPath, "utf8")
const runbook = readFileSync(runbookPath, "utf8")

describe("SEC-01 isolated restore runbook", () => {
  it("is syntactically valid bash", () => {
    const result = spawnSync("bash", ["-n", scriptPath], { encoding: "utf8" })
    expect(result.status, result.stderr).toBe(0)
  })

  it("rejects a missing backup ID without performing work", () => {
    const result = spawnSync("bash", [scriptPath], { encoding: "utf8" })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("Supply one UTC backup ID")
  })

  it("rejects restore without a preflight-approved backup ID and hash", () => {
    const result = spawnSync("bash", [scriptPath, "20261230T063910Z"], {
      encoding: "utf8",
      env: {
        ...process.env,
        APPROVED_RESTORE_PROJECT_REF: "mwslcylayvqjiwdldwos",
      } as NodeJS.ProcessEnv,
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("STEP22B_APPROVED_BACKUP_ID")
    expect(result.stdout).not.toContain("=== 1. Verify AWS account")
  })

  it("rejects restore without a preflight-approved source commit", () => {
    const result = spawnSync("bash", [scriptPath, "20261230T063910Z"], {
      encoding: "utf8",
      env: {
        ...process.env,
        APPROVED_RESTORE_PROJECT_REF: "mwslcylayvqjiwdldwos",
        STEP22B_APPROVED_BACKUP_ID: "20261230T063910Z",
        STEP22B_APPROVED_ARCHIVE_SHA256: "a".repeat(64),
      } as NodeJS.ProcessEnv,
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("STEP22B_APPROVED_SOURCE_COMMIT")
    expect(result.stdout).not.toContain("=== 1. Verify AWS account")
  })

  it("rejects every restore target except the source-pinned recovery ref", () => {
    const pinned = script.match(/PINNED_RESTORE_PROJECT_REF="([a-z0-9]{20})"/)?.[1]
    expect(pinned).toBe("mwslcylayvqjiwdldwos")
    expect(script).toContain('PINNED_RESTORE_PROJECT_NAME="ProfileRelaunch-Restore-22B"')
    expect(script).toContain('PINNED_RESTORE_ORG_NAME="ProfileRelaunch-Recovery"')
    expect(script).toContain('PINNED_RESTORE_REGION="eu-west-2"')
    expect(script).toContain("Env var alone is not a sufficient control")
    expect(script).toContain("RESTORE_REF=\"$PINNED_RESTORE_PROJECT_REF\"")

    const denied = [
      undefined,
      "",
      "mguynvowyhupycznwbyd",
      "wuruhkqptsrovzjrygkq",
      "cxwwekdzkkjjbiyofrov",
      "zxrpyhqjlkkyjphctiam",
      "rmzozuiamjcclvtgutgd",
      "abcdefghijklmnopqrst",
      "ProfileRelaunch-Restore-22B",
    ]
    for (const ref of denied) {
      const env = (
        ref === undefined
          ? Object.fromEntries(
              Object.entries(process.env).filter(
                ([key]) => key !== "APPROVED_RESTORE_PROJECT_REF",
              ),
            )
          : { ...process.env, APPROVED_RESTORE_PROJECT_REF: ref }
      ) as NodeJS.ProcessEnv
      const result = spawnSync("bash", [scriptPath, "20261230T063910Z"], {
        encoding: "utf8",
        env,
      })
      expect(result.status, `${ref ?? "(unset)"}: ${result.stderr}`).toBe(2)
      expect(result.stderr).toContain("must equal the source-pinned restore ref mwslcylayvqjiwdldwos")
      expect(result.stdout).not.toContain("=== 1. Verify AWS account")
    }
  })

  it("pins the source and dedicated destination; does not use standard DEV", () => {
    expect(script).toContain('SOURCE_REF="cxwwekdzkkjjbiyofrov"')
    expect(script).toContain('INACTIVE_RESTORE_PROJECT_REF="mguynvowyhupycznwbyd"')
    expect(script).toContain('DELETED_RESTORE_PROJECT_REF="wuruhkqptsrovzjrygkq"')
    expect(script).toContain('PINNED_RESTORE_PROJECT_REF="mwslcylayvqjiwdldwos"')
    expect(script).toContain("APPROVED_RESTORE_PROJECT_REF")
    expect(script).toContain('EXPECTED_TARGET_PROJECT_REF="$RESTORE_REF"')
    expect(script).toContain('APPROVED_PRODUCTION_LEDGER_DIGEST="4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2"')
    expect(script).toContain("rmzozuiamjcclvtgutgd")
    expect(script).toContain("zxrpyhqjlkkyjphctiam")
    expect(script).toContain('PGUSER="postgres.$RESTORE_REF"')
    expect(script).toContain('PGSSLMODE="verify-full"')
    expect(script).toContain("STEP22B_SUPABASE_CA_FILE")
    expect(script).toContain("validate-supabase-ca.py")
    expect(script).toContain("iam:root")
    expect(script).toContain("ProfileRelaunchStep22BRecoveryExecution")
    expect(script).toContain('PINNED_SUPABASE_CA_SHA256="807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"')
    expect(script.indexOf("assumed-role/${APPROVED_RECOVERY_ROLE}")).toBeLessThan(
      script.indexOf("=== 2. Download original backup"),
    )
    expect(script).toContain("PGHOSTADDR")
    expect(script).toContain("-starttls postgres")
    expect(script).toContain("-verify_hostname")
    expect(script).toContain("STEP22B_APPROVED_BACKUP_ID")
    expect(script).toContain("STEP22B_APPROVED_ARCHIVE_SHA256")
    expect(script).toContain("STEP22B_APPROVED_SOURCE_COMMIT")
    expect(script).toContain("status --porcelain")
    expect(script).toContain("clean detached checkout")
    expect(script).not.toContain("STEP22B_SKIP_SOURCE_CLEAN_CHECK")
    expect(script).toContain('if [[ "$CHECK" != "postgres|17|0|0|0|false" ]]')
    expect(script).toContain('if [[ "$CONFIRM" != "RESTORE $RESTORE_REF" ]]')
    expect(script).toContain("^aws-[0-9]+-eu-west-2\\.pooler\\.supabase\\.com$")
    expect(script).not.toContain("eu-west-1\\.pooler")
    expect(script).not.toMatch(/PINNED_RESTORE_PROJECT_REF="(cxwwekdzkkjjbiyofrov|zxrpyhqjlkkyjphctiam|rmzozuiamjcclvtgutgd|mguynvowyhupycznwbyd|wuruhkqptsrovzjrygkq)"/)
    const operator = readFileSync(path.join(repoRoot, "scripts/recovery/step-22b-operator.sh"), "utf8")
    expect(operator).toContain("export APPROVED_RESTORE_PROJECT_REF=mwslcylayvqjiwdldwos")
    expect(operator).not.toContain("export APPROVED_RESTORE_PROJECT_REF=wuruhkqptsrovzjrygkq")
    const postRestore = readFileSync(path.join(repoRoot, "scripts/recovery/step-22b-post-restore.sh"), "utf8")
    expect(postRestore).toContain("REF=mwslcylayvqjiwdldwos")
    expect(postRestore).not.toMatch(/^REF=wuruhkqptsrovzjrygkq$/m)
    expect(postRestore).toContain("private_invoker.json")
    expect(postRestore).toContain("admin_private_effective_unauthorised")
    expect(postRestore).toContain("admin_private_extension_functions")
    const publicExecute = postRestore.split("'public_function_public_execute'")[1].split("'public_function_anon_or_authenticated'")[0]
    expect(publicExecute).toContain("n.nspname='public'")
    expect(publicExecute).not.toContain("admin_private")
    expect(operator).not.toContain("acl_effect_reviewed == true")
    expect(operator).toContain("preflight|restore|validate|archive-review")
    expect(operator).toContain('bash "$DIR/step-22b-archive-review.sh"')
    const archiveReview = readFileSync(
      path.join(repoRoot, "scripts/recovery/step-22b-archive-review.sh"),
      "utf8",
    )
    expect(archiveReview).toContain("PINNED_ARCHIVE_ID=\"20261230T183912Z\"")
    expect(archiveReview).toContain(
      "f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1",
    )
    expect(archiveReview).toContain("012d69ea2222d5d4bd62cb4e1e24cb0a7ba2450d")
    expect(archiveReview).toContain("ProfileRelaunchStep22BRecoveryExecution")
    expect(archiveReview).not.toContain("RESTORE ")
    expect(archiveReview).toContain("review-archive-acl.py")
    expect(archiveReview).toContain('--archive "$TMP/$archive"')
    expect(archiveReview).toContain("extracted directory bypass is not permitted")
    expect(archiveReview).not.toContain("extractall")
    expect(archiveReview).not.toContain("psql")
    const operatorRunbook = readFileSync(
      path.join(repoRoot, "docs/admin/step-22b-operator-runbook.md"),
      "utf8",
    )
    expect(operatorRunbook).toContain("Cleanup checklist (not approved")
    expect(operatorRunbook).toContain("Delete recovery project `ProfileRelaunch-Restore-22B`")
    expect(operatorRunbook).toContain("Archive-bound ACL fidelity **PASS**")
    expect(operatorRunbook).toContain("555a39c8b3d4107eda2e50df826a6e1d74ae48d002f26e8efc07a1960bca5158")
    expect(operatorRunbook).toContain("That **narrow check is PASS")
    expect(operatorRunbook).toContain("Effective inherited grants and per-function RPC purpose/allowlist")
    expect(operatorRunbook).toContain("**Observed 30 Dec 2026**")
    expect(operatorRunbook).toContain("not a future guarantee")
    expect(operatorRunbook).toContain("Gate B **G-B15** remains an outstanding **hosted** Production security")
    expect(operatorRunbook).toContain("20261230120000_public_table_privilege_hardening_v1.sql")
    expect(operatorRunbook).not.toContain("RESTORE Production")
    const rehearsal = readFileSync(
      path.join(repoRoot, "docs/admin/step-22b-recovery-rehearsal.md"),
      "utf8",
    )
    expect(rehearsal).toContain("archive-bound ACL fidelity PASS")
    expect(rehearsal).toContain("Outcome | Database recovery and scoped ACL fidelity recorded")
    expect(rehearsal).toContain("Cleanup not approved")
  })

  it("checks checksum and metadata before any SQL restore", () => {
    expect(script.indexOf('sha256sum "$TMP/$ARCHIVE"')).toBeLessThan(
      script.indexOf("=== 7. Restore roles, neutralize destination default ACLs"),
    )
    expect(script).toContain('diff -q "$TMP/expected-files" "$TMP/actual-files"')
    expect(script).toContain('.source_project_ref == $source')
    expect(script).toContain('.ledger_policy == "current_overlay_baseline"')
    expect(script).toContain('.ledger_digest == $digest')
    expect(script).toContain('.migration_aligned == true')
    expect(script).toContain('.previous_backup_gap_over_rpo == false')
    expect(script).toContain('cmp -s "$TMP/manifest.json" "$TMP/completed.json"')
    expect(script).toContain('classify-production-ledger.py')
    expect(script.indexOf('copy "$TMP/history_data.sql"')).toBeLessThan(
      script.indexOf("=== 7. Restore roles, neutralize destination default ACLs"),
    )
  })

  it("fails closed on changes to the one reviewed role grant", () => {
    expect(script).toContain("if len(lines) != 15:")
    expect(script).toContain("lines[12].strip()")
    expect(script).toContain('"log_min_messages"\\s+TO')
    expect(script).toContain('lines[12] = "-- Omitted unsupported')
    expect(script).toContain('sum("log_min_messages" in line.lower() for line in lines) != 1')
    expect(script).toContain("--single-transaction")
    expect(script).toContain("-v ON_ERROR_STOP=1")
    expect(script).toContain("neutralize-restore-default-acls.sql")
    const apply = script.slice(script.indexOf("=== 7."))
    expect(apply.indexOf("roles-restore.sql")).toBeLessThan(apply.indexOf("NEUTRALIZE_DEFAULT_ACLS"))
    expect(apply.indexOf("NEUTRALIZE_DEFAULT_ACLS")).toBeLessThan(apply.indexOf("schema.sql"))
  })

  it("defines a source-only recovery execution role that is not applied", () => {
    const iam = readFileSync(
      path.join(repoRoot, "infra/aws/step-22b-recovery-execution-role.yaml"),
      "utf8",
    )
    expect(iam).toContain("SOURCE ONLY")
    expect(iam).toContain("Do not create, update, or attach this stack without a separate")
    expect(iam).toContain("RoleName: ProfileRelaunchStep22BRecoveryExecution")
    expect(iam).toContain("ApprovedOperatorPrincipalArn")
    expect(iam).not.toMatch(/ApprovedOperatorPrincipalArn[\s\S]{0,200}Default:/)
    expect(iam).toContain("!Ref ApprovedOperatorPrincipalArn")
    expect(iam).not.toContain("NonRootAccountPrincipalsOnly")
    expect(iam).toContain("aws:PrincipalType: Account")
    expect(iam).toContain("GetBackupBucketLocation")
    expect(iam).toContain("GetEvidenceBucketLocation")
    const backupLocation = iam.split("Sid: GetBackupBucketLocation")[1].split("Sid: ListBackupPrefixes")[0]
    expect(backupLocation).toContain("s3:GetBucketLocation")
    expect(backupLocation).not.toContain("s3:prefix")
    const listBackup = iam.split("Sid: ListBackupPrefixes")[1].split("Sid: GetBackupArchiveObjects")[0]
    expect(listBackup).toContain("s3:ListBucket")
    expect(listBackup).toContain("s3:prefix")
    expect(listBackup).not.toContain("s3:GetBucketLocation")
    expect(iam).toContain("s3:ListBucket")
    expect(iam).toContain("profilerelaunch-prod-db-backups-euw2-20261005")
    expect(iam).toContain("profilerelaunch-evidence-prod-euw2-337909767363")
    expect(iam).toContain("DenyEvidenceObjectIO")
    expect(iam).toContain("s3:GetObject")
    expect(iam).toContain("s3:GetObjectVersion")
    expect(iam).toContain("s3:DeleteObject")
    expect(iam).toContain("codebuild:StartBuild")
    expect(iam).toContain("source-only-not-applied")
  })

  it("documents a non-automated rehearsal and recovery limitations", () => {
    expect(runbook).toContain("Do not rerun")
    expect(runbook).toContain("new reusable utility")
    expect(runbook).toContain("Auth")
    expect(runbook).toContain("61 seconds")
    expect(runbook).toContain("102")
    expect(runbook).toContain("38")
  })
})
