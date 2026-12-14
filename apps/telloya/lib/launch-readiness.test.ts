import { describe, expect, it } from "vitest"
import {
  DELETION_NOT_OPERATING_MARKER,
  LEGAL_DRAFT_MARKER,
  PROCESSOR_TRANSFER_UNVERIFIED_MARKER,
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
  it("keeps unresolved publication blockers and treats them as a launched-release failure", () => {
    const privacyHtml = flatten(privacyNotice.sections)
    const termsHtml = flatten(websiteTerms.sections)
    expect(privacyHtml).not.toContain(LEGAL_DRAFT_MARKER)
    expect(termsHtml).not.toContain(LEGAL_DRAFT_MARKER)
    expect(legalReviewBanner).not.toMatch(/Draft for legal review/)
    expect(privacyHtml).toContain(DELETION_NOT_OPERATING_MARKER)
    expect(privacyHtml).toContain(PROCESSOR_TRANSFER_UNVERIFIED_MARKER)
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
    expect(blockers[0]?.summary).toMatch(/not solicitor certification/)
  })

  it("would pass the legal gate only after deletion, processor/transfer and draft blockers are gone", () => {
    expect(
      launchedLegalPublicationReady({
        privacyHtml: "Approved privacy notice.",
        termsHtml: "Approved website terms.",
      }),
    ).toBe(true)
    expect(
      launchedLegalPublicationReady({
        privacyHtml: `Approved privacy notice. ${DELETION_NOT_OPERATING_MARKER}`,
        termsHtml: "Approved website terms.",
      }),
    ).toBe(false)
    expect(
      launchedLegalPublicationReady({
        privacyHtml: `Approved privacy notice. ${PROCESSOR_TRANSFER_UNVERIFIED_MARKER}`,
        termsHtml: "Approved website terms.",
      }),
    ).toBe(false)
    expect(
      launchedLegalPublicationReady({
        privacyHtml: `Approved privacy notice. ${LEGAL_DRAFT_MARKER}`,
        termsHtml: "Approved website terms.",
      }),
    ).toBe(false)
  })

  it("fail-closes the current notices and agrees with the source-file gate", () => {
    expect(currentLegalNoticesPublicationReady()).toBe(false)
    expect(currentLegalPublicationReadyFromSource()).toBe(false)
  })
})
