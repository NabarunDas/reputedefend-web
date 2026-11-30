import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  APPROVED_TELLOYA_BODY_BYTES,
  APPROVED_TELLOYA_BODY_SHA256,
  APPROVED_TELLOYA_CANCELLATION_CHARS,
  APPROVED_TELLOYA_CANCELLATION_SHA256,
  HOSTED_TELLOYA_AGREEMENT,
  assertApprovedTelloyaPackage,
  loadApprovedTelloyaPackage,
  sha256Utf8,
} from "./approved-catalogue-package"

describe("runtime approved catalogue package", () => {
  it("loads bundled approved-docs with locked fingerprints", () => {
    const pack = loadApprovedTelloyaPackage()
    expect(assertApprovedTelloyaPackage(pack)).toEqual([])
    expect(Buffer.byteLength(pack.body, "utf8")).toBe(APPROVED_TELLOYA_BODY_BYTES)
    expect(pack.bodySha256).toBe(APPROVED_TELLOYA_BODY_SHA256)
    expect(pack.cancellation.length).toBe(APPROVED_TELLOYA_CANCELLATION_CHARS)
    expect(pack.cancellationSha256).toBe(APPROVED_TELLOYA_CANCELLATION_SHA256)
    expect(pack.contentHash).toBe(HOSTED_TELLOYA_AGREEMENT.contentHash)
    expect(pack.body).not.toContain("TELLOYA-OPS-DEV-R1-DISPOSABLE")
    expect(pack.body).not.toContain("REVIEW CANDIDATE — NOT APPROVED")
  })

  it("matches the repository legal source documents byte-for-byte", () => {
    const runtimeBody = readFileSync(new URL("./approved-docs/TELLOYA-REVIEW-2026-11-28-B.body.txt", import.meta.url), "utf8")
    const runtimeCancel = readFileSync(new URL("./approved-docs/TELLOYA-REVIEW-2026-11-28-B.cancellation.txt", import.meta.url), "utf8")
    const sourceBody = readFileSync(
      new URL("../../../../docs/ops/TELLOYA-REVIEW-2026-11-28-B.body.txt", import.meta.url),
      "utf8",
    )
    const sourceCancel = readFileSync(
      new URL("../../../../docs/ops/TELLOYA-REVIEW-2026-11-28-B.cancellation.txt", import.meta.url),
      "utf8",
    )
    expect(sha256Utf8(runtimeBody)).toBe(sha256Utf8(sourceBody))
    expect(sha256Utf8(runtimeCancel)).toBe(sha256Utf8(sourceCancel))
    expect(sha256Utf8(runtimeBody)).toBe(APPROVED_TELLOYA_BODY_SHA256)
    expect(sha256Utf8(runtimeCancel)).toBe(APPROVED_TELLOYA_CANCELLATION_SHA256)
  })

  it("does not import offline migration inventory paths", async () => {
    const source = readFileSync(new URL("./approved-catalogue-package.ts", import.meta.url), "utf8")
    expect(source).not.toMatch(/from\s+["'][^"']*recovery\/harness["']/)
    expect(source).not.toMatch(/from\s+["'][^"']*supabase\/migrations/)
    expect(source).not.toMatch(/from\s+["'][^"']*dev-clean-boot["']/)
    const command = readFileSync(new URL("./dev-clean-r2-restore-command.ts", import.meta.url), "utf8")
    expect(command).not.toMatch(/from\s+["'][^"']*recovery\/harness["']/)
    expect(command).not.toMatch(/from\s+["'][^"']*supabase\/migrations/)
    expect(command).not.toMatch(/from\s+["'][^"']*dev-clean-boot["']/)
    expect(command).toContain("approved-catalogue-package")
  })
})
