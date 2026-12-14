import { notFound } from "next/navigation"
import type { CommercialBillingException } from "@/lib/payments/commercial-exceptions"
import { PageHeader } from "../../ui"
import { CommercialExceptionsPanel } from "../commercial-exceptions"

export const metadata = { title: "Money visual" }

const shared = {
  offerRef: "VC-26-HBRBK2",
  businessName: "Harbour Bakery",
  state: "PAST_DUE",
  amountMinor: 4900,
  currency: "GBP",
  periodEnd: "2027-01-02T18:44:33.000Z",
  requestedCancelAtPeriodEnd: false,
  cancelAtPeriodEnd: false,
  locationName: null,
  deadLetterCount: null,
}

const fixtures: Record<string, CommercialBillingException[]> = {
  attention: [{ ...shared, kind: "payment_needs_attention" }],
  requested: [{
    ...shared,
    kind: "cancellation_requested",
    state: "ACTIVE",
    requestedCancelAtPeriodEnd: true,
  }],
  confirmed: [{
    ...shared,
    kind: "cancellation_confirmed",
    state: "CANCEL_AT_PERIOD_END",
    cancelAtPeriodEnd: true,
  }],
  suspended: [{
    ...shared,
    kind: "service_suspended",
    state: "ACTIVE",
    locationName: "High Street",
  }],
}

export default async function MoneyVisualPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const query = await searchParams
  const state = typeof query.state === "string" ? query.state : "attention"
  return <section className="page">
    <PageHeader title="Money" description="Synthetic commercial billing exceptions. This fixture does not read a subscription and cannot mark a payment paid." />
    <CommercialExceptionsPanel exceptions={fixtures[state] ?? fixtures.attention} />
  </section>
}
