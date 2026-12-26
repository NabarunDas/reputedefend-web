import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { legalIdentity } from "@/lib/legal"
import {
  privacyAnalytics,
  privacyCaseFields,
  privacyCovers,
  privacyMarketing,
  privacyMonitoringFields,
  privacyNoUpload,
  privacySeo,
  privacyAccounts,
  privacyCaptcha,
  privacyMonitoringAvailability,
  privacyNoPayment,
  privacyUpdated,
  privacyUses,
} from "./content"

const copy = JSON.stringify({
  privacyAnalytics,
  privacyCaseFields,
  privacyCovers,
  privacyMarketing,
  privacyMonitoringFields,
  privacyNoUpload,
  privacySeo,
  privacyUpdated,
  privacyUses,
}).toLowerCase()

describe("Privacy notice copy", () => {
  it("no longer claims the website does not run analytics", () => {
    expect(copy).not.toContain("does not run analytics")
    expect(copy).not.toContain("does not use advertising cookies, analytics cookies or a cookie banner")
    expect(privacyAnalytics.join(" ").toLowerCase()).toContain("optional")
    expect(privacyAnalytics.join(" ").toLowerCase()).toContain("consent")
    expect(privacyAnalytics.join(" ")).toContain("Cookie settings")
    expect(privacyAnalytics.join(" ").toLowerCase()).toContain("do not send names")
  })

  it("keeps current intake fields and does not claim file upload or marketing consent", () => {
    expect(privacyCaseFields.join(" ")).toContain("optional phone number")
    expect(privacyCaseFields.join(" ")).toContain("Business Profile or review URLs")
    expect(privacyNoUpload.toLowerCase()).toContain("does not currently provide file")
    expect(privacyMarketing.toLowerCase()).toContain("do not subscribe you to marketing emails")
    expect(privacyMarketing.toLowerCase()).toContain("service communications")
    expect(copy).not.toMatch(/upload screenshots|document portal is available/)
    expect(privacyMarketing.toLowerCase()).toContain("no newsletter signup")
  })

  it("describes Relaunch Guard setup fields and uses without inventing marketing signup", () => {
    expect(privacySeo.description).toBe(
      "How ProfileRelaunch handles information from enquiries, case submissions and Relaunch Guard setup requests, including storage, email delivery and optional analytics.",
    )
    expect(privacyCovers[0]).toContain("Relaunch Guard setup requests")
    expect(privacyMonitoringFields).toEqual([
      "your name and email address",
      "an optional phone number",
      "business name and country",
      "an optional website address",
      "the Google Business Profile link for the main location",
      "the number of locations you would like monitored",
      "confirmation that you are authorised to request setup and that the information provided is accurate",
    ])
    expect(privacyUses).toContain("review a monitoring setup request and arrange the next setup steps")
    expect(privacyUses).toContain("keep a record of the request and related service communications")
    expect(privacyUpdated).toBe("25 December 2026")
    expect(privacyNoPayment.toLowerCase()).toContain("does not collect payment")
    expect(privacyNoPayment.toLowerCase()).toContain("paid order")
    expect(privacyAccounts.toLowerCase()).toContain("customer portal")
    expect(privacyCaptcha.toLowerCase()).toContain("turnstile")
    expect(privacyMonitoringAvailability.toLowerCase()).toContain("not currently enabled")
    expect(readFileSync(new URL("./page.tsx", import.meta.url), "utf8")).toContain("updated={privacyUpdated}")
  })

  it("keeps operator identity and international positioning", () => {
    expect(legalIdentity.legalName).toBe("ProfileRelaunch Ltd")
    expect(legalIdentity.tradingName).toBe("ProfileRelaunch")
    expect(legalIdentity.businessStructure).toBe("private-limited-company")
    expect(legalIdentity.registrationNumber).toBe("17520826")
    expect(legalIdentity.contactEmail).toBe("contact@profilerelaunch.com")
    expect(legalIdentity.noticeUpdated).toBe("14 October 2026")
    expect(copy).not.toMatch(/for uk businesses|uk-only|uk customers only/)
  })
})
