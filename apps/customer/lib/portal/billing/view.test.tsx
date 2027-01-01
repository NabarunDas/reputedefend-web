import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { billingComparableLines } from "../../../../../lib/billing/document"
import { billingPdfText, buildBillingPdf } from "../../../../../lib/billing/document-pdf"
import { paymentReceiptDocument } from "../../../../../lib/billing/recorded"
import { documentFromCommercialReceipt } from "./commercial-present"
import { BillingDocumentView } from "./view"

const logo = readFileSync(new URL("../../../public/brand/profile-relaunch-logo.png", import.meta.url))

describe("on-screen billing document", () => {
  it("shows the same financial lines as the PDF", () => {
    const document = paymentReceiptDocument({
      state: "PAID",
      reference: "RC-26-NSV9PP",
      issuedOn: "2026-10-26T18:04:00.000Z",
      serviceName: "Guided Relaunch",
      amountMinor: 9900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      paymentModel: "UPFRONT",
      orderReference: "SO-26-ABCDEF",
      caseReference: "PR-26-ABCDEF",
      paymentMethod: "Card payment through Stripe",
      billTo: { name: "Synthetic Purchasing Business Ltd", email: "accounts@example.com", countryCode: "GB", contactName: "Alex Customer" },
    })
    expect(document).not.toBeNull()
    const html = renderToStaticMarkup(<BillingDocumentView document={document!} />)
    const pdf = billingPdfText(buildBillingPdf(document!, logo))
    for (const line of billingComparableLines(document!)) {
      expect(html).toContain(line)
      expect(pdf).toContain(line)
    }
    expect(html).not.toContain("Save as PDF")
    expect(html).not.toContain("<button")
    expect(html).not.toContain("Harbour Bakery")
    expect(html).not.toContain("DEV / TEST TRANSACTION")
    expect(pdf).toContain("£99.00")
    expect(pdf).toContain("Amount paid")
  })

  it("uses the dark Telloya lockup on HTML receipts without changing recorded figures", () => {
    const document = documentFromCommercialReceipt({
      selector: `cm-${"ab".repeat(32)}`,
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
    })
    expect(document).not.toBeNull()
    const html = renderToStaticMarkup(<BillingDocumentView document={document!} />)
    expect(html).toContain("/brand/telloya-connected-t-lockup-dark.webp")
    expect(html).not.toContain("/brand/telloya-connected-t-lockup.webp")
    expect(html).toContain("Telloya is operated by ProfileRelaunch Ltd")
    expect(html).toContain("£49.00")
    expect(html).not.toContain("Trading as ProfileRelaunch")
    const telloyaLogo = readFileSync(new URL("../../../public/brand/telloya-connected-t-lockup-dark.png", import.meta.url))
    const pdfBytes = buildBillingPdf(document!, telloyaLogo)
    const pdf = billingPdfText(pdfBytes)
    const catalog = new TextDecoder("latin1").decode(pdfBytes)
    expect(pdf).toContain("Telloya is operated by ProfileRelaunch Ltd")
    expect(pdf).toContain("£49.00")
    expect(pdf).toContain("VAT has not been charged.")
    expect(pdf).not.toContain("Trading as ProfileRelaunch")
    expect(catalog).toContain("/Count 1")
    expect(catalog).not.toContain("/StructTreeRoot")
    expect(catalog).not.toContain("/MarkInfo")
  })

  it("labels a DEV document without changing the recorded amounts", () => {
    const document = paymentReceiptDocument({
      state: "PAID",
      reference: "RC-26-TEST01",
      issuedOn: "2026-10-26T18:04:00.000Z",
      serviceName: "Guided Relaunch",
      amountMinor: 9900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      paymentModel: "UPFRONT",
      billTo: { name: "Synthetic Purchasing Business Ltd" },
      testLane: true,
    })
    const html = renderToStaticMarkup(<BillingDocumentView document={document!} />)
    expect(html).toContain("DEV / TEST TRANSACTION")
    expect(html).toContain("£99.00")
  })
})
