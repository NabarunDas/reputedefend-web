/**
 * Advisory links from the customer portal to the public Telloya Call Forwarding Help Centre.
 * Destinations are a closed set of published slugs. Unknown carriers open the directory.
 */

import { getProviderGuide } from "../../../../telloya/lib/call-forwarding/catalogue"

export const PRODUCTION_TELLOYA_MARKETING_ORIGIN = "https://telloya.com"
export const DEV_TELLOYA_MARKETING_ORIGIN = "https://telloya-marketing-git-develop-clientcove.vercel.app"
export const LOCAL_TELLOYA_MARKETING_ORIGIN = "http://localhost:3003"

export const CALL_FORWARDING_DIRECTORY_PATH = "/call-forwarding"

export const PUBLISHED_FORWARDING_GUIDE_SLUGS = [
  "ee",
  "o2",
  "vodafone",
  "three",
  "giffgaff",
  "smarty",
  "tesco-mobile",
  "sky-mobile",
  "id-mobile",
  "voxi",
  "talkmobile",
  "asda-mobile",
  "lebara",
  "lyca-mobile",
  "utility-warehouse",
  "bt-digital-voice",
  "bt-business",
  "virgin-media",
  "eight-x-eight",
  "gamma",
  "3cx",
  "iphone",
  "android",
  "orange",
  "t-mobile",
  "virgin-mobile",
] as const

export type PublishedForwardingGuideSlug = (typeof PUBLISHED_FORWARDING_GUIDE_SLUGS)[number]

const GUIDE_LABELS: Record<PublishedForwardingGuideSlug, string> = {
  ee: "EE",
  o2: "O2",
  vodafone: "Vodafone",
  three: "Three",
  giffgaff: "giffgaff",
  smarty: "SMARTY",
  "tesco-mobile": "Tesco Mobile",
  "sky-mobile": "Sky Mobile",
  "id-mobile": "iD Mobile",
  voxi: "VOXI",
  talkmobile: "Talkmobile",
  "asda-mobile": "Asda Mobile",
  lebara: "Lebara",
  "lyca-mobile": "Lyca Mobile",
  "utility-warehouse": "Utility Warehouse",
  "bt-digital-voice": "BT Digital Voice",
  "bt-business": "BT Business",
  "virgin-media": "Virgin Media",
  "eight-x-eight": "8x8",
  gamma: "Gamma",
  "3cx": "3CX",
  iphone: "iPhone",
  android: "Android",
  orange: "Orange UK",
  "t-mobile": "T-Mobile UK",
  "virgin-mobile": "Virgin Mobile",
}

const CARRIER_ALIASES: Record<string, PublishedForwardingGuideSlug> = {
  ee: "ee",
  "ee uk": "ee",
  "everything everywhere": "ee",
  o2: "o2",
  "o 2": "o2",
  telefonica: "o2",
  vodafone: "vodafone",
  "vodafone uk": "vodafone",
  vf: "vodafone",
  three: "three",
  "3": "three",
  "3 uk": "three",
  "three uk": "three",
  giffgaff: "giffgaff",
  "giff gaff": "giffgaff",
  smarty: "smarty",
  tesco: "tesco-mobile",
  "tesco mobile": "tesco-mobile",
  sky: "sky-mobile",
  "sky mobile": "sky-mobile",
  "id mobile": "id-mobile",
  idmobile: "id-mobile",
  voxi: "voxi",
  talkmobile: "talkmobile",
  "talk mobile": "talkmobile",
  asda: "asda-mobile",
  "asda mobile": "asda-mobile",
  lebara: "lebara",
  "lebara uk": "lebara",
  lyca: "lyca-mobile",
  "lyca mobile": "lyca-mobile",
  lycamobile: "lyca-mobile",
  "utility warehouse": "utility-warehouse",
  uw: "utility-warehouse",
  "bt digital voice": "bt-digital-voice",
  "bt home": "bt-digital-voice",
  "bt home phone": "bt-digital-voice",
  "bt business": "bt-business",
  "virgin media": "virgin-media",
  "8x8": "eight-x-eight",
  "eight x eight": "eight-x-eight",
  gamma: "gamma",
  horizon: "gamma",
  "3cx": "3cx",
  iphone: "iphone",
  apple: "iphone",
  android: "android",
  samsung: "android",
  "google pixel": "android",
  orange: "orange",
  "orange uk": "orange",
  "t mobile": "t-mobile",
  "t-mobile": "t-mobile",
  "t mobile uk": "t-mobile",
  "virgin mobile": "virgin-mobile",
}

export type CallForwardingGuideLink = {
  href: string
  slug: PublishedForwardingGuideSlug | null
  providerLabel: string
  linkLabel: string
}

function trimEnv(value: string | undefined) {
  return value?.trim() ?? ""
}

/** Closed-set marketing origins. Preview develop uses the approved Telloya marketing DEV host. */
export function telloyaMarketingOrigin(): string {
  const vercel = trimEnv(process.env.VERCEL_ENV)
  const gitRef = trimEnv(process.env.VERCEL_GIT_COMMIT_REF)
  if (vercel === "preview" && gitRef === "develop") return DEV_TELLOYA_MARKETING_ORIGIN
  if (vercel === "" && trimEnv(process.env.NODE_ENV) !== "production") return LOCAL_TELLOYA_MARKETING_ORIGIN
  return PRODUCTION_TELLOYA_MARKETING_ORIGIN
}

export function normalizeCarrierName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function mapCarrierNameToGuideSlug(carrierName: string | null | undefined): PublishedForwardingGuideSlug | null {
  if (!carrierName) return null
  const normalized = normalizeCarrierName(carrierName)
  if (!normalized) return null
  if (Object.hasOwn(CARRIER_ALIASES, normalized)) return CARRIER_ALIASES[normalized]
  if ((PUBLISHED_FORWARDING_GUIDE_SLUGS as readonly string[]).includes(normalized)) {
    return normalized as PublishedForwardingGuideSlug
  }
  return null
}

export function resolveCallForwardingGuide(
  carrierName: string | null | undefined,
): CallForwardingGuideLink {
  const origin = telloyaMarketingOrigin()
  const slug = mapCarrierNameToGuideSlug(carrierName)
  if (!slug) {
    return {
      href: `${origin}${CALL_FORWARDING_DIRECTORY_PATH}`,
      slug: null,
      providerLabel: "your telephone provider",
      linkLabel: "Open the Call Forwarding Help Centre",
    }
  }
  const providerLabel = GUIDE_LABELS[slug]
  return {
    href: `${origin}${CALL_FORWARDING_DIRECTORY_PATH}/${slug}`,
    slug,
    providerLabel,
    linkLabel: `Open the ${providerLabel} guide`,
  }
}

export type CarrierStanding = "confirmed" | "unknown" | "unverified" | "unsupported" | "handset"

export type ProviderConnectionAssistance = {
  unsupported: boolean
  standing: CarrierStanding
  needsAssistance: boolean
  serviceType: string | null
  suggestedLineType: "landline" | "mobile" | "voip" | null
  guide: CallForwardingGuideLink
  message: string
}

/** A handset guide, an unknown name, or an unverified or unsupported provider is not a confirmed telephone provider. */
export function providerConnectionAssistance(carrierName: string | null | undefined): ProviderConnectionAssistance {
  const guide = resolveCallForwardingGuide(carrierName)
  const published = guide.slug ? getProviderGuide(guide.slug) : undefined
  const standing: CarrierStanding = !published
    ? "unknown"
    : published.category === "device"
      ? "handset"
      : published.compatibility === "unsupported"
        ? "unsupported"
        : published.compatibility === "unverified"
          ? "unverified"
          : "confirmed"
  const name = published?.name ?? "This provider"
  const message = standing === "unsupported"
    ? `${name} is not suitable for standard call forwarding. Telloya can help you look at another connection. This page does not offer managed telephony.`
    : standing === "unverified"
      ? `${name} is not verified for standard call forwarding. Confirm the plan with the provider before preparing a connection. This page does not offer managed telephony.`
      : standing === "handset"
        ? `${name} is a handset guide, not the telephone provider. Record the customer's telephone provider. This page does not treat the handset as a business telephone system.`
        : standing === "unknown"
          ? carrierName?.trim()
            ? "This name is not a published telephone provider. Confirm the provider before preparing forwarding. This page does not offer managed telephony."
            : "The telephone provider is not recorded. Confirm the customer's provider before preparing forwarding. This page does not offer managed telephony."
          : ""
  const suggestedLineType = standing === "confirmed"
    ? published?.category === "mobile"
      ? "mobile"
      : published?.category === "landline"
        ? "landline"
        : published?.category === "business"
          ? "voip"
          : null
    : null
  return {
    unsupported: standing === "unsupported",
    standing,
    needsAssistance: standing !== "confirmed",
    serviceType: standing === "confirmed" ? published?.serviceType ?? null : null,
    suggestedLineType,
    guide,
    message,
  }
}
