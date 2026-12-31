import { describe, expect, it } from "vitest"
import { TELLOYA_SENDER_DISPLAY_NAME, TELLOYA_SUPPORT_SENDER_DISPLAY_NAME } from "./telloya-brand"
import { PROFILERELAUNCH_EMAIL_INVENTORY } from "./profilerelaunch-email-inventory"
import { TELLOYA_EMAIL_INVENTORY } from "./telloya-email-inventory"
import { TELLOYA_PAYMENT_CONFIRMATION_SUBJECT } from "./telloya-payment"
import { TELLOYA_RECEPTIONIST_REVIEW_SUBJECT } from "./telloya-receptionist-review"
import { TELLOYA_TEST_SUCCESS_SUBJECT } from "./telloya-test-notice"

describe("Telloya email inventory", () => {
  it("keeps approved subjects and the Telloya sender display name for automated mail", () => {
    const byKey = Object.fromEntries(TELLOYA_EMAIL_INVENTORY.map(row => [row.templateKey, row]))
    expect(byKey.TELLOYA_ENQUIRY_CAPTURED.subject).toBe("New Telloya enquiry — {businessName}")
    expect(byKey.TELLOYA_TEST_SUMMARY.subject).toBe(TELLOYA_TEST_SUCCESS_SUBJECT)
    expect(byKey.SETUP_RECEPTIONIST_REVIEW.subject).toBe(TELLOYA_RECEPTIONIST_REVIEW_SUBJECT)
    expect(byKey.TELLOYA_PAYMENT_CONFIRMATION.subject).toBe(TELLOYA_PAYMENT_CONFIRMATION_SUBJECT)
    expect(byKey.TELLOYA_OFFER.subject).toBe("Your Telloya proposal — {proposalReference}")
    expect(byKey.TELLOYA_DEMO_ACK.subject).toBe("Thanks for requesting your Telloya demo — {reference}")
    expect(byKey.TELLOYA_ENQUIRY_ACK.subject).toBe("Thanks for getting in touch with Telloya — {reference}")
    expect(TELLOYA_EMAIL_INVENTORY.filter(row => row.templateKey !== "HUMAN_SUPPORT").every(row => row.senderDisplayName === TELLOYA_SENDER_DISPLAY_NAME)).toBe(true)
    expect(byKey.HUMAN_SUPPORT.senderDisplayName).toBe(TELLOYA_SUPPORT_SENDER_DISPLAY_NAME)
    const otp = PROFILERELAUNCH_EMAIL_INVENTORY.find(row => row.templateKey === "AUTH_OTP")
    expect(otp?.composedInApp).toBe(false)
    expect(TELLOYA_EMAIL_INVENTORY.some(row => row.templateKey === "AUTH_OTP")).toBe(false)
    for (const row of TELLOYA_EMAIL_INVENTORY) {
      expect(row.previewText.toLowerCase()).not.toBe(row.subject.toLowerCase())
      expect(row.previewText.length).toBeGreaterThan(12)
      expect(row.previewText.length).toBeLessThanOrEqual(140)
    }
  })
})
