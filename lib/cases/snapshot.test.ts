import { describe, expect, it } from "vitest"
import { buildIntakeSnapshot, parseIntakeSnapshot } from "@/lib/cases/snapshot"
import type { EnquiryInput } from "@/lib/enquiry"

const validCase = {
  fullName: "Alex Morgan",
  email: "alex@example.com",
  businessName: "Harbour Bakery",
  country: "United Kingdom",
  phone: "+44 7700 900123",
  service: "profile-recovery",
  websiteUrl: "https://harbourbakery.example",
  businessProfileUrl: "https://maps.google.com/?cid=123",
  reviewUrl: "",
  details: "The profile was suspended on Monday.",
  informationAccurate: true,
  privacyAccepted: true,
  source: "get-help",
  subject: "",
} satisfies EnquiryInput

describe("buildIntakeSnapshot", () => {
  it("preserves the validated original submission without secrets or honeypot", () => {
    const snapshot = buildIntakeSnapshot(validCase)
    expect(snapshot).toEqual({
      service: "profile-recovery",
      fullName: "Alex Morgan",
      submittedContactName: "Alex Morgan",
      submittedContactPhone: "+44 7700 900123",
      email: "alex@example.com",
      businessName: "Harbour Bakery",
      country: "United Kingdom",
      phone: "+44 7700 900123",
      websiteUrl: "https://harbourbakery.example",
      businessProfileUrl: "https://maps.google.com/?cid=123",
      reviewUrl: "",
      details: "The profile was suspended on Monday.",
      informationAccurate: true,
      privacyAccepted: true,
      source: "get-help",
      supportModel: "",
    })
    expect(JSON.stringify(snapshot)).not.toMatch(/companyFax|honeypot|RESEND|SUPABASE|apiKey|secret/i)
    expect(snapshot).not.toHaveProperty("companyFax")
    expect(snapshot).not.toHaveProperty("ip")
  })

  it("records an optional Guided or Managed preference without requiring one", () => {
    expect(buildIntakeSnapshot({ ...validCase, supportModel: "guided" }).supportModel).toBe("guided")
    expect(buildIntakeSnapshot({ ...validCase, supportModel: "managed" }).supportModel).toBe("managed")
    expect(buildIntakeSnapshot({ ...validCase, supportModel: "unsure" }).supportModel).toBe("unsure")
    expect(buildIntakeSnapshot(validCase).supportModel).toBe("")
  })
})

describe("parseIntakeSnapshot", () => {
  it("round-trips a validated snapshot", () => {
    const parsed = parseIntakeSnapshot(buildIntakeSnapshot(validCase))
    expect(parsed?.businessName).toBe("Harbour Bakery")
    expect(parsed?.service).toBe("profile-recovery")
    expect(parsed?.email).toBe("alex@example.com")
    expect(parsed?.submittedContactName).toBe("Alex Morgan")
    expect(parsed?.submittedContactPhone).toBe("+44 7700 900123")
  })

  it("keeps a historical snapshot's submitted name without inventing a missing field", () => {
    const { submittedContactName: _ignored, ...historical } = buildIntakeSnapshot(validCase)
    const parsed = parseIntakeSnapshot(historical)
    expect(parsed?.submittedContactName).toBe("Alex Morgan")
    expect(parsed?.submittedContactPhone).toBe("+44 7700 900123")
    expect(parsed?.fullName).toBe("Alex Morgan")
  })

  it("stores a distinct submitted contact name when the snapshot records one", () => {
    const parsed = parseIntakeSnapshot({
      ...buildIntakeSnapshot(validCase),
      submittedContactName: "Harbour QA Two Contact",
      submittedContactPhone: "+44 7700 900999",
    })
    expect(parsed?.submittedContactName).toBe("Harbour QA Two Contact")
    expect(parsed?.submittedContactPhone).toBe("+44 7700 900999")
    expect(parsed?.fullName).toBe("Alex Morgan")
    expect(parsed?.phone).toBe("+44 7700 900123")
  })

  it("rejects incomplete or unsafe snapshots", () => {
    expect(parseIntakeSnapshot(null)).toBeNull()
    expect(parseIntakeSnapshot({ corrupted: true })).toBeNull()
    expect(parseIntakeSnapshot({ ...buildIntakeSnapshot(validCase), email: 42 })).toBeNull()
    expect(parseIntakeSnapshot({ ...buildIntakeSnapshot(validCase), service: "not-a-service" })).toBeNull()
  })
})
