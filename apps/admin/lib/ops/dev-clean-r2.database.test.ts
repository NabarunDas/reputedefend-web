/**
 * OPS-DEV-R2 disposable approved-configuration restore. PGlite only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyDisposableApprovedBoot } from "./dev-clean-r2-apply"
import { APPROVED_TELLOYA_BODY_SHA256, HOSTED_TELLOYA_AGREEMENT, SHARED_AGREEMENT_VERSIONS } from "./dev-clean-r2"
import { assertApprovedConfig, collectApprovedConfigValidation, installApprovedTelloyaCatalogue } from "./dev-clean-approved-config"
import { fingerprintHasOrphans, captureFingerprint } from "../recovery/fingerprint"
import { rehearsalIdPrefix, rehearsalMarker } from "../recovery/dataset"
import { migrationChain } from "../recovery/manifest"
import { DISPOSABLE_AGREEMENT_VERSION_REF } from "./dev-clean-boot"

const db = new PGlite()
const admin = "34a60592-d948-4f11-9f11-731ff93bf0aa"
const token = "c".repeat(64)

beforeAll(async () => {
  const result = await applyDisposableApprovedBoot(db, admin, token)
  expect(result.failures).toEqual([])
  expect(result.chain.applied).toHaveLength(130)
  expect(result.shared.statuses.every(status => status === "confirmed" || status === "already_confirmed" || status === "replay")).toBe(true)
}, 300000)

afterAll(async () => {
  await db.close()
})

describe("OPS-DEV-R2 disposable approved boot", () => {
  it("stores TELLOYA-REVIEW-2026-11-28-B, not the synthetic fixture", async () => {
    const snapshot = await collectApprovedConfigValidation(db)
    expect(assertApprovedConfig(snapshot)).toEqual([])
    expect(snapshot.telloyaBodySha).toBe(APPROVED_TELLOYA_BODY_SHA256)
    expect(snapshot.telloyaCatalogueStatus).toBe("APPROVED")
    const refs = await db.query<{ version_ref: string }>(
      "select version_ref from public.commercial_agreement_versions where product_code = 'TELLOYA'",
    )
    expect(refs.rows.map(row => row.version_ref)).toEqual([HOSTED_TELLOYA_AGREEMENT.versionRef])
    expect(refs.rows[0].version_ref).not.toBe(DISPOSABLE_AGREEMENT_VERSION_REF)
    const prices = await db.query<{ service_code: string; amount_minor: number }>(
      "select service_code, amount_minor from public.price_versions where status = 'APPROVED' order by service_code",
    )
    expect(prices.rows).toHaveLength(5)
    const agreements = await db.query<{ version_id: string; status: string }>(
      "select version_id, status from public.paid_service_agreement_catalogue order by version_id",
    )
    expect(agreements.rows).toHaveLength(SHARED_AGREEMENT_VERSIONS.length)
    expect(agreements.rows.every(row => row.status === "APPROVED")).toBe(true)
    const fingerprint = await captureFingerprint(db, {
      marker: rehearsalMarker,
      migrationSequence: migrationChain.map(entry => entry.version),
      syntheticIdPrefix: rehearsalIdPrefix,
    })
    expect(fingerprintHasOrphans(fingerprint)).toBe(false)
  })

  it("is idempotent and keeps audit protections", async () => {
    const again = await installApprovedTelloyaCatalogue(db, admin)
    expect(again.bodySha256).toBe(APPROVED_TELLOYA_BODY_SHA256)
    expect(assertApprovedConfig(await collectApprovedConfigValidation(db))).toEqual([])
    await expect(db.exec("delete from public.commercial_agreement_versions")).rejects.toThrow()
    await expect(db.exec("update public.seller_vat_position set status = 'REGISTERED'")).rejects.toThrow()
  })
})
