import { afterEach, describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { DEV_ADMIN_EVIDENCE_ROLE_ARN, PROD_ADMIN_EVIDENCE_ROLE_ARN } from "../../../../lib/isolation/resources"
import { DEV_EVIDENCE_BUCKET, PROD_EVIDENCE_BUCKET, evidenceAwsConfig } from "./config"
import { createEvidenceStorage, isMissingS3Object, presignedPostInput, probeFromTaggingError, contentDisposition, readObjectInput, signedUrlExpiresSeconds, isAllowedReadExpiry } from "./storage"
import { MAX_EVIDENCE_BYTES, READ_EXPIRES_SECONDS, UPLOAD_EXPIRES_SECONDS, evidenceObjectKey, isOpaqueEvidenceKey, mapGuardDutyStatus, usesConfiguredEvidenceBucket } from "./model"

const caseId = "55555555-5555-4555-8555-555555555555"
const documentId = "66666666-6666-4666-8666-666666666666"
const versionId = "77777777-7777-4777-8777-777777777777"

describe("evidence storage policy", () => {
  afterEach(() => {
    delete process.env.AWS_ACCESS_KEY_ID
    delete process.env.AWS_SECRET_ACCESS_KEY
    delete process.env.AWS_SESSION_TOKEN
    delete process.env.AWS_REGION
    delete process.env.AWS_EVIDENCE_BUCKET
    delete process.env.AWS_EVIDENCE_ROLE_ARN
    delete process.env.VERCEL_ENV
  })

  it("builds opaque object keys without the original filename", () => {
    const key = evidenceObjectKey(caseId, documentId, versionId)
    expect(key).toBe(`cases/${caseId}/documents/${documentId}/versions/${versionId}`)
    expect(isOpaqueEvidenceKey(key, "Customer Bakery invoice.pdf")).toBe(true)
    expect(key).not.toMatch(/invoice|bakery|customer|\.pdf/i)
  })

  it("limits the presigned POST to five minutes, the exact key, type and 10 MB", () => {
    const key = evidenceObjectKey(caseId, documentId, versionId)
    const policy = presignedPostInput(key, "image/png")
    expect(policy.Expires).toBeLessThanOrEqual(UPLOAD_EXPIRES_SECONDS)
    expect(policy.Expires).toBeLessThanOrEqual(300)
    expect(policy.Key).toBe(key)
    expect(policy.Fields).toEqual({ key, "Content-Type": "image/png" })
    expect(policy.Conditions).toEqual([
      ["eq", "$key", key],
      ["eq", "$Content-Type", "image/png"],
      ["content-length-range", 1, MAX_EVIDENCE_BYTES],
    ])
    expect(MAX_EVIDENCE_BYTES).toBe(10_485_760)
    expect(JSON.stringify(policy.Conditions)).not.toMatch(/checksum|sha256|If-None-Match|deny/i)
  })

  it("fails closed without OIDC role configuration or when static keys are present", () => {
    process.env.AWS_REGION = "eu-west-2"
    process.env.AWS_EVIDENCE_BUCKET = "evidence-test-bucket-01"
    process.env.AWS_EVIDENCE_ROLE_ARN = "arn:aws:iam::123456789012:role/AdminEvidenceTestRole"
    expect(evidenceAwsConfig()?.roleArn).toMatch(/^arn:aws:iam::\d+:role\//)
    process.env.AWS_ACCESS_KEY_ID = "AKIAEXAMPLE"
    process.env.AWS_SECRET_ACCESS_KEY = "secret"
    expect(evidenceAwsConfig()).toBeNull()
    expect(createEvidenceStorage()).toBeNull()
  })

  it("pins Preview to DEV evidence and Production to PROD evidence", () => {
    process.env.AWS_REGION = "eu-west-2"
    process.env.VERCEL_ENV = "preview"
    process.env.AWS_EVIDENCE_BUCKET = DEV_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_ADMIN_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()?.bucket).toBe(DEV_EVIDENCE_BUCKET)
    expect(evidenceAwsConfig()?.roleArn).toBe(DEV_ADMIN_EVIDENCE_ROLE_ARN)

    process.env.AWS_EVIDENCE_ROLE_ARN = "arn:aws:iam::123456789012:role/ProfileRelaunchAdminEvidenceDevRole"
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_BUCKET = PROD_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_ADMIN_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = "arn:aws:iam::123456789012:role/ProfileRelaunchProdAdminEvidence"
    expect(evidenceAwsConfig()).toBeNull()

    process.env.VERCEL_ENV = "production"
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = PROD_ADMIN_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()?.bucket).toBe(PROD_EVIDENCE_BUCKET)

    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_ADMIN_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_BUCKET = DEV_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = PROD_ADMIN_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()).toBeNull()
    process.env.AWS_EVIDENCE_ROLE_ARN = DEV_ADMIN_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()).toBeNull()

    delete process.env.VERCEL_ENV
    process.env.AWS_EVIDENCE_BUCKET = PROD_EVIDENCE_BUCKET
    process.env.AWS_EVIDENCE_ROLE_ARN = PROD_ADMIN_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()).toBeNull()
    delete process.env.AWS_EVIDENCE_ROLE_ARN
    expect(evidenceAwsConfig()).toBeNull()
    expect(createEvidenceStorage()).toBeNull()
  })

  it("treats only NoSuchKey and NotFound as a missing object", () => {
    expect(isMissingS3Object(Object.assign(new Error("missing"), { name: "NoSuchKey", Code: "NoSuchKey" }))).toBe(true)
    expect(isMissingS3Object(Object.assign(new Error("missing"), { name: "NotFound" }))).toBe(true)
    expect(probeFromTaggingError(Object.assign(new Error("missing"), { name: "NoSuchKey" }))).toEqual({ exists: false, scan: "PENDING" })
    const denied = Object.assign(new Error("AccessDenied on arn:aws:s3:::secret-bucket"), { name: "AccessDenied", Code: "AccessDenied" })
    expect(isMissingS3Object(denied)).toBe(false)
    expect(() => probeFromTaggingError(denied)).toThrow(denied)
    expect(() => probeFromTaggingError(new Error("OIDC token exchange failed for arn:aws:iam::123456789012:role/AdminEvidenceTestRole"))).toThrow(/OIDC token exchange failed/)
    expect(usesConfiguredEvidenceBucket({ storageBucket: "evidence-test-bucket-01" }, "evidence-test-bucket-01")).toBe(true)
    expect(usesConfiguredEvidenceBucket({ storageBucket: "evidence-test-bucket-01" }, "prod-evidence-bucket")).toBe(false)
  })

  it("maps only documented GuardDuty tags and treats unknown values as failed", () => {
    expect(mapGuardDutyStatus(undefined)).toBe("PENDING")
    expect(mapGuardDutyStatus("NO_THREATS_FOUND")).toBe("NO_THREATS_FOUND")
    expect(mapGuardDutyStatus("THREATS_FOUND")).toBe("THREATS_FOUND")
    expect(mapGuardDutyStatus("UNSUPPORTED")).toBe("UNSUPPORTED")
    expect(mapGuardDutyStatus("ACCESS_DENIED")).toBe("ACCESS_DENIED")
    expect(mapGuardDutyStatus("FAILED")).toBe("FAILED")
    expect(mapGuardDutyStatus("CLEAN")).toBe("FAILED")
  })

  it("never references static AWS access keys in the adapter", () => {
    const source = [
      readFileSync(new URL("./storage.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./config.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./command.ts", import.meta.url), "utf8"),
    ].join("\n")
    expect(source).not.toMatch(/fromAccessToken|accessKeyId\s*:/)
    expect(source).toContain("awsCredentialsProvider")
    expect(source).toContain("roleArn")
    expect(source).toContain("AWS_ACCESS_KEY_ID")
    expect(source).toContain("@aws-sdk/s3-request-presigner")
    expect(source).toContain("expiresIn: READ_EXPIRES_SECONDS")
    expect(source).toContain("GetObjectTaggingCommand")
    expect(source).not.toContain("HeadObject")
  })

  it("builds RFC-safe content disposition and 60-second read inputs", () => {
    expect(READ_EXPIRES_SECONDS).toBe(60)
    expect(contentDisposition("invoice.pdf", "inline")).toBe("inline; filename=\"invoice.pdf\"; filename*=UTF-8''invoice.pdf")
    expect(contentDisposition("quote\r\nLocation: https://evil.example", "attachment")).not.toMatch(/[\r\n]/)
    expect(contentDisposition("quote\r\nLocation: https://evil.example", "attachment")).not.toContain("Location:")
    const input = readObjectInput("cases/a/documents/b/versions/c", "application/pdf", "invoice.pdf", "inline")
    expect(input.ResponseContentDisposition.startsWith("inline;")).toBe(true)
    expect(signedUrlExpiresSeconds("https://s3.example/object?X-Amz-Expires=60")).toBe(60)
    expect(signedUrlExpiresSeconds("https://s3.example/object?X-Amz-Expires=61")).toBeGreaterThan(READ_EXPIRES_SECONDS)
    expect(isAllowedReadExpiry(60)).toBe(true)
    expect(isAllowedReadExpiry(1)).toBe(true)
    expect(isAllowedReadExpiry(61)).toBe(false)
    expect(isAllowedReadExpiry(null)).toBe(false)
    expect(isAllowedReadExpiry(0)).toBe(false)
    expect(isAllowedReadExpiry(signedUrlExpiresSeconds("https://s3.example/object"))).toBe(false)
    expect(isAllowedReadExpiry(signedUrlExpiresSeconds("https://s3.example/object?X-Amz-Expires=abc"))).toBe(false)
  })
})
