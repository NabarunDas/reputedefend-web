import { cookies } from "next/headers"
import { portalSessionCookieName } from "@/lib/portal/config"
import { loadCommercialPaymentConfirmation } from "@/lib/portal/payments/commercial-confirmation"
import {
  commercialPaymentReturnResumeHref,
  commercialPaymentReturnView,
  requestedCheckoutSessionId,
  requestedCommercialResult,
  requestedOfferRef,
} from "@/lib/portal/payments/commercial-return-view"
import { loadCustomerPayments } from "@/lib/portal/payments/queries"
import {
  paymentReturnResumeHref,
  paymentReturnResumed,
  paymentReturnView,
  requestedOrderRef,
  type PaymentReturnView,
} from "@/lib/portal/payments/return-view"
import { CommercialReturnScreen } from "./commercial-return-screen"
import { PaymentReturnResumeNavigate } from "./resume"
import { PaymentReturnScreen } from "./return-screen"

export const metadata = { title: "Payment confirmation" }

function resumeView(href: string): PaymentReturnView {
  return {
    tone: "pending",
    heading: "Payment is being confirmed",
    paragraphs: ["Continuing to your payment status."],
    links: [{ href, label: "Continue" }],
    refresh: false,
  }
}

export default async function PaymentReturnPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const query = searchParams ? await searchParams : {}
  const orderRef = requestedOrderRef(query)
  const offerRef = requestedOfferRef(query)
  const checkoutSessionId = requestedCheckoutSessionId(query)
  const commercialResult = requestedCommercialResult(query)
  const jar = await cookies()
  const hasSession = Boolean(jar.get(portalSessionCookieName())?.value)
  // Stripe Checkout is a cross-site navigation, so the Strict portal cookie is
  // absent on the first request. A second same-origin navigation sends it.
  // The hop shows no payment details and carries no session token.
  if (!hasSession && !paymentReturnResumed(query)) {
    const href = offerRef
      ? commercialPaymentReturnResumeHref(offerRef, checkoutSessionId, commercialResult)
      : paymentReturnResumeHref(orderRef)
    return (
      <>
        <PaymentReturnResumeNavigate href={href} />
        {offerRef ? (
          <CommercialReturnScreen
            view={{
              ...resumeView(href),
              brand: "telloya",
              product: "Telloya",
              offerRef,
              amountLabel: null,
              paidAtLabel: null,
              transactionRef: null,
              autoAdvanceHref: null,
              facts: [],
            }}
          />
        ) : (
          <PaymentReturnScreen view={resumeView(href)} />
        )}
      </>
    )
  }

  if (offerRef) {
    const loaded = await loadCommercialPaymentConfirmation(offerRef, checkoutSessionId)
    const view = commercialPaymentReturnView(loaded, offerRef, commercialResult)
    return <CommercialReturnScreen view={view} />
  }

  const loaded = await loadCustomerPayments()
  const view = paymentReturnView(
    loaded.status === "ready" ? { status: "ready", payments: loaded.payments } : { status: loaded.status },
    orderRef,
  )
  return <PaymentReturnScreen view={view} />
}
