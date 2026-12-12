export const TELLOYA_NUMBER_PLACEHOLDER = "YOUR TELLOYA NUMBER" as const

export const VODAFONE_NATIONAL_PLACEHOLDER = "YOUR TELLOYA NUMBER WITHOUT LEADING 0" as const

export const CALL_FORWARDING_REVIEWED_ON = "2026-12-12" as const

export type SourceKind = "official-help" | "staff-forum" | "community"

export const sourceKindLabels: Record<SourceKind, string> = {
  "official-help": "Official help",
  "staff-forum": "Provider staff forum",
  community: "Community discussion",
}

export type CompatibilityStatus = "supported" | "restricted" | "unsupported" | "unverified"

export type DirectoryStatus = "active" | "legacy"

export type ProviderCategory = "mobile" | "landline" | "business" | "device"

export type ForwardingKind = "unanswered" | "busy" | "unreachable" | "all"

export type OfficialSource = {
  label: string
  url: string
  publisher: string
  reviewed: string
  /** Original publication date when it differs from the Telloya review date. */
  published?: string
  kind?: SourceKind
}

export type TariffNote = {
  name: string
  compatibility: CompatibilityStatus
  notes: string
}

export type ForwardingAction = {
  kind: ForwardingKind
  title: string
  summary: string
  activate: string | null
  check: string | null
  cancel: string | null
  confirmationRequired: boolean
  appliesTo: string | null
  notes: string
}

export type SupportLink = {
  label: string
  href: string
}

export type TroubleItem = {
  title: string
  body: string
}

export type ProviderGuide = {
  slug: string
  name: string
  category: ProviderCategory
  serviceType: string
  directoryStatus: DirectoryStatus
  compatibility: CompatibilityStatus
  hostNetwork: string | null
  successorSlug: string | null
  searchTerms: readonly string[]
  summary: string
  seoTitle: string
  seoDescription: string
  intro: string
  recommendedForTelloya: string
  tariffs: readonly TariffNote[]
  actions: readonly ForwardingAction[]
  voicemail: string
  charges: string
  troubleshooting: readonly TroubleItem[]
  support: readonly SupportLink[]
  sources: readonly OfficialSource[]
  relatedSlugs: readonly string[]
  lastReviewed: string
  setupSteps: readonly string[]
  restoration: string
  unsupportedGuidance: string | null
}

export type DirectoryCard = {
  slug: string
  name: string
  category: ProviderCategory
  serviceType: string
  directoryStatus: DirectoryStatus
  compatibility: CompatibilityStatus
  summary: string
  hostNetwork: string | null
}
