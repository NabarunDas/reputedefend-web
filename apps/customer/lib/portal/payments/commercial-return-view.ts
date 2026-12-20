import { formatMoney } from "../../../../../lib/money"
import { COMMERCIAL_VERIFICATION_MESSAGE } from "../../../../../lib/payments/commercial-settlement"
import { OFFER_REF } from "../onboarding/offer-types"
import { telloyaJourneyHref, withProductContext } from "../product-context"
import type { CommercialPaymentConfirmation } from "./commercial-confirmation"
import type { PaymentReturnLink, PaymentReturnView } from "./return-view"

function journeyHref(product: "Telloya" | "Complete", href: string) {
  return product === "Telloya" ? telloyaJourneyHref(href) : href
}

export type CommercialReturnHint = "success" | "cancelled" | null

export type CommercialReturnView = PaymentReturnView & {
  brand: "telloya" | "complete"
  product: "Telloya" | "Complete"
  offerRef: string | null
  amountLabel: string | null
  paidAtLabel: string | null
  transactionRef: string | null
  autoAdvanceHref: string | null
  facts: Array<{ label: string; value: string }>
}

const CHECKOUT_SESSION = /^cs_[A-Za-z0-9][A-Za-z0-9_]{7,248}$/

function money(amountMinor: number, currency: string): string | null {
  try {
    return formatMoney(amountMinor, currency.toUpperCase())
  } catch {
    return null
  }
}

function when(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date)} UK`
}

export function requestedOfferRef(query: Record<string, string | string[] | undefined>): string | null {
  const raw = query.offer
  if (typeof raw !== "string" || !OFFER_REF.test(raw)) return null
  return raw
}

export function requestedCheckoutSessionId(query: Record<string, string | string[] | undefined>): string | null {
  const raw = query.checkout
  if (typeof raw !== "string" || !CHECKOUT_SESSION.test(raw)) return null
  return raw
}

export function requestedCommercialResult(query: Record<string, string | string[] | undefined>): CommercialReturnHint {
  const raw = query.result
  if (raw === "success" || raw === "cancelled") return raw
  return null
}

export function commercialPaymentReturnResumeHref(
  offerRef: string | null,
  checkoutSessionId: string | null,
  result: CommercialReturnHint,
): string {
  const params = new URLSearchParams()
  if (offerRef && OFFER_REF.test(offerRef)) params.set("offer", offerRef)
  if (checkoutSessionId && CHECKOUT_SESSION.test(checkoutSessionId)) params.set("checkout", checkoutSessionId)
  if (result) params.set("result", result)
  params.set("resume", "1")
  return `/pay/return?${params.toString()}`
}

function baseCommercial(
  overrides: Partial<CommercialReturnView> & Pick<CommercialReturnView, "tone" | "heading" | "paragraphs" | "links" | "refresh">,
): CommercialReturnView {
  return {
    brand: "telloya",
    product: "Telloya",
    offerRef: null,
    amountLabel: null,
    paidAtLabel: null,
    transactionRef: null,
    autoAdvanceHref: null,
    facts: [],
    ...overrides,
  }
}

export function commercialPaymentReturnView(
  loaded:
    | { status: "ready"; confirmation: CommercialPaymentConfirmation }
    | { status: "unauthenticated" }
    | { status: "unavailable" },
  offerRef: string | null,
  result: CommercialReturnHint,
): CommercialReturnView {
  if (loaded.status === "unauthenticated") {
    return baseCommercial({
      tone: "signed_out",
      heading: "Payment is being confirmed",
      paragraphs: ["Sign in to see whether your Telloya payment has been recorded."],
      links: [{ href: "/login", label: "Sign in" }],
      refresh: false,
      offerRef,
    })
  }
  if (loaded.status === "unavailable") {
    return baseCommercial({
      tone: "unavailable",
      heading: "Payment is being confirmed",
      paragraphs: [
        "We could not match this return to a payment on your account. If you have just paid, wait a moment and refresh this page. Do not start another payment while we check.",
      ],
      links: [{ href: "/portal/products", label: "Open My Products" }],
      refresh: true,
      offerRef,
    })
  }

  const confirmation = loaded.confirmation
  const brand = confirmation.product === "Complete" ? "complete" : "telloya"
  const amountLabel = money(confirmation.amountMinor, confirmation.currency)
  const offerLinks = (extra: PaymentReturnLink[] = []): PaymentReturnLink[] => [
    ...extra,
    { href: journeyHref(confirmation.product, `/portal/onboarding/offer/${confirmation.offerRef}`), label: "View accepted offer" },
    { href: "/portal/products", label: "Open My Products" },
  ]

  if (confirmation.status === "verified") {
    const paidAtLabel = when(confirmation.paidAt)
    const facts = [
      { label: "Subscription", value: `${confirmation.product} · ${confirmation.offerRef}` },
      { label: "Business", value: confirmation.businessName },
      ...(amountLabel ? [{ label: "Amount received", value: amountLabel }] : []),
      ...(paidAtLabel ? [{ label: "Confirmed in your account", value: paidAtLabel }] : []),
      ...(confirmation.transactionRef ? [{ label: "Payment reference", value: confirmation.transactionRef }] : []),
      ...(confirmation.providerTransactionRef
        ? [{ label: "Stripe transaction reference", value: confirmation.providerTransactionRef }]
        : []),
      { label: "Billing", value: confirmation.cadence === "MONTH" ? "Monthly subscription" : confirmation.cadence },
    ]
    return baseCommercial({
      brand,
      product: confirmation.product,
      tone: "paid",
      heading: "Payment received",
      paragraphs: [
        confirmation.message,
        confirmation.setupEligible
          ? "Service setup is next. The receptionist is not answering calls yet."
          : "Your payment is confirmed. Open setup progress to see the next steps.",
        "This is a receipt for the amount received. It is not a VAT invoice.",
      ],
      links: [
        ...(confirmation.receiptSelector
          ? [{
            href: confirmation.product === "Telloya"
              ? withProductContext(`/portal/payments/commercial-receipt?selector=${confirmation.receiptSelector}&return=setup`, "telloya")
              : `/portal/payments/commercial-receipt?selector=${confirmation.receiptSelector}`,
            label: "View your receipt",
          }]
          : []),
        ...(confirmation.setupEligible
          ? [{ href: "/portal/onboarding/setup", label: "Continue setup" }]
          : [{ href: journeyHref(confirmation.product, "/portal/onboarding"), label: "Open setup progress" }]),
        { href: journeyHref(confirmation.product, `/portal/onboarding/offer/${confirmation.offerRef}`), label: "View accepted offer" },
        { href: confirmation.product === "Telloya" ? "/portal/payments?product=telloya" : "/portal/payments", label: "Open billing" },
      ],
      refresh: false,
      offerRef: confirmation.offerRef,
      amountLabel,
      paidAtLabel,
      transactionRef: confirmation.transactionRef,
      autoAdvanceHref: confirmation.setupEligible ? "/portal/onboarding/setup" : null,
      facts,
    })
  }

  if (result === "cancelled") {
    return baseCommercial({
      brand,
      product: confirmation.product,
      tone: "failed",
      heading: "Payment was not completed",
      paragraphs: [
        `Offer reference: ${confirmation.offerRef}`,
        "Checkout was cancelled before a payment was confirmed. Nothing has been recorded as paid for this attempt.",
        "You can return to your accepted offer when you are ready. If a payment already succeeded in Checkout, do not start another one — refresh this page instead.",
      ],
      links: offerLinks([{ href: journeyHref(confirmation.product, `/portal/onboarding/offer/${confirmation.offerRef}`), label: "Return to accepted offer" }]),
      refresh: true,
      offerRef: confirmation.offerRef,
      amountLabel,
    })
  }

  return baseCommercial({
    brand,
    product: confirmation.product,
    tone: "pending",
    heading: "Payment is being confirmed",
    paragraphs: [
      `Offer reference: ${confirmation.offerRef}`,
      confirmation.message || COMMERCIAL_VERIFICATION_MESSAGE,
      "This usually finishes within a few minutes. You will not be charged again for a payment that has already succeeded.",
    ],
    links: offerLinks([
      { href: journeyHref(confirmation.product, "/portal/onboarding"), label: "Open setup progress" },
      { href: "/portal/payments", label: "Open billing" },
    ]),
    refresh: true,
    offerRef: confirmation.offerRef,
    amountLabel,
  })
}
