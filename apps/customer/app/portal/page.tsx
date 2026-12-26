import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { renderAuthenticatedRecoveryHome } from "./recovery-home"

export const metadata = { title: "Customer portal" }

export default async function PortalPage() {
  if (!portalAvailable()) redirect("/")
  if (productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  return renderAuthenticatedRecoveryHome()
}
