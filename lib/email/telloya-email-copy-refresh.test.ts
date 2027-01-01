import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { TELLOYA_EMAIL_INVENTORY } from "./telloya-email-inventory"
import { AUTH_OTP_SUBJECT } from "./auth-otp-template"
import { customerInvitationSubject } from "./customer-invitation"
import { TELLOYA_PAYMENT_CONFIRMATION_LIVE_OFF, TELLOYA_PAYMENT_CONFIRMATION_SUBJECT } from "./telloya-payment"
import { TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF } from "./telloya-receptionist-review"
import { TELLOYA_TEST_NOTICE_CLOSING, TELLOYA_TEST_SUCCESS_SUBJECT } from "./telloya-test-notice"
import {
  TELLOYA_ACTIVATION_DEV_SENTENCE,
  TELLOYA_ACTIVATION_LIVE_SENTENCE,
} from "./telloya-activation"

describe("Telloya customer email copy refresh inventory", () => {
  it("keeps contract subjects, live-off markers, and shared templates unchanged", () => {
    const byKey = Object.fromEntries(TELLOYA_EMAIL_INVENTORY.map(row => [row.templateKey, row]))
    expect(byKey.TELLOYA_OFFER.subject).toBe("Your Telloya proposal — {proposalReference}")
    expect(byKey.TELLOYA_PAYMENT_CONFIRMATION.subject).toBe(TELLOYA_PAYMENT_CONFIRMATION_SUBJECT)
    expect(TELLOYA_PAYMENT_CONFIRMATION_LIVE_OFF).toBe(
      "The receptionist will not start answering calls until service setup and checks are complete.",
    )
    expect(TELLOYA_RECEPTIONIST_REVIEW_LIVE_OFF).toBe(
      "Your telephone service is not live yet. Reviewing this receptionist does not turn answering on.",
    )
    expect(byKey.TELLOYA_TEST_SUMMARY.subject).toBe(TELLOYA_TEST_SUCCESS_SUBJECT)
    expect(TELLOYA_TEST_NOTICE_CLOSING).toBe(
      "This was a controlled test. Your receptionist is not yet answering live business calls.",
    )
    expect(TELLOYA_ACTIVATION_DEV_SENTENCE).toContain("This is not a live business telephone service")
    expect(TELLOYA_ACTIVATION_LIVE_SENTENCE).toBe(
      "Your Telloya receptionist is now answering calls for this location.",
    )
    expect(customerInvitationSubject).toBe("Your ProfileRelaunch Customer Portal invitation")
    expect(AUTH_OTP_SUBJECT).toBe("Your ProfileRelaunch verification code")
    expect(byKey.HUMAN_SUPPORT.subject).toBe("(thread subject)")
    expect(byKey.TELLOYA_CONNECTION_READY.previewText).toContain("does not turn forwarding or live answering on")
    expect(TELLOYA_EMAIL_INVENTORY.filter(row => row.draftCataloguePreview).map(row => row.templateKey).sort()).toEqual([
      "SETUP_ASSISTANCE_ACKNOWLEDGEMENT",
      "SETUP_CONSULTATION_ARRANGED",
      "SETUP_CONSULTATION_CANCELLED",
      "SETUP_CONSULTATION_RESCHEDULED",
      "SETUP_PREFERENCES_CONFIRMED",
      "SETUP_PREFERENCES_READY",
      "TELLOYA_CONNECTION_READY",
    ])
  })

  it("keeps the SQL catalogue copy as a pending canonical DRAFT migration", () => {
    const pointer = readFileSync(
      new URL("../../docs/admin/20261231220000_telloya_customer_email_copy_draft_v1.sql", import.meta.url),
      "utf8",
    )
    const migration = readFileSync(
      new URL("../../supabase/migrations/20261231230000_telloya_customer_email_copy_draft_v1.sql", import.meta.url),
      "utf8",
    )
    expect(pointer).toContain("20261231230000_telloya_customer_email_copy_draft_v1.sql")
    expect(pointer).toContain("pending hosted review")
    expect(pointer).not.toContain("BEGIN;")
    expect(existsSync(new URL("../../supabase/migrations/20261231230000_telloya_customer_email_copy_draft_v1.sql", import.meta.url))).toBe(true)
    expect(existsSync(new URL("../../supabase/migrations/20261231220000_telloya_customer_email_copy_draft_v1.sql", import.meta.url))).toBe(false)
    expect(migration).toContain("'DRAFT'")
    expect(migration).toContain("CREATE OR REPLACE FUNCTION admin_private.telloya_payment_confirmation_compose_v1(")
    expect(migration).toContain("CREATE OR REPLACE FUNCTION admin_private.telloya_offer_compose_v1(")
    expect(migration).not.toMatch(/SET\s+status\s*=\s*'APPROVED'/)
  })
})
