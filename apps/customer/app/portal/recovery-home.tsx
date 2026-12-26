import { redirect } from "next/navigation"
import { loadPortalHeaderName } from "@/lib/portal/account/header"
import { publishedPackReferences } from "@/lib/portal/cases/model"
import { loadCustomerDashboard } from "@/lib/portal/cases/queries"
import { loadCustomerDocuments } from "@/lib/portal/documents/queries"
import { PortalHome, PortalUnavailable } from "./portal-home"

/**
 * Authenticated Recovery dashboard. `/portal` and `/portal/recovery` both
 * use this so pack availability is always the published Guided pack list.
 */
export async function renderAuthenticatedRecoveryHome(context?: string) {
  const loaded = await loadCustomerDashboard()
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "unavailable") return <PortalUnavailable />
  const documents = await loadCustomerDocuments()
  if (documents.status === "unauthenticated") redirect("/login")
  const publishedPackRefs = documents.status === "ready"
    ? publishedPackReferences(documents.documents.documents)
    : []
  const accountName = await loadPortalHeaderName()
  return (
    <PortalHome
      dashboard={loaded.dashboard}
      accountName={accountName}
      publishedPackRefs={publishedPackRefs}
      context={context}
    />
  )
}
