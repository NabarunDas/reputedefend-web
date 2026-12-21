import { notFound } from "next/navigation"
import type { AcceptedOffer, ReadyOffer } from "@/lib/portal/onboarding/offer-types"
import {
  telloyaHostedApprovedAgreementBody,
  telloyaHostedApprovedAgreementCancellation,
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementTitle,
  telloyaHostedApprovedAgreementVersionRef,
} from "../../../../../../../lib/commercial/telloya-hosted-approved-agreement"
import {
  telloyaProposedAgreementBody,
  telloyaProposedAgreementCancellation,
  telloyaProposedAgreementConfirmations,
  telloyaProposedAgreementTitle,
  telloyaProposedAgreementVersionRef,
} from "../../../../../../../lib/commercial/telloya-proposed-connection-agreement"
import { OfferView } from "../[selector]/offer-view"

/**
 * Local visual QA surface for the commercial offer acceptance experience.
 * Available only while Next is running in development. Not linked from the app.
 * Historic ready/mbn states use hosted -B. connection/connection-mbn use approved -C.
 */
export const metadata = { title: "Offer visual" }

type State = "ready" | "mbn" | "connection" | "connection-mbn" | "guard" | "accepted" | "paid" | "blocked" | "expired" | "superseded"

function fixture(state: State): ReadyOffer | AcceptedOffer | {
  status: "withdrawn" | "expired" | "superseded"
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
      title: telloyaHostedApprovedAgreementTitle,
      body: telloyaHostedApprovedAgreementBody,
      cancellation: telloyaHostedApprovedAgreementCancellation,
      versionRef: telloyaHostedApprovedAgreementVersionRef,
      confirmations: telloyaHostedApprovedAgreementConfirmations.map(item => ({ ...item })),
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

  if (state === "mbn" || state === "connection" || state === "connection-mbn") {
    const connection = state === "connection" || state === "connection-mbn"
    const managed = state === "mbn" || state === "connection-mbn"
    return {
      ...ready,
      offerRef: managed ? "VC-26-T49EBU" : ready.offerRef,
      services: managed ? ["Telloya", "Managed Business Number"] : ["Telloya"],
      priceMinor: managed ? 8899 : ready.priceMinor,
      totalMinor: managed ? 8899 : ready.totalMinor,
      agreement: connection
        ? {
          title: telloyaProposedAgreementTitle,
          body: telloyaProposedAgreementBody,
          cancellation: telloyaProposedAgreementCancellation,
          versionRef: telloyaProposedAgreementVersionRef,
          confirmations: telloyaProposedAgreementConfirmations.map(item => ({ ...item })),
        }
        : ready.agreement,
      conditions: {
        ...ready.conditions,
        ...(managed
          ? {
            tier: "Growth",
            includedMinutes: 300,
            baseAmountMinor: 7900,
            managedBusinessNumberIncluded: true,
            managedBusinessNumberMinor: 999,
            managedRoutingMinutes: 1000,
          }
          : {}),
      },
    }
  }

  if (state === "guard") {
    return {
      ...ready,
      services: ["Telloya", "Relaunch Guard"],
      priceMinor: 5899,
      totalMinor: 5899,
      locations: ["Workshop"],
      guardLocations: [{ locationId: "33333333-3333-4333-8333-333333333333", locationName: "Workshop" }],
      conditions: {
        ...ready.conditions,
        guardIncluded: true,
        guardQuantity: 1,
      },
    }
  }

  if (state === "blocked" || state === "expired" || state === "superseded") {
    return {
      status: state === "blocked" ? "withdrawn" : state,
      offerRef: ready.offerRef,
      product: "Telloya",
      businessName: ready.businessName,
      nextStep: "This offer cannot be accepted from this page.",
    }
  }

  if (state === "accepted" || state === "paid") {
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
      ...(state === "paid" ? { paymentConfirmed: true as const } : {
        payment: {
          state: "preparing" as const,
          cadence: "MONTH" as const,
          totalMinor: ready.totalMinor,
          guardChargeMinor: null,
        },
      }),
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
  const state: State = requested === "accepted"
    || requested === "paid"
    || requested === "blocked"
    || requested === "mbn"
    || requested === "connection"
    || requested === "connection-mbn"
    || requested === "guard"
    || requested === "expired"
    || requested === "superseded"
    ? requested
    : "ready"
  return (
    <OfferView
      offer={fixture(state)}
      acceptEnabled={state === "ready" || state === "mbn" || state === "connection" || state === "connection-mbn" || state === "guard"}
      paymentAction={state === "accepted"}
      amendmentEnabled={state === "ready" || state === "mbn" || state === "connection" || state === "connection-mbn" || state === "guard"}
    />
  )
}
