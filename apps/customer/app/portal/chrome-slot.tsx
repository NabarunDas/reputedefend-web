import { resolvePortalChromeDecision } from "@/lib/portal/chrome-decision"
import { PortalChromeSync } from "./portal-chrome-sync"

/** Fresh server decision for this navigation. React cache() stays request-scoped. */
export async function PortalChromeSlot() {
  const decision = await resolvePortalChromeDecision()
  return <PortalChromeSync decision={decision} />
}
