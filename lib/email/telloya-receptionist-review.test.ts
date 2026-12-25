import { describe, expect, it } from "vitest"
import {
  TELLOYA_RECEPTIONIST_REVIEW_CTA,
  TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF,
  TELLOYA_RECEPTIONIST_REVIEW_SUBJECT,
  composeTelloyaReceptionistReviewEmail,
} from "./telloya-receptionist-review"

const reviewHref = "https://profilerelaunch-customer-git-develop-acme.vercel.app/portal/onboarding/setup/VC-26-W6WUPJ/receptionist"

describe("Telloya receptionist review email", () => {
  it("renders a branded, personalised notice with an absolute review button", () => {
    const rendered = composeTelloyaReceptionistReviewEmail({
      customerName: "Alex Willowbrook",
      businessName: "Willowbrook Plumbing",
      locationName: "Workshop",
      reviewHref,
    })
    expect(rendered).not.toBeNull()
    expect(rendered?.subject).toBe(TELLOYA_RECEPTIONIST_REVIEW_SUBJECT)
    expect(rendered?.html).toContain("Review your receptionist in Setup Centre. Live answering stays off.")
    expect(rendered?.html).toContain("Hello Alex Willowbrook,")
    expect(rendered?.html).toContain("Willowbrook Plumbing")
    expect(rendered?.html).toContain("Workshop")
    expect(rendered?.html).toContain(TELLOYA_RECEPTIONIST_REVIEW_CTA)
    expect(rendered?.html).toContain(`href="${reviewHref}"`)
    expect(rendered?.html).toContain('src="cid:telloya-logo"')
    expect(rendered?.html).toContain('alt="Telloya"')
    expect(rendered?.html).toContain("@media only screen and (max-width:620px)")
    expect(rendered?.html).toMatch(/max-width:\s*600px/)
    expect(rendered?.html).toContain(TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF)
    expect(rendered?.text).toContain(reviewHref)
    expect(rendered?.text).toContain(TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF)
    expect(rendered?.html).not.toContain("telloya.com/brand/")
    expect(rendered?.html).not.toMatch(/<script|javascript:/i)
    expect(rendered?.html.match(new RegExp(reviewHref, "g"))).toHaveLength(1)
  })

  it("does not repeat the business name when the location uses the same name", () => {
    const rendered = composeTelloyaReceptionistReviewEmail({
      customerName: "Alex Oakfield",
      businessName: "Oakfield Garage",
      locationName: "Oakfield Garage",
      reviewHref,
    })
    expect(rendered).not.toBeNull()
    if (!rendered) return
    expect(rendered.text).toContain("Your Telloya receptionist for Oakfield Garage is ready")
    expect(rendered.text).not.toContain("Oakfield Garage (Oakfield Garage)")
    expect(rendered.html).not.toContain("Oakfield Garage (Oakfield Garage)")
    expect(rendered.text.split(TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF)).toHaveLength(2)
    expect(rendered.html.split(TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF)).toHaveLength(2)
  })

  it("keeps a generic greeting when the customer name is missing", () => {
    const rendered = composeTelloyaReceptionistReviewEmail({
      customerName: null,
      businessName: "Harbour Bakery",
      locationName: null,
      reviewHref,
    })
    expect(rendered?.html).toContain("Hello,")
    expect(rendered?.html).not.toContain("Hello null")
    expect(rendered?.html).toContain("Harbour Bakery")
  })

  it("refuses an untrusted or relative review address", () => {
    expect(composeTelloyaReceptionistReviewEmail({
      customerName: "Alex",
      businessName: "Harbour Bakery",
      locationName: "High Street",
      reviewHref: "/portal/onboarding/setup/VC-26-W6WUPJ/receptionist",
    })).toBeNull()
    expect(composeTelloyaReceptionistReviewEmail({
      customerName: "Alex",
      businessName: "Harbour Bakery",
      locationName: "High Street",
      reviewHref: `${reviewHref}?x=1`,
    })).toBeNull()
    expect(composeTelloyaReceptionistReviewEmail({
      customerName: "Alex",
      businessName: "Harbour Bakery",
      locationName: "High Street",
      reviewHref: "https://evil.example/portal/onboarding/setup/VC-26-W6WUPJ/receptionist",
    })).not.toBeNull()
    expect(composeTelloyaReceptionistReviewEmail({
      customerName: "Alex",
      businessName: "",
      locationName: "High Street",
      reviewHref,
    })).toBeNull()
  })
})
