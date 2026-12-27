import { notFound } from "next/navigation"
import { ServiceView } from "../[reference]/service/service-view"
import type { PaymentOrder } from "@/lib/portal/payments/parse"
import type { CustomerCaseService, ServiceAgreement, ServiceQuote } from "@/lib/portal/service/parse"

export const metadata = { title: "Service quotation visual" }

const acceptedAt = "2026-10-02T12:00:00.000Z"
const validUntil = "2026-11-01T12:00:00.000Z"

function quote(overrides: Partial<ServiceQuote> = {}): ServiceQuote {
  return {
    reference: "QT-26-QATEST",
    serviceName: "Managed Review",
    scope: "We manage the authorised case work for this location.",
    exclusions: "Google decisions stay outside this quotation.",
    successDefinition: "Success means the identified review is no longer publicly visible after two verification checks.",
    standardAmountMinor: 14900,
    discountAmountMinor: 0,
    quotedAmountMinor: 14900,
    taxAmountMinor: 0,
    totalAmountMinor: 14900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    paymentTiming: "The success fee is payable only after the contractually defined and verified successful removal.",
    validUntil,
    termsReference: "The service terms sent with this quote apply.",
    serviceCode: "MANAGED_REVIEW",
    paymentModel: "SUCCESS_FEE",
    commercialAgreementVersion: "PS-2026-10-14.2",
    commercialAgreementHash: "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4",
    commercialAgreementBody: "Managed Review paid-service agreement for this location.",
    commercialAgreementReady: true,
    status: "accepted",
    orderReference: "SO-26-QATEST",
    acceptedAt,
    paymentNext: null,
    canAccept: false,
    ...overrides,
  }
}

function agreement(overrides: Partial<ServiceAgreement> = {}): ServiceAgreement {
  return {
    title: "ProfileRelaunch Service Agreement",
    body: "The complete agreement body the customer must read before agreeing.",
    scope: "This agreement covers only the case described here.",
    versionNumber: 2,
    status: "accepted",
    acceptedAt,
    canAccept: false,
    canDecline: false,
    ...overrides,
  }
}

function order(overrides: Partial<PaymentOrder> = {}): PaymentOrder {
  return {
    orderRef: "SO-26-QATEST",
    serviceName: "Managed Review",
    amountMinor: 14900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    taxAmountMinor: 0,
    paymentModel: "SUCCESS_FEE",
    paymentMethodSaved: false,
    consent: { recorded: true, text: null },
    consentOfferText: null,
    obligations: [{
      kind: "success_fee",
      state: "DUE",
      amountMinor: 14900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      invoice: null,
    }],
    receipts: [],
    ...overrides,
  }
}

function service(overrides: Partial<CustomerCaseService> = {}): CustomerCaseService {
  return {
    found: true,
    case: {
      reference: "RV-26-QATEST",
      businessName: "North Harbour Clinic",
      locationName: "High Street",
      serviceTrack: "MANAGED",
    },
    quote: quote(),
    serviceAgreement: agreement(),
    casePermission: agreement({
      title: "Case management permission",
      body: "This permission lets ProfileRelaunch manage this case only.",
      scope: "The permission is limited to the stored case scope.",
    }),
    actions: [],
    googleAccess: null,
    ...overrides,
  }
}

export default async function ServiceVisualPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const query = await searchParams
  const state = typeof query.state === "string" ? query.state : "complete"
  const label = "Sample for layout review. Isolated DEV fixture RV-26-QATEST. Not Meadow. Not a customer record."

  if (state === "pending") {
    return (
      <>
        <p className="ty-fine">{label}</p>
        <ServiceView
          service={service({
            serviceAgreement: null,
            casePermission: null,
          })}
          workStage="AUTHORIZATION_REQUIRED"
        />
      </>
    )
  }

  if (state === "outstanding") {
    return (
      <>
        <p className="ty-fine">{label}</p>
        <ServiceView
          service={service({
            serviceAgreement: agreement({ status: "review", canAccept: true, canDecline: true, acceptedAt: null }),
            casePermission: agreement({
              title: "Case management permission",
              body: "This permission lets ProfileRelaunch manage this case only.",
              scope: "The permission is limited to the stored case scope.",
              status: "review",
              canAccept: false,
              canDecline: false,
              acceptedAt: null,
            }),
            actions: [{ selector: `ca-${"ab".repeat(32)}`, kind: "service_agreement", target: null }],
          })}
          workStage="AUTHORIZATION_REQUIRED"
        />
      </>
    )
  }

  if (state === "paid") {
    return (
      <>
        <p className="ty-fine">{label}</p>
        <ServiceView
          service={service()}
          workStage="PREPARATION"
          paymentsLoaded
          paymentOrder={order({
            obligations: [{
              kind: "success_fee",
              state: "PAID",
              amountMinor: 14900,
              currency: "GBP",
              taxBehaviour: "NOT_APPLICABLE",
              taxAmountMinor: 0,
              invoice: { status: "PAID", hostedAvailable: false },
            }],
            receipts: [{
              selector: `rc-${"ab".repeat(32)}`,
              amountMinor: 14900,
              currency: "GBP",
              taxBehaviour: "NOT_APPLICABLE",
              taxAmountMinor: 0,
              paidAt: "2026-10-03T12:00:00.000Z",
            }],
          })}
        />
      </>
    )
  }

  if (state === "failed") {
    return (
      <>
        <p className="ty-fine">{label}</p>
        <ServiceView
          service={service()}
          workStage="PREPARATION"
          paymentsLoaded
          paymentOrder={order({
            obligations: [{
              kind: "success_fee",
              state: "FAILED",
              amountMinor: 14900,
              currency: "GBP",
              taxBehaviour: "NOT_APPLICABLE",
              taxAmountMinor: 0,
              invoice: { status: "ISSUED", hostedAvailable: true },
            }],
          })}
        />
      </>
    )
  }

  if (state === "voided") {
    return (
      <>
        <p className="ty-fine">{label}</p>
        <ServiceView
          service={service()}
          workStage="PREPARATION"
          paymentsLoaded
          paymentOrder={order({
            obligations: [{
              kind: "success_fee",
              state: "VOID",
              amountMinor: 14900,
              currency: "GBP",
              taxBehaviour: "NOT_APPLICABLE",
              taxAmountMinor: 0,
              invoice: { status: "VOID", hostedAvailable: false },
            }],
          })}
        />
      </>
    )
  }

  if (state === "unearned") {
    return (
      <>
        <p className="ty-fine">{label}</p>
        <ServiceView
          service={service()}
          workStage="PREPARATION"
          paymentsLoaded
          paymentOrder={order()}
        />
      </>
    )
  }

  return (
    <>
      <p className="ty-fine">{label}</p>
      <ServiceView service={service()} workStage="PREPARATION" />
    </>
  )
}
