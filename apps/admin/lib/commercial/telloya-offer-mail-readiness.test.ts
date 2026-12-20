import { describe, expect, it } from "vitest"
import {
  approvedTelloyaOfferTemplateListed,
  databaseMailEnabledFromProbe,
  emptyTelloyaOfferMailFacts,
  offerEmailControlsApproved,
} from "./telloya-offer-mail-readiness"

describe("Telloya offer email readiness facts", () => {
  it("does not treat application mail configuration as offer email controls", () => {
    expect(offerEmailControlsApproved({
      applicationMailConfigured: true,
      mailEnabled: false,
      templateApproved: false,
      recipientAuthorised: true,
      unavailable: false,
    })).toBe(false)
    expect(offerEmailControlsApproved({
      applicationMailConfigured: false,
      mailEnabled: true,
      templateApproved: true,
      recipientAuthorised: false,
      unavailable: false,
    })).toBe(true)
  })

  it("requires database mail enablement and an approved offer template, distinct from DEV recipient authorisation", () => {
    const ready = {
      applicationMailConfigured: true,
      mailEnabled: true,
      templateApproved: true,
      recipientAuthorised: false,
      unavailable: false,
    }
    expect(offerEmailControlsApproved(ready)).toBe(true)
    expect(offerEmailControlsApproved({ ...ready, mailEnabled: false })).toBe(false)
    expect(offerEmailControlsApproved({ ...ready, templateApproved: false })).toBe(false)
    expect(offerEmailControlsApproved({ ...ready, unavailable: true })).toBe(false)
    expect(offerEmailControlsApproved(emptyTelloyaOfferMailFacts())).toBe(false)
  })

  it("recognises an approved TELLOYA_OFFER catalogue row and ignores other templates", () => {
    expect(approvedTelloyaOfferTemplateListed({
      status: "success",
      approved: [{ key: "TELLOYA_OFFER", status: "APPROVED" }],
    })).toBe(true)
    expect(approvedTelloyaOfferTemplateListed({
      approved: [{ templateKey: "TELLOYA_OFFER" }],
    })).toBe(true)
    expect(approvedTelloyaOfferTemplateListed({
      approved: [{ key: "CASE_UPDATE", status: "APPROVED" }],
    })).toBe(false)
    expect(approvedTelloyaOfferTemplateListed({
      drafts: [{ key: "TELLOYA_OFFER", status: "DRAFT" }],
    })).toBe(false)
    expect(approvedTelloyaOfferTemplateListed(null)).toBe(false)
  })

  it("treats mail_disabled, unauthorized and invalid probes as mail not enabled", () => {
    expect(databaseMailEnabledFromProbe({ status: "offer_not_open" })).toBe(true)
    expect(databaseMailEnabledFromProbe({ status: "template_unapproved" })).toBe(true)
    expect(databaseMailEnabledFromProbe({ status: "denied", reason: "test_recipient_not_allowed" })).toBe(true)
    expect(databaseMailEnabledFromProbe({ status: "mail_disabled" })).toBe(false)
    expect(databaseMailEnabledFromProbe({ status: "unauthorized" })).toBe(false)
    expect(databaseMailEnabledFromProbe({ status: "invalid" })).toBe(false)
    expect(databaseMailEnabledFromProbe(null)).toBe(false)
  })
})
