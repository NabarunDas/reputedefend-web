/**
 * Atomic / idempotent approved-catalogue restore on disposable PGlite.
 * Proves the hardened operator restore RPC after the 130-file chain.
 */
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import { migrationChain } from "../recovery/manifest"
import { linkDisposableAdmin, type Sql } from "./dev-clean-catalogue"
import {
  assertApprovedConfig,
  collectApprovedConfigValidation,
  runApprovedCatalogueRestore,
} from "./dev-clean-approved-config"
import {
  APPROVED_TELLOYA_BODY_SHA256,
  HOSTED_TELLOYA_AGREEMENT,
  loadApprovedTelloyaPackage,
} from "./approved-catalogue-package"

const db = new PGlite() as unknown as PGlite & Sql
const admin = "34a60592-d948-4f11-9f11-731ff93bf0aa"
const token = "d".repeat(64)
const rpcSql = readFileSync(new URL("../../../../scripts/ops/ops-dev-r2-restore-rpc.sql", import.meta.url), "utf8")
const uninstallSql = readFileSync(new URL("../../../../scripts/ops/ops-dev-r2-restore-rpc-uninstall.sql", import.meta.url), "utf8")

async function callRestore(params: {
  token?: string
  requestId: string
  body?: string
  cancellation?: string
  confirmations?: unknown
}) {
  const pack = loadApprovedTelloyaPackage()
  return db.query<{ value: {
    status: string
    contentHash?: string
    bodySha?: string
    field?: string
    ledgerRows?: number
    ledgerHead?: string
  } }>(
    `select public.admin_ops_dev_r2_restore_approved_catalogue_v1($1, $2::uuid, $3, $4, $5::jsonb) as value`,
    [
      params.token ?? token,
      params.requestId,
      params.body ?? pack.body,
      params.cancellation ?? pack.cancellation,
      JSON.stringify(params.confirmations ?? pack.confirmations),
    ],
  )
}

beforeAll(async () => {
  await preparePlatform(db)
  const chain = await applyChain(db)
  expect(chain.applied).toHaveLength(130)
  // Align digest with hosted SHA-256 so pinned content hashes match.
  await db.exec(`
    CREATE OR REPLACE FUNCTION extensions.digest(data bytea, algo text) RETURNS bytea
    LANGUAGE sql IMMUTABLE AS $$ SELECT sha256(data) $$;
    CREATE OR REPLACE FUNCTION extensions.digest(data text, algo text) RETURNS bytea
    LANGUAGE sql IMMUTABLE AS $$ SELECT sha256(convert_to(data, 'UTF8')) $$;
  `)
  // Hosted Supabase records the 130-file ledger; seed the same for the RPC gate.
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS supabase_migrations;
    CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
      version text PRIMARY KEY,
      name text,
      statements text[]
    );
  `)
  for (const entry of migrationChain) {
    await db.query(
      `insert into supabase_migrations.schema_migrations(version, name, statements)
       values ($1, $2, array[]::text[])
       on conflict (version) do nothing`,
      [entry.version, entry.filename],
    )
  }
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
})

describe("OPS-DEV-R2 hardened restore RPC", () => {
  it("rejects unauthorised callers", async () => {
    const result = await callRestore({
      token: "f".repeat(64),
      requestId: "11111111-1111-4111-8111-111111111111",
    })
    expect(result.rows[0]?.value.status).toBe("unauthorised")
  })

  it("rejects incorrect body / cancellation hashes against independently pinned constants", async () => {
    const pack = loadApprovedTelloyaPackage()
    const badBody = await callRestore({
      requestId: "22222222-2222-4222-8222-222222222222",
      body: `${pack.body}\n`,
    })
    expect(badBody.rows[0]?.value.status).toBe("hash_mismatch")

    const disposable = await callRestore({
      requestId: "33333333-3333-4333-8333-333333333333",
      body: `${pack.body}\nTELLOYA-OPS-DEV-R1-DISPOSABLE`,
    })
    expect(["forbidden_fixture", "hash_mismatch"]).toContain(disposable.rows[0]?.value.status)

    const badCancel = await callRestore({
      requestId: "44444444-4444-4444-8444-444444444444",
      cancellation: `${pack.cancellation}x`,
    })
    expect(badCancel.rows[0]?.value.status).toBe("hash_mismatch")
  })

  it("fails closed on concurrent execution while another actor holds the restore lock", async () => {
    const other = "34a60592-d948-4f11-9f11-731ff93bf0bb"
    await db.query(
      `update admin_private.ops_dev_r2_restore_lock
       set held_by = $1, held_at = now()
       where singleton`,
      [other],
    )
    try {
      const busy = await callRestore({
        requestId: "55555555-5555-4555-8555-555555555555",
      })
      expect(busy.rows[0]?.value.status).toBe("busy")
    } finally {
      await db.query(
        `update admin_private.ops_dev_r2_restore_lock
         set held_by = null, held_at = null
         where singleton`,
      )
    }
  })

  it("fails closed when Telloya is only partially restored", async () => {
    const pack = loadApprovedTelloyaPackage()
    await db.query(
      `insert into public.product_catalogue(code, name, kind, status)
       values ('TELLOYA', 'Telloya', 'STANDALONE', 'APPROVED')
       on conflict (code) do update set status = 'APPROVED'`,
    )
    await db.query(
      `insert into public.commercial_agreement_versions(
         id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
         required_confirmations, status
       ) values (
         '34a60592-d948-4f11-9f11-731ff93bf5ef', 'TELLOYA', $1, $2, $3, $4, $5,
         $6::jsonb, 'DRAFT'
       )`,
      [
        pack.versionRef,
        pack.title,
        pack.body,
        pack.cancellation,
        pack.contentHash,
        JSON.stringify(pack.confirmations),
      ],
    )

    const partial = await callRestore({
      requestId: "66666666-6666-4666-8666-666666666666",
    })
    expect(partial.rows[0]?.value.status).toBe("partial_state")
    expect(partial.rows[0]?.value.field).toBe("telloya_agreement")

    // Forward-only promotion so later restore tests can complete.
    await db.query(
      `update public.commercial_agreement_versions
       set status = 'APPROVED', approved_by = $2, approved_at = now()
       where product_code = 'TELLOYA' and version_ref = $1`,
      [HOSTED_TELLOYA_AGREEMENT.versionRef, admin],
    )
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

  it("restores through the operator RPC with pinned fingerprints and replays idempotently", async () => {
    const pack = loadApprovedTelloyaPackage()
    const requestId = "77777777-7777-4777-8777-777777777777"
    const ok = await callRestore({ requestId })
    expect(["restored", "already_restored"]).toContain(ok.rows[0]?.value.status)
    expect(ok.rows[0]?.value.bodySha).toBe(APPROVED_TELLOYA_BODY_SHA256)
    expect(ok.rows[0]?.value.contentHash).toBe(HOSTED_TELLOYA_AGREEMENT.contentHash)
    expect(ok.rows[0]?.value.bodySha).toBe(pack.bodySha256)
    expect(ok.rows[0]?.value.contentHash).toBe(pack.contentHash)

    const replay = await callRestore({ requestId })
    expect(replay.rows[0]?.value.status).toBe("replay")

    const again = await callRestore({
      requestId: "88888888-8888-4888-8888-888888888888",
    })
    expect(again.rows[0]?.value.status).toBe("already_restored")
    expect(assertApprovedConfig(await collectApprovedConfigValidation(db))).toEqual([])
  })

  it("validates the canonical 130-migration ledger and expected head", async () => {
    const ledger = await db.query<{ n: number; head: string }>(
      `select count(*)::int as n, max(version) as head from supabase_migrations.schema_migrations`,
    )
    expect(ledger.rows[0]?.n).toBe(130)
    expect(ledger.rows[0]?.head).toBe("20261128140000")
  })

  it("revokes execute from anon and authenticated and uninstall removes the RPC", async () => {
    const grants = await db.query<{ grantee: string }>(
      `select grantee from information_schema.routine_privileges
       where specific_schema = 'public'
         and routine_name = 'admin_ops_dev_r2_restore_approved_catalogue_v1'
         and privilege_type = 'EXECUTE'`,
    )
    const grantees = grants.rows.map(row => row.grantee)
    expect(grantees).not.toContain("anon")
    expect(grantees).not.toContain("authenticated")
    expect(grantees).not.toContain("PUBLIC")

    await db.exec(uninstallSql)
    const missing = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_proc
       where proname = 'admin_ops_dev_r2_restore_approved_catalogue_v1'`,
    )
    expect(missing.rows[0]?.n).toBe(0)
  })
})
