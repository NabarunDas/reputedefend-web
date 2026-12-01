import { notFound } from "next/navigation"
import type { AcceptedOffer, ReadyOffer } from "@/lib/portal/onboarding/offer-types"
import { OfferView } from "../[selector]/offer-view"

/**
 * Local visual QA surface for the commercial offer acceptance experience.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Offer visual" }

type State = "ready" | "accepted" | "blocked"

function fixture(state: State): ReadyOffer | AcceptedOffer | {
  status: "withdrawn"
  offerRef: string
  product: "Telloya"
  businessName: string
  nextStep: string
} {
  const ready: ReadyOffer = {
    status: "ready",
    offerRef: "VC-26-W6WUPJ",
    offerVersion: 2,
    product: "Telloya",
    businessName: "ABC Plumbing",
    locations: ["Workshop"],
    guardLocations: [],
    services: ["Telloya"],
    priceMinor: 4900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    taxMinor: null,
    totalMinor: 4900,
    cadence: "MONTH",
    recurring: true,
    agreement: {
      title: "Telloya service agreement",
      body: [
        "## Formation",
        "",
        "This agreement covers the named Telloya service for the selected locations only.",
        "",
        "## Your obligations",
        "",
        "You must keep contact details accurate and **authorise** call handling for the business.",
        "",
        "- Keep the forwarding number reachable",
        "- Review missed-call outcomes regularly",
        "",
        "## Fees",
        "",
        "The recurring charge is the approved plan price for included minutes. Additional usage is charged only when you opt in and set a monthly spending cap.",
      ].join("\n"),
      cancellation: "Cancel in writing before the next billing date.",
      versionRef: "TELLOYA-TERMS-1",
      confirmations: [
        { key: "business_authority", label: "I can accept this offer for the business." },
      ],
    },
    conditions: {
      tier: "Basic",
      includedMinutes: 120,
      minutesRollover: false,
      baseAmountMinor: 4900,
      guardIncluded: false,
      guardUnitMinor: 999,
      guardQuantity: 0,
      overagePermitted: true,
      overageRateMinor: 25,
    },
    nextStep: "Accept the agreement to record this offer. Payment and service setup follow separately.",
  }

  if (state === "blocked") {
    return {
      status: "withdrawn",
      offerRef: ready.offerRef,
      product: "Telloya",
      businessName: ready.businessName,
      nextStep: "This offer cannot be accepted from this page.",
    }
  }

  if (state === "accepted") {
    const { offerVersion: _offerVersion, ...priced } = ready
    const accepted: AcceptedOffer = {
      ...priced,
      status: "accepted",
      acceptedAt: "2026-11-03T12:00:00.000Z",
      conditions: {
        ...ready.conditions,
        overageOptIn: false,
        overageCapMinor: null,
      },
      payment: {
        state: "preparing",
        cadence: "MONTH",
        totalMinor: ready.totalMinor,
        guardChargeMinor: null,
      },
    }
    return accepted
  }

  return ready
}

export default async function OfferVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const requested = params.state
  const state: State = requested === "accepted" || requested === "blocked" ? requested : "ready"
  return (
    <OfferView
      offer={fixture(state)}
      acceptEnabled={state === "ready"}
      paymentAction={state === "accepted"}
      amendmentEnabled={state === "ready"}
    />
  )
}
