import { productsHubEnabled } from "@/lib/portal/products-hub"
import { resolvePortalChromeDecision } from "@/lib/portal/chrome-decision"
import { PortalChrome } from "./portal-chrome"

/**
 * Visual shell for /portal. Later data pages must still check the portal
 * session and their own authorisation. This layout is not that boundary.
 * The shell stays mounted. The @decision slot supplies a fresh server
 * decision on each navigation. Page loading is loading.tsx.
 */
export default async function PortalLayout({
  children,
  decision: decisionSlot = null,
}: {
  children: React.ReactNode
  decision?: React.ReactNode
}) {
  const decision = await resolvePortalChromeDecision()
  return (
    <PortalChrome hub={productsHubEnabled()} decision={decision}>
      {decisionSlot}
      {children}
    </PortalChrome>
  )
}
