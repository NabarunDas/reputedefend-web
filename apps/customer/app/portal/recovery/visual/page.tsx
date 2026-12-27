import { notFound } from "next/navigation"
import type { CustomerCaseRow } from "@/lib/portal/cases/parse"
import { amountDueTodayFromPayments } from "@/lib/portal/payments/model"
import type { CustomerPayments, PaymentCase } from "@/lib/portal/payments/parse"
import { PortalHome } from "../../portal-home"

export const metadata = { title: "Recovery dashboard visual" }

const submittedAt = "2026-10-08T12:00:00.000Z"

function row(overrides: Partial<CustomerCaseRow> = {}): CustomerCaseRow {
  return {
    reference: "PR-26-ABCDEF",
    caseType: "PROFILE_RECOVERY",
    serviceTrack: "GUIDED",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    status: "UNDER_REVIEW",
    workStage: "EVIDENCE_COLLECTION",
    submittedAt,
    closedAt: null,
    attentionItems: [],
    ...overrides,
  }
}

function guidedDue(reference: string, businessName: string, amountMinor: number): PaymentCase {
  return {
    reference,
    businessName,
    locationName: "High Street",
    serviceTrack: "GUIDED",
    orders: [{
      orderRef: "SO-26-ABCDEF",
      serviceName: "Guided Relaunch",
      amountMinor,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      paymentModel: "UPFRONT",
      paymentMethodSaved: false,
      consent: null,
      consentOfferText: null,
      obligations: [{
        kind: "upfront",
        state: "DUE",
        amountMinor,
        currency: "GBP",
        taxBehaviour: "NOT_APPLICABLE",
        taxAmountMinor: 0,
        invoice: null,
      }],
      receipts: [],
    }],
    actions: [],
  }
}

function managedAccepted(reference: string, businessName: string, serviceName: string): PaymentCase {
  return {
    reference,
    businessName,
    locationName: null,
    serviceTrack: "MANAGED",
    orders: [{
      orderRef: "SO-26-MANAGE",
      serviceName,
      amountMinor: 19900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      taxAmountMinor: 0,
      paymentModel: "SUCCESS_FEE",
      paymentMethodSaved: false,
      consent: { recorded: true, text: null },
      consentOfferText: null,
      obligations: [],
      receipts: [],
    }],
    actions: [],
  }
}

export default async function RecoveryVisualPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const query = await searchParams
  const state = typeof query.state === "string" ? query.state : "agreement"
  if (state === "missing") notFound()
  const attention = row({
    attentionItems: [{ code: "EVIDENCE_REQUIRED", dueAt: "2026-10-20T12:00:00.000Z" }],
  })
  const closed = row({
    reference: "PR-26-OLDONE",
    status: "CLOSED",
    workStage: "FINISHED",
    closedAt: "2026-10-09T12:00:00.000Z",
    attentionItems: [],
  })
  const agreement = row({
    reference: "RV-26-KVCR8E",
    caseType: "REVIEW_PROTECTION",
    serviceTrack: "MANAGED",
    businessName: "Meadow Test Clinic",
    locationName: null,
    attentionItems: [{ code: "SERVICE_AGREEMENT", expiresAt: "2026-10-20T12:00:00.000Z" }],
  })
  const permission = row({
    reference: "PR-26-PERM2S",
    serviceTrack: "MANAGED",
    businessName: "North Yard",
    attentionItems: [{ code: "CASE_PERMISSION", expiresAt: "2026-10-20T12:00:00.000Z" }],
  })
  const sameName = row({
    reference: "PR-26-OTHER2",
    businessName: "Harbour Bakery",
    attentionItems: [],
  })
  const incompleteHistory = {
    summary: { activeCases: 1, attentionCases: 1, previousCases: 4 },
    attentionCases: [agreement],
    recentCases: [agreement],
  }
  const payments: Record<string, CustomerPayments> = {
    agreement: { cases: [managedAccepted("RV-26-KVCR8E", "Meadow Test Clinic", "Managed Review")] },
    permission: { cases: [managedAccepted("PR-26-PERM2S", "North Yard", "Managed Relaunch")] },
    due: { cases: [guidedDue("PR-26-ABCDEF", "Harbour Bakery", 9900)] },
    mixed: {
      cases: [
        guidedDue("PR-26-ABCDEF", "Harbour Bakery", 9900),
        managedAccepted("RV-26-KVCR8E", "Meadow Test Clinic", "Managed Review"),
      ],
    },
    empty: { cases: [] },
  }
  if (state === "empty") {
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={{ summary: { activeCases: 0, attentionCases: 0, previousCases: 0 }, attentionCases: [], recentCases: [] }}
          accountName="Alex Morgan"
          amountDue={amountDueTodayFromPayments(payments.empty)}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  if (state === "due") {
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={{
            summary: { activeCases: 1, attentionCases: 1, previousCases: 0 },
            attentionCases: [row({ attentionItems: [{ code: "GUIDED_PAYMENT", expiresAt: "2026-10-20T12:00:00.000Z" }] })],
            recentCases: [],
          }}
          accountName="Alex Morgan"
          amountDue={amountDueTodayFromPayments(payments.due)}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  if (state === "permission") {
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={{
            summary: { activeCases: 1, attentionCases: 1, previousCases: 0 },
            attentionCases: [permission],
            recentCases: [],
          }}
          accountName="Alex Morgan"
          amountDue={amountDueTodayFromPayments(payments.permission)}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  if (state === "featured") {
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={{
            summary: { activeCases: 2, attentionCases: 1, previousCases: 0 },
            attentionCases: [attention],
            recentCases: [attention, sameName],
          }}
          accountName="Alex Morgan"
          amountDue={amountDueTodayFromPayments(payments.empty)}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  if (state === "history") {
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={incompleteHistory}
          accountName="Alex Morgan"
          amountDue={amountDueTodayFromPayments(payments.agreement)}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  if (state === "reviewing") {
    const reviewing = row({
      attentionItems: [],
      workStage: "EVIDENCE_COLLECTION",
    })
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={{
            summary: { activeCases: 1, attentionCases: 0, previousCases: 0 },
            attentionCases: [],
            recentCases: [reviewing],
          }}
          accountName="Alex Morgan"
          amountDue={amountDueTodayFromPayments(payments.empty)}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  if (state === "setup") {
    const setup = row({
      reference: "RV-26-QATEST",
      caseType: "REVIEW_PROTECTION",
      serviceTrack: "MANAGED",
      businessName: "North Harbour Clinic",
      locationName: "High Street",
      workStage: "AUTHORIZATION_REQUIRED",
      attentionItems: [],
    })
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={{
            summary: { activeCases: 1, attentionCases: 0, previousCases: 0 },
            attentionCases: [],
            recentCases: [setup],
          }}
          accountName="Alex Morgan"
          amountDue={amountDueTodayFromPayments({ cases: [managedAccepted("RV-26-QATEST", "North Harbour Clinic", "Managed Review")] })}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  if (state === "evidence") {
    return (
      <>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <PortalHome
          dashboard={{
            summary: { activeCases: 1, attentionCases: 1, previousCases: 1 },
            attentionCases: [attention],
            recentCases: [attention, closed],
          }}
          accountName="Alex Morgan"
          publishedPackRefs={["PR-26-ABCDEF"]}
          amountDue={amountDueTodayFromPayments(payments.empty)}
          context="Recovery & Review Support / Dashboard"
        />
      </>
    )
  }
  return (
    <>
      <p className="ty-fine">Sample for layout review. Not a customer record.</p>
      <PortalHome
        dashboard={{
          summary: { activeCases: 1, attentionCases: 1, previousCases: 0 },
          attentionCases: [agreement],
          recentCases: [],
        }}
        accountName="Alex Morgan"
        amountDue={amountDueTodayFromPayments(payments.agreement)}
        context="Recovery & Review Support / Dashboard"
      />
    </>
  )
}
