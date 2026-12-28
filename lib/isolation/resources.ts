/**
 * Batch 2C environment resource identities.
 *
 * Ownership is the resource itself (project ref, bucket, key prefix, exact
 * role ARN), not the label an operator or platform attached to the process.
 * A Preview VERCEL_ENV, a canonical_dev history kind, or a missing label does
 * not make a Production resource safe for DEV operations.
 *
 * This module never reads process.env, never connects to a provider, and
 * never carries a secret value.
 */

import {
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  CLEAN_DEV_SUPABASE_URL,
  DEV_SUPABASE_PROJECT_REF,
  PROD_SUPABASE_HOST,
  PROD_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_URL,
  isProdSupabaseHostname,
} from "../supabase/projects"

export {
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  CLEAN_DEV_SUPABASE_URL,
  DEV_SUPABASE_PROJECT_REF,
  PROD_SUPABASE_HOST,
  PROD_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_URL,
}

export const DEV_EVIDENCE_BUCKET = "profilerelaunch-evidence-dev-01"
export const PROD_EVIDENCE_BUCKET = "profilerelaunch-evidence-prod-euw2-337909767363"
/** DEV and Production evidence share this account. Isolation is the role ARN and bucket, not the account ID. */
export const EVIDENCE_AWS_ACCOUNT = "337909767363"
export const PRODUCTION_AWS_ACCOUNT = EVIDENCE_AWS_ACCOUNT
export const DEV_ADMIN_EVIDENCE_ROLE_NAME = "ProfileRelaunchAdminEvidenceDevRole"
export const DEV_CUSTOMER_EVIDENCE_ROLE_NAME = "ProfileRelaunchCustomerEvidenceReadPolicyRole"
export const PROD_ADMIN_EVIDENCE_ROLE_NAME = "ProfileRelaunchProdAdminEvidence"
export const PROD_CUSTOMER_EVIDENCE_ROLE_NAME = "ProfileRelaunchProdCustomerEvidence"
export const DEV_ADMIN_EVIDENCE_ROLE_ARN = `arn:aws:iam::${EVIDENCE_AWS_ACCOUNT}:role/${DEV_ADMIN_EVIDENCE_ROLE_NAME}`
export const DEV_CUSTOMER_EVIDENCE_ROLE_ARN = `arn:aws:iam::${EVIDENCE_AWS_ACCOUNT}:role/${DEV_CUSTOMER_EVIDENCE_ROLE_NAME}`
export const PROD_ADMIN_EVIDENCE_ROLE_ARN = `arn:aws:iam::${EVIDENCE_AWS_ACCOUNT}:role/${PROD_ADMIN_EVIDENCE_ROLE_NAME}`
export const PROD_CUSTOMER_EVIDENCE_ROLE_ARN = `arn:aws:iam::${EVIDENCE_AWS_ACCOUNT}:role/${PROD_CUSTOMER_EVIDENCE_ROLE_NAME}`
export const PROD_ADMIN_EVIDENCE_ROLE_SUFFIX = `/${PROD_ADMIN_EVIDENCE_ROLE_NAME}`
export const PROD_CUSTOMER_EVIDENCE_ROLE_SUFFIX = `/${PROD_CUSTOMER_EVIDENCE_ROLE_NAME}`
/** Inbound mail storage stays closed until these identities are verified. */
export const PINNED_INBOUND_MAIL_BUCKET: string | null = null
export const PINNED_INBOUND_MAIL_ROLE_ARN: string | null = null
export const VERCEL_TEAM = "clientcove"
export const VERCEL_ADMIN_PROJECT = "profilerelaunch-admin"
export const VERCEL_CUSTOMER_PROJECT = "profilerelaunch-customer"
export const VERCEL_PROFILERELAUNCH_MARKETING_PROJECT = "reputedefend-web"
export const VERCEL_TELLOYA_MARKETING_PROJECT = "telloya-marketing"
export const VERCEL_MARKETING_PROJECT = VERCEL_TELLOYA_MARKETING_PROJECT

const IAM_ROLE_ARN = /^arn:aws:iam::(\d+):role\/([A-Za-z0-9+=,.@_-]+)$/

export type ResourceOwner = "canonical_dev" | "legacy_dev" | "production" | "unknown"

export type ObservedResources = {
  vercelEnv?: string
  environmentKind?: string
  supabaseUrl?: string
  projectRef?: string
  evidenceBucket?: string
  evidenceRoleArn?: string
  stripeSecretKey?: string
}

export type ProductionResourceFinding = {
  resource: "supabase" | "evidence_bucket" | "evidence_role" | "stripe_live_key"
  reason: string
}

export type EnvironmentResourceRow = {
  id: string
  surface: string
  resource: string
  dev: string
  production: string
  isolation: string
  infraVerification: string
}

export type CredentialScopeFinding = {
  id: string
  subject: string
  finding: string
  disposition: "source_fail_closed" | "documented_intentional" | "infra_verification_required"
}

function parseHttpsHostname(value: string | undefined): string | null {
  const raw = value?.trim() ?? ""
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "https:" ? parsed.hostname : null
  } catch {
    return null
  }
}

export function projectRefFromSupabaseUrl(value: string | undefined): string | null {
  const host = parseHttpsHostname(value)
  if (!host || !host.endsWith(".supabase.co")) return null
  return host.slice(0, -".supabase.co".length)
}

export function ownerFromProjectRef(projectRef: string | undefined): ResourceOwner {
  if (projectRef === PROD_SUPABASE_PROJECT_REF) return "production"
  if (projectRef === CLEAN_DEV_SUPABASE_PROJECT_REF) return "canonical_dev"
  if (projectRef === ROLLBACK_DEV_SUPABASE_PROJECT_REF) return "legacy_dev"
  return "unknown"
}

export function ownerFromSupabaseUrl(value: string | undefined): ResourceOwner {
  return ownerFromProjectRef(projectRefFromSupabaseUrl(value) ?? undefined)
}

export function identifiesProductionSupabaseUrl(value: string | undefined): boolean {
  const host = parseHttpsHostname(value)
  return host !== null && isProdSupabaseHostname(host)
}

export function identifiesProductionProjectRef(projectRef: string | undefined): boolean {
  return projectRef === PROD_SUPABASE_PROJECT_REF
}

export function identifiesProductionEvidenceBucket(bucket: string | undefined): boolean {
  return (bucket ?? "") === PROD_EVIDENCE_BUCKET
}

export function parseIamRoleArn(roleArn: string | undefined): { account: string; name: string } | null {
  const match = IAM_ROLE_ARN.exec(roleArn ?? "")
  if (!match) return null
  return { account: match[1], name: match[2] }
}

export function identifiesDevEvidenceRole(roleArn: string | undefined): boolean {
  return roleArn === DEV_ADMIN_EVIDENCE_ROLE_ARN || roleArn === DEV_CUSTOMER_EVIDENCE_ROLE_ARN
}

/** Exact approved Production evidence role ARNs in the shared evidence account. */
export function identifiesProductionEvidenceRole(roleArn: string | undefined): boolean {
  return roleArn === PROD_ADMIN_EVIDENCE_ROLE_ARN || roleArn === PROD_CUSTOMER_EVIDENCE_ROLE_ARN
}

/**
 * A Production evidence role name, including a copied suffix in another account.
 * The shared evidence account is not Production by itself.
 */
export function looksLikeProductionEvidenceRole(roleArn: string | undefined): boolean {
  if (identifiesProductionEvidenceRole(roleArn)) return true
  const parsed = parseIamRoleArn(roleArn)
  if (!parsed) return false
  return parsed.name === PROD_ADMIN_EVIDENCE_ROLE_NAME || parsed.name === PROD_CUSTOMER_EVIDENCE_ROLE_NAME
}

export function matchesApprovedAdminEvidenceRole(roleArn: string | undefined, production: boolean): boolean {
  return production ? roleArn === PROD_ADMIN_EVIDENCE_ROLE_ARN : roleArn === DEV_ADMIN_EVIDENCE_ROLE_ARN
}

export function matchesApprovedCustomerEvidenceRole(roleArn: string | undefined, production: boolean): boolean {
  return production ? roleArn === PROD_CUSTOMER_EVIDENCE_ROLE_ARN : roleArn === DEV_CUSTOMER_EVIDENCE_ROLE_ARN
}

/** Production worker and mail gates require the Production project, not VERCEL_ENV alone. */
export function productionDeploymentIdentityHolds(observed: {
  vercelEnv?: string
  supabaseUrl?: string
}): boolean {
  return observed.vercelEnv === "production" && identifiesProductionSupabaseUrl(observed.supabaseUrl)
}

export function identifiesProductionStripeSecret(secret: string | undefined): boolean {
  return !!secret && secret.length >= 16 && (secret.startsWith("sk_live_") || secret.startsWith("rk_live_"))
}

export function productionResourceFindings(observed: ObservedResources): readonly ProductionResourceFinding[] {
  const findings: ProductionResourceFinding[] = []
  if (identifiesProductionSupabaseUrl(observed.supabaseUrl) || identifiesProductionProjectRef(observed.projectRef)) {
    findings.push({
      resource: "supabase",
      reason: `Production Supabase project ${PROD_SUPABASE_PROJECT_REF} is present`,
    })
  }
  if (identifiesProductionEvidenceBucket(observed.evidenceBucket)) {
    findings.push({
      resource: "evidence_bucket",
      reason: `Production evidence bucket ${PROD_EVIDENCE_BUCKET} is present`,
    })
  }
  if (looksLikeProductionEvidenceRole(observed.evidenceRoleArn)) {
    findings.push({
      resource: "evidence_role",
      reason: "A Production evidence IAM role identity is present",
    })
  }
  if (identifiesProductionStripeSecret(observed.stripeSecretKey)) {
    findings.push({
      resource: "stripe_live_key",
      reason: "A Stripe live-mode secret is present",
    })
  }
  return findings
}

/**
 * Reason codes match existing DEV worker refusals so callers can return them
 * unchanged. Labels in `observed` are ignored: a Preview or canonical_dev
 * claim does not authorise a Production resource.
 */
export function refuseDevOperation(observed: ObservedResources): string | null {
  const findings = productionResourceFindings(observed)
  if (findings.length === 0) return null
  const first = findings[0]
  if (first.resource === "supabase") return "wrong_project"
  if (first.resource === "evidence_bucket" || first.resource === "evidence_role") return "wrong_bucket"
  return "wrong_key"
}

export const ENVIRONMENT_RESOURCE_MATRIX: readonly EnvironmentResourceRow[] = [
  {
    id: "vercel.apps",
    surface: "Vercel",
    resource: "reputedefend-web (ProfileRelaunch marketing), telloya-marketing, profilerelaunch-admin, profilerelaunch-customer",
    dev: "Each of the four Vercel projects has a develop Preview environment configuration on team clientcove, pointing at canonical DEV",
    production: "The same four Vercel projects have Production environment configurations on main: profilerelaunch.com, admin.profilerelaunch.com, customer.profilerelaunch.com, telloya.com",
    isolation: "DEV and Production are environment configurations on the same four Vercel projects, not separate projects per environment. Preview hostnames cannot satisfy Production origin pins",
    infraVerification: "Confirm Production and Preview variable sets on all four apps, OIDC environment:production vs preview, and no shared Production secrets on develop Preview",
  },
  {
    id: "supabase.projects",
    surface: "Supabase",
    resource: "Auth, database, service-role key",
    dev: "profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam); rollback DEV rmzozuiamjcclvtgutgd is not the develop target",
    production: "ProfileRelaunch-prod (cxwwekdzkkjjbiyofrov)",
    isolation: "DEV operations refuse the Production project ref even when VERCEL_ENV or history kind claims DEV",
    infraVerification: "Confirm develop Preview SUPABASE_URL hostnames, Auth site URLs, and that Production service-role keys are absent from Preview",
  },
  {
    id: "aws.evidence",
    surface: "AWS S3 / IAM / OIDC",
    resource: "Evidence bucket and assumed roles",
    dev: "profilerelaunch-evidence-dev-01 with ProfileRelaunchAdminEvidenceDevRole / ProfileRelaunchCustomerEvidenceReadPolicyRole in account 337909767363, Preview OIDC",
    production: "profilerelaunch-evidence-prod-euw2-337909767363 with ProfileRelaunchProdAdminEvidence / ProfileRelaunchProdCustomerEvidence in the same account, environment:production OIDC",
    isolation: "DEV and Production share AWS account 337909767363. Isolation is the exact role ARN and bucket pair, not the account ID. Cross-environment combinations and copied role names in another account are refused. Static AWS keys disable storage",
    infraVerification: "Confirm public-access block, encryption, backup isolation, and that Preview OIDC cannot assume Production roles",
  },
  {
    id: "aws.inbound-mail",
    surface: "AWS inbound mail",
    resource: "AWS_INBOUND_MAIL_BUCKET / AWS_INBOUND_MAIL_ROLE_ARN",
    dev: "Preview returns null; no DEV inbound bucket is pinned",
    production: "ABSENT at cutover; no canonical Production inbound bucket name in source",
    isolation: "inboundStorageConfig() is null in every environment until a pinned inbound bucket and role exist. The Production evidence bucket cannot be reused as inbound",
    infraVerification: "If inbound is later enabled, pin a Production-only bucket and role, then re-run negative cross-environment access tests",
  },
  {
    id: "stripe",
    surface: "Stripe",
    resource: "Keys, webhooks, livemode",
    dev: "stripe_test, sk_test_/rk_test_, develop Preview webhook, DEV payment worker 1800s",
    production: "stripe_live only with STRIPE_LIVE_ACTIVATION, sk_live_/rk_live_, Production webhook; scheduler uninstalled",
    isolation: "Live keys never construct a client on Preview or unlabeled local; Production project/bucket mismatch disables payments",
    infraVerification: "Confirm sandbox vs live accounts, webhook URLs, and that Preview cannot emit live events",
  },
  {
    id: "resend",
    surface: "Resend / email",
    resource: "API key, send/inbound webhooks, sending domain",
    dev: "Develop Preview may send DEV mail; DEV mail worker 300s; Auth OTP is the project's own mail",
    production: "Outgoing and inbound mail READY_DISABLED; Auth OTP is a separate path",
    isolation: "Production worker cannot run on Preview; DEV mail worker refuses Production Supabase/evidence",
    infraVerification: "Confirm sending domains, webhook endpoints, and that Production Resend secrets are not on develop Preview",
  },
  {
    id: "retell",
    surface: "Retell / telephony",
    resource: "TELLOYA_RETELL_DEV_API_KEY vs TELLOYA_RETELL_PRODUCTION_API_KEY",
    dev: "commercialProviderLane() is dev only when VERCEL_ENV is preview/development and the Supabase URL is a known DEV project",
    production: "production lane only when VERCEL_ENV is production and the Supabase URL is the Production project",
    isolation: "A valid environment label alone never selects a Retell lane. Missing, malformed and unknown Supabase URLs return null",
    infraVerification: "Confirm separate Retell workspaces/agents/numbers and that Preview cannot sign Production webhooks",
  },
  {
    id: "workers.webhooks",
    surface: "Scheduled workers and webhooks",
    resource: "Admin jobs, DEV payment/mail workers, Stripe/Resend/Retell webhooks",
    dev: "DEV workers require develop Preview + DEV project + DEV bucket; GitHub Actions is workflow_dispatch only",
    production: "jobWorkerConfig requires VERCEL_ENV=production and the Production Supabase project; live capability flags ABSENT; no vercel.json crons",
    isolation: "DEV workers refuse Production resources before they trust VERCEL_ENV. Production worker, outgoing mail and inbound mail require Production resource identity, not the label alone",
    infraVerification: "Confirm no Production cron, no Production pg_cron payment/mail jobs, and webhook 503 while gates are off",
  },
]

export const CREDENTIAL_SCOPE_FINDINGS: readonly CredentialScopeFinding[] = [
  {
    id: "shared-aws-account",
    subject: "AWS account 337909767363",
    finding: "DEV and Production evidence share this account, with independent IAM roles and S3 buckets. A role in this account is not Production unless it is an approved Production evidence role ARN.",
    disposition: "documented_intentional",
  },
  {
    id: "static-aws-keys",
    subject: "AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN",
    finding: "Presence disables evidence and inbound storage instead of being used. Intended.",
    disposition: "documented_intentional",
  },
  {
    id: "test-only-aws-role",
    subject: "AWS_ROLE_ARN / AWS_WEB_IDENTITY_TOKEN_FILE",
    finding: "TEST_ONLY leftovers from an operator script. Must stay absent in Production and Preview.",
    disposition: "documented_intentional",
  },
  {
    id: "retell-dual-keys",
    subject: "TELLOYA_RETELL_DEV_API_KEY and TELLOYA_RETELL_PRODUCTION_API_KEY",
    finding: "Admin may hold both names. Lane selection must follow resource identity, not VERCEL_ENV alone. Production key must be Production-only in Vercel.",
    disposition: "source_fail_closed",
  },
  {
    id: "resend-shared-name",
    subject: "RESEND_API_KEY",
    finding: "Marketing and Admin share the variable name. Distinct Preview vs Production values must be verified in Vercel; source cannot observe the account.",
    disposition: "infra_verification_required",
  },
  {
    id: "inbound-bucket-unpinned",
    subject: "AWS_INBOUND_MAIL_BUCKET",
    finding: "No canonical inbound bucket or role is pinned. inboundStorageConfig() returns null in every environment, including unlabeled local, until those identities are verified.",
    disposition: "source_fail_closed",
  },
  {
    id: "dev-mail-provider-mode",
    subject: "JOB_PROVIDER_MODE=production on develop Preview",
    finding: "Intentional DEV mail exception. jobWorkerConfig still requires VERCEL_ENV=production and the Production Supabase project before the Production worker can run.",
    disposition: "documented_intentional",
  },
  {
    id: "github-dispatch-from-main",
    subject: "DEV payment/mail GitHub workflows",
    finding: "workflow_dispatch may run from main or develop, but the request still targets the develop Admin preview secret and the worker gate refuses other hosts.",
    disposition: "documented_intentional",
  },
  {
    id: "oidc-environment-claim",
    subject: "Vercel OIDC sub environment:production",
    finding: "Production evidence roles trust environment:production only. Preview OIDC must not assume those roles. Source records the template; AWS must be observed.",
    disposition: "infra_verification_required",
  },
  {
    id: "cors-wildcard-headers",
    subject: "Production evidence CORS AllowedHeaders *",
    finding: "infra/aws/prod-evidence.yaml allows any request header on the Production origins. Not changed in this source-only batch; record as residual IAM/S3 review.",
    disposition: "infra_verification_required",
  },
]

export const OUTSTANDING_INFRA_VERIFICATION: readonly string[] = [
  "Vercel Production vs Preview variable presence (names only) for all four apps, including that Production Retell, Stripe live, and Resend secrets are absent from develop Preview",
  "Supabase Auth URLs, service-role key ownership, and advisors on ProfileRelaunch-prod versus profilerelaunch-clean-dev",
  "AWS IAM: Preview OIDC cannot AssumeRoleWithWebIdentity on ProfileRelaunchProdAdminEvidence or ProfileRelaunchProdCustomerEvidence",
  "AWS S3: public-access block, encryption, versioning, and backup/restore isolation for the Production evidence bucket",
  "Stripe: separate sandbox and live accounts, webhook endpoints, and no live event delivery to Preview",
  "Resend: sending domain, delivery/inbound webhooks, and that Production secrets are not on develop Preview",
  "Retell: separate workspaces, agents, numbers, and webhook signing keys",
  "Telephony routing hosts: DEV cannot affect live number routing",
  "Scheduled workers: no Production vercel.json cron, no Production pg_cron payment/mail jobs, GitHub Actions remain workflow_dispatch",
  "Negative cross-environment access tests in isolated DEV only: Production mutation is out of scope for this batch",
]
