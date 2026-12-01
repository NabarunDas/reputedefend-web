"use client"

import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { PortalIdleGuard } from "./idle-guard"
import { PortalNav } from "./portal-nav"
import { ProductSwitch } from "./product-switch"
import { selectPortalShell, workspaceHeading } from "./portal-shell"
import { SignOutButton } from "./sign-out-button"

/**
 * Route-aware portal chrome. Session checks stay in each page. This only
 * chooses which navigation the customer sees, using the path already known
 * on the server so the Recovery tabs do not appear on My Products.
 */
export function PortalChrome({ hub, children }: { hub: boolean; children: ReactNode }) {
  const pathname = usePathname() ?? ""
  // Dev visual fixtures mirror the hub-on product chrome even when the hub
  // flag is off locally, so offer/product QA does not inherit Recovery tabs.
  const visualFixture = process.env.NODE_ENV !== "production"
    && (pathname === "/portal/products/visual" || pathname === "/portal/onboarding/offer/visual")
  const shell = selectPortalShell(pathname, hub || visualFixture)
  const heading = workspaceHeading(pathname, shell)
  const navMode = shell === "guard" || shell === "recovery" || shell === "account"
    ? shell
    : shell === "onboarding"
      ? "account"
      : "legacy"
  const workspace = shell === "recovery" || shell === "guard" || shell === "account" || shell === "onboarding" || shell === "telloya"
  const telloyaWorkspace = shell === "telloya"
  // Offer acceptance owns the compact Telloya bar (Switch + no duplicate Sign out / Recovery nav).
  // Setup progress and handover keep standard chrome until the broader portal transformation owns them.
  const offerSurface = pathname.startsWith("/portal/onboarding/offer/")

  return (
    <div className={shell === "launcher" ? "portal-shell portal-shell-launcher" : telloyaWorkspace ? "portal-shell portal-shell-telloya" : "portal-shell"}>
      {shell === "launcher" ? null : (
        <div className="portal-bar">
          <div className="portal-context">
            <div className="portal-context-copy">
              {heading.product ? <p className="portal-context-product">{heading.product}</p> : null}
              <p className="portal-context-title">{heading.destination}</p>
            </div>
            <div className="portal-context-actions">
              {workspace && !visualFixture ? <ProductSwitch /> : null}
              {offerSurface ? null : <SignOutButton />}
            </div>
          </div>
          {offerSurface ? null : <PortalNav mode={navMode} />}
        </div>
      )}
      {visualFixture ? null : <PortalIdleGuard />}
      <div className="portal-private">{children}</div>
    </div>
  )
}
