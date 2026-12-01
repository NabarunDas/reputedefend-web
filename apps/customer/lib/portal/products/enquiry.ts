import { brandSiteUrl } from "../../../../../lib/brand"
import { legalIdentity } from "../../../../../lib/legal"
import { marketingOrigin } from "@/lib/brand"

/** Existing ProfileRelaunch assessment form. Not a checkout. */
export const profileRelaunchEnquiryHref = `${brandSiteUrl}/get-help`

/**
 * Telloya's online enquiry form is not live: the current route answers 503.
 * This is the published contact address, not a new enquiry pipeline.
 */
export const telloyaContactHref = legalIdentity.contactEmail
  ? `mailto:${legalIdentity.contactEmail}`
  : null

export const telloyaLearnMoreHref = "https://telloya.com"

export const requestAccessAction = {
  recovery: { label: "Start an assessment", href: profileRelaunchEnquiryHref, kind: "enquire" as const },
  guard: { label: "Enquire about Relaunch Guard", href: profileRelaunchEnquiryHref, kind: "enquire" as const },
  telloya: telloyaContactHref
    ? { label: "Email us about Telloya", href: telloyaContactHref, kind: "enquire" as const }
    : null,
} as const

/** Benefit-led discovery CTAs. Destinations stay on approved public surfaces. */
export const discoverAction = {
  recovery: { label: "Learn more", href: marketingOrigin, kind: "discover" as const },
  guard: { label: "Learn more", href: marketingOrigin, kind: "discover" as const },
  telloya: { label: "Learn more", href: telloyaLearnMoreHref, kind: "discover" as const },
} as const
