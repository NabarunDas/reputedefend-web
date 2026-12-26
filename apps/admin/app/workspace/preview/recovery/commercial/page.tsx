import { PurchaserRecord } from "../../../../cases/[id]/commercial/workspace-view"
import type { QuoteReadiness } from "@/lib/case-journey/quote-readiness"

export const metadata = { title: "Synthetic purchaser records" }

const readiness: QuoteReadiness = {
  status: "verified",
  countryCode: "GB",
  countryLabel: "United Kingdom",
  legalName: "North Harbour Clinic Ltd",
  sellerVat: "NOT_VAT_REGISTERED",
  taxPath: "uk_not_charged",
}

export default function SyntheticPurchaserRecords() {
  return (
    <section className="page">
      <h1>Purchaser records</h1>
      <p>Isolated DEV fixture RV-26-QATEST. Not Meadow. Names here are not live customer records.</p>
      <PurchaserRecord
        businessId="22222222-2222-4222-8222-222222222222"
        businessName="North Harbour Clinic"
        customerName="Alex Morgan"
        readiness={readiness}
        acceptedQuote={{
          quoteRef: "QT-26-QATEST",
          acceptedAt: "2 October 2026",
          taxBehaviour: "Tax not charged",
        }}
      />
    </section>
  )
}
