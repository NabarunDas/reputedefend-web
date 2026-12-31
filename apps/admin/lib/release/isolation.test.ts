import { afterEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  CREDENTIAL_SCOPE_FINDINGS,
  DEV_ADMIN_EVIDENCE_ROLE_ARN,
  DEV_CUSTOMER_EVIDENCE_ROLE_ARN,
  DEV_EVIDENCE_BUCKET,
  ENVIRONMENT_RESOURCE_MATRIX,
  OUTSTANDING_INFRA_VERIFICATION,
  PROD_ADMIN_EVIDENCE_ROLE_ARN,
  PROD_EVIDENCE_BUCKET,
  PROD_SUPABASE_PROJECT_REF,
} from "../../../../lib/isolation/resources"
import { CLEAN_DEV_SUPABASE_URL } from "../../../../lib/supabase/projects"
import { paymentsEnabled } from "../../../../lib/payments/config"
import { readSupabaseConfig } from "../../../../lib/supabase/config"
import { commercialProviderLane } from "../commercial/provider-lane"
import { communicationsSendEnabled } from "../communications/gate"
import { communicationsInboundEnabled, inboundStorageConfig } from "../conversations/gate"
import { evidenceAwsConfig } from "../evidence/config"
import { jobWorkerConfig } from "../jobs/config"
import { devMailDispatchWorkerBlock } from "../jobs/dev-mail-dispatch"
import { devMailPackRetryBlock } from "../jobs/dev-mail-pack-retry"
import { devPaymentEventWorkerBlock } from "../jobs/dev-payment-events"
import { devStripeOneShotBlock } from "../jobs/dev-stripe-one-shot"
import { productionPaymentEventWorkerBlock } from "../jobs/payment-events"
import { item } from "./readiness"

const PROD_URL = `https://${PROD_SUPABASE_PROJECT_REF}.supabase.co`
const LIVE_KEY = "sk_live_placeholdernotarealkey"
const TEST_KEY = "sk_test_placeholdernotarealkey"
const PROD_ADMIN_ROLE = PROD_ADMIN_EVIDENCE_ROLE_ARN
const DEV_ADMIN_ROLE = DEV_ADMIN_EVIDENCE_ROLE_ARN
const WRONG_ACCOUNT_PROD_ROLE = "arn:aws:iam::123456789012:role/ProfileRelaunchProdAdminEvidence"
const WRONG_ACCOUNT_DEV_ROLE = "arn:aws:iam::123456789012:role/ProfileRelaunchAdminEvidenceDevRole"
const UNKNOWN_SHARED_ACCOUNT_ROLE = "arn:aws:iam::337909767363:role/SomeOtherSharedAccountRole"
const secret = "d".repeat(32)

const previewWorker = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "develop",
  VERCEL_BRANCH_URL: "profilerelaunch-admin-git-develop-clientcove.vercel.app",
  SUPABASE_URL: CLEAN_DEV_SUPABASE_URL,
  AWS_EVIDENCE_BUCKET: DEV_EVIDENCE_BUCKET,
  CUSTOMER_ORIGIN: "https://profilerelaunch-customer-git-develop-clientcove.vercel.app",
  DEV_PAYMENT_EVENT_WORKER_ENABLED: "true",
  DEV_PAYMENT_EVENT_WORKER_SECRET: secret,
  DEV_STRIPE_ONE_SHOT_ENABLED: "true",
  PAYMENTS_PROVIDER_MODE: "stripe_test",
  STRIPE_SECRET_KEY: TEST_KEY,
  STRIPE_WEBHOOK_SECRET: "whsec_test_secret_value",
  STRIPE_LIVE_ACTIVATION: "",
  COMMUNICATIONS_SEND_ENABLED: "true",
  JOB_PROVIDER_MODE: "production",
  RESEND_API_KEY: "re_dev_placeholder",
  COMMUNICATIONS_FROM_EMAIL: "ops@example.com",
  DEV_MAIL_DISPATCH_WORKER_ENABLED: "true",
  DEV_MAIL_DISPATCH_WORKER_SECRET: secret,
}

const matrixDoc = readFileSync(
  fileURLToPath(new URL("../../../../docs/admin/environment-resource-matrix.md", import.meta.url)),
  "utf8",
)
const verificationDoc = readFileSync(
  fileURLToPath(new URL("../../../../docs/admin/environment-isolation-verification.md", import.meta.url)),
  "utf8",
)

afterEach(() => {
  vi.unstubAllEnvs()
  for (const key of [
    "AWS_REGION",
    "AWS_EVIDENCE_BUCKET",
    "AWS_EVIDENCE_ROLE_ARN",
    "VERCEL_ENV",
    "SUPABASE_URL",
  ]) delete process.env[key]
})

describe("DEV operations refuse Production resources even when labels are wrong", () => {
  it("refuses DEV payment, Stripe one-shot and mail workers for a Production URL on Preview", () => {
    expect(devPaymentEventWorkerBlock({ ...previewWorker, SUPABASE_URL: PROD_URL })).toBe("wrong_project")
    expect(devStripeOneShotBlock({ ...previewWorker, SUPABASE_URL: PROD_URL })).toBe("wrong_project")
    expect(devMailDispatchWorkerBlock({ ...previewWorker, SUPABASE_URL: PROD_URL })).toBe("wrong_project")
    expect(devMailPackRetryBlock({ ...previewWorker, SUPABASE_URL: PROD_URL })).toBe("wrong_project")
  })

  it("refuses those workers when VERCEL_ENV is missing or claims development", () => {
    expect(devPaymentEventWorkerBlock({
      ...previewWorker,
      VERCEL_ENV: undefined,
      SUPABASE_URL: PROD_URL,
    })).toBe("wrong_project")
    expect(devStripeOneShotBlock({
      ...previewWorker,
      VERCEL_ENV: "development",
      SUPABASE_URL: PROD_URL,
    })).toBe("wrong_project")
    expect(devMailDispatchWorkerBlock({
      ...previewWorker,
      VERCEL_ENV: "development",
      AWS_EVIDENCE_BUCKET: PROD_EVIDENCE_BUCKET,
    })).toBe("wrong_bucket")
    expect(devPaymentEventWorkerBlock({
      ...previewWorker,
      VERCEL_ENV: "development",
      STRIPE_SECRET_KEY: LIVE_KEY,
    })).toBe("wrong_key")
  })

  it("does not select a Retell lane from a label alone, or from a missing, malformed or unknown URL", () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("SUPABASE_URL", "")
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("SUPABASE_URL", "not-a-url")
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("SUPABASE_URL", "http://zxrpyhqjlkkyjphctiam.supabase.co")
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("VERCEL_ENV", "development")
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("VERCEL_ENV", "production")
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("SUPABASE_URL", PROD_URL)
    expect(commercialProviderLane()).toBe("production")
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("SUPABASE_URL", PROD_URL)
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", CLEAN_DEV_SUPABASE_URL)
    expect(commercialProviderLane()).toBeNull()
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("SUPABASE_URL", CLEAN_DEV_SUPABASE_URL)
    expect(commercialProviderLane()).toBe("dev")
    vi.stubEnv("VERCEL_ENV", "development")
    expect(commercialProviderLane()).toBe("dev")
  })

  it("refuses unlabeled local payments, Supabase config and evidence when Production resources are present", () => {
    expect(paymentsEnabled({
      PAYMENTS_PROVIDER_MODE: "stripe_test",
      STRIPE_SECRET_KEY: TEST_KEY,
      SUPABASE_URL: PROD_URL,
    })).toBe(false)
    expect(paymentsEnabled({
      PAYMENTS_PROVIDER_MODE: "stripe_test",
      STRIPE_SECRET_KEY: LIVE_KEY,
    })).toBe(false)
    expect(readSupabaseConfig({
      SUPABASE_URL: PROD_URL,
      SUPABASE_SECRET_KEY: "server-secret",
    }).ready).toBe(false)
    expect(readSupabaseConfig({
      VERCEL_ENV: "preview",
      SUPABASE_URL: PROD_URL,
      SUPABASE_SECRET_KEY: "server-secret",
    }).ready).toBe(false)

    process.env.AWS_REGION = "eu-west-2"
    process.env.AWS_EVIDENCE_BUCKET = PROD_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = PROD_ADMIN_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.VERCEL_ENV = "preview"
    expect(evidenceAwsConfig()).toBeNull()
    process.env.VERCEL_ENV = "production"
    process.env.AWS_EVIDENCE_ROLE_ARN = WRONG_ACCOUNT_PROD_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = PROD_ADMIN_ROLE
    expect(evidenceAwsConfig()?.bucket).toBe(PROD_EVIDENCE_BUCKET)
    process.env.VERCEL_ENV = "preview"
    process.env.AWS_EVIDENCE_BUCKET = DEV_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_ADMIN_ROLE
    expect(evidenceAwsConfig()?.bucket).toBe(DEV_EVIDENCE_BUCKET)
    expect(evidenceAwsConfig()?.roleArn).toBe(DEV_ADMIN_EVIDENCE_ROLE_ARN)
    process.env.AWS_EVIDENCE_ROLE_ARN = WRONG_ACCOUNT_PROD_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = WRONG_ACCOUNT_DEV_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = UNKNOWN_SHARED_ACCOUNT_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_CUSTOMER_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = PROD_ADMIN_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_BUCKET = PROD_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_ADMIN_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.VERCEL_ENV = "production"
    process.env.AWS_EVIDENCE_BUCKET = PROD_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_ADMIN_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_BUCKET = DEV_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = PROD_ADMIN_ROLE
    expect(evidenceAwsConfig()).toBeNull()
    delete process.env.AWS_REGION
    delete process.env.AWS_EVIDENCE_BUCKET
    delete process.env.AWS_EVIDENCE_ROLE_ARN
    delete process.env.VERCEL_ENV
  })

  it("keeps inbound storage closed until a pinned inbound bucket and role exist", () => {
    expect(inboundStorageConfig({
      AWS_REGION: "eu-west-2",
      AWS_INBOUND_MAIL_BUCKET: "inbound-mail-private",
      AWS_INBOUND_MAIL_ROLE_ARN: "arn:aws:iam::123456789012:role/inbound",
    })).toBeNull()
    expect(inboundStorageConfig({
      VERCEL_ENV: "production",
      SUPABASE_URL: PROD_URL,
      AWS_REGION: "eu-west-2",
      AWS_INBOUND_MAIL_BUCKET: PROD_EVIDENCE_BUCKET,
      AWS_INBOUND_MAIL_ROLE_ARN: PROD_ADMIN_ROLE,
    })).toBeNull()
  })

  it("refuses Production worker, outgoing mail and inbound mail when VERCEL_ENV is production but the project is not", () => {
    const productionFlags = {
      VERCEL_ENV: "production",
      JOB_WORKER_ENABLED: "true",
      JOB_PROVIDER_MODE: "production",
      CRON_SECRET: "c".repeat(32),
      COMMUNICATIONS_SEND_ENABLED: "true",
      RESEND_API_KEY: "re_live_key",
      COMMUNICATIONS_FROM_EMAIL: "ops@example.com",
      JOB_WORKER_CADENCE_SECONDS: "300",
      COMMUNICATIONS_INBOUND_ENABLED: "true",
      INBOUND_MAIL_DOMAIN: "reply.profilerelaunch.com",
      PAYMENT_EVENT_WORKER_ENABLED: "true",
      PAYMENT_EVENT_WORKER_SECRET: secret,
      PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED: "true",
      AWS_EVIDENCE_BUCKET: PROD_EVIDENCE_BUCKET,
    }
    expect(jobWorkerConfig(productionFlags).enabled).toBe(false)
    expect(jobWorkerConfig({ ...productionFlags, SUPABASE_URL: CLEAN_DEV_SUPABASE_URL }).enabled).toBe(false)
    expect(jobWorkerConfig({ ...productionFlags, SUPABASE_URL: PROD_URL }).enabled).toBe(true)
    expect(communicationsSendEnabled(productionFlags)).toBe(false)
    expect(communicationsSendEnabled({ ...productionFlags, SUPABASE_URL: CLEAN_DEV_SUPABASE_URL })).toBe(false)
    expect(communicationsSendEnabled({ ...productionFlags, SUPABASE_URL: PROD_URL })).toBe(true)
    expect(communicationsInboundEnabled(productionFlags)).toBe(false)
    expect(communicationsInboundEnabled({ ...productionFlags, SUPABASE_URL: PROD_URL })).toBe(true)
    expect(productionPaymentEventWorkerBlock(productionFlags)).toBe("wrong_project")
    expect(productionPaymentEventWorkerBlock({ ...productionFlags, SUPABASE_URL: PROD_URL })).toBe("uninstalled")
  })

  it("keeps Gate A infra verification and Gate B security review unpassed", () => {
    expect(item("isolation.infra-verification")?.status).toBe("ACTION_REQUIRED")
    expect(item("isolation.infra-verification")?.evidence).toContain("code inspection alone")
    expect(item("isolation.infra-verification")?.evidence).toContain("environment-isolation-verification.md")
    expect(verificationDoc).toMatch(/Batch 2C is \*\*not complete\*\*/)
    expect(verificationDoc).toContain("Unable to locate credentials")
    expect(item("security.source-runtime-audit")?.status).toBe("ACTION_REQUIRED")
    expect(item("security.source-runtime-audit")?.requirement).toContain("Gate B")
    expect(item("security.source-runtime-audit")?.evidence).toContain("code inspection alone")
    expect(item("security.source-runtime-audit")?.evidence).toContain("gate-b-security-audit.md")
    expect(item("security.source-runtime-audit")?.evidence).toContain("production-readiness-gates.md")
    expect(item("isolation.infra-verification")?.evidence).toContain("production-readiness-gates.md")
    expect(readFileSync(
      fileURLToPath(new URL("../../../../docs/admin/gate-b-security-audit.md", import.meta.url)),
      "utf8",
    )).toMatch(/Gate B is \*\*not complete\*\*/)
    const rootPackage = JSON.parse(readFileSync(
      fileURLToPath(new URL("../../../../package.json", import.meta.url)),
      "utf8",
    )) as { overrides?: Record<string, string> }
    expect(rootPackage.overrides?.semver).toBeUndefined()
    expect(rootPackage.overrides?.["semver@7"]).toBe("7.8.6")
    expect(rootPackage.overrides?.["cross-spawn"]).toBeUndefined()
    expect(rootPackage.overrides?.["cross-spawn@7"]).toBe("7.1.2")
    expect(rootPackage.overrides?.vite).toBeUndefined()
    expect(rootPackage.overrides?.["vite@8"]).toBe("8.3.8")
    expect(rootPackage.overrides?.["js-yaml@4"]).toBe("4.3.3")
    expect(rootPackage.overrides?.["parse5@8"]).toBe("8.1.1")
    expect(rootPackage.overrides?.["typescript-eslint@8"]).toBe("8.73.0")
    expect(rootPackage.overrides?.["minimatch@11"]).toBe("11.0.31")
    expect(rootPackage.overrides?.minimatch).toBeUndefined()
  })

  it("keeps Gate C UX review unpassed and documented", () => {
    expect(item("ux.journey-audit")?.status).toBe("ACTION_REQUIRED")
    expect(item("ux.journey-audit")?.requirement).toContain("Gate C")
    expect(item("ux.journey-audit")?.evidence).toContain("Code inspection alone is not Gate C sign-off")
    expect(item("ux.journey-audit")?.evidence).toContain("production-readiness-gates.md")
    expect(readFileSync(fileURLToPath(new URL("../../../../docs/admin/gate-c-ux-audit.md", import.meta.url)), "utf8")).toContain("ACTION_REQUIRED")
  })
})

describe("environment resource matrix document", () => {
  it("lists every matrix row, credential finding and outstanding check", () => {
    for (const row of ENVIRONMENT_RESOURCE_MATRIX) {
      expect(matrixDoc).toContain(row.id)
      expect(matrixDoc).toContain(row.resource)
    }
    for (const finding of CREDENTIAL_SCOPE_FINDINGS) {
      expect(matrixDoc).toContain(finding.id)
    }
    expect(matrixDoc).toContain("Issue #672")
    expect(matrixDoc).toContain("environment-isolation-verification.md")
    expect(OUTSTANDING_INFRA_VERIFICATION.every(item => matrixDoc.includes(item.slice(0, 24)))).toBe(true)
  })
})
