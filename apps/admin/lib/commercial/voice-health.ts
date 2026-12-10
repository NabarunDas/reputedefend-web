import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import { requireStaff } from "../require-staff"

export type VoiceHealthCall = {
  callRef: string
  environment: string
  receipts: string[]
  diagnosticReasons: string[]
  lastObservedAt: string | null
  durationSeconds: number | null
  summaryStored: boolean
  scope: string | null
  noticeStatus: string | null
  lifecycle: string
}

export type VoiceHealth = {
  note: string
  counts: {
    receipts: number
    accepted: number
    conflicts: number
    diagnostics: number
    admissionsWithoutRecordedLifecycle: number
  }
  calls: VoiceHealthCall[]
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

export async function loadTelloyaVoiceHealth(): Promise<VoiceHealth | null> {
  await requireStaff()
  const token = (await cookies()).get(sessionCookie)?.value
  if (!validToken(token)) return null
  try {
    const row = await backend().rpc<Record<string, unknown>>("admin_telloya_voice_health_v1", {
      p_token: tokenHash(token),
      p_limit: 20,
    })
    if (row.status !== "ready" || !row.counts || typeof row.counts !== "object") return null
    const counts = row.counts as Record<string, unknown>
    const calls = Array.isArray(row.calls) ? row.calls.flatMap((entry): VoiceHealthCall[] => {
      if (!entry || typeof entry !== "object") return []
      const item = entry as Record<string, unknown>
      if (typeof item.callRef !== "string") return []
      return [{
        callRef: item.callRef,
        environment: typeof item.environment === "string" ? item.environment : "unknown",
        receipts: strings(item.receipts),
        diagnosticReasons: strings(item.diagnosticReasons),
        lastObservedAt: typeof item.lastObservedAt === "string" ? item.lastObservedAt : null,
        durationSeconds: typeof item.durationSeconds === "number" ? item.durationSeconds : null,
        summaryStored: item.summaryStored === true,
        scope: typeof item.scope === "string" ? item.scope : null,
        noticeStatus: typeof item.noticeStatus === "string" ? item.noticeStatus : null,
        lifecycle: typeof item.lifecycle === "string" ? item.lifecycle : "Not recorded / awaiting reconciliation",
      }]
    }) : []
    return {
      note: typeof row.note === "string" ? row.note : "Not recorded / awaiting reconciliation means this database has no matching lifecycle receipt.",
      counts: {
        receipts: number(counts.receipts),
        accepted: number(counts.accepted),
        conflicts: number(counts.conflicts),
        diagnostics: number(counts.diagnostics),
        admissionsWithoutRecordedLifecycle: number(counts.admissionsWithoutRecordedLifecycle),
      },
      calls,
    }
  } catch {
    return null
  }
}
