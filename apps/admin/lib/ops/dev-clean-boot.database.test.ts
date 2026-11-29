/**
 * OPS-DEV-R1 disposable rebuild. PGlite only. No hosted reset, Stripe, mail, or Vercel.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { captureFingerprint, compareFingerprints, fingerprintHasOrphans } from "../recovery/fingerprint"
import { rehearsalIdPrefix, rehearsalMarker } from "../recovery/dataset"
import { migrationChain } from "../recovery/manifest"
import { CLEAN_BOOT_CATALOGUE, HOSTED_TELLOYA_AGREEMENT, buildCleanBootPlan } from "./dev-clean-boot"
import { applyDisposableCleanBoot } from "./dev-clean-apply"
import { assertCleanJourney, collectCleanBootValidation, installCleanDevCatalogue, linkDisposableAdmin } from "./dev-clean-catalogue"

const db = new PGlite()
const admin = "0d51c1ea-0000-4000-8000-0000000000aa"
const sequence = migrationChain.map(entry => entry.version)

let firstHash = ""

beforeAll(async () => {
  const result = await applyDisposableCleanBoot(db, admin)
  expect(result.failures).toEqual([])
  firstHash = result.catalogue.agreementHash
}, 300000)

afterAll(async () => {
  await db.close()
})

describe("OPS-DEV-R1 disposable clean boot", () => {
  it("replays the full source chain and leaves zero customer journeys", async () => {
    const snapshot = await collectCleanBootValidation(db)
    expect(assertCleanJourney(snapshot)).toEqual([])
    expect(snapshot.adminIdentityFn).toBe(admin)
    expect(firstHash).toMatch(/^[a-f0-9]{64}$/)
    expect(firstHash).not.toBe(HOSTED_TELLOYA_AGREEMENT.contentHash)
    const amounts = await db.query<{ tier_code: string; amount_minor: number; included_minutes: number }>(`
      select p.tier_code, p.amount_minor, c.included_minutes
      from public.plan_versions p
      join public.commercial_plan_conditions c on c.plan_version_id = p.id
      where p.product_code = 'TELLOYA' and p.status = 'APPROVED'
      order by p.tier_code
    `)
    expect(amounts.rows).toEqual([
      { tier_code: "BASIC", amount_minor: CLEAN_BOOT_CATALOGUE.plans[0].amountMinor, included_minutes: 120 },
      { tier_code: "GROWTH", amount_minor: CLEAN_BOOT_CATALOGUE.plans[1].amountMinor, included_minutes: 300 },
      { tier_code: "PRO", amount_minor: CLEAN_BOOT_CATALOGUE.plans[2].amountMinor, included_minutes: 500 },
    ])
    const fingerprint = await captureFingerprint(db, {
      marker: rehearsalMarker,
      migrationSequence: sequence,
      syntheticIdPrefix: rehearsalIdPrefix,
    })
    expect(fingerprintHasOrphans(fingerprint)).toBe(false)
  })

  it("is idempotent and still refuses hosted apply", async () => {
    const before = await captureFingerprint(db, {
      marker: rehearsalMarker,
      migrationSequence: sequence,
      syntheticIdPrefix: rehearsalIdPrefix,
    })
    await linkDisposableAdmin(db, admin)
    const again = await installCleanDevCatalogue(db, admin)
    expect(again.agreementHash).toBe(firstHash)
    expect(assertCleanJourney(await collectCleanBootValidation(db))).toEqual([])

    const hosted = buildCleanBootPlan({
      apply: true,
      target: "hosted-dev",
      projectRef: "rmzozuiamjcclvtgutgd",
    })
    expect(hosted.allowed).toBe(false)
    expect(hosted.keepCurrentDevAsRollback).toBe(true)

    const after = await captureFingerprint(db, {
      marker: rehearsalMarker,
      migrationSequence: sequence,
      syntheticIdPrefix: rehearsalIdPrefix,
    })
    expect(compareFingerprints(before, after).matched).toBe(true)
  })

  it("keeps audit protections closed", async () => {
    await expect(db.exec("update public.seller_vat_position set status = 'REGISTERED'")).rejects.toThrow()
    await expect(db.exec("delete from public.commercial_agreement_versions")).rejects.toThrow()
    await expect(db.exec("delete from public.admin_identity")).rejects.toThrow()
  })
})
