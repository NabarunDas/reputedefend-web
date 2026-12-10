import { productsHubEnabled } from "@/lib/portal/products-hub"
import { resolvePortalChromeDecision } from "@/lib/portal/chrome-decision"
import { PortalChrome } from "./portal-chrome"

/**
 * Visual shell for /portal. Later data pages must still check the portal
 * session and their own authorisation. This layout is not that boundary.
 * The product shell is resolved before paint and stays mounted. Page loading
 * is the content-area state in loading.tsx.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const decision = await resolvePortalChromeDecision()
  return <PortalChrome hub={productsHubEnabled()} decision={decision}>{children}</PortalChrome>
}
