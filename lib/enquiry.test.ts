import { describe, expect, it } from "vitest"
import {
  FORMAL_CASE_SERVICES,
  GENERAL_ENQUIRY_PERSISTENCE_KEYS,
  assessmentHref,
  generalEnquiryPersistencePayload,
  getCaseIntakeStepErrors,
  parseFormalCaseService,
  parseServiceParam,
  parseSupportModelParam,
  validateEnquiry,
  type EnquiryInput,
} from "./enquiry"

const validCase = {
  fullName: "Alex Morgan",
  email: "alex@example.com",
  businessName: "Harbour Bakery",
  country: "United Kingdom",
  phone: "+44 7700 900123",
  service: "profile-recovery",
  websiteUrl: "https://harbourbakery.example",
  businessProfileUrl: "https://maps.google.com/?cid=123",
  reviewUrl: "",
  details: "The profile was suspended on Monday after a verification prompt. We have the original notice and have not tried another appeal yet.",
  informationAccurate: true,
  privacyAccepted: true,
  source: "get-help",
  subject: "",
  companyFax: "",
} satisfies EnquiryInput & { companyFax: string }

const validGeneral = {
  fullName: "Jordan Lee",
  email: "jordan@example.com",
  businessName: "Lee & Co",
  service: "review-protection",
  details: "We would like to understand whether a recent review can be assessed.",
  source: "homepage",
}

describe("validateEnquiry", () => {
  it("accepts a complete case intake payload", () => {
    const result = validateEnquiry(validCase)
    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.data.fullName).toBe("Alex Morgan")
      expect(result.data.country).toBe("GB")
      expect(result.data.websiteUrl).toBe("https://harbourbakery.example")
      expect(result.data.source).toBe("get-help")
    }
  })

  it("stores a canonical country code and still accepts UK and country names", () => {
    for (const [country, code] of [["UK", "GB"], ["United Kingdom", "GB"], ["Ireland", "IE"], ["KP", "KP"]] as const) {
      const result = validateEnquiry({ ...validCase, country })
      expect(result.valid).toBe(true)
      if (result.valid) expect(result.data.country).toBe(code)
    }
    const rejected = validateEnquiry({ ...validCase, country: "Atlantis" })
    expect(rejected.valid).toBe(false)
    if (!rejected.valid) expect(rejected.errors?.country).toMatch(/country where your business is located/i)
  })

  it("does not rewrite a contact enquiry country or apply a case country gate", () => {
    const result = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      subject: "general-question",
      details: "Could you explain how you work with clients?",
      source: "contact",
      country: "United Kingdom",
      informationAccurate: false,
      privacyAccepted: false,
    })
    expect(result.valid).toBe(true)
    if (result.valid) expect(result.data.country).toBe("United Kingdom")
  })

  it("accepts a lightweight homepage enquiry", () => {
    const result = validateEnquiry(validGeneral)
    expect(result.valid).toBe(true)
  })

  it("requires core fields", () => {
    const result = validateEnquiry({ ...validCase, fullName: "", details: "" })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors?.fullName).toMatch(/name/i)
      expect(result.errors?.details).toMatch(/happened/i)
    }
  })

  it("validates email addresses", () => {
    const result = validateEnquiry({ ...validCase, email: "not-an-email" })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.errors?.email).toMatch(/email/i)
  })

  it("validates optional URLs when they are provided", () => {
    const invalid = validateEnquiry({ ...validCase, websiteUrl: "javascript:alert(1)" })
    expect(invalid.valid).toBe(false)
    if (!invalid.valid) expect(invalid.errors?.websiteUrl).toMatch(/url/i)

    const missingProtocol = validateEnquiry({ ...validCase, businessProfileUrl: "maps.google.com/profile" })
    expect(missingProtocol.valid).toBe(false)

    const valid = validateEnquiry({ ...validCase, websiteUrl: "https://example.com/about" })
    expect(valid.valid).toBe(true)

    const storedOnly = validateEnquiry({
      ...validCase,
      websiteUrl: "https://192.168.1.20/",
      businessProfileUrl: "https://maps.google.com/?cid=123",
    })
    expect(storedOnly.valid).toBe(true)
  })

  it("rejects unexpected service values", () => {
    const result = validateEnquiry({ ...validCase, service: "guaranteed-removal" })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.errors?.service).toBeTruthy()
  })

  it("rejects a filled honeypot without treating websiteUrl as spam", () => {
    const trapped = validateEnquiry({ ...validCase, companyFax: "https://spam.example" })
    expect(trapped.valid).toBe(false)
    if (!trapped.valid) {
      expect(trapped.error).toBe("Unable to process this enquiry.")
      expect(trapped.errors).toBeUndefined()
    }

    const legitimateWebsite = validateEnquiry({
      ...validCase,
      websiteUrl: "https://legitimate.example",
      companyFax: "",
    })
    expect(legitimateWebsite.valid).toBe(true)
  })

  it("requires the privacy acknowledgement for case intake", () => {
    const result = validateEnquiry({ ...validCase, privacyAccepted: false })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.errors?.privacyAccepted).toMatch(/privacy/i)
  })

  it("requires the accuracy confirmation for case intake", () => {
    const result = validateEnquiry({ ...validCase, informationAccurate: false })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.errors?.informationAccurate).toMatch(/accurate/i)
  })

  it("trims enquiry source before treating it as canonical", () => {
    const result = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      subject: "general-question",
      details: "A short general question about the service.",
      source: "  contact\t",
    })
    expect(result.valid).toBe(true)
    if (result.valid) expect(result.data.source).toBe("contact")
  })

  it("accepts a contact enquiry with a valid subject and no case service", () => {
    const result = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      businessName: "Patel Studio",
      subject: "partnership",
      details: "We are exploring whether a partnership conversation would be appropriate.",
      source: "contact",
    })
    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.data.subject).toBe("partnership")
      expect(result.data.service).toBe("")
      expect(result.data.source).toBe("contact")
    }
  })

  it("still accepts a lightweight contact payload that uses a service field", () => {
    const result = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      service: "general",
      details: "A general question about the service.",
      source: "contact",
    })
    expect(result.valid).toBe(true)
  })

  it("rejects an unexpected contact subject", () => {
    const result = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      subject: "guaranteed-pricing",
      details: "How much does it cost?",
      source: "contact",
    })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.errors?.subject).toMatch(/subject/i)
  })

  it("requires a subject or enquiry type for contact messages", () => {
    const result = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      details: "Hello, I have a question.",
      source: "contact",
    })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors?.subject).toMatch(/subject/i)
      expect(result.errors?.service).toMatch(/enquiry type/i)
    }
  })

  it("does not require case confirmations or a case service for contact", () => {
    const result = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      subject: "general-question",
      details: "Could you explain how you work with clients?",
      source: "contact",
      informationAccurate: false,
      privacyAccepted: false,
    })
    expect(result.valid).toBe(true)
  })

  it("requires country and business name for case intake", () => {
    const result = validateEnquiry({ ...validCase, country: "", businessName: "" })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors?.country).toBeTruthy()
      expect(result.errors?.businessName).toBeTruthy()
    }
  })

  it("ignores a leftover website field so it is no longer a honeypot", () => {
    const result = validateEnquiry({ ...validCase, website: "https://spam.example" })
    expect(result.valid).toBe(true)
  })

  it("rejects non-string field types", () => {
    const result = validateEnquiry({ ...validCase, email: 42 })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.error).toBe("Unable to process this enquiry.")
  })

  it("strips control characters from narrative text without otherwise rewriting it", () => {
    const result = validateEnquiry({
      ...validCase,
      details: "Line one\nLine two\u0007 still readable.",
    })
    expect(result.valid).toBe(true)
    if (result.valid) expect(result.data.details).toBe("Line one\nLine two still readable.")
  })
})

describe("getCaseIntakeStepErrors", () => {
  it("only returns errors for the current step", () => {
    const empty = getCaseIntakeStepErrors(1, { source: "get-help" })
    expect(empty.service).toMatch(/help with/i)
    expect(empty.fullName).toBeUndefined()
    expect(empty.details).toBeUndefined()

    const aboutYou = getCaseIntakeStepErrors(2, {
      service: "profile-recovery",
      source: "get-help",
    })
    expect(aboutYou.fullName).toBeTruthy()
    expect(aboutYou.country).toMatch(/country where your business is located/i)
    expect(aboutYou.service).toBeUndefined()
    expect(aboutYou.details).toBeUndefined()
    expect(aboutYou.informationAccurate).toBeUndefined()

    const issue = getCaseIntakeStepErrors(3, {
      service: "profile-recovery",
      source: "get-help",
      details: validCase.details,
      informationAccurate: false,
      privacyAccepted: false,
    })
    expect(issue).toEqual({})

    const review = getCaseIntakeStepErrors(4, {
      source: "get-help",
      informationAccurate: false,
      privacyAccepted: true,
    })
    expect(review.informationAccurate).toMatch(/accurate/i)
    expect(review.privacyAccepted).toBeUndefined()
    expect(review.country).toBeUndefined()
    expect(review.details).toBeUndefined()
  })
})

describe("parseServiceParam", () => {
  it("maps valid query values and ignores unknown ones", () => {
    expect(parseServiceParam("profile")).toBe("profile-recovery")
    expect(parseServiceParam("review")).toBe("review-protection")
    expect(parseServiceParam("access")).toBe("profile-access")
    expect(parseServiceParam("general")).toBe("general")
    expect(parseServiceParam("profile-recovery")).toBe("profile-recovery")
    expect(parseServiceParam("review-protection")).toBe("review-protection")
    expect(parseServiceParam("profile-access")).toBe("profile-access")
    expect(parseServiceParam("unknown")).toBe("")
    expect(parseServiceParam(undefined)).toBe("")
  })
})

describe("parseFormalCaseService", () => {
  it("keeps inbound Get Help aliases and ignores general", () => {
    expect(parseFormalCaseService("profile-recovery")).toBe("profile-recovery")
    expect(parseFormalCaseService("review")).toBe("review-protection")
    expect(parseFormalCaseService("access")).toBe("profile-access")
    expect(parseFormalCaseService("general")).toBe("")
    expect(parseFormalCaseService("unknown")).toBe("")
  })
})

describe("formal Get Help services", () => {
  it("offers only the three assessment routes on Get Help", () => {
    expect(FORMAL_CASE_SERVICES.map((item) => item.value)).toEqual([
      "profile-recovery",
      "profile-access",
      "review-protection",
    ])
  })

  it("does not treat general as a formal case", () => {
    expect(validateEnquiry({ ...validCase, service: "general" }).valid).toBe(false)
    const result = validateEnquiry({ ...validCase, service: "general" })
    if (!result.valid) expect(result.errors?.service).toBeTruthy()
  })

  it("still accepts homepage general enquiries", () => {
    const result = validateEnquiry({
      fullName: "Jordan Lee",
      email: "jordan@example.com",
      businessName: "Lee & Co",
      service: "general",
      details: "We would like to understand whether a recent review can be assessed.",
      source: "homepage",
    })
    expect(result.valid).toBe(true)
  })
})

describe("support model and assessment links", () => {
  it("parses Guided and Managed from the query string and ignores unknown values", () => {
    expect(parseSupportModelParam("guided")).toBe("guided")
    expect(parseSupportModelParam("managed")).toBe("managed")
    expect(parseSupportModelParam("unsure")).toBe("unsure")
    expect(parseSupportModelParam(["GUIDED"])).toBe("guided")
    expect(parseSupportModelParam("paid")).toBe("")
    expect(parseSupportModelParam(undefined)).toBe("")
  })

  it("preserves service and fulfilment mode on assessment CTAs", () => {
    expect(assessmentHref("profile-recovery")).toBe("/get-help?service=profile-recovery")
    expect(assessmentHref("profile-recovery", "guided")).toBe("/get-help?service=profile-recovery&mode=guided")
    expect(assessmentHref("review", "managed")).toBe("/get-help?service=review&mode=managed")
    expect(assessmentHref("review", "unsure")).toBe("/get-help?service=review")
  })

  it("stores an optional support model on Get Help without requiring it", () => {
    const withModel = validateEnquiry({ ...validCase, supportModel: "managed" })
    expect(withModel.valid).toBe(true)
    if (withModel.valid) expect(withModel.data.supportModel).toBe("managed")
    const without = validateEnquiry(validCase)
    expect(without.valid).toBe(true)
    if (without.valid) expect(without.data.supportModel).toBe("")
  })

  it("omits supportModel from homepage and contact payloads instead of sending an empty value", () => {
    const homepage = validateEnquiry(validGeneral)
    expect(homepage.valid).toBe(true)
    if (homepage.valid) {
      expect(homepage.data).not.toHaveProperty("supportModel")
      expect(JSON.parse(JSON.stringify(homepage.data))).not.toHaveProperty("supportModel")
    }

    const contact = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      subject: "general-question",
      details: "Could you explain how you work with clients?",
      source: "contact",
      supportModel: "managed",
    })
    expect(contact.valid).toBe(true)
    if (contact.valid) {
      expect(contact.data).not.toHaveProperty("supportModel")
      expect(JSON.parse(JSON.stringify(contact.data))).not.toHaveProperty("supportModel")
    }
  })
})

describe("general enquiry persistence payload", () => {
  it("matches the strict database allowlist and never includes supportModel", () => {
    const validated = validateEnquiry({
      ...validGeneral,
      supportModel: "guided",
    })
    expect(validated.valid).toBe(true)
    if (!validated.valid) return

    const payload = generalEnquiryPersistencePayload(validated.data)
    expect(Object.keys(payload).sort()).toEqual([...GENERAL_ENQUIRY_PERSISTENCE_KEYS].sort())
    expect(payload).not.toHaveProperty("supportModel")
    expect(JSON.stringify(payload)).not.toContain("supportModel")
    expect(payload.source).toBe("homepage")
    expect(payload.fullName).toBe("Jordan Lee")
    expect(payload.email).toBe("jordan@example.com")
    expect(payload.service).toBe("review-protection")
  })

  it("builds the same allowlist-only payload for contact", () => {
    const validated = validateEnquiry({
      fullName: "Sam Patel",
      email: "sam@example.com",
      businessName: "Patel & Co",
      subject: "general-question",
      details: "A short general question about the service.",
      source: "contact",
      supportModel: "",
    })
    expect(validated.valid).toBe(true)
    if (!validated.valid) return

    const payload = generalEnquiryPersistencePayload(validated.data)
    expect(payload.source).toBe("contact")
    expect(payload.subject).toBe("general-question")
    expect(Object.prototype.hasOwnProperty.call(payload, "supportModel")).toBe(false)
  })
})
