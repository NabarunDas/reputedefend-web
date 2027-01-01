import { describe, expect, it } from "vitest"
import { billingPdfText, buildBillingPdf } from "../../../../../lib/billing/document-pdf"
import { readFileSync } from "node:fs"
import type { CommercialReceiptDocument } from "../payments/commercial-confirmation"
import { documentFromCommercialReceipt } from "./commercial-present"

const logo = readFileSync(new URL("../../../public/brand/profile-relaunch-logo.png", import.meta.url))
const telloyaLogo = readFileSync(new URL("../../../public/brand/telloya-connected-t-lockup-dark.png", import.meta.url))
const selector = `cm-${"ab".repeat(32)}`

function receipt(overrides: Partial<CommercialReceiptDocument> = {}): CommercialReceiptDocument {
  return {
    selector,
    transactionRef: "CM-26-8E894A",
    providerTransactionRef: "in_ABCPlumbingReceipt01",
    offerRef: "VC-26-W6WUPJ",
    product: "Telloya",
    planTier: "Growth",
    businessName: "ABC Plumbing",
    billToEmail: "accounts@abc.example",
    amountMinor: 4900,
    currency: "GBP",
    cadence: "MONTH",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: null,
    paidAt: "2026-12-01T12:00:00.000Z",
    periodStart: "2026-12-01T12:00:00.000Z",
    periodEnd: "2027-01-01T12:00:00.000Z",
    paymentScope: "initial_settlement",
    ...overrides,
  }
}

describe("documentFromCommercialReceipt", () => {
  it("maps a non-VAT Telloya receipt onto the shared BillingDocument", () => {
    const document = documentFromCommercialReceipt(receipt())
    expect(document).not.toBeNull()
    expect(document?.title).toBe("Payment receipt")
    expect(document?.status).toBe("Paid")
    expect(document?.reference).toBe("CM-26-8E894A")
    expect(document?.seller.name).toBe("ProfileRelaunch Ltd")
    expect(document?.seller.lines[0]).toBe("Telloya is operated by ProfileRelaunch Ltd")
    expect(document?.brandMark).toBe("telloya")
    expect(document?.billTo.name).toBe("ABC Plumbing")
    expect(document?.billTo.email).toBe("accounts@abc.example")
    expect(document?.lines[0]?.description).toBe("Telloya Growth")
    expect(document?.details.some(row => row.label === "Recorded")).toBe(true)
    expect(document?.details.some(row => row.label === "Payment date")).toBe(false)
    expect(document?.details.some(row => row.label === "Stripe invoice reference" && row.value === "in_ABCPlumbingReceipt01")).toBe(true)
    expect(document?.notes).toEqual([
      "VAT has not been charged.",
      "This is a payment receipt for the amount received. It is not a VAT invoice.",
    ])
    const pdf = billingPdfText(buildBillingPdf(document!, telloyaLogo))
    expect(pdf).toContain("Payment receipt")
    expect(pdf).toContain("CM-26-8E894A")
    expect(pdf).toContain("Telloya Growth")
    expect(pdf).toContain("£49.00")
    expect(pdf).toContain("Recorded")
    expect(pdf).toContain("Stripe invoice reference")
    expect(pdf).toContain("VAT has not been charged.")
    expect(pdf).toContain("Telloya is operated by ProfileRelaunch Ltd")
    expect(pdf).not.toContain("Trading as ProfileRelaunch")
    expect(pdf).not.toContain("Payment date")
  })

  it("keeps Complete branding without inventing a plan tier from price", () => {
    const document = documentFromCommercialReceipt(receipt({
      product: "Complete",
      planTier: null,
      billToEmail: null,
      providerTransactionRef: null,
      amountMinor: 9900,
      taxBehaviour: "INCLUSIVE",
      taxAmountMinor: 1650,
      transactionRef: "CM-26-AA1650",
    }))
    expect(document?.lines[0]?.description).toBe("Complete")
    expect(document?.brandMark).toBe("profilerelaunch")
    expect(document?.seller.lines[0]).toBe("Trading as ProfileRelaunch")
    expect(document?.billTo.email).toBeUndefined()
    expect(document?.details.some(row => row.label === "Stripe invoice reference")).toBe(false)
    expect(document?.notes).toEqual([
      "This is a payment receipt for the amount received. It is not a VAT invoice.",
    ])
    expect(document?.notes.join(" ")).not.toMatch(/VAT has not been charged/)
  })

  it("uses Telloya without a tier when planTier is absent", () => {
    const document = documentFromCommercialReceipt(receipt({ planTier: null }))
    expect(document?.lines[0]?.description).toBe("Telloya")
  })

  it("itemises the accepted base plan, Managed Business Number and Guard charges", () => {
    const document = documentFromCommercialReceipt(receipt({
      amountMinor: 6898,
      lines: [
        { description: "Telloya Growth", amountMinor: 4900 },
        { description: "Managed Business Number", detail: "1,000 mobile routing minutes", amountMinor: 999 },
        { description: "Relaunch Guard", detail: "1 location", amountMinor: 999 },
      ],
    }))
    expect(document?.lines.map(line => line.description)).toEqual([
      "Telloya Growth",
      "Managed Business Number",
      "Relaunch Guard",
    ])
    expect(document?.lines.map(line => line.amount)).toEqual(["£49.00", "£9.99", "£9.99"])
    const pdf = billingPdfText(buildBillingPdf(document!, telloyaLogo))
    expect(pdf).toContain("Telloya Growth")
    expect(pdf).toContain("Managed Business Number")
    expect(pdf).toContain("Relaunch Guard")
    expect(pdf).toContain("£68.98")
  })
})
