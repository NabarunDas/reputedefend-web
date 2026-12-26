import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { loadCustomerCases } from "@/lib/portal/cases/queries"
import { PermissionsUnavailable, PermissionsView } from "./permissions-view"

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
  return <PermissionsView page={loaded.page} />
}
