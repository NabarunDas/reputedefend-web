/**
 * Canonical ProfileRelaunch customer-email brand. Recovery transactional
 * composers use this object. Header is forest; primary buttons use green.
 * The sending mailbox is unchanged; only the From display name is branded.
 */
import {
  brandAssets,
  brandColors,
  brandName,
  brandSiteUrl,
  brandTagline,
  logoSize,
} from "../brand"
import { publicLegalDisclosure } from "../legal"
import type { CustomerEmailBrand } from "./customer-message"

export const PROFILERELAUNCH_SENDER_DISPLAY_NAME = "ProfileRelaunch"
export const PROFILERELAUNCH_HEADER_FOREST = brandColors.forest
export const PROFILERELAUNCH_CTA_GREEN = brandColors.green

const EMAIL_LOGO_WIDTH = 180
const EMAIL_LOGO_HEIGHT = Math.round((EMAIL_LOGO_WIDTH * logoSize.height) / logoSize.width)

export const profilerelaunchEmailLogoUrl = `${brandSiteUrl}${brandAssets.horizontal.light}`

export const PROFILERELAUNCH_ISOLATED_EMAIL_NOTICE =
  "DEV isolated test email. This is not a production customer communication and is not production terms."

export type ProfileRelaunchCustomerEmailBrandOptions = {
  referenceLabel?: string
  htmlComment?: string | null
  extraLegalLines?: string[]
  isolatedNotice?: string | null
}

export function profilerelaunchCustomerEmailBrand(
  options: ProfileRelaunchCustomerEmailBrandOptions = {},
): CustomerEmailBrand {
  const legal = publicLegalDisclosure()
  return {
    name: brandName,
    tagline: brandTagline,
    siteUrl: brandSiteUrl,
    logoUrl: profilerelaunchEmailLogoUrl,
    logoWidth: EMAIL_LOGO_WIDTH,
    logoHeight: EMAIL_LOGO_HEIGHT,
    referenceLabel: options.referenceLabel ?? "Case reference",
    colors: {
      forest: brandColors.forest,
      green: brandColors.green,
      paper: brandColors.paper,
      muted: brandColors.muted,
      mist: brandColors.mist,
      headerBackground: PROFILERELAUNCH_HEADER_FOREST,
      headerForeground: "#FFFFFF",
    },
    headerTone: "dark",
    legalLines: [
      legal.tradingStatement,
      `${legal.companyNumber} ${legal.placeOfRegistration}`,
      `${legal.registeredOfficeLabel}: ${legal.registeredOfficeInline}`,
      ...(options.extraLegalLines ?? []),
    ],
    htmlComment: options.htmlComment ?? null,
    isolatedNotice: options.isolatedNotice ?? null,
  }
}

export function profilerelaunchMailbox(senderAddress: string | null | undefined): string {
  const raw = (senderAddress ?? "").trim()
  const angled = /<([^>]+)>/.exec(raw)
  return (angled ? angled[1] : raw).trim().toLowerCase()
}

/** Branded From display. The stored mailbox and sending domain stay unchanged. */
export function profilerelaunchFromDisplay(senderAddress: string | null | undefined): string {
  const mailbox = profilerelaunchMailbox(senderAddress)
  if (!mailbox) return (senderAddress ?? "").trim()
  return `${PROFILERELAUNCH_SENDER_DISPLAY_NAME} <${mailbox}>`
}

export function customerEmailGreeting(name?: string | null): string {
  const trimmed = name?.trim() ?? ""
  if (
    trimmed.length >= 2
    && trimmed.length <= 80
    && !/[\r\n<>@]/.test(trimmed)
  ) {
    return `Hello ${trimmed},`
  }
  return "Hello,"
}
