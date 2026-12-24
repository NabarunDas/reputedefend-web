import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import { requireStaff } from "../require-staff"

export type TelloyaOperationRow = {
  subscriptionId: string
  reference: string | null
  businessName: string
  locationName: string
  environment: "dev" | "production"
  e164: string
  agentBound: boolean
  callsReceived: number
  enquiriesCaptured: number
  lastProcessedAt: string | null
  activeCalls: number
  awaitingAnalysis: number
  missingAnalysis: number
  providerFailures: number
  callsFinalised: number
  bindingErrors: number
  webhookFailures: number
  notificationsQueued: number
  notificationsAccepted: number
  notificationsDelivered: number
  notificationsFailed: number
  notificationsSkipped: number
  usageIssues: number
  attention: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : null
}

function int(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 1_000_000 ? value : null
}

function parseRow(value: unknown): TelloyaOperationRow | null {
  if (!isRecord(value)) return null
  const subscriptionId = text(value.subscriptionId, 36)
  const reference = value.reference == null
    ? null
    : text(value.reference, 16)
  if (value.reference != null && !reference) return null
  const businessName = text(value.businessName, 200)
  const locationName = text(value.locationName, 200)
  const environment = value.environment === "dev" || value.environment === "production" ? value.environment : null
  const e164 = text(value.e164, 16)
  const lastProcessedAt = value.lastProcessedAt == null ? null : text(value.lastProcessedAt, 40)
  if (!subscriptionId || !businessName || !locationName || !environment || !e164) return null
  if (typeof value.agentBound !== "boolean" || typeof value.attention !== "boolean") return null
  const callsReceived = int(value.callsReceived)
  const enquiriesCaptured = int(value.enquiriesCaptured)
  const activeCalls = int(value.activeCalls)
  const awaitingAnalysis = int(value.awaitingAnalysis)
  const missingAnalysis = int(value.missingAnalysis)
  const providerFailures = int(value.providerFailures)
  const callsFinalised = int(value.callsFinalised)
  const bindingErrors = int(value.bindingErrors)
  const webhookFailures = int(value.webhookFailures)
  const notificationsQueued = int(value.notificationsQueued)
  const notificationsAccepted = int(value.notificationsAccepted)
  const notificationsDelivered = int(value.notificationsDelivered)
  const notificationsFailed = int(value.notificationsFailed)
  const notificationsSkipped = int(value.notificationsSkipped)
  const usageIssues = int(value.usageIssues)
  if (
    callsReceived == null || enquiriesCaptured == null || activeCalls == null
    || awaitingAnalysis == null || missingAnalysis == null || providerFailures == null
    || callsFinalised == null || bindingErrors == null || webhookFailures == null
    || notificationsQueued == null || notificationsAccepted == null
    || notificationsDelivered == null || notificationsFailed == null
    || notificationsSkipped == null || usageIssues == null
  ) return null
  return {
    subscriptionId,
    reference,
    businessName,
    locationName,
    environment,
    e164,
    agentBound: value.agentBound,
    callsReceived,
    enquiriesCaptured,
    lastProcessedAt,
    activeCalls,
    awaitingAnalysis,
    missingAnalysis,
    providerFailures,
    callsFinalised,
    bindingErrors,
    webhookFailures,
    notificationsQueued,
    notificationsAccepted,
    notificationsDelivered,
    notificationsFailed,
    notificationsSkipped,
    usageIssues,
    attention: value.attention,
  }
}

export async function loadTelloyaOperations(): Promise<TelloyaOperationRow[] | null> {
  await requireStaff()
  const token = (await cookies()).get(sessionCookie)?.value
  if (!validToken(token)) return null
  try {
    const result = await backend().rpc<unknown>("admin_telloya_operations_v1", {
      p_token: tokenHash(token),
    })
    if (!isRecord(result) || result.status !== "ready" || !Array.isArray(result.items)) return null
    const items: TelloyaOperationRow[] = []
    for (const item of result.items) {
      const parsed = parseRow(item)
      if (!parsed) return null
      items.push(parsed)
    }
    return items
  } catch {
    return null
  }
}
