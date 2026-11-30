import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  APPROVED_TELLOYA_BODY_BYTES,
  APPROVED_TELLOYA_BODY_SHA256,
  APPROVED_TELLOYA_CANCELLATION_CHARS,
  APPROVED_TELLOYA_CANCELLATION_SHA256,
  CANONICAL_LEDGER_HEAD,
  CANONICAL_MIGRATION_COUNT,
  CLEAN_DEV_POOLER_HOST,
  CLEAN_DEV_PROJECT_REF,
  HOSTED_RESTORE_PHASES,
  HOSTED_TELLOYA_AGREEMENT,
  PINNED_SUPABASE_CLI,
  ROLLBACK_DEV_PROJECT_REF,
  SECRET_CLEAN_DEV_DB_URL,
  assertApprovedTelloyaPackage,
  assertCanonicalMigrationInventory,
  buildOfficialPushCommand,
  buildR2Plan,
  canonicalMigrationVersions,
  databaseUrlLooksSafe,
  loadApprovedTelloyaPackage,
  parseCleanDevDatabaseUrl,
  workflowDeliversApprovedCatalogue,
} from "./dev-clean-r2"
import { runOpsDevR2 } from "./dev-clean-r2-cli"
import { PROD_FORBIDDEN_PROJECT_REF } from "./dev-clean-boot"
import {
  assertOfficialPushArgv,
  assertPinnedDbPushHelp,
  assertSourceSha,
  evaluateHostedCatalogue,
  evaluateHostedLedger,
  evaluateHostedPreflight,
} from "./dev-clean-r2-url"

const repoRoot = new URL("../../../../", import.meta.url)
const repoPath = fileURLToPath(repoRoot)

function directUrl(overrides: { user?: string; host?: string; port?: string; db?: string; query?: string; password?: string } = {}) {
  const user = overrides.user ?? "postgres"
  const password = overrides.password ?? "not-a-secret"
  const host = overrides.host ?? `db.${CLEAN_DEV_PROJECT_REF}.supabase.co`
  const port = overrides.port ?? "5432"
  const db = overrides.db ?? "postgres"
  const query = overrides.query ?? "sslmode=require"
  return `postgresql://${user}:${password}@${host}:${port}/${db}?${query}`
}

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
    expect(assertCanonicalMigrationInventory()).toEqual([])
    expect(canonicalMigrationVersions()).toHaveLength(130)
    expect(canonicalMigrationVersions().at(-1)).toBe(CANONICAL_LEDGER_HEAD)
    expect(dry.command).toEqual(buildOfficialPushCommand({ apply: false }))
    expect(assertOfficialPushArgv(dry.command)).toEqual([])
    expect(assertOfficialPushArgv(buildOfficialPushCommand({ apply: true }))).toEqual([])
    expect(dry.command).toContain("--dry-run")
    expect(dry.command).toContain("--skip-vault")
    expect(dry.command.join(" ")).toContain("--db-url=$CLEAN_DEV_SUPABASE_DB_URL")
    expect(dry.command.join(" ")).not.toContain("--project-ref")
    expect(dry.command.join(" ")).not.toContain("--linked")
    expect(dry.command.join(" ")).not.toContain(ROLLBACK_DEV_PROJECT_REF)
    expect(workflowDeliversApprovedCatalogue()).toBe(true)
    expect(HOSTED_RESTORE_PHASES.find(phase => phase.id === "approved-config-restore")?.workflow).toBe(false)

    expect(buildR2Plan({ projectRef: ROLLBACK_DEV_PROJECT_REF, apply: true }).allowed).toBe(false)
    expect(buildR2Plan({ projectRef: PROD_FORBIDDEN_PROJECT_REF }).target).toBe("production")
    expect(SECRET_CLEAN_DEV_DB_URL).toBe("CLEAN_DEV_SUPABASE_DB_URL")
    expect(PINNED_SUPABASE_CLI).toBe("2.119.0")
  })

  it("prints a dry-run CLI and refuses rollback flags", () => {
    const dry = runOpsDevR2(["--target=clean-dev", `--project-ref=${CLEAN_DEV_PROJECT_REF}`])
    expect(dry.exitCode).toBe(0)
    expect(dry.stdout).toContain("did not open a database socket")
    expect(dry.stdout).toContain("approved-config-restore workflow=false")
    const rollback = runOpsDevR2(["--target=hosted-dev", `--project-ref=${ROLLBACK_DEV_PROJECT_REF}`, "--apply"])
    expect(rollback.exitCode).toBe(2)
    const wrapped = spawnSync(process.execPath, ["scripts/ops-dev-r2-clean-deploy.mjs", "--project-ref=" + ROLLBACK_DEV_PROJECT_REF], {
      cwd: repoPath,
      encoding: "utf8",
    })
    expect(wrapped.status).toBe(2)
    const ok = spawnSync(process.execPath, ["scripts/ops-dev-r2-clean-deploy.mjs", "--target=clean-dev"], {
      cwd: repoPath,
      encoding: "utf8",
    })
    expect(ok.status).toBe(0)
    expect(ok.stdout).toContain("files=130")
    expect(ok.stdout).toContain("--dry-run")
    expect(ok.stdout).not.toContain("--project-ref")
  })
})

describe("OPS-DEV-R2 database URL parser", () => {
  it("accepts only the clean-dev direct host or the confirmed aws-1 eu-west-2 pooler", () => {
    expect(CLEAN_DEV_POOLER_HOST).toBe("aws-1-eu-west-2.pooler.supabase.com")
    expect(parseCleanDevDatabaseUrl(directUrl()).ok).toBe(true)
    const pooler = directUrl({
      user: `postgres.${CLEAN_DEV_PROJECT_REF}`,
      host: CLEAN_DEV_POOLER_HOST,
      port: "5432",
      password: "dummy-secret",
    })
    const poolerParsed = parseCleanDevDatabaseUrl(pooler)
    expect(poolerParsed.ok).toBe(true)
    expect(poolerParsed.mode).toBe("pooler")
    expect(poolerParsed.host).toBe(CLEAN_DEV_POOLER_HOST)
    expect(parseCleanDevDatabaseUrl(directUrl({
      user: `postgres.${CLEAN_DEV_PROJECT_REF}`,
      host: CLEAN_DEV_POOLER_HOST,
      port: "6543",
    })).ok).toBe(true)
    expect(databaseUrlLooksSafe(directUrl()).ok).toBe(true)
    expect(databaseUrlLooksSafe(pooler).ok).toBe(true)
  })

  it("rejects stale aws-0 pooler, lookalikes, wrong user, old DEV, Production, and unsafe SSL", () => {
    const rejected = [
      directUrl({
        user: `postgres.${CLEAN_DEV_PROJECT_REF}`,
        host: "aws-0-eu-west-2.pooler.supabase.com",
      }),
      directUrl({
        user: `postgres.${CLEAN_DEV_PROJECT_REF}`,
        host: "aws-1-eu-west-2.pooler.supabase.com.evil.example",
      }),
      directUrl({
        user: `postgres.${CLEAN_DEV_PROJECT_REF}`,
        host: "aws-2-eu-west-2.pooler.supabase.com",
      }),
      directUrl({ user: "postgres", host: CLEAN_DEV_POOLER_HOST }),
      directUrl({ user: `postgres.${ROLLBACK_DEV_PROJECT_REF}`, host: CLEAN_DEV_POOLER_HOST }),
      directUrl({ password: CLEAN_DEV_PROJECT_REF, host: `db.${ROLLBACK_DEV_PROJECT_REF}.supabase.co` }),
      directUrl({ host: "evil.example", query: `sslmode=require&application_name=${CLEAN_DEV_PROJECT_REF}` }),
      directUrl({ user: `postgres.${CLEAN_DEV_PROJECT_REF}`, host: "localhost" }),
      directUrl({ query: "" }).replace(/\?$/, ""),
      directUrl({ query: "sslmode=disable" }),
      directUrl({ port: "6543" }),
      directUrl({ db: "other" }),
      directUrl({ host: `db.${PROD_FORBIDDEN_PROJECT_REF}.supabase.co` }),
    ]
    for (const url of rejected) {
      expect(parseCleanDevDatabaseUrl(url).ok).toBe(false)
      const spawned = spawnSync(process.execPath, ["scripts/ops-dev-r2-url.mjs", "--stdin"], {
        cwd: repoPath,
        encoding: "utf8",
        input: url,
      })
      expect(spawned.status).toBe(2)
      expect(spawned.stdout).not.toMatch(/dummy-secret|super-secret|password/i)
    }
  })

  it("agrees with the Actions stdin parser for aws-1 pooler and never echoes credentials", () => {
    const url = directUrl({
      user: `postgres.${CLEAN_DEV_PROJECT_REF}`,
      host: CLEAN_DEV_POOLER_HOST,
      password: "super-secret-value",
    })
    const spawned = spawnSync(process.execPath, ["scripts/ops-dev-r2-url.mjs", "--stdin"], {
      cwd: repoPath,
      encoding: "utf8",
      input: url,
    })
    expect(spawned.status).toBe(0)
    expect(spawned.stdout).not.toContain("super-secret-value")
    expect(JSON.parse(spawned.stdout).ok).toBe(true)
    expect(JSON.parse(spawned.stdout).host).toBe(CLEAN_DEV_POOLER_HOST)
    expect(JSON.parse(spawned.stdout).host).toBe(parseCleanDevDatabaseUrl(url).host)
  })
})

describe("OPS-DEV-R2 hosted evaluators", () => {
  it("requires an empty preflight and an exact 130-row ledger", () => {
    expect(evaluateHostedPreflight({ publicTables: 0, migrationLedgerPresent: 0, authUsers: 0 }).ok).toBe(true)
    expect(evaluateHostedPreflight({ publicTables: 1, migrationLedgerPresent: 0, authUsers: 0 }).ok).toBe(false)
    expect(evaluateHostedPreflight({ publicTables: 0, migrationLedgerPresent: 1, authUsers: 0 }).ok).toBe(false)
    const versions = canonicalMigrationVersions()
    expect(evaluateHostedLedger({
      migrationRows: 130,
      head: CANONICAL_LEDGER_HEAD,
      versions,
      expectedVersions: versions,
    }).ok).toBe(true)
    expect(evaluateHostedLedger({
      migrationRows: 127,
      head: CANONICAL_LEDGER_HEAD,
      expectedVersions: versions,
    }).ok).toBe(false)
    expect(evaluateHostedCatalogue({
      telloyaCatalogueStatus: "DRAFT",
      telloyaContentHash: HOSTED_TELLOYA_AGREEMENT.contentHash,
      telloyaBodySha: APPROVED_TELLOYA_BODY_SHA256,
      telloyaPlans: 3,
      sharedApproved: 6,
      sharedPrices: 5,
      expectedContentHash: HOSTED_TELLOYA_AGREEMENT.contentHash,
      expectedBodySha: APPROVED_TELLOYA_BODY_SHA256,
    }).ok).toBe(false)
    expect(assertSourceSha("a".repeat(40), "a".repeat(40))).toEqual([])
    expect(assertSourceSha("a".repeat(40), "b".repeat(40)).length).toBeGreaterThan(0)
  })
})

describe("OPS-DEV-R2 pinned CLI syntax", () => {
  it("executes supabase@2.119.0 db push --help without credentials", () => {
    const version = spawnSync("npx", ["--yes", `supabase@${PINNED_SUPABASE_CLI}`, "--version"], {
      cwd: repoPath,
      encoding: "utf8",
      timeout: 120000,
    })
    expect(version.status).toBe(0)
    expect(`${version.stdout}\n${version.stderr}`).toContain(PINNED_SUPABASE_CLI)

    const help = spawnSync("npx", ["--yes", `supabase@${PINNED_SUPABASE_CLI}`, "db", "push", "--help"], {
      cwd: repoPath,
      encoding: "utf8",
      timeout: 120000,
    })
    expect(help.status).toBe(0)
    const text = `${help.stdout}\n${help.stderr}`
    // Help text no longer embeds the CLI version string; pin is checked via --version above.
    expect(assertPinnedDbPushHelp(text)).toEqual([])
    const hosted = readFileSync(new URL("../../../../scripts/ops-dev-r2-hosted.sh", import.meta.url), "utf8")
    expect(hosted).toContain("--db-url")
    expect(hosted).toContain("--skip-vault")
    expect(hosted).not.toContain("--project-ref")
    expect(hosted).toContain("approved-configuration restore is not a GitHub Actions phase")
  }, 180000)
})
