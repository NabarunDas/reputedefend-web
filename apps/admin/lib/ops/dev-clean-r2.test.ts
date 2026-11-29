import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  APPROVED_TELLOYA_BODY_BYTES,
  APPROVED_TELLOYA_BODY_SHA256,
  APPROVED_TELLOYA_CANCELLATION_CHARS,
  APPROVED_TELLOYA_CANCELLATION_SHA256,
  CANONICAL_MIGRATION_COUNT,
  CLEAN_DEV_PROJECT_REF,
  HOSTED_TELLOYA_AGREEMENT,
  PINNED_SUPABASE_CLI,
  ROLLBACK_DEV_PROJECT_REF,
  SECRET_CLEAN_DEV_DB_URL,
  assertApprovedTelloyaPackage,
  buildOfficialPushCommand,
  buildR2Plan,
  databaseUrlLooksSafe,
  loadApprovedTelloyaPackage,
} from "./dev-clean-r2"
import { runOpsDevR2 } from "./dev-clean-r2-cli"
import { PROD_FORBIDDEN_PROJECT_REF } from "./dev-clean-boot"

const repoRoot = new URL("../../../../", import.meta.url)

describe("OPS-DEV-R2 approved Telloya package", () => {
  it("loads the issue #497 Section A bytes with the hosted composite hash", () => {
    const pack = loadApprovedTelloyaPackage()
    expect(assertApprovedTelloyaPackage(pack)).toEqual([])
    expect(Buffer.byteLength(pack.body, "utf8")).toBe(APPROVED_TELLOYA_BODY_BYTES)
    expect(pack.bodySha256).toBe(APPROVED_TELLOYA_BODY_SHA256)
    expect(pack.cancellation.length).toBe(APPROVED_TELLOYA_CANCELLATION_CHARS)
    expect(pack.cancellationSha256).toBe(APPROVED_TELLOYA_CANCELLATION_SHA256)
    expect(pack.contentHash).toBe(HOSTED_TELLOYA_AGREEMENT.contentHash)
    expect(pack.versionRef).toBe("TELLOYA-REVIEW-2026-11-28-B")
    expect(pack.body).not.toContain("TELLOYA-OPS-DEV-R1-DISPOSABLE")
  })
})

describe("OPS-DEV-R2 fail-closed plan", () => {
  it("describes clean-dev, refuses rollback DEV and Production, and never executes hosted apply", () => {
    const dry = buildR2Plan({ target: "clean-dev", projectRef: CLEAN_DEV_PROJECT_REF })
    expect(dry.allowed).toBe(true)
    expect(dry.executeHosted).toBe(false)
    expect(dry.inventoryFiles).toBe(CANONICAL_MIGRATION_COUNT)
    expect(dry.command).toEqual(buildOfficialPushCommand({ apply: false }))
    expect(dry.command).toContain("--dry-run")
    expect(dry.command.join(" ")).toContain(CLEAN_DEV_PROJECT_REF)
    expect(dry.command.join(" ")).toContain("--db-url=$CLEAN_DEV_SUPABASE_DB_URL")
    expect(dry.command.join(" ")).not.toContain(ROLLBACK_DEV_PROJECT_REF)

    expect(buildR2Plan({ projectRef: ROLLBACK_DEV_PROJECT_REF, apply: true }).allowed).toBe(false)
    expect(buildR2Plan({ projectRef: PROD_FORBIDDEN_PROJECT_REF }).target).toBe("production")
    expect(databaseUrlLooksSafe(`postgres://postgres.${CLEAN_DEV_PROJECT_REF}@db.example/postgres`).ok).toBe(true)
    expect(databaseUrlLooksSafe(`postgres://postgres.${ROLLBACK_DEV_PROJECT_REF}@db.example/postgres`).ok).toBe(false)
    expect(SECRET_CLEAN_DEV_DB_URL).toBe("CLEAN_DEV_SUPABASE_DB_URL")
    expect(PINNED_SUPABASE_CLI).toBe("2.119.0")
  })

  it("prints a dry-run CLI and refuses rollback flags", () => {
    const dry = runOpsDevR2(["--target=clean-dev", `--project-ref=${CLEAN_DEV_PROJECT_REF}`])
    expect(dry.exitCode).toBe(0)
    expect(dry.stdout).toContain("did not open a database socket")
    const rollback = runOpsDevR2(["--target=hosted-dev", `--project-ref=${ROLLBACK_DEV_PROJECT_REF}`, "--apply"])
    expect(rollback.exitCode).toBe(2)
    const wrapped = spawnSync(process.execPath, ["scripts/ops-dev-r2-clean-deploy.mjs", "--project-ref=" + ROLLBACK_DEV_PROJECT_REF], {
      cwd: fileURLToPath(repoRoot),
      encoding: "utf8",
    })
    expect(wrapped.status).toBe(2)
    const ok = spawnSync(process.execPath, ["scripts/ops-dev-r2-clean-deploy.mjs", "--target=clean-dev"], {
      cwd: fileURLToPath(repoRoot),
      encoding: "utf8",
    })
    expect(ok.status).toBe(0)
    expect(ok.stdout).toContain("files=130")
    expect(ok.stdout).toContain("--dry-run")
  })
})
