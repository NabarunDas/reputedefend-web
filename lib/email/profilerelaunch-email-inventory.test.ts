import { describe, expect, it } from "vitest"
import { PROFILERELAUNCH_SENDER_DISPLAY_NAME } from "./profilerelaunch-brand"
import { PROFILERELAUNCH_EMAIL_INVENTORY } from "./profilerelaunch-email-inventory"

describe("ProfileRelaunch email inventory", () => {
  it("covers every Recovery transactional template with branded sender display names", () => {
    const keys = PROFILERELAUNCH_EMAIL_INVENTORY.map(row => row.templateKey)
    expect(keys).toEqual([
      "ENQUIRY_ACK",
      "EMAIL_CONFIRMATION",
      "AUTH_OTP",
      "ADMIN_AUTH_OTP",
      "EVIDENCE_REQUEST",
      "QUOTE_OFFER",
      "SERVICE_AGREEMENT_REQUEST",
      "CASE_PERMISSION_REQUEST",
      "GUIDED_PAYMENT_REQUEST",
      "PAYMENT_CONFIRMATION",
      "CUSTOMER_PORTAL_INVITATION",
      "GUIDED_PACK_READY",
      "GUIDED_COMPLETION",
      "MANAGED_PROGRESS",
      "MANAGED_RESULT",
      "MANAGED_INVOICE",
      "MANAGED_COMPLETION",
    ])
    expect(PROFILERELAUNCH_EMAIL_INVENTORY.every(row => row.senderDisplayName === PROFILERELAUNCH_SENDER_DISPLAY_NAME)).toBe(true)
    expect(PROFILERELAUNCH_EMAIL_INVENTORY.filter(row => !row.templateKey.endsWith("AUTH_OTP")).every(row => row.composedInApp)).toBe(true)
    const otp = PROFILERELAUNCH_EMAIL_INVENTORY.find(row => row.templateKey === "AUTH_OTP")
    expect(otp?.composedInApp).toBe(false)
    expect(otp?.customerFacing).toBe(true)
    expect(otp?.senderDisplayName).toBe(PROFILERELAUNCH_SENDER_DISPLAY_NAME)
    expect(otp?.subject).toBe("Your ProfileRelaunch verification code")
    expect(otp?.previewText).toContain("Google password")
    expect(otp?.previewText.toLowerCase()).not.toContain("telloya")
    const adminOtp = PROFILERELAUNCH_EMAIL_INVENTORY.find(row => row.templateKey === "ADMIN_AUTH_OTP")
    expect(adminOtp?.composedInApp).toBe(false)
    expect(adminOtp?.customerFacing).toBe(false)
    expect(adminOtp?.subject).toBe("Your ProfileRelaunch Admin verification code")
    for (const row of PROFILERELAUNCH_EMAIL_INVENTORY) {
      if (row.templateKey !== "ADMIN_AUTH_OTP") expect(row.customerFacing).toBe(true)
      expect(row.previewText.toLowerCase()).not.toBe(row.subject.toLowerCase())
      expect(row.previewText.length).toBeGreaterThan(12)
      expect(row.previewText.length).toBeLessThanOrEqual(140)
      expect(row.subject.toLowerCase()).not.toContain("telloya")
    }
  })
})
