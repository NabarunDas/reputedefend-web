export const TELLOYA_NUMBER_PLACEHOLDER = "YOUR TELLOYA NUMBER" as const

export const CALL_FORWARDING_REVIEWED_ON = "2026-12-12" as const

export type CompatibilityStatus = "supported" | "restricted" | "unsupported" | "unverified"

export type DirectoryStatus = "active" | "legacy"

export type ProviderCategory = "mobile" | "landline" | "business" | "device"

export type ForwardingKind = "unanswered" | "busy" | "unreachable" | "all"

export type OfficialSource = {
  label: string
  url: string
  publisher: string
  reviewed: string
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
