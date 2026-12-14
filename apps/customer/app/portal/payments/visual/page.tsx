import { notFound } from "next/navigation"
import type { CommercialBillingSubscription } from "@/lib/portal/payments/commercial-billing"
import { PaymentsView } from "../payments-view"

export const metadata = { title: "Payments visual" }

const billing: CommercialBillingSubscription = {
  offerRef: "VC-26-HBRBK2",
  product: "Telloya",
  planTier: "Basic",
  businessName: "Harbour Bakery",
  amountMinor: 4900,
  currency: "GBP",
  cadence: "MONTH",
  state: "ACTIVE",
  requestedCancelAtPeriodEnd: false,
  cancelAtPeriodEnd: false,
  periodStart: "2026-12-02T18:44:33.000Z",
  periodEnd: "2027-01-02T18:44:33.000Z",
}

const states: Record<string, CommercialBillingSubscription> = {
  active: billing,
  attention: { ...billing, state: "PAST_DUE" },
  requested: { ...billing, requestedCancelAtPeriodEnd: true },
  confirmed: { ...billing, state: "CANCEL_AT_PERIOD_END", cancelAtPeriodEnd: true },
  ended: { ...billing, state: "CANCELED" },
}

export default async function PaymentsVisualPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const query = await searchParams
  const state = typeof query.state === "string" ? query.state : "active"
  const item = states[state] ?? states.active
  return (
    <PaymentsView
      cases={[]}
      focused={false}
      commercialBilling={[item]}
      commercialReceipts={state === "ended" ? [] : [{
        selector: `cm-${"ab".repeat(32)}`,
        transactionRef: "CM-26-8E894A",
        product: "Telloya",
        planTier: "Basic",
        amountMinor: 4900,
        currency: "GBP",
        paidAt: "2026-12-02T18:44:33.000Z",
        recordedAt: "2026-12-02T18:44:33.000Z",
        businessName: "Harbour Bakery",
      }]}
    />
  )
}
