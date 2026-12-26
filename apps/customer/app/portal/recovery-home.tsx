import { publishedPackReferences } from "@/lib/portal/cases/model"
import type { CustomerDashboard } from "@/lib/portal/cases/parse"
import { loadCustomerDashboard } from "@/lib/portal/cases/queries"
import { loadCustomerDocuments } from "@/lib/portal/documents/queries"
import { loadPortalHeaderName } from "@/lib/portal/account/header"

export type RecoveryHomeLoad =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | {
      status: "ready"
      dashboard: CustomerDashboard
      accountName: string | null
      publishedPackRefs: readonly string[]
    }

/**
 * Shared Recovery dashboard load for `/portal` and `/portal/recovery`.
 * Pack availability is always the published Guided pack list. Each route
 * still handles `unauthenticated` itself.
 */
export async function loadAuthenticatedRecoveryHome(): Promise<RecoveryHomeLoad> {
  const loaded = await loadCustomerDashboard()
  if (loaded.status === "unauthenticated") return { status: "unauthenticated" }
  if (loaded.status === "unavailable") return { status: "unavailable" }
  const documents = await loadCustomerDocuments()
  if (documents.status === "unauthenticated") return { status: "unauthenticated" }
  const publishedPackRefs = documents.status === "ready"
    ? publishedPackReferences(documents.documents.documents)
    : []
  const accountName = await loadPortalHeaderName()
  return {
    status: "ready",
    dashboard: loaded.dashboard,
    accountName,
    publishedPackRefs,
  }
}
