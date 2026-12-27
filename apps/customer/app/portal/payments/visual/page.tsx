import { notFound } from "next/navigation"
import type { CommercialBillingSubscription } from "@/lib/portal/payments/commercial-billing"
import type { PaymentCase } from "@/lib/portal/payments/parse"
import { PaymentsView } from "../payments-view"

export const metadata = { title: "Payments visual" }

function recoveryCase(overrides: Partial<PaymentCase> & { reference: string; serviceName: string; amountMinor: number; paymentModel: "UPFRONT" | "SUCCESS_FEE" }): PaymentCase {
  const { serviceName, amountMinor, paymentModel, reference, ...rest } = overrides
  return {
    reference,
    businessName: rest.businessName ?? "Harbour Bakery",
    locationName: rest.locationName ?? "High Street",
    serviceTrack: paymentModel === "SUCCESS_FEE" ? "MANAGED" : "GUIDED",
    orders: [{
      orderRef: `SO-26-${reference.slice(-6)}`,
      serviceName,
      amountMinor,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      paymentModel,
      paymentMethodSaved: false,
      consent: paymentModel === "SUCCESS_FEE" ? { recorded: true, text: null } : null,
      consentOfferText: null,
      obligations: paymentModel === "UPFRONT"
        ? [{
          kind: "upfront",
          state: "DUE",
          amountMinor,
          currency: "GBP",
          taxBehaviour: "NOT_APPLICABLE",
          taxAmountMinor: 0,
          invoice: null,
        }]
        : [],
      receipts: [],
    }],
    actions: paymentModel === "UPFRONT"
      ? [{ kind: "guided_payment", orderRef: `SO-26-${reference.slice(-6)}`, selector: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]
      : [],
    ...rest,
  }
}

const recoveryCases: PaymentCase[] = [
  recoveryCase({
    reference: "PR-26-ABCDEF",
    businessName: "Harbour Bakery",
    serviceName: "Guided Relaunch",
    amountMinor: 9900,
    paymentModel: "UPFRONT",
  }),
  recoveryCase({
    reference: "RV-26-KVCR8E",
    businessName: "Meadow Test Clinic",
    locationName: null,
    serviceName: "Managed Review",
    amountMinor: 19900,
    paymentModel: "SUCCESS_FEE",
  }),
]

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
  if (state === "recovery") {
    return <PaymentsView cases={recoveryCases} focused={false} />
  }
  if (state === "recovery-empty") {
    return (
      <PaymentsView
        cases={[{
          reference: "PR-26-ABCDEF",
          businessName: "Harbour Bakery",
          locationName: "High Street",
          serviceTrack: "GUIDED",
          orders: [],
          actions: [],
        }]}
        focused={false}
      />
    )
  }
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
