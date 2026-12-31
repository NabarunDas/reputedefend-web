import { describe, expect, it } from "vitest"
import { telloyaEmailLogoCid } from "./brand"
import {
  telloyaCustomerAcknowledgementHtml,
  telloyaCustomerAcknowledgementSubject,
  telloyaCustomerAcknowledgementText,
  telloyaCustomerFromAddress,
  telloyaCustomerGreeting,
  telloyaGreetingName,
  telloyaInternalNotificationHtml,
  telloyaInternalNotificationText,
} from "./telloya-enquiry-email"

const reference = "TY-26-PU72QR"

function referenceCount(value: string) {
  return value.match(new RegExp(reference, "g")) ?? []
}

describe("Telloya customer acknowledgement", () => {
  it("keeps a personalised demo short, with the reference once and the appointment boundary", () => {
    const text = telloyaCustomerAcknowledgementText(reference, "personalised-demo")
    const html = telloyaCustomerAcknowledgementHtml(reference, "personalised-demo")
    const subject = telloyaCustomerAcknowledgementSubject(reference, "personalised-demo")

    expect(subject).toBe(`Thanks for requesting your Telloya demo — ${reference}`)
    expect(text).toContain("Let's bring your AI receptionist to life")
    expect(text).toContain("Thank you for your interest in Telloya!")
    expect(text).toContain("personalised demonstration")
    expect(text).not.toContain("What happens next?")
    expect(text).toContain("We'll review your requirements and get in touch to arrange your personalised demonstration, tailored to your business.")
    expect(text).toContain("There's no commitment at this stage. We'll agree a suitable time with you first; no appointment has been booked yet.")
    expect(text).not.toContain("Your appointment will be agreed with you separately.")
    expect(text).not.toContain("Requesting a demonstration does not confirm an appointment.")
    expect(text).toContain("Hello,")
    expect(text).toContain("Warm regards,")
    expect(text).toContain("The Telloya team")
    expect(text).toContain(`Your reference: ${reference}`)
    expect(referenceCount(text)).toEqual([reference])
    expect(text).toContain("Telloya")
    expect(text).toContain("https://telloya.com")
    expect(html).toContain("AI Receptionist — operated by ProfileRelaunch Ltd")
    expect(text).not.toContain("AI receptionist service designed")
    expect(text).not.toContain("does not, by itself, create a client relationship")
    expect(text).not.toContain("has been delivered")

    expect(html).toContain("<h1")
    expect(html).toContain("Let&#39;s bring your AI receptionist to life")
    expect(html).not.toContain("What happens next?")
    expect(html).toContain("no appointment has been booked yet.")
    expect(html).toContain("Hello,")
    expect(html).toContain("Warm regards,")
    expect(html).toContain("The Telloya team")
    expect(html).toContain(telloyaEmailLogoCid)
    expect(html).toContain('alt="Telloya"')
    expect(html).toContain('width="180"')
    expect(html).toContain('height="88"')
    expect(html).toContain('bgcolor="#10261F"')
    expect(html).toMatch(/bgcolor="#10261F"[^>]*>\s*<img[^>]+alt="Telloya"[^>]*>\s*<\/td>/)
    expect(html).not.toContain("telloya.com/brand/")
    expect(html).toContain(`Your reference: ${reference}`)
    expect(html).toContain("telloya.com")
    expect(html).toContain("email-container")
    expect(html).toContain("max-width:620px")
    expect(referenceCount(html)).toEqual([reference])
    expect(html).not.toContain("AI receptionist service designed")
  })

  it("uses the concise general enquiry acknowledgement", () => {
    const text = telloyaCustomerAcknowledgementText(reference)
    const html = telloyaCustomerAcknowledgementHtml(reference)
    const subject = telloyaCustomerAcknowledgementSubject(reference)

    expect(subject).toBe(`Thanks for getting in touch with Telloya — ${reference}`)
    expect(text).toContain("Great to hear from you")
    expect(text).toContain("Thank you for your interest in Telloya. We'd love to help you find the right AI receptionist for your business.")
    expect(text).toContain("We'll review the details you've shared and get in touch to discuss the next steps.")
    expect(text).toContain(`Your reference: ${reference}`)
    expect(referenceCount(text)).toEqual([reference])
    expect(text).toContain("https://telloya.com")
    expect(text).not.toContain("personalised Telloya demonstration")
    expect(text).not.toContain("What happens next?")
    expect(text).not.toContain("AI receptionist service designed")
    expect(text).not.toContain("does not, by itself, create a client relationship")
    expect(html).toContain("Great to hear from you")
    expect(html).toContain(`Your reference: ${reference}`)
    expect(html).toContain("ProfileRelaunch Ltd")
    expect(html).toContain(telloyaEmailLogoCid)
    expect(html).toContain('alt="Telloya"')
    expect(text).toContain("Hello,")
    expect(text).toContain("The Telloya team")
    expect(referenceCount(html)).toEqual([reference])
  })

  it("personalises the greeting from a reliable first name and falls back otherwise", () => {
    expect(telloyaGreetingName("Alex Owner")).toBe("Alex")
    expect(telloyaGreetingName("Ada Lovelace")).toBe("Ada")
    expect(telloyaGreetingName("")).toBeNull()
    expect(telloyaGreetingName("A")).toBeNull()
    expect(telloyaGreetingName("<script>alert(1)</script>")).toBeNull()
    expect(telloyaCustomerGreeting("Alex Owner")).toBe("Hello Alex,")
    expect(telloyaCustomerGreeting("")).toBe("Hello,")
    const named = telloyaCustomerAcknowledgementText(reference, "personalised-demo", "Alex Owner")
    const namedHtml = telloyaCustomerAcknowledgementHtml(reference, "personalised-demo", "Alex Owner")
    expect(named).toContain("Hello Alex,")
    expect(named.split("\n")).not.toContain("Hello,")
    expect(namedHtml).toContain("Hello Alex,")
    expect(namedHtml).not.toContain(">Hello,<")
    const escaped = telloyaCustomerAcknowledgementHtml(reference, undefined, `Ada <img src=x onerror=alert(1)>`)
    expect(escaped).toContain("Hello Ada,")
    expect(escaped).not.toContain("<img src=x")
    expect(escaped).not.toContain("onerror")
    const fallback = telloyaCustomerAcknowledgementText(reference, undefined, "<>")
    expect(fallback).toContain("Hello,")
    expect(fallback).not.toContain("Hello <")
  })

  it("uses a Telloya display name on the verified mailbox only", () => {
    expect(telloyaCustomerFromAddress("from@example.com")).toBe("Telloya <from@example.com>")
    expect(telloyaCustomerFromAddress("ProfileRelaunch <from@example.com>")).toBe("Telloya <from@example.com>")
  })
})

describe("Telloya admin notification", () => {
  const data = {
    fullName: "Alex <Owner>",
    email: "alex@example.com",
    phone: "+447700900123",
    businessName: "Willowbrook Plumbing",
    country: "GB",
    trade: "Plumbing",
    product: "telloya",
    planTier: "growth",
    connectionPreference: "managed",
    forwardingSupport: "unsure",
    voicePreference: "female",
    speakingStyle: "professional",
    receptionistQuestions: "Ask for the boiler make <script>",
    requestIntent: "personalised-demo",
  }

  it("separates contact, business, plan, connection and demonstration sections and marks managed number as interest only", () => {
    const text = telloyaInternalNotificationText(data, reference, new Date("2026-12-19T12:00:00Z"))
    const html = telloyaInternalNotificationHtml(data, reference, new Date("2026-12-19T12:00:00Z"))
    for (const body of [text, html]) {
      expect(body).toContain("Contact details")
      expect(body).toContain("Business information")
      expect(body).toContain("Plan interest")
      expect(body).toContain("Connection preference")
      expect(body).toContain("Demonstration requirements")
      expect(body).toContain("United Kingdom")
      expect(body).toContain("Female")
      expect(body).toContain("Professional")
      expect(body).toContain("Customer interest only. This is not a charge and it is not an approved offer.")
      expect(body).toContain("Requesting a demonstration does not confirm an appointment.")
    }
    expect(html).toContain("Alex &lt;Owner&gt;")
    expect(html).toContain("Ask for the boiler make &lt;script&gt;")
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<Owner>")
    expect(text).toContain("Alex <Owner>")
  })
})
