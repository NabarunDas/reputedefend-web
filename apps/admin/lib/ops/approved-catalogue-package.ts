/**
 * Runtime-safe approved Telloya catalogue package for Admin Preview restore.
 *
 * This module must never import recovery/harness or supabase/migrations — those
 * paths are offline-only and break the Vercel Admin production build.
 * Agreement bytes live under ./approved-docs so Next file tracing can ship them.
 */

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

export const HOSTED_TELLOYA_AGREEMENT = {
  versionRef: "TELLOYA-REVIEW-2026-11-28-B",
  contentHash: "3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4",
} as const

export const APPROVED_TELLOYA_TITLE = "Telloya — Paid Service Agreement"
export const APPROVED_TELLOYA_BODY_SHA256 = "9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26"
export const APPROVED_TELLOYA_BODY_BYTES = 9986
export const APPROVED_TELLOYA_CANCELLATION_SHA256 = "b6216e17ec52c2e9a34a127c80d2172495ae5b17b1b7af7970678d198c3e2cf1"
export const APPROVED_TELLOYA_CANCELLATION_CHARS = 888
export const APPROVED_TELLOYA_AGREEMENT_ID = "34a60592-d948-4f11-9f11-731ff93bf5ef"

/** Locked confirmation checklist for the approved -B package (runtime-safe; no R9-07 import). */
export const APPROVED_TELLOYA_CONFIRMATIONS = [
  { key: "business_authority", label: "I can accept this subscription for the business named on this offer." },
  { key: "recurring_payment", label: "I agree to the monthly GBP price shown on this offer." },
  { key: "forwarding_duty", label: "I will forward calls only when Telloya asks me to." },
] as const

export const CLEAN_BOOT_CATALOGUE = {
  sellerVat: "NOT_VAT_REGISTERED",
  currency: "GBP",
  cadence: "MONTH",
  taxBehaviour: "NOT_APPLICABLE",
  plans: [
    { tier: "BASIC", label: "Basic", amountMinor: 4900, includedMinutes: 120 },
    { tier: "GROWTH", label: "Growth", amountMinor: 7900, includedMinutes: 300 },
    { tier: "PRO", label: "Pro", amountMinor: 12000, includedMinutes: 500 },
  ],
  guardLocationMinor: 999,
  overagePerMinuteMinor: 25,
  locationCap: 1,
} as const

export const SHARED_PRICE_SEEDS = [
  { serviceCode: "GUIDED_RELAUNCH", displayName: "Guided Relaunch", amountMinor: 9900 },
  { serviceCode: "GUIDED_REVIEW", displayName: "Guided Review", amountMinor: 5900 },
  { serviceCode: "MANAGED_RELAUNCH", displayName: "Managed Relaunch", amountMinor: 29900 },
  { serviceCode: "MANAGED_REVIEW", displayName: "Managed Review", amountMinor: 14900 },
  { serviceCode: "RELAUNCH_GUARD", displayName: "Relaunch Guard", amountMinor: 999 },
] as const

export const SHARED_AGREEMENT_VERSIONS = [
  { versionId: "PS-2026-10-14.2", contentHash: "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4", kind: "omnibus" },
  { versionId: "PS-2026-10-22.GR", contentHash: "705a8fe4aa51242ed3d01102a920a2ca22391fa4aa6f60e2c449d14b437f8eb3", kind: "owner" },
  { versionId: "PS-2026-10-22.GV", contentHash: "56334ee14bb3c31b4144e339738cefbd28039c5a163785cc9aa7c9f8b85bbbe9", kind: "owner" },
  { versionId: "PS-2026-10-22.MR", contentHash: "725e0d769943852cef1ffe9dc12a0282bdd6c9ac7a7b2ef4c0fa16cbf637a269", kind: "owner" },
  { versionId: "PS-2026-10-22.MV", contentHash: "62a1ee6fbd1cc196103c1ae281592ed857c84df4e13a5158aa7334794ebbc784", kind: "owner" },
  { versionId: "PS-2026-10-22.GD", contentHash: "51da445b47ea6f2cc4671b3192c068c78ce81548a7f36a38e6ccc92607905f23", kind: "owner" },
] as const

const bodyPath = new URL("./approved-docs/TELLOYA-REVIEW-2026-11-28-B.body.txt", import.meta.url)
const cancellationPath = new URL("./approved-docs/TELLOYA-REVIEW-2026-11-28-B.cancellation.txt", import.meta.url)

export function sha256Utf8(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

/** PostgreSQL `jsonb::text` spacing for the locked composite hash. */
export function postgresJsonbText(value: unknown): string {
  return JSON.stringify(value).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/},{/g, '}, {')
}

export function loadApprovedTelloyaPackage(): {
  versionRef: typeof HOSTED_TELLOYA_AGREEMENT.versionRef
  title: typeof APPROVED_TELLOYA_TITLE
  body: string
  cancellation: string
  confirmations: typeof APPROVED_TELLOYA_CONFIRMATIONS
  bodySha256: string
  cancellationSha256: string
  contentHash: string
} {
  const body = readFileSync(bodyPath, "utf8")
  const cancellation = readFileSync(cancellationPath, "utf8")
  const confirmations = APPROVED_TELLOYA_CONFIRMATIONS
  const contentHash = sha256Utf8(
    [
      "TELLOYA",
      HOSTED_TELLOYA_AGREEMENT.versionRef,
      APPROVED_TELLOYA_TITLE,
      body,
      cancellation,
      postgresJsonbText(confirmations),
    ].join("\n"),
  )
  return {
    versionRef: HOSTED_TELLOYA_AGREEMENT.versionRef,
    title: APPROVED_TELLOYA_TITLE,
    body,
    cancellation,
    confirmations,
    bodySha256: sha256Utf8(body),
    cancellationSha256: sha256Utf8(cancellation),
    contentHash,
  }
}

export function assertApprovedTelloyaPackage(pack = loadApprovedTelloyaPackage()): string[] {
  const failures: string[] = []
  if (Buffer.byteLength(pack.body, "utf8") !== APPROVED_TELLOYA_BODY_BYTES) {
    failures.push(`body bytes ${Buffer.byteLength(pack.body, "utf8")} !== ${APPROVED_TELLOYA_BODY_BYTES}`)
  }
  if (pack.bodySha256 !== APPROVED_TELLOYA_BODY_SHA256) failures.push("body SHA-256 mismatch")
  if (pack.cancellation.length !== APPROVED_TELLOYA_CANCELLATION_CHARS) {
    failures.push(`cancellation chars ${pack.cancellation.length} !== ${APPROVED_TELLOYA_CANCELLATION_CHARS}`)
  }
  if (pack.cancellationSha256 !== APPROVED_TELLOYA_CANCELLATION_SHA256) failures.push("cancellation SHA-256 mismatch")
  if (pack.contentHash !== HOSTED_TELLOYA_AGREEMENT.contentHash) failures.push("composite content_hash mismatch")
  if (pack.body.includes("TELLOYA-OPS-DEV-R1-DISPOSABLE")) failures.push("synthetic disposable body is forbidden")
  if (pack.body.includes("REVIEW CANDIDATE — NOT APPROVED")) failures.push("R9-07 review marker is forbidden")
  return failures
}
