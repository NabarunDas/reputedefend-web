import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { connectionInstruction, preparationFieldErrors, preparationMessages } from "./connection-preparation"

const sql = readFileSync(new URL("../../../../supabase/migrations/20261212230000_telloya_connection_preparation_form_v1.sql", import.meta.url), "utf8")

describe("connection preparation validation", () => {
  it("names each missing field and accepts a short provider and restoration", () => {
    expect(preparationFieldErrors({}, "record")).toEqual({
      carrierName: preparationMessages.carrierName,
      customerTelephone: preparationMessages.customerTelephone,
      lineType: preparationMessages.lineType,
      activationText: preparationMessages.activationText,
      restorationText: preparationMessages.restorationText,
      providerConfirmed: preparationMessages.providerConfirmed,
      restorationConfirmed: preparationMessages.restorationConfirmed,
    })
    expect(preparationFieldErrors({
      carrierName: "BT",
      customerTelephone: "+441242555010",
      lineType: "mobile",
      activationText: "Turn unanswered-call forwarding on in the BT app.",
      restorationText: "Switch it off.",
      providerConfirmed: true,
      restorationConfirmed: true,
      allocatedNumber: "+441632960111",
    }, "record")).toEqual({})
    expect(connectionInstruction("Turn unanswered-call forwarding on in the BT app.", "Switch it off.", "+441632960111")).toContain("Switch it off.")
    expect(connectionInstruction("On.", "Off.", "+441632960111").length).toBeLessThan(160)
  })

  it("keeps a draft incomplete and still rejects a number that is not a business number", () => {
    expect(preparationFieldErrors({ carrierName: "O2" }, "draft")).toEqual({})
    expect(preparationFieldErrors({ customerTelephone: "01242 555010" }, "draft")).toEqual({
      customerTelephone: preparationMessages.customerTelephoneFormat,
    })
    expect(preparationFieldErrors({
      carrierName: "Twilio",
      customerTelephone: "+441632960111",
      allocatedNumber: "+441632960111",
    }, "draft")).toEqual({
      carrierName: preparationMessages.carrierNamePlatform,
      customerTelephone: preparationMessages.customerTelephoneDistinct,
    })
    expect(preparationFieldErrors({
      activationText: "Do not enable call forwarding yet.",
      restorationText: "Leave it off.",
      providerConfirmed: true,
      restorationConfirmed: true,
      carrierName: "EE",
      customerTelephone: "+441242555010",
      lineType: "mobile",
    }, "record").activationText).toBe(preparationMessages.activationTextPreliminary)
  })

  it("does not release the number or mark forwarding verified", () => {
    expect(sql).toContain("'forwardingVerified', false")
    expect(sql).toContain("Do not apply it to DEV or Production")
    expect(sql).not.toContain("To turn forwarding off:")
    expect(sql).toContain("providerConfirmed")
    expect(sql).toContain("restorationConfirmed")
    expect(sql).toContain("planStanding")
    expect(sql).toContain("'found', false")
    expect(sql).not.toMatch(/\nSTABLE\n/)
    expect(sql).not.toContain("commercial_connection_test_releases")
    expect(sql).not.toContain("state = 'LIVE'")
    expect(sql).not.toContain("char_length(activation_text) < 160")
    expect(sql).not.toContain("char_length(carrier) < 8")
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY")
    expect(sql).toContain("REVOKE ALL ON TABLE admin_private.commercial_connection_preparation_drafts")
    expect(sql).toContain("true, carrier, telephone")
    expect(sql).not.toMatch(/\nSTABLE\n/)
    expect(sql).toContain("public.admin_session_v1(p_token)")
  })
})