/**
 * Canonical Telloya customer-email brand. Every customer-facing Telloya
 * composer should use this object. Header is forest (#10261F); primary
 * action buttons use green (#0A6E3C) from the shared palette. The approved
 * Connected T lockup is inlined as cid:telloya-logo. The sending mailbox
 * stays support@profilerelaunch.com until a verified Telloya domain exists.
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
import type { CustomerEmailBrand } from "./customer-message"

export const TELLOYA_SENDING_MAILBOX = "support@profilerelaunch.com"
export const TELLOYA_SENDER_DISPLAY_NAME = "Telloya"
export const TELLOYA_SUPPORT_SENDER_DISPLAY_NAME = "Telloya Support"
export const TELLOYA_HEADER_FOREST = telloyaColors.forest
export const TELLOYA_CTA_GREEN = telloyaColors.green

export type TelloyaCustomerEmailBrandOptions = {
  referenceLabel?: string
  htmlComment?: string | null
  extraLegalLines?: string[]
}

export function telloyaCustomerEmailBrand(
  options: TelloyaCustomerEmailBrandOptions = {},
): CustomerEmailBrand {
  const legal = publicLegalDisclosure()
  return {
    name: telloyaName,
    tagline: `${telloyaTagline} — operated by ProfileRelaunch Ltd`,
    siteUrl: telloyaSiteUrl,
    logoUrl: telloyaEmailLogoCid,
    logoWidth: telloyaEmailLogoDisplay.width,
    logoHeight: telloyaEmailLogoDisplay.height,
    referenceLabel: options.referenceLabel,
    colors: {
      forest: telloyaColors.forest,
      green: telloyaColors.green,
      paper: telloyaColors.paper,
      muted: telloyaColors.muted,
      mist: telloyaColors.mist,
      headerBackground: TELLOYA_HEADER_FOREST,
      headerForeground: "#FFFFFF",
    },
    headerTone: "dark",
    legalLines: [
      "Telloya is operated by ProfileRelaunch Ltd.",
      `${legal.companyNumber} ${legal.placeOfRegistration}`,
      `${legal.registeredOfficeLabel}: ${legal.registeredOfficeInline}`,
      ...(options.extraLegalLines ?? []),
    ],
    htmlComment: options.htmlComment ?? null,
  }
}

export function telloyaMailbox(senderAddress: string | null | undefined): string {
  const raw = (senderAddress ?? "").trim()
  const angled = /<([^>]+)>/.exec(raw)
  return (angled ? angled[1] : raw).trim().toLowerCase()
}

/** Branded From display for automated Telloya customer mail. Stored sender stays the mailbox. */
export function telloyaFromDisplay(senderAddress: string | null | undefined): string {
  const mailbox = telloyaMailbox(senderAddress)
  if (!mailbox) return (senderAddress ?? "").trim()
  if (mailbox !== TELLOYA_SENDING_MAILBOX) return (senderAddress ?? "").trim()
  return `${TELLOYA_SENDER_DISPLAY_NAME} <${TELLOYA_SENDING_MAILBOX}>`
}

/** Human support correspondence. Automated Telloya mail must not use this. */
export function telloyaSupportFromDisplay(senderAddress: string | null | undefined): string {
  const mailbox = telloyaMailbox(senderAddress)
  if (!mailbox) return (senderAddress ?? "").trim()
  if (mailbox !== TELLOYA_SENDING_MAILBOX) return (senderAddress ?? "").trim()
  return `${TELLOYA_SUPPORT_SENDER_DISPLAY_NAME} <${TELLOYA_SENDING_MAILBOX}>`
}

const TELLOYA_SETUP_TEMPLATES = new Set([
  "SETUP_RECEPTIONIST_REVIEW",
  "SETUP_ASSISTANCE_ACKNOWLEDGEMENT",
  "SETUP_CONSULTATION_ARRANGED",
  "SETUP_CONSULTATION_RESCHEDULED",
  "SETUP_CONSULTATION_CANCELLED",
  "SETUP_PREFERENCES_READY",
  "SETUP_PREFERENCES_CONFIRMED",
])

export function isTelloyaCustomerTemplate(templateKey: string | null | undefined): boolean {
  if (!templateKey) return false
  return templateKey.startsWith("TELLOYA_") || TELLOYA_SETUP_TEMPLATES.has(templateKey)
}
