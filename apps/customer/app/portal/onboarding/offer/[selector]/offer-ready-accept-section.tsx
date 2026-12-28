"use client"

import { useState, type ReactNode } from "react"
import { PortalLink } from "@/components/portal-link"
import { withProductContext } from "@/lib/portal/product-context"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"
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
        {offer.product === "Telloya" ? (
          amendmentEnabled ? (
            <TelloyaAmendmentRequest enabled selector={offer.offerRef} />
          ) : (
            <section className="offer-amendment-panel" aria-labelledby="telloya-amendment-title">
              <h2 id="telloya-amendment-title">Request changes</h2>
              <p>
                If something on this offer should change, email us. The team can issue a replacement.
                Messages in the portal is your inbox and does not send a request.
                The original offer and its agreement stay as they are until that replacement is successfully issued.
                This does not take payment or start the service.
              </p>
              {telloyaContactHref
                ? <a className="portal-button secondary" href={telloyaContactHref}>Email us about this offer</a>
                : <PortalLink className="portal-button secondary" href={withProductContext("/portal/messages", "telloya")}>View messages</PortalLink>}
            </section>
          )
        ) : null}
      </div>
      <div className="offer-aside">
        <OrderSummary offer={offer} headingId="offer-summary-heading" overageDraft={overageDraft} />
      </div>
    </div>
  )
}
