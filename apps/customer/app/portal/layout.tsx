import { Suspense } from "react"
import { headers } from "next/headers"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { loadCommercialProducts } from "@/lib/portal/products/queries"
import { telloyaNavPhaseFromCommercial, type TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"
import { PortalChrome } from "./portal-chrome"

function telloyaAppPath(pathname: string) {
  return pathname === "/portal/telloya"
    || pathname.startsWith("/portal/telloya/")
    || pathname === "/portal/onboarding/setup"
    || pathname.startsWith("/portal/onboarding/setup/")
}

/**
 * Visual shell for /portal. Later data pages must still check the portal
 * session and their own authorisation. This layout is not that boundary.
 * My Products does not inherit Recovery or Guard navigation.
 *
 * Telloya navigation uses the commercial entitlement when the customer is
 * on a Telloya screen. Visual fixtures stay on the labelled preview routes.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const pathname = (await headers()).get("x-customer-pathname") ?? ""
  let telloyaPhase: TelloyaNavPhase = "unknown"
  if (productsHubEnabled() && telloyaAppPath(pathname) && !pathname.includes("/visual")) {
    const commercial = await loadCommercialProducts()
    telloyaPhase = telloyaNavPhaseFromCommercial(commercial)
  }
  return (
    <Suspense fallback={<div className="portal-shell"><div className="portal-private">{children}</div></div>}>
      <PortalChrome hub={productsHubEnabled()} telloyaPhase={telloyaPhase}>{children}</PortalChrome>
    </Suspense>
  )
}
