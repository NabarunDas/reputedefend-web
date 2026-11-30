/**
 * ADMIN-TY-R9-07 — review agreement packaging hashes (source-only).
 * Disposable PGlite computes commercial_agreement_hash_v1. No hosted seed.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"
import {
  telloyaR907ProposedBody,
  telloyaR907ProposedBodySha256,
  telloyaR907ProposedCancellation,
  telloyaR907ProposedConfirmations,
  telloyaR907ProposedTitle,
  telloyaR907ProposedVersionRef,
  telloyaR907RemainingGaps,
  telloyaR907ReviewMarker,
} from "./telloya-r9-07-review-agreement"

const db = new PGlite()

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
}, 300000)

afterAll(async () => {
  await db.close()
})

describe("ADMIN-TY-R9-07 Telloya review agreement package", () => {
  it("packages a non-operative review body with stable proposed version label", () => {
    expect(telloyaR907ProposedVersionRef).toBe("TELLOYA-REVIEW-2026-11-28")
    expect(telloyaR907ProposedBody).toContain(telloyaR907ReviewMarker)
    expect(telloyaR907ProposedBody).toContain("Basic is £49")
    expect(telloyaR907ProposedBody).toContain("do not roll over")
    expect(telloyaR907ProposedBody).toContain("£0.25 per minute")
    expect(telloyaR907ProposedBody).toContain("law of England and Wales")
    expect(telloyaR907ProposedBody).toContain("greater of £1,000 or twice the fees")
    expect(telloyaR907ProposedBody).toContain("Do not copy the hash of PS-2026-10-14.2")
    expect(telloyaR907RemainingGaps.notReasked.length).toBeGreaterThan(0)
    expect(telloyaR907RemainingGaps.privacyEvidence.some(row => row.includes("PROVIDER_VERIFICATION_REQUIRED"))).toBe(true)
  })

  it("records deterministic body_sha256 and proposed_content_hash without inventing APPROVED", async () => {
    const bodySha = telloyaR907ProposedBodySha256(createHash)
    expect(bodySha).toMatch(/^[a-f0-9]{64}$/)
    expect(createHash("sha256").update(telloyaR907ProposedBody).digest("hex")).toBe(bodySha)

    const confirmations = JSON.stringify(telloyaR907ProposedConfirmations)
    const hashRow = await db.query<{ content_hash: string }>(
      `select admin_private.commercial_agreement_hash_v1($1, $2, $3, $4, $5, $6::jsonb) as content_hash`,
      [
        "TELLOYA",
        telloyaR907ProposedVersionRef,
        telloyaR907ProposedTitle,
        telloyaR907ProposedBody,
        telloyaR907ProposedCancellation,
        confirmations,
      ],
    )
    const proposedContentHash = hashRow.rows[0].content_hash
    expect(proposedContentHash).toMatch(/^[a-f0-9]{64}$/)
    expect(proposedContentHash).not.toBe("0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4")

    const doc = readFileSync(new URL("../../../../docs/telloya/admin/ADMIN-TY-R9-07-telloya-paid-service-agreement.md", import.meta.url), "utf8")
    expect(doc).toContain(telloyaR907ProposedVersionRef)
    expect(doc).toContain("Not APPROVED")
    expect(doc).toContain("body_sha256")
    expect(doc).toContain("proposed_content_hash")

    expect(telloyaR907ProposedBody.length).toBeGreaterThan(2000)
    expect(telloyaR907ProposedBody.length).toBeLessThan(50000)
    // Pin exact hashes so a silent body edit fails CI (recompute with this test if intentionally changed).
    expect(bodySha).toBe("5813dd8f34da16f8559bbef14e542b6f7000fdfa3b2cbb61a010cc69bfe4660c")
    expect(proposedContentHash).toBe("2624086bd940088554d154d9997ae0ebd1261a38a0fc72f9217ab77645a339a2")
  })

  it("keeps the catalogue staging pack and privacy supplement review-only", () => {
    const staging = readFileSync(new URL("../../../../docs/telloya/admin/ADMIN-TY-R9-07-dev-catalogue-staging-pack.md", import.meta.url), "utf8")
    const privacy = readFileSync(new URL("../../../../docs/telloya/admin/ADMIN-TY-R9-07-telloya-privacy-supplement.md", import.meta.url), "utf8")
    const checklist = readFileSync(new URL("../../../../docs/telloya/admin/ADMIN-TY-R9-07-r9-08-operator-checklist.md", import.meta.url), "utf8")
    const priorPlan = readFileSync(new URL("../../../../docs/telloya/admin/ADMIN-TY-R9-05-dev-catalogue-staging-plan.md", import.meta.url), "utf8")
    expect(staging).toContain("Not a hosted seed")
    expect(staging).toContain("4900")
    expect(staging).toContain("NOT_APPLICABLE")
    expect(staging).toContain("TELLOYA_STRIPE_TEST_CHECKOUT_AUTHORIZED")
    expect(privacy).toContain("PROVIDER_VERIFICATION_REQUIRED")
    expect(privacy).toContain("Pending legal confirmation")
    expect(checklist).toContain("rls_auto_enable")
    expect(priorPlan).toContain("DEV migration ledger is reconciled at head `20261128140000`")
    expect(priorPlan).not.toContain("Pending source migrations remain unapplied")
  })
})
