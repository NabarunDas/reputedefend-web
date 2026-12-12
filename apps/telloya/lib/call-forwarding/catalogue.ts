import { providerGuides } from "./providers"
import type { CompatibilityStatus, DirectoryCard, ProviderCategory, ProviderGuide } from "./types"

export const compatibilityLabels: Record<CompatibilityStatus, string> = {
  supported: "Supported",
  restricted: "Restricted",
  unsupported: "Unsupported",
  unverified: "Confirmation required",
}

export const categoryLabels: Record<ProviderCategory, string> = {
  mobile: "Mobile",
  landline: "Home landline",
  business: "Business telephone",
  device: "Handset guide",
}

export function listProviderGuides(): readonly ProviderGuide[] {
  return providerGuides
}

export function getProviderGuide(slug: string): ProviderGuide | undefined {
  return providerGuides.find((guide) => guide.slug === slug)
}

export function listDirectoryCards(): DirectoryCard[] {
  return providerGuides.map((guide) => ({
    slug: guide.slug,
    name: guide.name,
    category: guide.category,
    serviceType: guide.serviceType,
    directoryStatus: guide.directoryStatus,
    compatibility: guide.compatibility,
    summary: guide.summary,
    hostNetwork: guide.hostNetwork,
  }))
}

export function listSitemapPaths(): string[] {
  return ["/call-forwarding", ...providerGuides.map((guide) => `/call-forwarding/${guide.slug}`)]
}

export function relatedGuides(guide: ProviderGuide): ProviderGuide[] {
  return guide.relatedSlugs
    .map((slug) => getProviderGuide(slug))
    .filter((item): item is ProviderGuide => Boolean(item))
}

export function matchesDirectoryQuery(card: DirectoryCard, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  const fields = [
    card.name,
    card.serviceType,
    card.hostNetwork ?? "",
    card.summary,
    card.slug.replaceAll("-", " "),
  ]
  const haystack = fields.join(" ").toLowerCase()
  if (needle.length > 3) return haystack.includes(needle)
  const words = haystack.split(/[^a-z0-9+]+/).filter(Boolean)
  return words.some((word) => word === needle || word.startsWith(needle))
}

export function filterDirectoryCards(
  cards: readonly DirectoryCard[],
  options: { query?: string; category?: ProviderCategory | "all"; includeLegacy?: boolean } = {},
): DirectoryCard[] {
  const category = options.category ?? "all"
  const includeLegacy = options.includeLegacy ?? false
  return cards.filter((card) => {
    if (!includeLegacy && card.directoryStatus === "legacy") return false
    if (category !== "all" && card.category !== category) return false
    return matchesDirectoryQuery(card, options.query ?? "")
  })
}

export function showSupportCtaProminently(guide: Pick<ProviderGuide, "compatibility">): boolean {
  return guide.compatibility === "restricted" || guide.compatibility === "unsupported"
}
