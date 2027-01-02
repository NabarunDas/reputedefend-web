import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const template = readFileSync(
  new URL("../../../../infra/aws/prod-evidence.yaml", import.meta.url),
  "utf8",
)
const adminStorage = readFileSync(new URL("../evidence/storage.ts", import.meta.url), "utf8")
const customerStorage = readFileSync(
  new URL("../../../customer/lib/case/storage.ts", import.meta.url),
  "utf8",
)
const inboundAttachment = readFileSync(new URL("../conversations/attachment.ts", import.meta.url), "utf8")

const SCAN_TAG = "s3:ExistingObjectTag/GuardDutyMalwareScanStatus"
const CLEAN = "NO_THREATS_FOUND"
const SCAN_VALUES = ["NO_THREATS_FOUND", "THREATS_FOUND", "UNSUPPORTED", "ACCESS_DENIED", "FAILED", "ARBITRARY"] as const

type Principal = "admin" | "customer" | "guardduty" | "recovery" | "other"
type Action =
  | "s3:GetObject"
  | "s3:GetObjectTagging"
  | "s3:PutObject"
  | "s3:PutObjectTagging"
  | "s3:DeleteObjectTagging"
  | "s3:GetObjectVersion"
  | "s3:DeleteObject"
  | "s3:ListBucket"
  | "s3:HeadObject"

function statement(sid: string): string {
  const start = template.indexOf(`Sid: ${sid}`)
  expect(start, sid).toBeGreaterThan(-1)
  const next = template.indexOf("\n          - Sid:", start + 1)
  const alt = template.indexOf("\n              - Sid:", start + 1)
  const cuts = [next, alt].filter(index => index > start)
  const end = cuts.length ? Math.min(...cuts) : template.length
  return template.slice(start, end)
}

function applicationGetObjectDenied(tag: string | undefined): boolean {
  if (tag === undefined) return true
  return tag !== CLEAN
}

function applicationGetObjectAllowedByIdentity(tag: string | undefined): boolean {
  return tag === CLEAN
}

function applicationByteReadPermitted(tag: string | undefined): boolean {
  return applicationGetObjectAllowedByIdentity(tag) && !applicationGetObjectDenied(tag)
}

describe("production evidence scan-gate source policy", () => {
  it("keeps the hosted bucket and role names so a later change set cannot replace them", () => {
    expect(template).toContain("profilerelaunch-evidence-prod-euw2-337909767363")
    expect(template).toContain("RoleName: ProfileRelaunchProdAdminEvidence")
    expect(template).toContain("RoleName: ProfileRelaunchProdCustomerEvidence")
    expect(template).toContain("RoleName: ProfileRelaunchProdEvidenceGuardDuty")
    expect(template).toMatch(/EvidenceBucket:[\s\S]*DeletionPolicy: Retain[\s\S]*UpdateReplacePolicy: Retain/)
    expect(template).toMatch(/AdminEvidenceRole:[\s\S]*DeletionPolicy: Retain[\s\S]*UpdateReplacePolicy: Retain/)
    expect(template).toMatch(/CustomerEvidenceRole:[\s\S]*DeletionPolicy: Retain[\s\S]*UpdateReplacePolicy: Retain/)
    expect(template).not.toContain("EvidenceObjectReadAndScanStatus")
  })

  it("splits tag-status reads from clean-tag-only byte reads on both application roles", () => {
    for (const role of ["ProductionEvidenceAdminAccess", "ProductionEvidenceCustomerAccess"]) {
      const start = template.indexOf(`PolicyName: ${role}`)
      expect(start).toBeGreaterThan(-1)
      const tags = template.indexOf("\n      Tags:", start)
      const body = template.slice(start, tags === -1 ? undefined : tags)
      expect(body).toContain("Sid: EvidenceObjectScanStatus")
      expect(body).toContain("Sid: EvidenceObjectByteRead")
      const tagRead = body.slice(body.indexOf("Sid: EvidenceObjectScanStatus"), body.indexOf("Sid: EvidenceObjectByteRead"))
      expect(tagRead).toContain("s3:GetObjectTagging")
      expect(tagRead).not.toContain("s3:GetObject\n")
      expect(tagRead).not.toContain(SCAN_TAG)
      const byteRead = body.slice(body.indexOf("Sid: EvidenceObjectByteRead"))
      expect(byteRead).toContain("s3:GetObject")
      expect(byteRead).not.toContain("s3:GetObjectTagging")
      expect(byteRead).not.toContain("s3:GetObjectVersion")
      expect(byteRead).toContain("StringEquals:")
      expect(byteRead).toContain(`${SCAN_TAG}: ${CLEAN}`)
    }
  })

  it("denies application-role GetObject for missing and non-clean GuardDuty tags without blocking the scanner", () => {
    const notClean = statement("DenyApplicationGetObjectUnlessCleanScan")
    const missing = statement("DenyApplicationGetObjectIfScanTagMissing")
    for (const block of [notClean, missing]) {
      expect(block).toContain("Effect: Deny")
      expect(block).toContain("s3:GetObject")
      expect(block).toContain("!GetAtt AdminEvidenceRole.Arn")
      expect(block).toContain("!GetAtt CustomerEvidenceRole.Arn")
      expect(block).toContain('${EvidenceBucket.Arn}/cases/*')
      expect(block).not.toContain("GuardDutyMalwareRole")
      expect(block).not.toContain("Principal: \"*\"")
    }
    expect(notClean).toContain("StringNotEquals:")
    expect(notClean).toContain(`${SCAN_TAG}: ${CLEAN}`)
    expect(missing).toContain('"Null":')
    expect(missing).not.toMatch(/^\s+Null:/m)
    expect(missing).toContain(`${SCAN_TAG}: "true"`)
    const scanner = statement("AllowMalwareScan")
    expect(scanner).toContain("s3:GetObject")
    expect(scanner).toContain("s3:GetObjectVersion")
    expect(scanner).not.toContain(SCAN_TAG)
  })

  it("leaves upload, tag polling, scanner tagging, HTTPS deny and OIDC trust intact", () => {
    expect(template).toContain("Sid: EvidenceObjectWrite")
    expect(template).toContain("s3:PutObject")
    expect(template).toContain("Sid: DenyInsecureTransport")
    expect(template).toContain("aws:SecureTransport")
    expect(template).toContain("s3:GetObjectTagging")
    expect(template).toContain("s3:PutObjectTagging")
    expect(template).toContain("malware-protection-resource-validation-object")
    expect(template).toContain("project:${AdminVercelProject}:environment:production")
    expect(template).toContain("project:${CustomerVercelProject}:environment:production")
    expect(template).toContain("ObjectPrefixes:")
    expect(template).toContain("- cases/")
    expect(template).not.toMatch(/s3:DeleteObject(?:\s|$)/)
    expect(template).not.toContain("environment:preview")
    expect(template).not.toMatch(/^\s+Null:/m)
    expect(template).not.toMatch(/^\s+ForAnyValue:StringEquals:/m)
  })

  it("stops application roles spoofing or deleting GuardDuty scan tags, including on upload", () => {
    const mutate = statement("DenyApplicationObjectTagMutation")
    expect(mutate).toContain("s3:PutObjectTagging")
    expect(mutate).toContain("s3:DeleteObjectTagging")
    expect(mutate).toContain("s3:PutObjectVersionTagging")
    expect(mutate).toContain("s3:DeleteObjectVersionTagging")
    expect(mutate).toContain("!GetAtt AdminEvidenceRole.Arn")
    expect(mutate).toContain("!GetAtt CustomerEvidenceRole.Arn")
    const spoof = statement("DenyApplicationGuardDutyTagSpoofOnUpload")
    expect(spoof).toContain("s3:PutObject")
    expect(spoof).toContain('"ForAnyValue:StringEquals":')
    expect(spoof).not.toMatch(/^\s+ForAnyValue:StringEquals:/m)
    expect(spoof).toContain("s3:RequestObjectTagKeys")
    expect(spoof).toContain("GuardDutyMalwareScanStatus")
    expect(template.indexOf("Sid: AllowPostScanTag")).toBeGreaterThan(template.indexOf("Sid: DenyApplicationObjectTagMutation"))
  })

  it("permits application byte reads only for NO_THREATS_FOUND and denies every other scan state", () => {
    expect(applicationByteReadPermitted(undefined)).toBe(false)
    for (const value of SCAN_VALUES) {
      expect(applicationByteReadPermitted(value)).toBe(value === CLEAN)
    }
    expect(applicationGetObjectDenied(undefined)).toBe(true)
    expect(applicationGetObjectDenied("THREATS_FOUND")).toBe(true)
    expect(applicationGetObjectAllowedByIdentity(CLEAN)).toBe(true)
    expect(applicationGetObjectAllowedByIdentity(undefined)).toBe(false)
  })

  it("keeps tag polling and uploads independent of the scan tag, and does not grant extra actions", () => {
    const decisions: Array<{ principal: Principal; action: Action; key: string; tag?: string; requestTagKeys?: string[]; allowed: boolean }> = [
      { principal: "admin", action: "s3:GetObjectTagging", key: "cases/a", allowed: true },
      { principal: "customer", action: "s3:GetObjectTagging", key: "cases/a", tag: "THREATS_FOUND", allowed: true },
      { principal: "admin", action: "s3:PutObject", key: "cases/a", allowed: true },
      { principal: "customer", action: "s3:PutObject", key: "cases/a", requestTagKeys: ["GuardDutyMalwareScanStatus"], allowed: false },
      { principal: "admin", action: "s3:PutObjectTagging", key: "cases/a", allowed: false },
      { principal: "customer", action: "s3:DeleteObjectTagging", key: "cases/a", allowed: false },
      { principal: "admin", action: "s3:GetObjectVersion", key: "cases/a", tag: CLEAN, allowed: false },
      { principal: "admin", action: "s3:DeleteObject", key: "cases/a", allowed: false },
      { principal: "admin", action: "s3:ListBucket", key: "", allowed: false },
      { principal: "admin", action: "s3:GetObject", key: "inbound/a", tag: CLEAN, allowed: false },
      { principal: "customer", action: "s3:GetObject", key: "malware-protection-resource-validation-object", tag: CLEAN, allowed: false },
      { principal: "guardduty", action: "s3:GetObject", key: "cases/a", allowed: true },
      { principal: "guardduty", action: "s3:GetObject", key: "cases/a", tag: "THREATS_FOUND", allowed: true },
      { principal: "guardduty", action: "s3:PutObjectTagging", key: "cases/a", allowed: true },
      { principal: "recovery", action: "s3:GetObject", key: "cases/a", tag: CLEAN, allowed: true },
      { principal: "recovery", action: "s3:GetObject", key: "cases/a", allowed: true },
      { principal: "admin", action: "s3:HeadObject", key: "cases/a", allowed: false },
      { principal: "other", action: "s3:GetObject", key: "cases/a", tag: CLEAN, allowed: false },
    ]
    for (const row of decisions) {
      expect(evaluate(row), JSON.stringify(row)).toBe(row.allowed)
    }
  })

  it("uses GetObjectTagging for pre-scan status and never HeadObject on cases/", () => {
    expect(adminStorage).toContain("GetObjectTaggingCommand")
    expect(adminStorage).toContain("GetObjectCommand")
    expect(adminStorage).not.toContain("HeadObject")
    expect(customerStorage).toContain("GetObjectTaggingCommand")
    expect(customerStorage).toContain("GetObjectCommand")
    expect(customerStorage).not.toContain("HeadObject")
    expect(adminStorage).toContain("async probeObject(key)")
    expect(adminStorage).toContain("new GetObjectTaggingCommand")
    expect(adminStorage.indexOf("GetObjectTaggingCommand")).toBeLessThan(adminStorage.indexOf("async readScannedObject"))
    expect(inboundAttachment).toContain("HeadObjectCommand")
    expect(inboundAttachment).toContain("inbound/${conversationId}/${messageId}/${attachmentId}")
    expect(inboundAttachment).not.toContain("cases/")
  })
})

function evaluate(input: {
  principal: Principal
  action: Action
  key: string
  tag?: string
  requestTagKeys?: string[]
}): boolean {
  const casesPrefix = input.key.startsWith("cases/")
  if (input.principal === "guardduty") {
    if (!casesPrefix) return false
    return input.action === "s3:GetObject" || input.action === "s3:GetObjectVersion" || input.action === "s3:GetObjectTagging" || input.action === "s3:PutObjectTagging"
  }
  if (input.principal === "recovery") {
    return input.action === "s3:GetObject" || input.action === "s3:GetObjectTagging"
  }
  if (input.principal !== "admin" && input.principal !== "customer") return false
  if (!casesPrefix) return false
  if (input.action === "s3:GetObject") return applicationByteReadPermitted(input.tag)
  if (input.action === "s3:GetObjectTagging") return true
  if (input.action === "s3:PutObject") {
    return !(input.requestTagKeys ?? []).includes("GuardDutyMalwareScanStatus")
  }
  return false
}
