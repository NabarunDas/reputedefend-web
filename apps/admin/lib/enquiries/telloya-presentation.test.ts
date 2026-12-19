import { describe, expect, it } from "vitest"
import type { EnquiryPayload } from "./model"
import {
  generatedTelloyaDetailsSummary,
  humanCountryLabel,
  humanSpeakingStyle,
  humanVoicePreference,
  isTelloyaEnquiry,
  leftoverTelloyaDetails,
  telloyaEnquiryKindLabel,
} from "./telloya-presentation"

const telloya: EnquiryPayload = {
  fullName: "Alex Owner",
  email: "alex@example.com",
  phone: "+447700900123",
  businessName: "Willowbrook Plumbing",
  country: "GB",
  subject: "",
  service: "",
  details: "Plan tier: growth\n\nConnection preference: managed\n\nVoice preferences:\nVoice: female\nSpeaking style: professional",
  websiteUrl: "",
  businessProfileUrl: "",
  reviewUrl: "",
  source: "telloya",
  product: "telloya",
  planTier: "growth",
  connectionPreference: "managed",
  voicePreference: "female",
  speakingStyle: "professional",
}

describe("Telloya enquiry presentation helpers", () => {
  it("classifies Telloya from source and product, not from a URL", () => {
    expect(isTelloyaEnquiry({ source: "telloya", product: "telloya" })).toBe(true)
    expect(isTelloyaEnquiry({ source: "telloya", product: "complete" })).toBe(true)
    expect(isTelloyaEnquiry({ source: "telloya", product: "" })).toBe(true)
    expect(isTelloyaEnquiry({ source: "homepage", product: "telloya" })).toBe(false)
    expect(isTelloyaEnquiry({ source: "contact", product: undefined })).toBe(false)
    expect(telloyaEnquiryKindLabel(telloya)).toBe("Telloya enquiry")
    expect(telloyaEnquiryKindLabel({ source: "contact", product: undefined, subject: "Google listing" })).toBe("Google listing")
    expect(telloyaEnquiryKindLabel({ source: "phone", product: undefined, subject: "" })).toBe("General enquiry")
  })

  it("shows human-readable voice, style and country values", () => {
    expect(humanVoicePreference("female")).toBe("Female")
    expect(humanSpeakingStyle("professional")).toBe("Professional")
    expect(humanCountryLabel("GB")).toBe("United Kingdom")
    expect(humanCountryLabel("United Kingdom")).toBe("United Kingdom")
  })

  it("hides the generated details summary when structured fields already cover it", () => {
    expect(leftoverTelloyaDetails(telloya.details, telloya)).toBe("")
    expect(leftoverTelloyaDetails("No additional details provided.", telloya)).toBe("")
    expect(leftoverTelloyaDetails(generatedTelloyaDetailsSummary(telloya), telloya)).toBe("")
  })

  it("keeps leftover operator or legacy text that is not represented by structured fields", () => {
    const details = `${generatedTelloyaDetailsSummary(telloya)}\n\nCalled back on 12 December. Customer prefers mornings.`
    expect(leftoverTelloyaDetails(details, telloya)).toBe("Called back on 12 December. Customer prefers mornings.")
    expect(leftoverTelloyaDetails("I need help with my business profile.", {
      ...telloya,
      planTier: undefined,
      connectionPreference: "",
      voicePreference: undefined,
      speakingStyle: undefined,
    })).toBe("I need help with my business profile.")
  })
})
