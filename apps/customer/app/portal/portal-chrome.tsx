"use client"

import { usePathname, useSearchParams } from "next/navigation"
import type { ReactNode } from "react"
import { PortalIdleGuard } from "./idle-guard"
import { PortalNav } from "./portal-nav"
import { ProductSwitch } from "./product-switch"
import { selectPortalShell, workspaceHeading } from "./portal-shell"
import { SignOutButton } from "./sign-out-button"

function telloyaVisualDestination(surface: string | null): string {
  if (surface === "calls") return "Calls"
  if (surface === "enquiries" || surface === "enquiry") return "Enquiries"
  if (surface === "usage") return "Usage"
  if (surface === "settings") return "Settings"
  return "Dashboard"
}

/**
 * Route-aware portal chrome. Session checks stay in each page. This only
 * chooses which navigation the customer sees, using the path already known
 * on the server so the Recovery tabs do not appear on My Products.
 *
 * Telloya product workspaces keep Switch product and rely on the header
 * account menu for Account / Sign out — no duplicate chrome.
 */
export function PortalChrome({ hub, children }: { hub: boolean; children: ReactNode }) {
  const pathname = usePathname() ?? ""
  const search = useSearchParams()
  // Dev visual fixtures mirror the hub-on product chrome even when the hub
  // flag is off locally, so offer/product QA does not inherit Recovery tabs.
  const visualFixture = process.env.NODE_ENV !== "production"
    && (
      pathname === "/portal/products/visual"
      || pathname === "/portal/onboarding/offer/visual"
      || pathname === "/portal/onboarding/visual"
      || pathname === "/portal/onboarding/setup/visual"
      || pathname === "/portal/telloya/visual"
      || pathname.startsWith("/portal/telloya/visual/")
    )
  const shell = selectPortalShell(pathname, hub || visualFixture)
  const heading = workspaceHeading(pathname, shell)
  const telloyaVisual = pathname === "/portal/telloya/visual" || pathname.startsWith("/portal/telloya/visual/")
  const contextTitle = telloyaVisual
    ? telloyaVisualDestination(search.get("surface"))
    : heading.destination
  const navMode = shell === "guard" || shell === "recovery" || shell === "account"
    ? shell
    : shell === "onboarding"
      ? "account"
      : "legacy"
  const workspace = shell === "recovery" || shell === "guard" || shell === "account" || shell === "onboarding" || shell === "telloya"
  const telloyaWorkspace = shell === "telloya"
  const launcher = shell === "launcher"

  return (
    <div className={launcher ? "portal-shell portal-shell-launcher" : telloyaWorkspace ? "portal-shell portal-shell-telloya" : "portal-shell"}>
      {launcher ? null : (
        <div className="portal-bar">
          <div className="portal-context">
            <div className="portal-context-copy">
              {heading.product ? <p className="portal-context-product">{heading.product}</p> : null}
              <p className="portal-context-title">{contextTitle}</p>
              {telloyaWorkspace ? (
                <p className="portal-context-note">ProfileRelaunch customer space</p>
              ) : null}
            </div>
            <div className="portal-context-actions">
              {workspace && !visualFixture ? <ProductSwitch /> : null}
              {telloyaWorkspace ? null : <SignOutButton />}
            </div>
          </div>
          {telloyaWorkspace ? null : <PortalNav mode={navMode} />}
        </div>
      )}
      {visualFixture ? null : <PortalIdleGuard />}
      <div className="portal-private">{children}</div>
    </div>
  )
}
