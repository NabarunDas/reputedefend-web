import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { loadCustomerCases } from "@/lib/portal/cases/queries"
import { loadCustomerCaseService } from "@/lib/portal/service/queries"
import { PermissionsUnavailable, PermissionsView, type PermissionRecords } from "./permissions-view"

export const metadata = { title: "Permissions" }

export default async function PermissionsPage() {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  const loaded = await loadCustomerCases({ view: "active", before: null, reference: null })
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "unavailable") return <PermissionsUnavailable />
  const records: Record<string, PermissionRecords> = {}
  await Promise.all(loaded.page.cases.map(async row => {
    const service = await loadCustomerCaseService(row.reference)
    records[row.reference] = service.status === "ready"
      ? {
        loaded: true,
        agreement: service.service.serviceAgreement,
        permission: service.service.casePermission,
        google: service.service.googleAccess,
      }
      : { loaded: false, agreement: null, permission: null }
  }))
  return <PermissionsView page={loaded.page} records={records} />
}
