/**
 * Active and suspended Telloya services from entitlement and provision state.
 * Number allocation is configuration, not evidence of an active service.
 * Multi-location subscriptions count once.
 */

export type ManagedServiceRow = {
  subscriptionId: string
  operationalStatus: "active" | "suspended"
}

export type ManagedServiceCounts = {
  active: number
  suspended: number
}

export type ManagedTelloyaService = ManagedServiceRow & {
  reference: string
  businessName: string
  customerName: string
  locationCount: number
  locations: Array<{ locationId: string; locationName: string }>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max
    ? value.trim()
    : null
}

function parseLocation(value: unknown): { locationId: string; locationName: string } | null {
  if (!isRecord(value)) return null
  const locationId = text(value.locationId, 36)
  const locationName = text(value.locationName, 200)
  if (!locationId || !locationName) return null
  return { locationId, locationName }
}

export function parseManagedTelloyaServices(value: unknown): ManagedTelloyaService[] | null {
  if (value === null) return null
  if (!isRecord(value)) return null
  if (value.status === "unauthorized") return null
  const rows = Array.isArray(value.items) ? value.items : null
  if (!rows) return null
  const items: ManagedTelloyaService[] = []
  for (const row of rows) {
    if (!isRecord(row)) return null
    const subscriptionId = text(row.subscriptionId, 36)
    const reference = text(row.reference, 40)
    const businessName = text(row.businessName, 200)
    const operationalStatus = row.operationalStatus === "active" || row.operationalStatus === "suspended"
      ? row.operationalStatus
      : null
    if (!subscriptionId || !reference || !businessName || !operationalStatus) return null
    const customerName = typeof row.customerName === "string" ? row.customerName.trim().slice(0, 200) : ""
    const locations = Array.isArray(row.locations)
      ? row.locations.map(parseLocation).filter((location): location is { locationId: string; locationName: string } => location != null)
      : []
    const locationCount = typeof row.locationCount === "number" && Number.isInteger(row.locationCount)
      ? row.locationCount
      : locations.length
    items.push({
      subscriptionId,
      reference,
      businessName,
      customerName,
      operationalStatus,
      locationCount,
      locations,
    })
  }
  return items
}

export function countManagedServices(rows: readonly ManagedServiceRow[]): ManagedServiceCounts {
  const bySubscription = new Map<string, "active" | "suspended">()
  for (const row of rows) {
    if (row.operationalStatus !== "active" && row.operationalStatus !== "suspended") continue
    const existing = bySubscription.get(row.subscriptionId)
    if (row.operationalStatus === "active" || existing === undefined) {
      bySubscription.set(row.subscriptionId, row.operationalStatus)
    }
  }
  let active = 0
  let suspended = 0
  for (const status of bySubscription.values()) {
    if (status === "active") active += 1
    else suspended += 1
  }
  return { active, suspended }
}
