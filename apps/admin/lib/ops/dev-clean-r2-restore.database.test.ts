/**
 * Atomic / idempotent approved-catalogue restore on disposable PGlite.
 * Also proves the operator restore RPC after the 130-file chain.
 */
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { linkDisposableAdmin, type Sql } from "./dev-clean-catalogue"
import {
  assertApprovedConfig,
  collectApprovedConfigValidation,
  runApprovedCatalogueRestore,
} from "./dev-clean-approved-config"
import {
  APPROVED_TELLOYA_BODY_SHA256,
  loadApprovedTelloyaPackage,
} from "./dev-clean-r2"

const db = new PGlite() as unknown as PGlite & Sql
const admin = "34a60592-d948-4f11-9f11-731ff93bf0aa"
const token = "d".repeat(64)
const rpcSql = readFileSync(new URL("../../../../scripts/ops/ops-dev-r2-restore-rpc.sql", import.meta.url), "utf8")

beforeAll(async () => {
  await preparePlatform(db)
  const chain = await applyChain(db)
  expect(chain.applied).toHaveLength(130)
  await linkDisposableAdmin(db, admin)
  await db.query(
    `insert into public.admin_sessions(token_hash, auth_user_id, created_at)
     values ($1, $2, now())`,
    [token, admin],
  )
  await db.exec(rpcSql)
}, 300000)

afterAll(async () => {
  await db.close()
})

describe("OPS-DEV-R2 authenticated restore atomicity", () => {
  it("rolls back a failed restore attempt and leaves journey tables empty", async () => {
    const before = await collectApprovedConfigValidation(db)
    expect(before.telloyaApproved).toBe(0)
    expect(before.sharedApproved).toBe(0)
    const failed = await runApprovedCatalogueRestore(db, admin, "e".repeat(64))
    expect(failed.failures.length).toBeGreaterThan(0)
    const after = await collectApprovedConfigValidation(db)
    expect(after.telloyaApproved).toBe(0)
    expect(after.sharedApproved).toBe(0)
    expect(after.customers).toBe(0)
    expect(after.enquiries).toBe(0)
    expect(after.cases).toBe(0)
  })

  it("restores atomically through the TypeScript transaction helper and is idempotent", async () => {
    const first = await runApprovedCatalogueRestore(db, admin, token)
    expect(first.failures).toEqual([])
    expect(first.bodySha256).toBe(APPROVED_TELLOYA_BODY_SHA256)
    expect(first.statuses.every(status => ["confirmed", "already_confirmed", "replay"].includes(status))).toBe(true)

    const second = await runApprovedCatalogueRestore(db, admin, token)
    expect(second.failures).toEqual([])
    expect(assertApprovedConfig(await collectApprovedConfigValidation(db))).toEqual([])
  })

  it("restores through the operator RPC with matching DB fingerprints and rejects disposable bodies", async () => {
    const pack = loadApprovedTelloyaPackage()
    const hashes = await db.query<{ body_sha: string; content_hash: string }>(
      `select encode(extensions.digest(convert_to($1, 'UTF8'), 'sha256'), 'hex') as body_sha,
              admin_private.commercial_agreement_hash_v1('TELLOYA', $2, $3, $1, $4, $5::jsonb) as content_hash`,
      [pack.body, pack.versionRef, pack.title, pack.cancellation, JSON.stringify(pack.confirmations)],
    )
    const bodySha = hashes.rows[0]?.body_sha
    const contentHash = hashes.rows[0]?.content_hash
    expect(bodySha).toMatch(/^[a-f0-9]{64}$/)
    expect(contentHash).toMatch(/^[a-f0-9]{64}$/)

    const requestId = "55555555-5555-4555-8555-555555555555"
    const ok = await db.query<{ value: { status: string; contentHash: string; bodySha: string } }>(
      `select public.admin_ops_dev_r2_restore_approved_catalogue_v1($1, $2::uuid, $3, $4, $5::jsonb, $6, $7) as value`,
      [token, requestId, pack.body, pack.cancellation, JSON.stringify(pack.confirmations), bodySha, contentHash],
    )
    expect(["restored", "already_restored", "replay"]).toContain(ok.rows[0]?.value.status)
    expect(ok.rows[0]?.value.bodySha).toBe(bodySha)
    expect(ok.rows[0]?.value.contentHash).toBe(contentHash)

    const replay = await db.query<{ value: { status: string } }>(
      `select public.admin_ops_dev_r2_restore_approved_catalogue_v1($1, $2::uuid, $3, $4, $5::jsonb, $6, $7) as value`,
      [token, requestId, pack.body, pack.cancellation, JSON.stringify(pack.confirmations), bodySha, contentHash],
    )
    expect(replay.rows[0]?.value.status).toBe("replay")

    const forbidden = await db.query<{ value: { status: string } }>(
      `select public.admin_ops_dev_r2_restore_approved_catalogue_v1($1, $2::uuid, $3, $4, $5::jsonb, $6, $7) as value`,
      [
        token,
        "66666666-6666-4666-8666-666666666666",
        `${pack.body}\nTELLOYA-OPS-DEV-R1-DISPOSABLE`,
        pack.cancellation,
        JSON.stringify(pack.confirmations),
        bodySha,
        contentHash,
      ],
    )
    expect(["forbidden_fixture", "hash_mismatch"]).toContain(forbidden.rows[0]?.value.status)
  })
})
