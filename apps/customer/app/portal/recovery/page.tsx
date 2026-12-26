import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { loadAuthenticatedRecoveryHome } from "../recovery-home"
import { PortalHome, PortalUnavailable } from "../portal-home"

export const metadata = { title: "Recovery & Reviews" }

export default async function RecoveryPage() {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  const home = await loadAuthenticatedRecoveryHome()
  if (home.status === "unauthenticated") redirect("/login")
  if (home.status === "unavailable") return <PortalUnavailable />
  return (
    <PortalHome
      dashboard={home.dashboard}
      accountName={home.accountName}
      publishedPackRefs={home.publishedPackRefs}
      amountDue={home.amountDue}
      context="Recovery & Review Support / Dashboard"
    />
  )
}
