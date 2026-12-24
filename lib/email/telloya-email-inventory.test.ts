import { describe, expect, it } from "vitest"
import { TELLOYA_SENDER_DISPLAY_NAME, TELLOYA_SUPPORT_SENDER_DISPLAY_NAME } from "./telloya-brand"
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
    expect(byKey.TELLOYA_DEMO_ACK.subject).toBe("We've received your Telloya demo request — {reference}")
    expect(TELLOYA_EMAIL_INVENTORY.filter(row => row.templateKey !== "HUMAN_SUPPORT").every(row => row.senderDisplayName === TELLOYA_SENDER_DISPLAY_NAME)).toBe(true)
    expect(byKey.HUMAN_SUPPORT.senderDisplayName).toBe(TELLOYA_SUPPORT_SENDER_DISPLAY_NAME)
    for (const row of TELLOYA_EMAIL_INVENTORY) {
      expect(row.previewText.toLowerCase()).not.toBe(row.subject.toLowerCase())
      expect(row.previewText.length).toBeGreaterThan(12)
      expect(row.previewText.length).toBeLessThanOrEqual(140)
    }
  })
})
