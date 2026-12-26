import { publishedPackReferences } from "@/lib/portal/cases/model"
import type { AmountDueToday } from "@/lib/portal/cases/model"
import type { CustomerDashboard } from "@/lib/portal/cases/parse"
import { loadCustomerDashboard } from "@/lib/portal/cases/queries"
import { loadCustomerDocuments } from "@/lib/portal/documents/queries"
import { loadPortalHeaderName } from "@/lib/portal/account/header"
import { amountDueTodayFromPayments } from "@/lib/portal/payments/model"
import { loadCustomerPayments } from "@/lib/portal/payments/queries"

export type RecoveryHomeLoad =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | {
      status: "ready"
      dashboard: CustomerDashboard
      accountName: string | null
      publishedPackRefs: readonly string[]
      amountDue: AmountDueToday
    }

/**
 * Shared Recovery dashboard load for `/portal` and `/portal/recovery`.
 * Pack availability is always the published Guided pack list. Each route
 * still handles `unauthenticated` itself. Amount due comes from the
 * payments projection, never from missing attention items.
 */
export async function loadAuthenticatedRecoveryHome(): Promise<RecoveryHomeLoad> {
  const loaded = await loadCustomerDashboard()
  if (loaded.status === "unauthenticated") return { status: "unauthenticated" }
  if (loaded.status === "unavailable") return { status: "unavailable" }
  const [documents, payments] = await Promise.all([loadCustomerDocuments(), loadCustomerPayments()])
  if (documents.status === "unauthenticated" || payments.status === "unauthenticated") {
    return { status: "unauthenticated" }
  }
  const publishedPackRefs = documents.status === "ready"
    ? publishedPackReferences(documents.documents.documents)
    : []
  const amountDue = amountDueTodayFromPayments(payments.status === "ready" ? payments.payments : null)
  const accountName = await loadPortalHeaderName()
  return {
    status: "ready",
    dashboard: loaded.dashboard,
    accountName,
    publishedPackRefs,
    amountDue,
  }
}
