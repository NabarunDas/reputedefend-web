import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalSessionCookieName } from "@/lib/portal/config"
import { telloyaWorkspaceEnabled } from "./flag"
import type {
  TelloyaCallSummary,
  TelloyaEnquiryDetail,
  TelloyaEnquirySummary,
  TelloyaOverview,
  TelloyaSettingsView,
  TelloyaUsageView,
  TelloyaWorkspaceRead,
} from "./types"

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length < 1 || trimmed.length > max) return null
  if (/\b(?:cus|sub|si|pi|cs|pm|sk|whsec|price|call)_[A-Za-z0-9]+\b|provider_|token_hash|amount_minor/i.test(trimmed)) {
    return null
  }
  return trimmed
}

async function portalToken(): Promise<string | null> {
  const jar = await cookies()
  const token = jar.get(portalSessionCookieName())?.value
  return validToken(token) ? token : null
}

async function portalRpc(name: string, args: Record<string, unknown>) {
  const token = await portalToken()
  if (!token) return { kind: "unauthenticated" as const }
  if (!telloyaWorkspaceEnabled()) return { kind: "closed" as const }
  try {
    const data = await backend().rpc<unknown>(name, {
      p_token_hash: tokenHash(token),
      ...args,
    })
    if (data == null) return { kind: "unauthenticated" as const }
    return { kind: "data" as const, data }
  } catch {
    return { kind: "unavailable" as const, reason: "read_failed" as const }
  }
}

function parseOverview(value: unknown): TelloyaOverview | null {
  const row = asRecord(value)
  if (!row) return null
  const asOf = text(row.asOf, 40)
  const statusLabel = text(row.statusLabel, 80)
  const businessName = text(row.businessName, 200)
  if (!asOf || !statusLabel || !businessName) return null
  if (typeof row.status !== "string") return null
  if (!Array.isArray(row.locations) || !Array.isArray(row.recentEnquiries)) return null
  return row as unknown as TelloyaOverview
}

export async function loadTelloyaOverview(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaOverview>> {
  const result = await portalRpc("customer_portal_telloya_overview_v1", {
    p_location_selector: locationSelector ?? null,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  if (payload?.status === "unauthorized") return { status: "unauthorized" }
  if (payload?.status === "unavailable") return { status: "unavailable", reason: text(payload.reason, 120) ?? undefined }
  const data = parseOverview(payload?.data ?? result.data)
  if (!data) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data }
}

export async function loadTelloyaCalls(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaCallSummary[]>> {
  const result = await portalRpc("customer_portal_telloya_calls_v1", {
    p_location_selector: locationSelector ?? null,
    p_limit: 50,
    p_offset: 0,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  if (payload?.status === "unauthorized") return { status: "unauthorized" }
  if (!Array.isArray(payload?.calls)) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data: payload.calls as TelloyaCallSummary[] }
}

export async function loadTelloyaEnquiries(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaEnquirySummary[]>> {
  const result = await portalRpc("customer_portal_telloya_enquiries_v1", {
    p_location_selector: locationSelector ?? null,
    p_limit: 50,
    p_offset: 0,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  if (payload?.status === "unauthorized") return { status: "unauthorized" }
  if (!Array.isArray(payload?.enquiries)) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data: payload.enquiries as TelloyaEnquirySummary[] }
}

export async function loadTelloyaEnquiryDetail(selector: string): Promise<TelloyaWorkspaceRead<TelloyaEnquiryDetail>> {
  const result = await portalRpc("customer_portal_telloya_enquiry_v1", {
    p_enquiry_selector: selector,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  if (payload?.status === "unauthorized") return { status: "unauthorized" }
  if (payload?.status === "unavailable") return { status: "unavailable" }
  if (!payload?.enquiry) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data: payload.enquiry as TelloyaEnquiryDetail }
}

export async function loadTelloyaUsage(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaUsageView>> {
  const result = await portalRpc("customer_portal_telloya_usage_v1", {
    p_location_selector: locationSelector ?? null,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  if (payload?.status === "unauthorized") return { status: "unauthorized" }
  if (!payload?.usage) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data: payload.usage as TelloyaUsageView }
}

export async function loadTelloyaSettings(locationSelector?: string | null): Promise<TelloyaWorkspaceRead<TelloyaSettingsView>> {
  const result = await portalRpc("customer_portal_telloya_settings_v1", {
    p_location_selector: locationSelector ?? null,
  })
  if (result.kind === "unauthenticated") return { status: "unauthenticated" }
  if (result.kind === "closed") return { status: "closed" }
  if (result.kind === "unavailable") return { status: "unavailable", reason: result.reason }
  const payload = asRecord(result.data)
  if (payload?.status === "unauthorized") return { status: "unauthorized" }
  if (!payload?.settings) return { status: "unavailable", reason: "invalid_projection" }
  return { status: "ready", data: payload.settings as TelloyaSettingsView }
}
