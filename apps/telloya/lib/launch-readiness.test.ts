import { describe, expect, it } from "vitest"
import {
  DELETION_NOT_OPERATING_MARKER,
  LEGAL_DRAFT_MARKER,
  currentLegalNoticesPublicationReady,
  currentLegalPublicationReadyFromSource,
  launchedLegalPublicationReady,
  marketingLaunchBlockers,
} from "./launch-readiness"
import { legalReviewBanner, privacyNotice, websiteTerms, type LegalSection } from "./legal-notices"

function flatten(sections: readonly LegalSection[]) {
  return sections
    .flatMap((section) =>
      section.blocks.flatMap((block) => {
        if (block.kind === "p") return [block.text]
        if (block.kind === "list") return block.items
        if (block.kind === "link") return [block.before, block.label, block.after ?? ""]
        return block.parts.map((part) => ("text" in part ? part.text : part.label))
      }),
    )
    .join("\n")
}

describe("marketing launch readiness", () => {
  it("keeps draft legal markers and treats them as a launched-release failure", () => {
    const privacyHtml = `${LEGAL_DRAFT_MARKER}\n${flatten(privacyNotice.sections)}`
    const termsHtml = `${LEGAL_DRAFT_MARKER}\n${flatten(websiteTerms.sections)}`
    expect(privacyHtml).toContain(LEGAL_DRAFT_MARKER)
    expect(privacyHtml).toContain(DELETION_NOT_OPERATING_MARKER)
    expect(legalReviewBanner).toMatch(/Draft for legal review/)
    expect(launchedLegalPublicationReady({ privacyHtml, termsHtml })).toBe(false)

    const blockers = marketingLaunchBlockers({ privacyHtml, termsHtml, enquiryEnabled: false })
    expect(blockers.map((item) => item.id)).toEqual([
      "L01-legal-drafts",
      "L02-canonical-domain",
      "L03-enquiry-intake",
      "U03-cap-and-markets",
      "U05-film-transcript",
    ])
    expect(blockers.every((item) => item.ownerDecision)).toBe(true)
  })

  it("would pass the legal gate only after drafts and the non-operating deletion claim are gone", () => {
    expect(
      launchedLegalPublicationReady({
        privacyHtml: "Approved privacy notice.",
        termsHtml: "Approved website terms.",
      }),
    ).toBe(true)
  })

  it("fail-closes the current notices and agrees with the source-file gate", () => {
    expect(currentLegalNoticesPublicationReady()).toBe(false)
    expect(currentLegalPublicationReadyFromSource()).toBe(false)
  })
})
