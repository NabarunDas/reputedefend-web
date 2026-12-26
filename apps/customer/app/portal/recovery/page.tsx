import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { renderAuthenticatedRecoveryHome } from "../recovery-home"

export const metadata = { title: "Recovery & Reviews" }

export default async function RecoveryPage() {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  return renderAuthenticatedRecoveryHome("Recovery & Review Support / Dashboard")
}
