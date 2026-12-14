/**
 * Marketing launch diagnostics for Issue #605.
 *
 * These helpers detect remaining publication blockers. They do not approve
 * legal notices, bind DNS, enable enquiry intake, or change production.
 * Owner acceptance of marketing-site notices is not solicitor certification.
 */

import { legalReviewBanner, privacyNotice, websiteTerms } from "./legal-notices"
import {
  DELETION_NOT_OPERATING_MARKER,
  LEGAL_DRAFT_MARKER,
  PROCESSOR_TRANSFER_UNVERIFIED_MARKER,
  currentLegalPublicationReadyFromSource,
  launchedLegalPublicationReadyFromText,
} from "./legal-publication-gate.mjs"

export {
  DELETION_NOT_OPERATING_MARKER,
  LEGAL_DRAFT_MARKER,
  PROCESSOR_TRANSFER_UNVERIFIED_MARKER,
  currentLegalPublicationReadyFromSource,
  launchedLegalPublicationReadyFromText,
}

export type MarketingLaunchBlocker = {
  id: string
  audit: "L01" | "L02" | "L03" | "U03" | "U05"
  summary: string
  ownerDecision: true
}

export function detectLegalDraftMarkers(html: string) {
  return {
    draftForLegalReview: html.includes(LEGAL_DRAFT_MARKER),
    deletionNotOperating: html.includes(DELETION_NOT_OPERATING_MARKER),
    processorTransferUnverified: html.includes(PROCESSOR_TRANSFER_UNVERIFIED_MARKER),
  }
}

export function marketingLaunchBlockers(pages: {
  privacyHtml: string
  termsHtml: string
  enquiryEnabled?: boolean
}): MarketingLaunchBlocker[] {
  const blockers: MarketingLaunchBlocker[] = []
  const combined = `${pages.privacyHtml}\n${pages.termsHtml}`
  const markers = detectLegalDraftMarkers(combined)

  if (markers.draftForLegalReview || markers.deletionNotOperating || markers.processorTransferUnverified) {
    blockers.push({
      id: "L01-legal-drafts",
      audit: "L01",
      summary:
        "Public indexing stays closed. Automatic 90-day deletion is not operating. This repository does not certify signed processor contracts or a completed international-transfer assessment. Paid-service terms are not published. Owner acceptance of these notices is not solicitor certification.",
      ownerDecision: true,
    })
  }

  blockers.push({
    id: "L02-canonical-domain",
    audit: "L02",
    summary:
      "Binding telloya.com and www, HTTPS, the production portal URL, and search indexing remain owner infrastructure tasks. This repository only prepares the code and checklist.",
    ownerDecision: true,
  })

  if (pages.enquiryEnabled !== true) {
    blockers.push({
      id: "L03-enquiry-intake",
      audit: "L03",
      summary:
        "Public enquiry submission stays disabled until the owner approves real DEV/production delivery tests. Form validation is not proof of delivery.",
      ownerDecision: true,
    })
  }

  blockers.push({
    id: "U03-cap-and-markets",
    audit: "U03",
    summary:
      "What happens when included minutes or an overage cap are exhausted, when usage notices are sent, and which countries/carriers are supported, are not confirmed in code. Marketing must not invent those rules.",
    ownerDecision: true,
  })

  blockers.push({
    id: "U05-film-transcript",
    audit: "U05",
    summary:
      "A verified word-for-word transcript of the approved film is not in this repository. On-picture captions remain the current accessible alternative.",
    ownerDecision: true,
  })

  return blockers
}

/** Fail-closed gate for a genuine launched release. Unresolved publication blockers make this return false. */
export function launchedLegalPublicationReady(pages: { privacyHtml: string; termsHtml: string }) {
  return launchedLegalPublicationReadyFromText(`${pages.privacyHtml}\n${pages.termsHtml}`)
}

/** Runtime gate from the published notice modules. Independent of an opt-in env flag. */
export function currentLegalNoticesPublicationReady() {
  return launchedLegalPublicationReady({
    privacyHtml: `${legalReviewBanner}\n${JSON.stringify(privacyNotice)}`,
    termsHtml: `${legalReviewBanner}\n${JSON.stringify(websiteTerms)}`,
  })
}
