import { isSharedPortalPath, parseProductContext } from "@/lib/portal/product-context"

export type PortalShell = "legacy" | "launcher" | "recovery" | "guard" | "account" | "onboarding" | "telloya"

/**
 * The product launcher is not a workspace. Hub off keeps the original bar.
 * `/portal` uses the launcher shell while it redirects, so the Recovery tabs
 * do not flash before My Products. Account, Messages and Billing are shared.
 * Without an allowlisted product they stay on the account shell. Telloya onboarding,
 * offer and setup routes use a Telloya product identity.
 */
export function selectPortalShell(pathname: string, hub: boolean, product?: string | null): PortalShell {
  if (!hub) return "legacy"
  if (pathname === "/portal" || pathname === "/portal/products" || pathname.startsWith("/portal/products/")) return "launcher"
  if (pathname === "/portal/guard" || pathname.startsWith("/portal/guard/")) return "guard"
  if (isSharedPortalPath(pathname)) {
    const context = parseProductContext(product)
    if (context === "telloya") return "telloya"
    if (context === "guard") return "guard"
    if (context === "recovery") return "recovery"
    return "account"
  }
  if (pathname === "/portal/telloya" || pathname.startsWith("/portal/telloya/")) return "telloya"
  if (pathname.startsWith("/portal/onboarding/setup")) return "telloya"
  if (
    pathname === "/portal/onboarding"
    || pathname === "/portal/onboarding/visual"
    || pathname.startsWith("/portal/onboarding/offer/")
  ) {
    return parseProductContext(product) === "telloya" ? "telloya" : "onboarding"
  }
  if (pathname.startsWith("/portal/onboarding/")) return "onboarding"
  return "recovery"
}

/** Product name and the page the customer is on. Legacy keeps its original title. */
export function workspaceHeading(pathname: string, shell: PortalShell): { product: string | null; destination: string } {
  if (shell === "guard") {
    const destination = pathname === "/portal/guard/document" || pathname.startsWith("/portal/guard/document/")
      ? "Document"
      : pathname === "/portal/guard"
        ? "Dashboard"
        : pathname === "/portal/messages" || pathname.startsWith("/portal/messages/")
          ? "Messages"
          : pathname === "/portal/payments" || pathname.startsWith("/portal/payments/")
            ? "Payments"
            : pathname === "/portal/account" || pathname.startsWith("/portal/account/")
              ? "Account"
              : "Location"
    return { product: "Relaunch Guard", destination }
  }
  if (shell === "recovery") {
    const destination = pathname === "/portal/cases" || pathname.startsWith("/portal/cases/")
      ? "My cases"
      : pathname === "/portal/permissions" || pathname.startsWith("/portal/permissions/")
        ? "Permissions"
        : pathname === "/portal/documents" || pathname.startsWith("/portal/documents/")
          ? "Documents"
          : pathname === "/portal/messages" || pathname.startsWith("/portal/messages/")
            ? "Messages"
          : pathname === "/portal/payments" || pathname.startsWith("/portal/payments/")
            ? "Payments"
            : pathname === "/portal/account" || pathname.startsWith("/portal/account/")
              ? "Account"
              : "Dashboard"
    return { product: "Recovery & Review Support", destination }
  }
  if (shell === "account") {
    if (pathname === "/portal/messages" || pathname.startsWith("/portal/messages/")) return { product: null, destination: "Messages" }
    if (pathname === "/portal/payments" || pathname.startsWith("/portal/payments/")) return { product: null, destination: "Billing" }
    return { product: null, destination: "Account" }
  }
  if (shell === "telloya") {
    if (pathname === "/portal/account" || pathname.startsWith("/portal/account/")) return { product: "Telloya", destination: "Account" }
    if (pathname === "/portal/messages" || pathname.startsWith("/portal/messages/")) return { product: "Telloya", destination: "Messages" }
    if (pathname === "/portal/payments" || pathname.startsWith("/portal/payments/")) return { product: "Telloya", destination: "Billing" }
    if (pathname.startsWith("/portal/onboarding/offer/")) return { product: "Telloya", destination: "Your offer" }
    if (pathname.startsWith("/portal/onboarding/setup")) return { product: "Telloya", destination: "Setup" }
    if (pathname === "/portal/onboarding" || pathname.startsWith("/portal/onboarding/")) {
      return { product: "Telloya", destination: "Setup progress" }
    }
    if (pathname.startsWith("/portal/telloya/calls")) return { product: "Telloya", destination: "Call history" }
    if (pathname.startsWith("/portal/telloya/enquiries")) return { product: "Telloya", destination: "Enquiries" }
    if (pathname.startsWith("/portal/telloya/usage")) return { product: "Telloya", destination: "Usage" }
    if (pathname.startsWith("/portal/telloya/settings")) return { product: "Telloya", destination: "Settings" }
    return { product: "Telloya", destination: "Dashboard" }
  }
  if (shell === "onboarding") return { product: null, destination: "Setup progress" }
  return { product: null, destination: "My ProfileRelaunch" }
}
