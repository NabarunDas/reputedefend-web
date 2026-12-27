import { isSharedPortalPath, parseProductContext } from "@/lib/portal/product-context"
import type { ProductCard, ProductKey } from "./present"

export type ProductSwitchKind = "open" | "contact" | "pending" | "unconfirmed"

export type ProductSwitchChoice = {
  key: ProductKey
  name: string
  kind: ProductSwitchKind
  /** Operational workspace. Present only when the launcher would open that dashboard. */
  href?: string
  /** Published assessment or contact action. Not a dashboard. */
  action?: { label: string; href: string }
  note: string | null
  /** Commercial phrase from the launcher. Not invented here. */
  statusLabel?: string
}

const UNCONFIRMED = "Status temporarily unavailable"

/**
 * Switcher rows follow the launcher. They do not invent access or a
 * subscription. Telloya workspace hrefs appear only when the launcher already
 * emitted open_workspace. An unconfirmed read stays unconfirmed.
 */
function workspaceHref(href: string): boolean {
  return href === "/portal/recovery" || href.startsWith("/portal/recovery/")
    || href === "/portal/guard" || href.startsWith("/portal/guard/")
    || href === "/portal/telloya" || href.startsWith("/portal/telloya/")
}

export function productSwitchChoices(products: readonly ProductCard[]): ProductSwitchChoice[] {
  return products.map(product => {
    const workspace = product.actions.find(action => workspaceHref(action.href))
    if (workspace) {
      return {
        key: product.key,
        name: product.name,
        kind: "open",
        href: workspace.href,
        note: null,
        ...(product.statusLabel ? { statusLabel: product.statusLabel } : {}),
      }
    }
    const progress = product.actions.find(action => action.kind === "track_progress")
    if (product.group === "unconfirmed" || product.status === "unavailable") {
      return {
        key: product.key,
        name: product.name,
        kind: "unconfirmed",
        note: UNCONFIRMED,
        ...(product.statusLabel ? { statusLabel: product.statusLabel } : {}),
        ...(progress ? { action: { label: progress.label, href: progress.href } } : {}),
      }
    }
    const contact = product.actions.find(action => action.kind === "enquire")
      ?? product.actions.find(action => action.href.startsWith("http") || action.href.startsWith("mailto:"))
    if (contact && !progress) {
      return {
        key: product.key,
        name: product.name,
        kind: "contact",
        action: { label: contact.label, href: contact.href },
        note: product.key === "telloya" ? product.unavailableReason : null,
        ...(product.statusLabel ? { statusLabel: product.statusLabel } : {}),
      }
    }
    return {
      key: product.key,
      name: product.name,
      kind: "pending",
      note: product.unavailableReason,
      ...(product.statusLabel ? { statusLabel: product.statusLabel } : {}),
      ...(progress ? { action: { label: progress.label, href: progress.href } } : {}),
    }
  })
}

/** The workspace the customer is in. Account and the launcher are not a product. */
export function productDashboardHref(product: ProductKey | null | undefined): string {
  if (product === "recovery") return "/portal/recovery"
  if (product === "telloya") return "/portal/telloya"
  if (product === "guard") return "/portal/guard"
  return "/portal"
}

export function currentProductKey(pathname: string, product?: string | null): ProductKey | null {
  if (isSharedPortalPath(pathname)) return parseProductContext(product)
  if (pathname === "/portal/guard" || pathname.startsWith("/portal/guard/")) return "guard"
  if (pathname === "/portal/telloya" || pathname.startsWith("/portal/telloya/")) return "telloya"
  if (pathname.startsWith("/portal/onboarding/setup")) return "telloya"
  if (
    pathname === "/portal/onboarding"
    || pathname === "/portal/onboarding/visual"
    || pathname.startsWith("/portal/onboarding/offer/")
  ) {
    return parseProductContext(product) === "telloya" ? "telloya" : null
  }
  if (
    pathname === "/portal/recovery"
    || pathname.startsWith("/portal/recovery/")
    || pathname === "/portal/cases"
    || pathname.startsWith("/portal/cases/")
    || pathname === "/portal/documents"
    || pathname.startsWith("/portal/documents/")
    || pathname === "/portal/permissions"
    || pathname.startsWith("/portal/permissions/")
  ) return "recovery"
  return null
}
