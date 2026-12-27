import { notFound } from "next/navigation"
import type { CustomerCaseRow } from "@/lib/portal/cases/parse"
import { PermissionsView } from "../permissions-view"

export const metadata = { title: "Permissions visual" }

const submittedAt = "2026-10-08T12:00:00.000Z"

function row(overrides: Partial<CustomerCaseRow> = {}): CustomerCaseRow {
  return {
    reference: "RV-26-QATEST",
    caseType: "REVIEW_PROTECTION",
    serviceTrack: "MANAGED",
    businessName: "North Harbour Clinic",
    locationName: "High Street",
    status: "UNDER_REVIEW",
    workStage: "AUTHORIZATION_REQUIRED",
    submittedAt,
    closedAt: null,
    attentionItems: [],
    ...overrides,
  }
}

export default async function PermissionsVisualPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const query = await searchParams
  const state = typeof query.state === "string" ? query.state : "setup"
  const cases = state === "permission"
    ? [row({ attentionItems: [{ code: "CASE_PERMISSION", expiresAt: "2026-10-20T12:00:00.000Z" }] })]
    : state === "agreement"
      ? [row({ attentionItems: [{ code: "SERVICE_AGREEMENT", expiresAt: "2026-10-20T12:00:00.000Z" }] })]
      : [row()]
  const records = Object.fromEntries(cases.map(item => [item.reference, {
    loaded: true,
    agreement: null,
    permission: null,
  }]))
  return (
    <>
      <p className="ty-fine">Sample for layout review. Not a customer record.</p>
      <PermissionsView page={{ cases, nextCursor: null }} records={records} />
    </>
  )
}
