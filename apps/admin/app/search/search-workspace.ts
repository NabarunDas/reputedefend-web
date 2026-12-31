import { setupServiceLabel, type SetupServiceLabel } from "@/lib/commercial/telloya-service-status"

export type SearchHit = { id: string; label: string; category: string; href: string }

export type SearchIndexSuccess = {
  status: "success"
  results: SearchHit[]
  hasMore?: boolean
  nextCursor?: string
}

export type SearchIndexInvalid = {
  status: "invalid"
  reason?: string
}

export type EnquirySearchRow = {
  id: string
  name?: string
  business?: string
  enquiryRef?: string | null
  status?: string
  source?: string
}

const operationalStatuses = ["not_started", "setup_started", "awaiting_verification", "active", "suspended"] as const
type OperationalStatus = (typeof operationalStatuses)[number]

export type SetupSearchRow = {
  subscriptionId?: string | null
  reference: string
  businessName: string
  customerName: string
  product: string
  locations: Array<{ locationName: string }>
  operationalStatus: OperationalStatus
  checklist: Array<{ key: string; state: "complete" | "planned" }>
  serviceLabel: SetupServiceLabel
}

export type GuardSearchRow = {
  id: string
  businessName?: string | null
  customerName?: string | null
  locationName?: string | null
  lifecycleState?: string
}

export type OperationSearchRow = {
  subscriptionId: string
  environment: string
  e164: string
  businessName: string
  locationName: string
  agentBound: boolean
}

export type SourceResult<T> =
  | { kind: "success"; value: T }
  | { kind: "unavailable" }
  | { kind: "skipped"; reason: "not-ready" | "setup-disabled" }

export type SettledSearch = {
  index: SourceResult<SearchIndexSuccess | SearchIndexInvalid>
  enquiries: SourceResult<EnquirySearchRow[]>
  setup: SourceResult<SetupSearchRow[]>
  guard: SourceResult<{ subscriptions: GuardSearchRow[] }>
  operations: SourceResult<OperationSearchRow[]>
}

export type SearchLoaders = {
  search: () => Promise<unknown>
  enquiries: () => Promise<unknown>
  setup: () => Promise<unknown>
  guard: () => Promise<unknown>
  operations: () => Promise<unknown>
}

export function isControlFlowError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : ""
  const digest = typeof error === "object" && error && "digest" in error
    ? String((error as { digest?: unknown }).digest)
    : ""
  return message.includes("NEXT_REDIRECT")
    || message.includes("NEXT_NOT_FOUND")
    || digest.includes("NEXT_REDIRECT")
    || digest.includes("NEXT_NOT_FOUND")
    || digest.includes("NEXT_HTTP_ERROR_FALLBACK")
}

export async function settleSource<T>(
  task: () => Promise<unknown>,
  parse: (value: unknown) => T | null,
): Promise<SourceResult<T>> {
  try {
    const parsed = parse(await task())
    if (parsed == null) return { kind: "unavailable" }
    return { kind: "success", value: parsed }
  } catch (error) {
    if (isControlFlowError(error)) throw error
    return { kind: "unavailable" }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function isOperationalStatus(value: unknown): value is OperationalStatus {
  return typeof value === "string" && (operationalStatuses as readonly string[]).includes(value)
}

export function parseSearchIndex(value: unknown): SearchIndexSuccess | SearchIndexInvalid | null {
  if (!isRecord(value) || typeof value.status !== "string") return null
  if (value.status === "invalid") {
    return { status: "invalid", reason: typeof value.reason === "string" ? value.reason : undefined }
  }
  if (value.status !== "success" || !Array.isArray(value.results)) return null
  const results: SearchHit[] = []
  for (const item of value.results) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.label !== "string" || typeof item.category !== "string" || typeof item.href !== "string") {
      return null
    }
    results.push({ id: item.id, label: item.label, category: item.category, href: item.href })
  }
  if ("hasMore" in value && value.hasMore !== true && value.hasMore !== false) return null
  if (value.hasMore === true && (typeof value.nextCursor !== "string" || value.nextCursor.length === 0)) return null
  return {
    status: "success",
    results,
    hasMore: value.hasMore === true,
    nextCursor: typeof value.nextCursor === "string" ? value.nextCursor : undefined,
  }
}

export function parseEnquiryRows(value: unknown): EnquirySearchRow[] | null {
  if (!Array.isArray(value)) return null
  const rows: EnquirySearchRow[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string") return null
    rows.push({
      id: item.id,
      name: text(item.name),
      business: text(item.business),
      enquiryRef: typeof item.enquiryRef === "string" ? item.enquiryRef : null,
      status: text(item.status),
      source: text(item.source),
    })
  }
  return rows
}

export function parseSetupRows(value: unknown): SetupSearchRow[] | null {
  if (!Array.isArray(value)) return null
  const rows: SetupSearchRow[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.reference !== "string" || typeof item.businessName !== "string") return null
    if (!isOperationalStatus(item.operationalStatus) || !Array.isArray(item.checklist) || !Array.isArray(item.locations)) return null
    const checklist: Array<{ key: string; state: "complete" | "planned" }> = []
    for (const step of item.checklist) {
      if (!isRecord(step) || typeof step.key !== "string" || (step.state !== "complete" && step.state !== "planned")) return null
      checklist.push({ key: step.key, state: step.state })
    }
    const locations: Array<{ locationName: string }> = []
    for (const location of item.locations) {
      if (!isRecord(location) || typeof location.locationName !== "string") return null
      locations.push({ locationName: location.locationName })
    }
    const operationalStatus = item.operationalStatus
    const providerLane = item.providerLane === "dev" || item.providerLane === "production"
      ? item.providerLane
      : item.providerLane === null ? null : undefined
    rows.push({
      subscriptionId: typeof item.subscriptionId === "string" ? item.subscriptionId : null,
      reference: item.reference,
      businessName: item.businessName,
      customerName: text(item.customerName),
      product: text(item.product),
      locations,
      operationalStatus,
      checklist,
      serviceLabel: setupServiceLabel({ operationalStatus, checklist, providerLane }),
    })
  }
  return rows
}

export function parseGuardList(value: unknown): { subscriptions: GuardSearchRow[] } | null {
  if (!isRecord(value) || !Array.isArray(value.subscriptions)) return null
  const subscriptions: GuardSearchRow[] = []
  for (const item of value.subscriptions) {
    if (!isRecord(item) || typeof item.id !== "string") return null
    subscriptions.push({
      id: item.id,
      businessName: typeof item.businessName === "string" ? item.businessName : null,
      customerName: typeof item.customerName === "string" ? item.customerName : null,
      locationName: typeof item.locationName === "string" ? item.locationName : null,
      lifecycleState: text(item.lifecycleState),
    })
  }
  return { subscriptions }
}

export function parseOperationRows(value: unknown): OperationSearchRow[] | null {
  if (!Array.isArray(value)) return null
  const rows: OperationSearchRow[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.subscriptionId !== "string" || typeof item.businessName !== "string" || typeof item.e164 !== "string") return null
    rows.push({
      subscriptionId: item.subscriptionId,
      environment: text(item.environment),
      e164: item.e164,
      businessName: item.businessName,
      locationName: text(item.locationName),
      agentBound: item.agentBound === true,
    })
  }
  return rows
}

const skippedNotReady = { kind: "skipped", reason: "not-ready" } as const
const skippedSetup = { kind: "skipped", reason: "setup-disabled" } as const

export async function collectSearchSources(
  ready: boolean,
  setupEnabled: boolean,
  loaders: SearchLoaders,
): Promise<SettledSearch> {
  if (!ready) {
    return {
      index: skippedNotReady,
      enquiries: skippedNotReady,
      setup: skippedNotReady,
      guard: skippedNotReady,
      operations: skippedNotReady,
    }
  }
  const [index, enquiries, setup, guard, operations] = await Promise.all([
    settleSource(loaders.search, parseSearchIndex),
    settleSource(loaders.enquiries, parseEnquiryRows),
    setupEnabled ? settleSource(loaders.setup, parseSetupRows) : Promise.resolve(skippedSetup),
    settleSource(loaders.guard, parseGuardList),
    settleSource(loaders.operations, parseOperationRows),
  ])
  return { index, enquiries, setup, guard, operations }
}

function matchesNeedle(parts: Array<string | null | undefined>, needle: string) {
  return parts.filter(Boolean).join(" ").toLowerCase().includes(needle)
}

export type SearchView = {
  ready: boolean
  sourcesUnavailable: boolean
  allSourcesUnavailable: boolean
  setupUnavailable: boolean
  setupNotSearched: boolean
  completeMiss: boolean
  searchedOnlyEmpty: boolean
  index: SearchIndexSuccess | null
  indexInvalid: SearchIndexInvalid | null
  enquiryRows: EnquirySearchRow[]
  enquiryTotal: number
  setupRows: SetupSearchRow[]
  guardSubscriptions: GuardSearchRow[]
  operationRows: OperationSearchRow[]
}

export function presentSearch(q: string, sources: SettledSearch): SearchView {
  const needle = q.toLowerCase()
  const index = sources.index.kind === "success" && sources.index.value.status === "success"
    ? sources.index.value
    : null
  const indexInvalid = sources.index.kind === "success" && sources.index.value.status === "invalid"
    ? sources.index.value
    : null
  const enquiryRows = sources.enquiries.kind === "success" ? sources.enquiries.value.slice(0, 20) : []
  const enquiryTotal = sources.enquiries.kind === "success" ? sources.enquiries.value.length : 0
  const setupRows = sources.setup.kind === "success"
    ? sources.setup.value.filter(item => matchesNeedle(
      [item.businessName, item.customerName, item.reference, item.product, item.serviceLabel, ...item.locations.map(location => location.locationName)],
      needle,
    )).slice(0, 20)
    : []
  const guardSubscriptions = sources.guard.kind === "success"
    ? sources.guard.value.subscriptions.filter(item => matchesNeedle(
      [item.businessName, item.customerName, item.locationName],
      needle,
    )).slice(0, 20)
    : []
  const operationRows = sources.operations.kind === "success"
    ? sources.operations.value.filter(item => matchesNeedle(
      [item.businessName, item.locationName, item.e164],
      needle,
    )).slice(0, 20)
    : []
  const enabled = [sources.index, sources.enquiries, sources.setup, sources.guard, sources.operations]
    .filter(source => source.kind !== "skipped")
  const sourcesUnavailable = enabled.some(source => source.kind === "unavailable")
  const allSourcesUnavailable = enabled.length > 0 && enabled.every(source => source.kind === "unavailable")
  const setupNotSearched = sources.setup.kind === "skipped" && sources.setup.reason === "setup-disabled"
  const zeroMatches = (index?.results.length ?? 0) === 0
    && enquiryRows.length === 0
    && setupRows.length === 0
    && guardSubscriptions.length === 0
    && operationRows.length === 0
  const enabledSucceeded = enabled.length > 0 && enabled.every(source => source.kind === "success")
    && (sources.index.kind !== "success" || sources.index.value.status === "success")
  return {
    ready: sources.index.kind !== "skipped" || sources.enquiries.kind !== "skipped",
    sourcesUnavailable,
    allSourcesUnavailable,
    setupUnavailable: sources.setup.kind === "unavailable",
    setupNotSearched,
    completeMiss: enabledSucceeded && !setupNotSearched && zeroMatches && !sourcesUnavailable && !indexInvalid && !allSourcesUnavailable,
    searchedOnlyEmpty: enabledSucceeded && setupNotSearched && zeroMatches && !sourcesUnavailable && !indexInvalid && !allSourcesUnavailable,
    index,
    indexInvalid,
    enquiryRows,
    enquiryTotal,
    setupRows,
    guardSubscriptions,
    operationRows,
  }
}

export function retrySearchHref(q: string, cursor: string, keepCursor: boolean) {
  const params = new URLSearchParams({ q })
  if (keepCursor && cursor) params.set("cursor", cursor)
  return `/search?${params.toString()}`
}
