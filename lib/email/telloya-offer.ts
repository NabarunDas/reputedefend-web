/**
 * Telloya commercial offer email — shared customer-email framework.
 *
 * DB remains authoritative for approval, price snapshot, queueing and immutable
 * stored MIME parts. This module is the layout source used by Admin preview and
 * by App-side queue composition so the preview matches the outgoing snapshot.
 *
 * Logo: approved Connected T lockup email PNG (measured 360×177 asset, 180×88 display)
 * inlined as cid:telloya-logo at send time. Alt/text “Telloya” remains when images
 * are blocked. Do not embed Preview URLs or fetch telloya.com from mail clients.
 */
import {
  brandColors as telloyaColors,
  brandName as telloyaName,
  brandSiteUrl as telloyaSiteUrl,
  brandTagline as telloyaTagline,
  telloyaEmailLogoCid,
  telloyaEmailLogoDisplay,
} from "../../apps/telloya/lib/brand"
import { publicLegalDisclosure } from "../legal"
import {
  customerEmailSecurityNote,
  renderCustomerEmail,
  type CustomerEmailBlock,
  type CustomerEmailBrand,
} from "./customer-message"

export const TELLOYA_OFFER_COMPOSER_CONTRACT_V2 = "TELLOYA_OFFER_COMPOSER_CONTRACT_V2"

export const telloyaOfferComposerContractBody = [
  TELLOYA_OFFER_COMPOSER_CONTRACT_V2,
  "fingerprint=sha256:2f93f390e5429ada0ffc7746ee99ae1c0ab4d44edaeac8687dd8337f8b8d507b",
  "The live Telloya offer email is composed by the server under this approved contract. Do not edit after approval.",
].join("\n")

const enquiryRefPattern = /^TY-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const offerHrefPattern =
  /^https:\/\/[A-Za-z0-9.-]+\/(?:login\/invite\/ready|portal\/onboarding\/offer\/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})$/

const setupSentence =
  "Standard setup is included. One operating location and one receptionist number apply on standard tiers."
const overageSentence =
  "Overage, if offered, needs your authenticated opt-in and a spending cap before any extra charge."
const portalNoLink =
  "Sign in to the Customer Portal to review your offer when it is issued. This is not a payment link."
const draftBanner = "Illustrative draft — not an approved offer; no email sent"
const operatorLine = "Telloya — a ProfileRelaunch company"
const signOffLead = "Kind regards,"
const signOffTeam = "The Telloya team"
const ctaLabel = "Review your offer"
const notPayment = "This link is not a payment link."

export type TelloyaOfferEmailInput = {
  enquiryRef: string
  customerName?: string | null
  planLabel: string
  minutesText: string
  basePrice: string
  guardText: string
  totalPrice: string
  managedNumberText?: string | null
  customNotes?: string | null
  draftEstimate?: boolean
  reviewHref?: string | null
}

export type TelloyaOfferEmail = {
  subject: string
  text: string
  html: string
  composerVersion: 2
  composerContract: typeof TELLOYA_OFFER_COMPOSER_CONTRACT_V2
}

function telloyaBrand(): CustomerEmailBrand {
  const legal = publicLegalDisclosure()
  return {
    name: telloyaName,
    tagline: `${telloyaTagline} — operated by ProfileRelaunch Ltd`,
    siteUrl: telloyaSiteUrl,
    logoUrl: telloyaEmailLogoCid,
    logoWidth: telloyaEmailLogoDisplay.width,
    logoHeight: telloyaEmailLogoDisplay.height,
    referenceLabel: "Enquiry",
    colors: {
      forest: telloyaColors.forest,
      green: telloyaColors.green,
      paper: telloyaColors.paper,
      muted: telloyaColors.muted,
      mist: telloyaColors.mist,
      headerBackground: telloyaColors.forest,
      headerForeground: "#FFFFFF",
    },
    legalLines: [
      "Telloya is operated by ProfileRelaunch Ltd.",
      `${legal.companyNumber} ${legal.placeOfRegistration}`,
      `${legal.registeredOfficeLabel}: ${legal.registeredOfficeInline}`,
    ],
    htmlComment: TELLOYA_OFFER_COMPOSER_CONTRACT_V2,
    headerTone: "dark",
  }
}

export function composeTelloyaOfferEmail(input: TelloyaOfferEmailInput): TelloyaOfferEmail | null {
  if (!enquiryRefPattern.test(input.enquiryRef)) return null
  const planLabel = input.planLabel.trim()
  const minutesText = input.minutesText.trim()
  const basePrice = input.basePrice.trim()
  const guardText = input.guardText.trim()
  const totalPrice = input.totalPrice.trim()
  const managedNumberText = managedNumberDisplay(input.managedNumberText)
  if (![planLabel, minutesText, basePrice, guardText, totalPrice].every(value => value.length > 0 && value.length <= 200)) {
    return null
  }
  if (managedNumberText.length > 200) return null
  const name = input.customerName?.trim() || ""
  if (name.length > 120) return null
  const notes = input.customNotes?.trim() || ""
  if (notes.length > 1500) return null
  const href = input.reviewHref?.trim() || ""
  if (href && !offerHrefPattern.test(href)) return null
  const draft = input.draftEstimate === true
  const greeting = name ? `Hello ${name},` : "Hello,"
  const subject = draft
    ? `[Draft estimate] Your Telloya proposal — ${input.enquiryRef}`
    : `Your Telloya proposal — ${input.enquiryRef}`

  const blocks: CustomerEmailBlock[] = []
  if (draft) blocks.push({ type: "paragraph", text: draftBanner })
  blocks.push({ type: "paragraph", text: operatorLine })
  blocks.push({ type: "paragraph", text: greeting })
  blocks.push({
    type: "summary",
    title: "Your offer summary",
    rows: [
      { label: "Plan", value: planLabel },
      { label: "Included minutes", value: minutesText },
      { label: "Monthly Telloya amount", value: basePrice },
      { label: "Relaunch Guard", value: guardText },
      ...(managedNumberText ? [{ label: "Managed Business Number", value: managedNumberText }] : []),
      { label: "Recurring monthly total", value: totalPrice, emphasize: true },
    ],
  })
  if (notes) blocks.push({ type: "paragraph", text: `Custom details: ${notes}` })
  blocks.push({ type: "paragraph", text: setupSentence })
  blocks.push({ type: "paragraph", text: overageSentence })
  blocks.push({
    type: "list",
    title: "Next steps",
    items: [
      "Review your offer in the Customer Portal.",
      "Request changes, or accept the versioned service agreement and recurring consent.",
      "Continue to secure payment when that step is available.",
    ],
  })
  if (href) {
    blocks.push({ type: "button", label: ctaLabel, url: href })
    blocks.push({ type: "paragraph", text: notPayment })
  } else {
    blocks.push({ type: "paragraph", text: portalNoLink })
  }
  blocks.push({ type: "paragraph", text: signOffLead })
  blocks.push({ type: "paragraph", text: signOffTeam })

  const rendered = renderCustomerEmail({
    title: draft ? "Draft Telloya proposal" : "Your Telloya proposal",
    caseRef: input.enquiryRef,
    blocks,
    brand: telloyaBrand(),
  })
  if (!rendered) return null
  if (!rendered.html.includes(`<!-- ${TELLOYA_OFFER_COMPOSER_CONTRACT_V2} -->`)) return null
  if (rendered.text.includes(TELLOYA_OFFER_COMPOSER_CONTRACT_V2)) return null
  if (!rendered.text.includes(customerEmailSecurityNote)) return null
  if (!rendered.html.includes(customerEmailSecurityNote)) return null
  if (!rendered.html.includes("Your offer summary")) return null
  if (!rendered.html.includes(totalPrice)) return null
  if (href && (rendered.html.match(/<a /g) ?? []).length !== 2) return null // CTA + telloya.com footer
  if (href && !rendered.html.includes(`href="${href}"`)) return null
  return {
    subject,
    text: rendered.text,
    html: rendered.html,
    composerVersion: 2,
    composerContract: TELLOYA_OFFER_COMPOSER_CONTRACT_V2,
  }
}

const MANAGED_NUMBER_PREFIX = "Managed Business Number included at "

function managedNumberDisplay(value?: string | null): string {
  const trimmed = value?.trim() || ""
  if (!trimmed) return ""
  return trimmed.startsWith(MANAGED_NUMBER_PREFIX)
    ? `Included at ${trimmed.slice(MANAGED_NUMBER_PREFIX.length)}`
    : trimmed
}

/** Branded From display for the verified support mailbox. Stored sender stays the mailbox only. */
export function telloyaOfferFromDisplay(senderAddress: string): string {
  if (senderAddress !== "support@profilerelaunch.com") return senderAddress
  return `Telloya <${senderAddress}>`
}
