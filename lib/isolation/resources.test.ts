import { describe, expect, it } from "vitest"
import {
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  CREDENTIAL_SCOPE_FINDINGS,
  DEV_EVIDENCE_BUCKET,
  ENVIRONMENT_RESOURCE_MATRIX,
  OUTSTANDING_INFRA_VERIFICATION,
  PROD_ADMIN_EVIDENCE_ROLE_ARN,
  PROD_EVIDENCE_BUCKET,
  PROD_SUPABASE_PROJECT_REF,
  VERCEL_PROFILERELAUNCH_MARKETING_PROJECT,
  VERCEL_TELLOYA_MARKETING_PROJECT,
  identifiesProductionEvidenceRole,
  looksLikeProductionEvidenceRole,
  ownerFromProjectRef,
  ownerFromSupabaseUrl,
  productionDeploymentIdentityHolds,
  productionResourceFindings,
  refuseDevOperation,
} from "./resources"
import { labeledDevOperationHitsProduction } from "./dev-operations"

const PROD_URL = `https://${PROD_SUPABASE_PROJECT_REF}.supabase.co`
const DEV_URL = `https://${CLEAN_DEV_SUPABASE_PROJECT_REF}.supabase.co`
const LIVE_KEY = "sk_live_placeholdernotarealkey"
const TEST_KEY = "sk_test_placeholdernotarealkey"

describe("resource identity is independent of labels", () => {
  it("classifies Production and DEV project refs without reading VERCEL_ENV", () => {
    expect(ownerFromProjectRef(PROD_SUPABASE_PROJECT_REF)).toBe("production")
    expect(ownerFromProjectRef(CLEAN_DEV_SUPABASE_PROJECT_REF)).toBe("canonical_dev")
    expect(ownerFromSupabaseUrl(PROD_URL)).toBe("production")
    expect(ownerFromSupabaseUrl(`${DEV_URL}/`)).toBe("canonical_dev")
    expect(ownerFromSupabaseUrl("http://cxwwekdzkkjjbiyofrov.supabase.co")).toBe("unknown")
  })

  it("refuses Production resources when the label claims DEV, preview, or is missing", () => {
    const labels = [
      { vercelEnv: "preview", environmentKind: "canonical_dev" },
      { vercelEnv: "development", environmentKind: "canonical_dev" },
      { vercelEnv: undefined, environmentKind: "canonical_dev" },
      { vercelEnv: "preview", environmentKind: "legacy_dev" },
      { vercelEnv: "", environmentKind: "local_rehearsal" },
    ]
    for (const label of labels) {
      expect(refuseDevOperation({ ...label, supabaseUrl: PROD_URL })).toBe("wrong_project")
      expect(refuseDevOperation({ ...label, projectRef: PROD_SUPABASE_PROJECT_REF })).toBe("wrong_project")
      expect(refuseDevOperation({ ...label, evidenceBucket: PROD_EVIDENCE_BUCKET })).toBe("wrong_bucket")
      expect(refuseDevOperation({
        ...label,
        evidenceRoleArn: PROD_ADMIN_EVIDENCE_ROLE_ARN,
      })).toBe("wrong_bucket")
      expect(refuseDevOperation({
        ...label,
        evidenceRoleArn: "arn:aws:iam::123456789012:role/ProfileRelaunchProdAdminEvidence",
      })).toBe("wrong_bucket")
      expect(refuseDevOperation({ ...label, stripeSecretKey: LIVE_KEY })).toBe("wrong_key")
      expect(labeledDevOperationHitsProduction({ ...label, supabaseUrl: PROD_URL })).toBe(true)
    }
  })

  it("pins Production evidence roles to the Production account, not a role-name suffix", () => {
    expect(identifiesProductionEvidenceRole(PROD_ADMIN_EVIDENCE_ROLE_ARN)).toBe(true)
    expect(identifiesProductionEvidenceRole("arn:aws:iam::123456789012:role/ProfileRelaunchProdAdminEvidence")).toBe(false)
    expect(looksLikeProductionEvidenceRole("arn:aws:iam::123456789012:role/ProfileRelaunchProdAdminEvidence")).toBe(true)
    expect(productionDeploymentIdentityHolds({
      vercelEnv: "production",
      supabaseUrl: PROD_URL,
    })).toBe(true)
    expect(productionDeploymentIdentityHolds({
      vercelEnv: "production",
      supabaseUrl: DEV_URL,
    })).toBe(false)
    expect(productionDeploymentIdentityHolds({
      vercelEnv: "production",
    })).toBe(false)
  })

  it("does not refuse a DEV-only observation", () => {
    expect(refuseDevOperation({
      vercelEnv: "preview",
      supabaseUrl: DEV_URL,
      evidenceBucket: DEV_EVIDENCE_BUCKET,
      stripeSecretKey: TEST_KEY,
    })).toBeNull()
    expect(productionResourceFindings({
      supabaseUrl: DEV_URL,
      evidenceBucket: DEV_EVIDENCE_BUCKET,
      stripeSecretKey: TEST_KEY,
    })).toEqual([])
  })

  it("records every matrix row and credential finding completely", () => {
    expect(ENVIRONMENT_RESOURCE_MATRIX.map(row => row.id)).toEqual([
      "vercel.apps",
      "supabase.projects",
      "aws.evidence",
      "aws.inbound-mail",
      "stripe",
      "resend",
      "retell",
      "workers.webhooks",
    ])
    const incomplete = ENVIRONMENT_RESOURCE_MATRIX.filter(row =>
      row.surface.length < 3
      || row.resource.length < 10
      || row.dev.length < 20
      || row.production.length < 20
      || row.isolation.length < 20
      || row.infraVerification.length < 20
    )
    expect(incomplete).toEqual([])
    expect(CREDENTIAL_SCOPE_FINDINGS.length).toBeGreaterThanOrEqual(7)
    expect(OUTSTANDING_INFRA_VERIFICATION.length).toBeGreaterThanOrEqual(8)
    const vercel = ENVIRONMENT_RESOURCE_MATRIX.find(row => row.id === "vercel.apps")
    expect(vercel?.resource).toContain(VERCEL_PROFILERELAUNCH_MARKETING_PROJECT)
    expect(vercel?.resource).toContain(VERCEL_TELLOYA_MARKETING_PROJECT)
    expect(vercel?.resource).toContain("profilerelaunch-admin")
    expect(vercel?.resource).toContain("profilerelaunch-customer")
    expect(vercel?.isolation).toMatch(/environment configurations/)
  })
})
