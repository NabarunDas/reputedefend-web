/**
 * Telloya captured-enquiry email. Templates stay DRAFT until separate approval.
 * This composer is the layout source for visual samples and for a later
 * approved queue path. It does not send mail.
 */
import {
  brandColors as telloyaColors,
  brandName as telloyaName,
  brandSiteUrl as telloyaSiteUrl,
  brandTagline as telloyaTagline,
  telloyaEmailLogoDisplay,
  telloyaEmailLogoUrl,
} from "../../apps/telloya/lib/brand"
import { publicLegalDisclosure } from "../legal"
import { renderCustomerEmail, type CustomerEmailBrand } from "./customer-message"

export const TELLOYA_ENQUIRY_COMPOSER_CONTRACT_V1 = "TELLOYA_ENQUIRY_COMPOSER_CONTRACT_V1"

export const telloyaEnquiryHrefPattern =
  /^https:\/\/[A-Za-z0-9.-]+\/portal\/telloya\/enquiries\/te-[0-9a-f]{64}$/

export type TelloyaEnquiryEmailInput = {
  businessName: string
  locationName: string | null
  callTimeLabel: string
  callerName: string | null
  callbackNumber: string | null
  serviceRequested: string | null
  jobLocation: string | null
  callbackWindow: string | null
  summary: string
  followUpRequested: boolean | null
  incomplete: boolean
  enquiryHref: string
  additionalAnswers?: { label: string; value: string }[]
}

export type TelloyaEnquiryEmail = {
  subject: string
  text: string
  html: string
}

function telloyaBrand(): CustomerEmailBrand {
  const legal = publicLegalDisclosure()
  return {
    name: telloyaName,
    tagline: `${telloyaTagline} — operated by ProfileRelaunch Ltd`,
    siteUrl: telloyaSiteUrl,
    logoUrl: telloyaEmailLogoUrl,
    logoWidth: telloyaEmailLogoDisplay.width,
    logoHeight: telloyaEmailLogoDisplay.height,
    colors: {
      forest: telloyaColors.forest,
      green: telloyaColors.green,
      paper: telloyaColors.paper,
      muted: telloyaColors.muted,
      mist: telloyaColors.mist,
      headerBackground: telloyaColors.forest,
      headerForeground: "#FFFFFF",
    },
    headerTone: "dark",
    legalLines: [
      "Telloya is operated by ProfileRelaunch Ltd.",
      `${legal.companyNumber} ${legal.placeOfRegistration}`,
    ],
  }
}

export function composeTelloyaEnquiryEmail(input: TelloyaEnquiryEmailInput): TelloyaEnquiryEmail | null {
  if (!telloyaEnquiryHrefPattern.test(input.enquiryHref)) return null
  const subject = `New Telloya enquiry — ${input.businessName}`
  const follow = input.followUpRequested === true
    ? "Follow-up requested."
    : input.followUpRequested === false
      ? "No follow-up requested."
      : "Follow-up not stated."
  const completeness = input.incomplete
    ? "Some details were incomplete."
    : "Details were captured."
  const location = input.locationName ? ` (${input.locationName})` : ""
  const rendered = renderCustomerEmail({
    title: subject,
    brand: telloyaBrand(),
    blocks: [
      {
        type: "paragraph",
        text: `A telephone enquiry was captured for ${input.businessName}${location}.`,
      },
      {
        type: "summary",
        title: "Enquiry",
        rows: [
          { label: "Call time", value: input.callTimeLabel },
          { label: "Caller", value: input.callerName ?? "Not captured" },
          { label: "Callback number", value: input.callbackNumber ?? "Not captured" },
          { label: "Reason for calling", value: input.serviceRequested ?? "Not captured" },
          { label: "Location", value: input.jobLocation ?? "Not captured" },
          { label: "Callback preference", value: input.callbackWindow ?? "Not captured" },
          { label: "Summary", value: input.summary },
          { label: "Follow-up", value: follow },
          { label: "Capture", value: completeness },
          ...(input.additionalAnswers ?? []).map(answer => ({
            label: answer.label,
            value: answer.value,
          })),
        ],
      },
      {
        type: "paragraph",
        text: "This message does not mean an appointment was booked. A transcript and recording are not included.",
      },
      { type: "button", label: "Open enquiry", url: input.enquiryHref },
    ],
  })
  if (!rendered) return null
  return { subject, text: rendered.text, html: rendered.html }
}
