/**
 * Selected-product presentation for shared portal routes.
 * The query is allowlisted. It does not grant a workspace, a message, or a payment.
 * A direct shared URL without it stays the neutral ProfileRelaunch page.
 */

export const portalProductContexts = ["telloya", "recovery", "guard"] as const

export type PortalProductContext = (typeof portalProductContexts)[number]

const SHARED_PREFIXES = ["/portal/account", "/portal/messages", "/portal/payments"] as const

export function parseProductContext(value: string | null | undefined): PortalProductContext | null {
  return portalProductContexts.find(product => product === value) ?? null
}

export function isSharedPortalPath(pathname: string): boolean {
  return SHARED_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

function appendProductQuery(href: string, product: PortalProductContext): string {
  const hashAt = href.indexOf("#")
  const hash = hashAt >= 0 ? href.slice(hashAt) : ""
  const withoutHash = hashAt >= 0 ? href.slice(0, hashAt) : href
  const queryAt = withoutHash.indexOf("?")
  const path = queryAt >= 0 ? withoutHash.slice(0, queryAt) : withoutHash
  const query = queryAt >= 0 ? withoutHash.slice(queryAt + 1) : ""
  const current = new URLSearchParams(query).get("product")
  if (current === product) return href
  if (current) return href
  const next = query.length > 0 ? `${query}&product=${product}` : `product=${product}`
  return `${path}?${next}${hash}`
}

/** Appends the allowlisted product without reordering an existing query. */
export function withProductContext(href: string, product: PortalProductContext | null): string {
  if (!product) return href
  const hashAt = href.indexOf("#")
  const withoutHash = hashAt >= 0 ? href.slice(0, hashAt) : href
  const queryAt = withoutHash.indexOf("?")
  const path = queryAt >= 0 ? withoutHash.slice(0, queryAt) : withoutHash
  if (!isSharedPortalPath(path)) return href
  return appendProductQuery(href, product)
}

/** Marks a Telloya commercial journey URL so chrome stays Telloya-only. */
export function telloyaJourneyHref(href: string): string {
  const hashAt = href.indexOf("#")
  const withoutHash = hashAt >= 0 ? href.slice(0, hashAt) : href
  const queryAt = withoutHash.indexOf("?")
  const path = queryAt >= 0 ? withoutHash.slice(0, queryAt) : withoutHash
  if (
    path !== "/portal/onboarding"
    && path !== "/portal/onboarding/visual"
    && !path.startsWith("/portal/onboarding/offer/")
  ) {
    return href
  }
  return appendProductQuery(href, "telloya")
}
