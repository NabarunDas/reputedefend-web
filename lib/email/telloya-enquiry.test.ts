import { describe, expect, it } from "vitest"

import { composeTelloyaEnquiryEmail } from "./telloya-enquiry"

const enquiryHref = `https://customer.profilerelaunch.com/portal/telloya/enquiries/te-${"ab".repeat(32)}`

describe("Telloya enquiry captured email", () => {
  it("renders a branded notice without implying a booking or including a transcript", () => {
    const rendered = composeTelloyaEnquiryEmail({
      businessName: "Harbour Bakery",
      locationName: "High Street",
      callTimeLabel: "5 December 2026, 12:04",
      callerName: "Ada Baker",
      callbackNumber: "+447700900123",
      serviceRequested: "Birthday cake enquiry",
      jobLocation: "SW1A 1AA",
      callbackWindow: "Tomorrow morning",
      summary: "Caller asked about a birthday cake and left a morning callback window.",
      followUpRequested: true,
      incomplete: false,
      enquiryHref,
    })
    expect(rendered).not.toBeNull()
    expect(rendered?.subject).toBe("New Telloya enquiry — Harbour Bakery")
    expect(rendered?.html).toContain("Harbour Bakery")
    expect(rendered?.html).toContain("+447700900123")
    expect(rendered?.html).toContain(enquiryHref)
    expect(rendered?.html).toContain('src="cid:telloya-logo"')
    expect(rendered?.html).toContain('alt="Telloya"')
    expect(rendered?.html).not.toContain("telloya.com/brand/")
    expect(rendered?.html).toContain("This message does not mean an appointment was booked")
    expect(rendered?.html).toContain("A transcript and recording are not included")
    expect(rendered?.html).not.toMatch(/full transcript|recording url|recording_url/i)
    expect(rendered?.text).toContain("Follow-up requested.")
    expect(rendered?.html).not.toMatch(/<script|javascript:/i)
  })

  it("includes approved additional answers with human-readable labels", () => {
    const rendered = composeTelloyaEnquiryEmail({
      businessName: "Harbour Bakery",
      locationName: "High Street",
      callTimeLabel: "5 December 2026, 12:04",
      callerName: "Ada Baker",
      callbackNumber: "+447700900123",
      serviceRequested: "Birthday cake enquiry",
      jobLocation: "SW1A 1AA",
      callbackWindow: "Tomorrow morning",
      summary: "Caller asked about a birthday cake.",
      followUpRequested: true,
      incomplete: false,
      enquiryHref,
      additionalAnswers: [{ label: "Dietary requirement", value: "Nut allergy" }],
    })
    expect(rendered?.html).toContain("Dietary requirement")
    expect(rendered?.html).toContain("Nut allergy")
    expect(rendered?.text).toContain("Dietary requirement")
  })

  it("refuses an untrusted enquiry address", () => {
    expect(composeTelloyaEnquiryEmail({
      businessName: "Harbour Bakery",
      locationName: null,
      callTimeLabel: "5 December 2026, 12:04",
      callerName: null,
      callbackNumber: null,
      serviceRequested: null,
      jobLocation: null,
      callbackWindow: null,
      summary: "No caller details were collected.",
      followUpRequested: null,
      incomplete: true,
      enquiryHref: "https://evil.example/portal/telloya/enquiries/te-ab",
    })).toBeNull()
  })
})
