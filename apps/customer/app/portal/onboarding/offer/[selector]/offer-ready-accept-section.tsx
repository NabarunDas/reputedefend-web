"use client"

import { useState, type ReactNode } from "react"
import type { ReadyOffer } from "@/lib/portal/onboarding/offer-types"
import { AcceptOfferForm } from "./accept-form"
import { OrderSummary } from "./order-summary"
import { TelloyaAmendmentRequest } from "./telloya-amendment"

/**
 * Ready-offer layout that keeps overage choice in one place so the order
 * summary can reflect the customer's selection without duplicating form state.
 */
export function OfferReadyAcceptSection({
  offer,
  acceptEnabled,
  amendmentEnabled,
  business,
  services,
  agreement,
}: {
  offer: ReadyOffer
  acceptEnabled: boolean
  amendmentEnabled: boolean
  business: ReactNode
  services: ReactNode
  agreement: ReactNode
}) {
  const [overageDraft, setOverageDraft] = useState<{ optedIn: boolean; capMinor: number | null }>({
    optedIn: false,
    capMinor: null,
  })

  return (
    <div className="offer-layout">
      <div className="offer-main">
        {business}
        {services}
        <div className="offer-summary-mobile">
          <OrderSummary offer={offer} headingId="offer-summary-heading-mobile" overageDraft={overageDraft} />
        </div>
        {agreement}
        {acceptEnabled ? (
          <AcceptOfferForm offer={offer} onOverageChange={setOverageDraft} />
        ) : (
          <p className="onboarding-banner">You can read this offer. Accepting it is not available from this page yet.</p>
        )}
        {offer.product === "Telloya" && amendmentEnabled ? (
          <details className="offer-amendment">
            <summary>Need a different version?</summary>
            <TelloyaAmendmentRequest enabled selector={offer.offerRef} />
          </details>
        ) : null}
      </div>
      <div className="offer-aside">
        <OrderSummary offer={offer} headingId="offer-summary-heading" overageDraft={overageDraft} />
      </div>
    </div>
  )
}
